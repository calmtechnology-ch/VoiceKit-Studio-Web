/**
 * Résolution des capacités réelles du CoreS3 et des catalogues compatibles.
 * Distingue strictement les capacités vérifiées sur le matériel des catalogues
 * locaux utilisés hors connexion.
 */

import {
  DEFAULT_VOICE_CATALOG,
  MAX_SYSTEM_PROMPT_LENGTH,
  SUPPORTED_LANGUAGES,
  cloneConfig,
  getDefaultVoiceForProvider,
  isVoiceCompatible,
  normalizeProvider,
} from '../configuration.js';

export const PROVIDER_DISPLAY_LABELS = Object.freeze({
  gemini: 'Gemini',
  openai: 'OpenAI',
});

export const LANGUAGE_SENTENCE_LABELS = Object.freeze({
  'fr-FR': 'français (France)',
  'fr-CH': 'français (Suisse)',
  'en-US': 'anglais (États-Unis)',
  'en-GB': 'anglais (Royaume-Uni)',
  'de-DE': 'allemand',
  'it-IT': 'italien',
  'es-ES': 'espagnol',
});

export const STYLE_LABELS = Object.freeze({
  natural: 'naturel',
  professional: 'professionnel',
  expressive: 'expressif',
  narrative: 'narratif',
});

export const TONE_LABELS = Object.freeze({
  warm: 'amical',
  calm: 'calme',
  neutral: 'neutre',
  cheerful: 'enjoué',
  serious: 'sérieux',
});

export const RESPONSE_LENGTH_LABELS = Object.freeze({
  short: 'courtes',
  medium: 'moyennes',
  detailed: 'détaillées',
});

export const GENDER_LABELS = Object.freeze({
  all: 'Toutes',
  feminine: 'Féminines',
  masculine: 'Masculines',
  neutral: 'Neutres',
});

export function formatProviderName(provider) {
  const canonical = normalizeProvider(provider);
  return (canonical && PROVIDER_DISPLAY_LABELS[canonical]) || provider || '—';
}

export function formatVoiceDisplayName(voiceId) {
  const raw = String(voiceId || '').trim();
  if (!raw) return '—';
  return raw.charAt(0).toUpperCase() + raw.slice(1);
}

export function formatLanguageSentence(code) {
  return LANGUAGE_SENTENCE_LABELS[code] || code || '—';
}

export function formatStyleLabel(style) {
  return STYLE_LABELS[style] || style || 'naturel';
}

export function formatToneLabel(tone) {
  return TONE_LABELS[tone] || tone || 'amical';
}

export function formatResponseLengthLabel(length) {
  return RESPONSE_LENGTH_LABELS[length] || length || 'courtes';
}

export function formatGenderSingle(gender) {
  if (gender === 'feminine') return 'Féminine';
  if (gender === 'masculine') return 'Masculine';
  if (gender === 'neutral') return 'Neutre';
  return gender || '—';
}

