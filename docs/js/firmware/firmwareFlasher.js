/**
 * Wrapper local autour d'esptool-js (Espressif, licence Apache-2.0) pour le flashage
 * du M5Stack CoreS3 (ESP32-S3) via Web Serial API.
 * - Chargement différé (lazy import) depuis /vendor/esptool-js/bundle.js (aucun CDN)
 * - Phases réelles et progression réelle 0-100 % en octets écrits
 * - Vérification MD5 réelle côté flash
 * - Libération systématique du transport après succès ou erreur
 */

import { getRuntimeConfig } from '../platform/resourceResolver.js';
import { parseFlashOffset, selectFilesForFlashMode } from './firmwareManifest.js';
import { checkChipCompatibility } from './firmwareValidator.js';

let cachedEsptoolModule = null;

export const CORES3_DOWNLOAD_MODE_STEPS = Object.freeze([
  'Branche le CoreS3 au PC avec un câble USB-C de données.',
  'Maintiens enfoncé le bouton Reset (RST) sur le côté (près de la carte microSD) pendant environ 2 secondes.',
  'Dès que la LED verte interne s’allume, relâche immédiatement le bouton.',
  'La LED verte s’éteint et l’écran reste noir : le mode téléchargement est actif.',
]);

/**
 * Calcul MD5 pur JavaScript (RFC 1321) sur Uint8Array pour la vérification réelle
 * des blocs écrits par esptool-js sans aucune dépendance externe.
 */
