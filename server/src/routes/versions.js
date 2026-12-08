import path from 'node:path';
import { Router } from 'express';
import { config } from '../config/env.js';
import { authenticate } from '../middleware/authenticate.js';
import { requireRole } from '../middleware/requireRole.js';
import { discardUpload, requireUpload, uploadFile } from '../middleware/upload.js';
import { validate } from '../middleware/validate.js';
import { addVersion, checkCanAddVersion, getDownload, listVersions, reopenScan } from '../services/versionService.js';
import { idParams, versionParams } from '../validators.js';

/** Montat la /api/documents/:id/versions (mergeParams: vede `:id` din calea părinte). */
export const versionsRouter = Router({ mergeParams: true });

versionsRouter.use(authenticate);

versionsRouter.get('/', validate({ params: idParams }), async (req, res) => {
  res.json(await listVersions(req.ctx, req.valid.params.id));
});

versionsRouter.post(
  '/',
  validate({ params: idParams }),
  // Înainte de upload: cine nu are dreptul nu scrie nimic pe disc.
  async (req, res, next) => {
    await checkCanAddVersion(req.ctx, req.valid.params.id);
    next();
  },
  uploadFile,
  requireUpload,
  async (req, res) => {
    const version = await addVersion(req.ctx, req.valid.params.id, req.upload);
    req.app.locals.scanner.enqueue(req.ctx.orgId, version);
    res.status(201).json(version);
  },
);

versionsRouter.get('/:n/download', validate({ params: versionParams }), async (req, res) => {
  const { storageKey, originalName } = await getDownload(req.ctx, req.valid.params.id, req.valid.params.n);
  // attachment + octet-stream + nosniff (helmet): browserul salvează fișierul, nu îl execută (S-04).
  // Prin `headers`, nu res.type(): dacă fișierul lipsește, eroarea rămâne JSON.
  res.download(storageKey, originalName, {
    root: path.resolve(config.uploadDir),
    headers: { 'Content-Type': 'application/octet-stream' },
  });
});

versionsRouter.post('/:n/rescan', requireRole('admin'), validate({ params: versionParams }), async (req, res) => {
  const version = await reopenScan(req.ctx, req.valid.params.id, req.valid.params.n);
  req.app.locals.scanner.enqueue(req.ctx.orgId, version);
  res.status(202).json(version);
});

versionsRouter.use(discardUpload);
