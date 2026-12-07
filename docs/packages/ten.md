# Pachet TEN — Izolare multi-tenant

> Etapa: **M1** (alternative și plan) · ADR final: `docs/adr/001-tenant-isolation.md` (M3)
> Rubrica pachetului: implementare corectă 40% · teste/dovezi reproductibile 30% · alternative și decizie 20% · limite 10%

## 1. Problema

Trei sau mai multe organizații folosesc aceeași aplicație și aceeași bază de date. Cerința (INV-01) este ca **niciun utilizator să nu poată obține date ale altei organizații** prin API, căutare, descărcare sau export, iar modificările de permisiuni să fie aplicate pe server.

### Vectori de scurgere identificați

| # | Vector | Exemplu |
|---|---|---|
| V1 | Acces direct după ID (IDOR) | `GET /api/documents/57`, unde 57 aparține altei organizații |
| V2 | Căutare / listare | `?q=` returnează documente din toate organizațiile. `total` dezvăluie existența lor. |
| V3 | Descărcare fișier | calea pe disc sau ID-ul versiunii ghicit |
| V4 | Export | ZIP-ul include date ale altor organizații |
| V5 | Scriere cu referință străină | document creat într-un folder al altei organizații, partajare către un utilizator străin |
| V6 | Injectare de context | `orgId` trimis în corp, query sau header |
| V7 | Permisiuni învechite | rol sau partajare revocate, dar token-ul vechi încă funcționează |
| V8 | Mesaje de eroare | 403 în loc de 404 confirmă existența resursei |

## 2. Criterii de decizie

1. Siguranță: cât de greu e să introduci o scurgere prin greșeală (de exemplu un `where` uitat).
2. Verificabilitate prin teste automate pe 3 organizații.
3. Compatibilitate cu stack-ul impus (Sequelize + SQLite).
4. Complexitate și timp de implementare pentru o echipă de 3 studenți.
5. Comportament la export, căutare și sarcină.

## 3. Alternative

### A. Schemă comună + `orgId` pe fiecare tabel + filtrare centralizată în repository + chei străine compuse *(propusă)*
- Fiecare tabel de business are `orgId NOT NULL`. Tot accesul la date trece printr-un strat de repository care primește `ctx` și adaugă `orgId`.
- Cheile străine compuse `(orgId, x)` fac **baza de date** să refuze legături între organizații (V5).
- `orgId` vine doar din utilizatorul reîncărcat din DB (V6, V7).
- **Pro:** compatibilă cu SQLite. O singură bază de date, deci căutare, migrări și seed simple. Defensă în două straturi (cod + DB). Ușor de testat.
- **Contra:** citirea depinde de disciplina din cod. Un `Model.findAll()` direct, fără repository, ar scăpa filtrul. Atenuare: test arhitectural care interzice importul modelelor în rute + matricea de teste negative.

### B. Sequelize `defaultScope` / hook-uri `beforeFind` care injectează `orgId`
- Varianta „automată” a lui A: orice `find` primește filtrul din context (de ex. `AsyncLocalStorage`).
- **Pro:** mai greu de uitat la citire.
- **Contra:** `unscoped()`, `sequelize.query` și asocierile `include` pot ocoli filtrul. Contextul implicit e mai greu de urmărit și de explicat. Hook-urile nu acoperă `bulkCreate`/`update` uniform.
- **Folosire:** posibil ca strat suplimentar de siguranță peste A, nu ca mecanism unic.

### C. Un fișier SQLite separat per organizație (database-per-tenant)
- Conexiunea Sequelize se alege după `orgId`.
- **Pro:** izolare fizică foarte puternică. O interogare greșită nu poate atinge alt tenant. Export trivial (fișierul organizației).
- **Contra:** N conexiuni și N migrări. Tabelul de utilizatori pentru login trebuie ținut separat. Complexitate mai mare la seed și teste. Rapoartele globale sunt dificile. Nu se potrivește ușor cu modelele Sequelize definite o singură dată.

### D. PostgreSQL + Row-Level Security (RLS)
- Politici în DB: `USING (org_id = current_setting('app.org_id'))`, setate per tranzacție.
- **Pro:** filtrarea e impusă de DB chiar și pentru interogări scrise greșit. E cea mai puternică garanție la citire.
- **Contra:** **SQLite nu are RLS**, iar PostgreSQL necesită aprobarea titularului și instalare suplimentară. `SET` per tranzacție cu pool-ul Sequelize e delicat. Utilizatorul DB nu trebuie să fie owner/superuser.

