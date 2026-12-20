/**
 * Gestion du schéma de configuration v1, validation stricte, construction
 * des instructions finales et suivi des 3 états (draft / applied / saved).
 */

export const CONFIG_SCHEMA_VERSION = 1;
export const MAX_SYSTEM_PROMPT_LENGTH = 1500;

export const SUPPORTED_LANGUAGES = [
  { code: 'fr-FR', label: 'Français (France)' },
  { code: 'fr-CH', label: 'Français (Suisse)' },
  { code: 'en-US', label: 'Anglais (États-Unis)' },
  { code: 'en-GB', label: 'Anglais (Royaume-Uni)' },
  { code: 'de-DE', label: 'Allemand' },
  { code: 'it-IT', label: 'Italien' },
  { code: 'es-ES', label: 'Espagnol' },
];

export const DEFAULT_VOICE_CATALOG = {
  gemini: [
    { id: 'Aoede', gender: 'feminine', description: 'Voix féminine fluide et expressive', provider: 'gemini' },
    { id: 'Kore', gender: 'feminine', description: 'Voix féminine claire et chaleureuse', provider: 'gemini' },
    { id: 'Leda', gender: 'feminine', description: 'Voix féminine douce et posée', provider: 'gemini' },
    { id: 'Autonoe', gender: 'feminine', description: 'Voix féminine lumineuse et naturelle', provider: 'gemini' },
    { id: 'Puck', gender: 'masculine', description: 'Voix masculine vive et dynamique', provider: 'gemini' },
    { id: 'Charon', gender: 'masculine', description: 'Voix masculine grave et assurée', provider: 'gemini' },
    { id: 'Fenrir', gender: 'masculine', description: 'Voix masculine profonde et directe', provider: 'gemini' },
    { id: 'Orus', gender: 'masculine', description: 'Voix masculine calme et structurée', provider: 'gemini' },
    { id: 'Zephyr', gender: 'neutral', description: 'Voix neutre légère et équilibrée', provider: 'gemini' },
    { id: 'Umbriel', gender: 'neutral', description: 'Voix neutre posée et sobre', provider: 'gemini' },
  ],
  openai: [
    { id: 'alloy', gender: 'neutral', description: 'Voix neutre polyvalente et équilibrée', provider: 'openai' },
    { id: 'ash', gender: 'masculine', description: 'Voix masculine chaleureuse et claire', provider: 'openai' },
    { id: 'ballad', gender: 'neutral', description: 'Voix neutre mélodieuse et expressive', provider: 'openai' },
    { id: 'coral', gender: 'feminine', description: 'Voix féminine naturelle et engageante', provider: 'openai' },
    { id: 'echo', gender: 'masculine', description: 'Voix masculine douce et calme', provider: 'openai' },
    { id: 'sage', gender: 'feminine', description: 'Voix féminine posée et pédagogique', provider: 'openai' },
    { id: 'shimmer', gender: 'feminine', description: 'Voix féminine claire et lumineuse', provider: 'openai' },
    { id: 'verse', gender: 'masculine', description: 'Voix masculine dynamique et expressive', provider: 'openai' },
    { id: 'marin', gender: 'feminine', description: 'Voix féminine naturelle et moderne', provider: 'openai' },
    { id: 'cedar', gender: 'masculine', description: 'Voix masculine stable et chaleureuse', provider: 'openai' },
  ],
};

export const RECOMMENDED_MIC_CONFIG = Object.freeze({
  speechThresholdFloorRms: 380,
  minSpeechDurationMs: 250,
  minCaptureDurationMs: 350,
  minConsecutiveSpeechMs: 120,
  maxRecordDurationMs: 15000,
  silenceValidationMs: 1200,
});

const FORBIDDEN_SECRET_KEYS = [
  'apiKey',
  'geminiApiKey',
  'openAiApiKey',
  'openaiApiKey',
  'wifiPassword',
  'password',
  'secret',
  'token',
];

export function cloneConfig(cfg) {
  return JSON.parse(JSON.stringify(cfg));
}

