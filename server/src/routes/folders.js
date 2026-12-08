import { Router } from 'express';
import { z } from 'zod';
import { authenticate } from '../middleware/authenticate.js';
import { validate } from '../middleware/validate.js';
import { createFolder, deleteFolder, getFolder, listFolders, renameFolder } from '../services/folderService.js';
import { idParams } from '../validators.js';

const name = z
  .string('Numele folderului este obligatoriu.')
  .trim()
  .min(1, 'Numele folderului este obligatoriu.')
  .max(100, 'Numele folderului are maximum 100 de caractere.');
const PARENT_MESSAGE = 'Folderul părinte trebuie să fie un ID întreg pozitiv.';
// În URL valoarea e text (`coerce`); în JSON trebuie să fie număr.
const parentIdQuery = z.coerce.number(PARENT_MESSAGE).int(PARENT_MESSAGE).min(1, PARENT_MESSAGE);
const parentIdBody = z.number(PARENT_MESSAGE).int(PARENT_MESSAGE).min(1, PARENT_MESSAGE);

const listQuery = z.object({ parentId: parentIdQuery.optional() });
// `parentId` lipsă sau `null` înseamnă folder rădăcină.
const createBody = z.object({ name, parentId: parentIdBody.nullable().optional() });
const renameBody = z.object({ name });

export const foldersRouter = Router();

foldersRouter.use(authenticate);

foldersRouter.get('/', validate({ query: listQuery }), async (req, res) => {
  res.json(await listFolders(req.ctx, req.valid.query.parentId ?? null));
});

foldersRouter.get('/:id', validate({ params: idParams }), async (req, res) => {
  res.json(await getFolder(req.ctx, req.valid.params.id));
});

foldersRouter.post('/', validate({ body: createBody }), async (req, res) => {
  res.status(201).json(await createFolder(req.ctx, req.valid.body));
});

foldersRouter.patch('/:id', validate({ params: idParams, body: renameBody }), async (req, res) => {
  res.json(await renameFolder(req.ctx, req.valid.params.id, req.valid.body));
});

foldersRouter.delete('/:id', validate({ params: idParams }), async (req, res) => {
  await deleteFolder(req.ctx, req.valid.params.id);
  res.status(204).end();
});
