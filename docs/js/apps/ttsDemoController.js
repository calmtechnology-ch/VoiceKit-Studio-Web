/**
 * Contrôleur de cycle de vie pour la démo « Faire parler le CoreS3 » (TTS).
 *
 * Garanties (v0.7.1.2 + v0.7.1.3) :
 * - Capture immuable du texte et des paramètres au clic ; aucun double lancement simultané.
 * - Comparaison fiable avec les derniers réglages actifs de la carte courante (distincts du profil permanent),
 *   invalidés à la déconnexion, au changement de carte, à la sortie ou sur erreur.
 * - Aucune pause fixe de 1 200 ms : lancement immédiat si la session est déjà prête ;
 *   attente conditionnelle, bornée (15 s par défaut) et annulable par événements + `get_status` modéré sinon.
 * - Relance bornée (max 2) sur refus explicite `RECONNECTING` ou `SESSION_NOT_READY` en contexte transitoire confirmé,
 *   sans réappliquer la configuration ni afficher d'alerte rouge intermédiaire.
 * - Interdiction absolue de réémission après acceptation, démarrage, fin ou réponse ambiguë/timeout USB (zéro doublon).
 * - Identifiant local monotone invalidant promesses, réponses tardives et minuteries obsolètes.
 * - STOP disponible en préparation, en reconnexion, en attente et en lecture.
 * - Parcours nominal terminé immédiatement sur `audio_finished` ; récupération bornée en cas de perte d'événement.
 * - Aucun texte saisi, aucune clé API ni aucun identifiant réseau dans les traces de diagnostic.
 */

export const DEFAULT_TTS_DEMO_TIMINGS = Object.freeze({
  /** Intervalle de contrôle `get_status` pendant la préparation / reconnexion de la session vocale. */
  readinessPollIntervalMs: 400,
  /** Budget global maximal (attente + relances incluses) pour obtenir une session prête. */
  readinessTimeoutMs: 15000,
  /** Délai minimal avant nouvelle vérification après un refus transitoire (RECONNECTING / SESSION_NOT_READY). */
  retryDelayMs: 350,
  /** Nombre maximal de nouvelles tentatives `test_voice` après refus explicite transitoire. */
  maxTransientRetries: 2,
  /** Plafond d'attente pour un appel `get_status` isolé en phase de préparation. */
  statusRequestTimeoutMs: 4000,
  /** Délai avant le premier contrôle `get_status` si `audio_started` n'a pas encore été reçu. */
  startCheckDelayMs: 3000,
  /** Intervalle entre deux contrôles `get_status` tant que le démarrage n'est pas confirmé. */
  startPollIntervalMs: 2000,
  /** Délai maximal d'attente de confirmation du démarrage avant passage en état indéterminé. */
  startTimeoutMs: 12000,
  /** Délai après démarrage confirmé avant le premier contrôle `get_status` de secours si `audio_finished` manque. */
  finishPollDelayMs: 4000,
  /** Intervalle de contrôle `get_status` tant que le CoreS3 confirme `audioPlaying === true`. */
  finishPollIntervalMs: 2500,
  /** Nombre maximal d'erreurs ou réponses `get_status` inexploitable consécutives avant sortie indéterminée. */
  maxStatusErrors: 2,
  /** Plafond de sécurité contre un drapeau firmware bloqué indéfiniment (passe en indéterminé, jamais en succès). */
  maxSpeakingDurationMs: 180000,
  /** Fenêtre après un STOP durant laquelle un `audio_finished` avant démarrage confirmé est vérifié par `get_status`. */
  recentStopWindowMs: 4000,
});

const READY_SESSION_STATES = new Set(['PRET', 'READY', 'CONNECTED']);
const TRANSIENT_SESSION_STATES = new Set([
  'CONNEXION_SERVICE',
  'CONNEXION_WIFI',
  'CONNECTING_SERVICE',
  'CONNECTING_WIFI',
  'CONNECTING',
  'RECONNECTING',
  'EN_REPOS',
  'IDLE',
  'STOPPE',
  'STOPPED',
]);
const TRANSIENT_DISPLAY_STATES = new Set(['AI_CONNECTING', 'WIFI_CONNECTING', 'BOOTING']);
const NON_TRANSIENT_ERROR_CODES = new Set([
  'MISSING_API_KEY',
  'WIFI_DISCONNECTED',
  'INVALID_PROVIDER',
  'NOT_INITIALIZED',
  'EMPTY_TEXT',
  'INVALID_CONFIG',
  'VOICE_ERROR',
]);

function normStr(value) {
  return String(value ?? '').trim();
}

function normUpper(value) {
  return normStr(value).toUpperCase();
}

function normProvider(value) {
  const p = normStr(value).toLowerCase();
  return p === 'openai' || p === 'gemini' ? p : '';
}

function normVoice(value) {
  return normStr(value).toLowerCase();
}

export function isSessionStateReady(sessionState) {
  const s = normUpper(sessionState);
  return s ? READY_SESSION_STATES.has(s) : false;
}

export function isSessionStateTransient(sessionState) {
  const s = normUpper(sessionState);
  return s ? TRANSIENT_SESSION_STATES.has(s) : false;
}