### E. Schemă separată per tenant (PostgreSQL schemas)
- Nu se aplică SQLite. Menționată pentru completitudine.

## 4. Comparație

| Criteriu | A | B | C | D |
|---|---|---|---|---|
| Siguranță la citire | Medie (cod + teste) | Medie-ridicată | **Ridicată** | **Ridicată** |
| Siguranță la scriere (legături) | **Ridicată** (FK compuse) | Medie | Ridicată | Ridicată |
| Compatibil SQLite / stack impus | **Da** | Da | Da (cu efort) | Nu (cere aprobare) |
| Complexitate | **Scăzută** | Medie | Ridicată | Medie-ridicată |
| Testabilitate pe 3 organizații | **Simplă** | Simplă | Medie | Simplă |
| Export / căutare | Simple | Simple | Export trivial, căutare per fișier | Simple |

## 5. Decizie propusă

**Alternativa A**, opțional întărită cu un hook de verificare din B (în mod dezvoltare/test, un hook `beforeFind` care aruncă eroare dacă interogarea pe un model de business nu conține `orgId`).

Motivare: este singura care oferă, cu stack-ul impus, **două straturi independente** (filtrare centralizată în cod + constrângeri în DB) la un cost de implementare potrivit. Riscul principal (un filtru uitat la citire) este acoperit sistematic de teste, nu lăsat la noroc.

## 6. Măsuri concrete (mapare pe vectori)

| Vector | Măsură |
|---|---|
| V1, V3 | Repository `findVisibleById(ctx, id)` → 404. Descărcarea se face doar după ID de document + număr de versiune, niciodată după cale. |
| V2 | Listarea și căutarea pornesc mereu din `where: { orgId: ctx.orgId, ...visibleTo(ctx) }`. `total` se calculează pe același filtru. |
| V4 | Exportul folosește același repository scopat. `orgId` nu e parametru al rutei. |
| V5 | Chei străine compuse + verificarea existenței părintelui prin repository (→ 404). |
| V6 | `zod .strip()` elimină `orgId`/`ownerId`/`role` din input. `orgId` vine doar din `req.ctx`. |
| V7 | `authenticate` reîncarcă utilizatorul (rol, `active`) la fiecare cerere. Partajările se citesc la fiecare cerere. |
| V8 | Politica: altă organizație / nevizibil / inexistent → mereu **404**, cu același corp. |

## 7. Verificare (dovezi reproductibile)

Detaliate în `docs/testing.md` §6:
- **Matricea T-*:** citire, scriere, căutare, descărcare, export, partajare și membri, pentru **toate cele 6 perechi ordonate** de organizații `A,B,C`, cu actor membru și admin. Fiecare test verifică răspunsul **și** starea DB.
- **T-DB-01/02:** constrângerile compuse refuză inserări directe între organizații.
- **T-INJ-01:** `orgId` injectat este ignorat.
- **I-SH-02, I-MEM-04/05:** revocarea are efect imediat.
- **Test de completitudine:** fiecare rută cu `:id` apare în matrice. Test arhitectural: rutele nu importă modele.
- **E2E-01 pas 4:** izolarea vizibilă în UI.

**Primul scenariu demonstrabil la M2:** T-READ-01, T-SEARCH-01 și T-EXP-01 rulate pe 3 organizații, cu raport Vitest salvat în `docs/packages/ten/`.

**Dovezi predate:** output `npm test -- tests/tenant` (raport), coverage pentru `repositories/` și `middleware/authenticate.js`, ADR.

## 8. Limite cunoscute (de documentat în ADR)

- Izolarea la **citire** depinde de stratul de repository. O interogare raw scrisă în afara lui nu ar fi filtrată de DB (SQLite nu are RLS). Atenuarea e testul arhitectural + matricea, dar nu e o garanție formală.
- Testele acoperă rutele existente. Rutele noi sunt prinse de testul de completitudine doar dacă folosesc convenția `:id`.
- Fișierele sunt pe același disc, separate pe directoare `<orgId>/`. Izolarea depinde de faptul că API-ul nu primește niciodată căi de la client.
- Reîncărcarea utilizatorului la fiecare cerere adaugă o interogare (cost măsurat în `capacity.md`).
- Nu există izolare de performanță: o organizație foarte activă poate încetini celelalte („noisy neighbour”).
- Emailul este unic **global**, pentru că login-ul nu cere organizația. Un admin care adaugă un email folosit deja în altă organizație primește 409, deci poate afla că emailul are cont undeva, fără să afle unde sau al cui. Alternativa (email unic per organizație) ar cere alegerea organizației la login.
