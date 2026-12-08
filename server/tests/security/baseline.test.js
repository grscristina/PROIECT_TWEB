// Teste de securitate de bază (docs/testing.md, tabelul S-*), pachetul SEC.
// Acoperă ce se poate verifica fără rutele de documente/membri:
//   S-08 CORS, S-09 erori 500 fără detalii interne, S-10 headere de securitate.
// S-07 (flag-urile cookie-ului) este deja în tests/integration/auth.test.js.
// S-01 (IDOR) este în tests/security/idor.test.js; S-02 în tests/integration/members.test.js;
// S-05 (SQL injection în căutare și sortare) este în tests/security/sql-injection.test.js.
import express from 'express';
import request from 'supertest';
import { beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../../src/app.js';
import { config } from '../../src/config/env.js';
import { createErrorHandler } from '../../src/middleware/errorHandler.js';

const EVIL_ORIGIN = 'https://atacator.example';

let app;
beforeAll(() => {
  app = createApp({ enableDocs: false });
});

describe('S-08: CORS restrâns la originea SPA', () => {
  it('originea SPA primește Access-Control-Allow-Origin cu credențiale', async () => {
    const res = await request(app).get('/api/health').set('Origin', config.clientOrigin);
    expect(res.headers['access-control-allow-origin']).toBe(config.clientOrigin);
    expect(res.headers['access-control-allow-credentials']).toBe('true');
  });

  // Serverul trimite mereu originea fixă a SPA (nu o „oglindește” pe cea primită).
  // Browserul compară valoarea cu originea paginii atacatorului și blochează răspunsul.
  it('o origine străină NU este oglindită în Access-Control-Allow-Origin', async () => {
    const res = await request(app).get('/api/health').set('Origin', EVIL_ORIGIN);
    expect(res.headers['access-control-allow-origin']).not.toBe(EVIL_ORIGIN);
    expect(res.headers['access-control-allow-origin']).toBe(config.clientOrigin);
  });

  it('preflight de la o origine străină nu este aprobat', async () => {
    const res = await request(app)
      .options('/api/auth/login')
      .set('Origin', EVIL_ORIGIN)
      .set('Access-Control-Request-Method', 'POST');
    expect(res.headers['access-control-allow-origin']).not.toBe(EVIL_ORIGIN);
  });

  it('niciodată wildcard (*) împreună cu credențiale', async () => {
    const res = await request(app).get('/api/health').set('Origin', config.clientOrigin);
    expect(res.headers['access-control-allow-origin']).not.toBe('*');
  });

  it('POST de la o origine străină este respins (CSRF, 403)', async () => {
    const res = await request(app)
      .post('/api/auth/login')
      .set('Origin', EVIL_ORIGIN)
      .send({ email: 'x@alfa.test', password: 'oarecare' });
    expect(res.status).toBe(403);
  });
});

describe('S-09: erorile 500 nu scurg detalii interne', () => {
  // O aplicație minimă cu handlerul de erori real și o rută care aruncă o eroare
  // „de bază de date”, cu stack, cale de fișier și SQL în mesaj.
  const logged = [];
  const failing = express();
  failing.get('/boom', () => {
    const err = new Error('SQLITE_ERROR: no such column: passwordHash in SELECT * FROM users');
    err.stack = `${err.message}\n    at C:\\proiect\\server\\src\\repositories\\userRepo.js:42:7`;
    throw err;
  });
  failing.use(createErrorHandler((err) => logged.push(err)));

  it('răspunde 500 cu mesaj generic, fără stack, căi sau SQL', async () => {
    const res = await request(failing).get('/boom');
    expect(res.status).toBe(500);
    expect(res.body).toEqual({ error: { code: 'INTERNAL', message: 'A apărut o eroare internă.', details: [] } });
    const raw = JSON.stringify(res.body);
    expect(raw).not.toMatch(/SQLITE|SELECT|passwordHash|userRepo|\\src\\|at /);
  });

  it('eroarea completă ajunge doar în log, pe server', async () => {
    expect(logged.at(-1)?.message).toMatch(/SQLITE_ERROR/);
  });

  it('JSON invalid primește 400 controlat, nu 500 cu detalii de parser', async () => {
    const res = await request(app)
      .post('/api/auth/login')
      .set('Origin', config.clientOrigin)
      .set('Content-Type', 'application/json')
      .send('{"email": ');
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
    expect(JSON.stringify(res.body)).not.toMatch(/at |node_modules|SyntaxError/);
  });

  it('rută API inexistentă: 404 JSON, fără pagina HTML implicită Express', async () => {
    const res = await request(app).get('/api/nu-exista');
    expect(res.status).toBe(404);
    expect(res.headers['content-type']).toMatch(/application\/json/);
    expect(res.text).not.toMatch(/Cannot GET/);
  });
});

describe('S-10: headere de securitate', () => {
  let headers;
  beforeAll(async () => {
    headers = (await request(app).get('/api/health')).headers;
  });

  it('Content-Security-Policy prezent, cu frame-ancestors restrâns', () => {
    expect(headers['content-security-policy']).toBeDefined();
    expect(headers['content-security-policy']).toMatch(/frame-ancestors 'self'/);
    expect(headers['content-security-policy']).toMatch(/object-src 'none'/);
  });

  it('X-Content-Type-Options: nosniff', () => {
    expect(headers['x-content-type-options']).toBe('nosniff');
  });

  it('X-Frame-Options împotriva clickjacking', () => {
    expect(headers['x-frame-options']).toBe('SAMEORIGIN');
  });

  it('fără X-Powered-By (nu anunțăm tehnologia serverului)', () => {
    expect(headers['x-powered-by']).toBeUndefined();
  });

  it('răspunsurile API nu se păstrează în cache', () => {
    expect(headers['cache-control']).toBe('no-store');
  });

  it('Referrer-Policy prezent', () => {
    expect(headers['referrer-policy']).toBeDefined();
  });
});
