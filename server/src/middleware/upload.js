import multer from 'multer';
import { AppError, badRequest } from '../errors.js';
import { MAX_FILE_SIZE, discardFile, mimeTypeFor, newStorageKey, storagePath } from '../services/storage.js';

/**
 * Primește un singur fișier, în câmpul `file` al unei cereri multipart/form-data.
 * Se pune după `authenticate`: directorul este cel al organizației din sesiune.
 *
 * După succes, `req.upload = { storageKey, path, originalName, mimeType, size }` (sau `undefined`
 * dacă cererea nu are fișier). Câmpurile text ajung în `req.body`, ca șiruri de caractere.
 * Dacă cererea eșuează mai târziu, `discardUpload` șterge fișierul, ca să nu rămână pe disc.
 */

const storage = multer.diskStorage({
  async destination(req, file, cb) {
    try {
      const storageKey = await newStorageKey(req.ctx.orgId);
      req.upload = { storageKey, path: storagePath(storageKey) };
      cb(null, storagePath(String(req.ctx.orgId)));
    } catch (err) {
      cb(err);
    }
  },
  filename(req, file, cb) {
    cb(null, req.upload.storageKey.split('/')[1]);
  },
});

const parser = multer({
  storage,
  defParamCharset: 'utf8', // nume de fișiere cu diacritice
  limits: { fileSize: MAX_FILE_SIZE, files: 1, fields: 20, fieldSize: 16 * 1024 },
  fileFilter(req, file, cb) {
    if (mimeTypeFor(file.originalname)) return cb(null, true);
    cb(
      badRequest('Tipul fișierului nu este permis.', [
        { field: 'file', message: 'Tipuri permise: pdf, txt, png, jpg, docx.' },
      ]),
    );
  },
}).single('file');

function toAppError(err) {
  if (err instanceof AppError) return err;
  if (err instanceof multer.MulterError) {
    if (err.code === 'LIMIT_FILE_SIZE') {
      return new AppError(413, 'PAYLOAD_TOO_LARGE', 'Fișierul depășește 10 MB.');
    }
    return badRequest('Încărcarea nu este validă.', [{ field: err.field ?? 'file', message: err.message }]);
  }
  return err;
}

export function uploadFile(req, res, next) {
  parser(req, res, (err) => {
    if (err) {
      // multer șterge singur fișierul parțial; ștergem și noi, dacă a apucat să-l scrie complet
      discardFile(req.upload?.path).finally(() => next(toAppError(err)));
      return;
    }
    if (req.file) {
      Object.assign(req.upload, {
        originalName: req.file.originalname,
        mimeType: mimeTypeFor(req.file.originalname),
        size: req.file.size,
      });
    } else {
      req.upload = undefined;
    }
    next();
  });
}

/** Pentru rutele unde fișierul este obligatoriu. Se pune după `uploadFile`. */
export function requireUpload(req, res, next) {
  if (!req.upload) {
    throw badRequest('Datele trimise nu sunt valide.', [{ field: 'file', message: 'Fișierul este obligatoriu.' }]);
  }
  next();
}

/**
 * Handler de eroare pentru routerele cu upload: orice eroare după încărcare (validare,
 * folder inexistent, DB) șterge fișierul, apoi merge mai departe la errorHandler.
 */
// Express recunoaște handlerele de eroare după cele 4 argumente.
// eslint-disable-next-line no-unused-vars
export async function discardUpload(err, req, res, next) {
  await discardFile(req.upload?.path);
  throw err;
}
