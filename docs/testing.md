# Plan de testare — Documente pentru organizații multiple

> Etapa: **M1** (plan) · actualizat la M2/M3 cu rezultate · Referințe: `docs/requirements.md`, `docs/capacity.md`, `docs/packages/`

## 1. Obiective

1. Să demonstreze **INV-01**: niciun utilizator nu obține date ale altei organizații prin API, căutare, descărcare sau export (pachet **TEN**).
2. Să verifice permisiunile pe rol și pe obiect, fluxul de stări, validarea și invariantele din `requirements.md` §9.
3. Să ofere dovezi reproductibile pentru **SEC**: raport ZAP, triere, remediere și teste de regresie.
4. Să atingă pragurile de coverage pe backend: **≥ 70% statements, ≥ 60% branches**.

## 2. Instrumente

| Nivel | Instrument | Motiv |
|---|---|---|
| Unitate + integrare | **Vitest** | Rapid, ESM nativ, fără configurare pentru JavaScript |
| API HTTP | **Supertest** | Apelează aplicația Express în proces, fără port deschis |
| Coverage | **@vitest/coverage-v8** | Statement și branch coverage, raport HTML + text |
| Simulator | **node:test** (inclus în Node.js) | Testele simulatorului de scanare, fără dependențe suplimentare |
| E2E | **Playwright** | Flux complet în browser real (Chromium) |
| Încărcare | **k6** | Scripturi JS, 3 niveluri, p50/p95 și rata erorilor |
| Securitate | **OWASP ZAP** (Desktop sau Docker) | Baseline + scanare activă pe instanța locală |
| Date | **@faker-js/faker** cu seed fix | Date sintetice reproductibile |

## 3. Mediul de test

- `NODE_ENV=test`. SQLite **în memorie, bază nouă pentru fiecare fișier de test**, creată cu migrările SQL (`tests/setup.js`). Nu se folosește `sequelize.sync()`, care ar pierde cheile străine compuse.
- **Seed de test mic și determinist** (`tests/fixtures/seed.js`): 3 organizații `orgA`, `orgB`, `orgC`, fiecare cu 1 admin + 2 membri + 2 foldere + 5 documente în stări diferite + 1 partajare. ID-urile sunt cunoscute de teste. `beforeEach(seedTestData)` reface datele, iar `ORG_PAIRS` conține cele 6 perechi pentru matricea TEN.
- **Seed de demo/încărcare** (`npm run seed`): 3 organizații, ≥ 10 utilizatori fiecare, ≥ 1.000 documente, fișiere `.txt` mici generate.
- Simulatorul de scanare rulează **în proces** în teste (sau este înlocuit cu un client configurabil), cu moduri: `clean`, `infected`, `slow`, `error500`, `rate429`, `duplicate`.
- Directorul `uploads/` de test este temporar, separat pentru fiecare fișier de test și șters după rulare (`tests/setupUploads.js`).
- Helper `loginAs(app, email)` (`tests/helpers.js`) → agent Supertest cu cookie de sesiune și antetul `Origin`.

## 4. Teste de unitate (reguli de business)

| ID | Modul | Ce verifică |
|---|---|---|
| U-01 | `stateMachine` | Toate tranzițiile valide din `requirements.md` §7 sunt acceptate |
| U-02 | `stateMachine` | Toate celelalte perechi (din, în) sunt respinse (test generat pe toate combinațiile) |
| U-03 | `stateMachine` | Regula de rol: `approve`/`reject`/`archive` doar `admin` |
| U-04 | `stateMachine` | `submit` refuzat dacă ultima versiune nu e `clean` |
| U-05 | `permissions.canView/canEdit` | Tabel de adevăr: proprietar, `visibility=org`, share `read`/`edit`, admin, străin |
| U-06 | `validators` | Titlu 1–200 caractere, etichete ≤ 10, `pageSize` 1–100, câmpuri de sortare din listă albă |
| U-07 | `scanClient` | Timeout 2 s, maximum 2 reîncercări pe 5xx/429/timeout, fără reîncercare pe 4xx |
| U-08 | `scanClient` | Răspuns duplicat pentru o versiune finalizată → ignorat (idempotență) |
| U-09 | `errors` | Erorile interne se transformă în formatul unic, fără stack trace |

