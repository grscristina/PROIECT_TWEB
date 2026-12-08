import { AppError, forbidden, notFound } from '../errors.js';
import * as documentRepo from '../repositories/documentRepo.js';
import * as folderRepo from '../repositories/folderRepo.js';
import * as versionRepo from '../repositories/versionRepo.js';
import { getDocument } from './documentAccess.js';
import { canEdit, canShare } from './permissions.js';
import { ACTIONS, planTransition } from './stateMachine.js';
import { sanitizeFileName, sha256Of } from './storage.js';

/**
 * Documente (RF-04, UC-02): creare cu prima versiune, detaliu, metadate și mutare.
 * Accesul la un document existent trece mereu prin `getDocument` (404 nevizibil / 403 fără drept),
 * iar folderul țintă prin `folderRepo` (404 dacă e din altă organizație).
 */

/** Câmpurile unei versiuni trimise clientului (schema `Version`). `storageKey` nu pleacă niciodată. */
function toVersion(version) {
  if (!version) return null;
  const { id, versionNumber, originalName, mimeType, size, sha256, scanStatus, uploadedBy, createdAt } = version;
  return { id, versionNumber, originalName, mimeType, size, sha256, scanStatus, uploadedBy, createdAt };
}

/** Acțiunile din fluxul de stări pe care le poate cere acum utilizatorul. Decide tot stateMachine. */
function allowedActions(document, relation, latestVersion) {
  return ACTIONS.filter((action) => {
    try {
      planTransition({
        status: document.status,
        action,
        actor: relation,
        latestScanStatus: latestVersion?.scanStatus,
        reason: 'motiv', // motivul se cere abia la respingere; aici contează doar dacă acțiunea e posibilă
      });
      return true;
    } catch (err) {
      if (err instanceof AppError) return false;
      throw err;
    }
  });
}

/** Schema `DocumentDetail` din openapi.yaml. */
function toDetail(document, relation, latestVersion) {
  const { id, folderId, ownerId, title, description, tags, visibility, status, currentVersion } = document;
  const { reviewedBy, reviewedAt, rejectReason, createdAt, updatedAt } = document;
  return {
    id, folderId, ownerId, title, description, tags, visibility, status, currentVersion,
    reviewedBy, reviewedAt, rejectReason, createdAt, updatedAt,
    latestVersion: toVersion(latestVersion),
    permissions: {
      canEdit: canEdit(relation),
      canShare: canShare(relation),
      allowedActions: allowedActions(document, relation, latestVersion),
    },
  };
}

/** Schema `Document` din openapi.yaml (elementele listei). */
function toSummary({ id, folderId, ownerId, title, tags, visibility, status, currentVersion, createdAt, updatedAt }) {
  return { id, folderId, ownerId, title, tags, visibility, status, currentVersion, createdAt, updatedAt };
}

/** Listare și căutare (RF-08, UC-05): doar documentele vizibile, paginat. */
export async function listDocuments(ctx, filters) {
  const { rows, count } = await documentRepo.search(ctx, filters);
  return { items: rows.map(toSummary), page: filters.page, pageSize: filters.pageSize, total: count };
}

async function requireFolder(ctx, folderId) {
  if (!(await folderRepo.findById(ctx, folderId))) throw notFound();
}

export async function getDocumentDetail(ctx, id) {
  const { document, relation } = await getDocument(ctx, id);
  return toDetail(document, relation, await versionRepo.findLatest(ctx, id));
}

/**
 * AC-02.1..AC-02.3: documentul nou e în `draft`, cu versiunea 1 `pending`, proprietar = utilizatorul,
 * `orgId` = organizația lui. `orgId`/`ownerId` din cerere nu ajung aici (validate le elimină).
 * @param {{ storageKey: string, path: string, originalName: string, mimeType: string, size: number }} upload
 */
export async function createDocument(ctx, { folderId, title, description = null, tags = [], visibility = 'private' }, upload) {
  await requireFolder(ctx, folderId);
  const file = {
    originalName: sanitizeFileName(upload.originalName),
    storageKey: upload.storageKey,
    mimeType: upload.mimeType,
    size: upload.size,
    sha256: await sha256Of(upload.path),
  };
  const { document } = await documentRepo.createWithFirstVersion(ctx, { folderId, title, description, tags, visibility }, file);
  return getDocumentDetail(ctx, document.id);
}

/**
 * Fluxul de stări (RF-06, UC-04): submit, approve, reject, archive.
 * Cine, din ce stare și în ce condiții decide doar stateMachine.planTransition; aici doar se
 * încarcă documentul (404 dacă nu e vizibil) și se salvează condiționat.
 */
export async function transitionDocument(ctx, id, { action, reason }) {
  const { document, relation } = await getDocument(ctx, id);
  const latest = await versionRepo.findLatest(ctx, id);
  const plan = planTransition({
    status: document.status,
    action,
    actor: relation,
    latestScanStatus: latest?.scanStatus,
    reason,
  });
  if (!(await documentRepo.applyTransition(ctx, id, plan))) {
    // altă cerere a schimbat starea între citire și scriere: tranziția nu se aplică de două ori
    throw new AppError(409, 'INVALID_TRANSITION', 'Starea documentului s-a schimbat între timp. Reîncărcați pagina.');
  }
  return getDocumentDetail(ctx, id);
}

/**
 * Metadate și mutare (proprietar, `edit`, admin). Vizibilitatea o schimbă doar cine poate
 * partaja: `visibility = 'org'` arată documentul întregii organizații (AC-07.4).
 */
export async function updateDocument(ctx, id, changes) {
  const { document, relation } = await getDocument(ctx, id, canEdit);
  if (changes.visibility !== undefined && changes.visibility !== document.visibility && !canShare(relation)) {
    throw forbidden('Doar proprietarul sau un administrator poate schimba vizibilitatea.');
  }
  if (changes.folderId !== undefined && changes.folderId !== document.folderId) {
    await requireFolder(ctx, changes.folderId);
  }
  if (!(await documentRepo.updateMetadata(ctx, id, changes))) throw notFound();
  return getDocumentDetail(ctx, id);
}
