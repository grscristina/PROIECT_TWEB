import { AppError, conflict, notFound } from '../errors.js';
import * as versionRepo from '../repositories/versionRepo.js';
import { getDocument } from './documentAccess.js';
import { toVersion } from './documentService.js';
import { canEdit } from './permissions.js';
import { EDITABLE_STATUSES, statusAfterNewVersion } from './stateMachine.js';
import { describeFile } from './storage.js';

/** Versiuni, descărcare și re-scanare (RF-05, RF-07, UC-03, UC-06). */

export async function listVersions(ctx, documentId) {
  await getDocument(ctx, documentId);
  return { items: (await versionRepo.listVersions(ctx, documentId)).map(toVersion) };
}

/** 404 nevizibil, 403 fără `edit`, 409 DOCUMENT_LOCKED. @returns starea documentului după încărcare */
export async function checkCanAddVersion(ctx, documentId) {
  const { document } = await getDocument(ctx, documentId, canEdit);
  return statusAfterNewVersion(document.status);
}

export async function addVersion(ctx, documentId, upload) {
  const file = await describeFile(upload);
  // Încă o verificare: cât a durat încărcarea, partajarea putea fi revocată (INV-04).
  const status = await checkCanAddVersion(ctx, documentId);
  const version = await versionRepo.createNext(ctx, documentId, file, { from: EDITABLE_STATUSES, status });
  if (!version) throw conflict('DOCUMENT_LOCKED', 'Starea documentului s-a schimbat în timpul încărcării.');
  return toVersion(version);
}

async function findVersion(ctx, documentId, versionNumber) {
  await getDocument(ctx, documentId);
  const version = await versionRepo.findWithStorage(ctx, documentId, versionNumber);
  if (!version) throw notFound();
  return version;
}

/** INV-07: doar versiunile `clean` se descarcă. @returns {{ storageKey: string, originalName: string }} */
export async function getDownload(ctx, documentId, versionNumber) {
  const version = await findVersion(ctx, documentId, versionNumber);
  if (version.scanStatus !== 'clean') {
    throw new AppError(409, 'SCAN_NOT_CLEAN', 'Versiunea nu a trecut scanarea antivirus.');
  }
  return version;
}

/** Re-scanare după un eșec al serviciului. Rolul de admin este verificat de rută. */
export async function reopenScan(ctx, documentId, versionNumber) {
  const { id } = await findVersion(ctx, documentId, versionNumber);
  if (!(await versionRepo.reopenScan(ctx, id))) {
    throw conflict('CONFLICT', 'Doar o versiune cu scanarea eșuată poate fi re-scanată.');
  }
  return toVersion(await versionRepo.findWithStorage(ctx, documentId, versionNumber));
}
