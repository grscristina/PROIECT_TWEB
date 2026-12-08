# Arhitectură — Documente pentru organizații multiple

> Etapa: **M1** · Referințe: `docs/requirements.md`, `docs/testing.md`, `docs/packages/ten.md`, `docs/packages/sec.md`

## 1. Schiță de ansamblu

```
┌──────────────────────────┐         HTTPS / HTTP local
│  Browser — SPA React     │  fetch('/api/...', { credentials: 'include' })
│  (Vite, React Router)    │ ─────────────────────────────────────────┐
└──────────────────────────┘                                          │
                                                                      ▼
┌───────────────────────────────────────────────────────────────────────────┐
│ Express API (Node.js LTS, ES modules)                         port 3000   │
│                                                                           │
│  helmet → cors → rateLimit → cookieParser → json                          │
│    → authenticate  (JWT din cookie → reîncarcă User din DB → req.ctx)     │
│    → validate      (zod: params / query / body)                           │
│    → routes/*      (controller subțire)                                   │
│    → services/*    (reguli: stateMachine, permissions, scan)              │
│    → repositories/* (SINGURUL loc care accesează modelele; adaugă orgId)  │
│    → errorHandler  (format unic de eroare, fără stack trace)              │
│                                                                           │
│  Sequelize ──► SQLite (fișier data.sqlite, PRAGMA foreign_keys=ON, WAL)   │
│  Disc local ─► uploads/<orgId>/<uuid>                                     │
│  scanClient ──HTTP, timeout 2 s, max 2 retry──┐                           │
└────────────────────────────────────────────────│──────────────────────────┘
                                                 ▼
                              ┌──────────────────────────────────┐
                              │ Simulator scanare (Express)      │ port 4000
                              │ POST /scan → clean / infected    │
                              │ moduri: slow, 500, 429, duplicate│
                              └──────────────────────────────────┘
```

**Producție (demo):** `vite build` generează `client/dist`, iar Express servește fișierele statice pe același port. SPA și API au aceeași origine, deci CORS nu este necesar în producție.

## 2. Tehnologii și biblioteci

| Zonă | Alegere | Justificare |
|---|---|---|
| Limbaj | JavaScript ES modules (`"type": "module"`) | Impus. Fără TypeScript. |
| API | Express 4/5 | Impus |
| ORM / DB | Sequelize + **SQLite** (`sqlite3`) | Impus / implicit. Zero instalare, un singur fișier, potrivit pentru 1.000+ documente și 3 organizații. Limitări în `capacity.md` și `packages/ten.md`. |
| Validare | `zod` | Scheme declarative pentru params, query și body. Erori structurate pentru 400. |
| Parole | `bcryptjs` (cost 10) | Hash fără compilare nativă, deci instalare fără probleme pe Windows |
| Sesiune | `jsonwebtoken` + `cookie-parser` | JWT în cookie `httpOnly` (decizie în `packages/sec.md`) |
| Upload | `multer` (disk storage, limită 10 MB) | Standard pentru `multipart/form-data` |
| Export | `archiver` | Generare ZIP în flux (stream), fără încărcare în RAM |
| Securitate | `helmet`, `cors`, `express-rate-limit` | Headere, origine permisă, limitare login |
| Documentație API | `openapi.yaml` + `swagger-ui-express` la `/api/docs` | Contract pentru SPA, testare manuală și scanarea ZAP API |
| SPA | React + Vite + `react-router-dom` | Impus. `fetch` nativ, fără Axios. |
| Teste | Vitest, Supertest, @vitest/coverage-v8, Playwright, k6, OWASP ZAP | Vezi `testing.md` |
| Date sintetice | `@faker-js/faker` cu `faker.seed(42)` | Seed reproductibil |

## 3. Structura repozitoriului

