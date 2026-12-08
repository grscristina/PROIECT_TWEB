import { config } from '../config/env.js';
import * as versionRepo from '../repositories/versionRepo.js';
import { requestScan } from './scanClient.js';

/**
 * Scanarea în fundal: upload-ul răspunde imediat cu `pending`, iar verdictul se scrie când sosește.
 * Nu există coadă pe disc: dacă serverul se oprește, versiunile rămân `pending` în DB și
 * `recoverPending` le reia la pornire.
 *
 * Cu `url` gol (testele care nu verifică scanarea) nu se apelează nimic și versiunile rămân
 * `pending`, deci nu pot fi descărcate.
 *
 * @param {{ url?: string, client?: object, logError?: (err: Error) => void }} [options]
 *   `client` ajunge la requestScan (timeout și pauze mai scurte în teste)
 */
export function createScanner({ url = config.scanUrl, client, logError = (err) => console.error(err) } = {}) {
  const running = new Set();

  async function scan(orgId, version) {
    const { result, attempts } = await requestScan(url, version, client);
    await versionRepo.finishScan({ orgId }, version.id, { scanStatus: result, scanAttempts: attempts });
  }

  /** Pornește scanarea fără să o aștepte. */
  function enqueue(orgId, version) {
    if (!url) return;
    const job = scan(orgId, version)
      .catch(logError) // eroare de DB: versiunea rămâne `pending` și se reia la pornire
      .finally(() => running.delete(job));
    running.add(job);
  }

  return {
    enqueue,

    /** Reia, una câte una, scanările întrerupte de oprirea serverului. */
    async recoverPending() {
      if (!url) return;
      for (const version of await versionRepo.findPendingOfAllOrgs()) {
        await scan(version.orgId, version).catch(logError);
      }
    },

    /** Așteaptă scanările pornite (pentru teste). */
    async idle() {
      while (running.size > 0) await Promise.all(running);
    },
  };
}
