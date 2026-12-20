/**
 * Gestionnaire de profils JSON (6 profils préconfigurés + profils personnalisés locaux).
 * Garanti sans aucune donnée secrète lors de l'import et de l'export.
 */

import {
  cloneConfig,
  hasSecretFields,
  stripSecretsAndUnknownFields,
  validateConfig,
} from './configuration.js';
import { getRuntimeConfig } from './platform/resourceResolver.js';

const STORAGE_KEY = 'voicekit_studio_custom_profiles_v1';

export function createProfilesManager({
  storage = typeof localStorage !== 'undefined' ? localStorage : null,
  runtimeConfig = null,
} = {}) {
  let builtInProfiles = [];
  let customProfiles = [];

  function loadCustomFromStorage() {
    if (!storage) return [];
    try {
      const raw = storage.getItem(STORAGE_KEY);
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      if (!Array.isArray(parsed)) return [];
      return parsed
        .filter((p) => p && typeof p === 'object' && !hasSecretFields(p))
        .map((p) => stripSecretsAndUnknownFields(p));
    } catch {
      return [];
    }
  }

  function saveCustomToStorage() {
    if (!storage) return;
    try {
      storage.setItem(STORAGE_KEY, JSON.stringify(customProfiles));
    } catch {
      // Ignore quota errors
    }
  }

  async function loadBuiltInProfiles(fetchFn = typeof fetch !== 'undefined' ? fetch : null) {
    customProfiles = loadCustomFromStorage();
    if (!fetchFn) return getAllProfiles();

    try {
      const cfg = runtimeConfig || getRuntimeConfig();
      const resp = await fetchFn(cfg.profilesCatalogUrl);
      if (resp.ok) {
        const data = await resp.json();
        builtInProfiles = (data.profiles || [])
          .map((item) => item.profile)
          .filter((p) => p && !hasSecretFields(p))
          .map((p) => ({ ...stripSecretsAndUnknownFields(p), _builtIn: true }));
      }
    } catch {
      // Ignore network errors in headless/test mode
    }
    return getAllProfiles();
  }

  function getAllProfiles() {
    return [
      ...builtInProfiles.map((p, idx) => ({ id: `builtin-${idx}`, builtIn: true, config: stripSecretsAndUnknownFields(p) })),
      ...customProfiles.map((p, idx) => ({ id: `custom-${idx}`, builtIn: false, config: stripSecretsAndUnknownFields(p) })),
    ];
  }

  function addCustomProfile(config) {
    if (hasSecretFields(config)) {
      throw new Error('Profil refusé : contient des champs secrets.');
    }
    const clean = stripSecretsAndUnknownFields(config);
    const check = validateConfig(clean);
    if (!check.valid) {
      throw new Error(check.errors.join(' '));
    }
    customProfiles.push(clean);
    saveCustomToStorage();
    return clean;
  }

  function duplicateProfile(config, newName) {
    const copy = stripSecretsAndUnknownFields(cloneConfig(config));
    copy.profileName = (newName || `${copy.profileName} (copie)`).trim().slice(0, 64);
    return addCustomProfile(copy);
  }

  function renameCustomProfile(customIndex, newName) {
    if (customIndex < 0 || customIndex >= customProfiles.length) {
      throw new Error('Profil personnalisé introuvable.');
    }
    const cleanName = String(newName || '').trim().slice(0, 64);
    if (!cleanName) throw new Error('Le nom du profil ne peut pas être vide.');
    customProfiles[customIndex].profileName = cleanName;
    saveCustomToStorage();
    return customProfiles[customIndex];
  }

  function updateCustomProfile(customIndex, config) {
    if (customIndex < 0 || customIndex >= customProfiles.length) {
      throw new Error('Profil personnalisé introuvable.');
    }
    if (hasSecretFields(config)) {
      throw new Error('Profil refusé : contient des champs secrets.');
    }
    const clean = stripSecretsAndUnknownFields(config);
    const check = validateConfig(clean);
    if (!check.valid) {
      throw new Error(check.errors.join(' '));
    }
    customProfiles[customIndex] = clean;
    saveCustomToStorage();
    return clean;
  }

  function deleteCustomProfile(customIndex) {
    if (customIndex < 0 || customIndex >= customProfiles.length) return;
    customProfiles.splice(customIndex, 1);
    saveCustomToStorage();
  }

  function exportProfileJson(config) {
    const clean = stripSecretsAndUnknownFields(config);
    if (hasSecretFields(clean)) {
      throw new Error('Export bloqué : secret détecté.');
    }
    return JSON.stringify(clean, null, 2);
  }

  function importProfileJson(jsonText) {
    let parsed;
    try {
      parsed = JSON.parse(jsonText);
    } catch {
      throw new Error('Fichier JSON invalide.');
    }
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      throw new Error('Le fichier doit contenir un objet JSON de profil.');
    }
    if (hasSecretFields(parsed)) {
      throw new Error('Import refusé : le fichier contient des clés API ou mots de passe.');
    }
    const clean = stripSecretsAndUnknownFields(parsed);
    const check = validateConfig(clean);
    if (!check.valid) {
      throw new Error(`Profil invalide : ${check.errors.join(' ')}`);
    }
    return clean;
  }

  return {
    loadBuiltInProfiles,
    getAllProfiles,
    addCustomProfile,
    updateCustomProfile,
    duplicateProfile,
    renameCustomProfile,
    deleteCustomProfile,
    exportProfileJson,
    importProfileJson,
  };
}
