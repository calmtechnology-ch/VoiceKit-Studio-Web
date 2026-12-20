/**
 * Classification structurée des erreurs de services IA (Gemini / OpenAI)
 * et génération des libellés utilisateur sûrs FR/EN (v0.7.3.1).
 *
 * Principes :
 * - Priorité aux codes structurés fiables puis aux motifs précis insensibles à la casse,
 *   y compris sur messages tronqués (ex. trame WebSocket CLOSE 123 octets).
 * - Un code WS 1011 seul ne prouve jamais un problème de budget.
 * - Un HTTP 429 seul ne prouve jamais un épuisement mensuel/durable.
 * - Les erreurs sans rapport avec l'IA (Wi-Fi, USB, matériel, stockage, app) sont préservées.
 * - Aucun lien n'est extrait du message brut du fournisseur.
 * - Aucune clé API, jeton ou secret n'entre dans l'identifiant d'incident ni dans le texte affiché.
 */

import { sanitizeLogText } from '../diagnostics.js';
import { normalizeProvider } from '../configuration.js';

export const GEMINI_SPEND_URL = 'https://aistudio.google.com/spend';
export const OPENAI_BILLING_URL = 'https://platform.openai.com/settings/organization/billing/overview';

export const AI_ERROR_CATEGORIES = Object.freeze({
  SPENDING_CAP: 'spending_cap',
  QUOTA_EXHAUSTED: 'quota_exhausted',
  API_KEY_MISSING: 'api_key_missing',
  API_KEY_INVALID: 'api_key_invalid',
  API_KEY_REVOKED: 'api_key_revoked',
  ACCESS_DENIED: 'access_denied',
  INVALID_REQUEST: 'invalid_request',
  IDLE_STANDBY: 'idle_standby',
  TRANSIENT: 'transient',
  UNKNOWN: 'unknown',
});

export const BLOCKING_AI_CATEGORIES = new Set([
  AI_ERROR_CATEGORIES.SPENDING_CAP,
  AI_ERROR_CATEGORIES.QUOTA_EXHAUSTED,
  AI_ERROR_CATEGORIES.API_KEY_MISSING,
  AI_ERROR_CATEGORIES.API_KEY_INVALID,
  AI_ERROR_CATEGORIES.API_KEY_REVOKED,
  AI_ERROR_CATEGORIES.ACCESS_DENIED,
]);

const NON_AI_CODES = new Set([
  'WIFI_DISCONNECTED',
  'WIFI_CONNECT_FAILED',
  'WIFI_AUTH_FAILED',
  'WIFI_NOT_FOUND',
  'NO_INTERNET',
  'AUTH_REQUIRED',
  'EMPTY_TEXT',
  'BUSY',
  'NOT_INITIALIZED',
  'INVALID_STATE',
  'INVALID_JSON',
  'LINE_TOO_LONG',
  'UNSUPPORTED_VERSION',
  'INVALID_THEME',
  'UNSUPPORTED',
  'PORT_BUSY',
  'USER_CANCELLED',
  'STORAGE_ERROR',
  'NVS_ERROR',
  'APP_LOAD_FAILED',
  'APP_ERROR',
  'QUIZ_ERROR',
]);

const AI_ORIGIN_CODES = new Set([
  'VOICE_ERROR',
  'AI_ERROR',
  'PROVIDER_ERROR',
  'SESSION_ERROR',
  'RECONNECT_TIMEOUT',
  'PROFILE_APPLY_FAILED',
  'QUOTA_EXCEEDED',
  'SPENDING_CAP',
  'AUTH_REJECTED',
  'MISSING_API_KEY',
  'INVALID_API_KEY',
  'API_KEY_REVOKED',
  'ACCESS_DENIED',
  'MODEL_NOT_ALLOWED',
  'INVALID_REQUEST',
  'RATE_LIMITED',
  'SERVICE_UNAVAILABLE',
]);

const NON_AI_MESSAGE_PATTERNS = [
  /\bwi-?fi\b.*(?:d[eé]connect|hors ligne|introuvable|mot de passe|ssid|perte)/i,
  /\b(?:perte|coupure)\s+wi-?fi\b/i,
  /\b(?:microphone|micro|es7210|haut-parleur|speaker|aw88298)\b.*(?:occup|indisponible|erreur|[eé]chec|fail)/i,
  /\b(?:usb|port\s+s[eé]rie|nvs|flash|sd\s*card|trame\s+ndjson)\b/i,
  /\b(?:confirmation\s+usb|configuration\s+usb)\b/i,
];

