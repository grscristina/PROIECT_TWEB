// I-VER-01..04, I-DL-01..02 din docs/testing.md §5.2 (UC-03, UC-06) și S-04. Scanarea: scan.test.js.
import { createHash } from 'node:crypto';
import { readdirSync, rmSync } from 'node:fs';
import path from 'node:path';
import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../../src/app.js';
import { config } from '../../src/config/env.js';
import { Document, Share, Version } from '../../src/models/index.js';
import { createNext } from '../../src/repositories/versionRepo.js';
import { orgA, seedTestData } from '../fixtures/seed.js';
import { loginAs } from '../helpers.js';

const { admin, member1, member2 } = orgA;
const { draft, inReview, approved, rejected, archived } = orgA.documents;
const CONTENT = Buffer.from('Versiune nouă\n');

const logError = vi.fn();
let app;
let asAdmin;
let asMember1;
let asMember2;

beforeEach(async () => {
  await seedTestData();
  logError.mockClear();
  app = createApp({ enableDocs: false, logError });
  asAdmin = await loginAs(app, admin.email);
  asMember1 = await loginAs(app, member1.email);
  asMember2 = await loginAs(app, member2.email);
});

const files = () => readdirSync(path.join(config.uploadDir, String(orgA.id))).sort();
const add = (agent, doc, name = 'nou.txt') => agent.post(`/api/documents/${doc.id}/versions`).attach('file', CONTENT, name);
const download = (agent, doc, n) => agent.get(`/api/documents/${doc.id}/versions/${n}/download`).buffer().parse((res, cb) => {
  const chunks = [];
  res.on('data', (chunk) => chunks.push(chunk)).on('end', () => cb(null, Buffer.concat(chunks)));
});

describe('istoric', () => {
  it('versiunile, cea mai nouă prima, fără storageKey', async () => {
    const res = await asMember1.get(`/api/documents/${rejected.id}/versions`);
    expect(res.status).toBe(200);
    expect(res.body.items.map((v) => [v.versionNumber, v.scanStatus])).toEqual([[2, 'infected'], [1, 'clean']]);
    expect(res.text).not.toMatch(/storageKey|orgId/);
  });

  it('cititorul vede istoricul; nevizibil → 404; fără sesiune → 401', async () => {
    expect((await asMember2.get(`/api/documents/${inReview.id}/versions`)).status).toBe(200);
    expect((await asMember2.get(`/api/documents/${draft.id}/versions`)).status).toBe(404);
    expect((await request(app).get(`/api/documents/${draft.id}/versions`)).status).toBe(401);
  });
});

describe('I-VER-01: versiune nouă', () => {
  it('draft: numărul n+1, pending, autor din sesiune, fișierul pe disc', async () => {
    const before = files();
    const res = await add(asMember1, draft);
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({
      versionNumber: 3, originalName: 'nou.txt', mimeType: 'text/plain', size: CONTENT.length,
      sha256: createHash('sha256').update(CONTENT).digest('hex'), scanStatus: 'pending', uploadedBy: member1.id,
    });
    expect(res.text).not.toMatch(/storageKey|orgId/);
    expect(await Document.findByPk(draft.id)).toMatchObject({ currentVersion: 3, status: 'draft' });
    expect(files()).toHaveLength(before.length + 1);
  });

  it('rejected revine în draft, fără datele respingerii', async () => {
    expect((await add(asMember1, rejected)).body.versionNumber).toBe(3);
    expect(await Document.findByPk(rejected.id)).toMatchObject({
      status: 'draft', currentVersion: 3, rejectReason: null, reviewedBy: null, reviewedAt: null,
    });
  });

  it('adminul și membrul cu share edit pot încărca', async () => {
    expect((await add(asAdmin, draft)).status).toBe(201);
    await Share.create({ orgId: orgA.id, documentId: draft.id, userId: member2.id, permission: 'edit', grantedBy: member1.id });
    expect((await add(asMember2, draft)).body).toMatchObject({ versionNumber: 4, uploadedBy: member2.id });
  });
});

describe('versiune refuzată: DB și disc neschimbate', () => {
  let before;
  const state = async () => ({
    files: files(),
    versions: await Version.count(),
    documents: JSON.stringify(await Document.findAll({ order: ['id'], raw: true })),
  });
  beforeEach(async () => {
    before = await state();
  });

  it.each([inReview, approved, archived])('I-VER-02: $status → 409 DOCUMENT_LOCKED', async (doc) => {
    const res = await add(asAdmin, doc);
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('DOCUMENT_LOCKED');
    expect(await state()).toEqual(before);
  });

  it('I-VER-03: cititor → 403; nevizibil → 404', async () => {
    expect((await add(asMember2, inReview)).status).toBe(403);
    expect((await add(asMember2, draft)).status).toBe(404);
    expect(await state()).toEqual(before);
  });

  it('fără fișier sau tip nepermis → 400; peste 10 MB → 413', async () => {
    const empty = await asMember1.post(`/api/documents/${draft.id}/versions`);
    expect(empty.status).toBe(400);
    expect(empty.body.error.details[0].field).toBe('file');
    expect((await add(asMember1, draft, 'virus.exe')).status).toBe(400);
    const big = Buffer.alloc(10 * 1024 * 1024 + 1);
    expect((await asMember1.post(`/api/documents/${draft.id}/versions`).attach('file', big, 'mare.txt')).status).toBe(413);
    expect(await state()).toEqual(before);
  });

  it('documentul trimis la revizuire în timpul încărcării → 409, fișierul este șters', async () => {
    // Starea se schimbă după verificări, chiar înainte de scriere.
    const original = Document.update.bind(Document);
    const spy = vi.spyOn(Document, 'update').mockImplementationOnce(async (values, options) => {
      await original({ status: 'in_review' }, { where: { id: draft.id }, transaction: options.transaction });
      return original(values, options);
    });
    const res = await add(asMember1, draft);
    spy.mockRestore();
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('DOCUMENT_LOCKED');
    expect(files()).toEqual(before.files);
    expect(await Version.count()).toBe(before.versions);
  });

  it('eroare la inserarea versiunii: tranzacția anulează și modificarea documentului', async () => {
    const ctx = { userId: member1.id, orgId: orgA.id, role: 'member' };
    const invalid = { originalName: 'x.txt', storageKey: 'x', mimeType: 'text/plain', size: 1, sha256: 'scurt' };
    await expect(createNext(ctx, rejected.id, invalid, { from: ['rejected'], status: 'draft' })).rejects.toThrow();
    expect(await state()).toEqual(before);
  });
});

