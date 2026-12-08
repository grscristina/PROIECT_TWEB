import { AppError, notFound } from '../errors.js';

/** 404 în format JSON pentru orice rută necunoscută. */
export function routeNotFound(req, res, next) {
  next(notFound('Ruta nu există.'));
}

function body(code, message, details = []) {
  return { error: { code, message, details } };
}

/**
 * Handler central de erori. Erorile cunoscute primesc codul lor. Orice altă
 * eroare devine 500 INTERNAL, fără stack trace, căi sau SQL în răspuns.
 * @param {(err: Error) => void} [log] funcție de logare (implicit console.error)
 */
export function createErrorHandler(log = (err) => console.error(err)) {
  // Express recunoaște handlerele de eroare după cele 4 argumente.
  // eslint-disable-next-line no-unused-vars
  return function errorHandler(err, req, res, next) {
    // Răspunsul a început deja (ex. exportul ZIP): nu mai poate deveni JSON, deci se întrerupe.
    if (res.headersSent) {
      log(err);
      return res.destroy();
    }
    if (err instanceof AppError) {
      return res.status(err.status).json(body(err.code, err.message, err.details));
    }
    // Erori produse de express.json() (body-parser).
    if (err?.type === 'entity.parse.failed') {
      return res.status(400).json(body('VALIDATION_ERROR', 'Corpul cererii nu este JSON valid.'));
    }
    if (err?.type === 'entity.too.large') {
      return res.status(413).json(body('PAYLOAD_TOO_LARGE', 'Corpul cererii este prea mare.'));
    }
    // După mesajul SQLite, nu după clasă: Sequelize raportează și CHECK ca UniqueConstraintError.
    if (err?.parent?.message?.includes('UNIQUE constraint failed')) {
      return res.status(409).json(body('CONFLICT', 'Există deja o înregistrare cu aceste date.'));
    }
    log(err);
    return res.status(500).json(body('INTERNAL', 'A apărut o eroare internă.'));
  };
}
