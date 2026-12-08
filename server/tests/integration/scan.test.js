// I-EXT-01..07 și U-08 din docs/testing.md: API-ul real cu simulatorul real, pornit pe un port liber.
// Timeout-ul și pauzele sunt scurtate; valorile reale sunt verificate în tests/unit/scanClient.test.js.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createSimulator } from '../../../simulator/src/app.js';
import { createApp } from '../../src/app.js';
import { Version } from '../../src/models/index.js';
import { finishScan } from '../../src/repositories/versionRepo.js';
import { createScanner } from '../../src/services/scanner.js';
import { orgA, orgB, seedTestData } from '../fixtures/seed.js';
import { loginAs } from '../helpers.js';

const { admin, member1, documents } = orgA;
const servers = [];
let simulator;
let scanner;
let asMember;
let asAdmin;

/** Pornește simulatorul în modul dat și aplicația legată la el. */
async function start(options) {
  simulator = createSimulator({ delayMs: 400, retryAfterSec: 0.02, ...options });
  const server = simulator.listen(0, '127.0.0.1');
  servers.push(server);
  await new Promise((resolve) => server.once('listening', resolve));
  scanner = createScanner({
    url: `http://127.0.0.1:${server.address().port}`,
    client: { timeoutMs: options.mode === 'slow' ? 100 : 2000, backoffMs: [5, 10] },
  });
  const app = createApp({ enableDocs: false, scanner });
  asMember = await loginAs(app, member1.email);
  asAdmin = await loginAs(app, admin.email);
}

beforeEach(seedTestData);
afterEach(async () => {
  await scanner.idle();
  for (const server of servers.splice(0)) {
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
  }
});

/** Încarcă o versiune nouă și așteaptă scanarea. */
async function uploadAndScan() {
  const res = await asMember.post(`/api/documents/${documents.draft.id}/versions`).attach('file', Buffer.from('nou'), 'nou.txt');
  expect(res.status).toBe(201);
  expect(res.body.scanStatus).toBe('pending'); // răspunsul nu așteaptă antivirusul
  await scanner.idle();
  return Version.findByPk(res.body.id);
}
const download = (n) => asMember.get(`/api/documents/${documents.draft.id}/versions/${n}/download`);

describe('verdictul scanării', () => {
  it('I-EXT-01: clean → se poate descărca', async () => {
    await start({ mode: 'clean' });
    expect(await uploadAndScan()).toMatchObject({ scanStatus: 'clean', scanAttempts: 1 });
    expect((await download(3)).status).toBe(200);
  });

  it('I-EXT-02: infected → descărcare blocată', async () => {
    await start({ mode: 'infected' });
    expect(await uploadAndScan()).toMatchObject({ scanStatus: 'infected', scanAttempts: 1 });
    expect((await download(3)).status).toBe(409);
  });

  it.each([
    ['I-EXT-03', 'slow'],
    ['I-EXT-05', 'rate429'],
    ['serviciu cu erori', 'error500'],
  ])('%s: %s → 1 apel + 2 reîncercări, apoi failed', async (_, mode) => {
    await start({ mode });
    const version = await uploadAndScan();
    expect(version).toMatchObject({ scanStatus: 'failed', scanAttempts: 3 });
    expect(simulator.locals.attempts.get(version.id)).toBe(3);
    expect((await download(3)).status).toBe(409);
  });

  it('I-EXT-04: două erori 500, apoi clean', async () => {
    await start({ mode: 'flaky', flakyFails: 2 });
    expect(await uploadAndScan()).toMatchObject({ scanStatus: 'clean', scanAttempts: 3 });
  });

  it('și versiunea 1 a unui document nou este scanată', async () => {
    await start({ mode: 'clean' });
    const res = await asMember
      .post('/api/documents')
      .field('title', 'Nou')
      .field('folderId', String(orgA.folders.root.id))
      .attach('file', Buffer.from('nou'), 'nou.txt');
    expect(res.body.latestVersion.scanStatus).toBe('pending');
    await scanner.idle();
    const detail = await asMember.get(`/api/documents/${res.body.id}`);
    expect(detail.body.latestVersion.scanStatus).toBe('clean');
    expect(detail.body.permissions.allowedActions).toEqual(['submit']);
  });
});

