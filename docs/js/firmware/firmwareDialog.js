/**
 * Fenêtre Firmware simplifiée — VoiceKit Studio v0.4.0.
 *
 * Principes :
 * - Une seule action principale par étape.
 * - Aucun jargon technique (binaires, manifeste, partitions, npm) sur la vue principale.
 * - Détection automatique du paquet générique validé (local ou GitHub Releases).
 * - 5 cas réels : À jour, Mise à jour disponible, Première installation, Version inconnue, Indisponible.
 * - Options avancées développeur repliables (paquet local manuel, offsets, SHA-256, journal, mode téléchargement).
 * - Progression réelle en octets écrits, vérification MD5 réelle, jamais de progression simulée.
 */

import { resolveFirmwareViewCase } from './firmwareCatalog.js';
import { CORES3_DOWNLOAD_MODE_STEPS, createFirmwareFlasher, mapFlashError } from './firmwareFlasher.js';
import { createFirmwareManager } from './firmwareManager.js';
import { formatBytesSize, formatHexOffset, getTotalPackageSize } from './firmwareManifest.js';
import { createFirmwareReleaseManager } from './firmwareReleaseManager.js';
import { checkChipCompatibility } from './firmwareValidator.js';

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined && text !== null) node.textContent = String(text);
  return node;
}

const GUIDED_PHASES = [
  { id: 'prepare', label: 'Préparation' },
  { id: 'write', label: 'Installation' },
  { id: 'verify', label: 'Vérification' },
  { id: 'reboot', label: 'Redémarrage' },
];

