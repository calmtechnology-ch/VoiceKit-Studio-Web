/**
 * Registre centralisé et extensible des applications & exemples interactifs
 * de VoiceKit Studio v0.7.1.
 *
 * Contient uniquement les 5 applications réellement implémentées et fonctionnelles :
 *   1. Faire parler le CoreS3 (tts-speak) — Text to Speech (TTS)
 *   2. Afficher ce que je dis (stt-transcribe) — Speech to Text (STT)
 *   3. Assistant personnel (personal-assistant) — Voice Conversation
 *   4. Commandes vocales (voice-commands) — Voice Commands
 *   5. Quiz interactif (interactive-quiz) — Interactive Quiz
 *
 * Architecture extensible via registry.register(definition) pour les futurs exemples
 * (traducteur vocal, horloge parlante, station météo vocale, mot de réveil,
 * dictée continue, diagnostic audio).
 */

import { APPLICATION_SCHEMA_VERSION } from './applicationSchema.js';

export const TTS_EXAMPLE_APP_ID = 'tts-speak';
export const STT_EXAMPLE_APP_ID = 'stt-transcribe';
export const PERSONAL_ASSISTANT_APP_ID = 'personal-assistant';
export const VOICE_COMMANDS_APP_ID = 'voice-commands';
export const INTERACTIVE_QUIZ_APP_ID = 'interactive-quiz';

export const VOICEKIT_LIBRARY_VERSION = '0.6.7.2';
export const VOICEKIT_GITHUB_BASE = 'https://github.com/calmtechnology-ch/VoiceKit';

export function createPersonalAssistantDefinition() {
  return {
    schemaVersion: APPLICATION_SCHEMA_VERSION,
    id: PERSONAL_ASSISTANT_APP_ID,
    version: '1.0.0',
    name: {
      fr: 'Assistant personnel',
      en: 'Personal Assistant',
    },
    type: 'assistant',
    capabilities: ['display', 'touch', 'microphone', 'speaker'],
    optionalCapabilities: ['tts', 'stt'],
  };
}

