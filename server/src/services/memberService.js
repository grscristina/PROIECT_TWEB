import bcrypt from 'bcryptjs';
import { conflict, notFound } from '../errors.js';
import * as userRepo from '../repositories/userRepo.js';

const BCRYPT_COST = 10;

/** Câmpurile trimise clientului (schema `Member` din openapi.yaml). Emailul îl vede doar adminul. */
function toMember(ctx, { id, name, email, role, active }) {
  return ctx.role === 'admin' ? { id, name, email, role, active } : { id, name, role, active };
}

export async function listMembers(ctx, { page, pageSize }) {
  const { rows, count } = await userRepo.listMembers(ctx, { page, pageSize });
  return { items: rows.map((user) => toMember(ctx, user)), page, pageSize, total: count };
}

export async function getMember(ctx, id) {
  const user = await userRepo.findMember(ctx, id);
  if (!user) throw notFound();
  return toMember(ctx, user);
}

export async function addMember(ctx, { password, ...values }) {
  const passwordHash = await bcrypt.hash(password, BCRYPT_COST);
  return toMember(ctx, await userRepo.createMember(ctx, { ...values, passwordHash }));
}

/** Schimbă numele, rolul sau starea activă. Ultimul admin activ rămâne admin activ (INV-08). */
export async function updateMember(ctx, id, changes) {
  await getMember(ctx, id); // 404 pentru inexistent sau altă organizație
  if (!(await userRepo.updateMember(ctx, id, changes))) {
    throw conflict('LAST_ADMIN', 'Organizația trebuie să aibă cel puțin un administrator activ.');
  }
  return getMember(ctx, id);
}
