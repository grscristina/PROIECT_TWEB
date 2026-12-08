import { createHash, randomUUID } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { mkdir, rm } from 'node:fs/promises';
import path from 'node:path';
import { pipeline } from 'node:stream/promises';
import { config } from '../config/env.js';

/**
 * Fișierele încărcate (RNF-03, docs/architecture.md §9).
 * - se salvează sub `UPLOAD_DIR/<orgId>/<uuid>`: numele de pe disc nu vine niciodată de la client
 * - `storageKey` (`<orgId>/<uuid>`) rămâne doar în DB și nu se trimite clientului
 * - numele original se păstrează doar ca metadată, curățat de căi și caractere de control
 */

export const MAX_FILE_SIZE = 10 * 1024 * 1024; // 10 MB

/** Tipurile permise, după extensie. Tipul MIME salvat vine din acest tabel, nu din cerere. */
export const ALLOWED_TYPES = Object.freeze({
  '.pdf': 'application/pdf',
  '.txt': 'text/plain',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
});

/** Tipul MIME pentru numele dat, sau `null` dacă extensia nu este permisă. */
export function mimeTypeFor(fileName) {
  return ALLOWED_TYPES[path.extname(fileName).toLowerCase()] ?? null;
}

/** Numele original fără directoare și caractere de control (S-03), maximum 255 de caractere. */
export function sanitizeFileName(fileName) {
  const base = String(fileName).split(/[\\/]/).pop();
  // eslint-disable-next-line no-control-regex
  const clean = base.replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(-255);
  return clean.replace(/^\.+/, '') || 'fisier';
}

/** Alege locul unui fișier nou al organizației și creează directorul ei. */
export async function newStorageKey(orgId) {
  await mkdir(path.join(config.uploadDir, String(orgId)), { recursive: true });
  return `${orgId}/${randomUUID()}`;
}

export function storagePath(storageKey) {
  return path.join(config.uploadDir, storageKey);
}

export async function sha256Of(filePath) {
  const hash = createHash('sha256');
  await pipeline(createReadStream(filePath), hash);
  return hash.digest('hex');
}

/** Câmpurile unei versiuni noi, din fișierul primit de middleware/upload.js (`req.upload`). */
export async function describeFile({ storageKey, path: filePath, originalName, mimeType, size }) {
  return { originalName: sanitizeFileName(originalName), storageKey, mimeType, size, sha256: await sha256Of(filePath) };
}

/** Șterge un fișier încărcat care nu a mai ajuns în DB. Nu aruncă: curățenia nu ascunde eroarea inițială. */
export async function discardFile(filePath) {
  if (!filePath) return;
  try {
    await rm(filePath, { force: true });
  } catch {
    // fișierul rămas pe disc nu este referit din DB, deci nu poate fi descărcat
  }
}
