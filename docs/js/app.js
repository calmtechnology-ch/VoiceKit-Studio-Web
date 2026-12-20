/**
 * Contrôleur principal — VoiceKit Studio v0.5.0 « Simplicité ».
 *
 * - 3 vues automatiques déterminées par l'état réel du CoreS3 : Accueil, Configuration, Studio
 * - Détection automatique (CAS A à CAS E) sans flashage automatique ni faux négatif sur silence série
 * - Sauvegarde automatique temporisée (~2 s) après confirmation réelle du CoreS3
 * - Paramètres avancés regroupés sous ⚙
 * - Zéro mode démonstration, zéro simulation, zéro secret dans le navigateur
 */

import {
  DEFAULT_VOICE_CATALOG,
  RECOMMENDED_MIC_CONFIG,
  cloneConfig,
  createDefaultConfig,
  getContextualButtonSpec,
  getDefaultVoiceForProvider,
  isVoiceCompatible,
  normalizeProvider,
  stripSecretsAndUnknownFields,
  validateConfig,
} from './configuration.js';
import { createConfigSyncController } from './configSyncController.js';
import { createDisplayThemeController } from './displayThemeController.js';
import { createDiagnosticsManager, sanitizeLogText } from './diagnostics.js';
import { compareVersions } from './firmware/firmwareCatalog.js';
import { createFirmwareReleaseManager } from './firmware/firmwareReleaseManager.js';
import { createSerialPortCoordinator } from './firmware/serialPortCoordinator.js';
import { detectBrowserCapabilities } from './platform/browserCapabilities.js';
import { getRuntimeConfig } from './platform/resourceResolver.js';
import { createProfilesManager } from './profiles.js';
import {
  AUTO_CONNECT_STATES,
  DISCONNECT_REASONS,
  createAutoConnectManager,
} from './serial/autoConnectManager.js';
import { createDevicePickerDialog } from './serial/devicePickerDialog.js';
import { createSerialClient } from './serialClient.js';
import { resolveCapabilities } from './simple/capabilityResolver.js';
import { createFieldEditor } from './simple/fieldEditor.js';
import { ensureWaveBars } from './simple/livePanel.js';
import { buildDraftFromProfile } from './simple/profileHelper.js';
import { resolveFieldEditorSpec } from './simple/sentenceRenderer.js';
import { getChangedFieldKeys } from './sync/configComparison.js';
import { createConfigConflictDialog } from './sync/configConflictDialog.js';
import {
  evaluateConnectionSyncDecision,
  mergeLocalChangesOntoRemote,
  pruneRevertedModifiedFields,
} from './sync/configMerge.js';
import {
  INTERACTIVE_QUIZ_APP_ID,
  PERSONAL_ASSISTANT_APP_ID,
  STT_EXAMPLE_APP_ID,
  TTS_EXAMPLE_APP_ID,
  VOICE_COMMANDS_APP_ID,
  createApplicationRegistry,
  createPersonalAssistantDefinition,
} from './apps/applicationRegistry.js';
import { createApplicationTransferManager } from './apps/applicationTransfer.js';
import { tExample } from './apps/examplesI18n.js';
import { createTtsDemoController } from './apps/ttsDemoController.js';
import {
  DEFAULT_QUIZ_SETTINGS,
  buildQuizApplicationDefinition,
  createInitialQuizSettings,
  normalizeQuizSettings,
} from './apps/quizConfig.js';
import { createApplicationsView } from './views/applicationsView.js';
import { createCodeViewerDialog } from './views/codeViewerDialog.js';
import { createDeviceView } from './views/deviceView.js';
import { createHomeView } from './views/homeView.js';
import { createInfoDialog } from './views/infoDialog.js';
import { createSetupView } from './views/setupView.js';
import { createStudioView } from './views/studioView.js';
import {
  APP_VERSION,
  APP_VIEWS,
  classifyConnectionError,
  evaluateSetupProgress,
  resolveAppView,
} from './views/viewRouter.js';
import { getFriendlyVoiceStateLabel } from './errors/userMessages.js';
import { createAiIncidentManager } from './errors/aiIncidentManager.js';
import { createAiNotificationBanner } from './errors/aiNotificationBanner.js';
import { createVoicePreviewController } from './voicePreview.js';

import { alignAssistant, installLanguageSwitch, readLocale, translate } from './language.js';

const DEFAULT_TEST_PHRASE =
  "Bonjour, je suis votre assistant vocal. Comment puis-je vous aider aujourd'hui ?";
const LOGO_WAVE_HEIGHTS = [10, 20, 30, 16, 24, 10];

const initialDefaultConfig = createDefaultConfig();
const runtimeConfig = getRuntimeConfig();

const state = {
  runtimeEdition: runtimeConfig.edition,
  webSerialSupported: true,
  isSecureContext: true,
  browserCapabilityReason: null,
  connectionState: 'disconnected',
  connectionError: null,
  autoConnectState: {
    state: AUTO_CONNECT_STATES.IDLE,
    error: null,
    statusText: '',
    lastDisconnectReason: null,
    manualDisconnectActive: false,
    connectInFlight: false,
  },
  deviceLoadState: 'idle', // 'idle' | 'loading' | 'ready' | 'error'
  deviceLoadError: '',
  connectedView: APP_VIEWS.STUDIO, // Vue choisie par l'utilisateur connecté ('studio' | 'cores3')
  flashingActive: false,
  firmwareUpdateAvailable: false,
  setupJustCompleted: false,

  deviceInfo: null,
  capabilities: null,
  setupStatus: null,
  deviceStatus: null,

  wifiScanResults: [],
  wifiScanning: false,
  wifiTesting: false,
  providerTesting: null,

  initialConfig: cloneConfig(initialDefaultConfig),
  lastSyncedConfig: null,
  lastDeviceId: null,
  userModifiedFields: new Set(),
  conflictSuspended: false,

  draftConfig: cloneConfig(initialDefaultConfig),
  appliedConfig: null,
  savedConfig: null,
  syncUncertain: false,
  syncState: {
    phase: 'idle',
    stage: 'idle',
    error: '',
    canRetry: false,
    inFlight: false,
    deferredPending: false,
    autoSavePhase: 'idle',
    autoSaveError: '',
    saveInFlight: false,
  },
  promptRequiresReboot: false,
  displayTheme: {
    theme: 'dark',
    confirmedTheme: null,
    phase: 'offline',
    supported: null,
    connected: false,
    inFlight: false,
    errorCode: '',
    errorMessage: '',
  },
  voicePreviewPhase: 'idle',
  voiceCatalog: cloneConfig(DEFAULT_VOICE_CATALOG),
  logFilter: 'all',
  testPhrase: DEFAULT_TEST_PHRASE,
  diagnosticsManager: createDiagnosticsManager(),
  profilesManager: createProfilesManager(),
  activeApplication: {
    id: PERSONAL_ASSISTANT_APP_ID,
    type: 'assistant',
    preview: false,
    persistedId: PERSONAL_ASSISTANT_APP_ID,
  },
  configuringAppId: null,
  quizCatalog: null,
  quizSettings: { ...DEFAULT_QUIZ_SETTINGS },
  quizLanguageManuallySet: false,
  appTransferInFlight: false,
  appTransferProgress: null,
  quizLiveStatus: null,
  ttsDemo: {
    text: 'Bonjour, je suis votre assistant vocal.',
    provider: 'openai',
    voice: 'coral',
    language: 'fr-FR',
    volume: 65,
    phase: 'idle',
    error: '',
  },
  sttDemo: {
    language: 'fr-FR',
    provider: 'gemini',
    maxDurationSec: 10,
    phase: 'idle',
    levelPercent: 0,
    interimText: '',
    transcript: '',
    error: '',
  },
  voiceCommandsDemo: {
    phase: 'idle',
    error: '',
    lastResult: null,
  },
  demoSavedAssistantSnapshot: null,
  aiIncident: null,
  getAiIncidentHistory: () => [],
};

let toastTimer = null;
let aiNotificationBanner = null;
let homeView = null;
let setupView = null;
let applicationsView = null;
let studioView = null;
let deviceView = null;
const applicationRegistry = createApplicationRegistry();
let fieldEditor = null;
let firmwareDialogController = null;
let conflictDialog = null;
let devicePickerDialog = null;
let infoDialog = null;
let codeViewerDialog = null;
let openCodeViewerAppId = null;
let autoConnect = null;
const releaseChecker = createFirmwareReleaseManager({ runtimeConfig });

let pendingWifiScanResolve = null;
let pendingWifiTestResolve = null;
let pendingProviderTestResolve = null;
let voiceActionInFlight = false;

let locale = readLocale();
let setInterface;

function syncSetupDisplay() {
  if (!locale || state.connectionState !== 'connected' || !state.capabilities) return;
  const language = locale.slice(0, 2);
  if (!state.capabilities.supportsDisplayLanguage) {
    if (language === 'en') showToast('warning', 'The CoreS3 screen needs VoiceKit Studio firmware 0.4.1 or later for English.', 8000);
    return;
  }
  if (resolveAppView(state).view !== APP_VIEWS.CONFIG) return;
  serial.sendCommand('set_display_language', { language }).then(response => {
    if (!response?.ok || response.data?.language !== language) throw new Error('Display language');
  }).catch(() => {
    if (state.connectionState === 'connected' && locale?.startsWith(language)) {
      showToast('warning', language === 'en' ? 'Could not change the CoreS3 screen language.'
        : 'Impossible de changer la langue de l’écran du CoreS3.', 5000);
    }
  });
}

function chooseLanguage(lang, exactLocale) {
  if (state.flashingActive) return;
  const current = state.draftConfig.language;
  locale = exactLocale || (current?.startsWith(lang + '-') ? current : lang === 'en' ? 'en-US' : 'fr-CH');
  setInterface(locale);
  syncSetupDisplay();
  // During setup the final save carries the language. Never send an incomplete draft.
  if (state.connectionState === 'connected' && state.deviceLoadState === 'ready'
      && [APP_VIEWS.STUDIO, APP_VIEWS.DEVICE, APP_VIEWS.APPLICATIONS].includes(resolveAppView(state).view)) {
    applyLanguage();
  }
  if (resolveAppView(state).view === APP_VIEWS.APPLICATIONS && applicationsView) {
    applicationsView.render(state);
  }
  if (resolveAppView(state).view === APP_VIEWS.STUDIO && studioView) {
    studioView.renderLiveState(state);
  }
  if (!state.quizLanguageManuallySet && state.quizCatalog) {
    state.quizSettings = normalizeQuizSettings(
      { ...state.quizSettings, language: lang === 'en' ? 'en-US' : 'fr-CH' },
      state.quizCatalog
    );
  }
  const stockFr = tExample('tts.defaultText', false);
  const stockEn = tExample('tts.defaultText', true);
  if (state.ttsDemo.text === stockFr || state.ttsDemo.text === stockEn) {
    state.ttsDemo.text = lang === 'en' ? stockEn : stockFr;
  }
  if (openCodeViewerAppId && codeViewerDialog) {
    codeViewerDialog.refresh(getCodeViewerParamsForApp(openCodeViewerAppId));
  }
  syncAiNotificationUi({ isDuplicate: false });
}

function applyLanguage() {
  if (!locale || state.conflictSuspended) return;
  const next = cloneConfig(state.draftConfig);
  alignAssistant(next, locale);
  if (!getChangedFieldKeys(state.draftConfig, next).size) return;
  const check = validateConfig(next, state.voiceCatalog);
  if (!check.valid) {
    showToast('error', check.errors.join(' '), 5000);
    return;
  }
  recordUserModification(state.draftConfig, next);
  state.draftConfig = next;
  renderAll();
  configSync.scheduleApply({ debounceMs: 200 });
}

function recordUserModification(prevConfig, nextConfig) {
  const changed = getChangedFieldKeys(prevConfig, nextConfig);
  if (changed.size === 0) return;
  for (const key of changed) {
    state.userModifiedFields.add(key);
  }
  const ref = state.lastSyncedConfig || state.initialConfig;
  state.userModifiedFields = pruneRevertedModifiedFields(state.userModifiedFields, nextConfig, ref);
  if (state.connectionState === 'connected' && state.conflictSuspended) {
    state.conflictSuspended = false;
  }
}

function showToast(tone, message, durationMs = 4000) {
  const toastEl = document.getElementById('vk-toast');
  if (!toastEl) return;
  if (toastTimer) {
    clearTimeout(toastTimer);
    toastTimer = null;
  }
  if (!message) {
    toastEl.hidden = true;
    toastEl.textContent = '';
    return;
  }
  toastEl.textContent = message;
  toastEl.dataset.tone = tone || 'info';
  toastEl.hidden = false;
  if (durationMs > 0) {
    toastTimer = setTimeout(() => {
      toastEl.hidden = true;
    }, durationMs);
  }
}

