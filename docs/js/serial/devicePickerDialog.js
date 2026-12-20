/**
 * Sélecteur intégré multi-CoreS3 — VoiceKit Studio v0.5.2.
 *
 * Affiché uniquement lorsque plusieurs CoreS3 compatibles sont simultanément
 * détectés et qu'aucune connexion automatique sans ambiguïté n'est possible.
 *
 * Règles strictes :
 * - N'affiche que des noms et fournisseurs réellement connus et associés de manière fiable.
 * - N'invente jamais de nom d'assistant.
 * - Offre toujours un accès secondaire au sélecteur natif (« Choisir un autre appareil »).
 */

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined && text !== null) node.textContent = String(text);
  return node;
}

export function createDevicePickerDialog({ dialogEl, onSelectPort, onChooseAnother, onCancel } = {}) {
  let candidates = [];
  let selectedIndex = 0;

  if (dialogEl) {
    dialogEl.addEventListener('click', (e) => {
      if (e.target === dialogEl) close({ notifyCancel: true });
    });
    dialogEl.addEventListener('cancel', () => {
      if (typeof onCancel === 'function') onCancel();
    });
  }

  function close({ notifyCancel = false } = {}) {
    if (dialogEl?.open) {
      dialogEl.close();
    }
    candidates = [];
    selectedIndex = 0;
    if (notifyCancel && typeof onCancel === 'function') {
      onCancel();
    }
  }

  function render() {
    if (!dialogEl) return;
    dialogEl.replaceChildren();

    const header = el('div', 'vk-modal-header');
    header.appendChild(el('h2', 'vk-dialog-title', 'Choisissez votre CoreS3'));
    const closeBtn = el('button', 'vk-btn-ghost vk-btn-sm', 'Fermer');
    closeBtn.type = 'button';
    closeBtn.addEventListener('click', () => close({ notifyCancel: true }));
    header.appendChild(closeBtn);
    dialogEl.appendChild(header);

    const hint = el(
      'p',
      'vk-picker-hint',
      'Plusieurs CoreS3 compatibles ont été détectés. Sélectionnez celui que vous souhaitez utiliser.'
    );
    dialogEl.appendChild(hint);

    const list = el('div', 'vk-picker-list');
    list.setAttribute('role', 'radiogroup');
    list.setAttribute('aria-label', 'Appareils CoreS3 disponibles');

    candidates.forEach((cand, idx) => {
      const item = el(
        'button',
        idx === selectedIndex ? 'vk-picker-item is-selected' : 'vk-picker-item'
      );
      item.type = 'button';
      item.setAttribute('role', 'radio');
      item.setAttribute('aria-checked', String(idx === selectedIndex));
      item.dataset.candidateIndex = String(idx);
      if (cand.deviceId) {
        item.dataset.deviceId = cand.deviceId;
      }

      const info = el('div', 'vk-picker-item-info');
      info.appendChild(el('strong', 'vk-picker-item-name', cand.label));
      info.appendChild(el('span', 'vk-picker-item-sub', cand.providerLabel));

      const dot = el('span', 'vk-picker-radio-dot');
      dot.setAttribute('aria-hidden', 'true');

      item.append(info, dot);
      item.addEventListener('click', () => {
        selectedIndex = idx;
        render();
      });
      list.appendChild(item);
    });

    dialogEl.appendChild(list);

    const footer = el('div', 'vk-picker-footer');
    const otherBtn = el('button', 'vk-link-subtle', 'Choisir un autre appareil');
    otherBtn.type = 'button';
    otherBtn.id = 'btn-picker-choose-other';
    otherBtn.addEventListener('click', () => {
      close({ notifyCancel: false });
      if (typeof onChooseAnother === 'function') onChooseAnother();
    });

    const connectBtn = el('button', 'vk-btn-primary', 'Connecter');
    connectBtn.type = 'button';
    connectBtn.id = 'btn-picker-connect';
    connectBtn.disabled = !candidates[selectedIndex];
    connectBtn.addEventListener('click', () => {
      const chosen = candidates[selectedIndex];
      if (!chosen) return;
      const port = chosen.port;
      close({ notifyCancel: false });
      if (typeof onSelectPort === 'function') onSelectPort(port);
    });

    footer.append(otherBtn, connectBtn);
    dialogEl.appendChild(footer);
  }

  function open(nextCandidates = []) {
    if (!dialogEl || !Array.isArray(nextCandidates) || nextCandidates.length === 0) return;
    candidates = nextCandidates.slice();
    selectedIndex = 0;
    render();
    if (!dialogEl.open) {
      dialogEl.showModal();
    }
  }

  return {
    open,
    close: () => close({ notifyCancel: false }),
    isOpen: () => Boolean(dialogEl?.open),
  };
}