export function createFirmwareDialogController({
  dialogEl,
  coordinator,
  serialClient,
  getAppState,
  onStopVoice,
  onCancelSync,
  onExportBackup,
  onReconnectAfterFlash,
  onRecheckConnectedVersion,
  onOpenSetupWizard,
}) {
  const localManager = createFirmwareManager();
  const releaseManager = createFirmwareReleaseManager();
  const flasher = createFirmwareFlasher();

  let step = 'home'; // 'home' | 'preparing' | 'verify' | 'confirm' | 'flashing' | 'done'
  let activePackage = null; // { source, manifest, fileMap, validation, authenticityStatus }
  let detectedChip = '';
  let selectedPort = null;
  let boardConfirmed = false;
  let flashMode = 'update'; // 'update' | 'full'
  let currentPhase = '';
  let progressPercent = 0;
  let writtenBytes = 0;
  let totalBytes = 0;
  let downloadPercent = 0;
  let errorInfo = null;
  let reconnectStatus = 'idle'; // 'idle' | 'waiting' | 'connected' | 'port_changed' | 'failed'
  let reconnectedDeviceInfo = null;
  let showReleaseNotes = false;
  let showUnknownInstall = false;
  const flashLogs = [];

  const dirInput = document.createElement('input');
  dirInput.type = 'file';
  dirInput.multiple = true;
  dirInput.setAttribute('webkitdirectory', '');
  dirInput.hidden = true;
  document.body.appendChild(dirInput);

  const filesInput = document.createElement('input');
  filesInput.type = 'file';
  filesInput.multiple = true;
  filesInput.accept = '.json,.bin';
  filesInput.hidden = true;
  document.body.appendChild(filesInput);

  function addLog(line) {
    const time = new Date().toTimeString().slice(0, 8);
    flashLogs.push(`${time} ${line}`);
    if (flashLogs.length > 200) flashLogs.shift();
  }

  function isCriticalWriteActive() {
    return step === 'flashing';
  }

  if (dialogEl) {
    dialogEl.addEventListener('cancel', (e) => {
      if (isCriticalWriteActive()) {
        e.preventDefault();
      } else {
        close();
      }
    });
  }

  async function handleManualLocalFiles(fileList) {
    errorInfo = null;
    try {
      const pkg = await localManager.loadLocalFiles(fileList);
      addLog(`Paquet manuel chargé : v${pkg.manifest?.firmwareVersion || '?'}`);
      if (!pkg.validation.valid) {
        errorInfo = { code: 'INVALID_PACKAGE', message: pkg.validation.errors.join(' ') };
      } else {
        activePackage = pkg;
        const appState = getAppState();
        const hasCompatibleInstalled =
          appState?.connectionState === 'connected' && appState?.deviceInfo?.firmware === 'VoiceKit-Studio';
        flashMode = pkg.manifest.packageType === 'full' && !hasCompatibleInstalled ? 'full' : 'update';
        await beginGuidedPortSelection();
        return;
      }
    } catch (err) {
      errorInfo = { code: 'PACKAGE_LOAD_ERROR', message: err.message };
    }
    render();
  }

  dirInput.addEventListener('change', (e) => {
    if (e.target.files?.length) handleManualLocalFiles(e.target.files);
    dirInput.value = '';
  });

  filesInput.addEventListener('change', (e) => {
    if (e.target.files?.length) handleManualLocalFiles(e.target.files);
    filesInput.value = '';
  });

  async function refreshCatalog() {
    errorInfo = null;
    await releaseManager.checkAvailableFirmware();
    render();
  }

  async function open() {
    if (!dialogEl) return;
    errorInfo = null;
    step = 'home';
    activePackage = null;
    detectedChip = '';
    selectedPort = null;
    boardConfirmed = false;
    currentPhase = '';
    progressPercent = 0;
    writtenBytes = 0;
    totalBytes = 0;
    downloadPercent = 0;
    reconnectStatus = 'idle';
    reconnectedDeviceInfo = null;
    showReleaseNotes = false;
    showUnknownInstall = false;

    await releaseManager.checkAvailableFirmware();
    render();
    if (!dialogEl.open) dialogEl.showModal();
  }

  async function close() {
    if (isCriticalWriteActive()) return;
    await flasher.disconnect();
    coordinator.releaseFromFlasher();
    if (dialogEl?.open) dialogEl.close();
  }

  async function prepareCatalogPackageAndSelectPort({ forceFull = false } = {}) {
    errorInfo = null;
    const entry = releaseManager.getActiveEntry();
    if (!entry) {
      errorInfo = { code: 'NO_PACKAGE', message: 'Le firmware n’est pas disponible actuellement.' };
      render();
      return;
    }

    step = 'preparing';
    downloadPercent = 0;
    render();

    try {
      const pkg = await releaseManager.downloadEntryPackage(entry, {
        onProgress: ({ percent }) => {
          downloadPercent = percent;
          render();
        },
      });
      if (!pkg.validation.valid) {
        throw new Error(pkg.validation.errors.join(' '));
      }
      activePackage = pkg;
      const appState = getAppState();
      const hasCompatibleInstalled =
        appState?.connectionState === 'connected' && appState?.deviceInfo?.firmware === 'VoiceKit-Studio';
      flashMode = forceFull || (pkg.manifest.packageType === 'full' && !hasCompatibleInstalled) ? 'full' : 'update';
      addLog(`Firmware v${pkg.manifest.firmwareVersion} prêt et vérifié (SHA-256).`);
      await beginGuidedPortSelection();
    } catch (err) {
      errorInfo = { code: 'DOWNLOAD_ERROR', message: err.message || 'Impossible de préparer le firmware.' };
      step = 'home';
      render();
    }
  }

  async function beginGuidedPortSelection() {
    errorInfo = null;
    if (!activePackage || !activePackage.validation.valid) {
      errorInfo = { code: 'INVALID_PACKAGE', message: 'Aucun firmware valide n’est prêt.' };
      step = 'home';
      render();
      return;
    }

    if (!flasher.isWebSerialAvailable()) {
      errorInfo = {
        code: 'WEB_SERIAL_UNAVAILABLE',
        message: 'Ouvre VoiceKit Studio dans Google Chrome ou Microsoft Edge pour installer le firmware.',
      };
      step = 'home';
      render();
      return;
    }

    try {
      await coordinator.acquireForFlasher({
        serialClient,
        onStopVoice,
        onCancelSync,
      });

      addLog('Sélection du port USB du CoreS3…');
      selectedPort = await flasher.selectPort();

      step = 'verify';
      currentPhase = 'bootloader';
      render();

      const probe = await flasher.connectAndIdentify({
        port: selectedPort,
        onPhase: (phaseId, label) => {
          currentPhase = phaseId;
          addLog(label);
          render();
        },
        onLog: (line) => addLog(line),
      });

      detectedChip = probe.chipName;
      const compat = checkChipCompatibility(detectedChip, activePackage.manifest);
      if (!compat.compatible) {
        await flasher.disconnect();
        coordinator.releaseFromFlasher();
        errorInfo = { code: 'WRONG_CHIP', message: compat.reason };
        step = 'home';
        render();
        return;
      }

      step = 'confirm';
      render();
    } catch (err) {
      await flasher.disconnect();
      coordinator.releaseFromFlasher();
      errorInfo = mapFlashError(err);
      addLog(`Erreur : ${errorInfo.message}`);
      step = 'home';
      render();
    }
  }

  async function handleStartFlash() {
    if (!activePackage || !activePackage.validation.valid || !boardConfirmed) return;

    errorInfo = null;
    step = 'flashing';
    currentPhase = 'prepare';
    progressPercent = 0;
    writtenBytes = 0;
    totalBytes = getTotalPackageSize(activePackage.manifest);
    render();

    try {
      const result = await flasher.flashPackage({
        manifest: activePackage.manifest,
        fileMap: activePackage.fileMap,
        mode: flashMode,
        onPhase: (phaseId, label) => {
          currentPhase = phaseId;
          addLog(label);
          render();
        },
        onProgress: (p) => {
          progressPercent = p.percent ?? progressPercent;
          writtenBytes = p.writtenBytes ?? writtenBytes;
          totalBytes = p.totalBytes ?? totalBytes;
          renderProgressOnly();
        },
        onLog: (line) => addLog(line),
      });

      coordinator.releaseFromFlasher();
      step = 'done';
      reconnectStatus = 'waiting';
      addLog(`Installation vérifiée (${result.writtenBytes} octets). Redémarrage du CoreS3…`);
      render();

      await new Promise((r) => setTimeout(r, 2600));
      try {
        const info = await onReconnectAfterFlash(result.port);
        reconnectedDeviceInfo = info;
        reconnectStatus = 'connected';
        addLog(`CoreS3 reconnecté : v${info.version}.`);
      } catch (reconnErr) {
        reconnectStatus = 'port_changed';
        addLog(`Reconnexion manuelle nécessaire (${reconnErr.message}).`);
      }
      render();
    } catch (err) {
      await flasher.disconnect();
      coordinator.releaseFromFlasher();
      errorInfo = mapFlashError(err);
      addLog(`Échec installation : ${errorInfo.message}`);
      step = 'home';
      render();
    }
  }

  function renderProgressOnly() {
    const bar = dialogEl?.querySelector('.vk-fw-progress-fill');
    const pctEl = dialogEl?.querySelector('.vk-fw-progress-pct');
    if (bar) bar.style.width = `${progressPercent}%`;
    if (pctEl) pctEl.textContent = `${progressPercent} %`;
  }

  function renderAdvancedSection(entry) {
    const details = el('details', 'vk-fw-advanced');
    details.append(el('summary', '', 'Options avancées'));

    const m = activePackage?.manifest || entry?.manifest || null;
    if (m) {
      const tech = el('div', 'vk-fw-kv');
      const items = [
        ['Carte cible', m.targetBoard || '—'],
        ['Processeur', detectedChip || m.targetChip || 'ESP32-S3'],
        ['Version VoiceKit', m.voiceKitVersion ? `v${m.voiceKitVersion}` : '—'],
        ['Taille totale', formatBytesSize(getTotalPackageSize(m))],
        ['Flash', `${m.flashSize || '—'} · ${m.flashMode || '—'} · ${m.flashFreq || '—'}`],
        ['Partitions', m.partitionScheme || '—'],
      ];
      items.forEach(([k, v]) => {
        const item = el('div', 'vk-fw-kv-item');
        item.append(el('span', 'vk-fw-kv-k', k), el('strong', 'vk-fw-kv-v', v));
        tech.append(item);
      });
      details.append(tech);

      if (Array.isArray(m.files) && m.files.length > 0) {
        const fileList = el('ul', 'vk-fw-file-list');
        m.files.forEach((f) => {
          fileList.append(
            el(
              'li',
              '',
              `${f.role} (${f.path}) @ ${formatHexOffset(f.offset)} — ${formatBytesSize(f.size)} — SHA-256 ${String(f.sha256 || '').slice(0, 12)}…`
            )
          );
        });
        details.append(fileList);
      }
    }

    const devActions = el('div', 'vk-fw-actions');
    const localDirBtn = el('button', 'vk-btn-ghost vk-fw-btn-dark vk-btn-sm', 'Installer un dossier local…');
    localDirBtn.type = 'button';
    localDirBtn.addEventListener('click', () => dirInput.click());

    const localFilesBtn = el('button', 'vk-btn-ghost vk-fw-btn-dark vk-btn-sm', 'Sélectionner des fichiers…');
    localFilesBtn.type = 'button';
    localFilesBtn.addEventListener('click', () => filesInput.click());

    const appState = getAppState();
    devActions.append(localDirBtn, localFilesBtn);
    if (appState?.connectionState === 'connected' && typeof onExportBackup === 'function') {
      const backupBtn = el('button', 'vk-btn-ghost vk-fw-btn-dark vk-btn-sm', 'Exporter mes réglages');
      backupBtn.type = 'button';
      backupBtn.addEventListener('click', () => onExportBackup());
      devActions.append(backupBtn);
    }
    details.append(devActions);

    const helpBox = el('div', 'vk-fw-help-box');
    helpBox.append(el('strong', '', 'Mode téléchargement manuel M5Stack CoreS3 :'));
    const ol = el('ol', 'vk-fw-steps-list');
    CORES3_DOWNLOAD_MODE_STEPS.forEach((s) => ol.append(el('li', '', s)));
    helpBox.append(ol);
    details.append(helpBox);

    if (flashLogs.length > 0) {
      details.append(el('pre', 'vk-fw-log', flashLogs.join('\n')));
    }
    return details;
  }

  function renderHomeStep(body, appState, entry) {
    const viewCase = resolveFirmwareViewCase({
      connected: appState?.connectionState === 'connected',
      deviceInfo: appState?.deviceInfo,
      availableManifest: entry?.manifest || null,
    });

    if (viewCase.caseId === 'up_to_date') {
      body.append(el('p', 'vk-fw-hero-status is-good', '✓ Ton CoreS3 est à jour.'));
      body.append(el('p', 'vk-fw-version-line', `Version installée : v${viewCase.installedVersion}`));

      const actionsRow = el('div', 'vk-fw-actions');
      const closeBtn = el('button', 'vk-btn-primary', 'Fermer');
      closeBtn.type = 'button';
      closeBtn.addEventListener('click', () => close());
      actionsRow.append(closeBtn);
      body.append(actionsRow);

      const secondaryRow = el('div', 'vk-fw-links');
      const reinstallBtn = el('button', 'vk-link-btn', '▸ Réinstaller le firmware');
      reinstallBtn.type = 'button';
      reinstallBtn.addEventListener('click', () => prepareCatalogPackageAndSelectPort());
      secondaryRow.append(reinstallBtn);
      body.append(secondaryRow);
      return;
    }

    if (viewCase.caseId === 'update_available') {
      body.append(el('p', 'vk-fw-hero-status is-update', 'Une mise à jour est disponible.'));
      body.append(
        el(
          'p',
          'vk-fw-version-line',
          `Version installée : v${viewCase.installedVersion}  ·  Nouvelle version : v${viewCase.availableVersion}`
        )
      );

      if (viewCase.isUpgradeFromLegacy) {
        const legacyNote = el('div', 'vk-fw-alert is-warn');
        legacyNote.append(
          el(
            'p',
            '',
            'Tes réglages compatibles seront conservés. Après le redémarrage, l’assistant te proposera de configurer ton Wi-Fi et ta clé API.'
          )
        );
        body.append(legacyNote);
      }

      const actionsRow = el('div', 'vk-fw-actions');
      const updateBtn = el('button', 'vk-btn-primary', 'Mettre à jour le CoreS3');
      updateBtn.type = 'button';
      updateBtn.addEventListener('click', () => prepareCatalogPackageAndSelectPort());
      actionsRow.append(updateBtn);
      body.append(actionsRow);

      const notes = entry?.manifest?.releaseNotes;
      if (Array.isArray(notes) && notes.length > 0) {
        const secondaryRow = el('div', 'vk-fw-links');
        const notesBtn = el(
          'button',
          'vk-link-btn',
          showReleaseNotes ? '▾ Masquer les nouveautés' : '▸ Découvrir les nouveautés'
        );
        notesBtn.type = 'button';
        notesBtn.addEventListener('click', () => {
          showReleaseNotes = !showReleaseNotes;
          render();
        });
        secondaryRow.append(notesBtn);
        body.append(secondaryRow);

        if (showReleaseNotes) {
          const ul = el('ul', 'vk-fw-notes-list');
          notes.forEach((n) => ul.append(el('li', '', n)));
          body.append(ul);
        }
      }
      return;
    }

    if (viewCase.caseId === 'first_install') {
      body.append(el('p', 'vk-fw-hero-status', 'Installer VoiceKit'));
      body.append(
        el(
          'p',
          'vk-fw-version-line',
          'Votre CoreS3 doit être préparé avant sa première utilisation avec VoiceKit Studio.'
        )
      );

      const actionsRow = el('div', 'vk-fw-actions');
      const installBtn = el('button', 'vk-btn-primary', 'Installer VoiceKit');
      installBtn.type = 'button';
      installBtn.addEventListener('click', () => prepareCatalogPackageAndSelectPort({ forceFull: true }));
      actionsRow.append(installBtn);
      body.append(actionsRow);
      return;
    }

    if (viewCase.caseId === 'unknown_version') {
      body.append(el('p', 'vk-fw-hero-status is-warn', 'La version installée n’a pas pu être identifiée.'));
      body.append(
        el(
          'p',
          'vk-fw-version-line',
          'Vérifie que ton CoreS3 est bien branché, ou lance une installation volontaire.'
        )
      );

      const actionsRow = el('div', 'vk-fw-actions');
      const recheckBtn = el('button', 'vk-btn-primary', 'Vérifier à nouveau');
      recheckBtn.type = 'button';
      recheckBtn.addEventListener('click', async () => {
        if (typeof onRecheckConnectedVersion === 'function') {
          await onRecheckConnectedVersion();
        }
        await refreshCatalog();
      });
      actionsRow.append(recheckBtn);

      if (!showUnknownInstall) {
        const forceLink = el('button', 'vk-btn-ghost vk-fw-btn-dark', 'Installer VoiceKit quand même');
        forceLink.type = 'button';
        forceLink.addEventListener('click', () => {
          showUnknownInstall = true;
          render();
        });
        actionsRow.append(forceLink);
      } else {
        const confirmInstall = el('button', 'vk-btn-ghost vk-fw-btn-dark', 'Confirmer l’installation');
        confirmInstall.type = 'button';
        confirmInstall.addEventListener('click', () => prepareCatalogPackageAndSelectPort({ forceFull: true }));
        actionsRow.append(confirmInstall);
      }
      body.append(actionsRow);
      return;
    }

    // Cas E : Firmware indisponible
    body.append(el('p', 'vk-fw-hero-status is-warn', 'Le firmware n’est pas disponible actuellement.'));
    body.append(
      el(
        'p',
        'vk-fw-version-line',
        'Vérifie ta connexion Internet ou réessaie dans un instant.'
      )
    );
    const actionsRow = el('div', 'vk-fw-actions');
    const retryBtn = el('button', 'vk-btn-primary', 'Réessayer');
    retryBtn.type = 'button';
    retryBtn.addEventListener('click', () => refreshCatalog());
    actionsRow.append(retryBtn);
    body.append(actionsRow);
  }

  function render() {
    if (!dialogEl) return;
    dialogEl.replaceChildren();

    const appState = getAppState();
    const entry = releaseManager.getActiveEntry();

    const header = el('div', 'vk-fw-head');
    header.append(el('h2', 'vk-fw-title', 'Installer VoiceKit'));
    if (!isCriticalWriteActive()) {
      const closeBtn = el('button', 'vk-fw-close', '✕');
      closeBtn.type = 'button';
      closeBtn.setAttribute('aria-label', 'Fermer');
      closeBtn.addEventListener('click', () => close());
      header.append(closeBtn);
    }
    dialogEl.append(header);

    if (errorInfo) {
      const errBox = el('div', 'vk-fw-alert is-error');
      errBox.append(el('p', '', errorInfo.message));
      if (errorInfo.needsDownloadModeHelp) {
        const ol = el('ol', 'vk-fw-steps-list');
        CORES3_DOWNLOAD_MODE_STEPS.forEach((s) => ol.append(el('li', '', s)));
        errBox.append(ol);
      }
      dialogEl.append(errBox);
    }

    const body = el('div', 'vk-fw-body');

    if (step === 'home') {
      renderHomeStep(body, appState, entry);
    } else if (step === 'preparing') {
      body.append(el('p', 'vk-fw-hero-status', 'Préparation du firmware…'));
      body.append(el('p', 'vk-fw-version-line', `Téléchargement et vérification : ${downloadPercent} %`));
    } else if (step === 'verify') {
      body.append(el('p', 'vk-fw-hero-status', 'Identification de ton CoreS3…'));
      body.append(el('p', 'vk-fw-version-line', 'Laisse ton CoreS3 branché pendant la vérification.'));
    } else if (step === 'confirm') {
      const targetVer = activePackage?.manifest?.firmwareVersion || '';
      body.append(el('p', 'vk-fw-hero-status', `Prêt à installer VoiceKit v${targetVer}`));

      const consequence = el('div', 'vk-fw-alert is-warn');
      consequence.append(
        el(
          'p',
          '',
          flashMode === 'update'
            ? 'Le firmware actuel sera remplacé. Tes réglages compatibles seront conservés.'
            : 'Installation complète sur ton CoreS3. Les réglages précédents peuvent être réinitialisés.'
        )
      );
      body.append(consequence);

      const confirmBoardLabel = el('label', 'vk-fw-checkbox');
      const boardCb = document.createElement('input');
      boardCb.type = 'checkbox';
      boardCb.checked = boardConfirmed;
      boardCb.addEventListener('change', () => {
        boardConfirmed = boardCb.checked;
        render();
      });
      confirmBoardLabel.append(
        boardCb,
        el('span', '', 'Je confirme que l’appareil branché est bien un M5Stack CoreS3.')
      );
      body.append(confirmBoardLabel);

      const actionsRow = el('div', 'vk-fw-actions');
      const goBtn = el('button', 'vk-btn-primary', 'Confirmer l’installation');
      goBtn.type = 'button';
      goBtn.disabled = !boardConfirmed;
      goBtn.addEventListener('click', () => handleStartFlash());

      const cancelBtn = el('button', 'vk-btn-ghost vk-fw-btn-dark', 'Annuler');
      cancelBtn.type = 'button';
      cancelBtn.addEventListener('click', () => close());

      actionsRow.append(goBtn, cancelBtn);
      body.append(actionsRow);
    } else if (step === 'flashing') {
      body.append(el('p', 'vk-fw-hero-status', 'Installation de VoiceKit'));
      body.append(el('p', 'vk-fw-version-line', 'Laisse ton CoreS3 branché pendant l’installation.'));

      const progHead = el('div', 'vk-fw-progress-head');
      progHead.append(el('strong', 'vk-fw-progress-pct', `${progressPercent} %`));
      const progTrack = el('div', 'vk-fw-progress-track');
      const progFill = el('div', 'vk-fw-progress-fill');
      progFill.style.width = `${progressPercent}%`;
      progTrack.append(progFill);
      body.append(progHead, progTrack);

      const phaseList = el('ul', 'vk-fw-phases');
      const curIdx = GUIDED_PHASES.findIndex((p) => p.id === currentPhase);
      GUIDED_PHASES.forEach((p, idx) => {
        const statusCls = idx < curIdx ? 'is-done' : idx === curIdx ? 'is-active' : '';
        phaseList.append(
          el('li', statusCls, `${idx < curIdx ? '✓ ' : idx === curIdx ? '▸ ' : '○ '}${p.label}`)
        );
      });
      body.append(phaseList);
    } else if (step === 'done') {
      body.append(el('p', 'vk-fw-hero-status is-good', '✓ Installation terminée'));

      if (reconnectStatus === 'waiting') {
        body.append(el('p', 'vk-fw-version-line', 'Ton CoreS3 redémarre et se reconnecte…'));
      } else if (reconnectStatus === 'connected' && reconnectedDeviceInfo) {
        body.append(
          el(
            'p',
            'vk-fw-version-line',
            `Ton CoreS3 fonctionne maintenant avec VoiceKit v${reconnectedDeviceInfo.version}.`
          )
        );
      } else {
        body.append(
          el(
            'p',
            'vk-fw-version-line',
            'Ton CoreS3 a redémarré. Clique sur Reconnecter si Windows a changé le port USB.'
          )
        );
      }

      const actionsRow = el('div', 'vk-fw-actions');
      if (reconnectStatus !== 'connected') {
        const recBtn = el('button', 'vk-btn-primary', 'Reconnecter mon CoreS3');
        recBtn.type = 'button';
        recBtn.addEventListener('click', async () => {
          reconnectStatus = 'waiting';
          render();
          try {
            const info = await onReconnectAfterFlash(null);
            reconnectedDeviceInfo = info;
            reconnectStatus = 'connected';
          } catch (err) {
            reconnectStatus = 'failed';
            errorInfo = { code: 'RECONNECT_FAILED', message: err.message };
          }
          render();
        });
        actionsRow.append(recBtn);
      } else {
        const continueBtn = el('button', 'vk-btn-primary', 'Continuer');
        continueBtn.type = 'button';
        continueBtn.addEventListener('click', () => close());
        actionsRow.append(continueBtn);
      }

      if (reconnectStatus !== 'connected') {
        const doneBtn = el('button', 'vk-btn-ghost vk-fw-btn-dark', 'Fermer');
        doneBtn.type = 'button';
        doneBtn.addEventListener('click', () => close());
        actionsRow.append(doneBtn);
      }
      body.append(actionsRow);
    }

    dialogEl.append(body);
    dialogEl.append(renderAdvancedSection(entry));
  }

  return {
    open,
    close,
    refreshCatalog,
    getActiveCatalogEntry: () => releaseManager.getActiveEntry(),
  };
}
