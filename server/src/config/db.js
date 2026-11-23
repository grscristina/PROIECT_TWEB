import { Sequelize } from 'sequelize';
import { config } from './env.js';

/**
 * Instanța Sequelize partajată.
 * Driverul SQLite din Sequelize activează `PRAGMA foreign_keys = ON` pe fiecare
 * conexiune (opțiunea `foreignKeys` rămâne implicit true). Testul
 * tests/integration/schema.test.js verifică explicit acest lucru.
 */
export const sequelize = new Sequelize({
  dialect: 'sqlite',
  storage: config.dbFile,
  logging: false,
  foreignKeys: true,
});

export const isInMemory = config.dbFile === ':memory:';

/** Setări SQLite aplicate o singură dată la pornire. */
export async function applyPragmas() {
  await sequelize.query('PRAGMA foreign_keys = ON');
  if (!isInMemory) {
    // WAL: cititorii nu sunt blocați de un scriitor. Setarea e persistentă în fișier.
    await sequelize.query('PRAGMA journal_mode = WAL');
    await sequelize.query('PRAGMA busy_timeout = 5000');
  }
}
