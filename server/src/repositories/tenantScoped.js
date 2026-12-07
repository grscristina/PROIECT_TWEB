import { Op } from 'sequelize';

/**
 * Filtrarea pe organizație, într-un singur loc (TEN, INV-01). Repository-urile nu apelează
 * direct `Folder.findAll()`, ci:
 *
 *   const folders = tenantScoped(Folder);
 *   folders.findAll(ctx, { where: { parentId } });   // ... AND orgId = ctx.orgId
 *
 * `ctx` vine din `authenticate`, deci orgId nu poate fi ales de client.
 * Testul tests/tenant/architecture.test.js refuză accesul direct la modele.
 */
export function tenantScoped(model) {
  // AND, nu suprascriere: un `orgId` strecurat în `where` nu poate lărgi filtrul.
  const scoped = (ctx, options = {}) => ({
    ...options,
    where: { [Op.and]: [{ orgId: requireOrgId(ctx) }, options.where ?? {}] },
  });

  return {
    findOne: (ctx, options) => model.findOne(scoped(ctx, options)),
    findAll: (ctx, options) => model.findAll(scoped(ctx, options)),
    findAndCountAll: (ctx, options) => model.findAndCountAll(scoped(ctx, options)),
    count: (ctx, options) => model.count(scoped(ctx, options)),

    /** orgId este pus ultimul: valoarea din `values`, dacă există, este ignorată. */
    create: (ctx, values, options) => model.create({ ...values, orgId: requireOrgId(ctx) }, options),

    /** @returns {Promise<number>} câte rânduri s-au modificat (0 = nu există în organizație) */
    async update(ctx, values, options) {
      const { orgId: _ignored, ...allowed } = values; // un rând nu se mută în altă organizație
      const [affected] = await model.update(allowed, scoped(ctx, options));
      return affected;
    },

    /** @returns {Promise<number>} câte rânduri s-au șters */
    destroy: (ctx, options) => model.destroy(scoped(ctx, options)),
  };
}

function requireOrgId(ctx) {
  if (!Number.isInteger(ctx?.orgId)) throw new Error('Acces la date fără organizație: lipsește ctx.orgId.');
  return ctx.orgId;
}
