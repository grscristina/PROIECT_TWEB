import { Folder } from '../models/index.js';
import { tenantScoped } from './tenantScoped.js';

const folders = tenantScoped(Folder);

/** Folderul, sau `null` dacă nu există ori e din altă organizație. */
export function findById(ctx, id) {
  return folders.findOne(ctx, { where: { id } });
}

/** Subfolderele lui `parentId`, sau folderele rădăcină când `parentId` este `null`. */
export function listChildren(ctx, parentId = null) {
  return folders.findAll(ctx, { where: { parentId }, order: ['name', 'id'] });
}

/** Câte subfoldere are folderul (pentru regula „se șterge doar dacă e gol”). */
export function countChildren(ctx, id) {
  return folders.count(ctx, { where: { parentId: id } });
}

export function create(ctx, { name, parentId = null }) {
  return folders.create(ctx, { name, parentId, createdBy: ctx.userId });
}

/** @returns {Promise<boolean>} false dacă folderul nu există în organizație */
export async function rename(ctx, id, name) {
  return (await folders.update(ctx, { name }, { where: { id } })) === 1;
}

/** @returns {Promise<boolean>} false dacă folderul nu există în organizație */
export async function remove(ctx, id) {
  return (await folders.destroy(ctx, { where: { id } })) === 1;
}
