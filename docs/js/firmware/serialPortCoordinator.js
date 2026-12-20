/**
 * Coordinateur d'accès exclusif au port série Web Serial.
 * Garantit qu'aucune commande VoiceKit Studio (NDJSON) et aucune opération de flashage
 * (esptool-js) n'accèdent simultanément au même port USB.
 */

export function createSerialPortCoordinator({ onOwnerChange = () => {} } = {}) {
  let owner = 'idle'; // 'idle' | 'studio' | 'flashing'

  function setOwner(nextOwner) {
    if (owner === nextOwner) return;
    owner = nextOwner;
    onOwnerChange(owner);
  }

  function getOwner() {
    return owner;
  }

  function isFlashing() {
    return owner === 'flashing';
  }

  function canUseStudio() {
    return owner !== 'flashing';
  }

  function markStudioConnected() {
    if (owner === 'flashing') {
      throw new Error('Port USB réservé au flashage du firmware.');
    }
    setOwner('studio');
  }

  function markStudioDisconnected() {
    if (owner === 'studio') {
      setOwner('idle');
    }
  }

  /**
   * Transfère proprement le contrôle exclusif du port USB au flasheur :
   * 1. Empêche un second flashage simultané
   * 2. Arrête toute interaction vocale active si nécessaire
   * 3. Annule toute synchronisation de configuration en attente
   * 4. Ferme proprement le transport VoiceKit (lecteur, rédacteur, port)
   */
  async function acquireForFlasher({ serialClient, onStopVoice, onCancelSync } = {}) {
    if (owner === 'flashing') {
      throw new Error('Une opération de flashage est déjà en cours.');
    }

    setOwner('flashing');

    try {
      if (typeof onCancelSync === 'function') {
        onCancelSync();
      }
      if (serialClient && typeof serialClient.isConnected === 'function' && serialClient.isConnected()) {
        if (typeof onStopVoice === 'function') {
          try {
            await onStopVoice();
          } catch {
            // Poursuivre la libération même si STOP échoue
          }
        }
        if (typeof serialClient.releaseForFlasher === 'function') {
          return await serialClient.releaseForFlasher();
        }
        if (typeof serialClient.disconnect === 'function') {
          await serialClient.disconnect();
        }
      }
      return null;
    } catch (err) {
      setOwner('idle');
      throw err;
    }
  }

  /**
   * Libère le verrou exclusif du flasheur (à appeler impérativement en finally).
   */
  function releaseFromFlasher() {
    if (owner === 'flashing') {
      setOwner('idle');
    }
  }

  return {
    getOwner,
    isFlashing,
    canUseStudio,
    markStudioConnected,
    markStudioDisconnected,
    acquireForFlasher,
    releaseFromFlasher,
  };
}
