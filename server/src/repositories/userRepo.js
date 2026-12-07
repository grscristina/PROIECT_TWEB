import { Op } from 'sequelize';
import { Organization, User, sequelize } from '../models/index.js';
import { tenantScoped } from './tenantScoped.js';

const users = tenantScoped(User);

/**
 * Acces la utilizatori. `findForLogin` și `findSessionUser` sunt singurele
 * interogări fără `orgId`: ele rulează înainte să existe un context și chiar ele
 * stabilesc organizația. Orice altă funcție folosește `users`, filtrat pe `ctx.orgId`.
 */

/** Utilizatorul cu hash-ul parolei, doar pentru login. Emailul e unic global (NOCASE). */
export function findForLogin(email) {
  return User.scope('withPassword').findOne({ where: { email } });
}

/** Datele curente din DB pentru un token valid. `null` dacă nu există sau e dezactivat. */
export function findSessionUser(id) {
  return User.findOne({ where: { id, active: true }, attributes: ['id', 'orgId', 'role'] });
}

/** Profilul utilizatorului curent, cu organizația lui (schema `Me` din openapi.yaml). */
export async function findProfile(ctx) {
  const user = await users.findOne(ctx, {
    where: { id: ctx.userId },
    include: { model: Organization, attributes: ['id', 'name', 'slug'] },
  });
  const { id, name, slug } = user.Organization;
  return { id: user.id, email: user.email, name: user.name, role: user.role, organization: { id, name, slug } };
}

export function listMembers(ctx, { page, pageSize }) {
  return users.findAndCountAll(ctx, {
    order: ['name', 'id'], // id: ordine stabilă între pagini când numele coincid
    limit: pageSize,
    offset: (page - 1) * pageSize,
  });
}

/** Membrul, sau `null` dacă nu există ori e din altă organizație. */
export function findMember(ctx, id) {
  return users.findOne(ctx, { where: { id } });
}

export function createMember(ctx, { email, name, role, passwordHash }) {
  return users.create(ctx, { email, name, role, passwordHash });
}

/**
 * Modifică un membru, dar nu lasă organizația fără admin activ (INV-08).
 * Condiția face parte din UPDATE, deci verificarea și scrierea sunt o singură operație
 * atomică: doi admini care se retrogradează reciproc în același timp nu pot reuși amândoi.
 * @returns {Promise<boolean>} false dacă era ultimul admin activ (sau nu există în organizație)
 */
export async function updateMember(ctx, id, changes) {
  const where = [{ id }];
  if (changes.role === 'member' || changes.active === false) {
    const anotherAdmin = sequelize.literal(
      `EXISTS (SELECT 1 FROM users AS other WHERE other.orgId = ${sequelize.escape(ctx.orgId)}
        AND other.id <> ${sequelize.escape(id)} AND other.role = 'admin' AND other.active = 1)`,
    );
    where.push({ [Op.or]: [{ role: 'member' }, { active: false }, anotherAdmin] });
  }
  return (await users.update(ctx, changes, { where: { [Op.and]: where } })) === 1;
}
