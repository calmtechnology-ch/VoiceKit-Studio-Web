/**
 * Contrôleur de synchronisation du thème d'affichage du CoreS3 (Sombre / Clair).
 *
 * Règles garanties :
 * - À chaque connexion, changement de port ou d'appareil, lit d'abord le thème réel (get_display_theme).
 * - Ne pousse jamais la préférence du navigateur vers un CoreS3 à la connexion.
 * - Un seul envoi à la fois (inFlight), regroupe les clics rapides en gardant le dernier choix.
 * - Ignore les réponses périmées et invalide les opérations d'une session USB précédente.
 * - Met immédiatement à jour l'aperçu au clic ; affiche « Enregistré sur le CoreS3 » uniquement
 *   après confirmation de la persistance.
 * - Sur refus ou échec, revient à la dernière valeur confirmée ou relit l'appareil si l'état est incertain.
 * - Efface les erreurs transitoires après récupération.
 * - Hors connexion : aperçu uniquement. Ancien firmware : mise à jour requise pour enregistrer.
 */

export const VALID_DISPLAY_THEMES = Object.freeze(['dark', 'light']);

export function normalizeDisplayTheme(value) {
  if (value === 'dark' || value === 'light') return value;
  return null;
}

export function getDisplayThemeErrorMessage(errorCode, fallbackMessage = '') {
  switch (errorCode) {
    case 'BUSY':
      return 'Une confirmation USB est en cours sur le CoreS3. Réessayez juste après.';
    case 'STORAGE_FAILED':
      return 'Impossible d’enregistrer le thème sur la mémoire du CoreS3.';
    case 'INVALID_THEME':
      return 'Thème refusé par le CoreS3.';
    case 'UNSUPPORTED':
      return 'Mise à jour du firmware requise pour enregistrer le thème sur le CoreS3.';
    case 'DISCONNECTED':
      return 'CoreS3 déconnecté pendant l’enregistrement du thème.';
    case 'TIMEOUT':
      return 'Le CoreS3 n’a pas confirmé le changement de thème à temps.';
    default:
      return fallbackMessage || 'Impossible d’enregistrer le thème sur le CoreS3.';
  }
}

