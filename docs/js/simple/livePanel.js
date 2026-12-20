/**
 * Panneau CoreS3 en direct pour VoiceKit Studio v0.3.0.
 * Alimenté exclusivement par l'état réel du matériel (deviceStatus, voicePreviewPhase,
 * syncState, getContextualButtonSpec, computeConfigActionStates).
 * Aucune simulation ni bouton Essayer.
 */

import {
  CONFIG_STATUS_META,
  computeConfigActionStates,
  computeSyncStatus,
  getContextualButtonSpec,
  normalizeProvider,
} from '../configuration.js';
import { formatProviderName, formatVoiceDisplayName } from './capabilityResolver.js';

const DEVICE_WAVE_HEIGHTS = [7, 14, 25, 12, 31, 40, 20, 11, 30, 18, 9, 16, 7];

function normalizeTutoiement(text) {
  return String(text || '').replace(/Touchez PARLER pour dialoguer/gi, 'Touche PARLER pour dialoguer');
}

export function mapRealHardwareState(state) {
  const connected = state.connectionState === 'connected';
  const ds = state.deviceStatus;
  const previewPhase = state.voicePreviewPhase || 'idle';

  if (state.flashingActive) {
    return {
      code: 'FLASHING',
      label: 'Flashage',
      screenLabel: 'Installation…',
      summary: 'Installation du firmware en cours sur ton CoreS3. Ne débranche pas le câble USB.',
      isLiveWave: false,
      isError: false,
    };
  }

  if (state.connectionState === 'connecting') {
    return {
      code: 'CONNECTING',
      label: 'Connexion',
      screenLabel: 'Connexion…',
      summary: 'Connexion USB au CoreS3 en cours…',
      isLiveWave: false,
      isError: false,
    };
  }

  if (!connected || !ds) {
    return {
      code: 'OFFLINE',
      label: 'Déconnecté',
      screenLabel: 'Hors ligne',
      summary: 'CoreS3 déconnecté. Prépare tes réglages localement ou connecte le CoreS3 en USB.',
      isLiveWave: false,
      isError: false,
    };
  }

  if (previewPhase === 'preparing') {
    const isReconnecting = ds.state === 'AI_CONNECTING' || ds.state === 'WIFI_CONNECTING';
    return {
      code: isReconnecting ? 'RECONNECTING' : 'PREPARING',
      label: isReconnecting ? 'Connexion' : 'Préparation',
      screenLabel: isReconnecting ? 'Connexion…' : 'Préparation…',
      summary: isReconnecting
        ? 'Connexion au fournisseur IA pour préparer la voix sur le CoreS3…'
        : 'Préparation de la voix sur le CoreS3…',
      isLiveWave: false,
      isError: false,
    };
  }

  if (previewPhase === 'speaking' || ds.state === 'SPEAKING' || ds.audioPlaying) {
    return {
      code: 'SPEAKING',
      label: 'Réponse',
      screenLabel: 'Réponse',
      summary: normalizeTutoiement(ds.infoLine) || 'Ton assistant te répond sur le haut-parleur du CoreS3.',
      isLiveWave: true,
      isError: false,
    };
  }

  switch (ds.state) {
    case 'READY':
      return {
        code: 'READY',
        label: 'Prêt',
        screenLabel: 'Prêt',
        summary: normalizeTutoiement(ds.infoLine) || 'CoreS3 prêt. Touche PARLER pour dialoguer.',
        isLiveWave: false,
        isError: false,
      };
    case 'LISTENING':
      return {
        code: 'LISTENING',
        label: 'Écoute',
        screenLabel: 'Écoute…',
        summary: 'Ton CoreS3 t’écoute. Parle puis touche TERMINER.',
        isLiveWave: true,
        isError: false,
      };
    case 'PROCESSING':
      return {
        code: 'PROCESSING',
        label: 'Traitement',
        screenLabel: 'Traitement…',
        summary: 'Ton assistant prépare sa réponse…',
        isLiveWave: false,
        isError: false,
      };
    case 'WIFI_CONNECTING':
    case 'AI_CONNECTING':
    case 'BOOTING':
      return {
        code: 'RECONNECTING',
        label: 'Reconnexion',
        screenLabel: 'Connexion…',
        summary: normalizeTutoiement(ds.infoLine) || 'Connexion réseau ou session IA en cours sur le CoreS3…',
        isLiveWave: false,
        isError: false,
      };
    case 'ERROR':
      return {
        code: 'ERROR',
        label: 'Erreur',
        screenLabel: 'Erreur',
        summary: normalizeTutoiement(ds.lastError || ds.infoLine) || 'Erreur signalée par le CoreS3.',
        isLiveWave: false,
        isError: true,
      };
    default:
      return {
        code: 'OFFLINE',
        label: 'Déconnecté',
        screenLabel: ds.stateLabel || 'Hors ligne',
        summary: normalizeTutoiement(ds.infoLine) || 'CoreS3 indisponible.',
        isLiveWave: false,
        isError: false,
      };
  }
}