```
Teh_Web_Proiect/
├─ README.md  .env.example  .gitignore
├─ openapi.yaml
├─ server/
│  ├─ package.json  package-lock.json  vitest.config.js
│  ├─ src/
│  │  ├─ index.js              # pornește serverul (exclus din coverage)
│  │  ├─ app.js                # construiește aplicația Express (importat de teste)
│  │  ├─ config/               # env, db (PRAGMA-uri)
│  │  ├─ db/migrations/        # schema SQL cu chei străine compuse
│  │  ├─ models/               # modele Sequelize
│  │  ├─ middleware/           # authenticate, requireRole, validate, errorHandler
│  │  ├─ repositories/         # acces la date, scopat pe orgId (TEN)
│  │  ├─ services/             # stateMachine, permissions, scanClient, exportService
│  │  ├─ routes/               # health (M1); auth, members, folders, documents, export (M2)
│  │  └─ errors.js             # AppError + fabrici 400/401/403/404/409
│  ├─ scripts/                 # migrate.js, seed.js (seed demo ≥1.000 documente)
│  └─ tests/
│     ├─ setup.js              # migrează baza de date în memorie pentru fiecare fișier de test
│     ├─ setupUploads.js       # UPLOAD_DIR temporar pentru fiecare fișier de test
│     ├─ helpers.js            # loginAs(app, email)
│     ├─ fixtures/seed.js      # seed mic, determinist, 3 organizații
│     ├─ unit/  integration/   # M1
│     └─ tenant/  security/    # M2
├─ simulator/                  # serviciu extern simulat (port 4000)
├─ client/
│  ├─ src/ (pages/, components/, api/client.js)
│  └─ e2e/                     # Playwright
├─ load/k6-mix.js
└─ docs/ requirements.md architecture.md testing.md capacity.md ai-usage.md
        adr/  packages/ten.md packages/sec.md  coverage/
```

## 4. Modelul de date

### 4.1 Diagramă

```
Organization 1───* User
     │1                │1 (owner)          
     │                 │                    
     *                 *                    
   Folder 1───* Document 1───* Version
     │ parentId (self)   │1
                         *
                       Share *───1 User
```

Fiecare tabel de business are `orgId`. Relațiile între ele includ `orgId` în cheia străină (cheie compusă), deci baza de date refuză legături între organizații diferite (INV-02, INV-03).

### 4.2 Tabele

**organizations**
| Coloană | Tip | Constrângeri |
|---|---|---|
| id | INTEGER | PK |
| name | TEXT | NOT NULL, UNIQUE |
| slug | TEXT | NOT NULL, UNIQUE |
| createdAt, updatedAt | DATETIME | NOT NULL |

**users**
| Coloană | Tip | Constrângeri |
|---|---|---|
| id | INTEGER | PK |
| orgId | INTEGER | NOT NULL, FK → organizations(id) |
| email | TEXT | NOT NULL, UNIQUE (global, pentru login) |
| name | TEXT | NOT NULL |
| passwordHash | TEXT | NOT NULL (nu se serializează niciodată) |
| role | TEXT | NOT NULL, CHECK IN ('admin','member') |
| active | BOOLEAN | NOT NULL DEFAULT 1 |
| | | UNIQUE (orgId, id), țintă pentru chei compuse |

**folders**
| Coloană | Tip | Constrângeri |
|---|---|---|
| id | INTEGER | PK |
| orgId | INTEGER | NOT NULL |
| parentId | INTEGER | NULL; FK (orgId, parentId) → folders(orgId, id) |
| name | TEXT | NOT NULL, 1–100 caractere |
| createdBy | INTEGER | NOT NULL; FK (orgId, createdBy) → users(orgId, id) |
| | | UNIQUE (orgId, id); UNIQUE (orgId, parentId, name) |

**documents**
| Coloană | Tip | Constrângeri |
|---|---|---|
| id | INTEGER | PK |
| orgId | INTEGER | NOT NULL |
| folderId | INTEGER | NOT NULL; FK (orgId, folderId) → folders(orgId, id) |
| ownerId | INTEGER | NOT NULL; FK (orgId, ownerId) → users(orgId, id) |
| title | TEXT | NOT NULL, 1–200 |
| description | TEXT | NULL, ≤ 2000 |
| tags | TEXT (JSON) | ≤ 10 etichete |
| visibility | TEXT | NOT NULL DEFAULT 'private', CHECK IN ('private','org') |
| status | TEXT | NOT NULL DEFAULT 'draft', CHECK IN ('draft','in_review','approved','rejected','archived') |
| currentVersion | INTEGER | NOT NULL DEFAULT 1 |
| reviewedBy | INTEGER | NULL; FK (orgId, reviewedBy) → users(orgId, id) |
| reviewedAt | DATETIME | NULL |
| rejectReason | TEXT | NULL |
| createdAt, updatedAt | DATETIME | NOT NULL |
| | | UNIQUE (orgId, id) |
| Indexuri | | (orgId, status), (orgId, folderId), (orgId, updatedAt), (orgId, ownerId) |

