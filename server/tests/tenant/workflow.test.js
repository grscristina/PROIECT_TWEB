// Pachet TEN, flux de stări: T-WRITE-03 din docs/testing.md §6, pe cele 6 perechi de organizații,
// ca membru și ca admin (un admin nu are niciun drept în altă organizație).
import { beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../../src/app.js';
import { Document } from '../../src/models/index.js';
import { ORG_PAIRS, seedTestData } from '../fixtures/seed.js';
import { loginAs } from '../helpers.js';

const app = createApp({ enableDocs: false });
const snapshot = async () => JSON.stringify(await Document.findAll({ order: ['id'], raw: true }));

beforeEach(seedTestData);

describe.each(ORG_PAIRS)('$name', ({ attacker, target }) => {
  it.each(['admin', 'member1'])('T-WRITE-03: %s → 404 pentru orice tranziție, stări neschimbate', async (who) => {
    const agent = await loginAs(app, attacker[who].email);
    const missing = await agent.post('/api/documents/999999/transitions').send({ action: 'approve' });
    const before = await snapshot();
    for (const doc of Object.values(target.documents)) {
      for (const action of ['submit', 'approve', 'reject', 'archive']) {
        const res = await agent.post(`/api/documents/${doc.id}/transitions`).send({ action, reason: 'Atac.' });
        expect(res.status).toBe(404);
        expect(res.body).toEqual(missing.body);
      }
    }
    expect(await snapshot()).toBe(before);
  });
});