function renderHeader(route) {
  const logoWave = document.getElementById('simple-logo-wave');
  ensureWaveBars(logoWave, LOGO_WAVE_HEIGHTS);

  const connected = state.connectionState === 'connected' && state.deviceLoadState === 'ready';
  const showMainNav =
    route?.view === APP_VIEWS.STUDIO ||
    route?.view === APP_VIEWS.DEVICE ||
    route?.view === APP_VIEWS.APPLICATIONS;

  const navEl = document.getElementById('header-nav');
  if (navEl) {
    navEl.hidden = !showMainNav;
  }

  const navApplications = document.getElementById('nav-applications');
  if (navApplications) {
    if (route?.view === APP_VIEWS.APPLICATIONS) {
      navApplications.setAttribute('aria-current', 'page');
    } else {
      navApplications.removeAttribute('aria-current');
    }
  }

  const navAssistant = document.getElementById('nav-assistant');
  if (navAssistant) {
    if (route?.view === APP_VIEWS.STUDIO) {
      navAssistant.setAttribute('aria-current', 'page');
    } else {
      navAssistant.removeAttribute('aria-current');
    }
  }

  const navDevice = document.getElementById('nav-device');
  if (navDevice) {
    if (route?.view === APP_VIEWS.DEVICE) {
      navDevice.setAttribute('aria-current', 'page');
    } else {
      navDevice.removeAttribute('aria-current');
    }
  }

  const updateDot = document.getElementById('nav-device-update-dot');
  if (updateDot) {
    updateDot.hidden = !state.firmwareUpdateAvailable;
  }

  const statusGroup = document.getElementById('header-status-group');
  if (statusGroup) {
    statusGroup.hidden = !connected;
  }

  const headerFwBtn = document.getElementById('btn-header-firmware');
  if (headerFwBtn) {
    headerFwBtn.hidden = showMainNav || !state.webSerialSupported;
  }

  const usbEl = document.getElementById('status-usb');
  if (usbEl && connected) {
    usbEl.textContent = 'CoreS3 connecté';
    usbEl.dataset.tone = 'good';
  }

  const wifiEl = document.getElementById('status-wifi');
  if (wifiEl && connected) {
    const wifiOk =
      route?.setupProgress !== null && route?.setupProgress !== undefined
        ? Boolean(route.setupProgress.wifiConnected)
        : Boolean(state.deviceStatus?.wifiConnected ?? state.setupStatus?.wifiConnected);
    wifiEl.textContent = wifiOk ? 'Wi-Fi connecté' : 'Wi-Fi hors ligne';
    wifiEl.dataset.tone = wifiOk ? 'good' : 'warn';
  }
}

function renderLiveBar(route) {
  const barEl = document.getElementById('vk-live-bar');
  if (!barEl) return;

  const ds = state.deviceStatus;
  const activeConversation =
    state.connectionState === 'connected' &&
    !state.flashingActive &&
    (state.voicePreviewPhase !== 'idle' ||
      ds?.state === 'LISTENING' ||
      ds?.state === 'PROCESSING' ||
      ds?.state === 'SPEAKING' ||
      Boolean(ds?.audioPlaying));

  if (route?.view !== APP_VIEWS.DEVICE || !activeConversation) {
    barEl.hidden = true;
    barEl.replaceChildren();
    return;
  }

  const spec = getContextualButtonSpec({
    connected: true,
    deviceStatus: ds,
    voicePreviewPhase: state.voicePreviewPhase || 'idle',
  });
  const label = getFriendlyVoiceStateLabel(ds, state.voicePreviewPhase);

  barEl.hidden = false;
  barEl.replaceChildren();

  const text = document.createElement('span');
  text.className = 'vk-live-bar-text';
  text.textContent = `Conversation en cours · ${label}`;

  const btn = document.createElement('button');
  btn.type = 'button';
  btn.id = 'live-bar-voice-btn';
  btn.className = 'vk-voice-btn vk-btn-sm';
  btn.dataset.tone = spec.tone;
  btn.disabled = !spec.enabled;
  btn.textContent = spec.label;
  btn.addEventListener('click', () => handleTriggerVoiceButton());

  barEl.append(text, btn);
}

function renderAll() {
  const route = resolveAppView(state);
  renderHeader(route);
  renderLiveBar(route);

  const homeEl = document.getElementById('view-home');
  const setupEl = document.getElementById('view-setup');
  const applicationsEl = document.getElementById('view-applications');
  const studioEl = document.getElementById('view-studio');
  const deviceEl = document.getElementById('view-device');

  if (homeEl) homeEl.hidden = route.view !== APP_VIEWS.HOME;
  if (setupEl) setupEl.hidden = route.view !== APP_VIEWS.CONFIG;
  if (applicationsEl) applicationsEl.hidden = route.view !== APP_VIEWS.APPLICATIONS;
  if (studioEl) studioEl.hidden = route.view !== APP_VIEWS.STUDIO;
  if (deviceEl) deviceEl.hidden = route.view !== APP_VIEWS.DEVICE;

  if (route.view === APP_VIEWS.HOME && homeView) {
    homeView.render(state, route);
  } else if (route.view === APP_VIEWS.CONFIG && setupView) {
    setupView.render(state, route);
  } else if (route.view === APP_VIEWS.APPLICATIONS && applicationsView) {
    applicationsView.render(state);
  } else if (route.view === APP_VIEWS.STUDIO && studioView) {
    studioView.render(state, route);
  } else if (route.view === APP_VIEWS.DEVICE && deviceView) {
    deviceView.render(state, route);
  }
}

function renderLiveOnly() {
  const route = resolveAppView(state);
  renderHeader(route);
  renderLiveBar(route);
  if (route.view === APP_VIEWS.STUDIO && studioView) {
    studioView.renderLiveState(state, route);
  } else if (route.view === APP_VIEWS.DEVICE && deviceView) {
    deviceView.refreshDiagnosticsIfOpen(state);
  }
}

function isEnglishUi() {
  return document.documentElement.lang === 'en';
}

function getCurrentAiProvider() {
  return normalizeProvider(state.draftConfig?.provider || state.deviceStatus?.provider) || null;
}

function syncAiNotificationUi({ isDuplicate = false } = {}) {
  const en = isEnglishUi();
  state.aiIncident = aiIncidentManager.getActiveIncident(en);
  aiNotificationBanner?.sync(state.aiIncident, { english: en });
  if (isDuplicate) {
    deviceView?.refreshDiagnosticsIfOpen(state);
  } else if (resolveAppView(state).view === APP_VIEWS.DEVICE) {
    deviceView?.refreshAiIncident(state);
  }
}

function executeControlledAiRetry({ manual = false } = {}) {
  if (state.connectionState !== 'connected') return;
  // Un navigateur reconnecté ne doit jamais relancer une session au repos (veille) automatiquement
  if (!manual && (state.deviceStatus?.standby || String(state.deviceStatus?.sessionState || '').toUpperCase() === 'STANDBY')) {
    return;
  }
  if (!manual && state.capabilities?.supportsFirmwareAiRecovery) {
    return;
  }
  if (state.capabilities?.supportsAiRetryControl) {
    serial.sendCommand('retry_ai_session', { manual }, { timeoutMs: 4000 }).catch(() => {});
  } else {
    serial.getStatus().catch(() => {});
  }
}

function handleRetryAiService() {
  aiIncidentManager.triggerManualRetry(() => {
    executeControlledAiRetry({ manual: true });
  });
}

const aiIncidentManager = createAiIncidentManager({
  isFirmwareRetryOwner: () => Boolean(state.capabilities?.supportsFirmwareAiRecovery),
  onAutoRetry: () => {
    executeControlledAiRetry({ manual: false });
  },
  onSuspendProvider: ({ provider }) => {
    if (state.connectionState === 'connected' && state.capabilities?.supportsAiRetryControl) {
      serial.sendCommand('suspend_ai_session', { provider }, { timeoutMs: 3000 }).catch(() => {});
    }
  },
  onStateChange: (_snapshot, meta) => {
    const isDuplicate = meta?.reason === 'duplicate_error' || meta?.reason === 'idle_standby';
    syncAiNotificationUi({ isDuplicate });
    if (meta?.reason?.startsWith('recovered:') || meta?.reason === 'provider_switched') {
      renderLiveOnly();
    }
  },
});

state.getAiIncidentHistory = () => aiIncidentManager.getHistory();

const portCoordinator = createSerialPortCoordinator({
  onOwnerChange: (owner) => {
    state.flashingActive = owner === 'flashing';
    if (autoConnect) {
      autoConnect.handleFlasherStateChange(owner === 'flashing');
    }
    renderAll();
  },
});

