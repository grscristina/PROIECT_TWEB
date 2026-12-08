// Pachet TEN, export: T-EXP-01..02 din docs/testing.md §6, pe cele 6 perechi de organizații.
import { createHash } from 'node:crypto';
import { beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../../src/app.js';
import { ORG_PAIRS, seedTestData } from '../fixtures/seed.js';
import { loginAs } from '../helpers.js';
import { downloadZip, readZip } from '../zip.js';

const app = createApp({ enableDocs: false });
const sha256 = (content) => createHash('sha256').update(content).digest('hex');

beforeAll(seedTestData); // exportul doar citește

describe.each(ORG_PAIRS)('$name', ({ attacker, target }) => {
  const attempts = [
    ['T-EXP-01: export simplu', '/api/export', {}],
    ['T-EXP-02: ?orgId=Y', `/api/export?orgId=${target.id}`, {}],
    ['T-EXP-02: ?orgId=X&orgId=Y', `/api/export?orgId=${attacker.id}&orgId=${target.id}`, {}],
    ['T-EXP-02: antete injectate', '/api/export', { 'X-Org-Id': String(target.id), 'X-Tenant-Id': String(target.id), orgId: String(target.id) }],
  ];

  it.each(attempts)('%s → doar datele organizației din sesiune', async (_name, url, headers) => {
    const agent = await loginAs(app, attacker.admin.email);
    const res = await downloadZip(agent, url).set(headers);
    expect(res.status).toBe(200);
    const entries = readZip(res.body);
    const metadata = JSON.parse(entries.get('metadata.json'));

    expect(metadata.orgId).toBe(attacker.id);
    expect(metadata.documents.map((d) => d.id)).toEqual(Object.values(attacker.documents).map((d) => d.id));
    expect(metadata.documents.every((d) => d.orgId === attacker.id)).toBe(true);

    // Niciun fișier al lui Y, după conținut, și nimic despre Y în metadate.
    const foreign = new Set(Object.values(target.documents).flatMap((d) => d.versions.map((v) => v.sha256)));
    const hashes = [...entries].filter(([name]) => name !== 'metadata.json').map(([, content]) => sha256(content));
    expect(hashes).toEqual(metadata.documents.map((d) => d.version.sha256));
    expect(hashes.filter((hash) => foreign.has(hash))).toEqual([]);
    expect(entries.get('metadata.json').toString()).not.toContain(target.slug);
  });

  it('membrul → 403, și cu ?orgId=Y', async () => {
    const agent = await loginAs(app, attacker.member1.email);
    for (const url of ['/api/export', `/api/export?orgId=${target.id}`]) expect((await agent.get(url)).status).toBe(403);
  });
});
