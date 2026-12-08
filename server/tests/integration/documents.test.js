// Documente (RF-04, UC-02): I-DOC-01..03 din docs/testing.md §5.2, detaliul și modificarea metadatelor.
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../../src/app.js';
import { config } from '../../src/config/env.js';
import { Document, Share, Version } from '../../src/models/index.js';
import { orgA, orgB, seedTestData } from '../fixtures/seed.js';
import { loginAs } from '../helpers.js';

const { admin, member1, member2 } = orgA;
const { root, sub } = orgA.folders;
const { draft, inReview, approved } = orgA.documents;
const CONTENT = Buffer.from('Conținut de test\n');

let app;
let asAdmin;
let asMember1;
let asMember2;

beforeEach(async () => {
  await seedTestData();
  app = createApp({ enableDocs: false });
  asAdmin = await loginAs(app, admin.email);
  asMember1 = await loginAs(app, member1.email);
  asMember2 = await loginAs(app, member2.email);
});

/** Fișierele de pe disc ale organizației (seed-ul pune câte unul pentru fiecare versiune). */
const filesOf = (orgId) => readdirSync(path.join(config.uploadDir, String(orgId))).sort();

/** POST /api/documents multipart. `fields` sunt câmpurile text; `file` = [conținut, nume] sau null. */
function upload(agent, fields, file = [CONTENT, 'nota.txt']) {
  const req = agent.post('/api/documents');
  for (const [key, value] of Object.entries(fields)) req.field(key, String(value));
  if (file) req.attach('file', file[0], file[1]);
  return req;
}

describe('creare (I-DOC-01, AC-02.1)', () => {
  it('document în draft, versiunea 1 pending, proprietar și organizație din sesiune', async () => {
    const before = filesOf(orgA.id);
    const res = await upload(asMember1, { title: 'Raport nou', folderId: root.id });
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({
      folderId: root.id, ownerId: member1.id, title: 'Raport nou', description: null, tags: [],
      visibility: 'private', status: 'draft', currentVersion: 1, reviewedBy: null, rejectReason: null,
      latestVersion: {
        versionNumber: 1, originalName: 'nota.txt', mimeType: 'text/plain', size: CONTENT.length,
        sha256: createHash('sha256').update(CONTENT).digest('hex'), scanStatus: 'pending', uploadedBy: member1.id,
      },
      permissions: { canEdit: true, canShare: true, allowedActions: [] }, // submit cere o versiune clean
    });
    expect(JSON.stringify(res.body)).not.toMatch(/storageKey|orgId/);

    expect(await Document.findByPk(res.body.id)).toMatchObject({ orgId: orgA.id, ownerId: member1.id, status: 'draft' });
    const version = await Version.scope('withStorage').findOne({ where: { documentId: res.body.id } });
    expect(version).toMatchObject({ orgId: orgA.id, versionNumber: 1, scanStatus: 'pending' });
    expect(version.storageKey).toMatch(new RegExp(`^${orgA.id}/[0-9a-f-]{36}$`));
    expect(readFileSync(path.join(config.uploadDir, version.storageKey))).toEqual(CONTENT);
    expect(filesOf(orgA.id)).toHaveLength(before.length + 1);
  });

  it('descriere, etichete, vizibilitate; nume de fișier cu diacritice păstrat', async () => {
    const res = await upload(
      asMember2,
      { title: '  Ofertă  ', folderId: sub.id, description: 'Detalii', tags: '["urgent","client"]', visibility: 'org' },
      [Buffer.from('%PDF-1.4'), 'Ofertă ședință.PDF'],
    );
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({
      title: 'Ofertă', folderId: sub.id, description: 'Detalii', tags: ['urgent', 'client'], visibility: 'org',
      latestVersion: { originalName: 'Ofertă ședință.PDF', mimeType: 'application/pdf' },
    });
  });

  it('S-03: numele cu căi este curățat; fișierul stă sub uploads/<orgId>/<uuid>', async () => {
    const res = await upload(asMember1, { title: 'Traversare', folderId: root.id }, [CONTENT, '../../etc/passwd.txt']);
    expect(res.status).toBe(201);
    expect(res.body.latestVersion.originalName).toBe('passwd.txt');
    const { storageKey } = await Version.scope('withStorage').findOne({ where: { documentId: res.body.id } });
    expect(storageKey.startsWith(`${orgA.id}/`)).toBe(true);
    expect(existsSync(path.join(config.uploadDir, '..', 'etc'))).toBe(false);
  });

  it('I-DOC-02 / T-INJ-01: orgId, ownerId, status și currentVersion din corp sunt ignorate', async () => {
    const res = await upload(asMember1, {
      title: 'Injectat', folderId: root.id, orgId: orgB.id, ownerId: orgB.admin.id, status: 'approved', currentVersion: 7,
    });
    expect(res.status).toBe(201);
    expect(await Document.findByPk(res.body.id)).toMatchObject({
      orgId: orgA.id, ownerId: member1.id, status: 'draft', currentVersion: 1,
    });
  });
});

