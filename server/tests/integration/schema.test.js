// Invariante impuse de baza de date (docs/requirements.md §9):
// INV-02, INV-03 (T-DB-01, T-DB-02 din docs/testing.md §6), INV-05, INV-09 și constrângerile CHECK.
import { QueryTypes } from 'sequelize';
import { beforeAll, describe, expect, it } from 'vitest';
import { Document, Folder, Organization, Share, User, Version, sequelize } from '../../src/models/index.js';

let seq = 0;
const unique = () => ++seq;

async function createOrg(slug) {
  const org = await Organization.create({ name: `Org ${slug}`, slug });
  const admin = await User.create({
    orgId: org.id, email: `admin-${slug}-${unique()}@test.test`, name: 'Admin', passwordHash: 'x', role: 'admin',
  });
  const member = await User.create({
    orgId: org.id, email: `member-${slug}-${unique()}@test.test`, name: 'Membru', passwordHash: 'x', role: 'member',
  });
  const folder = await Folder.create({ orgId: org.id, name: `Rădăcină ${unique()}`, createdBy: admin.id });
  const document = await Document.create({
    orgId: org.id, folderId: folder.id, ownerId: member.id, title: `Document ${slug}`,
  });
  return { org, admin, member, folder, document };
}

function versionData(orgId, documentId, uploadedBy, versionNumber = 1) {
  return {
    orgId, documentId, uploadedBy, versionNumber,
    originalName: 'fisier.txt', storageKey: `${orgId}/${unique()}`, mimeType: 'text/plain',
    size: 10, sha256: 'a'.repeat(64),
  };
}

// Se verifică mesajul original SQLite (err.parent), nu doar clasa Sequelize:
// pe SQLite, Sequelize raportează și încălcările CHECK ca UniqueConstraintError.
const sqliteError = (pattern) =>
  expect.objectContaining({ parent: expect.objectContaining({ message: expect.stringMatching(pattern) }) });
const FK = sqliteError(/FOREIGN KEY constraint failed/);
const UNIQUE = sqliteError(/UNIQUE constraint failed/);
const CHECK = sqliteError(/CHECK constraint failed/);

let A;
let B;

beforeAll(async () => {
  A = await createOrg('a');
  B = await createOrg('b');
});

describe('configurarea SQLite', () => {
  it('cheile străine sunt active (PRAGMA foreign_keys = 1)', async () => {
    const rows = await sequelize.query('PRAGMA foreign_keys', { type: QueryTypes.SELECT });
    expect(rows[0].foreign_keys).toBe(1);
  });
});

describe('T-DB-01 / INV-02: legăturile între organizații sunt refuzate de baza de date', () => {
  it('control pozitiv: legăturile în aceeași organizație sunt acceptate', async () => {
    await expect(
      Document.create({ orgId: A.org.id, folderId: A.folder.id, ownerId: A.admin.id, title: 'OK' }),
    ).resolves.toBeDefined();
  });

  it('document din A într-un folder din B', async () => {
    await expect(
      Document.create({ orgId: A.org.id, folderId: B.folder.id, ownerId: A.member.id, title: 'X' }),
    ).rejects.toMatchObject(FK);
  });

  it('document din A cu proprietar din B', async () => {
    await expect(
      Document.create({ orgId: A.org.id, folderId: A.folder.id, ownerId: B.member.id, title: 'X' }),
    ).rejects.toMatchObject(FK);
  });

  it('document din A cu reviewer din B', async () => {
    await expect(
      A.document.update({ reviewedBy: B.admin.id, reviewedAt: new Date() }),
    ).rejects.toMatchObject(FK);
  });

  it('subfolder din A cu părinte din B', async () => {
    await expect(
      Folder.create({ orgId: A.org.id, parentId: B.folder.id, name: 'Sub', createdBy: A.admin.id }),
    ).rejects.toMatchObject(FK);
  });

  it('folder din A creat de un utilizator din B', async () => {
    await expect(Folder.create({ orgId: A.org.id, name: 'Y', createdBy: B.admin.id })).rejects.toMatchObject(FK);
  });

  it('versiune cu orgId A pentru un document din B', async () => {
    await expect(Version.create(versionData(A.org.id, B.document.id, A.member.id))).rejects.toMatchObject(FK);
  });

  it('mutarea unui document din A într-un folder din B', async () => {
    await expect(A.document.update({ folderId: B.folder.id })).rejects.toMatchObject(FK);
  });
});

