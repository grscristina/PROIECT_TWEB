// Fluxul de stări al documentului (RF-06, UC-04): I-WF-01..06 din docs/testing.md §5.2.
import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../../src/app.js';
import { config } from '../../src/config/env.js';
import { Document, Share, Version } from '../../src/models/index.js';
import { orgA, seedTestData } from '../fixtures/seed.js';
import { loginAs } from '../helpers.js';

const { admin, member1, member2 } = orgA;
const { draft, inReview, approved, rejected, archived } = orgA.documents;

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

const transition = (agent, id, body) => agent.post(`/api/documents/${id}/transitions`).send(body);
const statusOf = async (id) => (await Document.findByPk(id)).status;

describe('I-WF-01 / AC-04.1: submit', () => {
  it('proprietarul trimite la revizuire un draft cu ultima versiune clean → in_review', async () => {
    const res = await transition(asMember1, draft.id, { action: 'submit' });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ id: draft.id, status: 'in_review', permissions: { canEdit: true, allowedActions: [] } });
    expect(await statusOf(draft.id)).toBe('in_review');
  });

  it('un membru cu partajare edit poate trimite; unul cu read → 403', async () => {
    await Share.create({ orgId: orgA.id, documentId: draft.id, userId: member2.id, permission: 'read', grantedBy: member1.id });
    expect((await transition(asMember2, draft.id, { action: 'submit' })).status).toBe(403);
    await Share.update({ permission: 'edit' }, { where: { documentId: draft.id, userId: member2.id } });
    expect((await transition(asMember2, draft.id, { action: 'submit' })).status).toBe(200);
  });

  it('adminul poate trimite documentul altcuiva', async () => {
    expect((await transition(asAdmin, draft.id, { action: 'submit' })).body.status).toBe('in_review');
  });
});

describe('I-WF-02 / AC-04.2: submit fără versiune clean → 409 SCAN_NOT_CLEAN', () => {
  it.each(['pending', 'failed', 'infected'])('ultima versiune %s', async (scanStatus) => {
    await Version.update({ scanStatus }, { where: { documentId: draft.id, versionNumber: 2 } });
    const res = await transition(asMember1, draft.id, { action: 'submit' });
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('SCAN_NOT_CLEAN');
    expect(await statusOf(draft.id)).toBe('draft');
  });

  it('contează ultima versiune, nu prima (v1 clean, v2 pending)', async () => {
    await Version.update({ scanStatus: 'pending' }, { where: { documentId: draft.id, versionNumber: 2 } });
    expect((await transition(asMember1, draft.id, { action: 'submit' })).status).toBe(409);
  });
});

describe('I-WF-03 / AC-04.3: approve și archive', () => {
  it('adminul aprobă: approved, reviewedBy și reviewedAt setate', async () => {
    const before = Date.now();
    const res = await transition(asAdmin, inReview.id, { action: 'approve' });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ status: 'approved', reviewedBy: admin.id });
    const saved = await Document.findByPk(inReview.id);
    expect(saved).toMatchObject({ status: 'approved', reviewedBy: admin.id });
    expect(saved.reviewedAt.getTime()).toBeGreaterThanOrEqual(before - 1000);
  });

  it('adminul arhivează un document aprobat; archived este stare finală', async () => {
    expect((await transition(asAdmin, approved.id, { action: 'archive' })).body.status).toBe('archived');
    for (const action of ['submit', 'approve', 'reject', 'archive']) {
      const res = await transition(asAdmin, approved.id, { action, reason: 'x' });
      expect(res.status).toBe(409);
    }
  });
});

describe('I-WF-04 / AC-04.4: reject cere motiv', () => {
  it.each([[{}], [{ reason: '' }], [{ reason: '   ' }], [{ reason: 'x'.repeat(501) }]])('%j → 400, starea rămâne', async (extra) => {
    const res = await transition(asAdmin, inReview.id, { action: 'reject', ...extra });
    expect(res.status).toBe(400);
    expect(res.body.error.details[0].field).toBe('reason');
    expect(await statusOf(inReview.id)).toBe('in_review');
  });

  it('cu motiv → rejected, motivul salvat fără spații la capete', async () => {
    const res = await transition(asAdmin, inReview.id, { action: 'reject', reason: '  Lipsește semnătura.  ' });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ status: 'rejected', rejectReason: 'Lipsește semnătura.', reviewedBy: admin.id });
  });
});

describe('I-WF-05 / AC-04.5: un membru nu decide → 403', () => {
  it.each([
    ['approve', inReview],
    ['reject', inReview],
    ['archive', approved],
  ])('proprietarul (membru) încearcă %s → 403, starea rămâne', async (action, doc) => {
    const res = await transition(asMember1, doc.id, { action, reason: 'motiv' });
    expect(res.status).toBe(403);
    expect(await statusOf(doc.id)).toBe(doc.status);
  });

  it('un cititor (partajare read) nu poate nici trimite, nici decide', async () => {
    for (const action of ['submit', 'approve']) {
      expect((await transition(asMember2, inReview.id, { action })).status).toBe(403);
    }
  });
});

describe('I-WF-06 / AC-04.6: tranziții nepermise sau repetate → 409, starea rămâne', () => {
  it.each([
    ['approve', draft],
    ['archive', draft],
    ['reject', approved],
    ['submit', inReview],
    ['submit', rejected], // rejected revine în draft doar printr-o versiune nouă
    ['approve', archived],
  ])('%s din starea documentului %#', async (action, doc) => {
    const res = await transition(asAdmin, doc.id, { action, reason: 'motiv' });
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('INVALID_TRANSITION');
    expect(await statusOf(doc.id)).toBe(doc.status);
  });

  it('approve repetat: prima reușește, a doua → 409', async () => {
    expect((await transition(asAdmin, inReview.id, { action: 'approve' })).status).toBe(200);
    expect((await transition(asAdmin, inReview.id, { action: 'approve' })).status).toBe(409);
  });

  it('două cereri simultane (approve și reject): exact una reușește', async () => {
    const results = await Promise.all([
      transition(asAdmin, inReview.id, { action: 'approve' }),
      transition(asAdmin, inReview.id, { action: 'reject', reason: 'Nu.' }),
    ]);
    expect(results.map((r) => r.status).sort()).toEqual([200, 409]);
    const winner = results.find((r) => r.status === 200).body.status;
    expect(await statusOf(inReview.id)).toBe(winner);
  });
});

describe('validare și acces', () => {
  it.each([[{}], [{ action: 'delete' }], [{ action: 'APPROVE' }], [{ action: 'reject', reason: 5 }]])('%j → 400', async (body) => {
    expect((await transition(asAdmin, inReview.id, body)).status).toBe(400);
  });

  it('nevizibil → 404 (nu 403); inexistent → 404; fără sesiune → 401', async () => {
    expect((await transition(asMember2, draft.id, { action: 'submit' })).status).toBe(404);
    expect((await transition(asAdmin, 999999, { action: 'approve' })).status).toBe(404);
    const anonymous = await request(app)
      .post(`/api/documents/${draft.id}/transitions`)
      .set('Origin', config.clientOrigin)
      .send({ action: 'submit' });
    expect(anonymous.status).toBe(401);
  });
});
