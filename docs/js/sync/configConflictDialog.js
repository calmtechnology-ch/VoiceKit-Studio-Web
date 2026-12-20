/**
 * Fenêtre de comparaison visuelle des configurations (v0.4.0).
 * Affichée uniquement en cas de véritables modifications locales en attente
 * différant de la configuration du CoreS3.
 * Construction 100 % DOM API (aucune injection HTML).
 */

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined && text !== null) node.textContent = String(text);
  return node;
}

export function createConfigConflictDialog(dialogEl) {
  let activeCallbacks = null;
  let expandedLongKeys = new Set();

  if (dialogEl) {
    dialogEl.addEventListener('cancel', (e) => {
      e.preventDefault();
      handleCancel();
    });
  }

  function close() {
    if (dialogEl?.open) dialogEl.close();
  }

  function handleCancel() {
    const cbs = activeCallbacks;
    activeCallbacks = null;
    close();
    if (cbs?.onCancel) cbs.onCancel();
  }

  function render({ diffs, deviceChanged, onKeepDevice, onUsePc, onCancel }) {
    if (!dialogEl) return;
    dialogEl.replaceChildren();

    const head = el('div', 'vk-sync-head');
    head.append(el('h2', 'vk-sync-title', 'Quelle configuration veux-tu utiliser ?'));
    const closeBtn = el('button', 'vk-fw-close', '✕');
    closeBtn.type = 'button';
    closeBtn.setAttribute('aria-label', 'Fermer');
    closeBtn.addEventListener('click', handleCancel);
    head.append(closeBtn);
    dialogEl.append(head);

    dialogEl.append(
      el(
        'p',
        'vk-sync-subtitle',
        'Certains réglages sont différents entre ton ordinateur et ton CoreS3.'
      )
    );

    if (deviceChanged) {
      const warn = el('div', 'vk-fw-alert is-warn');
      warn.append(
        el(
          'p',
          '',
          'Un autre CoreS3 a été détecté. Tes modifications préparées sur cet ordinateur n’ont pas été appliquées automatiquement.'
        )
      );
      dialogEl.append(warn);
    }

    // Tableau lisible présentant uniquement les différences
    const tableWrap = el('div', 'vk-sync-table-wrap');
    const table = el('table', 'vk-sync-table');

    const thead = document.createElement('thead');
    const headRow = document.createElement('tr');
    headRow.append(
      el('th', '', 'Paramètre'),
      el('th', '', 'Sur le PC'),
      el('th', '', 'Sur le CoreS3')
    );
    thead.append(headRow);
    table.append(thead);

    const tbody = document.createElement('tbody');
    diffs.forEach((diff) => {
      const tr = document.createElement('tr');
      tr.append(el('td', 'vk-sync-col-label', diff.label));

      const tdPc = el('td', 'vk-sync-col-pc');
      const tdDev = el('td', 'vk-sync-col-dev');

      if (diff.isLongText) {
        const isExpanded = expandedLongKeys.has(diff.key);
        tdPc.append(el('div', 'vk-sync-long-text', isExpanded ? diff.pcFull : diff.pcValue));
        tdDev.append(el('div', 'vk-sync-long-text', isExpanded ? diff.deviceFull : diff.deviceValue));

        const toggleBtn = el('button', 'vk-link-btn vk-sync-toggle', isExpanded ? 'Réduire' : 'Voir les différences complètes');
        toggleBtn.type = 'button';
        toggleBtn.addEventListener('click', () => {
          if (expandedLongKeys.has(diff.key)) {
            expandedLongKeys.delete(diff.key);
          } else {
            expandedLongKeys.add(diff.key);
          }
          render({ diffs, deviceChanged, onKeepDevice, onUsePc, onCancel });
        });
        tdPc.append(toggleBtn);
      } else {
        tdPc.textContent = diff.pcValue;
        tdDev.textContent = diff.deviceValue;
      }

      tr.append(tdPc, tdDev);
      tbody.append(tr);
    });
    table.append(tbody);
    tableWrap.append(table);
    dialogEl.append(tableWrap);

    // Cartes de choix avec explication claire des conséquences
    const choices = el('div', 'vk-sync-choices');

    const deviceChoice = el('div', 'vk-sync-choice is-primary');
    const keepDeviceBtn = el('button', 'vk-btn-primary vk-sync-btn', 'Garder les réglages du CoreS3');
    keepDeviceBtn.type = 'button';
    keepDeviceBtn.addEventListener('click', () => {
      activeCallbacks = null;
      close();
      if (onKeepDevice) onKeepDevice();
    });
    deviceChoice.append(
      keepDeviceBtn,
      el('p', 'vk-sync-choice-desc', 'Les réglages de ton appareil seront chargés sur le PC.')
    );

    const pcChoice = el('div', 'vk-sync-choice');
    const usePcBtn = el('button', 'vk-btn-ghost vk-fw-btn-dark vk-sync-btn', 'Utiliser les réglages du PC');
    usePcBtn.type = 'button';
    usePcBtn.addEventListener('click', () => {
      activeCallbacks = null;
      close();
      if (onUsePc) onUsePc();
    });
    pcChoice.append(
      usePcBtn,
      el(
        'p',
        'vk-sync-choice-desc',
        'Les modifications affichées seront appliquées au CoreS3. Tu pourras ensuite les enregistrer.'
      )
    );

    choices.append(deviceChoice, pcChoice);
    dialogEl.append(choices);

    const footer = el('div', 'vk-sync-footer');
    const cancelBtn = el('button', 'vk-link-btn vk-sync-cancel', 'Annuler');
    cancelBtn.type = 'button';
    cancelBtn.title = 'Conserve les deux configurations sans rien transmettre pour le moment.';
    cancelBtn.addEventListener('click', handleCancel);
    footer.append(cancelBtn);
    dialogEl.append(footer);
  }

  function open({ diffs = [], deviceChanged = false, onKeepDevice, onUsePc, onCancel }) {
    if (!dialogEl) return;
    expandedLongKeys = new Set();
    activeCallbacks = { onKeepDevice, onUsePc, onCancel };
    render({ diffs, deviceChanged, onKeepDevice, onUsePc, onCancel });
    if (!dialogEl.open) dialogEl.showModal();
  }

  return { open, close };
}