const serial = createSerialClient({
  onConnectionChange: ({ connectionState, statusMessage, deviceInfo, reason, port }) => {
    state.connectionState = connectionState;
    state.deviceInfo = deviceInfo;
    if (connectionState === 'connected') {
      state.connectionError = null;
      state.deviceLoadState = 'loading';
      state.deviceLoadError = '';
      state.connectedView = APP_VIEWS.STUDIO;
      if (portCoordinator.canUseStudio()) {
        portCoordinator.markStudioConnected();
      }
    } else if (connectionState === 'disconnected') {
      portCoordinator.markStudioDisconnected();
      const mappedReason = autoConnect
        ? autoConnect.handleSerialDisconnected({ reason, port })
        : reason;
      const hadUnsaved =
        state.syncState?.autoSavePhase === 'modifying' || state.syncState?.autoSavePhase === 'saving';
      state.deviceLoadState = 'idle';
      state.deviceLoadError = '';
      state.connectedView = APP_VIEWS.STUDIO;
      state.deviceStatus = null;
      state.setupStatus = null;
      state.capabilities = null;
      state.appliedConfig = null;
      state.savedConfig = null;
      state.setupJustCompleted = false;
      state.syncUncertain = false;
      state.conflictSuspended = false;
      state.promptRequiresReboot = false;
      state.wifiScanning = false;
      state.wifiTesting = false;
      state.providerTesting = null;
      voiceActionInFlight = false;
      if (pendingWifiScanResolve) {
        pendingWifiScanResolve({ ok: false, message: 'CoreS3 déconnecté.' });
        pendingWifiScanResolve = null;
      }
      if (pendingWifiTestResolve) {
        pendingWifiTestResolve({ ok: false, message: 'CoreS3 déconnecté.' });
        pendingWifiTestResolve = null;
      }
      if (pendingProviderTestResolve) {
        pendingProviderTestResolve({ ok: false, message: 'CoreS3 déconnecté.' });
        pendingProviderTestResolve = null;
      }
      configSync.resetOnDisconnect();
      displayThemeController.resetOnDisconnect();
      aiIncidentManager.resetOnDisconnect();
      locale = readLocale();
      voicePreview.cancel('CoreS3 déconnecté.');
      ttsDemoController.cleanup({ reason: 'disconnect' });
      if (setupView) setupView.resetTransientForms();
      if (deviceView) deviceView.resetOnDisconnect();
      if (hadUnsaved) {
        showToast(
          'warning',
          'Votre CoreS3 a été déconnecté avant la fin de l’enregistrement. Vos modifications sont conservées pour la reconnexion.',
          7000
        );
      } else if (mappedReason === DISCONNECT_REASONS.UNPLUGGED) {
        showToast('info', 'Votre CoreS3 a été déconnecté.', 4000);
      }
    }
    state.diagnosticsManager.addLog(
      connectionState === 'connected' ? 'info' : 'warn',
      'USB',
      statusMessage
    );
    renderAll();
  },
  onCommandMetric: (metric) => {
    state.diagnosticsManager.recordCommandMetric(metric);
  },
  onLateResponse: (info) => {
    state.diagnosticsManager.addLog('info', 'Sync', `Réponse tardive reçue pour ${info.cmd} (${info.durationMs} ms).`);
    configSync.notifyLateResponse(info);
  },
  onCallbackError: ({ category, context, name, message, stack }) => {
    const detail = sanitizeLogText(`${category} (${context}): ${name}: ${message}`);
    const stackLine = stack ? sanitizeLogText(stack.split('\n').slice(0, 4).join(' | ')) : '';
    state.diagnosticsManager.addLog('error', 'Interne', stackLine ? `${detail} — ${stackLine}` : detail);
  },
  onEvent: (ev, data) => {
    switch (ev) {
      case 'status_changed': {
        const normalizedProv = normalizeProvider(data.provider);
        state.deviceStatus = {
          ...(state.deviceStatus || {}),
          ...data,
          ...(normalizedProv ? { provider: normalizedProv } : {}),
        };
        if (state.setupStatus && typeof data.wifiConnected === 'boolean') {
          state.setupStatus = { ...state.setupStatus, wifiConnected: data.wifiConnected };
        }
        aiIncidentManager.handleStatusChanged(state.deviceStatus, { activeProvider: getCurrentAiProvider() });
        renderLiveOnly();
        if (ttsDemoController.handleEvent('status_changed', data)) {
          break;
        }
        if (
          state.configuringAppId === TTS_EXAMPLE_APP_ID &&
          resolveAppView(state).view === APP_VIEWS.APPLICATIONS &&
          applicationsView
        ) {
          applicationsView.render(state);
        }
        break;
      }
      case 'wifi_changed': {
        const wifiConnected = Boolean(data.connected);
        state.deviceStatus = {
          ...(state.deviceStatus || {}),
          wifiConnected,
          rssiDbm: data.rssiDbm || 0,
        };
        if (state.setupStatus) {
          state.setupStatus = { ...state.setupStatus, wifiConnected };
        }
        state.diagnosticsManager.addLog(
          wifiConnected ? 'info' : 'warn',
          'Wi-Fi',
          wifiConnected ? `Wi-Fi connecté (${data.rssiDbm} dBm)` : 'Wi-Fi déconnecté'
        );
        ttsDemoController.handleEvent('wifi_changed', data);
        renderAll();
        break;
      }
      case 'session_changed': {
        const prevView = resolveAppView(state).view;
        const normalizedProv = normalizeProvider(data.provider);
        const isStandby = Boolean(data.standby) || String(data.sessionState || '').toUpperCase() === 'STANDBY';
        state.deviceStatus = {
          ...(state.deviceStatus || {}),
          provider: normalizedProv || state.deviceStatus?.provider,
          model: data.model || state.deviceStatus?.model,
          sessionState: data.sessionState || state.deviceStatus?.sessionState,
          standby: isStandby,
          aiConnected: isStandby ? false : data.ready === true ? true : state.deviceStatus?.aiConnected,
        };
        if (isStandby) {
          const stbyRes = aiIncidentManager.recordStandby({
            provider: normalizedProv || getCurrentAiProvider() || 'gemini',
            model: data.model || state.deviceStatus?.model || '',
            deviceId: state.deviceInfo?.deviceId || 'local',
            sessionEpoch: data.sessionEpoch ?? null,
            detail: 'Session en veille après inactivité (WS 1008)',
          });
          if (!stbyRes.isDuplicate) {
            state.diagnosticsManager.addLog('info', 'Session', 'Session Gemini en veille après inactivité (1008).');
          }
        } else {
          aiIncidentManager.handleSessionChanged(
            { ...data, provider: normalizedProv || data.provider },
            { activeProvider: getCurrentAiProvider() }
          );
        }
        ttsDemoController.handleEvent('session_changed', data);
        const nextView = resolveAppView(state).view;
        if (nextView !== prevView) {
          renderAll();
        } else {
          renderLiveOnly();
        }
        break;
      }
      case 'config_applied': {
        const normalizedProv = normalizeProvider(data.provider);
        if (state.appliedConfig) {
          if (normalizedProv) state.appliedConfig.provider = normalizedProv;
          if (data.voice) state.appliedConfig.voice = data.voice;
          if (data.language) state.appliedConfig.language = data.language;
        }
        state.syncUncertain = false;
        ttsDemoController.handleEvent('config_applied', data);
        renderLiveOnly();
        break;
      }
      case 'config_saved':
        state.diagnosticsManager.addLog('info', 'Config', `Configuration enregistrée (${data.bytes} o).`);
        renderLiveOnly();
        break;
      case 'audio_started':
        if (state.deviceStatus) {
          state.deviceStatus = { ...state.deviceStatus, audioPlaying: true };
        }
        aiIncidentManager.handleConfirmedAiSuccess({
          provider: getCurrentAiProvider(),
          source: 'audio_started',
        });
        renderLiveOnly();
        ttsDemoController.handleEvent('audio_started', data);
        break;
      case 'audio_finished':
        if (state.deviceStatus) {
          state.deviceStatus = { ...state.deviceStatus, audioPlaying: false };
        }
        renderLiveOnly();
        ttsDemoController.handleEvent('audio_finished', data);
        break;
      case 'capture_started':
      case 'capture_finished':
        renderLiveOnly();
        break;
      case 'diagnostics':
        state.diagnosticsManager.setMetrics(data);
        if (deviceView) deviceView.refreshDiagnosticsIfOpen(state);
        break;
      case 'error': {
        const ds = state.deviceStatus;
        const inferredActiveRequest = Boolean(
          ds?.micActive ||
            ds?.audioPlaying ||
            ds?.state === 'LISTENING' ||
            ds?.state === 'PROCESSING' ||
            ds?.state === 'SPEAKING' ||
            ds?.wakePending ||
            state.voicePreviewPhase === 'preparing' ||
            state.voicePreviewPhase === 'speaking'
        );
        const aiResult = aiIncidentManager.recordError(data, {
          eventType: 'error',
          activeProvider: getCurrentAiProvider(),
          model: state.deviceStatus?.model || '',
          deviceId: state.deviceInfo?.deviceId || 'local',
          english: isEnglishUi(),
          requestInterrupted:
            typeof data.requestInterrupted === 'boolean' ? data.requestInterrupted : inferredActiveRequest,
          sessionEpoch: data.sessionEpoch ?? state.deviceStatus?.sessionEpoch ?? null,
        });
        ttsDemoController.handleEvent('error', data);
        if (aiResult.handledAsAi) {
          if (aiResult.isStandby) {
            if (state.deviceStatus) {
              state.deviceStatus = {
                ...state.deviceStatus,
                sessionState: 'STANDBY',
                standby: true,
                aiConnected: false,
              };
            }
            if (!aiResult.isDuplicate) {
              state.diagnosticsManager.addLog('info', 'Session', 'Session Gemini en veille après inactivité (1008).');
              renderLiveOnly();
            }
          } else if (!aiResult.isDuplicate && !aiResult.ignoredStale) {
            state.diagnosticsManager.addLog('error', data.code || 'IA', data.message || 'Erreur IA.');
            renderLiveOnly();
          }
        } else {
          state.diagnosticsManager.addLog('error', data.code || 'CoreS3', data.message || 'Erreur inconnue.');
          if (data.message && state.connectionState === 'connected' && state.deviceLoadState === 'ready') {
            showToast('error', sanitizeLogText(data.message), 5500);
          }
          renderLiveOnly();
        }
        break;
      }
      case 'setup_changed': {
        const prevAuth = Boolean(state.setupStatus?.usbSetupAuthorized);
        state.setupStatus = { ...(state.setupStatus || {}), ...data };
        if (!prevAuth && state.setupStatus.usbSetupAuthorized) {
          if (setupView) setupView.handleUsbAuthorizedResume();
          if (deviceView) deviceView.handleUsbAuthorizedResume();
        }
        renderAll();
        break;
      }
      case 'wifi_scan_result':
        state.wifiScanning = false;
        if (data.ok && Array.isArray(data.networks)) {
          state.wifiScanResults = data.networks;
        }
        if (pendingWifiScanResolve) {
          const r = pendingWifiScanResolve;
          pendingWifiScanResolve = null;
          r(data);
        }
        renderAll();
        break;
      case 'wifi_test_result':
        state.wifiTesting = false;
        if (pendingWifiTestResolve) {
          const r = pendingWifiTestResolve;
          pendingWifiTestResolve = null;
          r(data);
        }
        renderAll();
        break;
      case 'provider_test_result':
        state.providerTesting = null;
        if (pendingProviderTestResolve) {
          const r = pendingProviderTestResolve;
          pendingProviderTestResolve = null;
          r(data);
        }
        renderAll();
        break;
      case 'application_loaded':
      case 'application_started':
      case 'application_changed':
        if (data?.id) {
          state.activeApplication = {
            id: data.id,
            type: data.type || (data.id === INTERACTIVE_QUIZ_APP_ID ? 'quiz' : 'assistant'),
            preview: Boolean(data.preview),
            persistedId: data.persistedId || state.activeApplication?.persistedId || PERSONAL_ASSISTANT_APP_ID,
            state: data.state || 'RUNNING',
          };
          if (data.id !== INTERACTIVE_QUIZ_APP_ID) {
            state.quizLiveStatus = null;
          }
          renderAll();
        }
        break;
      case 'application_stopped':
        state.quizLiveStatus = null;
        renderAll();
        break;
      case 'application_error': {
        state.diagnosticsManager.addLog('error', data.code || 'AppEngine', data.message || 'Erreur applicative.');
        // Éviter tout double affichage si l'erreur correspond déjà à un incident IA actif
        const activeInc = aiIncidentManager.getActiveIncident(isEnglishUi());
        const isDupAi = Boolean(activeInc && data.message && activeInc.sanitizedDetail && sanitizeLogText(data.message) === activeInc.sanitizedDetail);
        if (!isDupAi && data.message && state.connectionState === 'connected') {
          showToast('error', sanitizeLogText(data.message), 5000);
        }
        break;
      }
      case 'quiz_progress':
        state.quizLiveStatus = {
          questionIndex: data.questionIndex ?? 0,
          totalQuestions: data.totalQuestions ?? state.quizSettings.questionCount,
          score: data.score ?? 0,
          completed: false,
        };
        if (resolveAppView(state).view === APP_VIEWS.APPLICATIONS && applicationsView) {
          applicationsView.render(state);
        }
        break;
      case 'quiz_answer':
        state.quizLiveStatus = {
          questionIndex: data.questionIndex ?? 0,
          totalQuestions: data.totalQuestions ?? state.quizSettings.questionCount,
          score: data.score ?? 0,
          lastCorrect: Boolean(data.correct),
          completed: false,
        };
        if (resolveAppView(state).view === APP_VIEWS.APPLICATIONS && applicationsView) {
          applicationsView.render(state);
        }
        break;
      case 'quiz_completed':
        state.quizLiveStatus = {
          questionIndex: (data.totalQuestions ?? 1) - 1,
          totalQuestions: data.totalQuestions ?? state.quizSettings.questionCount,
          score: data.score ?? 0,
          percent: data.percent ?? 0,
          completed: true,
        };
        if (resolveAppView(state).view === APP_VIEWS.APPLICATIONS && applicationsView) {
          applicationsView.render(state);
        }
        break;
      case 'stt_level':
        state.sttDemo.levelPercent = Number(data.levelPercent ?? 0);
        {
          const fillEl = document.getElementById('stt-level-fill');
          if (fillEl) {
            fillEl.style.width = `${Math.max(0, Math.min(100, state.sttDemo.levelPercent))}%`;
          }
        }
        break;
      case 'stt_transcription':
        if (data.mode === 'voice_command') {
          state.voiceCommandsDemo.phase = 'processing';
        } else {
          state.sttDemo.interimText = String(data.text || '');
          state.sttDemo.phase = 'transcribing';
        }
        if (resolveAppView(state).view === APP_VIEWS.APPLICATIONS && applicationsView) {
          applicationsView.render(state);
        }
        break;
      case 'stt_result':
        if (data.mode === 'voice_command') {
          state.sttDemo.levelPercent = 0;
          if (!data.accepted) {
            state.voiceCommandsDemo.phase = 'idle';
            const en = document.documentElement.lang === 'en';
            if (data.reason === 'SILENCE') {
              state.voiceCommandsDemo.error = tExample('cmd.silence', en);
            } else if (data.reason === 'CANCELLED') {
              state.voiceCommandsDemo.error = '';
            } else {
              state.voiceCommandsDemo.error = data.message || tExample('cmd.unknown', en);
            }
          }
        } else {
          state.sttDemo.levelPercent = 0;
          state.sttDemo.interimText = '';
          if (data.accepted) {
            state.sttDemo.phase = 'done';
            state.sttDemo.transcript = String(data.transcript || '');
            state.sttDemo.error = '';
          } else if (data.reason === 'SILENCE') {
            state.sttDemo.phase = 'silence';
            state.sttDemo.error = '';
          } else if (data.reason === 'CANCELLED') {
            state.sttDemo.phase = 'cancelled';
            state.sttDemo.error = '';
          } else {
            state.sttDemo.phase = 'idle';
            state.sttDemo.error = String(data.message || data.reason || 'STT error');
          }
        }
        if (resolveAppView(state).view === APP_VIEWS.APPLICATIONS && applicationsView) {
          applicationsView.render(state);
        }
        break;
      case 'voice_command_result':
        state.voiceCommandsDemo.phase = 'idle';
        state.voiceCommandsDemo.error = '';
        state.voiceCommandsDemo.lastResult = {
          transcript: String(data.transcript || ''),
          recognized: Boolean(data.recognized),
          command: String(data.command || ''),
          param: String(data.param || ''),
          executed: Boolean(data.executed),
          result: String(data.result || ''),
          error: String(data.error || ''),
        };
        if (resolveAppView(state).view === APP_VIEWS.APPLICATIONS && applicationsView) {
          applicationsView.render(state);
        }
        break;
    }
    configSync.notifyDeviceEvent(ev, data);
    voicePreview.notifyEvent(ev, data);
  },
  onFirmwareLog: (line) => {
    if (line.includes('ERREUR') || line.includes('ERROR') || line.includes('ECHEC')) {
      state.diagnosticsManager.addLog('error', 'FW', line);
    } else if (line.includes('WARN') || line.includes('Refuse')) {
      state.diagnosticsManager.addLog('warn', 'FW', line);
    } else if (/^\[(CONFIG|VOICE|KEYS|SESSION|TTS)\]/.test(line)) {
      state.diagnosticsManager.addLog('info', 'FW', line);
    }
  },
});

