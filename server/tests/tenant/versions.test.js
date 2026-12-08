// Pachet TEN, versiuni: T-READ-02, T-DL-01, T-WRITE-02 din docs/testing.md §6 și re-scanarea,
// pe cele 6 perechi de organizații, ca membru și ca admin.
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
    readdirSync(config.uploadDir, { recursive: true }).sort(),
  ]);

beforeEach(seedTestData);

describe.each(ORG_PAIRS)('$name', ({ attacker, target }) => {
  describe.each(['admin', 'member1'])('ca %s', (who) => {
    let agent;
    let missing;
    beforeEach(async () => {
      agent = await loginAs(app, attacker[who].email);
      missing = (await agent.get('/api/documents/999999')).body;
    });

    it('T-READ-02 și T-DL-01: istoricul și fișierele → 404, fără conținut', async () => {
      for (const doc of Object.values(target.documents)) {
        const urls = [`/api/documents/${doc.id}/versions`];
        for (const v of doc.versions) urls.push(`/api/documents/${doc.id}/versions/${v.versionNumber}/download`);
        for (const url of urls) {
          const res = await agent.get(url);
          expect(res.status).toBe(404);
          expect(res.body).toEqual(missing);
          expect(res.headers['content-disposition']).toBeUndefined();
        }
      }
    });

    it('T-WRITE-02: versiune nouă și re-scanare → refuzate, nimic în DB sau pe disc', async () => {
      const { draft, rejected } = target.documents;
      await Version.update({ scanStatus: 'failed' }, { where: { id: draft.versions[1].id } });
      const before = await snapshot();
      for (const doc of [draft, rejected]) {
        const res = await agent.post(`/api/documents/${doc.id}/versions`).attach('file', Buffer.from('intrus'), 'intrus.txt');
        expect(res.status).toBe(404);
        expect(res.body).toEqual(missing);
      }
      const rescan = await agent.post(`/api/documents/${draft.id}/versions/2/rescan`);
      expect(rescan.status).toBe(who === 'admin' ? 404 : 403);
      expect(await snapshot()).toBe(before);
    });
  });
});