export function createTtsDemoController({
  serial,
  getState,
  isOnTtsView,
  applyTemporaryConfig,
  onRender,
  onSyncAudioPlaying = () => {},
  onSyncDeviceStatus = () => {},
  onToast = () => {},
  onLog = () => {},
  translate = (key) => key,
  now = () => Date.now(),
  timings: timingOverrides = null,
} = {}) {
  const timings = {
    ...DEFAULT_TTS_DEMO_TIMINGS,
    ...(timingOverrides || {}),
  };

  let attemptSeq = 0;
  let activeAttempt = null;
  let lastStopAt = 0;
  let activeDeviceProfile = null;
  let needsStatusRefresh = false;

  function logTrace(level, msg) {
    try {
      onLog(level, 'TTS', msg);
    } catch {
      // Ne jamais perturber le flux TTS sur erreur de trace
    }
  }

  function getDeviceKey(st) {
    if (!st || st.connectionState !== 'connected') return '';
    return normStr(st.deviceInfo?.deviceId) || 'connected-default';
  }

  function invalidateActiveProfile(reason = '', { requireRefresh = true } = {}) {
    activeDeviceProfile = null;
    if (requireRefresh) {
      needsStatusRefresh = true;
    }
    if (reason) {
      logTrace('info', `profile_invalidated reason=${reason}`);
    }
  }

  function recordActiveProfile(deviceKey, req, { reliable = true } = {}) {
    if (!deviceKey || !req) return;
    activeDeviceProfile = {
      deviceKey,
      provider: req.provider,
      voice: req.voice,
      language: req.language,
      volume: req.volume,
      muted: false,
      reliable: Boolean(reliable),
    };
    if (reliable) {
      needsStatusRefresh = false;
    }
  }

  function getReliableActiveProfile(st) {
    const deviceKey = getDeviceKey(st);
    if (!deviceKey) return null;

    if (activeDeviceProfile && activeDeviceProfile.deviceKey !== deviceKey) {
      activeDeviceProfile = null;
      needsStatusRefresh = false;
    }

    if (needsStatusRefresh) {
      return null;
    }

    if (activeDeviceProfile && activeDeviceProfile.reliable) {
      return activeDeviceProfile;
    }

    const applied = st.appliedConfig;
    if (!applied || typeof applied !== 'object') {
      return null;
    }

    const prov = normProvider(applied.provider);
    const voice = normStr(applied.voice);
    const language = normStr(applied.language);
    const volume = Number(applied.volume);
    const muted = Boolean(applied.muted);

    if (!prov || !voice || !language || !Number.isFinite(volume)) {
      return null;
    }

    // Vérifier qu'aucun champ connu de deviceStatus ne contredit appliedConfig
    const ds = st.deviceStatus;
    if (ds && typeof ds === 'object') {
      if (ds.provider && normProvider(ds.provider) !== prov) return null;
      if (ds.voice && normVoice(ds.voice) !== normVoice(voice)) return null;
      if (ds.language && normStr(ds.language) !== language) return null;
      if (Number.isFinite(ds.volume) && Number(ds.volume) !== volume) return null;
      if (typeof ds.muted === 'boolean' && ds.muted !== muted) return null;
    }

    return {
      deviceKey,
      provider: prov,
      voice,
      language,
      volume,
      muted,
      reliable: true,
    };
  }

  function clearAttemptTimers(attempt) {
    if (!attempt) return;
    if (attempt.pollTimer !== null) {
      clearTimeout(attempt.pollTimer);
      attempt.pollTimer = null;
    }
    if (attempt.waitTimer !== null) {
      clearTimeout(attempt.waitTimer);
      attempt.waitTimer = null;
    }
    if (typeof attempt.cancelWait === 'function') {
      const cancel = attempt.cancelWait;
      attempt.cancelWait = null;
      cancel();
    }
    if (typeof attempt.wakeReadiness === 'function') {
      const wake = attempt.wakeReadiness;
      attempt.wakeReadiness = null;
      wake('cancelled');
    }
  }

  function isCurrent(attemptId) {
    return Boolean(activeAttempt && activeAttempt.id === attemptId);
  }

  function setPhase(phase, error = '') {
    const st = getState();
    if (!st?.ttsDemo) return;
    st.ttsDemo.phase = phase;
    st.ttsDemo.error = error;
  }

  function waitCancellable(ms, attemptId) {
    return new Promise((resolve) => {
      if (!isCurrent(attemptId) || ms <= 0) {
        resolve(false);
        return;
      }
      const attempt = activeAttempt;
      const done = (completed) => {
        if (attempt.waitTimer !== null) {
          clearTimeout(attempt.waitTimer);
          attempt.waitTimer = null;
        }
        attempt.cancelWait = null;
        resolve(completed);
      };
      attempt.cancelWait = () => done(false);
      attempt.waitTimer = setTimeout(() => done(true), ms);
    });
  }

  function waitReadinessTick(ms, attemptId) {
    return new Promise((resolve) => {
      if (!isCurrent(attemptId) || ms <= 0) {
        resolve('timeout');
        return;
      }
      const attempt = activeAttempt;
      let settled = false;
      const done = (reason) => {
        if (settled) return;
        settled = true;
        if (attempt.waitTimer !== null) {
          clearTimeout(attempt.waitTimer);
          attempt.waitTimer = null;
        }
        attempt.wakeReadiness = null;
        attempt.cancelWait = null;
        resolve(reason);
      };
      attempt.wakeReadiness = (reason = 'event') => done(reason);
      attempt.cancelWait = () => done('cancelled');
      attempt.waitTimer = setTimeout(() => done('timeout'), ms);
    });
  }

  function getNonTransientStatusError(ds, targetProvider) {
    if (!targetProvider) {
      return { code: 'INVALID_PROVIDER', message: translate('tts.error.invalidProvider') };
    }
    if (!ds || typeof ds !== 'object') {
      return null;
    }
    if (ds.wifiConnected === false) {
      return { code: 'WIFI_DISCONNECTED', message: translate('tts.error.wifiDisconnected') };
    }
    if (targetProvider === 'openai' && ds.openaiKeyAvailable === false) {
      return { code: 'MISSING_API_KEY', message: translate('tts.error.noKey') };
    }
    if (targetProvider === 'gemini' && ds.geminiKeyAvailable === false) {
      return { code: 'MISSING_API_KEY', message: translate('tts.error.noKey') };
    }
    return null;
  }

  function isStatusReadyForRequest(ds, req) {
    if (!ds || typeof ds !== 'object' || !req) return false;
    if (getNonTransientStatusError(ds, req.provider)) return false;

    if (ds.audioPlaying === true || ds.micActive === true) return false;
    if (normUpper(ds.state) !== 'READY') return false;

    if (ds.sessionState !== undefined && ds.sessionState !== null && normStr(ds.sessionState) !== '') {
      if (!isSessionStateReady(ds.sessionState)) return false;
    }
    if (
      ds.interactionState !== undefined &&
      ds.interactionState !== null &&
      normStr(ds.interactionState) !== ''
    ) {
      if (normUpper(ds.interactionState) !== 'READY') return false;
    }
    if (ds.provider !== undefined && ds.provider !== null && normStr(ds.provider) !== '') {
      if (normProvider(ds.provider) !== req.provider) return false;
    }
    if (ds.voice !== undefined && ds.voice !== null && normStr(ds.voice) !== '' && req.voice) {
      if (normVoice(ds.voice) !== normVoice(req.voice)) return false;
    }
    if (ds.language !== undefined && ds.language !== null && normStr(ds.language) !== '' && req.language) {
      if (normStr(ds.language) !== normStr(req.language)) return false;
    }
    return true;
  }

  function isTransientContextForSessionNotReady(attempt, ds) {
    if (attempt.appliedProfileChange || attempt.sawTransientSignal) {
      return true;
    }
    if (!ds || typeof ds !== 'object') return false;
    if (getNonTransientStatusError(ds, attempt.request.provider)) return false;
    const stateCode = normUpper(ds.state);
    if (TRANSIENT_DISPLAY_STATES.has(stateCode)) return true;
    if (isSessionStateTransient(ds.sessionState)) return true;
    return false;
  }

  function mapErrorCodeMessage(code, fallbackMessage) {
    const c = normUpper(code);
    if (c === 'MISSING_API_KEY') return translate('tts.error.noKey');
    if (c === 'WIFI_DISCONNECTED') return translate('tts.error.wifiDisconnected');
    if (c === 'INVALID_PROVIDER') return translate('tts.error.invalidProvider');
    return fallbackMessage || translate('tts.error.failed');
  }

  async function fetchFreshStatusBounded(attempt, maxWaitMs) {
    if (!isCurrent(attempt.id)) return { cancelled: true };
    const timeoutMs = Math.max(50, Math.min(timings.statusRequestTimeoutMs, maxWaitMs));
    let timer = null;
    try {
      const result = await Promise.race([
        serial.getStatus().then((resp) => ({ resp })),
        new Promise((resolve) => {
          timer = setTimeout(() => resolve({ timedOut: true }), timeoutMs);
        }),
      ]);
      if (timer !== null) clearTimeout(timer);
      if (!isCurrent(attempt.id)) return { cancelled: true };
      return result;
    } catch (err) {
      if (timer !== null) clearTimeout(timer);
      if (!isCurrent(attempt.id)) return { cancelled: true };
      return { error: err };
    }
  }

  function finishAttempt(attempt, { phase, error = '', audioPlaying = null, source = '' }) {
    if (!attempt || !isCurrent(attempt.id)) return;
    clearAttemptTimers(attempt);
    attempt.finished = true;
    activeAttempt = null;

    if (typeof audioPlaying === 'boolean') {
      onSyncAudioPlaying(audioPlaying);
    }

    setPhase(phase, error);
    const elapsedMs = Math.max(0, now() - attempt.createdAt);
    logTrace(
      phase === 'uncertain' || error ? 'warn' : 'info',
      `attempt=#${attempt.id} phase=${phase} source=${source} started=${attempt.startConfirmed} retries=${attempt.retryCount} elapsed=${elapsedMs}ms`
    );
    onRender();
  }

  function schedulePoll(attempt, delayMs) {
    if (!attempt || !isCurrent(attempt.id)) return;
    if (attempt.pollTimer !== null) {
      clearTimeout(attempt.pollTimer);
      attempt.pollTimer = null;
    }
    attempt.pollTimer = setTimeout(() => {
      attempt.pollTimer = null;
      runStatusPoll(attempt.id);
    }, Math.max(0, delayMs));
  }

  function confirmStart(attempt, source) {
    if (!attempt || !isCurrent(attempt.id)) return;
    if (attempt.startConfirmed) return;

    attempt.startConfirmed = true;
    attempt.startedAt = now();
    attempt.consecutiveStatusErrors = 0;
    onSyncAudioPlaying(true);
    setPhase('speaking', '');
    logTrace(
      'info',
      `attempt=#${attempt.id} phase=speaking source=${source} elapsed=${Math.max(0, attempt.startedAt - attempt.createdAt)}ms`
    );
    schedulePoll(attempt, timings.finishPollDelayMs);
    onRender();
  }

  async function waitForSessionReady(attempt, { requireFresh = false, initialDelay = false } = {}) {
    attempt.awaitingReadiness = true;
    attempt.readinessEpoch += 1;
    attempt.freshReadyObserved = false;
    attempt.freshFatalError = null;

    setPhase('reconnecting', '');
    logTrace(
      'info',
      `attempt=#${attempt.id} phase=reconnecting requireFresh=${requireFresh} remaining=${Math.max(0, attempt.prepDeadline - now())}ms`
    );
    onRender();

    let firstTick = true;

    try {
      while (isCurrent(attempt.id)) {
        const st = getState();
        if (!st || st.connectionState !== 'connected' || !isOnTtsView()) {
          cleanup({ reason: 'not_active_during_readiness' });
          return { ready: false, cancelled: true };
        }

        if (attempt.freshFatalError) {
          return { ready: false, fatalError: attempt.freshFatalError };
        }

        const remainingMs = attempt.prepDeadline - now();
        if (remainingMs <= 0) {
          return { ready: false, timedOut: true };
        }

        // Si on attend une reconnexion asynchrone, laisser d'abord arriver les événements
        // (ex. AI_CONNECTING / config_applied / session_changed) ou le premier intervalle de contrôle
        if (firstTick && initialDelay) {
          firstTick = false;
          const waitMs = Math.min(timings.readinessPollIntervalMs, remainingMs);
          const wakeReason = await waitReadinessTick(waitMs, attempt.id);
          if (!isCurrent(attempt.id) || wakeReason === 'cancelled') {
            return { ready: false, cancelled: true };
          }
          if (attempt.freshFatalError) {
            return { ready: false, fatalError: attempt.freshFatalError };
          }
          if (attempt.prepDeadline - now() <= 0) {
            return { ready: false, timedOut: true };
          }
        } else {
          firstTick = false;
        }

        const beforePollRemaining = attempt.prepDeadline - now();
        if (beforePollRemaining <= 0) {
          return { ready: false, timedOut: true };
        }

        const pollRes = await fetchFreshStatusBounded(attempt, beforePollRemaining);
        if (!isCurrent(attempt.id) || pollRes.cancelled) {
          return { ready: false, cancelled: true };
        }

        if (pollRes.resp?.ok && pollRes.resp.data) {
          const ds = pollRes.resp.data;
          onSyncDeviceStatus(ds);

          const fatal = getNonTransientStatusError(ds, attempt.request.provider);
          if (fatal) {
            return { ready: false, fatalError: fatal };
          }

          if (
            TRANSIENT_DISPLAY_STATES.has(normUpper(ds.state)) ||
            isSessionStateTransient(ds.sessionState)
          ) {
            attempt.sawTransientSignal = true;
          }

          if (isStatusReadyForRequest(ds, attempt.request)) {
            return { ready: true, source: 'get_status' };
          }
        }

        const afterPollRemaining = attempt.prepDeadline - now();
        if (afterPollRemaining <= 0) {
          return { ready: false, timedOut: true };
        }

        const sleepMs = Math.min(timings.readinessPollIntervalMs, afterPollRemaining);
        const wakeReason = await waitReadinessTick(sleepMs, attempt.id);
        if (!isCurrent(attempt.id) || wakeReason === 'cancelled') {
          return { ready: false, cancelled: true };
        }
      }

      return { ready: false, cancelled: true };
    } finally {
      attempt.awaitingReadiness = false;
    }
  }

  async function runStatusPoll(attemptId) {
    if (!isCurrent(attemptId)) return;
    const attempt = activeAttempt;
    const st = getState();
    if (!st || st.connectionState !== 'connected' || !isOnTtsView()) {
      cleanup({ reason: 'not_active' });
      return;
    }

    // Ne pas dépasser le plafond de sécurité en cas d'état figé
    if (attempt.startConfirmed && now() - attempt.startedAt >= timings.maxSpeakingDurationMs) {
      finishAttempt(attempt, {
        phase: 'uncertain',
        error: translate('tts.error.finishUncertain'),
        source: 'max_speaking_ceiling',
      });
      return;
    }

    const reqSeq = ++attempt.statusReqSeq;
    const sentWhileStarted = attempt.startConfirmed;

    let resp = null;
    let failed = false;
    try {
      resp = await serial.getStatus();
    } catch {
      failed = true;
    }

    if (!isCurrent(attemptId) || attempt.statusReqSeq !== reqSeq) {
      return;
    }

    const hasValidBool = Boolean(!failed && resp?.ok && resp.data && typeof resp.data.audioPlaying === 'boolean');

    if (hasValidBool) {
      attempt.consecutiveStatusErrors = 0;
      onSyncDeviceStatus(resp.data);

      if (resp.data.audioPlaying === true) {
        if (!attempt.startConfirmed) {
          confirmStart(attempt, 'get_status');
        } else {
          // Lecture longue confirmée active : maintenir speaking et recontrôler plus tard
          schedulePoll(attempt, timings.finishPollIntervalMs);
        }
        return;
      }

      // audioPlaying === false explicitement
      if (sentWhileStarted && attempt.startConfirmed) {
        finishAttempt(attempt, {
          phase: 'done',
          error: '',
          audioPlaying: false,
          source: 'get_status_recovery',
        });
        return;
      }

      // audioPlaying === false avant confirmation du démarrage : ne vaut PAS fin de lecture
      if (now() - attempt.commandSentAt >= timings.startTimeoutMs) {
        finishAttempt(attempt, {
          phase: 'uncertain',
          error: translate('tts.error.startUncertain'),
          source: 'start_timeout',
        });
        return;
      }
      schedulePoll(attempt, timings.startPollIntervalMs);
      return;
    }

    // Réponse absente, refusée, erreur transport ou champ audioPlaying absent
    attempt.consecutiveStatusErrors += 1;
    logTrace(
      'warn',
      `attempt=#${attempt.id} get_status_invalid errors=${attempt.consecutiveStatusErrors}/${timings.maxStatusErrors} started=${attempt.startConfirmed}`
    );

    if (attempt.consecutiveStatusErrors >= timings.maxStatusErrors) {
      finishAttempt(attempt, {
        phase: 'uncertain',
        error: translate(attempt.startConfirmed ? 'tts.error.finishUncertain' : 'tts.error.startUncertain'),
        source: 'status_errors',
      });
      return;
    }

    if (!attempt.startConfirmed && now() - attempt.commandSentAt >= timings.startTimeoutMs) {
      finishAttempt(attempt, {
        phase: 'uncertain',
        error: translate('tts.error.startUncertain'),
        source: 'start_timeout_error',
      });
      return;
    }

    schedulePoll(
      attempt,
      attempt.startConfirmed ? timings.finishPollIntervalMs : timings.startPollIntervalMs
    );
  }

  async function verifyAmbiguousFinish(attemptId) {
    if (!isCurrent(attemptId)) return;
    const attempt = activeAttempt;
    const reqSeq = ++attempt.statusReqSeq;

    let resp = null;
    try {
      resp = await serial.getStatus();
    } catch {
      return;
    }

    if (!isCurrent(attemptId) || attempt.statusReqSeq !== reqSeq) {
      return;
    }

    if (resp?.ok && resp.data && typeof resp.data.audioPlaying === 'boolean') {
      onSyncDeviceStatus(resp.data);
      if (resp.data.audioPlaying === true) {
        confirmStart(attempt, 'ambiguous_finish_still_playing');
      } else {
        finishAttempt(attempt, {
          phase: 'done',
          error: '',
          audioPlaying: false,
          source: 'audio_finished_verified',
        });
      }
    }
  }

  async function speak() {
    const st = getState();
    if (!st?.ttsDemo) return;

    // Empêcher le double lancement tant qu'un essai est actif
    if (activeAttempt) {
      return;
    }

    const text = normStr(st.ttsDemo.text);
    if (!text) {
      setPhase('idle', translate('tts.error.empty'));
      onRender();
      return;
    }
    if (st.connectionState !== 'connected') {
      setPhase('idle', translate('tts.error.disconnected'));
      onRender();
      return;
    }

    const provider = normProvider(st.ttsDemo.provider);
    const voice = normStr(st.ttsDemo.voice);
    const language = normStr(st.ttsDemo.language);
    const volume = Number.isFinite(Number(st.ttsDemo.volume))
      ? Math.max(10, Math.min(100, Math.round(Number(st.ttsDemo.volume))))
      : 65;

    const initialFatal = getNonTransientStatusError(st.deviceStatus, provider);
    if (initialFatal) {
      setPhase('idle', initialFatal.message);
      onRender();
      onToast('error', initialFatal.message, 5000);
      return;
    }

    const createdAt = now();
    const attemptId = ++attemptSeq;
    const deviceKey = getDeviceKey(st);
    const attempt = {
      id: attemptId,
      deviceKey,
      createdAt,
      prepDeadline: createdAt + timings.readinessTimeoutMs,
      request: Object.freeze({ text, provider, voice, language, volume }),
      appliedProfileChange: false,
      sawTransientSignal: false,
      awaitingReadiness: false,
      readinessEpoch: 0,
      freshReadyObserved: false,
      freshFatalError: null,
      retryCount: 0,
      commandSent: false,
      commandSentAt: 0,
      commandAccepted: false,
      startConfirmed: false,
      startedAt: 0,
      finished: false,
      statusReqSeq: 0,
      consecutiveStatusErrors: 0,
      pollTimer: null,
      waitTimer: null,
      cancelWait: null,
      wakeReadiness: null,
    };
    activeAttempt = attempt;

    try {
      // 1. Comparer la demande capturée avec les derniers réglages actifs fiables de cette carte
      let knownActive = getReliableActiveProfile(st);

      // En cas de doute explicite (après erreur, STOP en préparation, etc.), relire l'état courant
      if (!knownActive && needsStatusRefresh) {
        const refreshRes = await fetchFreshStatusBounded(attempt, Math.max(50, attempt.prepDeadline - now()));
        if (!isCurrent(attemptId) || refreshRes.cancelled) return;
        if (refreshRes.resp?.ok && refreshRes.resp.data) {
          onSyncDeviceStatus(refreshRes.resp.data);
          const refreshedFatal = getNonTransientStatusError(refreshRes.resp.data, provider);
          if (refreshedFatal) {
            finishAttempt(attempt, {
              phase: 'idle',
              error: refreshedFatal.message,
              source: `precheck_${refreshedFatal.code}`,
            });
            onToast('error', refreshedFatal.message, 5000);
            return;
          }
          const ds = refreshRes.resp.data;
          if (ds.provider && ds.voice && ds.language && Number.isFinite(ds.volume)) {
            knownActive = {
              deviceKey,
              provider: normProvider(ds.provider),
              voice: normStr(ds.voice),
              language: normStr(ds.language),
              volume: Number(ds.volume),
              muted: Boolean(ds.muted),
              reliable: true,
            };
          }
        }
      }

      let needsApply = true;
      let expectsReconnect = false;
      if (knownActive) {
        const profileDiffers =
          knownActive.provider !== provider ||
          normVoice(knownActive.voice) !== normVoice(voice) ||
          normStr(knownActive.language) !== normStr(language);
        const volumeDiffers =
          Number(knownActive.volume) !== volume || Boolean(knownActive.muted) !== false;
        needsApply = profileDiffers || volumeDiffers;
        expectsReconnect = profileDiffers;
      }

      let asyncReconnect = false;

      if (needsApply) {
        setPhase('preparing', '');
        logTrace(
          'info',
          `attempt=#${attemptId} phase=preparing apply=true reconnect=${expectsReconnect}`
        );
        onRender();

        const applyResp = await applyTemporaryConfig(
          {
            provider,
            voice,
            language,
            volume,
            expectsReconnect,
          },
          {
            isCancelled: () => !isCurrent(attemptId),
            wait: (ms) => waitCancellable(ms, attemptId),
          }
        );

        if (!isCurrent(attemptId)) {
          return;
        }
        if (getState()?.connectionState !== 'connected' || !isOnTtsView()) {
          cleanup({ reason: 'left_after_apply_config' });
          return;
        }

        if (applyResp && applyResp.ok === false) {
          const errCode = normUpper(applyResp.error);
          if (errCode === 'BUSY') {
            // Reconnexion déjà en cours sur la carte : attendre sa fin puis appliquer une fois
            attempt.sawTransientSignal = true;
            const waitBusy = await waitForSessionReady(attempt, { requireFresh: true, initialDelay: true });
            if (!isCurrent(attemptId) || waitBusy.cancelled) return;
            if (waitBusy.fatalError) {
              finishAttempt(attempt, {
                phase: 'idle',
                error: waitBusy.fatalError.message,
                source: `apply_busy_${waitBusy.fatalError.code}`,
              });
              onToast('error', waitBusy.fatalError.message, 5000);
              return;
            }
            if (waitBusy.timedOut) {
              invalidateActiveProfile('apply_busy_timeout');
              finishAttempt(attempt, {
                phase: 'idle',
                error: translate('tts.error.sessionNotReady'),
                source: 'readiness_timeout',
              });
              return;
            }
            // Réessayer apply_config une seule fois maintenant que la reconnexion précédente est terminée
            setPhase('preparing', '');
            onRender();
            const retryApplyResp = await applyTemporaryConfig(
              { provider, voice, language, volume, expectsReconnect },
              {
                isCancelled: () => !isCurrent(attemptId),
                wait: (ms) => waitCancellable(ms, attemptId),
              }
            );
            if (!isCurrent(attemptId)) return;
            if (retryApplyResp && retryApplyResp.ok === false) {
              invalidateActiveProfile('apply_retry_failed');
              const msg = mapErrorCodeMessage(retryApplyResp.error, retryApplyResp.message);
              finishAttempt(attempt, {
                phase: 'idle',
                error: msg,
                source: `apply_failed_${normUpper(retryApplyResp.error) || 'UNKNOWN'}`,
              });
              onToast('error', msg, 5000);
              return;
            }
            asyncReconnect = Boolean(retryApplyResp?.data?.async);
          } else {
            invalidateActiveProfile('apply_rejected');
            const msg = mapErrorCodeMessage(errCode, applyResp.message);
            finishAttempt(attempt, {
              phase: 'idle',
              error: msg,
              source: `apply_failed_${errCode || 'UNKNOWN'}`,
            });
            onToast('error', msg, 5000);
            return;
          }
        } else {
          asyncReconnect = Boolean(applyResp?.data?.async);
        }

        if (asyncReconnect) {
          attempt.appliedProfileChange = true;
          attempt.sawTransientSignal = true;
          recordActiveProfile(deviceKey, attempt.request, { reliable: false });
        } else {
          recordActiveProfile(deviceKey, attempt.request, { reliable: true });
        }
      } else {
        logTrace('info', `attempt=#${attemptId} apply=skipped unchanged=true`);
      }

      // 2. Vérifier / attendre la disponibilité effective de la session IA
      if (asyncReconnect) {
        const waitRes = await waitForSessionReady(attempt, {
          requireFresh: true,
          initialDelay: true,
        });
        if (!isCurrent(attemptId) || waitRes.cancelled) return;
        if (waitRes.fatalError) {
          invalidateActiveProfile('readiness_fatal');
          finishAttempt(attempt, {
            phase: 'idle',
            error: waitRes.fatalError.message,
            source: `readiness_${waitRes.fatalError.code}`,
          });
          onToast('error', waitRes.fatalError.message, 5000);
          return;
        }
        if (waitRes.timedOut || !waitRes.ready) {
          invalidateActiveProfile('readiness_timeout');
          finishAttempt(attempt, {
            phase: 'idle',
            error: translate('tts.error.sessionNotReady'),
            source: 'readiness_timeout',
          });
          return;
        }
        recordActiveProfile(deviceKey, attempt.request, { reliable: true });
      } else {
        // Pas de reconnexion déclenchée : vérifier si l'état connu est déjà prêt
        const currentDs = getState()?.deviceStatus;
        const preFatal = getNonTransientStatusError(currentDs, provider);
        if (preFatal) {
          finishAttempt(attempt, {
            phase: 'idle',
            error: preFatal.message,
            source: `status_${preFatal.code}`,
          });
          onToast('error', preFatal.message, 5000);
          return;
        }
        if (!isStatusReadyForRequest(currentDs, attempt.request)) {
          const waitRes = await waitForSessionReady(attempt, {
            requireFresh: false,
            initialDelay: false,
          });
          if (!isCurrent(attemptId) || waitRes.cancelled) return;
          if (waitRes.fatalError) {
            finishAttempt(attempt, {
              phase: 'idle',
              error: waitRes.fatalError.message,
              source: `readiness_${waitRes.fatalError.code}`,
            });
            onToast('error', waitRes.fatalError.message, 5000);
            return;
          }
          if (waitRes.timedOut || !waitRes.ready) {
            finishAttempt(attempt, {
              phase: 'idle',
              error: translate('tts.error.sessionNotReady'),
              source: 'readiness_timeout',
            });
            return;
          }
        }
      }

      // 3. Envoyer `test_voice` avec gestion bornée de la course transitoire (RECONNECTING / SESSION_NOT_READY)
      while (isCurrent(attemptId)) {
        if (getState()?.connectionState !== 'connected' || !isOnTtsView()) {
          cleanup({ reason: 'left_before_test_voice' });
          return;
        }

        // Interdire toute réémission si déjà accepté, démarré ou terminé
        if (attempt.commandAccepted || attempt.startConfirmed || attempt.finished) {
          return;
        }

        attempt.commandSent = true;
        attempt.commandSentAt = now();
        setPhase('waiting', '');
        schedulePoll(attempt, timings.startCheckDelayMs);
        logTrace(
          'info',
          `attempt=#${attemptId} phase=waiting cmd=test_voice try=${attempt.retryCount + 1}`
        );
        onRender();

        let resp;
        try {
          resp = await serial.testVoice(text);
        } catch (err) {
          // Réponse perdue, timeout USB ou erreur ambiguë : NE JAMAIS renvoyer automatiquement test_voice
          if (!isCurrent(attemptId)) {
            return;
          }
          if (err?.code === 'COMMAND_TIMEOUT') {
            logTrace('warn', `attempt=#${attemptId} test_voice_timeout checking_status=true`);
            const checkRes = await fetchFreshStatusBounded(attempt, timings.statusRequestTimeoutMs);
            if (!isCurrent(attemptId) || checkRes.cancelled) return;
            if (checkRes.resp?.ok && checkRes.resp.data) {
              onSyncDeviceStatus(checkRes.resp.data);
              if (checkRes.resp.data.audioPlaying === true) {
                confirmStart(attempt, 'timeout_status_playing');
                return;
              }
            }
            finishAttempt(attempt, {
              phase: 'uncertain',
              error: translate('tts.error.startUncertain'),
              source: 'test_voice_timeout',
            });
            return;
          }
          const msg = err?.message || translate('tts.error.failed');
          finishAttempt(attempt, {
            phase: 'idle',
            error: msg,
            source: 'test_voice_exception',
          });
          onToast('error', msg, 5000);
          return;
        }

        // Si déjà terminé, arrêté, annulé ou remplacé avant la réponse : ignorer complètement
        if (!isCurrent(attemptId)) {
          return;
        }

        if (resp?.ok) {
          attempt.commandAccepted = true;
          recordActiveProfile(deviceKey, attempt.request, { reliable: true });
          // Ne jamais forcer `speaking` si le démarrage réel n'est pas encore confirmé
          if (!attempt.startConfirmed && getState()?.ttsDemo?.phase !== 'waiting') {
            setPhase('waiting', '');
            onRender();
          }
          return;
        }

        // Refus explicite de test_voice : si l'audio a déjà démarré/fini entre-temps, ne pas relancer
        if (attempt.startConfirmed || attempt.finished || attempt.commandAccepted) {
          return;
        }

        const errCode = normUpper(resp?.error);
        const isRecoverableTransient =
          errCode === 'RECONNECTING' ||
          (errCode === 'SESSION_NOT_READY' &&
            isTransientContextForSessionNotReady(attempt, getState()?.deviceStatus));

        if (
          isRecoverableTransient &&
          !NON_TRANSIENT_ERROR_CODES.has(errCode) &&
          attempt.retryCount < timings.maxTransientRetries &&
          attempt.prepDeadline - now() > 0
        ) {
          // Annuler la minuterie de démarrage de la tentative refusée
          clearAttemptTimers(attempt);
          attempt.commandSent = false;
          attempt.retryCount += 1;
          attempt.sawTransientSignal = true;

          setPhase('reconnecting', '');
          logTrace(
            'info',
            `attempt=#${attemptId} test_voice_transient code=${errCode} retry=${attempt.retryCount}/${timings.maxTransientRetries} remaining=${Math.max(0, attempt.prepDeadline - now())}ms`
          );
          onRender();

          const retryPauseMs = Math.min(timings.retryDelayMs, Math.max(0, attempt.prepDeadline - now()));
          if (retryPauseMs > 0) {
            const waited = await waitCancellable(retryPauseMs, attemptId);
            if (!waited || !isCurrent(attemptId)) return;
          }

          const waitAgain = await waitForSessionReady(attempt, {
            requireFresh: true,
            initialDelay: false,
          });
          if (!isCurrent(attemptId) || waitAgain.cancelled) return;
          if (waitAgain.fatalError) {
            finishAttempt(attempt, {
              phase: 'idle',
              error: waitAgain.fatalError.message,
              source: `retry_${waitAgain.fatalError.code}`,
            });
            onToast('error', waitAgain.fatalError.message, 5000);
            return;
          }
          if (waitAgain.timedOut || !waitAgain.ready) {
            finishAttempt(attempt, {
              phase: 'idle',
              error: translate('tts.error.sessionNotReady'),
              source: 'readiness_timeout',
            });
            return;
          }
          continue;
        }

        // Refus non transitoire ou relances / budget épuisés
        const exhaustedTransient = isRecoverableTransient;
        const msg = exhaustedTransient
          ? translate('tts.error.sessionNotReady')
          : mapErrorCodeMessage(errCode, resp?.message);
        finishAttempt(attempt, {
          phase: 'idle',
          error: msg,
          source: exhaustedTransient ? 'transient_retries_exhausted' : `test_voice_rejected_${errCode || 'UNKNOWN'}`,
        });
        if (!exhaustedTransient) {
          onToast('error', msg, 5000);
        }
        return;
      }
    } catch (err) {
      if (!isCurrent(attemptId)) {
        return;
      }
      invalidateActiveProfile('speak_exception');
      const msg = mapErrorCodeMessage(err?.code, err?.message);
      finishAttempt(attempt, {
        phase: 'idle',
        error: msg,
        source: 'speak_exception',
      });
      onToast('error', msg, 5000);
    }
  }

  async function stop() {
    const prev = activeAttempt;
    attemptSeq += 1;
    if (prev) {
      clearAttemptTimers(prev);
      prev.finished = true;
      activeAttempt = null;
      if (prev.awaitingReadiness || (prev.appliedProfileChange && !prev.commandAccepted)) {
        invalidateActiveProfile('stopped_during_prepare');
      }
    }
    lastStopAt = now();
    onSyncAudioPlaying(false);
    setPhase('stopped', '');
    logTrace('info', `attempt=#${prev ? prev.id : 0} phase=stopped`);
    onRender();

    if (getState()?.connectionState === 'connected') {
      await serial.stop().catch(() => {});
    }
  }

  function handleEvent(ev, data = {}) {
    if (!activeAttempt || !isOnTtsView()) {
      return false;
    }

    const attempt = activeAttempt;

    // Événements utiles pendant la préparation / reconnexion de session
    if (ev === 'session_changed') {
      const evProv = normProvider(data?.provider);
      const readyFlag = data?.ready === true || isSessionStateReady(data?.sessionState);
      if (!readyFlag) {
        attempt.sawTransientSignal = true;
        return false;
      }
      if (attempt.awaitingReadiness && (!evProv || evProv === attempt.request.provider)) {
        attempt.freshReadyObserved = true;
        if (typeof attempt.wakeReadiness === 'function') {
          attempt.wakeReadiness('session_changed');
        }
      }
      return false;
    }

    if (ev === 'config_applied') {
      const evProv = normProvider(data?.provider);
      if (attempt.awaitingReadiness && (!evProv || evProv === attempt.request.provider)) {
        if (typeof attempt.wakeReadiness === 'function') {
          attempt.wakeReadiness('config_applied');
        }
      }
      return false;
    }

    if (ev === 'wifi_changed') {
      if (data?.connected === false && attempt.awaitingReadiness) {
        attempt.freshFatalError = {
          code: 'WIFI_DISCONNECTED',
          message: translate('tts.error.wifiDisconnected'),
        };
        if (typeof attempt.wakeReadiness === 'function') {
          attempt.wakeReadiness('wifi_disconnected');
        }
      }
      return false;
    }

    if (ev === 'error') {
      const code = normUpper(data?.code);
      if (code === 'VOICE_ERROR' || code === 'PROFILE_APPLY_FAILED' || code === 'RECONNECT_TIMEOUT') {
        const msg = data?.message || translate('tts.error.failed');
        if (code === 'PROFILE_APPLY_FAILED' || code === 'RECONNECT_TIMEOUT') {
          invalidateActiveProfile(`event_${code}`);
        }
        if (attempt.awaitingReadiness) {
          attempt.freshFatalError = { code, message: msg };
          if (typeof attempt.wakeReadiness === 'function') {
            attempt.wakeReadiness(`error_${code}`);
          }
          return true;
        }
        if (attempt.commandSent) {
          finishAttempt(attempt, {
            phase: 'idle',
            error: msg,
            audioPlaying: false,
            source: `device_error_${code}`,
          });
          return true;
        }
      }
      return false;
    }

    if (ev === 'status_changed') {
      if (attempt.awaitingReadiness) {
        const fatal = getNonTransientStatusError(data, attempt.request.provider);
        if (fatal) {
          attempt.freshFatalError = fatal;
          if (typeof attempt.wakeReadiness === 'function') {
            attempt.wakeReadiness(`status_${fatal.code}`);
          }
          return false;
        }
        if (
          TRANSIENT_DISPLAY_STATES.has(normUpper(data?.state)) ||
          isSessionStateTransient(data?.sessionState)
        ) {
          attempt.sawTransientSignal = true;
          return false;
        }
        if (isStatusReadyForRequest(data, attempt.request)) {
          attempt.freshReadyObserved = true;
          if (typeof attempt.wakeReadiness === 'function') {
            attempt.wakeReadiness('status_changed');
          }
        }
        return false;
      }

      if (!attempt.commandSent) {
        return false;
      }

      if (typeof data?.audioPlaying !== 'boolean') {
        return false;
      }
      if (data.audioPlaying === true) {
        if (!attempt.startConfirmed) {
          confirmStart(attempt, 'status_changed');
          return true;
        }
        attempt.consecutiveStatusErrors = 0;
        return false;
      }
      // data.audioPlaying === false : uniquement valide après confirmation de démarrage
      if (attempt.startConfirmed) {
        finishAttempt(attempt, {
          phase: 'done',
          error: '',
          audioPlaying: false,
          source: 'status_changed_idle',
        });
        return true;
      }
      return false;
    }

    // Événements audio : uniquement valides après l'envoi de test_voice
    if (!attempt.commandSent) {
      return false;
    }

    if (ev === 'audio_started') {
      confirmStart(attempt, 'audio_started');
      return true;
    }

    if (ev === 'audio_finished') {
      if (attempt.startConfirmed) {
        finishAttempt(attempt, {
          phase: 'done',
          error: '',
          audioPlaying: false,
          source: 'audio_finished',
        });
        return true;
      }

      // Fin reçue sans début préalable : vérifier si un STOP récent rend l'événement ambigu
      const ambiguous = lastStopAt > 0 && now() - lastStopAt <= timings.recentStopWindowMs;
      if (ambiguous) {
        logTrace('info', `attempt=#${attempt.id} ambiguous_audio_finished verifying_status=true`);
        verifyAmbiguousFinish(attempt.id);
        return true;
      }

      finishAttempt(attempt, {
        phase: 'done',
        error: '',
        audioPlaying: false,
        source: 'audio_finished_without_start',
      });
      return true;
    }

    return false;
  }

  function cleanup({ reason = 'cleanup' } = {}) {
    const prev = activeAttempt;
    attemptSeq += 1;
    if (prev) {
      clearAttemptTimers(prev);
      prev.finished = true;
      activeAttempt = null;
      logTrace('info', `attempt=#${prev.id} cleanup reason=${reason}`);
    }
    invalidateActiveProfile('', { requireRefresh: reason === 'disconnect' || reason === 'leave_example' || reason === 'reset' });
    setPhase('idle', '');
  }

  return {
    speak,
    stop,
    handleEvent,
    cleanup,
    invalidateActiveProfile,
    hasActiveAttempt: () => Boolean(activeAttempt),
    getActiveAttemptId: () => (activeAttempt ? activeAttempt.id : null),
  };
}
