// Foldere (RF-03, UC-10): I-FLD-01, I-FLD-02 din docs/testing.md §5.2 și criteriile AC-10.1..AC-10.3.
import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../../src/app.js';
import { Folder } from '../../src/models/index.js';
import { orgA, orgB, seedTestData } from '../fixtures/seed.js';
import { loginAs } from '../helpers.js';

const { admin, member1, member2 } = orgA;
const { root, sub } = orgA.folders;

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

const folderJson = ({ id, parentId, name, createdBy }) => ({ id, parentId, name, createdBy, createdAt: expect.any(String) });

describe('listare și detaliu', () => {
  it('fără parentId: folderele rădăcină ale organizației', async () => {
    const res = await asMember2.get('/api/folders');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ items: [folderJson(root)] });
  });

  it('cu parentId: subfolderele, ordonate după nume', async () => {
    await asMember1.post('/api/folders').send({ name: 'Ab', parentId: root.id });
    const res = await asMember1.get(`/api/folders?parentId=${root.id}`);
    expect(res.status).toBe(200);
    expect(res.body.items.map((f) => f.name)).toEqual(['Ab', sub.name]);
  });

  it('detaliu: câmpurile din schema Folder, fără orgId', async () => {
    const res = await asMember2.get(`/api/folders/${sub.id}`);
    expect(res.status).toBe(200);
    expect(res.body).toEqual(folderJson(sub));
  });

  it('ID inexistent → 404, ID invalid → 400, fără sesiune → 401', async () => {
    expect((await asMember1.get('/api/folders/999999')).status).toBe(404);
    expect((await asMember1.get('/api/folders?parentId=999999')).status).toBe(404);
    expect((await asMember1.get('/api/folders/abc')).status).toBe(400);
    expect((await asMember1.get('/api/folders?parentId=0')).status).toBe(400);
    expect((await request(app).get('/api/folders')).status).toBe(401);
  });
});

describe('creare (AC-10.1)', () => {
  it('folder rădăcină: orgId și createdBy din sesiune', async () => {
    const res = await asMember2.post('/api/folders').send({ name: '  Facturi  ' });
    expect(res.status).toBe(201);
    expect(res.body).toEqual(folderJson({ id: res.body.id, parentId: null, name: 'Facturi', createdBy: member2.id }));
    expect(await Folder.findByPk(res.body.id)).toMatchObject({ orgId: orgA.id, createdBy: member2.id });
  });

  it('subfolder, inclusiv cu parentId: null explicit pentru rădăcină', async () => {
    const child = await asMember1.post('/api/folders').send({ name: 'Copil', parentId: sub.id });
    expect(child.status).toBe(201);
    expect(child.body.parentId).toBe(sub.id);
    expect((await asMember1.post('/api/folders').send({ name: 'Rădăcină', parentId: null })).body.parentId).toBeNull();
  });

  it('T-INJ-01: orgId și createdBy din corp sunt ignorate', async () => {
    const res = await asMember1.post('/api/folders').send({ name: 'Injectat', orgId: orgB.id, createdBy: orgB.admin.id });
    expect(res.status).toBe(201);
    expect(await Folder.findByPk(res.body.id)).toMatchObject({ orgId: orgA.id, createdBy: member1.id });
  });

  it('părinte inexistent → 404, nimic creat', async () => {
    const before = await Folder.count();
    expect((await asMember1.post('/api/folders').send({ name: 'X', parentId: 999999 })).status).toBe(404);
    expect(await Folder.count()).toBe(before);
  });

  it.each([
    [{}, 'name'],
    [{ name: '' }, 'name'],
    [{ name: '   ' }, 'name'],
    [{ name: 'x'.repeat(101) }, 'name'],
    [{ name: 'X', parentId: 0 }, 'parentId'],
    [{ name: 'X', parentId: '12' }, 'parentId'],
    [{ name: 'X', parentId: 1.5 }, 'parentId'],
  ])('date invalide %j → 400 pe câmpul %s', async (body, field) => {
    const res = await asMember1.post('/api/folders').send(body);
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
    expect(res.body.error.details.map((d) => d.field)).toContain(field);
  });

  it('I-FLD-01: nume duplicat în același părinte → 409; în alt părinte sau altă organizație → permis', async () => {
    const duplicate = await asMember1.post('/api/folders').send({ name: sub.name, parentId: root.id });
    expect(duplicate.status).toBe(409);
    expect(duplicate.body.error.code).toBe('CONFLICT');
    expect((await asMember1.post('/api/folders').send({ name: root.name })).status).toBe(409);
    expect((await asMember1.post('/api/folders').send({ name: sub.name })).status).toBe(201);
    const inB = await (await loginAs(app, orgB.member1.email)).post('/api/folders').send({ name: root.name });
    expect(inB.status).toBe(201);
  });
});

