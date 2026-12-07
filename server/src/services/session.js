import jwt from 'jsonwebtoken';
import { config } from '../config/env.js';

/** Sesiunea: JWT HS256 într-un cookie HttpOnly (docs/architecture.md §9). */

export const SESSION_COOKIE = 'sid';
const SESSION_SECONDS = 8 * 60 * 60;
const ALGORITHM = 'HS256';

/** Token-ul conține doar `sub` (userId). Rolul și organizația se citesc din DB la fiecare cerere. */
export function createSessionToken(userId) {
  return jwt.sign({}, config.jwtSecret, {
    algorithm: ALGORITHM,
    subject: String(userId),
    expiresIn: SESSION_SECONDS,
  });
}

/** @returns {number | null} userId sau `null` pentru un token lipsă, modificat ori expirat */
export function readSessionToken(token) {
  if (!token) return null;
  try {
    // Lista explicită de algoritmi respinge token-urile cu `alg: none`.
    const { sub } = jwt.verify(token, config.jwtSecret, { algorithms: [ALGORITHM] });
    const userId = Number(sub);
    return Number.isSafeInteger(userId) && userId > 0 ? userId : null;
  } catch {
    return null;
  }
}

export function sessionCookieOptions({ secure = config.isProd } = {}) {
  return { httpOnly: true, sameSite: 'lax', path: '/', secure, maxAge: SESSION_SECONDS * 1000 };
}
