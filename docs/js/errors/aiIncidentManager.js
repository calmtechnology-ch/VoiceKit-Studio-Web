/**
 * Gestionnaire d'incidents IA en mémoire (v0.7.3.2).
 *
 * - Distingue enregistrement immédiat au diagnostic, stratégie de reprise et affichage :
 *   * Incidents bloquants ou demande utilisateur interrompue : affichage immédiat (0 ms).
 *   * Incidents récupérables sans impact sur une demande : délai de grâce de 5 000 ms
 *     depuis la première occurrence (jamais repoussé par un doublon) ; si rétablissement
 *     confirmé avant 5 000 ms, zéro affichage (y compris pour les lecteurs d'écran).
 * - Veille normale Gemini (1008 + inactivité client) au repos : enregistrée comme
 *   événement informatif sans erreur globale, sans bannière, sans reprise auto et sans
 *   consommer d'essais ; dédupliquée par session sans fusionner deux sessions successives.
 * - Requête invalide (1007 invalid argument) : jamais rejouée automatiquement.
 * - Propriété unique des reprises : lorsque le firmware possède son propre planificateur
 *   (supportsFirmwareAiRecovery), Studio n'émet aucune reprise automatique parallèle.
 * - Regroupement par (appareil, fournisseur, configuration pertinente, catégorie) sans secret.
 */

import {
  AI_ERROR_CATEGORIES,
  buildAiIncidentCopy,
  classifyAiError,
} from './aiErrorClassifier.js';

export const TRANSIENT_RETRY_DELAYS_MS = Object.freeze([2000, 5000, 15000]);
export const RECOVERABLE_BANNER_DELAY_MS = 5000;
const MAX_HISTORY_ENTRIES = 30;
const STANDBY_DEDUP_WINDOW_MS = 2000;

function isConfirmedReadySessionState(rawState) {
  const ss = String(rawState || '').trim().toUpperCase();
  return ss === 'READY' || ss === 'PRET' || ss === 'PRÊT' || ss === 'CONNECTED';
}

function isNonReadySessionState(rawState) {
  const ss = String(rawState || '').trim().toUpperCase();
  return (
    ss === 'STANDBY' ||
    ss === 'DISCONNECTED' ||
    ss === 'ERROR' ||
    ss === 'ERREUR' ||
    ss === 'ERROR_STATE' ||
    ss === 'CONNECTING_SERVICE' ||
    ss === 'CONNEXION_SERVICE' ||
    ss === 'CONNECTING' ||
    ss === 'RECONNECTING' ||
    ss === 'OFFLINE'
  );
}

