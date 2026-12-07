import { forbidden, notFound } from '../errors.js';
import { findVisibleById } from '../repositories/documentRepo.js';
import { findPermission } from '../repositories/shareRepo.js';
import { canView, relationTo } from './permissions.js';

/**
 * Încarcă un document și verifică dreptul. Orice rută /documents/:id începe cu ea.
 * - inexistent, din altă organizație sau nevizibil → 404, cu același mesaj (TEN, vector V8)
 * - vizibil, dar fără dreptul cerut → 403
 *
 *   const { document, relation } = await getDocument(req.ctx, id, canEdit);
 *
 * @param {(relation: string | null) => boolean} [can] canView (implicit), canEdit sau canShare
 */
export async function getDocument(ctx, id, can = canView) {
  const document = await findVisibleById(ctx, id);
  if (!document) throw notFound();
  const relation = relationTo(ctx, document, await findPermission(ctx, id));
  if (!can(relation)) throw forbidden();
  return { document, relation };
}