**versions**
| Coloană | Tip | Constrângeri |
|---|---|---|
| id | INTEGER | PK (folosit și ca `scanId`) |
| orgId | INTEGER | NOT NULL |
| documentId | INTEGER | NOT NULL; FK (orgId, documentId) → documents(orgId, id) |
| versionNumber | INTEGER | NOT NULL; UNIQUE (documentId, versionNumber) |
| originalName | TEXT | NOT NULL (sanitizat) |
| storageKey | TEXT | NOT NULL (`<orgId>/<uuid>`, nu se expune) |
| mimeType | TEXT | NOT NULL |
| size | INTEGER | NOT NULL, CHECK size ≤ 10485760 |
| sha256 | TEXT | NOT NULL |
| scanStatus | TEXT | NOT NULL DEFAULT 'pending', CHECK IN ('pending','clean','infected','failed') |
| scanAttempts | INTEGER | NOT NULL DEFAULT 0 |
| uploadedBy | INTEGER | NOT NULL; FK (orgId, uploadedBy) → users(orgId, id) |
| createdAt, updatedAt | DATETIME | NOT NULL |

**shares**
| Coloană | Tip | Constrângeri |
|---|---|---|
| id | INTEGER | PK |
| orgId | INTEGER | NOT NULL |
| documentId | INTEGER | NOT NULL; FK (orgId, documentId) → documents(orgId, id) ON DELETE CASCADE |
| userId | INTEGER | NOT NULL; FK (orgId, userId) → users(orgId, id) |
| permission | TEXT | NOT NULL, CHECK IN ('read','edit') |
| grantedBy | INTEGER | NOT NULL; FK (orgId, grantedBy) → users(orgId, id) |
| createdAt, updatedAt | DATETIME | NOT NULL |
| | | UNIQUE (documentId, userId) |

### 4.3 Implementarea constrângerilor în SQLite + Sequelize

- Asocierile Sequelize nu declară nativ chei străine **compuse**. Schema se creează printr-o **migrare SQL** (`server/src/db/migrations/001_init.sql`, rulată la pornire și în teste) cu `FOREIGN KEY (orgId, folderId) REFERENCES folders(orgId, id)` etc. Modelele Sequelize se mapează peste tabelele existente (fără `sync({ alter })`).
- Folderele rădăcină au `parentId = NULL`. Cum în SQLite valorile NULL sunt distincte în `UNIQUE`, unicitatea numelui se impune cu un index pe expresie: `UNIQUE (orgId, IFNULL(parentId, 0), name)`.
- **Atenție la erorile Sequelize pe SQLite:** încălcările `CHECK` sunt raportate tot ca `UniqueConstraintError`. Maparea erorilor DB (în M2) și testele se bazează pe mesajul original `err.parent.message` (`UNIQUE` / `CHECK` / `FOREIGN KEY constraint failed`), nu pe clasa erorii.
- `PRAGMA foreign_keys = ON` la fiecare conexiune (în SQLite cheile străine sunt dezactivate implicit; driverul Sequelize îl activează, iar un test verifică). `PRAGMA journal_mode = WAL` și `PRAGMA busy_timeout = 5000` pentru citiri concurente în timpul scrierilor.
- SQLite are un singur scriitor. Tranzacțiile trec prin `repositories/writeTransaction.js`, care le rulează pe rând în proces. Fără el, 20 de încărcări simultane se blocau între ele și o parte primeau 500 (`SQLITE_BUSY`).
- Numărul versiunii se alocă într-o **tranzacție** (`SELECT MAX(versionNumber)` + `INSERT`), iar constrângerea `UNIQUE (documentId, versionNumber)` e plasa de siguranță (INV-05).

