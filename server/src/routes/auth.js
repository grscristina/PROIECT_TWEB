import { Router } from 'express';
import { rateLimit } from 'express-rate-limit';
import { z } from 'zod';
import { rateLimited } from '../errors.js';
import { authenticate } from '../middleware/authenticate.js';
import { validate } from '../middleware/validate.js';
import { findProfile } from '../repositories/userRepo.js';
import { verifyCredentials } from '../services/authService.js';
import { SESSION_COOKIE, createSessionToken, sessionCookieOptions } from '../services/session.js';
import { email } from '../validators.js';

const loginBody = z.object({
  email,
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
    const { body } = req.valid;
    const ctx = await verifyCredentials(body.email, body.password);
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
