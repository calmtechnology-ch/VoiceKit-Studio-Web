/**
 * Contrôleur centralisé de synchronisation et de sauvegarde automatique (v0.5.0).
 *
 * Responsabilités :
 * - Validation locale préalable (validateConfig)
 * - Regroupement (coalescing) des modifications successives avec debounce configurable
 * - Une seule opération apply_config en vol à la fois
 * - Détection des modifications identiques (aucun envoi ni écriture flash inutile)
 * - Sauvegarde automatique temporisée (~2 secondes après la dernière modification) lorsque autoSaveEnabled=true
 * - Confirmation de sauvegarde UNIQUEMENT après confirmation réelle du CoreS3 (resp.ok && resp.data.persisted)
 * - Protection contre les sauvegardes concurrentes, réponses tardives et changements rapides
 * - Différé automatique pendant une interaction vocale active
 * - Conservation intégrale du brouillon local en cas d'erreur ou de déconnexion (sans secrets)
 */

import {
  cloneConfig,
  computeConfigPatch,
  configsEqual,
  doesPatchRequireReconnect,
  stripSecretsAndUnknownFields,
  validateConfig,
} from './configuration.js';

export function createConfigSyncController({
  serial,
  getState,
  onSyncStateChange = () => {},
  onAppliedConfig = () => {},
  onSavedConfig = () => {},
  onDeviceStatus = () => {},
  onPromptRequiresReboot = () => {},
  onNotice = () => {},
  onLog = () => {},
  defaultDebounceMs = 220,
  autoSaveEnabled = false,
  autoSaveDelayMs = 2000,
} = {}) {
  let phase = 'idle'; // 'idle' | 'debouncing' | 'sending' | 'reconnecting' | 'recovering' | 'deferred' | 'error'
  let lastCommandStage = 'idle';
  let lastError = '';
  let canRetry = false;

  // État de sauvegarde automatique v0.5.0
  // 'idle' | 'modifying' | 'saving' | 'saved' | 'error' | 'disconnected_unsaved'
  let autoSavePhase = 'idle';
  let autoSaveError = '';
  let autoSaveTimer = null;
  let saveInFlight = false;
  let pendingSaveFollowUp = false;
  let deferredSavePending = false;
  let saveGeneration = 0;

  let debounceTimer = null;
  let inFlight = false;
  let pendingFollowUp = false;
  let deferredPending = false;
  let generation = 0;

  function setSyncState(nextPhase, extra = {}) {
    phase = nextPhase;
    if (extra.stage !== undefined) lastCommandStage = extra.stage;
    if (extra.error !== undefined) lastError = extra.error;
    if (extra.canRetry !== undefined) canRetry = Boolean(extra.canRetry);
    if (extra.autoSavePhase !== undefined) autoSavePhase = extra.autoSavePhase;
    if (extra.autoSaveError !== undefined) autoSaveError = extra.autoSaveError;
    onSyncStateChange(getSyncState());
  }

  function getSyncState() {
    return {
      phase,
      stage: lastCommandStage,
      error: lastError,
      canRetry: Boolean(canRetry || autoSavePhase === 'error'),
      inFlight,
      deferredPending,
      autoSavePhase,
      autoSaveError,
      saveInFlight,
    };
  }

  function isVoiceInteractionBusy(state) {
    if (!state) return false;
    if (state.voicePreviewPhase && state.voicePreviewPhase !== 'idle') return true;
    const ds = state.deviceStatus;
    if (!ds) return false;
    return ds.state === 'LISTENING' || ds.state === 'PROCESSING' || ds.state === 'SPEAKING' || Boolean(ds.audioPlaying);
  }

  function clearAutoSaveTimer() {
    if (autoSaveTimer) {
      clearTimeout(autoSaveTimer);
      autoSaveTimer = null;
    }
  }

  function cancelPending() {
    if (debounceTimer) {
      clearTimeout(debounceTimer);
      debounceTimer = null;
    }
    clearAutoSaveTimer();
    pendingFollowUp = false;
    deferredPending = false;
    pendingSaveFollowUp = false;
    deferredSavePending = false;
    generation += 1;
    saveGeneration += 1;
    if (!inFlight && !saveInFlight) {
      setSyncState('idle', { stage: 'idle', error: '', canRetry: false, autoSavePhase: 'idle', autoSaveError: '' });
    }
  }

  function resetOnDisconnect() {
    const state = getState();
    const hadUnsaved = Boolean(
      autoSaveEnabled &&
        (autoSaveTimer ||
          saveInFlight ||
          inFlight ||
          debounceTimer ||
          autoSavePhase === 'modifying' ||
          autoSavePhase === 'saving' ||
          (state?.draftConfig && state?.savedConfig && !configsEqual(state.draftConfig, state.savedConfig)))
    );

    if (debounceTimer) {
      clearTimeout(debounceTimer);
      debounceTimer = null;
    }
    clearAutoSaveTimer();
    inFlight = false;
    saveInFlight = false;
    pendingFollowUp = false;
    deferredPending = false;
    pendingSaveFollowUp = false;
    deferredSavePending = false;
    generation += 1;
    saveGeneration += 1;

    setSyncState('idle', {
      stage: 'disconnected',
      error: '',
      canRetry: false,
      autoSavePhase: hadUnsaved ? 'disconnected_unsaved' : 'idle',
      autoSaveError: hadUnsaved ? 'CoreS3 déconnecté avant la fin de l’enregistrement.' : '',
    });
  }

  /**
   * Planifie l'écriture persistante (save_config) après la temporisation autoSaveDelayMs,
   * uniquement si autoSaveEnabled est actif et si une différence réelle existe avec savedConfig.
   */
  function scheduleAutoSave({ delayMs = autoSaveDelayMs } = {}) {
    if (!autoSaveEnabled) return { scheduled: false, reason: 'DISABLED' };
    clearAutoSaveTimer();

    const state = getState();
    if (!state || state.connectionState !== 'connected') {
      return { scheduled: false, reason: 'DISCONNECTED' };
    }
    if (state.conflictSuspended) {
      return { scheduled: false, reason: 'CONFLICT_SUSPENDED' };
    }

    // Ne jamais écrire en flash si aucune valeur n'a réellement changé par rapport à la sauvegarde
    if (state.savedConfig && configsEqual(state.draftConfig, state.savedConfig)) {
      deferredSavePending = false;
      pendingSaveFollowUp = false;
      setSyncState(phase, { autoSavePhase: 'saved', autoSaveError: '' });
      return { scheduled: false, reason: 'NO_CHANGES_TO_SAVE' };
    }

    if (saveInFlight) {
      pendingSaveFollowUp = true;
      setSyncState(phase, { autoSavePhase: 'modifying', autoSaveError: '' });
      return { scheduled: true, queued: true };
    }

    setSyncState(phase, { autoSavePhase: 'modifying', autoSaveError: '' });
    if (delayMs <= 0) {
      flushAutoSaveNow();
      return { scheduled: true, immediate: true };
    }

    autoSaveTimer = setTimeout(() => {
      autoSaveTimer = null;
      flushAutoSaveNow();
    }, delayMs);
    return { scheduled: true };
  }

  async function flushAutoSaveNow() {
    clearAutoSaveTimer();
    if (!autoSaveEnabled) return { ok: false, reason: 'DISABLED' };

    const state = getState();
    if (!state || state.connectionState !== 'connected') {
      return { ok: false, reason: 'DISCONNECTED' };
    }
    if (state.conflictSuspended) {
      return { ok: false, reason: 'CONFLICT_SUSPENDED' };
    }
    if (inFlight || debounceTimer) {
      // Un apply_config est encore en cours : la sauvegarde sera replanifiée à sa fin
      pendingSaveFollowUp = true;
      return { ok: false, reason: 'APPLY_IN_PROGRESS' };
    }
    if (isVoiceInteractionBusy(state)) {
      deferredSavePending = true;
      return { ok: false, reason: 'DEFERRED_VOICE' };
    }
    if (saveInFlight) {
      pendingSaveFollowUp = true;
      return { ok: false, reason: 'SAVE_IN_FLIGHT' };
    }

    const targetDraft = cloneConfig(state.draftConfig);
    const check = validateConfig(targetDraft, state.voiceCatalog);
    if (!check.valid) {
      const errMsg = check.errors.join(' ');
      setSyncState(phase, { autoSavePhase: 'error', autoSaveError: errMsg, canRetry: false });
      return { ok: false, reason: 'INVALID_CONFIG' };
    }

    // Double vérification : éviter toute écriture flash inutile
    if (state.savedConfig && configsEqual(targetDraft, state.savedConfig)) {
      setSyncState(phase, { autoSavePhase: 'saved', autoSaveError: '' });
      return { ok: true, skipped: true };
    }

    saveInFlight = true;
    pendingSaveFollowUp = false;
    deferredSavePending = false;
    const reqSaveGen = ++saveGeneration;

    setSyncState(phase, { autoSavePhase: 'saving', autoSaveError: '' });

    try {
      const resp = await serial.saveConfig(targetDraft);

      if (reqSaveGen !== saveGeneration) {
        return { ok: false, reason: 'STALE' };
      }

      if (!resp || !resp.ok || resp.data?.persisted !== true) {
        const errMsg = resp?.message || "Échec de l'enregistrement sur le CoreS3.";
        setSyncState(phase, {
          autoSavePhase: 'error',
          autoSaveError: errMsg,
          canRetry: true,
        });
        onLog('error', 'AutoSave', errMsg);
        return { ok: false, reason: 'SAVE_REJECTED' };
      }

      const saved = stripSecretsAndUnknownFields(resp.data.saved || targetDraft);
      onSavedConfig(saved, { promptRequiresReboot: Boolean(resp.data?.promptRequiresReboot) });
      if (resp.data?.promptRequiresReboot) {
        onPromptRequiresReboot(true);
      }

      // Vérifier si l'utilisateur a modifié le brouillon pendant le save_config
      const latestState = getState();
      if (latestState?.draftConfig && !configsEqual(latestState.draftConfig, saved)) {
        pendingSaveFollowUp = true;
        setSyncState(phase, { autoSavePhase: 'modifying', autoSaveError: '' });
      } else {
        setSyncState(phase, { autoSavePhase: 'saved', autoSaveError: '', canRetry: false });
      }
      onLog('info', 'AutoSave', 'Configuration enregistrée automatiquement sur le CoreS3.');
      return { ok: true, saved };
    } catch (err) {
      if (reqSaveGen !== saveGeneration) {
        return { ok: false, reason: 'STALE' };
      }
      const stillConnected = getState()?.connectionState === 'connected';
      const errMsg = err?.message || "Échec de l'enregistrement sur le CoreS3.";
      setSyncState(phase, {
        autoSavePhase: stillConnected ? 'error' : 'disconnected_unsaved',
        autoSaveError: errMsg,
        canRetry: stillConnected,
      });
      onLog('error', 'AutoSave', errMsg);
      return { ok: false, reason: 'SAVE_ERROR' };
    } finally {
      saveInFlight = false;
      if (pendingSaveFollowUp && !inFlight && !debounceTimer && getState()?.connectionState === 'connected') {
        pendingSaveFollowUp = false;
        scheduleAutoSave({ delayMs: autoSaveDelayMs });
      }
    }
  }

  /**
   * Planifie l'application automatique du draftConfig actuel sur le CoreS3 (RAM)
   * puis la sauvegarde persistante temporisée si autoSaveEnabled=true.
   */
  function scheduleApply({ debounceMs = defaultDebounceMs, immediate = false } = {}) {
    const state = getState();
    if (!state || state.connectionState !== 'connected') {
      return { scheduled: false, reason: 'DISCONNECTED' };
    }
    if (state.conflictSuspended) {
      return { scheduled: false, reason: 'CONFLICT_SUSPENDED' };
    }

    const check = validateConfig(state.draftConfig, state.voiceCatalog);
    if (!check.valid) {
      const errMsg = check.errors.join(' ');
      setSyncState('error', { stage: 'rejected', error: errMsg, canRetry: false });
      onNotice('error', errMsg, 0);
      return { scheduled: false, reason: 'INVALID_CONFIG', errors: check.errors };
    }

    // Toute nouvelle modification annule un timer de sauvegarde en attente
    clearAutoSaveTimer();

    // Détection de modification identique
    if (state.appliedConfig && configsEqual(state.draftConfig, state.appliedConfig)) {
      if (debounceTimer) {
        clearTimeout(debounceTimer);
        debounceTimer = null;
      }
      pendingFollowUp = false;
      deferredPending = false;
      if (phase === 'error' || phase === 'debouncing' || phase === 'deferred') {
        setSyncState('idle', { stage: 'applied', error: '', canRetry: false });
      }
      // Si la valeur correspond déjà à savedConfig, annuler aussi toute sauvegarde en attente
      if (autoSaveEnabled) {
        if (state.savedConfig && configsEqual(state.draftConfig, state.savedConfig)) {
          deferredSavePending = false;
          pendingSaveFollowUp = false;
          if (autoSavePhase === 'modifying' || autoSavePhase === 'error') {
            setSyncState(phase, { autoSavePhase: 'saved', autoSaveError: '' });
          }
        } else {
          scheduleAutoSave();
        }
      }
      return { scheduled: false, reason: 'UNCHANGED' };
    }

    // Si une interaction vocale est active, différer les modifications incompatibles
    const patch = computeConfigPatch(state.draftConfig, state.appliedConfig);
    const requiresReconnect = doesPatchRequireReconnect(patch, state.appliedConfig);
    if (isVoiceInteractionBusy(state) && requiresReconnect) {
      deferredPending = true;
      setSyncState('deferred', {
        stage: 'idle',
        error: '',
        canRetry: false,
        ...(autoSaveEnabled ? { autoSavePhase: 'modifying', autoSaveError: '' } : {}),
      });
      onNotice('info', 'Modification mise en attente jusqu’à la fin de la conversation en cours.', 4000);
      return { scheduled: true, deferred: true };
    }

    if (inFlight) {
      pendingFollowUp = true;
      if (autoSaveEnabled) {
        setSyncState(phase, { autoSavePhase: 'modifying', autoSaveError: '' });
      }
      return { scheduled: true, queued: true };
    }

    if (debounceTimer) {
      clearTimeout(debounceTimer);
      debounceTimer = null;
    }

    if (immediate || debounceMs <= 0) {
      flushNow();
      return { scheduled: true, immediate: true };
    }

    setSyncState('debouncing', {
      stage: 'idle',
      error: '',
      canRetry: false,
      ...(autoSaveEnabled ? { autoSavePhase: 'modifying', autoSaveError: '' } : {}),
    });
    debounceTimer = setTimeout(() => {
      debounceTimer = null;
      flushNow();
    }, debounceMs);
    return { scheduled: true };
  }

  async function recoverAfterTimeout(expectedDraft, reqGen) {
    const state = getState();
    if (!state || state.connectionState !== 'connected' || !serial.isConnected?.()) {
      setSyncState('idle', { stage: 'disconnected', error: '', canRetry: false });
      return { recovered: false, reason: 'DISCONNECTED' };
    }

    setSyncState('recovering', { stage: 'response_lost', error: '', canRetry: false });
    onLog('warn', 'Sync', 'Réponse apply_config expirée : vérification de l’état réel du CoreS3…');

    try {
      const [statusResp, cfgResp] = await Promise.all([
        serial.getStatus().catch(() => null),
        serial.getConfig().catch(() => null),
      ]);

      if (reqGen !== generation) {
        return { recovered: false, reason: 'STALE' };
      }

      if (statusResp?.ok && statusResp.data) {
        onDeviceStatus(statusResp.data);
      }

      if (cfgResp?.ok && cfgResp.data?.active) {
        const remoteActive = stripSecretsAndUnknownFields(cfgResp.data.active);
        onAppliedConfig(remoteActive);

        if (configsEqual(remoteActive, expectedDraft)) {
          onLog('info', 'Sync', 'Configuration confirmée active sur le CoreS3 après vérification.');
          setSyncState('idle', { stage: 'applied', error: '', canRetry: false });
          if (autoSaveEnabled) {
            scheduleAutoSave();
          } else {
            onNotice('success', 'Modifications actives sur le CoreS3.', 3500);
          }
          return { recovered: true };
        }
      }

      const msg = 'Votre CoreS3 n’a pas confirmé la modification. Réessayez.';
      setSyncState('error', {
        stage: 'response_lost',
        error: msg,
        canRetry: true,
        ...(autoSaveEnabled ? { autoSavePhase: 'error', autoSaveError: msg } : {}),
      });
      onNotice('error', msg, 0);
      return { recovered: false, reason: 'MISMATCH' };
    } catch {
      const msg = 'Impossible de vérifier la synchronisation avec votre CoreS3.';
      setSyncState('error', {
        stage: 'response_lost',
        error: msg,
        canRetry: true,
        ...(autoSaveEnabled ? { autoSavePhase: 'error', autoSaveError: msg } : {}),
      });
      onNotice('error', msg, 0);
      return { recovered: false, reason: 'RECOVERY_FAILED' };
    }
  }

  async function flushNow() {
    if (debounceTimer) {
      clearTimeout(debounceTimer);
      debounceTimer = null;
    }

    const state = getState();
    if (!state || state.connectionState !== 'connected') {
      setSyncState('idle', { stage: 'disconnected', error: '', canRetry: false });
      return { ok: false, reason: 'DISCONNECTED' };
    }
    if (state.conflictSuspended) {
      return { ok: false, reason: 'CONFLICT_SUSPENDED' };
    }

    if (inFlight) {
      pendingFollowUp = true;
      return { ok: false, reason: 'IN_FLIGHT' };
    }

    const desiredDraft = cloneConfig(state.draftConfig);
    const check = validateConfig(desiredDraft, state.voiceCatalog);
    if (!check.valid) {
      const errMsg = check.errors.join(' ');
      setSyncState('error', { stage: 'rejected', error: errMsg, canRetry: false });
      onNotice('error', errMsg, 0);
      return { ok: false, reason: 'INVALID_CONFIG' };
    }

    if (state.appliedConfig && configsEqual(desiredDraft, state.appliedConfig)) {
      setSyncState('idle', { stage: 'applied', error: '', canRetry: false });
      if (autoSaveEnabled) scheduleAutoSave();
      return { ok: true, skipped: true };
    }

    const patch = computeConfigPatch(desiredDraft, state.appliedConfig);
    if (Object.keys(patch).length === 0) {
      setSyncState('idle', { stage: 'applied', error: '', canRetry: false });
      if (autoSaveEnabled) scheduleAutoSave();
      return { ok: true, skipped: true };
    }

    const expectsReconnect = doesPatchRequireReconnect(patch, state.appliedConfig);
    if (isVoiceInteractionBusy(state) && expectsReconnect) {
      deferredPending = true;
      setSyncState('deferred', { stage: 'idle', error: '', canRetry: false });
      return { ok: false, reason: 'DEFERRED' };
    }

    inFlight = true;
    pendingFollowUp = false;
    deferredPending = false;
    clearAutoSaveTimer();
    const reqGen = ++generation;

    setSyncState(expectsReconnect ? 'reconnecting' : 'sending', {
      stage: 'sent',
      error: '',
      canRetry: false,
      ...(autoSaveEnabled ? { autoSavePhase: 'modifying', autoSaveError: '' } : {}),
    });

    try {
      const resp = await serial.applyConfig(patch, { expectsReconnect });

      if (reqGen !== generation) {
        return { ok: false, reason: 'STALE' };
      }

      if (!resp || !resp.ok) {
        const errMsg = resp?.message || resp?.error || "Échec d'application sur le CoreS3.";
        const retryable = resp?.error === 'BUSY' || resp?.error === 'RECONNECT_TIMEOUT';
        setSyncState('error', {
          stage: 'rejected',
          error: errMsg,
          canRetry: retryable,
          ...(autoSaveEnabled ? { autoSavePhase: 'error', autoSaveError: errMsg } : {}),
        });
        onNotice('error', errMsg, 0);
        return { ok: false, reason: resp?.error || 'REJECTED' };
      }

      if (resp.data?.active) {
        onAppliedConfig(stripSecretsAndUnknownFields(resp.data.active));
      }
      if (resp.data?.promptRequiresReboot) {
        onPromptRequiresReboot(true);
      }

      if (resp.data?.async) {
        setSyncState('reconnecting', { stage: 'applying', error: '', canRetry: false });
        if (!autoSaveEnabled) {
          onNotice('info', 'Reconnexion de l’assistant en cours…', 4500);
        }
      } else {
        setSyncState('idle', { stage: 'applied', error: '', canRetry: false });
        if (!autoSaveEnabled) {
          onNotice('success', 'Modifications actives sur le CoreS3.', 3000);
        }
      }

      // En mode v0.5.0 : programmer la sauvegarde persistante temporisée (2 s) après confirmation d'apply_config
      if (autoSaveEnabled) {
        scheduleAutoSave();
      }

      return { ok: true, async: Boolean(resp.data?.async) };
    } catch (err) {
      if (reqGen !== generation) {
        return { ok: false, reason: 'STALE' };
      }

      const isTimeout = err?.code === 'COMMAND_TIMEOUT' || /Délai dépassé/i.test(String(err?.message));
      if (isTimeout) {
        const rec = await recoverAfterTimeout(desiredDraft, reqGen);
        return { ok: rec.recovered, recovered: rec.recovered, reason: rec.recovered ? 'RECOVERED' : 'TIMEOUT' };
      }

      const errMsg = err?.message || 'Erreur de communication USB avec le CoreS3.';
      const stillConnected = getState()?.connectionState === 'connected';
      setSyncState(stillConnected ? 'error' : 'idle', {
        stage: stillConnected ? 'response_lost' : 'disconnected',
        error: stillConnected ? errMsg : '',
        canRetry: stillConnected,
        ...(autoSaveEnabled
          ? {
              autoSavePhase: stillConnected ? 'error' : 'disconnected_unsaved',
              autoSaveError: errMsg,
            }
          : {}),
      });
      if (stillConnected) {
        onNotice('error', errMsg, 0);
      }
      return { ok: false, reason: 'ERROR' };
    } finally {
      inFlight = false;
      if (pendingFollowUp && getState()?.connectionState === 'connected') {
        pendingFollowUp = false;
        scheduleApply({ debounceMs: 80 });
      }
    }
  }

  function notifyDeviceEvent(ev, data = {}) {
    const state = getState();

    if (ev === 'config_applied') {
      if (phase === 'reconnecting' || phase === 'sending' || phase === 'error') {
        setSyncState('idle', { stage: 'applied', error: '', canRetry: false });
      }
      return;
    }

    if (ev === 'session_changed' && data.ready === true && phase === 'reconnecting') {
      setSyncState('idle', { stage: 'applied', error: '', canRetry: false });
      return;
    }

    if (ev === 'status_changed' && data.state === 'READY') {
      if (phase === 'reconnecting') {
        setSyncState('idle', { stage: 'applied', error: '', canRetry: false });
      }
      if (deferredPending && !inFlight && state?.connectionState === 'connected') {
        deferredPending = false;
        scheduleApply({ debounceMs: 100 });
        return;
      }
      if (deferredSavePending && !saveInFlight && !inFlight && state?.connectionState === 'connected') {
        deferredSavePending = false;
        scheduleAutoSave({ delayMs: 400 });
      }
      return;
    }

    if (ev === 'audio_finished' && deferredSavePending && !saveInFlight && !inFlight && state?.connectionState === 'connected') {
      deferredSavePending = false;
      scheduleAutoSave({ delayMs: 400 });
      return;
    }

    if (ev === 'error' && (data.code === 'RECONNECT_TIMEOUT' || data.code === 'PROFILE_APPLY_FAILED')) {
      setSyncState('error', {
        stage: 'rejected',
        error: data.message || 'Échec de synchronisation sur le CoreS3.',
        canRetry: true,
        ...(autoSaveEnabled ? { autoSavePhase: 'error', autoSaveError: data.message || '' } : {}),
      });
    }
  }

  function notifyLateResponse({ cmd, msg }) {
    if (cmd !== 'apply_config' || !msg) return;
    if (msg.ok && msg.data?.active) {
      const remoteActive = stripSecretsAndUnknownFields(msg.data.active);
      onAppliedConfig(remoteActive);
      const st = getState();
      if (st?.draftConfig && configsEqual(st.draftConfig, remoteActive)) {
        setSyncState('idle', { stage: 'applied', error: '', canRetry: false });
        if (autoSaveEnabled) {
          scheduleAutoSave();
        } else {
          onNotice('success', 'Réponse tardive reçue : configuration synchronisée.', 3500);
        }
      }
    }
  }

  async function retry() {
    canRetry = false;
    lastError = '';
    const state = getState();
    if (
      autoSaveEnabled &&
      autoSavePhase === 'error' &&
      state?.appliedConfig &&
      configsEqual(state.draftConfig, state.appliedConfig)
    ) {
      return flushAutoSaveNow();
    }
    return flushNow();
  }

  return {
    scheduleApply,
    scheduleAutoSave,
    flushNow,
    flushAutoSaveNow,
    retry,
    cancelPending,
    resetOnDisconnect,
    notifyDeviceEvent,
    notifyLateResponse,
    getSyncState,
  };
}
