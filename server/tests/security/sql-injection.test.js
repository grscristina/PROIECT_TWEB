// S-05 (docs/testing.md §7.3): SQL injection în căutare și sortare.
// Textul din `q` și `tag` ajunge în SQL doar ca valoare escapată; `sort` și `order` vin
// dintr-o listă albă. Așteptat: 400 sau rezultate goale, fără eroare SQL în răspuns,
// fără date în plus, iar tabelele rămân neatinse.
import { beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../../src/app.js';
import { Document, User } from '../../src/models/index.js';
import { orgA, seedTestData } from '../fixtures/seed.js';
import { loginAs } from '../helpers.js';

const app = createApp({ enableDocs: false });
const SQL_LEAK = /SQLITE|SQL|syntax|sequelize|SELECT|no such/i;

const PAYLOADS = [
  "' OR 1=1 --",
  "' OR '1'='1",
  '" OR ""="',
  "x'); DROP TABLE documents; --",
  "' UNION SELECT id, email, passwordHash FROM users --",
  '%',
  '%%',
  '\\',
  "'; SELECT * FROM shares WHERE '1'='1",
  ') OR (1=1',
];

let agent;
let documentsBefore;

beforeAll(async () => {
  await seedTestData();
  documentsBefore = await Document.count();
  agent = await loginAs(app, orgA.member2.email); // membru: vede doar 3 documente din organizația lui
});

describe('S-05: text periculos în q și tag → 200 gol, fără scurgeri', () => {
  it.each(PAYLOADS)('q=%s', async (payload) => {
    const res = await agent.get(`/api/documents?q=${encodeURIComponent(payload)}`);
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ items: [], total: 0 });
    expect(res.text).not.toMatch(SQL_LEAK);
  });

  it.each(PAYLOADS)('tag=%s → 200 gol, sau 400 peste 30 de caractere', async (payload) => {
    const res = await agent.get(`/api/documents?tag=${encodeURIComponent(payload)}`);
    if (payload.length > 30) {
      expect(res.status).toBe(400);
      expect(res.body.error.details.map((d) => d.field)).toEqual(['tag']);
    } else {
      expect(res.status).toBe(200);
      expect(res.body).toMatchObject({ items: [], total: 0 });
    }
    expect(res.text).not.toMatch(SQL_LEAK);
  });

  it('% și _ sunt căutate literal, nu ca metacaractere LIKE', async () => {
    expect((await agent.get('/api/documents?q=%25')).body.total).toBe(0); // cu LIKE, „%” ar potrivi orice
    // „_” găsește doar documentul a cărui etichetă chiar conține „_” (in_review), nu orice caracter
    const underscore = await agent.get('/api/documents?q=_');
    expect(underscore.body.items.map((d) => d.status)).toEqual(['in_review']);
  });

  it('tabelele sunt neatinse după toate încercările', async () => {
    expect(await Document.count()).toBe(documentsBefore);
    expect(await User.count()).toBe(9);
  });
});

describe('S-05: sort și order în afara listei albe → 400, fără SQL în răspuns', () => {
  it.each([
    ['sort', 'title; DROP TABLE documents'],
    ['sort', 'passwordHash'],
    ['sort', '(SELECT 1)'],
    ['sort', 'title DESC, (SELECT CASE WHEN 1=1 THEN 1 ELSE 1/0 END)'],
    ['sort', 'Document.orgId'],
    ['order', 'desc; DROP TABLE users'],
    ['order', 'ASC NULLS FIRST'],
  ])('%s=%s', async (param, payload) => {
    const res = await agent.get(`/api/documents?${param}=${encodeURIComponent(payload)}`);
    expect(res.status).toBe(400);
    expect(res.body.error.details.map((d) => d.field)).toEqual([param]);
    expect(res.text).not.toMatch(/SQLITE|DROP|syntax|no such/i);
  });
});