## 5. Fluxul unei cereri și izolarea pe organizație

1. **`authenticate`**: citește cookie-ul `sid`, verifică semnătura JWT (`HS256`, `JWT_SECRET`, expirare 8 h) și extrage `userId`. **Reîncarcă utilizatorul din DB**. Dacă lipsește sau e inactiv → 401. Setează `req.ctx = { userId, orgId, role }` **din DB**, nu din token (INV-04).
2. **`validate(schema)`**: zod pe `params`, `query`, `body`. Câmpurile necunoscute (inclusiv `orgId`, `ownerId`, `role`) sunt eliminate (`.strip()`).
3. **`requireRole('admin')`** pe rutele privilegiate → 403.
4. **Repository-uri scopate**: fiecare funcție primește `ctx` și folosește `tenantScoped(Model)` (`repositories/tenantScoped.js`), singurul loc care adaugă `orgId = ctx.orgId` la citire, creare, modificare și ștergere. Exemplu:

```js
// repositories/documentRepo.js
const documents = tenantScoped(Document);

export function findVisibleById(ctx, id) {
  return documents.findOne(ctx, { where: { [Op.and]: [{ id }, visibleTo(ctx)] } });
}
```

5. **Lipsă rezultat → 404** (nu se distinge „altă organizație” de „inexistent”). Rutele `/documents/:id` încep cu `getDocument(ctx, id, canView | canEdit | canShare)` din `services/documentAccess.js`, care aplică regula 404 (nevizibil) / 403 (vizibil, fără drept).
6. **Doar `repositories/` importă modelele**, iar acolo accesul trece prin `tenantScoped`. Un test (`tests/tenant/architecture.test.js`) verifică acest lucru prin căutare în `src/`. Singurele excepții sunt cele două interogări din `userRepo.js` pentru login și sesiune, care rulează înainte să se știe organizația.

`visibleTo(ctx)`: dacă `role = admin` → nicio condiție suplimentară. Altfel `OR(ownerId = ctx.userId, visibility = 'org', există Share pentru ctx.userId)`.

## 6. API REST

Prefix `/api`. Corpuri JSON, cu excepția upload-ului (`multipart/form-data`). Toate rutele în afară de `health` și `auth/login` cer autentificare. Contractul complet este în `openapi.yaml`.

| Metodă | Rută | Rol | Descriere | Coduri principale |
|---|---|---|---|---|
| GET | `/health` | — | Stare serviciu | 200 |
| POST | `/auth/login` | — | `{email, password}` → setează cookie | 200, 400, 401, 429 |
| POST | `/auth/logout` | autentificat | Șterge cookie | 204 |
| GET | `/auth/me` | autentificat | Profil + organizație | 200, 401 |
| GET | `/members` | autentificat | Membrii organizației (paginat) | 200 |
| GET | `/members/:id` | autentificat | Detaliu membru | 200, 404 |
| POST | `/members` | admin | `{email, name, role, password}` | 201, 400, 403, 409 |
| PATCH | `/members/:id` | admin | `{role?, active?, name?}` | 200, 403, 404, 409 (ultimul admin) |
| GET | `/folders?parentId=` | autentificat | Subfoldere | 200, 404 |
| GET | `/folders/:id` | autentificat | Detaliu folder | 200, 404 |
| POST | `/folders` | autentificat | `{name, parentId?}` | 201, 400, 404, 409 |
| PATCH | `/folders/:id` | creator / admin | Redenumire | 200, 403, 404, 409 |
| DELETE | `/folders/:id` | creator / admin | Doar dacă e gol | 204, 403, 404, 409 |
| GET | `/documents` | autentificat | Listare/căutare: `q, status, folderId, ownerId, tag, from, to, sort (title\|createdAt\|updatedAt), order (asc\|desc), page, pageSize≤100` | 200, 400 |
| POST | `/documents` | autentificat | multipart: `file, title, folderId, description?, tags?, visibility?` | 201, 400, 404, 413 |
| GET | `/documents/:id` | vizibil | Detaliu + ultima versiune | 200, 404 |
| PATCH | `/documents/:id` | edit | Metadate / mutare folder | 200, 400, 403, 404 |
| GET | `/documents/:id/versions` | vizibil | Istoric versiuni | 200, 404 |
| POST | `/documents/:id/versions` | edit | multipart `file` | 201, 403, 404, 409, 413 |
| GET | `/documents/:id/versions/:n/download` | vizibil | Fișier (`attachment`) | 200, 404, 409 |
| POST | `/documents/:id/versions/:n/rescan` | admin | Re-scanare versiune `failed` | 202, 403, 404, 409 |
| POST | `/documents/:id/transitions` | edit / admin | `{action: submit\|approve\|reject\|archive, reason?}` | 200, 400, 403, 404, 409 |
| GET | `/documents/:id/shares` | proprietar / admin | Partajări | 200, 404 |
| POST | `/documents/:id/shares` | proprietar / admin | `{userId, permission}` | 201, 400, 403, 404, 409 |
| DELETE | `/documents/:id/shares/:userId` | proprietar / admin | Revocare | 204, 403, 404 |
| GET | `/export` | admin | ZIP: `metadata.json` + fișiere `clean` | 200, 403 |
| GET | `/docs` | — (doar non-producție) | Swagger UI | 200 |

