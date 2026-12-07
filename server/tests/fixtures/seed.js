/**
 * Date de test mici și deterministe: 3 organizații cu aceeași structură (docs/testing.md §3).
 *
 *   import { ORG_PAIRS, orgA, seedTestData } from '../fixtures/seed.js';
 *   beforeEach(seedTestData);              // șterge tot și reface datele
 *   orgA.documents.draft.id                // ID-uri cunoscute, utilizabile și în describe.each
 *
 * În fiecare organizație (member1 e proprietar, cu excepția documentului archived):
 *
 *   document   vizibilitate  proprietar  folder  versiuni               văzut de
 *   draft      private       member1     root    v1 clean, v2 clean     member1, admin
 *   inReview   private       member1     root    v1 clean               member1, admin, member2 (share read)
 *   approved   org           member1     sub     v1 clean               toți
 *   rejected   private       member1     sub     v1 clean, v2 infected  member1, admin
 *   archived   private       member2     sub     v1 clean               member2, admin
 *
 * Alte situații (versiune pending, share edit, cont dezactivat) se creează în testul care are nevoie de ele.
 */
import { createHash } from 'node:crypto';
import { mkdir, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import bcrypt from 'bcryptjs';
import { config } from '../../src/config/env.js';
import { Document, Folder, Organization, Share, User, Version } from '../../src/models/index.js';

export const TEST_PASSWORD = 'Parola-Test-1!';
const passwordHash = bcrypt.hashSync(TEST_PASSWORD, 4); // cost minim: testele rămân rapide

/** Date fixe, câte o zi distanță între documente, ca ordonarea să aibă un singur rezultat corect. */
const day = (n) => new Date(Date.UTC(2026, 0, n, 12));

function buildOrg(orgId, slug) {
  // ID-uri disjuncte între organizații și între tabele (ex. orgB: user 2001, folder 2011,
  // document 2101). Un ID folosit din greșeală în alt tabel nu găsește nimic.
  const base = orgId * 1000;
  const stamps = { createdAt: day(1), updatedAt: day(1) };

  const user = (n, local, role) => ({
    id: base + n, orgId, email: `${local}@${slug.toLowerCase()}.test`, name: `${local} ${slug}`, role, active: true, ...stamps,
  });
  const admin = user(1, 'admin', 'admin');
  const member1 = user(2, 'member1', 'member');
  const member2 = user(3, 'member2', 'member');

  const root = { id: base + 11, orgId, parentId: null, name: `Contracte ${slug}`, createdBy: admin.id, ...stamps };
  const sub = { id: base + 12, orgId, parentId: root.id, name: `Arhivă ${slug}`, createdBy: member1.id, ...stamps };

  let versionId = base + 200;
  const document = (n, status, title, { folder = root, owner = member1, visibility = 'private', scans = ['clean'], ...rest }) => {
    const id = base + 100 + n;
    const dates = { createdAt: day(n), updatedAt: day(10 + n) };
    const versions = scans.map((scanStatus, i) => {
      const versionNumber = i + 1;
      const content = `${title}, versiunea ${versionNumber}\n`; // conține slug-ul, deci diferă între organizații
      versionId += 1;
      return {
        id: versionId, orgId, documentId: id, versionNumber, content,
        originalName: `${status}-v${versionNumber}.txt`,
        storageKey: `${orgId}/test-${versionId}`,
        mimeType: 'text/plain',
        size: Buffer.byteLength(content),
        sha256: createHash('sha256').update(content).digest('hex'),
        scanStatus, scanAttempts: 1, uploadedBy: owner.id, ...dates,
      };
    });
    return {
      id, orgId, folderId: folder.id, ownerId: owner.id, title, description: `Descriere ${slug}`,
      tags: [status, slug], visibility, status, currentVersion: versions.length, versions, ...dates, ...rest,
    };
  };
  const reviewed = { reviewedBy: admin.id, reviewedAt: day(20) };

  const documents = {
    draft: document(1, 'draft', `Ciornă ${slug}`, { scans: ['clean', 'clean'] }),
    inReview: document(2, 'in_review', `Ofertă ${slug}`, {}),
    approved: document(3, 'approved', `Regulament ${slug}`, { folder: sub, visibility: 'org', ...reviewed }),
    rejected: document(4, 'rejected', `Raport ${slug}`, {
      folder: sub, scans: ['clean', 'infected'], rejectReason: 'Date incomplete.', ...reviewed,
    }),
    archived: document(5, 'archived', `Contract ${slug}`, { folder: sub, owner: member2, ...reviewed }),
  };

  const share = {
    id: base + 301, orgId, documentId: documents.inReview.id, userId: member2.id,
    permission: 'read', grantedBy: member1.id, ...stamps,
  };

  return { id: orgId, slug, name: `Organizația ${slug}`, admin, member1, member2, folders: { root, sub }, documents, share };
}

export const orgA = buildOrg(1, 'orgA');
export const orgB = buildOrg(2, 'orgB');
export const orgC = buildOrg(3, 'orgC');
export const ORGS = [orgA, orgB, orgC];

/** Cele 6 perechi ordonate pentru matricea TEN: `describe.each(ORG_PAIRS)('$name', ({ attacker, target }) => ...)`. */
export const ORG_PAIRS = ORGS.flatMap((attacker) =>
  ORGS.filter((target) => target !== attacker).map((target) => ({
    name: `${attacker.slug} → ${target.slug}`, attacker, target,
  })),
);

/** Golește baza de date și UPLOAD_DIR de test, apoi inserează datele de mai sus. */
export async function seedTestData() {
  // Protecție: fără ea, o configurare greșită ar șterge datele demo.
  if (!config.isTest || config.dbFile !== ':memory:' || !path.basename(config.uploadDir).startsWith('mtdocs-test-')) {
    throw new Error('seedTestData rulează doar în teste (npm test).');
  }

  // Copiii înaintea părinților, din cauza cheilor străine.
  for (const model of [Share, Version, Document, Folder, User, Organization]) {
    await model.destroy({ where: {} });
  }
  await rm(config.uploadDir, { recursive: true, force: true });

  const documents = ORGS.flatMap((org) => Object.values(org.documents));
  const versions = documents.flatMap((doc) => doc.versions);

  await Organization.bulkCreate(ORGS.map(({ id, name, slug }) => ({ id, name, slug })));
  await User.bulkCreate(ORGS.flatMap((o) => [o.admin, o.member1, o.member2]).map((u) => ({ ...u, passwordHash })));
  await Folder.bulkCreate(ORGS.flatMap((o) => [o.folders.root, o.folders.sub]));
  await Document.bulkCreate(documents);
  await Version.bulkCreate(versions);
  await Share.bulkCreate(ORGS.map((o) => o.share));

  for (const org of ORGS) {
    await mkdir(path.join(config.uploadDir, String(org.id)), { recursive: true });
  }
  await Promise.all(versions.map((v) => writeFile(path.join(config.uploadDir, v.storageKey), v.content)));
}
