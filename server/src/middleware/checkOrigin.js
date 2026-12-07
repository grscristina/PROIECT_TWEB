import { config } from '../config/env.js';
import { forbidden } from '../errors.js';

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

/**
 * Protecție CSRF (docs/architecture.md §9): cererile care modifică date trebuie să
 * aibă `Origin` egal cu originea SPA (dezvoltare) sau a serverului însuși (SPA servit
 * de Express în producție, Swagger UI). Browserele trimit mereu `Origin` la POST.
 */
export function checkOrigin(req, res, next) {
  if (SAFE_METHODS.has(req.method)) return next();
  const origin = req.get('origin');
  const ownOrigin = `${req.protocol}://${req.get('host')}`;
  if (origin !== config.clientOrigin && origin !== ownOrigin) {
    throw forbidden('Originea cererii nu este permisă.');
  }
  next();
}
