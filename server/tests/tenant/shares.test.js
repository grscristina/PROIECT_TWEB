// Pachet TEN, partajări: T-READ-05 și T-WRITE-08 din docs/testing.md §6, pe cele 6 perechi de
// organizații, ca membru și ca admin. Se verifică și răspunsul HTTP, și tabelul shares.
import { beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../../src/app.js';
import { Share } from '../../src/models/index.js';
import { ORG_PAIRS, seedTestData } from '../fixtures/seed.js';
import { loginAs } from '../helpers.js';

const app = createApp({ enableDocs: false });
const snapshot = async () => JSON.stringify(await Share.findAll({ order: ['id'], raw: true }));

beforeEach(seedTestData);

describe.each(ORG_PAIRS)('$name', ({ attacker, target }) => {
  describe.each(['admin', 'member1'])('ca %s', (who) => {
    let agent;
    beforeEach(async () => {
      agent = await loginAs(app, attacker[who].email);
    });

    it('T-READ-05: partajările documentelor din Y → 404, identic cu un ID inexistent', async () => {
      const missing = await agent.get('/api/documents/999999/shares');
      for (const doc of Object.values(target.documents)) {
        const res = await agent.get(`/api/documents/${doc.id}/shares`);
        expect(res.status).toBe(404);
        expect(res.body).toEqual(missing.body);
      }
    });

    it('T-WRITE-08: partajarea propriului document către un utilizator din Y → 404, nicio partajare', async () => {
      const own = attacker.documents.draft; // member1 e proprietar, admin e admin: amândoi pot partaja
      const before = await snapshot();
      for (const user of [target.admin, target.member1, target.member2]) {
        for (const permission of ['read', 'edit']) {
          const res = await agent.post(`/api/documents/${own.id}/shares`).send({ userId: user.id, permission });
          expect(res.status).toBe(404);
        }
      }
      expect(await snapshot()).toBe(before);
    });

    it('acordare și revocare pe documentele din Y → 404, partajările din Y rămân', async () => {
      const before = await snapshot();
      for (const doc of Object.values(target.documents)) {
        const body = { userId: attacker.member2.id, permission: 'edit' };
        expect((await agent.post(`/api/documents/${doc.id}/shares`).send(body)).status).toBe(404);
        expect((await agent.delete(`/api/documents/${doc.id}/shares/${target.member2.id}`)).status).toBe(404);
      }
      expect(await snapshot()).toBe(before);
    });
  });
});
