import { Router } from 'express';
import { z } from 'zod';
import { authenticate } from '../middleware/authenticate.js';
import { validate } from '../middleware/validate.js';
import { grantShare, listShares, revokeShare } from '../services/shareService.js';
import { idParams } from '../validators.js';

/** Montat la /api/documents/:id/shares (app.js). `mergeParams` aduce `:id` din ruta părinte. */
export const sharesRouter = Router({ mergeParams: true });

const USER_MESSAGE = 'Utilizatorul trebuie să fie un ID întreg pozitiv.';
const shareParams = idParams.extend({ userId: z.coerce.number(USER_MESSAGE).int(USER_MESSAGE).min(1, USER_MESSAGE) });
const grantBody = z.object({
  userId: z.number(USER_MESSAGE).int(USER_MESSAGE).min(1, USER_MESSAGE),
  permission: z.enum(['read', 'edit'], 'Permisiunea trebuie să fie read sau edit.'),
});

sharesRouter.use(authenticate);

sharesRouter.get('/', validate({ params: idParams }), async (req, res) => {
  res.json(await listShares(req.ctx, req.valid.params.id));
});

sharesRouter.post('/', validate({ params: idParams, body: grantBody }), async (req, res) => {
  res.status(201).json(await grantShare(req.ctx, req.valid.params.id, req.valid.body));
});

sharesRouter.delete('/:userId', validate({ params: shareParams }), async (req, res) => {
  await revokeShare(req.ctx, req.valid.params.id, req.valid.params.userId);
  res.status(204).end();
});