export function resolveCapabilities(state = {}) {
  const connected = state.connectionState === 'connected';
  const caps = state.capabilities || null;
  const status = state.deviceStatus || null;
  const catalogVerified = Boolean(connected && caps);

  const geminiAvailable = connected
    ? Boolean(status?.geminiKeyAvailable ?? caps?.providers?.gemini?.available ?? caps?.secrets?.geminiKeyAvailable)
    : null;
  const openaiAvailable = connected
    ? Boolean(status?.openaiKeyAvailable ?? caps?.providers?.openai?.available ?? caps?.secrets?.openaiKeyAvailable)
    : null;

  const providers = [
    {
      value: 'gemini',
      label: 'Gemini',
      description: 'Service vocal Google Gemini',
      model: caps?.providers?.gemini?.model || 'models/gemini-2.5-flash-native-audio-latest',
      available: geminiAvailable !== false,
      verified: catalogVerified,
      reason:
        geminiAvailable === false
          ? 'Service indisponible (clé absente sur le CoreS3)'
          : !catalogVerified
          ? 'Disponible hors connexion (vérifié à la connexion)'
          : '',
    },
    {
      value: 'openai',
      label: 'OpenAI',
      description: 'Service vocal OpenAI',
      model: caps?.providers?.openai?.model || 'gpt-realtime-2.1-mini',
      available: openaiAvailable !== false,
      verified: catalogVerified,
      reason:
        openaiAvailable === false
          ? 'Service indisponible (clé absente sur le CoreS3)'
          : !catalogVerified
          ? 'Disponible hors connexion (vérifié à la connexion)'
          : '',
    },
  ];

  const voiceCatalog = state.voiceCatalog || DEFAULT_VOICE_CATALOG;

  function getVoicesForProvider(provider) {
    const canonical = normalizeProvider(provider) || 'gemini';
    const list = voiceCatalog[canonical];
    if (Array.isArray(list) && list.length > 0) return list;
    return DEFAULT_VOICE_CATALOG[canonical] || [];
  }

  const languages = SUPPORTED_LANGUAGES.map((l) => ({
    value: l.code,
    label: formatLanguageSentence(l.code),
    description: l.label,
    available: true,
  }));

  const interactionModes = Array.isArray(caps?.interactionModes) && caps.interactionModes.length > 0
    ? caps.interactionModes
    : ['ptt'];

  const startTriggerOptions = [
    {
      value: 'ptt',
      label: 'je touche l’écran',
      description: 'Push-to-Talk actif sur le CoreS3 et dans le navigateur',
      available: interactionModes.includes('ptt'),
    },
    {
      value: 'wake_word',
      label: 'je prononce un mot de réveil',
      available: interactionModes.includes('wake_word'),
      reason: 'Indisponible dans VoiceKit v0.6.7.2 / firmware actuel',
    },
    {
      value: 'continuous',
      label: 'la conversation continue est active',
      available: interactionModes.includes('continuous'),
      reason: 'Indisponible dans cette version du firmware',
    },
    {
      value: 'hold',
      label: 'je maintiens le bouton',
      available: interactionModes.includes('hold'),
      reason: 'Indisponible dans cette version du firmware',
    },
  ];

  const endTriggerOptions = [
    {
      value: 'second_tap',
      label: 'je touche à nouveau l’écran',
      description: '2e appui Push-to-Talk suivi de la validation locale du silence',
      available: true,
    },
    {
      value: 'auto_silence',
      label: 'après un silence automatique',
      available: false,
      reason: 'Indisponible : le rejet du silence filtre les captures vides, il ne ferme pas le micro automatiquement',
    },
  ];

  return {
    connected,
    catalogVerified,
    providers,
    languages,
    getVoicesForProvider,
    startTriggerOptions,
    endTriggerOptions,
    supportsSpeakingRate: Boolean(caps?.supportsSpeakingRate),
    supportsHardwareMicGain: Boolean(caps?.supportsHardwareMicGain),
    supportsCustomActions: Boolean(caps?.supportsCustomActions),
    conversationPromptRequiresReboot:
      caps && typeof caps.conversationPromptRequiresReboot === 'boolean'
        ? caps.conversationPromptRequiresReboot
        : true,
    maxSystemPromptLength: Number(caps?.maxSystemPromptLength) || MAX_SYSTEM_PROMPT_LENGTH,
  };
}

/**
 * Bascule de fournisseur dans le brouillon local (sans commande matérielle immédiate) :
 * - Normalise le fournisseur
 * - Vérifie la compatibilité de la voix et sélectionne une voix compatible si nécessaire
 * - Préserve tous les autres paramètres compatibles
 */
export function applyProviderSwitch(draftConfig, rawProvider, voiceCatalog = DEFAULT_VOICE_CATALOG) {
  const canonical = normalizeProvider(rawProvider);
  if (!canonical) {
    return {
      ok: false,
      changed: false,
      voiceAdapted: false,
      nextConfig: cloneConfig(draftConfig),
      notice: 'Fournisseur inconnu.',
    };
  }

  const nextConfig = cloneConfig(draftConfig);
  const previousProvider = normalizeProvider(draftConfig.provider);
  const previousVoice = draftConfig.voice;
  nextConfig.provider = canonical;

  let voiceAdapted = false;
  if (!isVoiceCompatible(canonical, nextConfig.voice, voiceCatalog)) {
    const voices = voiceCatalog?.[canonical];
    nextConfig.voice =
      Array.isArray(voices) && voices.length > 0 ? voices[0].id : getDefaultVoiceForProvider(canonical);
    voiceAdapted = true;
  }

  const notice = voiceAdapted
    ? `Fournisseur ${formatProviderName(canonical)} sélectionné · Voix adaptée à ${formatVoiceDisplayName(nextConfig.voice)}.`
    : previousProvider !== canonical
    ? `Fournisseur ${formatProviderName(canonical)} sélectionné.`
    : '';

  return {
    ok: true,
    changed: previousProvider !== canonical || voiceAdapted,
    voiceAdapted,
    previousVoice,
    newVoice: nextConfig.voice,
    nextConfig,
    notice,
  };
}
