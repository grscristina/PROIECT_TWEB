// Pachet TEN, documente: T-READ-01, T-WRITE-01, T-WRITE-05 și T-WRITE-07 din docs/testing.md §6,
// pe cele 6 perechi de organizații, ca membru și ca admin. Se verifică și HTTP, și DB, și discul.
import { readdirSync } from 'node:fs';
import { beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../../src/app.js';
import { config } from '../../src/config/env.js';
import { Document, Version } from '../../src/models/index.js';
import { ORG_PAIRS, seedTestData } from '../fixtures/seed.js';
import { loginAs } from '../helpers.js';

const app = createApp({ enableDocs: false });
const snapshot = async () =>
  JSON.stringify([
    await Document.findAll({ order: ['id'], raw: true }),
    await Version.scope('withStorage').findAll({ order: ['id'], raw: true }),
  ]);
const allFiles = () => readdirSync(config.uploadDir, { recursive: true }).sort();

beforeEach(seedTestData);

describe.each(ORG_PAIRS)('$name', ({ attacker, target }) => {
  describe.each(['admin', 'member1'])('ca %s', (who) => {
    let agent;
    beforeEach(async () => {
      agent = await loginAs(app, attacker[who].email);
    });

    it('T-READ-01: GET /api/documents/:idY → 404, identic cu un ID inexistent, fără date din Y', async () => {
      const missing = await agent.get('/api/documents/999999');
      for (const doc of Object.values(target.documents)) {
        const res = await agent.get(`/api/documents/${doc.id}`);
        expect(res.status).toBe(404);
        expect(res.body).toEqual(missing.body);
        expect(res.text).not.toContain(target.slug);
      }
    });

    it('T-WRITE-01: PATCH /api/documents/:idY → 404, DB neschimbat', async () => {
      const before = await snapshot();
      for (const doc of Object.values(target.documents)) {
        for (const body of [{ title: 'Furat' }, { visibility: 'org' }, { folderId: attacker.folders.root.id }]) {
          expect((await agent.patch(`/api/documents/${doc.id}`).send(body)).status).toBe(404);
        }
      }
      expect(await snapshot()).toBe(before);
    });

    it('T-WRITE-05: POST /api/documents cu folderId din Y → 404, niciun document, niciun fișier', async () => {
      const before = await snapshot();
      const files = allFiles();
      for (const folder of Object.values(target.folders)) {
        const res = await agent
          .post('/api/documents')
          .field('title', 'Intrus')
          .field('folderId', String(folder.id))
          .attach('file', Buffer.from('intrus'), 'intrus.txt');
        expect(res.status).toBe(404);
      }
      expect(await snapshot()).toBe(before);
      expect(allFiles()).toEqual(files);
    });

    it('T-WRITE-07: mutarea propriului document într-un folder din Y → 404, folder neschimbat', async () => {
      const own = attacker.documents.approved; // vizibil și modificabil: member1 e proprietar, admin e admin
      const before = await snapshot();
      for (const folder of Object.values(target.folders)) {
        expect((await agent.patch(`/api/documents/${own.id}`).send({ folderId: folder.id })).status).toBe(404);
      }
      expect(await snapshot()).toBe(before);
      expect((await Document.findByPk(own.id)).folderId).toBe(own.folderId);
    });
  });
});
