import { Organization, User } from '../models/index.js';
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
