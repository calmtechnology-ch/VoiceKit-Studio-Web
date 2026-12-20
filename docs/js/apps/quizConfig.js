/**
 * Configuration interactive et génération de payload déclaratif JSON pour le Quiz interactif.
 * - Limite automatiquement le nombre de questions au contenu réellement disponible dans le thème
 * - Fournit les définitions de phrases interactives compatibles avec sentenceRenderer.js
 * - Prépare la définition JSON finale sans dupliquer les questions dans le firmware
 */

import { APPLICATION_SCHEMA_VERSION, validateApplicationDefinition } from './applicationSchema.js';

export const DEFAULT_QUIZ_SETTINGS = Object.freeze({
  topic: 'geography',
  questionCount: 5,
  language: 'fr-CH',
  voiceEnabled: true,
  randomOrder: true,
  feedback: 'immediate',
});

/**
 * Crée les paramètres initiaux d'un nouveau quiz alignés sur la langue d'interface active.
 * - Interface FR -> français ('fr-CH') par défaut
 * - Interface EN -> anglais ('en-US') par défaut
 */
export function createInitialQuizSettings(uiLocale = 'fr-CH') {
  const isEn = String(uiLocale || '').toLowerCase().startsWith('en');
  return {
    ...DEFAULT_QUIZ_SETTINGS,
    language: isEn ? 'en-US' : 'fr-CH',
  };
}

export function getQuizTopics(quizCatalog) {
  if (!quizCatalog || !Array.isArray(quizCatalog.topics)) return [];
  return quizCatalog.topics.filter((t) => t && typeof t.id === 'string' && Array.isArray(t.questions) && t.questions.length > 0);
}

export function getTopicById(quizCatalog, topicId) {
  const topics = getQuizTopics(quizCatalog);
  return topics.find((t) => t.id === topicId) || topics[0] || null;
}

export function normalizeQuizSettings(rawSettings, quizCatalog) {
  const base = { ...DEFAULT_QUIZ_SETTINGS, ...(rawSettings || {}) };
  const topicObj = getTopicById(quizCatalog, base.topic);
  const maxAvailable = topicObj ? topicObj.questions.length : 5;

  const topic = topicObj ? topicObj.id : 'geography';
  let questionCount = Number.parseInt(base.questionCount, 10);
  if (!Number.isFinite(questionCount) || questionCount < 1) {
    questionCount = Math.min(5, maxAvailable);
  }
  if (questionCount > maxAvailable) {
    questionCount = maxAvailable;
  }

  const language = String(base.language || 'fr-CH').startsWith('en') ? 'en-US' : 'fr-CH';
  const voiceEnabled = Boolean(base.voiceEnabled);
  const randomOrder = Boolean(base.randomOrder);
  const feedback = base.feedback === 'final' ? 'final' : 'immediate';

  return {
    topic,
    questionCount,
    language,
    voiceEnabled,
    randomOrder,
    feedback,
  };
}

/**
 * Construit la définition JSON v1 complète prête à être validée et transférée au CoreS3.
 */
export function buildQuizApplicationDefinition(settings, quizCatalog) {
  const normalized = normalizeQuizSettings(settings, quizCatalog);
  const topicObj = getTopicById(quizCatalog, normalized.topic);
  const questions = topicObj ? topicObj.questions.map((q) => ({
    id: q.id,
    text: { fr: q.text.fr, en: q.text.en },
    answers: q.answers.map((a) => ({ fr: a.fr, en: a.en })),
    correctIndex: q.correctIndex,
  })) : [];

  const definition = {
    schemaVersion: APPLICATION_SCHEMA_VERSION,
    id: quizCatalog?.id || 'interactive-quiz',
    version: quizCatalog?.version || '0.1.0',
    name: quizCatalog?.name || { fr: 'Quiz interactif', en: 'Interactive Quiz' },
    type: 'quiz',
    capabilities: Array.isArray(quizCatalog?.capabilities) ? [...quizCatalog.capabilities] : ['display', 'touch'],
    optionalCapabilities: Array.isArray(quizCatalog?.optionalCapabilities)
      ? [...quizCatalog.optionalCapabilities]
      : ['tts', 'stt'],
    settings: normalized,
    questions,
  };

  return definition;
}

/**
 * Exécute un tirage sans répétition (utilisé pour les tests et la prévisualisation logique).
 */
export function selectQuizQuestionOrder(questions, count, randomOrder = true, rng = Math.random) {
  const pool = questions.map((_, idx) => idx);
  const target = Math.max(1, Math.min(count, pool.length));
  if (randomOrder && pool.length > 1) {
    for (let i = pool.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      const tmp = pool[i];
      pool[i] = pool[j];
      pool[j] = tmp;
    }
  }
  return pool.slice(0, target);
}

/**
 * Calcule le score déterministe d'une session de quiz.
 */
export function computeQuizScore(questions, order, selectedAnswers) {
  let score = 0;
  const total = order.length;
  for (let i = 0; i < total; i++) {
    const q = questions[order[i]];
    if (q && selectedAnswers[i] === q.correctIndex) {
      score++;
    }
  }
  const percent = total > 0 ? Math.round((score * 100) / total) : 0;
  return { score, total, percent };
}

/**
 * Construit les phrases interactives du Quiz (compatibles sentenceRenderer.js et fieldEditor.js).
 */