export function computeMd5Hex(bytes) {
  const data = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  const len = data.length;
  const bitLen = len * 8;
  const paddedLen = (((len + 8) >> 6) + 1) << 6;
  const buf = new Uint8Array(paddedLen);
  buf.set(data);
  buf[len] = 0x80;
  const view = new DataView(buf.buffer);
  view.setUint32(paddedLen - 8, bitLen >>> 0, true);
  view.setUint32(paddedLen - 4, Math.floor(bitLen / 0x100000000), true);

  let a0 = 0x67452301;
  let b0 = 0xefcdab89;
  let c0 = 0x98badcfe;
  let d0 = 0x10325476;

  const s = [
    7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22,
    5, 9, 14, 20, 5, 9, 14, 20, 5, 9, 14, 20, 5, 9, 14, 20,
    4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23,
    6, 10, 15, 21, 6, 10, 15, 21, 6, 10, 15, 21, 6, 10, 15, 21,
  ];
  const K = new Uint32Array(64);
  for (let i = 0; i < 64; i += 1) {
    K[i] = Math.floor(Math.abs(Math.sin(i + 1)) * 0x100000000) >>> 0;
  }

  for (let offset = 0; offset < paddedLen; offset += 64) {
    const M = new Uint32Array(16);
    for (let j = 0; j < 16; j += 1) {
      M[j] = view.getUint32(offset + j * 4, true);
    }
    let A = a0;
    let B = b0;
    let C = c0;
    let D = d0;

    for (let i = 0; i < 64; i += 1) {
      let F;
      let g;
      if (i < 16) {
        F = (B & C) | (~B & D);
        g = i;
      } else if (i < 32) {
        F = (D & B) | (~D & C);
        g = (5 * i + 1) & 15;
      } else if (i < 48) {
        F = B ^ C ^ D;
        g = (3 * i + 5) & 15;
      } else {
        F = C ^ (B | ~D);
        g = (7 * i) & 15;
      }
      const sum = (A + F + K[i] + M[g]) >>> 0;
      A = D;
      D = C;
      C = B;
      B = (B + ((sum << s[i]) | (sum >>> (32 - s[i])))) >>> 0;
    }

    a0 = (a0 + A) >>> 0;
    b0 = (b0 + B) >>> 0;
    c0 = (c0 + C) >>> 0;
    d0 = (d0 + D) >>> 0;
  }

  const out = new Uint8Array(16);
  const outView = new DataView(out.buffer);
  outView.setUint32(0, a0, true);
  outView.setUint32(4, b0, true);
  outView.setUint32(8, c0, true);
  outView.setUint32(12, d0, true);

  return Array.from(out)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export function mapFlashError(err) {
  const msg = String(err?.message || err || '');
  const name = String(err?.name || '');

  if (name === 'NotFoundError' || /No port selected/i.test(msg)) {
    return { code: 'NO_PORT_SELECTED', message: 'Aucun port USB sélectionné.' };
  }
  if (name === 'NetworkError' || /Failed to open serial port|port.*busy|already open/i.test(msg)) {
    return {
      code: 'PORT_BUSY',
      message: 'Port USB déjà utilisé. Ferme le moniteur série PlatformIO ou toute autre console série puis réessaie.',
    };
  }
  if (/Failed to connect|Timed out waiting for packet|Sync|bootloader|stub/i.test(msg)) {
    return {
      code: 'BOOTLOADER_UNREACHABLE',
      message: 'Chargeur de démarrage inaccessible. Passe ton CoreS3 en mode téléchargement (maintien 2 s sur RST jusqu’à la LED verte) puis réessaie.',
      needsDownloadModeHelp: true,
    };
  }
  if (/device has been lost|disconnect|FramingError|BreakError/i.test(msg)) {
    return {
      code: 'USB_DISCONNECTED',
      message: 'Déconnexion USB pendant l’opération. Rebranche le câble de données et recommence.',
    };
  }
  if (/MD5|verify|digest/i.test(msg)) {
    return {
      code: 'VERIFY_FAILED',
      message: 'Échec de vérification après écriture. Vérifie ton câble USB et recommence l’installation.',
    };
  }
  return {
    code: 'FLASH_FAILED',
    message: msg || 'Échec de l’opération de flashage.',
  };
}

export async function loadEsptoolModule(runtimeConfig = null) {
  if (cachedEsptoolModule) return cachedEsptoolModule;
  const cfg = runtimeConfig || getRuntimeConfig();
  const mod = await import(cfg.esptoolBundleUrl);
  cachedEsptoolModule = mod;
  return mod;
}

export function createFirmwareFlasher({
  serialApi = typeof navigator !== 'undefined' ? navigator.serial : null,
  loadEsptool = loadEsptoolModule,
} = {}) {
  let activeTransport = null;
  let activeLoader = null;
  let activePort = null;

  function isWebSerialAvailable() {
    return Boolean(serialApi && typeof serialApi.requestPort === 'function');
  }

  async function selectPort() {
    if (!isWebSerialAvailable()) {
      throw new Error('Web Serial API indisponible. Utilise Google Chrome ou Microsoft Edge sur Windows 11.');
    }
    const port = await serialApi.requestPort();
    activePort = port;
    return port;
  }

  async function disconnect() {
    const tr = activeTransport;
    activeTransport = null;
    activeLoader = null;
    if (tr) {
      try {
        await tr.disconnect();
      } catch {
        // Ignore cleanup error
      }
    }
    if (activePort && activePort.readable) {
      try {
        await activePort.close();
      } catch {
        // Ignore if already closed
      }
    }
  }

  async function connectAndIdentify({ port, baudrate = 460800, onPhase = () => {}, onLog = () => {} }) {
    const targetPort = port || activePort;
    if (!targetPort) {
      throw new Error('Aucun port USB sélectionné.');
    }
    activePort = targetPort;

    const { ESPLoader, Transport } = await loadEsptool();
    const transport = new Transport(targetPort, false);
    activeTransport = transport;

    const terminal = {
      clean() {},
      writeLine(line) {
        if (line) onLog(String(line));
      },
      write(chunk) {
        const s = String(chunk || '').trim();
        if (s) onLog(s);
      },
    };

    onPhase('bootloader', 'Connexion au chargeur de démarrage…');
    const esploader = new ESPLoader({
      transport,
      baudrate,
      romBaudrate: 115200,
      terminal,
    });
    activeLoader = esploader;

    try {
      onPhase('identify', 'Identification du processeur…');
      const chip = await esploader.main();
      const chipName = String(chip || esploader.chip?.CHIP_NAME || 'Inconnu');
      onLog(`Processeur détecté : ${chipName}`);
      return {
        port: targetPort,
        chipName,
        esploader,
        transport,
      };
    } catch (err) {
      await disconnect();
      throw err;
    }
  }

  async function flashPackage({
    manifest,
    fileMap,
    mode = 'update',
    onPhase = () => {},
    onProgress = () => {},
    onLog = () => {},
  }) {
    if (!activeLoader) {
      throw new Error('Chargeur de démarrage non connecté.');
    }

    const chipCheck = checkChipCompatibility(activeLoader.chip?.CHIP_NAME || '', manifest);
    if (!chipCheck.compatible) {
      throw new Error(chipCheck.reason);
    }

    onPhase('prepare', 'Préparation des fichiers de firmware…');
    const selectedEntries = selectFilesForFlashMode(manifest, mode);
    if (selectedEntries.length === 0) {
      throw new Error('Aucun fichier à écrire pour ce mode d’installation.');
    }

    const fileArray = selectedEntries.map((entry) => {
      const basename = String(entry.path).split('/').pop();
      const bytes = fileMap.get(entry.path) || fileMap.get(basename);
      if (!bytes) {
        throw new Error(`Fichier manquant : ${entry.path}`);
      }
      return {
        data: bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes),
        address: parseFlashOffset(entry.offset),
        label: entry.path,
      };
    });

    const totalBytesAllFiles = fileArray.reduce((sum, f) => sum + f.data.byteLength, 0);
    const writtenPerFile = new Array(fileArray.length).fill(0);

    onPhase('write', 'Écriture du firmware sur le CoreS3…');
    onLog(`Mode : ${mode === 'full' ? 'Installation complète' : 'Mise à jour (NVS préservée)'} — ${totalBytesAllFiles} octets`);

    await activeLoader.writeFlash({
      fileArray: fileArray.map(({ data, address }) => ({ data, address })),
      flashMode: String(manifest.flashMode || 'dio').toLowerCase(),
      flashFreq: String(manifest.flashFreq || '80m').toLowerCase(),
      flashSize: manifest.flashSize || '16MB',
      eraseAll: false,
      compress: true,
      calculateMD5Hash: (imageBytes) => computeMd5Hex(imageBytes),
      reportProgress: (fileIndex, written, total) => {
        writtenPerFile[fileIndex] = written;
        const aggregateWritten = writtenPerFile.reduce((a, b) => a + b, 0);
        const pct = totalBytesAllFiles > 0 ? Math.min(100, Math.round((aggregateWritten / totalBytesAllFiles) * 100)) : 0;
        onProgress({
          fileIndex,
          fileLabel: fileArray[fileIndex]?.label || '',
          fileWritten: written,
          fileTotal: total,
          writtenBytes: aggregateWritten,
          totalBytes: totalBytesAllFiles,
          percent: pct,
        });
      },
    });

    onPhase('verify', 'Vérification de l’écriture terminée.');
    onProgress({
      writtenBytes: totalBytesAllFiles,
      totalBytes: totalBytesAllFiles,
      percent: 100,
    });

    onPhase('reboot', 'Redémarrage du CoreS3…');
    try {
      await activeLoader.after('hard_reset');
    } catch {
      onLog('Redémarrage matériel demandé (le port USB peut se réénumérer).');
    }

    const usedPort = activePort;
    await disconnect();
    return {
      ok: true,
      writtenBytes: totalBytesAllFiles,
      port: usedPort,
    };
  }

  return {
    isWebSerialAvailable,
    selectPort,
    connectAndIdentify,
    flashPackage,
    disconnect,
    getActivePort: () => activePort,
  };
}
