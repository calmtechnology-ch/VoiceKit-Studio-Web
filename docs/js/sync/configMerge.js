/**
 * Matrice de décision de synchronisation (8 cas) et fusion contrôlée 3-voies (v0.4.0).
 *
 * Principes :
 * - Le CoreS3 est la référence par défaut à la connexion.
 * - Aucune fenêtre si l'utilisateur n'a effectué aucune modification volontaire hors connexion.
 * - Une modification annulée / ramenée à sa valeur originale n'est plus considérée en attente.
 * - La fusion contrôlée n'écrase jamais les paramètres du CoreS3 non modifiés sur le PC.
 * - Un changement de CoreS3 (deviceId différent) n'applique jamais automatiquement des réglages en attente.
 */

import {
  DEFAULT_VOICE_CATALOG,
  cloneConfig,
  getDefaultVoiceForProvider,
  isVoiceCompatible,
  stripSecretsAndUnknownFields,
} from '../configuration.js';
import {
  areConfigsBusinessEqual,
  diffConfigsForUser,
  getChangedFieldKeys,
  normalizeConfigForComparison,
} from './configComparison.js';

/**
 * Filtre les champs marqués comme modifiés par l'utilisateur pour retirer ceux
 * qui sont revenus à leur valeur d'origine (annulation de modification).
 */
export function pruneRevertedModifiedFields(userModifiedFields, draftConfig, referenceConfig) {
  const result = new Set();
  if (!userModifiedFields || userModifiedFields.size === 0) return result;
  if (!referenceConfig) return new Set(userModifiedFields);

  const realChanges = getChangedFieldKeys(draftConfig, referenceConfig);
  for (const key of userModifiedFields) {
    if (realChanges.has(key)) {
      result.add(key);
    }
  }
  return result;
}

/**
 * Évalue l'action exacte à mener lors de la connexion ou reconnexion d'un CoreS3.
 */
export function evaluateConnectionSyncDecision({
  draftConfig,
  initialConfig,
  lastSyncedConfig = null,
  lastDeviceId = null,
  currentDeviceId = null,
  remoteActiveConfig,
  userModifiedFields = new Set(),
  setupRequired = false,
} = {}) {
  // CAS 7 : Premier branchement d'un CoreS3 générique non configuré
  if (setupRequired) {
    return {
      action: 'open_setup_wizard',
      reason: 'SETUP_REQUIRED',
      diffs: [],
      effectiveModifiedFields: new Set(),
      deviceChanged: false,
    };
  }

  const deviceChanged = Boolean(lastDeviceId && currentDeviceId && lastDeviceId !== currentDeviceId);
  const referenceConfig = lastSyncedConfig || initialConfig;
  const effectiveModifiedFields = pruneRevertedModifiedFields(
    userModifiedFields,
    draftConfig,
    referenceConfig
  );

  // CAS 1 & CAS 4 : Connexion normale ou reconnexion sans modification volontaire sur le PC
  if (effectiveModifiedFields.size === 0) {
    return {
      action: 'load_from_device',
      reason: 'NO_LOCAL_MODIFICATIONS',
      diffs: [],
      effectiveModifiedFields,
      deviceChanged,
    };
  }

  // CAS 2 : Les configurations PC et CoreS3 sont identiques
  if (areConfigsBusinessEqual(draftConfig, remoteActiveConfig)) {
    return {
      action: 'already_synced',
      reason: 'IDENTICAL_CONFIGS',
      diffs: [],
      effectiveModifiedFields: new Set(),
      deviceChanged,
    };
  }

  // CAS 3, CAS 5, CAS 6 & CAS 8 : Véritables modifications locales en attente différant du CoreS3
  const diffs = diffConfigsForUser(draftConfig, remoteActiveConfig);
  if (diffs.length === 0) {
    return {
      action: 'already_synced',
      reason: 'NO_VISIBLE_DIFFS',
      diffs: [],
      effectiveModifiedFields: new Set(),
      deviceChanged,
    };
  }

  return {
    action: 'prompt_conflict',
    reason: deviceChanged ? 'DIFFERENT_DEVICE_CONFLICT' : 'LOCAL_MODS_CONFLICT',
    diffs,
    effectiveModifiedFields,
    deviceChanged,
  };
}

/**
 * Fusionne uniquement les champs volontairement modifiés sur le PC par-dessus
 * la configuration réelle du CoreS3, en préservant tous les autres réglages du CoreS3
 * et la cohérence fournisseur / voix.
 */
export function mergeLocalChangesOntoRemote({
  baseConfig = null,
  draftConfig,
  remoteConfig,
  modifiedFields = null,
  voiceCatalog = DEFAULT_VOICE_CATALOG,
} = {}) {
  const remoteClean = stripSecretsAndUnknownFields(remoteConfig);
  const draftClean = stripSecretsAndUnknownFields(draftConfig);
  const merged = cloneConfig(remoteClean);

  let keysToApply;
  if (modifiedFields && modifiedFields.size > 0) {
    keysToApply = new Set(modifiedFields);
  } else if (baseConfig) {
    keysToApply = getChangedFieldKeys(draftClean, baseConfig);
  } else {
    keysToApply = getChangedFieldKeys(draftClean, remoteClean);
  }

  const normDraft = normalizeConfigForComparison(draftClean);

  for (const key of keysToApply) {
    if (key.startsWith('mic.')) {
      const mk = key.slice(4);
      if (mk in merged.mic) {
        merged.mic[mk] = normDraft.mic[mk];
      }
    } else if (key in merged && key !== 'schemaVersion') {
      merged[key] = normDraft[key];
    }
  }

  // Validation des dépendances entre paramètres : cohérence fournisseur <-> voix
  let voiceAdapted = false;
  if (!isVoiceCompatible(merged.provider, merged.voice, voiceCatalog)) {
    merged.voice = getDefaultVoiceForProvider(merged.provider);
    voiceAdapted = true;
  }

  return {
    mergedConfig: merged,
    appliedFields: Array.from(keysToApply),
    voiceAdapted,
  };
}