export function createDefaultConfig() {
  return {
    schemaVersion: CONFIG_SCHEMA_VERSION,
    profileName: 'Oscar',
    assistantName: 'Oscar',
    role: 'Assistant personnel francophone',
    provider: 'gemini',
    language: 'fr-CH',
    voice: 'Kore',
    style: 'natural',
    tone: 'warm',
    accent: '',
    responseLength: 'short',
    volume: 65,
    muted: false,
    interaction: 'ptt',
    systemPrompt:
      "Tu t'appelles Oscar.\nTu es un assistant personnel francophone.\nTu réponds avec bienveillance et simplicité.\nTu utilises des phrases courtes.\nTu limites tes réponses à trois phrases.\nTu demandes une précision si la question est ambiguë.",
    mic: { ...RECOMMENDED_MIC_CONFIG },
  };
}

export const CANONICAL_PROVIDERS = Object.freeze(['gemini', 'openai']);
export const CANONICAL_STYLES = Object.freeze(['natural', 'professional', 'expressive', 'narrative']);
export const CANONICAL_TONES = Object.freeze(['neutral', 'calm', 'warm', 'cheerful', 'serious']);

/**
 * Normalise un nom de fournisseur vers la représentation canonique unique ('gemini' | 'openai').
 * Retourne null pour tout fournisseur inconnu ou vide (refus explicite).
 */
export function normalizeProvider(raw) {
  if (typeof raw !== 'string') return null;
  const s = raw.trim().toLowerCase();
  if (s === 'gemini') return 'gemini';
  if (s === 'openai') return 'openai';
  return null;
}

export function normalizeLanguage(raw) {
  if (typeof raw !== 'string') return null;
  const cleaned = raw.trim().replace(/_/g, '-');
  const match = SUPPORTED_LANGUAGES.find((l) => l.code.toLowerCase() === cleaned.toLowerCase());
  return match ? match.code : null;
}

export function normalizeStyle(raw) {
  if (typeof raw !== 'string') return null;
  const s = raw.trim().toLowerCase();
  return CANONICAL_STYLES.includes(s) ? s : null;
}

export function normalizeTone(raw) {
  if (typeof raw !== 'string') return null;
  let s = raw.trim().toLowerCase();
  if (s === 'friendly') s = 'warm';
  return CANONICAL_TONES.includes(s) ? s : null;
}

export function getDefaultVoiceForProvider(provider) {
  const canonical = normalizeProvider(provider);
  if (canonical === 'openai') return 'alloy';
  if (canonical === 'gemini') return 'Kore';
  return '';
}

export function isVoiceCompatible(provider, voice, catalog = DEFAULT_VOICE_CATALOG) {
  const canonical = normalizeProvider(provider);
  if (!canonical) return false;
  const list = catalog[canonical];
  if (!Array.isArray(list)) return false;
  return list.some((v) => v.id === voice);
}

export function hasSecretFields(obj) {
  if (!obj || typeof obj !== 'object') return false;
  for (const key of Object.keys(obj)) {
    const lower = key.toLowerCase();
    if (
      FORBIDDEN_SECRET_KEYS.some((k) => k.toLowerCase() === lower) ||
      lower.includes('apikey') ||
      lower.includes('password') ||
      lower.includes('secret')
    ) {
      return true;
    }
    if (obj[key] && typeof obj[key] === 'object' && hasSecretFields(obj[key])) {
      return true;
    }
  }
  return false;
}

