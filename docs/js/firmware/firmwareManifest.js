/**
 * Schéma et utilitaires de manifeste de paquet de firmware VoiceKit Studio.
 */

export const FIRMWARE_MANIFEST_SCHEMA_VERSION = 1;
export const EXPECTED_PRODUCT = 'VoiceKit-Studio';
export const EXPECTED_BOARD = 'm5stack-cores3';
export const EXPECTED_CHIP = 'ESP32-S3';
export const EXPECTED_PARTITION_SCHEME = 'default_16MB';

export const FLASH_SIZE_MAP = Object.freeze({
  '4MB': 4 * 1024 * 1024,
  '8MB': 8 * 1024 * 1024,
  '16MB': 16 * 1024 * 1024,
});

// Zone NVS de la table default_16MB.csv (0x9000 .. 0xDFFF, taille 0x5000 = 20 Ko)
export const NVS_REGION_START = 0x9000;
export const NVS_REGION_END = 0xe000; // exclusif

export function parseFlashOffset(raw) {
  if (typeof raw === 'number' && Number.isInteger(raw) && raw >= 0) {
    return raw;
  }
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (/^0x[0-9a-fA-F]+$/.test(trimmed)) {
      return Number.parseInt(trimmed, 16);
    }
    if (/^[0-9]+$/.test(trimmed)) {
      return Number.parseInt(trimmed, 10);
    }
  }
  return Number.NaN;
}

export function formatHexOffset(offset) {
  const num = parseFlashOffset(offset);
  if (!Number.isFinite(num)) return '—';
  return `0x${num.toString(16)}`;
}

export function formatBytesSize(bytes) {
  const n = Number(bytes);
  if (!Number.isFinite(n) || n < 0) return '—';
  if (n >= 1024 * 1024) return `${(n / (1024 * 1024)).toFixed(2)} Mo`;
  if (n >= 1024) return `${(n / 1024).toFixed(1)} Ko`;
  return `${n} o`;
}

export function getTotalPackageSize(manifest) {
  if (!manifest || !Array.isArray(manifest.files)) return 0;
  return manifest.files.reduce((sum, f) => sum + (Number(f.size) || 0), 0);
}

/**
 * Sélectionne les fichiers à flasher selon le mode demandé ('update' ou 'full').
 * - 'update' : écrit uniquement l'application (firmware) afin de préserver la NVS.
 * - 'full'   : écrit tous les fichiers du manifeste (bootloader, partitions, boot_app0, firmware).
 */
export function selectFilesForFlashMode(manifest, mode = 'update') {
  if (!manifest || !Array.isArray(manifest.files)) return [];
  if (mode === 'update') {
    return manifest.files.filter((f) => f.role === 'firmware');
  }
  return manifest.files.slice();
}
