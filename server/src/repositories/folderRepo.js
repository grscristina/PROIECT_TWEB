import { Folder } from '../models/index.js';
import { tenantScoped } from './tenantScoped.js';

const folders = tenantScoped(Folder);

/** Folderul, sau `null` dacă nu există ori e din altă organizație. */
export function findById(ctx, id) {
  return folders.findOne(ctx, { where: { id } });
}

export function create(ctx, { name, parentId = null }) {
  return folders.create(ctx, { name, parentId, createdBy: ctx.userId });
}