function extractStructuredCode(rawCode, rawMessage) {
  const code = String(rawCode || '').trim().toUpperCase();
  const msg = String(rawMessage || '');

  const wsMatch = msg.match(/\bWS\s*CLOSE\s*(\d{3,4})\b/i);
  if (wsMatch) {
    return `WS ${wsMatch[1]}`;
  }

  const httpMatch = msg.match(/\b(?:HTTP|STATUS|CODE)\s*[:=]?\s*(\d{3})\b/i) || msg.match(/\b(401|403|404|429|500|502|503|504)\b/);
  if (httpMatch && (!code || code === 'VOICE_ERROR' || code === 'AI_ERROR' || code === 'PROVIDER_ERROR')) {
    return `HTTP ${httpMatch[1]}`;
  }

  return code || 'AI_ERROR';
}

export function extractRetryAfterSec(rawMessage, explicitRetryAfter = null) {
  if (explicitRetryAfter !== null && explicitRetryAfter !== undefined) {
    const n = Number(explicitRetryAfter);
    if (Number.isFinite(n) && n > 0) {
      return Math.min(300, Math.ceil(n));
    }
  }
  const msg = String(rawMessage || '');
  const m =
    msg.match(/retry[- ]after\s*[:=]?\s*(\d+(?:\.\d+)?)\s*(ms|s|sec|seconds?)?/i) ||
    msg.match(/try\s+again\s+in\s+(\d+(?:\.\d+)?)\s*(ms|s|sec|seconds?)/i) ||
    msg.match(/r[eé]essay\w*\s+dans\s+(\d+(?:\.\d+)?)\s*(ms|s|sec|secondes?)/i);
  if (!m) return null;
  const val = Number(m[1]);
  if (!Number.isFinite(val) || val <= 0) return null;
  const unit = String(m[2] || 's').toLowerCase();
  const sec = unit === 'ms' ? Math.ceil(val / 1000) : Math.ceil(val);
  return Math.min(300, Math.max(1, sec));
}

function inferProvider(eventData, activeProvider) {
  const explicit = normalizeProvider(eventData?.provider);
  if (explicit) return explicit;
  const msg = String(eventData?.message || '');
  if (/\b(?:aistudio\.google\.com|generativelanguage\.googleapis\.com|gemini)\b/i.test(msg)) {
    return 'gemini';
  }
  if (/\b(?:api\.openai\.com|platform\.openai\.com|openai)\b/i.test(msg)) {
    return 'openai';
  }
  const active = normalizeProvider(activeProvider);
  return active || 'unknown';
}

function buildUnknownSignature(structuredCode, sanitizedMessage) {
  let sig = String(sanitizedMessage || '')
    .toLowerCase()
    .replace(/https?:\/\/\S+/g, '')
    .replace(/\b[0-9a-f]{8,}\b/g, '')
    .replace(/\b\d{4}-\d{2}-\d{2}[t\s]\d{2}:\d{2}:\d{2}(?:\.\d+)?z?\b/g, '')
    .replace(/\b(?:req|request|trace|session|id)[_-]?[a-z0-9-]{4,}\b/gi, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 64);
  if (!sig) sig = 'generic';
  return `${String(structuredCode || 'unknown').toLowerCase()}:${sig}`;
}

/**
 * Détermine si un événement d'erreur relève d'un service IA.
 */
export function isAiErrorEvent(eventData = {}, { eventType = 'error' } = {}) {
  const code = String(eventData?.code || '').trim().toUpperCase();
  const msg = String(eventData?.message || '').trim();

  if (eventType === 'application_error') {
    return false;
  }
  if (code && NON_AI_CODES.has(code)) {
    return false;
  }
  if (NON_AI_MESSAGE_PATTERNS.some((re) => re.test(msg))) {
    return false;
  }
  if (code && AI_ORIGIN_CODES.has(code)) {
    return true;
  }
  if (/\bWS\s*CLOSE\s*\d{3,4}\b/i.test(msg)) {
    return true;
  }
  if (/\b(?:spending\s+cap|insufficient_quota|quota|api\s*key|aistudio\.google\.com|openai|gemini|realtime|live\s+session)\b/i.test(msg)) {
    return true;
  }
  return false;
}

