// Pachet TEN, foldere: T-READ-03, T-WRITE-04 și T-WRITE-06 din docs/testing.md §6, pe cele 6 perechi de
// organizații, ca membru și ca admin. Fiecare test verifică și răspunsul HTTP, și baza de date.
import { beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../../src/app.js';
import { Folder } from '../../src/models/index.js';
import { ORG_PAIRS, seedTestData } from '../fixtures/seed.js';
import { loginAs } from '../helpers.js';

const app = createApp({ enableDocs: false });
const snapshot = async () => JSON.stringify(await Folder.findAll({ order: ['id'], raw: true }));

beforeEach(seedTestData);

describe.each(ORG_PAIRS)('$name', ({ attacker, target }) => {
  describe.each(['admin', 'member1'])('ca %s', (who) => {
    let agent;
    beforeEach(async () => {
      agent = await loginAs(app, attacker[who].email);
    });

    it('T-READ-03: folderele și conținutul lor → 404, identic cu un ID inexistent', async () => {
      const missing = await agent.get('/api/folders/999999');
      for (const folder of Object.values(target.folders)) {
        const res = await agent.get(`/api/folders/${folder.id}`);
        expect(res.status).toBe(404);
        expect(res.body).toEqual(missing.body);
        expect((await agent.get(`/api/folders?parentId=${folder.id}`)).status).toBe(404);
      }
      const roots = await agent.get(`/api/folders?orgId=${target.id}`);
      expect(roots.body.items.map((f) => f.id)).toEqual([attacker.folders.root.id]);
    });

    it('T-WRITE-04: ștergere și redenumire → 404, foldere neschimbate', async () => {
      // Folder gol în organizația țintă: altfel 409 „nu e gol” ar dezvălui existența lui.
      const empty = await Folder.create({ orgId: target.id, name: 'Gol', parentId: null, createdBy: target.admin.id });
      const before = await snapshot();
      for (const id of [empty.id, target.folders.root.id, target.folders.sub.id]) {
        expect((await agent.delete(`/api/folders/${id}`)).status).toBe(404);
        expect((await agent.patch(`/api/folders/${id}`).send({ name: 'Furat' })).status).toBe(404);
      }
      expect(await snapshot()).toBe(before);
    });

    it('T-WRITE-06: creare cu parentId din organizația țintă → 404, nimic creat', async () => {
      const before = await snapshot();
      for (const folder of Object.values(target.folders)) {
        const res = await agent.post('/api/folders').send({ name: 'Intrus', parentId: folder.id });
        expect(res.status).toBe(404);
      }
      expect(await snapshot()).toBe(before);
    });
  });
});