describe('I-VER-04 / INV-05: încărcări simultane pe același document', () => {
  it('10 deodată: numere distincte și consecutive', async () => {
    const responses = await Promise.all(Array.from({ length: 10 }, () => add(asMember1, draft)));
    expect(responses.map((r) => r.status)).toEqual(Array(10).fill(201));
    const numbers = responses.map((r) => r.body.versionNumber).sort((a, b) => a - b);
    expect(numbers).toEqual([3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);
    expect((await Document.findByPk(draft.id)).currentVersion).toBe(12);
  });
});

describe('I-DL-01: descărcare', () => {
  it('versiune clean: conținutul exact, attachment, nosniff, fără cache, fără calea de pe disc', async () => {
    for (const version of draft.versions) {
      const res = await download(asMember1, draft, version.versionNumber);
      expect(res.status).toBe(200);
      expect(res.body.toString()).toBe(version.content);
      expect(res.headers['content-disposition']).toBe(`attachment; filename=${version.originalName}`);
      expect(res.headers['content-type']).toBe('application/octet-stream');
      expect(res.headers['x-content-type-options']).toBe('nosniff');
      expect(res.headers['cache-control']).toBe('no-store');
      expect(JSON.stringify(res.headers)).not.toContain(version.storageKey.split('/')[1]);
    }
  });

  it('S-04: HTML cu extensia .pdf și nume cu diacritice → tot attachment, fără execuție', async () => {
    const html = Buffer.from('<script>alert(1)</script>');
    const created = await asMember1.post(`/api/documents/${draft.id}/versions`).attach('file', html, 'Ofertă.pdf');
    await Version.update({ scanStatus: 'clean' }, { where: { id: created.body.id } });
    const res = await download(asMember1, draft, 3);
    expect(res.body).toEqual(html);
    expect(res.headers['content-type']).toBe('application/octet-stream');
    expect(res.headers['content-disposition']).toMatch(/^attachment; .*filename\*=UTF-8''Ofert%C4%83\.pdf$/);
  });

  it('cititorul (share read, visibility org) poate descărca; după revocare → 404', async () => {
    expect((await download(asMember2, inReview, 1)).status).toBe(200);
    expect((await download(asMember2, approved, 1)).status).toBe(200);
    await Share.destroy({ where: { id: orgA.share.id } });
    expect((await download(asMember2, inReview, 1)).status).toBe(404);
  });
});

describe('descărcare refuzată', () => {
  it.each(['pending', 'infected', 'failed'])('I-DL-02: %s → 409 SCAN_NOT_CLEAN, inclusiv pentru admin', async (scanStatus) => {
    await Version.update({ scanStatus }, { where: { id: draft.versions[0].id } });
    for (const agent of [asMember1, asAdmin]) {
      const res = await agent.get(`/api/documents/${draft.id}/versions/1/download`);
      expect(res.status).toBe(409);
      expect(res.body.error.code).toBe('SCAN_NOT_CLEAN');
      expect(res.text).not.toContain(draft.versions[0].content.trim());
    }
  });

  it('nevizibil sau versiune inexistentă → 404; număr invalid → 400; fără sesiune → 401', async () => {
    const url = `/api/documents/${draft.id}/versions`;
    expect((await asMember2.get(`${url}/1/download`)).status).toBe(404);
    expect((await asMember1.get(`${url}/99/download`)).status).toBe(404);
    expect((await asMember1.get(`${url}/0/download`)).status).toBe(400);
    expect((await asMember1.get(`${url}/..%2F1/download`)).status).toBe(400);
    expect((await request(app).get(`${url}/1/download`)).status).toBe(401);
  });

  it('fișier lipsă de pe disc → 500 fără cale în răspuns, eroarea ajunge în log', async () => {
    const { storageKey } = draft.versions[0];
    rmSync(path.join(config.uploadDir, storageKey));
    const res = await asMember1.get(`/api/documents/${draft.id}/versions/1/download`);
    expect(res.status).toBe(500);
    expect(res.body).toEqual({ error: { code: 'INTERNAL', message: 'A apărut o eroare internă.', details: [] } });
    expect(logError).toHaveBeenCalledOnce();
  });
});
