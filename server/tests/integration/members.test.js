// I-MEM-01..05 din docs/testing.md §5.2 (UC-08), S-02 și paginarea din U-06.
import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../../src/app.js';
import { User } from '../../src/models/index.js';
import { updateMember } from '../../src/repositories/userRepo.js';
import { orgA, orgB, seedTestData } from '../fixtures/seed.js';
import { loginAs } from '../helpers.js';

const { admin, member1, member2 } = orgA;
const NEW = { email: 'nou@orga.test', name: 'Membru Nou', role: 'member', password: 'Parola-Noua-1!' };

let app;
let asAdmin;
let asMember;

beforeEach(async () => {
  await seedTestData();
  app = createApp({ enableDocs: false });
  asAdmin = await loginAs(app, admin.email);
  asMember = await loginAs(app, member1.email);
});

const patch = (agent, id, body) => agent.patch(`/api/members/${id}`).send(body);

describe('listare și detaliu', () => {
  it('adminul vede membrii organizației, cu email', async () => {
    const res = await asAdmin.get('/api/members');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      items: [admin, member1, member2].map(({ id, name, email, role, active }) => ({ id, name, email, role, active })),
      page: 1,
      pageSize: 20,
      total: 3,
    });
  });

  it('membrul vede aceeași listă, fără email', async () => {
    const res = await asMember.get('/api/members');
    expect(res.body.total).toBe(3);
    for (const item of res.body.items) expect(Object.keys(item)).toEqual(['id', 'name', 'role', 'active']);
    const detail = await asMember.get(`/api/members/${admin.id}`);
    expect(detail.body).toEqual({ id: admin.id, name: admin.name, role: 'admin', active: true });
  });

  it('paginare: pagini disjuncte, total corect, ultima pagină parțială', async () => {
    const first = await asAdmin.get('/api/members?page=1&pageSize=2');
    const second = await asAdmin.get('/api/members?page=2&pageSize=2');
    expect(first.body).toMatchObject({ page: 1, pageSize: 2, total: 3 });
    expect([...first.body.items, ...second.body.items].map((m) => m.id)).toEqual([admin.id, member1.id, member2.id]);
    expect((await asAdmin.get('/api/members?page=3&pageSize=2')).body).toMatchObject({ items: [], total: 3 });
  });

  it.each(['page=0', 'page=x', 'page=1.5', 'page=', 'pageSize=0', 'pageSize=101'])('U-06: ?%s → 400', async (query) => {
    const res = await asAdmin.get(`/api/members?${query}`);
    expect(res.status).toBe(400);
    expect(res.body.error.details[0].field).toBe(query.split('=')[0]);
  });

  it('ID inexistent → 404, ID invalid → 400, fără sesiune → 401', async () => {
    expect((await asAdmin.get('/api/members/999999')).status).toBe(404);
    expect((await asAdmin.get('/api/members/abc')).status).toBe(400);
    expect((await request(app).get('/api/members')).status).toBe(401);
  });
});

describe('I-MEM-01: adăugare membru', () => {
  it('201, orgId al adminului chiar dacă trimite altul; parola e hash-uită și login-ul merge', async () => {
    const res = await asAdmin.post('/api/members').send({ ...NEW, orgId: orgB.id, active: false, id: 5 });
    expect(res.status).toBe(201);
    expect(res.body).toEqual({ id: expect.any(Number), name: NEW.name, email: NEW.email, role: 'member', active: true });
    const saved = await User.scope('withPassword').findByPk(res.body.id);
    expect(saved.orgId).toBe(orgA.id);
    expect(saved.passwordHash).toMatch(/^\$2[aby]\$10\$/);
    const me = await (await loginAs(app, NEW.email, NEW.password)).get('/api/auth/me');
    expect(me.body.organization.id).toBe(orgA.id);
  });

  it('email folosit deja, inclusiv cu majuscule sau în altă organizație → același 409', async () => {
    const same = await asAdmin.post('/api/members').send({ ...NEW, email: member1.email.toUpperCase() });
    const foreign = await asAdmin.post('/api/members').send({ ...NEW, email: orgB.member1.email });
    expect(same.status).toBe(409);
    expect(same.body.error.code).toBe('CONFLICT');
    expect(foreign.status).toBe(409);
    expect(foreign.body).toEqual(same.body);
    expect(await User.count()).toBe(9);
  });

  it.each([
    ['email', { email: 'nu-e-email' }],
    ['name', { name: '   ' }],
    ['name', { name: 'x'.repeat(101) }],
    ['role', { role: 'superadmin' }],
    ['password', { password: 'scurta' }],
    ['password', { password: 'ă'.repeat(37) }], // 37 de caractere, dar 74 de octeți
  ])('%s invalid (%j) → 400', async (field, change) => {
    const res = await asAdmin.post('/api/members').send({ ...NEW, ...change });
    expect(res.status).toBe(400);
    expect(res.body.error.details.map((d) => d.field)).toEqual([field]);
  });
});

