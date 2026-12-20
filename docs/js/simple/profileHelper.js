/**
 * Helpers purs pour le sélecteur de profil intégré (onglet Personnalité)
 * et la détection du niveau de filtrage du silence (onglet Écoute).
 *
 * Réutilise exclusivement les profils fournis par profilesManager (aucune liste
 * indépendante codée en dur) et ne modifie jamais les fichiers JSON d'origine.
 */

import {
  DEFAULT_VOICE_CATALOG,
  RECOMMENDED_MIC_CONFIG,
  cloneConfig,
  configsEqual,
  getDefaultVoiceForProvider,
  isVoiceCompatible,
  normalizeProvider,
} from '../configuration.js';

const PROFILE_PRESENTATION = Object.freeze({
  Oscar: {
    sentenceLabel: 'Oscar, mon assistant personnel',
    menuLabel: 'Oscar',
    description: 'Assistant personnel francophone bienveillant au quotidien.',
  },
  'English Teacher': {
    sentenceLabel: 'un professeur d’anglais',
    menuLabel: 'Professeur d’anglais',
    description: 'Aide à apprendre et pratiquer l’anglais à ton rythme.',
  },
  Traducteur: {
    sentenceLabel: 'un traducteur',
    menuLabel: 'Traducteur',
    description: 'Traduit les conversations entre le français et l’anglais.',
  },
  'Assistant scientifique': {
    sentenceLabel: 'un assistant scientifique',
    menuLabel: 'Assistant scientifique',
    description: 'Explique les sciences de façon claire avec des exemples.',
  },
  Conteur: {
    sentenceLabel: 'un conteur',
    menuLabel: 'Conteur',
    description: 'Raconte des histoires et stimule l’imagination.',
  },
  Personnalisé: {
    sentenceLabel: 'un assistant personnalisé',
    menuLabel: 'Personnalisé',
    description: 'Assistant librement configurable selon tes envies.',
  },
});

const SILENCE_FILTER_KEYS = Object.freeze([
  'speechThresholdFloorRms',
  'minSpeechDurationMs',
  'minCaptureDurationMs',
  'minConsecutiveSpeechMs',
]);

export function formatProfileSentenceLabel(profileName) {
  const key = String(profileName || '').trim();
  if (PROFILE_PRESENTATION[key]) {
    return PROFILE_PRESENTATION[key].sentenceLabel;
  }
  return key || 'un assistant personnalisé';
}

export function formatProfileMenuLabel(profileName) {
  const key = String(profileName || '').trim();
  if (PROFILE_PRESENTATION[key]) {
    return PROFILE_PRESENTATION[key].menuLabel;
  }
  return key || 'Personnalisé';
}

export function formatProfileDescription(profileItem) {
  const name = String(profileItem?.config?.profileName || '').trim();
  if (PROFILE_PRESENTATION[name]) {
    return PROFILE_PRESENTATION[name].description;
  }
  return profileItem?.config?.role || 'Profil personnalisé enregistré sur ce PC.';
}

/**
 * Construit les options du menu contextuel de sélection de profil à partir de
 * la liste réelle retournée par profilesManager.getAllProfiles().
 */
export function buildProfileMenuOptions(profiles = []) {
  return profiles.map((item, idx) => ({
    value: idx,
    profileId: item.id,
    profileName: item.config.profileName,
    label: formatProfileMenuLabel(item.config.profileName),
    description: formatProfileDescription(item),
    builtIn: Boolean(item.builtIn),
    available: true,
  }));
}

/**
 * Identifie le profil correspondant à draftConfig et indique s'il a été modifié
 * localement par rapport à sa définition d'origine.
 */
