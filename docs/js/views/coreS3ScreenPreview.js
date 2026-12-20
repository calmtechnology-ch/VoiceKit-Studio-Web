/**
 * Rendu fidèle des 17 écrans du M5Stack CoreS3 (320×240, Sombre & Clair, FR & EN).
 * Utilisé à la fois pour :
 * - la petite prévisualisation 4:3 dans « Mon assistant → Apparence » (écran READY réel)
 * - l'outil de prévisualisation hors production des 68 combinaisons (17 états × 2 thèmes × 2 langues)
 */

const SVG_NS = 'http://www.w3.org/2000/svg';

export const CORES3_PALETTES = Object.freeze({
  dark: Object.freeze({
    bg: '#020509',
    text: '#F6F9FF',
    textSecondary: '#A6B6C9',
    separator: '#1B2631',
    ready: '#62EFC6',
    listening: '#69C7FF',
    processing: '#FFCF7E',
    speaking: '#C2AAFF',
    error: '#FF928B',
    activeBtnText: '#04121C',
    inactiveBtnBg: '#14202B',
    inactiveBtnText: '#BDCDDA',
    readyWaveMid: '#A1FFEF',
    listeningWaveMid: '#82FFF1',
    listeningWaveEnd: '#8778FF',
  }),
  light: Object.freeze({
    bg: '#F5F9FD',
    text: '#10233A',
    textSecondary: '#445971',
    separator: '#D6DFEA',
    ready: '#00765F',
    listening: '#0862C7',
    processing: '#955100',
    speaking: '#693BC5',
    error: '#AF2836',
    activeBtnText: '#FFFFFF',
    inactiveBtnBg: '#E0E9F2',
    inactiveBtnText: '#344B65',
    readyWaveMid: '#007B99',
    listeningWaveMid: '#096BAA',
    listeningWaveEnd: '#8778FF',
  }),
});

export const CORES3_SCREEN_IDS = Object.freeze([
  'READY',
  'LISTENING',
  'PROCESSING',
  'SPEAKING',
  'BOOTING',
  'WIFI_CONNECTING',
  'AI_CONNECTING',
  'OFFLINE',
  'ERROR',
  'SETUP_REQUIRED',
  'WAITING_PC',
  'AUTHORIZING',
  'RECEIVING',
  'SETUP_WIFI_CONNECTING',
  'AI_CHECKING',
  'DONE',
  'SETUP_ERROR',
]);

function createSvgIcon(name, size = 18) {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('width', String(size));
  svg.setAttribute('height', String(size));
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '2.2');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  svg.setAttribute('aria-hidden', 'true');

  const add = (tag, attrs) => {
    const node = document.createElementNS(SVG_NS, tag);
    for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
    svg.appendChild(node);
  };

  switch (name) {
    case 'mic':
      add('rect', { x: '9', y: '2', width: '6', height: '13', rx: '3' });
      add('path', { d: 'M5 10a7 7 0 0 0 14 0M12 17v5M9 22h6' });
      break;
    case 'check':
      add('path', { d: 'm4 12 5 5L20 6' });
      break;
    case 'cross':
      add('path', { d: 'm6 6 12 12M6 18 18 6' });
      break;
    case 'stop':
      add('rect', { x: '5', y: '5', width: '14', height: '14', rx: '2', fill: 'currentColor' });
      break;
    case 'speaker':
      add('path', { d: 'M3 9h4l5-5v16l-5-5H3zM16 8q4 4 0 8M19 5q7 7 0 14' });
      break;
    case 'speaker_muted':
      add('path', { d: 'M3 9h4l5-5v16l-5-5H3zM16 9l6 6M22 9l-6 6' });
      break;
    case 'wifi':
      add('path', { d: 'M2 8Q12 0 22 8M5 12q7-6 14 0M8 16q4-4 8 0' });
      add('circle', { cx: '12', cy: '20', r: '1', fill: 'currentColor' });
      break;
    case 'wifi_off':
      add('path', { d: 'm3 3 18 18M2 8l3-2m5-1q6-1 12 3M5 12l4-2m7 0 3 2M8 16q4-4 8 0' });
      add('circle', { cx: '12', cy: '20', r: '1', fill: 'currentColor' });
      break;
    case 'power':
      add('path', { d: 'M12 3v9M6 6a9 9 0 1 0 12 0' });
      break;
    case 'alert':
      add('circle', { cx: '12', cy: '12', r: '9' });
      add('path', { d: 'M12 7v6m0 4h.1' });
      break;
    case 'pc':
      add('rect', { x: '2', y: '4', width: '20', height: '14', rx: '2' });
      add('path', { d: 'M12 18v3m-5 0h10' });
      break;
    case 'lock':
      add('rect', { x: '5', y: '10', width: '14', height: '11', rx: '2' });
      add('path', { d: 'M8 10V7a4 4 0 0 1 8 0v3m-4 5v2' });
      break;
    case 'download':
      add('path', { d: 'M12 3v13m-5-5 5 5 5-5M4 17v4h16v-4' });
      break;
    case 'sparkle':
      add('path', { d: 'M12 2q1 9 10 10-9 1-10 10Q11 13 2 12 11 11 12 2Z' });
      break;
    case 'moon':
      add('path', { d: 'M21 14A9.2 9.2 0 0 1 10 3a9.2 9.2 0 1 0 11 11Z' });
      break;
    case 'sun':
      add('circle', { cx: '12', cy: '12', r: '4' });
      add('path', { d: 'M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5M17.5 17.5 19 19M5 19l1.5-1.5M17.5 6.5 19 5' });
      break;
    default:
      break;
  }
  return svg;
}