const displayThemeController = createDisplayThemeController({
  sendCommand: (cmd, data, opts) => serial.sendCommand(cmd, data, opts),
  onStateChange: (snapshot) => {
    state.displayTheme = snapshot;
    renderLiveOnly();
  },
});

const configSync = createConfigSyncController({
  serial,
  getState: () => state,
  autoSaveEnabled: true,
  autoSaveDelayMs: 2000,
  onSyncStateChange: (nextSyncState) => {
    state.syncState = nextSyncState;
    state.syncUncertain = nextSyncState.phase === 'error';
    renderLiveOnly();
  },
  onAppliedConfig: (activeCfg) => {
    state.appliedConfig = activeCfg;
    state.syncUncertain = false;
    renderLiveOnly();
  },
  onSavedConfig: (savedCfg) => {
    state.savedConfig = cloneConfig(savedCfg);
    state.appliedConfig = cloneConfig(savedCfg);
    state.lastSyncedConfig = cloneConfig(savedCfg);
    state.userModifiedFields.clear();
    state.syncUncertain = false;
    if (autoConnect && state.deviceInfo) {
      autoConnect.recordDeviceMetadata({
        deviceInfo: state.deviceInfo,
        activeConfig: savedCfg,
      });
    }
    renderLiveOnly();
  },
  onDeviceStatus: (ds) => {
    const normalizedProv = normalizeProvider(ds?.provider);
    state.deviceStatus = {
      ...(state.deviceStatus || {}),
      ...ds,
      ...(normalizedProv ? { provider: normalizedProv } : {}),
    };
  },
  onPromptRequiresReboot: (flag) => {
    state.promptRequiresReboot = Boolean(flag);
  },
  onNotice: (type, msg, durationMs) => {
    if (type === 'error' || type === 'warning') {
      showToast(type, msg, durationMs);
    }
  },
  onLog: (level, source, msg) => state.diagnosticsManager.addLog(level, source, msg),
});

const voicePreview = createVoicePreviewController({
  serial,
  getState: () => state,
  onAppliedConfig: (activeCfg) => {
    state.appliedConfig = activeCfg;
    state.syncUncertain = false;
    renderLiveOnly();
  },
  onPhaseChange: (nextPhase) => {
    state.voicePreviewPhase = nextPhase;
    renderLiveOnly();
  },
  onAlert: (type, message, durationMs) => {
    if (type === 'error' || type === 'warning') {
      showToast(type, message, type === 'error' ? 6000 : durationMs);
    }
  },
});

async function checkFirmwareUpdateInBackground() {
  try {
    const res = await releaseChecker.checkAvailableFirmware();
    const installedVer = state.deviceInfo?.version;
    const availVer = res?.entry?.manifest?.firmwareVersion;
    if (installedVer && availVer) {
      state.firmwareUpdateAvailable = compareVersions(installedVer, availVer) === -1;
      renderHeader(resolveAppView(state));
    }
  } catch {
    // Discret
  }
}

async function syncFromDevice({ isInitialLoad = false } = {}) {
  if (isInitialLoad || state.deviceLoadState !== 'ready') {
    state.deviceLoadState = 'loading';
    state.deviceLoadError = '';
    renderAll();
  }

  let capsResp;
  let statusResp;
  let cfgResp;
  let voicesResp;
  let diagResp;

  try {
    [capsResp, statusResp, cfgResp, voicesResp, diagResp] = await Promise.all([
      serial.getCapabilities(),
      serial.getStatus(),
      serial.getConfig(),
      serial.getVoices().catch(() => null),
      serial.getDiagnostics().catch(() => null),
    ]);
  } catch (err) {
    if (state.connectionState !== 'connected') return;
    state.deviceLoadState = 'error';
    state.deviceLoadError = err?.message || 'Impossible de lire les informations de votre CoreS3.';
    state.diagnosticsManager.addLog('error', 'Sync', state.deviceLoadError);
    renderAll();
    return;
  }

  if (state.connectionState !== 'connected') return;

  if (!capsResp?.ok || !statusResp?.ok || !cfgResp?.ok || !cfgResp.data?.active) {
    state.deviceLoadState = 'error';
    state.deviceLoadError =
      cfgResp?.message ||
      statusResp?.message ||
      capsResp?.message ||
      'Réponse incomplète lors de la lecture de votre CoreS3.';
    state.syncUncertain = true;
    state.diagnosticsManager.addLog('error', 'Sync', state.deviceLoadError);
    renderAll();
    return;
  }

  state.capabilities = capsResp.data;
  const normalizedProv = normalizeProvider(statusResp.data?.provider);
  state.deviceStatus = {
    ...statusResp.data,
    ...(normalizedProv ? { provider: normalizedProv } : {}),
  };

  if (voicesResp?.ok && voicesResp.data?.voices) {
    state.voiceCatalog = voicesResp.data.voices;
  }
  if (diagResp?.ok) {
    state.diagnosticsManager.setMetrics(diagResp.data);
  }

  if (state.capabilities?.supportsProvisioning) {
    try {
      const setupResp = await serial.getSetupStatus();
      if (state.connectionState !== 'connected') return;
      if (!setupResp?.ok || !setupResp.data) {
        state.deviceLoadState = 'error';
        state.deviceLoadError =
          setupResp?.message || 'Impossible de lire l’état de configuration de votre CoreS3.';
        state.diagnosticsManager.addLog('error', 'Sync', state.deviceLoadError);
        renderAll();
        return;
      }
      state.setupStatus = setupResp.data;
    } catch (err) {
      if (state.connectionState !== 'connected') return;
      state.deviceLoadState = 'error';
      state.deviceLoadError = err?.message || 'Impossible de lire l’état de configuration de votre CoreS3.';
      state.diagnosticsManager.addLog('error', 'Sync', state.deviceLoadError);
      renderAll();
      return;
    }
  } else {
    state.setupStatus = null;
  }

  await displayThemeController.syncFromDevice({
    isConnected: state.connectionState === 'connected',
    capabilities: state.capabilities,
  });
  if (state.connectionState !== 'connected') return;

  if (state.capabilities?.supportsApplications) {
    try {
      const appResp = await serial.sendCommand('get_active_application', {}, { timeoutMs: 4000 });
      if (state.connectionState !== 'connected') return;
      if (appResp?.ok && appResp.data?.id) {
        state.activeApplication = {
          id: appResp.data.id,
          type: appResp.data.type || 'assistant',
          preview: Boolean(appResp.data.preview),
          persistedId: appResp.data.persistedId || PERSONAL_ASSISTANT_APP_ID,
          state: appResp.data.state || 'RUNNING',
        };
      }
    } catch {
      // Conservation de l'état par défaut (assistant personnel)
    }
  } else {
    state.activeApplication = {
      id: PERSONAL_ASSISTANT_APP_ID,
      type: 'assistant',
      preview: false,
      persistedId: PERSONAL_ASSISTANT_APP_ID,
      state: 'RUNNING',
    };
  }

  checkFirmwareUpdateInBackground();

  const remoteActive = stripSecretsAndUnknownFields(cfgResp.data.active);
  state.appliedConfig = remoteActive;
  state.savedConfig = cfgResp.data.saved ? stripSecretsAndUnknownFields(cfgResp.data.saved) : cloneConfig(remoteActive);
  state.syncUncertain = false;

  const currentDeviceId = state.deviceInfo?.deviceId || null;
  const progress = evaluateSetupProgress({
    setupStatus: state.setupStatus,
    deviceStatus: state.deviceStatus,
    capabilities: state.capabilities,
    currentProvider: remoteActive.provider || state.deviceStatus?.provider || null,
  });
  const setupRequired = !progress.isConfigComplete;

  const decision = evaluateConnectionSyncDecision({
    draftConfig: state.draftConfig,
    initialConfig: state.initialConfig,
    lastSyncedConfig: state.lastSyncedConfig,
    lastDeviceId: state.lastDeviceId,
    currentDeviceId,
    remoteActiveConfig: remoteActive,
    userModifiedFields: state.userModifiedFields,
    setupRequired,
  });

  if (decision.action === 'prompt_conflict' && conflictDialog) {
    state.conflictSuspended = true;
    state.deviceLoadState = 'ready';
    state.deviceLoadError = '';
    renderAll();
    conflictDialog.open({
      diffs: decision.diffs,
      deviceChanged: decision.deviceChanged,
      onKeepDevice: () => {
        state.draftConfig = cloneConfig(remoteActive);
        state.lastSyncedConfig = cloneConfig(remoteActive);
        state.lastDeviceId = currentDeviceId;
        state.userModifiedFields.clear();
        state.conflictSuspended = false;
        // A deliberate 'keep device settings' takes priority over browser preferences.
        if (/^(fr|en)-/.test(remoteActive.language)) {
          locale = remoteActive.language;
          setInterface(locale);
        }
        renderAll();
      },
      onUsePc: () => {
        const { mergedConfig } = mergeLocalChangesOntoRemote({
          baseConfig: state.lastSyncedConfig || state.initialConfig,
          draftConfig: state.draftConfig,
          remoteConfig: remoteActive,
          modifiedFields: decision.effectiveModifiedFields,
          voiceCatalog: state.voiceCatalog,
        });
        alignAssistant(mergedConfig, locale);
        state.draftConfig = mergedConfig;
        state.lastDeviceId = currentDeviceId;
        state.conflictSuspended = false;
        renderAll();
        configSync.scheduleApply({ immediate: true });
      },
      onCancel: () => {
        state.conflictSuspended = true;
        renderAll();
      },
    });
    return;
  }

  // Comportement par défaut : lire et afficher directement les réglages réels du CoreS3
  state.draftConfig = cloneConfig(remoteActive);
  state.lastSyncedConfig = cloneConfig(remoteActive);
  state.lastDeviceId = currentDeviceId;
  state.userModifiedFields.clear();
  state.conflictSuspended = false;
  state.deviceLoadState = 'ready';
  state.deviceLoadError = '';
  if (!locale && /^(fr|en)-/.test(remoteActive.language)) {
    locale = remoteActive.language;
    setInterface(locale, false);
  }
  if (isInitialLoad || setupRequired || state.setupJustCompleted) syncSetupDisplay();
  if (!setupRequired && !state.setupJustCompleted) applyLanguage();
  renderAll();
}

async function handleConnect() {
  if (!portCoordinator.canUseStudio()) {
    showToast('warning', 'Le CoreS3 est en cours de préparation.', 4000);
    return;
  }
  state.connectionError = null;
  if (autoConnect) {
    await autoConnect.connectManual({ forcePicker: false });
    return;
  }
  renderAll();
  try {
    await serial.connect();
    await syncFromDevice({ isInitialLoad: true });
  } catch (err) {
    state.connectionError = {
      ...classifyConnectionError(err),
      message: err?.message || '',
    };
    renderAll();
  }
}

async function handleConnectManualPicker() {
  if (!portCoordinator.canUseStudio()) {
    showToast('warning', 'Le CoreS3 est en cours de préparation.', 4000);
    return;
  }
  state.connectionError = null;
  if (autoConnect) {
    await autoConnect.connectManual({ forcePicker: true });
  } else {
    await handleConnect();
  }
}

async function handleDisconnect() {
  configSync.cancelPending();
  if (autoConnect) {
    await autoConnect.disconnectManual();
  } else {
    await serial.disconnect();
  }
}