/**
 * Construit les libellés utilisateur sûrs FR/EN pour une catégorie et un fournisseur.
 * Aucun message brut du fournisseur n'apparaît dans ces libellés.
 */
export function buildAiIncidentCopy(category, provider, { english = false, retryExhausted = false } = {}) {
  const isOpenAi = provider === 'openai';
  const isGemini = provider === 'gemini';
  const providerLabel = isOpenAi ? 'OpenAI' : isGemini ? 'Gemini' : english ? 'AI service' : 'Service IA';

  if (category === AI_ERROR_CATEGORIES.SPENDING_CAP) {
    if (isGemini) {
      return english
        ? {
            title: 'Gemini unavailable',
            message: 'Your project has reached its monthly spending cap.',
            primaryAction: { id: 'manage_budget', label: 'Manage budget', url: GEMINI_SPEND_URL },
            secondaryAction: { id: 'change_provider', label: 'Change AI service' },
            dismissLabel: 'Dismiss',
            serviceBadge: 'Monthly spending cap reached',
          }
        : {
            title: 'Gemini indisponible',
            message: 'Le plafond mensuel de dépenses de votre projet est atteint.',
            primaryAction: { id: 'manage_budget', label: 'Gérer mon budget', url: GEMINI_SPEND_URL },
            secondaryAction: { id: 'change_provider', label: 'Changer de service IA' },
            dismissLabel: 'Fermer',
            serviceBadge: 'Plafond mensuel atteint',
          };
    }
    return english
      ? {
          title: `${providerLabel} unavailable`,
          message: `Your ${providerLabel} account has reached its spending limit.`,
          primaryAction: isOpenAi
            ? { id: 'manage_billing_openai', label: 'Check account', url: OPENAI_BILLING_URL }
            : { id: 'open_diagnostics', label: 'Open diagnostics' },
          secondaryAction: { id: 'change_provider', label: 'Change AI service' },
          dismissLabel: 'Dismiss',
          serviceBadge: 'Spending limit reached',
        }
      : {
          title: `${providerLabel} indisponible`,
          message: `La limite de dépenses de votre compte ${providerLabel} est atteinte.`,
          primaryAction: isOpenAi
            ? { id: 'manage_billing_openai', label: 'Vérifier le compte', url: OPENAI_BILLING_URL }
            : { id: 'open_diagnostics', label: 'Voir le diagnostic' },
          secondaryAction: { id: 'change_provider', label: 'Changer de service IA' },
          dismissLabel: 'Fermer',
          serviceBadge: 'Limite de dépenses atteinte',
        };
  }

  if (category === AI_ERROR_CATEGORIES.QUOTA_EXHAUSTED) {
    return english
      ? {
          title: `${providerLabel} unavailable`,
          message: `Your ${providerLabel} account quota is exhausted. Check your account or switch AI service.`,
          primaryAction: isOpenAi
            ? { id: 'manage_billing_openai', label: 'Check account', url: OPENAI_BILLING_URL }
            : isGemini
              ? { id: 'manage_budget', label: 'Check account', url: GEMINI_SPEND_URL }
              : { id: 'open_ai_settings', label: 'AI settings' },
          secondaryAction: { id: 'change_provider', label: 'Change AI service' },
          dismissLabel: 'Dismiss',
          serviceBadge: 'Quota exhausted',
        }
      : {
          title: `${providerLabel} indisponible`,
          message: `Le quota de votre compte ${providerLabel} est épuisé. Vérifiez votre compte ou changez de service IA.`,
          primaryAction: isOpenAi
            ? { id: 'manage_billing_openai', label: 'Vérifier le compte', url: OPENAI_BILLING_URL }
            : isGemini
              ? { id: 'manage_budget', label: 'Vérifier le compte', url: GEMINI_SPEND_URL }
              : { id: 'open_ai_settings', label: 'Services IA' },
          secondaryAction: { id: 'change_provider', label: 'Changer de service IA' },
          dismissLabel: 'Fermer',
          serviceBadge: 'Quota épuisé',
        };
  }

  if (category === AI_ERROR_CATEGORIES.API_KEY_MISSING) {
    return english
      ? {
          title: `${providerLabel} key missing`,
          message: `No API key is configured for ${providerLabel}.`,
          primaryAction: { id: 'edit_api_key', label: `Add ${providerLabel} key`, provider },
          secondaryAction: { id: 'change_provider', label: 'Change AI service' },
          dismissLabel: 'Dismiss',
          serviceBadge: 'API key missing',
        }
      : {
          title: `Clé ${providerLabel} manquante`,
          message: `Aucune clé API n’est configurée pour ${providerLabel}.`,
          primaryAction: { id: 'edit_api_key', label: `Ajouter la clé ${providerLabel}`, provider },
          secondaryAction: { id: 'change_provider', label: 'Changer de service IA' },
          dismissLabel: 'Fermer',
          serviceBadge: 'Clé API manquante',
        };
  }

  if (category === AI_ERROR_CATEGORIES.API_KEY_REVOKED) {
    return english
      ? {
          title: `${providerLabel} key revoked`,
          message: `Your ${providerLabel} API key has been revoked. Enter a new key to continue.`,
          primaryAction: { id: 'edit_api_key', label: `Update ${providerLabel} key`, provider },
          secondaryAction: { id: 'change_provider', label: 'Change AI service' },
          dismissLabel: 'Dismiss',
          serviceBadge: 'API key revoked',
        }
      : {
          title: `Clé ${providerLabel} révoquée`,
          message: `Votre clé API ${providerLabel} a été révoquée. Saisissez une nouvelle clé pour continuer.`,
          primaryAction: { id: 'edit_api_key', label: `Modifier la clé ${providerLabel}`, provider },
          secondaryAction: { id: 'change_provider', label: 'Changer de service IA' },
          dismissLabel: 'Fermer',
          serviceBadge: 'Clé API révoquée',
        };
  }

  if (category === AI_ERROR_CATEGORIES.API_KEY_INVALID) {
    return english
      ? {
          title: `${providerLabel} key invalid`,
          message: `Your ${providerLabel} API key was rejected. Check or replace it in settings.`,
          primaryAction: { id: 'edit_api_key', label: `Edit ${providerLabel} key`, provider },
          secondaryAction: { id: 'change_provider', label: 'Change AI service' },
          dismissLabel: 'Dismiss',
          serviceBadge: 'API key invalid',
        }
      : {
          title: `Clé ${providerLabel} invalide`,
          message: `Votre clé API ${providerLabel} a été refusée. Vérifiez-la ou remplacez-la dans les réglages.`,
          primaryAction: { id: 'edit_api_key', label: `Modifier la clé ${providerLabel}`, provider },
          secondaryAction: { id: 'change_provider', label: 'Changer de service IA' },
          dismissLabel: 'Fermer',
          serviceBadge: 'Clé API invalide',
        };
  }

  if (category === AI_ERROR_CATEGORIES.ACCESS_DENIED) {
    return english
      ? {
          title: `${providerLabel} access denied`,
          message: `Your account does not have access to this ${providerLabel} service or model. Check your service settings.`,
          primaryAction: { id: 'open_ai_settings', label: 'Check settings' },
          secondaryAction: { id: 'change_provider', label: 'Change AI service' },
          dismissLabel: 'Dismiss',
          serviceBadge: 'Access or model not allowed',
        }
      : {
          title: `Accès ${providerLabel} refusé`,
          message: `Votre compte n’est pas autorisé à utiliser ce service ou ce modèle ${providerLabel}. Vérifiez vos réglages.`,
          primaryAction: { id: 'open_ai_settings', label: 'Vérifier les réglages' },
          secondaryAction: { id: 'change_provider', label: 'Changer de service IA' },
          dismissLabel: 'Fermer',
          serviceBadge: 'Accès ou modèle non autorisé',
        };
  }

  if (category === AI_ERROR_CATEGORIES.IDLE_STANDBY) {
    return english
      ? {
          title: `${providerLabel} standby`,
          message: 'The session closed after inactivity. Press Talk to resume.',
          primaryAction: null,
          secondaryAction: null,
          dismissLabel: 'Dismiss',
          serviceBadge: 'Standby',
        }
      : {
          title: `${providerLabel} en veille`,
          message: 'La session s’est mise en veille après inactivité. Appuyez sur Parler pour reprendre.',
          primaryAction: null,
          secondaryAction: null,
          dismissLabel: 'Fermer',
          serviceBadge: 'En veille',
        };
  }

  if (category === AI_ERROR_CATEGORIES.INVALID_REQUEST) {
    return english
      ? {
          title: `${providerLabel} unavailable`,
          message: `${providerLabel} couldn’t process this request.`,
          primaryAction: { id: 'open_diagnostics', label: 'Open diagnostics' },
          secondaryAction: { id: 'change_provider', label: 'Change AI service' },
          dismissLabel: 'Dismiss',
          serviceBadge: 'Request rejected',
        }
      : {
          title: `${providerLabel} indisponible`,
          message: `${providerLabel} n’a pas pu traiter cette demande.`,
          primaryAction: { id: 'open_diagnostics', label: 'Voir le diagnostic' },
          secondaryAction: { id: 'change_provider', label: 'Changer de service IA' },
          dismissLabel: 'Fermer',
          serviceBadge: 'Demande refusée',
        };
  }

  if (category === AI_ERROR_CATEGORIES.TRANSIENT) {
    return english
      ? {
          title: `${providerLabel} temporarily unavailable`,
          message: retryExhausted
            ? `Automatic retries paused after a temporary ${providerLabel} issue. You can retry manually.`
            : `Temporary limit or connection issue with ${providerLabel}. Retrying automatically.`,
          primaryAction: retryExhausted
            ? { id: 'retry_ai', label: 'Retry' }
            : { id: 'open_diagnostics', label: 'Open diagnostics' },
          secondaryAction: { id: 'change_provider', label: 'Change AI service' },
          dismissLabel: 'Dismiss',
          serviceBadge: retryExhausted ? 'Temporary issue (retry available)' : 'Temporary issue',
        }
      : {
          title: `${providerLabel} momentanément indisponible`,
          message: retryExhausted
            ? `Les reprises automatiques sont en pause après un incident temporaire ${providerLabel}. Vous pouvez réessayer.`
            : `Limite temporaire ou incident réseau avec ${providerLabel}. Reprise automatique en cours.`,
          primaryAction: retryExhausted
            ? { id: 'retry_ai', label: 'Réessayer' }
            : { id: 'open_diagnostics', label: 'Voir le diagnostic' },
          secondaryAction: { id: 'change_provider', label: 'Changer de service IA' },
          dismissLabel: 'Fermer',
          serviceBadge: retryExhausted ? 'Incident temporaire (reprise manuelle)' : 'Incident temporaire',
        };
  }

  // UNKNOWN (y compris WS CLOSE 1011 seul)
  return english
    ? {
        title: `${providerLabel} unavailable`,
        message: retryExhausted
          ? `The ${providerLabel} session could not be restored. Open diagnostics or retry manually.`
          : `An unexpected ${providerLabel} session error occurred. Open diagnostics for details.`,
        primaryAction: retryExhausted
          ? { id: 'retry_ai', label: 'Retry' }
          : { id: 'open_diagnostics', label: 'Open diagnostics' },
        secondaryAction: { id: 'change_provider', label: 'Change AI service' },
        dismissLabel: 'Dismiss',
        serviceBadge: 'Session error',
      }
    : {
        title: `${providerLabel} indisponible`,
        message: retryExhausted
          ? `La session ${providerLabel} n’a pas pu être rétablie. Consultez le diagnostic ou réessayez.`
          : `Une erreur inattendue est survenue avec la session ${providerLabel}. Consultez le diagnostic pour les détails.`,
        primaryAction: retryExhausted
          ? { id: 'retry_ai', label: 'Réessayer' }
          : { id: 'open_diagnostics', label: 'Voir le diagnostic' },
        secondaryAction: { id: 'change_provider', label: 'Changer de service IA' },
        dismissLabel: 'Fermer',
        serviceBadge: 'Erreur de session',
      };
}

