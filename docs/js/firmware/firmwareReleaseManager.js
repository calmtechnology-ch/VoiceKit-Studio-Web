/**
 * Gestionnaire de découverte et de téléchargement des paquets de firmware (v0.4.0).
 * - Détecte automatiquement le paquet générique local validé (/api/firmware/catalog)
 * - Interroge les GitHub Releases officielles de calmtechnology-ch/VoiceKit-Studio
 *   sans jeton personnel et sans jamais inventer de release fictive
 * - Vérifie tailles, SHA-256 et structure du manifeste avant toute écriture
 * - Distingue explicitement intégrité SHA-256 et signature cryptographique d'authenticité
 */

import { getRuntimeConfig, resolveFirmwareFileUrl } from '../platform/resourceResolver.js';
import { compareVersions } from './firmwareCatalog.js';
import { validateManifestStructure, verifyPackageFiles } from './firmwareValidator.js';

export const GITHUB_REPO = 'calmtechnology-ch/VoiceKit-Studio';
export const GITHUB_LATEST_RELEASE_URL = `https://api.github.com/repos/${GITHUB_REPO}/releases/latest`;

export function createFirmwareReleaseManager({
  fetchFn = typeof fetch !== 'undefined' ? fetch : null,
  runtimeConfig = null,
  enableRemoteGithub = null,
} = {}) {
  let activeCatalogEntry = null; // { source: 'local-generic' | 'web-static' | 'official' | 'github-release', manifest, baseUrl, assets? }
  let lastCheckError = '';

  function getResolvedConfig() {
    return runtimeConfig || getRuntimeConfig();
  }

  function isRemoteGithubEnabled() {
    if (typeof enableRemoteGithub === 'boolean') return enableRemoteGithub;
    return Boolean(getResolvedConfig().enableRemoteGithub);
  }

  async function checkLocalCatalog() {
    if (!fetchFn) return null;
    try {
      const cfg = getResolvedConfig();
      const resp = await fetchFn(cfg.firmwareCatalogUrl);
      if (!resp.ok) return null;
      const data = await resp.json();
      if (!data?.available || !data.manifest) return null;
      if (data.manifest.containsSecrets || data.manifest.category === 'personal') return null;
      const check = validateManifestStructure(data.manifest);
      if (!check.valid) return null;
      return {
        source: data.source || (cfg.isWebEdition ? 'web-static' : 'local-generic'),
        baseUrl: data.baseUrl || 'firmware/official',
        manifest: data.manifest,
        authenticityStatus: data.manifest.signature?.status || 'unsigned-local',
      };
    } catch {
      return null;
    }
  }

  async function checkGithubLatestRelease() {
    if (!fetchFn || !isRemoteGithubEnabled()) return null;
    try {
      const resp = await fetchFn(GITHUB_LATEST_RELEASE_URL, {
        headers: { Accept: 'application/vnd.github+json' },
      });
      if (!resp.ok) return null;
      const release = await resp.json();
      if (!release || release.draft || release.prerelease || !Array.isArray(release.assets)) {
        return null;
      }
      const manifestAsset = release.assets.find(
        (a) => typeof a.name === 'string' && a.name.toLowerCase() === 'manifest.json'
      );
      if (!manifestAsset?.browser_download_url) return null;

      const mResp = await fetchFn(manifestAsset.browser_download_url);
      if (!mResp.ok) return null;
      const manifest = await mResp.json();
      if (manifest.containsSecrets || manifest.category === 'personal') return null;
      const check = validateManifestStructure(manifest);
      if (!check.valid) return null;

      const assetUrls = new Map();
      for (const asset of release.assets) {
        if (asset.name && asset.browser_download_url) {
          assetUrls.set(asset.name, asset.browser_download_url);
        }
      }

      return {
        source: 'github-release',
        releaseTag: release.tag_name || '',
        releaseUrl: release.html_url || '',
        manifest,
        assetUrls,
        authenticityStatus: manifest.signature?.status || 'unsigned-release',
      };
    } catch {
      return null;
    }
  }

  /**
   * Recherche le meilleur paquet compatible disponible (local générique validé ou GitHub Release plus récente).
   */
  async function checkAvailableFirmware() {
    lastCheckError = '';
    const localEntry = await checkLocalCatalog();
    const githubEntry = await checkGithubLatestRelease();

    if (localEntry && githubEntry) {
      const cmp = compareVersions(githubEntry.manifest.firmwareVersion, localEntry.manifest.firmwareVersion);
      activeCatalogEntry = cmp === 1 ? githubEntry : localEntry;
    } else {
      activeCatalogEntry = githubEntry || localEntry || null;
    }

    if (!activeCatalogEntry) {
      lastCheckError = 'Aucun firmware compatible n’est disponible actuellement.';
    }

    return {
      available: Boolean(activeCatalogEntry),
      entry: activeCatalogEntry,
      error: lastCheckError,
    };
  }

  /**
   * Télécharge les fichiers binaires du paquet sélectionné avec progression réelle et vérifie SHA-256.
   */
  async function downloadEntryPackage(entry = activeCatalogEntry, { onProgress = null } = {}) {
    if (!entry || !entry.manifest) {
      throw new Error('Aucun paquet de firmware disponible à télécharger.');
    }
    if (!fetchFn) {
      throw new Error('Téléchargement indisponible dans cet environnement.');
    }

    const totalExpected = entry.manifest.files.reduce((sum, f) => sum + (Number(f.size) || 0), 0);
    let loadedTotal = 0;
    const fileMap = new Map();

    for (const fileEntry of entry.manifest.files) {
      let url;
      if (entry.source === 'github-release') {
        url = entry.assetUrls?.get(fileEntry.path);
        if (!url) {
          throw new Error(`Fichier « ${fileEntry.path} » absent de la release GitHub.`);
        }
      } else {
        const cfg = getResolvedConfig();
        url = resolveFirmwareFileUrl(entry.baseUrl, fileEntry.path, {
          baseUrl: cfg.appBaseUrl,
          edition: cfg.edition,
        });
      }

      const resp = await fetchFn(url);
      if (!resp.ok) {
        throw new Error(`Impossible de télécharger « ${fileEntry.path} » (HTTP ${resp.status}).`);
      }

      const buf = await resp.arrayBuffer();
      const u8 = new Uint8Array(buf);
      fileMap.set(fileEntry.path, u8);
      loadedTotal += u8.byteLength;

      if (typeof onProgress === 'function' && totalExpected > 0) {
        onProgress({
          loadedBytes: loadedTotal,
          totalBytes: totalExpected,
          percent: Math.min(100, Math.round((loadedTotal / totalExpected) * 100)),
        });
      }
    }

    const validation = await verifyPackageFiles(entry.manifest, fileMap);
    return {
      source: entry.source,
      manifest: entry.manifest,
      fileMap,
      validation,
      authenticityStatus: entry.authenticityStatus,
    };
  }

  return {
    checkAvailableFirmware,
    downloadEntryPackage,
    getActiveEntry: () => activeCatalogEntry,
    getLastError: () => lastCheckError,
  };
}
