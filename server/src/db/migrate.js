import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { sequelize, applyPragmas } from '../config/db.js';

const MIGRATIONS_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), 'migrations');

/**
 * Împarte un fișier SQL în instrucțiuni. Comentariile `--` sunt eliminate.
 * Fișierele de migrare nu conțin `;` în interiorul șirurilor de caractere.
 */
export function splitStatements(sql) {
  return sql
    .split('\n')
    .map((line) => line.replace(/--.*$/, ''))
    .join('\n')
    .split(';')
    .map((statement) => statement.trim())
    .filter(Boolean);
}

/**
 * Aplică, în ordine alfabetică, migrările SQL care nu au fost încă aplicate.
 * Fiecare migrare rulează într-o tranzacție. Dacă eșuează, nu rămâne nimic parțial.
 * @returns {Promise<string[]>} numele migrărilor aplicate acum
 */
export async function migrate() {
  await applyPragmas();
  await sequelize.query(
    'CREATE TABLE IF NOT EXISTS schema_migrations (name TEXT PRIMARY KEY, appliedAt DATETIME NOT NULL)',
  );

  const [rows] = await sequelize.query('SELECT name FROM schema_migrations');
  const applied = new Set(rows.map((row) => row.name));
  const files = (await readdir(MIGRATIONS_DIR)).filter((file) => file.endsWith('.sql')).sort();

  const newlyApplied = [];
  for (const file of files) {
    if (applied.has(file)) continue;
    const sql = await readFile(path.join(MIGRATIONS_DIR, file), 'utf8');

    await sequelize.query('BEGIN');
    try {
      for (const statement of splitStatements(sql)) {
        await sequelize.query(statement);
      }
      await sequelize.query('INSERT INTO schema_migrations (name, appliedAt) VALUES (?, ?)', {
        replacements: [file, new Date().toISOString()],
      });
      await sequelize.query('COMMIT');
    } catch (error) {
      await sequelize.query('ROLLBACK');
      throw new Error(`Migrarea ${file} a eșuat: ${error.message}`, { cause: error });
    }
    newlyApplied.push(file);
  }
  return newlyApplied;
}