describe('T-DB-02 / INV-03: partajarea leagă doar entități din aceeași organizație', () => {
  it('control pozitiv: partajare în A', async () => {
    await expect(
      Share.create({ orgId: A.org.id, documentId: A.document.id, userId: A.admin.id, permission: 'read', grantedBy: A.member.id }),
    ).resolves.toBeDefined();
  });

  it('document din A partajat cu utilizator din B', async () => {
    await expect(
      Share.create({ orgId: A.org.id, documentId: A.document.id, userId: B.member.id, permission: 'read', grantedBy: A.member.id }),
    ).rejects.toMatchObject(FK);
  });

  it('partajare cu orgId B pentru un document din A', async () => {
    await expect(
      Share.create({ orgId: B.org.id, documentId: A.document.id, userId: B.member.id, permission: 'read', grantedBy: B.admin.id }),
    ).rejects.toMatchObject(FK);
  });

  it('aceeași partajare de două ori → UNIQUE', async () => {
    const data = { orgId: B.org.id, documentId: B.document.id, userId: B.admin.id, permission: 'edit', grantedBy: B.member.id };
    await Share.create(data);
    await expect(Share.create(data)).rejects.toMatchObject(UNIQUE);
  });
});

describe('INV-05: versiuni unice per document', () => {
  it('același număr de versiune de două ori → UNIQUE', async () => {
    await Version.create(versionData(A.org.id, A.document.id, A.member.id, 1));
    await expect(Version.create(versionData(A.org.id, A.document.id, A.member.id, 1))).rejects.toMatchObject(UNIQUE);
    await expect(Version.create(versionData(A.org.id, A.document.id, A.member.id, 2))).resolves.toBeDefined();
  });
});

describe('unicitatea folderelor (AC-10.2)', () => {
  it('două foldere rădăcină cu același nume în aceeași organizație → UNIQUE', async () => {
    await Folder.create({ orgId: A.org.id, name: 'Contracte', createdBy: A.admin.id });
    await expect(Folder.create({ orgId: A.org.id, name: 'Contracte', createdBy: A.admin.id })).rejects.toMatchObject(UNIQUE);
  });

  it('același nume este permis în altă organizație', async () => {
    await expect(Folder.create({ orgId: B.org.id, name: 'Contracte', createdBy: B.admin.id })).resolves.toBeDefined();
  });
});

describe('constrângeri CHECK (validare la nivel de DB)', () => {
  const rawUpdate = (sql) => sequelize.query(sql, { replacements: [A.document.id] });

  it.each([
    ["status = 'publicat'"],
    ["visibility = 'public'"],
    ["tags = 'nu-e-json'"],
    ["tags = '{\"a\":1}'"],
    ["title = ''"],
    ["status = 'rejected', rejectReason = NULL"],
  ])('documents: UPDATE %s este refuzat', async (setClause) => {
    await expect(rawUpdate(`UPDATE documents SET ${setClause} WHERE id = ?`)).rejects.toEqual(CHECK);
  });

  it('users: rol necunoscut este refuzat', async () => {
    await expect(
      sequelize.query("UPDATE users SET role = 'superadmin' WHERE id = ?", { replacements: [A.member.id] }),
    ).rejects.toEqual(CHECK);
  });

  it('versions: fișier peste 10 MB este refuzat', async () => {
    await expect(
      Version.create({ ...versionData(A.org.id, A.document.id, A.member.id, 99), size: 10 * 1024 * 1024 + 1 }),
    ).rejects.toEqual(CHECK);
  });
});

describe('INV-09 și date interne care nu se expun', () => {
  it('passwordHash nu este încărcat implicit și nu apare în JSON', async () => {
    const user = await User.findByPk(A.member.id);
    expect(user.get('passwordHash')).toBeUndefined();
    const withPassword = await User.scope('withPassword').findByPk(A.member.id);
    expect(withPassword.get('passwordHash')).toBe('x');
    expect(withPassword.toJSON()).not.toHaveProperty('passwordHash');
  });

  it('storageKey al versiunii nu este încărcat implicit', async () => {
    const created = await Version.create(versionData(B.org.id, B.document.id, B.member.id, 1));
    expect((await Version.findByPk(created.id)).get('storageKey')).toBeUndefined();
    expect((await Version.scope('withStorage').findByPk(created.id)).get('storageKey')).toMatch(/^\d+\/\d+$/);
  });

  it('etichetele se salvează ca JSON și se citesc ca listă', async () => {
    await A.document.update({ tags: ['financiar', 'audit'] });
    expect((await Document.findByPk(A.document.id)).tags).toEqual(['financiar', 'audit']);
  });
});