export function createThemeIconSvg(name, size = 16) {
  return createSvgIcon(name, size);
}

function formatProvider(provider, en) {
  const p = String(provider || '').toLowerCase();
  if (p === 'openai') return 'OpenAI';
  if (p === 'gemini') return 'Gemini';
  return provider ? String(provider) : (en ? 'AI' : 'IA');
}

function frenchElides(word) {
  return /^[aeiouyhàâæéèêëîïôœùûü]/i.test(String(word || ''));
}

export function resolvePreviewScreenSpec({
  screenId = 'READY',
  theme = 'dark',
  english = false,
  assistantName = 'Assistant',
  voice = '',
  provider = 'gemini',
  volume = 65,
  muted = false,
  wifiConnected = true,
  canRecoverError = false,
  authReason = '',
  setupErrorWifi = false,
} = {}) {
  const pal = CORES3_PALETTES[theme === 'light' ? 'light' : 'dark'];
  const prov = formatProvider(provider, english);
  const name = String(assistantName || '').trim() || 'VoiceKit';

  const specs = {
    READY: {
      isSetup: false, showWave: true, role: 'ready', wifiCrossed: !wifiConnected,
      title: english ? 'Ready' : 'Prêt',
      context: prov,
      button: english ? 'Talk' : 'Parler', btnIcon: 'mic', enabled: true,
    },
    LISTENING: {
      isSetup: false, showWave: true, role: 'listening', wifiCrossed: !wifiConnected,
      title: english ? 'Listening' : 'Je t’écoute',
      context: prov,
      button: english ? 'Finish' : 'Terminer', btnIcon: 'check', enabled: true,
    },
    PROCESSING: {
      isSetup: false, showWave: true, role: 'processing', wifiCrossed: !wifiConnected,
      title: english ? 'Thinking…' : 'Je réfléchis…',
      context: prov,
      button: english ? 'Cancel' : 'Annuler', btnIcon: 'cross', enabled: true,
    },
    SPEAKING: {
      isSetup: false, showWave: true, role: 'speaking', wifiCrossed: !wifiConnected,
      title: english ? 'Speaking' : 'Je réponds',
      context: prov,
      button: english ? 'Stop' : 'Arrêter', btnIcon: 'stop', enabled: true,
    },
    BOOTING: {
      isSetup: false, showWave: false, role: 'processing', icon: 'power', wifiCrossed: true,
      title: english ? 'Hello!' : 'Bonjour !',
      context: english ? `Starting ${name}` : `${frenchElides(name) ? 'Démarrage d’' : 'Démarrage de '}${name}`,
      button: english ? 'Starting…' : 'Démarrage…', btnIcon: '', enabled: false,
    },
    WIFI_CONNECTING: {
      isSetup: false, showWave: false, role: 'listening', icon: 'wifi', wifiCrossed: true,
      title: english ? 'Connecting Wi-Fi' : 'Connexion Wi-Fi',
      context: english ? 'Looking for network…' : 'Recherche du réseau…',
      button: english ? 'Connecting…' : 'Connexion…', btnIcon: '', enabled: false,
    },
    AI_CONNECTING: {
      isSetup: false, showWave: false, role: 'speaking', icon: 'sparkle', wifiCrossed: !wifiConnected,
      title: english ? `Connecting to ${prov}` : `Connexion à ${prov}`,
      context: english ? 'Opening session…' : 'Ouverture de la session…',
      button: english ? 'Connecting…' : 'Connexion…', btnIcon: '', enabled: false,
    },
    OFFLINE: {
      isSetup: false, showWave: false, role: 'error', icon: 'wifi_off', wifiCrossed: true,
      title: english ? 'Offline' : 'Hors ligne',
      context: english ? 'Wi-Fi network unavailable' : 'Réseau Wi-Fi indisponible',
      button: english ? 'Mic disabled' : 'Micro désactivé', btnIcon: '', enabled: false,
    },
    ERROR: {
      isSetup: false, showWave: false, role: 'error', icon: 'alert', wifiCrossed: !wifiConnected,
      title: english ? 'Service unavailable' : 'Service indisponible',
      context: english ? 'Check settings in VoiceKit Studio' : 'Vérifie les réglages dans VoiceKit Studio',
      button: canRecoverError ? (english ? 'Retry' : 'Réessayer') : (english ? 'Assistant unavailable' : 'Assistant indisponible'),
      btnIcon: canRecoverError ? 'check' : '',
      enabled: Boolean(canRecoverError),
    },
    SETUP_REQUIRED: {
      isSetup: true, showWave: false, role: 'listening', icon: 'pc', wifiCrossed: true,
      title: english ? 'Setup required' : 'Configuration requise',
      context: english ? 'Connect CoreS3 to PC' : 'Branche le CoreS3 au PC',
      button: english ? 'Set up via USB' : 'Configurer par USB', btnIcon: 'pc', enabled: true,
    },
    WAITING_PC: {
      isSetup: true, showWave: false, role: 'ready', icon: 'pc', wifiCrossed: true,
      title: english ? 'Ready for PC' : 'Prêt pour le PC',
      context: english ? 'Open VoiceKit Studio on PC' : 'Ouvre VoiceKit Studio sur le PC',
      button: english ? 'USB active' : 'USB actif', btnIcon: '', enabled: false,
    },
    AUTHORIZING: {
      isSetup: true, showWave: false, role: 'ready', icon: 'lock', wifiCrossed: !wifiConnected,
      title: english ? 'USB permission' : 'Autorisation USB',
      context: authReason || (english ? 'Confirm USB settings change' : 'Confirmation requise sur CoreS3'),
      button: english ? 'Allow' : 'Autoriser', btnIcon: 'check', enabled: true,
    },
    RECEIVING: {
      isSetup: true, showWave: false, role: 'listening', icon: 'download', wifiCrossed: !wifiConnected,
      title: english ? 'Receiving settings' : 'Réception des réglages',
      context: english ? 'Keep USB cable connected' : 'Garde le câble USB branché',
      button: english ? 'Receiving…' : 'Réception…', btnIcon: '', enabled: false,
    },
    SETUP_WIFI_CONNECTING: {
      isSetup: true, showWave: false, role: 'processing', icon: 'wifi', wifiCrossed: true,
      title: english ? 'Connecting Wi-Fi' : 'Connexion Wi-Fi',
      context: english ? 'Testing saved network' : 'Test du réseau enregistré',
      button: english ? 'Connecting…' : 'Connexion…', btnIcon: '', enabled: false,
    },
    AI_CHECKING: {
      isSetup: true, showWave: false, role: 'speaking', icon: 'sparkle', wifiCrossed: !wifiConnected,
      title: english ? 'AI service' : 'Service IA',
      context: english ? `Checking ${prov} key` : `Vérification de la clé ${prov}`,
      button: english ? 'Checking…' : 'Vérification…', btnIcon: '', enabled: false,
    },
    DONE: {
      isSetup: true, showWave: false, role: 'ready', icon: 'check', wifiCrossed: false,
      title: english ? 'Setup complete' : 'Configuration terminée',
      context: english ? `${name} is ready` : `${name} est prêt`,
      button: english ? 'Ready' : 'Prêt', btnIcon: '', enabled: false,
    },
    SETUP_ERROR: {
      isSetup: true, showWave: false, role: 'error', icon: 'alert', wifiCrossed: true,
      title: setupErrorWifi ? (english ? 'Wi-Fi failed' : 'Échec du Wi-Fi') : (english ? 'Setup failed' : 'Échec de configuration'),
      context: english ? 'Try again in VoiceKit Studio' : 'Réessaie depuis VoiceKit Studio',
      button: english ? 'USB setup' : 'Configuration USB', btnIcon: 'pc', enabled: true,
    },
  };

  const s = specs[screenId] || specs.READY;
  const accent = pal[s.role] || pal.ready;
  return {
    ...s,
    screenId,
    theme: theme === 'light' ? 'light' : 'dark',
    palette: pal,
    accent,
    assistantName: name,
    voice: String(voice || '').trim(),
    volume: Number.isFinite(Number(volume)) ? Math.max(0, Math.min(100, Math.round(Number(volume)))) : 65,
    muted: Boolean(muted),
    english: Boolean(english),
  };
}

