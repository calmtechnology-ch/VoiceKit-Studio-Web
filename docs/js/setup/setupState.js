/**
 * Gestion d'état de l'assistant de première configuration (5 étapes) — v0.4.0.
 * Aucun secret n'est jamais stocké dans localStorage, sessionStorage ou l'état persistant.
 */

export const SETUP_STEPS = Object.freeze([
  { id: 'welcome', index: 1, label: 'Bienvenue' },
  { id: 'wifi', index: 2, label: 'Wi-Fi' },
  { id: 'provider', index: 3, label: 'Service IA' },
  { id: 'personality', index: 4, label: 'Personnalité' },
  { id: 'ready', index: 5, label: 'Prêt' },
]);

export const PROVIDER_API_KEY_URLS = Object.freeze({
  gemini: 'https://aistudio.google.com/apikey',
  openai: 'https://platform.openai.com/api-keys',
});

export function shouldAutoOpenSetupWizard(setupStatus, capabilities = null) {
  if (!capabilities?.supportsProvisioning) return false;
  if (!setupStatus) return false;
  return Boolean(setupStatus.setupRequired);
}

/**
 * Détermine l'étape appropriée pour démarrer ou reprendre une configuration interrompue.
 */
export function resolveInitialSetupStep(setupStatus, { resuming = false } = {}) {
  if (!setupStatus) return 'welcome';
  const wifiOk = Boolean(setupStatus.wifiConfigured && setupStatus.wifiConnected);
  const aiOk = Boolean(setupStatus.geminiKeyAvailable || setupStatus.openaiKeyAvailable);

  if (!resuming && !setupStatus.wifiConfigured && !aiOk) {
    return 'welcome';
  }
  if (!wifiOk) {
    return 'wifi';
  }
  if (!aiOk) {
    return 'provider';
  }
  return 'personality';
}

export function canClaimAutonomousReady({ setupStatus, configSaved }) {
  if (!setupStatus || !configSaved) return false;
  const wifiOk = Boolean(setupStatus.wifiConfigured);
  const aiOk = Boolean(setupStatus.geminiKeyAvailable || setupStatus.openaiKeyAvailable);
  return wifiOk && aiOk;
}

export function formatWifiSignalQuality(rssi) {
  const n = Number(rssi);
  if (!Number.isFinite(n) || n === 0) return 'Réception inconnue';
  if (n >= -55) return 'Excellente réception';
  if (n >= -67) return 'Bonne réception';
  if (n >= -75) return 'Réception moyenne';
  return 'Réception faible';
}

export function mapWifiErrorToFrench(code, fallbackMessage = '') {
  switch (code) {
    case 'WIFI_NOT_FOUND':
      return 'Réseau introuvable. Vérifie le nom et qu’il s’agit bien d’un réseau 2,4 GHz.';
    case 'WIFI_AUTH_FAILED':
      return 'Mot de passe incorrect ou connexion refusée par le routeur.';
    case 'NO_INTERNET':
      return 'Connecté au Wi-Fi, mais Internet semble indisponible.';
    case 'WIFI_CONNECT_FAILED':
      return 'Connexion impossible à ce réseau Wi-Fi.';
    case 'AUTH_REQUIRED':
      return 'Touche « AUTORISER » sur l’écran de ton CoreS3 puis réessaie.';
    default:
      return fallbackMessage || 'Impossible de se connecter au réseau Wi-Fi.';
  }
}

export function mapProviderErrorToFrench(code, fallbackMessage = '') {
  switch (code) {
    case 'AUTH_REJECTED':
      return 'Authentification refusée. Vérifie la clé API saisie.';
    case 'QUOTA_EXCEEDED':
      return 'Quota indisponible ou facturation non activée sur ce compte.';
    case 'NETWORK_ERROR':
      return 'Impossible de joindre le service IA. Vérifie la connexion Internet.';
    case 'WIFI_DISCONNECTED':
      return 'Connecte d’abord ton CoreS3 au Wi-Fi.';
    case 'AUTH_REQUIRED':
      return 'Touche « AUTORISER » sur l’écran de ton CoreS3 puis réessaie.';
    default:
      return fallbackMessage || 'Vérification du service IA impossible.';
  }
}
