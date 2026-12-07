/**
 * Cine ce poate face cu un document (docs/requirements.md §4). Funcții pure, fără DB.
 *
 * Totul pornește de la relația utilizatorului cu documentul:
 *   'admin'  — admin în organizația documentului
 *   'owner'  — proprietarul documentului
 *   'editor' — are partajare 'edit'
 *   'viewer' — are partajare 'read' sau documentul are visibility 'org'
 *   null     — nu îl vede (altă organizație sau document privat al altcuiva)
 * Aceleași valori sunt cerute de stateMachine.planTransition ca `actor`.
 */

/**
 * @param {{ userId: number, orgId: number, role: string }} ctx
 * @param {{ orgId: number, ownerId: number, visibility: string }} document
 * @param {'read' | 'edit' | null} sharePermission partajarea către acest utilizator, dacă există
 * @returns {'admin' | 'owner' | 'editor' | 'viewer' | null}
 */
export function relationTo(ctx, document, sharePermission = null) {
  if (document.orgId !== ctx.orgId) return null; // înaintea oricărei alte reguli, inclusiv admin
  if (ctx.role === 'admin') return 'admin';
  if (document.ownerId === ctx.userId) return 'owner';
  if (sharePermission === 'edit') return 'editor';
  if (sharePermission === 'read' || document.visibility === 'org') return 'viewer';
  return null;
}

export const canView = (relation) => relation !== null;
export const canEdit = (relation) => ['admin', 'owner', 'editor'].includes(relation);
export const canShare = (relation) => ['admin', 'owner'].includes(relation);
