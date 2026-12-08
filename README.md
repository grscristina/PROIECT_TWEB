# Documente pentru organizații multiple

Aplicație web full-stack în care **organizații independente** își gestionează foldere, documente, versiuni și partajări într-un serviciu comun, **fără acces la datele altor organizații**.

Tehnologii Web 2026–2027 · Tema 5 · Pachete obligatorii: **TEN** (izolare multi-tenant) + **SEC** (OWASP ZAP)

| | |
|---|---|
| Backend | Node.js LTS, Express 5, Sequelize 6 + SQLite (JavaScript, ES modules) |
| Frontend | React 19 + Vite, React Router |
| Teste | Vitest + Supertest + coverage v8, `node:test` (simulator), Playwright (E2E, M3), k6, OWASP ZAP |
| Serviciu extern | Simulator local de scanare antivirus (`simulator/`) |

**Stare:** M1, adică documentație de analiză și design + schelet executabil (health, schemă DB cu constrângeri TEN, mașina de stări, seed, simulator, SPA).

---

## Cerințe preliminare

- **Node.js 24 LTS** (`node --version`; minimum 22), npm 10+
- **Git**
- Opțional: [k6](https://grafana.com/docs/k6/latest/set-up/install-k6/) (test de încărcare), [OWASP ZAP](https://www.zaproxy.org/download/) (pachet SEC)

## Instalare

```powershell
cd server; npm ci; cd ..
cd simulator; npm ci; cd ..
cd client; npm ci; cd ..
```

Configurare (o singură dată):

```powershell
Copy-Item server/.env.example server/.env
```

Apoi completați `JWT_SECRET` în `server/.env` (obligatoriu în producție):

```powershell
node -e "console.log(require('crypto').randomBytes(48).toString('base64url'))"
```

> `sqlite3` folosește un script de instalare care descarcă binarul precompilat. Este aprobat explicit în `server/package.json` (`allowScripts`), necesar cu npm 11+.

## Date demo (seed)

```powershell
cd server; npm run seed
```

Șterge și recreează `server/data.sqlite` și `server/uploads/`, apoi generează date **exclusiv sintetice** (seed fix, rezultat identic la fiecare rulare):
- 3 organizații: `alfa`, `beta`, `gama`
- 12 utilizatori / organizație: `admin1..2@<org>.test` (admin), `member1..10@<org>.test` (member)
- 20 de foldere / organizație, **1.200 de documente** (600 / 360 / 240), ~2.400 de versiuni pe disc, ~640 de partajări

Parola tuturor conturilor demo este valoarea `SEED_PASSWORD` din `server/.env`.

## Rulare în dezvoltare (3 terminale)

```powershell
cd simulator; npm start       # Scanare  http://127.0.0.1:4000
```
```powershell
cd server; npm run dev        # API      http://localhost:3000  (Swagger UI: /api/docs)
```
```powershell
cd client; npm run dev        # SPA      http://localhost:5173  (proxy /api → :3000)
```

> Porniți simulatorul **înaintea** serverului. La pornire, serverul reia scanările rămase `pending`; dacă simulatorul e oprit, ele devin `failed` și un admin trebuie să ceară re-scanarea.

## Rulare în mod producție (demo)

```powershell
cd client; npm run build; cd ..
```
```powershell
cd server; $env:NODE_ENV='production'; npm start
```

Express servește SPA-ul compilat și API-ul pe **http://localhost:3000** (aceeași origine). Swagger UI este dezactivat în producție. `JWT_SECRET` trebuie setat.

## Teste

```powershell
cd server; npm test           # unitate + integrare (bază de date nouă în memorie per fișier)
```
```powershell
cd server; npm run coverage   # statement + branch coverage; eșuează sub 70% / 60%
```
```powershell
cd simulator; npm test
```
```powershell
k6 run -e LEVEL=L1 load/k6-mix.js   # niveluri L1 / L2 / L3 (docs/capacity.md)
```

Raportul HTML de coverage: `server/coverage/index.html`.

## Structura repozitoriului

```
server/      API Express: src/ (app, config, db/migrations, models, middleware, services, routes), scripts/ (migrate, seed), tests/
simulator/   serviciul extern simulat de scanare antivirus
client/      SPA React + Vite
load/        scripturi k6
docs/        documentația cerută (vezi mai jos)
openapi.yaml contractul API (Swagger UI la /api/docs)
```

## Documentație

| Document | Conținut |
|---|---|
| [docs/requirements.md](docs/requirements.md) | actori, roluri, fluxuri cu criterii de acceptare, flux de stări, invariante |
| [docs/architecture.md](docs/architecture.md) | arhitectură, schema DB, API, politici de securitate |
| [docs/testing.md](docs/testing.md) | plan de teste, matricea TEN, teste SEC, coverage, trasabilitate |
| [docs/capacity.md](docs/capacity.md) | model de sarcină, SLO, niveluri de încărcare, estimare capacitate |
| [docs/packages/ten.md](docs/packages/ten.md) | alternative și decizie pentru izolarea multi-tenant |
| [docs/packages/sec.md](docs/packages/sec.md) | plan de evaluare securitate cu OWASP ZAP |
| [docs/adr/](docs/adr/) | decizii arhitecturale (ADR) |
| [docs/ai-usage.md](docs/ai-usage.md) | instrumente AI și cazuri tehnice per student |

## Reguli de lucru în echipă

- Câte o ramură per funcționalitate (`feature/auth`, `feature/tenant-tests`, ...), integrată prin Pull Request revizuit de un coleg.
- Commit-uri mici, cu mesaj clar (`Adaugă testele T-READ pentru documente`). Fiecare membru face commit pentru propria muncă.
- Înainte de push: `npm test` trece în `server/`.
- Fișierul `.env` nu se comite niciodată. Datele de test sunt doar sintetice.
- Scanările de securitate se fac **exclusiv** pe instanța locală proprie.
