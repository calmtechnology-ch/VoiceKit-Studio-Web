/**
 * Fenêtre Paramètres avancés (⚙) — VoiceKit Studio v0.5.0.
 * Regroupe les fonctionnalités secondaires existantes sans encombrer l'interface principale :
 * - Connexion (Wi-Fi, clés API, autorisations USB, déconnexion)
 * - Assistants et profils (créer, charger, importer/exporter, restaurer, micro avancé)
 * - Maintenance (version, mise à jour, réinstallation, récupération firmware)
 * - Diagnostic (matériel, communications, journaux, mémoire)
 * - Réinitialisation (réglages, identifiants, réinitialisation complète avec confirmation)
 */

import { RECOMMENDED_MIC_CONFIG } from '../configuration.js';
import { getFriendlyProviderError, getFriendlyWifiError } from '../errors/userMessages.js';
import { PROVIDER_API_KEY_URLS, formatWifiSignalQuality } from '../setup/setupState.js';
import { formatProviderName } from '../simple/capabilityResolver.js';
import { getActiveProfileStatus } from '../simple/profileHelper.js';

const SECTIONS = Object.freeze([
  { id: 'connection', label: 'Connexion' },
  { id: 'profiles', label: 'Assistants et profils' },
  { id: 'maintenance', label: 'Maintenance' },
  { id: 'diagnostics', label: 'Diagnostic' },
  { id: 'reset', label: 'Réinitialisation' },
]);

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

