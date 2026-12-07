# Cerințe — Documente pentru organizații multiple

> Proiect Tehnologii Web 2026–2027 · Tema 5 · Pachete obligatorii: **TEN** + **SEC**
> Etapa: **M1 — Analiză/design** · Versiune document: 1.0

## 1. Obiectiv și context

Aplicația permite mai multor **organizații independente** (tenant-uri) să gestioneze foldere, documente, metadate și versiuni într-o aplicație web comună. Fiecare organizație își vede **exclusiv** propriile date. Partajarea este permisă doar **în interiorul aceleiași organizații**.

Stack (impus de specificația generală): JavaScript (ES modules, fără TypeScript), Node.js LTS + Express, Sequelize + SQLite, React + Vite.

## 2. Glosar

| Termen | Semnificație |
|---|---|
| Organizație (tenant) | Unitate independentă de date. Orice înregistrare de business aparține exact unei organizații (`orgId`). |
| Membru | Utilizator care aparține unei organizații. |
| Document | Entitate logică cu titlu, metadate, stare de flux și una sau mai multe versiuni. |
| Versiune | Un fișier încărcat pentru un document, numerotat 1, 2, 3, ... |
| Partajare (share) | Drept explicit acordat unui membru al aceleiași organizații asupra unui document (`read` sau `edit`). |
| Scanare | Verificarea antivirus a unei versiuni prin serviciul extern (simulator local). |

## 3. Actori și roluri

| Actor | Descriere | Permisiuni principale |
|---|---|---|
| **Vizitator** | Neautentificat | Doar autentificare. Nu vede nicio dată. |
| **Membru** (`member`) | Rolul obișnuit | Creează foldere și documente, încarcă versiuni, editează documentele proprii sau partajate cu `edit`, trimite la revizuire, partajează documentele proprii, caută și descarcă ce are dreptul să vadă. |
| **Administrator organizație** (`admin`) | Rolul privilegiat, per organizație | Tot ce face membrul, plus: vede toate documentele organizației, aprobă/respinge/arhivează, administrează membrii și rolurile, exportă datele organizației, cere re-scanarea. |
| **Serviciu de scanare** (sistem extern) | Simulator local HTTP | Primește o versiune și răspunde `clean` / `infected`, sau eșuează (timeout, 5xx, 429). |

**Decizie de simplificare (M1):** un utilizator aparține **unei singure organizații** (`User.orgId`). Un administrator nu are niciun drept în altă organizație. Nu există rol global de „super-admin” în API.

## 4. Modelul de vizibilitate și permisiuni

Un membru poate **vedea** un document dacă și numai dacă documentul este în organizația lui **și** este îndeplinită cel puțin una dintre condițiile:
1. este proprietarul documentului;
2. documentul are `visibility = 'org'` (vizibil tuturor membrilor organizației);
3. există o partajare către el (`read` sau `edit`);
4. are rolul `admin` în organizație.

Un membru poate **modifica** un document (metadate, versiune nouă, trimitere la revizuire) dacă este proprietar, are partajare `edit` sau este `admin`.

Răspunsuri: obiect din altă organizație sau nevizibil → **404** (nu se dezvăluie existența). Operație interzisă de rol pe un obiect vizibil → **403**.

## 5. Funcționalitate (cerințe funcționale)

| ID | Cerință |
|---|---|
| RF-01 | Autentificare cu email + parolă. Sesiunea este un JWT într-un cookie `httpOnly`, care conține doar `userId`. `orgId` și `role` se citesc din DB la fiecare cerere (INV-04). Delogare. |
| RF-02 | Administrare membri (admin): listare, adăugare membru (cu parolă inițială), schimbare rol, dezactivare. |
| RF-03 | Foldere ierarhice (`parentId`) în organizație: creare, redenumire, ștergere (doar dacă e gol). |
| RF-04 | Documente: creare cu prima versiune (upload), editare metadate (titlu, descriere, etichete, vizibilitate), mutare în alt folder al aceleiași organizații. |
| RF-05 | Versiuni: încărcare versiune nouă, listare istoric, descărcarea oricărei versiuni curate. |
| RF-06 | Flux de stări al documentului (secțiunea 7). |
| RF-07 | Scanare antivirus a fiecărei versiuni prin serviciul extern (secțiunea 8). |
| RF-08 | Listare și căutare documente: text în titlu, descriere și etichete; filtre (stare, folder, proprietar, etichetă, interval de date); ordonare (titlu, data creării, data modificării, asc/desc); paginare (`page`, `pageSize` ≤ 100). |
| RF-09 | Partajare în organizație: proprietarul sau adminul acordă/revocă `read`/`edit` unui membru al aceleiași organizații. |
| RF-10 | Export (admin): arhivă ZIP cu `metadata.json` și ultima versiune curată a fiecărui document din organizație. |
| RF-11 | UI responsivă (desktop + mobil), cu stări de încărcare, gol și eroare pe fiecare pagină. |

