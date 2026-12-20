/**
 * Définition déclarative des 7 onglets de VoiceKit Studio v0.3.0.
 * Chaque paramètre est directement relié aux champs réels de StudioConfig et aux
 * capacités exposées par le firmware.
 */

import {
  STYLE_LABELS,
  TONE_LABELS,
  RESPONSE_LENGTH_LABELS,
  formatLanguageSentence,
  formatProviderName,
  formatResponseLengthLabel,
  formatToneLabel,
  formatVoiceDisplayName,
} from './capabilityResolver.js';
import {
  buildProfileMenuOptions,
  getActiveProfileStatus,
  getSilenceFilteringMode,
} from './profileHelper.js';

export const SIMPLE_TABS = Object.freeze([
  { id: 'conversation', label: 'Conversation' },
  { id: 'personality', label: 'Personnalité' },
  { id: 'listening', label: 'Écoute' },
  { id: 'audio', label: 'Audio' },
  { id: 'actions', label: 'Actions' },
  { id: 'connection', label: 'Connexion' },
  { id: 'advanced', label: 'Avancé' },
]);

function truncateForSentence(text, maxLen = 92) {
  const clean = String(text || '').replace(/\s+/g, ' ').trim();
  if (!clean) return 'aucune phrase définie';
  if (clean.length <= maxLen) return clean;
  return `${clean.slice(0, maxLen - 1).trimEnd()}…`;
}

function formatSecondsFromMs(ms) {
  const sec = Number(ms) / 1000;
  if (!Number.isFinite(sec)) return '—';
  const rounded = Math.round(sec * 10) / 10;
  return rounded === 1 ? '1 seconde' : `${String(rounded).replace('.', ',')} secondes`;
}

export const STYLE_OPTIONS = Object.entries(STYLE_LABELS).map(([value, label]) => ({
  value,
  label,
  description: 'Influence la manière dont ton assistant s’exprime.',
  available: true,
}));

export const TONE_OPTIONS = Object.entries(TONE_LABELS).map(([value, label]) => ({
  value,
  label,
  description: 'Choisis l’attitude générale des réponses.',
  available: true,
}));

export const LENGTH_OPTIONS = [
  { value: 'short', label: RESPONSE_LENGTH_LABELS.short, description: '1 à 3 phrases brèves.', available: true },
  { value: 'medium', label: RESPONSE_LENGTH_LABELS.medium, description: 'Un court paragraphe clair.', available: true },
  { value: 'detailed', label: RESPONSE_LENGTH_LABELS.detailed, description: 'Des explications plus complètes.', available: true },
];

const SILENCE_FILTER_OPTIONS = [
  {
    value: 'normal',
    label: 'Normal (recommandé)',
    description: 'Réglage recommandé pour filtrer les enregistrements vides.',
    available: true,
  },
  {
    value: 'custom',
    label: 'Personnalisé',
    description: 'Ouvre les réglages détaillés ci-dessous pour ajuster finement.',
    available: true,
  },
];

function getServicesSentence(ds) {
  if (!ds) return 'Vérification des services IA en cours.';
  const g = Boolean(ds.geminiKeyAvailable);
  const o = Boolean(ds.openaiKeyAvailable);
  if (g && o) return 'Les services Gemini et OpenAI sont disponibles.';
  if (g) return 'Le service Gemini est disponible.';
  if (o) return 'Le service OpenAI est disponible.';
  return 'Aucun service IA n’est disponible pour le moment.';
}

