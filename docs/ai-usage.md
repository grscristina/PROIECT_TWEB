# Utilizarea instrumentelor AI

> Cerința generală §8: rezumat al instrumentelor + **un caz tehnic semnificativ per student**.
> Nu se cer transcrieri complete. Completați pe parcurs, nu la final.

## 1. Instrumente folosite

| Instrument | Pentru ce | Cine |
|---|---|---|
| | | |

## 2. Reguli de lucru ale echipei

- Fiecare modificare propusă de agent este citită (diff) înainte de commit.
- Nicio modificare nu intră fără teste care trec local (`npm test`).
- Commit-urile sunt făcute de membrul care a verificat modificarea.
- Secretele (`.env`) nu se lipesc niciodată în conversațiile cu agentul.

## 3. Cazuri tehnice (câte unul per student)

### Caz — *nume student*
| | |
|---|---|
| **Cerința** | |
| **Ce a propus agentul** | |
| **Cum am inspectat** | (diff, rulare teste, citire documentație) |
| **Defect / limitare găsită** | |
| **Remediere** | |
| **Rezultat / dovadă** | (test, commit) |

### Exemplu de caz deja întâlnit (M1)
| | |
|---|---|
| **Cerința** | Teste care dovedesc că baza de date refuză valori invalide (CHECK) și duplicate (UNIQUE). |
| **Ce a propus agentul** | Aserțiuni pe clasa erorii Sequelize (`SequelizeUniqueConstraintError`). |
| **Cum am inspectat** | Testele CHECK au eșuat cu „Validation error”. Am citit `node_modules/sequelize/lib/dialects/sqlite/query.js` → `formatError`. |
| **Defect / limitare găsită** | Pe SQLite, Sequelize raportează **și încălcările CHECK ca `UniqueConstraintError`**. Un test „UNIQUE” ar fi trecut chiar dacă eroarea reală era alta. |
| **Remediere** | Aserțiunile verifică mesajul original SQLite (`err.parent.message`: `UNIQUE constraint failed` / `CHECK constraint failed` / `FOREIGN KEY constraint failed`). |
| **Rezultat / dovadă** | `server/tests/integration/schema.test.js`. În M2, `errorHandler` trebuie să mapeze erorile DB după `err.parent.message`, nu după clasă. |

*(Exemplul poate fi preluat și dezvoltat de un membru al echipei, dacă l-a verificat el însuși.)*
