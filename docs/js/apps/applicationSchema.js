/**
 * Validation stricte du schéma déclaratif JSON v1 des applications VoiceKit Studio.
 * - Zéro secret autorisé (champs interdits et motifs de clés API)
 * - Vérification taille maximale (32 Ko)
 * - Vérification des capacités matérielles
 * - Calcul CRC32 déterministe aligné sur le firmware CoreS3 v0.5.0
 */

export const APPLICATION_SCHEMA_VERSION = 1;
export const MAX_APPLICATION_BYTES = 32768;
export const MAX_QUIZ_QUESTIONS = 50;

export const SUPPORTED_APPLICATION_TYPES = Object.freeze(['assistant', 'quiz']);

export const KNOWN_HARDWARE_CAPABILITIES = Object.freeze([
  'display',
  'touch',
  'microphone',
  'speaker',
  'buttons',
  'leds',
  'storage',
  'sensors',
  'tts',
  'stt',
]);

const FORBIDDEN_SECRET_KEYS = new Set([
  'apikey',
  'api_key',
  'geminiapikey',
  'openaiapikey',
  'wifipassword',
  'wifi_password',
  'password',
  'passphrase',
  'secret',
  'token',
  'accesstoken',
  'authorization',
  'privatekey',
  'private_key',
  'credentials',
  'credential',
]);

const SECRET_VALUE_PATTERNS = [/AIza[0-9A-Za-z_-]{25,}/, /\bsk-[A-Za-z0-9_-]{20,}\b/];

const SLUG_REGEX = /^[a-z0-9][a-z0-9_-]{0,47}$/;

export function isValidApplicationId(id) {
  return typeof id === 'string' && SLUG_REGEX.test(id);
}

/**
 * Détecte récursivement tout champ secret ou motif de clé API dans une définition JSON.
 */
export function findSecretInApplication(node, path = '') {
  if (node === null || node === undefined) return null;
  if (typeof node === 'string') {
    for (const pat of SECRET_VALUE_PATTERNS) {
      if (pat.test(node)) {
        return path || 'secret_pattern';
      }
    }
    return null;
  }
  if (Array.isArray(node)) {
    for (let i = 0; i < node.length; i++) {
      const hit = findSecretInApplication(node[i], `${path}[${i}]`);
      if (hit) return hit;
    }
    return null;
  }
  if (typeof node === 'object') {
    for (const [key, val] of Object.entries(node)) {
      const lower = key.toLowerCase();
      if (FORBIDDEN_SECRET_KEYS.has(lower)) {
        return path ? `${path}.${key}` : key;
      }
      const hit = findSecretInApplication(val, path ? `${path}.${key}` : key);
      if (hit) return hit;
    }
  }
  return null;
}

export function getUtf8ByteLength(str) {
  if (typeof TextEncoder !== 'undefined') {
    return new TextEncoder().encode(String(str)).length;
  }
  return Buffer.byteLength(String(str), 'utf8');
}

/**
 * Calcule le CRC32 IEEE 802.3 en hexadécimal 8 caractères minuscules (aligné C++ firmware).
 */
export function computeCrc32Hex(str) {
  const bytes =
    typeof TextEncoder !== 'undefined'
      ? new TextEncoder().encode(String(str))
      : Uint8Array.from(Buffer.from(String(str), 'utf8'));

  let crc = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) {
    crc ^= bytes[i];
    for (let bit = 0; bit < 8; bit++) {
      crc = (crc & 1) !== 0 ? (crc >>> 1) ^ 0xedb88320 : crc >>> 1;
    }
  }
  return ((crc ^ 0xffffffff) >>> 0).toString(16).padStart(8, '0');
}

function isNonEmptyLocalizedText(value) {
  if (typeof value === 'string') return value.trim().length > 0;
  if (value && typeof value === 'object' && !Array.isArray(value)) {
    const fr = typeof value.fr === 'string' ? value.fr.trim() : '';
    const en = typeof value.en === 'string' ? value.en.trim() : '';
    return fr.length > 0 || en.length > 0;
  }
  return false;
}

/**
 * Vérifie si les capacités obligatoires d'une application sont couvertes par le matériel.
 */
export function checkHardwareCapabilities(requiredCaps = [], deviceCaps = null) {
  if (!Array.isArray(deviceCaps)) {
    return { compatible: true, missing: [] };
  }
  const available = new Set(deviceCaps);
  // tts est couvert par speaker, stt par microphone
  if (available.has('speaker')) available.add('tts');
  if (available.has('microphone')) available.add('stt');

  const missing = [];
  for (const cap of requiredCaps || []) {
    if (!available.has(cap)) {
      missing.push(cap);
    }
  }
  return { compatible: missing.length === 0, missing };
}

/**
 * Valide une définition déclarative d'application (objet JS) selon le schéma v1.
 */
