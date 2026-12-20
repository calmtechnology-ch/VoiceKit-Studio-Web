/**
 * Vue Accueil — VoiceKit Studio v0.5.0.
 * Affichée lorsque le CoreS3 est déconnecté ou qu'une détection CAS A / CAS B
 * demande une action (réessayer, installer VoiceKit ou mettre à jour).
 *
 * Principes :
 * - Interface épurée, une seule action principale : [ Connecter mon CoreS3 ]
 * - Représentation élégante du CoreS3
 * - Accès discret à l'installation / récupération du firmware
 * - Aucun réglage, aucun profil, aucun diagnostic technique ni bouton indisponible
 */

import { getFriendlyConnectionError } from '../errors/userMessages.js';
import { AUTO_CONNECT_STATES, DISCONNECT_REASONS } from '../serial/autoConnectManager.js';
import { DETECTION_CASES } from './viewRouter.js';

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined && text !== null) node.textContent = String(text);
  return node;
}

function buildCoreS3Illustration({ loading = false, labelText = '' } = {}) {
  const frame = el('div', loading ? 'vk-home-device is-loading' : 'vk-home-device');
  frame.setAttribute('aria-hidden', 'true');

  const sensorBar = el('div', 'vk-home-device-top');
  sensorBar.appendChild(el('span', 'vk-home-device-cam'));

  const screen = el('div', 'vk-home-device-screen');
  const wave = el('div', 'vk-wave vk-home-wave');
  for (const h of [9, 17, 27, 36, 21, 30, 15, 9]) {
    const bar = document.createElement('i');
    bar.style.height = `${h}px`;
    wave.appendChild(bar);
  }
  const label = el('span', 'vk-home-device-label', labelText || (loading ? 'Connexion…' : 'M5Stack CoreS3'));
  screen.append(wave, label);

  frame.append(sensorBar, screen);
  return frame;
}

