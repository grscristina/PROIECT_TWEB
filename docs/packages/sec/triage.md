# SEC — Trierea alertelor ZAP

Ținta: **exclusiv** instanța locală proprie (`http://localhost:3000`), date sintetice din `npm run seed`.
Rapoarte: `zap-before.html` / `zap-before.json` (scanarea inițială), `zap-after.html` (după remedieri).

## 1. Cum s-a rulat scanarea inițială (baseline, doar pasivă)

**Rulat:** 7 decembrie 2026, ramura `feature/c3-zap-baseline` (cod = `main` după A1).
**Mediu:** Windows 11 Pro, Node 24, ZAP 2.17.1 (Automation Framework, fără interfață), Java 21 (Eclipse Temurin).

1. `cd client` → `npm run build` (Express servește SPA-ul din `client/dist`).
2. `cd server` → `npm run migrate` → `npm run seed`, apoi serverul în **mod producție**:
   `NODE_ENV=production` și un `JWT_SECRET` de minimum 32 de caractere, `node src/index.js`.
3. Scanarea, reproductibilă prin planul `zap-baseline.yaml` (OpenAPI import + spider + scanare pasivă + rapoarte):

   ```
   java -Xmx1g -jar <ZAP>/zap-2.17.1.jar -cmd -dir <folder-setari-zap> -autorun docs/packages/sec/zap-baseline.yaml
   ```

   `-dir` trebuie să fie diferit de folderul de instalare ZAP, altfel ZAP refuză să pornească.
4. Rezultat: `zap-before.html` și `zap-before.json` în acest folder. ZAP a găsit 26 de URL-uri din `openapi.yaml` și 47 prin spider.

Baseline-ul este pasiv: ZAP doar citește răspunsurile, nu trimite atacuri. Cererile de import OpenAPI fără sesiune primesc 401/403, deci nu se modifică date. Scanarea activă autentificată vine la C7.

## 2. Tabelul de triere

Decizie: **Remediat** / **De remediat** / **Fals pozitiv** / **Acceptat** (risc documentat). Fiecare decizie are o justificare și, unde se poate, un test.

| # | Alertă ZAP (ID plugin) | Risc ZAP | URL / exemplu | Analiză (e real? ce impact?) | Decizie | Test / dovadă |
|---|---|---|---|---|---|---|
| 1 | CSP: Wildcard Directive (10055) | Mediu | `GET /`, `/robots.txt` și toate paginile SPA | **Real.** CSP-ul implicit din `helmet` are `font-src 'self' https: data:` și `style-src 'self' https: ...`: orice site `https:` poate furniza fonturi și stiluri. Folosit pentru exfiltrare prin CSS sau pentru a schimba aspectul paginii dacă apare o injecție HTML. Aplicația nu folosește fonturi sau CSS externe. | **De remediat** (C7): `fontSrc: ["'self'"]`, `styleSrc: ["'self'"]` în `helmet` din `server/src/app.js` | S-10 se extinde: CSP fără `https:` |
| 2 | CSP: style-src unsafe-inline (10055) | Mediu | aceleași URL-uri | **Real, risc mic.** `'unsafe-inline'` permite blocuri `<style>` injectate. Build-ul Vite emite CSS într-un fișier separat, iar React setează stilurile prin DOM (neafectat de CSP), deci directiva nu e necesară în producție. Atenție: Swagger UI (doar în dezvoltare) folosește stiluri inline. | **De remediat** (C7): `'unsafe-inline'` scos în producție, păstrat doar pentru `/api/docs` în dezvoltare | S-10 se extinde: CSP fără `unsafe-inline` în producție |
| 3 | Authentication Request Identified (10111) | Informativ | `POST /api/members` (câmpuri `email`, `password`) | Nu e o vulnerabilitate: ZAP a recunoscut un formular cu parolă din `openapi.yaml`. Ruta cere sesiune de admin (A4). | **Fals pozitiv / informativ** | — |
| 4 | Information Disclosure – Suspicious Comments (10027) | Informativ | `/assets/index-*.js` | **Fals pozitiv.** ZAP a găsit cuvântul „db” (`data.db === 'ok'`) în bundle-ul minificat, adică starea bazei de date de pe pagina de start. Vite elimină comentariile la build, iar codul nu conține secrete. | **Fals pozitiv** | build-ul nu conține comentarii |
| 5 | Modern Web Application (10109) | Informativ | `GET /` | Informativ: aplicația e un SPA React. Spider-ul clasic nu execută JavaScript, deci nu vede rutele din React Router. | **Acceptat**. La C7 se adaugă **AJAX spider** și scanarea autentificată. | — |

**Absente (rezultat bun, confirmat și de testele S-10):** lipsă `X-Content-Type-Options`, lipsă anti-clickjacking, `X-Powered-By` prezent, cookie fără `HttpOnly`, erori cu stack trace. ZAP nu a raportat niciuna.

## 3. Ce verifică deja testele automate (nu doar ZAP)

| Test | Ce verifică | Fișier |
|---|---|---|
| S-07 | Cookie `sid`: `HttpOnly`, `SameSite=Lax`, `Secure` în producție | `server/tests/integration/auth.test.js` |
| S-08 | CORS restrâns la originea SPA; POST cross-origin → 403 (CSRF) | `server/tests/security/baseline.test.js` |
| S-09 | Erori 500 fără stack/căi/SQL; JSON invalid → 400; rută API inexistentă → 404 JSON | `server/tests/security/baseline.test.js` |
| S-10 | CSP (`frame-ancestors`, `object-src`), `nosniff`, `X-Frame-Options`, fără `X-Powered-By`, `no-store` | `server/tests/security/baseline.test.js` |
| S-01, S-02, S-05 | IDOR, escaladare de rol, SQL injection în căutare | se adaugă după A4 și B2/B3 |

## 4. Limite

- ZAP nu știe ce document aparține cărei organizații: autorizarea pe obiect se verifică prin matricea TEN și S-01, nu prin scanner.
- Baseline-ul nu trece de login, deci nu acoperă rutele protejate. Scanarea autentificată este la C7.
