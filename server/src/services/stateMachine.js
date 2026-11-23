import { AppError, badRequest, forbidden } from '../errors.js';

/**
 * Mașina de stări a documentului (docs/requirements.md §7, INV-06).
 * Este singurul loc care decide dacă o tranziție este permisă.
 * Funcțiile sunt pure: primesc starea și actorul, nu accesează baza de date.
 * Persistența se face condiționat (UPDATE ... WHERE status = <from>) în repository.
 *
 * Relația actorului cu documentul:
 *   'admin'  — admin în organizația documentului
 *   'owner'  — proprietarul documentului
 *   'editor' — are partajare 'edit'
 *   'viewer' — poate doar vedea documentul
 */

export const ACTOR_RELATIONS = Object.freeze(['admin', 'owner', 'editor', 'viewer']);

export const TRANSITIONS = Object.freeze([
  Object.freeze({ action: 'submit', from: 'draft', to: 'in_review', allowed: ['admin', 'owner', 'editor'], requiresCleanVersion: true }),
  Object.freeze({ action: 'approve', from: 'in_review', to: 'approved', allowed: ['admin'] }),
  Object.freeze({ action: 'reject', from: 'in_review', to: 'rejected', allowed: ['admin'], requiresReason: true }),
  Object.freeze({ action: 'archive', from: 'approved', to: 'archived', allowed: ['admin'] }),
]);

export const ACTIONS = Object.freeze(TRANSITIONS.map((t) => t.action));

/** Stările în care se poate încărca o versiune nouă (AC-03.1 / AC-03.2). */
export const EDITABLE_STATUSES = Object.freeze(['draft', 'rejected']);

export const REASON_MAX_LENGTH = 500;

/**
 * Validează o tranziție și întoarce noua stare.
 * Ordinea verificărilor: acțiune cunoscută → drept → stare de plecare → motiv → scanare.
 *
 * @param {object} input
 * @param {string} input.status starea curentă a documentului
 * @param {string} input.action submit | approve | reject | archive
 * @param {string} input.actor relația actorului cu documentul (ACTOR_RELATIONS)
 * @param {string} [input.latestScanStatus] scanStatus al ultimei versiuni
 * @param {string} [input.reason] motivul respingerii
 * @returns {{ from: string, to: string, action: string, reason: string | null }}
 * @throws {AppError} 400 / 403 / 409
 */
export function planTransition({ status, action, actor, latestScanStatus, reason }) {
  const transition = TRANSITIONS.find((t) => t.action === action);
  if (!transition) {
    throw badRequest(`Acțiune necunoscută: ${action}.`, [{ field: 'action', allowed: ACTIONS }]);
  }
  if (!transition.allowed.includes(actor)) {
    throw forbidden();
  }
  if (status !== transition.from) {
    throw new AppError(409, 'INVALID_TRANSITION', `Acțiunea „${action}” nu este permisă din starea „${status}”.`);
  }

  let normalizedReason = null;
  if (transition.requiresReason) {
    normalizedReason = typeof reason === 'string' ? reason.trim() : '';
    if (normalizedReason.length === 0 || normalizedReason.length > REASON_MAX_LENGTH) {
      throw badRequest(`Motivul este obligatoriu (1–${REASON_MAX_LENGTH} caractere).`, [{ field: 'reason' }]);
    }
  }
  if (transition.requiresCleanVersion && latestScanStatus !== 'clean') {
    throw new AppError(409, 'SCAN_NOT_CLEAN', 'Ultima versiune nu a trecut scanarea antivirus.');
  }

  return { from: transition.from, to: transition.to, action, reason: normalizedReason };
}

/**
 * Starea documentului după încărcarea unei versiuni noi.
 * `rejected` revine în `draft`. Stările blocate aruncă 409 DOCUMENT_LOCKED.
 * @param {string} status
 * @returns {'draft'}
 */
export function statusAfterNewVersion(status) {
  if (!EDITABLE_STATUSES.includes(status)) {
    throw new AppError(409, 'DOCUMENT_LOCKED', `Nu se pot adăuga versiuni unui document în starea „${status}”.`);
  }
  return 'draft';
}
