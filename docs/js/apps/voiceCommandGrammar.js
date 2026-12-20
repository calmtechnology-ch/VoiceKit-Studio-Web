/**
 * Source commune de la grammaire fermée des commandes vocales locales (FR / EN).
 * Partagée par le moteur JS (voiceCommandsEngine.js), le générateur d'exemple C++
 * (exampleCodeGenerator.js) et vérifiée en parité stricte avec le firmware CoreS3
 * (firmware/include/VoiceCommandMatcher.h).
 *
 * Règle de sécurité : seule une phrase complète correspondant exactement à une
 * entrée normalisée ci-dessous déclenche une des 8 actions autorisées.
 */

export const POLITENESS_AFFIXES = Object.freeze([
  's il te plait',
  's il vous plait',
  'stp',
  'svp',
  'please',
]);

export const VOICE_COMMAND_PHRASES = Object.freeze([
  // 1. set_screen_color — red
  { phrase: 'affiche un ecran rouge', command: 'set_screen_color', param: 'red' },
  { phrase: 'affiche l ecran rouge', command: 'set_screen_color', param: 'red' },
  { phrase: 'mets un ecran rouge', command: 'set_screen_color', param: 'red' },
  { phrase: 'mets l ecran rouge', command: 'set_screen_color', param: 'red' },
  { phrase: 'mets l ecran en rouge', command: 'set_screen_color', param: 'red' },
  { phrase: 'passe l ecran en rouge', command: 'set_screen_color', param: 'red' },
  { phrase: 'show a red screen', command: 'set_screen_color', param: 'red' },
  { phrase: 'show the red screen', command: 'set_screen_color', param: 'red' },
  { phrase: 'display a red screen', command: 'set_screen_color', param: 'red' },
  { phrase: 'set the screen to red', command: 'set_screen_color', param: 'red' },
  { phrase: 'set screen to red', command: 'set_screen_color', param: 'red' },
  { phrase: 'make the screen red', command: 'set_screen_color', param: 'red' },
  { phrase: 'turn the screen red', command: 'set_screen_color', param: 'red' },

  // 2. set_screen_color — blue
  { phrase: 'affiche un ecran bleu', command: 'set_screen_color', param: 'blue' },
  { phrase: 'affiche l ecran bleu', command: 'set_screen_color', param: 'blue' },
  { phrase: 'mets un ecran bleu', command: 'set_screen_color', param: 'blue' },
  { phrase: 'mets l ecran bleu', command: 'set_screen_color', param: 'blue' },
  { phrase: 'mets l ecran en bleu', command: 'set_screen_color', param: 'blue' },
  { phrase: 'passe l ecran en bleu', command: 'set_screen_color', param: 'blue' },
  { phrase: 'show a blue screen', command: 'set_screen_color', param: 'blue' },
  { phrase: 'show the blue screen', command: 'set_screen_color', param: 'blue' },
  { phrase: 'display a blue screen', command: 'set_screen_color', param: 'blue' },
  { phrase: 'set the screen to blue', command: 'set_screen_color', param: 'blue' },
  { phrase: 'set screen to blue', command: 'set_screen_color', param: 'blue' },
  { phrase: 'make the screen blue', command: 'set_screen_color', param: 'blue' },
  { phrase: 'turn the screen blue', command: 'set_screen_color', param: 'blue' },

  // 3. set_screen_color — green
  { phrase: 'affiche un ecran vert', command: 'set_screen_color', param: 'green' },
  { phrase: 'affiche l ecran vert', command: 'set_screen_color', param: 'green' },
  { phrase: 'mets un ecran vert', command: 'set_screen_color', param: 'green' },
  { phrase: 'mets l ecran vert', command: 'set_screen_color', param: 'green' },
  { phrase: 'mets l ecran en vert', command: 'set_screen_color', param: 'green' },
  { phrase: 'passe l ecran en vert', command: 'set_screen_color', param: 'green' },
  { phrase: 'show a green screen', command: 'set_screen_color', param: 'green' },
  { phrase: 'show the green screen', command: 'set_screen_color', param: 'green' },
  { phrase: 'display a green screen', command: 'set_screen_color', param: 'green' },
  { phrase: 'set the screen to green', command: 'set_screen_color', param: 'green' },
  { phrase: 'set screen to green', command: 'set_screen_color', param: 'green' },
  { phrase: 'make the screen green', command: 'set_screen_color', param: 'green' },
  { phrase: 'turn the screen green', command: 'set_screen_color', param: 'green' },

  // 4. draw_shape — circle
  { phrase: 'affiche un cercle', command: 'draw_shape', param: 'circle' },
  { phrase: 'dessine un cercle', command: 'draw_shape', param: 'circle' },
  { phrase: 'affiche un rond', command: 'draw_shape', param: 'circle' },
  { phrase: 'dessine un rond', command: 'draw_shape', param: 'circle' },
  { phrase: 'show a circle', command: 'draw_shape', param: 'circle' },
  { phrase: 'draw a circle', command: 'draw_shape', param: 'circle' },
  { phrase: 'display a circle', command: 'draw_shape', param: 'circle' },

  // 5. draw_shape — square
  { phrase: 'affiche un carre', command: 'draw_shape', param: 'square' },
  { phrase: 'dessine un carre', command: 'draw_shape', param: 'square' },
  { phrase: 'show a square', command: 'draw_shape', param: 'square' },
  { phrase: 'draw a square', command: 'draw_shape', param: 'square' },
  { phrase: 'display a square', command: 'draw_shape', param: 'square' },

  // 6. clear_screen
  { phrase: 'efface l ecran', command: 'clear_screen', param: '' },
  { phrase: 'nettoie l ecran', command: 'clear_screen', param: '' },
  { phrase: 'vide l ecran', command: 'clear_screen', param: '' },
  { phrase: 'clear the screen', command: 'clear_screen', param: '' },
  { phrase: 'clear screen', command: 'clear_screen', param: '' },
  { phrase: 'clean the screen', command: 'clear_screen', param: '' },

  // 7. adjust_volume — up
  { phrase: 'augmente le volume', command: 'adjust_volume', param: 'up' },
  { phrase: 'monte le volume', command: 'adjust_volume', param: 'up' },
  { phrase: 'augmente le son', command: 'adjust_volume', param: 'up' },
  { phrase: 'monte le son', command: 'adjust_volume', param: 'up' },
  { phrase: 'increase the volume', command: 'adjust_volume', param: 'up' },
  { phrase: 'increase volume', command: 'adjust_volume', param: 'up' },
  { phrase: 'raise the volume', command: 'adjust_volume', param: 'up' },
  { phrase: 'turn up the volume', command: 'adjust_volume', param: 'up' },
  { phrase: 'turn the volume up', command: 'adjust_volume', param: 'up' },

  // 8. adjust_volume — down
  { phrase: 'diminue le volume', command: 'adjust_volume', param: 'down' },
  { phrase: 'baisse le volume', command: 'adjust_volume', param: 'down' },
  { phrase: 'diminue le son', command: 'adjust_volume', param: 'down' },
  { phrase: 'baisse le son', command: 'adjust_volume', param: 'down' },
  { phrase: 'decrease the volume', command: 'adjust_volume', param: 'down' },
  { phrase: 'decrease volume', command: 'adjust_volume', param: 'down' },
  { phrase: 'lower the volume', command: 'adjust_volume', param: 'down' },
  { phrase: 'turn down the volume', command: 'adjust_volume', param: 'down' },
  { phrase: 'turn the volume down', command: 'adjust_volume', param: 'down' },
]);