async function runWifiScan() {
  if (!state.capabilities?.supportsWifiScan) {
    return { ok: false, message: 'Recherche Wi-Fi non disponible.' };
  }
  state.wifiScanning = true;
  renderAll();
  try {
    const resp = await serial.scanWifi();
    if (!resp.ok) {
      state.wifiScanning = false;
      renderAll();
      return { ok: false, code: resp.error, message: resp.message };
    }
    return await new Promise((resolve) => {
      const timer = setTimeout(() => {
        if (pendingWifiScanResolve) {
          pendingWifiScanResolve = null;
          state.wifiScanning = false;
          renderAll();
          resolve({ ok: false, message: 'Délai dépassé lors de la recherche Wi-Fi.' });
        }
      }, 12000);
      pendingWifiScanResolve = (data) => {
        clearTimeout(timer);
        resolve(data);
      };
    });
  } catch (err) {
    state.wifiScanning = false;
    renderAll();
    return { ok: false, message: err.message };
  }
}

async function runConfigureWifi({ ssid, password, fromSetup = false }) {
  if (!state.capabilities?.supportsProvisioning) {
    return { ok: false, message: 'Non supporté par cette version du firmware.' };
  }
  state.wifiTesting = true;
  renderAll();
  try {
    const resp = await serial.configureWifi({ ssid, password });
    if (!resp.ok) {
      state.wifiTesting = false;
      renderAll();
      return { ok: false, code: resp.error, message: resp.message };
    }
    const result = await new Promise((resolve) => {
      const timer = setTimeout(() => {
        if (pendingWifiTestResolve) {
          pendingWifiTestResolve = null;
          state.wifiTesting = false;
          renderAll();
          resolve({ ok: false, code: 'WIFI_CONNECT_FAILED', message: 'Délai dépassé lors de la connexion Wi-Fi.' });
        }
      }, 16000);
      pendingWifiTestResolve = (data) => {
        clearTimeout(timer);
        resolve(data);
      };
    });
    if (result.ok) {
      const [st, statusResp] = await Promise.all([
        serial.getSetupStatus().catch(() => null),
        serial.getStatus().catch(() => null),
      ]);
      if (st?.ok) state.setupStatus = st.data;
      if (statusResp?.ok) state.deviceStatus = { ...(state.deviceStatus || {}), ...statusResp.data };
      if (fromSetup) {
        const progress = evaluateSetupProgress({
          setupStatus: state.setupStatus,
          deviceStatus: state.deviceStatus,
          capabilities: state.capabilities,
          currentProvider: state.draftConfig?.provider,
        });
        if (progress.isConfigComplete) {
          state.setupJustCompleted = true;
        }
      }
    }
    renderAll();
    return result;
  } catch (err) {
    state.wifiTesting = false;
    renderAll();
    return { ok: false, message: err.message };
  }
}

async function runConfigureProvider({ provider, apiKey, fromSetup = false }) {
  if (!state.capabilities?.supportsProviderTest) {
    return { ok: false, message: 'Non supporté par cette version du firmware.' };
  }
  state.providerTesting = provider;
  renderAll();
  try {
    const resp = await serial.configureProvider({ provider, apiKey });
    if (!resp.ok) {
      state.providerTesting = null;
      renderAll();
      return { ok: false, code: resp.error, message: resp.message };
    }
    const result = await new Promise((resolve) => {
      const timer = setTimeout(() => {
        if (pendingProviderTestResolve) {
          pendingProviderTestResolve = null;
          state.providerTesting = null;
          renderAll();
          resolve({ ok: false, code: 'NETWORK_ERROR', message: 'Délai dépassé lors de la vérification.' });
        }
      }, 15000);
      pendingProviderTestResolve = (data) => {
        clearTimeout(timer);
        resolve(data);
      };
    });
    if (result.ok) {
      aiIncidentManager.handleCredentialsUpdated(normalizeProvider(provider));
      const [st, capsResp, statusResp] = await Promise.all([
        serial.getSetupStatus().catch(() => null),
        serial.getCapabilities().catch(() => null),
        serial.getStatus().catch(() => null),
      ]);
      if (st?.ok) state.setupStatus = st.data;
      if (capsResp?.ok) state.capabilities = capsResp.data;
      if (statusResp?.ok) state.deviceStatus = { ...(state.deviceStatus || {}), ...statusResp.data };

      // Dans le parcours initial uniquement, aligner le fournisseur et une voix compatible
      if (fromSetup) {
        const canonical = normalizeProvider(provider) || 'gemini';
        if (state.draftConfig.provider !== canonical) {
          state.draftConfig.provider = canonical;
        }
        if (!isVoiceCompatible(canonical, state.draftConfig.voice, state.voiceCatalog)) {
          state.draftConfig.voice = getDefaultVoiceForProvider(canonical);
        }

        const progress = evaluateSetupProgress({
          setupStatus: state.setupStatus,
          deviceStatus: state.deviceStatus,
          capabilities: state.capabilities,
          currentProvider: state.draftConfig?.provider,
        });
        if (progress.isConfigComplete) {
          state.setupJustCompleted = true;
        }
      }
    }
    renderAll();
    return result;
  } catch (err) {
    state.providerTesting = null;
    renderAll();
    return { ok: false, message: err.message };
  }
}

async function completeSetupAndEnterStudio() {
  // Vérifier une configuration par défaut cohérente tout en préservant le fournisseur réellement sélectionné
  const progress = evaluateSetupProgress({
    setupStatus: state.setupStatus,
    deviceStatus: state.deviceStatus,
    capabilities: state.capabilities,
    currentProvider: state.draftConfig?.provider,
  });
  const targetProvider = progress.configuredProvider || state.draftConfig.provider || 'gemini';
  const next = cloneConfig(state.draftConfig);
  next.provider = targetProvider;
  if (!isVoiceCompatible(targetProvider, next.voice, state.voiceCatalog)) {
    next.voice = getDefaultVoiceForProvider(targetProvider);
  }
  alignAssistant(next, locale || (/^(fr|en)-/.test(next.language) ? next.language : 'fr-CH'));
  if (!Number.isInteger(next.volume) || next.volume <= 0) next.volume = 60;

  // Enregistrer et vérifier réellement la confirmation du CoreS3
  try {
    const resp = await serial.saveConfig(next);
    if (resp?.ok && resp.data?.persisted === true) {
      const saved = stripSecretsAndUnknownFields(resp.data.saved || next);
      state.draftConfig = cloneConfig(saved);
      state.appliedConfig = cloneConfig(saved);
      state.savedConfig = cloneConfig(saved);
      state.lastSyncedConfig = cloneConfig(saved);
      state.userModifiedFields.clear();
    } else {
      const errMsg = resp?.message || "L'enregistrement initial sur le CoreS3 a échoué.";
      state.diagnosticsManager.addLog('error', 'Setup', errMsg);
      showToast('error', errMsg, 6000);
      return;
    }
  } catch (err) {
    const errMsg = err?.message || "L'enregistrement initial sur le CoreS3 a échoué.";
    state.diagnosticsManager.addLog('error', 'Setup', errMsg);
    showToast('error', errMsg, 6000);
    return;
  }

  state.setupJustCompleted = false;
  await syncFromDevice();
  renderAll();
}

async function handleClearProviderKey(provider) {
  if (!state.capabilities?.supportsCredentialReset) return;
  try {
    const resp = await serial.clearProvider(provider);
    if (!resp.ok) {
      showToast('error', resp.message || 'Impossible de supprimer cette clé.', 5000);
      return;
    }
    state.setupStatus = resp.data;
    await syncFromDevice();
  } catch (err) {
    showToast('error', err.message, 5000);
  }
}

async function handleRestoreConfig() {
  configSync.cancelPending();
  try {
    const resp = await serial.restoreConfig();
    if (!resp.ok) {
      showToast('error', resp.message || 'Impossible de restaurer la configuration.', 5000);
      return;
    }
    const active = stripSecretsAndUnknownFields(resp.data.active);
    state.appliedConfig = cloneConfig(active);
    state.savedConfig = cloneConfig(active);
    state.draftConfig = cloneConfig(active);
    state.lastSyncedConfig = cloneConfig(active);
    state.userModifiedFields.clear();
    state.promptRequiresReboot = false;
    applyLanguage();
    showToast('success', 'Derniers réglages enregistrés restaurés.', 3500);
    renderAll();
  } catch (err) {
    showToast('error', err.message, 5000);
  }
}

async function handleResetAssistantOnDevice() {
  configSync.cancelPending();
  try {
    const resp = await serial.resetDefaults(true);
    if (!resp.ok) {
      showToast('error', resp.message || 'Impossible de réinitialiser les réglages.', 5000);
      return;
    }
    const active = stripSecretsAndUnknownFields(resp.data.active);
    state.draftConfig = cloneConfig(active);
    state.appliedConfig = cloneConfig(active);
    state.savedConfig = cloneConfig(active);
    state.lastSyncedConfig = cloneConfig(active);
    state.userModifiedFields.clear();
    applyLanguage();
    showToast('success', 'Réglages réinitialisés.', 3500);
    renderAll();
  } catch (err) {
    showToast('error', err.message, 5000);
  }
}

async function handleClearCredentialsOnDevice({ includeConfig = false } = {}) {
  if (!state.capabilities?.supportsCredentialReset) return;
  configSync.cancelPending();
  try {
    const resp = await serial.clearCredentials({ includeConfig });
    if (!resp.ok) {
      showToast('error', resp.message || 'Touchez Configuration USB sur votre CoreS3 puis réessayez.', 6000);
      return;
    }
    state.setupStatus = resp.data;
    state.setupJustCompleted = false;
    await syncFromDevice();
    showToast('info', 'Identifiants supprimés du CoreS3.', 4000);
  } catch (err) {
    showToast('error', err.message, 5000);
  }
}

async function handleStopImmediate() {
  voicePreview.cancel('Lecture interrompue.');
  try {
    await serial.stop();
  } catch (err) {
    showToast('error', err.message, 4000);
  }
}

async function handleTriggerVoiceButton() {
  const spec = getContextualButtonSpec({
    connected: state.connectionState === 'connected' && !state.flashingActive,
    deviceStatus: state.deviceStatus,
    voicePreviewPhase: state.voicePreviewPhase,
  });
  if (!spec.enabled || !spec.action) return;

  if (spec.action === 'stop') {
    await handleStopImmediate();
    return;
  }

  if (voiceActionInFlight) return;
  voiceActionInFlight = true;
  try {
    if (spec.action === 'start_capture') {
      const r = await serial.startCapture();
      if (!r.ok) showToast('error', r.message || 'Impossible de démarrer la conversation.', 5000);
    } else if (spec.action === 'finish_capture') {
      const r = await serial.finishCapture();
      if (!r.ok) showToast('error', r.message || 'Impossible de terminer la capture.', 5000);
    }
  } catch (err) {
    showToast('error', err.message, 5000);
  } finally {
    voiceActionInFlight = false;
  }
}

