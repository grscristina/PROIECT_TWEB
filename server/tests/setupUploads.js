// Rulează înaintea lui setup.js, deci înainte ca src/config/env.js să citească UPLOAD_DIR.
// Fiecare fișier de test primește propriul director temporar, niciodată server/uploads.
import { mkdtempSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll } from 'vitest';

const uploadDir = mkdtempSync(path.join(os.tmpdir(), 'mtdocs-test-'));
process.env.UPLOAD_DIR = uploadDir;

afterAll(() => {
  rmSync(uploadDir, { recursive: true, force: true });
});
