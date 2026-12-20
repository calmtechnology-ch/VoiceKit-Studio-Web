/**
 * Gestionnaire de paquets de firmware pour VoiceKit Studio v0.3.0.
 * - Charge un paquet local sélectionné par l'utilisateur (dossier ou fichiers manifest.json + .bin)
 * - Interroge /api/firmware/official (sans jamais inventer de firmware officiel fictif)
 * - Valide la structure, les plages mémoire et les empreintes SHA-256 avant toute écriture
 */

import { getRuntimeConfig, resolveFirmwareFileUrl } from '../platform/resourceResolver.js';
import { verifyPackageFiles, validateManifestStructure } from './firmwareValidator.js';

export function createFirmwareManager({
  fetchFn = typeof fetch !== 'undefined' ? fetch : null,
  runtimeConfig = null,
} = {}) {
  let officialManifest = null;
  let officialBaseUrl = 'firmware/official';
  let loadedPackage = null; // { source: 'local' | 'official', manifest, fileMap, validation }

  async function checkOfficialPackage() {
    if (!fetchFn) return { available: false, manifest: null };
    try {
      const cfg = runtimeConfig || getRuntimeConfig();
      const resp = await fetchFn(cfg.officialFirmwareUrl);
      if (!resp.ok) return { available: false, manifest: null };
      const data = await resp.json();
      if (data?.available && data.manifest) {
        const check = validateManifestStructure(data.manifest);
        if (check.valid && !data.manifest.containsSecrets && data.manifest.category !== 'personal') {
          officialManifest = data.manifest;
          officialBaseUrl = data.baseUrl || 'firmware/official';
          return { available: true, manifest: officialManifest };
        }
      }
    } catch {
      // Aucun paquet officiel disponible
    }
    officialManifest = null;
    return { available: false, manifest: null };
  }

  async function loadOfficialPackage() {
    if (!officialManifest) {
      await checkOfficialPackage();
    }
    if (!officialManifest) {
      throw new Error('Aucun paquet de firmware officiel compatible n’est disponible localement.');
    }
    const cfg = runtimeConfig || getRuntimeConfig();
    const fileMap = new Map();
    for (const entry of officialManifest.files) {
      const url = resolveFirmwareFileUrl(officialBaseUrl, entry.path, {
        baseUrl: cfg.appBaseUrl,
        edition: cfg.edition,
      });
      const resp = await fetchFn(url);
      if (!resp.ok) {
        throw new Error(`Impossible de charger le fichier officiel « ${entry.path} ».`);
      }
      const buf = await resp.arrayBuffer();
      fileMap.set(entry.path, new Uint8Array(buf));
    }

    const validation = await verifyPackageFiles(officialManifest, fileMap);
    loadedPackage = {
      source: 'official',
      manifest: officialManifest,
      fileMap,
      validation,
    };
    return loadedPackage;
  }

  /**
   * Charge et valide un paquet local sélectionné via <input type="file"> (dossier ou sélection multiple).
   * @param {FileList | Array<{ name: string, webkitRelativePath?: string, arrayBuffer: () => Promise<ArrayBuffer>, text: () => Promise<string> }>} fileList
   */
  async function loadLocalFiles(fileList) {
    const files = Array.from(fileList || []);
    if (files.length === 0) {
      throw new Error('Aucun fichier sélectionné.');
    }

    const manifestFile = files.find((f) => f.name.toLowerCase() === 'manifest.json');
    if (!manifestFile) {
      throw new Error(
        'Paquet incomplet : le fichier manifest.json est introuvable. Sélectionne le dossier généré par « npm run firmware:build » (contenant manifest.json et les fichiers .bin).'
      );
    }

    let manifest;
    try {
      const text = await manifestFile.text();
      manifest = JSON.parse(text);
    } catch {
      throw new Error('Le fichier manifest.json est invalide ou corrompu.');
    }

    const fileMap = new Map();
    for (const f of files) {
      if (f === manifestFile) continue;
      const buf = await f.arrayBuffer();
      const u8 = new Uint8Array(buf);
      fileMap.set(f.name, u8);
      if (f.webkitRelativePath) {
        const parts = f.webkitRelativePath.split('/');
        const rel = parts.slice(1).join('/');
        if (rel) fileMap.set(rel, u8);
      }
    }

    const validation = await verifyPackageFiles(manifest, fileMap);
    loadedPackage = {
      source: 'local',
      manifest,
      fileMap,
      validation,
    };
    return loadedPackage;
  }

  function clearLoadedPackage() {
    loadedPackage = null;
  }

  return {
    checkOfficialPackage,
    loadOfficialPackage,
    loadLocalFiles,
    clearLoadedPackage,
    getOfficialManifest: () => officialManifest,
    getLoadedPackage: () => loadedPackage,
  };
}
