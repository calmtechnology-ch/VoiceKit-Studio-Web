/**
 * Validation stricte des paquets de firmware VoiceKit Studio :
 * - Structure du manifeste et compatibilité matérielle (M5Stack CoreS3 / ESP32-S3)
 * - Contrôle des plages mémoire (bornes flash, absence de chevauchement, protection NVS)
 * - Vérification de présence, de taille exacte et d'empreinte SHA-256 de chaque fichier
 * - Détection de compatibilité du processeur détecté
 */

import {
  EXPECTED_BOARD,
  EXPECTED_CHIP,
  EXPECTED_PRODUCT,
  FIRMWARE_MANIFEST_SCHEMA_VERSION,
  FLASH_SIZE_MAP,
  NVS_REGION_END,
  NVS_REGION_START,
  parseFlashOffset,
} from './firmwareManifest.js';

const VALID_FLASH_MODES = new Set(['dio', 'qio', 'dout', 'qout']);
const VALID_FLASH_FREQS = new Set(['80m', '40m']);
const REQUIRED_FULL_ROLES = ['bootloader', 'partitions', 'boot_app0', 'firmware'];
const SHA256_REGEX = /^[0-9a-f]{64}$/i;

export async function computeSha256Hex(bytes) {
  const u8 = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  const subtle = globalThis.crypto?.subtle;
  if (!subtle) {
    throw new Error('Web Crypto API (SHA-256) indisponible dans cet environnement.');
  }
  const digest = await subtle.digest('SHA-256', u8);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export function normalizeChipName(raw) {
  return String(raw || '')
    .trim()
    .toUpperCase()
    .replace(/\s+/g, '');
}

export function checkChipCompatibility(detectedChip, manifest) {
  const detected = normalizeChipName(detectedChip);
  const expected = normalizeChipName(manifest?.targetChip || EXPECTED_CHIP);
  if (!detected) {
    return { compatible: false, reason: 'Impossible d’identifier le processeur du périphérique.' };
  }
  // esptool-js peut retourner "ESP32-S3" ou "ESP32-S3 (QFN56) (revision v0.2)"
  if (!detected.startsWith(expected)) {
    return {
      compatible: false,
      reason: `Processeur incompatible : détecté « ${detectedChip} », attendu « ${manifest?.targetChip || EXPECTED_CHIP} ».`,
    };
  }
  return { compatible: true, reason: '' };
}

/**
 * Vérifie que toutes les plages mémoire sont valides, dans les limites de la flash,
 * sans chevauchement, et n'écrasent pas involontairement la NVS.
 */
export function checkMemoryRanges(files, flashSizeBytes = FLASH_SIZE_MAP['16MB']) {
  const errors = [];
  const warnings = [];
  if (!Array.isArray(files) || files.length === 0) {
    return { valid: false, errors: ['Aucun fichier binaire déclaré dans le manifeste.'], warnings };
  }

  const ranges = [];
  for (const file of files) {
    const offset = parseFlashOffset(file.offset);
    const size = Number(file.size);
    if (!Number.isInteger(offset) || offset < 0) {
      errors.push(`Adresse de flashage invalide pour « ${file.path || file.role} ».`);
      continue;
    }
    if (!Number.isInteger(size) || size <= 0) {
      errors.push(`Taille invalide pour « ${file.path || file.role} ».`);
      continue;
    }
    const end = offset + size;
    if (end > flashSizeBytes) {
      errors.push(
        `Le fichier « ${file.path || file.role} » dépasse la taille de la mémoire Flash (${flashSizeBytes} o).`
      );
      continue;
    }
    if (offset < NVS_REGION_END && end > NVS_REGION_START) {
      errors.push(
        `La plage mémoire de « ${file.path || file.role} » (0x${offset.toString(16)}..0x${end.toString(16)}) empiète sur la partition NVS (0x9000..0xe000).`
      );
    }
    ranges.push({ role: file.role, path: file.path, start: offset, end });
  }

  ranges.sort((a, b) => a.start - b.start);
  for (let i = 1; i < ranges.length; i += 1) {
    const prev = ranges[i - 1];
    const curr = ranges[i];
    if (curr.start < prev.end) {
      errors.push(
        `Chevauchement mémoire détecté entre « ${prev.path || prev.role} » (fin 0x${prev.end.toString(16)}) et « ${curr.path || curr.role} » (début 0x${curr.start.toString(16)}).`
      );
    }
  }

  return { valid: errors.length === 0, errors, warnings };
}

/**
 * Valide la structure et la cohérence d'un manifeste de firmware.
 */
export function validateManifestStructure(manifest) {
  const errors = [];
  const warnings = [];

  if (!manifest || typeof manifest !== 'object' || Array.isArray(manifest)) {
    return { valid: false, errors: ['Manifeste JSON invalide ou illisible.'], warnings };
  }

  if (manifest.schemaVersion !== FIRMWARE_MANIFEST_SCHEMA_VERSION) {
    errors.push(`Version de manifeste non supportée (${manifest.schemaVersion}).`);
  }
  if (manifest.product !== EXPECTED_PRODUCT) {
    errors.push(`Produit incompatible : « ${manifest.product || 'inconnu'} » (attendu : ${EXPECTED_PRODUCT}).`);
  }
  if (!manifest.firmwareVersion || typeof manifest.firmwareVersion !== 'string') {
    errors.push('Version du firmware absente du manifeste.');
  }
  if (!manifest.voiceKitVersion || typeof manifest.voiceKitVersion !== 'string') {
    errors.push('Version VoiceKit absente du manifeste.');
  }
  if (String(manifest.targetBoard || '').toLowerCase() !== EXPECTED_BOARD) {
    errors.push(`Carte cible incompatible : « ${manifest.targetBoard || 'inconnue'} » (attendu : ${EXPECTED_BOARD}).`);
  }
  if (normalizeChipName(manifest.targetChip) !== normalizeChipName(EXPECTED_CHIP)) {
    errors.push(`Processeur cible incompatible : « ${manifest.targetChip || 'inconnu'} » (attendu : ${EXPECTED_CHIP}).`);
  }

  const flashSizeBytes = FLASH_SIZE_MAP[manifest.flashSize];
  if (!flashSizeBytes) {
    errors.push(`Taille de flash non supportée : « ${manifest.flashSize || 'inconnue'} ».`);
  }
  if (!VALID_FLASH_MODES.has(String(manifest.flashMode || '').toLowerCase())) {
    errors.push(`Mode flash invalide : « ${manifest.flashMode || 'inconnu'} ».`);
  }
  if (!VALID_FLASH_FREQS.has(String(manifest.flashFreq || '').toLowerCase())) {
    errors.push(`Fréquence flash invalide : « ${manifest.flashFreq || 'inconnue'} ».`);
  }
  if (manifest.packageType !== 'full' && manifest.packageType !== 'update') {
    errors.push(`Type de paquet invalide : « ${manifest.packageType || 'inconnu'} » (full ou update attendu).`);
  }
  if (!manifest.partitionScheme || typeof manifest.partitionScheme !== 'string') {
    errors.push('Compatibilité de table de partitions absente du manifeste.');
  }

  if (!Array.isArray(manifest.files) || manifest.files.length === 0) {
    errors.push('Liste des fichiers binaires absente ou vide.');
  } else {
    const roles = new Set();
    for (const f of manifest.files) {
      if (!f || typeof f !== 'object') {
        errors.push('Entrée de fichier invalide dans le manifeste.');
        continue;
      }
      if (!f.role || !f.path) {
        errors.push('Chaque fichier doit déclarer un rôle et un chemin.');
      } else {
        roles.add(f.role);
      }
      if (!SHA256_REGEX.test(String(f.sha256 || ''))) {
        errors.push(`Empreinte SHA-256 invalide pour « ${f.path || f.role} ».`);
      }
    }

    if (!roles.has('firmware')) {
      errors.push('Le paquet doit contenir le fichier principal « firmware ».');
    }
    if (manifest.packageType === 'full') {
      for (const reqRole of REQUIRED_FULL_ROLES) {
        if (!roles.has(reqRole)) {
          errors.push(
            `Paquet d’installation complète incomplet : fichier « ${reqRole} » manquant (un firmware.bin seul ne peut pas être installé comme paquet complet).`
          );
        }
      }
    }

    const memCheck = checkMemoryRanges(manifest.files, flashSizeBytes || FLASH_SIZE_MAP['16MB']);
    errors.push(...memCheck.errors);
    warnings.push(...memCheck.warnings);
  }

  if (manifest.containsSecrets || manifest.category === 'personal') {
    warnings.push(
      'Paquet personnel local : contient tes identifiants compilés (secrets.h). Ne le partage pas et ne le publie pas.'
    );
  } else if (manifest.category === 'distribution') {
    warnings.push(
      'Firmware générique sans identifiants Wi-Fi/API : configure ton Wi-Fi et ta clé API après l’installation.'
    );
  }

  return { valid: errors.length === 0, errors, warnings };
}

/**
 * Vérifie la présence, la taille exacte et le SHA-256 de tous les fichiers du paquet.
 * @param {object} manifest
 * @param {Map<string, Uint8Array>} fileMap - clé = nom/chemin relatif du fichier
 */
export async function verifyPackageFiles(manifest, fileMap) {
  const struct = validateManifestStructure(manifest);
  if (!struct.valid) {
    return { valid: false, errors: struct.errors, warnings: struct.warnings };
  }

  const errors = [];
  const warnings = [...struct.warnings];

  for (const entry of manifest.files) {
    const basename = String(entry.path).split('/').pop();
    const bytes = fileMap.get(entry.path) || fileMap.get(basename);
    if (!bytes) {
      errors.push(`Fichier manquant dans le paquet : « ${entry.path} ».`);
      continue;
    }
    const u8 = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
    if (u8.byteLength !== Number(entry.size)) {
      errors.push(
        `Taille incorrecte pour « ${entry.path} » : ${u8.byteLength} o lus, ${entry.size} o attendus.`
      );
      continue;
    }
    const actualHash = await computeSha256Hex(u8);
    if (actualHash.toLowerCase() !== String(entry.sha256).toLowerCase()) {
      errors.push(`Empreinte SHA-256 incorrecte pour « ${entry.path} » (fichier corrompu ou modifié).`);
    }
  }

  return { valid: errors.length === 0, errors, warnings };
}
