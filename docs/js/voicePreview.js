/**
 * Orchestrateur événementiel pour « Écouter sur le CoreS3 ».
 * - Applique uniquement les paramètres vocaux modifiés (sans toucher aux autres rubriques).
 * - Aucune sauvegarde permanente (aucune écriture NVS).
 * - Attend la confirmation effective du firmware et la disponibilité réelle de la session
 *   via les événements firmware (aucun délai arbitraire), avec délai maximal et gestion d'erreurs.
 * - N'exécute jamais test_voice si l'application du profil a échoué ou a été annulée.
 * - Permet l'interruption immédiate via STOP pendant la préparation et la lecture.
 */

import { extractVoicePatch, stripSecretsAndUnknownFields } from './configuration.js';

export function createVoicePreviewController({
  serial,
  getState,
  onAppliedConfig,
  onPhaseChange,
  onAlert = () => {},
  readyTimeoutMs = 16000,
} = {}) {
  let phase = 'idle'; // 'idle' | 'preparing' | 'speaking'
  let activeRunId = 0;
  let waiter = null;

  function setPhase(nextPhase) {
    if (phase === nextPhase) return;
    phase = nextPhase;
    if (typeof onPhaseChange === 'function') {
      onPhaseChange(phase);
    }
  }

  function settleWaiter(ok, reason = '') {
    if (!waiter) return;
    const current = waiter;
    waiter = null;
    clearTimeout(current.timer);
    if (ok) {
      current.resolve();
    } else {
      current.reject(new Error(reason || 'Attente interrompue.'));
    }
  }

  function isSessionReadyNow() {
    const st = getState();
    const ds = st?.deviceStatus;
    if (!ds) return false;
    return ds.state === 'READY';
  }

  function waitForSessionReady({ requireProfileApplied = false, runId }) {
    return new Promise((resolve, reject) => {
      if (runId !== activeRunId) {
        reject(new Error('Écoute annulée.'));
        return;
      }

      const state = {
        profileApplied: !requireProfileApplied,
        sessionReady: !requireProfileApplied && isSessionReadyNow(),
      };

      if (state.profileApplied && state.sessionReady) {
        resolve();
        return;
      }

      const timer = setTimeout(() => {
        settleWaiter(false, 'Délai dépassé en attendant que la voix soit prête.');
      }, readyTimeoutMs);

      waiter = {
        resolve,
        reject,
        timer,
        state,
        checkDone() {
          if (state.profileApplied && state.sessionReady) {
            settleWaiter(true);
          }
        },
      };
    });
  }

  function notifyEvent(ev, data = {}) {
    if (waiter) {
      if (ev === 'config_applied') {
        waiter.state.profileApplied = true;
        if (isSessionReadyNow()) {
          waiter.state.sessionReady = true;
        }
        waiter.checkDone();
        return;
      }
      if (ev === 'session_changed') {
        if (data.ready === true) {
          waiter.state.sessionReady = true;
          waiter.checkDone();
        }
        return;
      }
      if (ev === 'status_changed') {
        if (data.state === 'READY') {
          waiter.state.sessionReady = true;
          waiter.checkDone();
        } else if (data.state === 'ERROR' || data.state === 'OFFLINE') {
          settleWaiter(false, data.lastError || 'La session vocale est indisponible.');
        }
        return;
      }
      if (ev === 'error') {
        settleWaiter(false, data.message || "Échec de l'application du profil vocal.");
        return;
      }
    }

    if (phase === 'speaking') {
      if (ev === 'audio_finished') {
        setPhase('idle');
      } else if (ev === 'status_changed' && (data.state === 'READY' || data.state === 'OFFLINE' || data.state === 'ERROR')) {
        setPhase('idle');
      } else if (ev === 'error') {
        setPhase('idle');
      }
    }
  }

  function cancel(reason = 'Lecture interrompue.') {
    activeRunId += 1;
    settleWaiter(false, reason);
    setPhase('idle');
  }

  async function listen({ text, overrideVoice = null } = {}) {
    const st = getState();
    if (!st || st.connectionState !== 'connected') {
      onAlert('error', 'Connectez le CoreS3 avant de lancer une écoute.');
      return { ok: false, reason: 'DISCONNECTED' };
    }

    const phrase = String(text ?? st.testPhrase ?? '').trim();
    if (!phrase) {
      onAlert('error', 'Saisissez une phrase d’essai à prononcer.');
      return { ok: false, reason: 'EMPTY_TEXT' };
    }

    const runId = ++activeRunId;
    settleWaiter(false, 'Nouvelle écoute demandée.');

    // Ne modifier que la voix sélectionnée si overrideVoice est fourni,
    // tout en préservant les modifications en attente dans les autres rubriques.
    if (overrideVoice) {
      st.draftConfig.voice = overrideVoice;
    }

    const voicePatch = extractVoicePatch(st.draftConfig, st.appliedConfig);
    const hasVoiceChanges = Object.keys(voicePatch).length > 0;

    setPhase('preparing');

    try {
      if (hasVoiceChanges) {
        const applyResp = await serial.applyConfig(voicePatch);
        if (runId !== activeRunId) {
          return { ok: false, reason: 'CANCELLED' };
        }
        if (!applyResp || !applyResp.ok) {
          const msg = applyResp?.message || applyResp?.error || "Échec d'application des paramètres vocaux.";
          setPhase('idle');
          onAlert('error', msg, 7000);
          return { ok: false, reason: 'APPLY_FAILED', message: msg };
        }

        if (applyResp.data?.active && typeof onAppliedConfig === 'function') {
          onAppliedConfig(stripSecretsAndUnknownFields(applyResp.data.active));
        }

        if (applyResp.data?.async) {
          await waitForSessionReady({ requireProfileApplied: true, runId });
        } else if (!isSessionReadyNow()) {
          await waitForSessionReady({ requireProfileApplied: false, runId });
        }
      } else if (!isSessionReadyNow()) {
        await waitForSessionReady({ requireProfileApplied: false, runId });
      }

      if (runId !== activeRunId) {
        return { ok: false, reason: 'CANCELLED' };
      }

      const ttsResp = await serial.testVoice(phrase);
      if (runId !== activeRunId) {
        return { ok: false, reason: 'CANCELLED' };
      }
      if (!ttsResp || !ttsResp.ok) {
        const msg = ttsResp?.message || ttsResp?.error || 'Impossible de lancer la synthèse vocale.';
        setPhase('idle');
        onAlert('error', msg, 7000);
        return { ok: false, reason: 'TTS_FAILED', message: msg };
      }

      setPhase('speaking');
      return { ok: true };
    } catch (err) {
      if (runId === activeRunId) {
        setPhase('idle');
        onAlert('error', err?.message || 'Erreur lors de la préparation de la voix.', 7000);
      }
      return { ok: false, reason: 'ERROR', message: err?.message };
    }
  }

  return {
    listen,
    notifyEvent,
    cancel,
    getPhase: () => phase,
  };
}
