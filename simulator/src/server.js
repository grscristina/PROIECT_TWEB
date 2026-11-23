import { createSimulator } from './app.js';

const port = Number(process.env.SIM_PORT ?? 4000);
const app = createSimulator({
  mode: process.env.SIM_MODE ?? 'auto',
  delayMs: Number(process.env.SIM_DELAY_MS ?? 3000),
  flakyFails: Number(process.env.SIM_FLAKY_FAILS ?? 2),
  retryAfterSec: Number(process.env.SIM_RETRY_AFTER ?? 1),
});

// Doar pe interfața locală: serviciul nu trebuie expus în rețea.
app.listen(port, '127.0.0.1', () => {
  console.log(`Simulator scanare pe http://127.0.0.1:${port} (mod: ${process.env.SIM_MODE ?? 'auto'})`);
});
