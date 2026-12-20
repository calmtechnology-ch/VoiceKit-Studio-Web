/**
 * Fenêtre « Voir le code » orientée projet PlatformIO autonome — VoiceKit Studio v0.7.2.
 *
 * - Vue claire de haut en bas : En-tête compact -> Votre projet -> Téléchargement ZIP unique
 *   -> Avertissement avant action -> 3 sections repliables (code replié par défaut)
 * - Un seul conteneur de défilement vertical pour toute la fenêtre
 * - Coloration syntaxique locale sécurisée (DOM pur, zéro innerHTML pour les contenus)
 * - Génération ZIP 100 % navigateur (Local Edition et Web Edition)
 * - Accessibilité : Échap, focus contenu et restitué, états occupé/erreur, lecteur d'écran
 */

import { buildStandaloneProject } from '../apps/exampleCodeGenerator.js';
import { tExample } from '../apps/examplesI18n.js';
import { createZipBlob } from '../apps/zipBuilder.js';
import { createAppSvgIcon } from './appIcons.js';

const CPP_KEYWORDS = new Set([
  'auto', 'bool', 'break', 'case', 'char', 'class', 'const', 'constexpr',
  'continue', 'default', 'do', 'else', 'enum', 'false', 'for', 'if', 'inline',
  'int', 'namespace', 'nullptr', 'private', 'public', 'return', 'static',
  'struct', 'switch', 'true', 'uint8_t', 'uint16_t', 'uint32_t', 'int32_t',
  'size_t', 'using', 'void', 'while',
]);

const CPP_TYPES = new Set([
  'VoiceKit', 'VoiceKitConfig', 'VoiceProviderType', 'WiFiMode',
  'ToolRegistry', 'ToolArgs', 'ToolResult', 'ToolParam', 'ToolParamType',
  'ToolSecurityPolicy', 'String', 'QuizQuestion', 'VoiceCommandPhrase',
  'VoiceCommandMatch', 'M5', 'Serial',
]);

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined && text !== null) node.textContent = String(text);
  return node;
}

/**
 * Coloration syntaxique C++ locale sécurisée (construit des nœuds DOM sans innerHTML).
 */
export function highlightCppToFragment(source) {
  const frag = document.createDocumentFragment();
  const lines = String(source || '').split('\n');

  const tokenRegex =
    /(\/\/.*$|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|#\s*[a-zA-Z_]+|\b\d+(?:\.\d+)?\b|\b[A-Za-z_][A-Za-z0-9_]*\b)/g;

  lines.forEach((line, idx) => {
    let lastIdx = 0;
    tokenRegex.lastIndex = 0;
    let m;
    while ((m = tokenRegex.exec(line)) !== null) {
      if (m.index > lastIdx) {
        frag.appendChild(document.createTextNode(line.slice(lastIdx, m.index)));
      }
      const tok = m[0];
      let cls = '';
      if (tok.startsWith('//')) {
        cls = 'vk-tok-comment';
      } else if (tok.startsWith('"') || tok.startsWith("'")) {
        cls = 'vk-tok-string';
      } else if (tok.startsWith('#')) {
        cls = 'vk-tok-preproc';
      } else if (/^\d/.test(tok)) {
        cls = 'vk-tok-number';
      } else if (CPP_KEYWORDS.has(tok)) {
        cls = 'vk-tok-keyword';
      } else if (CPP_TYPES.has(tok)) {
        cls = 'vk-tok-type';
      }

      if (cls) {
        const span = document.createElement('span');
        span.className = cls;
        span.textContent = tok;
        frag.appendChild(span);
      } else {
        frag.appendChild(document.createTextNode(tok));
      }
      lastIdx = m.index + tok.length;
    }
    if (lastIdx < line.length) {
      frag.appendChild(document.createTextNode(line.slice(lastIdx)));
    }
    if (idx < lines.length - 1) {
      frag.appendChild(document.createTextNode('\n'));
    }
  });

  return frag;
}

function highlightIniToFragment(source) {
  const frag = document.createDocumentFragment();
  const lines = String(source || '').split('\n');
  lines.forEach((line, idx) => {
    const trimmed = line.trim();
    if (trimmed.startsWith(';') || trimmed.startsWith('#')) {
      frag.appendChild(el('span', 'vk-tok-comment', line));
    } else if (/^\[.+\]$/.test(trimmed)) {
      frag.appendChild(el('span', 'vk-tok-preproc', line));
    } else {
      const eq = line.indexOf('=');
      if (eq > 0 && !line.startsWith(' ')) {
        frag.appendChild(el('span', 'vk-tok-keyword', line.slice(0, eq)));
        frag.appendChild(document.createTextNode('='));
        frag.appendChild(el('span', 'vk-tok-string', line.slice(eq + 1)));
      } else {
        frag.appendChild(document.createTextNode(line));
      }
    }
    if (idx < lines.length - 1) {
      frag.appendChild(document.createTextNode('\n'));
    }
  });
  return frag;
}

function renderFileContentToFragment(file) {
  if (!file) return document.createDocumentFragment();
  if (file.language === 'cpp') {
    return highlightCppToFragment(file.content);
  }
  if (file.language === 'ini') {
    return highlightIniToFragment(file.content);
  }
  const frag = document.createDocumentFragment();
  frag.appendChild(document.createTextNode(String(file.content || '')));
  return frag;
}

function triggerBlobDownload(filename, blob) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.rel = 'noopener';
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}

