/**
 * Fenêtres informatives (Confidentialité & Aide connexion USB) — VoiceKit Studio v0.6.0.
 * - Langage clair, compréhensible par un utilisateur non développeur.
 * - Uniquement des affirmations vérifiées dans le code source.
 * - Construction DOM sûre (textContent uniquement, zéro innerHTML).
 */

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined && text !== null) node.textContent = String(text);
  return node;
}

function buildSection(title, paragraphs) {
  const section = el('section', 'vk-info-section');
  section.appendChild(el('h3', 'vk-info-section-title', title));
  for (const text of paragraphs) {
    section.appendChild(el('p', 'vk-info-text', text));
  }
  return section;
}

export function createInfoDialog({ dialogEl, isWebEdition = false } = {}) {
  function close() {
    if (dialogEl?.open) {
      dialogEl.close();
    }
  }

  function openDialog(title, sections, testId) {
    if (!dialogEl) return;
    dialogEl.replaceChildren();
    dialogEl.dataset.infoKind = testId;

    const header = el('div', 'vk-info-header');
    const h2 = el('h2', 'vk-dialog-title', title);
    h2.id = 'info-dialog-title';
    dialogEl.setAttribute('aria-labelledby', h2.id);

    const closeIcon = el('button', 'vk-info-close', '×');
    closeIcon.type = 'button';
    closeIcon.setAttribute('aria-label', 'Fermer');
    closeIcon.addEventListener('click', close);
    header.append(h2, closeIcon);

    const body = el('div', 'vk-info-body');
    for (const sec of sections) {
      body.appendChild(buildSection(sec.title, sec.paragraphs));
    }

    const footer = el('div', 'vk-info-footer');
    const closeBtn = el('button', 'vk-btn-primary vk-btn-sm', 'Fermer');
    closeBtn.type = 'button';
    closeBtn.id = 'btn-info-dialog-close';
    closeBtn.addEventListener('click', close);
    footer.appendChild(closeBtn);

    dialogEl.append(header, body, footer);

    if (!dialogEl.open && typeof dialogEl.showModal === 'function') {
      dialogEl.showModal();
    }
  }

  function openPrivacy() {
    const sections = [
      {
        title: 'Communication directe avec votre CoreS3',
        paragraphs: [
          "VoiceKit Studio communique directement avec votre CoreS3 par USB. Vos identifiants Wi-Fi et vos clés API sont transmis à votre appareil pour sa configuration. Les conversations vocales sont traitées par le service d'intelligence artificielle que vous avez choisi.",
        ],
      },
      {
        title: 'Autorisation USB dans le navigateur',
        paragraphs: [
          'Votre navigateur utilise l’interface Web Serial pour dialoguer avec le port USB de votre CoreS3. Aucune connexion USB ne se fait sans votre autorisation initiale explicite.',
          'Vous pouvez révoquer cette autorisation à tout moment depuis les paramètres de site de Google Chrome ou Microsoft Edge.',
        ],
      },
      {
        title: 'Identifiants Wi-Fi et clés API',
        paragraphs: [
          'Votre mot de passe Wi-Fi et vos clés API (Gemini ou OpenAI) sont envoyés directement à votre CoreS3 via le câble USB pour être enregistrés dans sa mémoire interne.',
          'VoiceKit Studio ne conserve aucun mot de passe ni aucune clé API dans le stockage du navigateur (localStorage / sessionStorage) et ne les transmet jamais au serveur hébergeant l’application.',
        ],
      },
      {
        title: 'Profils d’assistants personnalisés',
        paragraphs: [
          'Les profils personnalisés que vous créez sont enregistrés localement dans votre navigateur (sans aucun secret) et ne sont envoyés vers aucun serveur distant.',
          'Si vous passez de l’édition locale à l’édition Web, les données du navigateur étant isolées par adresse, utilisez les boutons Exporter / Importer un profil dans « Mon CoreS3 » pour transférer vos assistants.',
        ],
      },
      {
        title: 'Services d’intelligence artificielle et coûts éventuels',
        paragraphs: [
          'Lorsque vous parlez à votre CoreS3, celui-ci communique directement via Wi-Fi avec le fournisseur d’intelligence artificielle que vous avez configuré (Google Gemini ou OpenAI).',
          'L’utilisation de ces services relève de votre compte personnel auprès du fournisseur choisi et peut entraîner des frais selon leurs tarifs en vigueur. Aucun compte CalmTechnology n’est requis.',
        ],
      },
      {
        title: 'Hébergement du site et limites réelles',
        paragraphs: [
          isWebEdition
            ? 'Cette édition Web est hébergée sous forme de fichiers statiques HTTPS (sans serveur applicatif ni base de données, sans télémétrie ni cookie de suivi). Lors du chargement normal de la page, l’hébergeur (par exemple GitHub Pages) peut enregistrer des journaux techniques standards (adresse IP, navigateur, fichiers statiques demandés).'
            : 'En édition locale, l’application est servie directement depuis votre ordinateur (127.0.0.1) sans télémétrie ni cookie de suivi.',
          'Lors de l’installation du firmware depuis cette origine, les empreintes SHA-256 vérifient l’intégrité des fichiers contre toute corruption, mais ne remplacent pas une signature cryptographique indépendante tant que les binaires et leurs empreintes proviennent de la même origine.',
        ],
      },
    ];

    openDialog('Confidentialité et sécurité', sections, 'privacy');
  }

  function openUsbHelp() {
    const sections = [
      {
        title: 'Première connexion USB',
        paragraphs: [
          '1. Branchez votre M5Stack CoreS3 à votre ordinateur avec un câble USB-C de données.',
          '2. Ouvrez VoiceKit Studio dans Google Chrome ou Microsoft Edge (sur ordinateur).',
          '3. Cliquez sur « Connecter mon CoreS3 » et sélectionnez votre appareil dans la fenêtre proposée par le navigateur.',
          isWebEdition
            ? 'Si vous utilisiez déjà l’édition locale (127.0.0.1), une première autorisation USB est nécessaire sur cette nouvelle adresse Web. Ensuite, la reconnexion sera automatique.'
            : 'Cette autorisation n’est généralement demandée qu’une seule fois : lors des visites suivantes, votre CoreS3 sera reconnu automatiquement.',
        ],
      },
      {
        title: 'Si votre CoreS3 est neuf ou vierge',
        paragraphs: [
          'Cliquez sur « Installer ou récupérer VoiceKit » pour installer directement le firmware VoiceKit sur votre CoreS3 depuis le navigateur, sans logiciel supplémentaire.',
        ],
      },
      {
        title: 'En cas de port occupé ou non détecté',
        paragraphs: [
          'Fermez toute autre application utilisant le port série (autre onglet VoiceKit Studio, Arduino IDE, PlatformIO) et vérifiez que votre câble USB-C transporte bien les données (et pas uniquement la charge).',
        ],
      },
    ];

    openDialog('Aide — Connexion USB', sections, 'usb-help');
  }

  return {
    openPrivacy,
    openUsbHelp,
    close,
  };
}
