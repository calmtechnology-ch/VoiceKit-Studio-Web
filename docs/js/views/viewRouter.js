/**
 * Routeur d'état v0.5.0 — Détermine automatiquement la vue principale
 * ('accueil' | 'configuration' | 'studio') et le cas de détection matériel
 * (CAS A à CAS E) à partir de l'état réel du CoreS3.
 *
 * Aucune décision technique n'est demandée à l'utilisateur :
 * - Déconnecté -> Accueil (avec diagnostic CAS A / CAS B si échec de détection)
 * - Connecté + configuration incomplète (Wi-Fi ou clé IA manquant) -> Configuration
 * - Connecté + configuration complète -> Studio (avec bandeau CAS E si souci réseau temporaire)
 */

import { compareVersions } from '../firmware/firmwareCatalog.js';

export const APP_VERSION = '0.7.3.2';

export const APP_VIEWS = Object.freeze({
  HOME: 'accueil',
  CONFIG: 'configuration',
  APPLICATIONS: 'applications',
  STUDIO: 'studio',
  DEVICE: 'cores3',
});

export const DETECTION_CASES = Object.freeze({
  DISCONNECTED: 'DISCONNECTED',
  LOADING: 'LOADING',
  LOAD_ERROR: 'LOAD_ERROR',
  CASE_A_NO_VOICEKIT: 'CASE_A_NO_VOICEKIT',
  CASE_B_INCOMPATIBLE_FIRMWARE: 'CASE_B_INCOMPATIBLE_FIRMWARE',
  CASE_C_INCOMPLETE_CONFIG: 'CASE_C_INCOMPLETE_CONFIG',
  CASE_D_READY: 'CASE_D_READY',
  CASE_E_CONNECTION_ISSUE: 'CASE_E_CONNECTION_ISSUE',
});

/**
 * Analyse l'état de configuration Wi-Fi et IA à partir de setupStatus + deviceStatus.
 * Ne confond jamais un problème réseau temporaire avec une configuration absente.
 */
export function evaluateSetupProgress({
  setupStatus = null,
  deviceStatus = null,
  capabilities = null,
  currentProvider = null,
} = {}) {
  const supportsProvisioning = Boolean(capabilities?.supportsProvisioning);

  const wifiConfigured = Boolean(
    setupStatus?.wifiConfigured ?? deviceStatus?.wifiConfigured ?? deviceStatus?.wifiConnected
  );
  // Priorité à deviceStatus (actualisé en temps réel par wifi_changed / status_changed)
  // plutôt qu'à un ancien setupStatus.wifiConnected.
  const wifiConnected = Boolean(
    deviceStatus?.wifiConnected ?? setupStatus?.wifiConnected
  );
  const wifiSsid = String(setupStatus?.wifiSsid || deviceStatus?.wifiSsid || '').trim();

  const geminiConfigured = Boolean(
    setupStatus?.geminiKeyAvailable ?? deviceStatus?.geminiKeyAvailable ?? capabilities?.providers?.gemini?.available
  );
  const openaiConfigured = Boolean(
    setupStatus?.openaiKeyAvailable ?? deviceStatus?.openaiKeyAvailable ?? capabilities?.providers?.openai?.available
  );
  const aiConfigured = geminiConfigured || openaiConfigured;

  const preferredProvider =
    currentProvider === 'gemini' || currentProvider === 'openai'
      ? currentProvider
      : deviceStatus?.provider === 'gemini' || deviceStatus?.provider === 'openai'
      ? deviceStatus.provider
      : null;

  let configuredProvider = null;
  if (preferredProvider === 'openai' && openaiConfigured) {
    configuredProvider = 'openai';
  } else if (preferredProvider === 'gemini' && geminiConfigured) {
    configuredProvider = 'gemini';
  } else if (geminiConfigured) {
    configuredProvider = 'gemini';
  } else if (openaiConfigured) {
    configuredProvider = 'openai';
  }

  const usbAuthorized = Boolean(setupStatus?.usbSetupAuthorized);

  // Configuration complète : Wi-Fi configuré ET au moins une clé IA configurée
  // Un Wi-Fi configuré mais momentanément déconnecté est un problème réseau temporaire (CAS E),
  // PAS une configuration absente.
  const isConfigComplete = supportsProvisioning
    ? wifiConfigured && aiConfigured
    : aiConfigured || Boolean(deviceStatus?.wifiConnected);

  // Détermine la première section qui demande l'attention de l'utilisateur
  let activeStep = 'done';
  if (!wifiConfigured) {
    activeStep = 'wifi';
  } else if (!aiConfigured) {
    activeStep = 'ai';
  }

  return {
    supportsProvisioning,
    wifiConfigured,
    wifiConnected,
    wifiSsid,
    geminiConfigured,
    openaiConfigured,
    aiConfigured,
    configuredProvider,
    usbAuthorized,
    isConfigComplete,
    activeStep,
    hasTemporaryNetworkIssue: wifiConfigured && !wifiConnected,
  };
}

