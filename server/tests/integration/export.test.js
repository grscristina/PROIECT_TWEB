// I-EXP-01..02 din docs/testing.md §5.2 (RF-10, UC-09, INV-07). Izolarea: tests/tenant/export.test.js.
import { randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { rmSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { Writable } from 'node:stream';
import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../../src/app.js';
import { config } from '../../src/config/env.js';
import { Document, Version } from '../../src/models/index.js';
import { writeExport } from '../../src/services/exportService.js';
import { TEST_PASSWORD, orgA, seedTestData } from '../fixtures/seed.js';
import { loginAs } from '../helpers.js';
import { downloadZip, readZip } from '../zip.js';

const { draft, inReview, approved, rejected, archived } = orgA.documents;
const ctx = { userId: orgA.admin.id, orgId: orgA.id, role: 'admin' };
const logError = vi.fn();
const app = createApp({ enableDocs: false, logError });
let asAdmin;

beforeEach(async () => {
  await seedTestData();
  logError.mockClear();
  asAdmin = await loginAs(app, orgA.admin.email);
});

const exportAll = async () => {
  const res = await downloadZip(asAdmin, '/api/export');
  expect(res.status).toBe(200);
  const entries = readZip(res.body);
  return { res, entries, metadata: JSON.parse(entries.get('metadata.json')) };
};

describe('I-EXP-01: adminul exportă organizația', () => {
  it('ZIP valid: metadata.json și ultima versiune clean a fiecărui document, inclusiv cele private', async () => {
    const { res, entries, metadata } = await exportAll();
    expect(res.headers['content-type']).toBe('application/zip');
    expect(res.headers['content-disposition']).toMatch(/^attachment; filename="?export-[0-9-]{10}.zip"?$/);
    expect(res.headers['cache-control']).toBe('no-store');

    // rejected: v2 este infected, deci se exportă v1
    const expected = [[draft, 2], [inReview, 1], [approved, 1], [rejected, 1], [archived, 1]];
    expect(metadata.orgId).toBe(orgA.id);
    expect(metadata.documents.map((d) => [d.id, d.version.versionNumber])).toEqual(expected.map(([d, n]) => [d.id, n]));
    expect(entries.size).toBe(1 + expected.length);
    for (const [i, [doc, n]] of expected.entries()) {
      const { file, version } = metadata.documents[i];
      expect(file).toBe(`documents/${doc.id}/${doc.versions[n - 1].originalName}`);
      expect(entries.get(file).toString()).toBe(doc.versions[n - 1].content);
      expect(version).toMatchObject({ scanStatus: 'clean', sha256: doc.versions[n - 1].sha256 });
    }
    expect(metadata.documents[3]).toMatchObject({
      orgId: orgA.id, title: rejected.title, description: rejected.description, tags: rejected.tags,
      status: 'rejected', rejectReason: 'Date incomplete.', ownerId: rejected.ownerId, folderId: rejected.folderId,
    });
    expect(entries.get('metadata.json').toString()).not.toContain('storageKey');
  });

  it.each(['pending', 'infected', 'failed'])('un document doar cu versiuni %s nu apare deloc', async (scanStatus) => {
    await Version.update({ scanStatus }, { where: { documentId: draft.id } });
    const { entries, metadata } = await exportAll();
    expect(metadata.documents.map((d) => d.id)).not.toContain(draft.id);
    expect([...entries.keys()].join()).not.toContain(`documents/${draft.id}/`);
  });

  it('organizație fără documente de exportat: arhivă validă, listă goală', async () => {
    await Version.update({ scanStatus: 'pending' }, { where: { orgId: orgA.id } });
    const { entries, metadata } = await exportAll();
    expect(metadata.documents).toEqual([]);
    expect([...entries.keys()]).toEqual(['metadata.json']);
  });

  it('nume cu diacritice și un fișier binar mare ajung neschimbate', async () => {
    const content = randomBytes(3 * 1024 * 1024);
    const { id, storageKey } = draft.versions[1];
    writeFileSync(path.join(config.uploadDir, storageKey), content);
    await Version.update({ originalName: 'Anexă țară (1).pdf' }, { where: { id } });
    const { entries } = await exportAll();
    expect(entries.get(`documents/${draft.id}/Anexă țară (1).pdf`).equals(content)).toBe(true);
  });

  it.each([1, 2, 5, 200])('citirea în loturi de %i nu pierde și nu dublează documente', async (batchSize) => {
    const chunks = [];
    const output = new Writable({ write(chunk, _encoding, cb) { chunks.push(chunk); cb(); } });
    await writeExport(ctx, output, { batchSize });
    const metadata = JSON.parse(readZip(Buffer.concat(chunks)).get('metadata.json'));
    expect(metadata.documents.map((d) => d.id)).toEqual([draft, inReview, approved, rejected, archived].map((d) => d.id));
  });
});

describe('I-EXP-02: cine nu poate exporta', () => {
  it('membru → 403, fără arhivă; fără sesiune → 401', async () => {
    const res = await (await loginAs(app, orgA.member1.email)).get('/api/export');
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('FORBIDDEN');
    expect(res.headers['content-disposition']).toBeUndefined();
    expect((await request(app).get('/api/export')).status).toBe(401);
  });
});

describe('erori în timpul exportului', () => {
  it('fișier lipsă de pe disc: descărcarea eșuează, nu dă o arhivă incompletă; serverul merge mai departe', async () => {
    rmSync(path.join(config.uploadDir, approved.versions[0].storageKey));
    await expect(downloadZip(asAdmin, '/api/export')).rejects.toThrow();
    expect(logError).toHaveBeenCalledTimes(1);
    expect(logError.mock.calls[0][0].code).toBe('ENOENT');
    expect((await asAdmin.get('/api/auth/me')).status).toBe(200);
  });

  it('eroare a bazei de date: descărcarea eșuează și eroarea este logată', async () => {
    const spy = vi.spyOn(Document, 'findAll').mockRejectedValue(new Error('DB oprită'));
    try {
      await expect(downloadZip(asAdmin, '/api/export')).rejects.toThrow();
    } finally {
      spy.mockRestore();
    }
    expect(logError.mock.calls.map(([err]) => err.message)).toEqual(['DB oprită']);
  });

  it('clientul întrerupe descărcarea: exportul se oprește, fără eroare în log', async () => {
    for (const { storageKey } of Object.values(orgA.documents).flatMap((d) => d.versions)) {
      writeFileSync(path.join(config.uploadDir, storageKey), randomBytes(8 * 1024 * 1024));
    }
    const login = await request(app).post('/api/auth/login').set('Origin', config.clientOrigin)
      .send({ email: orgA.admin.email, password: TEST_PASSWORD });
    let finished;
    const closed = new Promise((resolve) => { finished = resolve; });
    const server = http.createServer((req, res) => {
      res.once('close', () => finished(res.writableFinished));
      app(req, res);
    }).listen(0, '127.0.0.1');
    await once(server, 'listening');
    try {
      const req = http.get({ port: server.address().port, host: '127.0.0.1', path: '/api/export', headers: { Cookie: login.headers['set-cookie'][0].split(';')[0] } });
      const [res] = await once(req, 'response');
      expect(res.statusCode).toBe(200);
      await once(res, 'data');
      res.on('error', () => {});
      res.destroy();
      expect(await closed).toBe(false);
      await new Promise((resolve) => { setTimeout(resolve, 50); });
      expect(logError).not.toHaveBeenCalled();
    } finally {
      server.close();
    }
  });
});
