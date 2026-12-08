import { once } from 'node:events';
import { createReadStream } from 'node:fs';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { ZipArchive } from 'archiver';
import * as documentRepo from '../repositories/documentRepo.js';
import * as versionRepo from '../repositories/versionRepo.js';
import { toVersion } from './documentService.js';
import { storagePath } from './storage.js';

/**
 * Exportul organizației (RF-10, UC-09): un ZIP trimis pe măsură ce se construiește, cu
 * - `metadata.json`: documentele care au o versiune `clean`, fiecare cu acea versiune
 * - `documents/<id>/<nume original>`: fișierul ultimei versiuni `clean` (INV-07)
 * Organizația vine doar din ctx, prin repository-urile filtrate (AC-09.1, AC-09.3).
 */

const BATCH_SIZE = 200;

function toEntry(document, version) {
  const { id, orgId, folderId, ownerId, title, description, tags, visibility, status } = document;
  const { reviewedBy, reviewedAt, rejectReason, createdAt, updatedAt } = document;
  return {
    id, orgId, folderId, ownerId, title, description, tags, visibility, status,
    reviewedBy, reviewedAt, rejectReason, createdAt, updatedAt,
    version: toVersion(version),
    file: `documents/${id}/${version.originalName}`,
  };
}

/** Documentele de exportat, citite în loturi, ca să nu stea toate în memorie. */
async function* exportedDocuments(ctx, batchSize) {
  let afterId = 0;
  for (;;) {
    const documents = await documentRepo.listAfter(ctx, afterId, batchSize);
    const versions = await versionRepo.findLatestClean(ctx, documents.map((d) => d.id));
    for (const document of documents) {
      const version = versions.get(document.id);
      if (version) yield { entry: toEntry(document, version), storageKey: version.storageKey };
    }
    if (documents.length < batchSize) return;
    afterId = documents.at(-1).id;
  }
}

/**
 * Textul lui `metadata.json`, bucată cu bucată. Notează în `files` ce fișiere a anunțat:
 * arhiva conține exact acele versiuni, chiar dacă între timp apare una mai nouă.
 */
async function* metadataJson(ctx, batchSize, files) {
  yield `{"exportedAt":${JSON.stringify(new Date())},"orgId":${ctx.orgId},"documents":[`;
  for await (const { entry, storageKey } of exportedDocuments(ctx, batchSize)) {
    yield `${files.length ? ',' : ''}\n${JSON.stringify(entry)}`;
    files.push({ name: entry.file, storageKey });
  }
  yield '\n]}\n';
}

/** Adaugă o intrare și așteaptă să fie scrisă: un singur fișier este deschis la un moment dat. */
async function addEntry(archive, source, name, signal) {
  source.once('error', (err) => archive.destroy(err));
  try {
    archive.append(source, { name });
    await once(archive, 'entry', { signal });
  } finally {
    source.destroy(); // și când clientul întrerupe descărcarea
  }
}

async function fill(archive, ctx, batchSize, signal) {
  const files = [];
  await addEntry(archive, Readable.from(metadataJson(ctx, batchSize, files)), 'metadata.json', signal);
  for (const { name, storageKey } of files) {
    await addEntry(archive, createReadStream(storagePath(storageKey)), name, signal);
  }
  await archive.finalize();
}

/**
 * Scrie arhiva în `output`. Rolul de admin este verificat de rută.
 * La o eroare (ex. fișier lipsă de pe disc) `output` este închis brusc: descărcarea eșuează
 * vizibil, în loc să dea o arhivă incompletă care pare bună.
 */
export async function writeExport(ctx, output, { batchSize = BATCH_SIZE } = {}) {
  const archive = new ZipArchive();
  const stop = new AbortController();
  const sent = pipeline(archive, output).catch((err) => {
    stop.abort();
    throw err;
  });
  await Promise.all([sent, fill(archive, ctx, batchSize, stop.signal)]);
}