export function stripSecretsAndUnknownFields(raw) {
  const base = createDefaultConfig();
  if (!raw || typeof raw !== 'object') return base;

  const hasExplicitProvider = raw.provider !== undefined && raw.provider !== null;
  const normalizedProvider = hasExplicitProvider ? normalizeProvider(raw.provider) : base.provider;
  // Refus explicite d'un fournisseur inconnu : on conserve la valeur invalide pour que validateConfig() la rejette
  const provider =
    normalizedProvider !== null
      ? normalizedProvider
      : typeof raw.provider === 'string'
      ? raw.provider.trim().toLowerCase()
      : String(raw.provider);

  const voice =
    normalizedProvider && typeof raw.voice === 'string' && isVoiceCompatible(normalizedProvider, raw.voice)
      ? raw.voice
      : typeof raw.voice === 'string' && raw.voice.trim()
      ? raw.voice.trim().slice(0, 64)
      : normalizedProvider
      ? getDefaultVoiceForProvider(normalizedProvider)
      : '';

  const normalizedLang = typeof raw.language === 'string' ? normalizeLanguage(raw.language) : null;
  const language = normalizedLang || (typeof raw.language === 'string' ? raw.language.trim() : base.language);

  const normalizedStyle = typeof raw.style === 'string' ? normalizeStyle(raw.style) : null;
  const style = normalizedStyle || (typeof raw.style === 'string' ? raw.style.trim().toLowerCase() : base.style);

  const normalizedTone = typeof raw.tone === 'string' ? normalizeTone(raw.tone) : null;
  const tone = normalizedTone || (typeof raw.tone === 'string' ? raw.tone.trim().toLowerCase() : base.tone);

  const micRaw = raw.mic && typeof raw.mic === 'object' ? raw.mic : {};

  return {
    schemaVersion: CONFIG_SCHEMA_VERSION,
    profileName: typeof raw.profileName === 'string' ? raw.profileName.trim().slice(0, 64) : base.profileName,
    assistantName: typeof raw.assistantName === 'string' ? raw.assistantName.trim().slice(0, 64) : base.assistantName,
    role: typeof raw.role === 'string' ? raw.role.trim().slice(0, 128) : base.role,
    provider,
    language,
    voice,
    style,
    tone,
    accent: typeof raw.accent === 'string' ? raw.accent.trim().slice(0, 64) : '',
    responseLength: typeof raw.responseLength === 'string' ? raw.responseLength.trim().toLowerCase() : base.responseLength,
    volume: Number.isFinite(Number(raw.volume)) ? Math.round(Number(raw.volume)) : base.volume,
    muted: Boolean(raw.muted),
    interaction: typeof raw.interaction === 'string' ? raw.interaction.trim().toLowerCase() : 'ptt',
    systemPrompt: typeof raw.systemPrompt === 'string' ? raw.systemPrompt.trim() : base.systemPrompt,
    mic: {
      speechThresholdFloorRms: Number.isFinite(Number(micRaw.speechThresholdFloorRms))
        ? Math.round(Number(micRaw.speechThresholdFloorRms))
        : base.mic.speechThresholdFloorRms,
      minSpeechDurationMs: Number.isFinite(Number(micRaw.minSpeechDurationMs))
        ? Math.round(Number(micRaw.minSpeechDurationMs))
        : base.mic.minSpeechDurationMs,
      minCaptureDurationMs: Number.isFinite(Number(micRaw.minCaptureDurationMs))
        ? Math.round(Number(micRaw.minCaptureDurationMs))
        : base.mic.minCaptureDurationMs,
      minConsecutiveSpeechMs: Number.isFinite(Number(micRaw.minConsecutiveSpeechMs))
        ? Math.round(Number(micRaw.minConsecutiveSpeechMs))
        : base.mic.minConsecutiveSpeechMs,
      maxRecordDurationMs: Number.isFinite(Number(micRaw.maxRecordDurationMs))
        ? Math.round(Number(micRaw.maxRecordDurationMs))
        : base.mic.maxRecordDurationMs,
      silenceValidationMs: Number.isFinite(Number(micRaw.silenceValidationMs))
        ? Math.round(Number(micRaw.silenceValidationMs))
        : base.mic.silenceValidationMs,
    },
  };
}

