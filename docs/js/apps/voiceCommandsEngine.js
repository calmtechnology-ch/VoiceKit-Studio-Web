/**
 * Moteur déterministe de commandes vocales locales (liste fermée d'actions autorisées).
 * Aucune exécution arbitraire de code : seules les 8 commandes CoreS3 listées ci-dessous
 * sont reconnues et autorisées, par correspondance exacte sur phrase complète normalisée.
 */

import { POLITENESS_AFFIXES, VOICE_COMMAND_PHRASES } from './voiceCommandGrammar.js';

export const ALLOWED_VOICE_COMMANDS = Object.freeze([
  {
    id: 'screen-red',
    command: 'set_screen_color',
    param: 'red',
    phrase: { fr: 'Affiche un écran rouge', en: 'Show a red screen' },
    result: { fr: 'Écran rouge affiché.', en: 'Red screen displayed.' },
  },
  {
    id: 'screen-blue',
    command: 'set_screen_color',
    param: 'blue',
    phrase: { fr: 'Affiche un écran bleu', en: 'Show a blue screen' },
    result: { fr: 'Écran bleu affiché.', en: 'Blue screen displayed.' },
  },
  {
    id: 'screen-green',
    command: 'set_screen_color',
    param: 'green',
    phrase: { fr: 'Affiche un écran vert', en: 'Show a green screen' },
    result: { fr: 'Écran vert affiché.', en: 'Green screen displayed.' },
  },
  {
    id: 'volume-up',
    command: 'adjust_volume',
    param: 'up',
    phrase: { fr: 'Augmente le volume', en: 'Increase the volume' },
    result: { fr: 'Volume augmenté.', en: 'Volume increased.' },
  },
  {
    id: 'volume-down',
    command: 'adjust_volume',
    param: 'down',
    phrase: { fr: 'Diminue le volume', en: 'Decrease the volume' },
    result: { fr: 'Volume diminué.', en: 'Volume decreased.' },
  },
  {
    id: 'shape-circle',
    command: 'draw_shape',
    param: 'circle',
    phrase: { fr: 'Affiche un cercle', en: 'Show a circle' },
    result: { fr: 'Cercle affiché.', en: 'Circle displayed.' },
  },
  {
    id: 'shape-square',
    command: 'draw_shape',
    param: 'square',
    phrase: { fr: 'Affiche un carré', en: 'Show a square' },
    result: { fr: 'Carré affiché.', en: 'Square displayed.' },
  },
  {
    id: 'clear-screen',
    command: 'clear_screen',
    param: '',
    phrase: { fr: 'Efface l’écran', en: 'Clear the screen' },
    result: { fr: 'Écran effacé.', en: 'Screen cleared.' },
  },
]);

const EXACT_PHRASE_MAP = new Map(
  VOICE_COMMAND_PHRASES.map((entry) => [
    entry.phrase,
    Object.freeze({ command: entry.command, param: entry.param }),
  ])
);

const NEGATION_TOKENS = new Set([
  'ne',
  'n',
  'pas',
  'jamais',
  'not',
  'don',
  'dont',
  'doesn',
  'doesnt',
  'never',
  'no',
]);

const CONCEPT_BITS = new Map([
  ['rouge', 1 << 0],
  ['red', 1 << 0],
  ['bleu', 1 << 1],
  ['blue', 1 << 1],
  ['vert', 1 << 2],
  ['green', 1 << 2],
  ['cercle', 1 << 3],
  ['rond', 1 << 3],
  ['circle', 1 << 3],
  ['carre', 1 << 4],
  ['square', 1 << 4],
  ['efface', 1 << 5],
  ['nettoie', 1 << 5],
  ['vide', 1 << 5],
  ['clear', 1 << 5],
  ['clean', 1 << 5],
  ['augmente', 1 << 6],
  ['monte', 1 << 6],
  ['increase', 1 << 6],
  ['raise', 1 << 6],
  ['up', 1 << 6],
  ['diminue', 1 << 7],
  ['baisse', 1 << 7],
  ['decrease', 1 << 7],
  ['lower', 1 << 7],
  ['down', 1 << 7],
]);

