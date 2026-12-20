# VoiceKit Studio — Web Edition

<p align="center">
  <strong>Français</strong> · <a href="#english">English</a>
</p>

## Français

### Lancer l'application

👉 **[Ouvrir VoiceKit Studio — Web Edition](https://calmtechnology-ch.github.io/VoiceKit-Studio-Web/)**

**VoiceKit Studio** permet d'installer le firmware officiel, configurer le Wi-Fi, choisir un service IA (**Google Gemini** ou **OpenAI**), personnaliser un assistant vocal et explorer 5 applications interactives sur un **M5Stack CoreS3**, directement depuis votre navigateur Web — sans logiciel à installer.

### Prérequis

- **M5Stack CoreS3** (ESP32-S3) relié par un **câble USB-C de données**
- **Google Chrome** ou **Microsoft Edge** sur ordinateur (Web Serial API)
- Un réseau **Wi-Fi 2,4 GHz** et une clé API **Google Gemini** ou **OpenAI**

### Confidentialité et sécurité

- VoiceKit Studio est servi sous forme de fichiers statiques HTTPS.
- Votre mot de passe Wi-Fi et vos clés API sont transmis **uniquement par USB** directement à votre M5Stack CoreS3.
- Aucune donnée personnelle ni clé API n'est envoyée sur un serveur tiers ou stockée dans le navigateur.

### Contenu de ce dépôt

Ce dépôt héberge exclusivement la distribution Web publique de VoiceKit Studio dans le dossier `docs/` (publiée automatiquement via GitHub Pages). Les versions sont publiées à partir des versions validées de CalmTechnology.

---

<a id="english"></a>
## English

### Launch the application

👉 **[Open VoiceKit Studio — Web Edition](https://calmtechnology-ch.github.io/VoiceKit-Studio-Web/)**

**VoiceKit Studio** lets you install the official firmware, configure Wi-Fi, choose an AI provider (**Google Gemini** or **OpenAI**), customize a voice assistant, and explore 5 interactive applications on an **M5Stack CoreS3**, directly from your web browser—with no software to install.

### Requirements

- **M5Stack CoreS3** (ESP32-S3) connected with a **USB-C data cable**
- **Google Chrome** or **Microsoft Edge** on desktop (Web Serial API)
- A **2.4 GHz Wi-Fi** network and a **Google Gemini** or **OpenAI** API key

### Privacy & Security

- VoiceKit Studio is served as static HTTPS files.
- Your Wi-Fi password and API keys are sent **only over USB** directly to your M5Stack CoreS3.
- No personal credentials or API keys are sent to any third-party server or stored in the browser.

### Repository contents

This repository hosts the public static Web distribution of VoiceKit Studio in `docs/` (published via GitHub Pages). Releases are published from validated CalmTechnology builds.

---

## Licences / Licenses

- **VoiceKit Studio** : Licence MIT — voir [LICENSE](LICENSE).
- **Composants tiers / Third-party components** : voir [THIRD_PARTY_LICENSES.md](THIRD_PARTY_LICENSES.md) (notamment `esptool-js` sous licence Apache-2.0).