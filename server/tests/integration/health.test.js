// Scheletul API: health, baza de securitate (headere, CORS, cache) și formatul erorilor.
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { createApp } from '../../src/app.js';
import { config } from '../../src/config/env.js';
import { sequelize } from '../../src/config/db.js';

const app = createApp();

describe('GET /api/health', () => {
  it('200 cu starea serviciului și a bazei de date', async () => {
    const res = await request(app).get('/api/health');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ status: 'ok', db: 'ok' });
  });

  it('503 când baza de date nu răspunde', async () => {
    const spy = vi.spyOn(sequelize, 'query').mockRejectedValueOnce(new Error('SQLITE_BUSY'));
    const res = await request(app).get('/api/health');
    spy.mockRestore();
    expect(res.status).toBe(503);
    expect(res.body).toEqual({ status: 'degraded', db: 'unavailable' });
    expect(JSON.stringify(res.body)).not.toContain('SQLITE');
  });
});

describe('baza de securitate (S-08, S-10)', () => {
  it('headere de securitate prezente, X-Powered-By absent', async () => {
    const res = await request(app).get('/api/health');
    expect(res.headers['x-powered-by']).toBeUndefined();
    expect(res.headers['content-security-policy']).toContain("default-src 'self'");
    expect(res.headers['content-security-policy']).toContain("frame-ancestors 'self'");
    expect(res.headers['content-security-policy']).not.toContain('upgrade-insecure-requests');
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(res.headers['x-frame-options']).toBe('SAMEORIGIN');
  });

  it('răspunsurile API nu se păstrează în cache', async () => {
    const res = await request(app).get('/api/health');
    expect(res.headers['cache-control']).toBe('no-store');
  });

  it('CORS: originea SPA este acceptată, cu credențiale', async () => {
    const res = await request(app).get('/api/health').set('Origin', config.clientOrigin);
    expect(res.headers['access-control-allow-origin']).toBe(config.clientOrigin);
    expect(res.headers['access-control-allow-credentials']).toBe('true');
  });

  it('CORS: o origine străină nu primește Access-Control-Allow-Origin', async () => {
    const res = await request(app).get('/api/health').set('Origin', 'https://atacator.example');
    expect(res.headers['access-control-allow-origin']).not.toBe('https://atacator.example');
    expect(res.headers['access-control-allow-origin']).not.toBe('*');
  });
});

describe('format de eroare (RNF-02)', () => {
  it('rută /api necunoscută → 404 JSON', async () => {
    const res = await request(app).get('/api/nu-exista');
    expect(res.status).toBe(404);
    expect(res.body).toEqual({ error: { code: 'NOT_FOUND', message: 'Ruta nu există.', details: [] } });
  });

  it('JSON invalid → 400 VALIDATION_ERROR', async () => {
    const res = await request(app)
      .post('/api/health')
      .set('Content-Type', 'application/json')
      .send('{"titlu": ');
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
  });

  it('corp JSON peste 100 kb → 413', async () => {
    const res = await request(app)
      .post('/api/health')
      .set('Content-Type', 'application/json')
      .send(JSON.stringify({ x: 'a'.repeat(120_000) }));
    expect(res.status).toBe(413);
    expect(res.body.error.code).toBe('PAYLOAD_TOO_LARGE');
  });

  it('rută în afara /api fără SPA → 404 JSON', async () => {
    const res = await request(app).get('/oriunde');
    expect(res.status).toBe(404);
    expect(res.body.error.code).toBe('NOT_FOUND');
  });
});

describe('documentația API (Swagger UI)', () => {
  it('disponibilă la /api/docs în afara producției', async () => {
    const res = await request(app).get('/api/docs/');
    expect(res.status).toBe(200);
    expect(res.text).toContain('swagger-ui');
  });

  it('dezactivată când enableDocs = false (producție)', async () => {
    const res = await request(createApp({ enableDocs: false })).get('/api/docs/');
    expect(res.status).toBe(404);
  });
});

describe('servirea SPA în producție', () => {
  let dist;

  beforeAll(async () => {
    dist = await mkdtemp(path.join(os.tmpdir(), 'mtdocs-dist-'));
    await writeFile(path.join(dist, 'index.html'), '<!doctype html><div id="root"></div>');
    await writeFile(path.join(dist, 'app.js'), 'console.log(1)');
  });

  afterAll(async () => {
    await rm(dist, { recursive: true, force: true });
  });

  it('servește fișierele statice și fallback-ul index.html pentru rutele React', async () => {
    const spa = createApp({ serveClient: true, clientDist: dist, enableDocs: false });
    expect((await request(spa).get('/app.js')).text).toBe('console.log(1)');
    const page = await request(spa).get('/documents/12');
    expect(page.status).toBe(200);
    expect(page.text).toContain('<div id="root">');
  });

  it('rutele /api necunoscute rămân 404 JSON, nu index.html', async () => {
    const spa = createApp({ serveClient: true, clientDist: dist, enableDocs: false });
    const res = await request(spa).get('/api/nu-exista');
    expect(res.status).toBe(404);
    expect(res.body.error.code).toBe('NOT_FOUND');
  });

  it('metodele non-GET în afara /api → 404 JSON', async () => {
    const spa = createApp({ serveClient: true, clientDist: dist, enableDocs: false });
    const res = await request(spa).post('/documents');
    expect(res.status).toBe(404);
    expect(res.body.error.code).toBe('NOT_FOUND');
  });

  it('eroare clară dacă build-ul lipsește', () => {
    expect(() => createApp({ serveClient: true, clientDist: path.join(dist, 'lipsa') })).toThrow(/Build-ul SPA lipsește/);
  });
});
