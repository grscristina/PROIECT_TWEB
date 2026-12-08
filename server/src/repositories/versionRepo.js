import { Version } from '../models/index.js';
import { tenantScoped } from './tenantScoped.js';

const versions = tenantScoped(Version);

/**
 * Ultima versiune a documentului, sau `null`. Nu verifică vizibilitatea documentului:
 * se apelează doar după `getDocument` (services/documentAccess.js).
 */
export function findLatest(ctx, documentId) {
  return versions.findOne(ctx, { where: { documentId }, order: [['versionNumber', 'DESC']] });
}
