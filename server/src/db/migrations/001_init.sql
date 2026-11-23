-- Schema inițială. Vezi docs/architecture.md §4.
-- Regula TEN (INV-02, INV-03): orice relație între entități de business include
-- orgId în cheia străină, deci baza de date refuză legături între organizații.
-- Cheile compuse țintesc constrângerile UNIQUE (orgId, id) ale tabelelor părinte.

CREATE TABLE organizations (
  id        INTEGER PRIMARY KEY AUTOINCREMENT,
  name      TEXT    NOT NULL UNIQUE CHECK (length(name) BETWEEN 1 AND 100),
  slug      TEXT    NOT NULL UNIQUE CHECK (length(slug) BETWEEN 1 AND 50),
  createdAt DATETIME NOT NULL,
  updatedAt DATETIME NOT NULL
);

CREATE TABLE users (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  orgId        INTEGER NOT NULL REFERENCES organizations (id),
  email        TEXT    NOT NULL UNIQUE COLLATE NOCASE CHECK (length(email) BETWEEN 3 AND 254),
  name         TEXT    NOT NULL CHECK (length(name) BETWEEN 1 AND 100),
  passwordHash TEXT    NOT NULL,
  role         TEXT    NOT NULL CHECK (role IN ('admin', 'member')),
  active       INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0, 1)),
  createdAt    DATETIME NOT NULL,
  updatedAt    DATETIME NOT NULL,
  UNIQUE (orgId, id)
);

CREATE TABLE folders (
  id        INTEGER PRIMARY KEY AUTOINCREMENT,
  orgId     INTEGER NOT NULL REFERENCES organizations (id),
  parentId  INTEGER,
  name      TEXT    NOT NULL CHECK (length(name) BETWEEN 1 AND 100),
  createdBy INTEGER NOT NULL,
  createdAt DATETIME NOT NULL,
  updatedAt DATETIME NOT NULL,
  UNIQUE (orgId, id),
  FOREIGN KEY (orgId, parentId)  REFERENCES folders (orgId, id),
  FOREIGN KEY (orgId, createdBy) REFERENCES users (orgId, id)
);

-- În SQLite valorile NULL sunt distincte în UNIQUE, deci un index pe expresie
-- împiedică și două foldere rădăcină cu același nume în aceeași organizație.
CREATE UNIQUE INDEX ux_folders_parent_name ON folders (orgId, IFNULL(parentId, 0), name);

CREATE TABLE documents (
  id             INTEGER PRIMARY KEY AUTOINCREMENT,
  orgId          INTEGER NOT NULL REFERENCES organizations (id),
  folderId       INTEGER NOT NULL,
  ownerId        INTEGER NOT NULL,
  title          TEXT    NOT NULL CHECK (length(title) BETWEEN 1 AND 200),
  description    TEXT    CHECK (description IS NULL OR length(description) <= 2000),
  tags           TEXT    NOT NULL DEFAULT '[]' CHECK (json_valid(tags) AND json_type(tags) = 'array'),
  visibility     TEXT    NOT NULL DEFAULT 'private' CHECK (visibility IN ('private', 'org')),
  status         TEXT    NOT NULL DEFAULT 'draft'
                         CHECK (status IN ('draft', 'in_review', 'approved', 'rejected', 'archived')),
  currentVersion INTEGER NOT NULL DEFAULT 1 CHECK (currentVersion >= 1),
  reviewedBy     INTEGER,
  reviewedAt     DATETIME,
  rejectReason   TEXT    CHECK (rejectReason IS NULL OR length(rejectReason) BETWEEN 1 AND 500),
  createdAt      DATETIME NOT NULL,
  updatedAt      DATETIME NOT NULL,
  UNIQUE (orgId, id),
  CHECK (status <> 'rejected' OR rejectReason IS NOT NULL),
  FOREIGN KEY (orgId, folderId)   REFERENCES folders (orgId, id),
  FOREIGN KEY (orgId, ownerId)    REFERENCES users (orgId, id),
  FOREIGN KEY (orgId, reviewedBy) REFERENCES users (orgId, id)
);

CREATE INDEX ix_documents_org_status  ON documents (orgId, status);
CREATE INDEX ix_documents_org_folder  ON documents (orgId, folderId);
CREATE INDEX ix_documents_org_updated ON documents (orgId, updatedAt);
CREATE INDEX ix_documents_org_owner   ON documents (orgId, ownerId);

CREATE TABLE versions (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  orgId         INTEGER NOT NULL REFERENCES organizations (id),
  documentId    INTEGER NOT NULL,
  versionNumber INTEGER NOT NULL CHECK (versionNumber >= 1),
  originalName  TEXT    NOT NULL CHECK (length(originalName) BETWEEN 1 AND 255),
  storageKey    TEXT    NOT NULL UNIQUE,
  mimeType      TEXT    NOT NULL,
  size          INTEGER NOT NULL CHECK (size BETWEEN 0 AND 10485760),
  sha256        TEXT    NOT NULL CHECK (length(sha256) = 64),
  scanStatus    TEXT    NOT NULL DEFAULT 'pending'
                        CHECK (scanStatus IN ('pending', 'clean', 'infected', 'failed')),
  scanAttempts  INTEGER NOT NULL DEFAULT 0 CHECK (scanAttempts >= 0),
  uploadedBy    INTEGER NOT NULL,
  createdAt     DATETIME NOT NULL,
  updatedAt     DATETIME NOT NULL,
  UNIQUE (documentId, versionNumber),
  FOREIGN KEY (orgId, documentId) REFERENCES documents (orgId, id) ON DELETE CASCADE,
  FOREIGN KEY (orgId, uploadedBy) REFERENCES users (orgId, id)
);

CREATE INDEX ix_versions_org_document ON versions (orgId, documentId);
CREATE INDEX ix_versions_scan_status  ON versions (scanStatus);

CREATE TABLE shares (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  orgId      INTEGER NOT NULL REFERENCES organizations (id),
  documentId INTEGER NOT NULL,
  userId     INTEGER NOT NULL,
  permission TEXT    NOT NULL CHECK (permission IN ('read', 'edit')),
  grantedBy  INTEGER NOT NULL,
  createdAt  DATETIME NOT NULL,
  updatedAt  DATETIME NOT NULL,
  UNIQUE (documentId, userId),
  FOREIGN KEY (orgId, documentId) REFERENCES documents (orgId, id) ON DELETE CASCADE,
  FOREIGN KEY (orgId, userId)     REFERENCES users (orgId, id),
  FOREIGN KEY (orgId, grantedBy)  REFERENCES users (orgId, id)
);

CREATE INDEX ix_shares_org_user ON shares (orgId, userId);
