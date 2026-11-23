/**
 * Seed demo reproductibil (docs/capacity.md §1, RNF-05).
 * ATENȚIE: șterge baza de date (DB_FILE) și directorul de fișiere (UPLOAD_DIR).
 *
 * Generează 3 organizații fictive, 12 utilizatori pe organizație (2 admin + 10 membri),
 * 20 de foldere pe organizație, 1.200 de documente împărțite 50/30/20%, 1–3 versiuni
 * pe document (fișiere .txt sintetice pe disc) și partajări în aceeași organizație.
 * Datele sunt exclusiv sintetice (faker cu seed fix), fără fișiere personale.
 */
import { createHash } from 'node:crypto';
import { mkdir, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import bcrypt from 'bcryptjs';
import { fakerRO as faker } from '@faker-js/faker';
import { config } from '../src/config/env.js';
import { sequelize } from '../src/config/db.js';
import { migrate } from '../src/db/migrate.js';

const SEED = 42;
const REF_DATE = new Date('2026-11-01T12:00:00Z'); // dată fixă: rezultate identice la fiecare rulare
const TOTAL_DOCUMENTS = 1200;
const BATCH = 200;

const ORGS = [
  { name: 'Organizația Demo Alfa', slug: 'alfa', share: 0.5 },
  { name: 'Organizația Demo Beta', slug: 'beta', share: 0.3 },
  { name: 'Organizația Demo Gama', slug: 'gama', share: 0.2 },
];
const ADMINS_PER_ORG = 2;
const MEMBERS_PER_ORG = 10;
const ROOT_FOLDERS = ['Contracte', 'Rapoarte', 'Resurse umane', 'Proiecte', 'Arhivă'];
const SUB_FOLDERS = ['2024', '2025', '2026'];
const DOC_KINDS = ['Raport', 'Contract', 'Proces-verbal', 'Ofertă', 'Notă internă', 'Specificație', 'Plan', 'Procedură'];
const TAGS = ['financiar', 'juridic', 'intern', 'client', 'urgent', 'hr', 'tehnic', 'confidențial', 'draft-final', 'audit'];

const STATUS_WEIGHTS = [
  { value: 'draft', weight: 40 },
  { value: 'in_review', weight: 15 },
  { value: 'approved', weight: 30 },
  { value: 'rejected', weight: 5 },
  { value: 'archived', weight: 10 },
];
// Doar documentele draft/rejected pot avea ultima versiune nescanată (INV-07 + regula submit).
const EDITABLE_SCAN_WEIGHTS = [
  { value: 'clean', weight: 72 },
  { value: 'pending', weight: 12 },
  { value: 'failed', weight: 9 },
  { value: 'infected', weight: 7 },
];

function slugify(text) {
  return text
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 80);
}

function syntheticContent(title, versionNumber) {
  const targetSize = faker.number.int({ min: 1_000, max: 50_000 });
  let text = `DOCUMENT DEMONSTRATIV SINTETIC — nu conține date reale.\n${title} — versiunea ${versionNumber}\n\n`;
  while (Buffer.byteLength(text) < targetSize) {
    text += `${faker.lorem.paragraph()}\n\n`;
  }
  return text;
}

async function insertInBatches(table, rows) {
  for (let i = 0; i < rows.length; i += BATCH) {
    await sequelize.getQueryInterface().bulkInsert(table, rows.slice(i, i + BATCH));
  }
}

async function resetStorage() {
  if (config.dbFile === ':memory:') throw new Error('Seed-ul necesită un DB_FILE pe disc.');
  for (const suffix of ['', '-wal', '-shm']) {
    await rm(`${config.dbFile}${suffix}`, { force: true });
  }
  await rm(config.uploadDir, { recursive: true, force: true });
}

