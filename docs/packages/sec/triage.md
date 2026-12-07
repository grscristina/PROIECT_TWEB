# SEC — Trierea alertelor ZAP

Ținta: **exclusiv** instanța locală proprie (`http://localhost:3000`), date sintetice din `npm run seed`.
Rapoarte: `zap-before.html` / `zap-before.json` (scanarea inițială), `zap-after.html` (după remedieri).

## 1. Cum s-a rulat scanarea inițială (baseline, doar pasivă)

Mediu: Windows 11, Node 24, ZAP Desktop (versiunea se notează aici: `____`).

1. `cd client` → `npm run build` (Express servește SPA-ul din `client/dist`).
2. `cd server` → `npm run migrate` → `npm run seed` → `NODE_ENV=production` + `npm start`
   (sau `npm run dev`; se notează care).
3. ZAP Desktop → **Automated Scan** → URL `http://localhost:3000` → doar *traditional spider*, **fără „attack”**.
   Apoi **Import → OpenAPI** cu `openapi.yaml`, server `http://localhost:3000`, ca ZAP să vadă toate rutele `/api`.
4. **Report → Generate Report** → `Traditional HTML` → `docs/packages/sec/zap-before.html`
   și `Traditional JSON` → `zap-before.json`.

Baseline-ul este pasiv: ZAP doar citește răspunsurile, nu modifică date. Scanarea activă autentificată vine la C7.

## 2. Tabelul de triere

Decizie: **Remediat** / **De remediat** / **Fals pozitiv** / **Acceptat** (risc documentat). Fiecare decizie are o justificare și, unde se poate, un test.

| # | Alertă ZAP (ID plugin) | Risc ZAP | URL / exemplu | Analiză (e real? ce impact?) | Decizie | Test / dovadă |
|---|---|---|---|---|---|---|
| 1 | | | | | | |
| 2 | | | | | | |
| 3 | | | | | | |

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
