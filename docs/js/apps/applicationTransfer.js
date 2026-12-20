/**
 * Gestionnaire de transfert USB NDJSON (direct ou fragmenté avec CRC32) des applications
 * vers le M5Stack CoreS3 (firmware v0.5.0+).
 * - Valide le schéma et l'absence de secrets avant tout envoi
 * - Sélectionne automatiquement le transfert direct (<= 2400 octets) ou fragmenté
 * - Gère l'annulation, la progression et la déconnexion USB sans laisser d'état corrompu
 */

import {
  computeCrc32Hex,
  getUtf8ByteLength,
  validateApplicationDefinition,
} from './applicationSchema.js';

export const DIRECT_TRANSFER_MAX_BYTES = 2400;
export const CHUNK_CHAR_SIZE = 1024;

function sliceUtf8Safe(str, maxChars = CHUNK_CHAR_SIZE) {
  const chunks = [];
  for (let i = 0; i < str.length; i += maxChars) {
    chunks.push(str.slice(i, i + maxChars));
  }
  return chunks;
}

export function createApplicationTransferManager({ serialClient } = {}) {
  let activeTransferId = null;
  let cancelled = false;

  async function sendApplication(definition, {
    mode = 'activate', // 'validate' | 'preview' | 'activate'
    hardwareCapabilities = null,
    onProgress = null,
  } = {}) {
    if (!serialClient) {
      throw new Error('Client série indisponible.');
    }

    const validation = validateApplicationDefinition(definition, { hardwareCapabilities });
    if (!validation.valid) {
      const err = new Error(validation.errors.join(' '));
      err.code = 'INVALID_APPLICATION';
      throw err;
    }

    const rawJson = JSON.stringify(definition);
    const totalBytes = getUtf8ByteLength(rawJson);
    const crc32 = computeCrc32Hex(rawJson);
    cancelled = false;

    // 1. Transfert direct en une seule trame NDJSON si la taille est compacte
    if (totalBytes <= DIRECT_TRANSFER_MAX_BYTES) {
      const cmd =
        mode === 'validate'
          ? 'validate_application'
          : mode === 'preview'
          ? 'preview_application'
          : 'activate_application';
      if (typeof onProgress === 'function') onProgress({ phase: 'sending', percent: 50 });
      const res = await serialClient.sendCommand(cmd, { definition }, { timeoutMs: 8000 });
      if (!res?.ok) {
        const err = new Error(res?.message || 'Refus de l’application par le CoreS3.');
        err.code = res?.error || 'APPLICATION_ERROR';
        throw err;
      }
      if (typeof onProgress === 'function') onProgress({ phase: 'done', percent: 100 });
      return res.data || {};
    }

    // 2. Transfert fragmenté avec accusé de réception par bloc et vérification CRC32
    const transferId = `app-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
    activeTransferId = transferId;
    const chunks = sliceUtf8Safe(rawJson, CHUNK_CHAR_SIZE);

    try {
      if (typeof onProgress === 'function') onProgress({ phase: 'begin', percent: 5 });
      const beginRes = await serialClient.sendCommand(
        'app_transfer_begin',
        {
          transferId,
          mode,
          totalBytes,
          totalChunks: chunks.length,
          crc32,
        },
        { timeoutMs: 5000 }
      );
      if (!beginRes?.ok) {
        const err = new Error(beginRes?.message || 'Impossible de démarrer le transfert vers le CoreS3.');
        err.code = beginRes?.error || 'TRANSFER_BEGIN_FAILED';
        throw err;
      }

      for (let i = 0; i < chunks.length; i++) {
        if (cancelled) {
          await serialClient.sendCommand('app_transfer_abort', { transferId }, { timeoutMs: 2000 }).catch(() => {});
          const err = new Error('Transfert annulé.');
          err.code = 'TRANSFER_CANCELLED';
          throw err;
        }
        const chunkRes = await serialClient.sendCommand(
          'app_transfer_chunk',
          {
            transferId,
            index: i,
            chunk: chunks[i],
          },
          { timeoutMs: 5000 }
        );
        if (!chunkRes?.ok) {
          await serialClient.sendCommand('app_transfer_abort', { transferId }, { timeoutMs: 2000 }).catch(() => {});
          const err = new Error(chunkRes?.message || `Erreur lors de l’envoi du bloc ${i + 1}/${chunks.length}.`);
          err.code = chunkRes?.error || 'TRANSFER_CHUNK_FAILED';
          throw err;
        }
        if (typeof onProgress === 'function') {
          const pct = Math.min(90, Math.round(((i + 1) / chunks.length) * 85) + 5);
          onProgress({ phase: 'chunk', index: i + 1, totalChunks: chunks.length, percent: pct });
        }
      }

      if (typeof onProgress === 'function') onProgress({ phase: 'commit', percent: 95 });
      const commitRes = await serialClient.sendCommand(
        'app_transfer_commit',
        { transferId },
        { timeoutMs: 10000 }
      );
      if (!commitRes?.ok) {
        const err = new Error(commitRes?.message || 'Validation finale refusée par le CoreS3.');
        err.code = commitRes?.error || 'TRANSFER_COMMIT_FAILED';
        throw err;
      }

      if (typeof onProgress === 'function') onProgress({ phase: 'done', percent: 100 });
      return commitRes.data || {};
    } finally {
      activeTransferId = null;
    }
  }

  async function abortActiveTransfer() {
    cancelled = true;
    if (activeTransferId && serialClient) {
      const id = activeTransferId;
      activeTransferId = null;
      await serialClient.sendCommand('app_transfer_abort', { transferId: id }, { timeoutMs: 2000 }).catch(() => {});
    }
  }

  return {
    sendApplication,
    abortActiveTransfer,
    isTransferring: () => activeTransferId !== null,
  };
}
