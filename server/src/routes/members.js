import { Router } from 'express';
import { z } from 'zod';
import { authenticate } from '../middleware/authenticate.js';
import { requireRole } from '../middleware/requireRole.js';
import { validate } from '../middleware/validate.js';
import { addMember, getMember, listMembers, updateMember } from '../services/memberService.js';
import { email, idParams, pagination } from '../validators.js';

const name = z
  .string('Numele este obligatoriu.')
  .trim()
  .min(1, 'Numele este obligatoriu.')
  .max(100, 'Numele are maximum 100 de caractere.');
const role = z.enum(['admin', 'member'], 'Rolul trebuie să fie admin sau member.');
const password = z
  .string('Parola este obligatorie.')
  .min(10, 'Parola are minimum 10 caractere.')
  // bcrypt ignoră tot ce trece de 72 de octeți. Refuzăm, în loc să tăiem parola fără să spunem.
  .refine((value) => Buffer.byteLength(value) <= 72, 'Parola este prea lungă (maximum 72 de octeți).');

const createBody = z.object({ email, name, role, password });
const updateBody = z
  .object({ name, role, active: z.boolean('Starea activă trebuie să fie true sau false.') })
  .partial()
  .refine((changes) => Object.keys(changes).length > 0, 'Trimiteți cel puțin unul dintre: name, role, active.');

export const membersRouter = Router();

membersRouter.use(authenticate);

membersRouter.get('/', validate({ query: pagination }), async (req, res) => {
  res.json(await listMembers(req.ctx, req.valid.query));
});

membersRouter.get('/:id', validate({ params: idParams }), async (req, res) => {
  res.json(await getMember(req.ctx, req.valid.params.id));
});

membersRouter.post('/', requireRole('admin'), validate({ body: createBody }), async (req, res) => {
  res.status(201).json(await addMember(req.ctx, req.valid.body));
});

membersRouter.patch('/:id', requireRole('admin'), validate({ params: idParams, body: updateBody }), async (req, res) => {
  res.json(await updateMember(req.ctx, req.valid.params.id, req.valid.body));
});
