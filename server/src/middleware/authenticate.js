import { unauthenticated } from '../errors.js';
import { findSessionUser } from '../repositories/userRepo.js';
import { SESSION_COOKIE, readSessionToken } from '../services/session.js';

/**
 * Cere o sesiune validă și setează `req.ctx = { userId, orgId, role }`.
 * Valorile vin din DB la fiecare cerere, nu din token: schimbarea rolului și
 * dezactivarea contului au efect imediat (INV-04).
 */
export async function authenticate(req, res, next) {
  const userId = readSessionToken(req.cookies[SESSION_COOKIE]);
  const user = userId && (await findSessionUser(userId));
  if (!user) throw unauthenticated();
  req.ctx = Object.freeze({ userId: user.id, orgId: user.orgId, role: user.role });
  next();
}