/**
 * Classifie un échec de connexion/identification série.
 * IMPORTANT : une absence de réponse série ne prouve pas à elle seule que VoiceKit est absent.
 */
export function classifyConnectionError(err) {
  const code = err?.code || '';
  const message = String(err?.message || '');

  if (code === 'USER_CANCELLED' || err?.name === 'NotFoundError' || /annul/i.test(message)) {
    return {
      caseId: DETECTION_CASES.DISCONNECTED,
      code: 'USER_CANCELLED',
      suggestInstall: false,
      suggestUpdate: false,
      canRetry: true,
    };
  }

  if (code === 'INCOMPATIBLE_FIRMWARE' || /incompatible/i.test(message)) {
    return {
      caseId: DETECTION_CASES.CASE_B_INCOMPATIBLE_FIRMWARE,
      code: 'INCOMPATIBLE_FIRMWARE',
      suggestInstall: false,
      suggestUpdate: true,
      canRetry: true,
    };
  }

  if (code === 'PORT_BUSY' || err?.name === 'NetworkError' || /occup/i.test(message)) {
    return {
      caseId: DETECTION_CASES.DISCONNECTED,
      code: 'PORT_BUSY',
      suggestInstall: false,
      suggestUpdate: false,
      canRetry: true,
    };
  }

  if (code === 'WEB_SERIAL_UNAVAILABLE' || /Web Serial/i.test(message)) {
    return {
      caseId: DETECTION_CASES.DISCONNECTED,
      code: 'WEB_SERIAL_UNAVAILABLE',
      suggestInstall: false,
      suggestUpdate: false,
      canRetry: false,
    };
  }

  // Absence de réponse ou firmware non identifié : proposer Réessayer en priorité + Installer VoiceKit en option
  return {
    caseId: DETECTION_CASES.CASE_A_NO_VOICEKIT,
    code: 'NO_RESPONSE',
    suggestInstall: true,
    suggestUpdate: false,
    canRetry: true,
  };
}

/**
 * Résout automatiquement la vue à afficher et le cas de détection (CAS A..E).
 */
