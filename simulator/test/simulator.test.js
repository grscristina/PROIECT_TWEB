import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { createSimulator } from '../src/app.js';

const CLEAN_SHA = 'a'.repeat(64);
const INFECTED_SHA = `00${'b'.repeat(62)}`;

let server;
let baseUrl;
let nextScanId = 1;

before(async () => {
  const app = createSimulator({ delayMs: 300, flakyFails: 2, retryAfterSec: 7 });
  await new Promise((resolve) => {
    server = app.listen(0, '127.0.0.1', resolve);
  });
  baseUrl = `http://127.0.0.1:${server.address().port}`;
});

after(() => new Promise((resolve) => server.close(resolve)));

function scan(body, mode) {
  return fetch(`${baseUrl}/scan`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...(mode ? { 'X-Sim-Mode': mode } : {}) },
    body: JSON.stringify(body),
  });
}

const payload = (sha256 = CLEAN_SHA) => ({ scanId: nextScanId++, sha256, size: 123 });

describe('simulator de scanare', () => {
  it('health', async () => {
    const res = await fetch(`${baseUrl}/health`);
    assert.deepEqual(await res.json(), { status: 'ok', mode: 'auto' });
  });

  it('auto: clean pentru un hash obișnuit, infected pentru hash cu prefix 00', async () => {
    assert.equal((await (await scan(payload())).json()).result, 'clean');
    assert.equal((await (await scan(payload(INFECTED_SHA))).json()).result, 'infected');
  });

  it('clean / infected forțat', async () => {
    assert.equal((await (await scan(payload(INFECTED_SHA), 'clean')).json()).result, 'clean');
    assert.equal((await (await scan(payload(), 'infected')).json()).result, 'infected');
  });

  it('error500 → 500', async () => {
    assert.equal((await scan(payload(), 'error500')).status, 500);
  });

  it('rate429 → 429 cu Retry-After', async () => {
    const res = await scan(payload(), 'rate429');
    assert.equal(res.status, 429);
    assert.equal(res.headers.get('retry-after'), '7');
  });

  it('flaky: primele 2 încercări → 500, a treia → clean', async () => {
    const body = payload();
    assert.equal((await scan(body, 'flaky')).status, 500);
    assert.equal((await scan(body, 'flaky')).status, 500);
    const third = await scan(body, 'flaky');
    assert.equal(third.status, 200);
    assert.deepEqual((await third.json()).attempt, 3);
  });

  it('slow: răspunde după întârziere', async () => {
    const started = Date.now();
    const res = await scan(payload(), 'slow');
    assert.equal(res.status, 200);
    assert.ok(Date.now() - started >= 290);
  });

  it('slow: clientul care abandonează după timeout nu primește nimic', async () => {
    await assert.rejects(
      fetch(`${baseUrl}/scan`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Sim-Mode': 'slow' },
        body: JSON.stringify(payload()),
        signal: AbortSignal.timeout(50),
      }),
      { name: 'TimeoutError' },
    );
  });

  it('același scanId trimis de două ori → două răspunsuri, attempt 1 apoi 2', async () => {
    const body = payload();
    assert.equal((await (await scan(body)).json()).attempt, 1);
    assert.equal((await (await scan(body)).json()).attempt, 2);
  });

  it('validare: corp invalid, mod necunoscut, JSON invalid, rută necunoscută', async () => {
    assert.equal((await scan({ scanId: 'x', sha256: 'abc', size: -1 })).status, 400);
    assert.equal((await scan(payload(), 'exploziv')).status, 400);
    const badJson = await fetch(`${baseUrl}/scan`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{',
    });
    assert.equal(badJson.status, 400);
    assert.equal((await fetch(`${baseUrl}/nimic`)).status, 404);
  });

  it('refuză un SIM_MODE necunoscut la pornire', () => {
    assert.throws(() => createSimulator({ mode: 'xyz' }), /SIM_MODE necunoscut/);
  });
});
