import { config } from './config/env.js';
import { sequelize } from './config/db.js';
import { migrate } from './db/migrate.js';
import { createApp } from './app.js';

const applied = await migrate();
if (applied.length > 0) console.log(`Migrări aplicate: ${applied.join(', ')}`);

const app = createApp();
const server = app.listen(config.port, () => {
  console.log(`API (${config.env}) pornit pe http://localhost:${config.port}`);
});

async function shutdown(signal) {
  console.log(`${signal} primit, se oprește serverul...`);
  server.close(async () => {
    await sequelize.close();
    process.exit(0);
  });
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
