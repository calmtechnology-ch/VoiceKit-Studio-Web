/**
 * Stockage local minimal des appareils CoreS3 déjà reconnus — VoiceKit Studio v0.5.2.
 *
 * Confidentialité stricte :
 * - Ne stocke JAMAIS de clé API, mot de passe Wi-Fi, SSID, identifiant sensible ou conversation.
 * - Mémorise uniquement des métadonnées non sensibles utiles à la reconnexion et à la distinction
 *   de plusieurs CoreS3 (deviceId, VID/PID USB, nom d'affichage connu, fournisseur, date).
 */

export const KNOWN_DEVICES_STORAGE_KEY = 'voicekit_studio_known_devices_v1';
const MAX_KNOWN_DEVICES = 12;

/**
 * Identifiants USB (VID) couramment associés aux M5Stack CoreS3 / ESP32-S3
 * et aux ponts USB-série compatibles.
 * Un VID/PID ne prouve JAMAIS que l'appareil exécute VoiceKit Studio :
 * il sert uniquement à éviter de sonder des périphériques manifestement étrangers.
 */
export const COMPATIBLE_USB_VENDOR_IDS = Object.freeze([
  0x303a, // Espressif Systems (ESP32-S3 USB-Serial/JTAG natif)
  0x10c4, // Silicon Labs CP210x
  0x1a86, // QinHeng CH340 / CH9102
  0x0403, // FTDI
]);

function normalizeUsbNumber(val) {
  const n = Number(val);
  return Number.isInteger(n) && n >= 0 ? n : null;
}

export function extractSafeUsbInfo(port) {
  if (!port || typeof port.getInfo !== 'function') {
    return { usbVendorId: null, usbProductId: null };
  }
  try {
    const info = port.getInfo() || {};
    return {
      usbVendorId: normalizeUsbNumber(info.usbVendorId),
      usbProductId: normalizeUsbNumber(info.usbProductId),
    };
  } catch {
    return { usbVendorId: null, usbProductId: null };
  }
}

export function sanitizeKnownDeviceEntry(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const deviceId = typeof raw.deviceId === 'string' ? raw.deviceId.trim().slice(0, 64) : '';
  const usbVendorId = normalizeUsbNumber(raw.usbVendorId);
  const usbProductId = normalizeUsbNumber(raw.usbProductId);
  if (!deviceId && usbVendorId === null) return null;

  const assistantName =
    typeof raw.assistantName === 'string' ? raw.assistantName.trim().slice(0, 48) : '';
  const provider =
    raw.provider === 'openai' || raw.provider === 'gemini' ? raw.provider : '';
  const firmwareVersion =
    typeof raw.firmwareVersion === 'string' ? raw.firmwareVersion.trim().slice(0, 24) : '';
  const board =
    typeof raw.board === 'string' ? raw.board.trim().slice(0, 48) : '';
  const lastConnectedAt =
    typeof raw.lastConnectedAt === 'string' && raw.lastConnectedAt.trim()
      ? raw.lastConnectedAt.trim().slice(0, 40)
      : new Date().toISOString();

  return {
    deviceId,
    usbVendorId,
    usbProductId,
    assistantName,
    provider,
    firmwareVersion,
    board,
    lastConnectedAt,
  };
}

export function isReasonableSerialCandidate(port, knownDevices = []) {
  const { usbVendorId, usbProductId } = extractSafeUsbInfo(port);
  // Si Web Serial ne fournit aucun VID (ex. port virtuel ou pilote générique déjà autorisé),
  // on laisse la sonde read-only `hello` décider.
  if (usbVendorId === null) return true;

  if (COMPATIBLE_USB_VENDOR_IDS.includes(usbVendorId)) {
    return true;
  }

  return knownDevices.some(
    (d) =>
      d.usbVendorId === usbVendorId &&
      (d.usbProductId === null || usbProductId === null || d.usbProductId === usbProductId)
  );
}

export function createKnownDevicesStore({
  storage = typeof localStorage !== 'undefined' ? localStorage : null,
  storageKey = KNOWN_DEVICES_STORAGE_KEY,
} = {}) {
  let memoryCache = [];

  function readAll() {
    if (!storage) return memoryCache.map((d) => ({ ...d }));
    try {
      const raw = storage.getItem(storageKey);
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      if (!Array.isArray(parsed)) return [];
      return parsed.map(sanitizeKnownDeviceEntry).filter(Boolean);
    } catch {
      return [];
    }
  }

  function writeAll(entries) {
    const clean = entries.map(sanitizeKnownDeviceEntry).filter(Boolean).slice(0, MAX_KNOWN_DEVICES);
    memoryCache = clean;
    if (!storage) return;
    try {
      storage.setItem(storageKey, JSON.stringify(clean));
    } catch {
      // Ignorer proprement si le quota ou le mode privé bloque localStorage
    }
  }

  function rememberDevice({
    deviceId = '',
    usbInfo = null,
    assistantName = '',
    provider = '',
    firmwareVersion = '',
    board = '',
    connectedAt = new Date().toISOString(),
  } = {}) {
    const safeId = typeof deviceId === 'string' ? deviceId.trim() : '';
    const usbVendorId = normalizeUsbNumber(usbInfo?.usbVendorId);
    const usbProductId = normalizeUsbNumber(usbInfo?.usbProductId);

    const entry = sanitizeKnownDeviceEntry({
      deviceId: safeId,
      usbVendorId,
      usbProductId,
      assistantName,
      provider,
      firmwareVersion,
      board,
      lastConnectedAt: connectedAt,
    });
    if (!entry) return null;

    const list = readAll();
    const filtered = list.filter((item) => {
      if (entry.deviceId && item.deviceId) {
        return item.deviceId !== entry.deviceId;
      }
      if (!entry.deviceId && !item.deviceId) {
        return !(item.usbVendorId === entry.usbVendorId && item.usbProductId === entry.usbProductId);
      }
      return true;
    });

    // Conserver le nom / fournisseur déjà connu si la nouvelle mise à jour ne les a pas encore lus
    const previous = list.find((item) => entry.deviceId && item.deviceId === entry.deviceId);
    if (previous) {
      if (!entry.assistantName && previous.assistantName) entry.assistantName = previous.assistantName;
      if (!entry.provider && previous.provider) entry.provider = previous.provider;
      if (!entry.firmwareVersion && previous.firmwareVersion) entry.firmwareVersion = previous.firmwareVersion;
      if (!entry.board && previous.board) entry.board = previous.board;
    }

    const next = [entry, ...filtered];
    writeAll(next);
    return entry;
  }

  function findByDeviceId(deviceId) {
    if (!deviceId || typeof deviceId !== 'string') return null;
    const id = deviceId.trim();
    if (!id) return null;
    return readAll().find((d) => d.deviceId === id) || null;
  }

  function getLastConnected() {
    const list = readAll();
    return list[0] || null;
  }

  function clear() {
    memoryCache = [];
    if (!storage) return;
    try {
      storage.removeItem(storageKey);
    } catch {
      // ignore
    }
  }

  return {
    getAll: readAll,
    rememberDevice,
    findByDeviceId,
    getLastConnected,
    clear,
  };
}