describe('încărcări simultane', () => {
  it('20 de documente în același timp: toate create, fiecare cu versiunea 1 și fișierul lui', async () => {
    const before = filesOf(orgA.id).length;
    const responses = await Promise.all(
      Array.from({ length: 20 }, (_, i) => upload(asMember1, { title: `Simultan ${i}`, folderId: root.id })),
    );
    expect(responses.map((res) => res.status)).toEqual(Array(20).fill(201));
    const ids = responses.map((res) => res.body.id);
    expect(new Set(ids).size).toBe(20);
    expect(await Version.count({ where: { documentId: ids, versionNumber: 1 } })).toBe(20);
    expect(filesOf(orgA.id)).toHaveLength(before + 20);
  });
});

describe('creare invalidă (I-DOC-03, AC-02.3, AC-02.4): nimic în DB, niciun fișier rămas pe disc', () => {
  let documentsBefore;
  let filesBefore;
  beforeEach(async () => {
    documentsBefore = await Document.count();
    filesBefore = filesOf(orgA.id);
  });
  const expectNothingCreated = async () => {
    expect(await Document.count()).toBe(documentsBefore);
    expect(filesOf(orgA.id)).toEqual(filesBefore);
  };

  it('fișier peste 10 MB → 413', async () => {
    const big = Buffer.alloc(10 * 1024 * 1024 + 1, 'a');
    const res = await upload(asMember1, { title: 'Mare', folderId: root.id }, [big, 'mare.txt']);
    expect(res.status).toBe(413);
    expect(res.body.error.code).toBe('PAYLOAD_TOO_LARGE');
    await expectNothingCreated();
  });

  it('exact 10 MB este acceptat', async () => {
    const res = await upload(asMember1, { title: 'Limită', folderId: root.id }, [Buffer.alloc(10 * 1024 * 1024), 'limita.txt']);
    expect(res.status).toBe(201);
  });

  it.each(['script.exe', 'pagina.html', 'fara-extensie', 'arhiva.pdf.zip'])('tip nepermis (%s) → 400 pe câmpul file', async (name) => {
    const res = await upload(asMember1, { title: 'X', folderId: root.id }, [CONTENT, name]);
    expect(res.status).toBe(400);
    expect(res.body.error.details.map((d) => d.field)).toContain('file');
    await expectNothingCreated();
  });

  it.each([
    [{ folderId: root.id }, 'title'],
    [{ title: '   ', folderId: root.id }, 'title'],
    [{ title: 'x'.repeat(201), folderId: root.id }, 'title'],
    [{ title: 'X' }, 'folderId'],
    [{ title: 'X', folderId: 'abc' }, 'folderId'],
    [{ title: 'X', folderId: 0 }, 'folderId'],
    [{ title: 'X', folderId: root.id, tags: 'urgent' }, 'tags'],
    [{ title: 'X', folderId: root.id, tags: JSON.stringify(Array.from({ length: 11 }, (_, i) => `t${i}`)) }, 'tags'],
    [{ title: 'X', folderId: root.id, tags: '[""]' }, 'tags.0'],
    [{ title: 'X', folderId: root.id, visibility: 'public' }, 'visibility'],
    [{ title: 'X', folderId: root.id, description: 'd'.repeat(2001) }, 'description'],
  ])('%j → 400 pe câmpul %s, fișierul încărcat este șters', async (fields, field) => {
    const res = await upload(asMember1, fields);
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
    expect(res.body.error.details.map((d) => d.field)).toContain(field);
    await expectNothingCreated();
  });

  it('fără fișier → 400 pe câmpul file (și pentru o cerere JSON)', async () => {
    const res = await upload(asMember1, { title: 'X', folderId: root.id }, null);
    expect(res.status).toBe(400);
    expect(res.body.error.details).toEqual([{ field: 'file', message: 'Fișierul este obligatoriu.' }]);
    const json = await asMember1.post('/api/documents').send({ title: 'X', folderId: root.id });
    expect(json.status).toBe(400);
    expect(json.body.error.details[0].field).toBe('file');
    await expectNothingCreated();
  });

  it('două fișiere → 400', async () => {
    const res = await asMember1
      .post('/api/documents')
      .field('title', 'X')
      .field('folderId', String(root.id))
      .attach('file', CONTENT, 'a.txt')
      .attach('file', CONTENT, 'b.txt');
    expect(res.status).toBe(400);
    expect(await Document.count()).toBe(documentsBefore);
  });

  it('folder inexistent → 404', async () => {
    const res = await upload(asMember1, { title: 'X', folderId: 999999 });
    expect(res.status).toBe(404);
    await expectNothingCreated();
  });

  it('fără sesiune → 401, fără Origin → 403', async () => {
    expect((await request(app).post('/api/documents').set('Origin', config.clientOrigin)).status).toBe(401);
    expect((await request(app).post('/api/documents')).status).toBe(403);
  });
});

