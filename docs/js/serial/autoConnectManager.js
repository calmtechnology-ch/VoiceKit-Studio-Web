/**
 * Gestionnaire centralisé de connexion intelligente Web Serial — VoiceKit Studio v0.5.2.
 *
 * Responsabilités :
 * - Recherche automatique des ports déjà autorisés au démarrage (getPorts(), jamais requestPort())
 * - Détection du branchement et du débranchement USB à chaud (connect / disconnect)
 * - Identification fiable du firmware VoiceKit Studio sans envoyer de commande de configuration avant validation
 * - Distinction de plusieurs CoreS3 (auto-connexion si non ambigu, sélecteur intégré sinon)
 * - Respect strict de la déconnexion volontaire (aucune reconnexion immédiate)
 * - Gestion propre des ports occupés sans boucle infinie ni proposition de réinstallation
 * - Coordination stricte avec SerialPortCoordinator (suspension totale pendant le flashage)
 * - Prévention des connexions simultanées et des résultats tardifs (jeton de génération)
 */

import {
  createKnownDevicesStore,
  extractSafeUsbInfo,
  isReasonableSerialCandidate,
} from './knownDevicesStore.js';

export const AUTO_CONNECT_STATES = Object.freeze({
  IDLE: 'IDLE',
  SEARCHING: 'SEARCHING',
  WAITING_FOR_PERMISSION: 'WAITING_FOR_PERMISSION',
  CONNECTING: 'CONNECTING',
  IDENTIFYING: 'IDENTIFYING',
  LOADING_CONFIGURATION: 'LOADING_CONFIGURATION',
  CONNECTED: 'CONNECTED',
  MANUALLY_DISCONNECTED: 'MANUALLY_DISCONNECTED',
  PORT_BUSY: 'PORT_BUSY',
  FLASHING: 'FLASHING',
  ERROR: 'ERROR',
});

export const DISCONNECT_REASONS = Object.freeze({
  MANUAL: 'manual',
  UNPLUGGED: 'unplugged',
  TRANSPORT_ERROR: 'transport_error',
  DEVICE_REBOOT: 'device_reboot',
  FLASHER: 'flasher',
});

