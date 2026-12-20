/**
 * Assistant de première configuration en 5 étapes (v0.4.0).
 * - Une seule étape visible à la fois, indicateur discret de progression.
 * - Aucun mot de passe ni clé API conservé après validation, annulation ou fermeture.
 * - Construction stricte par API DOM (aucune injection HTML).
 */

import { SUPPORTED_LANGUAGES } from '../configuration.js';
import { formatVoiceDisplayName } from '../simple/capabilityResolver.js';
import {
  PROVIDER_API_KEY_URLS,
  SETUP_STEPS,
  canClaimAutonomousReady,
  formatWifiSignalQuality,
  mapProviderErrorToFrench,
  mapWifiErrorToFrench,
  resolveInitialSetupStep,
} from './setupState.js';

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined && text !== null) node.textContent = String(text);
  return node;
}

export function createSetupWizard({
  dialogEl,
  getAppState,
  onScanWifi,
  onConfigureWifi,
  onConfigureProvider,
  onSelectProfile,
  onChangeLanguage,
  onChangeVoice,
  onPreviewVoice,
  onToggleTalk,
  onSaveConfig,
  onRefreshSetupStatus,
}) {
  let stepId = 'welcome';
  let scannedNetworks = [];
  let scanningWifi = false;
  let selectedSsid = '';
  let useHiddenSsid = false;
  let wifiPasswordInput = '';
  let showWifiPass = false;
  let wifiTesting = false;
  let wifiValidated = false;

  let selectedProvider = 'gemini';
  let apiKeyInput = '';
  let showApiKey = false;
  let providerTesting = false;
  let providerValidated = false;

  let finishing = false;
  let completedAutonomous = false;
  let stepError = '';
  let stepInfo = '';

  function wipeSensitiveInputs() {
    wifiPasswordInput = '';
    apiKeyInput = '';
    showWifiPass = false;
    showApiKey = false;
  }

  if (dialogEl) {
    dialogEl.addEventListener('cancel', (e) => {
      e.preventDefault();
      close();
    });
  }

  function close() {
    wipeSensitiveInputs();
    if (dialogEl?.open) dialogEl.close();
  }

  function open({ resuming = false } = {}) {
    if (!dialogEl) return;
    wipeSensitiveInputs();
    stepError = '';
    stepInfo = '';
    finishing = false;
    completedAutonomous = false;

    const appState = getAppState();
    const status = appState?.setupStatus || null;
    stepId = resolveInitialSetupStep(status, { resuming });
    wifiValidated = Boolean(status?.wifiConfigured && status?.wifiConnected);
    providerValidated = Boolean(status?.geminiKeyAvailable || status?.openaiKeyAvailable);
    if (status?.wifiSsid) selectedSsid = status.wifiSsid;
    if (status?.openaiKeyAvailable && !status?.geminiKeyAvailable) {
      selectedProvider = 'openai';
    } else {
      selectedProvider = appState?.draftConfig?.provider || 'gemini';
    }

    render();
    if (!dialogEl.open) dialogEl.showModal();
    if (stepId === 'wifi' && scannedNetworks.length === 0) {
      triggerWifiScan();
    }
  }

  async function triggerWifiScan() {
    if (scanningWifi) return;
    scanningWifi = true;
    stepError = '';
    render();
    try {
      const res = await onScanWifi();
      if (res?.ok && Array.isArray(res.networks)) {
        scannedNetworks = res.networks;
        if (!selectedSsid && scannedNetworks.length > 0) {
          selectedSsid = scannedNetworks[0].ssid;
        }
      } else if (res?.message) {
        stepError = res.message;
      }
    } catch (err) {
      stepError = err.message || 'Impossible de rechercher les réseaux Wi-Fi.';
    } finally {
      scanningWifi = false;
      render();
    }
  }

  async function handleTestAndSaveWifi() {
    const ssid = selectedSsid.trim();
    if (!ssid) {
      stepError = 'Choisis un réseau Wi-Fi ou saisis son nom.';
      render();
      return;
    }
    wifiTesting = true;
    stepError = '';
    stepInfo = 'Connexion de ton CoreS3 au Wi-Fi…';
    render();
    try {
      const res = await onConfigureWifi({ ssid, password: wifiPasswordInput });
      if (res?.ok) {
        wifiValidated = true;
        wifiPasswordInput = '';
        showWifiPass = false;
        stepInfo = '';
      } else {
        wifiValidated = false;
        stepInfo = '';
        stepError = mapWifiErrorToFrench(res?.code || res?.error, res?.message);
      }
    } catch (err) {
      wifiValidated = false;
      stepInfo = '';
      stepError = mapWifiErrorToFrench(err?.code, err?.message);
    } finally {
      wifiTesting = false;
      render();
    }
  }

  async function handleTestAndSaveProvider() {
    const key = apiKeyInput.trim();
    if (!key) {
      stepError = 'Saisis ta clé API pour continuer.';
      render();
      return;
    }
    providerTesting = true;
    stepError = '';
    stepInfo = `Vérification de ta clé ${selectedProvider === 'openai' ? 'OpenAI' : 'Gemini'}…`;
    render();
    try {
      const res = await onConfigureProvider({ provider: selectedProvider, apiKey: key });
      if (res?.ok) {
        providerValidated = true;
        apiKeyInput = '';
        showApiKey = false;
        stepInfo = '';
      } else {
        providerValidated = false;
        stepInfo = '';
        stepError = mapProviderErrorToFrench(res?.code || res?.error, res?.message);
      }
    } catch (err) {
      providerValidated = false;
      stepInfo = '';
      stepError = mapProviderErrorToFrench(err?.code, err?.message);
    } finally {
      providerTesting = false;
      render();
    }
  }

  async function handleFinishSetup() {
    finishing = true;
    stepError = '';
    render();
    try {
      const savedOk = await onSaveConfig();
      const latestStatus = (await onRefreshSetupStatus()) || getAppState()?.setupStatus;
      if (canClaimAutonomousReady({ setupStatus: latestStatus, configSaved: savedOk })) {
        completedAutonomous = true;
      } else {
        stepError =
          'La configuration n’est pas encore enregistrée ou complète. Vérifie le Wi-Fi et la clé API avant de terminer.';
      }
    } catch (err) {
      stepError = err.message || 'Impossible d’enregistrer la configuration.';
    } finally {
      finishing = false;
      render();
    }
  }

  function renderProgress() {
    const nav = el('div', 'vk-wiz-progress');
    const current = SETUP_STEPS.find((s) => s.id === stepId) || SETUP_STEPS[0];
    SETUP_STEPS.forEach((s) => {
      const dot = el(
        'span',
        `vk-wiz-step-dot${s.index < current.index ? ' is-done' : s.index === current.index ? ' is-active' : ''}`,
        `${s.index}. ${s.label}`
      );
      nav.append(dot);
    });
    return nav;
  }

  function render() {
    if (!dialogEl) return;
    dialogEl.replaceChildren();

    const appState = getAppState();
    const cfg = appState?.draftConfig;
    const ds = appState?.deviceStatus;

    const head = el('div', 'vk-fw-head');
    head.append(el('h2', 'vk-fw-title', 'Configuration de ton CoreS3'));
    const closeBtn = el('button', 'vk-fw-close', '✕');
    closeBtn.type = 'button';
    closeBtn.setAttribute('aria-label', 'Fermer');
    closeBtn.addEventListener('click', () => close());
    head.append(closeBtn);
    dialogEl.append(head);

    dialogEl.append(renderProgress());

    if (stepError) {
      const errBox = el('div', 'vk-fw-alert is-error');
      errBox.append(el('p', '', stepError));
      dialogEl.append(errBox);
    }
    if (stepInfo) {
      const infoBox = el('div', 'vk-fw-alert is-info');
      infoBox.append(el('p', '', stepInfo));
      dialogEl.append(infoBox);
    }

    const body = el('div', 'vk-wiz-body');

    if (stepId === 'welcome') {
      body.append(el('h3', 'vk-wiz-heading', 'Bienvenue dans VoiceKit Studio.'));
      body.append(el('p', 'vk-wiz-lead', 'Nous allons configurer ton assistant vocal étape par étape.'));

      const actions = el('div', 'vk-fw-actions');
      const startBtn = el('button', 'vk-btn-primary', 'Commencer');
      startBtn.type = 'button';
      startBtn.addEventListener('click', () => {
        stepId = 'wifi';
        stepError = '';
        render();
        triggerWifiScan();
      });
      actions.append(startBtn);
      body.append(actions);
    } else if (stepId === 'wifi') {
      body.append(el('h3', 'vk-wiz-heading', 'Connexion au Wi-Fi'));

      const sentence = el('p', 'vk-wiz-sentence');
      sentence.append(document.createTextNode('Je veux connecter mon CoreS3 au réseau '));

      if (!useHiddenSsid) {
        const select = el('select', 'vk-wiz-inline-select');
        const placeholder = document.createElement('option');
        placeholder.value = '';
        placeholder.textContent = scanningWifi ? 'Recherche en cours…' : 'Choisir mon réseau';
        select.append(placeholder);

        scannedNetworks.forEach((net) => {
          const opt = document.createElement('option');
          opt.value = net.ssid;
          const lock = net.open ? 'Ouvert' : 'Protégé';
          opt.textContent = `${net.ssid} (${formatWifiSignalQuality(net.rssi)} · ${lock})`;
          opt.selected = net.ssid === selectedSsid;
          select.append(opt);
        });
        select.addEventListener('change', () => {
          selectedSsid = select.value;
          wifiValidated = false;
          render();
        });
        sentence.append(select);
      } else {
        const ssidInput = el('input', 'vk-wiz-input');
        ssidInput.type = 'text';
        ssidInput.maxLength = 32;
        ssidInput.placeholder = 'Nom du réseau Wi-Fi (2,4 GHz)';
        ssidInput.value = selectedSsid;
        ssidInput.addEventListener('input', () => {
          selectedSsid = ssidInput.value;
          wifiValidated = false;
        });
        sentence.append(ssidInput);
      }
      sentence.append(document.createTextNode('.'));
      body.append(sentence);

      const scanTools = el('div', 'vk-wiz-subrow');
      const refreshBtn = el('button', 'vk-link-btn', scanningWifi ? 'Recherche…' : 'Actualiser les réseaux');
      refreshBtn.type = 'button';
      refreshBtn.disabled = scanningWifi || wifiTesting;
      refreshBtn.addEventListener('click', () => triggerWifiScan());

      const hiddenBtn = el(
        'button',
        'vk-link-btn',
        useHiddenSsid ? 'Choisir dans la liste' : 'Mon réseau est masqué'
      );
      hiddenBtn.type = 'button';
      hiddenBtn.addEventListener('click', () => {
        useHiddenSsid = !useHiddenSsid;
        render();
      });
      scanTools.append(refreshBtn, hiddenBtn);
      body.append(scanTools);

      body.append(el('p', 'vk-wiz-hint', 'Le CoreS3 se connecte uniquement aux réseaux Wi-Fi 2,4 GHz.'));

      // Mot de passe masqué + affichage temporaire
      const passGroup = el('div', 'vk-wiz-secret-row');
      const passLabel = el('label', 'vk-wiz-label', 'Mot de passe :');
      const passInput = el('input', 'vk-wiz-input');
      passInput.type = showWifiPass ? 'text' : 'password';
      passInput.autocomplete = 'off';
      passInput.placeholder = 'Mot de passe du Wi-Fi';
      passInput.value = wifiPasswordInput;
      passInput.addEventListener('input', () => {
        wifiPasswordInput = passInput.value;
        wifiValidated = false;
      });
      const togglePass = el('button', 'vk-btn-ghost vk-fw-btn-dark vk-btn-sm', showWifiPass ? 'Masquer' : 'Afficher');
      togglePass.type = 'button';
      togglePass.addEventListener('click', () => {
        showWifiPass = !showWifiPass;
        render();
      });
      passGroup.append(passLabel, passInput, togglePass);
      body.append(passGroup);

      if (wifiValidated) {
        const okBox = el('div', 'vk-fw-alert is-success');
        okBox.append(el('p', '', '✓ Ton CoreS3 est connecté au Wi-Fi.'));
        body.append(okBox);
      }

      const actions = el('div', 'vk-fw-actions');
      if (!wifiValidated) {
        const testBtn = el('button', 'vk-btn-primary', wifiTesting ? 'Test en cours…' : 'Tester la connexion');
        testBtn.type = 'button';
        testBtn.disabled = wifiTesting;
        testBtn.addEventListener('click', () => handleTestAndSaveWifi());
        actions.append(testBtn);
      } else {
        const nextBtn = el('button', 'vk-btn-primary', 'Continuer');
        nextBtn.type = 'button';
        nextBtn.addEventListener('click', () => {
          stepId = 'provider';
          stepError = '';
          render();
        });
        actions.append(nextBtn);
      }
      body.append(actions);
    } else if (stepId === 'provider') {
      body.append(el('h3', 'vk-wiz-heading', 'Intelligence artificielle'));

      const sentence = el('p', 'vk-wiz-sentence');
      sentence.append(document.createTextNode('Je veux utiliser '));
      const provSelect = el('select', 'vk-wiz-inline-select');
      [
        ['gemini', 'Gemini'],
        ['openai', 'OpenAI'],
      ].forEach(([val, lbl]) => {
        const opt = document.createElement('option');
        opt.value = val;
        opt.textContent = lbl;
        opt.selected = val === selectedProvider;
        provSelect.append(opt);
      });
      provSelect.addEventListener('change', () => {
        selectedProvider = provSelect.value;
        apiKeyInput = '';
        providerValidated = false;
        stepError = '';
        render();
      });
      sentence.append(provSelect, document.createTextNode('.'));
      body.append(sentence);

      const keyGroup = el('div', 'vk-wiz-secret-row');
      const keyLabel = el('label', 'vk-wiz-label', 'Ma clé API :');
      const keyInput = el('input', 'vk-wiz-input');
      keyInput.type = showApiKey ? 'text' : 'password';
      keyInput.autocomplete = 'off';
      keyInput.placeholder = selectedProvider === 'openai' ? 'sk-...' : 'AIza...';
      keyInput.value = apiKeyInput;
      keyInput.addEventListener('input', () => {
        apiKeyInput = keyInput.value;
        providerValidated = false;
      });
      const toggleKey = el('button', 'vk-btn-ghost vk-fw-btn-dark vk-btn-sm', showApiKey ? 'Masquer' : 'Afficher');
      toggleKey.type = 'button';
      toggleKey.addEventListener('click', () => {
        showApiKey = !showApiKey;
        render();
      });
      keyGroup.append(keyLabel, keyInput, toggleKey);
      body.append(keyGroup);

      const linkRow = el('div', 'vk-wiz-subrow');
      const keyLink = document.createElement('a');
      keyLink.href = PROVIDER_API_KEY_URLS[selectedProvider];
      keyLink.target = '_blank';
      keyLink.rel = 'noopener noreferrer';
      keyLink.className = 'vk-link-btn';
      keyLink.textContent = 'Obtenir une clé API ↗';
      linkRow.append(keyLink);
      body.append(linkRow);

      body.append(
        el(
          'p',
          'vk-wiz-hint',
          'Une seule clé suffit pour commencer. Des frais d’utilisation peuvent s’appliquer selon le fournisseur choisi. Ta clé est envoyée directement au CoreS3 en USB.'
        )
      );

      if (providerValidated) {
        const okBox = el('div', 'vk-fw-alert is-success');
        okBox.append(el('p', '', '✓ Clé API validée et enregistrée sur ton CoreS3.'));
        body.append(okBox);
      }

      const actions = el('div', 'vk-fw-actions');
      if (!providerValidated) {
        const testBtn = el('button', 'vk-btn-primary', providerTesting ? 'Vérification…' : 'Tester ma clé');
        testBtn.type = 'button';
        testBtn.disabled = providerTesting;
        testBtn.addEventListener('click', () => handleTestAndSaveProvider());
        actions.append(testBtn);
      } else {
        const nextBtn = el('button', 'vk-btn-primary', 'Continuer');
        nextBtn.type = 'button';
        nextBtn.addEventListener('click', () => {
          stepId = 'personality';
          stepError = '';
          render();
        });
        actions.append(nextBtn);
      }
      body.append(actions);
    } else if (stepId === 'personality') {
      body.append(el('h3', 'vk-wiz-heading', 'Personnalité de ton assistant'));

      const profiles = appState?.profilesManager ? appState.profilesManager.getAllProfiles() : [];
      const activeProvider = cfg?.provider || selectedProvider;
      const voices = appState?.voiceCatalog?.[activeProvider] || [];

      const s1 = el('p', 'vk-wiz-sentence');
      s1.append(document.createTextNode('Mon assistant est '));
      const profSel = el('select', 'vk-wiz-inline-select');
      profiles.forEach((item, idx) => {
        const opt = document.createElement('option');
        opt.value = String(idx);
        opt.textContent = item.config.profileName;
        opt.selected = item.config.profileName === cfg?.profileName;
        profSel.append(opt);
      });
      profSel.addEventListener('change', () => {
        onSelectProfile(Number(profSel.value));
        render();
      });
      s1.append(profSel, document.createTextNode('.'));
      body.append(s1);

      const s2 = el('p', 'vk-wiz-sentence');
      s2.append(document.createTextNode('Il me répond en '));
      const langSel = el('select', 'vk-wiz-inline-select');
      SUPPORTED_LANGUAGES.forEach((l) => {
        const opt = document.createElement('option');
        opt.value = l.code;
        opt.textContent = l.label;
        opt.selected = l.code === cfg?.language;
        langSel.append(opt);
      });
      langSel.addEventListener('change', () => {
        onChangeLanguage(langSel.value);
        render();
      });
      s2.append(langSel, document.createTextNode(' avec la voix '));

      const voiceSel = el('select', 'vk-wiz-inline-select');
      voices.forEach((v) => {
        const opt = document.createElement('option');
        opt.value = v.id;
        opt.textContent = formatVoiceDisplayName(v.id);
        opt.selected = v.id === cfg?.voice;
        voiceSel.append(opt);
      });
      voiceSel.addEventListener('change', () => {
        onChangeVoice(voiceSel.value);
        render();
      });
      s2.append(voiceSel, document.createTextNode('.'));
      body.append(s2);

      const actions = el('div', 'vk-fw-actions');
      const listenBtn = el('button', 'vk-btn-ghost vk-fw-btn-dark', 'Écouter la voix');
      listenBtn.type = 'button';
      listenBtn.addEventListener('click', () => onPreviewVoice());

      const nextBtn = el('button', 'vk-btn-primary', 'Continuer');
      nextBtn.type = 'button';
      nextBtn.addEventListener('click', () => {
        stepId = 'ready';
        stepError = '';
        render();
      });
      actions.append(nextBtn, listenBtn);
      body.append(actions);
    } else if (stepId === 'ready') {
      body.append(el('h3', 'vk-wiz-heading', 'Ton assistant est prêt !'));
      body.append(
        el(
          'p',
          'vk-wiz-lead',
          'Essaie une première conversation directement sur ton CoreS3, puis termine la configuration.'
        )
      );

      if (completedAutonomous) {
        const okBox = el('div', 'vk-fw-alert is-success');
        okBox.append(el('p', '', '✓ Tu peux maintenant utiliser ton CoreS3 sans ordinateur.'));
        body.append(okBox);
      }

      const actions = el('div', 'vk-fw-actions');
      const isListening = ds?.state === 'LISTENING';
      const isSpeaking = ds?.state === 'SPEAKING' || ds?.audioPlaying;
      const talkLabel = isSpeaking ? 'STOP' : isListening ? 'TERMINER' : 'PARLER';
      const talkBtn = el('button', 'vk-btn-ghost vk-fw-btn-dark', talkLabel);
      talkBtn.type = 'button';
      talkBtn.addEventListener('click', () => onToggleTalk());

      if (!completedAutonomous) {
        const finishBtn = el(
          'button',
          'vk-btn-primary',
          finishing ? 'Enregistrement…' : 'Terminer la configuration'
        );
        finishBtn.type = 'button';
        finishBtn.disabled = finishing;
        finishBtn.addEventListener('click', () => handleFinishSetup());
        actions.append(talkBtn, finishBtn);
      } else {
        const closeDoneBtn = el('button', 'vk-btn-primary', 'Ouvrir VoiceKit Studio');
        closeDoneBtn.type = 'button';
        closeDoneBtn.addEventListener('click', () => close());
        actions.append(closeDoneBtn);
      }
      body.append(actions);
    }

    dialogEl.append(body);
  }

  return {
    open,
    close,
    refreshRender: () => {
      if (dialogEl?.open) render();
    },
    isOpen: () => Boolean(dialogEl?.open),
  };
}
