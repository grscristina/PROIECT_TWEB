// S-01 (docs/testing.md §7.3): IDOR în aceeași organizație. Un membru fără partajare nu poate
// deschide sau modifica documentul `private` al unui coleg, chiar dacă îi știe ID-ul.
// Răspunsul este 404, identic cu un ID inexistent: nici existența documentului nu se dezvăluie.
import { beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../../src/app.js';
import { Document, Share } from '../../src/models/index.js';
import { ORGS, seedTestData } from '../fixtures/seed.js';
import { loginAs } from '../helpers.js';

const app = createApp({ enableDocs: false });

beforeEach(seedTestData);

describe.each(ORGS)('S-01: $slug', (org) => {
  // member1 → documentele private ale lui member1 pe care member2 nu le vede, și invers.
  const cases = [
    { attacker: 'member2', victim: 'member1', doc: org.documents.draft },
    { attacker: 'member2', victim: 'member1', doc: org.documents.rejected },
    { attacker: 'member1', victim: 'member2', doc: org.documents.archived },
  ];

  it.each(cases)('$attacker nu deschide documentul privat „$doc.title” al lui $victim', async ({ attacker, doc }) => {
    const agent = await loginAs(app, org[attacker].email);
    const missing = await agent.get('/api/documents/999999');
    const res = await agent.get(`/api/documents/${doc.id}`);
    expect(res.status).toBe(404);
    expect(res.body).toEqual(missing.body);
    expect(res.text).not.toContain(doc.title);
  });

  it.each(cases)('$attacker nu modifică documentul privat „$doc.title” al lui $victim', async ({ attacker, doc }) => {
    const agent = await loginAs(app, org[attacker].email);
    const before = JSON.stringify(await Document.findByPk(doc.id, { raw: true }));
    for (const body of [{ title: 'Furat' }, { visibility: 'org' }, { folderId: org.folders.root.id }]) {
      expect((await agent.patch(`/api/documents/${doc.id}`).send(body)).status).toBe(404);
    }
    expect(JSON.stringify(await Document.findByPk(doc.id, { raw: true }))).toBe(before);
  });

  it('control pozitiv: după o partajare read, colegul îl vede; după revocare, din nou 404', async () => {
    const { draft } = org.documents;
    const agent = await loginAs(app, org.member2.email);
    const share = await Share.create({
      orgId: org.id, documentId: draft.id, userId: org.member2.id, permission: 'read', grantedBy: org.member1.id,
    });
    expect((await agent.get(`/api/documents/${draft.id}`)).status).toBe(200);
    await share.destroy();
    expect((await agent.get(`/api/documents/${draft.id}`)).status).toBe(404);
  });
});