export function createHomeView({ container, actions }) {
  function render(state, route) {
    if (!container) return;
    container.replaceChildren();

    const autoState = state.autoConnectState?.state || AUTO_CONNECT_STATES.IDLE;
    const autoText = state.autoConnectState?.statusText || '';
    const lastDisconnectReason = state.autoConnectState?.lastDisconnectReason || null;

    const isSearching = autoState === AUTO_CONNECT_STATES.SEARCHING;
    const isWaitingPermission = autoState === AUTO_CONNECT_STATES.WAITING_FOR_PERMISSION;
    const isConnecting =
      autoState === AUTO_CONNECT_STATES.CONNECTING ||
      autoState === AUTO_CONNECT_STATES.IDENTIFYING ||
      (state.connectionState === 'connecting' && !isWaitingPermission);
    const isReadingDevice =
      route?.detectionCase === DETECTION_CASES.LOADING ||
      autoState === AUTO_CONNECT_STATES.LOADING_CONFIGURATION;
    const isFlashing = Boolean(state.flashingActive) || autoState === AUTO_CONNECT_STATES.FLASHING;
    const detectionCase = route?.detectionCase || DETECTION_CASES.DISCONNECTED;
    const issue = route?.issue || null;

    const card = el('section', 'vk-home-hero');
    card.setAttribute('aria-label', 'Bienvenue dans VoiceKit Studio');

    // États transitoires progressifs : Recherche -> Connexion -> Lecture
    if (!isFlashing && (isReadingDevice || isSearching || isConnecting)) {
      let statusLabel = 'Lecture de votre configuration…';
      let deviceLabel = 'Lecture…';
      let hintText = 'Récupération des réglages de votre assistant.';

      if (isSearching) {
        statusLabel = autoText || 'Recherche de votre CoreS3…';
        deviceLabel = 'Recherche…';
        hintText = 'Connexion automatique à votre appareil autorisé.';
      } else if (isConnecting && !isReadingDevice) {
        statusLabel = 'Connexion à votre CoreS3…';
        deviceLabel = 'Connexion…';
        hintText = 'Vérification de votre appareil en cours.';
      }

      const visual = buildCoreS3Illustration({ loading: true, labelText: deviceLabel });
      const content = el('div', 'vk-home-copy');
      const title = el('h1', 'vk-home-title', 'VoiceKit Studio');
      const status = el('p', 'vk-home-loading-status', statusLabel);
      status.id = 'home-loading-status';
      status.setAttribute('role', 'status');
      status.setAttribute('aria-live', 'polite');
      const hint = el('p', 'vk-home-desc', hintText);
      content.append(title, status, hint);

      if (isSearching && typeof actions.connectManualPicker === 'function') {
        const manualRow = el('div', 'vk-home-subtle');
        const manualLink = el('button', 'vk-link-subtle', 'Choisir un appareil manuellement');
        manualLink.type = 'button';
        manualLink.id = 'btn-home-manual-fallback';
        manualLink.addEventListener('click', () => actions.connectManualPicker());
        manualRow.appendChild(manualLink);
        content.appendChild(manualRow);
      }

      card.append(visual, content);
      container.appendChild(card);
      return;
    }

    const visual = buildCoreS3Illustration({ loading: isWaitingPermission });
    const content = el('div', 'vk-home-copy');

    const title = el('h1', 'vk-home-title', 'VoiceKit Studio');
    const subtitle = el('p', 'vk-home-subtitle', 'Créez votre assistant vocal.');
    const desc = el('p', 'vk-home-desc', 'Branchez votre CoreS3 pour commencer.');

    content.append(title, subtitle, desc);

    // Action principale unique (uniquement si le navigateur supporte Web Serial en contexte sécurisé)
    if (state.webSerialSupported) {
      const actionsRow = el('div', 'vk-home-actions');
      const connectBtn = el(
        'button',
        'vk-btn-primary vk-btn-lg',
        isWaitingPermission
          ? 'Sélection dans le navigateur…'
          : isFlashing
          ? 'Installation en cours…'
          : 'Connecter mon CoreS3'
      );
      connectBtn.type = 'button';
      connectBtn.id = 'btn-home-connect';
      connectBtn.disabled = isWaitingPermission || isFlashing;
      connectBtn.addEventListener('click', () => actions.connect());
      actionsRow.appendChild(connectBtn);
      content.appendChild(actionsRow);
    }

    // Aide discrète pour la première autorisation navigateur
    if (state.webSerialSupported && isWaitingPermission) {
      const hintCopy =
        state.runtimeEdition === 'web'
          ? 'Sélectionnez votre CoreS3 dans la fenêtre du navigateur. Une première autorisation est nécessaire sur cette adresse Web, puis la connexion sera automatique.'
          : 'Sélectionnez votre CoreS3 dans la fenêtre du navigateur. Cette autorisation n’est généralement nécessaire qu’une seule fois.';
      const permHint = el('p', 'vk-home-permission-hint', hintCopy);
      permHint.id = 'home-permission-hint';
      permHint.setAttribute('role', 'status');
      content.appendChild(permHint);
    } else if (
      state.webSerialSupported &&
      lastDisconnectReason === DISCONNECT_REASONS.UNPLUGGED &&
      (!issue || !issue.code || issue.code === 'USER_CANCELLED')
    ) {
      const discNote = el('p', 'vk-home-disconnect-note', 'Votre CoreS3 a été déconnecté.');
      discNote.id = 'home-disconnect-note';
      discNote.setAttribute('role', 'status');
      content.appendChild(discNote);
    }

    // Alerte contextuelle si navigateur non supporté, origine non sécurisée ou erreur de détection
    if (!state.webSerialSupported) {
      const alert = el('div', 'vk-home-alert is-warn');
      alert.setAttribute('role', 'alert');
      alert.id = 'home-browser-unsupported';
      const capReason = state.browserCapabilityReason || 'WEB_SERIAL_UNAVAILABLE';
      const friendly = getFriendlyConnectionError(capReason);
      alert.append(
        el('strong', 'vk-home-alert-title', friendly.title),
        el('p', 'vk-home-alert-msg', friendly.message)
      );
      content.appendChild(alert);
    } else if (issue && issue.code && issue.code !== 'USER_CANCELLED') {
      const friendly = getFriendlyConnectionError(issue.code, issue.message);
      const isIncompatible = detectionCase === DETECTION_CASES.CASE_B_INCOMPATIBLE_FIRMWARE;
      const alert = el('div', isIncompatible ? 'vk-home-alert is-warn' : 'vk-home-alert');
      alert.setAttribute('role', 'alert');
      alert.append(
        el('strong', 'vk-home-alert-title', friendly.title),
        el('p', 'vk-home-alert-msg', friendly.message)
      );

      const alertActions = el('div', 'vk-home-alert-actions');
      if (friendly.actionLabel) {
        const primary = el('button', 'vk-btn-primary vk-btn-sm', friendly.actionLabel);
        primary.type = 'button';
        primary.addEventListener('click', () => {
          if (friendly.actionType === 'open_install') {
            actions.openFirmwareInstaller();
          } else if (friendly.actionType === 'retry_read' && typeof actions.retryRead === 'function') {
            actions.retryRead();
          } else {
            actions.connect();
          }
        });
        alertActions.appendChild(primary);
      }
      if (friendly.secondaryLabel) {
        const secondary = el('button', 'vk-btn-ghost vk-btn-sm', friendly.secondaryLabel);
        secondary.type = 'button';
        secondary.addEventListener('click', () => {
          if (friendly.secondaryType === 'open_install') {
            actions.openFirmwareInstaller();
          } else if (
            friendly.secondaryType === 'choose_another_device' &&
            typeof actions.connectManualPicker === 'function'
          ) {
            actions.connectManualPicker();
          }
        });
        alertActions.appendChild(secondary);
      }
      if (alertActions.childElementCount > 0) {
        alert.appendChild(alertActions);
      }
      content.appendChild(alert);
    }

    // Accès secondaires discrets : installation / récupération + choix manuel si pertinent
    if (state.webSerialSupported) {
      const recoveryRow = el('div', 'vk-home-subtle');
      const recoveryLink = el('button', 'vk-link-subtle', 'Installer ou récupérer VoiceKit');
      recoveryLink.type = 'button';
      recoveryLink.id = 'btn-home-recovery';
      recoveryLink.addEventListener('click', () => actions.openFirmwareInstaller());
      recoveryRow.appendChild(recoveryLink);

      if (
        !isFlashing &&
        autoState === AUTO_CONNECT_STATES.MANUALLY_DISCONNECTED &&
        typeof actions.connectManualPicker === 'function'
      ) {
        const sep = el('span', 'vk-inline-sep', '·');
        sep.setAttribute('aria-hidden', 'true');
        const otherLink = el('button', 'vk-link-subtle', 'Choisir un autre appareil');
        otherLink.type = 'button';
        otherLink.id = 'btn-home-choose-other';
        otherLink.addEventListener('click', () => actions.connectManualPicker());
        recoveryRow.append(sep, otherLink);
      }

      content.appendChild(recoveryRow);
    }

    card.append(visual, content);
    container.appendChild(card);
  }

  return { render };
}