export function validateConfig(cfg, catalog = DEFAULT_VOICE_CATALOG) {
  const errors = [];
  if (!cfg || typeof cfg !== 'object') {
    return { valid: false, errors: ['Configuration invalide.'] };
  }
  if (hasSecretFields(cfg)) {
    errors.push('La configuration ne doit contenir aucun secret ou clé API.');
  }
  if (cfg.schemaVersion !== CONFIG_SCHEMA_VERSION) {
    errors.push(`Version de schéma non supportée (${cfg.schemaVersion}).`);
  }
  if (typeof cfg.profileName !== 'string' || !cfg.profileName.trim() || cfg.profileName.length > 64) {
    errors.push('Nom de profil invalide (1 à 64 caractères).');
  }
  if (typeof cfg.assistantName !== 'string' || !cfg.assistantName.trim() || cfg.assistantName.length > 64) {
    errors.push("Nom d'assistant invalide (1 à 64 caractères).");
  }
  const canonicalProvider = normalizeProvider(cfg.provider);
  if (!canonicalProvider) {
    errors.push('Fournisseur invalide (gemini ou openai attendu).');
  }
  if (!normalizeLanguage(cfg.language)) {
    errors.push(`Langue non supportée (${cfg.language}).`);
  }
  if (!canonicalProvider || !isVoiceCompatible(canonicalProvider, cfg.voice, catalog)) {
    errors.push(`Voix « ${cfg.voice} » incompatible avec ${cfg.provider}.`);
  }
  if (!normalizeStyle(cfg.style)) {
    errors.push('Style vocal invalide.');
  }
  if (!normalizeTone(cfg.tone)) {
    errors.push('Ton vocal invalide.');
  }
  if (!['short', 'medium', 'detailed'].includes(cfg.responseLength)) {
    errors.push('Longueur de réponse invalide.');
  }
  if (cfg.interaction !== 'ptt') {
    errors.push('Seul le mode Push-to-Talk (ptt) est supporté dans la v0.1.0.');
  }
  if (!Number.isInteger(cfg.volume) || cfg.volume < 0 || cfg.volume > 100) {
    errors.push('Volume hors limites (0 à 100 %).');
  }
  if (typeof cfg.systemPrompt !== 'string' || cfg.systemPrompt.length > MAX_SYSTEM_PROMPT_LENGTH) {
    errors.push(`Instructions système trop longues (max ${MAX_SYSTEM_PROMPT_LENGTH} caractères).`);
  }

  const mic = cfg.mic || {};
  const checkRange = (val, min, max, label) => {
    if (!Number.isInteger(val) || val < min || val > max) {
      errors.push(`${label} hors limites (${min}..${max}).`);
    }
  };
  checkRange(mic.speechThresholdFloorRms, 100, 2500, 'Seuil RMS');
  checkRange(mic.minSpeechDurationMs, 100, 2000, 'Durée minimale de parole');
  checkRange(mic.minCaptureDurationMs, 150, 2000, 'Durée minimale de capture');
  checkRange(mic.minConsecutiveSpeechMs, 60, 1000, 'Segment continu de parole');
  checkRange(mic.maxRecordDurationMs, 3000, 30000, "Durée maximale d'enregistrement");
  checkRange(mic.silenceValidationMs, 400, 4000, 'Durée de silence');

  return { valid: errors.length === 0, errors };
}

export function configsEqual(a, b) {
  if (!a || !b) return false;
  const na = stripSecretsAndUnknownFields(a);
  const nb = stripSecretsAndUnknownFields(b);
  const topKeys = [
    'profileName', 'assistantName', 'role', 'provider', 'language', 'voice',
    'style', 'tone', 'accent', 'responseLength', 'volume', 'muted', 'interaction', 'systemPrompt',
  ];
  for (const k of topKeys) {
    const va = k === 'systemPrompt' ? String(na[k] || '').replace(/\r\n/g, '\n') : na[k];
    const vb = k === 'systemPrompt' ? String(nb[k] || '').replace(/\r\n/g, '\n') : nb[k];
    if (va !== vb) return false;
  }
  const micKeys = [
    'speechThresholdFloorRms', 'minSpeechDurationMs', 'minCaptureDurationMs',
    'minConsecutiveSpeechMs', 'maxRecordDurationMs', 'silenceValidationMs',
  ];
  for (const mk of micKeys) {
    if (na.mic[mk] !== nb.mic[mk]) return false;
  }
  return true;
}

export const VOICE_CONFIG_FIELDS = Object.freeze([
  'provider',
  'voice',
  'language',
  'style',
  'tone',
  'accent',
]);

/**
 * Extrait uniquement les champs vocaux modifiés entre draftConfig et appliedConfig,
 * sans jamais embarquer les modifications effectuées dans les autres rubriques.
 */
export function extractVoicePatch(draftConfig, appliedConfig) {
  if (!draftConfig || typeof draftConfig !== 'object') return {};
  const patch = {};
  for (const field of VOICE_CONFIG_FIELDS) {
    const draftVal = draftConfig[field] ?? '';
    const appliedVal = appliedConfig ? appliedConfig[field] ?? '' : undefined;
    if (!appliedConfig || draftVal !== appliedVal) {
      patch[field] = draftVal;
    }
  }
  return patch;
}

