import { describe, expect, it } from 'vitest';
import { sequelize } from '../../src/config/db.js';
import { migrate, splitStatements } from '../../src/db/migrate.js';

describe('splitStatements', () => {
  it('elimină comentariile și instrucțiunile goale', () => {
    const sql = `-- comentariu; cu punct și virgulă
CREATE TABLE a (id INTEGER); -- final
;
CREATE INDEX ix ON a (id);`;
    expect(splitStatements(sql)).toEqual(['CREATE TABLE a (id INTEGER)', 'CREATE INDEX ix ON a (id)']);
  });
});

describe('migrate', () => {
  it('este idempotent: a doua rulare nu aplică nimic', async () => {
    expect(await migrate()).toEqual([]);
    const [rows] = await sequelize.query('SELECT name FROM schema_migrations');
    expect(rows.map((r) => r.name)).toContain('001_init.sql');
  });

  it('face rollback și raportează migrarea care a eșuat', async () => {
    await sequelize.query("DELETE FROM schema_migrations WHERE name = '001_init.sql'");
    // Tabelele există deja, deci reaplicarea eșuează la primul CREATE TABLE.
    await expect(migrate()).rejects.toThrow(/Migrarea 001_init\.sql a eșuat/);
    const [rows] = await sequelize.query('SELECT name FROM schema_migrations');
    expect(rows).toHaveLength(0);
    // Dacă tranzacția ar fi rămas deschisă, un nou BEGIN ar eșua.
    await expect(sequelize.query('BEGIN')).resolves.toBeDefined();
    await sequelize.query('ROLLBACK');
    await sequelize.query('INSERT INTO schema_migrations (name, appliedAt) VALUES (?, ?)', {
      replacements: ['001_init.sql', new Date().toISOString()],
    });
  });
});
