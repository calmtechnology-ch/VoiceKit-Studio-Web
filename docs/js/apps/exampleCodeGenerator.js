/**
 * Générateur unifié des 5 projets PlatformIO autonomes pour M5Stack CoreS3
 * (VoiceKit v0.6.7.2) — VoiceKit Studio v0.7.2.
 *
 * Source de vérité unique utilisée pour :
 * - L'aperçu dans la fenêtre « Voir le code »
 * - La copie d'un fichier
 * - L'exportation ZIP 100 % navigateur (Local Edition et Web Edition)
 * - Les tests unitaires, E2E et de compilation PlatformIO
 *
 * Garanties :
 * - Paramètres filtrés par liste blanche stricte (zéro secret, zéro SSID/mot de passe/clé)
 * - Échappement C++ rigoureux (guillemets, antislashs, retours ligne, caractères de contrôle)
 * - Premier Build PlatformIO garanti sans secrets.h (repli secrets.example.h sans envoi réseau factice)
 * - Orientation native paysage 320x240 du CoreS3 (jamais de setRotation(1))
 */

import {
  INTERACTIVE_QUIZ_APP_ID,
  PERSONAL_ASSISTANT_APP_ID,
  STT_EXAMPLE_APP_ID,
  TTS_EXAMPLE_APP_ID,
  VOICEKIT_GITHUB_BASE,
  VOICEKIT_LIBRARY_VERSION,
  VOICE_COMMANDS_APP_ID,
} from './applicationRegistry.js';
import {
  DEFAULT_QUIZ_SETTINGS,
  buildQuizApplicationDefinition,
  getTopicById,
  normalizeQuizSettings,
} from './quizConfig.js';
import { POLITENESS_AFFIXES, VOICE_COMMAND_PHRASES } from './voiceCommandGrammar.js';

export const VOICEKIT_PINNED_GIT_URL =
  'https://github.com/calmtechnology-ch/VoiceKit.git#487d022d21aeec337d4309eabae9e777e78c01fa';

export const PROJECT_ARCHIVE_MAP = Object.freeze({
  [TTS_EXAMPLE_APP_ID]: 'VoiceKit-TTS',
  [STT_EXAMPLE_APP_ID]: 'VoiceKit-STT',
  [PERSONAL_ASSISTANT_APP_ID]: 'VoiceKit-Assistant-CoreS3',
  [VOICE_COMMANDS_APP_ID]: 'VoiceKit-Commandes',
  [INTERACTIVE_QUIZ_APP_ID]: 'VoiceKit-Quiz',
});

const FALLBACK_QUIZ_CATALOG = Object.freeze({
  id: INTERACTIVE_QUIZ_APP_ID,
  version: '0.1.0',
  name: { fr: 'Quiz interactif', en: 'Interactive Quiz' },
  topics: [
    {
      id: 'geography',
      label: { fr: 'géographie', en: 'geography' },
      title: { fr: 'Géographie', en: 'Geography' },
      questions: [
        {
          id: 'geo-001',
          text: { fr: 'Quelle est la capitale de la Suisse ?', en: 'What is the capital of Switzerland?' },
          answers: [
            { fr: 'Genève', en: 'Geneva' },
            { fr: 'Berne', en: 'Bern' },
            { fr: 'Zurich', en: 'Zurich' },
          ],
          correctIndex: 1,
        },
        {
          id: 'geo-002',
          text: { fr: 'Quel est le plus grand océan de la planète ?', en: 'What is the largest ocean on Earth?' },
          answers: [
            { fr: "L'océan Pacifique", en: 'The Pacific Ocean' },
            { fr: "L'océan Atlantique", en: 'The Atlantic Ocean' },
            { fr: "L'océan Indien", en: 'The Indian Ocean' },
          ],
          correctIndex: 0,
        },
        {
          id: 'geo-003',
          text: { fr: 'Dans quel pays se trouve le mont Fuji ?', en: 'In which country is Mount Fuji located?' },
          answers: [
            { fr: 'Corée du Sud', en: 'South Korea' },
            { fr: 'Chine', en: 'China' },
            { fr: 'Japon', en: 'Japan' },
          ],
          correctIndex: 2,
        },
      ],
    },
  ],
});

const LANGUAGE_LABELS = Object.freeze({
  fr: {
    'fr-FR': 'français (France)',
    'fr-CH': 'français (Suisse)',
    'en-US': 'anglais (États-Unis)',
    'en-GB': 'anglais (Royaume-Uni)',
    'de-DE': 'allemand',
    'it-IT': 'italien',
    'es-ES': 'espagnol',
  },
  en: {
    'fr-FR': 'French (France)',
    'fr-CH': 'French (Switzerland)',
    'en-US': 'English (US)',
    'en-GB': 'English (UK)',
    'de-DE': 'German',
    'it-IT': 'Italian',
    'es-ES': 'Spanish',
  },
});

const TONE_LABELS = Object.freeze({
  fr: {
    neutral: 'neutre',
    calm: 'calme',
    warm: 'chaleureux',
    cheerful: 'enjoué',
    serious: 'sérieux',
  },
  en: {
    neutral: 'neutral',
    calm: 'calm',
    warm: 'warm',
    cheerful: 'cheerful',
    serious: 'serious',
  },
});

const LENGTH_LABELS = Object.freeze({
  fr: {
    short: 'courtes (1 à 3 phrases)',
    medium: 'moyennes (un court paragraphe)',
    detailed: 'détaillées',
  },
  en: {
    short: 'short (1 to 3 sentences)',
    medium: 'medium (a short paragraph)',
    detailed: 'detailed',
  },
});

export function escapeCppString(value) {
  return String(value ?? '')
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '')
    .replace(/\\/g, '\\\\')
    .replace(/"/g, '\\"')
    .replace(/\r/g, '')
    .replace(/\n/g, '\\n')
    .replace(/\t/g, '\\t');
}

