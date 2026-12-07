import { Router } from 'express';
import { rateLimit } from 'express-rate-limit';
import { z } from 'zod';
import { rateLimited } from '../errors.js';
import { authenticate } from '../middleware/authenticate.js';
import { validate } from '../middleware/validate.js';
import { findProfile } from '../repositories/userRepo.js';
import { verifyCredentials } from '../services/authService.js';
import { SESSION_COOKIE, createSessionToken, sessionCookieOptions } from '../services/session.js';

const loginBody = z.object({
  email: z
    .string('Emailul este obligatoriu.')
    .trim()
    .max(254, 'Emailul are maximum 254 de caractere.')
    .pipe(z.email('Emailul nu este valid.')),
  password: z
    .string('Parola este obligatorie.')
    .min(1, 'Parola este obligatorie.')
    .max(128, 'Parola are maximum 128 de caractere.'),
});

/** Fabrică, nu instanță: fiecare aplicație (și fiecare test) are propriul contor de încercări. */
export function createAuthRouter() {
  const router = Router();

  // AC-01.3: maximum 10 încercări eșuate pe minut per IP. Se numără doar răspunsurile 401.
  const loginLimiter = rateLimit({
    windowMs: 60_000,
    limit: 10,
    skipSuccessfulRequests: true,
    requestWasSuccessful: (req, res) => res.statusCode !== 401,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    handler: (req, res, next) => next(rateLimited('Prea multe încercări. Reveniți peste un minut.')),
  });

  router.post('/login', loginLimiter, validate({ body: loginBody }), async (req, res) => {
    const { email, password } = req.valid.body;
    const ctx = await verifyCredentials(email, password);
    const profile = await findProfile(ctx);
    res.cookie(SESSION_COOKIE, createSessionToken(ctx.userId), sessionCookieOptions());
    res.json(profile);
  });

  router.post('/logout', authenticate, (req, res) => {
    res.clearCookie(SESSION_COOKIE, sessionCookieOptions());
    res.status(204).end();
  });

  router.get('/me', authenticate, async (req, res) => {
    res.json(await findProfile(req.ctx));
  });

  return router;
}
