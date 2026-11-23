# Pachet SEC — Evaluare de securitate cu OWASP ZAP

> Etapa: **M1** (plan și alternative) · ADR final: `docs/adr/002-security-assessment.md` (M3)
> Rubrica pachetului: implementare corectă 40% · teste/dovezi reproductibile 30% · alternative și decizie 20% · limite 10%

## 1. Problema și obiectiv

Aplicația gestionează documente ale mai multor organizații și are roluri cu drepturi diferite. Trebuie să demonstrăm, cu dovezi reproductibile, că:
1. vulnerabilitățile detectabile automat au fost **scanate, triate și remediate**;
2. riscurile pe care scannerul **nu** le detectează (autorizare pe obiect, sesiune) sunt verificate prin teste manuale automatizate;
3. remedierile nu regresează (teste de regresie + rescanare).

## 2. Domeniu și autorizare

| | |
|---|---|
| **Ținte permise** | Exclusiv instanța proprie: `http://localhost:3000` (API + build de producție SPA) și `http://localhost:5173` (dev). Simulatorul `:4000` este exclus. |
| **Interzis** | Orice altă gazdă, serviciu public sau instanța altei echipe. |
| **Date** | Doar seed sintetic. Conturi de test din `tests/fixtures`. |
| **Mediu** | `NODE_ENV=production` local, cu bază de date nouă, recreată după scanarea activă (scanarea activă modifică date). |

## 3. Model de amenințări (OWASP Top 10 relevant)

| OWASP | Amenințare în aplicație | Control planificat | Verificare |
|---|---|---|---|
| A01 Broken Access Control | IDOR între organizații și în aceeași organizație; escaladare member → admin | Repository scopat, `visibleTo`, `requireRole`, 404 uniform | Matricea TEN, S-01, S-02 |
| A02 Cryptographic Failures | Parole sau token-uri expuse | bcrypt cost 10, JWT cu secret din `.env`, cookie `Secure` în producție | I-AUTH-01, S-07 |
| A03 Injection | SQL în `q`/`sort`, XSS stocat în metadate | Sequelize parametrizat, listă albă de sortare, React escapează, CSP | S-05, S-06, ZAP activ |
| A04 Insecure Design | Tranziții de stare ocolite, descărcare de fișiere nescanate | Mașină de stări pe server, `SCAN_NOT_CLEAN` | I-WF-*, I-DL-02 |
| A05 Security Misconfiguration | Headere lipsă, `X-Powered-By`, stack trace, CORS `*` | `helmet`, `errorHandler`, CORS restrâns | S-08..S-10, ZAP baseline |
| A07 Identification & Auth Failures | Brute force, sesiune nerevocabilă | Rate limit pe login, reîncărcare user per cerere, expirare 8 h | I-AUTH-03, I-MEM-05 |
| A08 Software & Data Integrity | Fișier malițios încărcat | Scanare externă, `attachment` + `nosniff`, tipuri permise | I-EXT-*, S-04 |
| A10 SSRF | — | API-ul nu primește URL-uri de la utilizator. `SCAN_URL` e fix în config. | Revizuire cod |

## 4. Alternative

### 4.1 Modul de scanare

| Alternativă | Pro | Contra |
|---|---|---|
| **ZAP Baseline** (doar pasiv) | Rapid, sigur, fără efecte asupra datelor | Găsește doar probleme de configurare/headere |
| **ZAP Full / Active scan** neautentificat | Testează injecții | Nu ajunge dincolo de login, deci acoperire foarte mică |
| **ZAP API scan cu `openapi.yaml` + sesiune autentificată** | Acoperă toate endpoint-urile, inclusiv cele protejate | Configurare de context și autentificare. Modifică date. |
| Alt scanner (Burp Community, Nikto) | — | Nu este cerut. Burp Community nu are scanare activă. |

**Propus:** combinație în 3 pași: **Baseline** → **API scan activ autentificat** (contextul ZAP cu cookie de membru `orgA`, apoi de admin) → **spider pe SPA**.