export const CONFIG_STATUS_META = Object.freeze({
  offline: {
    label: 'Hors connexion',
    badgeClass: 'badge-neutral',
    color: 'gray',
  },
  ready: {
    label: 'Prêt',
    badgeClass: 'badge-success',
    color: 'green',
  },
  updating: {
    label: 'Mise à jour en cours…',
    badgeClass: 'badge-primary',
    color: 'blue',
  },
  reconnecting: {
    label: 'Reconnexion en cours…',
    badgeClass: 'badge-primary',
    color: 'blue',
  },
  active_changes: {
    label: 'Modifications actives',
    badgeClass: 'badge-primary',
    color: 'blue',
  },
  unsaved: {
    label: 'Modifications non enregistrées',
    badgeClass: 'badge-warning',
    color: 'orange',
  },
  pending_changes: {
    label: 'Modifications non enregistrées',
    badgeClass: 'badge-warning',
    color: 'orange',
  },
  trial_active: {
    label: 'Modifications actives',
    badgeClass: 'badge-primary',
    color: 'blue',
  },
  saved: {
    label: 'Enregistré',
    badgeClass: 'badge-success',
    color: 'green',
  },
  sync_error: {
    label: 'Synchronisation impossible',
    badgeClass: 'badge-danger',
    color: 'red',
  },
  sync_needed: {
    label: 'Synchronisation impossible',
    badgeClass: 'badge-danger',
    color: 'red',
  },
  reboot_required: {
    label: 'Redémarrage nécessaire',
    badgeClass: 'badge-warning',
    color: 'orange',
  },
});

/**
 * Indique si un patch de configuration nécessite une reconnexion de session IA.
 */
export function doesPatchRequireReconnect(patch, currentConfig = null) {
  if (!patch || typeof patch !== 'object') return false;
  for (const field of VOICE_CONFIG_FIELDS) {
    if (patch[field] !== undefined) {
      if (!currentConfig || patch[field] !== currentConfig[field]) {
        return true;
      }
    }
  }
  return false;
}

/**
 * Calcule un patch minimal cohérent entre draftConfig et appliedConfig.
 * Si le fournisseur change, regroupe fournisseur, voix et paramètres vocaux compatibles
 * en une seule opération atomique.
 */
export function computeConfigPatch(draftConfig, appliedConfig) {
  if (!draftConfig || typeof draftConfig !== 'object') return {};
  const cleanDraft = stripSecretsAndUnknownFields(draftConfig);
  if (!appliedConfig) return cleanDraft;

  const cleanApplied = stripSecretsAndUnknownFields(appliedConfig);
  const patch = {};

  for (const key of Object.keys(cleanDraft)) {
    if (key === 'schemaVersion') continue;
    if (key === 'mic') {
      const micDiff = {};
      for (const mk of Object.keys(cleanDraft.mic)) {
        if (cleanDraft.mic[mk] !== cleanApplied.mic?.[mk]) {
          micDiff[mk] = cleanDraft.mic[mk];
        }
      }
      if (Object.keys(micDiff).length > 0) {
        patch.mic = { ...cleanDraft.mic };
      }
    } else if (cleanDraft[key] !== cleanApplied[key]) {
      patch[key] = cleanDraft[key];
    }
  }

  // Si le fournisseur change, toujours embarquer voix + paramètres vocaux dans la même trame
  if (patch.provider !== undefined) {
    for (const vf of VOICE_CONFIG_FIELDS) {
      patch[vf] = cleanDraft[vf];
    }
  }

  return patch;
}

/**
 * Calcule l'état unique de synchronisation affiché dans l'interface :
 * - 'offline'         : Hors connexion
 * - 'sync_error'      : Synchronisation impossible
 * - 'reconnecting'    : Reconnexion en cours…
 * - 'updating'        : Mise à jour en cours…
 * - 'reboot_required' : Redémarrage nécessaire
 * - 'unsaved'         : Modifications non enregistrées
 * - 'active_changes'  : Modifications actives (en RAM, aucune sauvegarde NVS existante)
 * - 'saved'           : Enregistré
 */
export function computeSyncStatus({
  connected,
  draftConfig,
  appliedConfig,
  savedConfig,
  syncUncertain = false,
  syncPhase = 'idle',
  promptRequiresReboot = false,
}) {
  if (!connected) {
    return 'offline';
  }
  if (syncPhase === 'reconnecting') {
    return 'reconnecting';
  }
  if (syncPhase === 'sending' || syncPhase === 'debouncing' || syncPhase === 'recovering') {
    return 'updating';
  }
  if (syncPhase === 'error' || syncUncertain || !appliedConfig) {
    return 'sync_error';
  }
  if (!configsEqual(draftConfig, appliedConfig)) {
    return 'unsaved';
  }
  if (savedConfig && configsEqual(appliedConfig, savedConfig)) {
    return promptRequiresReboot ? 'reboot_required' : 'saved';
  }
  if (savedConfig) {
    return 'unsaved';
  }
  return promptRequiresReboot ? 'reboot_required' : 'active_changes';
}

/**
 * Détermine l'activation des boutons globaux (Enregistrer, Restaurer)
 * ainsi que la raison de désactivation de Restaurer.
 */
