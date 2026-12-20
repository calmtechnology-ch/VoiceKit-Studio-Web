/**
 * Comparaison normalisée et indépendante de l'ordre des propriétés
 * entre la configuration du PC et celle du CoreS3 (v0.4.0).
 * - Aucune comparaison JSON naïve dépendante de l'ordre des clés
 * - Intitulés strictement en français (jamais de noms de propriétés JSON)
 * - Zéro secret, zéro diagnostic, zéro paramètre identique
 */

import {
  SUPPORTED_LANGUAGES,
  stripSecretsAndUnknownFields,
} from '../configuration.js';
import {
  RESPONSE_LENGTH_LABELS,
  STYLE_LABELS,
  TONE_LABELS,
  formatProviderName,
  formatVoiceDisplayName,
} from '../simple/capabilityResolver.js';
import { getSilenceFilteringMode } from '../simple/profileHelper.js';

const LANGUAGE_MAP = Object.fromEntries(SUPPORTED_LANGUAGES.map((l) => [l.code, l.label]));

const TOP_LEVEL_FIELDS = Object.freeze([
  'profileName',
  'assistantName',
  'role',
  'provider',
  'language',
  'voice',
  'style',
  'tone',
  'accent',
  'responseLength',
  'volume',
  'muted',
  'interaction',
  'systemPrompt',
]);

const MIC_FIELDS = Object.freeze([
  'speechThresholdFloorRms',
  'minSpeechDurationMs',
  'minCaptureDurationMs',
  'minConsecutiveSpeechMs',
  'maxRecordDurationMs',
  'silenceValidationMs',
]);

/**
 * Normalise une configuration en valeurs métier comparables, indépendamment
 * de l'ordre des propriétés d'origine.
 */
export function normalizeConfigForComparison(cfg) {
  const clean = stripSecretsAndUnknownFields(cfg);
  return {
    profileName: String(clean.profileName || '').trim(),
    assistantName: String(clean.assistantName || '').trim(),
    role: String(clean.role || '').trim(),
    provider: String(clean.provider || '').trim().toLowerCase(),
    language: String(clean.language || '').trim(),
    voice: String(clean.voice || '').trim(),
    style: String(clean.style || '').trim().toLowerCase(),
    tone: String(clean.tone || '').trim().toLowerCase(),
    accent: String(clean.accent || '').trim(),
    responseLength: String(clean.responseLength || '').trim().toLowerCase(),
    volume: Number(clean.volume),
    muted: Boolean(clean.muted),
    interaction: String(clean.interaction || 'ptt').trim().toLowerCase(),
    systemPrompt: String(clean.systemPrompt || '').replace(/\r\n/g, '\n').trim(),
    mic: {
      speechThresholdFloorRms: Number(clean.mic.speechThresholdFloorRms),
      minSpeechDurationMs: Number(clean.mic.minSpeechDurationMs),
      minCaptureDurationMs: Number(clean.mic.minCaptureDurationMs),
      minConsecutiveSpeechMs: Number(clean.mic.minConsecutiveSpeechMs),
      maxRecordDurationMs: Number(clean.mic.maxRecordDurationMs),
      silenceValidationMs: Number(clean.mic.silenceValidationMs),
    },
  };
}

/**
 * Comparaison métier normalisée, indépendante de l'ordre des propriétés JSON.
 */
export function areConfigsBusinessEqual(a, b) {
  if (!a || !b) return false;
  const na = normalizeConfigForComparison(a);
  const nb = normalizeConfigForComparison(b);

  for (const field of TOP_LEVEL_FIELDS) {
    if (na[field] !== nb[field]) return false;
  }
  for (const mf of MIC_FIELDS) {
    if (na.mic[mf] !== nb.mic[mf]) return false;
  }
  return true;
}

/**
 * Retourne l'ensemble des clés métier qui diffèrent entre deux configurations.
 */
export function getChangedFieldKeys(a, b) {
  const changed = new Set();
  if (!a || !b) return changed;
  const na = normalizeConfigForComparison(a);
  const nb = normalizeConfigForComparison(b);

  for (const field of TOP_LEVEL_FIELDS) {
    if (na[field] !== nb[field]) changed.add(field);
  }
  for (const mf of MIC_FIELDS) {
    if (na.mic[mf] !== nb.mic[mf]) changed.add(`mic.${mf}`);
  }
  return changed;
}

function formatSeconds(ms) {
  const sec = Math.round((Number(ms) / 1000) * 10) / 10;
  return sec === 1 ? '1 seconde' : `${String(sec).replace('.', ',')} secondes`;
}

