/**
 * Éditeur contextuel (<dialog>) générique du moteur de phrases interactives.
 * - S'ouvre près du mot cliqué et reste borné dans la fenêtre du navigateur
 * - Supporte : select, voice (avec filtre de genre), text, textarea (compteur),
 *   range, number, boolean
 * - Navigation au clavier, fermeture Échap, annulation sans modification,
 *   restauration du focus après fermeture
 * - Construction stricte via API DOM (aucune injection HTML)
 */

import { GENDER_LABELS, formatGenderSingle, formatVoiceDisplayName } from './capabilityResolver.js';

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined && text !== null) node.textContent = String(text);
  return node;
}

export function createFieldEditor(dialogEl) {
  let restoreFocusEl = null;
  let activeCloseHandler = null;

  function ensureStructure() {
    if (!dialogEl) return null;
    let titleEl = dialogEl.querySelector('.vk-dialog-title');
    let hintEl = dialogEl.querySelector('.vk-dialog-hint');
    let bodyEl = dialogEl.querySelector('.vk-dialog-body');
    if (!titleEl || !bodyEl) {
      dialogEl.replaceChildren();
      titleEl = el('h2', 'vk-dialog-title');
      titleEl.id = 'vk-dialog-title';
      hintEl = el('p', 'vk-dialog-hint');
      bodyEl = el('div', 'vk-dialog-body');
      dialogEl.setAttribute('aria-labelledby', 'vk-dialog-title');
      dialogEl.append(titleEl, hintEl, bodyEl);
    }
    return { titleEl, hintEl, bodyEl };
  }

  function closeEditor(restoreFocus = true) {
    if (dialogEl?.open) {
      dialogEl.close();
    }
    const target = restoreFocusEl;
    restoreFocusEl = null;
    if (restoreFocus && target && typeof target.focus === 'function') {
      requestAnimationFrame(() => {
        if (document.contains(target)) {
          target.focus({ preventScroll: true });
        }
      });
    }
  }

  if (dialogEl) {
    dialogEl.addEventListener('click', (e) => {
      if (e.target === dialogEl) {
        closeEditor(true);
      }
    });
    dialogEl.addEventListener('cancel', () => {
      // Échap ferme nativement la dialog ; on restaure simplement le focus
      const target = restoreFocusEl;
      restoreFocusEl = null;
      if (target && typeof target.focus === 'function') {
        requestAnimationFrame(() => {
          if (document.contains(target)) target.focus({ preventScroll: true });
        });
      }
    });
  }

  function positionNearAnchor(anchorEl) {
    if (!dialogEl || !anchorEl || typeof anchorEl.getBoundingClientRect !== 'function') return;
    const rect = anchorEl.getBoundingClientRect();
    const margin = 10;
    const dlgWidth = dialogEl.offsetWidth || 330;
    const dlgHeight = dialogEl.offsetHeight || 260;

    let left = rect.left;
    let top = rect.bottom + 8;

    if (left + dlgWidth > window.innerWidth - margin) {
      left = window.innerWidth - dlgWidth - margin;
    }
    if (left < margin) left = margin;

    if (top + dlgHeight > window.innerHeight - margin) {
      const aboveTop = rect.top - dlgHeight - 8;
      top = aboveTop >= margin ? aboveTop : Math.max(margin, window.innerHeight - dlgHeight - margin);
    }
    if (top < margin) top = margin;

    dialogEl.style.left = `${Math.round(left)}px`;
    dialogEl.style.top = `${Math.round(top)}px`;
  }

  function open(spec, anchorEl) {
    if (!dialogEl || !spec) return;
    const parts = ensureStructure();
    if (!parts) return;

    const { titleEl, hintEl, bodyEl } = parts;
    restoreFocusEl = anchorEl || document.activeElement;
    activeCloseHandler = null;

    dialogEl.classList.toggle('vk-dialog-wide', spec.type === 'textarea' || spec.type === 'voice');
    titleEl.textContent = spec.label || 'Modifier';
    if (spec.hint) {
      hintEl.textContent = spec.hint;
      hintEl.hidden = false;
    } else {
      hintEl.textContent = '';
      hintEl.hidden = true;
    }
    bodyEl.replaceChildren();

    const commit = (val) => {
      if (typeof spec.onCommit === 'function') {
        spec.onCommit(val);
      }
      closeEditor(true);
    };

    if (spec.type === 'select' || spec.type === 'boolean') {
      const options = Array.isArray(spec.options) ? spec.options : [];
      if (options.length === 0) {
        const isEn = typeof document !== 'undefined' && document.documentElement?.lang === 'en';
        const emptyMsg =
          spec.emptyMessage ||
          (isEn
            ? 'No options are currently available for this field.'
            : 'Aucune option n’est actuellement disponible pour ce champ.');
        bodyEl.append(el('p', 'vk-dialog-empty', emptyMsg));
      } else {
        const list = el('div', 'vk-dialog-list');
        options.forEach((opt) => {
          const isDisabled = opt.available === false;
          const isSelected = opt.value === spec.value;
          const btn = el('button', 'vk-dialog-option');
          btn.type = 'button';
          btn.setAttribute('aria-pressed', String(isSelected));
          if (isDisabled) {
            btn.disabled = true;
            btn.classList.add('is-unavailable');
          }
          const mainRow = el('span', 'vk-opt-main');
          if (spec.showCheckmark) {
            const check = el('span', 'vk-opt-check', isSelected ? '✓' : '');
            check.setAttribute('aria-hidden', 'true');
            mainRow.append(check);
          }
          mainRow.append(el('span', 'vk-opt-label', opt.label));
          btn.append(mainRow);
          const subText = isDisabled ? opt.reason || 'Indisponible' : opt.description || opt.reason || '';
          if (subText) {
            btn.append(el('small', spec.showCheckmark ? 'vk-opt-sub with-indent' : 'vk-opt-sub', subText));
          }
          if (!isDisabled) {
            btn.addEventListener('click', () => commit(opt.value));
          }
          list.append(btn);
        });
        bodyEl.append(list);
      }
      if (spec.footerAction && typeof spec.footerAction.onClick === 'function') {
        bodyEl.append(el('div', 'vk-dialog-divider'));
        const createBtn = el('button', 'vk-dialog-create-btn', spec.footerAction.label || '+ Créer');
        createBtn.type = 'button';
        createBtn.addEventListener('click', () => {
          closeEditor(false);
          spec.footerAction.onClick();
        });
        bodyEl.append(createBtn);
      }
    } else if (spec.type === 'voice') {
      const voices = Array.isArray(spec.options) ? spec.options : [];
      if (voices.length === 0) {
        const isEn = typeof document !== 'undefined' && document.documentElement?.lang === 'en';
        const emptyMsg =
          spec.emptyMessage ||
          (isEn
            ? 'No voices are currently available for this provider.'
            : 'Aucune voix n’est actuellement disponible pour ce fournisseur.');
        bodyEl.append(el('p', 'vk-dialog-empty', emptyMsg));
      } else {
        let genderFilter = 'all';

        const pillsWrap = el('div', 'vk-dialog-pills');
        const listWrap = el('div', 'vk-dialog-list vk-dialog-scroll');

        function renderVoiceList() {
          pillsWrap.replaceChildren();
          ['all', 'feminine', 'masculine', 'neutral'].forEach((g) => {
            const pBtn = el('button', 'vk-pill-btn', GENDER_LABELS[g]);
            pBtn.type = 'button';
            pBtn.setAttribute('aria-pressed', String(genderFilter === g));
            pBtn.addEventListener('click', () => {
              genderFilter = g;
              renderVoiceList();
            });
            pillsWrap.append(pBtn);
          });

          listWrap.replaceChildren();
          const filtered = genderFilter === 'all' ? voices : voices.filter((v) => v.gender === genderFilter);
          filtered.forEach((v) => {
            const btn = el('button', 'vk-dialog-option');
            btn.type = 'button';
            btn.setAttribute('aria-pressed', String(v.id === spec.value));

            const topRow = el('span', 'vk-opt-row');
            topRow.append(el('span', 'vk-opt-label', formatVoiceDisplayName(v.id)));
            topRow.append(el('span', 'vk-opt-tag', formatGenderSingle(v.gender)));
            btn.append(topRow);

            if (v.description) {
              btn.append(el('small', 'vk-opt-sub', v.description));
            }
            btn.addEventListener('click', () => commit(v.id));
            listWrap.append(btn);
          });
        }

        renderVoiceList();
        bodyEl.append(pillsWrap, listWrap);
      }
    } else if (spec.type === 'range') {
      const form = el('form', 'vk-dialog-form');
      const min = spec.min ?? 0;
      const max = spec.max ?? 100;
      const step = spec.step ?? 1;
      const fmt = typeof spec.formatValue === 'function' ? spec.formatValue : (v) => `${v}`;

      const valueDisplay = el('div', 'vk-range-readout', fmt(spec.value));
      const input = el('input', 'vk-range-input');
      input.type = 'range';
      input.min = String(min);
      input.max = String(max);
      input.step = String(step);
      input.value = String(spec.value);
      input.setAttribute('aria-label', spec.label || 'Valeur');

      input.addEventListener('input', () => {
        const num = Number(input.value);
        valueDisplay.textContent = fmt(num);
        if (typeof spec.onLiveInput === 'function') {
          spec.onLiveInput(num);
        }
      });

      const boundsRow = el('div', 'vk-range-bounds');
      boundsRow.append(el('span', '', fmt(min)), el('span', '', fmt(max)));

      const actions = el('div', 'vk-dialog-actions');
      const okBtn = el('button', 'vk-btn-primary', 'Valider');
      okBtn.type = 'submit';
      actions.append(okBtn);

      form.append(valueDisplay, input, boundsRow, actions);
      form.addEventListener('submit', (e) => {
        e.preventDefault();
        commit(Number(input.value));
      });
      bodyEl.append(form);
    } else if (spec.type === 'number') {
      const form = el('form', 'vk-dialog-form');
      const input = el('input', 'vk-text-input');
      input.type = 'number';
      if (spec.min !== undefined) input.min = String(spec.min);
      if (spec.max !== undefined) input.max = String(spec.max);
      if (spec.step !== undefined) input.step = String(spec.step);
      input.value = String(spec.value ?? '');
      input.required = true;
      input.setAttribute('aria-label', spec.label || 'Valeur');

      const errorEl = el('div', 'vk-dialog-error');
      const actions = el('div', 'vk-dialog-actions');
      const okBtn = el('button', 'vk-btn-primary', 'Valider');
      okBtn.type = 'submit';
      actions.append(okBtn);

      form.append(input, errorEl, actions);
      form.addEventListener('submit', (e) => {
        e.preventDefault();
        const num = Math.round(Number(input.value));
        if (!Number.isFinite(num)) {
          errorEl.textContent = 'Valeur numérique invalide.';
          return;
        }
        if (spec.min !== undefined && num < spec.min) {
          errorEl.textContent = `Minimum autorisé : ${spec.min}.`;
          return;
        }
        if (spec.max !== undefined && num > spec.max) {
          errorEl.textContent = `Maximum autorisé : ${spec.max}.`;
          return;
        }
        commit(num);
      });
      bodyEl.append(form);
    } else if (spec.type === 'text-input' || spec.type === 'textarea') {
      const form = el('form', 'vk-dialog-form');
      const isArea = spec.type === 'textarea';
      const maxLen = spec.maxLength || (isArea ? 1500 : 128);
      const input = el(isArea ? 'textarea' : 'input', isArea ? 'vk-textarea-input' : 'vk-text-input');
      if (!isArea) input.type = 'text';
      if (isArea) input.rows = 6;
      input.maxLength = maxLen;
      input.value = String(spec.value ?? '');
      if (spec.placeholder) input.placeholder = spec.placeholder;
      if (spec.required) input.required = true;
      input.setAttribute('aria-label', spec.label || 'Texte');

      const counter = el('div', 'vk-char-counter');
      const updateCounter = () => {
        const len = input.value.length;
        counter.textContent = `${len} / ${maxLen} caractères`;
        counter.classList.toggle('is-limit', len >= maxLen);
      };
      updateCounter();
      input.addEventListener('input', updateCounter);

      const errorEl = el('div', 'vk-dialog-error');
      const actions = el('div', 'vk-dialog-actions');
      const okBtn = el('button', 'vk-btn-primary', 'Valider');
      okBtn.type = 'submit';
      actions.append(okBtn);

      if (spec.allowEmpty) {
        const clearBtn = el('button', 'vk-btn-ghost', 'Effacer');
        clearBtn.type = 'button';
        clearBtn.addEventListener('click', () => commit(''));
        actions.append(clearBtn);
      }

      form.append(input, counter, errorEl, actions);
      form.addEventListener('submit', (e) => {
        e.preventDefault();
        const trimmed = input.value.trim();
        if (spec.required && !trimmed) {
          errorEl.textContent = 'Ce champ ne peut pas être vide.';
          return;
        }
        if (trimmed.length > maxLen) {
          errorEl.textContent = `Limite de ${maxLen} caractères dépassée.`;
          return;
        }
        commit(trimmed);
      });
      bodyEl.append(form);
    }

    const cancelBtn = el('button', 'vk-dialog-cancel', 'Annuler');
    cancelBtn.type = 'button';
    cancelBtn.addEventListener('click', () => closeEditor(true));
    bodyEl.append(cancelBtn);

    if (dialogEl.open) dialogEl.close();
    dialogEl.showModal();
    positionNearAnchor(anchorEl);

    // Focus pertinent à l'ouverture
    const focusTarget =
      bodyEl.querySelector('textarea, input, button[aria-pressed="true"], button:not(:disabled)') || cancelBtn;
    if (focusTarget && typeof focusTarget.focus === 'function') {
      focusTarget.focus({ preventScroll: true });
    }
  }

  function openConfirm({ title, message, confirmLabel = 'Confirmer', cancelLabel = 'Annuler', onConfirm }, anchorEl) {
    if (!dialogEl) return;
    const parts = ensureStructure();
    if (!parts) return;

    const { titleEl, hintEl, bodyEl } = parts;
    restoreFocusEl = anchorEl || document.activeElement;
    dialogEl.classList.remove('vk-dialog-wide');
    titleEl.textContent = title || 'Confirmation';
    hintEl.textContent = '';
    hintEl.hidden = true;
    bodyEl.replaceChildren();

    bodyEl.append(el('p', 'vk-confirm-msg', message || ''));

    const actions = el('div', 'vk-dialog-actions');
    const confirmBtn = el('button', 'vk-btn-primary', confirmLabel);
    confirmBtn.type = 'button';
    confirmBtn.addEventListener('click', () => {
      closeEditor(true);
      if (typeof onConfirm === 'function') onConfirm();
    });

    const cancelBtn = el('button', 'vk-btn-ghost', cancelLabel);
    cancelBtn.type = 'button';
    cancelBtn.addEventListener('click', () => closeEditor(true));

    actions.append(confirmBtn, cancelBtn);
    bodyEl.append(actions);

    if (dialogEl.open) dialogEl.close();
    dialogEl.showModal();
    positionNearAnchor(anchorEl);
    confirmBtn.focus({ preventScroll: true });
  }

  function openHelp({ title, summary, more }, anchorEl) {
    if (!dialogEl) return;
    const parts = ensureStructure();
    if (!parts) return;

    const { titleEl, hintEl, bodyEl } = parts;
    restoreFocusEl = anchorEl || document.activeElement;
    dialogEl.classList.toggle('vk-dialog-wide', Boolean(more));
    titleEl.textContent = title || 'Aide';
    hintEl.textContent = '';
    hintEl.hidden = true;
    bodyEl.replaceChildren();

    if (summary) {
      bodyEl.append(el('p', 'vk-help-text', summary));
    }

    if (more) {
      const details = el('details', 'vk-help-more');
      details.append(el('summary', '', 'En savoir plus'));
      const paragraphs = Array.isArray(more) ? more : [more];
      paragraphs.forEach((line) => details.append(el('p', '', line)));
      bodyEl.append(details);
    }

    const closeBtn = el('button', 'vk-dialog-cancel', 'Fermer');
    closeBtn.type = 'button';
    closeBtn.addEventListener('click', () => closeEditor(true));
    bodyEl.append(closeBtn);

    if (dialogEl.open) dialogEl.close();
    dialogEl.showModal();
    positionNearAnchor(anchorEl);
    closeBtn.focus({ preventScroll: true });
  }

  function openProfileForm(
    { title, hint, initialName = '', initialDescription = '', submitLabel = 'Créer le profil', onSubmit },
    anchorEl
  ) {
    if (!dialogEl) return;
    const parts = ensureStructure();
    if (!parts) return;

    const { titleEl, hintEl, bodyEl } = parts;
    restoreFocusEl = anchorEl || document.activeElement;
    dialogEl.classList.add('vk-dialog-wide');
    titleEl.textContent = title || 'Créer un profil sur ce PC';
    if (hint) {
      hintEl.textContent = hint;
      hintEl.hidden = false;
    } else {
      hintEl.textContent = '';
      hintEl.hidden = true;
    }
    bodyEl.replaceChildren();

    const form = el('form', 'vk-dialog-form');

    const nameLabel = el('label', 'vk-opt-sub', 'Nom du profil');
    const nameInput = el('input', 'vk-text-input');
    nameInput.type = 'text';
    nameInput.maxLength = 64;
    nameInput.required = true;
    nameInput.placeholder = 'Ex. Mon professeur d’italien, Mon spécialiste ESP32…';
    nameInput.value = initialName;

    const descLabel = el('label', 'vk-opt-sub', 'Courte description (optionnelle)');
    const descInput = el('input', 'vk-text-input');
    descInput.type = 'text';
    descInput.maxLength = 128;
    descInput.placeholder = 'Ex. M’aide à pratiquer l’italien au quotidien';
    descInput.value = initialDescription;

    const errorEl = el('div', 'vk-dialog-error');
    const actions = el('div', 'vk-dialog-actions');
    const okBtn = el('button', 'vk-btn-primary', submitLabel);
    okBtn.type = 'submit';
    const cancelBtn = el('button', 'vk-btn-ghost', 'Annuler');
    cancelBtn.type = 'button';
    cancelBtn.addEventListener('click', () => closeEditor(true));
    actions.append(okBtn, cancelBtn);

    form.append(nameLabel, nameInput, descLabel, descInput, errorEl, actions);
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      const name = nameInput.value.trim();
      const description = descInput.value.trim();
      if (!name) {
        errorEl.textContent = 'Indique un nom pour ce profil.';
        return;
      }
      if (typeof onSubmit === 'function') {
        const err = onSubmit({ name, description });
        if (err) {
          errorEl.textContent = err;
          return;
        }
      }
      closeEditor(true);
    });

    bodyEl.append(form);
    if (dialogEl.open) dialogEl.close();
    dialogEl.showModal();
    positionNearAnchor(anchorEl);
    nameInput.focus({ preventScroll: true });
  }

  return {
    open,
    openConfirm,
    openHelp,
    openProfileForm,
    close: closeEditor,
  };
}