function buildWaveSvg(spec) {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', '0 0 320 64');
  svg.setAttribute('class', 'vk-c3p-wave-svg');
  svg.setAttribute('aria-hidden', 'true');

  const gradId = `vk-wave-${spec.screenId}-${spec.theme}-${Math.random().toString(36).slice(2, 7)}`;
  const defs = document.createElementNS(SVG_NS, 'defs');
  const lg = document.createElementNS(SVG_NS, 'linearGradient');
  lg.setAttribute('id', gradId);
  lg.setAttribute('x1', '0%');
  lg.setAttribute('x2', '100%');

  const stops = [
    ['0%', spec.accent, '0'],
    ['23%', spec.accent, '1'],
    [
      '53%',
      spec.screenId === 'READY'
        ? spec.palette.readyWaveMid
        : spec.screenId === 'LISTENING'
        ? spec.palette.listeningWaveMid
        : spec.accent,
      '1',
    ],
    ['80%', spec.screenId === 'LISTENING' ? spec.palette.listeningWaveEnd : spec.accent, '1'],
    ['100%', spec.accent, '0'],
  ];

  for (const [offset, color, opacity] of stops) {
    const st = document.createElementNS(SVG_NS, 'stop');
    st.setAttribute('offset', offset);
    st.setAttribute('stop-color', color);
    st.setAttribute('stop-opacity', opacity);
    lg.appendChild(st);
  }
  defs.appendChild(lg);
  svg.appendChild(defs);

  const amp = spec.screenId === 'LISTENING' ? 24 : spec.screenId === 'SPEAKING' ? 20 : spec.screenId === 'PROCESSING' ? 8 : 11;
  const freq = spec.screenId === 'LISTENING' ? 14 : 8;
  const phase = spec.screenId === 'READY' ? 0.9 : 1.7;

  for (let j = 0; j < 7; j++) {
    const d = j / 6;
    const pts = [];
    for (let x = 0; x <= 320; x += 4) {
      const u = (x - 160) / 160;
      const env = Math.exp(-3.1 * u * u);
      const y = 32 + amp * env * (0.68 * Math.sin(u * freq + phase + d * 2.9) + 0.32 * Math.cos(14 * u - phase * 1.4 + d * 4));
      pts.push(`${x === 0 ? 'M' : 'L'}${x},${y.toFixed(1)}`);
    }
    const path = document.createElementNS(SVG_NS, 'path');
    path.setAttribute('d', pts.join(' '));
    path.setAttribute('fill', 'none');
    path.setAttribute('stroke', `url(#${gradId})`);
    path.setAttribute('stroke-width', j % 3 === 0 ? '1.8' : '0.9');
    path.setAttribute('stroke-opacity', j % 3 === 0 ? '0.96' : '0.42');
    svg.appendChild(path);
  }

  return svg;
}