export function getSentenceTokensForTab(tabId) {
  switch (tabId) {
    case 'conversation':
      return [
        { type: 'text', value: 'Je veux discuter avec ' },
        {
          type: 'select',
          field: 'provider',
          label: 'Fournisseur',
          hint: 'Choisis le service vocal utilisé par ton assistant.',
          showCheckmark: true,
          getValue: (state) => state.draftConfig.provider,
          getDisplay: (state) => formatProviderName(state.draftConfig.provider),
          getOptions: (_state, caps) => caps.providers,
        },
        { type: 'text', value: ' en ' },
        {
          type: 'select',
          field: 'language',
          label: 'Langue',
          hint: 'Choisis la langue dans laquelle tu veux discuter.',
          showCheckmark: true,
          getValue: (state) => state.draftConfig.language,
          getDisplay: (state) => formatLanguageSentence(state.draftConfig.language),
          getOptions: (_state, caps) => caps.languages,
        },
        { type: 'text', value: '.' },
        { type: 'break' },
        { type: 'text', value: 'Mon assistant utilise la voix ' },
        {
          type: 'voice',
          field: 'voice',
          label: 'Choisis une voix',
          hint: 'Voix disponibles pour le fournisseur sélectionné.',
          getValue: (state) => state.draftConfig.voice,
          getDisplay: (state) => formatVoiceDisplayName(state.draftConfig.voice),
          getOptions: (state, caps) => caps.getVoicesForProvider(state.draftConfig.provider),
        },
        {
          type: 'action',
          action: 'preview-voice',
          icon: 'speaker',
          label: 'Écouter la voix',
          isDisabled: (state) => state.connectionState !== 'connected' || state.voicePreviewPhase === 'preparing',
          isActive: (state) => state.voicePreviewPhase === 'speaking',
          getTitle: (state) =>
            state.connectionState !== 'connected'
              ? 'Connecte le CoreS3 pour écouter cette voix'
              : state.voicePreviewPhase === 'speaking'
              ? 'Lecture en cours sur le CoreS3 (clique sur STOP pour arrêter)'
              : 'Écouter cette voix sur le CoreS3',
        },
        { type: 'text', value: ' et me répond sur un ton ' },
        {
          type: 'select',
          field: 'tone',
          label: 'Ton des réponses',
          hint: 'Choisis le ton utilisé par ton assistant.',
          showCheckmark: true,
          getValue: (state) => state.draftConfig.tone,
          getDisplay: (state) => formatToneLabel(state.draftConfig.tone),
          getOptions: () => TONE_OPTIONS,
        },
        { type: 'text', value: '.' },
      ];

    case 'personality':
      return [
        { type: 'text', value: 'Mon assistant est ' },
        {
          type: 'select',
          field: 'profileSelection',
          label: 'Profil de l’assistant',
          hint: 'Choisis un profil prêt à l’emploi ou crée le tien sur ce PC.',
          showCheckmark: true,
          hasCreateProfileAction: true,
          getValue: (state) => {
            const profiles = state.profilesManager ? state.profilesManager.getAllProfiles() : [];
            const status = getActiveProfileStatus(state.draftConfig, profiles);
            return status.matchedIndex;
          },
          getDisplay: (state) => {
            const profiles = state.profilesManager ? state.profilesManager.getAllProfiles() : [];
            const status = getActiveProfileStatus(state.draftConfig, profiles);
            return status.sentenceLabel;
          },
          getOptions: (state) => {
            const profiles = state.profilesManager ? state.profilesManager.getAllProfiles() : [];
            return buildProfileMenuOptions(profiles);
          },
        },
        { type: 'text', value: '.' },
        { type: 'break' },
        { type: 'text', value: 'Il doit me répondre sur un ton ' },
        {
          type: 'select',
          field: 'tone',
          label: 'Ton des réponses',
          hint: 'Ne modifie pas tes instructions personnalisées.',
          showCheckmark: true,
          getValue: (state) => state.draftConfig.tone,
          getDisplay: (state) => formatToneLabel(state.draftConfig.tone),
          getOptions: () => TONE_OPTIONS,
        },
        { type: 'text', value: ' avec des réponses ' },
        {
          type: 'select',
          field: 'responseLength',
          label: 'Longueur des réponses',
          hint: 'Choisis si tu préfères des réponses courtes ou détaillées.',
          showCheckmark: true,
          getValue: (state) => state.draftConfig.responseLength,
          getDisplay: (state) => formatResponseLengthLabel(state.draftConfig.responseLength),
          getOptions: () => LENGTH_OPTIONS,
        },
        { type: 'text', value: '.' },
      ];

    case 'listening':
      return [
        {
          type: 'text',
          value: 'Je touche l’écran pour commencer à parler et je le touche à nouveau pour terminer.',
        },
        { type: 'break' },
        { type: 'text', value: 'Je peux parler pendant ' },
        {
          type: 'range',
          field: 'mic.maxRecordDurationMs',
          label: 'Durée maximale de parole',
          hint: 'Choisis combien de temps tu peux parler à chaque appui.',
          min: 3000,
          max: 30000,
          step: 1000,
          formatValue: (v) => formatSecondsFromMs(v),
          getValue: (state) => state.draftConfig.mic.maxRecordDurationMs,
          getDisplay: (state) => formatSecondsFromMs(state.draftConfig.mic.maxRecordDurationMs),
        },
        { type: 'text', value: ' maximum.' },
        { type: 'break' },
        { type: 'text', value: 'Le filtrage du silence est ' },
        {
          type: 'select',
          field: 'silenceFiltering',
          label: 'Filtrage du silence',
          hint: 'Évite d’envoyer un enregistrement vide à ton assistant.',
          showCheckmark: true,
          getValue: (state) => getSilenceFilteringMode(state.draftConfig.mic),
          getDisplay: (state) =>
            getSilenceFilteringMode(state.draftConfig.mic) === 'normal' ? 'normal' : 'personnalisé',
          getOptions: () => SILENCE_FILTER_OPTIONS,
        },
        { type: 'text', value: '.' },
      ];

    case 'audio':
      return [
        { type: 'text', value: 'Mon assistant parle avec la voix ' },
        {
          type: 'voice',
          field: 'voice',
          label: 'Choisis une voix',
          hint: 'Voix disponibles pour le fournisseur sélectionné.',
          getValue: (state) => state.draftConfig.voice,
          getDisplay: (state) => formatVoiceDisplayName(state.draftConfig.voice),
          getOptions: (state, caps) => caps.getVoicesForProvider(state.draftConfig.provider),
        },
        {
          type: 'action',
          action: 'preview-voice',
          icon: 'speaker',
          label: 'Écouter la voix',
          isDisabled: (state) => state.connectionState !== 'connected' || state.voicePreviewPhase === 'preparing',
          isActive: (state) => state.voicePreviewPhase === 'speaking',
          getTitle: (state) =>
            state.connectionState !== 'connected'
              ? 'Connecte le CoreS3 pour écouter cette voix'
              : 'Écouter cette voix sur le CoreS3',
        },
        { type: 'text', value: '.' },
        { type: 'break' },
        { type: 'text', value: 'Le volume est réglé à ' },
        {
          type: 'range',
          field: 'volume',
          label: 'Volume du haut-parleur',
          hint: 'Règle le volume du haut-parleur de ton CoreS3.',
          min: 0,
          max: 100,
          step: 1,
          formatValue: (v) => `${v} %`,
          getValue: (state) => state.draftConfig.volume,
          getDisplay: (state) => `${state.draftConfig.volume} %`,
        },
        { type: 'text', value: ' et le son est ' },
        {
          type: 'boolean',
          field: 'muted',
          label: 'Son du haut-parleur',
          hint: 'Active ou coupe le son du CoreS3.',
          showCheckmark: true,
          getValue: (state) => Boolean(state.draftConfig.muted),
          getDisplay: (state) => (state.draftConfig.muted ? 'coupé' : 'activé'),
          getOptions: () => [
            { value: false, label: 'Activé', description: 'Le haut-parleur du CoreS3 est actif.', available: true },
            { value: true, label: 'Coupé', description: 'Le haut-parleur du CoreS3 est muet.', available: true },
          ],
        },
        { type: 'text', value: '.' },
        { type: 'break' },
        { type: 'text', value: 'Phrase de test : « ' },
        {
          type: 'text-input',
          field: 'testPhrase',
          label: 'Phrase de test',
          hint: 'Phrase prononcée par le CoreS3 quand tu écoutes une voix.',
          maxLength: 240,
          required: true,
          getValue: (state) => state.testPhrase || '',
          getDisplay: (state) => truncateForSentence(state.testPhrase, 76),
        },
        { type: 'text', value: ' »' },
      ];

    case 'actions':
      return [
        { type: 'text', value: 'Les actions personnalisées ' },
        {
          type: 'unavailable',
          value: 'seront disponibles dans une prochaine version',
          reason: 'Cette fonctionnalité n’est pas encore disponible avec ce firmware.',
        },
        { type: 'text', value: '.' },
      ];

    case 'connection':
      return [
        {
          type: 'conditional',
          when: (state) => state.connectionState === 'connected',
          tokens: [
            { type: 'text', value: 'Mon CoreS3 est ' },
            { type: 'readonly', label: 'Connexion USB', tone: 'good', getDisplay: () => 'connecté' },
            { type: 'text', value: ' à cet ordinateur par USB.' },
            { type: 'break' },
            {
              type: 'conditional',
              when: (state) => Boolean(state.deviceStatus?.wifiConnected),
              tokens: [
                { type: 'text', value: 'Il est ' },
                { type: 'readonly', label: 'État Wi-Fi', tone: 'good', getDisplay: () => 'connecté au Wi-Fi' },
                { type: 'text', value: '.' },
              ],
            },
            {
              type: 'conditional',
              when: (state) => !state.deviceStatus?.wifiConnected,
              tokens: [
                { type: 'text', value: 'Le Wi-Fi est ' },
                {
                  type: 'readonly',
                  label: 'État Wi-Fi',
                  tone: 'warn',
                  getDisplay: (state) => {
                    if (!state.deviceStatus) return 'en cours de lecture';
                    return state.deviceStatus.wifiConfigured ? 'indisponible' : 'non configuré';
                  },
                },
                { type: 'text', value: '.' },
              ],
            },
            { type: 'break' },
            {
              type: 'readonly',
              label: 'Disponibilité des services IA',
              getTone: (state) =>
                state.deviceStatus?.geminiKeyAvailable || state.deviceStatus?.openaiKeyAvailable ? 'good' : 'warn',
              getDisplay: (state) => getServicesSentence(state.deviceStatus),
            },
          ],
        },
        {
          type: 'conditional',
          when: (state) => state.connectionState === 'connecting',
          tokens: [
            { type: 'text', value: 'Connexion au CoreS3 ' },
            { type: 'readonly', label: 'Connexion USB', tone: 'warn', getDisplay: () => 'en cours' },
            { type: 'text', value: ' par USB.' },
          ],
        },
        {
          type: 'conditional',
          when: (state) => state.connectionState !== 'connected' && state.connectionState !== 'connecting',
          tokens: [
            { type: 'text', value: 'Mon CoreS3 est actuellement ' },
            { type: 'readonly', label: 'Connexion USB', tone: 'warn', getDisplay: () => 'déconnecté' },
            { type: 'text', value: '.' },
            { type: 'break' },
            {
              type: 'text',
              value: 'Branche-le en USB à cet ordinateur puis clique sur Connecter, ou clique sur Firmware pour installer VoiceKit.',
            },
          ],
        },
      ];

    case 'advanced':
      return [
        {
          type: 'text',
          value: 'Ouvre les sections ci-dessous pour les réglages techniques, les instructions système complètes, les diagnostics, la mémoire et les journaux.',
        },
      ];

    default:
      return [];
  }
}

