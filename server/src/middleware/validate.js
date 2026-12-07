import { badRequest } from '../errors.js';

/**
 * Validează părți ale cererii cu scheme zod și pune rezultatul în `req.valid`.
 * Rutele citesc doar `req.valid`: z.object() elimină câmpurile nedeclarate, deci
 * `orgId`, `ownerId` sau `role` trimise de client nu ajung mai departe (TEN, vector V6).
 *
 * @param {{ params?: import('zod').ZodType, query?: import('zod').ZodType, body?: import('zod').ZodType }} schemas
 */
export function validate(schemas) {
  return function validateRequest(req, res, next) {
    const valid = {};
    const details = [];
    for (const [part, schema] of Object.entries(schemas)) {
      const result = schema.safeParse(req[part] ?? {});
      if (result.success) {
        valid[part] = result.data;
      } else {
        details.push(...result.error.issues.map((i) => ({ field: i.path.join('.'), message: i.message })));
      }
    }
    if (details.length > 0) throw badRequest('Datele trimise nu sunt valide.', details);
    req.valid = valid;
    next();
  };
}
