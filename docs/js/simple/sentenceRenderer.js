/**
 * Moteur générique de rendu de phrases interactives.
 * - Évaluation déclarative pure (testable sans DOM)
 * - Construction stricte via API DOM (aucune injection HTML de données utilisateur/CoreS3)
 * - Supporte : text, break, select, voice, text-input, textarea, range, number,
 *   boolean, action, readonly, unavailable, conditional
 */

const SVG_NS = 'http://www.w3.org/2000/svg';

function createSpeakerIcon() {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '2');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  svg.setAttribute('aria-hidden', 'true');

  const path = document.createElementNS(SVG_NS, 'path');
  path.setAttribute('d', 'M3 9h4l5-5v16l-5-5H3zM16 8q4 4 0 8M19 4q8 8 0 16');
  svg.appendChild(path);
  return svg;
}

/**
 * Aplatit et résout les jetons conditionnels et dynamiques en une liste pure de nœuds.
 */
export function evaluateSentenceTokens(tokens, state, caps) {
  const resolved = [];
  for (const token of tokens || []) {
    if (!token) continue;
    if (token.type === 'conditional') {
      const ok = typeof token.when === 'function' ? Boolean(token.when(state, caps)) : Boolean(token.when);
      if (ok && Array.isArray(token.tokens)) {
        resolved.push(...evaluateSentenceTokens(token.tokens, state, caps));
      }
      continue;
    }
    if (token.type === 'text') {
      const text = typeof token.value === 'function' ? token.value(state, caps) : token.value;
      if (text !== undefined && text !== null && String(text).length > 0) {
        resolved.push({ type: 'text', text: String(text) });
      }
      continue;
    }
    if (token.type === 'break') {
      resolved.push({ type: 'break' });
      continue;
    }
    if (token.type === 'readonly') {
      const text = typeof token.getDisplay === 'function' ? token.getDisplay(state, caps) : String(token.value ?? '—');
      const tone = typeof token.getTone === 'function' ? token.getTone(state, caps) : token.tone || 'neutral';
      resolved.push({
        type: 'readonly',
        label: token.label || '',
        text,
        tone,
      });
      continue;
    }
    if (token.type === 'unavailable') {
      const text = typeof token.getDisplay === 'function' ? token.getDisplay(state, caps) : String(token.value ?? '');
      resolved.push({
        type: 'unavailable',
        label: token.label || '',
        text,
        reason: token.reason || 'Non disponible avec cette version du firmware.',
      });
      continue;
    }
    if (token.type === 'action') {
      const disabled = typeof token.isDisabled === 'function' ? Boolean(token.isDisabled(state, caps)) : Boolean(token.disabled);
      const active = typeof token.isActive === 'function' ? Boolean(token.isActive(state, caps)) : false;
      const title = typeof token.getTitle === 'function' ? token.getTitle(state, caps) : token.title || token.label || '';
      resolved.push({
        type: 'action',
        action: token.action,
        icon: token.icon || '',
        label: token.label || '',
        title,
        disabled,
        active,
      });
      continue;
    }

    // Paramètre interactif modifiable
    const displayText =
      typeof token.getDisplay === 'function' ? token.getDisplay(state, caps) : String(token.getValue?.(state, caps) ?? '');
    resolved.push({
      ...token,
      displayText,
      isInteractive: true,
    });
  }
  return resolved;
}

/**
 * Résout un descripteur de champ interactif en spécification prête pour fieldEditor.open(spec, anchorEl).
 * Évalue les accesseurs dynamiques avec (state, caps) tout en préservant les propriétés statiques,
 * les valeurs false / 0 / chaîne vide et le callback onCommit.
 */
export function resolveFieldEditorSpec(item, { state, caps, onCommit } = {}) {
  if (!item || typeof item !== 'object') return null;
  const value = typeof item.getValue === 'function' ? item.getValue(state, caps) : item.value;
  const options = typeof item.getOptions === 'function' ? item.getOptions(state, caps) : item.options;
  const maxLength = typeof item.getMaxLength === 'function' ? item.getMaxLength(state, caps) : item.maxLength;
  const hint = typeof item.getHint === 'function' ? item.getHint(state, caps) : item.hint;
  return {
    ...item,
    value,
    options,
    maxLength,
    hint,
    onCommit: typeof onCommit === 'function' ? onCommit : item.onCommit,
  };
}

/**
 * Rend les jetons dans un conteneur DOM en utilisant exclusivement les API DOM.
 */
export function renderSentence(container, tokens, { state, caps, onEdit, onAction }) {
  if (!container) return [];
  const evaluated = evaluateSentenceTokens(tokens, state, caps);
  const fragment = document.createDocumentFragment();

  for (const item of evaluated) {
    if (item.type === 'text') {
      fragment.appendChild(document.createTextNode(item.text));
      continue;
    }
    if (item.type === 'break') {
      fragment.appendChild(document.createElement('br'));
      continue;
    }
    if (item.type === 'readonly') {
      const span = document.createElement('span');
      span.className = `vk-readonly tone-${item.tone || 'neutral'}`;
      if (item.label) span.title = item.label;
      span.textContent = item.text;
      fragment.appendChild(span);
      continue;
    }
    if (item.type === 'unavailable') {
      const span = document.createElement('span');
      span.className = 'vk-unavailable';
      span.title = item.reason;
      span.textContent = item.text;
      fragment.appendChild(span);
      continue;
    }
    if (item.type === 'action') {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = item.icon === 'speaker' ? 'vk-inline-speaker' : 'vk-inline-action';
      if (item.active) btn.classList.add('is-active');
      btn.disabled = item.disabled;
      btn.title = item.title;
      btn.setAttribute('aria-label', item.title || item.label);
      btn.dataset.inlineAction = item.action;
      if (item.icon === 'speaker') {
        btn.appendChild(createSpeakerIcon());
      } else {
        btn.textContent = item.label;
      }
      btn.addEventListener('click', () => {
        if (typeof onAction === 'function') onAction(item.action, btn);
      });
      fragment.appendChild(btn);
      continue;
    }

    // Paramètre modifiable (.vk-field)
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'vk-field';
    if (item.field) btn.dataset.field = item.field;
    btn.title = item.label || '';
    btn.setAttribute('aria-label', item.label ? `${item.label} : ${item.displayText}` : item.displayText);
    btn.textContent = item.displayText;
    btn.addEventListener('click', () => {
      if (typeof onEdit === 'function') onEdit(item, btn);
    });
    fragment.appendChild(btn);
  }

  container.replaceChildren(fragment);
  return evaluated;
}
