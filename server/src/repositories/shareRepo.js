import { Share, User } from '../models/index.js';
import { tenantScoped } from './tenantScoped.js';

const shares = tenantScoped(Share);

/** Partajarea documentului către utilizatorul curent: 'read', 'edit' sau `null`. */
export async function findPermission(ctx, documentId) {
  const share = await shares.findOne(ctx, { where: { documentId, userId: ctx.userId } });
  return share?.permission ?? null;
}

/**
 * Partajările unui document, cu numele utilizatorului. Nu verifică dreptul asupra documentului:
 * se apelează doar după `getDocument` (services/documentAccess.js).
 * Cheia străină compusă (orgId, userId) garantează că utilizatorul e din aceeași organizație (INV-03).
 */
export function listForDocument(ctx, documentId) {
  return shares.findAll(ctx, {
    where: { documentId },
    include: { model: User, attributes: ['name'] },
    order: [['createdAt', 'ASC'], ['id', 'ASC']],
  });
}

/** `grantedBy` vine din ctx. O partajare existentă pentru aceeași pereche → UNIQUE → 409. */
export function create(ctx, { documentId, userId, permission }) {
  return shares.create(ctx, { documentId, userId, permission, grantedBy: ctx.userId });
}

/** @returns {Promise<boolean>} false dacă partajarea nu există */
export async function remove(ctx, documentId, userId) {
  return (await shares.destroy(ctx, { where: { documentId, userId } })) === 1;
}
