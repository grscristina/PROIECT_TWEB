import { config } from './config/env.js';
import { sequelize } from './config/db.js';
import { migrate } from './db/migrate.js';
import { createApp } from './app.js';
import { createScanner } from './services/scanner.js';

const applied = await migrate();
if (applied.length > 0) console.log(`Migrări aplicate: ${applied.join(', ')}`);

const scanner = createScanner();
const app = createApp({ scanner });
const server = app.listen(config.port, () => {
  console.log(`API (${config.env}) pornit pe http://localhost:${config.port}`);
});

// Scanările întrerupte de ultima oprire. Rulează în fundal: API-ul răspunde deja.
scanner.recoverPending().catch((err) => console.error(err));

async function shutdown(signal) {
  console.log(`${signal} primit, se oprește serverul...`);
  server.close(async () => {
    await sequelize.close();
    process.exit(0);
  });
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