## 5. Teste de integrare API (Supertest)

### 5.1 Autentificare și sesiune
| ID | Scenariu | Rezultat așteptat |
|---|---|---|
| I-AUTH-01 | Login corect | 200, cookie `httpOnly`, fără `passwordHash` în corp (AC-01.1) |
| I-AUTH-02 | Parolă greșită / email inexistent | 401, mesaj identic (AC-01.2) |
| I-AUTH-03 | 11 încercări eșuate pe minut | 429 (AC-01.3) |
| I-AUTH-04 | Cont dezactivat | 401 (AC-01.4) |
| I-AUTH-05 | Orice endpoint protejat fără cookie / cu JWT invalid sau expirat | 401 |
| I-AUTH-06 | JWT semnat cu alt secret sau cu `orgId` modificat | 401 |

### 5.2 Fluxuri funcționale
| ID | Scenariu | AC |
|---|---|---|
| I-DOC-01 | Creare document cu fișier valid → `draft`, v1 `pending` | AC-02.1 |
| I-DOC-02 | `orgId`/`ownerId` în corp sunt ignorate | AC-02.2 |
| I-DOC-03 | Fișier > 10 MB → 413; tip interzis / fără titlu → 400 | AC-02.4 |
| I-VER-01 | Versiune nouă în `draft`/`rejected` → n+1; `rejected → draft` | AC-03.1 |
| I-VER-02 | Versiune nouă în `in_review`/`approved`/`archived` → 409 | AC-03.2 |
| I-VER-03 | Utilizator cu `read` încarcă versiune → 403 | AC-03.3 |
| I-VER-04 | Două upload-uri simultane pe același document → numere de versiune distincte, consecutive | INV-05 |
| I-WF-01 | `submit` cu versiune `clean` → `in_review` | AC-04.1 |
| I-WF-02 | `submit` cu versiune `pending`/`failed` → 409 `SCAN_NOT_CLEAN` | AC-04.2 |
| I-WF-03 | Admin `approve` → `approved`, `reviewedBy` setat | AC-04.3 |
| I-WF-04 | `reject` fără motiv → 400; cu motiv → `rejected` | AC-04.4 |
| I-WF-05 | Membru `approve`/`reject`/`archive` → 403 | AC-04.5 |
| I-WF-06 | `draft → approved`, `approve` repetat → 409, stare neschimbată în DB | AC-04.6 |
| I-LIST-01 | Filtre combinate (stare + folder + etichetă + dată) | AC-05.2 |
| I-LIST-02 | Ordonare asc/desc pe fiecare câmp permis | AC-05.2 |
| I-LIST-03 | Paginare: pagini disjuncte, `total` corect, ultima pagină parțială | AC-05.2 |
| I-LIST-04 | `pageSize=101`, `page=0`, `sort=passwordHash` → 400 | AC-05.3 |
| I-DL-01 | Descărcare versiune `clean` → 200, `Content-Disposition: attachment`, `nosniff` | AC-06.1, AC-06.4 |
| I-DL-02 | Descărcare `pending`/`infected`/`failed` → 409 | AC-06.2 |
| I-SH-01 | Partajare `read`/`edit` către membru din aceeași organizație | AC-07.1 |
| I-SH-02 | Revocare → următoarea cerere a membrului primește 404 | AC-07.3, INV-04 |
| I-SH-03 | Membru cu `edit` încearcă să partajeze → 403 | AC-07.4 |
| I-MEM-01 | Admin adaugă membru → `orgId` al adminului | AC-08.1 |
| I-MEM-02 | Retrogradare / dezactivare a ultimului admin → 409 | AC-08.3, INV-08 |
| I-MEM-03 | Membru pe `POST/PATCH/DELETE /api/members` → 403 | AC-08.4 |
| I-MEM-04 | Rol schimbat din admin în member → următoarea cerere de admin primește 403 (același token) | AC-08.5, INV-04 |
| I-MEM-05 | Membru dezactivat → următoarea cerere primește 401 (același token) | INV-04 |
| I-FLD-01 | Nume duplicat în același părinte → 409 | AC-10.2 |
| I-FLD-02 | Ștergere folder ne-gol → 409 | AC-10.3 |
| I-EXP-01 | Admin exportă → ZIP valid, `metadata.json` conține doar documente `clean` din organizația sa | AC-09.1, INV-07 |
| I-EXP-02 | Membru exportă → 403 | AC-09.2 |