function downloadTextFile(filename, content, mime = 'application/json') {
  const blob = new Blob([content], { type: `${mime};charset=utf-8` });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

function loadProfileByIndex(idx) {
  const item = state.profilesManager.getAllProfiles()[idx];
  if (!item) return;
  const prev = cloneConfig(state.draftConfig);
  const { nextConfig } = buildDraftFromProfile(item.config, state.voiceCatalog);
  alignAssistant(nextConfig, locale);
  state.draftConfig = nextConfig;
  if (normalizeProvider(nextConfig.provider) !== normalizeProvider(prev.provider)) {
    aiIncidentManager.handleProviderSwitch(normalizeProvider(nextConfig.provider));
  }
  recordUserModification(prev, nextConfig);
  renderAll();
  if (state.connectionState === 'connected') {
    configSync.scheduleApply({ immediate: true });
  }
}

async function openFirmwareDialogLazy() {
  try {
    if (!firmwareDialogController) {
      const { createFirmwareDialogController } = await import('./firmware/firmwareDialog.js');
      firmwareDialogController = createFirmwareDialogController({
        dialogEl: document.getElementById('firmware-dialog'),
        coordinator: portCoordinator,
        serialClient: serial,
        getAppState: () => state,
        onStopVoice: () => handleStopImmediate(),
        onCancelSync: () => configSync.cancelPending(),
        onExportBackup: () => {
          const json = state.profilesManager.exportProfileJson(state.draftConfig);
          downloadTextFile(
            `voicekit-backup-${state.draftConfig.profileName.toLowerCase().replace(/[^a-z0-9]+/g, '-')}.json`,
            json
          );
        },
        onReconnectAfterFlash: async (port) => {
          if (autoConnect) {
            return autoConnect.reconnectAfterFlash(port);
          }
          const info = port ? await serial.connectWithPort(port) : await serial.connect();
          await syncFromDevice();
          return info;
        },
        onRecheckConnectedVersion: async () => {
          await syncFromDevice();
        },
      });
    }
    await firmwareDialogController.open();
  } catch (err) {
    showToast('error', `Impossible d’ouvrir l’installateur : ${err.message}`, 6000);
  }
}

const appTransfer = createApplicationTransferManager({ serialClient: serial });

async function loadQuizCatalog() {
  try {
    const resp = await fetch(runtimeConfig.quizDefinitionUrl, { cache: 'no-store' });
    if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
    const catalog = await resp.json();
    state.quizCatalog = catalog;
    state.quizSettings = normalizeQuizSettings(
      {
        ...createInitialQuizSettings(locale || state.draftConfig.language || 'fr-CH'),
        ...(catalog.defaultSettings || {}),
        language: (locale || state.draftConfig.language || 'fr-CH').startsWith('en') ? 'en-US' : 'fr-CH',
      },
      catalog
    );
    state.quizLanguageManuallySet = false;
  } catch (err) {
    state.diagnosticsManager.addLog('error', 'Apps', `Impossible de charger le catalogue Quiz : ${err.message}`);
  }
}

function openApplicationFieldEditor(item, anchor, onCommit) {
  if (!fieldEditor || !item) return;
  const resolvedCaps = resolveCapabilities(state);
  const spec = resolveFieldEditorSpec(item, {
    state,
    caps: resolvedCaps,
    onCommit,
  });
  if (!spec) return;
  fieldEditor.open(spec, anchor);
}

function handleEditQuizField(item, anchor) {
  if (!state.quizCatalog) return;
  openApplicationFieldEditor(item, anchor, (nextVal) => {
    const next = { ...state.quizSettings };
    if (item.field === 'topic') {
      next.topic = String(nextVal);
    } else if (item.field === 'questionCount') {
      next.questionCount = Number.parseInt(nextVal, 10);
    } else if (item.field === 'language') {
      next.language = String(nextVal);
      state.quizLanguageManuallySet = true;
    } else if (item.field === 'voiceEnabled') {
      next.voiceEnabled = nextVal === true || nextVal === 'true';
    } else if (item.field === 'randomOrder') {
      next.randomOrder = nextVal === true || nextVal === 'true';
    } else if (item.field === 'feedback') {
      next.feedback = nextVal === 'final' ? 'final' : 'immediate';
    }
    state.quizSettings = normalizeQuizSettings(next, state.quizCatalog);
    renderAll();
  });
}

async function handleSendQuizApplication(mode) {
  if (!state.capabilities?.supportsApplications) {
    showToast('warning', 'Le firmware v0.5.0 est requis sur votre CoreS3 pour les applications.', 5000);
    return;
  }
  if (!state.quizCatalog || state.appTransferInFlight) return;

  const definition = buildQuizApplicationDefinition(state.quizSettings, state.quizCatalog);
  state.appTransferInFlight = true;
  state.appTransferProgress = { phase: 'begin', percent: 5 };
  state.quizLiveStatus = null;
  renderAll();

  try {
    const result = await appTransfer.sendApplication(definition, {
      mode,
      hardwareCapabilities: state.capabilities?.hardwareCapabilities || null,
      onProgress: (p) => {
        state.appTransferProgress = p;
        if (applicationsView) applicationsView.render(state);
      },
    });
    state.activeApplication = {
      id: result.id || INTERACTIVE_QUIZ_APP_ID,
      type: result.type || 'quiz',
      preview: mode === 'preview',
      persistedId: result.persistedId || (mode === 'activate' ? INTERACTIVE_QUIZ_APP_ID : state.activeApplication.persistedId),
      state: result.state || (mode === 'preview' ? 'PREVIEW' : 'RUNNING'),
    };
    showToast(
      'success',
      mode === 'preview'
        ? 'Quiz lancé en mode essai sur votre CoreS3.'
        : 'Quiz activé et enregistré sur votre CoreS3.',
      4000
    );
  } catch (err) {
    showToast('error', err.message || 'Impossible de transférer le quiz vers le CoreS3.', 6000);
  } finally {
    state.appTransferInFlight = false;
    state.appTransferProgress = null;
    renderAll();
  }
}

async function handleActivatePersonalAssistant() {
  if (!state.capabilities?.supportsApplications || state.appTransferInFlight) return;
  state.appTransferInFlight = true;
  renderAll();
  try {
    const def = createPersonalAssistantDefinition();
    const result = await appTransfer.sendApplication(def, {
      mode: 'activate',
      hardwareCapabilities: state.capabilities?.hardwareCapabilities || null,
    });
    state.activeApplication = {
      id: result.id || PERSONAL_ASSISTANT_APP_ID,
      type: 'assistant',
      preview: false,
      persistedId: PERSONAL_ASSISTANT_APP_ID,
      state: 'RUNNING',
    };
    state.quizLiveStatus = null;
    showToast('success', 'Assistant personnel activé sur votre CoreS3.', 3500);
  } catch (err) {
    showToast('error', err.message || 'Impossible de revenir à l’assistant personnel.', 5000);
  } finally {
    state.appTransferInFlight = false;
    renderAll();
  }
}

async function handleStopActiveApplication() {
  if (!state.capabilities?.supportsApplications || state.appTransferInFlight) return;
  state.appTransferInFlight = true;
  renderAll();
  try {
    const res = await serial.sendCommand('stop_application', {}, { timeoutMs: 5000 });
    if (res?.ok && res.data?.id) {
      state.activeApplication = {
        id: res.data.id,
        type: res.data.type || 'assistant',
        preview: Boolean(res.data.preview),
        persistedId: res.data.persistedId || PERSONAL_ASSISTANT_APP_ID,
        state: res.data.state || 'RUNNING',
      };
    }
    state.quizLiveStatus = null;
    showToast('info', 'Essai arrêté. Retour à l’application enregistrée.', 3500);
  } catch (err) {
    showToast('error', err.message || 'Impossible d’arrêter l’essai.', 5000);
  } finally {
    state.appTransferInFlight = false;
    renderAll();
  }
}

function getCodeViewerParamsForApp(appId) {
  if (appId === TTS_EXAMPLE_APP_ID) {
    return {
      text: state.ttsDemo.text,
      provider: state.ttsDemo.provider,
      voice: state.ttsDemo.voice,
      language: state.ttsDemo.language,
      volume: state.ttsDemo.volume,
    };
  }
  if (appId === STT_EXAMPLE_APP_ID) {
    return {
      provider: state.sttDemo.provider,
      language: state.sttDemo.language,
      maxDurationSec: state.sttDemo.maxDurationSec,
    };
  }
  if (appId === VOICE_COMMANDS_APP_ID) {
    return {
      provider: state.draftConfig.provider,
      language: state.draftConfig.language,
      volume: state.draftConfig.volume,
    };
  }
  if (appId === INTERACTIVE_QUIZ_APP_ID) {
    return {
      provider: state.draftConfig.provider,
      volume: state.draftConfig.volume,
      topic: state.quizSettings.topic,
      questionCount: state.quizSettings.questionCount,
      language: state.quizSettings.language,
      voiceEnabled: state.quizSettings.voiceEnabled,
      randomOrder: state.quizSettings.randomOrder,
      feedback: state.quizSettings.feedback,
    };
  }
  return {
    assistantName: state.draftConfig.assistantName,
    role: state.draftConfig.role,
    provider: state.draftConfig.provider,
    voice: state.draftConfig.voice,
    language: state.draftConfig.language,
    volume: state.draftConfig.volume,
    style: state.draftConfig.style,
    tone: state.draftConfig.tone,
    accent: state.draftConfig.accent,
    responseLength: state.draftConfig.responseLength,
    systemPrompt: state.draftConfig.systemPrompt,
  };
}

function openCodeViewerForApp(appId) {
  openCodeViewerAppId = appId;
  codeViewerDialog?.open(appId, getCodeViewerParamsForApp(appId));
}

function resolveValidDemoVoice(provider, currentVoice) {
  const resolvedCaps = resolveCapabilities(state);
  const voices = resolvedCaps.getVoicesForProvider(provider);
  if (voices.some((v) => v.id === currentVoice)) {
    return currentVoice;
  }
  const fallback = getDefaultVoiceForProvider(provider);
  if (voices.some((v) => v.id === fallback)) {
    return fallback;
  }
  return voices[0]?.id || fallback;
}

function syncDemoDefaultsFromAssistant() {
  const en = document.documentElement.lang === 'en';
  const cfg = state.draftConfig || createDefaultConfig();
  const prov = normalizeProvider(cfg.provider) || 'gemini';
  const voice = resolveValidDemoVoice(prov, cfg.voice);
  const initialVolume = Number.isFinite(cfg.volume)
    ? Math.max(10, Math.min(100, Math.round(cfg.volume)))
    : 65;
  state.ttsDemo = {
    text: tExample('tts.defaultText', en),
    provider: prov,
    voice,
    language: cfg.language || (en ? 'en-US' : 'fr-FR'),
    volume: initialVolume,
    phase: 'idle',
    error: '',
  };
  state.sttDemo = {
    language: cfg.language || (en ? 'en-US' : 'fr-FR'),
    provider: prov,
    maxDurationSec: 10,
    phase: 'idle',
    levelPercent: 0,
    interimText: '',
    transcript: '',
    error: '',
  };
  state.voiceCommandsDemo = {
    phase: 'idle',
    error: '',
    lastResult: null,
  };
}

function openExampleById(appId) {
  if (appId === TTS_EXAMPLE_APP_ID || appId === STT_EXAMPLE_APP_ID || appId === VOICE_COMMANDS_APP_ID) {
    if (!state.demoSavedAssistantSnapshot && state.appliedConfig) {
      state.demoSavedAssistantSnapshot = cloneConfig(state.appliedConfig);
    }
    if (appId === TTS_EXAMPLE_APP_ID && state.ttsDemo.phase === 'idle' && !state.ttsDemo._initialized) {
      syncDemoDefaultsFromAssistant();
      state.ttsDemo._initialized = true;
    }
    if (appId === STT_EXAMPLE_APP_ID && state.sttDemo.phase === 'idle' && !state.sttDemo._initialized) {
      const cfg = state.draftConfig || createDefaultConfig();
      state.sttDemo.provider = normalizeProvider(cfg.provider) || 'gemini';
      state.sttDemo.language = cfg.language || (document.documentElement.lang === 'en' ? 'en-US' : 'fr-FR');
      state.sttDemo._initialized = true;
    }
  }
  state.configuringAppId = appId;
  renderAll();
}

async function leaveCurrentExample() {
  const prevAppId = state.configuringAppId;
  state.configuringAppId = null;
  ttsDemoController.cleanup({ reason: 'leave_example' });
  state.sttDemo.phase = 'idle';
  state.sttDemo.levelPercent = 0;
  state.voiceCommandsDemo.phase = 'idle';

  if (state.connectionState === 'connected') {
    if (state.capabilities?.supportsInteractiveExamples) {
      serial.sendCommand('demo_exit', {}, { timeoutMs: 2500 }).catch(() => {});
    }
    // Restore previous assistant RAM settings if TTS/STT demo temporarily modified them
    if (
      state.demoSavedAssistantSnapshot &&
      (prevAppId === TTS_EXAMPLE_APP_ID || prevAppId === STT_EXAMPLE_APP_ID)
    ) {
      const snap = state.demoSavedAssistantSnapshot;
      state.demoSavedAssistantSnapshot = null;
      serial
        .applyConfig(snap)
        .then((resp) => {
          if (resp?.ok && resp.data?.active) {
            state.appliedConfig = cloneConfig(resp.data.active);
          } else if (resp?.ok) {
            state.appliedConfig = cloneConfig(snap);
          }
        })
        .catch(() => {});
    }
  }
  renderAll();
}

function buildTemporaryDemoConfigPayload({ provider, voice, language, volume }) {
  if (!state.demoSavedAssistantSnapshot && state.appliedConfig) {
    state.demoSavedAssistantSnapshot = cloneConfig(state.appliedConfig);
  }
  const base = cloneConfig(state.appliedConfig || state.draftConfig);
  const next = {
    ...base,
    provider: provider || base.provider,
    voice: voice || base.voice,
    language: language || base.language,
    volume: Number.isFinite(volume) ? volume : base.volume,
    muted: false,
  };
  if (!isVoiceCompatible(next.provider, next.voice, state.voiceCatalog)) {
    next.voice = getDefaultVoiceForProvider(next.provider);
  }
  return next;
}

async function applyTemporaryTtsConfig(
  { provider, voice, language, volume, expectsReconnect = false },
  { isCancelled = null } = {}
) {
  const next = buildTemporaryDemoConfigPayload({ provider, voice, language, volume });
  const resp = await serial.applyConfig(next, { expectsReconnect: Boolean(expectsReconnect) });
  if (typeof isCancelled === 'function' && isCancelled()) {
    return { ok: false, error: 'CANCELLED', message: '' };
  }
  if (resp?.ok && resp.data?.active) {
    state.appliedConfig = cloneConfig(resp.data.active);
  }
  return resp;
}

async function applyTemporaryDemoVoiceConfig(
  { provider, voice, language, volume },
  { isCancelled = null, wait = null } = {}
) {
  const next = buildTemporaryDemoConfigPayload({ provider, voice, language, volume });
  const resp = await serial.applyConfig(next);
  if (typeof isCancelled === 'function' && isCancelled()) {
    return;
  }
  if (!resp?.ok) {
    throw new Error(resp?.message || 'Unable to apply temporary voice settings.');
  }
  if (resp.data?.active) {
    state.appliedConfig = cloneConfig(resp.data.active);
  }
  if (resp.data?.async) {
    // Brief wait for provider/voice session to settle before STT listening
    if (typeof wait === 'function') {
      await wait(1200);
    } else {
      await new Promise((resolve) => setTimeout(resolve, 1200));
    }
  }
}

const ttsDemoController = createTtsDemoController({
  serial,
  getState: () => state,
  isOnTtsView: () =>
    state.configuringAppId === TTS_EXAMPLE_APP_ID &&
    resolveAppView(state).view === APP_VIEWS.APPLICATIONS,
  applyTemporaryConfig: applyTemporaryTtsConfig,
  onRender: () => {
    if (resolveAppView(state).view === APP_VIEWS.APPLICATIONS && applicationsView) {
      applicationsView.render(state);
    } else {
      renderAll();
    }
  },
  onSyncAudioPlaying: (playing) => {
    if (state.deviceStatus) {
      state.deviceStatus = { ...state.deviceStatus, audioPlaying: Boolean(playing) };
    }
  },
  onSyncDeviceStatus: (ds) => {
    if (!ds || typeof ds !== 'object') return;
    const normalizedProv = normalizeProvider(ds.provider);
    state.deviceStatus = {
      ...(state.deviceStatus || {}),
      ...ds,
      ...(normalizedProv ? { provider: normalizedProv } : {}),
    };
  },
  onToast: (tone, msg, dur) => showToast(tone, msg, dur),
  onLog: (level, source, msg) => state.diagnosticsManager.addLog(level, source, msg),
  translate: (key) => tExample(key, document.documentElement.lang === 'en'),
});

function handleEditTtsField(item, anchor) {
  if (ttsDemoController.hasActiveAttempt()) {
    return;
  }
  openApplicationFieldEditor(item, anchor, (nextVal) => {
    if (item.field === 'provider') {
      const prov = normalizeProvider(nextVal) || 'gemini';
      state.ttsDemo.provider = prov;
      state.ttsDemo.voice = resolveValidDemoVoice(prov, state.ttsDemo.voice);
    } else if (item.field === 'voice') {
      state.ttsDemo.voice = String(nextVal);
    } else if (item.field === 'language') {
      state.ttsDemo.language = String(nextVal);
    } else if (item.field === 'volume') {
      const parsed = Number.parseInt(nextVal, 10);
      if (Number.isFinite(parsed)) {
        state.ttsDemo.volume = Math.max(10, Math.min(100, parsed));
      }
    }
    state.ttsDemo.error = '';
    renderAll();
  });
}

async function handleTtsSpeak() {
  await ttsDemoController.speak();
}

async function handleTtsStop() {
  await ttsDemoController.stop();
}

function handleTtsReset() {
  ttsDemoController.cleanup({ reason: 'reset' });
  syncDemoDefaultsFromAssistant();
  state.ttsDemo._initialized = true;
  renderAll();
}

function handleEditSttField(item, anchor) {
  openApplicationFieldEditor(item, anchor, (nextVal) => {
    if (item.field === 'provider') {
      state.sttDemo.provider = normalizeProvider(nextVal) || 'gemini';
    } else if (item.field === 'language') {
      state.sttDemo.language = String(nextVal);
    } else if (item.field === 'maxDurationSec') {
      const parsed = Number.parseInt(nextVal, 10);
      if (Number.isFinite(parsed)) {
        state.sttDemo.maxDurationSec = Math.max(5, Math.min(30, parsed));
      }
    }
    state.sttDemo.error = '';
    renderAll();
  });
}

async function handleSttStart() {
  const en = document.documentElement.lang === 'en';
  if (state.connectionState !== 'connected') {
    state.sttDemo.error = tExample('tts.error.disconnected', en);
    renderAll();
    return;
  }
  if (!state.capabilities?.supportsSttDemo) {
    state.sttDemo.error = tExample('stt.status.firmwareRequired', en);
    renderAll();
    return;
  }
  state.sttDemo.error = '';
  state.sttDemo.interimText = '';
  state.sttDemo.levelPercent = 0;
  state.sttDemo.phase = 'listening';
  renderAll();
  try {
    if (
      state.sttDemo.provider !== state.appliedConfig?.provider ||
      state.sttDemo.language !== state.appliedConfig?.language
    ) {
      await applyTemporaryDemoVoiceConfig({
        provider: state.sttDemo.provider,
        language: state.sttDemo.language,
      });
    }
    const resp = await serial.sendCommand(
      'stt_start',
      { maxDurationMs: state.sttDemo.maxDurationSec * 1000, mode: 'stt' },
      { timeoutMs: 5000 }
    );
    if (!resp?.ok) {
      throw new Error(resp?.message || 'Unable to start STT capture.');
    }
  } catch (err) {
    state.sttDemo.phase = 'idle';
    state.sttDemo.error = err.message;
    showToast('error', err.message, 5000);
  }
  renderAll();
}

async function handleSttFinish() {
  if (state.connectionState !== 'connected') return;
  state.sttDemo.phase = 'transcribing';
  renderAll();
  try {
    const resp = await serial.sendCommand('stt_stop', {}, { timeoutMs: 5000 });
    if (!resp?.ok) {
      throw new Error(resp?.message || 'Unable to stop STT capture.');
    }
  } catch (err) {
    state.sttDemo.phase = 'idle';
    state.sttDemo.error = err.message;
  }
  renderAll();
}

async function handleSttCancel() {
  if (state.connectionState === 'connected') {
    await serial.sendCommand('stt_cancel', {}, { timeoutMs: 3000 }).catch(() => {});
  }
  state.sttDemo.phase = 'cancelled';
  state.sttDemo.levelPercent = 0;
  state.sttDemo.interimText = '';
  renderAll();
}

async function handleSttCopy() {
  const en = document.documentElement.lang === 'en';
  if (!state.sttDemo.transcript) return;
  try {
    await navigator.clipboard.writeText(state.sttDemo.transcript);
    showToast('success', tExample('stt.copied', en), 2500);
  } catch {
    showToast('warning', en ? 'Copy failed.' : 'Copie impossible.', 3000);
  }
}

function handleSttClear() {
  state.sttDemo.transcript = '';
  state.sttDemo.interimText = '';
  state.sttDemo.phase = 'idle';
  state.sttDemo.error = '';
  renderAll();
}

async function handleVoiceCommandStart() {
  const en = document.documentElement.lang === 'en';
  if (state.connectionState !== 'connected') {
    state.voiceCommandsDemo.error = tExample('tts.error.disconnected', en);
    renderAll();
    return;
  }
  if (!state.capabilities?.supportsVoiceCommandsDemo) {
    state.voiceCommandsDemo.error = tExample('cmd.status.firmwareRequired', en);
    renderAll();
    return;
  }
  state.voiceCommandsDemo.error = '';
  state.voiceCommandsDemo.phase = 'listening';
  renderAll();
  try {
    const resp = await serial.sendCommand(
      'stt_start',
      { maxDurationMs: 8000, mode: 'voice_command' },
      { timeoutMs: 5000 }
    );
    if (!resp?.ok) {
      throw new Error(resp?.message || 'Unable to start voice command capture.');
    }
  } catch (err) {
    state.voiceCommandsDemo.phase = 'idle';
    state.voiceCommandsDemo.error = err.message;
    showToast('error', err.message, 5000);
  }
  renderAll();
}

async function handleVoiceCommandFinish() {
  if (state.connectionState !== 'connected') return;
  state.voiceCommandsDemo.phase = 'processing';
  renderAll();
  try {
    await serial.sendCommand('stt_stop', {}, { timeoutMs: 5000 });
  } catch (err) {
    state.voiceCommandsDemo.phase = 'idle';
    state.voiceCommandsDemo.error = err.message;
  }
  renderAll();
}

async function handleVoiceCommandCancel() {
  if (state.connectionState === 'connected') {
    await serial.sendCommand('stt_cancel', {}, { timeoutMs: 3000 }).catch(() => {});
  }
  state.voiceCommandsDemo.phase = 'idle';
  state.voiceCommandsDemo.error = '';
  renderAll();
}

function bindGlobalEvents() {
  document.getElementById('nav-applications')?.addEventListener('click', () => {
    if (state.connectedView !== APP_VIEWS.APPLICATIONS) {
      state.connectedView = APP_VIEWS.APPLICATIONS;
      renderAll();
    }
  });

  document.getElementById('nav-assistant')?.addEventListener('click', () => {
    if (state.configuringAppId) {
      leaveCurrentExample();
    }
    if (state.connectedView !== APP_VIEWS.STUDIO) {
      state.connectedView = APP_VIEWS.STUDIO;
      renderAll();
    }
  });

  document.getElementById('nav-device')?.addEventListener('click', () => {
    if (state.configuringAppId) {
      leaveCurrentExample();
    }
    if (state.connectedView !== APP_VIEWS.DEVICE) {
      state.connectedView = APP_VIEWS.DEVICE;
      renderAll();
    }
  });

  document.getElementById('btn-header-firmware')?.addEventListener('click', () => {
    openFirmwareDialogLazy();
  });

  document.getElementById('btn-footer-privacy')?.addEventListener('click', () => {
    infoDialog?.openPrivacy();
  });

  document.getElementById('btn-footer-usb-help')?.addEventListener('click', () => {
    infoDialog?.openUsbHelp();
  });

  document.getElementById('hidden-import-input')?.addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const text = await file.text();
      const imported = state.profilesManager.importProfileJson(text);
      state.profilesManager.addCustomProfile(imported);
      const prev = cloneConfig(state.draftConfig);
      state.draftConfig = cloneConfig(imported);
      alignAssistant(state.draftConfig, locale);
      recordUserModification(prev, state.draftConfig);
      showToast('success', `Profil « ${imported.profileName} » importé.`, 3500);
      renderAll();
      if (state.connectionState === 'connected') {
        configSync.scheduleApply({ immediate: true });
      }
    } catch (err) {
      showToast('error', err.message, 5000);
    }
  });
}

