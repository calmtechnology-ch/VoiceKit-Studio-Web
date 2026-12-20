/**
 * Composant unique et stable de notification IA hors du flux (v0.7.3.1).
 *
 * - Monté dans une couche fixe (#vk-ai-notification) indépendante du flux et de renderAll().
 * - Zéro déplacement de mise en page (0 px), zéro flash, zéro animation répétée,
 *   zéro fenêtre modale, zéro disparition automatique, zéro prise de focus.
 * - Sur doublon d'incident avec rendu identique : aucune mutation DOM.
 * - Rendu strictement textuel (textContent, jamais innerHTML).
 * - Liens externes ouverts uniquement sur action explicite (target="_blank", rel="noopener noreferrer").
 */

export function createAiNotificationBanner({ container, onAction, onDismiss }) {
  let cardEl = null;
  let titleEl = null;
  let messageEl = null;
  let actionsEl = null;
  let dismissBtnEl = null;
  let lastRenderSignature = '';
  let currentIncidentKey = null;
  let currentActions = { primary: null, secondary: null };

  function ensureMounted() {
    if (!container || cardEl) return;

    container.setAttribute('translate', 'no');

    cardEl = document.createElement('div');
    cardEl.className = 'vk-ai-alert-card';
    cardEl.setAttribute('role', 'status');
    cardEl.setAttribute('aria-live', 'polite');
    cardEl.setAttribute('aria-atomic', 'true');

    const head = document.createElement('div');
    head.className = 'vk-ai-alert-head';

    const titleWrap = document.createElement('div');
    titleWrap.className = 'vk-ai-alert-title-wrap';

    const dot = document.createElement('span');
    dot.className = 'vk-ai-alert-dot';
    dot.setAttribute('aria-hidden', 'true');

    titleEl = document.createElement('strong');
    titleEl.className = 'vk-ai-alert-title';
    titleEl.id = 'vk-ai-alert-title';

    titleWrap.append(dot, titleEl);

    dismissBtnEl = document.createElement('button');
    dismissBtnEl.type = 'button';
    dismissBtnEl.id = 'vk-ai-alert-dismiss';
    dismissBtnEl.className = 'vk-ai-alert-close';
    dismissBtnEl.textContent = '×';
    dismissBtnEl.addEventListener('click', () => {
      if (typeof onDismiss === 'function') {
        onDismiss();
      }
    });

    head.append(titleWrap, dismissBtnEl);

    messageEl = document.createElement('p');
    messageEl.className = 'vk-ai-alert-message';
    messageEl.id = 'vk-ai-alert-message';

    actionsEl = document.createElement('div');
    actionsEl.className = 'vk-ai-alert-actions';

    cardEl.append(head, messageEl, actionsEl);
    container.replaceChildren(cardEl);
  }

  function buildActionNode(actionSpec, variantClass) {
    if (!actionSpec) return null;
    if (actionSpec.url) {
      const link = document.createElement('a');
      link.className = `vk-ai-alert-btn ${variantClass}`;
      link.href = actionSpec.url;
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      link.dataset.aiAction = actionSpec.id;
      link.textContent = actionSpec.label;
      return link;
    }
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `vk-ai-alert-btn ${variantClass}`;
    btn.dataset.aiAction = actionSpec.id;
    btn.textContent = actionSpec.label;
    btn.addEventListener('click', () => {
      if (typeof onAction === 'function') {
        onAction(actionSpec, btn);
      }
    });
    return btn;
  }

  function sync(incident, { english = false } = {}) {
    if (!container) return;

    const visible = Boolean(incident && !incident.dismissed && incident.bannerReady !== false && incident.copy);
    if (!visible) {
      if (!container.hidden) {
        container.hidden = true;
      }
      lastRenderSignature = '';
      currentIncidentKey = null;
      return;
    }

    ensureMounted();

    const copy = incident.copy;
    const tone = incident.blocking ? 'blocking' : 'warning';
    const signature = [
      incident.key,
      english ? 'en' : 'fr',
      tone,
      copy.title,
      copy.message,
      copy.primaryAction?.id || '',
      copy.primaryAction?.label || '',
      copy.primaryAction?.url || '',
      copy.secondaryAction?.id || '',
      copy.secondaryAction?.label || '',
      copy.dismissLabel || '',
    ].join('|');

    // Doublon strictement identique : aucune mutation DOM, aucune réinitialisation, aucun flash
    if (signature === lastRenderSignature && !container.hidden) {
      return;
    }

    lastRenderSignature = signature;
    currentIncidentKey = incident.key;
    currentActions = {
      primary: copy.primaryAction || null,
      secondary: copy.secondaryAction || null,
    };

    cardEl.dataset.tone = tone;
    cardEl.dataset.category = incident.category || 'unknown';
    cardEl.dataset.provider = incident.provider || 'unknown';

    if (titleEl.textContent !== copy.title) {
      titleEl.textContent = copy.title;
    }
    if (messageEl.textContent !== copy.message) {
      messageEl.textContent = copy.message;
    }

    const dismissLabel = copy.dismissLabel || (english ? 'Dismiss' : 'Fermer');
    dismissBtnEl.setAttribute('aria-label', dismissLabel);
    dismissBtnEl.title = dismissLabel;

    actionsEl.replaceChildren();
    const primaryNode = buildActionNode(currentActions.primary, 'vk-ai-alert-btn-primary');
    const secondaryNode = buildActionNode(currentActions.secondary, 'vk-ai-alert-btn-secondary');
    if (primaryNode) actionsEl.appendChild(primaryNode);
    if (secondaryNode) actionsEl.appendChild(secondaryNode);

    if (container.hidden) {
      container.hidden = false;
    }
  }

  function getCurrentIncidentKey() {
    return currentIncidentKey;
  }

  return {
    sync,
    getCurrentIncidentKey,
  };
}