### 5.3 Integrare externă (simulator de scanare)
| ID | Mod simulator | Rezultat așteptat |
|---|---|---|
| I-EXT-01 | `clean` | `scanStatus = clean` |
| I-EXT-02 | `infected` | `scanStatus = infected`, descărcare blocată |
| I-EXT-03 | `slow` (> 2 s) | 1 apel + 2 reîncercări, apoi `failed` |
| I-EXT-04 | `error500` de 2 ori, apoi `clean` | `clean` după a treia încercare |
| I-EXT-05 | `rate429` cu `Retry-After` | reîncercare după întârziere, maximum 2 |
| I-EXT-06 | `duplicate` | o singură tranziție de stare, fără efecte duble |
| I-EXT-07 | Admin re-scanează `failed` → `pending` → `clean`; membru → 403 | — |

## 6. Teste negative între organizații (pachet TEN)

**Principiu:** fiecare test rulează pentru **toate perechile ordonate** de organizații `(A→B, A→C, B→A, B→C, C→A, C→B)`, generate cu `describe.each`. Fiecare test verifică **și răspunsul HTTP, și starea din DB** (nimic modificat sau creat). Actorul este pe rând **membru** și **admin** din organizația atacatoare (adminul nu are drepturi în altă organizație).

| ID | Operație (actor din X, țintă din Y) | Așteptat |
|---|---|---|
| T-READ-01 | `GET /api/documents/:idY` | 404 |
| T-READ-02 | `GET /api/documents/:idY/versions` | 404 |
| T-READ-03 | `GET /api/folders/:idY` și conținutul lui | 404 |
| T-READ-04 | `GET /api/members/:userIdY` | 404 |
| T-READ-05 | `GET /api/documents/:idY/shares` | 404 |
| T-DL-01 | `GET /api/documents/:idY/versions/:n/download` | 404, corp fără conținutul fișierului |
| T-WRITE-01 | `PATCH /api/documents/:idY` (metadate) | 404, DB neschimbat |
| T-WRITE-02 | `POST /api/documents/:idY/versions` | 404, nicio versiune nouă, niciun fișier pe disc |
| T-WRITE-03 | `POST /api/documents/:idY/transitions` (submit/approve/archive) | 404, stare neschimbată |
| T-WRITE-04 | `DELETE /api/folders/:idY` | 404, folder existent |
| T-WRITE-05 | `POST /api/documents` cu `folderId` din Y | 404, niciun document creat |
| T-WRITE-06 | `POST /api/folders` cu `parentId` din Y | 404 |
| T-WRITE-07 | `PATCH /api/documents/:idX` mutare în folder din Y | 404, folder neschimbat |
| T-WRITE-08 | `POST /api/documents/:idX/shares` cu `userId` din Y | 404, nicio partajare |
| T-WRITE-09 | `PATCH /api/members/:userIdY` (rol / dezactivare) | 404, DB neschimbat |
| T-SEARCH-01 | `GET /api/documents?q=<titlu unic din Y>` | 200, `items = []`, `total = 0` |
| T-SEARCH-02 | `GET /api/documents?folderId=<idY>` / `ownerId=<userIdY>` | 200 gol sau 404, niciun item din Y |
| T-SEARCH-03 | Listare fără filtru ca admin X | toate item-urile au `orgId = X`, `total` = număr documente X |
| T-EXP-01 | Export admin X | ZIP: toate intrările din `metadata.json` au `orgId = X`. Niciun fișier al lui Y în arhivă (verificare prin hash). |
| T-EXP-02 | Export cu `?orgId=Y` sau header injectat | identic cu T-EXP-01 |
| T-INJ-01 | Câmpuri `orgId`, `ownerId` în corpul oricărui POST/PATCH | ignorate, `orgId` rămâne cel din sesiune |
| T-DB-01 | Inserare directă prin model a unui `Document` cu `orgId=X` și `folderId` din Y | eroare de cheie străină (INV-02, la nivel DB) |
| T-DB-02 | Inserare directă a unui `Share` cu document din X și utilizator din Y | eroare de constrângere (INV-03) |