async function init() {
  const caps = detectBrowserCapabilities();
  state.isSecureContext = caps.isSecureContext;
  state.webSerialSupported = caps.webSerialSupported && serial.isSupported();
  state.browserCapabilityReason = caps.reason || (state.webSerialSupported ? null : 'WEB_SERIAL_UNAVAILABLE');

  const footerEditionEl = document.getElementById('vk-footer-edition');
  if (footerEditionEl) {
    const editionLabel = runtimeConfig.isWebEdition ? 'Web Edition' : 'Local Edition';
    footerEditionEl.textContent = `VoiceKit Studio v${APP_VERSION} · ${editionLabel} · CalmTechnology`;
  }

  infoDialog = createInfoDialog({
    dialogEl: document.getElementById('info-dialog'),
    isWebEdition: runtimeConfig.isWebEdition,
  });

  codeViewerDialog = createCodeViewerDialog({
    dialogEl: document.getElementById('code-viewer-dialog'),
    onToast: (tone, msg) => showToast(tone, msg, 3000),
    getQuizCatalog: () => state.quizCatalog,
  });

  fieldEditor = createFieldEditor(document.getElementById('simple-field-dialog'));
  conflictDialog = createConfigConflictDialog(document.getElementById('sync-conflict-dialog'));

  aiNotificationBanner = createAiNotificationBanner({
    container: document.getElementById('vk-ai-notification'),
    onDismiss: () => {
      aiIncidentManager.dismissActive();
    },
    onAction: (actionSpec, anchorEl) => {
      if (!actionSpec) return;
      if (actionSpec.id === 'change_provider') {
        studioView?.openProviderSelector(state, anchorEl);
      } else if (actionSpec.id === 'edit_api_key') {
        const targetProvider = normalizeProvider(actionSpec.provider) || getCurrentAiProvider() || 'gemini';
        if (state.configuringAppId) leaveCurrentExample();
        state.connectedView = APP_VIEWS.DEVICE;
        renderAll();
        deviceView?.openProviderEditor(targetProvider, anchorEl);
      } else if (actionSpec.id === 'open_ai_settings') {
        if (state.configuringAppId) leaveCurrentExample();
        state.connectedView = APP_VIEWS.DEVICE;
        renderAll();
      } else if (actionSpec.id === 'open_diagnostics') {
        if (state.configuringAppId) leaveCurrentExample();
        state.connectedView = APP_VIEWS.DEVICE;
        renderAll();
        deviceView?.openDiagnostics();
      } else if (actionSpec.id === 'retry_ai') {
        handleRetryAiService();
      }
    },
  });

  devicePickerDialog = createDevicePickerDialog({
    dialogEl: document.getElementById('device-picker-dialog'),
    onSelectPort: (port) => {
      autoConnect?.selectCandidatePort(port);
    },
    onChooseAnother: () => {
      handleConnectManualPicker();
    },
  });

  autoConnect = createAutoConnectManager({
    serialClient: serial,
    portCoordinator,
    onLoadConfiguration: async () => {
      await syncFromDevice({ isInitialLoad: true });
      if (state.deviceLoadState === 'error') {
        return {
          ok: false,
          message: state.deviceLoadError,
          error: { code: 'DEVICE_READ_ERROR', message: state.deviceLoadError },
        };
      }
      return {
        ok: state.deviceLoadState === 'ready',
        activeConfig: state.appliedConfig || state.draftConfig,
      };
    },
    onStateChange: (snapshot) => {
      state.autoConnectState = snapshot;
      if (snapshot.state === AUTO_CONNECT_STATES.PORT_BUSY || snapshot.state === AUTO_CONNECT_STATES.ERROR) {
        if (snapshot.error && snapshot.error.code !== 'DEVICE_READ_ERROR') {
          state.connectionError = {
            ...classifyConnectionError(snapshot.error),
            message: snapshot.error.message || '',
          };
        }
      } else if (
        snapshot.state === AUTO_CONNECT_STATES.CONNECTED ||
        snapshot.state === AUTO_CONNECT_STATES.SEARCHING ||
        snapshot.state === AUTO_CONNECT_STATES.CONNECTING ||
        snapshot.state === AUTO_CONNECT_STATES.IDENTIFYING ||
        snapshot.state === AUTO_CONNECT_STATES.LOADING_CONFIGURATION ||
        snapshot.state === AUTO_CONNECT_STATES.WAITING_FOR_PERMISSION ||
        snapshot.state === AUTO_CONNECT_STATES.IDLE ||
        snapshot.state === AUTO_CONNECT_STATES.MANUALLY_DISCONNECTED
      ) {
        state.connectionError = null;
      }
      renderAll();
    },
    onMultipleDevices: (candidates) => {
      devicePickerDialog?.open(candidates);
    },
    onClearMultipleDevices: () => {
      devicePickerDialog?.close();
    },
    onNotice: (tone, msg, dur) => showToast(tone, msg, dur),
    onLog: (level, source, msg) => state.diagnosticsManager.addLog(level, source, msg),
  });

  homeView = createHomeView({
    container: document.getElementById('view-home'),
    actions: {
      connect: handleConnect,
      connectManualPicker: handleConnectManualPicker,
      retryRead: () => syncFromDevice({ isInitialLoad: true }),
      openFirmwareInstaller: openFirmwareDialogLazy,
    },
  });

  setupView = createSetupView({
    container: document.getElementById('view-setup'),
    actions: {
      scanWifi: runWifiScan,
      configureWifi: (payload) => runConfigureWifi({ ...payload, fromSetup: true }),
      configureProvider: (payload) => runConfigureProvider({ ...payload, fromSetup: true }),
      completeSetupAndEnterStudio,
      refreshStatus: syncFromDevice,
      requestRender: renderAll,
    },
  });

  studioView = createStudioView({
    container: document.getElementById('view-studio'),
    fieldEditor,
    actions: {
      triggerVoiceButton: handleTriggerVoiceButton,
      stopImmediate: handleStopImmediate,
      testVoice: () => voicePreview.listen({ text: state.draftConfig.language.startsWith('en-') ? translate(state.testPhrase) : state.testPhrase }),
      retrySync: () => configSync.retry(),
      restartDevice: async () => {
        try {
          autoConnect?.notifyDeviceRebootRequested();
          await serial.restartDevice();
          state.promptRequiresReboot = false;
          showToast('info', 'Votre CoreS3 redémarre…', 4000);
        } catch (err) {
          showToast('error', err.message, 5000);
        }
      },
      refreshFromDevice: syncFromDevice,
      selectDisplayTheme: (themeChoice) => {
        displayThemeController.selectTheme(themeChoice);
      },
      openWifiEditor: () => {
        state.connectedView = APP_VIEWS.DEVICE;
        renderAll();
        deviceView?.openWifiEditor();
      },
      showNotice: (tone, msg) => showToast(tone, msg, 4500),
      replaceDraftConfig: (nextCfg) => {
        const check = validateConfig(nextCfg, state.voiceCatalog);
        if (!check.valid) {
          showToast('error', check.errors.join(' '), 5000);
          return;
        }
        const prev = cloneConfig(state.draftConfig);
        state.draftConfig = cloneConfig(nextCfg);
        if (normalizeProvider(nextCfg.provider) !== normalizeProvider(prev.provider)) {
          aiIncidentManager.handleProviderSwitch(normalizeProvider(nextCfg.provider));
        }
        recordUserModification(prev, state.draftConfig);
        renderAll();
        if (state.connectionState === 'connected') {
          configSync.scheduleApply({ immediate: true });
        }
      },
      updateDraftField: (field, value, opts = {}) => {
        const prev = cloneConfig(state.draftConfig);
        const candidate = cloneConfig(state.draftConfig);
        if (field === 'language' && /^(fr|en)-/.test(value)) {
          chooseLanguage(value.slice(0, 2), value);
          return;
        }
        candidate[field] = value;
        if (opts.alsoUnmute) candidate.muted = false;
        if (opts.muteIfZero && value === 0) candidate.muted = true;
        const check = validateConfig(candidate, state.voiceCatalog);
        if (!check.valid) {
          showToast('error', check.errors.join(' '), 5000);
          return;
        }
        state.draftConfig = candidate;
        recordUserModification(prev, candidate);
        renderAll();
        if (state.connectionState === 'connected') {
          configSync.scheduleApply({ debounceMs: field === 'volume' ? 150 : 200 });
        }
      },
    },
  });

  deviceView = createDeviceView({
    container: document.getElementById('view-device'),
    dialogEl: document.getElementById('device-action-dialog'),
    fieldEditor,
    getState: () => state,
    actions: {
      connect: handleConnect,
      disconnect: handleDisconnect,
      scanWifi: runWifiScan,
      configureWifi: runConfigureWifi,
      configureProvider: runConfigureProvider,
      clearProviderKey: handleClearProviderKey,
      retryAiService: handleRetryAiService,
      loadProfileByIndex,
      createCustomProfile: (name, description) => {
        try {
          const copy = cloneConfig(state.draftConfig);
          copy.profileName = name;
          if (description) copy.role = description;
          state.profilesManager.addCustomProfile(copy);
          state.draftConfig.profileName = copy.profileName;
          showToast('success', `Profil « ${copy.profileName} » créé.`, 3500);
          renderAll();
          return '';
        } catch (err) {
          return err.message || 'Impossible de créer le profil.';
        }
      },
      deleteCustomProfile: (customIdx) => {
        state.profilesManager.deleteCustomProfile(customIdx);
        renderAll();
      },
      importProfile: () => document.getElementById('hidden-import-input')?.click(),
      exportCurrentProfile: () => {
        const json = state.profilesManager.exportProfileJson(state.draftConfig);
        downloadTextFile(`${state.draftConfig.profileName.toLowerCase().replace(/[^a-z0-9]+/g, '-')}.json`, json);
      },
      restoreConfig: handleRestoreConfig,
      testTone: async () => {
        try {
          const r = await serial.testTone();
          if (!r.ok) showToast('error', r.message || 'Impossible de jouer le bip.', 4000);
        } catch (err) {
          showToast('error', err.message, 4000);
        }
      },
      resetMicDefaults: () => {
        const prev = cloneConfig(state.draftConfig);
        state.draftConfig.mic = { ...RECOMMENDED_MIC_CONFIG };
        recordUserModification(prev, state.draftConfig);
        if (state.connectionState === 'connected') {
          configSync.scheduleApply({ immediate: true });
        }
      },
      openFirmwareInstaller: openFirmwareDialogLazy,
      restartDevice: async () => {
        try {
          autoConnect?.notifyDeviceRebootRequested();
          await serial.restartDevice();
          showToast('info', 'Votre CoreS3 redémarre…', 4000);
        } catch (err) {
          showToast('error', err.message, 5000);
        }
      },
      refreshDiagnostics: async () => {
        try {
          const r = await serial.getDiagnostics();
          if (r.ok) state.diagnosticsManager.setMetrics(r.data);
        } catch {
          // ignore
        }
      },
      copyDiagnostics: async () => {
        const report = state.diagnosticsManager.buildExportReport({
          connectionState: state.connectionState,
          deviceInfo: state.deviceInfo,
          activeConfig: state.appliedConfig,
          aiIncidents: aiIncidentManager.getHistory(),
        });
        try {
          await navigator.clipboard.writeText(report);
          showToast('success', 'Rapport copié.', 3000);
        } catch {
          showToast('warning', 'Utilisez Exporter pour enregistrer le rapport.', 4000);
        }
      },
      exportDiagnostics: () => {
        const report = state.diagnosticsManager.buildExportReport({
          connectionState: state.connectionState,
          deviceInfo: state.deviceInfo,
          activeConfig: state.appliedConfig,
          aiIncidents: aiIncidentManager.getHistory(),
        });
        downloadTextFile(`voicekit-studio-diagnostics-${Date.now()}.json`, report);
      },
      clearLogs: () => {
        state.diagnosticsManager.clearLogs();
        aiIncidentManager.clearHistory();
      },
      resetAssistantOnDevice: handleResetAssistantOnDevice,
      clearCredentialsOnDevice: handleClearCredentialsOnDevice,
    },
  });

  applicationsView = createApplicationsView({
    container: document.getElementById('view-applications'),
    registry: applicationRegistry,
    onOpenExample: (appId) => openExampleById(appId),
    onConfigureAssistant: () => {
      leaveCurrentExample();
      state.connectedView = APP_VIEWS.STUDIO;
      renderAll();
    },
    onActivateAssistant: () => handleActivatePersonalAssistant(),
    onBackToLibrary: () => leaveCurrentExample(),
    onOpenCodeViewer: (appId) => openCodeViewerForApp(appId),
    onEditTtsField: (item, anchor) => handleEditTtsField(item, anchor),
    onTtsTextInput: (val) => {
      state.ttsDemo.text = val;
      if (state.ttsDemo.error) {
        state.ttsDemo.error = '';
      }
    },
    onTtsSpeak: () => handleTtsSpeak(),
    onTtsStop: () => handleTtsStop(),
    onTtsReset: () => handleTtsReset(),
    onEditSttField: (item, anchor) => handleEditSttField(item, anchor),
    onSttStart: () => handleSttStart(),
    onSttFinish: () => handleSttFinish(),
    onSttCancel: () => handleSttCancel(),
    onSttCopy: () => handleSttCopy(),
    onSttClear: () => handleSttClear(),
    onVoiceCommandStart: () => handleVoiceCommandStart(),
    onVoiceCommandFinish: () => handleVoiceCommandFinish(),
    onVoiceCommandCancel: () => handleVoiceCommandCancel(),
    onEditQuizField: (item, anchor) => handleEditQuizField(item, anchor),
    onPreviewQuiz: () => handleSendQuizApplication('preview'),
    onActivateQuiz: () => handleSendQuizApplication('activate'),
    onStopApplication: () => handleStopActiveApplication(),
    onOpenFirmwareUpdate: () => openFirmwareDialogLazy(),
  });

  setInterface = installLanguageSwitch(locale, chooseLanguage);
  bindGlobalEvents();
  await Promise.all([state.profilesManager.loadBuiltInProfiles(), loadQuizCatalog()]);
  renderAll();
  await autoConnect.start();
}

init();