export function resolveAppView(state = {}) {
  const connected = state.connectionState === 'connected';

  if (!connected) {
    const connErr = state.connectionError || null;
    return {
      view: APP_VIEWS.HOME,
      detectionCase: connErr?.caseId || DETECTION_CASES.DISCONNECTED,
      setupProgress: null,
      issue: connErr,
    };
  }

  // Vérifier la compatibilité du firmware connecté
  const fwName = state.deviceInfo?.firmware || '';
  const protocolVer = Number(state.deviceInfo?.protocolVersion ?? 1);
  if ((fwName && fwName !== 'VoiceKit-Studio') || protocolVer !== 1) {
    return {
      view: APP_VIEWS.HOME,
      detectionCase: DETECTION_CASES.CASE_B_INCOMPATIBLE_FIRMWARE,
      setupProgress: null,
      issue: {
        code: 'INCOMPATIBLE_FIRMWARE',
        caseId: DETECTION_CASES.CASE_B_INCOMPATIBLE_FIRMWARE,
        suggestUpdate: true,
        canRetry: true,
      },
    };
  }

  // État transitoire explicite : lecture initiale du CoreS3 en cours
  // Ne jamais afficher Configuration ou Studio avant d'avoir lu les informations nécessaires.
  if (state.deviceLoadState === 'loading') {
    return {
      view: APP_VIEWS.HOME,
      detectionCase: DETECTION_CASES.LOADING,
      setupProgress: null,
      issue: null,
    };
  }

  // Échec de lecture du CoreS3 après connexion USB : afficher erreur + Réessayer (jamais de réinstallation auto)
  if (state.deviceLoadState === 'error') {
    return {
      view: APP_VIEWS.HOME,
      detectionCase: DETECTION_CASES.LOAD_ERROR,
      setupProgress: null,
      issue: {
        code: 'DEVICE_READ_ERROR',
        caseId: DETECTION_CASES.LOAD_ERROR,
        message: state.deviceLoadError || 'Impossible de lire la configuration de votre CoreS3.',
        suggestInstall: false,
        suggestUpdate: false,
        canRetry: true,
      },
    };
  }

  const setupProgress = evaluateSetupProgress({
    setupStatus: state.setupStatus,
    deviceStatus: state.deviceStatus,
    capabilities: state.capabilities,
    currentProvider: state.draftConfig?.provider || state.deviceStatus?.provider || null,
  });

  // Si l'utilisateur vient de terminer la configuration dans la vue Configuration,
  // on reste sur l'écran "Votre assistant est prêt !" jusqu'au clic sur [ Essayer mon assistant ].
  if (state.setupJustCompleted) {
    return {
      view: APP_VIEWS.CONFIG,
      detectionCase: DETECTION_CASES.CASE_D_READY,
      setupProgress,
      issue: null,
    };
  }

  // CAS C : VoiceKit installé mais configuration incomplète (Wi-Fi ou IA non configuré)
  if (!setupProgress.isConfigComplete) {
    return {
      view: APP_VIEWS.CONFIG,
      detectionCase: DETECTION_CASES.CASE_C_INCOMPLETE_CONFIG,
      setupProgress,
      issue: null,
    };
  }

  // Vue choisie par l'utilisateur connecté et configuré : Applications, Mon assistant (par défaut) ou Mon CoreS3
  const targetConnectedView =
    state.connectedView === APP_VIEWS.DEVICE
      ? APP_VIEWS.DEVICE
      : state.connectedView === APP_VIEWS.APPLICATIONS
      ? APP_VIEWS.APPLICATIONS
      : APP_VIEWS.STUDIO;

  // CAS E : VoiceKit configuré mais problème réseau ou session temporaire
  const ds = state.deviceStatus;
  const hasWifiIssue = setupProgress.hasTemporaryNetworkIssue;
  const hasDeviceError = Boolean(ds && ds.state === 'ERROR');
  if (hasWifiIssue || hasDeviceError) {
    return {
      view: targetConnectedView,
      detectionCase: DETECTION_CASES.CASE_E_CONNECTION_ISSUE,
      setupProgress,
      issue: hasWifiIssue
        ? { code: 'WIFI_TEMPORARILY_DISCONNECTED', ssid: setupProgress.wifiSsid }
        : { code: 'DEVICE_ERROR', message: ds?.lastError || ds?.infoLine || '' },
    };
  }

  // CAS D : VoiceKit installé et configuration complète
  return {
    view: targetConnectedView,
    detectionCase: DETECTION_CASES.CASE_D_READY,
    setupProgress,
    issue: null,
  };
}

/**
 * Retourne un fournisseur par défaut cohérent sans remplacer un fournisseur déjà configuré.
 */
export function resolveDefaultSetupProvider({ currentProvider = null, setupProgress = null } = {}) {
  if (currentProvider === 'openai' && setupProgress?.openaiConfigured) {
    return 'openai';
  }
  if (currentProvider === 'gemini' && setupProgress?.geminiConfigured) {
    return 'gemini';
  }
  if (setupProgress?.configuredProvider) {
    return setupProgress.configuredProvider;
  }
  if (currentProvider === 'gemini' || currentProvider === 'openai') {
    return currentProvider;
  }
  return 'gemini';
}

/**
 * Vérifie si une mise à jour de firmware est disponible.
 */
export function isFirmwareUpdateAvailable(installedVersion, availableVersion) {
  if (!installedVersion || !availableVersion) return false;
  return compareVersions(installedVersion, availableVersion) === -1;
}
