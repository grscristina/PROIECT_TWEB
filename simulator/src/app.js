import express from 'express';

/**
 * Simulator local pentru serviciul extern de scanare antivirus.
 * Contract (docs/requirements.md §8):
 *   POST /scan  { scanId: int, sha256: hex64, size: int }
 *     → 200 { scanId, result: "clean" | "infected", attempt, scannedAt }
 *
 * Modul de funcționare vine din configurare (SIM_MODE) sau, per cerere, din headerul
 * `X-Sim-Mode`, folosit de teste pentru scenarii deterministe de eroare:
 *   auto     — infected dacă sha256 începe cu "00", altfel clean (implicit)
 *   clean    — mereu clean
 *   infected — mereu infected
 *   slow     — răspunde clean după `delayMs` (peste timeout-ul clientului de 2 s)
 *   error500 — mereu 500
 *   rate429  — mereu 429 cu Retry-After
 *   flaky    — primele `flakyFails` încercări pentru același scanId → 500, apoi clean
 *
 * Răspunsurile duplicate apar natural când clientul reîncearcă același scanId.
 * Simulatorul răspunde de fiecare dată, iar `attempt` arată a câta cerere este.
 */
export const MODES = Object.freeze(['auto', 'clean', 'infected', 'slow', 'error500', 'rate429', 'flaky']);

const SHA256 = /^[a-f0-9]{64}$/;
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export function createSimulator({ mode = 'auto', delayMs = 3000, flakyFails = 2, retryAfterSec = 1 } = {}) {
  if (!MODES.includes(mode)) throw new Error(`SIM_MODE necunoscut: ${mode}`);

  const app = express();
  const attempts = new Map();
  app.locals.attempts = attempts;

  app.disable('x-powered-by');
  app.use(express.json({ limit: '10kb' }));

  app.get('/health', (req, res) => res.json({ status: 'ok', mode }));

  app.post('/scan', async (req, res) => {
    const { scanId, sha256, size } = req.body ?? {};
    if (!Number.isInteger(scanId) || scanId < 1 || typeof sha256 !== 'string' || !SHA256.test(sha256)
      || !Number.isInteger(size) || size < 0) {
      return res.status(400).json({ error: 'Cerere invalidă: scanId, sha256 (hex 64) și size sunt obligatorii.' });
    }

    const requestMode = req.get('X-Sim-Mode') ?? mode;
    if (!MODES.includes(requestMode)) {
      return res.status(400).json({ error: `Mod necunoscut: ${requestMode}` });
    }

    const attempt = (attempts.get(scanId) ?? 0) + 1;
    attempts.set(scanId, attempt);
    const reply = (result) => res.json({ scanId, result, attempt, scannedAt: new Date().toISOString() });

    switch (requestMode) {
      case 'error500':
        return res.status(500).json({ error: 'Eroare simulată a serviciului de scanare.' });
      case 'rate429':
        res.set('Retry-After', String(retryAfterSec));
        return res.status(429).json({ error: 'Prea multe cereri (simulat).' });
      case 'flaky':
        if (attempt <= flakyFails) return res.status(500).json({ error: `Eșec simulat (${attempt}/${flakyFails}).` });
        return reply('clean');
      case 'slow':
        await sleep(delayMs);
        if (res.writableEnded || req.socket.destroyed) return undefined;
        return reply('clean');
      case 'infected':
        return reply('infected');
      case 'clean':
        return reply('clean');
      default:
        return reply(sha256.startsWith('00') ? 'infected' : 'clean');
    }
  });

  app.use((req, res) => res.status(404).json({ error: 'Ruta nu există.' }));
  // eslint-disable-next-line no-unused-vars
  app.use((err, req, res, next) => {
    const status = err.type === 'entity.parse.failed' ? 400 : 500;
    res.status(status).json({ error: status === 400 ? 'JSON invalid.' : 'Eroare internă.' });
  });

  return app;
}