export function createAdvancedSettingsDialog({ dialogEl, fieldEditor, getState, actions }) {
  let activeSection = 'connection';
  let wifiEditOpen = false;
  let wifiSsid = '';
  let wifiPassword = '';
  let wifiShowPass = false;
  let wifiFeedback = '';

  let keyEditProvider = null; // 'gemini' | 'openai' | null
  let keyValue = '';
  let keyShow = false;
  let keyFeedback = '';

  if (dialogEl) {
    dialogEl.addEventListener('click', (e) => {
      if (e.target === dialogEl) close();
    });
  }

  function open(sectionId = 'connection') {
    if (!dialogEl) return;
    activeSection = SECTIONS.some((s) => s.id === sectionId) ? sectionId : 'connection';
    wifiEditOpen = false;
    wifiFeedback = '';
    keyEditProvider = null;
    keyValue = '';
    keyFeedback = '';
    render();
    if (!dialogEl.open) dialogEl.showModal();
  }

  function close() {
    if (dialogEl?.open) dialogEl.close();
  }

  function refresh() {
    if (dialogEl?.open) render();
  }

  function renderConnectionSection(body, state) {
    const connected = state.connectionState === 'connected';
    const ds = state.deviceStatus;
    const setup = state.setupStatus;

    // État USB & déconnexion
    const usbBox = el('div', 'vk-adv-block');
    usbBox.appendChild(el('h3', 'vk-adv-subtitle', 'Connexion USB'));
    usbBox.appendChild(
      el(
        'p',
        'vk-adv-text',
        connected
          ? `CoreS3 connecté${state.deviceInfo?.version ? ` (VoiceKit Studio v${state.deviceInfo.version})` : ''}.`
          : 'Aucun CoreS3 connecté.'
      )
    );
    const usbBtns = el('div', 'vk-adv-btn-row');
    if (connected) {
      const disconnectBtn = el('button', 'vk-btn-ghost vk-btn-sm', 'Déconnecter le CoreS3');
      disconnectBtn.type = 'button';
      disconnectBtn.addEventListener('click', async () => {
        await actions.disconnect();
        close();
      });
      usbBtns.appendChild(disconnectBtn);
    } else {
      const connectBtn = el('button', 'vk-btn-primary vk-btn-sm', 'Connecter mon CoreS3');
      connectBtn.type = 'button';
      connectBtn.addEventListener('click', () => {
        close();
        actions.connect();
      });
      usbBtns.appendChild(connectBtn);
    }
    usbBox.appendChild(usbBtns);
    body.appendChild(usbBox);

    if (!connected) return;

    // Autorisations USB
    if (state.capabilities?.supportsProvisioning) {
      const authBox = el('div', 'vk-adv-block');
      authBox.appendChild(el('h3', 'vk-adv-subtitle', 'Autorisation USB sur le CoreS3'));
      authBox.appendChild(
        el(
          'p',
          'vk-adv-text',
          setup?.usbSetupAuthorized
            ? 'Autorisée : vous pouvez modifier le Wi-Fi et les clés API depuis cet ordinateur.'
            : 'Pour modifier le Wi-Fi ou les clés API, touchez « Configuration USB » sur votre CoreS3.'
        )
      );
      body.appendChild(authBox);
    }

    // Wi-Fi
    const wifiBox = el('div', 'vk-adv-block');
    wifiBox.appendChild(el('h3', 'vk-adv-subtitle', 'Réseau Wi-Fi'));
    const ssidLabel = setup?.wifiSsid || ds?.wifiSsid || '';
    wifiBox.appendChild(
      el(
        'p',
        'vk-adv-text',
        ds?.wifiConnected
          ? `Connecté${ssidLabel ? ` à ${ssidLabel}` : ''} (${formatWifiSignalQuality(ds.rssiDbm)}).`
          : ssidLabel
          ? `Réseau enregistré (${ssidLabel}), actuellement hors ligne.`
          : 'Aucun réseau Wi-Fi configuré.'
      )
    );

    if (state.capabilities?.supportsProvisioning) {
      if (!wifiEditOpen) {
        const changeWifiBtn = el('button', 'vk-btn-ghost vk-btn-sm', 'Changer de réseau Wi-Fi');
        changeWifiBtn.type = 'button';
        changeWifiBtn.addEventListener('click', () => {
          wifiEditOpen = true;
          wifiSsid = ssidLabel;
          wifiPassword = '';
          wifiFeedback = '';
          render();
          actions.scanWifi();
        });
        wifiBox.appendChild(changeWifiBtn);
      } else {
        const form = el('div', 'vk-adv-subform');
        const scanBtn = el(
          'button',
          'vk-btn-ghost vk-btn-sm',
          state.wifiScanning ? 'Recherche…' : 'Actualiser les réseaux'
        );
        scanBtn.type = 'button';
        scanBtn.disabled = state.wifiScanning;
        scanBtn.addEventListener('click', () => actions.scanWifi());
        form.appendChild(scanBtn);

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
              render();
            });
            list.appendChild(btn);
          }
          form.appendChild(list);
        }

        const ssidInput = document.createElement('input');
        ssidInput.type = 'text';
        ssidInput.className = 'vk-input';
        ssidInput.placeholder = 'Nom du réseau Wi-Fi (SSID)';
        ssidInput.value = wifiSsid;
        ssidInput.addEventListener('input', (e) => {
          wifiSsid = e.target.value;
        });

        const passRow = el('div', 'vk-input-row');
        const passInput = document.createElement('input');
        passInput.type = wifiShowPass ? 'text' : 'password';
        passInput.className = 'vk-input';
        passInput.placeholder = 'Mot de passe Wi-Fi';
        passInput.value = wifiPassword;
        passInput.addEventListener('input', (e) => {
          wifiPassword = e.target.value;
        });
        const toggleBtn = el('button', 'vk-btn-ghost vk-btn-sm', wifiShowPass ? 'Masquer' : 'Afficher');
        toggleBtn.type = 'button';
        toggleBtn.addEventListener('click', () => {
          wifiShowPass = !wifiShowPass;
          render();
        });
        passRow.append(passInput, toggleBtn);

        if (wifiFeedback) {
          form.appendChild(el('p', 'vk-adv-feedback', wifiFeedback));
        }

        const rowBtns = el('div', 'vk-adv-btn-row');
        const saveWifiBtn = el('button', 'vk-btn-primary vk-btn-sm', state.wifiTesting ? 'Connexion…' : 'Se connecter');
        saveWifiBtn.type = 'button';
        saveWifiBtn.disabled = state.wifiTesting || !wifiSsid.trim();
        saveWifiBtn.addEventListener('click', async () => {
          wifiFeedback = '';
          const res = await actions.configureWifi({ ssid: wifiSsid.trim(), password: wifiPassword });
          if (res?.ok) {
            wifiEditOpen = false;
            wifiPassword = '';
          } else {
            wifiFeedback = getFriendlyWifiError(res?.code, res?.message).message;
          }
          render();
        });
        const cancelWifiBtn = el('button', 'vk-btn-ghost vk-btn-sm', 'Annuler');
        cancelWifiBtn.type = 'button';
        cancelWifiBtn.addEventListener('click', () => {
          wifiEditOpen = false;
          wifiPassword = '';
          wifiFeedback = '';
          render();
        });
        rowBtns.append(saveWifiBtn, cancelWifiBtn);

        form.append(ssidInput, passRow, rowBtns);
        wifiBox.appendChild(form);
      }
    }
    body.appendChild(wifiBox);

    // Clés API (Gemini / OpenAI)
    if (state.capabilities?.supportsProviderTest) {
      const aiBox = el('div', 'vk-adv-block');
      aiBox.appendChild(el('h3', 'vk-adv-subtitle', 'Clés API'));
      aiBox.appendChild(
        el(
          'p',
          'vk-adv-text',
          'Les clés API sont enregistrées uniquement sur votre CoreS3 et ne sont jamais réaffichées.'
        )
      );

      for (const prov of ['gemini', 'openai']) {
        const configured = Boolean(
          prov === 'gemini'
            ? setup?.geminiKeyAvailable ?? ds?.geminiKeyAvailable
            : setup?.openaiKeyAvailable ?? ds?.openaiKeyAvailable
        );
        const row = el('div', 'vk-adv-key-row');
        const info = el('div', 'vk-adv-key-info');
        info.append(
          el('strong', null, prov === 'gemini' ? 'Google Gemini' : 'OpenAI'),
          el('span', 'vk-adv-key-status', configured ? '✓ Configurée' : 'Non configurée')
        );
        const btns = el('div', 'vk-adv-btn-row');
        const modBtn = el('button', 'vk-btn-ghost vk-btn-sm', configured ? 'Modifier' : 'Ajouter');
        modBtn.type = 'button';
        modBtn.addEventListener('click', () => {
          keyEditProvider = prov;
          keyValue = '';
          keyShow = false;
          keyFeedback = '';
          render();
        });
        btns.appendChild(modBtn);

        if (configured && state.capabilities?.supportsCredentialReset) {
          const delBtn = el('button', 'vk-btn-ghost vk-btn-sm', 'Supprimer');
          delBtn.type = 'button';
          delBtn.addEventListener('click', () => {
            fieldEditor.openConfirm({
              title: `Supprimer la clé ${formatProviderName(prov)}`,
              message: `La clé ${formatProviderName(prov)} sera supprimée de votre CoreS3.`,
              confirmLabel: 'Supprimer',
              cancelLabel: 'Annuler',
              onConfirm: async () => {
                await actions.clearProviderKey(prov);
                render();
              },
            });
          });
          btns.appendChild(delBtn);
        }

        row.append(info, btns);
        aiBox.appendChild(row);
      }

      if (keyEditProvider) {
        const sub = el('div', 'vk-adv-subform');
        const labelRow = el('div', 'vk-field-label-row');
        labelRow.appendChild(el('strong', null, `Clé API ${formatProviderName(keyEditProvider)}`));
        const link = el('a', 'vk-link-subtle', 'Obtenir une clé →');
        link.href = PROVIDER_API_KEY_URLS[keyEditProvider] || PROVIDER_API_KEY_URLS.gemini;
        link.target = '_blank';
        link.rel = 'noopener noreferrer';
        labelRow.appendChild(link);
        sub.appendChild(labelRow);

        const inputRow = el('div', 'vk-input-row');
        const inp = document.createElement('input');
        inp.type = keyShow ? 'text' : 'password';
        inp.className = 'vk-input';
        inp.placeholder = keyEditProvider === 'openai' ? 'sk-…' : 'AIza…';
        inp.value = keyValue;
        inp.addEventListener('input', (e) => {
          keyValue = e.target.value;
        });
        const toggle = el('button', 'vk-btn-ghost vk-btn-sm', keyShow ? 'Masquer' : 'Afficher');
        toggle.type = 'button';
        toggle.addEventListener('click', () => {
          keyShow = !keyShow;
          render();
        });
        inputRow.append(inp, toggle);
        sub.appendChild(inputRow);

        if (keyFeedback) {
          sub.appendChild(el('p', 'vk-adv-feedback', keyFeedback));
        }

        const btnRow = el('div', 'vk-adv-btn-row');
        const saveKeyBtn = el(
          'button',
          'vk-btn-primary vk-btn-sm',
          state.providerTesting ? 'Vérification…' : 'Vérifier et enregistrer'
        );
        saveKeyBtn.type = 'button';
        saveKeyBtn.disabled = Boolean(state.providerTesting) || !keyValue.trim();
        saveKeyBtn.addEventListener('click', async () => {
          keyFeedback = '';
          const res = await actions.configureProvider({
            provider: keyEditProvider,
            apiKey: keyValue.trim(),
          });
          if (res?.ok) {
            keyEditProvider = null;
            keyValue = '';
          } else {
            keyFeedback = getFriendlyProviderError(keyEditProvider, res?.code, res?.message).message;
          }
          render();
        });
        const cancelKeyBtn = el('button', 'vk-btn-ghost vk-btn-sm', 'Annuler');
        cancelKeyBtn.type = 'button';
        cancelKeyBtn.addEventListener('click', () => {
          keyEditProvider = null;
          keyValue = '';
          keyFeedback = '';
          render();
        });
        btnRow.append(saveKeyBtn, cancelKeyBtn);
        sub.appendChild(btnRow);
        aiBox.appendChild(sub);
      }

      body.appendChild(aiBox);
    }
  }

  function renderProfilesSection(body, state) {
    const connected = state.connectionState === 'connected';
    const profiles = state.profilesManager ? state.profilesManager.getAllProfiles() : [];
    const activeStatus = getActiveProfileStatus(state.draftConfig, profiles);

    const listBox = el('div', 'vk-adv-block');
    listBox.appendChild(el('h3', 'vk-adv-subtitle', 'Assistants et profils'));
    listBox.appendChild(
      el(
        'p',
        'vk-adv-text',
        'Chargez un profil prêt à l’emploi ou créez le vôtre sur cet ordinateur (sans aucun secret).'
      )
    );

    const topBtns = el('div', 'vk-adv-btn-row');
    const createBtn = el('button', 'vk-btn-primary vk-btn-sm', '+ Créer un profil');
    createBtn.type = 'button';
    createBtn.addEventListener('click', () => {
      fieldEditor.openProfileForm({
        title: 'Créer un profil sur ce PC',
        hint: 'Ce profil est sauvegardé localement dans votre navigateur (sans secrets).',
        initialName: '',
        initialDescription: state.draftConfig.role || '',
        submitLabel: 'Créer le profil',
        onSubmit: ({ name, description }) => {
          const err = actions.createCustomProfile(name, description);
          if (!err) render();
          return err;
        },
      });
    });

    const importBtn = el('button', 'vk-btn-ghost vk-btn-sm', 'Importer JSON');
    importBtn.type = 'button';
    importBtn.addEventListener('click', () => actions.importProfile());

    const exportBtn = el('button', 'vk-btn-ghost vk-btn-sm', 'Exporter JSON');
    exportBtn.type = 'button';
    exportBtn.addEventListener('click', () => actions.exportCurrentProfile());

    topBtns.append(createBtn, importBtn, exportBtn);

    if (connected) {
      const restoreBtn = el('button', 'vk-btn-ghost vk-btn-sm', 'Restaurer la sauvegarde du CoreS3');
      restoreBtn.type = 'button';
      restoreBtn.disabled = !state.savedConfig;
      restoreBtn.addEventListener('click', () => {
        actions.restoreConfig();
        close();
      });
      topBtns.appendChild(restoreBtn);
    }

    listBox.appendChild(topBtns);

    const profileList = el('div', 'vk-adv-profile-list');
    profiles.forEach((item, idx) => {
      const isCurrent = activeStatus.matchedIndex === idx;
      const row = el('div', isCurrent ? 'vk-adv-profile-item is-active' : 'vk-adv-profile-item');
      const meta = el('div', 'vk-adv-profile-meta');
      meta.append(
        el('strong', null, item.config.profileName),
        el('small', null, item.config.role || `${formatProviderName(item.config.provider)} · ${item.config.voice}`)
      );

      const pBtns = el('div', 'vk-adv-btn-row');
      const loadBtn = el('button', isCurrent ? 'vk-btn-primary vk-btn-sm' : 'vk-btn-ghost vk-btn-sm', isCurrent ? 'Actif' : 'Charger');
      loadBtn.type = 'button';
      loadBtn.addEventListener('click', () => {
        actions.loadProfileByIndex(idx);
        render();
      });
      pBtns.appendChild(loadBtn);

      if (item.source === 'custom') {
        const customIdx = Number(String(item.id).replace('custom-', ''));
        const delBtn = el('button', 'vk-btn-ghost vk-btn-sm', 'Supprimer');
        delBtn.type = 'button';
        delBtn.addEventListener('click', () => {
          actions.deleteCustomProfile(customIdx);
          render();
        });
        pBtns.appendChild(delBtn);
      }

      row.append(meta, pBtns);
      profileList.appendChild(row);
    });
    listBox.appendChild(profileList);
    body.appendChild(listBox);

    // Réglages audio / microphone secondaires (préservés ici)
    const audioBox = el('div', 'vk-adv-block');
    audioBox.appendChild(el('h3', 'vk-adv-subtitle', 'Audio et microphone'));
    const audioBtns = el('div', 'vk-adv-btn-row');
    if (connected) {
      const toneBtn = el('button', 'vk-btn-ghost vk-btn-sm', 'Tester le haut-parleur');
      toneBtn.type = 'button';
      toneBtn.addEventListener('click', () => actions.testTone());
      audioBtns.appendChild(toneBtn);
    }
    const micResetBtn = el('button', 'vk-btn-ghost vk-btn-sm', 'Réglages micro recommandés');
    micResetBtn.type = 'button';
    micResetBtn.addEventListener('click', () => {
      actions.resetMicDefaults();
      render();
    });
    audioBtns.appendChild(micResetBtn);
    audioBox.appendChild(audioBtns);

    const micSummary = el(
      'p',
      'vk-adv-hint',
      `Durée max : ${Math.round((state.draftConfig.mic?.maxRecordDurationMs || RECOMMENDED_MIC_CONFIG.maxRecordDurationMs) / 1000)} s · Seuil silence : ${state.draftConfig.mic?.speechThresholdFloorRms || RECOMMENDED_MIC_CONFIG.speechThresholdFloorRms} RMS.`
    );
    audioBox.appendChild(micSummary);
    body.appendChild(audioBox);
  }

  function renderMaintenanceSection(body, state) {
    const connected = state.connectionState === 'connected';
    const box = el('div', 'vk-adv-block');
    box.appendChild(el('h3', 'vk-adv-subtitle', 'Version et firmware'));

    if (connected && state.deviceInfo) {
      box.appendChild(
        el(
          'p',
          'vk-adv-text',
          `Programme installé : VoiceKit Studio v${state.deviceInfo.version} (VoiceKit v${state.deviceInfo.voiceKitVersion || '0.6.7.2'}).`
        )
      );
      if (state.firmwareUpdateAvailable) {
        box.appendChild(el('p', 'vk-adv-feedback', 'Une mise à jour compatible est disponible.'));
      }
    } else {
      box.appendChild(
        el(
          'p',
          'vk-adv-text',
          'Connectez votre CoreS3 pour vérifier la version installée, ou lancez l’installation / récupération ci-dessous.'
        )
      );
    }

    const btns = el('div', 'vk-adv-btn-row');
    const fwBtn = el(
      'button',
      'vk-btn-primary vk-btn-sm',
      state.firmwareUpdateAvailable
        ? 'Mettre à jour VoiceKit'
        : connected
        ? 'Réinstaller ou mettre à jour VoiceKit'
        : 'Installer ou récupérer VoiceKit'
    );
    fwBtn.type = 'button';
    fwBtn.addEventListener('click', () => {
      close();
      actions.openFirmwareInstaller();
    });
    btns.appendChild(fwBtn);

    if (connected && state.capabilities?.supportsProvisioning) {
      const rebootBtn = el('button', 'vk-btn-ghost vk-btn-sm', 'Redémarrer le CoreS3');
      rebootBtn.type = 'button';
      rebootBtn.addEventListener('click', () => {
        actions.restartDevice();
        close();
      });
      btns.appendChild(rebootBtn);
    }

    box.appendChild(btns);
    body.appendChild(box);
  }

  function renderDiagnosticsSection(body, state) {
    const connected = state.connectionState === 'connected';
    const metrics = state.diagnosticsManager.getMetrics();
    const cmdMetrics = state.diagnosticsManager.getCommandMetrics();
    const logs = state.diagnosticsManager.getLogs(state.logFilter);

    const hwBox = el('div', 'vk-adv-block');
    hwBox.appendChild(el('h3', 'vk-adv-subtitle', 'Informations matérielles et mémoire'));

    const grid = el('div', 'vk-adv-diag-grid');
    const items = [
      ['État USB', connected ? 'Connecté' : 'Déconnecté'],
      ['Version firmware', state.deviceInfo?.version ? `v${state.deviceInfo.version}` : '—'],
      ['Carte', state.deviceInfo?.board || 'M5Stack CoreS3'],
      ['Wi-Fi', state.deviceStatus?.wifiConnected ? `Connecté (${state.deviceStatus.rssiDbm} dBm)` : 'Hors ligne'],
      ['RAM libre', formatBytes(metrics?.freeHeap)],
      ['PSRAM libre', formatBytes(metrics?.freePsram)],
      ['Temps actif', formatUptime(metrics?.uptimeMs)],
      ['Session IA', state.deviceStatus?.sessionState || '—'],
    ];
    for (const [k, v] of items) {
      const cell = el('div', 'vk-adv-diag-cell');
      cell.append(el('small', null, k), el('strong', null, v));
      grid.appendChild(cell);
    }
    hwBox.appendChild(grid);

    const diagBtns = el('div', 'vk-adv-btn-row');
    if (connected) {
      const refBtn = el('button', 'vk-btn-ghost vk-btn-sm', 'Actualiser');
      refBtn.type = 'button';
      refBtn.addEventListener('click', async () => {
        await actions.refreshDiagnostics();
        render();
      });
      diagBtns.appendChild(refBtn);
    }
    const copyBtn = el('button', 'vk-btn-ghost vk-btn-sm', 'Copier le rapport');
    copyBtn.type = 'button';
    copyBtn.addEventListener('click', () => actions.copyDiagnostics());
    const expBtn = el('button', 'vk-btn-ghost vk-btn-sm', 'Exporter');
    expBtn.type = 'button';
    expBtn.addEventListener('click', () => actions.exportDiagnostics());
    diagBtns.append(copyBtn, expBtn);
    hwBox.appendChild(diagBtns);
    body.appendChild(hwBox);

    if (cmdMetrics.length > 0) {
      const commBox = el('div', 'vk-adv-block');
      commBox.appendChild(el('h3', 'vk-adv-subtitle', 'Dernières communications'));
      const pre = el('pre', 'vk-adv-logs');
      pre.textContent = cmdMetrics
        .slice(-8)
        .map((m) => `${m.cmd} · ${m.durationMs} ms · ${m.ok ? 'OK' : m.error || 'ERR'}`)
        .join('\n');
      commBox.appendChild(pre);
      body.appendChild(commBox);
    }

    const logBox = el('div', 'vk-adv-block');
    const logHead = el('div', 'vk-field-label-row');
    logHead.appendChild(el('h3', 'vk-adv-subtitle', 'Journaux techniques'));
    const clearBtn = el('button', 'vk-link-subtle', 'Effacer');
    clearBtn.type = 'button';
    clearBtn.addEventListener('click', () => {
      actions.clearLogs();
      render();
    });
    logHead.appendChild(clearBtn);
    logBox.appendChild(logHead);

    const logPre = el('pre', 'vk-adv-logs');
    logPre.textContent =
      logs.length > 0
        ? logs
            .slice(-40)
            .map((l) => `[${l.time}] [${l.source}] ${l.message}`)
            .join('\n')
        : 'Aucun journal pour le moment.';
    logBox.appendChild(logPre);
    body.appendChild(logBox);
  }

  function renderResetSection(body, state) {
    const connected = state.connectionState === 'connected';
    const box = el('div', 'vk-adv-block');
    box.appendChild(el('h3', 'vk-adv-subtitle', 'Réinitialisation'));

    if (!connected) {
      box.appendChild(
        el('p', 'vk-adv-text', 'Connectez votre CoreS3 pour accéder aux options de réinitialisation.')
      );
      body.appendChild(box);
      return;
    }

    box.appendChild(
      el(
        'p',
        'vk-adv-text',
        'Ces opérations modifient les données enregistrées sur votre CoreS3 et demandent une confirmation.'
      )
    );

    const btns = el('div', 'vk-adv-stack');

    const resetSettingsBtn = el('button', 'vk-btn-ghost', 'Réinitialiser les réglages de l’assistant');
    resetSettingsBtn.type = 'button';
    resetSettingsBtn.addEventListener('click', () => {
      fieldEditor.openConfirm({
        title: 'Réinitialiser les réglages',
        message: 'La voix, la langue et la personnalité reviendront aux valeurs par défaut. Votre Wi-Fi et vos clés API seront conservés.',
        confirmLabel: 'Réinitialiser',
        cancelLabel: 'Annuler',
        onConfirm: async () => {
          await actions.resetAssistantOnDevice();
          close();
        },
      });
    });
    btns.appendChild(resetSettingsBtn);

    if (state.capabilities?.supportsCredentialReset) {
      const clearCredsBtn = el('button', 'vk-btn-ghost', 'Supprimer les identifiants (Wi-Fi et clés API)');
      clearCredsBtn.type = 'button';
      clearCredsBtn.addEventListener('click', () => {
        fieldEditor.openConfirm({
          title: 'Supprimer les identifiants',
          message: 'Le réseau Wi-Fi et les clés API enregistrés sur votre CoreS3 seront supprimés.',
          confirmLabel: 'Supprimer les identifiants',
          cancelLabel: 'Annuler',
          onConfirm: async () => {
            await actions.clearCredentialsOnDevice({ includeConfig: false });
            close();
          },
        });
      });
      btns.appendChild(clearCredsBtn);

      const fullResetBtn = el('button', 'vk-btn-danger', 'Tout réinitialiser sur le CoreS3');
      fullResetBtn.type = 'button';
      fullResetBtn.addEventListener('click', () => {
        fieldEditor.openConfirm({
          title: 'Tout réinitialiser',
          message: 'Tous les réglages, le réseau Wi-Fi et les clés API seront effacés du CoreS3. Vous devrez le reconfigurer.',
          confirmLabel: 'Tout effacer',
          cancelLabel: 'Annuler',
          onConfirm: async () => {
            await actions.clearCredentialsOnDevice({ includeConfig: true });
            close();
          },
        });
      });
      btns.appendChild(fullResetBtn);
    }

    box.appendChild(btns);
    body.appendChild(box);
  }

  function render() {
    if (!dialogEl) return;
    const state = getState();
    dialogEl.replaceChildren();

    const header = el('div', 'vk-adv-header');
    header.appendChild(el('h2', 'vk-dialog-title', 'Paramètres avancés'));
    const closeBtn = el('button', 'vk-btn-ghost vk-btn-sm', 'Fermer');
    closeBtn.type = 'button';
    closeBtn.addEventListener('click', close);
    header.appendChild(closeBtn);

    const nav = el('nav', 'vk-adv-nav');
    nav.setAttribute('aria-label', 'Catégories de paramètres avancés');
    for (const sec of SECTIONS) {
      const btn = el('button', 'vk-tab-btn vk-btn-sm', sec.label);
      btn.type = 'button';
      btn.setAttribute('aria-pressed', String(activeSection === sec.id));
      btn.addEventListener('click', () => {
        activeSection = sec.id;
        render();
      });
      nav.appendChild(btn);
    }

    const body = el('div', 'vk-adv-body');
    if (activeSection === 'connection') renderConnectionSection(body, state);
    else if (activeSection === 'profiles') renderProfilesSection(body, state);
    else if (activeSection === 'maintenance') renderMaintenanceSection(body, state);
    else if (activeSection === 'diagnostics') renderDiagnosticsSection(body, state);
    else if (activeSection === 'reset') renderResetSection(body, state);

    dialogEl.append(header, nav, body);
  }

  return {
    open,
    close,
    refresh,
  };
}
