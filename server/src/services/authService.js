import bcrypt from 'bcryptjs';
import { unauthenticated } from '../errors.js';
import * as userRepo from '../repositories/userRepo.js';

// Comparat când emailul nu există, ca răspunsul să dureze la fel ca pentru o parolă
// greșită. Altfel durata ar dezvălui ce emailuri au cont. Cost 10, ca hash-urile reale.
const DUMMY_HASH = bcrypt.hashSync('cont-inexistent', 10);

/**
 * Verifică emailul și parola. Email inexistent, parolă greșită și cont dezactivat
 * dau aceeași eroare 401 (AC-01.2, AC-01.4).
 * @returns {Promise<{ userId: number, orgId: number, role: string }>} contextul utilizatorului
 */
export async function verifyCredentials(email, password) {
  const user = await userRepo.findForLogin(email);
  const passwordOk = await bcrypt.compare(password, user?.passwordHash ?? DUMMY_HASH);
  if (!user || !passwordOk || !user.active) {
    throw unauthenticated('Email sau parolă incorecte.');
  }
  return { userId: user.id, orgId: user.orgId, role: user.role };
}