export function ensureWaveBars(container, heights = DEVICE_WAVE_HEIGHTS) {
  if (!container || container.childElementCount === heights.length) return;
  container.replaceChildren();
  for (const h of heights) {
    const bar = document.createElement('i');
    bar.style.height = `${h}px`;
    container.appendChild(bar);
  }
}

export function renderSimpleLivePanel(state, elements) {
  if (!elements) return;
  const connected = state.connectionState === 'connected' && !state.flashingActive;
  const ds = state.deviceStatus;
  const hw = mapRealHardwareState(state);
  const syncPhase = state.syncState?.phase || 'idle';

  const syncStatus = computeSyncStatus({
    connected,
    draftConfig: state.draftConfig,
    appliedConfig: state.appliedConfig,
    savedConfig: state.savedConfig,
    syncUncertain: Boolean(state.syncUncertain),
    syncPhase,
    promptRequiresReboot: Boolean(state.promptRequiresReboot),
  });
  const syncMeta = CONFIG_STATUS_META[syncStatus] || CONFIG_STATUS_META.offline;

  if (elements.stateBadge) {
    elements.stateBadge.textContent = hw.label;
    elements.stateBadge.dataset.state = hw.code.toLowerCase();
  }

  if (elements.syncBadge) {
    elements.syncBadge.textContent = syncMeta.label;
    elements.syncBadge.dataset.sync = syncStatus;
  }

  if (elements.summaryEl) {
    elements.summaryEl.textContent = hw.summary;
    elements.summaryEl.classList.toggle('is-error', hw.isError);
  }

  // Bouton vocal principal (strictement getContextualButtonSpec)
  const btnSpec = getContextualButtonSpec({
    connected,
    deviceStatus: ds,
    voicePreviewPhase: state.voicePreviewPhase || 'idle',
  });

  if (elements.mainVoiceBtn) {
    elements.mainVoiceBtn.textContent = btnSpec.label;
    elements.mainVoiceBtn.disabled = !btnSpec.enabled;
    elements.mainVoiceBtn.dataset.tone = btnSpec.tone;
    elements.mainVoiceBtn.dataset.ctxAction = btnSpec.action || '';
  }

  // Commandes globales de configuration : Enregistrer + Restaurer uniquement (aucun bouton Essayer)
  const actions = computeConfigActionStates({
    connected,
    draftConfig: state.draftConfig,
    appliedConfig: state.appliedConfig,
    savedConfig: state.savedConfig,
    syncUncertain: Boolean(state.syncUncertain),
    syncPhase,
  });

  if (elements.btnSave) {
    elements.btnSave.disabled = !actions.canSave || Boolean(state.configBusy);
  }
  if (elements.btnRestore) {
    elements.btnRestore.disabled = !actions.canRestore || Boolean(state.configBusy);
    elements.btnRestore.title = actions.restoreReason;
  }
  if (elements.btnRetry) {
    const showRetry = Boolean(connected && state.syncState?.canRetry);
    elements.btnRetry.hidden = !showRetry;
    elements.btnRetry.disabled = !showRetry || Boolean(state.configBusy);
  }

  // Message contextuel (alerte / statut discret)
  if (elements.infoEl) {
    elements.infoEl.textContent = state.simpleNotice || '';
    elements.infoEl.dataset.tone = state.simpleNoticeTone || 'info';
  }

  // Représentation graphique du CoreS3 à droite
  if (elements.deviceBtn) {
    elements.deviceBtn.classList.toggle('is-live', hw.isLiveWave);
    elements.deviceBtn.classList.toggle('is-error', hw.isError);
    elements.deviceBtn.classList.toggle('is-offline', !connected);
    elements.deviceBtn.disabled = !btnSpec.enabled;
    elements.deviceBtn.setAttribute(
      'aria-label',
      btnSpec.enabled ? `CoreS3 · ${btnSpec.label}` : `CoreS3 · ${hw.screenLabel}`
    );
  }

  if (elements.deviceWave) {
    ensureWaveBars(elements.deviceWave, DEVICE_WAVE_HEIGHTS);
  }

  if (elements.deviceMode) {
    if (connected && ds) {
      const prov = formatProviderName(normalizeProvider(ds.provider) || state.draftConfig.provider);
      elements.deviceMode.textContent = `${prov} · ${formatVoiceDisplayName(ds.voice || state.draftConfig.voice)}`;
    } else {
      const prov = formatProviderName(state.draftConfig.provider);
      elements.deviceMode.textContent = `${prov} · Hors ligne`;
    }
  }

  if (elements.deviceScreen) {
    elements.deviceScreen.textContent = hw.screenLabel;
  }

  if (elements.deviceMeterBar) {
    const rmsPct = connected && ds ? Math.min(100, Math.round(((ds.micLevelRms || 0) / 8000) * 100)) : 0;
    elements.deviceMeterBar.style.width = `${rmsPct}%`;
  }
}
