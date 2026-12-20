/**
 * Dictionnaire bilingue structuré (FR / EN) pour les exemples interactifs
 * et le panneau « Voir le code » — VoiceKit Studio v0.7.1.
 */

export const EXAMPLES_I18N = Object.freeze({
  fr: {
    'catalog.title': 'Applications',
    'catalog.subtitle':
      'Découvrez les possibilités de VoiceKit. Choisissez une application et essayez-la directement sur votre CoreS3.',
    'catalog.badge.active': 'Active sur le CoreS3',
    'catalog.badge.preview': 'Essai en cours',
    'catalog.badge.tryMode': 'Mode Essayer',
    'catalog.badge.autonomous': 'Autonome sur CoreS3',
    'catalog.action.try': 'Essayer',
    'catalog.action.discover': 'Découvrir',
    'catalog.action.openAssistant': 'Ouvrir Mon assistant',
    'catalog.action.viewCode': 'Voir le code',
    'catalog.action.back': '← Retour aux applications',
    'catalog.compat.banner':
      'Votre CoreS3 utilise le firmware v{version}. Certaines démonstrations interactives (dictée STT, commandes vocales) nécessitent le firmware v0.5.1.',
    'catalog.compat.updateBtn': 'Mettre à jour le firmware',

    'section.discover': 'Découvrir',
    'section.try': 'Essayer',
    'section.understand': 'Comprendre',
    'section.code': 'Voir le code',
    'section.understand.toggle': 'Comprendre comment cela fonctionne',

    // Application 1 — TTS
    'tts.promptPrefix': 'Je souhaite faire prononcer à mon CoreS3 :',
    'tts.defaultText': 'Bonjour, je suis votre assistant vocal.',
    'tts.placeholder': 'Saisissez le texte à prononcer par votre CoreS3...',
    'tts.usingProvider': 'En utilisant',
    'tts.withVoice': 'Avec la voix',
    'tts.inLanguage': 'En',
    'tts.withVolume': 'Avec un volume de',
    'tts.action.listen': 'Écouter',
    'tts.action.stop': 'STOP',
    'tts.action.reset': 'Réinitialiser',
    'tts.status.idle': 'Prêt à prononcer votre texte sur le haut-parleur du CoreS3.',
    'tts.status.preparing': 'Application des paramètres vocaux sur le CoreS3...',
    'tts.status.reconnecting': 'Préparation de la voix…',
    'tts.status.waiting': 'Démarrage de la lecture vocale sur le CoreS3...',
    'tts.status.speaking': 'Lecture vocale en cours sur le haut-parleur du CoreS3...',
    'tts.status.done': 'Lecture terminée. Vous pouvez relancer immédiatement.',
    'tts.status.stopped': 'Lecture interrompue.',
    'tts.status.uncertain':
      'Impossible de confirmer la fin de lecture sur le CoreS3. Vous pouvez cliquer sur STOP ou relancer Écouter.',
    'tts.error.empty': 'Veuillez saisir un texte à faire prononcer.',
    'tts.error.disconnected': 'Connectez votre CoreS3 en USB pour écouter la synthèse vocale.',
    'tts.error.noKey': 'Aucune clé API n’est configurée sur le CoreS3 pour ce fournisseur.',
    'tts.error.wifiDisconnected': 'Le CoreS3 n’est pas connecté au Wi-Fi. Vérifiez la connexion réseau avant d’écouter.',
    'tts.error.invalidProvider': 'Le fournisseur vocal sélectionné est invalide.',
    'tts.error.sessionNotReady':
      'La session vocale n’est pas encore prête sur le CoreS3. Vous pouvez réessayer dans un instant.',
    'tts.error.failed': 'Impossible de lancer la synthèse vocale sur le CoreS3.',
    'tts.error.startUncertain':
      'Le démarrage vocal n’a pas été confirmé par le CoreS3. Vous pouvez cliquer sur STOP ou relancer Écouter.',
    'tts.error.finishUncertain':
      'Impossible de confirmer la fin de lecture sur le CoreS3. Vous pouvez cliquer sur STOP ou relancer Écouter.',
    'editor.noOptions': 'Aucune option disponible pour le moment. Fermez cette fenêtre pour revenir à la configuration.',

    // Application 2 — STT
    'stt.dictateIn': 'Je souhaite dicter un texte en',
    'stt.usingService': 'J’utilise le service',
    'stt.maxDurationPrefix': 'La durée maximale d’enregistrement est de',
    'stt.seconds': 'secondes',
    'stt.action.speak': 'Parler',
    'stt.action.finish': 'Terminer',
    'stt.action.cancel': 'Annuler',
    'stt.action.copy': 'Copier le texte',
    'stt.action.clear': 'Effacer',
    'stt.copied': 'Transcription copiée dans le presse-papiers.',
    'stt.levelLabel': 'Niveau sonore (micro CoreS3)',
    'stt.resultLabel': 'Transcription reçue du CoreS3',
    'stt.resultPlaceholder': 'Appuyez sur Parler et dictez votre phrase dans le microphone du CoreS3.',
    'stt.status.idle': 'Prêt — utilise exclusivement le microphone intégré du M5Stack CoreS3.',
    'stt.status.listening': 'Écoute active sur le microphone du CoreS3... Parlez puis cliquez sur Terminer.',
    'stt.status.transcribing': 'Transcription en cours par le service vocal...',
    'stt.status.done': 'Transcription reçue. Vous pouvez dicter une nouvelle phrase immédiatement.',
    'stt.status.silence': 'Aucune parole détectée : l’enregistrement silencieux a été rejeté localement.',
    'stt.status.cancelled': 'Enregistrement annulé.',
    'stt.status.firmwareRequired':
      'La dictée STT interactive nécessite le firmware CoreS3 v0.5.1 ou supérieur.',
    'stt.hardwareNote':
      'Capture réalisée par le véritable microphone ES7210 du CoreS3 (jamais par le micro du PC ni par le navigateur).',

    // Application 3 — Personal Assistant
    'assistant.openMain': 'Ouvrir Mon assistant',
    'assistant.activate': 'Activer sur mon CoreS3',
    'assistant.alreadyActive': 'Assistant personnel déjà actif sur votre CoreS3.',
    'assistant.summary':
      'Votre assistant personnel utilise l’onglet Mon assistant pour configurer le nom, la voix, la langue, la personnalité, les instructions, le volume et les profils.',
    'assistant.currentConfig': 'Configuration active :',

    // Application 4 — Voice Commands
    'cmd.action.speak': 'Dire une commande',
    'cmd.action.finish': 'Terminer',
    'cmd.action.cancel': 'Annuler',
    'cmd.availableTitle': 'Commandes autorisées (liste fermée)',
    'cmd.networkNote':
      'La reconnaissance vocale (STT) utilise Internet (Gemini ou OpenAI). La correspondance et l’exécution sur l’écran et le haut-parleur du CoreS3 sont 100 % locales et sécurisées.',
    'cmd.heardLabel': 'J’ai entendu',
    'cmd.recognizedLabel': 'Commande reconnue',
    'cmd.paramLabel': 'Paramètre',
    'cmd.resultLabel': 'Résultat',
    'cmd.noneYet': 'Aucune commande exécutée pour le moment.',
    'cmd.unknown': 'Commande non reconnue — aucune action exécutée.',
    'cmd.silence': 'Aucune parole détectée (silence rejeté).',
    'cmd.status.idle': 'Appuyez sur Dire une commande puis prononcez une des commandes ci-dessous.',
    'cmd.status.listening': 'Écoute de votre commande sur le microphone du CoreS3...',
    'cmd.status.processing': 'Reconnaissance et exécution locale sur le CoreS3...',
    'cmd.status.firmwareRequired':
      'Les commandes vocales interactives nécessitent le firmware CoreS3 v0.5.1 ou supérieur.',

    // Application 5 — Quiz
    'quiz.modeNote': 'Application autonome avec interface tactile, synthèse vocale et calcul de score sur le CoreS3.',

    // Code Viewer Dialog (v0.7.2 — Export PlatformIO autonome)
    'code.title': 'Voir le code',
    'code.close': 'Fermer',
    'code.closeAria': 'Fermer la fenêtre du projet',
    'code.projectHeading': 'Votre projet',
    'code.targetBoard': 'Carte',
    'code.targetFramework': 'Environnement',
    'code.targetLibrary': 'Bibliothèque',
    'code.downloadZip': 'Télécharger le projet PlatformIO (.zip)',
    'code.downloading': 'Préparation de l’archive…',
    'code.downloadStarted': 'Téléchargement de {archive} lancé.',
    'code.downloadError': 'Impossible de générer l’archive ZIP. Vous pouvez réessayer.',
    'code.archiveLabel': 'Archive :',
    'code.secretsIncluded': 'Inclut include/secrets.example.h — aucune clé personnelle n’est exportée.',
    'code.section.howToUse': 'Comment utiliser ce projet ?',
    'code.section.howItWorks': 'Comment fonctionne le programme ?',
    'code.section.exploreSource': 'Explorer le code source',
    'code.fileSelectLabel': 'Fichier du projet',
    'code.copy': 'Copier ce fichier',
    'code.copied': 'Fichier copié !',
    'code.copyFailed': 'Impossible de copier ce fichier.',
    'code.download': 'Télécharger le projet PlatformIO (.zip)',
    'code.downloadSecrets': 'Télécharger secrets.example.h',
    'code.github': 'Exemple de référence sur GitHub',
    'code.githubNote': 'L’exemple GitHub est générique ; votre archive inclut vos paramètres Studio.',
    'code.prerequisites': 'Prérequis',
    'code.libraries': 'Bibliothèques nécessaires',
    'code.functions': 'Comment fonctionne le programme ?',
    'code.sourceOrigin.official': 'Basé sur l’exemple officiel VoiceKit',
    'code.sourceOrigin.adapted': 'Projet autonome prêt pour PlatformIO sur CoreS3',
    'code.securityNote':
      'Aucune clé API ni mot de passe Wi-Fi personnel n’est inclus dans ce projet. Utilisez include/secrets.h en local.',
    'code.liveParamsBadge': 'Paramètres actuels reflétés dans le projet',
  },

  en: {
    'catalog.title': 'Applications',
    'catalog.subtitle':
      'Discover what VoiceKit can do. Choose an application and try it directly on your CoreS3.',
    'catalog.badge.active': 'Active on CoreS3',
    'catalog.badge.preview': 'Preview active',
    'catalog.badge.tryMode': 'Try mode',
    'catalog.badge.autonomous': 'Autonomous on CoreS3',
    'catalog.action.try': 'Try',
    'catalog.action.discover': 'Discover',
    'catalog.action.openAssistant': 'Open My assistant',
    'catalog.action.viewCode': 'View code',
    'catalog.action.back': '← Back to applications',
    'catalog.compat.banner':
      'Your CoreS3 is running firmware v{version}. Some interactive examples (STT dictation, voice commands) require firmware v0.5.1.',
    'catalog.compat.updateBtn': 'Update firmware',

    'section.discover': 'Discover',
    'section.try': 'Try',
    'section.understand': 'Understand',
    'section.code': 'View code',
    'section.understand.toggle': 'Understand how it works',

    // Application 1 — TTS
    'tts.promptPrefix': 'I want my CoreS3 to say:',
    'tts.defaultText': 'Hello, I am your voice assistant.',
    'tts.placeholder': 'Enter the text for your CoreS3 to speak...',
    'tts.usingProvider': 'Using',
    'tts.withVoice': 'With voice',
    'tts.inLanguage': 'In',
    'tts.withVolume': 'At volume',
    'tts.action.listen': 'Listen',
    'tts.action.stop': 'STOP',
    'tts.action.reset': 'Reset',
    'tts.status.idle': 'Ready to speak your text on the CoreS3 speaker.',
    'tts.status.preparing': 'Applying voice settings on the CoreS3...',
    'tts.status.reconnecting': 'Preparing voice…',
    'tts.status.waiting': 'Starting speech playback on the CoreS3...',
    'tts.status.speaking': 'Speaking on the CoreS3 speaker...',
    'tts.status.done': 'Playback finished. You can play again immediately.',
    'tts.status.stopped': 'Playback stopped.',
    'tts.status.uncertain':
      'Could not confirm playback completion on the CoreS3. You can click STOP or try Listen again.',
    'tts.error.empty': 'Please enter text for the CoreS3 to speak.',
    'tts.error.disconnected': 'Connect your CoreS3 over USB to test speech synthesis.',
    'tts.error.noKey': 'No API key is configured on the CoreS3 for this provider.',
    'tts.error.wifiDisconnected': 'The CoreS3 is not connected to Wi-Fi. Check the network connection before listening.',
    'tts.error.invalidProvider': 'The selected voice provider is invalid.',
    'tts.error.sessionNotReady':
      'The voice session is not ready on the CoreS3 yet. You can try again in a moment.',
    'tts.error.failed': 'Unable to start speech synthesis on the CoreS3.',
    'tts.error.startUncertain':
      'Speech start was not confirmed by the CoreS3. You can click STOP or try Listen again.',
    'tts.error.finishUncertain':
      'Could not confirm playback completion on the CoreS3. You can click STOP or try Listen again.',
    'editor.noOptions': 'No options are currently available. Close this dialog to return to the configuration.',

    // Application 2 — STT
    'stt.dictateIn': 'I want to dictate text in',
    'stt.usingService': 'I use the service',
    'stt.maxDurationPrefix': 'Maximum recording duration is',
    'stt.seconds': 'seconds',
    'stt.action.speak': 'Speak',
    'stt.action.finish': 'Finish',
    'stt.action.cancel': 'Cancel',
    'stt.action.copy': 'Copy text',
    'stt.action.clear': 'Clear',
    'stt.copied': 'Transcription copied to clipboard.',
    'stt.levelLabel': 'Sound level (CoreS3 mic)',
    'stt.resultLabel': 'Transcription from CoreS3',
    'stt.resultPlaceholder': 'Click Speak and dictate into your CoreS3 microphone.',
    'stt.status.idle': 'Ready — exclusively uses the built-in M5Stack CoreS3 microphone.',
    'stt.status.listening': 'Listening on the CoreS3 microphone... Speak, then click Finish.',
    'stt.status.transcribing': 'Transcribing speech with the voice service...',
    'stt.status.done': 'Transcription received. You can start a new recording immediately.',
    'stt.status.silence': 'No speech detected: silent recording was rejected locally.',
    'stt.status.cancelled': 'Recording cancelled.',
    'stt.status.firmwareRequired':
      'Interactive STT dictation requires CoreS3 firmware v0.5.1 or later.',
    'stt.hardwareNote':
      'Audio is captured exclusively by the CoreS3 ES7210 microphone (never the PC mic or browser speech API).',

    // Application 3 — Personal Assistant
    'assistant.openMain': 'Open My assistant',
    'assistant.activate': 'Activate on my CoreS3',
    'assistant.alreadyActive': 'Personal Assistant is already active on your CoreS3.',
    'assistant.summary':
      'Your personal assistant uses the My assistant tab to configure name, voice, language, personality, instructions, volume, and profiles.',
    'assistant.currentConfig': 'Active configuration:',

    // Application 4 — Voice Commands
    'cmd.action.speak': 'Speak a command',
    'cmd.action.finish': 'Finish',
    'cmd.action.cancel': 'Cancel',
    'cmd.availableTitle': 'Allowed commands (closed allow-list)',
    'cmd.networkNote':
      'Speech recognition (STT) requires Internet (Gemini or OpenAI). Command matching and execution on the CoreS3 screen and speaker are 100% local and safe.',
    'cmd.heardLabel': 'I heard',
    'cmd.recognizedLabel': 'Recognized command',
    'cmd.paramLabel': 'Parameter',
    'cmd.resultLabel': 'Result',
    'cmd.noneYet': 'No command executed yet.',
    'cmd.unknown': 'Unrecognized command — no action executed.',
    'cmd.silence': 'No speech detected (silence rejected).',
    'cmd.status.idle': 'Click Speak a command, then say one of the commands below.',
    'cmd.status.listening': 'Listening for your command on the CoreS3 microphone...',
    'cmd.status.processing': 'Recognizing and executing locally on the CoreS3...',
    'cmd.status.firmwareRequired':
      'Interactive voice commands require CoreS3 firmware v0.5.1 or later.',

    // Application 5 — Quiz
    'quiz.modeNote': 'Autonomous application combining touch UI, speech synthesis, and on-device scoring.',

    // Code Viewer Dialog (v0.7.2 — Standalone PlatformIO export)
    'code.title': 'View code',
    'code.close': 'Close',
    'code.closeAria': 'Close project window',
    'code.projectHeading': 'Your project',
    'code.targetBoard': 'Board',
    'code.targetFramework': 'Environment',
    'code.targetLibrary': 'Library',
    'code.downloadZip': 'Download PlatformIO project (.zip)',
    'code.downloading': 'Preparing archive…',
    'code.downloadStarted': 'Download of {archive} started.',
    'code.downloadError': 'Could not generate the ZIP archive. Please try again.',
    'code.archiveLabel': 'Archive:',
    'code.secretsIncluded': 'Includes include/secrets.example.h — no personal keys are exported.',
    'code.section.howToUse': 'How to use this project?',
    'code.section.howItWorks': 'How does the program work?',
    'code.section.exploreSource': 'Explore source code',
    'code.fileSelectLabel': 'Project file',
    'code.copy': 'Copy this file',
    'code.copied': 'File copied!',
    'code.copyFailed': 'Unable to copy this file.',
    'code.download': 'Download PlatformIO project (.zip)',
    'code.downloadSecrets': 'Download secrets.example.h',
    'code.github': 'Reference example on GitHub',
    'code.githubNote': 'The GitHub example is generic; your archive contains your customized Studio settings.',
    'code.prerequisites': 'Prerequisites',
    'code.libraries': 'Required libraries',
    'code.functions': 'How does the program work?',
    'code.sourceOrigin.official': 'Based on official VoiceKit example',
    'code.sourceOrigin.adapted': 'Standalone PlatformIO project ready for CoreS3',
    'code.securityNote':
      'No personal API keys or Wi-Fi passwords are included in this project. Use a local include/secrets.h file.',
    'code.liveParamsBadge': 'Current settings reflected in project',
  },
});

export function tExample(key, isEnglish = false, vars = null) {
  const dict = isEnglish ? EXAMPLES_I18N.en : EXAMPLES_I18N.fr;
  let str = dict[key] ?? EXAMPLES_I18N.fr[key] ?? key;
  if (vars && typeof vars === 'object') {
    for (const [k, v] of Object.entries(vars)) {
      str = str.replaceAll(`{${k}}`, String(v ?? ''));
    }
  }
  return str;
}
