// Pachet TEN: regula „datele se citesc doar prin repository-uri filtrate” este verificată în cod,
// ca un `Document.findAll()` uitat într-o rută să pice testele, nu să scurgă date.
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const SRC = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../src');
const files = readdirSync(SRC, { recursive: true })
  .map((file) => file.replaceAll('\\', '/'))
  .filter((file) => file.endsWith('.js'))
  .map((name) => ({ name, code: readFileSync(path.join(SRC, name), 'utf8') }));
const repositories = files.filter((f) => f.name.startsWith('repositories/'));

const DIRECT_ACCESS =
  /\b(?:Organization|User|Folder|Document|Version|Share)(?:\.(?:scope|unscoped)\([^)]*\))*\.(?:find\w*|count|sum|min|max|aggregate|create|bulkCreate|update|upsert|destroy|increment|decrement)\(/g;

describe('arhitectura TEN', () => {
  it('doar repository-urile importă modelele', () => {
    const importers = files.filter((f) => /from\s+['"][^'"]*models\/index\.js['"]/.test(f.code)).map((f) => f.name);
    expect(importers.length).toBeGreaterThan(0);
    expect(importers.filter((name) => !name.startsWith('repositories/'))).toEqual([]);
  });

  it('conexiunea la DB este folosită direct doar de modele, migrare, health și pornire', () => {
    const importers = files.filter((f) => /from\s+['"][^'"]*config\/db\.js['"]/.test(f.code)).map((f) => f.name);
    expect(importers.sort()).toEqual(['db/migrate.js', 'index.js', 'models/index.js', 'routes/health.js']);
  });

  it('repository-urile folosesc tenantScoped, nu modelele direct', () => {
    const direct = repositories.flatMap((f) => (f.code.replace(/\/\*[\s\S]*?\*\//g, '').match(DIRECT_ACCESS) ?? []).map((call) => `${f.name}: ${call}`));
    // Singurele excepții: login și sesiune, care rulează înainte să se știe organizația, și
    // reluarea scanărilor la pornirea serverului, care nu are utilizator și nu răspunde nimănui.
    expect(direct).toEqual([
      "repositories/userRepo.js: User.scope('withPassword').findOne(",
      'repositories/userRepo.js: User.findOne(',
      'repositories/versionRepo.js: Version.findAll(',
    ]);
  });

  it('tranzacțiile trec prin writeTransaction, câte una pe rând', () => {
    const direct = files.filter((f) => f.code.includes('sequelize.transaction(')).map((f) => f.name);
    expect(direct).toEqual(['repositories/writeTransaction.js']);
  });

  it('repository-urile nu rulează SQL brut', () => {
    expect(repositories.filter((f) => /sequelize\.query\(/.test(f.code)).map((f) => f.name)).toEqual([]);
  });
});
