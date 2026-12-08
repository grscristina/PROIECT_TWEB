import { Op } from 'sequelize';
import { Document, Version, sequelize } from '../models/index.js';
import { tenantScoped } from './tenantScoped.js';
import { writeTransaction } from './writeTransaction.js';

const documents = tenantScoped(Document);
const versions = tenantScoped(Version);

/**
 * Creează documentul în `draft` cu versiunea 1 în `pending` (AC-02.1), într-o singură tranzacție:
 * fie apar amândouă, fie niciuna. `orgId` (tenantScoped), proprietarul și autorul versiunii vin din ctx.
 * Cheile străine compuse refuză un `folderId` din altă organizație (INV-02).
 */
export function createWithFirstVersion(ctx, values, file) {
  return writeTransaction(async (transaction) => {
    const document = await documents.create(
      ctx,
      { ...values, ownerId: ctx.userId, status: 'draft', currentVersion: 1 },
      { transaction },
    );
    const version = await versions.create(
      ctx,
      { ...file, documentId: document.id, versionNumber: 1, scanStatus: 'pending', uploadedBy: ctx.userId },
      { transaction },
    );
    return { document, version };
  });
}

/**
 * Modifică metadatele (titlu, descriere, etichete, vizibilitate, folder).
 * @returns {Promise<boolean>} false dacă documentul nu există în organizație
 */
export async function updateMetadata(ctx, id, changes) {
  return (await documents.update(ctx, changes, { where: { id } })) === 1;
}

/**
 * Condiția SQL „documente vizibile lui ctx” (docs/requirements.md §4). Se combină cu filtrele
 * listării prin Op.and, ca și `total` să numere doar ce vede utilizatorul.
 * Este varianta SQL a lui `canView(relationTo(...))`; tests/tenant/isolation.test.js le compară.
 */
export function visibleTo(ctx) {
  if (ctx.role === 'admin') return {}; // tot ce e în organizația lui: orgId vine din tenantScoped
  const userId = sequelize.escape(ctx.userId);
  const orgId = sequelize.escape(ctx.orgId);
  const sharedIds = sequelize.literal(
    `(SELECT documentId FROM shares WHERE orgId = ${orgId} AND userId = ${userId})`,
  );
  return { [Op.or]: [{ ownerId: ctx.userId }, { visibility: 'org' }, { id: { [Op.in]: sharedIds } }] };
}

/**
 * Câte documente are folderul, indiferent cine le vede: un folder cu documente
 * private ale colegilor nu este gol (AC-10.3).
 */
export function countInFolder(ctx, folderId) {
  return documents.count(ctx, { where: { folderId } });
}

/** Documentul, sau `null` dacă nu există, e din altă organizație ori nu e vizibil. */
export function findVisibleById(ctx, id) {
  return documents.findOne(ctx, { where: { [Op.and]: [{ id }, visibleTo(ctx)] } });
}