## 6. Fluxuri utilizator și criterii de acceptare

Criteriile sunt scrise *Dat fiind / Când / Atunci* și sunt mapate pe teste în `docs/testing.md`.

### UC-01 — Autentificare
- **Actor:** Vizitator
- **Flux:** introduce email și parolă, apoi este redirecționat la lista de documente.
- **AC-01.1:** *Dat fiind* un cont activ, *când* trimit date corecte, *atunci* primesc 200, cookie-ul de sesiune (`httpOnly`, `SameSite=Lax`) și profilul (fără hash-ul parolei).
- **AC-01.2:** *Când* parola e greșită sau emailul nu există, *atunci* primesc 401 cu același mesaj generic în ambele cazuri.
- **AC-01.3:** *Când* fac peste 10 încercări eșuate pe minut de pe același IP, *atunci* primesc 429.
- **AC-01.4:** *Dat fiind* un cont dezactivat, *când* mă autentific, *atunci* primesc 401.

### UC-02 — Încărcare document nou
- **Actor:** Membru
- **Flux:** alege folderul, completează titlul și metadatele, atașează fișierul și salvează.
- **AC-02.1:** *Când* trimit un fișier valid (≤ 10 MB, tip permis), *atunci* se creează documentul în starea `draft`, cu versiunea 1 în `scanStatus = pending`, proprietar = eu, `orgId` = organizația mea.
- **AC-02.2:** *Când* trimit un `orgId` sau `ownerId` în corpul cererii, *atunci* acestea sunt **ignorate**; valorile vin din sesiune.
- **AC-02.3:** *Când* aleg un folder dintr-o altă organizație, *atunci* primesc 404 și nu se creează nimic.
- **AC-02.4:** *Când* fișierul depășește 10 MB, *atunci* primesc 413. *Când* tipul nu e permis sau lipsește titlul, *atunci* primesc 400 cu detalii pe câmp.

### UC-03 — Versiune nouă
- **Actor:** Proprietar / membru cu `edit` / admin
- **AC-03.1:** *Dat fiind* un document în `draft` sau `rejected`, *când* încarc o versiune nouă, *atunci* primește numărul următor (n+1) și `scanStatus = pending`. Un document `rejected` revine în `draft`.
- **AC-03.2:** *Dat fiind* un document în `in_review`, `approved` sau `archived`, *când* încarc o versiune nouă, *atunci* primesc 409.
- **AC-03.3:** *Dat fiind* că am doar `read`, *când* încarc o versiune, *atunci* primesc 403.

### UC-04 — Trimitere la revizuire, aprobare, respingere, arhivare
- **Actori:** Proprietar / `edit` (trimitere), Admin (decizie)
- **AC-04.1:** *Dat fiind* un document `draft` a cărui ultimă versiune este `clean`, *când* îl trimit la revizuire, *atunci* starea devine `in_review`.
- **AC-04.2:** *Dacă* ultima versiune nu este `clean`, *atunci* primesc 409 `SCAN_NOT_CLEAN`.
- **AC-04.3:** *Când* un admin aprobă un document `in_review`, *atunci* starea devine `approved` și se rețin `reviewedBy` și `reviewedAt`.
- **AC-04.4:** *Când* un admin respinge, *atunci* motivul este obligatoriu (400 dacă lipsește) și starea devine `rejected`.
- **AC-04.5:** *Când* un membru încearcă aprobare, respingere sau arhivare, *atunci* primește 403.
- **AC-04.6:** *Când* se cere o tranziție nepermisă (ex. `draft → approved`) sau se repetă o tranziție deja aplicată, *atunci* primesc 409 `INVALID_TRANSITION`, iar starea rămâne neschimbată.