export function renderCoreS3ScreenElement(options = {}) {
  const spec = resolvePreviewScreenSpec(options);
  const pal = spec.palette;

  const root = document.createElement('div');
  root.className = 'vk-c3p-screen';
  root.dataset.vkCores3Theme = spec.theme;
  root.dataset.screenId = spec.screenId;
  root.setAttribute('translate', 'no');
  root.style.background = pal.bg;
  root.style.color = pal.text;

  // Header
  const header = document.createElement('div');
  header.className = 'vk-c3p-top';
  header.style.borderBottomColor = pal.separator;

  const left = document.createElement('div');
  left.className = 'vk-c3p-top-left';
  const strong = document.createElement('strong');
  strong.textContent = spec.isSetup ? 'VoiceKit' : spec.assistantName;
  const sub = document.createElement('span');
  sub.style.color = pal.textSecondary;
  sub.textContent = spec.isSetup ? '· CoreS3' : (spec.voice ? `· ${spec.voice}` : '');
  left.append(strong, sub);

  const right = document.createElement('div');
  right.className = 'vk-c3p-top-right';
  if (spec.isSetup) {
    const usb = document.createElement('span');
    usb.textContent = 'USB';
    const pcWrap = document.createElement('span');
    pcWrap.className = 'vk-c3p-icon';
    pcWrap.style.color = spec.accent;
    pcWrap.appendChild(createSvgIcon('pc', 14));
    right.append(usb, pcWrap);
  } else {
    const spk = document.createElement('span');
    spk.className = 'vk-c3p-icon';
    spk.appendChild(createSvgIcon(spec.muted ? 'speaker_muted' : 'speaker', 13));
    const vol = document.createElement('span');
    vol.className = 'vk-c3p-vol';
    vol.textContent = spec.muted ? (spec.english ? 'Muted' : 'Muet') : `${spec.volume} %`;
    const wifi = document.createElement('span');
    wifi.className = 'vk-c3p-icon';
    wifi.style.color = spec.wifiCrossed ? pal.textSecondary : spec.accent;
    wifi.appendChild(createSvgIcon(spec.wifiCrossed ? 'wifi_off' : 'wifi', 14));
    right.append(spk, vol, wifi);
  }

  header.append(left, right);

  // State title
  const titleEl = document.createElement('div');
  titleEl.className = 'vk-c3p-state';
  titleEl.textContent = spec.title;

  // Center band
  const centerEl = document.createElement('div');
  centerEl.className = 'vk-c3p-center';
  if (spec.showWave) {
    centerEl.appendChild(buildWaveSvg(spec));
  } else {
    const badge = document.createElement('span');
    badge.className = 'vk-c3p-badge';
    badge.style.color = spec.accent;
    badge.style.background = `color-mix(in srgb, ${spec.accent} 14%, transparent)`;
    badge.appendChild(createSvgIcon(spec.icon || 'alert', 24));
    centerEl.appendChild(badge);
  }

  // Context line
  const ctxEl = document.createElement('div');
  ctxEl.className = 'vk-c3p-context';
  ctxEl.style.color = pal.textSecondary;
  ctxEl.textContent = spec.context;

  // Bottom button
  const btnEl = document.createElement('div');
  btnEl.className = `vk-c3p-btn${spec.enabled ? '' : ' is-disabled'}`;
  btnEl.style.background = spec.enabled ? spec.accent : pal.inactiveBtnBg;
  btnEl.style.color = spec.enabled ? pal.activeBtnText : pal.inactiveBtnText;
  if (spec.enabled && spec.btnIcon) {
    btnEl.appendChild(createSvgIcon(spec.btnIcon, 16));
  }
  const btnTxt = document.createElement('span');
  btnTxt.textContent = spec.button;
  btnEl.appendChild(btnTxt);

  root.append(header, titleEl, centerEl, ctxEl, btnEl);
  return root;
}
