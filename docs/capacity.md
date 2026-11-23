# Capacitate și performanță — model de sarcină

> Etapa: **M1** (model și obiective) · rezultate completate la M3 · Cerința generală §5 (bază obligatorie; SCL nu este pachet asignat)

## 1. Model de date (volum)

| Entitate | Volum seed demo | Observații |
|---|---|---|
| Organizații | 3 | `orgA`, `orgB`, `orgC` |
| Utilizatori | 36 (12 / organizație: 2 admin + 10 membri) | parolă comună de test din `.env.example` |
| Foldere | ~60 (≈ 20 / organizație, 2 niveluri) | |
| Documente | **1.200** (≈ 400 / organizație, distribuție inegală 50/30/20%) | distribuția inegală testează izolarea la volume diferite |
| Versiuni | 2.415 (1–3 / document) | 93,5% `clean`, 2,7% `pending`, 1,9% `failed`, 1,8% `infected`. Doar documentele `draft`/`rejected` au ultima versiune nescanată. |
| Partajări | 638 | |
| Fișiere | 1–50 KB, `.txt` generate | ~59 MB total pe disc |
| Stări documente | țintă 40/15/30/5/10%. Obținut: 468 draft, 184 in_review, 374 approved, 62 rejected, 112 archived | |

Seed reproductibil: `npm run seed` cu `faker.seed(42)` și o dată de referință fixă. Cifrele de mai sus sunt cele generate efectiv (~16 s).

## 2. Model de trafic

**Utilizatori simultani țintă:** **50** (≈ 1/3 din totalul potențial al unei platforme de 3 organizații mici, plus marjă).

**Profilul unui utilizator virtual (k6):** login o singură dată (în `setup`), apoi un ciclu cu pauză de gândire de 1–3 s între acțiuni.

| Operație | Endpoint | Pondere |
|---|---|---|
| Listare / căutare cu filtre și paginare | `GET /api/documents?...` | 40% |
| Detaliu document | `GET /api/documents/:id` | 25% |
| Istoric versiuni | `GET /api/documents/:id/versions` | 10% |
| Descărcare | `GET /api/documents/:id/versions/:n/download` | 15% |
| Upload versiune nouă (fișier 20 KB) | `POST /api/documents/:id/versions` | 7% |
| Tranziție de stare | `POST /api/documents/:id/transitions` | 3% |

Raport citire:scriere ≈ **90:10**. Utilizatorii sunt distribuiți pe cele 3 organizații proporțional cu volumul de date.

## 3. Obiective de serviciu (SLO)

| Metrică | Obiectiv la nivelul țintă (50 VU) |
|---|---|
| p95 latență citiri (listare, detaliu, versiuni) | **< 300 ms** |
| p95 latență descărcare | **< 500 ms** |
| p95 latență scrieri (upload, tranziție) | **< 1000 ms** |
| Rata erorilor (`http_req_failed`, exclusiv 409 așteptate) | **< 1%** |
| Corectitudine | 100% `checks` (status așteptat + niciun item din altă organizație în răspunsuri) |

Pragurile sunt codificate în `thresholds` din `load/k6-mix.js`, deci rularea eșuează dacă nu sunt atinse.

## 4. Niveluri de încărcare

| Nivel | VU | Durată | Scop |
|---|---|---|---|
| L1 — ușor | 10 | 30 s rampă + 2 min | linia de bază |
| L2 — țintă | 50 | 30 s rampă + 2 min | verificarea SLO |
| L3 — ridicat | 100 | 30 s rampă + 2 min | 2× ținta: unde apar degradarea și erorile |

Rulare: `k6 run -e LEVEL=L2 load/k6-mix.js`, pe **build de producție** (`NODE_ENV=production`), cu baza de date proaspăt populată, pe aceeași mașină (k6 și serverul pe aceeași mașină, documentat ca limitare). Fiecare nivel se rulează de **3 ori**. Se raportează mediana.

## 5. Mediul de test (de completat)

| Câmp | Valoare |
|---|---|
| CPU / nuclee | |
| RAM | |
| Disc (SSD/HDD) | |
| OS | |
| Node.js | |
| k6 | |
| Commit testat | |

Conform specificației, **nu se compară RPS între calculatoare diferite**. Toate măsurătorile se fac pe aceeași mașină.

## 6. Rezultate (de completat la M3)

| Nivel | Throughput (req/s) | p50 (ms) | p95 citiri (ms) | p95 scrieri (ms) | Erori % | CPU proces % | RAM proces (MB) | SLO atins? |
|---|---|---|---|---|---|---|---|---|
| L1 (10) | | | | | | | | |
| L2 (50) | | | | | | | | |
| L3 (100) | | | | | | | | |

CPU și RAM: Task Manager / `Get-Process node` în timpul rulării, sau `process.cpuUsage()` și `process.memoryUsage()` expuse temporar într-un log la 5 s.

## 7. Metoda de estimare a capacității

1. **Capacitatea susținută** = cel mai mare nivel la care toate SLO-urile sunt respectate.
2. Dacă L2 trece și L3 nu, se poate rula un nivel intermediar (ex. 75 VU) pentru a restrânge intervalul.
3. Relația cu utilizatori reali (legea lui Little): `utilizatori ≈ throughput × (timp răspuns + timp de gândire)`. Cu timp de gândire mediu de 2 s, un throughput de X req/s susține aproximativ `2 × X` utilizatori activi.
4. Concluzie formulată ca: *„Pe mediul descris, sistemul susține ~N utilizatori simultani cu profilul de mai sus, cu p95 < 300 ms la citiri. Factorul limitativ este ...”*

## 8. Blocaje probabile (ipoteze de confirmat)

| Ipoteză | De ce | Cum se observă | Atenuare posibilă (nu obligatorie, SCL neasignat) |
|---|---|---|---|
| **SQLite are un singur scriitor** | upload-urile și tranzițiile se serializează. `SQLITE_BUSY` sub concurență. | p95 scrieri crește mult la L3. Erori 500/`SQLITE_BUSY`. | WAL + `busy_timeout` (deja planificate), tranzacții scurte |
| Căutare `LIKE '%q%'` | nu folosește index, scanează documentele organizației | p95 listare crește cu volumul | FTS5, filtrare mai întâi pe indexul `(orgId, ...)` |
| Reîncărcare utilizator la fiecare cerere (INV-04) | +1 interogare per cerere | diferență măsurabilă cu/fără | cache foarte scurt (cu impact documentat asupra revocării) |
| I/O disc la descărcare/upload | fișiere citite și scrise de pe disc | latență descărcare | stream (`res.download` folosește deja stream) |
| bcrypt la login | CPU-intensiv (~50–100 ms) | doar în `setup`. Un test separat de login ar arăta saturarea CPU. | rate limiting (deja prezent) |

Scanarea antivirus **nu** este pe calea critică a cererii (rulează asincron după 201), deci nu influențează latența upload-ului.

## 9. Limitări ale experimentului

- k6 și serverul pe aceeași mașină concurează pentru CPU. Rezultatele sunt o limită inferioară.
- Fișierele de test sunt mici (20 KB). Fișierele mari ar muta blocajul spre disc și rețea.
- Fără rețea reală (localhost). Latența de rețea nu e inclusă.
- Rate limiting-ul pe login e dezactivat doar pentru IP-ul de test (`RATE_LIMIT_SKIP_LOCAL=true`, exclusiv în mediul de încărcare), altfel `setup` ar fi blocat.
