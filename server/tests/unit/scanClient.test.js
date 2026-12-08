// U-07 din docs/testing.md §4: timeout, reîncercări limitate, fără reîncercare pe 4xx.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BACKOFF_MS, TIMEOUT_MS, requestScan } from '../../src/services/scanClient.js';

const version = { id: 7, sha256: 'a'.repeat(64), size: 10 };
const reply = (status, body = {}, headers = {}) => () => Promise.resolve(Response.json(body, { status, headers }));
const clean = reply(200, { scanId: 7, result: 'clean' });
const timeout = () => Promise.reject(new DOMException('timeout', 'TimeoutError'));
const refused = () => Promise.reject(new TypeError('fetch failed'));

let sleep;
let fetchMock;
beforeEach(() => {
  sleep = vi.fn(() => Promise.resolve());
  fetchMock = vi.spyOn(globalThis, 'fetch');
});
afterEach(() => vi.restoreAllMocks());

/** Rulează scanarea cu răspunsurile date, în ordine. Un apel în plus ar ajunge la `refused`. */
function scan(...responses) {
  for (const response of responses) fetchMock.mockImplementationOnce(response);
  fetchMock.mockImplementation(refused);
  return requestScan('http://scan.test', version, { sleep });
}
const pauses = () => sleep.mock.calls.map(([ms]) => ms);

describe('U-07: scanClient', () => {
  it('trimite scanId, sha256 și size la POST /scan, cu timeout de 2 s', async () => {
    const timeoutSpy = vi.spyOn(AbortSignal, 'timeout');
    expect(await scan(clean)).toEqual({ result: 'clean', attempts: 1 });
    const [url, init] = fetchMock.mock.calls[0];
    expect(String(url)).toBe('http://scan.test/scan');
    expect(init.method).toBe('POST');
    expect(JSON.parse(init.body)).toEqual({ scanId: 7, sha256: version.sha256, size: 10 });
    expect(timeoutSpy).toHaveBeenCalledWith(2000);
    expect(TIMEOUT_MS).toBe(2000);
    expect(BACKOFF_MS).toEqual([500, 1000]);
  });

  it('verdictul infected nu se reîncearcă', async () => {
    expect(await scan(reply(200, { scanId: 7, result: 'infected' }))).toEqual({ result: 'infected', attempts: 1 });
  });

  it.each([
    ['timeout', timeout],
    ['serviciu oprit', refused],
    ['500', reply(500)],
    ['503', reply(503)],
    ['429', reply(429)],
  ])('%s: 1 apel + 2 reîncercări după 0,5 s și 1 s, apoi failed', async (_, failure) => {
    expect(await scan(failure, failure, failure, clean)).toEqual({ result: 'failed', attempts: 3 });
    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(pauses()).toEqual([500, 1000]);
  });

  it('eșec temporar, apoi clean', async () => {
    expect(await scan(timeout, reply(500), clean)).toEqual({ result: 'clean', attempts: 3 });
  });

  it.each([
    ['3', 3000],
    ['3600', 10_000], // plafonat
    ['0', 500],
    ['Wed, 21 Oct 2026 07:28:00 GMT', 500],
  ])('429 cu Retry-After: %s → pauză de %i ms', async (value, expected) => {
    expect((await scan(reply(429, {}, { 'Retry-After': value }), clean)).result).toBe('clean');
    expect(pauses()).toEqual([expected]);
  });

  it.each([
    ['400', reply(400)],
    ['404', reply(404)],
    ['rezultat necunoscut', reply(200, { scanId: 7, result: 'ok' })],
    ['alt scanId', reply(200, { scanId: 8, result: 'clean' })],
    ['corp gol', reply(200, null)],
    ['200 fără JSON', () => Promise.resolve(new Response('<html>', { status: 200 }))],
  ])('%s → failed din prima, niciodată clean', async (_, response) => {
    expect(await scan(response, clean)).toEqual({ result: 'failed', attempts: 1 });
    expect(sleep).not.toHaveBeenCalled();
  });
});