export function createDisplayThemeController({
  sendCommand = null,
  onStateChange = null,
  savedIndicatorMs = 2800,
} = {}) {
  let sessionToken = 0;
  let connected = false;
  let supported = null; // null (unknown/offline) | true | false
  let theme = 'dark';
  let confirmedTheme = null;
  let phase = 'offline'; // 'offline' | 'unsupported' | 'idle' | 'saving' | 'saved' | 'error'
  let errorCode = '';
  let errorMessage = '';
  let inFlight = false;
  let queuedTheme = null;
  let savedTimer = null;

  function clearSavedTimer() {
    if (savedTimer) {
      clearTimeout(savedTimer);
      savedTimer = null;
    }
  }

  function getSnapshot() {
    return {
      theme,
      confirmedTheme,
      phase,
      supported,
      connected,
      inFlight,
      errorCode,
      errorMessage,
    };
  }

  function notify() {
    if (typeof onStateChange === 'function') {
      onStateChange(getSnapshot());
    }
  }

  function scheduleSavedReset(myToken) {
    clearSavedTimer();
    if (savedIndicatorMs <= 0) return;
    savedTimer = setTimeout(() => {
      if (myToken !== sessionToken) return;
      if (phase === 'saved' && !inFlight) {
        phase = 'idle';
        notify();
      }
    }, savedIndicatorMs);
  }

  async function syncFromDevice({
    isConnected = false,
    capabilities = null,
    send = sendCommand,
  } = {}) {
    sessionToken += 1;
    const myToken = sessionToken;
    clearSavedTimer();
    inFlight = false;
    queuedTheme = null;
    connected = Boolean(isConnected);
    errorCode = '';
    errorMessage = '';

    if (!connected) {
      supported = null;
      confirmedTheme = null;
      phase = 'offline';
      notify();
      return getSnapshot();
    }

    const hasCapability = Boolean(capabilities?.displayTheme);
    if (!hasCapability) {
      supported = false;
      confirmedTheme = null;
      phase = 'unsupported';
      notify();
      return getSnapshot();
    }

    supported = true;
    confirmedTheme = null;
    phase = 'idle';

    if (typeof send !== 'function') {
      notify();
      return getSnapshot();
    }

    try {
      const resp = await send('get_display_theme', {}, { timeoutMs: 4000 });
      if (myToken !== sessionToken) return getSnapshot();
      const remoteTheme = normalizeDisplayTheme(resp?.data?.theme);
      if (resp?.ok && remoteTheme) {
        theme = remoteTheme;
        confirmedTheme = remoteTheme;
        phase = 'idle';
        errorCode = '';
        errorMessage = '';
      } else {
        errorCode = resp?.error || 'READ_FAILED';
        errorMessage = 'Impossible de lire le thème actuel du CoreS3.';
        phase = 'error';
      }
    } catch (err) {
      if (myToken !== sessionToken) return getSnapshot();
      errorCode = err?.code || 'READ_FAILED';
      errorMessage = 'Impossible de lire le thème actuel du CoreS3.';
      phase = 'error';
    }

    notify();
    return getSnapshot();
  }

  function resetOnDisconnect() {
    sessionToken += 1;
    clearSavedTimer();
    connected = false;
    supported = null;
    confirmedTheme = null;
    inFlight = false;
    queuedTheme = null;
    errorCode = '';
    errorMessage = '';
    phase = 'offline';
    notify();
    return getSnapshot();
  }

  async function rereadAfterUncertainError(myToken, send) {
    if (typeof send !== 'function' || myToken !== sessionToken || !connected) return;
    try {
      const checkResp = await send('get_display_theme', {}, { timeoutMs: 4000 });
      if (myToken !== sessionToken) return;
      const remoteTheme = normalizeDisplayTheme(checkResp?.data?.theme);
      if (checkResp?.ok && remoteTheme) {
        confirmedTheme = remoteTheme;
        theme = remoteTheme;
      } else if (confirmedTheme) {
        theme = confirmedTheme;
      }
    } catch {
      if (myToken !== sessionToken) return;
      if (confirmedTheme) {
        theme = confirmedTheme;
      }
    }
  }

  async function flushSend(targetTheme, myToken, send) {
    inFlight = true;
    clearSavedTimer();
    phase = 'saving';
    errorCode = '';
    errorMessage = '';
    notify();

    let currentTarget = targetTheme;

    while (currentTarget) {
      let resp = null;
      let thrownErr = null;
      try {
        resp = await send('set_display_theme', { theme: currentTarget }, { timeoutMs: 5000 });
      } catch (err) {
        thrownErr = err;
      }

      if (myToken !== sessionToken) {
        return;
      }

      const appliedTheme = normalizeDisplayTheme(resp?.data?.theme);
      const persistedOk = Boolean(resp?.ok && appliedTheme && resp?.data?.persisted !== false);

      if (persistedOk) {
        confirmedTheme = appliedTheme;
        errorCode = '';
        errorMessage = '';

        // If user clicked another theme while this send was in flight, send only the latest choice
        if (queuedTheme && queuedTheme !== confirmedTheme) {
          currentTarget = queuedTheme;
          queuedTheme = null;
          continue;
        }

        queuedTheme = null;
        theme = confirmedTheme;
        inFlight = false;
        phase = 'saved';
        notify();
        scheduleSavedReset(myToken);
        return;
      }

      // Failure or refusal: check if state is uncertain (timeout / transport error) vs explicit refusal
      const errCode = resp?.error || thrownErr?.code || (thrownErr ? 'TIMEOUT' : 'STORAGE_FAILED');
      const isExplicitRefusal = ['BUSY', 'STORAGE_FAILED', 'INVALID_THEME', 'UNSUPPORTED'].includes(errCode);

      queuedTheme = null;
      errorCode = errCode;
      errorMessage = getDisplayThemeErrorMessage(errCode, resp?.message);

      if (isExplicitRefusal) {
        if (confirmedTheme) {
          theme = confirmedTheme;
        }
      } else {
        await rereadAfterUncertainError(myToken, send);
        if (myToken !== sessionToken) return;
      }

      inFlight = false;
      phase = 'error';
      notify();
      return;
    }

    inFlight = false;
  }

  function selectTheme(rawTheme, { send = sendCommand } = {}) {
    const nextTheme = normalizeDisplayTheme(rawTheme);
    if (!nextTheme) return getSnapshot();

    // Instant preview update on click
    theme = nextTheme;

    if (!connected) {
      clearSavedTimer();
      phase = 'offline';
      errorCode = '';
      errorMessage = '';
      notify();
      return getSnapshot();
    }

    if (!supported) {
      clearSavedTimer();
      phase = 'unsupported';
      errorCode = '';
      errorMessage = '';
      notify();
      return getSnapshot();
    }

    if (typeof send !== 'function') {
      notify();
      return getSnapshot();
    }

    // Coalesce rapid clicks: only one send in flight at a time, keep the latest choice
    if (inFlight) {
      queuedTheme = nextTheme;
      notify();
      return getSnapshot();
    }

    const myToken = sessionToken;
    flushSend(nextTheme, myToken, send);
    return getSnapshot();
  }

  return {
    getSnapshot,
    syncFromDevice,
    resetOnDisconnect,
    selectTheme,
  };
}
