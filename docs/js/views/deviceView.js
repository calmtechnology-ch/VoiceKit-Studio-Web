/**
 * Vue intégrée « Mon CoreS3 » — VoiceKit Studio v0.5.1.
 *
 * Remplace la fenêtre modale « Paramètres avancés » et ses cinq onglets
 * par une page intégrée fidèle à l'esthétique des phrases interactives :
 * - Trois groupes principaux : Connexions, Services IA, Mes assistants
 * - Trois sections techniques repliables (fermées par défaut) :
 *   Maintenance et mises à jour, Diagnostic, Réinitialisation
 * - Éditeurs contextuels (Wi-Fi, Clé API, Gestion des assistants) dans un <dialog>
 *   qui préservent strictement la saisie et le focus lors d'événements USB
 * - Autorisation physique USB demandée uniquement lors d'une opération sensible,
 *   avec reprise automatique à réception de setup_changed
 * - Construction DOM stricte, zéro stockage de secret, zéro actualisation DOM inutile quand Diagnostic est fermé
 */

import { RECOMMENDED_MIC_CONFIG, normalizeProvider } from '../configuration.js';
import { getFriendlyProviderError, getFriendlyWifiError } from '../errors/userMessages.js';
import { PROVIDER_API_KEY_URLS, formatWifiSignalQuality } from '../setup/setupState.js';
import { formatProviderName } from '../simple/capabilityResolver.js';
import {
  buildProfileMenuOptions,
  formatProfileMenuLabel,
  getActiveProfileStatus,
  shouldConfirmProfileSwitch,
} from '../simple/profileHelper.js';
import { APP_VERSION } from './viewRouter.js';

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined && text !== null) node.textContent = String(text);
  return node;
}

function formatBytes(bytes) {
  if (bytes === null || bytes === undefined || !Number.isFinite(Number(bytes))) return '—';
  const n = Number(bytes);
  if (n >= 1024 * 1024) return `${(n / (1024 * 1024)).toFixed(2)} Mo`;
  if (n >= 1024) return `${(n / 1024).toFixed(1)} Ko`;
  return `${n} o`;
}

