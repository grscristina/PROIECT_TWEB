# Raport de coverage — M2 (backend și teste)

**Generat:** 8 decembrie 2026, pe `main` la commit `950d575` (după unirea tuturor task-urilor M2: A1–A6, B1–B5).
**Mediu:** Windows 11 Pro, Intel Core Ultra 7 255H, 16 GB RAM, Node.js 24.21, Vitest 5 cu `@vitest/coverage-v8`.
**Raport complet:** [`m2/index.html`](m2/index.html) (deschideți-l în browser) · rezumat text: [`m2/coverage-text.txt`](m2/coverage-text.txt) · date brute: [`m2/coverage-summary.json`](m2/coverage-summary.json).

## 1. Rezultat

| Măsură | Acoperit / total | Procent | Prag propus | |
|---|---:|---:|---:|:-:|
| **Statements** (instrucțiuni) | 727 / 736 | **98,77%** | 70% | ✅ |
| **Branches** (ramuri `if` / `?:` / `??`) | 277 / 289 | **95,84%** | 60% | ✅ |
| Functions | 205 / 206 | 99,51% | 70% | ✅ |
| Lines | 653 / 657 | 99,39% | 70% | ✅ |

Pragurile sunt impuse în `server/vitest.config.js`: `npm run coverage` eșuează dacă oricare scade sub prag.

**Teste rulate:** 810, în 32 de fișiere, toate trec.

| Categorie | Fișiere | Teste | Ce verifică |
|---|---:|---:|---|
| `tests/unit/` | 5 | 104 | reguli de business fără DB: mașina de stări, permisiuni, erori, migrări |
| `tests/integration/` | 14 | 339 | API + bază de date prin Supertest: fluxurile UC-01..UC-10, validări, coduri de eroare |
| `tests/tenant/` | 10 | 302 | pachetul **TEN**: citire / scriere / căutare / export între organizații, pe toate cele 6 perechi, plus testul de arhitectură |
| `tests/security/` | 3 | 65 | pachetul **SEC**: S-01 (IDOR), S-05 (SQL injection), S-08..S-10 (CORS, erori, headere) |

## 2. Ce nu este acoperit și de ce

Doar 8 fișiere din 40 au sub 100%. Toate liniile neacoperite sunt ramuri defensive, nu logică de business:

| Fișier | Linii | Ce nu e acoperit | Risc |
|---|---|---|---|
| `middleware/upload.js` | 21, 51 | eroare la crearea directorului de upload (disc plin / fără drepturi); eroare multer necunoscută care nu e de tip `MulterError` | Scăzut: ambele ajung la handlerul central → 500 fără detalii |
| `models/index.js` | 84–87 | `tags` lipsă (`null`) în citire / scriere: coloana are `DEFAULT '[]'`, deci nu apare în practică | Scăzut |
| `repositories/documentRepo.js` | 101 | coloană de sortare nepermisă ajunsă în repository: ruta o oprește înainte (zod, 400) | Scăzut: a doua barieră, prima e testată în I-LIST-04 și S-05 |
| `repositories/versionRepo.js` | 56 | `latest` lipsă la versiune nouă: orice document are cel puțin v1 | Scăzut |
| `services/documentService.js` | 37 | eroare neașteptată (non-`AppError`) din mașina de stări în calculul butoanelor permise | Scăzut |
| `services/folderService.js` | 45, 57 | folder șters de alt utilizator între verificare și redenumire / ștergere (cursă) | Mediu: nu există test de concurență pe foldere |
| `services/scanner.js` | 16 | funcția implicită de logare a erorilor (testele injectează una proprie) | Scăzut |
| `services/storage.js` | 37 | nume de fișier format doar din puncte (`...`) → devine `fisier` | Scăzut, dar e caz de securitate: de adăugat la S-03 |

## 3. Excluderi (justificate, docs/testing.md §9)

| Exclus | Motiv |
|---|---|
| `server/src/index.js` | doar pornește serverul; aplicația se testează prin `createApp()` |
| `server/src/config/**` | citirea variabilelor de mediu |
| `server/scripts/**` (migrate, seed) | unelte de dezvoltare, în afara `src/` |
| `simulator/` | serviciul de scanare simulat; are testele lui (`node:test`) și e folosit în testele I-EXT |
| `client/` | frontendul nu intră în pragul backend; se verifică prin testul E2E (M3) |
| `node_modules/`, migrări SQL | cod generat sau dependențe |

## 4. Ce NU dovedește acest coverage

- **98% coverage nu înseamnă 98% corectitudine.** Măsoară ce linii s-au executat, nu dacă rezultatul a fost verificat. De aceea testele TEN verifică explicit **și răspunsul HTTP, și starea din DB** după fiecare atac.
- **Concurența** (două cereri simultane pe același document sau folder) e testată doar parțial: I-WF-06 și `writeTransaction.test.js`. Linia 45/57 din `folderService.js` arată un caz rămas.
- **Frontendul** (React) nu are încă teste automate; vine testul E2E cu Playwright la M3 (C6).
- **Securitatea** dincolo de testele S-* depinde de scanarea ZAP completă (C7) și de testele manuale.

Lista completă de lacune și riscuri se completează la M3 în `docs/testing.md` §13 (B7).

## 5. Reproducere

```
cd server
npm ci
npm run coverage
```

Raportul nou apare în `server/coverage/` (ignorat de Git). Pentru o predare, se copiază în `docs/coverage/<etapă>/`, ca aici.