describe('redenumire', () => {
  it('creatorul redenumește', async () => {
    const res = await asMember1.patch(`/api/folders/${sub.id}`).send({ name: 'Nou' });
    expect(res.status).toBe(200);
    expect(res.body).toEqual(folderJson({ ...sub, name: 'Nou' }));
  });

  it('adminul redenumește folderul altcuiva', async () => {
    expect((await asAdmin.patch(`/api/folders/${sub.id}`).send({ name: 'De admin' })).status).toBe(200);
  });

  it('alt membru → 403, numele rămâne', async () => {
    const res = await asMember2.patch(`/api/folders/${sub.id}`).send({ name: 'Furat' });
    expect(res.status).toBe(403);
    expect((await Folder.findByPk(sub.id)).name).toBe(sub.name);
  });

  it('nume deja folosit în același părinte → 409', async () => {
    await asMember1.post('/api/folders').send({ name: 'Frate', parentId: root.id });
    expect((await asMember1.patch(`/api/folders/${sub.id}`).send({ name: 'Frate' })).status).toBe(409);
  });

  it('fără nume → 400, inexistent → 404', async () => {
    expect((await asMember1.patch(`/api/folders/${sub.id}`).send({})).status).toBe(400);
    expect((await asMember1.patch('/api/folders/999999').send({ name: 'X' })).status).toBe(404);
  });
});

describe('ștergere (AC-10.3)', () => {
  it('creatorul șterge un folder gol → 204', async () => {
    const { body } = await asMember2.post('/api/folders').send({ name: 'Gol' });
    expect((await asMember2.delete(`/api/folders/${body.id}`)).status).toBe(204);
    expect(await Folder.findByPk(body.id)).toBeNull();
  });

  it('adminul șterge folderul gol al altcuiva; alt membru → 403', async () => {
    const { body } = await asMember2.post('/api/folders').send({ name: 'Gol' });
    expect((await asMember1.delete(`/api/folders/${body.id}`)).status).toBe(403);
    expect(await Folder.findByPk(body.id)).not.toBeNull();
    expect((await asAdmin.delete(`/api/folders/${body.id}`)).status).toBe(204);
  });

  it('I-FLD-02: folder cu documente → 409, chiar dacă documentele nu sunt vizibile celui care șterge', async () => {
    // `sub` conține și documentul arhivat al lui member2, pe care member1 nu îl vede.
    const res = await asMember1.delete(`/api/folders/${sub.id}`);
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('CONFLICT');
    expect(await Folder.findByPk(sub.id)).not.toBeNull();
  });

  it('I-FLD-02: folder cu subfoldere (fără documente) → 409', async () => {
    const parent = await asMember2.post('/api/folders').send({ name: 'Părinte' });
    await asMember2.post('/api/folders').send({ name: 'Copil', parentId: parent.body.id });
    expect((await asMember2.delete(`/api/folders/${parent.body.id}`)).status).toBe(409);
  });

  it('inexistent → 404', async () => {
    expect((await asAdmin.delete('/api/folders/999999')).status).toBe(404);
  });
});
