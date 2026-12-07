import { forbidden } from '../errors.js';

/** Permite doar rolul dat. Se pune după `authenticate`: router.post('/', authenticate, requireRole('admin'), ...). */
export function requireRole(role) {
  return function checkRole(req, res, next) {
    if (req.ctx.role !== role) throw forbidden();
    next();
  };
}