**Test de completitudine:** un test care enumeră rutele Express înregistrate și eșuează dacă o rută cu parametru `:id` nu apare în matricea TEN. Astfel un endpoint nou nu poate fi adăugat fără test de izolare.

## 7. Teste de securitate (pachet SEC)

### 7.1 Plan de scanare
- **Țintă autorizată:** exclusiv `http://localhost:3000` (API) și `http://localhost:5173` sau build-ul de producție servit local. Nicio altă gazdă.
- **Pași:** (1) ZAP Baseline (pasiv), (2) import `openapi.yaml` + scanare activă API cu sesiune autentificată (contextul ZAP cu cookie de membru), (3) spider pe SPA.
- **Raport inițial:** `docs/packages/sec/zap-before.html`. După remediere: `docs/packages/sec/zap-after.html`.

### 7.2 Triere (se completează în M3)

| Alertă ZAP | Risc | Real / fals pozitiv / acceptat | Justificare | Remediere | Test de regresie |
|---|---|---|---|---|---|
| *ex. CSP Header Not Set* | Medium | Real | — | `helmet` cu CSP | S-REG-01 |
| | | | | | |

### 7.3 Teste manuale automatizate (scannerul nu le acoperă)
| ID | Scenariu | Așteptat |
|---|---|---|
| S-01 | IDOR în aceeași organizație: membru fără share accesează documentul `private` al colegului | 404 |
| S-02 | Escaladare: membru trimite `role: "admin"` la actualizarea propriului profil | ignorat / 403 |
| S-03 | Path traversal în numele fișierului (`../../etc/passwd`) la upload și download | nume sanitizat, fișier salvat sub `uploads/<orgId>/<uuid>` |
| S-04 | Fișier cu extensie `.pdf` și conținut HTML/script | servit ca `attachment` cu `nosniff`, fără execuție |
| S-05 | SQL injection în `q`, `sort`, `order` | 400 sau rezultate goale, fără eroare SQL în răspuns |
| S-06 | XSS stocat în titlu/descriere/etichete | text salvat literal. UI-ul nu îl execută (verificat în E2E). |
| S-07 | Cookie de sesiune: `HttpOnly`, `SameSite=Lax`, `Secure` în producție | flag-uri prezente |
| S-08 | CORS: cerere de la origine străină cu credențiale | fără `Access-Control-Allow-Origin` pentru acea origine |
| S-09 | Răspunsuri de eroare 500 | fără stack trace, căi sau SQL |
| S-10 | Headere: CSP, `X-Content-Type-Options`, `frame-ancestors`/`X-Frame-Options`, fără `X-Powered-By` | prezente / absent |

### 7.4 Regresie după remediere
Pentru fiecare alertă marcată „Real” se adaugă un test `S-REG-xx` care eșua înainte de remediere și trece după (de ex. verifică prezența headerului sau blocarea input-ului). Rescanarea ZAP confirmă dispariția alertei.

## 8. Test end-to-end (Playwright)

**E2E-01 — Ciclul complet al unui document** (cerința generală §4):
1. Membru `orgA` se autentifică, încarcă un document, așteaptă `scanStatus = clean` și îl trimite la revizuire.
2. Admin `orgA` se autentifică, vede documentul în lista „În revizuire” și îl aprobă.
3. Membrul vede starea `approved` și descarcă fișierul.
4. Un membru `orgB` caută titlul documentului și primește listă goală. Accesarea directă a URL-ului documentului afișează „Document inexistent”.