describe('detaliu', () => {
  it('proprietarul: ultima versiune și acțiunea submit (ultima versiune clean)', async () => {
    const res = await asMember1.get(`/api/documents/${draft.id}`);
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      id: draft.id, title: draft.title, description: draft.description, tags: draft.tags, currentVersion: 2,
      latestVersion: { versionNumber: 2, scanStatus: 'clean', originalName: 'draft-v2.txt' },
      permissions: { canEdit: true, canShare: true, allowedActions: ['submit'] },
    });
    expect(JSON.stringify(res.body)).not.toMatch(/storageKey|orgId/);
  });

  it('adminul: approve și reject pentru un document în revizuire', async () => {
    const res = await asAdmin.get(`/api/documents/${inReview.id}`);
    expect(res.body.permissions).toEqual({ canEdit: true, canShare: true, allowedActions: ['approve', 'reject'] });
  });

  it('cititorul (share read, visibility org): doar vede', async () => {
    const none = { canEdit: false, canShare: false, allowedActions: [] };
    expect((await asMember2.get(`/api/documents/${inReview.id}`)).body.permissions).toEqual(none);
    expect((await asMember2.get(`/api/documents/${approved.id}`)).body.permissions).toEqual(none);
  });

  it('nevizibil → 404 identic cu inexistent; ID invalid → 400; fără sesiune → 401', async () => {
    const missing = await asMember2.get('/api/documents/999999');
    const hidden = await asMember2.get(`/api/documents/${draft.id}`);
    expect(hidden.status).toBe(404);
    expect(hidden.body).toEqual(missing.body);
    expect((await asMember2.get('/api/documents/abc')).status).toBe(400);
    expect((await request(app).get(`/api/documents/${draft.id}`)).status).toBe(401);
  });
});

describe('metadate și mutare (PATCH)', () => {
  const patch = (agent, id, body) => agent.patch(`/api/documents/${id}`).send(body);

  it('proprietarul schimbă titlul, descrierea, etichetele și vizibilitatea', async () => {
    const res = await patch(asMember1, draft.id, { title: 'Titlu nou', description: '', tags: ['a', 'b'], visibility: 'org' });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ title: 'Titlu nou', description: null, tags: ['a', 'b'], visibility: 'org' });
    expect(await Document.findByPk(draft.id)).toMatchObject({ title: 'Titlu nou', tags: ['a', 'b'], visibility: 'org' });
  });

  it('mutare în alt folder al organizației', async () => {
    const res = await patch(asMember1, draft.id, { folderId: sub.id });
    expect(res.status).toBe(200);
    expect((await Document.findByPk(draft.id)).folderId).toBe(sub.id);
  });

  it('folder inexistent → 404, documentul rămâne în folderul lui', async () => {
    expect((await patch(asMember1, draft.id, { folderId: 999999 })).status).toBe(404);
    expect((await Document.findByPk(draft.id)).folderId).toBe(root.id);
  });

  it('adminul modifică documentul altcuiva, inclusiv vizibilitatea', async () => {
    expect((await patch(asAdmin, draft.id, { title: 'De admin', visibility: 'org' })).status).toBe(200);
  });

  it('cu partajare edit: modifică titlul, dar nu și vizibilitatea (403)', async () => {
    await Share.update({ permission: 'edit' }, { where: { id: orgA.share.id } });
    expect((await patch(asMember2, inReview.id, { title: 'De editor' })).status).toBe(200);
    expect((await patch(asMember2, inReview.id, { visibility: 'private' })).status).toBe(200); // neschimbată
    const res = await patch(asMember2, inReview.id, { visibility: 'org' });
    expect(res.status).toBe(403);
    expect((await Document.findByPk(inReview.id)).visibility).toBe('private');
  });

  it('cititor → 403; nevizibil → 404; documentul rămâne neschimbat', async () => {
    expect((await patch(asMember2, inReview.id, { title: 'Furat' })).status).toBe(403);
    expect((await patch(asMember2, approved.id, { title: 'Furat' })).status).toBe(403);
    expect((await patch(asMember2, draft.id, { title: 'Furat' })).status).toBe(404);
    for (const doc of [inReview, approved, draft]) expect((await Document.findByPk(doc.id)).title).toBe(doc.title);
  });

  it('T-INJ-01: orgId, ownerId, status și currentVersion din corp sunt ignorate', async () => {
    const res = await patch(asMember1, draft.id, {
      title: 'Ok', orgId: orgB.id, ownerId: member2.id, status: 'approved', currentVersion: 9, reviewedBy: admin.id,
    });
    expect(res.status).toBe(200);
    expect(await Document.findByPk(draft.id)).toMatchObject({
      orgId: orgA.id, ownerId: member1.id, status: 'draft', currentVersion: 2, reviewedBy: null,
    });
  });

  it.each([
    [{}, ''],
    [{ title: '' }, 'title'],
    [{ tags: 'a' }, 'tags'],
    [{ tags: Array.from({ length: 11 }, (_, i) => `t${i}`) }, 'tags'],
    [{ visibility: 'public' }, 'visibility'],
    [{ folderId: '12' }, 'folderId'],
  ])('%j → 400', async (body, field) => {
    const res = await patch(asMember1, draft.id, body);
    expect(res.status).toBe(400);
    expect(res.body.error.details.map((d) => d.field)).toContain(field);
  });
});