function delay(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export function createAutoConnectManager({
  serialApi = typeof navigator !== 'undefined' ? navigator.serial : null,
  serialClient,
  portCoordinator = null,
  knownDevicesStore = createKnownDevicesStore(),
  hotplugDelayMs = 350,
  probeTimeoutMs = 1200,
  probeSettleMs = 80,
  onLoadConfiguration = null,
  onStateChange = null,
  onMultipleDevices = null,
  onClearMultipleDevices = null,
  onNotice = null,
  onLog = null,
} = {}) {
  let state = AUTO_CONNECT_STATES.IDLE;
  let lastError = null;
  let lastDisconnectReason = null;
  let statusText = '';

  let started = false;
  let destroyed = false;
  let attemptGeneration = 0;
  let connectInFlight = false;

  // Déconnexion volontaire : empêche toute reconnexion immédiate tant que
  // l'utilisateur ne clique pas sur Connecter ou ne débranche/rebranche pas réellement.
  let manualDisconnectActive = false;
  let manuallyDisconnectedPort = null;

  // Redémarrage volontaire du CoreS3 (distingué d'un débranchement physique)
  let rebootExpectedUntil = 0;

  // Timers annulables
  let hotplugTimer = null;

  // Cache en mémoire des métadonnées observées pendant la session (clé = objet SerialPort)
  const sessionPortMeta = new WeakMap();

  function log(level, msg) {
    if (typeof onLog === 'function') {
      try {
        onLog(level, 'AutoConnect', msg);
      } catch {
        // ignore
      }
    }
  }

  function isSupported() {
    return Boolean(
      serialApi &&
        typeof serialApi.requestPort === 'function' &&
        typeof serialApi.getPorts === 'function'
    );
  }

  function isFlashing() {
    return Boolean(portCoordinator && typeof portCoordinator.isFlashing === 'function' && portCoordinator.isFlashing());
  }

  function isConnected() {
    return Boolean(serialClient && typeof serialClient.isConnected === 'function' && serialClient.isConnected());
  }

  function emitState() {
    if (typeof onStateChange === 'function') {
      try {
        onStateChange(getSnapshot());
      } catch {
        // ignore
      }
    }
  }

  function setState(nextState, { error = null, text = '', disconnectReason = undefined } = {}) {
    state = nextState;
    lastError = error;
    statusText = text;
    if (disconnectReason !== undefined) {
      lastDisconnectReason = disconnectReason;
    }
    emitState();
  }

  function clearHotplugTimer() {
    if (hotplugTimer) {
      clearTimeout(hotplugTimer);
      hotplugTimer = null;
    }
  }

  function cancelActiveAttempts() {
    attemptGeneration += 1;
    clearHotplugTimer();
    return attemptGeneration;
  }

  function getSnapshot() {
    return {
      state,
      error: lastError,
      statusText,
      lastDisconnectReason,
      manualDisconnectActive,
      connectInFlight,
    };
  }

  function recordDeviceMetadata({ port, deviceInfo, activeConfig } = {}) {
    const targetPort = port || serialClient?.getActivePort?.() || null;
    const usbInfo = extractSafeUsbInfo(targetPort);
    const deviceId = deviceInfo?.deviceId || '';
    const assistantName =
      activeConfig?.assistantName || activeConfig?.profileName || '';
    const provider =
      activeConfig?.provider === 'openai' || activeConfig?.provider === 'gemini'
        ? activeConfig.provider
        : '';

    const meta = {
      deviceId,
      usbInfo,
      assistantName,
      provider,
      firmwareVersion: deviceInfo?.version || '',
      board: deviceInfo?.board || '',
    };

    if (targetPort && typeof targetPort === 'object') {
      sessionPortMeta.set(targetPort, meta);
    }

    knownDevicesStore.rememberDevice(meta);
  }

  function buildCandidateDescriptor(port, probeInfo, index) {
    const usbInfo = extractSafeUsbInfo(port);
    const sessionMeta = sessionPortMeta.get(port) || null;
    const deviceId = probeInfo?.deviceId || sessionMeta?.deviceId || '';
    const stored = deviceId ? knownDevicesStore.findByDeviceId(deviceId) : null;

    const assistantName = sessionMeta?.assistantName || stored?.assistantName || '';
    const provider = sessionMeta?.provider || stored?.provider || '';
    const firmwareVersion = probeInfo?.version || sessionMeta?.firmwareVersion || stored?.firmwareVersion || '';

    return {
      port,
      index,
      deviceId,
      usbInfo,
      assistantName,
      provider,
      firmwareVersion,
      label: assistantName || `CoreS3 ${index + 1}`,
      providerLabel:
        provider === 'openai'
          ? 'Assistant OpenAI'
          : provider === 'gemini'
          ? 'Assistant Gemini'
          : firmwareVersion
          ? `VoiceKit v${firmwareVersion}`
          : 'M5Stack CoreS3',
    };
  }

  /**
   * Connecte et charge un port spécifique via serialClient.connectWithPort()
   * en garantissant l'annulation des tentatives obsolètes.
   */
  async function connectSpecificPort(targetPort, { gen, trigger = 'auto', isAuto = true } = {}) {
    if (!targetPort) return { ok: false, reason: 'no_port' };
    if (destroyed || gen !== attemptGeneration || isFlashing()) {
      return { ok: false, reason: 'cancelled' };
    }

    connectInFlight = true;
    setState(AUTO_CONNECT_STATES.CONNECTING, { text: 'Connexion à votre CoreS3…' });

    try {
      const deviceInfo = await serialClient.connectWithPort(targetPort, {
        onPhase: (phase) => {
          if (gen !== attemptGeneration || destroyed) return;
          if (phase === 'identifying') {
            setState(AUTO_CONNECT_STATES.IDENTIFYING, { text: 'Connexion à votre CoreS3…' });
          }
        },
      });

      if (gen !== attemptGeneration || destroyed || isFlashing()) {
        // Une opération plus récente (ou un flashage) a pris le relais : refermer proprement
        try {
          await serialClient.disconnect();
        } catch {
          // ignore
        }
        return { ok: false, reason: 'stale' };
      }

      // Mémoriser l'identité de base dès l'identification réussie
      recordDeviceMetadata({ port: targetPort, deviceInfo });

      setState(AUTO_CONNECT_STATES.LOADING_CONFIGURATION, {
        text: 'Lecture de votre configuration…',
      });

      if (typeof onLoadConfiguration === 'function') {
        const loadResult = await onLoadConfiguration({ deviceInfo, port: targetPort, trigger });
        if (gen !== attemptGeneration || destroyed || isFlashing() || !isConnected()) {
          return { ok: false, reason: 'stale_after_load' };
        }
        if (loadResult && loadResult.ok === false) {
          setState(AUTO_CONNECT_STATES.ERROR, {
            error: loadResult.error || { code: 'DEVICE_READ_ERROR', message: loadResult.message || '' },
            text: loadResult.message || 'Lecture impossible.',
          });
          return { ok: false, reason: 'load_error', error: loadResult.error };
        }
        if (loadResult?.activeConfig) {
          recordDeviceMetadata({
            port: targetPort,
            deviceInfo,
            activeConfig: loadResult.activeConfig,
          });
        }
      }

      manualDisconnectActive = false;
      manuallyDisconnectedPort = null;
      setState(AUTO_CONNECT_STATES.CONNECTED, { text: 'CoreS3 connecté' });
      log('info', `CoreS3 connecté (${trigger}${deviceInfo?.deviceId ? ` · ${deviceInfo.deviceId}` : ''}).`);
      return { ok: true, deviceInfo };
    } catch (err) {
      if (gen !== attemptGeneration || destroyed || isFlashing()) {
        return { ok: false, reason: 'stale_error' };
      }

      const code = err?.code || (err?.name === 'NetworkError' ? 'PORT_BUSY' : 'NO_RESPONSE');
      if (code === 'PORT_BUSY') {
        setState(AUTO_CONNECT_STATES.PORT_BUSY, {
          error: { code: 'PORT_BUSY', message: err?.message || '' },
          text: 'Votre CoreS3 est peut-être utilisé par une autre application.',
        });
        log('warn', `Port occupé lors de la connexion (${trigger}).`);
        return { ok: false, reason: 'port_busy', error: err };
      }

      if (isAuto && (code === 'NO_RESPONSE' || code === 'INCOMPATIBLE_FIRMWARE')) {
        // En détection automatique, un port incompatible ou silencieux ne bloque pas l'accueil
        // et ne déclenche jamais aucune commande de configuration.
        log('info', `Port ignoré en détection automatique (${code}).`);
        setState(AUTO_CONNECT_STATES.IDLE, { error: null, text: '' });
        return { ok: false, reason: 'incompatible', error: err };
      }

      setState(AUTO_CONNECT_STATES.ERROR, {
        error: { code, message: err?.message || '' },
        text: err?.message || 'Échec de connexion USB.',
      });
      return { ok: false, reason: 'error', error: err };
    } finally {
      if (gen === attemptGeneration) {
        connectInFlight = false;
      }
    }
  }

  /**
   * Interroge navigator.serial.getPorts() et connecte automatiquement si un unique
   * CoreS3 compatible est identifiable sans ambiguïté.
   * Ne appelle JAMAIS requestPort().
   */
  async function scanAndAutoConnect({ trigger = 'startup', preferredPort = null } = {}) {
    if (destroyed || !isSupported()) return { ok: false, reason: 'unsupported' };
    if (isFlashing()) {
      setState(AUTO_CONNECT_STATES.FLASHING, { text: 'Installation en cours…' });
      return { ok: false, reason: 'flashing' };
    }
    if (isConnected()) {
      // CAS D : un appareil est déjà connecté — ne jamais basculer automatiquement
      return { ok: false, reason: 'already_connected' };
    }
    if (manualDisconnectActive) {
      return { ok: false, reason: 'manually_disconnected' };
    }
    if (connectInFlight) {
      return { ok: false, reason: 'busy' };
    }

    const gen = ++attemptGeneration;
    connectInFlight = true;

    let authorizedPorts = [];
    try {
      authorizedPorts = await serialApi.getPorts();
    } catch (err) {
      if (gen === attemptGeneration) {
        connectInFlight = false;
        setState(AUTO_CONNECT_STATES.IDLE, { error: null, text: '' });
      }
      log('warn', `Impossible de lister les ports autorisés : ${err?.message || err}`);
      return { ok: false, reason: 'get_ports_failed' };
    }

    if (destroyed || gen !== attemptGeneration || isFlashing() || isConnected()) {
      if (gen === attemptGeneration) connectInFlight = false;
      return { ok: false, reason: 'cancelled' };
    }

    if (!Array.isArray(authorizedPorts) || authorizedPorts.length === 0) {
      connectInFlight = false;
      setState(AUTO_CONNECT_STATES.IDLE, { error: null, text: '' });
      return { ok: false, reason: 'no_authorized_ports' };
    }

    const knownDevices = knownDevicesStore.getAll();
    const candidates = authorizedPorts.filter((p) => isReasonableSerialCandidate(p, knownDevices));

    if (candidates.length === 0) {
      connectInFlight = false;
      setState(AUTO_CONNECT_STATES.IDLE, { error: null, text: '' });
      return { ok: false, reason: 'no_compatible_candidates' };
    }

    // Afficher l'état Recherche uniquement lorsqu'au moins un candidat autorisé existe
    // (évite tout clignotement à la première utilisation sans appareil).
    setState(AUTO_CONNECT_STATES.SEARCHING, {
      text: trigger === 'hotplug' ? 'Appareil USB détecté…' : 'Recherche de votre CoreS3…',
    });

    // CAS A / B : un seul port candidat -> connexion directe avec identification réelle
    if (candidates.length === 1) {
      connectInFlight = false;
      return connectSpecificPort(candidates[0], { gen, trigger, isAuto: true });
    }

    // Plusieurs ports candidats : sonder en lecture seule (hello uniquement) pour filtrer
    // les appareils non-VoiceKit et identifier individuellement les CoreS3 compatibles.
    const compatible = [];
    let busyCount = 0;

    // Si un port précis vient d'être branché, le placer en tête pour l'affichage
    const ordered = preferredPort && candidates.includes(preferredPort)
      ? [preferredPort, ...candidates.filter((p) => p !== preferredPort)]
      : candidates;

    for (let i = 0; i < ordered.length; i += 1) {
      if (destroyed || gen !== attemptGeneration || isFlashing() || isConnected()) {
        if (gen === attemptGeneration) connectInFlight = false;
        return { ok: false, reason: 'cancelled' };
      }

      const candidatePort = ordered[i];
      if (typeof serialClient.probePort === 'function') {
        const probe = await serialClient.probePort(candidatePort, { timeoutMs: probeTimeoutMs });
        if (destroyed || gen !== attemptGeneration || isFlashing() || isConnected()) {
          if (gen === attemptGeneration) connectInFlight = false;
          return { ok: false, reason: 'cancelled' };
        }
        if (probe.ok && probe.deviceInfo) {
          compatible.push(buildCandidateDescriptor(candidatePort, probe.deviceInfo, compatible.length));
        } else if (probe.code === 'PORT_BUSY') {
          busyCount += 1;
        }
      } else {
        // Fallback si probePort n'est pas fourni (ex. stub minimal)
        compatible.push(buildCandidateDescriptor(candidatePort, null, compatible.length));
      }
    }

    if (destroyed || gen !== attemptGeneration || isFlashing() || isConnected()) {
      if (gen === attemptGeneration) connectInFlight = false;
      return { ok: false, reason: 'cancelled' };
    }

    // CAS B : un seul candidat réellement compatible VoiceKit Studio -> connexion automatique
    if (compatible.length === 1) {
      if (probeSettleMs > 0) await delay(probeSettleMs);
      if (destroyed || gen !== attemptGeneration || isFlashing() || isConnected()) {
        if (gen === attemptGeneration) connectInFlight = false;
        return { ok: false, reason: 'cancelled' };
      }
      connectInFlight = false;
      return connectSpecificPort(compatible[0].port, { gen, trigger, isAuto: true });
    }

    connectInFlight = false;

    // CAS C : plusieurs CoreS3 compatibles -> ne jamais choisir silencieusement, demander à l'utilisateur
    if (compatible.length > 1) {
      setState(AUTO_CONNECT_STATES.IDLE, { error: null, text: '' });
      log('info', `${compatible.length} CoreS3 détectés — choix utilisateur requis.`);
      if (typeof onMultipleDevices === 'function') {
        onMultipleDevices(compatible);
      }
      return { ok: false, reason: 'multiple_devices', candidates: compatible };
    }

    // Aucun candidat compatible répondu, mais au moins un port était occupé
    if (busyCount > 0) {
      setState(AUTO_CONNECT_STATES.PORT_BUSY, {
        error: { code: 'PORT_BUSY', message: 'Port série occupé.' },
        text: 'Votre CoreS3 est peut-être utilisé par une autre application.',
      });
      return { ok: false, reason: 'port_busy' };
    }

    // Tous les ports candidats étaient incompatibles ou muets
    setState(AUTO_CONNECT_STATES.IDLE, { error: null, text: '' });
    return { ok: false, reason: 'no_compatible_devices' };
  }

  /**
   * Connexion déclenchée explicitement par un clic utilisateur.
   * - Si forcePicker=false : tente d'abord les ports déjà autorisés si disponibles ;
   *   sinon ouvre le sélecteur natif requestPort().
   * - Si forcePicker=true : ouvre toujours le sélecteur natif requestPort()
   *   (ex. « Choisir un autre appareil »).
   */
  async function connectManual({ forcePicker = false } = {}) {
    if (destroyed) return { ok: false, reason: 'destroyed' };
    if (isFlashing()) {
      if (typeof onNotice === 'function') {
        onNotice('warning', 'Le CoreS3 est en cours de préparation.', 4000);
      }
      return { ok: false, reason: 'flashing' };
    }

    if (!serialClient?.isSupported?.()) {
      const err = new Error('Web Serial API indisponible. Utilisez Google Chrome ou Microsoft Edge sur PC.');
      err.code = 'WEB_SERIAL_UNAVAILABLE';
      setState(AUTO_CONNECT_STATES.ERROR, {
        error: { code: 'WEB_SERIAL_UNAVAILABLE', message: err.message },
        text: err.message,
      });
      return { ok: false, reason: 'unsupported', error: err };
    }

    // Toute action explicite réactive la reconnexion automatique
    manualDisconnectActive = false;
    manuallyDisconnectedPort = null;
    if (typeof onClearMultipleDevices === 'function') {
      onClearMultipleDevices();
    }

    const gen = cancelActiveAttempts();
    connectInFlight = true;

    // Si on ne force pas le sélecteur natif, vérifier d'abord si un port autorisé peut être réutilisé
    if (!forcePicker && isSupported()) {
      try {
        const ports = await serialApi.getPorts();
        if (gen !== attemptGeneration || destroyed || isFlashing()) {
          if (gen === attemptGeneration) connectInFlight = false;
          return { ok: false, reason: 'cancelled' };
        }
        const known = knownDevicesStore.getAll();
        const candidates = (ports || []).filter((p) => isReasonableSerialCandidate(p, known));
        if (candidates.length === 1) {
          connectInFlight = false;
          return connectSpecificPort(candidates[0], { gen, trigger: 'manual_reuse', isAuto: false });
        }
        if (candidates.length > 1) {
          connectInFlight = false;
          return scanAndAutoConnect({ trigger: 'manual_reuse' });
        }
      } catch {
        // Basculer sur le sélecteur natif
      }
    }

    if (gen !== attemptGeneration || destroyed || isFlashing()) {
      if (gen === attemptGeneration) connectInFlight = false;
      return { ok: false, reason: 'cancelled' };
    }

    setState(AUTO_CONNECT_STATES.WAITING_FOR_PERMISSION, {
      text: 'Sélectionnez votre CoreS3 dans la fenêtre du navigateur.',
    });

    let selectedPort = null;
    try {
      selectedPort = await serialApi.requestPort();
    } catch (err) {
      if (gen === attemptGeneration) {
        connectInFlight = false;
      }
      const cancelled = err?.name === 'NotFoundError';
      if (cancelled) {
        // Annulation silencieuse : retour à l'accueil sans erreur alarmante
        setState(AUTO_CONNECT_STATES.IDLE, { error: null, text: '' });
        return { ok: false, reason: 'user_cancelled' };
      }
      setState(AUTO_CONNECT_STATES.ERROR, {
        error: { code: 'PORT_ERROR', message: err?.message || 'Erreur port USB.' },
        text: err?.message || 'Erreur port USB.',
      });
      return { ok: false, reason: 'port_error', error: err };
    }

    if (gen !== attemptGeneration || destroyed || isFlashing()) {
      if (gen === attemptGeneration) connectInFlight = false;
      return { ok: false, reason: 'cancelled' };
    }

    connectInFlight = false;
    return connectSpecificPort(selectedPort, { gen, trigger: 'manual_picker', isAuto: false });
  }

  /**
   * Connexion à un candidat choisi dans le sélecteur intégré multi-CoreS3.
   */
  async function selectCandidatePort(port) {
    if (!port || destroyed || isFlashing()) return { ok: false, reason: 'invalid' };
    manualDisconnectActive = false;
    manuallyDisconnectedPort = null;
    if (typeof onClearMultipleDevices === 'function') {
      onClearMultipleDevices();
    }
    const gen = cancelActiveAttempts();
    return connectSpecificPort(port, { gen, trigger: 'multi_picker', isAuto: false });
  }

  /**
   * Déconnexion volontaire (Mon CoreS3 -> Déconnecter).
   * Empêche toute reconnexion immédiate pour cet appareil.
   */
  async function disconnectManual() {
    cancelActiveAttempts();
    connectInFlight = false;
    const activePort = serialClient?.getActivePort?.() || null;
    manualDisconnectActive = true;
    manuallyDisconnectedPort = activePort;
    setState(AUTO_CONNECT_STATES.MANUALLY_DISCONNECTED, {
      error: null,
      text: 'CoreS3 déconnecté.',
      disconnectReason: DISCONNECT_REASONS.MANUAL,
    });
    if (serialClient && typeof serialClient.disconnect === 'function') {
      await serialClient.disconnect();
    }
  }

  /**
   * Indique qu'un redémarrage du CoreS3 vient d'être demandé.
   */
  function notifyDeviceRebootRequested() {
    rebootExpectedUntil = Date.now() + 12000;
  }

  /**
   * Appelé par app.js lorsque serialClient signale une déconnexion.
   */
  function handleSerialDisconnected({ reason = 'manual', port = null } = {}) {
    if (isFlashing() || reason === 'flasher') {
      setState(AUTO_CONNECT_STATES.FLASHING, {
        error: null,
        text: 'Installation en cours…',
        disconnectReason: DISCONNECT_REASONS.FLASHER,
      });
      return DISCONNECT_REASONS.FLASHER;
    }

    if (reason === 'manual' && manualDisconnectActive) {
      setState(AUTO_CONNECT_STATES.MANUALLY_DISCONNECTED, {
        error: null,
        text: 'CoreS3 déconnecté.',
        disconnectReason: DISCONNECT_REASONS.MANUAL,
      });
      return DISCONNECT_REASONS.MANUAL;
    }

    if (reason === 'unplugged') {
      const isExpectedReboot = Date.now() < rebootExpectedUntil;
      if (isExpectedReboot) {
        rebootExpectedUntil = 0;
        setState(AUTO_CONNECT_STATES.IDLE, {
          error: null,
          text: 'Votre CoreS3 redémarre…',
          disconnectReason: DISCONNECT_REASONS.DEVICE_REBOOT,
        });
        return DISCONNECT_REASONS.DEVICE_REBOOT;
      }
      // Un débranchement physique réarme la reconnexion automatique pour le prochain branchement
      if (manuallyDisconnectedPort && (!port || port === manuallyDisconnectedPort)) {
        manualDisconnectActive = false;
        manuallyDisconnectedPort = null;
      }
      setState(AUTO_CONNECT_STATES.IDLE, {
        error: null,
        text: 'Votre CoreS3 a été déconnecté.',
        disconnectReason: DISCONNECT_REASONS.UNPLUGGED,
      });
      return DISCONNECT_REASONS.UNPLUGGED;
    }

    if (reason === 'error') {
      return DISCONNECT_REASONS.TRANSPORT_ERROR;
    }

    return DISCONNECT_REASONS.MANUAL;
  }

  /**
   * Coordination avec le flashage (SerialPortCoordinator).
   */
  function handleFlasherStateChange(flashing) {
    if (flashing) {
      cancelActiveAttempts();
      connectInFlight = false;
      if (typeof onClearMultipleDevices === 'function') {
        onClearMultipleDevices();
      }
      setState(AUTO_CONNECT_STATES.FLASHING, {
        error: null,
        text: 'Installation en cours…',
        disconnectReason: DISCONNECT_REASONS.FLASHER,
      });
    } else if (state === AUTO_CONNECT_STATES.FLASHING) {
      setState(AUTO_CONNECT_STATES.IDLE, { error: null, text: '' });
    }
  }

  /**
   * Reconnexion unique et coordonnée après un flashage réussi.
   * Évite toute double tentative entre le flasheur et les événements connect USB.
   */
  async function reconnectAfterFlash(port = null) {
    if (destroyed) throw new Error('Gestionnaire arrêté.');
    if (isFlashing()) throw new Error('Flashage toujours en cours.');

    manualDisconnectActive = false;
    manuallyDisconnectedPort = null;
    const gen = cancelActiveAttempts();

    if (port) {
      const res = await connectSpecificPort(port, { gen, trigger: 'post_flash', isAuto: false });
      if (res.ok) return res.deviceInfo;
      // Si le port d'avant flashage a changé après redémarrage, tenter getPorts()
    }

    if (isSupported()) {
      const ports = await serialApi.getPorts();
      if (gen !== attemptGeneration || destroyed || isFlashing()) {
        throw new Error('Reconnexion annulée.');
      }
      const known = knownDevicesStore.getAll();
      const candidates = (ports || []).filter((p) => isReasonableSerialCandidate(p, known));
      if (candidates.length === 1) {
        const res = await connectSpecificPort(candidates[0], {
          gen,
          trigger: 'post_flash_scan',
          isAuto: false,
        });
        if (res.ok) return res.deviceInfo;
      }
    }

    throw new Error('Reconnexion manuelle nécessaire après redémarrage.');
  }

  function handleUsbConnectEvent(event) {
    if (destroyed) return;
    const connectedPort = event?.target || event?.port || null;

    if (isFlashing()) {
      log('info', 'Événement USB connect ignoré (flashage en cours).');
      return;
    }

    if (isConnected()) {
      // CAS D : un second CoreS3 est branché alors qu'un premier est actif -> conserver la connexion active
      log('info', 'Second appareil USB détecté pendant une session active — connexion actuelle conservée.');
      return;
    }

    if (manualDisconnectActive) {
      // Si c'est un autre port ou après débranchement physique, autoriser ;
      // si c'est le même port encore marqué déconnecté volontairement, ne rien faire.
      if (!connectedPort || connectedPort === manuallyDisconnectedPort) {
        return;
      }
      manualDisconnectActive = false;
      manuallyDisconnectedPort = null;
    }

    if (connectInFlight) return;

    clearHotplugTimer();
    const waitMs = Math.max(0, Number(hotplugDelayMs) || 0);
    if (waitMs === 0) {
      scanAndAutoConnect({ trigger: 'hotplug', preferredPort: connectedPort });
      return;
    }

    setState(AUTO_CONNECT_STATES.SEARCHING, { text: 'Appareil USB détecté…' });
    hotplugTimer = setTimeout(() => {
      hotplugTimer = null;
      if (destroyed || isFlashing() || isConnected() || manualDisconnectActive) return;
      scanAndAutoConnect({ trigger: 'hotplug', preferredPort: connectedPort });
    }, waitMs);
  }

  function handleUsbDisconnectEvent(event) {
    if (destroyed) return;
    const disconnectedPort = event?.target || event?.port || null;

    // Un vrai débranchement physique réarme la reconnexion automatique pour cet appareil
    if (manualDisconnectActive && (!manuallyDisconnectedPort || disconnectedPort === manuallyDisconnectedPort)) {
      manualDisconnectActive = false;
      manuallyDisconnectedPort = null;
      if (state === AUTO_CONNECT_STATES.MANUALLY_DISCONNECTED) {
        setState(AUTO_CONNECT_STATES.IDLE, { error: null, text: '' });
      }
    }

    // Si une tentative était en cours pendant le débranchement, l'annuler proprement
    if (connectInFlight && !isConnected()) {
      cancelActiveAttempts();
      connectInFlight = false;
      if (!isFlashing()) {
        setState(AUTO_CONNECT_STATES.IDLE, { error: null, text: '' });
      }
    }
  }

  async function start() {
    if (started || destroyed) return;
    started = true;

    if (!isSupported()) {
      return;
    }

    if (typeof serialApi.addEventListener === 'function') {
      serialApi.addEventListener('connect', handleUsbConnectEvent);
      serialApi.addEventListener('disconnect', handleUsbDisconnectEvent);
    }

    await scanAndAutoConnect({ trigger: 'startup' });
  }

  function destroy() {
    if (destroyed) return;
    destroyed = true;
    cancelActiveAttempts();
    if (started && serialApi && typeof serialApi.removeEventListener === 'function') {
      serialApi.removeEventListener('connect', handleUsbConnectEvent);
      serialApi.removeEventListener('disconnect', handleUsbDisconnectEvent);
    }
    started = false;
  }

  return {
    start,
    destroy,
    scanAndAutoConnect,
    connectManual,
    selectCandidatePort,
    disconnectManual,
    reconnectAfterFlash,
    notifyDeviceRebootRequested,
    handleSerialDisconnected,
    handleFlasherStateChange,
    recordDeviceMetadata,
    getState: getSnapshot,
    getKnownDevices: () => knownDevicesStore.getAll(),
  };
}
