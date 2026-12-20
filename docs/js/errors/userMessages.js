/**
 * Messages d'erreur compréhensibles et réparables pour l'utilisateur (v0.5.0).
 * Aucun vocabulaire technique ni aucun secret ne doit apparaître dans ces messages.
 */

import { sanitizeLogText } from '../diagnostics.js';

export function getFriendlyConnectionError(code, fallback = '') {
  switch (code) {
    case 'PORT_BUSY':
      return {
        title: 'Votre CoreS3 est peut-être utilisé par une autre application.',
        message: 'Fermez cette application puis réessayez.',
        actionLabel: 'Réessayer',
        actionType: 'retry_connect',
        secondaryLabel: 'Choisir un autre appareil',
        secondaryType: 'choose_another_device',
      };
    case 'INCOMPATIBLE_FIRMWARE':
      return {
        title: 'Mise à jour de VoiceKit recommandée',
        message: 'Le programme installé sur votre CoreS3 n’est pas compatible avec cette version.',
        actionLabel: 'Mettre à jour VoiceKit',
        actionType: 'open_install',
      };
    case 'INSECURE_CONTEXT':
      return {
        title: 'Connexion sécurisée requise',
        message: 'Une connexion HTTPS est nécessaire pour utiliser votre CoreS3.',
        actionLabel: null,
        actionType: null,
      };
    case 'WEB_SERIAL_UNAVAILABLE':
      return {
        title: 'Navigateur non compatible',
        message:
          'Votre navigateur ne permet pas la connexion USB à votre CoreS3. Ouvrez VoiceKit Studio avec Google Chrome ou Microsoft Edge sur votre ordinateur.',
        actionLabel: null,
        actionType: null,
      };
    case 'DEVICE_READ_ERROR':
      return {
        title: 'Lecture de votre CoreS3 impossible.',
        message:
          sanitizeLogText(fallback) ||
          'Votre CoreS3 est connecté, mais sa configuration n’a pas pu être lue. Réessayez dans un instant.',
        actionLabel: 'Réessayer',
        actionType: 'retry_read',
      };
    case 'NO_RESPONSE':
    default:
      return {
        title: 'Votre CoreS3 ne répond pas.',
        message: 'Vérifiez le câble USB ou réessayez. Si c’est la première utilisation, vous pouvez installer VoiceKit.',
        actionLabel: 'Réessayer',
        actionType: 'retry_connect',
        secondaryLabel: 'Installer VoiceKit',
        secondaryType: 'open_install',
      };
  }
}

export function getFriendlyWifiError(code, fallback = '') {
  switch (code) {
    case 'WIFI_AUTH_FAILED':
      return {
        message: 'Impossible de se connecter au réseau Wi-Fi. Vérifiez votre mot de passe.',
        actionLabel: 'Modifier le mot de passe',
        actionType: 'focus_wifi_password',
      };
    case 'WIFI_NOT_FOUND':
      return {
        message: 'Réseau Wi-Fi introuvable. Vérifiez qu’il s’agit bien d’un réseau 2,4 GHz.',
        actionLabel: 'Choisir un réseau',
        actionType: 'scan_wifi',
      };
    case 'NO_INTERNET':
      return {
        message: 'Votre CoreS3 est connecté au Wi-Fi, mais l’accès à Internet semble indisponible.',
        actionLabel: 'Réessayer',
        actionType: 'retry_wifi',
      };
    case 'AUTH_REQUIRED':
      return {
        message: 'Touchez Configuration USB sur votre CoreS3.',
        actionLabel: null,
        actionType: 'wait_usb_auth',
        isAuthPrompt: true,
      };
    case 'WIFI_CONNECT_FAILED':
    default:
      return {
        message: sanitizeLogText(fallback) || 'Impossible de se connecter au réseau Wi-Fi. Vérifiez votre mot de passe.',
        actionLabel: 'Réessayer',
        actionType: 'retry_wifi',
      };
  }
}

export function getFriendlyProviderError(provider, code, fallback = '') {
  const providerName = provider === 'openai' ? 'OpenAI' : 'Gemini';

  switch (code) {
    case 'AUTH_REJECTED':
      return {
        category: 'auth',
        message: `Votre clé ${providerName} n'a pas été acceptée.`,
        actionLabel: 'Modifier la clé',
        actionType: 'focus_api_key',
      };
    case 'QUOTA_EXCEEDED':
      return {
        category: 'quota',
        message: `Le quota de votre compte ${providerName} est épuisé ou la facturation n'est pas activée.`,
        actionLabel: 'Modifier la clé',
        actionType: 'focus_api_key',
      };
    case 'NETWORK_ERROR':
      return {
        category: 'network',
        message: 'Impossible de joindre le service vocal. Vérifiez la connexion Internet.',
        actionLabel: 'Réessayer',
        actionType: 'retry_provider',
      };
    case 'WIFI_DISCONNECTED':
      return {
        category: 'network',
        message: 'Connectez d’abord votre CoreS3 au réseau Wi-Fi.',
        actionLabel: 'Configurer le Wi-Fi',
        actionType: 'open_wifi',
      };
    case 'AUTH_REQUIRED':
      return {
        category: 'auth_usb',
        message: 'Touchez Configuration USB sur votre CoreS3.',
        actionLabel: null,
        actionType: 'wait_usb_auth',
        isAuthPrompt: true,
      };
    default:
      return {
        category: 'unavailable',
        message: `Le service vocal ${providerName} est momentanément indisponible.`,
        actionLabel: 'Réessayer',
        actionType: 'retry_provider',
        detail: sanitizeLogText(fallback || ''),
      };
  }
}

export function getFriendlyVoiceStateLabel(deviceStatus, voicePreviewPhase = 'idle') {
  if (voicePreviewPhase === 'speaking' || deviceStatus?.state === 'SPEAKING' || deviceStatus?.audioPlaying) {
    return 'Réponse en cours…';
  }
  if (deviceStatus?.wakePending) {
    return 'Connexion en cours…';
  }
  if (voicePreviewPhase === 'preparing' || deviceStatus?.state === 'PROCESSING') {
    return 'Je réfléchis…';
  }
  switch (deviceStatus?.state) {
    case 'LISTENING':
      return 'Je vous écoute…';
    case 'READY':
      return 'Prêt';
    case 'WIFI_CONNECTING':
    case 'AI_CONNECTING':
    case 'BOOTING':
      return 'Connexion en cours…';
    case 'ERROR':
      return 'Le service vocal est momentanément indisponible.';
    default:
      return 'Prêt';
  }
}

export function getFriendlyAutoSaveStatus(autoSaveState = {}) {
  const { phase = 'idle', promptRequiresReboot = false } = autoSaveState;
  switch (phase) {
    case 'modifying':
      return { text: 'Modification en cours…', tone: 'pending', canRetry: false };
    case 'saving':
      return { text: 'Enregistrement…', tone: 'pending', canRetry: false };
    case 'saved':
      return {
        text: promptRequiresReboot
          ? '✓ Modifications enregistrées (redémarrage recommandé pour les instructions)'
          : '✓ Modifications enregistrées',
        tone: 'saved',
        canRetry: false,
      };
    case 'error':
      return { text: "Échec de l'enregistrement", tone: 'error', canRetry: true };
    case 'disconnected_unsaved':
      return {
        text: 'CoreS3 déconnecté avant la fin de l’enregistrement.',
        tone: 'warn',
        canRetry: false,
      };
    default:
      return { text: '', tone: 'idle', canRetry: false };
  }
}