### UC-05 — Căutare și listare
- **Actor:** Membru / Admin
- **AC-05.1:** Rezultatele conțin **doar** documente vizibile utilizatorului (secțiunea 4), niciodată din alte organizații, inclusiv când textul căutat apare într-un document al altei organizații.
- **AC-05.2:** Filtrele, ordonarea și paginarea se combină. Răspunsul conține `items`, `page`, `pageSize`, `total`. `total` numără doar documentele vizibile.
- **AC-05.3:** `pageSize > 100`, `page < 1` sau un câmp de sortare nepermis → 400.

### UC-06 — Descărcare
- **AC-06.1:** Pot descărca o versiune `clean` a unui document vizibil pentru mine.
- **AC-06.2:** Versiune `pending`, `infected` sau `failed` → 409 `SCAN_NOT_CLEAN`.
- **AC-06.3:** Document din altă organizație sau nevizibil → 404, chiar dacă cunosc ID-ul.
- **AC-06.4:** Răspunsul are `Content-Disposition: attachment` și `X-Content-Type-Options: nosniff`. Calea fișierului de pe disc nu este expusă.

### UC-07 — Partajare în organizație
- **Actor:** Proprietar / Admin
- **AC-07.1:** Pot acorda `read` sau `edit` unui membru activ din **aceeași** organizație.
- **AC-07.2:** Partajarea către un utilizator din altă organizație → 404 (utilizatorul „nu există” pentru mine).
- **AC-07.3:** După revocare, **următoarea** cerere a acelui membru pentru document primește 404 (permisiunile se evaluează pe server la fiecare cerere, nu se rețin în token).
- **AC-07.4:** Un membru cu `edit` nu poate partaja mai departe (403).

### UC-08 — Administrare membri
- **Actor:** Admin
- **AC-08.1:** Adminul adaugă un membru, care primește `orgId` = organizația adminului.
- **AC-08.2:** Adminul schimbă rolul sau dezactivează un membru din organizația sa. Pentru un membru din altă organizație primește 404.
- **AC-08.3:** Nu se poate retrograda sau dezactiva **ultimul admin activ** al organizației (409).
- **AC-08.4:** Un membru care apelează orice endpoint `/api/members` de scriere primește 403.
- **AC-08.5:** Schimbarea rolului are efect la **următoarea cerere** (rolul se citește din DB, nu doar din token).

### UC-09 — Export organizație
- **Actor:** Admin
- **AC-09.1:** Arhiva conține exclusiv documente, versiuni și metadate cu `orgId` = organizația adminului.
- **AC-09.2:** Un membru primește 403.
- **AC-09.3:** Parametrii din cerere (ex. `?orgId=`) nu pot schimba organizația exportată.

### UC-10 — Foldere
- **AC-10.1:** Un folder nou primește `orgId` din sesiune. `parentId` trebuie să fie din aceeași organizație (altfel 404).
- **AC-10.2:** Două foldere cu același nume în același părinte → 409.
- **AC-10.3:** Ștergerea unui folder care nu e gol → 409. Ștergerea e permisă doar creatorului sau adminului.

## 7. Flux de stări al documentului (cerința generală §3.4)

```
          submit (owner/edit, ultima versiune clean)
  draft ───────────────────────────────▶ in_review
    ▲                                    │      │
    │ versiune nouă                     │      │ approve (admin)
    │ (owner/edit/admin)          reject│      ▼
  rejected ◀───────────────────────────┘   approved ──archive (admin)──▶ archived
```

| Din | În | Cine | Condiții |
|---|---|---|---|
| `draft` | `in_review` | proprietar, `edit`, admin | ultima versiune `scanStatus = clean` |
| `in_review` | `approved` | admin | — |
| `in_review` | `rejected` | admin | `reason` nevid (1–500 caractere) |
| `rejected` | `draft` | proprietar, `edit`, admin | automat la încărcarea unei versiuni noi |
| `approved` | `archived` | admin | — |

Orice altă tranziție este invalidă (409). `archived` este stare finală.

## 8. Integrare externă — serviciul de scanare (cerința generală §3.7)

Serviciul extern este un **simulator local** (Express, port separat), ales pentru cost zero și scenarii de eroare reproductibile.

**Contract:** `POST /scan` cu `{ scanId, sha256, size }` → `200 { scanId, result: "clean" | "infected" }`. Modurile de eroare se configurează prin variabile de mediu sau un header de test: întârziere peste timeout, `500`, `429` cu `Retry-After`, răspuns duplicat.