**E2E-02 (opțional) — Responsive:** același flux, primii pași, pe viewport 375×812.

## 9. Coverage

- Comandă: `npm run coverage` (în `server/`) → `server/coverage/index.html` + rezumat text.
- **Praguri** configurate în `vitest.config.js` (rularea eșuează sub prag): `statements: 70`, `branches: 60`, `lines: 70`, `functions: 70`.
- **Incluse:** `server/src/**/*.js`.
- **Excluse (justificat):** `node_modules/`, `server/scripts/**` (migrate/seed: unelte de dezvoltare, în afara `src/`), `server/src/config/**` (citirea configurației), `server/src/index.js` (doar pornește serverul), simulatorul de scanare (`simulator/`, care are propriile teste `node:test` și e testat indirect prin I-EXT), `client/` (frontendul e acoperit de E2E, nu se raportează la pragul backend).
- Rapoartele se salvează în `docs/coverage/` la M2 (inițial) și M3 (final).
- **M2 (8 dec. 2026):** 98,77% statements, 95,84% branches, 810 teste; analiză în [`docs/coverage/README.md`](coverage/README.md).

## 10. Test de încărcare (bază obligatorie)

Modelul de sarcină, obiectivele și rezultatele sunt în `docs/capacity.md`. Rezumat al planului:
- Script `load/k6-mix.js` cu mix: listare/căutare, detaliu, descărcare, upload (proporțiile din `capacity.md`), utilizatori din toate cele 3 organizații.
- **Trei niveluri** (ex. 10 / 50 / 100 VU, câte 2 minute) + verificare `http_req_failed` și `checks`.
- Se raportează: throughput (req/s), p50/p95, rata erorilor, CPU/memorie (Task Manager / `process.memoryUsage`) și specificațiile mașinii.
- Rulat pe build de producție, cu seed-ul de 1.000+ documente.

## 11. Trasabilitate cerințe → teste

| Cerință / invariantă | Teste |
|---|---|
| INV-01 izolare | T-* (toate), E2E-01 pas 4 |
| INV-02 `orgId` consistent în DB | T-DB-01, T-WRITE-05/06/07 |
| INV-03 partajare în aceeași organizație | T-WRITE-08, T-DB-02 |
| INV-04 permisiuni evaluate pe server | I-SH-02, I-MEM-04, I-MEM-05 |
| INV-05 versiuni unice | I-VER-01, I-VER-04 |
| INV-06 mașina de stări | U-01..U-04, I-WF-01..06 |
| INV-07 doar `clean` | I-DL-02, I-WF-02, I-EXP-01 |
| INV-08 ultimul admin | I-MEM-02 |
| INV-09 parole | I-AUTH-01, S-09 |
| RF-07 integrare externă | U-07, U-08, I-EXT-01..07 |
| RF-08 filtrare/ordonare/paginare | I-LIST-01..04, T-SEARCH-* |
| Roluri (criteriul comun de acceptare) | I-WF-05, I-MEM-03, I-EXP-02, I-EXT-07 |
| SEC | §7 (ZAP + S-01..S-10 + S-REG-*) |

## 12. Rulare

```powershell
cd server; npm test              # unitate + integrare + TEN + SEC automate
cd server; npm run coverage      # raport coverage cu praguri
cd client; npx playwright test   # E2E (necesită server + client pornite)
k6 run load/k6-mix.js            # încărcare
```

Toate testele de integrare pornesc de la o bază de date nouă și un seed determinist. Rezultatul nu depinde de ordinea rulării.

## 13. Analiza lacunelor (se completează la M3)

| Zonă insuficient testată | Risc | Motiv / plan |
|---|---|---|
| *ex. concurență la upload pe SQLite sub sarcină mare* | Mediu | SQLite are un singur scriitor; acoperit parțial de I-VER-04 și testul k6 |
| *ex. componentele React fără teste unitare* | Scăzut | Acoperite de E2E-01; logica de securitate este exclusiv pe server |
| | | |
