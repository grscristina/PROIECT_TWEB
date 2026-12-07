// I-AUTH-01..06 din docs/testing.md §5.1, plus CSRF (Origin) și cookie (S-07).
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import request from 'supertest';
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../../src/app.js';
import { config } from '../../src/config/env.js';
import { Organization, User } from '../../src/models/index.js';
import { sessionCookieOptions } from '../../src/services/session.js';

const PASSWORD = 'Parola-Test-1!';
const EIGHT_HOURS = 8 * 60 * 60;
const UNAUTHENTICATED = { error: { code: 'UNAUTHENTICATED', message: 'Autentificare necesară.', details: [] } };

let app;
let org;
let otherOrg;
let user;
let inactive;

beforeAll(async () => {
  org = await Organization.create({ name: 'Org A', slug: 'orga' });
  otherOrg = await Organization.create({ name: 'Org B', slug: 'orgb' });
  const passwordHash = await bcrypt.hash(PASSWORD, 4);
  const base = { orgId: org.id, role: 'member', passwordHash };
  user = await User.create({ ...base, email: 'ana@orga.test', name: 'Ana' });
  inactive = await User.create({ ...base, email: 'fost@orga.test', name: 'Fost', active: false });
});

beforeEach(async () => {
  app = createApp({ enableDocs: false }); // contor nou de încercări pentru fiecare test
  await user.update({ role: 'member', active: true });
});

const post = (path, origin = config.clientOrigin) => request(app).post(path).set('Origin', origin);
const login = (email, password) => post('/api/auth/login').send({ email, password });
const me = (token) => request(app).get('/api/auth/me').set('Cookie', `sid=${token}`);
const sign = (payload, secret = config.jwtSecret, options = {}) =>
  jwt.sign(payload, secret, { algorithm: 'HS256', expiresIn: '1h', ...options });
const tokenOf = (res) => res.headers['set-cookie'][0].match(/^sid=([^;]+)/)[1];