export function getActiveProfileStatus(draftConfig, profiles = []) {
  const currentName = String(draftConfig?.profileName || '').trim();
  const matchedIndex = profiles.findIndex((p) => p?.config?.profileName === currentName);
  const matchedProfile = matchedIndex >= 0 ? profiles[matchedIndex] : null;
  const isModified = matchedProfile ? !configsEqual(draftConfig, matchedProfile.config) : false;

  return {
    matchedIndex,
    matchedProfile,
    profileName: currentName || 'Personnalisé',
    sentenceLabel: formatProfileSentenceLabel(currentName),
    isModified,
    modifiedLabel: isModified ? `Profil ${currentName} modifié` : '',
  };
}

/**
 * Détermine si le chargement d'un nouveau profil risque d'écraser des
 * modifications manuelles non enregistrées.
 * Retourne false si aucune modification manuelle ne risque d'être perdue.
 */
export function shouldConfirmProfileSwitch(state, targetProfileConfig) {
  if (!state?.draftConfig || !targetProfileConfig) return false;
  if (configsEqual(state.draftConfig, targetProfileConfig)) return false;

  const profiles = state.profilesManager ? state.profilesManager.getAllProfiles() : [];
  const matchesKnownProfile = profiles.some((p) => p?.config && configsEqual(state.draftConfig, p.config));
  if (matchesKnownProfile) {
    return false;
  }

  // Hors connexion : confirmer uniquement si l'utilisateur a modifié manuellement le brouillon
  if (state.connectionState !== 'connected') {
    return Boolean(state.hasLocalOfflineDraft);
  }

  // Connecté : confirmer si le brouillon diffère de la configuration enregistrée (ou appliquée)
  const baseline = state.savedConfig || state.appliedConfig;
  if (!baseline) return true;
  return !configsEqual(state.draftConfig, baseline);
}

/**
 * Prépare la nouvelle configuration locale lors de la sélection d'un profil.
 * - Clone strictement le profil (ne modifie jamais la source JSON)
 * - Vérifie la compatibilité de la voix avec le fournisseur / catalogue actif
 * - N'envoie aucune commande USB ni sauvegarde NVS directement
 */
export function buildDraftFromProfile(profileConfig, voiceCatalog = DEFAULT_VOICE_CATALOG) {
  const nextConfig = cloneConfig(profileConfig);
  const canonicalProvider = normalizeProvider(nextConfig.provider) || 'gemini';
  nextConfig.provider = canonicalProvider;

  let voiceAdapted = false;
  if (!isVoiceCompatible(canonicalProvider, nextConfig.voice, voiceCatalog)) {
    const list = voiceCatalog?.[canonicalProvider];
    nextConfig.voice =
      Array.isArray(list) && list.length > 0 ? list[0].id : getDefaultVoiceForProvider(canonicalProvider);
    voiceAdapted = true;
  }

  return {
    nextConfig,
    voiceAdapted,
  };
}

/**
 * Retourne 'normal' si les paramètres de filtrage du silence correspondent
 * exactement aux valeurs recommandées par VoiceKit (VoiceCaptureValidator),
 * ou 'custom' si au moins une valeur a été personnalisée.
 */
export function getSilenceFilteringMode(mic = {}) {
  const isNormal = SILENCE_FILTER_KEYS.every(
    (key) => Number(mic?.[key]) === Number(RECOMMENDED_MIC_CONFIG[key])
  );
  return isNormal ? 'normal' : 'custom';
}

/**
 * Restaure uniquement les paramètres de filtrage du silence aux valeurs
 * recommandées VoiceKit, en préservant la durée maximale d'enregistrement
 * et la durée de validation du silence.
 */
export function applyNormalSilenceFiltering(mic = {}) {
  return {
    ...mic,
    speechThresholdFloorRms: RECOMMENDED_MIC_CONFIG.speechThresholdFloorRms,
    minSpeechDurationMs: RECOMMENDED_MIC_CONFIG.minSpeechDurationMs,
    minCaptureDurationMs: RECOMMENDED_MIC_CONFIG.minCaptureDurationMs,
    minConsecutiveSpeechMs: RECOMMENDED_MIC_CONFIG.minConsecutiveSpeechMs,
  };
}