| Regulă | Valoare |
|---|---|
| Timeout per apel | 2 s |
| Reîncercări | maximum 2, doar pentru timeout / 5xx / 429, backoff 0,5 s → 1 s |
| Stare finală la eșec | `scanStatus = failed`. Adminul poate cere re-scanare. |
| Idempotență | `scanId` = ID-ul versiunii. Un răspuns repetat pentru o versiune deja finalizată este ignorat. |
| Efect | Doar versiunile `clean` pot fi descărcate, exportate sau trimise la revizuire. |

Stări ale scanării: `pending → clean | infected | failed`, iar `failed → pending` (re-scanare de către admin).

## 9. Invariante și reguli critice

| ID | Invariantă | Unde este impusă |
|---|---|---|
| INV-01 | Niciun utilizator nu obține date ale altei organizații prin API, căutare, descărcare sau export. | Server: `orgId` doar din sesiune + filtrare centralizată pe fiecare interogare. Teste TEN. |
| INV-02 | Orice înregistrare de business (folder, document, versiune, partajare) are `orgId` nenul, egal cu cel al părintelui. | **Bază de date:** `NOT NULL` + chei străine compuse `(orgId, folderId)`, `(orgId, documentId)`. |
| INV-03 | O partajare leagă un document și un utilizator din **aceeași** organizație. | Server + cheie străină compusă `(orgId, userId)`. |
| INV-04 | Permisiunile (rol, partajări, stare activă) se evaluează pe server la **fiecare** cerere. Revocarea are efect imediat. | Middleware de autorizare care citește din DB. |
| INV-05 | Numărul versiunii este unic per document și crește consecutiv. | Constrângere `UNIQUE(documentId, versionNumber)` + tranzacție. |
| INV-06 | Doar tranzițiile din tabelul §7 sunt permise. | Mașină de stări explicită pe server (modul unic). |
| INV-07 | Doar versiunile `clean` se descarcă sau se exportă. | Server. |
| INV-08 | O organizație are cel puțin un admin activ. | Server, printr-un `UPDATE` condiționat (verificare și scriere atomice). |
| INV-09 | Parolele se stochează doar ca hash bcrypt. Hash-ul nu apare în niciun răspuns sau log. | Server. |

## 10. Cerințe nefuncționale

| ID | Cerință |
|---|---|
| RNF-01 Securitate | Interogări parametrizate (Sequelize), validare pe server, `helmet` (CSP, HSTS, `nosniff`, `frame-ancestors`), cookie `httpOnly` + `SameSite=Lax` (+ `Secure` în producție), CORS restrâns la originea SPA, rate limiting pe login, fără stack trace în răspunsuri. |
| RNF-02 Erori | Format unic: `{ "error": { "code": "VALIDATION_ERROR", "message": "...", "details": [...] } }`. Coduri: 400, 401, 403, 404, 409, 413, 429, 500. |
| RNF-03 Fișiere | Stocare pe disc local sub `uploads/<orgId>/<uuid>`. Numele original e doar metadată. Tipuri permise: pdf, txt, png, jpg, docx. Maxim 10 MB. |
| RNF-04 Performanță | Model de sarcină și obiective în `docs/capacity.md` (orientativ: p95 < 500 ms, erori < 1%, la nivelul de sarcină țintă). |
| RNF-05 Date | Seed reproductibil (seed fix): 3 organizații, ≥ 10 utilizatori fiecare, **≥ 1.000 documente sintetice**. Doar date demonstrative, fără fișiere personale. |
| RNF-06 Reproductibilitate | `README.md`, `.env.example`, lockfile, comenzi pentru seed, rulare, teste, coverage, încărcare și build de producție. |
| RNF-07 UI | Responsivă (≥ 360 px lățime), stări de încărcare, gol și eroare, mesaje de eroare clare. |

## 11. În afara domeniului (M1)

- Partajare între organizații (extensie opțională, neimplementată).
- Editare colaborativă în timp real, previzualizare în browser, OCR, căutare în conținutul fișierelor.
- Înregistrare publică de organizații (organizațiile vin din seed).
- Servicii plătite sau cloud.

## 12. Ipoteze de aliniat cu `docs/architecture.md`

- Tabele: `Organization`, `User` (cu `orgId`, `role`, `active`), `Folder`, `Document`, `Version`, `Share`.
- Toate tabelele de business au `orgId` și chei străine compuse care includ `orgId`.
- Rolul și starea activă se recitesc din DB la fiecare cerere autentificată (INV-04).