describe('I-AUTH-01: login corect', () => {
  it('200 cu profilul și organizația, fără passwordHash', async () => {
    const res = await login('ana@orga.test', PASSWORD);
    expect(res.status).toBe(200);
    // toEqual pe tot corpul: orice câmp în plus (passwordHash, orgId) ar pica testul.
    expect(res.body).toEqual({
      id: user.id,
      email: 'ana@orga.test',
      name: 'Ana',
      role: 'member',
      organization: { id: org.id, name: 'Org A', slug: 'orga' },
    });
  });

  it('cookie HttpOnly, SameSite=Lax, valabil 8 ore', async () => {
    const [cookie] = (await login('ana@orga.test', PASSWORD)).headers['set-cookie'];
    expect(cookie).toMatch(/; HttpOnly/);
    expect(cookie).toMatch(/; SameSite=Lax/);
    expect(cookie).toMatch(/; Path=\//);
    expect(cookie).toContain(`Max-Age=${EIGHT_HOURS};`);
  });

  it('S-07: Secure doar în producție', () => {
    expect(sessionCookieOptions({ secure: true })).toMatchObject({ secure: true, httpOnly: true, sameSite: 'lax' });
    expect(sessionCookieOptions().secure).toBe(false);
  });

  it('token-ul conține doar userId, fără rol sau organizație', async () => {
    const payload = jwt.decode(tokenOf(await login('ana@orga.test', PASSWORD)));
    expect(Object.keys(payload).sort()).toEqual(['exp', 'iat', 'sub']);
    expect(payload.sub).toBe(String(user.id));
    expect(payload.exp - payload.iat).toBe(EIGHT_HOURS);
  });

  it('emailul nu ține cont de majuscule sau de spațiile din jur', async () => {
    expect((await login('  ANA@OrgA.test ', PASSWORD)).status).toBe(200);
  });
});

describe('I-AUTH-02 și I-AUTH-04: login refuzat', () => {
  it('parolă greșită, email inexistent și cont dezactivat → același 401, fără cookie', async () => {
    const responses = [
      await login('ana@orga.test', 'gresita'),
      await login('nimeni@orga.test', PASSWORD),
      await login(inactive.email, PASSWORD),
    ];
    for (const res of responses) {
      expect(res.status).toBe(401);
      expect(res.body).toEqual({
        error: { code: 'UNAUTHENTICATED', message: 'Email sau parolă incorecte.', details: [] },
      });
      expect(res.headers['set-cookie']).toBeUndefined();
    }
  });

  it.each([
    ['fără corp', undefined, ['email', 'password']],
    ['email invalid', { email: 'ana', password: 'x' }, ['email']],
    ['parolă goală', { email: 'ana@orga.test', password: '' }, ['password']],
    ['parolă prea lungă', { email: 'ana@orga.test', password: 'x'.repeat(129) }, ['password']],
    ['obiect în loc de text', { email: { ne: '' }, password: { ne: '' } }, ['email', 'password']],
  ])('%s → 400 cu detalii pe câmp', async (_, body, fields) => {
    const res = await post('/api/auth/login').send(body);
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
    expect(res.body.error.details.map((d) => d.field)).toEqual(fields);
  });
});

describe('I-AUTH-03: limitarea încercărilor', () => {
  it('a 11-a încercare după 10 eșecuri → 429, chiar cu parola corectă', async () => {
    for (let i = 0; i < 10; i += 1) {
      expect((await login('ana@orga.test', 'gresita')).status).toBe(401);
    }
    const res = await login('ana@orga.test', PASSWORD);
    expect(res.status).toBe(429);
    expect(res.body.error.code).toBe('RATE_LIMITED');
    expect(res.headers['retry-after']).toBeDefined();
    expect(res.headers['set-cookie']).toBeUndefined();
  });

  it('login-urile reușite nu consumă din limită', async () => {
    for (let i = 0; i < 12; i += 1) {
      expect((await login('ana@orga.test', PASSWORD)).status).toBe(200);
    }
  });
});

describe('I-AUTH-05: rute protejate fără sesiune validă', () => {
  it.each([
    ['GET', '/api/auth/me'],
    ['POST', '/api/auth/logout'],
  ])('%s %s fără cookie → 401', async (method, path) => {
    const res = await request(app)[method.toLowerCase()](path).set('Origin', config.clientOrigin);
    expect(res.status).toBe(401);
    expect(res.body).toEqual(UNAUTHENTICATED);
  });

  it.each([
    ['text oarecare', () => 'nu-e-un-jwt'],
    ['expirat', () => sign({ sub: String(user.id) }, undefined, { expiresIn: -1 })],
    ['utilizator inexistent', () => sign({ sub: '999999' })],
    ['sub nenumeric', () => sign({ sub: 'admin' })],
  ])('JWT %s → 401', async (_, makeToken) => {
    const res = await me(makeToken());
    expect(res.status).toBe(401);
    expect(res.body).toEqual(UNAUTHENTICATED);
  });
});

describe('I-AUTH-06: JWT falsificat', () => {
  it('semnat cu alt secret → 401', async () => {
    expect((await me(sign({ sub: String(user.id) }, 'alt-secret-alt-secret-alt-secret-123'))).status).toBe(401);
  });

  it('alg: none, fără semnătură → 401', async () => {
    expect((await me(jwt.sign({ sub: String(user.id) }, null, { algorithm: 'none' }))).status).toBe(401);
  });

  it('orgId adăugat în payload, cu semnătura veche → 401', async () => {
    const [header, payload, signature] = tokenOf(await login('ana@orga.test', PASSWORD)).split('.');
    const claims = JSON.parse(Buffer.from(payload, 'base64url'));
    const forged = Buffer.from(JSON.stringify({ ...claims, orgId: otherOrg.id })).toString('base64url');
    expect((await me(`${header}.${payload}.${signature}`)).status).toBe(200);
    expect((await me(`${header}.${forged}.${signature}`)).status).toBe(401);
  });

  it('orgId și role dintr-un token semnat corect sunt ignorate', async () => {
    const res = await me(sign({ sub: String(user.id), orgId: otherOrg.id, role: 'admin' }));
    expect(res.status).toBe(200);
    expect(res.body.organization.id).toBe(org.id);
    expect(res.body.role).toBe('member');
  });
});

describe('sesiunea', () => {
  it('login → me → logout → me', async () => {
    const agent = request.agent(app);
    const loggedIn = await agent
      .post('/api/auth/login')
      .set('Origin', config.clientOrigin)
      .send({ email: 'ana@orga.test', password: PASSWORD });

    const profile = await agent.get('/api/auth/me');
    expect(profile.status).toBe(200);
    expect(profile.body).toEqual(loggedIn.body);

    expect((await agent.post('/api/auth/logout').set('Origin', config.clientOrigin)).status).toBe(204);
    expect((await agent.get('/api/auth/me')).status).toBe(401);
  });

  it('INV-04: rolul schimbat și dezactivarea au efect imediat, cu același token', async () => {
    const token = tokenOf(await login('ana@orga.test', PASSWORD));
    await user.update({ role: 'admin' });
    expect((await me(token)).body.role).toBe('admin');
    await user.update({ active: false });
    expect((await me(token)).status).toBe(401);
  });
});

describe('CSRF: verificarea Origin', () => {
  const body = { email: 'ana@orga.test', password: PASSWORD };

  it('origine străină → 403, fără cookie', async () => {
    const res = await post('/api/auth/login', 'https://atacator.example').send(body);
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('FORBIDDEN');
    expect(res.headers['set-cookie']).toBeUndefined();
  });

  it('fără Origin → 403', async () => {
    expect((await request(app).post('/api/auth/login').send(body)).status).toBe(403);
  });

  it('originea serverului (SPA în producție, Swagger UI) este acceptată', async () => {
    const res = await post('/api/auth/login', 'http://localhost:3000').set('Host', 'localhost:3000').send(body);
    expect(res.status).toBe(200);
  });
});
