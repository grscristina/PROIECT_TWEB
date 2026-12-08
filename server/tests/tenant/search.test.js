// Pachet TEN, listare și căutare: T-SEARCH-01..03 din docs/testing.md §6, pe cele 6 perechi de
// organizații, ca membru și ca admin.
import { beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../../src/app.js';
import { Document } from '../../src/models/index.js';
import { ORG_PAIRS, seedTestData } from '../fixtures/seed.js';
import { loginAs } from '../helpers.js';

const app = createApp({ enableDocs: false });
const EMPTY = { items: [], total: 0 };

beforeAll(seedTestData); // testele doar citesc

describe.each(ORG_PAIRS)('$name', ({ attacker, target }) => {
  describe.each(['admin', 'member1'])('ca %s', (who) => {
    let agent;
    beforeAll(async () => {
      agent = await loginAs(app, attacker[who].email);
    });

    it('T-SEARCH-01: titlul unic, descrierea și eticheta din Y → listă goală, total 0', async () => {
      for (const doc of Object.values(target.documents)) {
        const res = await agent.get(`/api/documents?q=${encodeURIComponent(doc.title)}`);
        expect(res.status).toBe(200);
        expect(res.body).toMatchObject(EMPTY);
      }
      for (const query of [`q=${target.slug}`, `tag=${target.slug}`, `q=${encodeURIComponent(`Descriere ${target.slug}`)}`]) {
        expect((await agent.get(`/api/documents?${query}`)).body).toMatchObject(EMPTY);
      }
    });

    it('T-SEARCH-02: folderId / ownerId din Y → 200, niciun document din Y', async () => {
      const queries = [
        ...Object.values(target.folders).map((f) => `folderId=${f.id}`),
        ...[target.admin, target.member1, target.member2].map((u) => `ownerId=${u.id}`),
      ];
      for (const query of queries) {
        const res = await agent.get(`/api/documents?${query}&pageSize=100`);
        expect(res.status).toBe(200);
        expect(res.body).toMatchObject(EMPTY);
      }
    });

    it('T-SEARCH-03: fără filtru (și cu ?orgId=Y) → doar documentele organizației proprii', async () => {
      const visible = who === 'admin' ? 5 : 4;
      for (const query of ['', `?orgId=${target.id}`, `?pageSize=100&orgId=${target.id}`]) {
        const res = await agent.get(`/api/documents${query}`);
        expect(res.status).toBe(200);
        expect(res.body.total).toBe(visible);
        const orgIds = await Promise.all(res.body.items.map(async (d) => (await Document.findByPk(d.id)).orgId));
        expect(orgIds).toEqual(Array(visible).fill(attacker.id));
      }
    });
  });
});
