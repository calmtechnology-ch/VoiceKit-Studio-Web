/**
 * Détection réelle des capacités navigateur pour VoiceKit Studio v0.6.0.
 *
 * Vérifie :
 * - window.isSecureContext (HTTPS ou 127.0.0.1 / localhost)
 * - navigator.serial
 * - navigator.serial.getPorts
 * - navigator.serial.requestPort
 */

export const CAPABILITY_REASONS = Object.freeze({
  INSECURE_CONTEXT: 'INSECURE_CONTEXT',
  WEB_SERIAL_UNAVAILABLE: 'WEB_SERIAL_UNAVAILABLE',
});

export function detectBrowserCapabilities({
  win = typeof window !== 'undefined' ? window : null,
  nav = typeof navigator !== 'undefined' ? navigator : null,
} = {}) {
  const isSecureContext = win ? win.isSecureContext !== false : true;
  const serial = nav?.serial || null;
  const hasSerial = Boolean(serial);
  const hasGetPorts = Boolean(serial && typeof serial.getPorts === 'function');
  const hasRequestPort = Boolean(serial && typeof serial.requestPort === 'function');

  if (!isSecureContext) {
    return Object.freeze({
      isSecureContext: false,
      hasSerial,
      hasGetPorts,
      hasRequestPort,
      webSerialSupported: false,
      reason: CAPABILITY_REASONS.INSECURE_CONTEXT,
    });
  }

  if (!hasSerial || !hasGetPorts || !hasRequestPort) {
    return Object.freeze({
      isSecureContext: true,
      hasSerial,
      hasGetPorts,
      hasRequestPort,
      webSerialSupported: false,
      reason: CAPABILITY_REASONS.WEB_SERIAL_UNAVAILABLE,
    });
  }

  return Object.freeze({
    isSecureContext: true,
    hasSerial: true,
    hasGetPorts: true,
    hasRequestPort: true,
    webSerialSupported: true,
    reason: null,
  });
}
