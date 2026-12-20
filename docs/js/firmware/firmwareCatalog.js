/**
 * Comparaison fiable des versions de firmware et résolution des 5 états
 * de la fenêtre Firmware simplifiée (v0.4.0).
 */

export function parseVersionTuple(raw) {
  if (typeof raw !== 'string') return null;
  const cleaned = raw.trim().replace(/^v/i, '').split('-')[0];
  if (!/^\d+(\.\d+){1,3}$/.test(cleaned)) return null;
  return cleaned.split('.').map((part) => Number.parseInt(part, 10));
}

/**
 * Compare deux versions pointées (ex. "0.1.0.2" vs "0.4.0").
 * Retourne -1 si a < b, 0 si a === b, 1 si a > b, ou null si comparaison impossible.
 */
export function compareVersions(a, b) {
  const ta = parseVersionTuple(a);
  const tb = parseVersionTuple(b);
  if (!ta || !tb) return null;
  const len = Math.max(ta.length, tb.length);
  for (let i = 0; i < len; i += 1) {
    const va = ta[i] ?? 0;
    const vb = tb[i] ?? 0;
    if (va < vb) return -1;
    if (va > vb) return 1;
  }
  return 0;
}

/**
 * Détermine exactement lequel des 5 cas afficher dans la fenêtre Firmware :
 * - 'unavailable'      : aucun paquet valide disponible (Cas E)
 * - 'first_install'    : CoreS3 non connecté, paquet disponible (Cas C)
 * - 'unknown_version'  : CoreS3 connecté mais version non identifiable (Cas D)
 * - 'up_to_date'       : version installée >= version disponible (Cas A)
 * - 'update_available' : version installée < version disponible (Cas B)
 */
export function resolveFirmwareViewCase({
  connected = false,
  deviceInfo = null,
  availableManifest = null,
} = {}) {
  const availableVer = availableManifest?.firmwareVersion || '';
  const hasValidAvailable = Boolean(availableManifest && parseVersionTuple(availableVer));

  if (!hasValidAvailable) {
    return {
      caseId: 'unavailable',
      installedVersion: deviceInfo?.version || null,
      availableVersion: null,
      canInstall: false,
      isUpgradeFromLegacy: false,
    };
  }

  if (!connected) {
    return {
      caseId: 'first_install',
      installedVersion: null,
      availableVersion: availableVer,
      canInstall: true,
      isUpgradeFromLegacy: false,
    };
  }

  const installedVer = deviceInfo?.version || '';
  const cmp = compareVersions(installedVer, availableVer);

  if (cmp === null) {
    return {
      caseId: 'unknown_version',
      installedVersion: installedVer || null,
      availableVersion: availableVer,
      canInstall: true,
      isUpgradeFromLegacy: false,
    };
  }

  const isUpgradeFromLegacy = compareVersions(installedVer, '0.4.0') === -1;

  if (cmp >= 0) {
    return {
      caseId: 'up_to_date',
      installedVersion: installedVer,
      availableVersion: availableVer,
      canInstall: true,
      isUpgradeFromLegacy: false,
    };
  }

  return {
    caseId: 'update_available',
    installedVersion: installedVer,
    availableVersion: availableVer,
    canInstall: true,
    isUpgradeFromLegacy,
  };
}
