import { badRequest, notFound } from '../errors.js';
import * as shareRepo from '../repositories/shareRepo.js';
import { findMember } from '../repositories/userRepo.js';
import { getDocument } from './documentAccess.js';
import { canShare } from './permissions.js';

/**
 * Partajări în organizație (RF-09, UC-07). Toate operațiile cer `canShare` (proprietar sau admin):
 * - document nevizibil sau din altă organizație → 404 (getDocument)
 * - vizibil, dar fără drept de partajare (cititor, editor) → 403 (AC-07.4)
 * - utilizator din altă organizație → 404, ca un ID inexistent (AC-07.2)
 */

/** Schema `Share` din openapi.yaml. */
function toShare(share, userName) {
  const { userId, permission, grantedBy, createdAt } = share;
  return { userId, userName, permission, grantedBy, createdAt };
}

export async function listShares(ctx, documentId) {
  await getDocument(ctx, documentId, canShare);
  const rows = await shareRepo.listForDocument(ctx, documentId);
  return { items: rows.map((share) => toShare(share, share.User.name)) };
}

/** AC-07.1: `read` sau `edit` către un membru activ din aceeași organizație. */
export async function grantShare(ctx, documentId, { userId, permission }) {
  const { document } = await getDocument(ctx, documentId, canShare);
  const user = await findMember(ctx, userId);
  if (!user) throw notFound();
  if (!user.active) {
    throw badRequest('Datele trimise nu sunt valide.', [{ field: 'userId', message: 'Utilizatorul este dezactivat.' }]);
  }
  if (user.id === document.ownerId) {
    throw badRequest('Datele trimise nu sunt valide.', [
      { field: 'userId', message: 'Proprietarul are deja toate drepturile asupra documentului.' },
    ]);
  }
  return toShare(await shareRepo.create(ctx, { documentId, userId, permission }), user.name);
}

/** AC-07.3: după revocare, următoarea cerere a utilizatorului primește 404 (INV-04). */
export async function revokeShare(ctx, documentId, userId) {
  await getDocument(ctx, documentId, canShare);
  if (!(await shareRepo.remove(ctx, documentId, userId))) throw notFound();
}