export function getTabHelpContent(tabId, caps = {}) {
  switch (tabId) {
    case 'conversation':
      return {
        title: 'Aide · Conversation',
        summary:
          'Choisis le service vocal, la langue, la voix et le ton de ton assistant. Tes choix sont appliqués automatiquement sur le CoreS3 connecté.',
        more: [
          caps.catalogVerified
            ? 'Les voix affichées proviennent directement de ton CoreS3 connecté.'
            : 'Hors connexion, la liste locale des voix est affichée. Connecte le CoreS3 pour vérifier les services disponibles.',
          'Changer de fournisseur adapte automatiquement la voix si elle n’existe pas chez le nouveau fournisseur, sans toucher à tes autres réglages.',
          'Clique sur Enregistrer quand tu souhaites conserver durablement ces réglages après redémarrage.',
        ],
      };

    case 'personality':
      return {
        title: 'Aide · Personnalité',
        summary:
          'Choisis un profil prêt à l’emploi, crée tes propres profils sur ce PC ou ajuste les instructions personnalisées de ton assistant.',
        more: [
          'Créer un profil sur ce PC sauvegarde une configuration réutilisable dans ton navigateur. Enregistrer conserve les réglages actifs dans la mémoire du CoreS3.',
          'Les modifications compatibles sont transmises automatiquement en mémoire vive (RAM) sans écraser ta sauvegarde NVS.',
          'Après modification des instructions, enregistre puis redémarre le CoreS3 pour les activer en conversation.',
        ],
      };

    case 'listening':
      return {
        title: 'Aide · Écoute',
        summary:
          'Le filtrage du silence évite d’envoyer un enregistrement vide à ton assistant.',
        more: [
          'Cette version fonctionne en mode « toucher pour parler, toucher pour terminer » (Push-to-Talk).',
          'Le mot de réveil (Wake Word), la conversation continue et l’arrêt automatique sur silence ne sont pas encore disponibles avec le firmware actuel.',
          'Si tu souhaites ajuster les seuils techniques du microphone, ouvre « Réglages détaillés » sous la phrase.',
        ],
      };

    case 'audio':
      return {
        title: 'Aide · Audio',
        summary:
          'Règle la voix, le volume du haut-parleur et la phrase utilisée pour écouter une voix sur ton CoreS3.',
        more: [
          'Le volume est appliqué automatiquement sur le CoreS3 dès que tu valides le curseur.',
          'Le bouton « Tester le haut-parleur » joue un bip directement sur le CoreS3 pour vérifier la sortie audio.',
          'Le firmware actuel ne propose pas de réglage de vitesse de parole ni de gain matériel du microphone.',
        ],
      };

    case 'actions':
      return {
        title: 'Aide · Actions',
        summary:
          'Cette rubrique présentera bientôt les commandes personnalisées déclenchées à la voix.',
        more: [
          'Le firmware actuel ne gère pas encore les sorties matérielles ou commandes domotiques. L’exemple affiché est uniquement un aperçu.',
        ],
      };

    case 'connection':
      return {
        title: 'Aide · Connexion',
        summary:
          'Vérifie ici que ton CoreS3 est bien relié en USB, connecté au Wi-Fi et que tes services vocaux sont prêts.',
        more: [
          'Pour ta sécurité, les clés API et le mot de passe Wi-Fi restent uniquement dans firmware/include/secrets.h sur le CoreS3 et ne sont jamais transmis au navigateur ni enregistrés dans les profils.',
          'Ouvre « Informations techniques » pour consulter la puissance du signal Wi-Fi, les versions et l’état de session.',
          'Si le firmware VoiceKit n’est pas encore installé sur ton CoreS3, utilise le bouton ⚡ Firmware dans l’en-tête.',
        ],
      };

    case 'advanced':
      return {
        title: 'Aide · Avancé',
        summary:
          'Retrouve ici les réglages techniques du microphone, le prompt complet transmis au fournisseur, la mémoire du CoreS3, les journaux et l’import/export.',
        more: [
          'Les diagnostics incluent les métriques temps réel du CoreS3 et les durées mesurées des commandes USB, sans jamais exposer aucun secret.',
        ],
      };

    default:
      return {
        title: 'Aide',
        summary: 'Clique sur les mots en jaune-vert pour modifier un réglage.',
      };
  }
}
