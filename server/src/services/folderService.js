import { conflict, forbidden, notFound } from '../errors.js';
import { countInFolder } from '../repositories/documentRepo.js';
import * as folderRepo from '../repositories/folderRepo.js';

/**
 * Foldere ierarhice în organizație (RF-03, UC-10).
 * - un folder din altă organizație „nu există” → 404, la fel ca un ID inexistent (TEN)
 * - redenumirea și ștergerea sunt permise creatorului sau adminului → altfel 403
 * - nume duplicat în același părinte → 409 (indexul unic din DB, mapat de errorHandler)
 */

/** Câmpurile trimise clientului (schema `Folder` din openapi.yaml). */
function toFolder({ id, parentId, name, createdBy, createdAt }) {
  return { id, parentId, name, createdBy, createdAt };
}

async function findOr404(ctx, id) {
  const folder = await folderRepo.findById(ctx, id);
  if (!folder) throw notFound();
  return folder;
}

const canManage = (ctx, folder) => ctx.role === 'admin' || folder.createdBy === ctx.userId;

/** Subfolderele lui `parentId`, sau rădăcinile. Un părinte din altă organizație → 404. */
export async function listFolders(ctx, parentId = null) {
  if (parentId !== null) await findOr404(ctx, parentId);
  const rows = await folderRepo.listChildren(ctx, parentId);
  return { items: rows.map(toFolder) };
}

export async function getFolder(ctx, id) {
  return toFolder(await findOr404(ctx, id));
}

/** AC-10.1: `orgId` și `createdBy` vin din sesiune; părintele trebuie să fie din aceeași organizație. */
export async function createFolder(ctx, { name, parentId = null }) {
  if (parentId !== null) await findOr404(ctx, parentId);
  return toFolder(await folderRepo.create(ctx, { name, parentId }));
}

export async function renameFolder(ctx, id, { name }) {
  const folder = await findOr404(ctx, id);
  if (!canManage(ctx, folder)) throw forbidden();
  if (!(await folderRepo.rename(ctx, id, name))) throw notFound();
  return getFolder(ctx, id);
}

/** AC-10.3: doar un folder gol (fără subfoldere și fără documente), de creator sau admin. */
export async function deleteFolder(ctx, id) {
  const folder = await findOr404(ctx, id);
  if (!canManage(ctx, folder)) throw forbidden();
  const [children, documents] = await Promise.all([folderRepo.countChildren(ctx, id), countInFolder(ctx, id)]);
  if (children > 0 || documents > 0) {
    throw conflict('CONFLICT', 'Folderul nu este gol: conține subfoldere sau documente.');
  }
  if (!(await folderRepo.remove(ctx, id))) throw notFound();
}
