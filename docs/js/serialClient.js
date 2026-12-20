/**
 * Client Web Serial NDJSON (protocole v1) pour VoiceKit-Studio v0.3.0.
 * - Trames NDJSON fragmentées et multiples
 * - Séparation stricte des logs firmware texte et des trames protocole
 * - Délais adaptés par nature d'opération (rapide vs reconnexion IA / NVS)
 * - Mesure de durée réelle de chaque commande (diagnostics)
 * - Détection des réponses tardives après timeout au lieu d'un abandon silencieux
 * - Priorité immédiate de STOP
 * - Libération complète du port série pour partage exclusif avec le flasheur Web
 */

export const PROTOCOL_VERSION = 1;
const MAX_LINE_BUFFER = 16384;
const LATE_RESPONSE_WINDOW_MS = 30000;
const DEFAULT_WRITE_CHUNK_BYTES = 128;
const DEFAULT_WRITE_CHUNK_DELAY_MS = 8;

function delay(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export function createSerialClient({
  serialApi = typeof navigator !== 'undefined' ? navigator.serial : null,
  baudRate = 115200,
  defaultTimeoutMs = 4000,
  applyFastTimeoutMs = 5000,
  applyReconnectTimeoutMs = 16000,
  saveTimeoutMs = 16000,
  writeChunkBytes = DEFAULT_WRITE_CHUNK_BYTES,
  writeChunkDelayMs = DEFAULT_WRITE_CHUNK_DELAY_MS,
  onConnectionChange = null,
  onEvent = null,
  onFirmwareLog = null,
  onCommandMetric = null,
  onLateResponse = null,
  onCallbackError = null,
} = {}) {
  let port = null;
  let reader = null;
  let writer = null;
  let readLoopPromise = null;

  let connectionState = 'disconnected'; // 'disconnected' | 'connecting' | 'connected'
  let statusMessage = 'Non connecté';
  let deviceInfo = null;

  let nextRequestId = 1;
  let lineBuffer = '';
  const pendingRequests = new Map();
  const timedOutRequests = new Map();
  let sendChain = Promise.resolve();
  let closing = false;

  function isSupported() {
    return Boolean(serialApi && typeof serialApi.requestPort === 'function');
  }

  function reportCallbackError(category, context, err) {
    if (typeof onCallbackError === 'function') {
      try {
        onCallbackError({
          category,
          context,
          name: err?.name || 'Error',
          message: err?.message || String(err),
          stack: typeof err?.stack === 'string' ? err.stack : '',
        });
      } catch {
        // Ne jamais laisser le rapporteur d'erreur casser le transport USB
      }
    }
  }

  function invokeCallback(callbackName, fn, context, ...args) {
    if (typeof fn !== 'function') return;
    try {
      const result = fn(...args);
      if (result && typeof result.then === 'function') {
        result.catch((err) => {
          reportCallbackError('callback_async', `${callbackName}:${context}`, err);
        });
      }
    } catch (err) {
      reportCallbackError('callback', `${callbackName}:${context}`, err);
    }
  }

  function emitConnection(extra = {}) {
    invokeCallback('onConnectionChange', onConnectionChange, connectionState, {
      supported: isSupported(),
      connectionState,
      statusMessage,
      deviceInfo,
      ...extra,
    });
  }

  function setConnection(nextState, message, extra = {}) {
    connectionState = nextState;
    statusMessage = message;
    emitConnection(extra);
  }

  function emitMetric(metric) {
    invokeCallback('onCommandMetric', onCommandMetric, metric?.cmd || 'metric', metric);
  }

  function pruneTimedOutRequests() {
    const now = Date.now();
    for (const [id, info] of timedOutRequests.entries()) {
      if (now - info.startedAt > LATE_RESPONSE_WINDOW_MS) {
        timedOutRequests.delete(id);
      }
    }
  }

  function rejectAllPending(errorMessage) {
    for (const [id, entry] of pendingRequests.entries()) {
      clearTimeout(entry.timer);
      emitMetric({
        cmd: entry.cmd,
        durationMs: Date.now() - entry.startedAt,
        ok: false,
        timedOut: false,
        error: errorMessage,
      });
      entry.reject(new Error(errorMessage));
      pendingRequests.delete(id);
    }
  }

  function handleIncomingLine(rawLine) {
    const trimmed = rawLine.trim();
    if (!trimmed) return;

    if (!trimmed.startsWith('{')) {
      invokeCallback('onFirmwareLog', onFirmwareLog, 'raw', trimmed);
      return;
    }

    let msg;
    try {
      msg = JSON.parse(trimmed);
    } catch {
      invokeCallback('onFirmwareLog', onFirmwareLog, 'non_json', trimmed);
      return;
    }

    if (!msg || typeof msg !== 'object' || msg.v !== PROTOCOL_VERSION) {
      invokeCallback('onFirmwareLog', onFirmwareLog, 'other_json', trimmed);
      return;
    }

    // Événement asynchrone poussé par le CoreS3
    if (typeof msg.ev === 'string') {
      invokeCallback('onEvent', onEvent, msg.ev, msg.ev, msg.data || {}, msg.ts || Date.now());
      return;
    }

    // Réponse explicite à une commande en attente
    if (msg.id !== undefined && pendingRequests.has(msg.id)) {
      const entry = pendingRequests.get(msg.id);
      clearTimeout(entry.timer);
      pendingRequests.delete(msg.id);
      const durationMs = Date.now() - entry.startedAt;
      emitMetric({
        cmd: entry.cmd,
        durationMs,
        ok: Boolean(msg.ok),
        timedOut: false,
        error: msg.ok ? '' : msg.error || msg.message || '',
      });
      entry.resolve(msg);
      return;
    }

    // Réponse d'erreur protocole sans identifiant de requête (ex. INVALID_JSON, LINE_TOO_LONG)
    if (msg.id === 0 && msg.ok === false) {
      const protoErrCode = msg.error || 'PROTOCOL_ERROR';
      const protoErrMsg = msg.message || `Erreur protocole firmware (${protoErrCode}).`;
      if (typeof onFirmwareLog === 'function') {
        invokeCallback('onFirmwareLog', onFirmwareLog, 'protocol_error', `[PROTOCOLE] ${protoErrCode}: ${protoErrMsg}`);
      }
      if (pendingRequests.size === 1) {
        const [[pendingId, entry]] = pendingRequests.entries();
        clearTimeout(entry.timer);
        pendingRequests.delete(pendingId);
        const durationMs = Date.now() - entry.startedAt;
        emitMetric({
          cmd: entry.cmd,
          durationMs,
          ok: false,
          timedOut: false,
          error: protoErrCode,
        });
        const err = new Error(protoErrMsg);
        err.code = protoErrCode;
        err.cmd = entry.cmd;
        err.requestId = pendingId;
        entry.reject(err);
      } else {
        emitMetric({
          cmd: msg.cmd || 'unknown',
          durationMs: 0,
          ok: false,
          timedOut: false,
          error: protoErrCode,
        });
      }
      return;
    }

    // Réponse tardive arrivée après un timeout local (ne pas ignorer silencieusement)
    if (msg.id !== undefined && timedOutRequests.has(msg.id)) {
      const info = timedOutRequests.get(msg.id);
      timedOutRequests.delete(msg.id);
      const durationMs = Date.now() - info.startedAt;
      emitMetric({
        cmd: info.cmd,
        durationMs,
        ok: Boolean(msg.ok),
        timedOut: true,
        late: true,
        error: msg.ok ? 'LATE_RESPONSE' : msg.error || 'LATE_ERROR',
      });
      if (typeof onLateResponse === 'function') {
        invokeCallback('onLateResponse', onLateResponse, info.cmd, { cmd: info.cmd, id: msg.id, msg, durationMs });
      }
    }
  }

  function feedTextChunk(chunkText) {
    lineBuffer += chunkText;
    if (lineBuffer.length > MAX_LINE_BUFFER) {
      lineBuffer = lineBuffer.slice(-MAX_LINE_BUFFER);
    }

    let nl = lineBuffer.indexOf('\n');
    while (nl >= 0) {
      const line = lineBuffer.slice(0, nl);
      lineBuffer = lineBuffer.slice(nl + 1);
      handleIncomingLine(line);
      nl = lineBuffer.indexOf('\n');
    }
  }

  async function cleanupTransport({ reason = 'manual', message = 'CoreS3 déconnecté.', fromReadLoop = false } = {}) {
    if (closing) return;
    closing = true;
    rejectAllPending(reason === 'unplugged' ? 'CoreS3 débranché.' : 'Connexion USB fermée.');
    timedOutRequests.clear();

    const curReader = reader;
    const curWriter = writer;
    const curPort = port;
    const curReadLoop = readLoopPromise;
    reader = null;
    writer = null;
    port = null;
    readLoopPromise = null;
    lineBuffer = '';

    try {
      if (curReader) {
        try { await curReader.cancel(); } catch { /* ignore */ }
        try { curReader.releaseLock(); } catch { /* ignore */ }
      }
      if (curReadLoop && !fromReadLoop) {
        try { await Promise.race([curReadLoop, delay(250)]); } catch { /* ignore */ }
      }
      if (curWriter) {
        try { curWriter.releaseLock(); } catch { /* ignore */ }
      }
      if (curPort) {
        try { await curPort.close(); } catch { /* ignore */ }
      }
    } finally {
      deviceInfo = null;
      sendChain = Promise.resolve();
      closing = false;
      setConnection('disconnected', message, { reason, port: curPort });
    }
  }

  async function startReadLoop(activePort) {
    const decoder = new TextDecoder();
    try {
      reader = activePort.readable.getReader();
    } catch (err) {
      if (!closing && port === activePort) {
        await cleanupTransport({
          reason: 'unplugged',
          message: 'CoreS3 débranché. Le firmware continue en autonome sur batterie.',
          fromReadLoop: true,
        });
      }
      return;
    }

    while (true) {
      let readResult;
      try {
        readResult = await reader.read();
      } catch {
        // Erreur physique réelle de transport USB : fermer proprement la connexion
        if (!closing && port === activePort) {
          await cleanupTransport({
            reason: 'unplugged',
            message: 'CoreS3 débranché. Le firmware continue en autonome sur batterie.',
            fromReadLoop: true,
          });
        }
        return;
      }

      const { value, done } = readResult;
      if (done) break;
      if (!value) continue;

      let text = '';
      try {
        text = typeof value === 'string' ? value : decoder.decode(value, { stream: true });
      } catch (decodeErr) {
        reportCallbackError('decode', 'TextDecoder', decodeErr);
        continue;
      }

      try {
        feedTextChunk(text);
      } catch (frameErr) {
        reportCallbackError('protocol', 'feedTextChunk', frameErr);
      }
    }
  }

  function handleDisconnectEvent(event) {
    const disconnectedPort = event?.target || event?.port;
    if (port && (!disconnectedPort || disconnectedPort === port)) {
      cleanupTransport({
        reason: 'unplugged',
        message: 'CoreS3 débranché.',
      });
    }
  }

  if (serialApi && typeof serialApi.addEventListener === 'function') {
    serialApi.addEventListener('disconnect', handleDisconnectEvent);
  }

  function writeFrameRaw(cmd, data, timeoutMs) {
    return new Promise(async (resolve, reject) => {
      if (!port || !writer) {
        reject(new Error('CoreS3 non connecté.'));
        return;
      }

      const id = nextRequestId++;
      const startedAt = Date.now();
      const frame = { v: PROTOCOL_VERSION, id, cmd };
      if (data !== undefined && data !== null) {
        frame.data = data;
      }

      const timer = setTimeout(() => {
        if (pendingRequests.has(id)) {
          pendingRequests.delete(id);
          pruneTimedOutRequests();
          timedOutRequests.set(id, { cmd, startedAt });
          const durationMs = Date.now() - startedAt;
          emitMetric({
            cmd,
            durationMs,
            ok: false,
            timedOut: true,
            error: 'TIMEOUT',
          });
          const err = new Error(`Délai dépassé pour la commande « ${cmd} ».`);
          err.code = 'COMMAND_TIMEOUT';
          err.cmd = cmd;
          err.requestId = id;
          err.durationMs = durationMs;
          reject(err);
        }
      }, timeoutMs);

      pendingRequests.set(id, { resolve, reject, timer, cmd, startedAt });

      try {
        const bytes = new TextEncoder().encode(`${JSON.stringify(frame)}\n`);
        const chunkSize = Number.isInteger(writeChunkBytes) && writeChunkBytes > 0 ? writeChunkBytes : bytes.length;
        if (bytes.length <= chunkSize) {
          await writer.write(bytes);
        } else {
          for (let offset = 0; offset < bytes.length; offset += chunkSize) {
            if (closing || !writer) {
              throw new Error('Connexion USB fermée pendant l’envoi.');
            }
            const slice = bytes.subarray(offset, Math.min(offset + chunkSize, bytes.length));
            await writer.write(slice);
            if (offset + chunkSize < bytes.length && writeChunkDelayMs > 0) {
              await delay(writeChunkDelayMs);
            }
          }
        }
      } catch (err) {
        clearTimeout(timer);
        pendingRequests.delete(id);
        emitMetric({
          cmd,
          durationMs: Date.now() - startedAt,
          ok: false,
          timedOut: false,
          error: 'WRITE_FAILED',
        });
        reject(new Error(`Échec d'envoi USB : ${err?.message || 'port indisponible'}`));
      }
    });
  }

  function sendCommand(cmd, data = undefined, { timeoutMs = defaultTimeoutMs, priority = false } = {}) {
    if (!port || !writer) {
      return Promise.reject(new Error('CoreS3 non connecté.'));
    }
    if (priority) {
      // STOP passe immédiatement sans attendre la file normale
      return writeFrameRaw(cmd, data, timeoutMs);
    }
    const chained = sendChain.then(
      () => writeFrameRaw(cmd, data, timeoutMs),
      () => writeFrameRaw(cmd, data, timeoutMs)
    );
    sendChain = chained.catch(() => {});
    return chained;
  }

  async function identifyWithRetry() {
    let lastErr = null;
    for (let attempt = 0; attempt < 3; attempt += 1) {
      try {
        const resp = await sendCommand('hello', undefined, { timeoutMs: defaultTimeoutMs });
        if (resp && resp.ok && resp.data && resp.data.firmware === 'VoiceKit-Studio') {
          return resp.data;
        }
        const err = new Error(
          resp?.data?.firmware
            ? `Firmware détecté incompatible : ${resp.data.firmware}.`
            : 'Firmware VoiceKit-Studio non détecté sur ce port USB.'
        );
        err.code = resp?.data?.firmware ? 'INCOMPATIBLE_FIRMWARE' : 'NO_RESPONSE';
        lastErr = err;
        if (err.code === 'INCOMPATIBLE_FIRMWARE') break;
      } catch (err) {
        if (!err.code) err.code = 'NO_RESPONSE';
        lastErr = err;
        if (attempt < 2) await delay(350);
      }
    }
    const finalErr = lastErr || new Error('Aucune réponse du CoreS3.');
    if (!finalErr.code) finalErr.code = 'NO_RESPONSE';
    throw finalErr;
  }

  async function openAndIdentifyPort(selectedPort, { onPhase = null } = {}) {
    try {
      setConnection('connecting', 'Ouverture du port série…');
      if (typeof onPhase === 'function') onPhase('opening');
      await selectedPort.open({ baudRate, dataBits: 8, stopBits: 1, parity: 'none' });

      port = selectedPort;
      writer = port.writable.getWriter();
      lineBuffer = '';
      readLoopPromise = startReadLoop(port);

      await delay(160);
      setConnection('connecting', 'Identification du CoreS3…');
      if (typeof onPhase === 'function') onPhase('identifying');
      deviceInfo = await identifyWithRetry();

      setConnection('connected', `CoreS3 connecté (v${deviceInfo.version})`);
      return deviceInfo;
    } catch (err) {
      const isBusy =
        err?.name === 'NetworkError' ||
        err?.name === 'InvalidStateError' ||
        /open|busy|already/i.test(String(err?.message));
      const msg = isBusy
        ? 'Votre CoreS3 est peut-être utilisé par une autre application. Fermez cette application puis réessayez.'
        : err?.message || 'Échec de connexion USB.';
      const wrapped = new Error(msg);
      wrapped.code = isBusy ? 'PORT_BUSY' : err?.code || 'NO_RESPONSE';
      await cleanupTransport({ reason: 'error', message: msg });
      throw wrapped;
    }
  }

  /**
   * Sonde en lecture seule (commande `hello` uniquement) un port candidat déjà autorisé
   * afin d'identifier un firmware VoiceKit-Studio sans modifier l'état de connexion principal
   * ni envoyer aucune commande de configuration.
   */
  async function probePort(candidatePort, { timeoutMs = 1200 } = {}) {
    if (!candidatePort || port) {
      return { ok: false, code: 'BUSY' };
    }

    let probeReader = null;
    let probeWriter = null;
    let opened = false;

    try {
      await candidatePort.open({ baudRate, dataBits: 8, stopBits: 1, parity: 'none' });
      opened = true;
      probeWriter = candidatePort.writable.getWriter();
      probeReader = candidatePort.readable.getReader();

      const probeId = nextRequestId++;
      const frame = { v: PROTOCOL_VERSION, id: probeId, cmd: 'hello' };
      const bytes = new TextEncoder().encode(`${JSON.stringify(frame)}\n`);

      await delay(80);
      await probeWriter.write(bytes);

      const decoder = new TextDecoder();
      let buf = '';
      const deadline = Date.now() + Math.max(200, Number(timeoutMs) || 1200);

      while (Date.now() < deadline) {
        const remaining = Math.max(10, deadline - Date.now());
        let timerId = null;
        const readRes = await Promise.race([
          probeReader.read(),
          new Promise((resolve) => {
            timerId = setTimeout(() => resolve({ timedOut: true }), remaining);
          }),
        ]);
        if (timerId) clearTimeout(timerId);

        if (readRes?.timedOut || readRes?.done) {
          break;
        }
        if (!readRes?.value) continue;

        buf += typeof readRes.value === 'string'
          ? readRes.value
          : decoder.decode(readRes.value, { stream: true });

        let nl = buf.indexOf('\n');
        while (nl >= 0) {
          const line = buf.slice(0, nl).trim();
          buf = buf.slice(nl + 1);
          if (line.startsWith('{')) {
            try {
              const msg = JSON.parse(line);
              if (msg && msg.v === PROTOCOL_VERSION && msg.id === probeId) {
                if (msg.ok && msg.data && msg.data.firmware === 'VoiceKit-Studio') {
                  return { ok: true, deviceInfo: msg.data };
                }
                return {
                  ok: false,
                  code: msg?.data?.firmware ? 'INCOMPATIBLE_FIRMWARE' : 'NO_RESPONSE',
                };
              }
            } catch {
              // Ignorer les lignes non-JSON du boot ESP32
            }
          }
          nl = buf.indexOf('\n');
        }
      }

      return { ok: false, code: 'NO_RESPONSE' };
    } catch (err) {
      const isBusy =
        err?.name === 'NetworkError' ||
        err?.name === 'InvalidStateError' ||
        /open|busy|already/i.test(String(err?.message));
      return { ok: false, code: isBusy ? 'PORT_BUSY' : 'NO_RESPONSE' };
    } finally {
      if (probeReader) {
        try { await probeReader.cancel(); } catch { /* ignore */ }
        try { probeReader.releaseLock(); } catch { /* ignore */ }
      }
      if (probeWriter) {
        try { probeWriter.releaseLock(); } catch { /* ignore */ }
      }
      if (opened) {
        try { await candidatePort.close(); } catch { /* ignore */ }
      }
    }
  }

  async function connect() {
    if (!isSupported()) {
      const msg = 'Web Serial API indisponible. Utilisez Google Chrome ou Microsoft Edge sur PC.';
      setConnection('disconnected', msg);
      const err = new Error(msg);
      err.code = 'WEB_SERIAL_UNAVAILABLE';
      throw err;
    }

    if (port) {
      await cleanupTransport({ reason: 'reconnect', message: 'Reconnexion…' });
    }

    setConnection('connecting', 'Sélection du port USB…');
    let selectedPort;
    try {
      selectedPort = await serialApi.requestPort();
    } catch (err) {
      const cancelled = err?.name === 'NotFoundError';
      const msg = cancelled ? 'Sélection du port annulée.' : `Erreur port USB : ${err?.message || err}`;
      setConnection('disconnected', msg);
      const wrapped = new Error(msg);
      wrapped.code = cancelled ? 'USER_CANCELLED' : 'PORT_ERROR';
      throw wrapped;
    }

    return openAndIdentifyPort(selectedPort);
  }

  async function connectWithPort(existingPort, opts = {}) {
    if (!existingPort) {
      throw new Error('Aucun port USB fourni pour la reconnexion.');
    }
    if (port) {
      await cleanupTransport({ reason: 'reconnect', message: 'Reconnexion…' });
    }
    return openAndIdentifyPort(existingPort, opts);
  }

  async function disconnect() {
    await cleanupTransport({ reason: 'manual', message: 'CoreS3 déconnecté.' });
  }

  async function releaseForFlasher() {
    const previousPort = port;
    await cleanupTransport({ reason: 'flasher', message: 'Port USB libéré pour le flashage.' });
    return previousPort;
  }

  return {
    isSupported,
    connect,
    connectWithPort,
    probePort,
    disconnect,
    releaseForFlasher,
    getActivePort: () => port,
    isConnected: () => connectionState === 'connected' && Boolean(port && writer),
    sendCommand,
    getState: () => ({
      supported: isSupported(),
      connectionState,
      statusMessage,
      deviceInfo,
    }),
    // Helpers de haut niveau avec délais adaptés par nature d'opération
    getCapabilities: () => sendCommand('get_capabilities'),
    getStatus: () => sendCommand('get_status'),
    getConfig: () => sendCommand('get_config'),
    getDisplayTheme: () => sendCommand('get_display_theme', undefined, { timeoutMs: 4000 }),
    setDisplayTheme: (theme) => sendCommand('set_display_theme', { theme }, { timeoutMs: 5000 }),
    applyConfig: (patch, { expectsReconnect = false, timeoutMs } = {}) =>
      sendCommand('apply_config', patch, {
        timeoutMs: timeoutMs ?? (expectsReconnect ? applyReconnectTimeoutMs : applyFastTimeoutMs),
      }),
    saveConfig: (cfg) => sendCommand('save_config', cfg, { timeoutMs: saveTimeoutMs }),
    restoreConfig: () => sendCommand('restore_config', undefined, { timeoutMs: applyReconnectTimeoutMs }),
    getVoices: (provider) => sendCommand('get_voices', provider ? { provider } : undefined),
    testVoice: (text) => sendCommand('test_voice', { text }),
    testTone: () => sendCommand('test_tone'),
    startCapture: () => sendCommand('start_capture'),
    finishCapture: () => sendCommand('finish_capture'),
    stop: () => sendCommand('stop', undefined, { priority: true, timeoutMs: 2000 }),
    getDiagnostics: () => sendCommand('get_diagnostics'),
    resetDefaults: (persist = false) =>
      sendCommand('reset_defaults', { persist }, { timeoutMs: applyReconnectTimeoutMs }),
    // Commandes de configuration & identifiants v0.4.0 (jamais envoyées à un ancien firmware sans vérification)
    getSetupStatus: () => sendCommand('get_setup_status'),
    scanWifi: () => sendCommand('scan_wifi', undefined, { timeoutMs: 5000 }),
    testWifi: ({ ssid, password = '', keepExistingPassword = false }) =>
      sendCommand('test_wifi', { ssid, password, keepExistingPassword }, { timeoutMs: 5000 }),
    configureWifi: ({ ssid, password = '', keepExistingPassword = false }) =>
      sendCommand('configure_wifi', { ssid, password, keepExistingPassword }, { timeoutMs: 5000 }),
    testProvider: ({ provider, apiKey = '' }) =>
      sendCommand('test_provider', { provider, apiKey }, { timeoutMs: 5000 }),
    configureProvider: ({ provider, apiKey, skipTest = false }) =>
      sendCommand('configure_provider', { provider, apiKey, skipTest }, { timeoutMs: 6000 }),
    clearProvider: (provider) => sendCommand('clear_provider', { provider }),
    clearCredentials: ({ includeConfig = false } = {}) =>
      sendCommand('clear_credentials', { includeConfig }, { timeoutMs: 6000 }),
    restartDevice: () => sendCommand('restart_device', undefined, { timeoutMs: 3000 }),
    // Exposé pour tests unitaires
    _feedTextChunk: feedTextChunk,
    _waitReadLoop: () => readLoopPromise,
  };
}
