/**
 * Clientul HTTP al serviciului extern de scanare (docs/requirements.md §8).
 * Nu cunoaște baza de date: primește o versiune și întoarce verdictul.
 *
 *   timeout 2 s per apel; maximum 2 reîncercări, după 0,5 s și 1 s;
 *   se reîncearcă doar la timeout, eroare de rețea, 5xx și 429 (respectând Retry-After);
 *   orice altceva (4xx, răspuns neînțeles) → 'failed'. Nimic nu devine 'clean' din greșeală.
 */

export const TIMEOUT_MS = 2000;
export const BACKOFF_MS = Object.freeze([500, 1000]); // lungimea listei = numărul de reîncercări
const MAX_RETRY_AFTER_MS = 10_000; // un Retry-After foarte mare nu ține scanarea în așteptare

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * @param {string} url adresa serviciului (SCAN_URL)
 * @param {{ id: number, sha256: string, size: number }} version `id` este scanId, cheia de idempotență
 * @returns {Promise<{ result: 'clean' | 'infected' | 'failed', attempts: number }>}
 */
export async function requestScan(url, version, { timeoutMs = TIMEOUT_MS, backoffMs = BACKOFF_MS, sleep = wait } = {}) {
  for (let attempt = 1; ; attempt += 1) {
    const { result, retryAfterMs } = await callOnce(url, version, timeoutMs);
    if (result) return { result, attempts: attempt };
    if (attempt > backoffMs.length) return { result: 'failed', attempts: attempt };
    await sleep(Math.max(backoffMs[attempt - 1], retryAfterMs));
  }
}

/** Un apel. `result: null` înseamnă eșec temporar, deci se poate reîncerca. */
async function callOnce(url, { id, sha256, size }, timeoutMs) {
  try {
    const response = await fetch(new URL('/scan', url), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ scanId: id, sha256, size }),
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (response.status === 429 || response.status >= 500) {
      await response.body?.cancel(); // eliberează conexiunea
      return { result: null, retryAfterMs: retryAfter(response) };
    }
    const body = response.ok ? await response.json() : null;
    const valid = body?.scanId === id && ['clean', 'infected'].includes(body.result);
    return { result: valid ? body.result : 'failed', retryAfterMs: 0 };
  } catch (err) {
    if (err instanceof SyntaxError) return { result: 'failed', retryAfterMs: 0 }; // 200 fără JSON valid
    return { result: null, retryAfterMs: 0 }; // timeout sau serviciu indisponibil
  }
}

/** Retry-After în secunde. Forma cu dată calendaristică este ignorată: rămâne backoff-ul obișnuit. */
function retryAfter(response) {
  const seconds = Number(response.headers.get('Retry-After'));
  return seconds > 0 ? Math.min(seconds * 1000, MAX_RETRY_AFTER_MS) : 0;
}