export function buildQuizSentenceTokens(quizCatalog, isEnglish = false) {
  const topics = getQuizTopics(quizCatalog);

  const topicOptions = topics.map((t) => ({
    value: t.id,
    label: isEnglish ? t.label.en : t.label.fr,
    description: `${t.questions.length} ${isEnglish ? 'questions available' : 'questions disponibles'}`,
  }));

  return [
    {
      type: 'text',
      value: isEnglish ? 'I want to take a ' : 'Je souhaite faire un quiz de ',
    },
    {
      type: 'select',
      field: 'topic',
      label: isEnglish ? 'Quiz topic' : 'Thème du quiz',
      showCheckmark: true,
      getValue: (st) => st.quizSettings.topic,
      getDisplay: (st) => {
        const t = getTopicById(quizCatalog, st.quizSettings.topic);
        return t ? (isEnglish ? t.label.en : t.label.fr) : st.quizSettings.topic;
      },
      getOptions: () => topicOptions,
    },
    {
      type: 'text',
      value: isEnglish ? ' quiz.' : '.',
    },
    { type: 'break' },
    {
      type: 'text',
      value: isEnglish ? 'I want to answer ' : 'Je veux répondre à ',
    },
    {
      type: 'select',
      field: 'questionCount',
      label: isEnglish ? 'Number of questions' : 'Nombre de questions',
      showCheckmark: true,
      getValue: (st) => String(st.quizSettings.questionCount),
      getDisplay: (st) => String(st.quizSettings.questionCount),
      getOptions: (st) => {
        const t = getTopicById(quizCatalog, st.quizSettings.topic);
        const max = t ? t.questions.length : 5;
        const opts = [];
        for (let n = 1; n <= max; n++) {
          opts.push({
            value: String(n),
            label: `${n} ${n > 1 ? 'questions' : 'question'}`,
          });
        }
        return opts;
      },
    },
    {
      type: 'text',
      value: isEnglish ? ' questions.' : ' questions.',
    },
    { type: 'break' },
    {
      type: 'text',
      value: isEnglish ? 'The questions are in ' : 'Les questions sont posées en ',
    },
    {
      type: 'select',
      field: 'language',
      label: isEnglish ? 'Quiz language' : 'Langue du quiz',
      showCheckmark: true,
      getValue: (st) => (String(st.quizSettings.language).startsWith('en') ? 'en-US' : 'fr-CH'),
      getDisplay: (st) =>
        String(st.quizSettings.language).startsWith('en')
          ? isEnglish ? 'English' : 'anglais'
          : isEnglish ? 'French' : 'français',
      getOptions: () => [
        { value: 'fr-CH', label: isEnglish ? 'French' : 'français' },
        { value: 'en-US', label: isEnglish ? 'English' : 'anglais' },
      ],
    },
    { type: 'text', value: '.' },
    { type: 'break' },
    {
      type: 'text',
      value: isEnglish ? 'Voice playback is ' : 'La lecture vocale est ',
    },
    {
      type: 'select',
      field: 'voiceEnabled',
      label: isEnglish ? 'Voice playback' : 'Lecture vocale',
      showCheckmark: true,
      getValue: (st) => (st.quizSettings.voiceEnabled ? 'true' : 'false'),
      getDisplay: (st) =>
        st.quizSettings.voiceEnabled
          ? isEnglish ? 'enabled' : 'activée'
          : isEnglish ? 'disabled' : 'désactivée',
      getOptions: () => [
        {
          value: 'true',
          label: isEnglish ? 'enabled' : 'activée',
          description: isEnglish
            ? 'Reads questions aloud when Wi-Fi and AI voice are ready.'
            : 'Lit les questions à voix haute si le Wi-Fi et la voix sont disponibles.',
        },
        {
          value: 'false',
          label: isEnglish ? 'disabled' : 'désactivée',
          description: isEnglish
            ? 'Touch-only mode, works completely offline.'
            : 'Mode tactile uniquement, fonctionne entièrement hors ligne.',
        },
      ],
    },
    { type: 'text', value: '.' },
    { type: 'break' },
    {
      type: 'text',
      value: isEnglish ? 'Show me the correct answer ' : 'Je souhaite connaître la bonne réponse ',
    },
    {
      type: 'select',
      field: 'feedback',
      label: isEnglish ? 'Answer correction' : 'Correction des réponses',
      showCheckmark: true,
      getValue: (st) => st.quizSettings.feedback,
      getDisplay: (st) =>
        st.quizSettings.feedback === 'final'
          ? isEnglish ? 'at the end of the quiz' : 'à la fin du quiz'
          : isEnglish ? 'after each question' : 'après chaque question',
      getOptions: () => [
        {
          value: 'immediate',
          label: isEnglish ? 'after each question' : 'après chaque question',
        },
        {
          value: 'final',
          label: isEnglish ? 'at the end of the quiz' : 'à la fin du quiz',
        },
      ],
    },
    { type: 'text', value: '.' },
    { type: 'break' },
    {
      type: 'text',
      value: isEnglish ? 'Question order is ' : 'L’ordre des questions est ',
    },
    {
      type: 'select',
      field: 'randomOrder',
      label: isEnglish ? 'Question order' : 'Ordre des questions',
      showCheckmark: true,
      getValue: (st) => (st.quizSettings.randomOrder ? 'true' : 'false'),
      getDisplay: (st) =>
        st.quizSettings.randomOrder
          ? isEnglish ? 'random' : 'aléatoire'
          : isEnglish ? 'sequential' : 'séquentiel',
      getOptions: () => [
        { value: 'true', label: isEnglish ? 'random' : 'aléatoire' },
        { value: 'false', label: isEnglish ? 'sequential' : 'séquentiel' },
      ],
    },
    { type: 'text', value: '.' },
  ];
}

export function validateBuiltQuiz(settings, quizCatalog, hardwareCapabilities = null) {
  const def = buildQuizApplicationDefinition(settings, quizCatalog);
  const check = validateApplicationDefinition(def, { hardwareCapabilities });
  return { definition: def, ...check };
}