export function computeConfigActionStates({
  connected,
  draftConfig,
  appliedConfig,
  savedConfig,
  syncUncertain = false,
  syncPhase = 'idle',
}) {
  if (!connected) {
    return {
      canSave: false,
      canRestore: false,
      hasUnsavedChanges: false,
      restoreReason: 'Connecte le CoreS3 en USB pour restaurer les réglages enregistrés.',
    };
  }
  const hasSaved = Boolean(savedConfig);
  const draftDiffersFromSaved = !hasSaved || !configsEqual(draftConfig, savedConfig);
  const appliedDiffersFromSaved = !hasSaved || !appliedConfig || !configsEqual(appliedConfig, savedConfig);
  const isError = syncUncertain || syncPhase === 'error';

  const canSave = Boolean(isError || draftDiffersFromSaved || appliedDiffersFromSaved);
  const canRestore = Boolean(hasSaved && (isError || draftDiffersFromSaved || appliedDiffersFromSaved));

  let restoreReason = 'Recharge les derniers réglages enregistrés sur le CoreS3.';
  if (!hasSaved) {
    restoreReason = 'Aucune configuration enregistrée n’existe encore sur le CoreS3.';
  } else if (!canRestore) {
    restoreReason = 'Les réglages actifs correspondent déjà à la dernière sauvegarde.';
  }

  return {
    canSave,
    canRestore,
    hasUnsavedChanges: Boolean(hasSaved && (draftDiffersFromSaved || appliedDiffersFromSaved)),
    restoreReason,
  };
}

/**
 * Règle unique du bouton contextuel principal du CoreS3 (identique sur l'appareil et le navigateur).
 */
export function getContextualButtonSpec({ connected, deviceStatus, voicePreviewPhase = 'idle' }) {
  if (!connected || !deviceStatus) {
    return { label: 'INDISPONIBLE', tone: 'disabled', enabled: false, action: null };
  }

  // Pendant une lecture vocale ou sa préparation asynchrone, STOP / ANNULER reste immédiatement accessible
  if (voicePreviewPhase === 'speaking' || deviceStatus.state === 'SPEAKING' || deviceStatus.audioPlaying) {
    return { label: 'STOP', tone: 'red', enabled: true, action: 'stop' };
  }
  if (voicePreviewPhase === 'preparing' || deviceStatus.state === 'PROCESSING' || deviceStatus.wakePending) {
    return { label: 'ANNULER', tone: 'orange', enabled: true, action: 'stop' };
  }

  switch (deviceStatus.state) {
    case 'READY':
      return { label: 'PARLER', tone: 'green', enabled: true, action: 'start_capture' };
    case 'LISTENING':
      return { label: 'TERMINER', tone: 'blue', enabled: true, action: 'finish_capture' };
    case 'BOOTING':
    case 'WIFI_CONNECTING':
    case 'AI_CONNECTING':
      return { label: 'CONNEXION...', tone: 'disabled', enabled: false, action: null };
    case 'ERROR':
      if (deviceStatus.canRecoverError) {
        return { label: 'RÉESSAYER', tone: 'orange', enabled: true, action: 'stop' };
      }
      return { label: 'INDISPONIBLE', tone: 'disabled', enabled: false, action: null };
    case 'OFFLINE':
    default:
      return { label: 'INDISPONIBLE', tone: 'disabled', enabled: false, action: null };
  }
}

export function buildEffectivePromptPreview(cfg) {
  let base = (cfg.systemPrompt || '').trim();
  if (!base) {
    base = `Tu t'appelles ${cfg.assistantName || 'Assistant'}.`;
    if (cfg.role) base += ` Ton rôle : ${cfg.role}.`;
  }
  if (cfg.responseLength === 'short') {
    base += ' Garde tes réponses brèves (1 à 3 phrases).';
  } else if (cfg.responseLength === 'medium') {
    base += ' Réponds de façon claire et structurée en un court paragraphe.';
  } else if (cfg.responseLength === 'detailed') {
    base += ' Donne des explications détaillées et pédagogiques.';
  }

  const directives = [
    `Langue : ${cfg.language}`,
    `Style : ${cfg.style}`,
    `Ton : ${cfg.tone}`,
    cfg.accent ? `Accent : ${cfg.accent}` : null,
  ]
    .filter(Boolean)
    .join(' | ');

  return `${base}\n\n[Directives vocales VoiceKit] ${directives}`;
}
