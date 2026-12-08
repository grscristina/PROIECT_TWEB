// Pachet TEN: filtrarea centralizată pe organizație, la nivel de repository și service.
// Testele HTTP pe fiecare rută (T-READ, T-WRITE, T-SEARCH...) vin odată cu rutele.
import cookieParser from 'cookie-parser';
import express from 'express';
import { Op } from 'sequelize';
import { beforeEach, describe, expect, it } from 'vitest';
import { z } from 'zod';
import { createAuthRouter } from '../../src/routes/auth.js';
import { authenticate } from '../../src/middleware/authenticate.js';
import { createErrorHandler } from '../../src/middleware/errorHandler.js';
import { requireRole } from '../../src/middleware/requireRole.js';
import { validate } from '../../src/middleware/validate.js';
import { Document, Folder, Share } from '../../src/models/index.js';
import { findVisibleById } from '../../src/repositories/documentRepo.js';
import * as folderRepo from '../../src/repositories/folderRepo.js';
import { tenantScoped } from '../../src/repositories/tenantScoped.js';
import { getDocument } from '../../src/services/documentAccess.js';
import { canEdit, canShare, canView, relationTo } from '../../src/services/permissions.js';
import { ORGS, ORG_PAIRS, orgA, orgB, seedTestData } from '../fixtures/seed.js';
import { loginAs } from '../helpers.js';

const ctxOf = (user) => ({ userId: user.id, orgId: user.orgId, role: user.role });
const documents = tenantScoped(Document);
const folders = tenantScoped(Folder);
const NOT_FOUND = { status: 404, code: 'NOT_FOUND', message: 'Resursa nu există.' };
const FORBIDDEN = { status: 403, code: 'FORBIDDEN' };

beforeEach(seedTestData);

describe.each(ORG_PAIRS)('$name', ({ attacker, target }) => {
  describe.each(['admin', 'member1'])('ca %s', (who) => {
    const ctx = ctxOf(attacker[who]);

    it('citire după ID: nimic; listare și numărare: doar organizația proprie', async () => {
      for (const { id } of Object.values(target.documents)) {
        expect(await documents.findOne(ctx, { where: { id } })).toBeNull();
        expect(await findVisibleById(ctx, id)).toBeNull();
        await expect(getDocument(ctx, id)).rejects.toMatchObject(NOT_FOUND);
      }
      expect(await folderRepo.findById(ctx, target.folders.root.id)).toBeNull();

      const { rows, count } = await documents.findAndCountAll(ctx);
      expect(count).toBe(5);
      expect(await documents.count(ctx)).toBe(5);
      expect(rows.every((d) => d.orgId === attacker.id)).toBe(true);
    });

    it('orgId străin în where nu lărgește filtrul', async () => {
      expect(await documents.findAll(ctx, { where: { orgId: target.id } })).toEqual([]);
      const widened = await documents.findAll(ctx, { where: { [Op.or]: [{ orgId: target.id }, { orgId: attacker.id }] } });
      expect(widened).toHaveLength(5);
      expect(widened.every((d) => d.orgId === attacker.id)).toBe(true);
    });

    it('modificare și ștergere: 0 rânduri, baza de date neschimbată', async () => {
      const { id, title } = target.documents.draft;
      expect(await documents.update(ctx, { title: 'Furat' }, { where: { id } })).toBe(0);
      expect(await documents.destroy(ctx, { where: { id } })).toBe(0);
      expect((await Document.findByPk(id)).title).toBe(title);
    });
  });
});

describe('tenantScoped', () => {
  const ctx = ctxOf(orgA.member1);

  it('control pozitiv: modifică și șterge în organizația proprie', async () => {
    const { id } = orgA.documents.draft;
    expect(await documents.update(ctx, { title: 'Nou' }, { where: { id } })).toBe(1);
    expect((await Document.findByPk(id)).title).toBe('Nou');
    expect(await documents.destroy(ctx, { where: { id } })).toBe(1);
    expect(await Document.findByPk(id)).toBeNull();
  });

  it('fără where, șterge doar în organizația proprie', async () => {
    await tenantScoped(Share).destroy(ctx);
    expect((await Share.findAll({ order: ['orgId'] })).map((s) => s.orgId)).toEqual([2, 3]);
  });

  it('T-INJ-01: orgId din valori este ignorat la creare și la modificare', async () => {
    const created = await folders.create(ctx, { name: 'Nou', createdBy: ctx.userId, orgId: orgB.id });
    expect((await Folder.findByPk(created.id)).orgId).toBe(orgA.id);
    await folders.update(ctx, { name: 'Redenumit', orgId: orgB.id }, { where: { id: created.id } });
    expect(await Folder.findByPk(created.id)).toMatchObject({ orgId: orgA.id, name: 'Redenumit' });
  });

  it.each([[undefined], [{}], [{ orgId: null }], [{ orgId: '1' }]])('ctx fără organizație (%j) → eroare, nu toate datele', (bad) => {
    expect(() => documents.findAll(bad)).toThrow(/lipsește ctx.orgId/);
  });
});