export function validateApplicationDefinition(definition, { hardwareCapabilities = null } = {}) {
  const errors = [];

  if (!definition || typeof definition !== 'object' || Array.isArray(definition)) {
    return { valid: false, errors: ['La définition d’application doit être un objet JSON.'], byteSize: 0 };
  }

  const secretHit = findSecretInApplication(definition);
  if (secretHit) {
    errors.push(`Champ ou motif secret interdit dans une application (${secretHit}).`);
  }

  const serialized = JSON.stringify(definition);
  const byteSize = getUtf8ByteLength(serialized);
  if (byteSize > MAX_APPLICATION_BYTES) {
    errors.push(`Définition trop volumineuse (${byteSize} octets, max ${MAX_APPLICATION_BYTES}).`);
  }

  if (definition.schemaVersion !== APPLICATION_SCHEMA_VERSION) {
    errors.push(`schemaVersion invalide (attendu ${APPLICATION_SCHEMA_VERSION}).`);
  }

  if (!isValidApplicationId(definition.id)) {
    errors.push('Identifiant d’application invalide (attendu slug a-z, 0-9, -, _).');
  }

  if (typeof definition.version !== 'string' || !definition.version.trim() || definition.version.length > 24) {
    errors.push('Version d’application manquante ou invalide.');
  }

  if (!SUPPORTED_APPLICATION_TYPES.includes(definition.type)) {
    errors.push(`Type d’application non supporté : ${String(definition.type)}.`);
  }

  if (!isNonEmptyLocalizedText(definition.name)) {
    errors.push('Nom d’application manquant.');
  }

  if (definition.capabilities !== undefined) {
    if (!Array.isArray(definition.capabilities)) {
      errors.push('Le champ capabilities doit être un tableau.');
    } else {
      for (const cap of definition.capabilities) {
        if (typeof cap !== 'string' || !KNOWN_HARDWARE_CAPABILITIES.includes(cap)) {
          errors.push(`Capacité matérielle inconnue : ${String(cap)}.`);
        }
      }
      const capCheck = checkHardwareCapabilities(definition.capabilities, hardwareCapabilities);
      if (!capCheck.compatible) {
        errors.push(`Capacités matérielles manquantes sur l’appareil : ${capCheck.missing.join(', ')}.`);
      }
    }
  }

  if (definition.type === 'quiz') {
    const settings = definition.settings;
    if (!settings || typeof settings !== 'object') {
      errors.push('Paramètres de quiz (settings) manquants.');
    } else {
      if (typeof settings.topic !== 'string' || !settings.topic.trim()) {
        errors.push('Thème du quiz manquant.');
      }
      if (!Number.isInteger(settings.questionCount) || settings.questionCount < 1) {
        errors.push('Nombre de questions invalide.');
      }
      if (settings.feedback !== undefined && !['immediate', 'final'].includes(settings.feedback)) {
        errors.push('Mode de correction invalide (immediate ou final attendu).');
      }
      if (typeof settings.voiceEnabled !== 'boolean') {
        errors.push('voiceEnabled doit être un booléen.');
      }
      if (typeof settings.randomOrder !== 'boolean') {
        errors.push('randomOrder doit être un booléen.');
      }
    }

    if (!Array.isArray(definition.questions) || definition.questions.length === 0) {
      errors.push('Le quiz doit contenir au moins une question.');
    } else if (definition.questions.length > MAX_QUIZ_QUESTIONS) {
      errors.push(`Trop de questions (maximum ${MAX_QUIZ_QUESTIONS}).`);
    } else {
      if (settings && Number.isInteger(settings.questionCount) && settings.questionCount > definition.questions.length) {
        errors.push('questionCount dépasse le nombre de questions disponibles.');
      }
      definition.questions.forEach((q, idx) => {
        if (!q || typeof q !== 'object') {
          errors.push(`Question #${idx + 1} invalide.`);
          return;
        }
        if (!isNonEmptyLocalizedText(q.text)) {
          errors.push(`Texte manquant pour la question #${idx + 1}.`);
        }
        if (!Array.isArray(q.answers) || q.answers.length !== 3) {
          errors.push(`La question #${idx + 1} doit comporter exactement 3 réponses.`);
        } else {
          q.answers.forEach((ans, aIdx) => {
            if (!isNonEmptyLocalizedText(ans)) {
              errors.push(`Réponse ${aIdx + 1} vide pour la question #${idx + 1}.`);
            }
          });
        }
        if (!Number.isInteger(q.correctIndex) || q.correctIndex < 0 || q.correctIndex > 2) {
          errors.push(`correctIndex invalide pour la question #${idx + 1} (0..2 attendu).`);
        }
      });
    }
  }

  return {
    valid: errors.length === 0,
    errors,
    byteSize,
    crc32: computeCrc32Hex(serialized),
  };
}
