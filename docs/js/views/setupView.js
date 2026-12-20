/**
 * Vue Configuration — VoiceKit Studio v0.5.0.
 * Page unique de configuration progressive remplaçant l'assistant modal en 5 étapes :
 * - Affiche en priorité la première opération nécessaire (Wi-Fi puis Service IA)
 * - Les étapes déjà configurées apparaissent sous forme de résumé compact avec coche verte + Modifier
 * - Fin de configuration : "Votre assistant est prêt !" + [ Essayer mon assistant ]
 * - Reprise automatique si autorisation physique requise ("Touchez Configuration USB sur votre CoreS3.")
 * - Aucun secret n'est jamais affiché ni stocké dans le navigateur
 */

import { getFriendlyProviderError, getFriendlyWifiError } from '../errors/userMessages.js';
import { PROVIDER_API_KEY_URLS, formatWifiSignalQuality } from '../setup/setupState.js';
import { resolveDefaultSetupProvider } from './viewRouter.js';

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined && text !== null) node.textContent = String(text);
  return node;
}

export function createSetupView({ container, actions }) {
  let editingWifi = false;
  let editingAi = false;

  // État temporaire des formulaires (en RAM uniquement, vidé après succès)
  let wifiSsid = '';
  let wifiManualSsid = false;
  let wifiPassword = '';
  let wifiShowPassword = false;
  let wifiFeedback = null; // { tone, message, actionLabel, actionType, isAuthPrompt }
  let pendingWifiRetryPayload = null;
  let autoScanTriggered = false;

  let selectedProvider = null; // 'gemini' | 'openai'
  let apiKeyValue = '';
  let apiKeyShow = false;
  let aiFeedback = null;
  let pendingAiRetryPayload = null;

  let finishingSetup = false;

  function resetTransientForms() {
    editingWifi = false;
    editingAi = false;
    wifiPassword = '';
    wifiShowPassword = false;
    wifiFeedback = null;
    pendingWifiRetryPayload = null;
    autoScanTriggered = false;
    apiKeyValue = '';
    apiKeyShow = false;
    aiFeedback = null;
    pendingAiRetryPayload = null;
    finishingSetup = false;
  }

  /**
   * Appelé lorsque setup_changed indique que l'utilisateur a touché "Configuration USB" sur le CoreS3.
   * Reprend automatiquement l'opération en attente si possible.
   */
  async function handleUsbAuthorizedResume() {
    if (pendingWifiRetryPayload) {
      const payload = pendingWifiRetryPayload;
      pendingWifiRetryPayload = null;
      wifiFeedback = { tone: 'info', message: 'Connexion au réseau Wi-Fi en cours…' };
      const res = await actions.configureWifi(payload);
      handleWifiSubmitResult(res, payload);
      return;
    }
    if (pendingAiRetryPayload) {
      const payload = pendingAiRetryPayload;
      pendingAiRetryPayload = null;
      aiFeedback = { tone: 'info', message: 'Vérification de votre clé en cours…' };
      const res = await actions.configureProvider(payload);
      handleAiSubmitResult(res, payload);
      return;
    }
    if (!autoScanTriggered) {
      autoScanTriggered = true;
      actions.scanWifi();
    }
  }

  function handleWifiSubmitResult(res, payload) {
    if (res?.ok) {
      wifiPassword = '';
      wifiShowPassword = false;
      wifiFeedback = null;
      editingWifi = false;
      pendingWifiRetryPayload = null;
    } else {
      const friendly = getFriendlyWifiError(res?.code, res?.message);
      wifiFeedback = {
        tone: friendly.isAuthPrompt ? 'warn' : 'error',
        ...friendly,
      };
      if (friendly.isAuthPrompt) {
        pendingWifiRetryPayload = payload;
      }
    }
  }

  function handleAiSubmitResult(res, payload) {
    if (res?.ok) {
      apiKeyValue = '';
      apiKeyShow = false;
      aiFeedback = null;
      editingAi = false;
      pendingAiRetryPayload = null;
    } else {
      const friendly = getFriendlyProviderError(payload.provider, res?.code, res?.message);
      aiFeedback = {
        tone: friendly.isAuthPrompt ? 'warn' : 'error',
        ...friendly,
      };
      if (friendly.isAuthPrompt) {
        pendingAiRetryPayload = payload;
      }
    }
  }

  function renderWifiSection(state, progress) {
    const isCompleted = progress.wifiConfigured && progress.wifiConnected && !editingWifi;
    const isTempIssue = progress.wifiConfigured && !progress.wifiConnected && !editingWifi;

    if (isCompleted) {
      const row = el('div', 'vk-setup-done-row');
      const left = el('div', 'vk-setup-done-left');
      left.append(
        el('span', 'vk-check-icon', '✓'),
        el(
          'span',
          'vk-setup-done-text',
          progress.wifiSsid ? `Wi-Fi connecté à ${progress.wifiSsid}` : 'Wi-Fi connecté'
        )
      );
      const editBtn = el('button', 'vk-link-subtle', 'Modifier');
      editBtn.type = 'button';
      editBtn.addEventListener('click', () => {
        editingWifi = true;
        wifiSsid = progress.wifiSsid || '';
        wifiFeedback = null;
        actions.requestRender();
        if (progress.usbAuthorized || state.capabilities?.supportsWifiScan) {
          actions.scanWifi();
        }
      });
      row.append(left, editBtn);
      return row;
    }

    if (isTempIssue) {
      const card = el('section', 'vk-setup-card');
      card.append(
        el('h2', 'vk-setup-card-title', 'Wi-Fi'),
        el(
          'p',
          'vk-setup-card-desc',
          progress.wifiSsid
            ? `Le réseau « ${progress.wifiSsid} » est déjà enregistré, mais la connexion n’est pas active.`
            : 'Le Wi-Fi est déjà configuré, mais la connexion n’est pas active.'
        )
      );
      const btns = el('div', 'vk-setup-btn-row');
      const changeBtn = el('button', 'vk-btn-primary', 'Changer de réseau');
      changeBtn.type = 'button';
      changeBtn.addEventListener('click', () => {
        editingWifi = true;
        wifiSsid = progress.wifiSsid || '';
        actions.requestRender();
        actions.scanWifi();
      });
      const retryBtn = el('button', 'vk-btn-ghost', 'Réessayer');
      retryBtn.type = 'button';
      retryBtn.addEventListener('click', () => actions.refreshStatus());
      btns.append(changeBtn, retryBtn);
      card.appendChild(btns);
      return card;
    }

    // Déclencher un scan automatique à l'ouverture si autorisé
    if (!autoScanTriggered && !state.wifiScanning && state.wifiScanResults.length === 0 && state.capabilities?.supportsWifiScan) {
      autoScanTriggered = true;
      setTimeout(() => actions.scanWifi(), 50);
    }

    const card = el('section', 'vk-setup-card is-active');
    const head = el('div', 'vk-setup-card-head');
    head.append(el('h2', 'vk-setup-card-title', 'Wi-Fi'));
    if (progress.wifiConfigured && editingWifi) {
      const cancelBtn = el('button', 'vk-link-subtle', 'Annuler');
      cancelBtn.type = 'button';
      cancelBtn.addEventListener('click', () => {
        editingWifi = false;
        wifiFeedback = null;
        actions.requestRender();
      });
      head.appendChild(cancelBtn);
    }
    card.appendChild(head);

    card.appendChild(
      el('p', 'vk-setup-card-desc', 'Choisissez le réseau Wi-Fi (2,4 GHz) que votre CoreS3 utilisera.')
    );

    // Liste des réseaux triée par qualité de réception (RSSI décroissant)
    const sortedNetworks = [...(state.wifiScanResults || [])].sort(
      (a, b) => Number(b.rssi || -100) - Number(a.rssi || -100)
    );

    const scanRow = el('div', 'vk-setup-scan-bar');
    const scanBtn = el(
      'button',
      'vk-btn-ghost vk-btn-sm',
      state.wifiScanning ? 'Recherche des réseaux…' : 'Actualiser les réseaux'
    );
    scanBtn.type = 'button';
    scanBtn.disabled = state.wifiScanning || state.wifiTesting;
    scanBtn.addEventListener('click', () => actions.scanWifi());

    const manualToggle = el(
      'button',
      'vk-link-subtle',
      wifiManualSsid ? 'Choisir dans la liste' : 'Saisir le nom manuellement'
    );
    manualToggle.type = 'button';
    manualToggle.addEventListener('click', () => {
      wifiManualSsid = !wifiManualSsid;
      actions.requestRender();
    });
    scanRow.append(scanBtn, manualToggle);
    card.appendChild(scanRow);

    if (!wifiManualSsid && sortedNetworks.length > 0) {
      const netList = el('div', 'vk-wifi-list');
      for (const net of sortedNetworks.slice(0, 8)) {
        const selected = wifiSsid === net.ssid;
        const item = el('button', selected ? 'vk-wifi-item is-selected' : 'vk-wifi-item');
        item.type = 'button';
        item.append(
          el('span', 'vk-wifi-ssid', net.ssid),
          el('span', 'vk-wifi-meta', `${formatWifiSignalQuality(net.rssi)}${net.open ? ' · Ouvert' : ''}`)
        );
        item.addEventListener('click', () => {
          wifiSsid = net.ssid;
          wifiFeedback = null;
          actions.requestRender();
        });
        netList.appendChild(item);
      }
      card.appendChild(netList);
    } else if (wifiManualSsid || (!state.wifiScanning && sortedNetworks.length === 0)) {
      const ssidGroup = el('label', 'vk-field-group');
      ssidGroup.appendChild(el('span', 'vk-field-label', 'Nom du réseau Wi-Fi (SSID)'));
      const ssidInput = document.createElement('input');
      ssidInput.type = 'text';
      ssidInput.className = 'vk-input';
      ssidInput.value = wifiSsid;
      ssidInput.placeholder = 'Ex. Maison-WiFi';
      ssidInput.autocomplete = 'off';
      ssidInput.addEventListener('input', (e) => {
        wifiSsid = e.target.value;
      });
      ssidGroup.appendChild(ssidInput);
      card.appendChild(ssidGroup);
    }

    // Mot de passe Wi-Fi
    const passGroup = el('div', 'vk-field-group');
    passGroup.appendChild(el('label', 'vk-field-label', 'Mot de passe Wi-Fi'));
    const passWrap = el('div', 'vk-input-row');
    const passInput = document.createElement('input');
    passInput.id = 'setup-wifi-password';
    passInput.type = wifiShowPassword ? 'text' : 'password';
    passInput.className = 'vk-input';
    passInput.value = wifiPassword;
    passInput.placeholder = 'Mot de passe de votre réseau';
    passInput.autocomplete = 'off';
    passInput.addEventListener('input', (e) => {
      wifiPassword = e.target.value;
    });
    const togglePassBtn = el('button', 'vk-btn-ghost vk-btn-sm', wifiShowPassword ? 'Masquer' : 'Afficher');
    togglePassBtn.type = 'button';
    togglePassBtn.addEventListener('click', () => {
      wifiShowPassword = !wifiShowPassword;
      actions.requestRender();
    });
    passWrap.append(passInput, togglePassBtn);
    passGroup.appendChild(passWrap);
    card.appendChild(passGroup);

    if (wifiFeedback) {
      const fb = el('div', `vk-inline-feedback is-${wifiFeedback.tone || 'error'}`);
      fb.setAttribute('role', 'status');
      fb.appendChild(el('span', null, wifiFeedback.message));
      if (wifiFeedback.actionLabel && wifiFeedback.actionType === 'focus_wifi_password') {
        const actBtn = el('button', 'vk-link-subtle', wifiFeedback.actionLabel);
        actBtn.type = 'button';
        actBtn.addEventListener('click', () => {
          const inp = document.getElementById('setup-wifi-password');
          if (inp) {
            inp.focus();
            inp.select();
          }
        });
        fb.appendChild(actBtn);
      }
      card.appendChild(fb);
    }

    const submitRow = el('div', 'vk-setup-btn-row');
    const connectWifiBtn = el(
      'button',
      'vk-btn-primary',
      state.wifiTesting ? 'Connexion en cours…' : 'Se connecter'
    );
    connectWifiBtn.type = 'button';
    connectWifiBtn.id = 'btn-setup-wifi-connect';
    connectWifiBtn.disabled = state.wifiTesting || !wifiSsid.trim();
    connectWifiBtn.addEventListener('click', async () => {
      const payload = { ssid: wifiSsid.trim(), password: wifiPassword };
      wifiFeedback = null;
      const res = await actions.configureWifi(payload);
      handleWifiSubmitResult(res, payload);
      actions.requestRender();
    });
    submitRow.appendChild(connectWifiBtn);
    card.appendChild(submitRow);

    return card;
  }

  function renderAiSection(state, progress) {
    const isCompleted = progress.aiConfigured && !editingAi;

    if (isCompleted) {
      const names = [];
      if (progress.geminiConfigured) names.push('Gemini');
      if (progress.openaiConfigured) names.push('OpenAI');
      const label = `${names.join(' et ')} configuré`;

      const row = el('div', 'vk-setup-done-row');
      const left = el('div', 'vk-setup-done-left');
      left.append(el('span', 'vk-check-icon', '✓'), el('span', 'vk-setup-done-text', label));
      const editBtn = el('button', 'vk-link-subtle', 'Modifier');
      editBtn.type = 'button';
      editBtn.addEventListener('click', () => {
        editingAi = true;
        apiKeyValue = '';
        aiFeedback = null;
        actions.requestRender();
      });
      row.append(left, editBtn);
      return row;
    }

    // Tant que le Wi-Fi n'est pas configuré, afficher un aperçu compact (priorité au Wi-Fi)
    if (!progress.wifiConfigured && !editingAi) {
      const collapsed = el('div', 'vk-setup-pending-row');
      collapsed.append(
        el('span', 'vk-setup-pending-title', 'Intelligence artificielle'),
        el('span', 'vk-setup-pending-hint', 'Disponible dès que le Wi-Fi est connecté')
      );
      return collapsed;
    }

    if (!selectedProvider) {
      selectedProvider = resolveDefaultSetupProvider({
        currentProvider: state.draftConfig?.provider,
        setupProgress: progress,
      });
    }

    const card = el('section', 'vk-setup-card is-active');
    const head = el('div', 'vk-setup-card-head');
    head.append(el('h2', 'vk-setup-card-title', 'Intelligence artificielle'));
    if (progress.aiConfigured && editingAi) {
      const cancelBtn = el('button', 'vk-link-subtle', 'Annuler');
      cancelBtn.type = 'button';
      cancelBtn.addEventListener('click', () => {
        editingAi = false;
        apiKeyValue = '';
        aiFeedback = null;
        actions.requestRender();
      });
      head.appendChild(cancelBtn);
    }
    card.appendChild(head);

    card.appendChild(
      el(
        'p',
        'vk-setup-card-desc',
        'Choisissez un service d’intelligence artificielle et collez votre clé API. Une seule clé suffit pour commencer.'
      )
    );

    // Choix simple entre deux fournisseurs : Google Gemini / OpenAI
    const providerRow = el('div', 'vk-provider-choice-row');
    for (const item of [
      { id: 'gemini', label: 'Google Gemini' },
      { id: 'openai', label: 'OpenAI' },
    ]) {
      const btn = el(
        'button',
        selectedProvider === item.id ? 'vk-provider-pill is-selected' : 'vk-provider-pill',
        item.label
      );
      btn.type = 'button';
      btn.setAttribute('aria-pressed', String(selectedProvider === item.id));
      btn.addEventListener('click', () => {
        selectedProvider = item.id;
        aiFeedback = null;
        actions.requestRender();
      });
      providerRow.appendChild(btn);
    }
    card.appendChild(providerRow);

    // Champ clé API + lien officiel
    const keyGroup = el('div', 'vk-field-group');
    const keyLabelRow = el('div', 'vk-field-label-row');
    keyLabelRow.appendChild(
      el('label', 'vk-field-label', `Clé API ${selectedProvider === 'openai' ? 'OpenAI' : 'Google Gemini'}`)
    );
    const officialLink = el('a', 'vk-link-subtle', 'Obtenir une clé →');
    officialLink.href = PROVIDER_API_KEY_URLS[selectedProvider] || PROVIDER_API_KEY_URLS.gemini;
    officialLink.target = '_blank';
    officialLink.rel = 'noopener noreferrer';
    keyLabelRow.appendChild(officialLink);
    keyGroup.appendChild(keyLabelRow);

    const keyWrap = el('div', 'vk-input-row');
    const keyInput = document.createElement('input');
    keyInput.id = 'setup-api-key';
    keyInput.type = apiKeyShow ? 'text' : 'password';
    keyInput.className = 'vk-input';
    keyInput.value = apiKeyValue;
    keyInput.placeholder = selectedProvider === 'openai' ? 'sk-…' : 'AIza…';
    keyInput.autocomplete = 'off';
    keyInput.spellcheck = false;
    keyInput.addEventListener('input', (e) => {
      apiKeyValue = e.target.value;
    });
    const toggleKeyBtn = el('button', 'vk-btn-ghost vk-btn-sm', apiKeyShow ? 'Masquer' : 'Afficher');
    toggleKeyBtn.type = 'button';
    toggleKeyBtn.addEventListener('click', () => {
      apiKeyShow = !apiKeyShow;
      actions.requestRender();
    });
    keyWrap.append(keyInput, toggleKeyBtn);
    keyGroup.appendChild(keyWrap);
    card.appendChild(keyGroup);

    if (aiFeedback) {
      const fb = el('div', `vk-inline-feedback is-${aiFeedback.tone || 'error'}`);
      fb.setAttribute('role', 'status');
      fb.appendChild(el('span', null, aiFeedback.message));
      if (aiFeedback.actionLabel && aiFeedback.actionType === 'focus_api_key') {
        const focusBtn = el('button', 'vk-link-subtle', aiFeedback.actionLabel);
        focusBtn.type = 'button';
        focusBtn.addEventListener('click', () => {
          const inp = document.getElementById('setup-api-key');
          if (inp) {
            inp.focus();
            inp.select();
          }
        });
        fb.appendChild(focusBtn);
      }
      card.appendChild(fb);
    }

    const submitRow = el('div', 'vk-setup-btn-row');
    const verifyBtn = el(
      'button',
      'vk-btn-primary',
      state.providerTesting ? 'Vérification en cours…' : 'Vérifier et enregistrer'
    );
    verifyBtn.type = 'button';
    verifyBtn.id = 'btn-setup-ai-verify';
    verifyBtn.disabled = Boolean(state.providerTesting) || !apiKeyValue.trim();
    verifyBtn.addEventListener('click', async () => {
      const payload = { provider: selectedProvider, apiKey: apiKeyValue.trim() };
      aiFeedback = null;
      const res = await actions.configureProvider(payload);
      handleAiSubmitResult(res, payload);
      actions.requestRender();
    });
    submitRow.appendChild(verifyBtn);
    card.appendChild(submitRow);

    return card;
  }

  function renderReadyCard(progress) {
    const card = el('section', 'vk-setup-ready');
    card.setAttribute('aria-label', 'Votre assistant est prêt');

    card.append(
      el('h1', 'vk-setup-title', 'Votre assistant est prêt !'),
      el(
        'p',
        'vk-setup-subtitle',
        'Tout est configuré sur votre CoreS3. Vous pouvez maintenant lui parler ou personnaliser sa voix.'
      )
    );

    const checklist = el('ul', 'vk-setup-checklist');
    for (const item of [
      'CoreS3 connecté',
      progress.wifiSsid ? `Wi-Fi connecté à ${progress.wifiSsid}` : 'Wi-Fi connecté',
      progress.geminiConfigured && progress.openaiConfigured
        ? 'Services IA configurés'
        : progress.openaiConfigured
        ? 'OpenAI configuré'
        : 'Gemini configuré',
    ]) {
      const li = el('li', 'vk-setup-check-item');
      li.append(el('span', 'vk-check-icon', '✓'), el('span', null, item));
      checklist.appendChild(li);
    }
    card.appendChild(checklist);

    const tryBtn = el(
      'button',
      'vk-btn-primary vk-btn-lg',
      finishingSetup ? 'Préparation du Studio…' : 'Essayer mon assistant'
    );
    tryBtn.type = 'button';
    tryBtn.id = 'btn-setup-enter-studio';
    tryBtn.disabled = finishingSetup;
    tryBtn.addEventListener('click', async () => {
      finishingSetup = true;
      actions.requestRender();
      await actions.completeSetupAndEnterStudio();
      finishingSetup = false;
    });
    card.appendChild(tryBtn);

    return card;
  }

  function render(state, route) {
    if (!container) return;
    container.replaceChildren();

    const progress = route?.setupProgress || {
      wifiConfigured: false,
      wifiConnected: false,
      wifiSsid: '',
      aiConfigured: false,
      geminiConfigured: false,
      openaiConfigured: false,
      isConfigComplete: false,
      usbAuthorized: false,
    };

    const wrap = el('div', 'vk-setup-page');

    // Fin de configuration : afficher l'écran "Votre assistant est prêt !"
    if (progress.isConfigComplete && !editingWifi && !editingAi) {
      wrap.appendChild(renderReadyCard(progress));
      container.appendChild(wrap);
      return;
    }

    wrap.appendChild(el('h1', 'vk-setup-title', 'Préparons votre assistant'));

    const statusList = el('div', 'vk-setup-done-list');
    for (const doneLabel of ['CoreS3 connecté', 'VoiceKit installé']) {
      const row = el('div', 'vk-setup-done-row is-static');
      const left = el('div', 'vk-setup-done-left');
      left.append(el('span', 'vk-check-icon', '✓'), el('span', 'vk-setup-done-text', doneLabel));
      row.appendChild(left);
      statusList.appendChild(row);
    }
    wrap.appendChild(statusList);

    const sections = el('div', 'vk-setup-sections');
    sections.append(renderWifiSection(state, progress), renderAiSection(state, progress));
    wrap.appendChild(sections);

    container.appendChild(wrap);
  }

  return {
    render,
    resetTransientForms,
    handleUsbAuthorizedResume,
  };
}
