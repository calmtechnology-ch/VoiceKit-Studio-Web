/**
 * Résolution centralisée des ressources et détection d'édition (Local vs Web)
 * pour VoiceKit Studio v0.6.0.
 *
 * - Aucune détection fragile basée sur le nom de domaine.
 * - Distinction explicite via <meta name="voicekit-runtime" content="web|local">.
 * - Fonctionne à la racine d'un domaine (/), dans un sous-répertoire (/VoiceKit-Studio-Web/),
 *   ou sur le serveur local Node.js.
 */

export const RUNTIME_EDITIONS = Object.freeze({
  LOCAL: 'local',
  WEB: 'web',
});

export function detectRuntimeEdition({ doc = typeof document !== 'undefined' ? document : null } = {}) {
  if (doc && typeof doc.querySelector === 'function') {
    const meta = doc.querySelector('meta[name="voicekit-runtime"]');
    const value = meta?.getAttribute?.('content')?.trim()?.toLowerCase();
    if (value === RUNTIME_EDITIONS.WEB) return RUNTIME_EDITIONS.WEB;
    if (value === RUNTIME_EDITIONS.LOCAL) return RUNTIME_EDITIONS.LOCAL;
  }
  return RUNTIME_EDITIONS.LOCAL;
}

export function getAppBaseUrl({ doc = typeof document !== 'undefined' ? document : null, baseUrl = null } = {}) {
  if (typeof baseUrl === 'string' && baseUrl.trim()) {
    try {
      const parsed = new URL(baseUrl);
      if (!parsed.pathname.endsWith('/')) {
        parsed.pathname = parsed.pathname.replace(/[^/]*$/, '');
      }
      parsed.search = '';
      parsed.hash = '';
      return parsed.href;
    } catch {
      // Fallback ci-dessous
    }
  }

  if (doc && typeof doc.baseURI === 'string' && doc.baseURI) {
    try {
      const parsed = new URL('./', doc.baseURI);
      parsed.search = '';
      parsed.hash = '';
      return parsed.href;
    } catch {
      // Fallback ci-dessous
    }
  }

  try {
    return new URL('../../', import.meta.url).href;
  } catch {
    return './';
  }
}

export function resolveAppUrl(
  relativePath,
  { doc = typeof document !== 'undefined' ? document : null, baseUrl = null, edition = null } = {}
) {
  const raw = String(relativePath || '').trim();
  if (!raw) return getAppBaseUrl({ doc, baseUrl });
  if (/^https?:\/\//i.test(raw)) return raw;

  const resolvedEdition = edition || detectRuntimeEdition({ doc });
  const appBase = getAppBaseUrl({ doc, baseUrl });
  const normalized = resolvedEdition === RUNTIME_EDITIONS.WEB ? raw.replace(/^\/+/, '') : raw;

  try {
    return new URL(normalized, appBase).href;
  } catch {
    return normalized;
  }
}

export function resolveFirmwareFileUrl(
  packageBaseUrl,
  filePath,
  { doc = typeof document !== 'undefined' ? document : null, baseUrl = null, edition = null } = {}
) {
  const cleanBase = String(packageBaseUrl || '').trim().replace(/\/+$/, '');
  const encodedFile = String(filePath || '')
    .split('/')
    .filter(Boolean)
    .map((segment) => encodeURIComponent(segment))
    .join('/');

  if (!cleanBase) {
    return resolveAppUrl(encodedFile, { doc, baseUrl, edition });
  }
  if (/^https?:\/\//i.test(cleanBase)) {
    return `${cleanBase}/${encodedFile}`;
  }
  return resolveAppUrl(`${cleanBase}/${encodedFile}`, { doc, baseUrl, edition });
}

export function getRuntimeConfig({
  doc = typeof document !== 'undefined' ? document : null,
  baseUrl = null,
  edition = null,
} = {}) {
  const resolvedEdition = edition || detectRuntimeEdition({ doc });
  const isWebEdition = resolvedEdition === RUNTIME_EDITIONS.WEB;
  const appBaseUrl = getAppBaseUrl({ doc, baseUrl });

  const resolve = (rel) => resolveAppUrl(rel, { doc, baseUrl: appBaseUrl, edition: resolvedEdition });

  return Object.freeze({
    edition: resolvedEdition,
    isWebEdition,
    isLocalEdition: !isWebEdition,
    appBaseUrl,
    profilesCatalogUrl: isWebEdition ? resolve('data/profiles.json') : resolve('api/profiles'),
    quizDefinitionUrl: resolve('apps/interactive-quiz.json'),
    firmwareCatalogUrl: isWebEdition ? resolve('data/firmware-catalog.json') : resolve('api/firmware/catalog'),
    officialFirmwareUrl: isWebEdition ? resolve('data/firmware-catalog.json') : resolve('api/firmware/official'),
    esptoolBundleUrl: resolve('vendor/esptool-js/bundle.js'),
    versionInfoUrl: isWebEdition ? resolve('data/version.json') : null,
    enableRemoteGithub: !isWebEdition,
  });
}
