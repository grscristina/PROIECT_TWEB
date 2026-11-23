import { DataTypes } from 'sequelize';
import { sequelize } from '../config/db.js';

/**
 * Modelele Sequelize se mapează peste tabelele create de migrarea SQL
 * (src/db/migrations). NU se folosește sequelize.sync(): cheile străine compuse
 * (orgId, x) nu pot fi declarate prin asocieri Sequelize. De aceea asocierile
 * au `constraints: false`: constrângerile reale există deja în baza de date.
 *
 * REGULĂ TEN: rutele nu importă acest fișier direct. Accesul la date trece prin
 * src/repositories/*, care adaugă mereu `orgId` din contextul cererii.
 */

export const ROLES = Object.freeze(['admin', 'member']);
export const VISIBILITIES = Object.freeze(['private', 'org']);
export const DOCUMENT_STATUSES = Object.freeze(['draft', 'in_review', 'approved', 'rejected', 'archived']);
export const SCAN_STATUSES = Object.freeze(['pending', 'clean', 'infected', 'failed']);
export const SHARE_PERMISSIONS = Object.freeze(['read', 'edit']);

const id = { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true };
const orgId = { type: DataTypes.INTEGER, allowNull: false };

export const Organization = sequelize.define(
  'Organization',
  {
    id,
    name: { type: DataTypes.STRING(100), allowNull: false },
    slug: { type: DataTypes.STRING(50), allowNull: false },
  },
  { tableName: 'organizations' },
);

export const User = sequelize.define(
  'User',
  {
    id,
    orgId,
    email: { type: DataTypes.STRING(254), allowNull: false },
    name: { type: DataTypes.STRING(100), allowNull: false },
    passwordHash: { type: DataTypes.STRING, allowNull: false },
    role: { type: DataTypes.STRING, allowNull: false },
    active: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true },
  },
  {
    tableName: 'users',
    // INV-09: hash-ul parolei nu este încărcat implicit și nu apare în JSON.
    defaultScope: { attributes: { exclude: ['passwordHash'] } },
    scopes: { withPassword: { attributes: { include: ['passwordHash'] } } },
  },
);

User.prototype.toJSON = function toJSON() {
  const values = { ...this.get() };
  delete values.passwordHash;
  return values;
};

export const Folder = sequelize.define(
  'Folder',
  {
    id,
    orgId,
    parentId: { type: DataTypes.INTEGER, allowNull: true },
    name: { type: DataTypes.STRING(100), allowNull: false },
    createdBy: { type: DataTypes.INTEGER, allowNull: false },
  },
  { tableName: 'folders' },
);

export const Document = sequelize.define(
  'Document',
  {
    id,
    orgId,
    folderId: { type: DataTypes.INTEGER, allowNull: false },
    ownerId: { type: DataTypes.INTEGER, allowNull: false },
    title: { type: DataTypes.STRING(200), allowNull: false },
    description: { type: DataTypes.TEXT, allowNull: true },
    tags: {
      type: DataTypes.TEXT,
      allowNull: false,
      defaultValue: '[]',
      get() {
        return JSON.parse(this.getDataValue('tags') ?? '[]');
      },
      set(value) {
        this.setDataValue('tags', JSON.stringify(value ?? []));
      },
    },
    visibility: { type: DataTypes.STRING, allowNull: false, defaultValue: 'private' },
    status: { type: DataTypes.STRING, allowNull: false, defaultValue: 'draft' },
    currentVersion: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 1 },
    reviewedBy: { type: DataTypes.INTEGER, allowNull: true },
    reviewedAt: { type: DataTypes.DATE, allowNull: true },
    rejectReason: { type: DataTypes.STRING(500), allowNull: true },
  },
  { tableName: 'documents' },
);

export const Version = sequelize.define(
  'Version',
  {
    id,
    orgId,
    documentId: { type: DataTypes.INTEGER, allowNull: false },
    versionNumber: { type: DataTypes.INTEGER, allowNull: false },
    originalName: { type: DataTypes.STRING(255), allowNull: false },
    storageKey: { type: DataTypes.STRING, allowNull: false },
    mimeType: { type: DataTypes.STRING, allowNull: false },
    size: { type: DataTypes.INTEGER, allowNull: false },
    sha256: { type: DataTypes.STRING(64), allowNull: false },
    scanStatus: { type: DataTypes.STRING, allowNull: false, defaultValue: 'pending' },
    scanAttempts: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
    uploadedBy: { type: DataTypes.INTEGER, allowNull: false },
  },
  {
    tableName: 'versions',
    // storageKey este o cale internă pe disc și nu se trimite niciodată clientului.
    defaultScope: { attributes: { exclude: ['storageKey'] } },
    scopes: { withStorage: { attributes: { include: ['storageKey'] } } },
  },
);

export const Share = sequelize.define(
  'Share',
  {
    id,
    orgId,
    documentId: { type: DataTypes.INTEGER, allowNull: false },
    userId: { type: DataTypes.INTEGER, allowNull: false },
    permission: { type: DataTypes.STRING, allowNull: false },
    grantedBy: { type: DataTypes.INTEGER, allowNull: false },
  },
  { tableName: 'shares' },
);

const noFk = { constraints: false };

Organization.hasMany(User, { foreignKey: 'orgId', ...noFk });
User.belongsTo(Organization, { foreignKey: 'orgId', ...noFk });

Folder.belongsTo(Folder, { as: 'parent', foreignKey: 'parentId', ...noFk });
Folder.hasMany(Folder, { as: 'children', foreignKey: 'parentId', ...noFk });
Folder.hasMany(Document, { foreignKey: 'folderId', ...noFk });

Document.belongsTo(Folder, { foreignKey: 'folderId', ...noFk });
Document.belongsTo(User, { as: 'owner', foreignKey: 'ownerId', ...noFk });
Document.belongsTo(User, { as: 'reviewer', foreignKey: 'reviewedBy', ...noFk });
Document.hasMany(Version, { foreignKey: 'documentId', ...noFk });
Document.hasMany(Share, { foreignKey: 'documentId', ...noFk });

Version.belongsTo(Document, { foreignKey: 'documentId', ...noFk });
Version.belongsTo(User, { as: 'uploader', foreignKey: 'uploadedBy', ...noFk });

Share.belongsTo(Document, { foreignKey: 'documentId', ...noFk });
Share.belongsTo(User, { foreignKey: 'userId', ...noFk });

export { sequelize };
