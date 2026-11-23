import { sequelize } from '../src/config/db.js';
import { migrate } from '../src/db/migrate.js';

try {
  const applied = await migrate();
  console.log(applied.length > 0 ? `Migrări aplicate: ${applied.join(', ')}` : 'Schema este la zi.');
} finally {
  await sequelize.close();
}