function formatUptime(ms) {
  if (ms === null || ms === undefined || !Number.isFinite(Number(ms))) return '—';
  const totalSec = Math.floor(Number(ms) / 1000);
  const h = Math.floor(totalSec / 3600);
  const m = Math.floor((totalSec % 3600) / 60);
  const s = totalSec % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export function formatWifiReceptionSentence(rssiDbm, wifiConnected) {
  if (!wifiConnected) return 'Le Wi-Fi est actuellement hors ligne.';
  const n = Number(rssiDbm);
  if (!Number.isFinite(n) || n === 0) return 'La réception est active.';
  if (n >= -55) return 'La réception est excellente.';
  if (n >= -67) return 'La réception est bonne.';
  if (n >= -75) return 'La réception est moyenne.';
  return 'La réception est faible.';
}

export function createDeviceView({ container, dialogEl, fieldEditor, getState, actions }) {
  const openSections = {
    maintenance: false,
    diagnostics: false,
    reset: false,
  };

  // État du dialogue contextuel ('wifi' | 'provider' | 'profiles' | null)
  let activeModal = null;
  let modalProvider = null; // 'openai' | 'gemini'
  let wifiSsid = '';
  let wifiPassword = '';
  let wifiShowPass = false;
  let wifiFeedback = '';
  let wifiNeedsUsbAuth = false;

  let keyValue = '';
  let keyShow = false;
  let keyFeedback = '';
  let keyNeedsUsbAuth = false;

  let pendingAuthorizedAction = null;
  let restoreFocusEl = null;

  // Références DOM pour mise à jour sans recréer les champs saisis
  let mainConnectionsEl = null;
  let mainProvidersEl = null;
  let mainProfilesEl = null;
  let maintenanceBodyEl = null;
  let diagnosticsBodyEl = null;
  let resetBodyEl = null;
  let accordionBtns = {};
  let accordionPanels = {};

  // Références DOM dans le dialogue Wi-Fi / Clé API pour éviter toute perte de focus
  let modalRefs = {};

  if (dialogEl) {
    dialogEl.addEventListener('click', (e) => {
      if (e.target === dialogEl) closeModal();
    });
    dialogEl.addEventListener('cancel', () => {
      cleanupModalState();
    });
  }

  function cleanupModalState() {
    activeModal = null;
    modalProvider = null;
    wifiPassword = '';
    wifiFeedback = '';
    wifiNeedsUsbAuth = false;
    keyValue = '';
    keyShow = false;
    keyFeedback = '';
    keyNeedsUsbAuth = false;
    pendingAuthorizedAction = null;
    modalRefs = {};
    const target = restoreFocusEl;
    restoreFocusEl = null;
    if (target && typeof target.focus === 'function') {
      requestAnimationFrame(() => {
        if (document.contains(target)) target.focus({ preventScroll: true });
      });
    }
  }

  function closeModal() {
    if (dialogEl?.open) dialogEl.close();
    cleanupModalState();
  }

  function ensureLayout() {
    if (!container) return;
    if (container.querySelector('.vk-device-layout')) return;

    container.replaceChildren();
    const layout = el('div', 'vk-device-layout');

    // Grille 2 colonnes pour les 3 groupes principaux
    const topGrid = el('div', 'vk-device-columns');

    const leftCol = el('div', 'vk-device-col');
    mainConnectionsEl = el('section', 'vk-device-group');
    mainConnectionsEl.id = 'device-section-connections';
    mainConnectionsEl.setAttribute('aria-label', 'Connexions');

    mainProvidersEl = el('section', 'vk-device-group');
    mainProvidersEl.id = 'device-section-providers';
    mainProvidersEl.setAttribute('aria-label', 'Services IA');

    leftCol.append(mainConnectionsEl, mainProvidersEl);

    const rightCol = el('div', 'vk-device-col');
    mainProfilesEl = el('section', 'vk-device-group');
    mainProfilesEl.id = 'device-section-profiles';
    mainProfilesEl.setAttribute('aria-label', 'Mes assistants');

    rightCol.appendChild(mainProfilesEl);
    topGrid.append(leftCol, rightCol);

    // 3 sections techniques repliables en bas (fermées par défaut)
    const techWrap = el('div', 'vk-device-tech');
    techWrap.setAttribute('aria-label', 'Options techniques');

    const techSpecs = [
      { id: 'maintenance', title: 'Maintenance et mises à jour' },
      { id: 'diagnostics', title: 'Diagnostic' },
      { id: 'reset', title: 'Réinitialisation' },
    ];

    accordionBtns = {};
    accordionPanels = {};

    for (const spec of techSpecs) {
      const item = el('section', 'vk-accordion-item');
      item.dataset.section = spec.id;

      const btn = el('button', 'vk-accordion-trigger');
      btn.type = 'button';
      btn.id = `accordion-btn-${spec.id}`;
      btn.setAttribute('aria-expanded', 'false');
      btn.setAttribute('aria-controls', `accordion-panel-${spec.id}`);

      const chevron = el('span', 'vk-accordion-chevron', '▸');
      chevron.setAttribute('aria-hidden', 'true');
      const label = el('span', 'vk-accordion-label', spec.title);
      btn.append(chevron, label);

      const panel = el('div', 'vk-accordion-panel');
      panel.id = `accordion-panel-${spec.id}`;
      panel.setAttribute('role', 'region');
      panel.setAttribute('aria-labelledby', btn.id);
      panel.hidden = true;

      btn.addEventListener('click', () => {
        const nextOpen = !openSections[spec.id];
        openSections[spec.id] = nextOpen;
        btn.setAttribute('aria-expanded', String(nextOpen));
        chevron.textContent = nextOpen ? '▾' : '▸';
        panel.hidden = !nextOpen;
        const st = getState();
        if (nextOpen) {
          if (spec.id === 'maintenance') renderMaintenanceBody(st);
          if (spec.id === 'diagnostics') renderDiagnosticsBody(st);
          if (spec.id === 'reset') renderResetBody(st);
        }
      });

      accordionBtns[spec.id] = btn;
      accordionPanels[spec.id] = panel;
      item.append(btn, panel);
      techWrap.appendChild(item);
    }

    maintenanceBodyEl = accordionPanels.maintenance;
    diagnosticsBodyEl = accordionPanels.diagnostics;
    resetBodyEl = accordionPanels.reset;

    layout.append(topGrid, techWrap);
    container.appendChild(layout);
  }

  // --- SECTION CONNEXIONS ---
  function renderConnections(state) {
    if (!mainConnectionsEl) return;
    mainConnectionsEl.replaceChildren();

    mainConnectionsEl.appendChild(el('h2', 'vk-device-heading', 'Connexions'));

    const ds = state.deviceStatus;
    const setup = state.setupStatus;
    const connected = state.connectionState === 'connected';
    const ssid = String(setup?.wifiSsid || ds?.wifiSsid || '').trim();
    const wifiConnected = Boolean(ds?.wifiConnected ?? setup?.wifiConnected);
    const canProvision = Boolean(state.capabilities?.supportsProvisioning);

    // Ligne 1 : USB + Déconnecter
    const usbLine = el('div', 'vk-device-line');
    const usbSentence = el(
      'p',
      'vk-device-sentence',
      connected ? 'Mon CoreS3 est connecté en USB.' : 'Aucun CoreS3 connecté.'
    );
    usbLine.appendChild(usbSentence);
    if (connected) {
      const discBtn = el('button', 'vk-inline-subtle-action', 'Déconnecter');
      discBtn.type = 'button';
      discBtn.id = 'device-btn-disconnect';
      discBtn.addEventListener('click', () => actions.disconnect());
      usbLine.appendChild(discBtn);
    }
    mainConnectionsEl.appendChild(usbLine);

    // Ligne 2 : Réseau Wi-Fi cliquable
    const wifiLine = el('p', 'vk-device-sentence');
    if (ssid) {
      wifiLine.appendChild(document.createTextNode('Il utilise le réseau Wi-Fi '));
      if (canProvision) {
        const ssidBtn = el('button', 'vk-field vk-field-compact', ssid);
        ssidBtn.type = 'button';
        ssidBtn.id = 'device-wifi-ssid-btn';
        ssidBtn.title = 'Modifier le réseau Wi-Fi';
        ssidBtn.setAttribute('aria-label', `Réseau Wi-Fi : ${ssid}. Cliquer pour modifier.`);
        ssidBtn.addEventListener('click', () => openWifiEditor(ssidBtn));
        wifiLine.appendChild(ssidBtn);
      } else {
        wifiLine.appendChild(el('span', 'vk-readonly', ssid));
      }
      wifiLine.appendChild(document.createTextNode('.'));
    } else {
      wifiLine.appendChild(document.createTextNode('Aucun réseau Wi-Fi configuré. '));
      if (canProvision) {
        const addWifiBtn = el('button', 'vk-field vk-field-compact', 'Configurer');
        addWifiBtn.type = 'button';
        addWifiBtn.id = 'device-wifi-ssid-btn';
        addWifiBtn.addEventListener('click', () => openWifiEditor(addWifiBtn));
        wifiLine.appendChild(addWifiBtn);
      }
    }
    mainConnectionsEl.appendChild(wifiLine);

    // Ligne 3 : Qualité de réception (sans dBm)
    const receptionLine = el(
      'p',
      'vk-device-sentence vk-device-sentence-muted',
      formatWifiReceptionSentence(ds?.rssiDbm, wifiConnected)
    );
    mainConnectionsEl.appendChild(receptionLine);
  }

  // --- SECTION SERVICES IA ---
  function renderProviders(state) {
    if (!mainProvidersEl) return;
    mainProvidersEl.replaceChildren();

    mainProvidersEl.appendChild(el('h2', 'vk-device-heading', 'Services IA'));

    const ds = state.deviceStatus;
    const setup = state.setupStatus;
    const activeProvider = normalizeProvider(state.draftConfig?.provider || ds?.provider);
    const assistantName = String(state.draftConfig?.assistantName || 'votre assistant').trim();
    const canEdit = Boolean(state.capabilities?.supportsProviderTest);

    const providers = [
      {
        id: 'openai',
        label: 'OpenAI',
        configured: Boolean(setup?.openaiKeyAvailable ?? ds?.openaiKeyAvailable ?? state.capabilities?.providers?.openai?.available),
      },
      {
        id: 'gemini',
        label: 'Gemini',
        configured: Boolean(setup?.geminiKeyAvailable ?? ds?.geminiKeyAvailable ?? state.capabilities?.providers?.gemini?.available),
      },
    ];

    for (const p of providers) {
      const row = el('div', 'vk-device-line');
      const isUsed = p.configured && activeProvider === p.id;
      let text = '';
      if (p.configured && isUsed) {
        text = `${p.label} est configuré et utilisé par ${assistantName}.`;
      } else if (p.configured) {
        text = `${p.label} est configuré.`;
      } else {
        text = `${p.label} n'est pas configuré.`;
      }

      const sentence = el('p', p.configured ? 'vk-device-sentence' : 'vk-device-sentence vk-device-sentence-muted', text);
      row.appendChild(sentence);

      if (canEdit) {
        const actBtn = el('button', 'vk-inline-subtle-action', p.configured ? 'Modifier' : 'Ajouter');
        actBtn.type = 'button';
        actBtn.id = `device-provider-btn-${p.id}`;
        actBtn.dataset.provider = p.id;
        actBtn.addEventListener('click', () => openProviderEditor(p.id, actBtn));
        row.appendChild(actBtn);
      }

      mainProvidersEl.appendChild(row);

      // Indicateur discret et consultable si un incident IA concerne ce fournisseur
      const aiInc = state.aiIncident;
      if (aiInc && (aiInc.provider === p.id || (aiInc.provider === 'unknown' && isUsed))) {
        const isEn = document.documentElement.lang === 'en';
        const incBox = el('div', 'vk-ai-service-incident');
        incBox.id = `device-ai-incident-${p.id}`;
        incBox.dataset.tone = aiInc.blocking ? 'blocking' : 'warning';
        incBox.dataset.category = aiInc.category || 'unknown';
        incBox.setAttribute('translate', 'no');

        const incText = el(
          'span',
          'vk-ai-service-incident-text',
          `${aiInc.copy?.title || p.label} · ${aiInc.copy?.message || ''}`
        );
        incBox.appendChild(incText);

        const incActions = el('span', 'vk-ai-service-incident-actions');

        if (aiInc.copy?.primaryAction?.url) {
          const extLink = document.createElement('a');
          extLink.className = 'vk-inline-subtle-action';
          extLink.href = aiInc.copy.primaryAction.url;
          extLink.target = '_blank';
          extLink.rel = 'noopener noreferrer';
          extLink.textContent = aiInc.copy.primaryAction.label;
          incActions.appendChild(extLink);
        }

        const retryBtn = el('button', 'vk-inline-subtle-action', isEn ? 'Retry' : 'Réessayer');
        retryBtn.type = 'button';
        retryBtn.id = `device-ai-retry-${p.id}`;
        retryBtn.addEventListener('click', () => {
          if (typeof actions.retryAiService === 'function') {
            actions.retryAiService();
          }
        });
        incActions.appendChild(retryBtn);

        const diagLink = el('button', 'vk-inline-subtle-action', isEn ? 'Diagnostics' : 'Diagnostic');
        diagLink.type = 'button';
        diagLink.addEventListener('click', () => openDiagnostics());
        incActions.appendChild(diagLink);

        incBox.appendChild(incActions);
        mainProvidersEl.appendChild(incBox);
      }
    }
  }

  // --- SECTION MES ASSISTANTS ---
  function requestProfileSwitch(state, targetIdx, anchorEl) {
    const profiles = state.profilesManager ? state.profilesManager.getAllProfiles() : [];
    const target = profiles[targetIdx];
    if (!target) return;

    if (shouldConfirmProfileSwitch(state, target.config)) {
      fieldEditor.openConfirm(
        {
          title: `Charger « ${formatProfileMenuLabel(target.config.profileName)} » ?`,
          message:
            'Des modifications récentes sur votre assistant actuel ne sont pas enregistrées dans un profil. Souhaitez-vous charger ce profil ?',
          confirmLabel: 'Charger ce profil',
          cancelLabel: 'Annuler',
          onConfirm: () => actions.loadProfileByIndex(targetIdx),
        },
        anchorEl
      );
      return;
    }

    actions.loadProfileByIndex(targetIdx);
  }

  function renderProfiles(state) {
    if (!mainProfilesEl) return;
    mainProfilesEl.replaceChildren();

    mainProfilesEl.appendChild(el('h2', 'vk-device-heading', 'Mes assistants'));

    const profiles = state.profilesManager ? state.profilesManager.getAllProfiles() : [];
    const activeStatus = getActiveProfileStatus(state.draftConfig, profiles);
    const profileLabel = formatProfileMenuLabel(activeStatus.profileName);
    const assistantName = String(state.draftConfig?.assistantName || '').trim();
    const isDifferentName =
      assistantName &&
      profileLabel &&
      assistantName.toLowerCase() !== profileLabel.toLowerCase() &&
      assistantName.toLowerCase() !== String(activeStatus.profileName || '').toLowerCase();

    const line = el('p', 'vk-device-sentence');
    if (isDifferentName) {
      line.appendChild(document.createTextNode(`Mon assistant ${assistantName} utilise actuellement le profil `));
    } else {
      line.appendChild(document.createTextNode("J'utilise actuellement le profil "));
    }

    const profileBtn = el('button', 'vk-field vk-field-compact', profileLabel);
    profileBtn.type = 'button';
    profileBtn.id = 'device-profile-select-btn';
    profileBtn.title = 'Changer de profil';
    profileBtn.setAttribute('aria-label', `Profil actif : ${profileLabel}. Cliquer pour changer.`);
    profileBtn.addEventListener('click', () => {
      const currentState = getState();
      const list = currentState.profilesManager ? currentState.profilesManager.getAllProfiles() : [];
      const curStatus = getActiveProfileStatus(currentState.draftConfig, list);
      fieldEditor.open(
        {
          type: 'select',
          label: 'Choisir un profil',
          hint: 'Les profils sont enregistrés sur cet ordinateur.',
          showCheckmark: true,
          value: curStatus.matchedIndex,
          options: buildProfileMenuOptions(list),
          onCommit: (idx) => requestProfileSwitch(currentState, idx, profileBtn),
        },
        profileBtn
      );
    });
    line.appendChild(profileBtn);
    line.appendChild(document.createTextNode('.'));
    mainProfilesEl.appendChild(line);

    if (activeStatus.isModified) {
      mainProfilesEl.appendChild(
        el('p', 'vk-device-note', 'Les réglages actifs sur le CoreS3 ont été personnalisés par rapport à ce profil.')
      );
    }

    // Actions discrètes : Créer un assistant · Gérer mes assistants
    const actionsRow = el('div', 'vk-device-inline-links');
    const createBtn = el('button', 'vk-inline-subtle-action', 'Créer un assistant');
    createBtn.type = 'button';
    createBtn.id = 'device-btn-create-profile';
    createBtn.addEventListener('click', () => {
      const currentState = getState();
      fieldEditor.openProfileForm(
        {
          title: 'Créer un assistant',
          hint: 'Enregistré sur cet ordinateur (sans aucune clé API ni mot de passe).',
          initialName: '',
          initialDescription: currentState.draftConfig?.role || '',
          submitLabel: 'Créer',
          onSubmit: ({ name, description }) => actions.createCustomProfile(name, description),
        },
        createBtn
      );
    });

    const sep = el('span', 'vk-inline-sep', '·');
    sep.setAttribute('aria-hidden', 'true');

    const manageBtn = el('button', 'vk-inline-subtle-action', 'Gérer mes assistants');
    manageBtn.type = 'button';
    manageBtn.id = 'device-btn-manage-profiles';
    manageBtn.addEventListener('click', () => openProfilesManager(manageBtn));

    actionsRow.append(createBtn, sep, manageBtn);
    mainProfilesEl.appendChild(actionsRow);

    mainProfilesEl.appendChild(
      el(
        'p',
        'vk-device-caption',
        'Vos profils sont conservés sur cet ordinateur ; vos réglages actifs sont enregistrés sur le CoreS3.'
      )
    );
  }

  // --- ACCORDÉON 1 : MAINTENANCE ET MISES À JOUR ---
  function renderMaintenanceBody(state) {
    if (!maintenanceBodyEl || !openSections.maintenance) return;
    maintenanceBodyEl.replaceChildren();

    const connected = state.connectionState === 'connected';
    const fwVer = state.deviceInfo?.version ? `v${state.deviceInfo.version}` : 'Non détectée';
    const vkVer = state.deviceInfo?.voiceKitVersion ? `v${state.deviceInfo.voiceKitVersion}` : null;

    const verList = el('dl', 'vk-tech-kv');
    const pairs = [
      ['Application Web', `v${APP_VERSION}`],
      ['Firmware du CoreS3', fwVer],
    ];
    if (vkVer) {
      pairs.push(['Bibliothèque VoiceKit', vkVer]);
    }
    for (const [label, val] of pairs) {
      const row = el('div', 'vk-tech-kv-row');
      row.append(el('dt', null, label), el('dd', null, val));
      verList.appendChild(row);
    }
    maintenanceBodyEl.appendChild(verList);

    if (state.firmwareUpdateAvailable) {
      maintenanceBodyEl.appendChild(
        el('p', 'vk-tech-notice', 'Une mise à jour compatible du firmware est disponible.')
      );
    }

    const btnRow = el('div', 'vk-tech-actions');
    const fwBtn = el(
      'button',
      state.firmwareUpdateAvailable ? 'vk-btn-primary vk-btn-sm' : 'vk-btn-ghost vk-btn-sm',
      state.firmwareUpdateAvailable
        ? 'Mettre à jour le firmware'
        : 'Rechercher, réinstaller ou récupérer le firmware'
    );
    fwBtn.type = 'button';
    fwBtn.id = 'device-btn-firmware';
    fwBtn.addEventListener('click', () => actions.openFirmwareInstaller());
    btnRow.appendChild(fwBtn);

    if (connected) {
      const rebootBtn = el('button', 'vk-btn-ghost vk-btn-sm', 'Redémarrer le CoreS3');
      rebootBtn.type = 'button';
      rebootBtn.id = 'device-btn-restart';
      rebootBtn.addEventListener('click', () => actions.restartDevice());
      btnRow.appendChild(rebootBtn);

      const toneBtn = el('button', 'vk-btn-ghost vk-btn-sm', 'Tester le haut-parleur');
      toneBtn.type = 'button';
      toneBtn.addEventListener('click', () => actions.testTone());
      btnRow.appendChild(toneBtn);
    }

    const micResetBtn = el('button', 'vk-btn-ghost vk-btn-sm', 'Réglages micro recommandés');
    micResetBtn.type = 'button';
    micResetBtn.addEventListener('click', () => {
      actions.resetMicDefaults();
      renderMaintenanceBody(getState());
    });
    btnRow.appendChild(micResetBtn);

    maintenanceBodyEl.appendChild(btnRow);

    const mic = state.draftConfig?.mic || RECOMMENDED_MIC_CONFIG;
    maintenanceBodyEl.appendChild(
      el(
        'p',
        'vk-device-caption',
        `Microphone : durée max ${Math.round((mic.maxRecordDurationMs || RECOMMENDED_MIC_CONFIG.maxRecordDurationMs) / 1000)} s · seuil silence ${mic.speechThresholdFloorRms || RECOMMENDED_MIC_CONFIG.speechThresholdFloorRms} RMS.`
      )
    );
  }

  // --- ACCORDÉON 2 : DIAGNOSTIC ---
  function renderDiagnosticsBody(state) {
    if (!diagnosticsBodyEl || !openSections.diagnostics) return;
    diagnosticsBodyEl.replaceChildren();

    const connected = state.connectionState === 'connected';
    const metrics = state.diagnosticsManager.getMetrics();
    const cmdMetrics = state.diagnosticsManager.getCommandMetrics();
    const logs = state.diagnosticsManager.getLogs(state.logFilter);

    const isEn = document.documentElement.lang === 'en';
    const rawSessionState = String(state.deviceStatus?.sessionState || '').trim();
    const isStandby =
      Boolean(state.deviceStatus?.standby) || rawSessionState.toUpperCase() === 'STANDBY';
    const displaySessionState = isStandby
      ? isEn
        ? 'Standby'
        : 'En veille'
      : rawSessionState || '—';

    const grid = el('div', 'vk-adv-diag-grid');
    const items = [
      ['État USB', connected ? 'Connecté' : 'Déconnecté'],
      ['Carte', state.deviceInfo?.board || 'M5Stack CoreS3'],
      ['Firmware', state.deviceInfo?.version ? `v${state.deviceInfo.version}` : '—'],
      ['Wi-Fi', state.deviceStatus?.wifiConnected ? `Connecté (${state.deviceStatus.rssiDbm} dBm)` : 'Hors ligne'],
      ['Moteur vocal', state.deviceStatus?.state || '—'],
      ['Session IA', displaySessionState],
      ['RAM libre', formatBytes(metrics?.freeHeap ?? metrics?.freeHeapBytes)],
      ['PSRAM libre', formatBytes(metrics?.freePsram ?? metrics?.freePsramBytes)],
      ['Temps actif', formatUptime(metrics?.uptimeMs)],
    ];
    for (const [k, v] of items) {
      const cell = el('div', 'vk-adv-diag-cell');
      cell.append(el('small', null, k), el('strong', null, v));
      grid.appendChild(cell);
    }
    diagnosticsBodyEl.appendChild(grid);

    const diagBtns = el('div', 'vk-tech-actions');
    if (connected) {
      const refBtn = el('button', 'vk-btn-ghost vk-btn-sm', 'Actualiser');
      refBtn.type = 'button';
      refBtn.addEventListener('click', async () => {
        await actions.refreshDiagnostics();
        renderDiagnosticsBody(getState());
      });
      diagBtns.appendChild(refBtn);
    }
    const copyBtn = el('button', 'vk-btn-ghost vk-btn-sm', 'Copier le rapport');
    copyBtn.type = 'button';
    copyBtn.addEventListener('click', () => actions.copyDiagnostics());
    const expBtn = el('button', 'vk-btn-ghost vk-btn-sm', 'Exporter');
    expBtn.type = 'button';
    expBtn.addEventListener('click', () => actions.exportDiagnostics());
    const clearBtn = el('button', 'vk-link-subtle', 'Effacer les journaux');
    clearBtn.type = 'button';
    clearBtn.addEventListener('click', () => {
      actions.clearLogs();
      renderDiagnosticsBody(getState());
    });
    diagBtns.append(copyBtn, expBtn, clearBtn);
    diagnosticsBodyEl.appendChild(diagBtns);

    if (cmdMetrics.length > 0) {
      const commPre = el('pre', 'vk-adv-logs');
      commPre.textContent = cmdMetrics
        .slice(-8)
        .map((m) => `${m.cmd} · ${m.durationMs} ms · ${m.ok ? 'OK' : m.error || 'ERR'}`)
        .join('\n');
      diagnosticsBodyEl.appendChild(commPre);
    }

    const aiHistory = typeof state.getAiIncidentHistory === 'function' ? state.getAiIncidentHistory() : [];
    if (aiHistory.length > 0) {
      const incPre = el('pre', 'vk-adv-logs');
      incPre.id = 'device-ai-incidents-log';
      incPre.setAttribute('translate', 'no');
      incPre.textContent = aiHistory
        .map((inc) => {
          const first = inc.firstSeenAt ? new Date(inc.firstSeenAt).toTimeString().slice(0, 8) : '—';
          const last = inc.lastSeenAt ? new Date(inc.lastSeenAt).toTimeString().slice(0, 8) : '—';
          const detail = inc.sanitizedDetail || '—';
          return `[IA] provider=${inc.provider} code=${inc.code} category=${inc.category} count=${inc.count} first=${first} last=${last} | ${detail}`;
        })
        .join('\n');
      diagnosticsBodyEl.appendChild(incPre);
    }

    const logPre = el('pre', 'vk-adv-logs');
    logPre.textContent =
      logs.length > 0
        ? logs
            .slice(-40)
            .map((l) => `[${l.time}] [${l.source}] ${l.message}`)
            .join('\n')
        : 'Aucun journal pour le moment.';
    diagnosticsBodyEl.appendChild(logPre);
  }

  // --- ACCORDÉON 3 : RÉINITIALISATION ---
  function renderResetBody(state) {
    if (!resetBodyEl || !openSections.reset) return;
    resetBodyEl.replaceChildren();

    const connected = state.connectionState === 'connected';
    if (!connected) {
      resetBodyEl.appendChild(
        el('p', 'vk-device-caption', 'Connectez votre CoreS3 pour accéder aux options de réinitialisation.')
      );
      return;
    }

    const list = el('div', 'vk-reset-list');

    // 1. Réglages de l'assistant uniquement
    const item1 = el('div', 'vk-reset-row');
    const info1 = el('div', 'vk-reset-info');
    info1.append(
      el('strong', null, 'Réinitialiser les réglages de l’assistant'),
      el('p', 'vk-device-caption', 'Remet la voix, la langue et la personnalité par défaut. Le Wi-Fi et les clés API sont conservés.')
    );
    const btn1 = el('button', 'vk-btn-ghost vk-btn-sm', 'Réinitialiser les réglages');
    btn1.type = 'button';
    btn1.addEventListener('click', () => {
      fieldEditor.openConfirm(
        {
          title: 'Réinitialiser les réglages',
          message:
            'La voix, la langue et la personnalité reviendront aux valeurs par défaut. Votre Wi-Fi et vos clés API seront conservés.',
          confirmLabel: 'Réinitialiser',
          cancelLabel: 'Annuler',
          onConfirm: () => actions.resetAssistantOnDevice(),
        },
        btn1
      );
    });
    item1.append(info1, btn1);
    list.appendChild(item1);

    if (state.capabilities?.supportsCredentialReset) {
      // 2. Identifiants uniquement
      const item2 = el('div', 'vk-reset-row');
      const info2 = el('div', 'vk-reset-info');
      info2.append(
        el('strong', null, 'Supprimer les identifiants (Wi-Fi et clés API)'),
        el('p', 'vk-device-caption', 'Efface le réseau Wi-Fi et les clés API enregistrés sur le CoreS3. Une nouvelle configuration sera nécessaire.')
      );
      const btn2 = el('button', 'vk-btn-ghost vk-btn-sm', 'Supprimer les identifiants');
      btn2.type = 'button';
      btn2.addEventListener('click', () => {
        fieldEditor.openConfirm(
          {
            title: 'Supprimer les identifiants',
            message: 'Le réseau Wi-Fi et les clés API enregistrés sur votre CoreS3 seront supprimés.',
            confirmLabel: 'Supprimer les identifiants',
            cancelLabel: 'Annuler',
            onConfirm: () => actions.clearCredentialsOnDevice({ includeConfig: false }),
          },
          btn2
        );
      });
      item2.append(info2, btn2);
      list.appendChild(item2);

      // 3. Réinitialisation complète (action destructive -> rouge)
      const item3 = el('div', 'vk-reset-row');
      const info3 = el('div', 'vk-reset-info');
      info3.append(
        el('strong', null, 'Tout réinitialiser sur le CoreS3'),
        el('p', 'vk-device-caption', 'Efface définitivement tous les réglages, le réseau Wi-Fi et les clés API du CoreS3.')
      );
      const btn3 = el('button', 'vk-btn-danger vk-btn-sm', 'Tout réinitialiser');
      btn3.type = 'button';
      btn3.addEventListener('click', () => {
        fieldEditor.openConfirm(
          {
            title: 'Tout réinitialiser',
            message:
              'Tous les réglages, le réseau Wi-Fi et les clés API seront effacés du CoreS3. Vous devrez le reconfigurer entièrement.',
            confirmLabel: 'Tout effacer',
            cancelLabel: 'Annuler',
            onConfirm: () => actions.clearCredentialsOnDevice({ includeConfig: true }),
          },
          btn3
        );
      });
      item3.append(info3, btn3);
      list.appendChild(item3);
    }

    resetBodyEl.appendChild(list);
  }

  // --- DIALOGUE CONTEXTUEL : WI-FI ---
  async function submitWifiForm() {
    const state = getState();
    const ssidTrimmed = wifiSsid.trim();
    if (!ssidTrimmed) return;

    wifiFeedback = '';
    wifiNeedsUsbAuth = false;
    updateWifiModalDynamic(state);

    const res = await actions.configureWifi({ ssid: ssidTrimmed, password: wifiPassword });
    if (res?.ok) {
      pendingAuthorizedAction = null;
      closeModal();
      return;
    }

    if (res?.code === 'AUTH_REQUIRED') {
      wifiNeedsUsbAuth = true;
      wifiFeedback = 'Touchez Configuration USB sur votre CoreS3 pour autoriser cette modification.';
      pendingAuthorizedAction = () => submitWifiForm();
    } else {
      wifiFeedback = getFriendlyWifiError(res?.code, res?.message).message;
    }
    updateWifiModalDynamic(getState());
  }

  function updateWifiModalDynamic(state) {
    if (activeModal !== 'wifi') return;

    if (modalRefs.scanBtn) {
      modalRefs.scanBtn.textContent = state.wifiScanning ? 'Recherche…' : 'Actualiser les réseaux';
      modalRefs.scanBtn.disabled = Boolean(state.wifiScanning);
    }

    if (modalRefs.listWrap) {
      modalRefs.listWrap.replaceChildren();
      const sorted = [...(state.wifiScanResults || [])].sort(
        (a, b) => Number(b.rssi || -100) - Number(a.rssi || -100)
      );
      if (sorted.length > 0) {
        const list = el('div', 'vk-wifi-list');
        for (const net of sorted.slice(0, 6)) {
          const btn = el('button', wifiSsid === net.ssid ? 'vk-wifi-item is-selected' : 'vk-wifi-item');
          btn.type = 'button';
          btn.append(
            el('span', 'vk-wifi-ssid', net.ssid),
            el('span', 'vk-wifi-meta', formatWifiSignalQuality(net.rssi))
          );
          btn.addEventListener('click', () => {
            wifiSsid = net.ssid;
            if (modalRefs.ssidInput) modalRefs.ssidInput.value = wifiSsid;
            updateWifiModalDynamic(getState());
          });
          list.appendChild(btn);
        }
        modalRefs.listWrap.appendChild(list);
      }
    }

    if (modalRefs.feedbackEl) {
      modalRefs.feedbackEl.textContent = wifiFeedback;
      modalRefs.feedbackEl.hidden = !wifiFeedback;
      modalRefs.feedbackEl.classList.toggle('is-warn', wifiNeedsUsbAuth);
      modalRefs.feedbackEl.classList.toggle('is-error', Boolean(wifiFeedback && !wifiNeedsUsbAuth));
    }

    if (modalRefs.submitBtn) {
      modalRefs.submitBtn.textContent = state.wifiTesting ? 'Connexion…' : 'Se connecter';
      modalRefs.submitBtn.disabled = Boolean(state.wifiTesting) || !wifiSsid.trim();
    }
  }

  function openWifiEditor(anchorEl = null) {
    if (!dialogEl) return;
    const state = getState();
    restoreFocusEl = anchorEl || document.activeElement;
    activeModal = 'wifi';
    wifiSsid = String(state.setupStatus?.wifiSsid || state.deviceStatus?.wifiSsid || '').trim();
    wifiPassword = '';
    wifiShowPass = false;
    wifiFeedback = '';
    wifiNeedsUsbAuth = false;
    pendingAuthorizedAction = null;
    modalRefs = {};

    dialogEl.replaceChildren();

    const header = el('div', 'vk-modal-header');
    header.appendChild(el('h2', 'vk-dialog-title', 'Réseau Wi-Fi'));
    const closeBtn = el('button', 'vk-btn-ghost vk-btn-sm', 'Fermer');
    closeBtn.type = 'button';
    closeBtn.addEventListener('click', closeModal);
    header.appendChild(closeBtn);

    const body = el('div', 'vk-modal-body');

    const scanBar = el('div', 'vk-setup-scan-bar');
    scanBar.appendChild(el('span', 'vk-field-label', 'Réseaux disponibles'));
    const scanBtn = el('button', 'vk-btn-ghost vk-btn-sm', 'Actualiser les réseaux');
    scanBtn.type = 'button';
    scanBtn.addEventListener('click', () => actions.scanWifi());
    scanBar.appendChild(scanBtn);

    const listWrap = el('div', 'vk-modal-wifi-list');

    const ssidGroup = el('div', 'vk-field-group');
    ssidGroup.appendChild(el('label', 'vk-field-label', 'Nom du réseau (SSID)'));
    const ssidInput = document.createElement('input');
    ssidInput.type = 'text';
    ssidInput.className = 'vk-input';
    ssidInput.placeholder = 'Nom du réseau Wi-Fi';
    ssidInput.value = wifiSsid;
    ssidInput.setAttribute('aria-label', 'Nom du réseau Wi-Fi');
    ssidInput.addEventListener('input', (e) => {
      wifiSsid = e.target.value;
      if (modalRefs.submitBtn) {
        modalRefs.submitBtn.disabled = Boolean(getState().wifiTesting) || !wifiSsid.trim();
      }
    });
    ssidGroup.appendChild(ssidInput);

    const passGroup = el('div', 'vk-field-group');
    passGroup.appendChild(el('label', 'vk-field-label', 'Mot de passe'));
    const passRow = el('div', 'vk-input-row');
    const passInput = document.createElement('input');
    passInput.type = 'password';
    passInput.className = 'vk-input';
    passInput.placeholder = 'Mot de passe Wi-Fi';
    passInput.value = '';
    passInput.setAttribute('aria-label', 'Mot de passe Wi-Fi');
    passInput.addEventListener('input', (e) => {
      wifiPassword = e.target.value;
    });
    const toggleBtn = el('button', 'vk-btn-ghost vk-btn-sm', 'Afficher');
    toggleBtn.type = 'button';
    toggleBtn.addEventListener('click', () => {
      wifiShowPass = !wifiShowPass;
      passInput.type = wifiShowPass ? 'text' : 'password';
      toggleBtn.textContent = wifiShowPass ? 'Masquer' : 'Afficher';
    });
    passRow.append(passInput, toggleBtn);
    passGroup.appendChild(passRow);

    const feedbackEl = el('p', 'vk-inline-feedback');
    feedbackEl.hidden = true;

    const btnRow = el('div', 'vk-dialog-actions');
    const submitBtn = el('button', 'vk-btn-primary', 'Se connecter');
    submitBtn.type = 'button';
    submitBtn.addEventListener('click', () => submitWifiForm());
    const cancelBtn = el('button', 'vk-btn-ghost', 'Annuler');
    cancelBtn.type = 'button';
    cancelBtn.addEventListener('click', closeModal);
    btnRow.append(submitBtn, cancelBtn);

    modalRefs = { scanBtn, listWrap, ssidInput, passInput, feedbackEl, submitBtn };

    body.append(scanBar, listWrap, ssidGroup, passGroup, feedbackEl, btnRow);
    dialogEl.append(header, body);

    updateWifiModalDynamic(state);
    if (!dialogEl.open) dialogEl.showModal();
    actions.scanWifi();
    ssidInput.focus({ preventScroll: true });
  }

  // --- DIALOGUE CONTEXTUEL : SERVICE IA (CLÉ API) ---
  async function submitProviderKeyForm() {
    const state = getState();
    const prov = modalProvider;
    const trimmed = keyValue.trim();
    if (!prov || !trimmed) return;

    keyFeedback = '';
    keyNeedsUsbAuth = false;
    updateProviderModalDynamic(state);

    const res = await actions.configureProvider({ provider: prov, apiKey: trimmed });
    if (res?.ok) {
      pendingAuthorizedAction = null;
      closeModal();
      return;
    }

    if (res?.code === 'AUTH_REQUIRED') {
      keyNeedsUsbAuth = true;
      keyFeedback = 'Touchez Configuration USB sur votre CoreS3 pour autoriser cette modification.';
      pendingAuthorizedAction = () => submitProviderKeyForm();
    } else {
      keyFeedback = getFriendlyProviderError(prov, res?.code, res?.message).message;
    }
    updateProviderModalDynamic(getState());
  }

  function updateProviderModalDynamic(state) {
    if (activeModal !== 'provider') return;
    if (modalRefs.feedbackEl) {
      modalRefs.feedbackEl.textContent = keyFeedback;
      modalRefs.feedbackEl.hidden = !keyFeedback;
      modalRefs.feedbackEl.classList.toggle('is-warn', keyNeedsUsbAuth);
      modalRefs.feedbackEl.classList.toggle('is-error', Boolean(keyFeedback && !keyNeedsUsbAuth));
    }
    if (modalRefs.submitBtn) {
      modalRefs.submitBtn.textContent = state.providerTesting ? 'Vérification…' : 'Vérifier et enregistrer';
      modalRefs.submitBtn.disabled = Boolean(state.providerTesting) || !keyValue.trim();
    }
  }

  function openProviderEditor(provider, anchorEl = null) {
    if (!dialogEl) return;
    const state = getState();
    restoreFocusEl = anchorEl || document.activeElement;
    activeModal = 'provider';
    modalProvider = provider;
    keyValue = '';
    keyShow = false;
    keyFeedback = '';
    keyNeedsUsbAuth = false;
    pendingAuthorizedAction = null;
    modalRefs = {};

    const setup = state.setupStatus;
    const ds = state.deviceStatus;
    const configured = Boolean(
      provider === 'gemini'
        ? setup?.geminiKeyAvailable ?? ds?.geminiKeyAvailable
        : setup?.openaiKeyAvailable ?? ds?.openaiKeyAvailable
    );
    const providerLabel = formatProviderName(provider);

    dialogEl.replaceChildren();

    const header = el('div', 'vk-modal-header');
    header.appendChild(
      el('h2', 'vk-dialog-title', configured ? `Modifier ${providerLabel}` : `Ajouter ${providerLabel}`)
    );
    const closeBtn = el('button', 'vk-btn-ghost vk-btn-sm', 'Fermer');
    closeBtn.type = 'button';
    closeBtn.addEventListener('click', closeModal);
    header.appendChild(closeBtn);

    const body = el('div', 'vk-modal-body');
    body.appendChild(
      el(
        'p',
        'vk-dialog-hint',
        'Votre clé API est vérifiée puis enregistrée uniquement sur votre CoreS3. Elle n’est jamais réaffichée.'
      )
    );

    const fieldGroup = el('div', 'vk-field-group');
    const labelRow = el('div', 'vk-field-label-row');
    labelRow.appendChild(el('label', 'vk-field-label', `Clé API ${providerLabel}`));
    const link = el('a', 'vk-link-subtle', 'Obtenir une clé →');
    link.href = PROVIDER_API_KEY_URLS[provider] || PROVIDER_API_KEY_URLS.gemini;
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    labelRow.appendChild(link);
    fieldGroup.appendChild(labelRow);

    const inputRow = el('div', 'vk-input-row');
    const inp = document.createElement('input');
    inp.type = 'password';
    inp.className = 'vk-input';
    inp.placeholder = provider === 'openai' ? 'sk-…' : 'AIza…';
    inp.value = '';
    inp.autocomplete = 'off';
    inp.setAttribute('aria-label', `Clé API ${providerLabel}`);
    inp.addEventListener('input', (e) => {
      keyValue = e.target.value;
      if (modalRefs.submitBtn) {
        modalRefs.submitBtn.disabled = Boolean(getState().providerTesting) || !keyValue.trim();
      }
    });
    const toggleBtn = el('button', 'vk-btn-ghost vk-btn-sm', 'Afficher');
    toggleBtn.type = 'button';
    toggleBtn.addEventListener('click', () => {
      keyShow = !keyShow;
      inp.type = keyShow ? 'text' : 'password';
      toggleBtn.textContent = keyShow ? 'Masquer' : 'Afficher';
    });
    inputRow.append(inp, toggleBtn);
    fieldGroup.appendChild(inputRow);

    const feedbackEl = el('p', 'vk-inline-feedback');
    feedbackEl.hidden = true;

    const btnRow = el('div', 'vk-dialog-actions');
    const submitBtn = el('button', 'vk-btn-primary', 'Vérifier et enregistrer');
    submitBtn.type = 'button';
    submitBtn.disabled = true;
    submitBtn.addEventListener('click', () => submitProviderKeyForm());

    const cancelBtn = el('button', 'vk-btn-ghost', 'Annuler');
    cancelBtn.type = 'button';
    cancelBtn.addEventListener('click', closeModal);
    btnRow.append(submitBtn, cancelBtn);

    body.append(fieldGroup, feedbackEl, btnRow);

    if (configured && state.capabilities?.supportsCredentialReset) {
      const removeRow = el('div', 'vk-modal-footer-danger');
      const delBtn = el('button', 'vk-link-subtle vk-link-danger', `Supprimer la clé ${providerLabel}`);
      delBtn.type = 'button';
      delBtn.addEventListener('click', () => {
        closeModal();
        fieldEditor.openConfirm({
          title: `Supprimer la clé ${providerLabel}`,
          message: `La clé ${providerLabel} sera supprimée de votre CoreS3.`,
          confirmLabel: 'Supprimer',
          cancelLabel: 'Annuler',
          onConfirm: () => actions.clearProviderKey(provider),
        });
      });
      removeRow.appendChild(delBtn);
      body.appendChild(removeRow);
    }

    modalRefs = { inp, feedbackEl, submitBtn };
    dialogEl.append(header, body);

    updateProviderModalDynamic(state);
    if (!dialogEl.open) dialogEl.showModal();
    inp.focus({ preventScroll: true });
  }

  // --- DIALOGUE CONTEXTUEL : GÉRER MES ASSISTANTS ---
  function renderProfilesManagerBody(body, state) {
    body.replaceChildren();
    const connected = state.connectionState === 'connected';
    const profiles = state.profilesManager ? state.profilesManager.getAllProfiles() : [];
    const activeStatus = getActiveProfileStatus(state.draftConfig, profiles);

    body.appendChild(
      el(
        'p',
        'vk-dialog-hint',
        'Les profils sont enregistrés sur cet ordinateur (sans aucun secret). Charger un profil met à jour votre CoreS3.'
      )
    );

    const topRow = el('div', 'vk-tech-actions');
    const createBtn = el('button', 'vk-btn-primary vk-btn-sm', '+ Créer un assistant');
    createBtn.type = 'button';
    createBtn.addEventListener('click', () => {
      closeModal();
      fieldEditor.openProfileForm({
        title: 'Créer un assistant',
        hint: 'Enregistré sur cet ordinateur (sans aucune clé API).',
        initialName: '',
        initialDescription: state.draftConfig?.role || '',
        submitLabel: 'Créer',
        onSubmit: ({ name, description }) => actions.createCustomProfile(name, description),
      });
    });

    const importBtn = el('button', 'vk-btn-ghost vk-btn-sm', 'Importer JSON');
    importBtn.type = 'button';
    importBtn.addEventListener('click', () => actions.importProfile());

    const exportBtn = el('button', 'vk-btn-ghost vk-btn-sm', 'Exporter JSON');
    exportBtn.type = 'button';
    exportBtn.addEventListener('click', () => actions.exportCurrentProfile());

    topRow.append(createBtn, importBtn, exportBtn);

    if (connected) {
      const restoreBtn = el('button', 'vk-btn-ghost vk-btn-sm', 'Restaurer la sauvegarde du CoreS3');
      restoreBtn.type = 'button';
      restoreBtn.disabled = !state.savedConfig;
      restoreBtn.addEventListener('click', () => {
        actions.restoreConfig();
        closeModal();
      });
      topRow.appendChild(restoreBtn);
    }
    body.appendChild(topRow);

    const list = el('div', 'vk-adv-profile-list');
    profiles.forEach((item, idx) => {
      const isCurrent = activeStatus.matchedIndex === idx;
      const row = el('div', isCurrent ? 'vk-adv-profile-item is-active' : 'vk-adv-profile-item');
      const meta = el('div', 'vk-adv-profile-meta');
      meta.append(
        el('strong', null, formatProfileMenuLabel(item.config.profileName)),
        el('small', null, item.config.role || `${formatProviderName(item.config.provider)} · ${item.config.voice}`)
      );

      const pBtns = el('div', 'vk-adv-btn-row');
      const loadBtn = el(
        'button',
        isCurrent ? 'vk-btn-primary vk-btn-sm' : 'vk-btn-ghost vk-btn-sm',
        isCurrent ? 'Actif' : 'Charger'
      );
      loadBtn.type = 'button';
      loadBtn.addEventListener('click', () => {
        closeModal();
        requestProfileSwitch(getState(), idx);
      });
      pBtns.appendChild(loadBtn);

      if (item.source === 'custom') {
        const customIdx = Number(String(item.id).replace('custom-', ''));
        const delBtn = el('button', 'vk-btn-ghost vk-btn-sm', 'Supprimer');
        delBtn.type = 'button';
        delBtn.addEventListener('click', () => {
          actions.deleteCustomProfile(customIdx);
          renderProfilesManagerBody(body, getState());
        });
        pBtns.appendChild(delBtn);
      }

      row.append(meta, pBtns);
      list.appendChild(row);
    });
    body.appendChild(list);
  }

  function openProfilesManager(anchorEl = null) {
    if (!dialogEl) return;
    const state = getState();
    restoreFocusEl = anchorEl || document.activeElement;
    activeModal = 'profiles';
    modalRefs = {};

    dialogEl.replaceChildren();
    const header = el('div', 'vk-modal-header');
    header.appendChild(el('h2', 'vk-dialog-title', 'Mes assistants'));
    const closeBtn = el('button', 'vk-btn-ghost vk-btn-sm', 'Fermer');
    closeBtn.type = 'button';
    closeBtn.addEventListener('click', closeModal);
    header.appendChild(closeBtn);

    const body = el('div', 'vk-modal-body');
    modalRefs = { profilesBody: body };
    renderProfilesManagerBody(body, state);
    dialogEl.append(header, body);

    if (!dialogEl.open) dialogEl.showModal();
  }

  // --- REPRISE AUTOMATIQUE APRÈS AUTORISATION USB ---
  function handleUsbAuthorizedResume() {
    if (typeof pendingAuthorizedAction === 'function') {
      const fn = pendingAuthorizedAction;
      pendingAuthorizedAction = null;
      fn();
    }
  }

  // --- RENDU PRINCIPAL ---
  function render(state) {
    ensureLayout();
    renderConnections(state);
    renderProviders(state);
    renderProfiles(state);

    if (openSections.maintenance) renderMaintenanceBody(state);
    if (openSections.diagnostics) renderDiagnosticsBody(state);
    if (openSections.reset) renderResetBody(state);

    // Mise à jour non destructive des dialogues ouverts (préserve focus et saisie)
    if (dialogEl?.open) {
      if (activeModal === 'wifi') updateWifiModalDynamic(state);
      else if (activeModal === 'provider') updateProviderModalDynamic(state);
      else if (activeModal === 'profiles' && modalRefs.profilesBody) {
        renderProfilesManagerBody(modalRefs.profilesBody, state);
      }
    }
  }

  function openDiagnostics() {
    ensureLayout();
    openSections.diagnostics = true;
    if (accordionBtns.diagnostics) {
      accordionBtns.diagnostics.setAttribute('aria-expanded', 'true');
    }
    if (accordionPanels.diagnostics) {
      accordionPanels.diagnostics.hidden = false;
    }
    renderDiagnosticsBody(getState());
  }

  function refreshDiagnosticsIfOpen(state) {
    if (openSections.diagnostics) {
      renderDiagnosticsBody(state);
    }
  }

  function refreshAiIncident(state) {
    if (mainProvidersEl) {
      renderProviders(state);
    }
    if (openSections.diagnostics) {
      renderDiagnosticsBody(state);
    }
  }

  function resetOnDisconnect() {
    if (dialogEl?.open) {
      closeModal();
    }
  }

  return {
    render,
    refreshDiagnosticsIfOpen,
    refreshAiIncident,
    openDiagnostics,
    openWifiEditor,
    openProviderEditor,
    openProfilesManager,
    handleUsbAuthorizedResume,
    resetOnDisconnect,
  };
}