const BUILTIN_EXAMPLE_ENTRIES = [
  {
    id: TTS_EXAMPLE_APP_ID,
    type: 'tts',
    version: '1.0.0',
    icon: 'tts',
    category: 'speech',
    name: {
      fr: 'Faire parler le CoreS3',
      en: 'Make CoreS3 speak',
    },
    description: {
      fr: 'Saisissez un texte et écoutez votre CoreS3 le prononcer.',
      en: 'Type any text and hear your CoreS3 speak it aloud.',
    },
    featureTag: {
      fr: 'Synthèse vocale — TTS',
      en: 'Text to Speech — TTS',
    },
    voiceKitFeatures: ['VoiceKit::say()', 'VoiceKit::stop()', 'VoiceKit::setVolume()', 'VoiceProfile'],
    capabilities: ['speaker'],
    compatibleProviders: ['gemini', 'openai'],
    configurableParams: ['text', 'provider', 'voice', 'language', 'volume'],
    executionMode: 'try',
    requiresAppEngine: false,
    requiredCapability: null,
    minFirmwareVersion: '0.4.1',
    configurableView: 'tts-demo',
    codeSource: {
      officialPath: 'examples/MinimalTTS/src/main.cpp',
      voiceKitVersion: VOICEKIT_LIBRARY_VERSION,
      adaptedForStudio: true,
      githubUrl: `${VOICEKIT_GITHUB_BASE}/tree/main/examples/MinimalTTS`,
    },
    pedagogy: {
      discover: {
        fr: 'La synthèse vocale (TTS) permet à votre CoreS3 de transformer un texte en parole. Cette fonctionnalité peut être utilisée pour réaliser une horloge parlante, annoncer une température ou lire une notification.',
        en: 'Text-to-Speech (TTS) turns written text into spoken audio on your CoreS3 speaker. Use it to build a talking clock, announce sensor readings, or read notifications aloud.',
      },
      pipeline: {
        fr: ['Texte', 'VoiceKit', 'Service vocal', 'Haut-parleur CoreS3'],
        en: ['Text', 'VoiceKit', 'Voice service', 'CoreS3 speaker'],
      },
    },
  },
  {
    id: STT_EXAMPLE_APP_ID,
    type: 'stt',
    version: '1.0.0',
    icon: 'stt',
    category: 'speech',
    name: {
      fr: 'Afficher ce que je dis',
      en: 'Show what I say',
    },
    description: {
      fr: 'Parlez dans le microphone de votre CoreS3 et découvrez la transcription de votre voix.',
      en: 'Speak into your CoreS3 microphone and see your voice transcribed live.',
    },
    featureTag: {
      fr: 'Reconnaissance vocale — STT',
      en: 'Speech to Text — STT',
    },
    voiceKitFeatures: [
      'VoiceKit::listen()',
      'VoiceKit::stopListening()',
      'VoiceKit::cancelListening()',
      'VoiceKit::onTranscription()',
      'VoiceCaptureValidator',
    ],
    capabilities: ['microphone', 'display'],
    compatibleProviders: ['gemini', 'openai'],
    configurableParams: ['language', 'provider', 'maxDurationSec'],
    executionMode: 'try',
    requiresAppEngine: false,
    requiredCapability: 'supportsSttDemo',
    minFirmwareVersion: '0.5.1',
    configurableView: 'stt-demo',
    codeSource: {
      officialPath: 'examples/MinimalSTT/src/main.cpp',
      voiceKitVersion: VOICEKIT_LIBRARY_VERSION,
      adaptedForStudio: true,
      githubUrl: `${VOICEKIT_GITHUB_BASE}/tree/main/examples/MinimalSTT`,
    },
    pedagogy: {
      discover: {
        fr: 'La reconnaissance vocale (STT) capture votre voix depuis le microphone intégré du CoreS3, filtre le silence localement et retourne la transcription en texte exploitable par votre programme.',
        en: 'Speech-to-Text (STT) captures audio from the CoreS3 built-in microphone, filters out silence locally, and returns a clean text transcription your code can act on.',
      },
      pipeline: {
        fr: ['Microphone CoreS3', 'VoiceKit', 'Reconnaissance', 'Texte'],
        en: ['CoreS3 microphone', 'VoiceKit', 'Recognition', 'Text'],
      },
    },
  },
  {
    id: PERSONAL_ASSISTANT_APP_ID,
    type: 'assistant',
    version: '1.0.0',
    icon: 'assistant',
    category: 'conversation',
    name: {
      fr: 'Assistant personnel',
      en: 'Personal Assistant',
    },
    description: {
      fr: 'Discutez librement avec votre assistant vocal Gemini ou OpenAI.',
      en: 'Hold a bidirectional voice conversation with Gemini or OpenAI.',
    },
    featureTag: {
      fr: 'Conversation vocale IA',
      en: 'Voice Conversation',
    },
    voiceKitFeatures: [
      'VoiceKit::startConversation()',
      'VoiceInteractionController',
      'VoiceProfileManager',
      'VoiceKit::stop()',
    ],
    capabilities: ['display', 'touch', 'microphone', 'speaker'],
    optionalCapabilities: ['tts', 'stt'],
    compatibleProviders: ['gemini', 'openai'],
    configurableParams: ['assistantName', 'provider', 'voice', 'language', 'role', 'systemPrompt', 'volume'],
    executionMode: 'autonomous',
    requiresAppEngine: false,
    requiredCapability: null,
    minFirmwareVersion: '0.4.1',
    configurableView: 'assistant-demo',
    codeSource: {
      officialPath: 'examples/MinimalConversation/src/main.cpp',
      voiceKitVersion: VOICEKIT_LIBRARY_VERSION,
      adaptedForStudio: true,
      githubUrl: `${VOICEKIT_GITHUB_BASE}/tree/main/examples/MinimalConversation`,
    },
    pedagogy: {
      discover: {
        fr: 'La conversation vocale bidirectionnelle relie le microphone et le haut-parleur du CoreS3 à une intelligence artificielle temps réel (Gemini Live ou OpenAI Realtime) avec gestion tactile et arrêt prioritaire STOP.',
        en: 'Bidirectional voice conversation connects the CoreS3 microphone and speaker to a real-time AI model (Gemini Live or OpenAI Realtime) with touch controls and priority STOP.',
      },
      pipeline: {
        fr: ['Micro CoreS3', 'VoiceKit', 'IA temps réel', 'Haut-parleur CoreS3'],
        en: ['CoreS3 mic', 'VoiceKit', 'Real-time AI', 'CoreS3 speaker'],
      },
    },
  },
  {
    id: VOICE_COMMANDS_APP_ID,
    type: 'commands',
    version: '1.0.0',
    icon: 'commands',
    category: 'control',
    name: {
      fr: 'Commandes vocales',
      en: 'Voice Commands',
    },
    description: {
      fr: 'Pilotez l’écran et le volume de votre CoreS3 à la voix grâce à des actions locales sécurisées.',
      en: 'Control your CoreS3 screen and speaker volume by voice with safe local actions.',
    },
    featureTag: {
      fr: 'Commandes vocales locales',
      en: 'Voice Commands',
    },
    voiceKitFeatures: ['VoiceKit::listen()', 'VoiceKit::onTranscription()', 'ToolRegistry'],
    capabilities: ['microphone', 'display', 'speaker'],
    compatibleProviders: ['gemini', 'openai'],
    configurableParams: ['language', 'provider', 'volume'],
    executionMode: 'try',
    requiresAppEngine: false,
    requiredCapability: 'supportsVoiceCommandsDemo',
    minFirmwareVersion: '0.5.1',
    configurableView: 'commands-demo',
    codeSource: {
      officialPath: 'examples/LocalToolRegistryDemo/src/main.cpp',
      voiceKitVersion: VOICEKIT_LIBRARY_VERSION,
      adaptedForStudio: true,
      githubUrl: `${VOICEKIT_GITHUB_BASE}/tree/main/examples/LocalToolRegistryDemo`,
    },
    pedagogy: {
      discover: {
        fr: 'Une commande vocale associe la reconnaissance de la parole à une liste fermée d’actions matérielles locales sur le microcontrôleur : changer la couleur de l’écran, dessiner une forme ou régler le volume sans jamais exécuter de code arbitraire.',
        en: 'Voice commands pair speech recognition with a closed allow-list of deterministic local microcontroller actions: changing screen colors, drawing shapes, or adjusting volume without ever executing arbitrary code.',
      },
      pipeline: {
        fr: ['Voix (Micro)', 'STT (Internet)', 'Liste fermée locale', 'Action CoreS3'],
        en: ['Voice (Mic)', 'STT (Internet)', 'Local allow-list', 'CoreS3 action'],
      },
    },
  },
  {
    id: INTERACTIVE_QUIZ_APP_ID,
    type: 'quiz',
    version: '0.1.0',
    icon: 'quiz',
    category: 'interactive',
    name: {
      fr: 'Quiz interactif',
      en: 'Interactive Quiz',
    },
    description: {
      fr: 'Questions à choix multiples avec score calculé sur le CoreS3, en mode tactile et vocal.',
      en: 'Multiple-choice quiz with on-device scoring, supporting touch and voice playback.',
    },
    featureTag: {
      fr: 'Tactile + TTS + Machine à états',
      en: 'Interactive Quiz',
    },
    voiceKitFeatures: ['VoiceKit::say()', 'M5.Display', 'M5.Touch', 'State Machine'],
    capabilities: ['display', 'touch'],
    optionalCapabilities: ['tts', 'stt'],
    compatibleProviders: ['gemini', 'openai'],
    configurableParams: ['topic', 'questionCount', 'language', 'voiceEnabled', 'randomOrder', 'feedback'],
    executionMode: 'autonomous',
    requiresAppEngine: true,
    requiredCapability: 'supportsApplications',
    minFirmwareVersion: '0.5.0',
    configurableView: 'quiz-config',
    definitionPath: 'apps/interactive-quiz.json',
    codeSource: {
      officialPath: 'examples/MinimalTTS/src/main.cpp',
      voiceKitVersion: VOICEKIT_LIBRARY_VERSION,
      adaptedForStudio: true,
      githubUrl: VOICEKIT_GITHUB_BASE,
    },
    pedagogy: {
      discover: {
        fr: 'Le quiz interactif montre comment combiner une interface tactile 320×240, la synthèse vocale VoiceKit, une machine à états, des données locales et un calcul de score autonome sur le CoreS3.',
        en: 'The interactive quiz demonstrates how to combine a 320×240 touch UI, VoiceKit speech synthesis, a state machine, local data, and autonomous score calculation on the CoreS3.',
      },
      pipeline: {
        fr: ['Questions locales', 'Machine à états', 'Écran tactile + TTS', 'Score CoreS3'],
        en: ['Local questions', 'State machine', 'Touchscreen + TTS', 'CoreS3 score'],
      },
    },
  },
];

export function createApplicationRegistry(initialEntries = BUILTIN_EXAMPLE_ENTRIES) {
  const entries = initialEntries.map((entry) => ({ ...entry }));

  return {
    list() {
      return entries.map((e) => ({ ...e }));
    },
    getById(id) {
      return entries.find((e) => e.id === id) || null;
    },
    has(id) {
      return entries.some((e) => e.id === id);
    },
    register(definition) {
      if (!definition || typeof definition.id !== 'string' || !definition.id.trim()) {
        throw new Error('Example definition must include a non-empty string id.');
      }
      const idx = entries.findIndex((e) => e.id === definition.id);
      const copy = { ...definition };
      if (idx >= 0) {
        entries[idx] = copy;
      } else {
        entries.push(copy);
      }
      return copy;
    },
  };
}
