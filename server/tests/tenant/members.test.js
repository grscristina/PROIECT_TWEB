// Pachet TEN, membri: T-READ-04 și T-WRITE-09 din docs/testing.md §6, pe cele 6 perechi de organizații.
import { beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../../src/app.js';
import { User } from '../../src/models/index.js';
import { ORG_PAIRS, seedTestData } from '../fixtures/seed.js';
import { loginAs } from '../helpers.js';

const app = createApp({ enableDocs: false });
const snapshot = async (orgId) =>
  JSON.stringify(await User.scope('withPassword').findAll({ where: { orgId }, order: ['id'], raw: true }));

beforeEach(seedTestData);

describe.each(ORG_PAIRS)('$name', ({ attacker, target }) => {
  it.each(['admin', 'member1'])('T-READ-04: %s nu vede membrii celeilalte organizații', async (who) => {
    const agent = await loginAs(app, attacker[who].email);
    const missing = await agent.get('/api/members/999999');
    for (const user of [target.admin, target.member1, target.member2]) {
      const res = await agent.get(`/api/members/${user.id}`);
      expect(res.status).toBe(404);
      expect(res.body).toEqual(missing.body); // identic cu un ID inexistent (V8)
    }
    const list = await agent.get(`/api/members?orgId=${target.id}&pageSize=100`);
    expect(list.body.total).toBe(3);
    expect(list.body.items.map((m) => m.id)).toEqual([attacker.admin.id, attacker.member1.id, attacker.member2.id]);
  });

  it.each([
    ['admin', 404],
    ['member1', 403], // rolul se verifică înaintea ID-ului: același răspuns pentru orice ID
  ])('T-WRITE-09: %s nu modifică membrii celeilalte organizații (%i)', async (who, status) => {
    const agent = await loginAs(app, attacker[who].email);
    const before = await snapshot(target.id);
    for (const user of [target.admin, target.member1]) {
      for (const body of [{ role: 'admin' }, { role: 'member' }, { active: false }, { name: 'Furat', orgId: attacker.id }]) {
        expect((await agent.patch(`/api/members/${user.id}`).send(body)).status).toBe(status);
      }
    }
    expect(await snapshot(target.id)).toBe(before);
  });
});
