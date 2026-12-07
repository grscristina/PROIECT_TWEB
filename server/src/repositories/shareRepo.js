import { Share } from '../models/index.js';
import { tenantScoped } from './tenantScoped.js';

const shares = tenantScoped(Share);

/** Partajarea documentului către utilizatorul curent: 'read', 'edit' sau `null`. */
export async function findPermission(ctx, documentId) {
  const share = await shares.findOne(ctx, { where: { documentId, userId: ctx.userId } });
  return share?.permission ?? null;
}