export function createCodeViewerDialog({ dialogEl, onToast, getQuizCatalog } = {}) {
  let currentAppId = null;
  let currentParams = {};
  let selectedFilePath = 'src/main.cpp';
  let downloadInFlight = false;
  let lastTriggerEl = null;

  function isEnglish() {
    return document.documentElement.lang === 'en';
  }

  function restoreFocus() {
    if (lastTriggerEl && typeof lastTriggerEl.focus === 'function' && document.contains(lastTriggerEl)) {
      lastTriggerEl.focus();
    }
    lastTriggerEl = null;
  }

  if (dialogEl) {
    dialogEl.addEventListener('close', () => {
      restoreFocus();
    });
  }

  function render() {
    if (!dialogEl || !currentAppId) return;
    const en = isEnglish();
    const quizCatalog = typeof getQuizCatalog === 'function' ? getQuizCatalog() : null;
    const project = buildStandaloneProject(currentAppId, currentParams, {
      isEnglish: en,
      quizCatalog,
    });

    if (!project.files.some((f) => f.path === selectedFilePath)) {
      selectedFilePath = project.files[0]?.path || 'src/main.cpp';
    }

    dialogEl.replaceChildren();
    dialogEl.setAttribute('translate', 'no');
    dialogEl.setAttribute('aria-labelledby', 'vk-code-dialog-title');
    dialogEl.setAttribute('aria-describedby', 'vk-code-dialog-subtitle');

    const wrap = el('div', 'vk-code-dialog-body');

    // 1. En-tête compact : icône SVG + nom + sous-titre 1 phrase + bouton Fermer
    const header = el('div', 'vk-code-dialog-header');
    const titleGroup = el('div', 'vk-code-title-group');
    const iconBox = el('div', 'vk-code-app-icon');
    iconBox.appendChild(createAppSvgIcon(project.icon, 'vk-code-app-icon-svg'));
    titleGroup.appendChild(iconBox);

    const titleBox = el('div', 'vk-code-dialog-title-box');
    const titleEl = el('h2', 'vk-code-dialog-title', project.title);
    titleEl.id = 'vk-code-dialog-title';
    titleBox.appendChild(titleEl);
    const subtitleEl = el('p', 'vk-code-dialog-desc', project.subtitle);
    subtitleEl.id = 'vk-code-dialog-subtitle';
    titleBox.appendChild(subtitleEl);
    titleGroup.appendChild(titleBox);
    header.appendChild(titleGroup);

    const closeBtn = el('button', 'vk-btn vk-btn-ghost vk-btn-sm vk-code-close-btn', tExample('code.close', en));
    closeBtn.type = 'button';
    closeBtn.id = 'btn-code-close';
    closeBtn.setAttribute('aria-label', tExample('code.closeAria', en));
    closeBtn.addEventListener('click', () => dialogEl.close());
    header.appendChild(closeBtn);
    wrap.appendChild(header);

    // 2. Bloc « Votre projet » : cible matérielle + paramètres réellement exportés
    const summaryCard = el('section', 'vk-code-project-card');
    summaryCard.setAttribute('aria-label', tExample('code.projectHeading', en));
    summaryCard.appendChild(el('h3', 'vk-code-section-kicker', tExample('code.projectHeading', en)));

    const techStrip = el('div', 'vk-code-tech-strip');
    techStrip.appendChild(el('span', 'vk-code-tech-chip', project.board));
    techStrip.appendChild(el('span', 'vk-code-tech-chip', project.framework));
    techStrip.appendChild(el('span', 'vk-code-tech-chip is-accent', `VoiceKit v${project.voiceKitVersion}`));
    summaryCard.appendChild(techStrip);

    const paramsList = el('dl', 'vk-code-params-grid');
    for (const item of project.summaryItems) {
      const pair = el('div', 'vk-code-param-item');
      pair.appendChild(el('dt', 'vk-code-param-label', item.label));
      pair.appendChild(el('dd', 'vk-code-param-value', item.value));
      paramsList.appendChild(pair);
    }
    summaryCard.appendChild(paramsList);
    wrap.appendChild(summaryCard);

    // 3. Action principale unique, visible immédiatement à 1366x768
    const ctaBox = el('div', 'vk-code-cta-box');
    const ctaRow = el('div', 'vk-code-cta-row');

    const dlBtn = el('button', 'vk-btn vk-btn-primary vk-code-download-btn', tExample('code.downloadZip', en));
    dlBtn.type = 'button';
    dlBtn.id = 'btn-code-download';
    dlBtn.setAttribute('aria-describedby', 'vk-code-archive-meta');

    const statusLine = el('p', 'vk-code-download-status');
    statusLine.id = 'vk-code-download-status';
    statusLine.setAttribute('role', 'status');
    statusLine.setAttribute('aria-live', 'polite');

    dlBtn.addEventListener('click', () => {
      if (downloadInFlight) return;
      downloadInFlight = true;
      dlBtn.disabled = true;
      dlBtn.setAttribute('aria-busy', 'true');
      dlBtn.textContent = tExample('code.downloading', en);
      statusLine.textContent = '';
      statusLine.classList.remove('is-error', 'is-ok');

      try {
        const blob = createZipBlob(project.zipEntries);
        triggerBlobDownload(project.archiveName, blob);
        const msg = tExample('code.downloadStarted', en, { archive: project.archiveName });
        statusLine.textContent = msg;
        statusLine.classList.add('is-ok');
        onToast?.('success', msg);
      } catch {
        const errMsg = tExample('code.downloadError', en);
        statusLine.textContent = errMsg;
        statusLine.classList.add('is-error');
        onToast?.('warning', errMsg);
      } finally {
        setTimeout(() => {
          downloadInFlight = false;
          dlBtn.disabled = false;
          dlBtn.removeAttribute('aria-busy');
          dlBtn.textContent = tExample('code.downloadZip', en);
        }, 350);
      }
    });
    ctaRow.appendChild(dlBtn);

    const archiveMeta = el('div', 'vk-code-archive-meta');
    archiveMeta.id = 'vk-code-archive-meta';
    const archiveNameRow = el('div', 'vk-code-archive-name-row');
    archiveNameRow.appendChild(el('span', 'vk-code-archive-label', tExample('code.archiveLabel', en)));
    archiveNameRow.appendChild(el('code', 'vk-code-inline', project.archiveName));
    archiveMeta.appendChild(archiveNameRow);
    archiveMeta.appendChild(el('p', 'vk-code-prereq-hint', project.prerequisitesHint));
    ctaRow.appendChild(archiveMeta);

    ctaBox.appendChild(ctaRow);
    ctaBox.appendChild(statusLine);
    wrap.appendChild(ctaBox);

    // 4. Avertissement clair avant toute action
    const warningBox = el('div', 'vk-code-warning-box');
    warningBox.setAttribute('role', 'note');
    warningBox.appendChild(el('p', 'vk-code-warning-title', project.warningTitle));
    warningBox.appendChild(el('p', 'vk-code-warning-detail', project.warningDetail));
    if (project.offlineNote) {
      warningBox.appendChild(el('p', 'vk-code-warning-note', project.offlineNote));
    }
    if (project.privacyNote) {
      warningBox.appendChild(el('p', 'vk-code-warning-note', project.privacyNote));
    }
    warningBox.appendChild(el('p', 'vk-code-security-note', tExample('code.secretsIncluded', en)));
    wrap.appendChild(warningBox);

    // 5. Trois sections repliables (toutes repliées par défaut)
    const detailsStack = el('div', 'vk-code-details-grid');

    // 5a. Comment utiliser ce projet ?
    const useDetails = el('details', 'vk-code-details');
    useDetails.id = 'vk-code-section-usage';
    useDetails.appendChild(el('summary', 'vk-code-summary', tExample('code.section.howToUse', en)));
    const stepsList = el('ol', 'vk-code-steps-list');
    for (const step of project.usageSteps) {
      stepsList.appendChild(el('li', 'vk-code-step-item', step));
    }
    useDetails.appendChild(stepsList);
    detailsStack.appendChild(useDetails);

    // 5b. Comment fonctionne le programme ?
    const worksDetails = el('details', 'vk-code-details');
    worksDetails.id = 'vk-code-section-works';
    worksDetails.appendChild(el('summary', 'vk-code-summary', tExample('code.section.howItWorks', en)));
    const fnList = el('ul', 'vk-code-fn-list');
    for (const fn of project.functions) {
      const li = el('li', 'vk-code-fn-item');
      li.appendChild(el('code', 'vk-code-inline', fn.name));
      li.appendChild(el('span', 'vk-code-fn-desc', ` — ${fn.detail}`));
      fnList.appendChild(li);
    }
    worksDetails.appendChild(fnList);
    detailsStack.appendChild(worksDetails);

    // 5c. Explorer le code source (replié au départ)
    const sourceDetails = el('details', 'vk-code-details');
    sourceDetails.id = 'vk-code-section-source';
    sourceDetails.appendChild(el('summary', 'vk-code-summary', tExample('code.section.exploreSource', en)));

    const sourceToolbar = el('div', 'vk-code-source-toolbar');
    const selectWrap = el('label', 'vk-code-file-select-wrap');
    selectWrap.appendChild(el('span', 'vk-code-file-select-label', tExample('code.fileSelectLabel', en)));

    const fileSelect = el('select', 'vk-code-file-select');
    fileSelect.id = 'vk-code-file-select';
    for (const f of project.files) {
      const opt = document.createElement('option');
      opt.value = f.path;
      opt.textContent = f.displayPath;
      if (f.path === selectedFilePath) opt.selected = true;
      fileSelect.appendChild(opt);
    }
    selectWrap.appendChild(fileSelect);
    sourceToolbar.appendChild(selectWrap);

    const copyBtn = el('button', 'vk-btn vk-btn-ghost vk-btn-sm', tExample('code.copy', en));
    copyBtn.type = 'button';
    copyBtn.id = 'btn-code-copy';
    sourceToolbar.appendChild(copyBtn);
    sourceDetails.appendChild(sourceToolbar);

    const pre = el('pre', 'vk-code-pre');
    const codeEl = el('code', 'vk-code-block');
    codeEl.id = 'vk-code-viewer-source';
    pre.appendChild(codeEl);
    sourceDetails.appendChild(pre);

    function updateSelectedFilePreview() {
      const activeFile = project.files.find((f) => f.path === selectedFilePath) || project.files[0];
      codeEl.replaceChildren(renderFileContentToFragment(activeFile));
      codeEl.dataset.filePath = activeFile?.path || '';
    }

    updateSelectedFilePreview();

    fileSelect.addEventListener('change', () => {
      selectedFilePath = fileSelect.value;
      updateSelectedFilePreview();
    });

    copyBtn.addEventListener('click', async () => {
      const activeFile = project.files.find((f) => f.path === selectedFilePath) || project.files[0];
      if (!activeFile) return;
      try {
        if (!navigator.clipboard?.writeText) {
          throw new Error('Clipboard unavailable');
        }
        await navigator.clipboard.writeText(activeFile.content);
        copyBtn.textContent = tExample('code.copied', en);
        onToast?.('success', tExample('code.copied', en));
        setTimeout(() => {
          copyBtn.textContent = tExample('code.copy', en);
        }, 1800);
      } catch {
        onToast?.('warning', tExample('code.copyFailed', en));
      }
    });

    if (project.githubUrl) {
      const refRow = el('div', 'vk-code-ref-row');
      const ghLink = el('a', 'vk-code-ref-link', tExample('code.github', en));
      ghLink.id = 'link-code-github';
      ghLink.href = project.githubUrl;
      ghLink.target = '_blank';
      ghLink.rel = 'noopener noreferrer';
      refRow.appendChild(ghLink);
      refRow.appendChild(
        el(
          'span',
          'vk-code-ref-note',
          `${tExample('code.githubNote', en)} (${project.officialPath})`
        )
      );
      sourceDetails.appendChild(refRow);
    }

    detailsStack.appendChild(sourceDetails);
    wrap.appendChild(detailsStack);

    dialogEl.appendChild(wrap);
  }

  return {
    open(appId, params = {}) {
      lastTriggerEl = document.activeElement instanceof HTMLElement ? document.activeElement : null;
      currentAppId = appId;
      currentParams = { ...(params || {}) };
      selectedFilePath = 'src/main.cpp';
      downloadInFlight = false;
      render();
      if (dialogEl && typeof dialogEl.showModal === 'function' && !dialogEl.open) {
        dialogEl.showModal();
        const focusTarget = dialogEl.querySelector('#btn-code-download') || dialogEl.querySelector('#btn-code-close');
        focusTarget?.focus();
      }
    },
    refresh(params) {
      if (params) currentParams = { ...params };
      if (dialogEl?.open) render();
    },
    close() {
      if (dialogEl?.open) dialogEl.close();
    },
  };
}
