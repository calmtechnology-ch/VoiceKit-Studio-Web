/**
 * Vue Applications — VoiceKit Studio v0.7.1 « Interactive Examples ».
 *
 * Catalogue pédagogique de 5 applications interactives réelles pour M5Stack CoreS3 :
 *   1. Faire parler le CoreS3 (TTS)
 *   2. Afficher ce que je dis (STT)
 *   3. Assistant personnel (Conversation vocale)
 *   4. Commandes vocales (Actions locales sur liste fermée)
 *   5. Quiz interactif (Tactile + TTS + machine à états)
 *
 * Structure pédagogique commune (Découvrir / Essayer / Comprendre / Voir le code).
 * Aucune icône emoji : uniquement des icônes SVG originales cohérentes.
 */

import {
  INTERACTIVE_QUIZ_APP_ID,
  PERSONAL_ASSISTANT_APP_ID,
  STT_EXAMPLE_APP_ID,
  TTS_EXAMPLE_APP_ID,
  VOICE_COMMANDS_APP_ID,
} from '../apps/applicationRegistry.js';
import { tExample } from '../apps/examplesI18n.js';
import { buildQuizSentenceTokens } from '../apps/quizConfig.js';
import { ALLOWED_VOICE_COMMANDS } from '../apps/voiceCommandsEngine.js';
import { formatVoiceDisplayName, resolveCapabilities } from '../simple/capabilityResolver.js';
import { renderSentence } from '../simple/sentenceRenderer.js';

const SVG_NS = 'http://www.w3.org/2000/svg';

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined && text !== null) node.textContent = String(text);
  return node;
}

function makeSvgRoot() {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', '0 0 40 40');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '2.1');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  svg.setAttribute('aria-hidden', 'true');
  svg.classList.add('vk-app-icon-svg');
  return svg;
}

function svgEl(tag, attrs) {
  const node = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) {
    node.setAttribute(k, String(v));
  }
  return node;
}

function createAppSvgIcon(iconName) {
  const svg = makeSvgRoot();
  if (iconName === 'tts') {
    // Speaker + sound waves
    svg.appendChild(svgEl('path', { d: 'M8 16h5l7-6v20l-7-6H8a2 2 0 0 1-2-2v-4a2 2 0 0 1 2-2z' }));
    svg.appendChild(svgEl('path', { d: 'M25 14.5a7 7 0 0 1 0 11' }));
    svg.appendChild(svgEl('path', { d: 'M29.5 11a12 12 0 0 1 0 18' }));
    return svg;
  }
  if (iconName === 'stt') {
    // Microphone + transcribed text lines
    svg.appendChild(svgEl('rect', { x: 7, y: 8, width: 8, height: 14, rx: 4 }));
    svg.appendChild(svgEl('path', { d: 'M4.5 18a6.5 6.5 0 0 0 13 0M11 24.5v5.5M7.5 30h7' }));
    svg.appendChild(svgEl('path', { d: 'M22 13h12M22 19h10M22 25h7' }));
    return svg;
  }
  if (iconName === 'commands') {
    // CoreS3 device frame + command spark/sliders
    svg.appendChild(svgEl('rect', { x: 6, y: 8, width: 28, height: 24, rx: 5 }));
    svg.appendChild(svgEl('circle', { cx: 15, cy: 20, r: 4 }));
    svg.appendChild(svgEl('path', { d: 'M23 16h6M23 20h6M23 24h4' }));
    return svg;
  }
  if (iconName === 'quiz') {
    svg.appendChild(svgEl('rect', { x: 6, y: 6, width: 28, height: 28, rx: 7 }));
    svg.appendChild(svgEl('path', { d: 'M16.5 15.5a3.5 3.5 0 1 1 5.4 2.9c-.9.6-1.9 1.3-1.9 2.6v.5' }));
    svg.appendChild(svgEl('circle', { cx: 20, cy: 26, r: 1.2, fill: 'currentColor' }));
    return svg;
  }
  // Default: assistant (mic + waves)
  svg.appendChild(svgEl('rect', { x: 15, y: 7, width: 10, height: 16, rx: 5 }));
  svg.appendChild(svgEl('path', { d: 'M10 19a10 10 0 0 0 20 0M20 29v5M15 34h10' }));
  svg.appendChild(svgEl('path', { d: 'M6 14v6M34 14v6' }));
  return svg;
}

function createPipelineDiagram(steps) {
  const wrap = el('div', 'vk-pipeline-diagram');
  steps.forEach((step, idx) => {
    const node = el('div', 'vk-pipeline-step', step);
    wrap.appendChild(node);
    if (idx < steps.length - 1) {
      const arrow = el('span', 'vk-pipeline-arrow', '→');
      arrow.setAttribute('aria-hidden', 'true');
      wrap.appendChild(arrow);
    }
  });
  return wrap;
}

function getProviderLabel(provider) {
  return String(provider || '').toLowerCase() === 'openai' ? 'OpenAI' : 'Gemini';
}

