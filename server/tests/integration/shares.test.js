// Partajări în organizație (RF-09, UC-07): I-SH-01..03 din docs/testing.md §5.2.
import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../../src/app.js';
import { Share, User } from '../../src/models/index.js';
import { orgA, seedTestData } from '../fixtures/seed.js';
import { loginAs } from '../helpers.js';

const { admin, member1, member2 } = orgA;
const { draft, inReview, approved, archived } = orgA.documents;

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

const grant = (agent, docId, body) => agent.post(`/api/documents/${docId}/shares`).send(body);
const revoke = (agent, docId, userId) => agent.delete(`/api/documents/${docId}/shares/${userId}`);
const sharesOf = (documentId) => Share.findAll({ where: { documentId }, raw: true });

describe('listare', () => {
  it('proprietarul și adminul văd partajările, cu numele utilizatorului', async () => {
    const expected = {
      items: [{ userId: member2.id, userName: member2.name, permission: 'read', grantedBy: member1.id, createdAt: expect.any(String) }],
    };
    for (const agent of [asMember1, asAdmin]) {
      const res = await agent.get(`/api/documents/${inReview.id}/shares`);
      expect(res.status).toBe(200);
      expect(res.body).toEqual(expected);
    }
    expect((await asMember1.get(`/api/documents/${draft.id}/shares`)).body).toEqual({ items: [] });
  });

  it('cititorul → 403; documentul nevizibil → 404', async () => {
    expect((await asMember2.get(`/api/documents/${inReview.id}/shares`)).status).toBe(403);
    expect((await asMember2.get(`/api/documents/${draft.id}/shares`)).status).toBe(404);
  });
});

describe('I-SH-01 / AC-07.1: acordare read / edit în aceeași organizație', () => {
  it('read: colegul vede documentul, dar nu îl poate modifica', async () => {
    expect((await asMember2.get(`/api/documents/${draft.id}`)).status).toBe(404);
    const res = await grant(asMember1, draft.id, { userId: member2.id, permission: 'read' });
    expect(res.status).toBe(201);
    expect(res.body).toEqual({
      userId: member2.id, userName: member2.name, permission: 'read', grantedBy: member1.id, createdAt: expect.any(String),
    });
    expect(await sharesOf(draft.id)).toMatchObject([{ orgId: orgA.id, userId: member2.id, grantedBy: member1.id }]);
    expect((await asMember2.get(`/api/documents/${draft.id}`)).body.permissions).toMatchObject({ canEdit: false });
    expect((await asMember2.patch(`/api/documents/${draft.id}`).send({ title: 'X' })).status).toBe(403);
  });

  it('edit: colegul poate modifica metadatele', async () => {
    await grant(asMember1, draft.id, { userId: member2.id, permission: 'edit' });
    expect((await asMember2.patch(`/api/documents/${draft.id}`).send({ title: 'De editor' })).status).toBe(200);
  });

  it('adminul partajează documentul altcuiva; grantedBy = adminul', async () => {
    const res = await grant(asAdmin, archived.id, { userId: member1.id, permission: 'read' });
    expect(res.status).toBe(201);
    expect(res.body.grantedBy).toBe(admin.id);
  });

  it('T-INJ-01: orgId și grantedBy din corp sunt ignorate', async () => {
    await grant(asMember1, draft.id, { userId: member2.id, permission: 'read', orgId: 2, grantedBy: admin.id });
    expect(await sharesOf(draft.id)).toMatchObject([{ orgId: orgA.id, grantedBy: member1.id }]);
  });

  it('partajare dublă → 409; utilizator inexistent → 404', async () => {
    const dup = await grant(asMember1, inReview.id, { userId: member2.id, permission: 'edit' });
    expect(dup.status).toBe(409);
    expect((await sharesOf(inReview.id))[0].permission).toBe('read');
    expect((await grant(asMember1, draft.id, { userId: 999999, permission: 'read' })).status).toBe(404);
  });

  it('utilizator dezactivat sau proprietarul însuși → 400', async () => {
    await User.update({ active: false }, { where: { id: member2.id } });
    expect((await grant(asMember1, draft.id, { userId: member2.id, permission: 'read' })).status).toBe(400);
    expect((await grant(asAdmin, draft.id, { userId: member1.id, permission: 'read' })).status).toBe(400);
    expect(await sharesOf(draft.id)).toEqual([]);
  });

  it.each([
    [{}, 'userId'],
    [{ userId: member2.id }, 'permission'],
    [{ userId: member2.id, permission: 'admin' }, 'permission'],
    [{ userId: String(member2.id), permission: 'read' }, 'userId'],
    [{ userId: 0, permission: 'read' }, 'userId'],
  ])('%j → 400 pe câmpul %s', async (body, field) => {
    const res = await grant(asMember1, draft.id, body);
    expect(res.status).toBe(400);
    expect(res.body.error.details.map((d) => d.field)).toContain(field);
  });
});

describe('I-SH-02 / AC-07.3: revocare cu efect la următoarea cerere (INV-04)', () => {
  it('după revocare, colegul primește 404 la document, iar partajarea dispare', async () => {
    expect((await asMember2.get(`/api/documents/${inReview.id}`)).status).toBe(200);
    expect((await revoke(asMember1, inReview.id, member2.id)).status).toBe(204);
    expect((await asMember2.get(`/api/documents/${inReview.id}`)).status).toBe(404);
    expect((await asMember2.get(`/api/documents?q=${encodeURIComponent(inReview.title)}`)).body.total).toBe(0);
    expect(await sharesOf(inReview.id)).toEqual([]);
  });

  it('adminul revocă; partajare inexistentă → 404', async () => {
    expect((await revoke(asAdmin, inReview.id, member2.id)).status).toBe(204);
    expect((await revoke(asAdmin, inReview.id, member2.id)).status).toBe(404);
  });
});

describe('I-SH-03 / AC-07.4: doar proprietarul și adminul partajează', () => {
  it('un editor nu poate partaja mai departe și nu poate revoca → 403', async () => {
    await Share.update({ permission: 'edit' }, { where: { id: orgA.share.id } });
    const res = await grant(asMember2, inReview.id, { userId: admin.id, permission: 'read' });
    expect(res.status).toBe(403);
    expect((await revoke(asMember2, inReview.id, member2.id)).status).toBe(403);
    expect(await sharesOf(inReview.id)).toHaveLength(1);
  });

  it('un cititor (visibility org) nu poate partaja → 403', async () => {
    expect((await grant(asMember2, approved.id, { userId: admin.id, permission: 'read' })).status).toBe(403);
  });

  it('documentul nevizibil → 404, nu 403', async () => {
    expect((await grant(asMember2, draft.id, { userId: member2.id, permission: 'edit' })).status).toBe(404);
    expect(await sharesOf(draft.id)).toEqual([]);
  });

  it('fără sesiune → 401; ID-uri invalide → 400', async () => {
    expect((await request(app).get(`/api/documents/${draft.id}/shares`)).status).toBe(401);
    expect((await asMember1.get('/api/documents/abc/shares')).status).toBe(400);
    expect((await revoke(asMember1, draft.id, 'abc')).status).toBe(400);
  });
});
