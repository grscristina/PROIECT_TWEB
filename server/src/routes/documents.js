import { Router } from 'express';
import { z } from 'zod';
import { badRequest } from '../errors.js';
import { authenticate } from '../middleware/authenticate.js';
import { discardUpload, uploadFile } from '../middleware/upload.js';
import { validate } from '../middleware/validate.js';
import { SORT_COLUMNS } from '../repositories/documentRepo.js';
import {
  createDocument,
  getDocumentDetail,
  listDocuments,
  transitionDocument,
  updateDocument,
} from '../services/documentService.js';
import { ACTIONS } from '../services/stateMachine.js';
import { idParams, pagination } from '../validators.js';

const title = z
  .string('Titlul este obligatoriu.')
  .trim()
  .min(1, 'Titlul este obligatoriu.')
  .max(200, 'Titlul are maximum 200 de caractere.');
// Descrierea goală se salvează ca null.
const description = z
  .string('Descrierea trebuie să fie text.')
  .trim()
  .max(2000, 'Descrierea are maximum 2000 de caractere.')
  .transform((value) => value || null);
const tags = z
  .array(
    z.string('Eticheta trebuie să fie text.').trim().min(1, 'Eticheta nu poate fi goală.').max(30, 'Eticheta are maximum 30 de caractere.'),
    'Etichetele sunt o listă de texte.',
  )
  .max(10, 'Maximum 10 etichete.');
const visibility = z.enum(['private', 'org'], 'Vizibilitatea trebuie să fie private sau org.');
const FOLDER_MESSAGE = 'Folderul trebuie să fie un ID întreg pozitiv.';
const folderId = z.number(FOLDER_MESSAGE).int(FOLDER_MESSAGE).min(1, FOLDER_MESSAGE);

// multipart/form-data: toate câmpurile sosesc ca text. `tags` este o listă JSON: ["a","b"].
const tagsJson = z
  .string('Etichetele sunt o listă JSON de texte.')
  .transform((value) => {
    try {
      return JSON.parse(value);
    } catch {
      return value; // nu e JSON: `tags` de mai jos raportează eroarea
    }
  })
  .pipe(tags);

const createBody = z.object({
  title,
  folderId: z.coerce.number(FOLDER_MESSAGE).pipe(folderId),
  description: description.optional(),
  tags: tagsJson.optional(),
  visibility: visibility.optional(),
});

// Listare / căutare: GET /api/documents?q=&status=&folderId=&ownerId=&tag=&from=&to=&sort=&order=&page=&pageSize=
const ID_MESSAGE = 'Trebuie să fie un ID întreg pozitiv.';
const queryId = z.coerce.number(ID_MESSAGE).int(ID_MESSAGE).min(1, ID_MESSAGE);
const date = z.iso.date('Data are formatul AAAA-LL-ZZ.');
const optionalText = (max, message) =>
  z
    .string('Trebuie să fie text.')
    .trim()
    .max(max, message)
    .transform((value) => value || undefined) // `?q=` gol înseamnă fără filtru
    .optional();

const listQuery = pagination
  .extend({
    q: optionalText(100, 'Textul căutat are maximum 100 de caractere.'),
    status: z.enum(['draft', 'in_review', 'approved', 'rejected', 'archived'], 'Stare necunoscută.').optional(),
    folderId: queryId.optional(),
    ownerId: queryId.optional(),
    tag: optionalText(30, 'Eticheta are maximum 30 de caractere.'),
    from: date.optional(),
    to: date.optional(),
    sort: z.enum(SORT_COLUMNS, `Sortarea se face doar după: ${SORT_COLUMNS.join(', ')}.`).default('updatedAt'),
    order: z.enum(['asc', 'desc'], 'Ordinea este asc sau desc.').default('desc'),
  })
  .refine((query) => !query.from || !query.to || query.from <= query.to, {
    message: 'Data de început este după data de sfârșit.',
    path: ['from'],
  });

const updateBody = z
  .object({ title, description: description.nullable(), tags, visibility, folderId })
  .partial()
  .refine(
    (changes) => Object.keys(changes).length > 0,
    'Trimiteți cel puțin unul dintre: title, description, tags, visibility, folderId.',
  );

export const documentsRouter = Router();

documentsRouter.use(authenticate);

documentsRouter.get('/', validate({ query: listQuery }), async (req, res) => {
  res.json(await listDocuments(req.ctx, req.valid.query));
});

documentsRouter.post('/', uploadFile, validate({ body: createBody }), async (req, res) => {
  if (!req.upload) {
    throw badRequest('Datele trimise nu sunt valide.', [{ field: 'file', message: 'Fișierul este obligatoriu.' }]);
  }
  res.status(201).json(await createDocument(req.ctx, req.valid.body, req.upload));
});

documentsRouter.get('/:id', validate({ params: idParams }), async (req, res) => {
  res.json(await getDocumentDetail(req.ctx, req.valid.params.id));
});

documentsRouter.patch('/:id', validate({ params: idParams, body: updateBody }), async (req, res) => {
  res.json(await updateDocument(req.ctx, req.valid.params.id, req.valid.body));
});

// Fluxul de stări: { action: submit | approve | reject | archive, reason? }.
// Regulile (rol, stare, motiv, scanare) le verifică stateMachine.planTransition.
const transitionBody = z.object({
  action: z.enum(ACTIONS, `Acțiunea trebuie să fie una dintre: ${ACTIONS.join(', ')}.`),
  reason: z.string('Motivul trebuie să fie text.').optional(),
});

documentsRouter.post('/:id/transitions', validate({ params: idParams, body: transitionBody }), async (req, res) => {
  res.json(await transitionDocument(req.ctx, req.valid.params.id, req.valid.body));
});

// Orice eroare după upload (validare, folder străin, DB) șterge fișierul încărcat.
documentsRouter.use(discardUpload);