function getLanguageDisplay(code, isEnglish) {
  const c = String(code || 'fr-FR');
  const mapFr = {
    'fr-FR': 'français (France)',
    'fr-CH': 'français (Suisse)',
    'en-US': 'anglais (États-Unis)',
    'en-GB': 'anglais (Royaume-Uni)',
    'de-DE': 'allemand',
    'it-IT': 'italien',
    'es-ES': 'espagnol',
  };
  const mapEn = {
    'fr-FR': 'French (France)',
    'fr-CH': 'French (Switzerland)',
    'en-US': 'English (US)',
    'en-GB': 'English (UK)',
    'de-DE': 'German',
    'it-IT': 'Italian',
    'es-ES': 'Spanish',
  };
  return (isEnglish ? mapEn[c] : mapFr[c]) || c;
}

export function createApplicationsView({
  container,
  registry,
  onOpenExample,
  onConfigureAssistant,
  onActivateAssistant,
  onBackToLibrary,
  onOpenCodeViewer,
  onEditTtsField,
  onTtsTextInput,
  onTtsSpeak,
  onTtsStop,
  onTtsReset,
  onEditSttField,
  onSttStart,
  onSttFinish,
  onSttCancel,
  onSttCopy,
  onSttClear,
  onVoiceCommandStart,
  onVoiceCommandFinish,
  onVoiceCommandCancel,
  onEditQuizField,
  onPreviewQuiz,
  onActivateQuiz,
  onStopApplication,
  onOpenFirmwareUpdate,
}) {
  function renderTopBar(app, isEnglish, badgeEl = null) {
    const topBar = el('div', 'vk-quiz-topbar');
    const backBtn = el('button', 'vk-btn vk-btn-ghost vk-btn-sm', tExample('catalog.action.back', isEnglish));
    backBtn.type = 'button';
    backBtn.id = 'btn-example-back';
    backBtn.addEventListener('click', () => onBackToLibrary?.());
    topBar.appendChild(backBtn);

    const rightActions = el('div', 'vk-example-topbar-right');
    if (badgeEl) rightActions.appendChild(badgeEl);

    const codeBtn = el('button', 'vk-btn vk-btn-ghost vk-btn-sm', tExample('catalog.action.viewCode', isEnglish));
    codeBtn.type = 'button';
    codeBtn.id = 'btn-example-view-code';
    codeBtn.dataset.action = 'view-code';
    codeBtn.addEventListener('click', () => onOpenCodeViewer?.(app.id));
    rightActions.appendChild(codeBtn);

    topBar.appendChild(rightActions);
    return topBar;
  }

  function renderPedagogyHeader(app, isEnglish) {
    const header = el('div', 'vk-example-header');
    const titleRow = el('div', 'vk-example-title-row');
    const iconWrap = el('div', 'vk-app-icon-wrap vk-app-icon-sm');
    iconWrap.appendChild(createAppSvgIcon(app.icon));
    titleRow.appendChild(iconWrap);

    const titleCol = el('div', 'vk-example-title-col');
    titleCol.appendChild(el('h1', 'vk-apps-title', isEnglish ? app.name.en : app.name.fr));
    titleCol.appendChild(
      el('span', 'vk-app-feature-tag', isEnglish ? app.featureTag.en : app.featureTag.fr)
    );
    titleRow.appendChild(titleCol);
    header.appendChild(titleRow);

    // Section 1 — Découvrir
    const discoverBox = el('section', 'vk-example-section vk-example-discover');
    discoverBox.appendChild(el('h2', 'vk-example-section-label', tExample('section.discover', isEnglish)));
    discoverBox.appendChild(
      el('p', 'vk-example-discover-text', isEnglish ? app.pedagogy.discover.en : app.pedagogy.discover.fr)
    );
    header.appendChild(discoverBox);
    return header;
  }

  function renderUnderstandDetails(app, isEnglish) {
    const details = el('details', 'vk-example-understand');
    details.appendChild(
      el('summary', 'vk-example-understand-summary', tExample('section.understand.toggle', isEnglish))
    );
    const body = el('div', 'vk-example-understand-body');
    const steps = isEnglish ? app.pedagogy.pipeline.en : app.pedagogy.pipeline.fr;
    body.appendChild(createPipelineDiagram(steps));

    const apiRow = el('div', 'vk-example-api-pills');
    for (const feat of app.voiceKitFeatures || []) {
      apiRow.appendChild(el('code', 'vk-code-inline', feat));
    }
    body.appendChild(apiRow);
    details.appendChild(body);
    return details;
  }

  function renderLibrary(state, isEnglish) {
    const root = el('div', 'vk-apps-layout');
    root.setAttribute('translate', 'no');

    const header = el('div', 'vk-apps-header');
    header.appendChild(el('h1', 'vk-apps-title', tExample('catalog.title', isEnglish)));
    header.appendChild(el('p', 'vk-apps-subtitle', tExample('catalog.subtitle', isEnglish)));
    root.appendChild(header);

    const supportsStt = Boolean(state.capabilities?.supportsSttDemo);
    const activeId = state.activeApplication?.id || PERSONAL_ASSISTANT_APP_ID;
    const isPreview = Boolean(state.activeApplication?.preview);

    if (state.connectionState === 'connected' && !supportsStt) {
      const notice = el('div', 'vk-apps-compat-banner');
      notice.appendChild(
        el(
          'p',
          'vk-apps-compat-text',
          tExample('catalog.compat.banner', isEnglish, {
            version: state.deviceInfo?.version || '0.5.0',
          })
        )
      );
      const updateBtn = el(
        'button',
        'vk-btn vk-btn-primary vk-btn-sm',
        tExample('catalog.compat.updateBtn', isEnglish)
      );
      updateBtn.type = 'button';
      updateBtn.id = 'btn-apps-update-firmware';
      updateBtn.addEventListener('click', () => onOpenFirmwareUpdate?.());
      notice.appendChild(updateBtn);
      root.appendChild(notice);
    }

    const grid = el('div', 'vk-apps-grid');
    const apps = registry.list();

    for (const app of apps) {
      const isActive = activeId === app.id;
      const card = el('article', `vk-app-card${isActive ? ' is-active' : ''}`);
      card.dataset.appId = app.id;

      const cardTop = el('div', 'vk-app-card-top');
      const iconWrap = el('div', 'vk-app-icon-wrap');
      iconWrap.appendChild(createAppSvgIcon(app.icon));
      cardTop.appendChild(iconWrap);

      if (isActive) {
        const badgeText = isPreview
          ? tExample('catalog.badge.preview', isEnglish)
          : tExample('catalog.badge.active', isEnglish);
        cardTop.appendChild(el('span', `vk-app-badge${isPreview ? ' is-preview' : ''}`, badgeText));
      } else {
        const modeText =
          app.executionMode === 'autonomous'
            ? tExample('catalog.badge.autonomous', isEnglish)
            : tExample('catalog.badge.tryMode', isEnglish);
        cardTop.appendChild(el('span', 'vk-app-mode-pill', modeText));
      }
      card.appendChild(cardTop);

      card.appendChild(el('h2', 'vk-app-card-title', isEnglish ? app.name.en : app.name.fr));
      card.appendChild(
        el('span', 'vk-app-feature-tag', isEnglish ? app.featureTag.en : app.featureTag.fr)
      );
      card.appendChild(el('p', 'vk-app-card-desc', isEnglish ? app.description.en : app.description.fr));

      const actions = el('div', 'vk-app-card-actions');
      const openBtn = el(
        'button',
        'vk-btn vk-btn-primary',
        app.executionMode === 'try'
          ? tExample('catalog.action.try', isEnglish)
          : tExample('catalog.action.discover', isEnglish)
      );
      openBtn.type = 'button';
      openBtn.dataset.appAction = `open-${app.id}`;
      openBtn.addEventListener('click', () => onOpenExample?.(app.id));
      actions.appendChild(openBtn);

      const codeBtn = el(
        'button',
        'vk-btn vk-btn-ghost',
        tExample('catalog.action.viewCode', isEnglish)
      );
      codeBtn.type = 'button';
      codeBtn.dataset.appAction = `code-${app.id}`;
      codeBtn.addEventListener('click', () => onOpenCodeViewer?.(app.id));
      actions.appendChild(codeBtn);

      card.appendChild(actions);
      grid.appendChild(card);
    }

    root.appendChild(grid);
    return root;
  }

  function renderTtsExample(app, state, isEnglish) {
    const root = el('div', 'vk-apps-layout vk-example-detail');
    root.setAttribute('translate', 'no');
    root.appendChild(renderTopBar(app, isEnglish));
    root.appendChild(renderPedagogyHeader(app, isEnglish));

    const demo = state.ttsDemo;
    const isPreparing = demo.phase === 'preparing' || demo.phase === 'reconnecting';
    const isWaiting = demo.phase === 'waiting';
    const isSpeaking = demo.phase === 'speaking';
    const isUncertain = demo.phase === 'uncertain';
    const isDemoActive = isPreparing || isWaiting || isSpeaking;
    const hasConcurrentAudio = !isDemoActive && !isUncertain && Boolean(state.deviceStatus?.audioPlaying);
    const listenDisabled = isDemoActive || hasConcurrentAudio;
    const stopDisabled = !isDemoActive && !isUncertain && !hasConcurrentAudio;

    // Section 2 — Essayer
    const trySec = el('section', 'vk-example-section vk-example-try');
    trySec.appendChild(el('h2', 'vk-example-section-label', tExample('section.try', isEnglish)));

    const promptLabel = el('label', 'vk-example-prompt-label', tExample('tts.promptPrefix', isEnglish));
    promptLabel.htmlFor = 'tts-demo-input';
    trySec.appendChild(promptLabel);

    const textarea = document.createElement('textarea');
    textarea.id = 'tts-demo-input';
    textarea.className = 'vk-example-textarea';
    textarea.rows = 3;
    textarea.maxLength = 400;
    textarea.placeholder = tExample('tts.placeholder', isEnglish);
    textarea.value = demo.text;
    textarea.addEventListener('input', (e) => onTtsTextInput?.(e.target.value));
    trySec.appendChild(textarea);

    // Interactive sentence parameters
    const resolvedCaps = resolveCapabilities(state);
    const sentenceHost = el('div', 'vk-sentence-host vk-example-sentence');
    const tokens = [
      { type: 'text', value: `${tExample('tts.usingProvider', isEnglish)} ` },
      {
        type: 'select',
        field: 'provider',
        label: isEnglish ? 'Voice service' : 'Fournisseur vocal',
        showCheckmark: true,
        getValue: () => demo.provider,
        getDisplay: () => getProviderLabel(demo.provider),
        getOptions: () => [
          { value: 'openai', label: 'OpenAI' },
          { value: 'gemini', label: 'Gemini' },
        ],
      },
      { type: 'text', value: '.' },
      { type: 'break' },
      { type: 'text', value: `${tExample('tts.withVoice', isEnglish)} ` },
      {
        type: 'voice',
        field: 'voice',
        label: isEnglish ? 'Voice' : 'Voix',
        emptyMessage: tExample('editor.noOptions', isEnglish),
        getValue: () => demo.voice,
        getDisplay: () => formatVoiceDisplayName(demo.voice),
        getOptions: (_st, caps) => caps?.getVoicesForProvider?.(demo.provider) || [],
      },
      { type: 'text', value: '. ' },
      { type: 'text', value: `${tExample('tts.inLanguage', isEnglish)} ` },
      {
        type: 'select',
        field: 'language',
        label: isEnglish ? 'Language' : 'Langue',
        showCheckmark: true,
        emptyMessage: tExample('editor.noOptions', isEnglish),
        getValue: () => demo.language,
        getDisplay: () => getLanguageDisplay(demo.language, isEnglish),
        getOptions: (_st, caps) =>
          (caps?.languages || []).map((l) => ({
            value: l.value,
            label: getLanguageDisplay(l.value, isEnglish),
          })),
      },
      { type: 'text', value: '.' },
      { type: 'break' },
      { type: 'text', value: `${tExample('tts.withVolume', isEnglish)} ` },
      {
        type: 'range',
        field: 'volume',
        label: isEnglish ? 'Volume' : 'Volume',
        min: 10,
        max: 100,
        step: 1,
        formatValue: (v) => `${v} %`,
        getValue: () => demo.volume,
        getDisplay: () => `${demo.volume} %`,
      },
      { type: 'text', value: '.' },
    ];
    renderSentence(sentenceHost, tokens, {
      state,
      caps: resolvedCaps,
      onEdit: (token, anchor) => onEditTtsField?.(token, anchor),
    });
    trySec.appendChild(sentenceHost);

    // Actions
    const actions = el('div', 'vk-quiz-actions');
    const listenBtn = el('button', 'vk-btn vk-btn-primary', tExample('tts.action.listen', isEnglish));
    listenBtn.type = 'button';
    listenBtn.id = 'btn-tts-listen';
    listenBtn.disabled = listenDisabled;
    listenBtn.addEventListener('click', () => onTtsSpeak?.());
    actions.appendChild(listenBtn);

    const stopBtn = el('button', 'vk-btn vk-btn-danger', tExample('tts.action.stop', isEnglish));
    stopBtn.type = 'button';
    stopBtn.id = 'btn-tts-stop';
    stopBtn.disabled = stopDisabled;
    stopBtn.addEventListener('click', () => onTtsStop?.());
    actions.appendChild(stopBtn);

    const resetBtn = el('button', 'vk-btn vk-btn-ghost', tExample('tts.action.reset', isEnglish));
    resetBtn.type = 'button';
    resetBtn.id = 'btn-tts-reset';
    resetBtn.addEventListener('click', () => onTtsReset?.());
    actions.appendChild(resetBtn);

    trySec.appendChild(actions);

    // Status banner
    const statusText =
      demo.error ||
      tExample(`tts.status.${demo.phase || 'idle'}`, isEnglish);
    const isErrorStatus = Boolean(demo.error) || isUncertain;
    const isActiveStatus = isDemoActive || hasConcurrentAudio;
    const statusBox = el(
      'div',
      `vk-example-status${isErrorStatus ? ' is-error' : isActiveStatus ? ' is-active' : ''}`,
      statusText
    );
    statusBox.id = 'tts-demo-status';
    trySec.appendChild(statusBox);

    root.appendChild(trySec);
    root.appendChild(renderUnderstandDetails(app, isEnglish));
    return root;
  }

  function renderSttExample(app, state, isEnglish) {
    const root = el('div', 'vk-apps-layout vk-example-detail');
    root.setAttribute('translate', 'no');
    root.appendChild(renderTopBar(app, isEnglish));
    root.appendChild(renderPedagogyHeader(app, isEnglish));

    const demo = state.sttDemo;
    const supportsStt = Boolean(state.capabilities?.supportsSttDemo);
    const isListening = demo.phase === 'listening';
    const isTranscribing = demo.phase === 'transcribing';

    const trySec = el('section', 'vk-example-section vk-example-try');
    trySec.appendChild(el('h2', 'vk-example-section-label', tExample('section.try', isEnglish)));

    if (state.connectionState === 'connected' && !supportsStt) {
      const warn = el('div', 'vk-apps-compat-banner');
      warn.appendChild(el('p', 'vk-apps-compat-text', tExample('stt.status.firmwareRequired', isEnglish)));
      const upBtn = el('button', 'vk-btn vk-btn-primary vk-btn-sm', tExample('catalog.compat.updateBtn', isEnglish));
      upBtn.type = 'button';
      upBtn.addEventListener('click', () => onOpenFirmwareUpdate?.());
      warn.appendChild(upBtn);
      trySec.appendChild(warn);
    }

    const resolvedCaps = resolveCapabilities(state);
    const sentenceHost = el('div', 'vk-sentence-host vk-example-sentence');
    const tokens = [
      { type: 'text', value: `${tExample('stt.dictateIn', isEnglish)} ` },
      {
        type: 'select',
        field: 'language',
        label: isEnglish ? 'Dictation language' : 'Langue de dictée',
        showCheckmark: true,
        emptyMessage: tExample('editor.noOptions', isEnglish),
        getValue: () => demo.language,
        getDisplay: () => getLanguageDisplay(demo.language, isEnglish),
        getOptions: (_st, caps) =>
          (caps?.languages || []).map((l) => ({
            value: l.value,
            label: getLanguageDisplay(l.value, isEnglish),
          })),
      },
      { type: 'text', value: '.' },
      { type: 'break' },
      { type: 'text', value: `${tExample('stt.usingService', isEnglish)} ` },
      {
        type: 'select',
        field: 'provider',
        label: isEnglish ? 'Voice service' : 'Service vocal',
        showCheckmark: true,
        getValue: () => demo.provider,
        getDisplay: () => getProviderLabel(demo.provider),
        getOptions: () => [
          { value: 'openai', label: 'OpenAI' },
          { value: 'gemini', label: 'Gemini' },
        ],
      },
      { type: 'text', value: '.' },
      { type: 'break' },
      { type: 'text', value: `${tExample('stt.maxDurationPrefix', isEnglish)} ` },
      {
        type: 'select',
        field: 'maxDurationSec',
        label: isEnglish ? 'Maximum duration' : 'Durée maximale',
        showCheckmark: true,
        getValue: () => String(demo.maxDurationSec),
        getDisplay: () => `${demo.maxDurationSec} ${tExample('stt.seconds', isEnglish)}`,
        getOptions: () =>
          [5, 10, 15, 20, 30].map((s) => ({
            value: String(s),
            label: `${s} ${tExample('stt.seconds', isEnglish)}`,
          })),
      },
      { type: 'text', value: '.' },
    ];
    renderSentence(sentenceHost, tokens, {
      state,
      caps: resolvedCaps,
      onEdit: (token, anchor) => onEditSttField?.(token, anchor),
    });
    trySec.appendChild(sentenceHost);

    // Actions
    const actions = el('div', 'vk-quiz-actions');
    const speakBtn = el('button', 'vk-btn vk-btn-primary', tExample('stt.action.speak', isEnglish));
    speakBtn.type = 'button';
    speakBtn.id = 'btn-stt-speak';
    speakBtn.disabled = isListening || isTranscribing || (state.connectionState === 'connected' && !supportsStt);
    speakBtn.addEventListener('click', () => onSttStart?.());
    actions.appendChild(speakBtn);

    const finishBtn = el('button', 'vk-btn vk-btn-primary', tExample('stt.action.finish', isEnglish));
    finishBtn.type = 'button';
    finishBtn.id = 'btn-stt-finish';
    finishBtn.disabled = !isListening;
    finishBtn.addEventListener('click', () => onSttFinish?.());
    actions.appendChild(finishBtn);

    const cancelBtn = el('button', 'vk-btn vk-btn-ghost', tExample('stt.action.cancel', isEnglish));
    cancelBtn.type = 'button';
    cancelBtn.id = 'btn-stt-cancel';
    cancelBtn.disabled = !isListening && !isTranscribing;
    cancelBtn.addEventListener('click', () => onSttCancel?.());
    actions.appendChild(cancelBtn);

    const copyBtn = el('button', 'vk-btn vk-btn-ghost', tExample('stt.action.copy', isEnglish));
    copyBtn.type = 'button';
    copyBtn.id = 'btn-stt-copy';
    copyBtn.disabled = !demo.transcript;
    copyBtn.addEventListener('click', () => onSttCopy?.());
    actions.appendChild(copyBtn);

    const clearBtn = el('button', 'vk-btn vk-btn-ghost', tExample('stt.action.clear', isEnglish));
    clearBtn.type = 'button';
    clearBtn.id = 'btn-stt-clear';
    clearBtn.disabled = !demo.transcript && !demo.interimText;
    clearBtn.addEventListener('click', () => onSttClear?.());
    actions.appendChild(clearBtn);

    trySec.appendChild(actions);

    // Sound level meter
    const levelWrap = el('div', 'vk-stt-meter-wrap');
    levelWrap.appendChild(el('span', 'vk-stt-meter-label', tExample('stt.levelLabel', isEnglish)));
    const meterTrack = el('div', 'vk-stt-meter-track');
    const meterFill = el('div', 'vk-stt-meter-fill');
    meterFill.id = 'stt-level-fill';
    meterFill.style.width = `${Math.max(0, Math.min(100, demo.levelPercent || 0))}%`;
    meterTrack.appendChild(meterFill);
    levelWrap.appendChild(meterTrack);
    trySec.appendChild(levelWrap);

    // Status
    const statusText = demo.error || tExample(`stt.status.${demo.phase || 'idle'}`, isEnglish);
    const statusBox = el(
      'div',
      `vk-example-status${demo.error || demo.phase === 'silence' ? ' is-error' : isListening ? ' is-active' : ''}`,
      statusText
    );
    statusBox.id = 'stt-demo-status';
    trySec.appendChild(statusBox);

    // Transcription output box
    const resultCard = el('div', 'vk-stt-result-card');
    resultCard.appendChild(el('div', 'vk-stt-result-label', tExample('stt.resultLabel', isEnglish)));
    const outputText = demo.transcript || demo.interimText || tExample('stt.resultPlaceholder', isEnglish);
    const resultBody = el(
      'p',
      `vk-stt-result-text${!demo.transcript && !demo.interimText ? ' is-placeholder' : ''}`,
      outputText
    );
    resultBody.id = 'stt-demo-transcript';
    resultCard.appendChild(resultBody);
    trySec.appendChild(resultCard);

    trySec.appendChild(el('p', 'vk-example-note', tExample('stt.hardwareNote', isEnglish)));

    root.appendChild(trySec);
    root.appendChild(renderUnderstandDetails(app, isEnglish));
    return root;
  }

  function renderAssistantExample(app, state, isEnglish) {
    const root = el('div', 'vk-apps-layout vk-example-detail');
    root.setAttribute('translate', 'no');

    const activeId = state.activeApplication?.id || PERSONAL_ASSISTANT_APP_ID;
    const isAssistantActive = activeId === PERSONAL_ASSISTANT_APP_ID;
    const badge = isAssistantActive
      ? el('span', 'vk-app-badge', tExample('catalog.badge.active', isEnglish))
      : null;

    root.appendChild(renderTopBar(app, isEnglish, badge));
    root.appendChild(renderPedagogyHeader(app, isEnglish));

    const trySec = el('section', 'vk-example-section vk-example-try');
    trySec.appendChild(el('h2', 'vk-example-section-label', tExample('section.try', isEnglish)));
    trySec.appendChild(el('p', 'vk-example-discover-text', tExample('assistant.summary', isEnglish)));

    // Compact summary of current My Assistant config (never duplicates the form)
    const cfg = state.draftConfig || {};
    const summaryLine = `${tExample('assistant.currentConfig', isEnglish)} ${cfg.assistantName || 'Oscar'} · ${getProviderLabel(cfg.provider)} · ${cfg.voice || ''} · ${getLanguageDisplay(cfg.language, isEnglish)} · ${cfg.volume ?? 65} %`;
    trySec.appendChild(el('div', 'vk-example-status', summaryLine));

    const actions = el('div', 'vk-quiz-actions');
    const openBtn = el('button', 'vk-btn vk-btn-primary', tExample('assistant.openMain', isEnglish));
    openBtn.type = 'button';
    openBtn.id = 'btn-assistant-open-main';
    openBtn.addEventListener('click', () => onConfigureAssistant?.());
    actions.appendChild(openBtn);

    if (!isAssistantActive && state.capabilities?.supportsApplications) {
      const actBtn = el('button', 'vk-btn vk-btn-ghost', tExample('assistant.activate', isEnglish));
      actBtn.type = 'button';
      actBtn.id = 'btn-assistant-activate';
      actBtn.disabled = Boolean(state.appTransferInFlight);
      actBtn.addEventListener('click', () => onActivateAssistant?.());
      actions.appendChild(actBtn);
    }

    trySec.appendChild(actions);
    root.appendChild(trySec);
    root.appendChild(renderUnderstandDetails(app, isEnglish));
    return root;
  }

  function renderVoiceCommandsExample(app, state, isEnglish) {
    const root = el('div', 'vk-apps-layout vk-example-detail');
    root.setAttribute('translate', 'no');
    root.appendChild(renderTopBar(app, isEnglish));
    root.appendChild(renderPedagogyHeader(app, isEnglish));

    const demo = state.voiceCommandsDemo;
    const supportsCmd = Boolean(state.capabilities?.supportsVoiceCommandsDemo);
    const isListening = demo.phase === 'listening';
    const isProcessing = demo.phase === 'processing';

    const trySec = el('section', 'vk-example-section vk-example-try');
    trySec.appendChild(el('h2', 'vk-example-section-label', tExample('section.try', isEnglish)));

    if (state.connectionState === 'connected' && !supportsCmd) {
      const warn = el('div', 'vk-apps-compat-banner');
      warn.appendChild(el('p', 'vk-apps-compat-text', tExample('cmd.status.firmwareRequired', isEnglish)));
      const upBtn = el('button', 'vk-btn vk-btn-primary vk-btn-sm', tExample('catalog.compat.updateBtn', isEnglish));
      upBtn.type = 'button';
      upBtn.addEventListener('click', () => onOpenFirmwareUpdate?.());
      warn.appendChild(upBtn);
      trySec.appendChild(warn);
    }

    const actions = el('div', 'vk-quiz-actions');
    const speakBtn = el('button', 'vk-btn vk-btn-primary', tExample('cmd.action.speak', isEnglish));
    speakBtn.type = 'button';
    speakBtn.id = 'btn-cmd-speak';
    speakBtn.disabled = isListening || isProcessing || (state.connectionState === 'connected' && !supportsCmd);
    speakBtn.addEventListener('click', () => onVoiceCommandStart?.());
    actions.appendChild(speakBtn);

    const finishBtn = el('button', 'vk-btn vk-btn-primary', tExample('cmd.action.finish', isEnglish));
    finishBtn.type = 'button';
    finishBtn.id = 'btn-cmd-finish';
    finishBtn.disabled = !isListening;
    finishBtn.addEventListener('click', () => onVoiceCommandFinish?.());
    actions.appendChild(finishBtn);

    const cancelBtn = el('button', 'vk-btn vk-btn-ghost', tExample('cmd.action.cancel', isEnglish));
    cancelBtn.type = 'button';
    cancelBtn.id = 'btn-cmd-cancel';
    cancelBtn.disabled = !isListening && !isProcessing;
    cancelBtn.addEventListener('click', () => onVoiceCommandCancel?.());
    actions.appendChild(cancelBtn);

    trySec.appendChild(actions);

    const statusText = demo.error || tExample(`cmd.status.${demo.phase || 'idle'}`, isEnglish);
    const statusBox = el(
      'div',
      `vk-example-status${demo.error ? ' is-error' : isListening ? ' is-active' : ''}`,
      statusText
    );
    statusBox.id = 'cmd-demo-status';
    trySec.appendChild(statusBox);

    // Structured result panel
    const resPanel = el('div', 'vk-cmd-result-panel');
    resPanel.id = 'cmd-demo-result';
    if (!demo.lastResult) {
      resPanel.appendChild(el('p', 'vk-stt-result-text is-placeholder', tExample('cmd.noneYet', isEnglish)));
    } else {
      const r = demo.lastResult;
      const rows = [
        [tExample('cmd.heardLabel', isEnglish), r.transcript ? `« ${r.transcript} »` : '—'],
        [tExample('cmd.recognizedLabel', isEnglish), r.recognized ? r.command : tExample('cmd.unknown', isEnglish)],
        [tExample('cmd.paramLabel', isEnglish), r.param || '—'],
        [tExample('cmd.resultLabel', isEnglish), r.executed ? r.result : r.error || tExample('cmd.unknown', isEnglish)],
      ];
      for (const [k, v] of rows) {
        const row = el('div', 'vk-cmd-result-row');
        row.appendChild(el('span', 'vk-cmd-result-key', k));
        row.appendChild(el('span', 'vk-cmd-result-val', v));
        resPanel.appendChild(row);
      }
    }
    trySec.appendChild(resPanel);

    // Allowed commands list (closed allow-list)
    const listWrap = el('div', 'vk-cmd-list-wrap');
    listWrap.appendChild(el('h3', 'vk-cmd-list-title', tExample('cmd.availableTitle', isEnglish)));
    const grid = el('div', 'vk-cmd-grid');
    for (const item of ALLOWED_VOICE_COMMANDS) {
      const chip = el('div', 'vk-cmd-chip');
      chip.appendChild(el('span', 'vk-cmd-phrase', isEnglish ? item.phrase.en : item.phrase.fr));
      chip.appendChild(
        el('code', 'vk-code-inline', item.param ? `${item.command}(${item.param})` : `${item.command}()`)
      );
      grid.appendChild(chip);
    }
    listWrap.appendChild(grid);
    trySec.appendChild(listWrap);

    trySec.appendChild(el('p', 'vk-example-note', tExample('cmd.networkNote', isEnglish)));

    root.appendChild(trySec);
    root.appendChild(renderUnderstandDetails(app, isEnglish));
    return root;
  }

  function renderQuizConfigurator(app, state, isEnglish) {
    const root = el('div', 'vk-apps-layout vk-quiz-config-layout vk-example-detail');
    root.setAttribute('translate', 'no');

    const activeId = state.activeApplication?.id || PERSONAL_ASSISTANT_APP_ID;
    const isQuizActive = activeId === INTERACTIVE_QUIZ_APP_ID;
    const isPreview = Boolean(state.activeApplication?.preview);
    const supportsApps = Boolean(state.capabilities?.supportsApplications);
    const busy = Boolean(state.appTransferInFlight);

    const badge = isQuizActive
      ? el(
          'span',
          `vk-app-badge${isPreview ? ' is-preview' : ''}`,
          isPreview
            ? tExample('catalog.badge.preview', isEnglish)
            : tExample('catalog.badge.active', isEnglish)
        )
      : null;

    root.appendChild(renderTopBar(app, isEnglish, badge));
    root.appendChild(renderPedagogyHeader(app, isEnglish));

    const trySec = el('section', 'vk-example-section vk-example-try');
    trySec.appendChild(el('h2', 'vk-example-section-label', tExample('section.try', isEnglish)));

    if (!supportsApps && state.connectionState === 'connected') {
      const warn = el('div', 'vk-apps-compat-banner');
      warn.appendChild(
        el(
          'p',
          'vk-apps-compat-text',
          isEnglish
            ? 'Update your CoreS3 firmware to v0.5.0 or later to preview or activate Interactive Quiz.'
            : 'Mettez à jour le firmware de votre CoreS3 vers la v0.5.0 ou supérieure pour essayer ou activer le Quiz interactif.'
        )
      );
      trySec.appendChild(warn);
    }

    const resolvedCaps = resolveCapabilities(state);
    const sentenceHost = el('div', 'vk-sentence-host vk-quiz-sentence');
    sentenceHost.id = 'quiz-interactive-sentences';
    if (state.quizCatalog) {
      const tokens = buildQuizSentenceTokens(state.quizCatalog, isEnglish);
      renderSentence(sentenceHost, tokens, {
        state,
        caps: resolvedCaps,
        onEdit: (token, anchor) => onEditQuizField?.(token, anchor),
      });
    } else {
      sentenceHost.appendChild(
        el('p', 'vk-apps-subtitle', isEnglish ? 'Loading quiz catalog...' : 'Chargement du catalogue de quiz...')
      );
    }
    trySec.appendChild(sentenceHost);

    if (state.appTransferProgress) {
      const prog = el('div', 'vk-quiz-progress');
      const pct = Math.max(0, Math.min(100, Number(state.appTransferProgress.percent || 0)));
      prog.appendChild(
        el(
          'div',
          'vk-quiz-progress-label',
          state.appTransferProgress.label ||
            (isEnglish ? `Transferring to CoreS3 (${pct}%)...` : `Transfert vers le CoreS3 (${pct} %)...`)
        )
      );
      const bar = el('div', 'vk-quiz-progress-bar');
      const fill = el('div', 'vk-quiz-progress-fill');
      fill.style.width = `${pct}%`;
      bar.appendChild(fill);
      prog.appendChild(bar);
      trySec.appendChild(prog);
    }

    const actions = el('div', 'vk-quiz-actions');
    const previewBtn = el(
      'button',
      'vk-btn vk-btn-ghost',
      isEnglish ? 'Try on my CoreS3' : 'Essayer sur mon CoreS3'
    );
    previewBtn.type = 'button';
    previewBtn.id = 'btn-quiz-preview';
    previewBtn.disabled = busy || !supportsApps || !state.quizCatalog;
    previewBtn.addEventListener('click', () => onPreviewQuiz?.());
    actions.appendChild(previewBtn);

    const activateBtn = el(
      'button',
      'vk-btn vk-btn-primary',
      isEnglish ? 'Activate on my CoreS3' : 'Activer sur mon CoreS3'
    );
    activateBtn.type = 'button';
    activateBtn.id = 'btn-quiz-activate';
    activateBtn.disabled = busy || !supportsApps || !state.quizCatalog;
    activateBtn.addEventListener('click', () => onActivateQuiz?.());
    actions.appendChild(activateBtn);

    if (isQuizActive && supportsApps) {
      const stopBtn = el(
        'button',
        'vk-btn vk-btn-ghost',
        isPreview
          ? isEnglish ? 'Stop preview' : 'Arrêter l’essai'
          : isEnglish ? 'Return to Personal Assistant' : 'Revenir à l’assistant personnel'
      );
      stopBtn.type = 'button';
      stopBtn.id = 'btn-quiz-stop';
      stopBtn.disabled = busy;
      stopBtn.addEventListener('click', () =>
        isPreview ? onStopApplication?.() : onActivateAssistant?.()
      );
      actions.appendChild(stopBtn);
    }

    trySec.appendChild(actions);

    if (state.quizLiveStatus) {
      const qs = state.quizLiveStatus;
      const statusCard = el('div', 'vk-quiz-live-status');
      const phaseLabel = isEnglish
        ? `Quiz state on CoreS3: ${qs.phase || 'ready'} · Score ${qs.score ?? 0}/${qs.totalQuestions ?? 0}`
        : `État du quiz sur le CoreS3 : ${qs.phase || 'prêt'} · Score ${qs.score ?? 0}/${qs.totalQuestions ?? 0}`;
      statusCard.appendChild(el('span', 'vk-quiz-live-text', phaseLabel));
      trySec.appendChild(statusCard);
    }

    root.appendChild(trySec);
    root.appendChild(renderUnderstandDetails(app, isEnglish));
    return root;
  }

  return {
    render(state) {
      if (!container) return;
      const isEnglish = document.documentElement.lang === 'en';
      container.innerHTML = '';

      const appId = state.configuringAppId;
      const app = appId ? registry.getById(appId) : null;

      if (!app) {
        container.appendChild(renderLibrary(state, isEnglish));
        return;
      }

      if (app.id === TTS_EXAMPLE_APP_ID) {
        container.appendChild(renderTtsExample(app, state, isEnglish));
      } else if (app.id === STT_EXAMPLE_APP_ID) {
        container.appendChild(renderSttExample(app, state, isEnglish));
      } else if (app.id === PERSONAL_ASSISTANT_APP_ID) {
        container.appendChild(renderAssistantExample(app, state, isEnglish));
      } else if (app.id === VOICE_COMMANDS_APP_ID) {
        container.appendChild(renderVoiceCommandsExample(app, state, isEnglish));
      } else if (app.id === INTERACTIVE_QUIZ_APP_ID) {
        container.appendChild(renderQuizConfigurator(app, state, isEnglish));
      } else {
        container.appendChild(renderLibrary(state, isEnglish));
      }
    },
  };
}
