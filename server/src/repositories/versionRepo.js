import { Document, Version } from '../models/index.js';
import { tenantScoped } from './tenantScoped.js';
import { writeTransaction } from './writeTransaction.js';

const versions = tenantScoped(Version);
const versionsWithStorage = tenantScoped(Version.scope('withStorage'));
const documents = tenantScoped(Document);

/*
 * Funcțiile de aici nu verifică vizibilitatea documentului: se apelează
 * doar după `getDocument` (services/documentAccess.js).
 */

/** Ultima versiune a documentului, sau `null`. */
export function findLatest(ctx, documentId, { transaction } = {}) {
  return versions.findOne(ctx, { where: { documentId }, order: [['versionNumber', 'DESC']], transaction });
}

/** Istoricul, cu cea mai nouă versiune prima. */
export function listVersions(ctx, documentId) {
  return versions.findAll(ctx, { where: { documentId }, order: [['versionNumber', 'DESC']] });
}

/** O versiune cu `storageKey`, sau `null`. `storageKey` nu se trimite clientului. */
export function findWithStorage(ctx, documentId, versionNumber) {
  return versionsWithStorage.findOne(ctx, { where: { documentId, versionNumber } });
}

/**
 * Ultima versiune `clean` a fiecărui document, cu `storageKey`.
 * @returns {Promise<Map<number, Version>>} după documentId; lipsesc documentele fără versiune `clean`
 */
export async function findLatestClean(ctx, documentIds) {
  const rows = await versionsWithStorage.findAll(ctx, {
    where: { documentId: documentIds, scanStatus: 'clean' },
    order: ['versionNumber'],
  });
  return new Map(rows.map((version) => [version.documentId, version])); // rămâne cea mai nouă
}

/**
 * Adaugă versiunea n+1 și readuce documentul în `status` (INV-05, AC-03.1), totul sau nimic.
 * Prima operație este UPDATE-ul condiționat: ia blocarea de scriere înainte de a citi ultimul
 * număr și refuză documentul a cărui stare s-a schimbat între timp (ex. trimis la revizuire).
 * @returns {Promise<Version | null>} null dacă documentul nu mai este în una dintre stările `from`
 */
export function createNext(ctx, documentId, file, { from, status }) {
  return writeTransaction(async (transaction) => {
    const reopened = await documents.update(
      ctx,
      { status, reviewedBy: null, reviewedAt: null, rejectReason: null },
      { where: { id: documentId, status: from }, transaction },
    );
    if (reopened === 0) return null;
    const latest = await findLatest(ctx, documentId, { transaction });
    const versionNumber = (latest?.versionNumber ?? 0) + 1;
    await documents.update(ctx, { currentVersion: versionNumber }, { where: { id: documentId }, transaction });
    return versions.create(
      ctx,
      { ...file, documentId, versionNumber, scanStatus: 'pending', uploadedBy: ctx.userId },
      { transaction },
    );
  });
}

/**
 * Scrie verdictul doar dacă versiunea este încă `pending`: un răspuns repetat pentru o
 * versiune finalizată este ignorat (idempotență, requirements.md §8).
 * @returns {Promise<boolean>} false dacă era deja finalizată
 */
export async function finishScan(ctx, id, { scanStatus, scanAttempts }) {
  return (await versions.update(ctx, { scanStatus, scanAttempts }, { where: { id, scanStatus: 'pending' } })) === 1;
}

/** `failed → pending`. @returns {Promise<boolean>} false dacă versiunea nu era `failed` */
export async function reopenScan(ctx, id) {
  return (await versions.update(ctx, { scanStatus: 'pending', scanAttempts: 0 }, { where: { id, scanStatus: 'failed' } })) === 1;
}

/**
 * Versiunile rămase `pending`, din toate organizațiile. Excepție de la filtrarea pe organizație:
 * rulează la pornirea serverului, fără utilizator, iar rezultatul nu ajunge în niciun răspuns.
 */
export function findPendingOfAllOrgs() {
  return Version.findAll({ where: { scanStatus: 'pending' }, attributes: ['id', 'orgId', 'sha256', 'size'], order: ['id'] });
}