describe('modificare', () => {
  it('schimbă doar câmpurile trimise; email, parolă și orgId nu se pot schimba', async () => {
    const res = await patch(asAdmin, member1.id, { name: ' Ana ', email: 'x@x.test', orgId: orgB.id, passwordHash: 'x' });
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ id: member1.id, name: 'Ana', email: member1.email, role: 'member', active: true });
    expect((await User.findByPk(member1.id)).orgId).toBe(orgA.id);
    await loginAs(app, member1.email); // parola a rămas aceeași
  });

  it.each([[{}], [{ orgId: 2 }], [{ role: 'x' }], [{ active: 'false' }]])('%j → 400', async (body) => {
    expect((await patch(asAdmin, member1.id, body)).status).toBe(400);
  });

  it('un membru dezactivat poate fi reactivat', async () => {
    expect((await patch(asAdmin, member1.id, { active: false })).body.active).toBe(false);
    expect((await patch(asAdmin, member1.id, { active: true })).body.active).toBe(true);
    expect((await asMember.get('/api/auth/me')).status).toBe(200);
  });
});

describe('I-MEM-02 / INV-08: ultimul admin activ', () => {
  it.each([[{ role: 'member' }], [{ active: false }], [{ role: 'member', name: 'Altul' }]])('%j → 409 LAST_ADMIN, nimic modificat', async (body) => {
    const res = await patch(asAdmin, admin.id, body);
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('LAST_ADMIN');
    expect(await User.findByPk(admin.id)).toMatchObject({ role: 'admin', active: true, name: admin.name });
  });

  it('numele ultimului admin se poate schimba', async () => {
    expect((await patch(asAdmin, admin.id, { name: 'Șefa', role: 'admin', active: true })).status).toBe(200);
  });

  it('un admin dezactivat sau din altă organizație nu contează', async () => {
    await User.update({ role: 'admin', active: false }, { where: { id: member2.id } });
    expect((await patch(asAdmin, admin.id, { role: 'member' })).status).toBe(409);
  });

  it('cu doi admini activi, unul poate fi retrogradat', async () => {
    await patch(asAdmin, member1.id, { role: 'admin' });
    expect((await patch(asAdmin, admin.id, { role: 'member' })).status).toBe(200);
    expect((await patch(asMember, member1.id, { active: false })).status).toBe(409);
  });

  it('doi admini retrogradați simultan: exact unul reușește', async () => {
    await User.update({ role: 'admin' }, { where: { id: member1.id } });
    const ctx = { userId: admin.id, orgId: orgA.id, role: 'admin' };
    const results = await Promise.all([admin.id, member1.id].map((id) => updateMember(ctx, id, { role: 'member' })));
    expect(results.sort()).toEqual([false, true]);
    expect(await User.count({ where: { orgId: orgA.id, role: 'admin', active: true } })).toBe(1);
  });
});

describe('I-MEM-03 / S-02: un membru nu administrează membri', () => {
  it('POST și PATCH → 403, inclusiv promovarea propriului cont; DB neschimbată', async () => {
    const responses = [
      await asMember.post('/api/members').send({ ...NEW, role: 'admin' }),
      await patch(asMember, member1.id, { role: 'admin' }),
      await patch(asMember, member2.id, { active: false }),
    ];
    for (const res of responses) {
      expect(res.status).toBe(403);
      expect(res.body.error.code).toBe('FORBIDDEN');
    }
    expect(await User.count({ where: { orgId: orgA.id } })).toBe(3);
    expect((await User.findByPk(member1.id)).role).toBe('member');
    expect((await User.findByPk(member2.id)).active).toBe(true);
  });
});

describe('INV-04: efect la următoarea cerere, cu același token', () => {
  it('I-MEM-04: admin retrogradat → 403', async () => {
    await patch(asAdmin, member1.id, { role: 'admin' });
    expect((await patch(asMember, member2.id, { name: 'Ion' })).status).toBe(200);
    await patch(asAdmin, member1.id, { role: 'member' });
    expect((await patch(asMember, member2.id, { name: 'Dan' })).status).toBe(403);
  });

  it('I-MEM-05: membru dezactivat → 401', async () => {
    expect((await asMember.get('/api/members')).status).toBe(200);
    await patch(asAdmin, member1.id, { active: false });
    expect((await asMember.get('/api/members')).status).toBe(401);
  });
});
