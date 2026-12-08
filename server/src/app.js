import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import helmet from 'helmet';
import cors from 'cors';
import cookieParser from 'cookie-parser';
import swaggerUi from 'swagger-ui-express';
import YAML from 'yaml';
import { config } from './config/env.js';
import { createAuthRouter } from './routes/auth.js';
import { healthRouter } from './routes/health.js';
import { documentsRouter } from './routes/documents.js';
import { exportRouter } from './routes/export.js';
import { foldersRouter } from './routes/folders.js';
import { membersRouter } from './routes/members.js';
import { sharesRouter } from './routes/shares.js';
import { versionsRouter } from './routes/versions.js';
import { createScanner } from './services/scanner.js';
import { checkOrigin } from './middleware/checkOrigin.js';
import { routeNotFound, createErrorHandler } from './middleware/errorHandler.js';

const SRC_DIR = path.dirname(fileURLToPath(import.meta.url));
export const OPENAPI_FILE = path.resolve(SRC_DIR, '../../openapi.yaml');
export const DEFAULT_CLIENT_DIST = path.resolve(SRC_DIR, '../../client/dist');

/**
 * Construiește aplicația Express fără a porni serverul (testele o folosesc direct).
 *
 * @param {object} [options]
 * @param {boolean} [options.serveClient] servește SPA-ul compilat (implicit doar în producție)
 * @param {string} [options.clientDist] directorul cu build-ul Vite
 * @param {boolean} [options.enableDocs] Swagger UI la /api/docs (implicit în afara producției)
 * @param {ReturnType<typeof createScanner>} [options.scanner] scanarea antivirus în fundal
 * @param {(err: Error) => void} [options.logError] funcție de logare a erorilor neprevăzute
 */
export function createApp({
  serveClient = config.isProd,
  clientDist = DEFAULT_CLIENT_DIST,
  enableDocs = !config.isProd,
  scanner = createScanner(),
  logError,
} = {}) {
  const app = express();
  app.locals.scanner = scanner;

  // Baza de securitate (docs/architecture.md §9, docs/packages/sec.md).
  app.disable('x-powered-by');
  app.use(
    helmet({
      contentSecurityPolicy: {
        directives: {
          // Demo-ul rulează pe http://localhost. Upgrade-ul la https ar bloca resursele.
          upgradeInsecureRequests: null,
        },
      },
    }),
  );
  app.use(cors({ origin: config.clientOrigin, credentials: true }));
  app.use(cookieParser());
  app.use(express.json({ limit: '100kb' }));

  // Răspunsurile API pot conține date ale organizației: nu se păstrează în cache.
  app.use('/api', (req, res, next) => {
    res.set('Cache-Control', 'no-store');
    next();
  });

  app.use('/api', checkOrigin);

  app.use('/api/health', healthRouter);
  app.use('/api/auth', createAuthRouter());
  app.use('/api/members', membersRouter);
  app.use('/api/export', exportRouter);
  app.use('/api/folders', foldersRouter);
  app.use('/api/documents/:id/shares', sharesRouter);
  app.use('/api/documents/:id/versions', versionsRouter);
  app.use('/api/documents', documentsRouter);

  if (enableDocs) {
    const spec = YAML.parse(readFileSync(OPENAPI_FILE, 'utf8'));
    app.use('/api/docs', swaggerUi.serve, swaggerUi.setup(spec));
  }

  // Rutele /api necunoscute primesc 404 JSON înainte de fallback-ul SPA.
  app.use('/api', routeNotFound);

  if (serveClient) {
    const indexHtml = path.join(clientDist, 'index.html');
    if (!existsSync(indexHtml)) {
      throw new Error(`Build-ul SPA lipsește (${indexHtml}). Rulați „npm run build” în client/.`);
    }
    app.use(express.static(clientDist, { index: false }));
    // Fallback SPA: orice GET în afara /api primește index.html (React Router).
    app.use((req, res, next) => {
      if (req.method !== 'GET' && req.method !== 'HEAD') return next();
      res.sendFile(indexHtml);
    });
  }

  app.use(routeNotFound);
  app.use(createErrorHandler(logError));
  return app;
}