/**
 * Classifie un événement d'erreur brut en incident IA normalisé (ou null si non IA).
 */
export function classifyAiError(
  eventData = {},
  {
    eventType = 'error',
    activeProvider = null,
    model = '',
    deviceId = 'local',
    english = false,
  } = {}
) {
  if (!isAiErrorEvent(eventData, { eventType })) {
    return null;
  }

  const rawCode = String(eventData?.code || '').trim().toUpperCase();
  const rawMessage = String(eventData?.message || '').trim();
  const normalizedMessage = rawMessage.replace(/\s+/g, ' ').trim();
  const sanitizedDetail = sanitizeLogText(rawMessage);
  const provider = inferProvider(eventData, activeProvider);
  const structuredCode = extractStructuredCode(rawCode, rawMessage);
  const retryAfterSec = extractRetryAfterSec(rawMessage, eventData?.retryAfterSec);

  let category = AI_ERROR_CATEGORIES.UNKNOWN;

  // 1. Codes structurés fiables d'abord
  if (rawCode === 'SPENDING_CAP') {
    category = AI_ERROR_CATEGORIES.SPENDING_CAP;
  } else if (rawCode === 'QUOTA_EXCEEDED') {
    category = AI_ERROR_CATEGORIES.QUOTA_EXCEEDED;
  } else if (rawCode === 'MISSING_API_KEY') {
    category = AI_ERROR_CATEGORIES.API_KEY_MISSING;
  } else if (rawCode === 'API_KEY_REVOKED') {
    category = AI_ERROR_CATEGORIES.API_KEY_REVOKED;
  } else if (rawCode === 'AUTH_REJECTED' || rawCode === 'INVALID_API_KEY') {
    category = AI_ERROR_CATEGORIES.API_KEY_INVALID;
  } else if (rawCode === 'ACCESS_DENIED' || rawCode === 'MODEL_NOT_ALLOWED') {
    category = AI_ERROR_CATEGORIES.ACCESS_DENIED;
  } else if (rawCode === 'INVALID_REQUEST') {
    category = AI_ERROR_CATEGORIES.INVALID_REQUEST;
  } else if (rawCode === 'RATE_LIMITED' || rawCode === 'SERVICE_UNAVAILABLE' || rawCode === 'RECONNECT_TIMEOUT') {
    category = AI_ERROR_CATEGORIES.TRANSIENT;
  } else {
    // 2. Motifs précis insensibles à la casse et aux espaces (résistants à la troncature)
    const isWs1008 = /\bWS\s*CLOSE\s*1008\b/i.test(normalizedMessage) || structuredCode === 'WS 1008';
    const isWs1007 = /\bWS\s*CLOSE\s*1007\b/i.test(normalizedMessage) || structuredCode === 'WS 1007';

    if (
      provider === 'gemini' &&
      isWs1008 &&
      /session\s+closed\s+due\s+to\s+client\s+inactivity/i.test(normalizedMessage)
    ) {
      category = AI_ERROR_CATEGORIES.IDLE_STANDBY;
    } else if (
      isWs1007 &&
      /request\s+contains\s+an\s+invalid\s+argument/i.test(normalizedMessage)
    ) {
      category = AI_ERROR_CATEGORIES.INVALID_REQUEST;
    } else if (
      /monthly\s+spending\s+cap/i.test(rawMessage) ||
      /spending\s+cap/i.test(rawMessage) ||
      /budget\s+(?:cap|limit)\s+(?:reached|exceeded)/i.test(rawMessage) ||
      /aistudio\.google\.com\/spend/i.test(rawMessage) ||
      /plafond\s+mensuel/i.test(rawMessage)
    ) {
      category = AI_ERROR_CATEGORIES.SPENDING_CAP;
    } else if (
      /insufficient_quota/i.test(rawMessage) ||
      /exceeded\s+your\s+current\s+quota/i.test(rawMessage) ||
      /(?:monthly|hard|billing)\s+(?:quota|limit)\s+(?:exceeded|reached|exhausted)/i.test(rawMessage) ||
      /quota\s+(?:exhausted|depleted|exceeded\s+for\s+billing|hard\s+limit)/i.test(rawMessage) ||
      /credit\s+balance\s+is\s+too\s+low/i.test(rawMessage) ||
      /billing\s+(?:not\s+active|disabled|required|hard\s+limit)/i.test(rawMessage) ||
      /quota\s+(?:durable\s+)?(?:[eé]puis[eé]|d[eé]pass[eé])/i.test(rawMessage)
    ) {
      category = AI_ERROR_CATEGORIES.QUOTA_EXHAUSTED;
    } else if (
      /missing\s+api\s+key/i.test(rawMessage) ||
      /cl[eé]\s+api\s+manquante/i.test(rawMessage) ||
      /api\s+key\s+(?:is\s+)?(?:missing|not\s+configured|required)/i.test(rawMessage)
    ) {
      category = AI_ERROR_CATEGORIES.API_KEY_MISSING;
    } else if (
      /api\s*key.*revoked/i.test(rawMessage) ||
      /key\s+has\s+been\s+revoked/i.test(rawMessage) ||
      /api_key_revoked/i.test(rawMessage) ||
      /cl[eé].*r[eé]voqu[eé]e/i.test(rawMessage)
    ) {
      category = AI_ERROR_CATEGORIES.API_KEY_REVOKED;
    } else if (
      /api_key_invalid/i.test(rawMessage) ||
      /invalid\s+api\s+key/i.test(rawMessage) ||
      /api\s+key\s+not\s+valid/i.test(rawMessage) ||
      /incorrect\s+api\s+key/i.test(rawMessage) ||
      /invalid_api_key/i.test(rawMessage) ||
      /cl[eé]\s+api\s+(?:invalide|refus[eé]e|incorrecte)/i.test(rawMessage) ||
      /\b401\b/.test(rawMessage) ||
      /\bunauthorized\b/i.test(rawMessage)
    ) {
      category = AI_ERROR_CATEGORIES.API_KEY_INVALID;
    } else if (
      /permission_denied/i.test(rawMessage) ||
      /permission\s+denied/i.test(rawMessage) ||
      /access\s+denied/i.test(rawMessage) ||
      /does\s+not\s+have\s+access/i.test(rawMessage) ||
      /model.*(?:not\s+found|not\s+supported|not\s+allowed|not\s+available|access\s+denied|unauthorized)/i.test(rawMessage) ||
      /unsupported\s+(?:location|region|country)/i.test(rawMessage) ||
      /region\s+not\s+supported/i.test(rawMessage) ||
      /\b403\b/.test(rawMessage) ||
      /\bforbidden\b/i.test(rawMessage)
    ) {
      category = AI_ERROR_CATEGORIES.ACCESS_DENIED;
    } else if (
      /\b429\b/.test(rawMessage) ||
      /rate\s*limit/i.test(rawMessage) ||
      /too\s+many\s+requests/i.test(rawMessage) ||
      /resource_exhausted/i.test(rawMessage) ||
      /\b(?:500|502|503|504)\b/.test(rawMessage) ||
      /service\s+unavailable/i.test(rawMessage) ||
      /temporarily\s+unavailable/i.test(rawMessage) ||
      /overloaded/i.test(rawMessage) ||
      /timed?\s*out|timeout|d[eé]lai\s+d[eé]pass[eé]/i.test(rawMessage) ||
      /connection\s+(?:reset|refused|closed|lost)|econnreset|enotfound|dns|tls\s+handshake|network\s+error|d[eé]connexion\s+r[eé]seau/i.test(rawMessage) ||
      /\bWS\s*CLOSE\s*(?:1006|1012|1013|1014)\b/i.test(rawMessage)
    ) {
      category = AI_ERROR_CATEGORIES.TRANSIENT;
    } else {
      // Y compris WS CLOSE 1011 seul sans motif budgétaire/quota/auth
      category = AI_ERROR_CATEGORIES.UNKNOWN;
    }
  }

  const blocking = BLOCKING_AI_CATEGORIES.has(category);
  const safeDeviceId = String(deviceId || 'local').trim() || 'local';
  const safeModel = String(model || '').trim().toLowerCase() || 'default';
  const unknownSig =
    category === AI_ERROR_CATEGORIES.UNKNOWN
      ? buildUnknownSignature(structuredCode, sanitizedDetail)
      : '';
  const incidentKey = unknownSig
    ? `${safeDeviceId}|${provider}|${safeModel}|${category}|${unknownSig}`
    : `${safeDeviceId}|${provider}|${safeModel}|${category}`;

  return {
    incidentKey,
    deviceId: safeDeviceId,
    provider,
    model: safeModel,
    category,
    code: structuredCode,
    rawCode: rawCode || 'VOICE_ERROR',
    blocking,
    retryAfterSec,
    sanitizedDetail,
    copy: buildAiIncidentCopy(category, provider, { english }),
  };
}
