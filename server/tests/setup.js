import { afterAll, beforeAll } from 'vitest';
import { sequelize } from '../src/config/db.js';
import { migrate } from '../src/db/migrate.js';

beforeAll(async () => {
  await migrate();
});

afterAll(async () => {
  await sequelize.close();
});