describe('I-EXT-06 / U-08: răspunsuri duplicate', () => {
  it('aceeași versiune scanată de două ori în paralel: o singură tranziție', async () => {
    await start({ mode: 'clean' });
    const version = await uploadAndScan();
    await version.update({ scanStatus: 'pending' });
    scanner.enqueue(orgA.id, version);
    scanner.enqueue(orgA.id, version);
    await scanner.idle();
    expect(simulator.locals.attempts.get(version.id)).toBe(3);
    expect((await Version.findByPk(version.id)).scanStatus).toBe('clean');
  });

  it('un verdict sosit după finalizare este ignorat', async () => {
    await start({ mode: 'clean' });
    const version = await uploadAndScan();
    for (const scanStatus of ['infected', 'failed']) {
      expect(await finishScan({ orgId: orgA.id }, version.id, { scanStatus, scanAttempts: 9 })).toBe(false);
    }
    expect(await Version.findByPk(version.id)).toMatchObject({ scanStatus: 'clean', scanAttempts: 1 });
  });
});

describe('I-EXT-07: re-scanare', () => {
  const rescan = (agent, n) => agent.post(`/api/documents/${documents.draft.id}/versions/${n}/rescan`);
  const setScan = (scanStatus) =>
    Version.update({ scanStatus, scanAttempts: 3 }, { where: { id: documents.draft.versions[1].id } });

  it('adminul: failed → pending → clean; a doua cerere → 409', async () => {
    await start({ mode: 'clean' });
    await setScan('failed');
    const res = await rescan(asAdmin, 2);
    expect(res.status).toBe(202);
    expect(res.body).toMatchObject({ versionNumber: 2, scanStatus: 'pending' });
    expect(res.text).not.toContain('storageKey');
    await scanner.idle();
    expect(await Version.findByPk(res.body.id)).toMatchObject({ scanStatus: 'clean', scanAttempts: 1 });
    expect((await rescan(asAdmin, 2)).status).toBe(409);
  });

  it.each(['clean', 'infected', 'pending'])('versiune %s → 409, neschimbată și nescanată', async (scanStatus) => {
    await start({ mode: 'clean' });
    await setScan(scanStatus);
    expect((await rescan(asAdmin, 2)).status).toBe(409);
    await scanner.idle();
    expect((await Version.findByPk(documents.draft.versions[1].id)).scanStatus).toBe(scanStatus);
    expect(simulator.locals.attempts.size).toBe(0);
  });

  it('membrul, chiar proprietar → 403; versiune inexistentă → 404', async () => {
    await start({ mode: 'clean' });
    await setScan('failed');
    expect((await rescan(asMember, 2)).status).toBe(403);
    expect((await rescan(asAdmin, 99)).status).toBe(404);
    expect((await Version.findByPk(documents.draft.versions[1].id)).scanStatus).toBe('failed');
  });
});

describe('pornirea serverului și erorile interne', () => {
  it('recoverPending reia scanările rămase, din toate organizațiile, și nu atinge restul', async () => {
    await start({ mode: 'clean' });
    const ids = [orgA, orgB].map((org) => org.documents.draft.versions[1].id);
    await Version.update({ scanStatus: 'pending' }, { where: { id: ids } });
    await scanner.recoverPending();
    expect(await Version.count({ where: { id: ids, scanStatus: 'clean' } })).toBe(2);
    expect([...simulator.locals.attempts.keys()]).toEqual(ids);
    expect(await Version.count({ where: { scanStatus: 'infected' } })).toBe(3);
  });

  it('o eroare de DB la scrierea verdictului este logată, iar versiunea rămâne pending', async () => {
    await start({ mode: 'clean' });
    const logError = vi.fn();
    const broken = createScanner({ url: 'http://127.0.0.1:1', client: { backoffMs: [] }, logError });
    const spy = vi.spyOn(Version, 'update').mockRejectedValueOnce(new Error('SQLITE_FULL'));
    broken.enqueue(orgA.id, documents.draft.versions[0]);
    await broken.idle();
    spy.mockRestore();
    expect(logError).toHaveBeenCalledWith(expect.objectContaining({ message: 'SQLITE_FULL' }));
  });

  it('fără SCAN_URL nu se scanează nimic', async () => {
    await start({ mode: 'clean' });
    const off = createScanner({ url: '' });
    const { id } = documents.draft.versions[1];
    await Version.update({ scanStatus: 'pending' }, { where: { id } });
    off.enqueue(orgA.id, documents.draft.versions[1]);
    await off.recoverPending();
    await off.idle();
    expect((await Version.findByPk(id)).scanStatus).toBe('pending');
  });
});
