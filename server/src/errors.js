/**
 * Erori de aplicație cu cod HTTP și cod stabil pentru client.
 * Format răspuns (docs/architecture.md §6):
 *   { "error": { "code": "...", "message": "...", "details": [] } }
 */
export class AppError extends Error {
  constructor(status, code, message, details = []) {
    super(message);
    this.name = 'AppError';
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export const badRequest = (message, details = []) => new AppError(400, 'VALIDATION_ERROR', message, details);
export const unauthenticated = (message = 'Autentificare necesară.') => new AppError(401, 'UNAUTHENTICATED', message);
export const forbidden = (message = 'Nu aveți dreptul să efectuați această operație.') =>
  new AppError(403, 'FORBIDDEN', message);
// 404 se folosește și pentru resursele altor organizații, cu același mesaj (TEN, vector V8).
export const notFound = (message = 'Resursa nu există.') => new AppError(404, 'NOT_FOUND', message);
export const conflict = (code, message) => new AppError(409, code, message);
export const rateLimited = (message) => new AppError(429, 'RATE_LIMITED', message);
