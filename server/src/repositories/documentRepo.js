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
 * Aplică o tranziție deja validată de stateMachine.planTransition (INV-06).
 * UPDATE condiționat de starea de plecare: dacă între timp altă cerere a schimbat starea
 * (aprobare repetată, două cereri simultane), nu se modifică nimic și se întoarce false.
 *
 * @param {{ from: string, to: string, action: string, reason: string | null }} plan
 * @returns {Promise<boolean>}
 */
export async function applyTransition(ctx, id, plan) {
  const changes = { status: plan.to };
  if (plan.action === 'approve' || plan.action === 'reject') {
    Object.assign(changes, { reviewedBy: ctx.userId, reviewedAt: new Date() });
  }
  if (plan.action === 'reject') changes.rejectReason = plan.reason;
  return (await documents.update(ctx, changes, { where: { id, status: plan.from } })) === 1;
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

/** Coloanele după care se poate ordona: lista albă (S-05). Orice altă valoare e refuzată de validare. */
export const SORT_COLUMNS = Object.freeze(['title', 'createdAt', 'updatedAt']);

const DAY_MS = 24 * 60 * 60 * 1000;

/** `instr(lower(coloană), lower(text)) > 0`: căutare de subșir, fără metacaracterele lui LIKE (% și _). */
function contains(column, text) {
  return sequelize.where(
    sequelize.fn('instr', sequelize.fn('lower', sequelize.col(column)), text.toLowerCase()),
    Op.gt,
    0,
  );
}

/**
 * Listare și căutare (RF-08, UC-05): doar documentele vizibile lui ctx (`visibleTo`), doar din
 * organizația lui (`tenantScoped`). Filtrele se combină cu AND, deci și `total` numără doar ce vede.
 * Valorile din cerere ajung în SQL doar ca valori escapate de Sequelize, niciodată ca nume de coloane.
 *
 * @param {object} filters validate deja de rută
 * @param {string} [filters.q] text în titlu, descriere sau etichete
 * @param {string} [filters.status]
 * @param {number} [filters.folderId]
 * @param {number} [filters.ownerId]
 * @param {string} [filters.tag] o etichetă exactă
 * @param {string} [filters.from] data creării ≥ (YYYY-MM-DD, inclusiv)
 * @param {string} [filters.to] data creării ≤ (YYYY-MM-DD, inclusiv toată ziua)
 * @param {'title'|'createdAt'|'updatedAt'} filters.sort
 * @param {'asc'|'desc'} filters.order
 */
export function search(ctx, { q, status, folderId, ownerId, tag, from, to, sort, order, page, pageSize }) {
  if (!SORT_COLUMNS.includes(sort)) throw new Error(`Coloană de sortare nepermisă: ${sort}`);
  const direction = order === 'asc' ? 'ASC' : 'DESC';

  const where = [visibleTo(ctx)];
  if (q) where.push({ [Op.or]: [contains('title', q), contains('description', q), contains('tags', q)] });
  if (status) where.push({ status });
  if (folderId) where.push({ folderId });
  if (ownerId) where.push({ ownerId });
  if (tag) {
    where.push(
      sequelize.literal(`EXISTS (SELECT 1 FROM json_each(Document.tags) WHERE json_each.value = ${sequelize.escape(tag)})`),
    );
  }
  if (from) where.push({ createdAt: { [Op.gte]: new Date(`${from}T00:00:00Z`) } });
  if (to) where.push({ createdAt: { [Op.lt]: new Date(Date.parse(`${to}T00:00:00Z`) + DAY_MS) } });

  return documents.findAndCountAll(ctx, {
    where: { [Op.and]: where },
    order: [
      [sort, direction],
      ['id', direction], // ordine stabilă între pagini când valorile coincid
    ],
    limit: pageSize,
    offset: (page - 1) * pageSize,
  });
}

/** Următoarele documente vizibile cu `id` > `afterId`, în ordinea ID-ului (parcurgere în loturi, la export). */
export function listAfter(ctx, afterId, limit) {
  return documents.findAll(ctx, {
    where: { [Op.and]: [{ id: { [Op.gt]: afterId } }, visibleTo(ctx)] },
    order: ['id'],
    limit,
  });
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
