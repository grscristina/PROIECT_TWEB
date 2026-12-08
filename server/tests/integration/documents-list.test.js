// Listare și căutare documente (RF-08, UC-05): I-LIST-01..04 din docs/testing.md §5.2.
import request from 'supertest';
import { beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../../src/app.js';
import { orgA, seedTestData } from '../fixtures/seed.js';
import { loginAs } from '../helpers.js';

const { admin, member1, member2 } = orgA;
const { root, sub } = orgA.folders;
const { draft, inReview, approved, rejected, archived } = orgA.documents;
const ALL = [draft, inReview, approved, rejected, archived];
const ids = (res) => res.body.items.map((d) => d.id);

let app;
let asAdmin;
let asMember1;
let asMember2;

// Testele doar citesc: seed-ul se face o singură dată pentru tot fișierul.
beforeAll(async () => {
  await seedTestData();
  app = createApp({ enableDocs: false });
  asAdmin = await loginAs(app, admin.email);
  asMember1 = await loginAs(app, member1.email);
  asMember2 = await loginAs(app, member2.email);
});

describe('listare fără filtre', () => {
  it('implicit: ordonat după updatedAt desc, pagina 1 din 20, câmpurile din schema Document', async () => {
    const res = await asAdmin.get('/api/documents');
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ page: 1, pageSize: 20, total: 5 });
    expect(ids(res)).toEqual([archived, rejected, approved, inReview, draft].map((d) => d.id));
    expect(res.body.items[0]).toEqual({
      id: archived.id, folderId: sub.id, ownerId: member2.id, title: archived.title, tags: archived.tags,
      visibility: 'private', status: 'archived', currentVersion: 1,
      createdAt: archived.createdAt.toISOString(), updatedAt: archived.updatedAt.toISOString(),
    });
  });

  it('AC-05.1: fiecare vede doar ce are dreptul (proprietar, org, partajare), iar total numără la fel', async () => {
    const m1 = await asMember1.get('/api/documents');
    expect(m1.body.total).toBe(4);
    expect(ids(m1).sort()).toEqual([draft, inReview, approved, rejected].map((d) => d.id).sort());
    const m2 = await asMember2.get('/api/documents');
    expect(m2.body.total).toBe(3); // inReview prin partajare read, approved prin visibility org, archived proprietar
    expect(ids(m2).sort()).toEqual([inReview, approved, archived].map((d) => d.id).sort());
  });

  it('fără sesiune → 401', async () => {
    expect((await request(app).get('/api/documents')).status).toBe(401);
  });
});

describe('I-LIST-01: filtre, separat și combinate', () => {
  it.each([
    ['status=approved', [approved]],
    [`folderId=${root.id}`, [draft, inReview]],
    [`ownerId=${member2.id}`, [archived]],
    ['tag=rejected', [rejected]],
    ['tag=orgA', ALL],
    ['tag=org', []], // eticheta se potrivește exact, nu ca subșir
    ['from=2026-01-02&to=2026-01-04', [inReview, approved, rejected]],
    ['from=2026-01-05', [archived]],
    ['to=2026-01-01', [draft]],
    ['q=raport', [rejected]], // titlu, fără diferență între litere mari și mici
    ['q=DESCRIERE', ALL], // descriere
    ['q=in_review', [inReview]], // etichete
    ['q=nu-exista', []],
    ['q=&tag=', ALL], // parametri goi = fără filtru
  ])('%s', async (query, expected) => {
    const res = await asAdmin.get(`/api/documents?${query}`);
    expect(res.status).toBe(200);
    expect(ids(res).sort()).toEqual(expected.map((d) => d.id).sort());
    expect(res.body.total).toBe(expected.length);
  });

  it('toate filtrele odată', async () => {
    const res = await asAdmin.get(
      `/api/documents?q=regulament&status=approved&folderId=${sub.id}&ownerId=${member1.id}&tag=approved&from=2026-01-03&to=2026-01-03`,
    );
    expect(ids(res)).toEqual([approved.id]);
  });

  it('filtrele nu lărgesc vizibilitatea: member2 caută documentul privat al lui member1', async () => {
    const res = await asMember2.get(`/api/documents?q=${encodeURIComponent(draft.title)}&ownerId=${member1.id}`);
    expect(res.body).toMatchObject({ items: [], total: 0 });
  });
});

describe('I-LIST-02: ordonare pe fiecare câmp permis', () => {
  const sorted = (field, order) => {
    const key = (d) => (field === 'title' ? d.title : d[field].getTime());
    const list = [...ALL].sort((a, b) => (key(a) < key(b) ? -1 : key(a) > key(b) ? 1 : 0));
    return (order === 'desc' ? list.reverse() : list).map((d) => d.id);
  };

  it.each([
    ['title', 'asc'],
    ['title', 'desc'],
    ['createdAt', 'asc'],
    ['createdAt', 'desc'],
    ['updatedAt', 'asc'],
    ['updatedAt', 'desc'],
  ])('sort=%s&order=%s', async (sort, order) => {
    const res = await asAdmin.get(`/api/documents?sort=${sort}&order=${order}`);
    expect(res.status).toBe(200);
    expect(ids(res)).toEqual(sorted(sort, order));
  });
});

describe('I-LIST-03: paginare', () => {
  it('pagini disjuncte, total corect, ultima pagină parțială, pagina de după = goală', async () => {
    const pages = [];
    for (const page of [1, 2, 3]) {
      const res = await asAdmin.get(`/api/documents?pageSize=2&page=${page}&sort=title&order=asc`);
      expect(res.body).toMatchObject({ page, pageSize: 2, total: 5 });
      pages.push(ids(res));
    }
    expect(pages.map((p) => p.length)).toEqual([2, 2, 1]);
    expect(new Set(pages.flat()).size).toBe(5);
    expect((await asAdmin.get('/api/documents?pageSize=2&page=4')).body).toMatchObject({ items: [], total: 5 });
  });
});

describe('I-LIST-04 / AC-05.3: parametri invalizi → 400', () => {
  it.each([
    ['pageSize=101', 'pageSize'],
    ['pageSize=0', 'pageSize'],
    ['page=0', 'page'],
    ['page=-1', 'page'],
    ['sort=passwordHash', 'sort'],
    ['sort=orgId', 'sort'],
    ['order=up', 'order'],
    ['status=sters', 'status'],
    ['folderId=abc', 'folderId'],
    ['ownerId=0', 'ownerId'],
    ['from=2026-13-01', 'from'],
    ['to=ieri', 'to'],
    ['from=2026-02-01&to=2026-01-01', 'from'],
    [`q=${'x'.repeat(101)}`, 'q'],
    [`tag=${'x'.repeat(31)}`, 'tag'],
    ['q=a&q=b', 'q'],
  ])('?%s → 400 pe câmpul %s', async (query, field) => {
    const res = await asAdmin.get(`/api/documents?${query}`);
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
    expect(res.body.error.details.map((d) => d.field)).toContain(field);
  });
});
