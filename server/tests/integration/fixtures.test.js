// Verifică datele de test și loginAs: toate testele de integrare și TEN se bazează pe ele.
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../../src/app.js';
import { config } from '../../src/config/env.js';
import { Document, Folder, Organization, Share, User, Version } from '../../src/models/index.js';
import { ORGS, ORG_PAIRS, orgA, seedTestData } from '../fixtures/seed.js';
import { loginAs } from '../helpers.js';

const app = createApp({ enableDocs: false });

const snapshot = async () =>
  JSON.stringify(
    await Promise.all(
      [User, Folder, Document, Version, Share].map((model) => model.findAll({ order: ['id'], raw: true })),
    ),
  );

beforeEach(seedTestData);

describe('seedTestData', () => {
  it.each(ORGS)('$slug: 1 admin, 2 membri, 2 foldere, 5 documente în stări diferite, 1 partajare', async (org) => {
    const where = { orgId: org.id };
    expect(await User.count({ where: { ...where, role: 'admin' } })).toBe(1);
    expect(await User.count({ where: { ...where, role: 'member' } })).toBe(2);
    expect(await Folder.count({ where })).toBe(2);
    expect(await Share.count({ where })).toBe(1);
    const documents = await Document.findAll({ where, order: ['id'] });
    expect(documents.map((d) => d.status)).toEqual(['draft', 'in_review', 'approved', 'rejected', 'archived']);
  });

  it('ID-urile și datele din fixture sunt cele din baza de date', async () => {
    for (const org of ORGS) {
      for (const { versions, ...expected } of Object.values(org.documents)) {
        const doc = await Document.findByPk(expected.id);
        expect(doc.get()).toMatchObject(expected);
        expect(await Version.count({ where: { documentId: doc.id } })).toBe(versions.length);
      }
    }
  });

  it('fișierele există pe disc, cu hash-ul din baza de date și conținut diferit între organizații', async () => {
    const versions = await Version.scope('withStorage').findAll();
    expect(versions).toHaveLength(21);
    for (const version of versions) {
      const content = await readFile(path.join(config.uploadDir, version.storageKey));
      expect(createHash('sha256').update(content).digest('hex')).toBe(version.sha256);
    }
    expect(new Set(versions.map((v) => v.sha256)).size).toBe(21);
  });

  it('o nouă rulare șterge modificările și reface exact aceleași date', async () => {
    const before = await snapshot();
    await Organization.create({ name: 'În plus', slug: 'plus' });
    await Document.update({ title: 'Modificat' }, { where: { id: orgA.documents.draft.id } });
    await seedTestData();
    expect(await snapshot()).toBe(before);
    expect(await Organization.count()).toBe(3);
  });

  it('fișierele de test nu ajung în server/uploads', () => {
    expect(path.resolve(config.uploadDir)).not.toBe(path.resolve('uploads'));
  });

  it('ORG_PAIRS conține cele 6 perechi ordonate', () => {
    expect(ORG_PAIRS.map((p) => p.name)).toEqual([
      'orgA → orgB', 'orgA → orgC', 'orgB → orgA', 'orgB → orgC', 'orgC → orgA', 'orgC → orgB',
    ]);
  });
});

describe('loginAs', () => {
  it.each(ORGS.flatMap((org) => [org.admin, org.member1, org.member2].map((user) => ({ org, user, email: user.email }))))(
    '$email: sesiune cu rolul și organizația corecte',
    async ({ org, user, email }) => {
      const agent = await loginAs(app, email);
      const me = await agent.get('/api/auth/me');
      expect(me.body).toMatchObject({ id: user.id, role: user.role, organization: { id: org.id } });
    },
  );

  it('trimite Origin automat la POST, iar sesiunile sunt independente', async () => {
    const admin = await loginAs(app, orgA.admin.email);
    const member = await loginAs(app, orgA.member1.email);
    expect((await admin.post('/api/auth/logout')).status).toBe(204);
    expect((await admin.get('/api/auth/me')).status).toBe(401);
    expect((await member.get('/api/auth/me')).status).toBe(200);
  });

  it('eroare clară când autentificarea nu reușește', async () => {
    await expect(loginAs(app, 'nimeni@orga.test')).rejects.toThrow(/loginAs\(nimeni@orga.test\) a eșuat: 401/);
  });
});