export function createAiIncidentManager({
  now = () => Date.now(),
  setTimeoutFn = (fn, ms) => setTimeout(fn, ms),
  clearTimeoutFn = (id) => clearTimeout(id),
  onAutoRetry = null,
  onSuspendProvider = null,
  onStateChange = null,
  isFirmwareRetryOwner = () => false,
  bannerDelayMs = RECOVERABLE_BANNER_DELAY_MS,
} = {}) {
  let activeIncident = null;
  let activeProviderContext = null;
  let activeDeviceContext = null;
  let activeModelContext = null;
  let retryTimer = null;
  let retryTimerIncidentKey = null;
  let bannerDelayTimer = null;
  let bannerDelayIncidentKey = null;
  let lastStandbyRecord = null; // { deviceId, provider, sessionEpoch, ts }
  const history = [];
  const historyByKey = new Map();

  function cancelRetryTimer() {
    if (retryTimer !== null) {
      clearTimeoutFn(retryTimer);
      retryTimer = null;
      retryTimerIncidentKey = null;
    }
  }

  function cancelBannerDelayTimer() {
    if (bannerDelayTimer !== null) {
      clearTimeoutFn(bannerDelayTimer);
      bannerDelayTimer = null;
      bannerDelayIncidentKey = null;
    }
  }

  function cancelAllTimers() {
    cancelRetryTimer();
    cancelBannerDelayTimer();
  }

  function emitChange(reason, extra = {}) {
    if (typeof onStateChange === 'function') {
      onStateChange(getSnapshot(), { reason, ...extra });
    }
  }

  function recordInHistory(entrySpec, ts, { dedupByKey = true } = {}) {
    if (dedupByKey) {
      const existing = historyByKey.get(entrySpec.key);
      if (existing) {
        existing.lastSeenAt = ts;
        existing.count += 1;
        existing.code = entrySpec.code;
        if (entrySpec.sanitizedDetail) {
          existing.sanitizedDetail = entrySpec.sanitizedDetail;
        }
        const idx = history.indexOf(existing);
        if (idx > 0) {
          history.splice(idx, 1);
          history.unshift(existing);
        }
        return existing;
      }
    }

    const entry = {
      key: entrySpec.key,
      deviceId: entrySpec.deviceId,
      provider: entrySpec.provider,
      model: entrySpec.model,
      category: entrySpec.category,
      code: entrySpec.code,
      blocking: Boolean(entrySpec.blocking),
      informative: Boolean(entrySpec.informative),
      sanitizedDetail: entrySpec.sanitizedDetail || '',
      firstSeenAt: ts,
      lastSeenAt: ts,
      count: 1,
    };
    history.unshift(entry);
    if (dedupByKey) {
      historyByKey.set(entry.key, entry);
    }
    if (history.length > MAX_HISTORY_ENTRIES) {
      const removed = history.pop();
      if (removed && historyByKey.get(removed.key) === removed) {
        historyByKey.delete(removed.key);
      }
    }
    return entry;
  }

  function scheduleBannerDelay(incident) {
    if (!incident || incident.bannerReady || incident.dismissed) return;
    if (bannerDelayTimer !== null && bannerDelayIncidentKey === incident.key) {
      // Un doublon ne repousse jamais l'échéance initiale
      return;
    }

    cancelBannerDelayTimer();
    const remainingMs = Math.max(0, incident.bannerEligibleAt - now());
    if (remainingMs === 0) {
      incident.bannerReady = true;
      return;
    }

    const targetKey = incident.key;
    bannerDelayIncidentKey = targetKey;
    bannerDelayTimer = setTimeoutFn(() => {
      bannerDelayTimer = null;
      bannerDelayIncidentKey = null;
      if (!activeIncident || activeIncident.key !== targetKey) return;
      if (activeIncident.bannerReady) return;
      activeIncident.bannerReady = true;
      emitChange('banner_delay_elapsed', { incidentKey: targetKey });
    }, remainingMs);
  }

  function scheduleNextTransientRetry(incident) {
    if (!incident || incident.blocking) return;
    // Ne jamais rejouer automatiquement une requête invalide (1007) ni une veille (1008)
    if (
      incident.category === AI_ERROR_CATEGORIES.INVALID_REQUEST ||
      incident.category === AI_ERROR_CATEGORIES.IDLE_STANDBY
    ) {
      return;
    }
    // Propriété unique : si le firmware gère lui-même les reprises, Studio n'ouvre pas de 2e boucle
    if (typeof isFirmwareRetryOwner === 'function' && isFirmwareRetryOwner()) {
      return;
    }
    if (incident.retryAttempts >= TRANSIENT_RETRY_DELAYS_MS.length) {
      incident.retryExhausted = true;
      incident.nextRetryAt = null;
      return;
    }
    // Une seule boucle de reprise à la fois, jamais de rafale ni de réinitialisation sur doublon
    if (retryTimer !== null && retryTimerIncidentKey === incident.key) {
      return;
    }

    cancelRetryTimer();
    const baseDelay = TRANSIENT_RETRY_DELAYS_MS[incident.retryAttempts];
    const providerDelayMs = incident.retryAfterSec ? incident.retryAfterSec * 1000 : 0;
    const delayMs = Math.max(baseDelay, providerDelayMs);
    incident.nextRetryAt = now() + delayMs;
    retryTimerIncidentKey = incident.key;

    const targetKey = incident.key;
    const targetProvider = incident.provider;

    retryTimer = setTimeoutFn(() => {
      retryTimer = null;
      retryTimerIncidentKey = null;
      if (!activeIncident || activeIncident.key !== targetKey) return;
      if (activeIncident.blocking) return;
      if (typeof isFirmwareRetryOwner === 'function' && isFirmwareRetryOwner()) return;

      activeIncident.retryAttempts += 1;
      activeIncident.nextRetryAt = null;
      const attemptNumber = activeIncident.retryAttempts;
      if (attemptNumber >= TRANSIENT_RETRY_DELAYS_MS.length) {
        activeIncident.retryExhausted = true;
      }

      emitChange('auto_retry_attempt', { attemptNumber, provider: targetProvider });

      if (typeof onAutoRetry === 'function') {
        try {
          onAutoRetry({
            provider: targetProvider,
            incidentKey: targetKey,
            attemptNumber,
            maxAttempts: TRANSIENT_RETRY_DELAYS_MS.length,
            manual: false,
          });
        } catch {
          // Ne jamais casser la boucle de gestion d'incidents
        }
      }
    }, delayMs);
  }

  function recordStandby({
    provider = 'gemini',
    model = '',
    deviceId = 'local',
    sessionEpoch = null,
    detail = 'WS CLOSE 1008: Session closed due to client inactivity',
  } = {}) {
    const ts = now();
    const safeDeviceId = String(deviceId || activeDeviceContext || 'local').trim() || 'local';
    const safeProvider = provider || activeProviderContext || 'gemini';
    const safeModel = String(model || activeModelContext || '').trim().toLowerCase() || 'default';

    // Dédupliquer les rappels d'une même fermeture sans fusionner deux sessions successives
    const isDup = Boolean(
      lastStandbyRecord &&
        lastStandbyRecord.deviceId === safeDeviceId &&
        lastStandbyRecord.provider === safeProvider &&
        ((sessionEpoch !== null &&
          sessionEpoch !== undefined &&
          lastStandbyRecord.sessionEpoch === sessionEpoch) ||
          ((sessionEpoch === null || sessionEpoch === undefined) &&
            ts - lastStandbyRecord.ts <= STANDBY_DEDUP_WINDOW_MS))
    );

    if (isDup) {
      return { handledAsAi: true, isStandby: true, isDuplicate: true, shouldShowBanner: false, incident: null };
    }

    lastStandbyRecord = {
      deviceId: safeDeviceId,
      provider: safeProvider,
      sessionEpoch: sessionEpoch ?? null,
      ts,
    };

    // Annuler toute reprise ou minuterie en attente pour cette session sans consommer d'essai
    cancelAllTimers();

    const epochTag = sessionEpoch !== null && sessionEpoch !== undefined ? `ep${sessionEpoch}` : `t${ts}`;
    recordInHistory(
      {
        key: `${safeDeviceId}|${safeProvider}|${safeModel}|idle_standby|${epochTag}`,
        deviceId: safeDeviceId,
        provider: safeProvider,
        model: safeModel,
        category: AI_ERROR_CATEGORIES.IDLE_STANDBY,
        code: 'WS 1008',
        blocking: false,
        informative: true,
        sanitizedDetail: detail,
      },
      ts,
      { dedupByKey: true }
    );

    emitChange('idle_standby', { provider: safeProvider, isDuplicate: false });
    return {
      handledAsAi: true,
      isStandby: true,
      ignoredStale: false,
      isDuplicate: false,
      shouldShowBanner: false,
      incident: null,
    };
  }

  function recordError(
    eventData,
    {
      eventType = 'error',
      activeProvider = null,
      model = '',
      deviceId = 'local',
      english = false,
      requestInterrupted = null,
      sessionEpoch = null,
    } = {}
  ) {
    const currentProvider = activeProvider || activeProviderContext || null;
    if (activeProvider) {
      activeProviderContext = activeProvider;
    }

    const safeDeviceId = String(deviceId || 'local').trim() || 'local';
    if (activeDeviceContext && activeDeviceContext !== safeDeviceId) {
      // Changement d'appareil : annuler les anciennes minuteries
      cancelAllTimers();
      activeIncident = null;
      lastStandbyRecord = null;
    }
    activeDeviceContext = safeDeviceId;

    const safeModel = String(model || '').trim().toLowerCase() || activeModelContext || 'default';
    if (model) {
      activeModelContext = safeModel;
    }

    const classified = classifyAiError(eventData, {
      eventType,
      activeProvider: currentProvider,
      model: safeModel,
      deviceId: safeDeviceId,
      english,
    });

    if (!classified) {
      return { handledAsAi: false, ignoredStale: false, isDuplicate: false, incident: null };
    }

    // Ignorer les événements tardifs d'un ancien fournisseur
    if (
      currentProvider &&
      classified.provider &&
      classified.provider !== 'unknown' &&
      classified.provider !== currentProvider
    ) {
      return { handledAsAi: true, ignoredStale: true, isDuplicate: false, incident: activeIncident };
    }

    const interrupted = Boolean(
      requestInterrupted !== null && requestInterrupted !== undefined
        ? requestInterrupted
        : eventData?.requestInterrupted
    );
    const evSessionEpoch = sessionEpoch ?? eventData?.sessionEpoch ?? null;

    // 1. Veille normale Gemini (1008 + motif explicite d'inactivité) au repos uniquement
    if (classified.category === AI_ERROR_CATEGORIES.IDLE_STANDBY) {
      if (!interrupted) {
        return recordStandby({
          provider: classified.provider,
          model: classified.model,
          deviceId: classified.deviceId,
          sessionEpoch: evSessionEpoch,
          detail: classified.sanitizedDetail,
        });
      }
      // Si une demande était en cours, ne jamais masquer l'interruption !
      classified.category = AI_ERROR_CATEGORIES.TRANSIENT;
      classified.incidentKey = `${classified.deviceId}|${classified.provider}|${classified.model}|transient`;
      classified.copy = buildAiIncidentCopy(AI_ERROR_CATEGORIES.TRANSIENT, classified.provider, { english });
    }

    const ts = now();
    recordInHistory(
      {
        key: classified.incidentKey,
        deviceId: classified.deviceId,
        provider: classified.provider,
        model: classified.model,
        category: classified.category,
        code: classified.code,
        blocking: classified.blocking,
        informative: false,
        sanitizedDetail: classified.sanitizedDetail,
      },
      ts
    );

    const immediateBanner = Boolean(classified.blocking || interrupted || bannerDelayMs <= 0);

    // Même incident déjà actif -> incrémentation silencieuse sans repousser l'échéance de 5 s
    if (activeIncident && activeIncident.key === classified.incidentKey) {
      activeIncident.count += 1;
      activeIncident.lastSeenAt = ts;
      activeIncident.code = classified.code;
      if (classified.sanitizedDetail) {
        activeIncident.sanitizedDetail = classified.sanitizedDetail;
      }
      if (interrupted) {
        activeIncident.requestInterrupted = true;
      }
      if (Number.isFinite(Number(eventData?.retryAttempt))) {
        activeIncident.retryAttempts = Math.max(activeIncident.retryAttempts, Number(eventData.retryAttempt));
      }
      if (eventData?.retryExhausted === true) {
        activeIncident.retryExhausted = true;
      }
      if (
        classified.retryAfterSec &&
        (!activeIncident.retryAfterSec || classified.retryAfterSec > activeIncident.retryAfterSec)
      ) {
        activeIncident.retryAfterSec = classified.retryAfterSec;
      }

      if (immediateBanner && !activeIncident.bannerReady) {
        cancelBannerDelayTimer();
        activeIncident.bannerReady = true;
      }

      if (activeIncident.blocking) {
        cancelRetryTimer();
        activeIncident.retrySuspended = true;
      } else if (!activeIncident.retryExhausted && retryTimer === null) {
        scheduleNextTransientRetry(activeIncident);
      }

      emitChange('duplicate_error', { isDuplicate: true });
      return {
        handledAsAi: true,
        ignoredStale: false,
        isDuplicate: true,
        shouldShowBanner: Boolean(!activeIncident.dismissed && activeIncident.bannerReady),
        incident: getActiveIncident(english),
      };
    }

    // Ne pas laisser un incident récupérable moins prioritaire écraser un incident bloquant actif
    if (activeIncident && activeIncident.blocking && !classified.blocking && activeIncident.provider === classified.provider) {
      emitChange('duplicate_error', { isDuplicate: true });
      return {
        handledAsAi: true,
        ignoredStale: false,
        isDuplicate: true,
        shouldShowBanner: Boolean(!activeIncident.dismissed && activeIncident.bannerReady),
        incident: getActiveIncident(english),
      };
    }

    // Nouvel incident (ou nouvelle cause distincte, ou erreur bloquante prioritaire)
    cancelAllTimers();
    const initialRetryAttempts = Number.isFinite(Number(eventData?.retryAttempt))
      ? Math.max(0, Number(eventData.retryAttempt))
      : 0;
    const initialRetryExhausted = Boolean(eventData?.retryExhausted === true);

    activeIncident = {
      key: classified.incidentKey,
      deviceId: classified.deviceId,
      provider: classified.provider,
      model: classified.model,
      category: classified.category,
      code: classified.code,
      blocking: classified.blocking,
      requestInterrupted: interrupted,
      sanitizedDetail: classified.sanitizedDetail,
      firstSeenAt: ts,
      lastSeenAt: ts,
      count: 1,
      dismissed: false,
      bannerReady: immediateBanner,
      bannerEligibleAt: immediateBanner ? ts : ts + bannerDelayMs,
      retryAttempts: initialRetryAttempts,
      retryExhausted: initialRetryExhausted,
      retrySuspended: classified.blocking || classified.category === AI_ERROR_CATEGORIES.INVALID_REQUEST,
      nextRetryAt: null,
      retryAfterSec: classified.retryAfterSec,
    };

    if (!activeIncident.bannerReady) {
      scheduleBannerDelay(activeIncident);
    }

    if (activeIncident.blocking) {
      if (typeof onSuspendProvider === 'function') {
        try {
          onSuspendProvider({
            provider: activeIncident.provider,
            category: activeIncident.category,
            incidentKey: activeIncident.key,
          });
        } catch {
          // ignore
        }
      }
    } else if (activeIncident.category !== AI_ERROR_CATEGORIES.INVALID_REQUEST) {
      scheduleNextTransientRetry(activeIncident);
    }

    emitChange('new_incident', { isDuplicate: false });
    return {
      handledAsAi: true,
      ignoredStale: false,
      isDuplicate: false,
      shouldShowBanner: Boolean(activeIncident.bannerReady),
      incident: getActiveIncident(english),
    };
  }

  function dismissActive() {
    if (!activeIncident || activeIncident.dismissed) return false;
    activeIncident.dismissed = true;
    cancelBannerDelayTimer();
    // Fermer la notification ne relance jamais rien
    emitChange('dismissed');
    return true;
  }

  function reopenActive() {
    if (!activeIncident || !activeIncident.dismissed) return false;
    activeIncident.dismissed = false;
    activeIncident.bannerReady = true;
    emitChange('reopened');
    return true;
  }

  function clearActiveIncident(reason = 'confirmed_success') {
    if (!activeIncident) {
      cancelAllTimers();
      return false;
    }
    cancelAllTimers();
    activeIncident = null;
    emitChange(reason);
    return true;
  }

  function handleConfirmedAiSuccess({ provider = null, source = 'session_ready' } = {}) {
    // Une nouvelle session prête réinitialise la déduplication de veille précédente
    lastStandbyRecord = null;
    if (!activeIncident) return false;
    // Vérifier que le succès concerne le fournisseur de l'incident actif
    if (
      provider &&
      activeIncident.provider &&
      activeIncident.provider !== 'unknown' &&
      provider !== activeIncident.provider
    ) {
      return false;
    }
    return clearActiveIncident(`recovered:${source}`);
  }

  function handleSessionChanged(data = {}, { activeProvider = null } = {}) {
    const evProvider = data?.provider || activeProvider || activeProviderContext;
    const ss = String(data?.sessionState || '').trim().toUpperCase();
    // ready=false, STANDBY, ERREUR, CONNEXION_SERVICE ne prouvent jamais une récupération
    if (data?.ready === false || data?.standby === true || isNonReadySessionState(ss)) {
      return false;
    }
    const isConfirmedReady = data?.ready === true || isConfirmedReadySessionState(ss);
    if (isConfirmedReady) {
      return handleConfirmedAiSuccess({ provider: evProvider, source: 'session_changed' });
    }
    return false;
  }

  function handleStatusChanged(data = {}, { activeProvider = null } = {}) {
    // Jamais de faux rétablissement sur Wi-Fi seul, USB seul, veille, STOP ou ready=false :
    // exiger état READY/PRET + session READY/PRET/CONNECTED + sans lastError + aiConnected !== false
    const st = String(data?.state || '').trim().toUpperCase();
    const ss = String(data?.sessionState || '').trim().toUpperCase();
    const hasErr = Boolean(String(data?.lastError || '').trim());
    const wifiOk = data?.wifiConnected !== false;
    const notStandby = !data?.standby && ss !== 'STANDBY';
    const aiConnectedOk = data?.aiConnected !== false && data?.ready !== false;
    if (
      (st === 'READY' || st === 'PRET' || st === 'PRÊT') &&
      isConfirmedReadySessionState(ss) &&
      !hasErr &&
      wifiOk &&
      notStandby &&
      aiConnectedOk
    ) {
      const evProvider = data?.provider || activeProvider || activeProviderContext;
      return handleConfirmedAiSuccess({ provider: evProvider, source: 'status_changed' });
    }
    return false;
  }

  function handleProviderSwitch(nextProvider) {
    if (!nextProvider) return;
    const prev = activeProviderContext;
    activeProviderContext = nextProvider;
    lastStandbyRecord = null;
    if (prev && prev !== nextProvider && activeIncident && activeIncident.provider === prev) {
      clearActiveIncident('provider_switched');
    } else if (prev && prev !== nextProvider) {
      cancelAllTimers();
    }
  }

  function handleConfigChanged({ provider = null, model = null } = {}) {
    const nextProv = provider || activeProviderContext;
    const nextModel = model ? String(model).trim().toLowerCase() : null;
    const provChanged = Boolean(nextProv && activeProviderContext && nextProv !== activeProviderContext);
    const modelChanged = Boolean(nextModel && activeModelContext && nextModel !== activeModelContext);
    if (nextProv) activeProviderContext = nextProv;
    if (nextModel) activeModelContext = nextModel;
    if (provChanged || modelChanged) {
      lastStandbyRecord = null;
      clearActiveIncident('config_changed');
    }
  }

  function handleCredentialsUpdated(provider) {
    lastStandbyRecord = null;
    if (!activeIncident) {
      cancelAllTimers();
      return;
    }
    if (!provider || activeIncident.provider === provider || activeIncident.provider === 'unknown') {
      clearActiveIncident('credentials_updated');
    }
  }

  function triggerManualRetry(retryFn) {
    lastStandbyRecord = null;
    if (!activeIncident) {
      if (typeof retryFn === 'function') return retryFn({ provider: activeProviderContext, manual: true });
      return false;
    }
    cancelRetryTimer();
    const targetProvider = activeIncident.provider;
    const targetKey = activeIncident.key;
    activeIncident.retryAttempts += 1;
    // Pour une erreur bloquante, on autorise UN essai contrôlé sans réamorcer de boucle auto
    if (!activeIncident.blocking) {
      activeIncident.retryExhausted = false;
    }
    emitChange('manual_retry', { provider: targetProvider, incidentKey: targetKey });
    if (typeof retryFn === 'function') {
      return retryFn({ provider: targetProvider, incidentKey: targetKey, manual: true });
    }
    return true;
  }

  function resetOnDisconnect() {
    cancelAllTimers();
    activeIncident = null;
    lastStandbyRecord = null;
    emitChange('disconnect');
  }

  function clearHistory() {
    history.length = 0;
    historyByKey.clear();
    lastStandbyRecord = null;
  }

  function getActiveIncident(english = false) {
    if (!activeIncident) return null;
    return {
      ...activeIncident,
      copy: buildAiIncidentCopy(activeIncident.category, activeIncident.provider, {
        english,
        retryExhausted: activeIncident.retryExhausted,
      }),
    };
  }

  function getHistory() {
    return history.map((item) => ({ ...item }));
  }

  function getSnapshot(english = false) {
    const inc = getActiveIncident(english);
    return {
      activeIncident: inc,
      bannerVisible: Boolean(inc && !inc.dismissed && inc.bannerReady),
      history: getHistory(),
    };
  }

  function isBlockedForProvider(provider) {
    if (!activeIncident || !activeIncident.blocking) return false;
    if (!provider) return true;
    return activeIncident.provider === provider || activeIncident.provider === 'unknown';
  }

  return {
    recordError,
    recordStandby,
    dismissActive,
    reopenActive,
    clearActiveIncident,
    handleConfirmedAiSuccess,
    handleSessionChanged,
    handleStatusChanged,
    handleProviderSwitch,
    handleConfigChanged,
    handleCredentialsUpdated,
    triggerManualRetry,
    resetOnDisconnect,
    clearHistory,
    getActiveIncident,
    getHistory,
    getSnapshot,
    isBlockedForProvider,
  };
}