function cleanSingleLine(value, maxLen = 90) {
  const s = String(value ?? '')
    .replace(/[\u0000-\u001F\u007F]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (s.length <= maxLen) return s;
  return `${s.slice(0, maxLen - 1).trimEnd()}…`;
}

function normalizeProviderId(provider) {
  return String(provider || 'gemini').trim().toLowerCase() === 'openai' ? 'openai' : 'gemini';
}

function providerLabel(provider) {
  return normalizeProviderId(provider) === 'openai' ? 'OpenAI' : 'Gemini';
}

function resolveProviderEnum(provider) {
  return normalizeProviderId(provider) === 'openai'
    ? 'VoiceProviderType::OPENAI'
    : 'VoiceProviderType::GEMINI';
}

function resolveApiKeyMacro(provider) {
  return normalizeProviderId(provider) === 'openai' ? 'OPENAI_API_KEY' : 'GEMINI_API_KEY';
}

function resolveLanguageLabel(code, isEnglish) {
  const dict = isEnglish ? LANGUAGE_LABELS.en : LANGUAGE_LABELS.fr;
  return dict[code] || code;
}

function formatVoiceLabel(voice) {
  const s = String(voice || '').trim();
  if (!s) return '';
  return s.charAt(0).toUpperCase() + s.slice(1);
}

function clampVolume(vol, fallback = 65) {
  if (vol === '' || vol === null || vol === undefined) return fallback;
  const n = Number.parseInt(String(vol), 10);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(0, Math.min(100, n));
}

function clampDurationSec(sec, fallback = 10) {
  if (sec === '' || sec === null || sec === undefined) return fallback;
  const n = Number.parseInt(String(sec), 10);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(3, Math.min(30, n));
}

function sanitizeLanguageCode(raw, fallback = 'fr-FR') {
  const s = String(raw || '').trim();
  if (/^[a-z]{2}(?:-[A-Z]{2})?$/.test(s)) return s;
  return fallback;
}

function sanitizeIdentifier(raw, fallback, maxLen = 40) {
  const s = String(raw || '')
    .replace(/[\u0000-\u001F\u007F]/g, '')
    .trim();
  return s ? s.slice(0, maxLen) : fallback;
}

function buildEffectiveAssistantInstruction(clean) {
  let base = String(clean.systemPrompt || '').trim();
  if (!base) {
    base = `Tu t'appelles ${clean.assistantName}.`;
    if (clean.role) base += ` Ton role : ${clean.role}.`;
  }
  const hasLengthHint =
    /phrases?|paragraphe|d[ée]taill[ée]|sentences?|paragraph|detailed/i.test(base);
  if (!hasLengthHint) {
    if (clean.responseLength === 'short') {
      base += ' Garde tes reponses breves (1 a 3 phrases).';
    } else if (clean.responseLength === 'medium') {
      base += ' Reponds de facon claire et structuree en un court paragraphe.';
    } else if (clean.responseLength === 'detailed') {
      base += ' Donne des explications detaillees et pedagogiques.';
    }
  }
  return base;
}

/**
 * Filtre par liste blanche stricte les paramètres publics exportables pour chaque application.
 * Ignore systématiquement toute clé secrète, réseau, identifiant matériel ou champ inconnu.
 */
export function sanitizeProjectParams(appId, rawParams = {}, options = {}) {
  const src = rawParams && typeof rawParams === 'object' ? rawParams : {};
  const isEnglish = Boolean(options.isEnglish);

  if (appId === TTS_EXAMPLE_APP_ID) {
    const provider = normalizeProviderId(src.provider);
    const defaultVoice = provider === 'openai' ? 'coral' : 'Aoede';
    const defaultText = isEnglish
      ? 'Hello, I am your voice assistant.'
      : 'Bonjour, je suis votre assistant vocal.';
    const text =
      typeof src.text === 'string' && src.text.trim().length > 0
        ? src.text.slice(0, 1200)
        : defaultText;
    return {
      text,
      provider,
      voice: sanitizeIdentifier(src.voice, defaultVoice, 32),
      language: sanitizeLanguageCode(src.language, isEnglish ? 'en-US' : 'fr-CH'),
      volume: clampVolume(src.volume, 65),
    };
  }

  if (appId === STT_EXAMPLE_APP_ID) {
    return {
      provider: normalizeProviderId(src.provider),
      language: sanitizeLanguageCode(src.language, isEnglish ? 'en-US' : 'fr-CH'),
      maxDurationSec: clampDurationSec(src.maxDurationSec, 10),
    };
  }

  if (appId === VOICE_COMMANDS_APP_ID) {
    return {
      provider: normalizeProviderId(src.provider),
      language: sanitizeLanguageCode(src.language, isEnglish ? 'en-US' : 'fr-CH'),
      volume: clampVolume(src.volume, 65),
    };
  }

  if (appId === INTERACTIVE_QUIZ_APP_ID) {
    const catalog = options.quizCatalog || src.quizCatalog || FALLBACK_QUIZ_CATALOG;
    const normalizedQuiz = normalizeQuizSettings(
      {
        topic: src.topic ?? DEFAULT_QUIZ_SETTINGS.topic,
        questionCount: src.questionCount ?? DEFAULT_QUIZ_SETTINGS.questionCount,
        language: src.language ?? (isEnglish ? 'en-US' : 'fr-CH'),
        voiceEnabled: src.voiceEnabled !== undefined ? Boolean(src.voiceEnabled) : DEFAULT_QUIZ_SETTINGS.voiceEnabled,
        randomOrder: src.randomOrder !== undefined ? Boolean(src.randomOrder) : DEFAULT_QUIZ_SETTINGS.randomOrder,
        feedback: src.feedback ?? DEFAULT_QUIZ_SETTINGS.feedback,
      },
      catalog
    );
    const definition = buildQuizApplicationDefinition(normalizedQuiz, catalog);
    const topicObj = getTopicById(catalog, normalizedQuiz.topic);

    return {
      provider: normalizeProviderId(src.provider),
      volume: clampVolume(src.volume, 65),
      topic: normalizedQuiz.topic,
      topicTitle: topicObj?.title || { fr: normalizedQuiz.topic, en: normalizedQuiz.topic },
      questionCount: normalizedQuiz.questionCount,
      language: normalizedQuiz.language,
      voiceEnabled: normalizedQuiz.voiceEnabled,
      randomOrder: normalizedQuiz.randomOrder,
      feedback: normalizedQuiz.feedback,
      questions: definition.questions,
    };
  }

  // Personal Assistant
  const provider = normalizeProviderId(src.provider);
  const defaultVoice = provider === 'openai' ? 'alloy' : 'Kore';
  const style = ['natural', 'professional', 'expressive', 'narrative'].includes(src.style)
    ? src.style
    : 'natural';
  const tone = ['neutral', 'calm', 'warm', 'cheerful', 'serious'].includes(src.tone)
    ? src.tone
    : 'warm';
  const responseLength = ['short', 'medium', 'detailed'].includes(src.responseLength)
    ? src.responseLength
    : 'short';
  const assistantName = sanitizeIdentifier(src.assistantName, 'Oscar', 40);
  const role = sanitizeIdentifier(src.role, '', 80);
  const accent = sanitizeIdentifier(src.accent, '', 40);
  const defaultPrompt = isEnglish
    ? `Your name is ${assistantName}. You are a helpful and concise voice assistant. Answer in one to three short sentences.`
    : `Tu t'appelles ${assistantName}. Tu es un assistant vocal bienveillant et concis. Reponds en une a trois phrases courtes.`;
  const systemPrompt =
    typeof src.systemPrompt === 'string' && src.systemPrompt.trim().length > 0
      ? src.systemPrompt.trim().slice(0, 1500)
      : defaultPrompt;

  return {
    assistantName,
    role,
    provider,
    voice: sanitizeIdentifier(src.voice, defaultVoice, 32),
    language: sanitizeLanguageCode(src.language, isEnglish ? 'en-US' : 'fr-CH'),
    volume: clampVolume(src.volume, 65),
    style,
    tone,
    accent,
    responseLength,
    systemPrompt,
  };
}

export function generateSecretsExampleHeader() {
  return `// include/secrets.example.h — Modele public sans secret personnel
// Copiez ce fichier vers include/secrets.h puis renseignez vos identifiants locaux.
// Ne partagez et ne publiez jamais include/secrets.h (exclu par .gitignore).
#pragma once

#define WIFI_SSID      "YOUR_24GHZ_WIFI_SSID"
#define WIFI_PASSWORD  "YOUR_WIFI_PASSWORD"

// Renseignez la cle correspondant au fournisseur choisi (Gemini ou OpenAI)
#define GEMINI_API_KEY "YOUR_GEMINI_API_KEY"
#define OPENAI_API_KEY "YOUR_OPENAI_API_KEY"
`;
}

export function generatePlatformioIni(rootDir) {
  return `; ${rootDir} — Projet PlatformIO autonome pour M5Stack CoreS3
; Genere par VoiceKit Studio v0.7.2 (VoiceKit v${VOICEKIT_LIBRARY_VERSION})
; Aucun port COM impose : PlatformIO detecte automatiquement votre CoreS3 lors de Upload.

[platformio]
default_envs = m5stack-cores3

[env:m5stack-cores3]
platform = espressif32@6.9.0
platform_packages = platformio/framework-arduinoespressif32@3.20017.241212+sha.dcc1105b
board = m5stack-cores3
framework = arduino
lib_ldf_mode = deep
board_build.f_cpu = 240000000L
board_build.f_flash = 80000000L
board_build.flash_mode = dio
board_build.partitions = default_16MB.csv
monitor_speed = 115200
upload_speed = 460800
monitor_filters = esp32_exception_decoder, time
build_unflags = -std=gnu++11
build_flags =
    -std=gnu++17
    -DCORE_DEBUG_LEVEL=0
    -DARDUINO_RUNNING_CORE=1
    -DARDUINO_EVENT_RUNNING_CORE=1
    -DBOARD_M5STACK_CORES3=1
    -DBOARD_HAS_PSRAM
    -DARDUINO_USB_MODE=1
    -DARDUINO_USB_CDC_ON_BOOT=1
    -DVOXCORE_AUDIO_MODE=2
    -Iinclude
lib_deps =
    m5stack/M5CoreS3@1.0.0
    m5stack/M5Unified@0.2.23
    bblanchon/ArduinoJson@7.2.1
    ${VOICEKIT_PINNED_GIT_URL}
`;
}

export function generateGitignore() {
  return `# Secrets personnels (ne jamais commiter)
include/secrets.h

# Fichiers generes par PlatformIO et l'editeur
.pio/
.vscode/
.idea/
*.bak
*.tmp
.DS_Store
Thumbs.db
`;
}

function generateCredentialsHelperSnippet(providerEnum, apiKeyMacro) {
  const keyName = apiKeyMacro;
  return `#if __has_include("secrets.h")
  #include "secrets.h"
  static constexpr bool kHasSecretsFile = true;
#else
  #include "secrets.example.h"
  static constexpr bool kHasSecretsFile = false;
#endif

static bool isPlaceholder(const char* value) {
  if (!value || value[0] == '\\0') return true;
  String s(value);
  s.trim();
  return s.isEmpty() || s.startsWith("YOUR_") || s.startsWith("VOTRE_");
}

static bool hasValidCredentials() {
  return kHasSecretsFile &&
         !isPlaceholder(WIFI_SSID) &&
         !isPlaceholder(${keyName});
}
`;
}

// ============================================================================
// 1. TTS — VoiceKit-TTS
// ============================================================================

function buildTtsFiles(clean) {
  const providerEnum = resolveProviderEnum(clean.provider);
  const apiKeyMacro = resolveApiKeyMacro(clean.provider);
  const textEsc = escapeCppString(clean.text);
  const voiceEsc = escapeCppString(clean.voice);
  const langEsc = escapeCppString(clean.language);

  const appConfigH = `// Parametres exportes depuis VoiceKit Studio — Faire parler le CoreS3 (TTS)
#pragma once

#include <VoiceKit.h>
#include <stdint.h>

static constexpr VoiceProviderType kProvider = ${providerEnum};
static constexpr const char* kVoice = "${voiceEsc}";
static constexpr const char* kLanguage = "${langEsc}";
static constexpr uint8_t kVolume = ${clean.volume};
static constexpr const char* kPhrase = "${textEsc}";
`;

  const mainCpp = `// VoiceKit v${VOICEKIT_LIBRARY_VERSION} — Faire parler le CoreS3 (TTS autonome)
// Carte : M5Stack CoreS3 (ecran paysage natif 320x240)
#include <Arduino.h>
#include <M5Unified.h>
#include <VoiceKit.h>
#include "AppConfig.h"

${generateCredentialsHelperSnippet(providerEnum, apiKeyMacro)}
static VoiceKit voice;
static bool s_spokenOnce = false;
static bool s_voiceStarted = false;

static void drawScreen(const char* title, const String& status, const String& detail) {
  M5.Display.fillScreen(TFT_BLACK);
  M5.Display.setFont(&fonts::DejaVu18);
  M5.Display.setTextColor(TFT_GREENYELLOW, TFT_BLACK);
  M5.Display.drawString(title, 12, 12);

  M5.Display.setFont(&fonts::DejaVu12);
  M5.Display.setTextColor(TFT_CYAN, TFT_BLACK);
  M5.Display.drawString(status, 12, 42);

  M5.Display.setTextColor(TFT_WHITE, TFT_BLACK);
  M5.Display.setCursor(12, 72);
  M5.Display.setTextWrap(true);
  M5.Display.println(detail);

  M5.Display.drawLine(12, 206, 308, 206, TFT_DARKGREY);
  M5.Display.setTextColor(TFT_LIGHTGREY, TFT_BLACK);
  M5.Display.drawString("Toucher : Rejouer / STOP", 12, 214);
}

void setup() {
  auto cfg = M5.config();
  cfg.internal_spk = true;
  M5.begin(cfg);
  Serial.begin(115200);

  if (!hasValidCredentials()) {
    Serial.println("[TTS] Copiez include/secrets.example.h vers include/secrets.h.");
    drawScreen(
        "VoiceKit TTS",
        "Configuration requise (secrets.h)",
        "1. Copiez include/secrets.example.h vers include/secrets.h\\n"
        "2. Renseignez WIFI_SSID, WIFI_PASSWORD et ${apiKeyMacro}\\n"
        "3. Lancez Upload depuis PlatformIO.");
    return;
  }

  drawScreen("VoiceKit TTS", "Connexion Wi-Fi et service vocal...", String(kPhrase));

  VoiceKitConfig vcfg;
  vcfg.provider = kProvider;
  vcfg.apiKey = ${apiKeyMacro};
  vcfg.voice = kVoice;
  vcfg.language = kLanguage;
  vcfg.volume = kVolume;
  vcfg.wifiMode = WiFiMode::MANAGED_WIFI;
  vcfg.wifiSSID = WIFI_SSID;
  vcfg.wifiPassword = WIFI_PASSWORD;
  vcfg.systemInstruction = VOICEKIT_DEFAULT_TTS_INSTRUCTION;

  voice.onReady([]() {
    Serial.println("[TTS] VoiceKit pret.");
    if (!s_spokenOnce) {
      s_spokenOnce = true;
      voice.say(kPhrase);
    } else {
      drawScreen("VoiceKit TTS", "Pret — touchez pour reecouter", String(kPhrase));
    }
  });

  voice.onSpeechStarted([]() {
    Serial.println("[TTS] Lecture en cours...");
    drawScreen("VoiceKit TTS", "Lecture en cours... (toucher = STOP)", String(kPhrase));
  });

  voice.onSpeechFinished([]() {
    Serial.println("[TTS] Lecture terminee.");
    drawScreen("VoiceKit TTS", "Termine — touchez pour rejouer", String(kPhrase));
  });

  voice.onError([](const String& err) {
    Serial.printf("[TTS] Erreur: %s\\n", err.c_str());
    drawScreen("Erreur TTS", "Verifiez Wi-Fi et cle API", err);
  });

  s_voiceStarted = voice.begin(vcfg);
}

void loop() {
  M5.update();
  if (s_voiceStarted) {
    voice.update();
  }

  auto touch = M5.Touch.getDetail();
  if (touch.wasClicked() && s_voiceStarted) {
    if (voice.isSpeaking()) {
      voice.stop();
      drawScreen("VoiceKit TTS", "Lecture arretee — toucher pour rejouer", String(kPhrase));
    } else if (voice.isReady()) {
      voice.say(kPhrase);
    }
  }
  delay(5);
}
`;

  return [
    { path: 'src/main.cpp', language: 'cpp', content: mainCpp },
    { path: 'include/AppConfig.h', language: 'cpp', content: appConfigH },
  ];
}

// ============================================================================
// 2. STT — VoiceKit-STT
// ============================================================================

function buildSttFiles(clean) {
  const providerEnum = resolveProviderEnum(clean.provider);
  const apiKeyMacro = resolveApiKeyMacro(clean.provider);
  const langEsc = escapeCppString(clean.language);
  const maxDurationMs = clean.maxDurationSec * 1000;

  const appConfigH = `// Parametres exportes depuis VoiceKit Studio — Afficher ce que je dis (STT)
#pragma once

#include <VoiceKit.h>
#include <stdint.h>

static constexpr VoiceProviderType kProvider = ${providerEnum};
static constexpr const char* kLanguage = "${langEsc}";
static constexpr uint32_t kMaxDurationMs = ${maxDurationMs}UL;
`;

  const mainCpp = `// VoiceKit v${VOICEKIT_LIBRARY_VERSION} — Afficher ce que je dis (STT autonome)
// Carte : M5Stack CoreS3 (micro ES7210 integre, ecran paysage 320x240 avec accents UTF-8)
#include <Arduino.h>
#include <M5Unified.h>
#include <VoiceKit.h>
#include "AppConfig.h"

${generateCredentialsHelperSnippet(providerEnum, apiKeyMacro)}
static VoiceKit voice;
static bool s_voiceStarted = false;
static bool s_gotTranscriptThisTurn = false;
static uint32_t s_listenStartedMs = 0;

static void drawWrappedText(const String& text, int x, int y, int maxWidth, int maxLines) {
  M5.Display.setFont(&fonts::DejaVu18);
  M5.Display.setTextColor(TFT_WHITE, TFT_BLACK);

  const int lineHeight = 22;
  int lineIdx = 0;
  String remaining = text;
  remaining.trim();

  while (!remaining.isEmpty() && lineIdx < maxLines) {
    int cut = remaining.length();
    if (M5.Display.textWidth(remaining) > maxWidth) {
      int lastSpace = -1;
      for (int i = 1; i <= (int)remaining.length(); ++i) {
        if (remaining[i - 1] == ' ') lastSpace = i - 1;
        if (M5.Display.textWidth(remaining.substring(0, i)) > maxWidth) {
          cut = (lastSpace > 0) ? lastSpace : (i - 1);
          break;
        }
      }
      if (cut <= 0) cut = 1;
    }
    String line = remaining.substring(0, cut);
    line.trim();
    M5.Display.drawString(line, x, y + lineIdx * lineHeight);
    remaining = remaining.substring(cut);
    remaining.trim();
    lineIdx++;
  }
}

static void showStatus(const char* title, const char* hint, const String& body) {
  M5.Display.fillScreen(TFT_BLACK);
  M5.Display.setFont(&fonts::DejaVu18);
  M5.Display.setTextColor(TFT_GREENYELLOW, TFT_BLACK);
  M5.Display.drawString(title, 12, 10);

  M5.Display.setFont(&fonts::DejaVu12);
  M5.Display.setTextColor(TFT_CYAN, TFT_BLACK);
  M5.Display.drawString(hint, 12, 36);

  drawWrappedText(body, 12, 62, 296, 6);

  M5.Display.drawLine(12, 206, 308, 206, TFT_DARKGREY);
  M5.Display.setFont(&fonts::DejaVu12);
  M5.Display.setTextColor(TFT_LIGHTGREY, TFT_BLACK);
  M5.Display.drawString("Toucher : Demarrer / Terminer", 12, 214);
}

void setup() {
  auto cfg = M5.config();
  cfg.internal_mic = true;
  cfg.internal_spk = true;
  M5.begin(cfg);
  Serial.begin(115200);

  if (!hasValidCredentials()) {
    Serial.println("[STT] Copiez include/secrets.example.h vers include/secrets.h.");
    showStatus(
        "VoiceKit STT",
        "Configuration requise (secrets.h)",
        "Copiez secrets.example.h vers secrets.h et ajoutez Wi-Fi + ${apiKeyMacro}.");
    return;
  }

  showStatus("VoiceKit STT", "Connexion en cours...", "Initialisation du Wi-Fi et du micro CoreS3...");

  VoiceKitConfig vcfg;
  vcfg.provider = kProvider;
  vcfg.apiKey = ${apiKeyMacro};
  vcfg.language = kLanguage;
  vcfg.inputTranscriptionLanguage = kLanguage;
  vcfg.wifiMode = WiFiMode::MANAGED_WIFI;
  vcfg.wifiSSID = WIFI_SSID;
  vcfg.wifiPassword = WIFI_PASSWORD;
  vcfg.muteSpeakerDuringSTT = true;
  vcfg.systemInstruction = VOICEKIT_DEFAULT_STT_INSTRUCTION;

  voice.onReady([]() {
    showStatus("STT Pret", "Micro CoreS3 pret", "Touchez l'ecran pour demarrer la dictee.");
  });

  voice.onListeningStarted([]() {
    s_listenStartedMs = millis();
    s_gotTranscriptThisTurn = false;
    showStatus("Ecoute...", "Parlez puis touchez pour terminer", "Capture audio en cours...");
  });

  voice.onTranscription([](const String& text, bool isFinal) {
    String cleaned = text;
    cleaned.trim();
    Serial.printf("[STT %s] %s\\n", isFinal ? "FINAL" : "INTERIM", cleaned.c_str());
    if (!cleaned.isEmpty()) {
      s_gotTranscriptThisTurn = true;
      showStatus(isFinal ? "Transcription" : "En cours...", kLanguage, cleaned);
    } else if (isFinal && !s_gotTranscriptThisTurn) {
      showStatus("Silence detecte", "Aucune parole detectee", "Touchez l'ecran pour reessayer.");
    }
  });

  voice.onListeningFinished([]() {
    if (!s_gotTranscriptThisTurn && !voice.isTranscribing()) {
      showStatus("Silence detecte", "Aucune parole detectee", "Touchez l'ecran pour reessayer.");
    }
  });

  voice.onError([](const String& err) {
    Serial.printf("[STT] Erreur: %s\\n", err.c_str());
    showStatus("Erreur STT", "Verifiez Wi-Fi et cle API", err);
  });

  s_voiceStarted = voice.begin(vcfg);
}

void loop() {
  M5.update();
  if (s_voiceStarted) {
    voice.update();
  }

  if (s_voiceStarted && voice.isListening() && (millis() - s_listenStartedMs) >= kMaxDurationMs) {
    voice.stopListening();
  }

  auto touch = M5.Touch.getDetail();
  if (touch.wasClicked() && s_voiceStarted) {
    if (voice.isListening()) {
      voice.stopListening();
    } else if (voice.isReady()) {
      voice.listen();
    }
  }
  delay(5);
}
`;

  return [
    { path: 'src/main.cpp', language: 'cpp', content: mainCpp },
    { path: 'include/AppConfig.h', language: 'cpp', content: appConfigH },
  ];
}

// ============================================================================
// 3. Personal Assistant — VoiceKit-Assistant-CoreS3
// ============================================================================

function buildAssistantFiles(clean) {
  const providerEnum = resolveProviderEnum(clean.provider);
  const apiKeyMacro = resolveApiKeyMacro(clean.provider);
  const effectiveInstruction = buildEffectiveAssistantInstruction(clean);

  const appConfigH = `// Parametres exportes depuis VoiceKit Studio — Assistant personnel
#pragma once

#include <VoiceKit.h>
#include <stdint.h>

static constexpr const char* kAssistantName = "${escapeCppString(clean.assistantName)}";
static constexpr VoiceProviderType kProvider = ${providerEnum};
static constexpr const char* kVoice = "${escapeCppString(clean.voice)}";
static constexpr const char* kLanguage = "${escapeCppString(clean.language)}";
static constexpr uint8_t kVolume = ${clean.volume};
static constexpr const char* kStyle = "${escapeCppString(clean.style)}";
static constexpr const char* kTone = "${escapeCppString(clean.tone)}";
static constexpr const char* kAccent = "${escapeCppString(clean.accent)}";
static constexpr const char* kConversationInstruction = "${escapeCppString(effectiveInstruction)}";
`;

  const mainCpp = `// VoiceKit v${VOICEKIT_LIBRARY_VERSION} — Assistant personnel autonome sur CoreS3
// Conversation vocale bidirectionnelle (micro ES7210 + haut-parleur + ecran 320x240)
#include <Arduino.h>
#include <M5Unified.h>
#include <VoiceKit.h>
#include "AppConfig.h"

${generateCredentialsHelperSnippet(providerEnum, apiKeyMacro)}
static VoiceKit voice;
static bool s_voiceStarted = false;

static void drawAssistantScreen(const char* status, const String& body) {
  M5.Display.fillScreen(TFT_BLACK);
  M5.Display.setFont(&fonts::DejaVu18);
  M5.Display.setTextColor(TFT_GREENYELLOW, TFT_BLACK);
  M5.Display.drawString(kAssistantName, 12, 10);

  M5.Display.setFont(&fonts::DejaVu12);
  M5.Display.setTextColor(TFT_CYAN, TFT_BLACK);
  M5.Display.drawString(status, 12, 38);

  M5.Display.setTextColor(TFT_WHITE, TFT_BLACK);
  M5.Display.setCursor(12, 64);
  M5.Display.setTextWrap(true);
  M5.Display.println(body);

  M5.Display.drawLine(12, 206, 308, 206, TFT_DARKGREY);
  M5.Display.setTextColor(TFT_LIGHTGREY, TFT_BLACK);
  M5.Display.drawString("Toucher : Parler / Terminer / STOP", 12, 214);
}

void setup() {
  auto cfg = M5.config();
  cfg.internal_mic = true;
  cfg.internal_spk = true;
  M5.begin(cfg);
  Serial.begin(115200);

  if (!hasValidCredentials()) {
    Serial.println("[Assistant] Copiez include/secrets.example.h vers include/secrets.h.");
    drawAssistantScreen(
        "Configuration requise (secrets.h)",
        "1. Copiez include/secrets.example.h vers include/secrets.h\\n"
        "2. Renseignez WIFI_SSID, WIFI_PASSWORD et ${apiKeyMacro}\\n"
        "3. Lancez Upload depuis PlatformIO.");
    return;
  }

  drawAssistantScreen("Connexion en cours...", "Connexion au Wi-Fi et au service vocal...");

  VoiceKitConfig vcfg;
  vcfg.provider = kProvider;
  vcfg.apiKey = ${apiKeyMacro};
  vcfg.voice = kVoice;
  vcfg.language = kLanguage;
  vcfg.volume = kVolume;
  vcfg.style = kStyle;
  vcfg.tone = kTone;
  vcfg.accent = kAccent;
  vcfg.enableConversation = true;
  vcfg.conversationInstruction = kConversationInstruction;
  vcfg.wifiMode = WiFiMode::MANAGED_WIFI;
  vcfg.wifiSSID = WIFI_SSID;
  vcfg.wifiPassword = WIFI_PASSWORD;

  voice.onReady([]() {
    Serial.println("[Assistant] Pret. Touchez l'ecran pour parler.");
    drawAssistantScreen("Pret", "Touchez l'ecran pour poser une question.");
  });

  voice.onListeningStarted([]() {
    drawAssistantScreen("Ecoute...", "Parlez dans le micro puis touchez l'ecran.");
  });

  voice.onUserText([](const String& text, bool isFinal) {
    if (isFinal) {
      Serial.printf("[Vous] %s\\n", text.c_str());
      drawAssistantScreen("Reflexion...", "Vous : " + text);
    }
  });

  voice.onAssistantText([](const String& text) {
    Serial.printf("[%s] %s\\n", kAssistantName, text.c_str());
    drawAssistantScreen("Reponse", text);
  });

  voice.onError([](const String& err) {
    Serial.printf("[Erreur] %s\\n", err.c_str());
    drawAssistantScreen("Erreur", err);
  });

  s_voiceStarted = voice.begin(vcfg);
}

void loop() {
  M5.update();
  if (s_voiceStarted) {
    voice.update();
  }

  auto touch = M5.Touch.getDetail();
  if (touch.wasClicked() && s_voiceStarted) {
    if (voice.isSpeaking()) {
      voice.stop();
      drawAssistantScreen("Interrompu", "Touchez l'ecran pour parler a nouveau.");
    } else if (voice.isListening()) {
      voice.stopListening();
    } else if (voice.isReady()) {
      voice.listen();
    }
  }
  delay(5);
}
`;

  return [
    { path: 'src/main.cpp', language: 'cpp', content: mainCpp },
    { path: 'include/AppConfig.h', language: 'cpp', content: appConfigH },
  ];
}

// ============================================================================
// 4. Voice Commands — VoiceKit-Commandes
// ============================================================================

function buildVoiceCommandsFiles(clean) {
  const providerEnum = resolveProviderEnum(clean.provider);
  const apiKeyMacro = resolveApiKeyMacro(clean.provider);
  const langEsc = escapeCppString(clean.language);

  const phraseRows = VOICE_COMMAND_PHRASES.map(
    (entry) =>
      `  {"${escapeCppString(entry.phrase)}", "${escapeCppString(entry.command)}", "${escapeCppString(entry.param)}"},`
  ).join('\n');

  const politenessRows = POLITENESS_AFFIXES.map(
    (affix) => `  "${escapeCppString(affix)}",`
  ).join('\n');

  const appConfigH = `// Parametres exportes depuis VoiceKit Studio — Commandes vocales
#pragma once

#include <VoiceKit.h>
#include <stdint.h>

static constexpr VoiceProviderType kProvider = ${providerEnum};
static constexpr const char* kLanguage = "${langEsc}";
static constexpr int kInitialVolume = ${clean.volume};
`;

  const commandesH = `// Grammaire fermee FR/EN des 8 commandes vocales locales autorisees
// Reconnaissance stricte sur phrase complete normalisee (zero faux positif).
#pragma once

#include <Arduino.h>
#include <string>

struct VoiceCommandPhrase {
  const char* phrase;
  const char* command;
  const char* param;
};

struct VoiceCommandMatch {
  bool recognized = false;
  const char* command = "";
  const char* param = "";
};

static constexpr VoiceCommandPhrase kAllowedPhrases[] = {
${phraseRows}
};

static constexpr const char* kPolitenessAffixes[] = {
${politenessRows}
};

static inline bool isAsciiSeparator(unsigned char c) {
  switch (c) {
    case ' ': case '\\t': case '\\r': case '\\n':
    case '\\'': case '\`': case '"':
    case '.': case ',': case '!': case '?': case ';': case ':':
    case '(': case ')': case '[': case ']': case '-': case '/': case '_':
      return true;
    default:
      return false;
  }
}

static inline void appendSpace(std::string& out, bool& lastWasSpace) {
  if (!lastWasSpace) {
    out.push_back(' ');
    lastWasSpace = true;
  }
}

static inline std::string normalizeTranscriptForCommand(const std::string& input) {
  std::string out;
  out.reserve(input.size());
  bool lastWasSpace = true;

  const size_t n = input.size();
  size_t i = 0;
  while (i < n) {
    const unsigned char b0 = static_cast<unsigned char>(input[i]);
    if (b0 < 0x80) {
      if (isAsciiSeparator(b0)) {
        appendSpace(out, lastWasSpace);
      } else if (b0 >= 'A' && b0 <= 'Z') {
        out.push_back(static_cast<char>(b0 + ('a' - 'A')));
        lastWasSpace = false;
      } else {
        out.push_back(static_cast<char>(b0));
        lastWasSpace = false;
      }
      ++i;
      continue;
    }
    if (i + 1 < n) {
      const unsigned char b1 = static_cast<unsigned char>(input[i + 1]);
      if (b0 == 0xC2 && (b1 == 0xA0 || b1 == 0xAB || b1 == 0xBB)) {
        appendSpace(out, lastWasSpace);
        i += 2;
        continue;
      }
      if (b0 == 0xC3) {
        char mapped = 0;
        if ((b1 >= 0x80 && b1 <= 0x85) || (b1 >= 0xA0 && b1 <= 0xA5)) mapped = 'a';
        else if (b1 == 0x87 || b1 == 0xA7) mapped = 'c';
        else if ((b1 >= 0x88 && b1 <= 0x8B) || (b1 >= 0xA8 && b1 <= 0xAB)) mapped = 'e';
        else if ((b1 >= 0x8C && b1 <= 0x8F) || (b1 >= 0xAC && b1 <= 0xAF)) mapped = 'i';
        else if (b1 == 0x91 || b1 == 0xB1) mapped = 'n';
        else if ((b1 >= 0x92 && b1 <= 0x96) || (b1 >= 0xB2 && b1 <= 0xB6)) mapped = 'o';
        else if ((b1 >= 0x99 && b1 <= 0x9C) || (b1 >= 0xB9 && b1 <= 0xBC)) mapped = 'u';
        else if (b1 == 0x9D || b1 == 0xBD || b1 == 0xBF) mapped = 'y';
        if (mapped != 0) {
          out.push_back(mapped);
          lastWasSpace = false;
          i += 2;
          continue;
        }
      }
      if (b0 == 0xC5 && (b1 == 0x92 || b1 == 0x93)) {
        out.append("oe");
        lastWasSpace = false;
        i += 2;
        continue;
      }
    }
    if (i + 2 < n && b0 == 0xE2 && static_cast<unsigned char>(input[i + 1]) == 0x80) {
      const unsigned char b2 = static_cast<unsigned char>(input[i + 2]);
      const bool isTypoSep = (b2 >= 0x80 && b2 <= 0x8B) || (b2 >= 0x90 && b2 <= 0x95) ||
                             (b2 >= 0x98 && b2 <= 0x9F) || (b2 == 0xA6) || (b2 == 0xAF);
      if (isTypoSep) {
        appendSpace(out, lastWasSpace);
        i += 3;
        continue;
      }
    }
    out.push_back(static_cast<char>(b0));
    lastWasSpace = false;
    ++i;
  }

  while (!out.empty() && out.back() == ' ') out.pop_back();
  return out;
}

static inline std::string stripPolitenessAffixes(const std::string& normalized) {
  std::string s = normalized;
  for (const char* affix : kPolitenessAffixes) {
    const std::string prefix = std::string(affix) + " ";
    if (s.size() > prefix.size() && s.compare(0, prefix.size(), prefix) == 0) {
      s.erase(0, prefix.size());
      break;
    }
  }
  for (const char* affix : kPolitenessAffixes) {
    const std::string suffix = std::string(" ") + affix;
    if (s.size() > suffix.size() &&
        s.compare(s.size() - suffix.size(), suffix.size(), suffix) == 0) {
      s.erase(s.size() - suffix.size());
      break;
    }
  }
  return s;
}

static inline VoiceCommandMatch matchVoiceCommand(const String& raw) {
  VoiceCommandMatch out;
  const std::string normalized = normalizeTranscriptForCommand(std::string(raw.c_str()));
  if (normalized.empty()) return out;

  const std::string candidate = stripPolitenessAffixes(normalized);
  for (const auto& entry : kAllowedPhrases) {
    if (candidate == entry.phrase) {
      out.recognized = true;
      out.command = entry.command;
      out.param = entry.param;
      return out;
    }
  }
  return out;
}
`;

  const mainCpp = `// VoiceKit v${VOICEKIT_LIBRARY_VERSION} — Commandes vocales locales securisees (ToolRegistry)
// Mode vocal par micro (avec secrets.h) + mode tactile local (sans cle API) pour tester couleurs/formes.
#include <Arduino.h>
#include <M5Unified.h>
#include <ToolRegistry.h>
#include <VoiceKit.h>
#include <algorithm>
#include "AppConfig.h"
#include "Commandes.h"

${generateCredentialsHelperSnippet(providerEnum, apiKeyMacro)}
static VoiceKit voice;
static ToolRegistry registry;
static int s_volume = kInitialVolume;
static bool s_voiceStarted = false;

static void drawTouchFallbackBar() {
  // Barre tactile locale (sans cle API) clairement distinguee de la commande vocale par micro
  M5.Display.fillRect(0, 184, 320, 56, 0x10A2);
  M5.Display.setFont(&fonts::DejaVu12);
  M5.Display.setTextColor(TFT_LIGHTGREY, 0x10A2);
  M5.Display.drawString("Mode tactile local (sans cle) :", 8, 188);

  const char* labels[6] = {"Rouge", "Bleu", "Vert", "Cercle", "Carre", "Effacer"};
  for (int i = 0; i < 6; ++i) {
    int x = 4 + i * 52;
    M5.Display.fillRoundRect(x, 206, 49, 28, 5, 0x2965);
    M5.Display.setTextColor(TFT_WHITE, 0x2965);
    M5.Display.drawString(labels[i], x + 4, 214);
  }
}

static ToolResult handleScreenColor(const ToolArgs& args) {
  String color = args.getString("color");
  if (color == "red")        M5.Display.fillScreen(TFT_RED);
  else if (color == "blue")  M5.Display.fillScreen(TFT_BLUE);
  else if (color == "green") M5.Display.fillScreen(TFT_DARKGREEN);
  else return ToolResult::invalidArgument("Couleur non autorisee");
  if (!s_voiceStarted) drawTouchFallbackBar();
  return ToolResult::success("Ecran " + color + " affiche.");
}

static ToolResult handleDrawShape(const ToolArgs& args) {
  String shape = args.getString("shape");
  M5.Display.fillScreen(TFT_BLACK);
  if (shape == "circle")      M5.Display.fillCircle(160, 96, 54, TFT_GREENYELLOW);
  else if (shape == "square") M5.Display.fillRect(106, 42, 108, 108, TFT_GREENYELLOW);
  else return ToolResult::invalidArgument("Forme non autorisee");
  if (!s_voiceStarted) drawTouchFallbackBar();
  return ToolResult::success("Forme " + shape + " affichee.");
}

static ToolResult handleClearScreen(const ToolArgs&) {
  M5.Display.fillScreen(TFT_BLACK);
  if (!s_voiceStarted) drawTouchFallbackBar();
  return ToolResult::success("Ecran efface.");
}

static ToolResult handleAdjustVolume(const ToolArgs& args) {
  String direction = args.getString("direction");
  if (direction == "up")        s_volume = std::min(100, s_volume + 15);
  else if (direction == "down") s_volume = std::max(0, s_volume - 15);
  else return ToolResult::invalidArgument("Direction de volume non autorisee");
  if (s_voiceStarted) {
    voice.setVolume(static_cast<uint8_t>(s_volume));
  }
  return ToolResult::success("Volume regle a " + String(s_volume) + " %.");
}

static bool dispatchCommand(const String& raw) {
  const VoiceCommandMatch match = matchVoiceCommand(raw);
  if (!match.recognized) {
    Serial.printf("[CMD] Commande rejetee (aucune action) : %s\\n", raw.c_str());
    return false;
  }

  ToolArgs args;
  const String cmd(match.command);
  if (cmd == "set_screen_color") {
    args.set("color", String(match.param));
    registry.execute("set_screen_color", args);
  } else if (cmd == "draw_shape") {
    args.set("shape", String(match.param));
    registry.execute("draw_shape", args);
  } else if (cmd == "clear_screen") {
    registry.execute("clear_screen");
  } else if (cmd == "adjust_volume") {
    args.set("direction", String(match.param));
    registry.execute("adjust_volume", args);
  } else {
    return false;
  }
  return true;
}

static void handleOfflineTouch(int x, int y) {
  if (y < 184) return;
  int idx = (x - 4) / 52;
  ToolArgs args;
  if (idx == 0) { args.set("color", "red");   registry.execute("set_screen_color", args); }
  else if (idx == 1) { args.set("color", "blue");  registry.execute("set_screen_color", args); }
  else if (idx == 2) { args.set("color", "green"); registry.execute("set_screen_color", args); }
  else if (idx == 3) { args.set("shape", "circle"); registry.execute("draw_shape", args); }
  else if (idx == 4) { args.set("shape", "square"); registry.execute("draw_shape", args); }
  else if (idx == 5) { registry.execute("clear_screen"); }
}

void setup() {
  auto cfg = M5.config();
  cfg.internal_mic = true;
  cfg.internal_spk = true;
  M5.begin(cfg);
  Serial.begin(115200);

  registry.registerTool("set_screen_color", "Change la couleur de l'ecran", handleScreenColor,
                        {ToolParam("color", ToolParamType::STRING, true, "red, blue, green")},
                        ToolSecurityPolicy::WRITE);
  registry.registerTool("draw_shape", "Dessine une forme simple", handleDrawShape,
                        {ToolParam("shape", ToolParamType::STRING, true, "circle, square")},
                        ToolSecurityPolicy::WRITE);
  registry.registerTool("clear_screen", "Efface l'ecran", handleClearScreen,
                        {}, ToolSecurityPolicy::WRITE);
  registry.registerTool("adjust_volume", "Ajuste le volume local", handleAdjustVolume,
                        {ToolParam("direction", ToolParamType::STRING, true, "up, down")},
                        ToolSecurityPolicy::WRITE);

  if (!hasValidCredentials()) {
    Serial.println("[CMD] Mode tactile local actif (ajoutez include/secrets.h pour le micro).");
    M5.Display.fillScreen(TFT_BLACK);
    M5.Display.setFont(&fonts::DejaVu18);
    M5.Display.setTextColor(TFT_GREENYELLOW, TFT_BLACK);
    M5.Display.drawString("Commandes locales", 12, 12);
    M5.Display.setFont(&fonts::DejaVu12);
    M5.Display.setTextColor(TFT_WHITE, TFT_BLACK);
    M5.Display.setCursor(12, 46);
    M5.Display.setTextWrap(true);
    M5.Display.println("Micro desactive (include/secrets.h manquant).\\nTestez les actions ci-dessous ou ajoutez vos cles pour la voix.");
    drawTouchFallbackBar();
    return;
  }

  M5.Display.fillScreen(TFT_BLACK);
  M5.Display.setFont(&fonts::DejaVu18);
  M5.Display.setTextColor(TFT_GREENYELLOW, TFT_BLACK);
  M5.Display.drawString("Commandes vocales", 12, 14);
  M5.Display.setFont(&fonts::DejaVu12);
  M5.Display.setTextColor(TFT_WHITE, TFT_BLACK);
  M5.Display.drawString("Connexion Wi-Fi et micro...", 12, 48);

  VoiceKitConfig vcfg;
  vcfg.provider = kProvider;
  vcfg.apiKey = ${apiKeyMacro};
  vcfg.language = kLanguage;
  vcfg.inputTranscriptionLanguage = kLanguage;
  vcfg.volume = static_cast<uint8_t>(s_volume);
  vcfg.wifiMode = WiFiMode::MANAGED_WIFI;
  vcfg.wifiSSID = WIFI_SSID;
  vcfg.wifiPassword = WIFI_PASSWORD;
  vcfg.muteSpeakerDuringSTT = true;
  vcfg.systemInstruction = VOICEKIT_DEFAULT_STT_INSTRUCTION;

  voice.onReady([]() {
    M5.Display.fillScreen(TFT_BLACK);
    M5.Display.setFont(&fonts::DejaVu18);
    M5.Display.setTextColor(TFT_GREENYELLOW, TFT_BLACK);
    M5.Display.drawString("Commandes pretes", 12, 14);
    M5.Display.setFont(&fonts::DejaVu12);
    M5.Display.setTextColor(TFT_WHITE, TFT_BLACK);
    M5.Display.drawString("Touchez pour dicter une commande.", 12, 48);
  });

  voice.onTranscription([](const String& text, bool isFinal) {
    if (isFinal) {
      Serial.printf("[CMD] Entendu: %s\\n", text.c_str());
      dispatchCommand(text);
    }
  });

  s_voiceStarted = voice.begin(vcfg);
}

void loop() {
  M5.update();
  if (s_voiceStarted) {
    voice.update();
  }
  registry.update();

  auto touch = M5.Touch.getDetail();
  if (touch.wasClicked()) {
    if (!s_voiceStarted) {
      handleOfflineTouch(touch.x, touch.y);
    } else if (voice.isListening()) {
      voice.stopListening();
    } else if (voice.isReady()) {
      voice.listen();
    }
  }
  delay(5);
}
`;

  return [
    { path: 'src/main.cpp', language: 'cpp', content: mainCpp },
    { path: 'include/AppConfig.h', language: 'cpp', content: appConfigH },
    { path: 'include/Commandes.h', language: 'cpp', content: commandesH },
  ];
}

// ============================================================================
// 5. Interactive Quiz — VoiceKit-Quiz
// ============================================================================

function buildQuizFiles(clean) {
  const providerEnum = resolveProviderEnum(clean.provider);
  const apiKeyMacro = resolveApiKeyMacro(clean.provider);
  const useEnText = String(clean.language || 'fr-CH').toLowerCase().startsWith('en');
  const langKey = useEnText ? 'en' : 'fr';
  const topicTitle = clean.topicTitle?.[langKey] || clean.topic;
  const questions = Array.isArray(clean.questions) && clean.questions.length > 0
    ? clean.questions
    : FALLBACK_QUIZ_CATALOG.topics[0].questions;

  const questionRows = questions
    .map((q) => {
      const prompt = escapeCppString(q.text?.[langKey] || q.text?.fr || '');
      const a0 = escapeCppString(q.answers?.[0]?.[langKey] || q.answers?.[0]?.fr || 'A');
      const a1 = escapeCppString(q.answers?.[1]?.[langKey] || q.answers?.[1]?.fr || 'B');
      const a2 = escapeCppString(q.answers?.[2]?.[langKey] || q.answers?.[2]?.fr || 'C');
      const correct = Number.isInteger(q.correctIndex) ? Math.max(0, Math.min(2, q.correctIndex)) : 0;
      return `  {"${prompt}", {"${a0}", "${a1}", "${a2}"}, ${correct}},`;
    })
    .join('\n');

  const appConfigH = `// Parametres exportes depuis VoiceKit Studio — Quiz interactif
#pragma once

#include <VoiceKit.h>
#include <stdint.h>

static constexpr const char* kQuizTopicId = "${escapeCppString(clean.topic)}";
static constexpr const char* kQuizTopicTitle = "${escapeCppString(topicTitle)}";
static constexpr const char* kQuizLanguage = "${escapeCppString(clean.language)}";
static constexpr int kQuizQuestionCount = ${clean.questionCount};
static constexpr bool kQuizVoiceEnabled = ${clean.voiceEnabled ? 'true' : 'false'};
static constexpr bool kQuizRandomOrder = ${clean.randomOrder ? 'true' : 'false'};
static constexpr bool kQuizImmediateFeedback = ${clean.feedback === 'immediate' ? 'true' : 'false'};
static constexpr VoiceProviderType kProvider = ${providerEnum};
static constexpr uint8_t kVolume = ${clean.volume};
`;

  const quizDataH = `// Questions locales du theme selectionne (${escapeCppString(topicTitle)})
#pragma once

struct QuizQuestion {
  const char* prompt;
  const char* choices[3];
  int correctIndex;
};

static const QuizQuestion kQuizPool[] = {
${questionRows}
};

static constexpr int kQuizPoolSize = static_cast<int>(sizeof(kQuizPool) / sizeof(kQuizPool[0]));
`;

  const mainCpp = `// VoiceKit v${VOICEKIT_LIBRARY_VERSION} — Quiz interactif autonome sur M5Stack CoreS3
// Fonctionne 100 % hors ligne en mode tactile A/B/C. Lecture vocale optionnelle si secrets.h est renseigne.
#include <Arduino.h>
#include <M5Unified.h>
#include <VoiceKit.h>
#include <algorithm>
#include "AppConfig.h"
#include "QuizData.h"

${generateCredentialsHelperSnippet(providerEnum, apiKeyMacro)}
static VoiceKit voice;
static bool s_voiceStarted = false;
static bool s_voiceReady = false;

static int s_order[kQuizPoolSize];
static int s_sessionCount = 0;
static int s_current = 0;
static int s_score = 0;
static bool s_showingFeedback = false;
static int s_lastPicked = -1;
static bool s_finished = false;

static void startNewGame() {
  for (int i = 0; i < kQuizPoolSize; ++i) {
    s_order[i] = i;
  }
  if (kQuizRandomOrder && kQuizPoolSize > 1) {
    randomSeed(static_cast<uint32_t>(esp_random()));
    for (int i = kQuizPoolSize - 1; i > 0; --i) {
      int j = static_cast<int>(random(0, i + 1));
      std::swap(s_order[i], s_order[j]);
    }
  }
  s_sessionCount = std::max(1, std::min(kQuizQuestionCount, kQuizPoolSize));
  s_current = 0;
  s_score = 0;
  s_showingFeedback = false;
  s_lastPicked = -1;
  s_finished = false;
}

static void drawQuestionScreen() {
  M5.Display.fillScreen(TFT_BLACK);
  M5.Display.setFont(&fonts::DejaVu12);

  if (s_finished) {
    M5.Display.setTextColor(TFT_GREENYELLOW, TFT_BLACK);
    M5.Display.setFont(&fonts::DejaVu18);
    M5.Display.drawString("${useEnText ? 'Final Score' : 'Score final'}", 16, 24);
    M5.Display.setTextColor(TFT_WHITE, TFT_BLACK);
    M5.Display.drawString(String(s_score) + " / " + String(s_sessionCount), 16, 62);
    M5.Display.setFont(&fonts::DejaVu12);
    M5.Display.drawString(kQuizTopicTitle, 16, 102);

    M5.Display.fillRoundRect(40, 156, 240, 48, 10, TFT_GREENYELLOW);
    M5.Display.setTextColor(TFT_BLACK, TFT_GREENYELLOW);
    M5.Display.setFont(&fonts::DejaVu18);
    M5.Display.drawString("${useEnText ? 'Play again' : 'Nouvelle partie'}", 82, 170);
    return;
  }

  const QuizQuestion& q = kQuizPool[s_order[s_current]];
  M5.Display.setTextColor(TFT_CYAN, TFT_BLACK);
  M5.Display.drawString(
      String(kQuizTopicTitle) + "  (" + String(s_current + 1) + "/" + String(s_sessionCount) + ")",
      12, 8);

  M5.Display.setTextColor(TFT_WHITE, TFT_BLACK);
  M5.Display.setCursor(12, 28);
  M5.Display.setTextWrap(true);
  M5.Display.println(q.prompt);

  const char* letters[3] = {"A. ", "B. ", "C. "};
  for (int i = 0; i < 3; ++i) {
    int y = 78 + i * 48;
    uint16_t bg = 0x2104;
    if (s_showingFeedback) {
      if (i == q.correctIndex) bg = TFT_DARKGREEN;
      else if (i == s_lastPicked) bg = TFT_MAROON;
    }
    M5.Display.fillRoundRect(12, y, 296, 40, 8, bg);
    M5.Display.setTextColor(TFT_WHITE, bg);
    M5.Display.drawString(String(letters[i]) + q.choices[i], 22, y + 13);
  }

  if (s_showingFeedback) {
    M5.Display.setTextColor(TFT_GREENYELLOW, TFT_BLACK);
    M5.Display.drawString("${useEnText ? 'Tap to continue' : 'Touchez pour continuer'}", 12, 224);
  } else if (kQuizVoiceEnabled && s_voiceReady) {
    voice.say(q.prompt);
  }
}

void setup() {
  auto cfg = M5.config();
  cfg.internal_spk = true;
  M5.begin(cfg);
  Serial.begin(115200);

  startNewGame();
  drawQuestionScreen();

  if (kQuizVoiceEnabled && hasValidCredentials()) {
    VoiceKitConfig vcfg;
    vcfg.provider = kProvider;
    vcfg.apiKey = ${apiKeyMacro};
    vcfg.language = kQuizLanguage;
    vcfg.volume = kVolume;
    vcfg.wifiMode = WiFiMode::MANAGED_WIFI;
    vcfg.wifiSSID = WIFI_SSID;
    vcfg.wifiPassword = WIFI_PASSWORD;
    vcfg.systemInstruction = VOICEKIT_DEFAULT_TTS_INSTRUCTION;

    voice.onReady([]() {
      s_voiceReady = true;
      if (!s_finished && !s_showingFeedback) {
        voice.say(kQuizPool[s_order[s_current]].prompt);
      }
    });
    s_voiceStarted = voice.begin(vcfg);
  } else {
    Serial.println("[Quiz] Mode tactile hors ligne actif.");
  }
}

void loop() {
  M5.update();
  if (s_voiceStarted) {
    voice.update();
  }

  auto t = M5.Touch.getDetail();
  if (t.wasClicked()) {
    if (s_finished) {
      startNewGame();
      drawQuestionScreen();
    } else if (s_showingFeedback) {
      s_showingFeedback = false;
      s_lastPicked = -1;
      s_current++;
      if (s_current >= s_sessionCount) s_finished = true;
      drawQuestionScreen();
    } else if (t.y >= 78 && t.y < 222) {
      int choice = (t.y - 78) / 48;
      if (choice >= 0 && choice < 3) {
        s_lastPicked = choice;
        if (choice == kQuizPool[s_order[s_current]].correctIndex) {
          s_score++;
        }
        if (kQuizImmediateFeedback) {
          s_showingFeedback = true;
        } else {
          s_current++;
          if (s_current >= s_sessionCount) s_finished = true;
        }
        drawQuestionScreen();
      }
    }
  }
  delay(5);
}
`;

  return [
    { path: 'src/main.cpp', language: 'cpp', content: mainCpp },
    { path: 'include/AppConfig.h', language: 'cpp', content: appConfigH },
    { path: 'include/QuizData.h', language: 'cpp', content: quizDataH },
  ];
}

// ============================================================================
// README.md générateur bilingue FR / EN
// ============================================================================

function buildReadmeMd({
  appId,
  rootDir,
  title,
  subtitle,
  clean,
  summaryItems,
  isEnglish,
  officialPath,
  githubUrl,
}) {
  const providerName = providerLabel(clean.provider);
  const keyMacro = resolveApiKeyMacro(clean.provider);
  const summaryBullets = summaryItems.map((it) => `- **${it.label}** : ${it.value}`).join('\n');

  const isQuiz = appId === INTERACTIVE_QUIZ_APP_ID;
  const isCommands = appId === VOICE_COMMANDS_APP_ID;
  const hasPersonalText = appId === TTS_EXAMPLE_APP_ID || appId === PERSONAL_ASSISTANT_APP_ID;

  if (isEnglish) {
    const gestureEn = {
      [TTS_EXAMPLE_APP_ID]:
        'At startup, the CoreS3 speaks your exported text once automatically. Tap the screen to stop playback or replay the sentence.',
      [STT_EXAMPLE_APP_ID]:
        'Tap the screen to start dictation into the built-in CoreS3 microphone, speak clearly, then tap again to finish (or wait for the max duration).',
      [PERSONAL_ASSISTANT_APP_ID]:
        'Tap the screen to speak, tap again to send your question, and tap during the reply to stop playback immediately.',
      [VOICE_COMMANDS_APP_ID]:
        'Without secrets.h, use the bottom touch bar (Red, Blue, Green, Circle, Square, Clear) to test local actions offline. With secrets.h, tap the screen and speak one of the 8 allowed commands.',
      [INTERACTIVE_QUIZ_APP_ID]:
        'Tap answer A, B, or C directly on the CoreS3 screen. Score is computed locally on the device. Tap Play again at the end.',
    }[appId];

    const offlineNoteEn = isQuiz
      ? 'This quiz works **100% offline** in touch mode (no Wi-Fi or API key required), even if voice playback was enabled in Studio. Voice reading activates automatically only when `include/secrets.h` contains valid Wi-Fi and API credentials.'
      : isCommands
      ? 'Without `include/secrets.h`, a **local touch mode** lets you test screen colors and shapes offline. Microphone voice recognition (STT) requires Wi-Fi and a valid API key in `include/secrets.h`.'
      : 'This project compiles without `include/secrets.h`, but requires a 2.4 GHz Wi-Fi connection and a valid API key in `include/secrets.h` to use cloud voice services.';

    const privacyEn = hasPersonalText
      ? '\n> **Privacy notice:** Your exported text or custom instructions are stored in `include/AppConfig.h`. Review this file before sharing the project publicly.\n'
      : '';

    return `# ${title} — Standalone PlatformIO Project

${subtitle}

Generated by **VoiceKit Studio v0.7.2** for **M5Stack CoreS3** (ESP32-S3, Arduino C++17, VoiceKit v${VOICEKIT_LIBRARY_VERSION}).

## Exported Configuration

${summaryBullets}
${privacyEn}
## Prerequisites

- **VS Code** with the **PlatformIO IDE** extension installed
- **Git** and an **Internet connection** on the first build (PlatformIO automatically downloads \`espressif32@6.9.0\`, \`M5CoreS3@1.0.0\`, \`M5Unified@0.2.23\`, \`ArduinoJson@7.2.1\`, and \`VoiceKit v${VOICEKIT_LIBRARY_VERSION}\`)
- **M5Stack CoreS3** connected over USB-C (only required for Upload, not for Build)

## 1. Extract and Open

1. Unzip \`${rootDir}.zip\`.
2. Open the \`${rootDir}\` folder directly in VS Code (**File → Open Folder…**). This folder contains \`platformio.ini\` at its root.

## 2. First Build (No API Key Required)

Run **PlatformIO: Build** (checkmark icon in the VS Code status bar).
The first build compiles out of the box using \`include/secrets.example.h\` as a safe fallback — no credentials are sent to any online service.

CLI equivalent:

\`\`\`bash
pio run
\`\`\`

## 3. Configure Credentials (for Voice Features)

${offlineNoteEn}

1. Copy \`include/secrets.example.h\` to \`include/secrets.h\`.
2. Fill in:
   - \`WIFI_SSID\` (2.4 GHz network)
   - \`WIFI_PASSWORD\`
   - \`${keyMacro}\` (selected provider: **${providerName}**)
3. Never share or commit \`include/secrets.h\` (already ignored by \`.gitignore\`).

> **AI service usage:** Cloud voice calls (${providerName}) may incur API usage fees billed by your provider.

## 4. Upload to Your CoreS3

> **Important:** Downloading and building do not modify your CoreS3. **Uploading this project replaces the VoiceKit Studio firmware** on the board. If you want to keep your Studio test board intact, use a second CoreS3.

1. Close the serial connection in VoiceKit Studio (or close the browser tab) so the USB port is free.
2. Run **PlatformIO: Upload** (or \`pio run -t upload\`).
3. Optional serial monitor at 115200 baud: \`pio device monitor\`.

## 5. Expected Result on CoreS3

${gestureEn}

## Troubleshooting

- **USB port busy:** Disconnect the CoreS3 in VoiceKit Studio before running Upload.
- **No Wi-Fi connection:** CoreS3 only supports 2.4 GHz Wi-Fi networks.
- **API error:** Verify \`${keyMacro}\` in \`include/secrets.h\` and check your ${providerName} quota.
- **Return to VoiceKit Studio firmware:** Open VoiceKit Studio and click **Install & Recovery** in the top header to re-flash the generic Studio firmware at any time.

## Reference & License

- Reference example on GitHub (generic, before your Studio settings): [${officialPath}](${githubUrl})
- Generated from VoiceKit Studio (MIT License, CalmTechnology) using VoiceKit v${VOICEKIT_LIBRARY_VERSION}.
`;
  }

  // French README.md
  const gestureFr = {
    [TTS_EXAMPLE_APP_ID]:
      'Au démarrage, le CoreS3 prononce automatiquement votre phrase une première fois. Touchez l’écran pour interrompre la lecture (STOP) ou la rejouer.',
    [STT_EXAMPLE_APP_ID]:
      'Touchez l’écran pour démarrer la dictée sur le microphone intégré du CoreS3, parlez distinctement, puis touchez à nouveau pour terminer (ou attendez la durée maximale).',
    [PERSONAL_ASSISTANT_APP_ID]:
      'Touchez l’écran pour parler, touchez à nouveau pour envoyer votre question, et touchez pendant la réponse pour l’interrompre immédiatement.',
    [VOICE_COMMANDS_APP_ID]:
      'Sans `secrets.h`, utilisez la barre tactile en bas de l’écran (Rouge, Bleu, Vert, Cercle, Carré, Effacer) pour tester les actions locales hors ligne. Avec `secrets.h`, touchez l’écran et prononcez une des 8 commandes autorisées.',
    [INTERACTIVE_QUIZ_APP_ID]:
      'Touchez directement la réponse A, B ou C sur l’écran du CoreS3. Le score est calculé localement. Touchez « Nouvelle partie » à la fin.',
  }[appId];

  const offlineNoteFr = isQuiz
    ? 'Ce quiz fonctionne **100 % hors ligne** en mode tactile (aucun Wi-Fi ni clé API requis), même si la lecture vocale a été activée dans Studio. La lecture des questions s’active automatiquement uniquement si `include/secrets.h` contient un Wi-Fi et une clé API valides.'
    : isCommands
    ? 'Sans `include/secrets.h`, un **mode tactile local** permet de tester les couleurs et les formes sur l’écran hors ligne. La commande vocale par microphone (STT) nécessite le Wi-Fi et une clé API valide dans `include/secrets.h`.'
    : 'Ce projet compile tel quel sans `include/secrets.h`, mais nécessite un réseau Wi-Fi 2,4 GHz et une clé API valide dans `include/secrets.h` pour utiliser le service vocal en ligne.';

  const privacyFr = hasPersonalText
    ? '\n> **Confidentialité :** Votre texte personnalisé ou vos instructions sont enregistrés dans `include/AppConfig.h`. Relisez ce fichier avant de partager le projet.\n'
    : '';

  return `# ${title} — Projet PlatformIO autonome

${subtitle}

Généré par **VoiceKit Studio v0.7.2** pour **M5Stack CoreS3** (ESP32-S3, Arduino C++17, VoiceKit v${VOICEKIT_LIBRARY_VERSION}).

## Paramètres exportés

${summaryBullets}
${privacyFr}
## Prérequis

- **VS Code** avec l’extension **PlatformIO IDE**
- **Git** et une **connexion Internet** lors du premier Build (PlatformIO télécharge automatiquement \`espressif32@6.9.0\`, \`M5CoreS3@1.0.0\`, \`M5Unified@0.2.23\`, \`ArduinoJson@7.2.1\` et \`VoiceKit v${VOICEKIT_LIBRARY_VERSION}\`)
- Un **M5Stack CoreS3** connecté en USB-C (uniquement pour téléverser, inutile pour compiler)

## 1. Extraction et ouverture

1. Décompressez l’archive \`${rootDir}.zip\`.
2. Ouvrez directement le dossier \`${rootDir}\` dans VS Code (**Fichier → Ouvrir le dossier…**). Ce dossier contient \`platformio.ini\` à sa racine.

## 2. Premier Build (sans clé API)

Lancez **PlatformIO : Build** (icône coche dans la barre inférieure de VS Code).
La compilation réussit telle quelle en utilisant \`include/secrets.example.h\` comme repli sûr — aucune donnée factice n’est envoyée aux services en ligne.

Commande CLI équivalente :

\`\`\`bash
pio run
\`\`\`

## 3. Renseigner vos identifiants (pour l’usage vocal)

${offlineNoteFr}

1. Copiez \`include/secrets.example.h\` vers \`include/secrets.h\`.
2. Renseignez les champs suivants :
   - \`WIFI_SSID\` (réseau Wi-Fi 2,4 GHz)
   - \`WIFI_PASSWORD\`
   - \`${keyMacro}\` (fournisseur choisi : **${providerName}**)
3. Ne partagez jamais \`include/secrets.h\` (exclu par \`.gitignore\`).

> **Coûts IA :** Les appels vocaux en ligne (${providerName}) peuvent entraîner des frais selon votre contrat fournisseur.

## 4. Téléverser sur le CoreS3

> **Important :** Le téléchargement et la compilation ne modifient pas votre CoreS3. **Téléverser ce projet remplace le firmware VoiceKit Studio** présent sur la carte. Utilisez de préférence un second CoreS3 pour vos essais autonomes.

1. Fermez le port série dans VoiceKit Studio (déconnectez la carte ou fermez l’onglet) avant de téléverser.
2. Lancez **PlatformIO : Upload** (ou \`pio run -t upload\`).
3. Moniteur série optionnel (115200 bauds) : \`pio device monitor\`.

## 5. Résultat attendu sur le CoreS3

${gestureFr}

## Dépannage

- **Port série occupé :** Déconnectez le CoreS3 dans VoiceKit Studio avant de lancer Upload.
- **Échec Wi-Fi :** Le CoreS3 utilise uniquement les réseaux Wi-Fi 2,4 GHz.
- **Erreur fournisseur IA :** Vérifiez \`${keyMacro}\` dans \`include/secrets.h\` ainsi que votre quota ${providerName}.
- **Revenir au firmware générique VoiceKit Studio :** Ouvrez VoiceKit Studio et cliquez sur **Installation & récupération** dans la barre supérieure pour réinstaller le firmware générique à tout moment.

## Référence et licence

- Exemple de référence générique sur GitHub (avant personnalisation Studio) : [${officialPath}](${githubUrl})
- Généré par VoiceKit Studio (licence MIT, CalmTechnology) avec VoiceKit v${VOICEKIT_LIBRARY_VERSION}.
`;
}

// ============================================================================
// Modèle commun de projet autonome
// ============================================================================

export function buildStandaloneProject(appId, rawParams = {}, options = {}) {
  const isEnglish = Boolean(options.isEnglish);
  const clean = sanitizeProjectParams(appId, rawParams, {
    isEnglish,
    quizCatalog: options.quizCatalog,
  });

  const rootDir = PROJECT_ARCHIVE_MAP[appId] || PROJECT_ARCHIVE_MAP[PERSONAL_ASSISTANT_APP_ID];
  const archiveName = `${rootDir}.zip`;

  let icon = 'assistant';
  let title = '';
  let subtitle = '';
  let officialPath = 'examples/MinimalConversation/src/main.cpp';
  let githubUrl = `${VOICEKIT_GITHUB_BASE}/tree/main/examples/MinimalConversation`;
  let summaryItems = [];
  let functions = [];
  let appFiles = [];
  let firstResult = '';
  let prerequisitesHint = '';
  let privacyNote = '';
  let offlineNote = '';

  if (appId === TTS_EXAMPLE_APP_ID) {
    icon = 'tts';
    title = isEnglish ? 'Make CoreS3 speak' : 'Faire parler le CoreS3';
    subtitle = isEnglish
      ? 'Your CoreS3 speaks your text aloud and lets you replay or stop with a touch.'
      : 'Votre CoreS3 prononce votre texte à voix haute et permet de le rejouer ou de l’arrêter au toucher.';
    officialPath = 'examples/MinimalTTS/src/main.cpp';
    githubUrl = `${VOICEKIT_GITHUB_BASE}/tree/main/examples/MinimalTTS`;
    summaryItems = [
      { label: isEnglish ? 'Provider' : 'Fournisseur', value: providerLabel(clean.provider) },
      { label: isEnglish ? 'Voice' : 'Voix', value: formatVoiceLabel(clean.voice) },
      { label: isEnglish ? 'Language' : 'Langue', value: resolveLanguageLabel(clean.language, isEnglish) },
      { label: isEnglish ? 'Volume' : 'Volume', value: `${clean.volume} %` },
      { label: isEnglish ? 'Text' : 'Texte', value: `« ${cleanSingleLine(clean.text, 72)} »` },
    ];
    prerequisitesHint = isEnglish
      ? 'Compiles out of the box in VS Code + PlatformIO. Add Wi-Fi and API key in include/secrets.h before uploading.'
      : 'Compile tel quel dans VS Code + PlatformIO. Ajoutez Wi-Fi et clé API dans include/secrets.h pour l’écoute vocale.';
    privacyNote = isEnglish
      ? 'Your custom text is exported inside include/AppConfig.h. Review it before sharing the project.'
      : 'Votre texte saisi est inclus dans include/AppConfig.h. Relisez-le avant de partager le projet.';
    firstResult = isEnglish
      ? 'After Upload, the CoreS3 speaks your sentence once. Tap the screen to stop or replay.'
      : 'Après Upload, le CoreS3 prononce votre phrase une fois. Touchez l’écran pour arrêter ou rejouer.';
    functions = isEnglish
      ? [
          { name: 'voice.begin(vcfg)', detail: 'Connects to Wi-Fi, prepares the CoreS3 speaker, and opens the voice service.' },
          { name: 'voice.say(kPhrase)', detail: 'Speaks the exported sentence with your chosen voice, language, and volume.' },
          { name: 'voice.stop()', detail: 'Stops speech immediately when you tap the screen.' },
          { name: 'voice.update()', detail: 'Keeps audio streaming and touch controls responsive inside loop().' },
        ]
      : [
          { name: 'voice.begin(vcfg)', detail: 'Connecte le Wi-Fi, prépare le haut-parleur du CoreS3 et ouvre le service vocal.' },
          { name: 'voice.say(kPhrase)', detail: 'Prononce la phrase exportée avec votre voix, votre langue et votre volume.' },
          { name: 'voice.stop()', detail: 'Interrompt immédiatement la lecture lorsque vous touchez l’écran.' },
          { name: 'voice.update()', detail: 'Maintient la lecture audio et l’écran réactifs dans loop().' },
        ];
    appFiles = buildTtsFiles(clean);
  } else if (appId === STT_EXAMPLE_APP_ID) {
    icon = 'stt';
    title = isEnglish ? 'Show what I say' : 'Afficher ce que je dis';
    subtitle = isEnglish
      ? 'Your CoreS3 listens with its built-in microphone and displays your transcription with accents.'
      : 'Votre CoreS3 écoute avec son microphone intégré et affiche votre transcription lisible avec accents.';
    officialPath = 'examples/MinimalSTT/src/main.cpp';
    githubUrl = `${VOICEKIT_GITHUB_BASE}/tree/main/examples/MinimalSTT`;
    summaryItems = [
      { label: isEnglish ? 'Provider' : 'Fournisseur', value: providerLabel(clean.provider) },
      { label: isEnglish ? 'Language' : 'Langue', value: resolveLanguageLabel(clean.language, isEnglish) },
      { label: isEnglish ? 'Max duration' : 'Durée maximale', value: `${clean.maxDurationSec} s` },
    ];
    prerequisitesHint = isEnglish
      ? 'Compiles out of the box in VS Code + PlatformIO. Add Wi-Fi and API key in include/secrets.h before uploading.'
      : 'Compile tel quel dans VS Code + PlatformIO. Ajoutez Wi-Fi et clé API dans include/secrets.h pour dicter.';
    firstResult = isEnglish
      ? 'Tap the CoreS3 screen, speak into the microphone, then tap again to display the transcription.'
      : 'Touchez l’écran du CoreS3, parlez dans le micro, puis touchez à nouveau pour afficher la transcription.';
    functions = isEnglish
      ? [
          { name: 'voice.listen()', detail: 'Starts recording from the CoreS3 built-in microphone.' },
          { name: 'voice.stopListening()', detail: 'Ends recording and requests the final transcription.' },
          { name: 'voice.onTranscription()', detail: 'Displays the transcribed text with accented characters and handles silence.' },
          { name: 'voice.update()', detail: 'Processes audio capture and network responses without blocking the screen.' },
        ]
      : [
          { name: 'voice.listen()', detail: 'Démarre la capture audio sur le microphone intégré du CoreS3.' },
          { name: 'voice.stopListening()', detail: 'Termine la dictée et demande la transcription finale.' },
          { name: 'voice.onTranscription()', detail: 'Affiche le texte transcrit avec accents et signale le silence.' },
          { name: 'voice.update()', detail: 'Traite la capture audio et les réponses réseau sans bloquer l’écran.' },
        ];
    appFiles = buildSttFiles(clean);
  } else if (appId === VOICE_COMMANDS_APP_ID) {
    icon = 'commands';
    title = isEnglish ? 'Voice Commands' : 'Commandes vocales';
    subtitle = isEnglish
      ? 'Your CoreS3 recognizes 8 allowed voice commands and runs safe local actions on screen and volume.'
      : 'Votre CoreS3 reconnaît 8 commandes vocales autorisées et exécute des actions locales sûres sur l’écran et le volume.';
    officialPath = 'examples/LocalToolRegistryDemo/src/main.cpp';
    githubUrl = `${VOICEKIT_GITHUB_BASE}/tree/main/examples/LocalToolRegistryDemo`;
    summaryItems = [
      { label: isEnglish ? 'Provider' : 'Fournisseur', value: providerLabel(clean.provider) },
      { label: isEnglish ? 'Language' : 'Langue', value: resolveLanguageLabel(clean.language, isEnglish) },
      { label: isEnglish ? 'Volume' : 'Volume', value: `${clean.volume} %` },
      { label: isEnglish ? 'Local actions' : 'Actions locales', value: isEnglish ? '8 closed FR/EN commands' : '8 commandes fermées FR/EN' },
    ];
    prerequisitesHint = isEnglish
      ? 'Compiles out of the box. Includes a local touch demo without API key; add include/secrets.h for microphone commands.'
      : 'Compile tel quel. Inclut un mode tactile local sans clé ; ajoutez include/secrets.h pour les commandes par micro.';
    offlineNote = isEnglish
      ? 'Without secrets.h, a local touch bar lets you test colors and shapes offline. Voice recognition requires Wi-Fi and an API key.'
      : 'Sans secrets.h, un mode tactile local permet de tester les couleurs et les formes hors ligne. La reconnaissance vocale nécessite Wi-Fi et clé API.';
    firstResult = isEnglish
      ? 'Without secrets.h, tap Red/Blue/Circle on the bottom bar. With secrets.h, tap the screen and say “Show a blue screen”.'
      : 'Sans secrets.h, testez Rouge/Bleu/Cercle en bas de l’écran. Avec secrets.h, touchez et dites « Affiche un écran bleu ».';
    functions = isEnglish
      ? [
          { name: 'matchVoiceCommand()', detail: 'Strictly matches full FR/EN phrases against the 8 allowed commands in include/Commandes.h.' },
          { name: 'registry.registerTool()', detail: 'Registers safe local ToolRegistry actions (screen color, shape, clear, volume).' },
          { name: 'dispatchCommand()', detail: 'Executes only validated commands and rejects unknown phrases.' },
          { name: 'handleOfflineTouch()', detail: 'Provides a clearly separated local touch bar when secrets.h is not configured.' },
        ]
      : [
          { name: 'matchVoiceCommand()', detail: 'Vérifie strictement la phrase complète FR/EN sur les 8 commandes autorisées (include/Commandes.h).' },
          { name: 'registry.registerTool()', detail: 'Enregistre les actions locales sûres dans ToolRegistry (couleurs, formes, effacement, volume).' },
          { name: 'dispatchCommand()', detail: 'Exécute uniquement les commandes validées et rejette toute phrase hors liste.' },
          { name: 'handleOfflineTouch()', detail: 'Propose un mode tactile local clairement séparé lorsque secrets.h n’est pas encore renseigné.' },
        ];
    appFiles = buildVoiceCommandsFiles(clean);
  } else if (appId === INTERACTIVE_QUIZ_APP_ID) {
    icon = 'quiz';
    title = isEnglish ? 'Interactive Quiz' : 'Quiz interactif';
    subtitle = isEnglish
      ? 'Your CoreS3 runs your chosen multiple-choice quiz offline by touch, with optional voice reading.'
      : 'Votre CoreS3 exécute votre quiz à choix multiples hors ligne au toucher, avec lecture vocale optionnelle.';
    officialPath = 'examples/MinimalTTS/src/main.cpp';
    githubUrl = VOICEKIT_GITHUB_BASE;
    const topicDisplay = isEnglish ? (clean.topicTitle?.en || clean.topic) : (clean.topicTitle?.fr || clean.topic);
    summaryItems = [
      { label: isEnglish ? 'Topic' : 'Thème', value: topicDisplay },
      { label: isEnglish ? 'Questions' : 'Questions', value: `${clean.questionCount}` },
      { label: isEnglish ? 'Quiz language' : 'Langue du quiz', value: resolveLanguageLabel(clean.language, isEnglish) },
      {
        label: isEnglish ? 'Voice mode' : 'Mode vocal',
        value: clean.voiceEnabled
          ? (isEnglish
              ? `Enabled (${providerLabel(clean.provider)}, ${clean.volume} %, optional)`
              : `Activé (${providerLabel(clean.provider)}, ${clean.volume} %, optionnel)`)
          : (isEnglish ? 'Touch only (100% offline)' : 'Tactile uniquement (100 % hors ligne)'),
      },
      {
        label: isEnglish ? 'Order & correction' : 'Ordre et correction',
        value: isEnglish
          ? `${clean.randomOrder ? 'Random' : 'Sequential'} · ${clean.feedback === 'final' ? 'At the end' : 'After each question'}`
          : `${clean.randomOrder ? 'Aléatoire' : 'Séquentiel'} · ${clean.feedback === 'final' ? 'À la fin' : 'Après chaque question'}`,
      },
    ];
    prerequisitesHint = isEnglish
      ? 'Compiles and runs 100% offline in touch mode — no Wi-Fi or API key required.'
      : 'Compile et fonctionne 100 % hors ligne au toucher — aucun Wi-Fi ni clé API requis.';
    offlineNote = isEnglish
      ? 'Playable offline without Wi-Fi or API key even when voice reading is enabled. Voice playback activates only if include/secrets.h is configured.'
      : 'Jouable hors ligne sans Wi-Fi ni clé API même si la voix est activée. La lecture vocale s’active uniquement si include/secrets.h est renseigné.';
    firstResult = isEnglish
      ? 'The first question appears immediately on the CoreS3 screen. Tap A, B, or C to play and see your final score.'
      : 'La première question s’affiche aussitôt sur le CoreS3. Touchez A, B ou C pour jouer et voir votre score final.';
    functions = isEnglish
      ? [
          { name: 'startNewGame()', detail: 'Draws your chosen number of questions without repetition from include/QuizData.h.' },
          { name: 'drawQuestionScreen()', detail: 'Renders the question, A/B/C touch buttons, feedback colors, and final score.' },
          { name: 'loop() touch handler', detail: 'Scores each tap locally and lets you start a new game immediately.' },
          { name: 'voice.say() (optional)', detail: 'Reads questions aloud only if voice mode is enabled and secrets.h is valid.' },
        ]
      : [
          { name: 'startNewGame()', detail: 'Tire le nombre de questions choisi sans répétition depuis include/QuizData.h.' },
          { name: 'drawQuestionScreen()', detail: 'Affiche la question, les boutons tactiles A/B/C, la correction et le score final.' },
          { name: 'Gestion tactile loop()', detail: 'Calcule le score localement et permet de relancer une nouvelle partie.' },
          { name: 'voice.say() (optionnel)', detail: 'Lit les questions à voix haute uniquement si la voix est activée et secrets.h valide.' },
        ];
    appFiles = buildQuizFiles(clean);
  } else {
    // Personal Assistant
    icon = 'assistant';
    title = isEnglish ? 'Personal Assistant' : 'Assistant personnel';
    subtitle = isEnglish
      ? 'Your CoreS3 holds a standalone voice conversation with your assistant’s name, voice, and instructions.'
      : 'Votre CoreS3 mène une conversation vocale autonome avec le nom, la voix et les instructions de votre assistant.';
    officialPath = 'examples/MinimalConversation/src/main.cpp';
    githubUrl = `${VOICEKIT_GITHUB_BASE}/tree/main/examples/MinimalConversation`;
    const toneDisplay = (isEnglish ? TONE_LABELS.en : TONE_LABELS.fr)[clean.tone] || clean.tone;
    const lengthDisplay = (isEnglish ? LENGTH_LABELS.en : LENGTH_LABELS.fr)[clean.responseLength] || clean.responseLength;
    summaryItems = [
      { label: isEnglish ? 'Assistant' : 'Assistant', value: clean.assistantName },
      { label: isEnglish ? 'Provider' : 'Fournisseur', value: providerLabel(clean.provider) },
      { label: isEnglish ? 'Voice' : 'Voix', value: formatVoiceLabel(clean.voice) },
      { label: isEnglish ? 'Language' : 'Langue', value: resolveLanguageLabel(clean.language, isEnglish) },
      { label: isEnglish ? 'Volume' : 'Volume', value: `${clean.volume} %` },
      { label: isEnglish ? 'Tone & length' : 'Ton et longueur', value: `${toneDisplay} · ${lengthDisplay}` },
      { label: isEnglish ? 'Instructions' : 'Instructions', value: `« ${cleanSingleLine(clean.systemPrompt, 72)} »` },
    ];
    prerequisitesHint = isEnglish
      ? 'Compiles out of the box in VS Code + PlatformIO. Add Wi-Fi and API key in include/secrets.h before uploading.'
      : 'Compile tel quel dans VS Code + PlatformIO. Ajoutez Wi-Fi et clé API dans include/secrets.h pour discuter.';
    privacyNote = isEnglish
      ? 'Your assistant instructions are exported inside include/AppConfig.h. Review them before sharing the project.'
      : 'Vos instructions personnalisées sont incluses dans include/AppConfig.h. Relisez-les avant de partager le projet.';
    firstResult = isEnglish
      ? 'After Upload, tap the CoreS3 screen to ask a question and hear your assistant answer.'
      : 'Après Upload, touchez l’écran du CoreS3 pour poser une question et entendre votre assistant répondre.';
    functions = isEnglish
      ? [
          { name: 'voice.begin(vcfg)', detail: 'Starts Wi-Fi, audio I/O, and bidirectional conversation mode with your instructions.' },
          { name: 'voice.listen() / stopListening()', detail: 'Captures your voice when you tap the screen and sends your turn.' },
          { name: 'voice.onAssistantText()', detail: 'Displays the assistant’s reply on the CoreS3 screen while speaking.' },
          { name: 'voice.stop()', detail: 'Interrupts speech playback immediately with a single tap.' },
        ]
      : [
          { name: 'voice.begin(vcfg)', detail: 'Initialise le Wi-Fi, l’audio et la conversation bidirectionnelle avec vos instructions.' },
          { name: 'voice.listen() / stopListening()', detail: 'Capture votre voix au toucher puis transmet votre question.' },
          { name: 'voice.onAssistantText()', detail: 'Affiche la réponse de l’assistant sur l’écran du CoreS3 pendant la lecture.' },
          { name: 'voice.stop()', detail: 'Interrompt immédiatement la réponse vocale d’un simple toucher.' },
        ];
    appFiles = buildAssistantFiles(clean);
  }

  const readmeContent = buildReadmeMd({
    appId,
    rootDir,
    title,
    subtitle,
    clean,
    summaryItems,
    isEnglish,
    officialPath,
    githubUrl,
  });

  const files = [
    ...appFiles,
    { path: 'include/secrets.example.h', language: 'cpp', content: generateSecretsExampleHeader() },
    { path: 'platformio.ini', language: 'ini', content: generatePlatformioIni(rootDir) },
    { path: 'README.md', language: 'markdown', content: readmeContent },
    { path: '.gitignore', language: 'text', content: generateGitignore() },
  ].map((f) => ({
    ...f,
    displayPath: f.path,
  }));

  const usageSteps = isEnglish
    ? [
        `Download and unzip ${archiveName}.`,
        `Open the ${rootDir} folder in VS Code with the PlatformIO IDE extension (it contains platformio.ini directly).`,
        'Run Build: the first build succeeds as-is without entering any key.',
        appId === INTERACTIVE_QUIZ_APP_ID
          ? 'Optional: to enable voice reading, copy include/secrets.example.h to include/secrets.h and fill in your Wi-Fi and API key.'
          : `For voice features, copy include/secrets.example.h to include/secrets.h and fill in WIFI_SSID, WIFI_PASSWORD, and ${resolveApiKeyMacro(clean.provider)}.`,
        'Disconnect the CoreS3 in VoiceKit Studio, then run Upload on your CoreS3 (ideally a second board).',
        firstResult,
      ]
    : [
        `Téléchargez puis décompressez ${archiveName}.`,
        `Ouvrez directement le dossier ${rootDir} dans VS Code avec PlatformIO IDE (il contient platformio.ini).`,
        'Lancez Build : la première compilation réussit telle quelle, sans renseigner de clé.',
        appId === INTERACTIVE_QUIZ_APP_ID
          ? 'Facultatif : pour la lecture vocale, copiez include/secrets.example.h vers include/secrets.h et renseignez votre Wi-Fi et clé API.'
          : `Pour l’usage vocal, copiez include/secrets.example.h vers include/secrets.h et renseignez WIFI_SSID, WIFI_PASSWORD et ${resolveApiKeyMacro(clean.provider)}.`,
        'Déconnectez le CoreS3 dans VoiceKit Studio, puis lancez Upload sur votre CoreS3 (de préférence une seconde carte).',
        firstResult,
      ];

  const warningTitle = isEnglish
    ? 'Downloading and compiling do not modify your CoreS3. Uploading this project replaces the VoiceKit Studio firmware.'
    : 'Le téléchargement et la compilation ne modifient pas votre CoreS3. Téléverser ce projet remplace le firmware VoiceKit Studio.';

  const warningDetail = isEnglish
    ? 'You can reinstall the generic VoiceKit Studio firmware at any time from “Install & Recovery” in the top bar. Use a second CoreS3 if you want to keep your Studio test board intact.'
    : 'Vous pouvez réinstaller le firmware générique VoiceKit Studio à tout moment depuis « Installation & récupération » en haut de l’écran. Utilisez de préférence un second CoreS3 pour vos essais autonomes.';

  return {
    appId,
    icon,
    rootDir,
    archiveName,
    title,
    subtitle,
    board: 'M5Stack CoreS3',
    framework: 'PlatformIO / Arduino C++17',
    voiceKitVersion: VOICEKIT_LIBRARY_VERSION,
    officialPath,
    githubUrl,
    params: clean,
    summaryItems,
    prerequisitesHint,
    warningTitle,
    warningDetail,
    privacyNote,
    offlineNote,
    usageSteps,
    functions,
    files,
    zipEntries: files.map((f) => ({
      path: `${rootDir}/${f.path}`,
      content: f.content,
    })),
  };
}

/**
 * Interface compatible v0.7.1 déléguant directement à buildStandaloneProject (zéro duplication).
 */
export function buildExampleCodeBundle(appId, params = {}, isEnglish = false, options = {}) {
  const project = buildStandaloneProject(appId, params, { ...options, isEnglish });
  const mainFile = project.files.find((f) => f.path === 'src/main.cpp') || project.files[0];
  const secretsFile = project.files.find((f) => f.path === 'include/secrets.example.h');

  return {
    appId: project.appId,
    filename: project.archiveName,
    rootDir: project.rootDir,
    archiveName: project.archiveName,
    title: project.title,
    description: project.subtitle,
    officialPath: project.officialPath,
    voiceKitVersion: project.voiceKitVersion,
    adaptedForStudio: true,
    githubUrl: project.githubUrl,
    prerequisites: [project.prerequisitesHint],
    libraries: [
      'm5stack/M5CoreS3@1.0.0',
      'm5stack/M5Unified@0.2.23',
      'bblanchon/ArduinoJson@7.2.1',
      `calmtechnology-ch/VoiceKit (v${VOICEKIT_LIBRARY_VERSION})`,
    ],
    functions: project.functions,
    code: mainFile ? mainFile.content : '',
    secretsHeader: secretsFile ? secretsFile.content : generateSecretsExampleHeader(),
    files: project.files,
    project,
  };
}