**Exemplu răspuns listare:**
```json
{ "items": [{ "id": 12, "title": "Raport Q3", "status": "approved", "folderId": 3,
              "ownerId": 7, "tags": ["financiar"], "updatedAt": "2026-11-20T10:00:00Z" }],
  "page": 1, "pageSize": 20, "total": 134 }
```

**Format de eroare unic:**
```json
{ "error": { "code": "INVALID_TRANSITION", "message": "Tranziția draft → approved nu este permisă.",
             "details": [] } }
```
Coduri: `VALIDATION_ERROR` (400), `UNAUTHENTICATED` (401), `FORBIDDEN` (403), `NOT_FOUND` (404), `CONFLICT` / `INVALID_TRANSITION` / `SCAN_NOT_CLEAN` / `DOCUMENT_LOCKED` / `LAST_ADMIN` (409), `PAYLOAD_TOO_LARGE` (413), `RATE_LIMITED` (429), `INTERNAL` (500).

## 7. Componente de business

- **`services/stateMachine.js`**: tabel declarativ `{ from, action, to, roles, guard }` (vezi `requirements.md` §7). O singură funcție `applyTransition(ctx, doc, action, input)`. Actualizarea se face condiționat: `UPDATE ... WHERE id = ? AND status = <from>`. Dacă 0 rânduri sunt afectate → 409. Astfel cererile repetate sau concurente nu aplică tranziția de două ori.
- **`services/permissions.js`**: `relationTo(ctx, document, share)` întoarce relația (`admin`, `owner`, `editor`, `viewer` sau `null`), iar `canView`, `canEdit`, `canShare` decid pe baza ei. Funcții pure testate unitar (U-05).
- **`services/scanClient.js`** (apelul HTTP) și **`services/scanner.js`** (rularea în fundal): după upload, versiunea se salvează cu `pending`, răspunsul 201 pleacă imediat, iar scanarea rulează asincron în proces: `fetch` cu `AbortSignal.timeout(2000)`, maximum 2 reîncercări (backoff 500 ms → 1000 ms, respectă `Retry-After` până la 10 s; un serviciu oprit se tratează ca un timeout), apoi `clean | infected | failed`. Actualizarea condiționată `WHERE scanStatus = 'pending'` asigură idempotența la răspunsuri duplicate. **La pornire**, versiunile rămase `pending` sunt retrimise la scanare (recuperare după oprire).
- **`services/exportService.js`**: stream `archiver` → `res`. Citește documentele prin repository-ul scopat, în loturi de 200 (fără încărcarea tuturor în RAM). Întâi scrie `metadata.json`, apoi `documents/<id>/<nume original>` pentru ultima versiune `clean` a fiecărui document. Documentele fără versiune `clean` nu apar deloc. Dacă apare o eroare după începerea trimiterii (ex. fișier lipsă de pe disc), conexiunea se întrerupe, ca descărcarea să eșueze vizibil, nu să dea o arhivă incompletă.