describe('vizibilitatea în aceeași organizație', () => {
  it.each(ORGS)('$slug: filtrul SQL și relationTo dau același rezultat pentru toate documentele', async (org) => {
    const allDocuments = ORGS.flatMap((o) => Object.values(o.documents));
    const seen = {};
    for (const who of ['admin', 'member1', 'member2']) {
      const ctx = ctxOf(org[who]);
      seen[who] = [];
      for (const doc of allDocuments) {
        const share = org.share.documentId === doc.id && org.share.userId === ctx.userId ? org.share.permission : null;
        const found = (await findVisibleById(ctx, doc.id)) !== null;
        expect(found, `${who} / ${doc.title}`).toBe(canView(relationTo(ctx, doc, share)));
        if (found) seen[who].push(doc.status);
      }
    }
    expect(seen).toEqual({
      admin: ['draft', 'in_review', 'approved', 'rejected', 'archived'],
      member1: ['draft', 'in_review', 'approved', 'rejected'],
      member2: ['in_review', 'approved', 'archived'],
    });
  });

  it('getDocument: nevizibil → 404 identic cu inexistent; vizibil fără drept → 403', async () => {
    const ctx = ctxOf(orgA.member2);
    const { draft, inReview, archived } = orgA.documents;
    await expect(getDocument(ctx, draft.id, canEdit)).rejects.toMatchObject(NOT_FOUND);
    await expect(getDocument(ctx, 999999, canEdit)).rejects.toMatchObject(NOT_FOUND);
    await expect(getDocument(ctx, inReview.id, canEdit)).rejects.toMatchObject(FORBIDDEN);
    expect(await getDocument(ctx, inReview.id)).toMatchObject({ relation: 'viewer', document: { id: inReview.id } });
    expect(await getDocument(ctx, archived.id, canShare)).toMatchObject({ relation: 'owner' });
  });

  it('INV-04: schimbarea și revocarea partajării au efect la următoarea verificare', async () => {
    const ctx = ctxOf(orgA.member2);
    const { id } = orgA.documents.inReview;
    const where = { id: orgA.share.id };
    await Share.update({ permission: 'edit' }, { where });
    expect((await getDocument(ctx, id, canEdit)).relation).toBe('editor');
    await expect(getDocument(ctx, id, canShare)).rejects.toMatchObject(FORBIDDEN);
    await Share.destroy({ where });
    await expect(getDocument(ctx, id)).rejects.toMatchObject(NOT_FOUND);
  });
});

describe('lanțul complet al unei cereri: authenticate → validate → repository', () => {
  // Aplicație minimă cu piesele reale. Rutele complete au teste HTTP proprii
  // (tests/tenant/folders.test.js, tests/tenant/members.test.js).
  const app = express();
  app.use(cookieParser(), express.json());
  app.use('/api/auth', createAuthRouter());
  app.post('/folders', authenticate, validate({ body: z.object({ name: z.string() }) }), async (req, res) => {
    res.status(201).json(await folderRepo.create(req.ctx, req.valid.body));
  });
  app.get('/admin', authenticate, requireRole('admin'), (req, res) => res.json({ ok: true }));
  app.use(createErrorHandler());

  it('T-INJ-01: orgId și createdBy din corp, query și header sunt ignorate', async () => {
    const agent = await loginAs(app, orgA.member1.email);
    const res = await agent
      .post(`/folders?orgId=${orgB.id}`)
      .set('X-Org-Id', String(orgB.id))
      .send({ name: 'Injectat', orgId: orgB.id, createdBy: orgB.admin.id });
    expect(res.status).toBe(201);
    expect(await Folder.findByPk(res.body.id)).toMatchObject({ orgId: orgA.id, createdBy: orgA.member1.id });
    expect(await Folder.count({ where: { orgId: orgB.id } })).toBe(2);
  });

  it('nume duplicat → 409 CONFLICT; același nume în altă organizație este permis', async () => {
    const { name } = orgA.folders.root;
    const inA = await (await loginAs(app, orgA.member1.email)).post('/folders').send({ name });
    expect(inA.status).toBe(409);
    expect(inA.body.error.code).toBe('CONFLICT');
    expect(JSON.stringify(inA.body)).not.toMatch(/UNIQUE|ux_folders/);
    expect((await (await loginAs(app, orgB.member1.email)).post('/folders').send({ name })).status).toBe(201);
  });

  it('requireRole: admin → 200, membru → 403', async () => {
    expect((await (await loginAs(app, orgA.admin.email)).get('/admin')).status).toBe(200);
    expect((await (await loginAs(app, orgA.member1.email)).get('/admin')).status).toBe(403);
  });
});