function previewPrompt(text, maxChars = 130) {
  const clean = String(text || '').trim();
  if (!clean) return 'Aucune instruction';
  const lines = clean.split('\n').slice(0, 3).join('\n');
  if (lines.length <= maxChars && clean.split('\n').length <= 3) {
    return lines;
  }
  return `${lines.slice(0, maxChars).trimEnd()}…`;
}

function formatFieldDisplay(key, normCfg) {
  switch (key) {
    case 'profileName':
      return normCfg.profileName || 'Personnalisé';
    case 'assistantName':
      return normCfg.assistantName || 'Assistant';
    case 'role':
      return normCfg.role || '—';
    case 'provider':
      return formatProviderName(normCfg.provider);
    case 'language':
      return LANGUAGE_MAP[normCfg.language] || normCfg.language;
    case 'voice':
      return formatVoiceDisplayName(normCfg.voice);
    case 'style':
      return STYLE_LABELS[normCfg.style] || normCfg.style;
    case 'tone':
      return TONE_LABELS[normCfg.tone] || normCfg.tone;
    case 'accent':
      return normCfg.accent || 'Aucun';
    case 'responseLength':
      return RESPONSE_LENGTH_LABELS[normCfg.responseLength] || normCfg.responseLength;
    case 'volume':
      return `${normCfg.volume} %`;
    case 'muted':
      return normCfg.muted ? 'Coupé' : 'Activé';
    case 'systemPrompt':
      return previewPrompt(normCfg.systemPrompt);
    case 'mic.maxRecordDurationMs':
      return formatSeconds(normCfg.mic.maxRecordDurationMs);
    case 'mic.silenceFiltering':
      return getSilenceFilteringMode(normCfg.mic) === 'normal' ? 'Normal' : 'Personnalisé';
    default:
      return '—';
  }
}

const USER_VISIBLE_ROWS = Object.freeze([
  { key: 'profileName', label: 'Assistant' },
  { key: 'assistantName', label: 'Nom de l’assistant' },
  { key: 'role', label: 'Rôle' },
  { key: 'provider', label: 'Service IA' },
  { key: 'language', label: 'Langue' },
  { key: 'voice', label: 'Voix' },
  { key: 'tone', label: 'Ton' },
  { key: 'style', label: 'Style' },
  { key: 'accent', label: 'Accent' },
  { key: 'responseLength', label: 'Longueur des réponses' },
  { key: 'volume', label: 'Volume' },
  { key: 'muted', label: 'Son' },
  { key: 'systemPrompt', label: 'Instructions', isLongText: true },
  { key: 'mic.maxRecordDurationMs', label: 'Durée maximale de parole' },
]);

/**
 * Construit le tableau des différences lisibles entre les réglages du PC et ceux du CoreS3.
 * Ne contient jamais de paramètres identiques ni de données sensibles.
 */
export function diffConfigsForUser(pcConfig, deviceConfig) {
  const pc = normalizeConfigForComparison(pcConfig);
  const dev = normalizeConfigForComparison(deviceConfig);
  const diffs = [];

  for (const row of USER_VISIBLE_ROWS) {
    let pcRaw;
    let devRaw;
    if (row.key.startsWith('mic.')) {
      const mk = row.key.slice(4);
      pcRaw = pc.mic[mk];
      devRaw = dev.mic[mk];
    } else {
      pcRaw = pc[row.key];
      devRaw = dev[row.key];
    }

    if (pcRaw === devRaw) continue;

    // Éviter la redondance si profileName === assistantName des deux côtés
    if (
      row.key === 'assistantName' &&
      pc.assistantName === pc.profileName &&
      dev.assistantName === dev.profileName
    ) {
      continue;
    }

    diffs.push({
      key: row.key,
      label: row.label,
      pcValue: formatFieldDisplay(row.key, pc),
      deviceValue: formatFieldDisplay(row.key, dev),
      isLongText: Boolean(row.isLongText),
      pcFull: row.isLongText ? pc.systemPrompt : '',
      deviceFull: row.isLongText ? dev.systemPrompt : '',
    });
  }

  // Regrouper les autres réglages microphone avancés sous « Filtrage du silence »
  const otherMicChanged = MIC_FIELDS.filter((f) => f !== 'maxRecordDurationMs').some(
    (f) => pc.mic[f] !== dev.mic[f]
  );
  if (otherMicChanged) {
    const pcMode = formatFieldDisplay('mic.silenceFiltering', pc);
    const devMode = formatFieldDisplay('mic.silenceFiltering', dev);
    diffs.push({
      key: 'mic.silenceFiltering',
      label: 'Filtrage du silence',
      pcValue: pcMode === devMode ? `${pcMode} (ajusté)` : pcMode,
      deviceValue: devMode,
      isLongText: false,
      pcFull: '',
      deviceFull: '',
    });
  }

  return diffs;
}