## 8. Frontend (SPA)

| Rută | Pagină | Rol |
|---|---|---|
| `/login` | Autentificare | — |
| `/` | Documente: listă cu căutare, filtre, sortare, paginare, arbore foldere | toți |
| `/documents/new` | Upload document | toți |
| `/documents/:id` | Detaliu: metadate, versiuni, stare + butoane de tranziție, partajări | toți (butoanele după drepturi) |
| `/review` | Documente `in_review` | admin |
| `/members` | Administrare membri | admin |
| `/export` | Descărcare export | admin |

- `api/client.js`: wrapper peste `fetch` cu `credentials: 'include'`. La 401 → redirecționare `/login`. Erorile se afișează din `error.message`.
- Fiecare pagină are stările: *se încarcă*, *gol*, *eroare*, *date*. Layout CSS flex/grid, utilizabil de la 360 px.
- Frontendul doar **ascunde** butoanele nepermise. Autorizarea reală este exclusiv pe server.
- Starea scanării se reîmprospătează prin polling la 2 s pe pagina de detaliu cât timp versiunea e `pending`.

## 9. Politici transversale (cerința generală §6)

| Subiect | Politică |
|---|---|
| **Token / cookie** | JWT `HS256`, expirare 8 h, conține doar `sub` (userId). Cookie `sid`: `HttpOnly`, `SameSite=Lax`, `Path=/`, `Secure` când `NODE_ENV=production`. Logout = ștergerea cookie-ului. |
| **CSRF** | `SameSite=Lax` blochează trimiterea cookie-ului la POST cross-site. În plus, cererile care modifică date trebuie să aibă `Origin` egal cu originea SPA, altfel 403. |
| **CORS** | Dezvoltare: proxy Vite (`/api → :3000`), deci aceeași origine. Dacă se rulează fără proxy: `cors({ origin: CLIENT_ORIGIN, credentials: true })`. Nu se folosește `*`. Producție: aceeași origine. |
| **Secrete** | `.env` (necomis): `JWT_SECRET`, `DB_FILE`, `UPLOAD_DIR`, `SCAN_URL`, `CLIENT_ORIGIN`. `.env.example` fără valori reale. |
| **Erori** | `errorHandler` central: erorile cunoscute → codul lor, restul → 500 `INTERNAL` fără detalii. Stack trace doar în log (dezvoltare). |
| **Loguri** | Metodă, rută, status, durată, `userId`, `orgId`. Fără parole, token-uri, cookie-uri sau conținut de fișiere. |
| **Fișiere** | Salvare sub `UPLOAD_DIR/<orgId>/<uuid>`. Numele original e sanitizat și păstrat doar în DB. Descărcarea se face prin `res.download` după verificarea drepturilor, cu `Content-Disposition: attachment` și `X-Content-Type-Options: nosniff`. |
| **Interogări** | Exclusiv Sequelize cu parametri. Câmpul de sortare vine dintr-o listă albă. Căutarea `LIKE` folosește escape pentru `%` și `_`. |

## 10. Configurare și rulare (rezumat pentru README)

```powershell
cd server; npm ci; npm run migrate; npm run seed; npm run dev   # API :3000
cd simulator; npm ci; npm start                                  # :4000
cd client; npm ci; npm run dev                                   # SPA :5173
```
Producție: `cd client; npm run build`, apoi `cd server; $env:NODE_ENV='production'; npm start`, care servește SPA și API pe :3000.

## 11. Decizii deschise pentru M2

- `GET /members` pentru membri obișnuiți — **decis (A4):** `id`, `name`, `role`, `active`, necesare pentru partajare. Emailul este trimis doar adminilor.
- Căutare: `LIKE` pe titlu, descriere și etichete este suficient pentru 1.000 de documente. FTS5 rămâne opțiune dacă testul de încărcare arată blocaj.