### 4.2 Rularea ZAP

| Alternativă | Pro | Contra |
|---|---|---|
| **ZAP Desktop** | Vizual, ușor de configurat contextul de autentificare, rapoarte HTML | Manual, mai greu de reprodus |
| ZAP Docker (`zaproxy/zap-stable`, `zap-baseline.py`, `zap-api-scan.py`) | Reproductibil prin comandă | Necesită Docker (nu e obligatoriu în proiect) |
| ZAP în GitHub Actions | Automat la fiecare push | Ținta e efemeră în CI. Configurare suplimentară. |

**Propus:** ZAP Desktop pentru explorare și triere. Comenzile exacte și fișierul de context (`docs/packages/sec/context.context`) se salvează pentru reproducere. Docker rămâne opțional dacă e instalat.

### 4.3 Mecanismul de sesiune (decizie arhitecturală)

| Alternativă | Pro | Contra |
|---|---|---|
| **JWT în cookie `HttpOnly` + reîncărcare user din DB** | Inaccesibil din JavaScript (XSS nu-l fură). Revocarea rolului e imediată. Stateless pentru semnătură. | Necesită protecție CSRF. Logout-ul nu invalidează token-ul (doar îl șterge). |
| JWT în `localStorage` + `Authorization: Bearer` | Fără CSRF | Furat la orice XSS. Revocare doar la expirare. |
| Sesiune server (`express-session` cu store în SQLite) | Revocare completă, logout real | Store suplimentar, încă o tabelă și scriere la fiecare cerere |

**Propus:** JWT în cookie `HttpOnly; SameSite=Lax` + verificarea `Origin` la cererile de modificare + reîncărcarea utilizatorului la fiecare cerere (detalii în `architecture.md` §9).

## 5. Proces și livrabile

| Pas | Activitate | Dovadă (în `docs/packages/sec/`) |
|---|---|---|
| 1 | Scanare inițială (baseline + API activ + spider) | `zap-before.html`, `zap-before.json` |
| 2 | Triere: fiecare alertă → *Real / Fals pozitiv / Acceptat* + justificare | `triage.md` (tabelul din `testing.md` §7.2) |
| 3 | Remediere: un commit per remediere, cu ID-ul alertei în mesaj | istoric Git |
| 4 | Test de regresie `S-REG-xx` per alertă reală (eșuează înainte, trece după) | `tests/security/` |
| 5 | Teste manuale automatizate S-01..S-10 | `tests/security/`, raport Vitest |
| 6 | Rescanare după remediere și comparație înainte/după | `zap-after.html`, secțiune în ADR |

**Primul scenariu demonstrabil (M2):** ZAP Baseline pe API + S-01, S-02, S-05 automatizate.

**Remedieri așteptate (ipoteze de verificat la scanare):** CSP lipsă, `X-Powered-By` expus, cookie fără `SameSite`/`Secure`, lipsă `Cache-Control: no-store` pe răspunsuri autentificate, CORS permisiv, erori 500 cu detalii.

## 6. Limite cunoscute

- ZAP **nu înțelege logica de business**. Nu știe că documentul 57 aparține altei organizații. De aceea autorizarea pe obiect e verificată de matricea TEN și S-01, nu de scanner.
- Scanarea activă găsește doar ce poate atinge cu contextul configurat. Endpoint-urile neincluse în `openapi.yaml` nu sunt scanate.
- Falsurile pozitive (de ex. „Timestamp Disclosure”) sunt documentate, nu „reparate”.
- Testele rulează pe `localhost` fără TLS. HSTS și `Secure` sunt verificate prin configurare în mod producție, nu printr-un certificat real.
- Scanarea antivirus este simulată. Nu oferă protecție reală împotriva malware-ului.
- Rate limiting-ul e în memorie, deci se resetează la repornire și nu e partajat între instanțe.