async function main() {
  const started = Date.now();
  await resetStorage();
  await migrate();
  faker.seed(SEED);

  const organizations = [];
  const users = [];
  const folders = [];
  const documents = [];
  const versions = [];
  const shares = [];
  const files = [];

  let userId = 0;
  let folderId = 0;
  let documentId = 0;
  let versionId = 0;
  let shareId = 0;

  for (const [index, org] of ORGS.entries()) {
    const orgId = index + 1;
    organizations.push({ id: orgId, name: org.name, slug: org.slug, createdAt: REF_DATE, updatedAt: REF_DATE });

    // Utilizatori
    const orgUsers = [];
    for (let i = 1; i <= ADMINS_PER_ORG + MEMBERS_PER_ORG; i++) {
      const isAdmin = i <= ADMINS_PER_ORG;
      const local = isAdmin ? `admin${i}` : `member${i - ADMINS_PER_ORG}`;
      const user = {
        id: ++userId,
        orgId,
        email: `${local}@${org.slug}.test`,
        name: faker.person.fullName(),
        role: isAdmin ? 'admin' : 'member',
        active: 1,
        createdAt: REF_DATE,
        updatedAt: REF_DATE,
      };
      orgUsers.push(user);
      users.push(user);
    }
    const admins = orgUsers.filter((u) => u.role === 'admin');

    // Foldere: 5 rădăcini × 3 subfoldere = 20 / organizație
    const orgFolders = [];
    for (const rootName of ROOT_FOLDERS) {
      const root = {
        id: ++folderId, orgId, parentId: null, name: rootName,
        createdBy: admins[0].id, createdAt: REF_DATE, updatedAt: REF_DATE,
      };
      orgFolders.push(root);
      for (const subName of SUB_FOLDERS) {
        orgFolders.push({
          id: ++folderId, orgId, parentId: root.id, name: subName,
          createdBy: admins[0].id, createdAt: REF_DATE, updatedAt: REF_DATE,
        });
      }
    }
    folders.push(...orgFolders);

    // Documente, versiuni, partajări
    const documentCount = Math.round(TOTAL_DOCUMENTS * org.share);
    for (let d = 0; d < documentCount; d++) {
      const id = ++documentId;
      const owner = faker.helpers.arrayElement(orgUsers);
      const status = faker.helpers.weightedArrayElement(STATUS_WEIGHTS);
      const createdAt = faker.date.past({ years: 1, refDate: REF_DATE });
      const updatedAt = faker.date.between({ from: createdAt, to: REF_DATE });
      const title = `${faker.helpers.arrayElement(DOC_KINDS)} ${faker.commerce.productName()} #${id}`;
      const reviewed = ['approved', 'rejected', 'archived'].includes(status);
      const versionCount = faker.number.int({ min: 1, max: 3 });

      documents.push({
        id,
        orgId,
        folderId: faker.helpers.arrayElement(orgFolders).id,
        ownerId: owner.id,
        title,
        description: faker.lorem.sentence(),
        tags: JSON.stringify(faker.helpers.arrayElements(TAGS, { min: 0, max: 3 })),
        visibility: faker.datatype.boolean({ probability: 0.3 }) ? 'org' : 'private',
        status,
        currentVersion: versionCount,
        reviewedBy: reviewed ? faker.helpers.arrayElement(admins).id : null,
        reviewedAt: reviewed ? updatedAt : null,
        rejectReason: status === 'rejected' ? 'Documentul necesită completări (motiv demonstrativ).' : null,
        createdAt,
        updatedAt,
      });

      for (let n = 1; n <= versionCount; n++) {
        const isLatest = n === versionCount;
        const scanStatus =
          isLatest && ['draft', 'rejected'].includes(status)
            ? faker.helpers.weightedArrayElement(EDITABLE_SCAN_WEIGHTS)
            : 'clean';
        const content = syntheticContent(title, n);
        const storageKey = `${orgId}/${faker.string.uuid()}`;
        files.push({ storageKey, content });
        versions.push({
          id: ++versionId,
          orgId,
          documentId: id,
          versionNumber: n,
          originalName: `${slugify(title)}_v${n}.txt`,
          storageKey,
          mimeType: 'text/plain',
          size: Buffer.byteLength(content),
          sha256: createHash('sha256').update(content).digest('hex'),
          scanStatus,
          scanAttempts: scanStatus === 'pending' ? 0 : scanStatus === 'failed' ? 3 : 1,
          uploadedBy: owner.id,
          createdAt,
          updatedAt,
        });
      }

      if (faker.datatype.boolean({ probability: 0.5 })) {
        const candidates = orgUsers.filter((u) => u.id !== owner.id);
        shares.push({
          id: ++shareId,
          orgId,
          documentId: id,
          userId: faker.helpers.arrayElement(candidates).id,
          permission: faker.datatype.boolean({ probability: 0.7 }) ? 'read' : 'edit',
          grantedBy: owner.id,
          createdAt: updatedAt,
          updatedAt,
        });
      }
    }
  }

  // Parolele: hash bcrypt (cost 10), niciodată în clar (INV-09).
  const hashes = await Promise.all(users.map(() => bcrypt.hash(config.seedPassword, 10)));
  users.forEach((user, i) => { user.passwordHash = hashes[i]; });

  // Fișierele pe disc: UPLOAD_DIR/<orgId>/<uuid>
  for (const org of organizations) {
    await mkdir(path.join(config.uploadDir, String(org.id)), { recursive: true });
  }
  for (const file of files) {
    await writeFile(path.join(config.uploadDir, file.storageKey), file.content);
  }

  await sequelize.transaction(async () => {
    await insertInBatches('organizations', organizations);
    await insertInBatches('users', users);
    await insertInBatches('folders', folders); // rădăcinile preced subfolderele (FK pe parentId)
    await insertInBatches('documents', documents);
    await insertInBatches('versions', versions);
    await insertInBatches('shares', shares);
  });

  console.table(
    ORGS.map((org, i) => ({
      organizatie: org.slug,
      utilizatori: users.filter((u) => u.orgId === i + 1).length,
      foldere: folders.filter((f) => f.orgId === i + 1).length,
      documente: documents.filter((x) => x.orgId === i + 1).length,
      versiuni: versions.filter((v) => v.orgId === i + 1).length,
      partajari: shares.filter((s) => s.orgId === i + 1).length,
    })),
  );
  console.log(`Seed finalizat în ${((Date.now() - started) / 1000).toFixed(1)} s.`);
  console.log('Conturi: admin1@alfa.test, member1@alfa.test, admin1@beta.test, ... (parola = SEED_PASSWORD din .env)');
}

try {
  await main();
} finally {
  await sequelize.close();
}