const LATIN_FOLD_MAP = new Map([
  ['à', 'a'], ['á', 'a'], ['â', 'a'], ['ã', 'a'], ['ä', 'a'], ['å', 'a'],
  ['ç', 'c'],
  ['è', 'e'], ['é', 'e'], ['ê', 'e'], ['ë', 'e'],
  ['ì', 'i'], ['í', 'i'], ['î', 'i'], ['ï', 'i'],
  ['ñ', 'n'],
  ['ò', 'o'], ['ó', 'o'], ['ô', 'o'], ['õ', 'o'], ['ö', 'o'],
  ['ù', 'u'], ['ú', 'u'], ['û', 'u'], ['ü', 'u'],
  ['ý', 'y'], ['ÿ', 'y'],
  ['œ', 'oe'],
]);

const SEPARATOR_CHARS = new Set([
  ' ', '\t', '\r', '\n', '\u00a0', '\u2000', '\u2001', '\u2002', '\u2003',
  '\u2004', '\u2005', '\u2006', '\u2007', '\u2008', '\u2009', '\u200a', '\u202f',
  "'", '`', '\u2018', '\u2019', '\u201a', '\u201b',
  '"', '\u201c', '\u201d', '\u201e', '\u201f', '\u00ab', '\u00bb',
  '.', ',', '!', '?', ';', ':', '(', ')', '[', ']', '-', '/', '_',
  '\u2010', '\u2011', '\u2012', '\u2013', '\u2014', '\u2015', '\u2026',
]);

/**
 * Normalise une copie de la transcription pour correspondance exacte sur phrase complète,
 * sans fusionner de mots distincts ni supprimer de caractères inconnus.
 */
export function normalizeTranscriptForCommand(input) {
  if (typeof input !== 'string') return '';
  const lowered = input.normalize('NFC').toLowerCase();
  let out = '';
  let lastWasSpace = true;

  for (const ch of lowered) {
    if (SEPARATOR_CHARS.has(ch)) {
      if (!lastWasSpace) {
        out += ' ';
        lastWasSpace = true;
      }
      continue;
    }
    const folded = LATIN_FOLD_MAP.get(ch);
    out += folded !== undefined ? folded : ch;
    lastWasSpace = false;
  }

  return out.trim();
}

function stripPolitenessAffixes(normalized) {
  let s = normalized;
  for (const affix of POLITENESS_AFFIXES) {
    const prefix = `${affix} `;
    if (s.startsWith(prefix)) {
      s = s.slice(prefix.length).trim();
      break;
    }
  }
  for (const affix of POLITENESS_AFFIXES) {
    const suffix = ` ${affix}`;
    if (s.endsWith(suffix)) {
      s = s.slice(0, -suffix.length).trim();
      break;
    }
  }
  return s;
}

function isCompoundRejection(normalized) {
  const tokens = normalized.split(' ').filter(Boolean);
  for (const tok of tokens) {
    if (NEGATION_TOKENS.has(tok)) return false;
  }
  let mask = 0;
  for (const tok of tokens) {
    const bit = CONCEPT_BITS.get(tok);
    if (bit) mask |= bit;
  }
  let count = 0;
  for (let m = mask; m !== 0; m &= m - 1) {
    count += 1;
  }
  return count >= 2;
}

export function isAllowedLocalCommand(command, param = '') {
  return ALLOWED_VOICE_COMMANDS.some(
    (entry) => entry.command === command && entry.param === String(param ?? '')
  );
}

/**
 * Fait correspondre une transcription vocale complète à la grammaire fermée.
 * Retourne { recognized, command, param, error }.
 */
export function matchVoiceCommandTranscript(transcript) {
  const normalized = normalizeTranscriptForCommand(transcript);
  if (!normalized) {
    return {
      recognized: false,
      command: '',
      param: '',
      error: 'EMPTY_TRANSCRIPT',
    };
  }

  const candidate = stripPolitenessAffixes(normalized);
  const hit = EXACT_PHRASE_MAP.get(candidate);
  if (hit && isAllowedLocalCommand(hit.command, hit.param)) {
    return {
      recognized: true,
      command: hit.command,
      param: hit.param,
      error: '',
    };
  }

  return {
    recognized: false,
    command: '',
    param: '',
    error: isCompoundRejection(candidate) ? 'COMPOUND_COMMAND' : 'UNKNOWN_COMMAND',
  };
}
