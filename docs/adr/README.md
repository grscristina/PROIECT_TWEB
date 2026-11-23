# Architecture Decision Records

Câte un ADR scurt (≈ 1 pagină) pentru fiecare pachet obligatoriu (cerința generală §7).
Alternativele analizate în M1 sunt în `docs/packages/`. ADR-ul final se scrie în M3, cu rezultatele testelor.

| Nr. | Titlu | Pachet | Stare |
|---|---|---|---|
| 001 | Izolarea datelor între organizații | TEN | propus (vezi `docs/packages/ten.md`) |
| 002 | Evaluarea securității cu OWASP ZAP și sesiunea | SEC | propus (vezi `docs/packages/sec.md`) |

## Șablon

```markdown
# ADR-00X — <titlu>

- **Stare:** propus | acceptat | înlocuit de ADR-00Y
- **Data:** AAAA-LL-ZZ
- **Pachet:** TEN | SEC

## Problema
Ce trebuie decis și de ce contează (1–3 paragrafe).

## Alternative
| Alternativă | Pro | Contra |
|---|---|---|

## Decizia
Ce am ales și motivul principal.

## Experiment / test
Ce teste sau măsurători dovedesc decizia (cu legături la fișiere și rezultate).

## Limite și consecințe
Ce nu acoperă decizia, riscuri rămase, ce s-ar schimba la scară mai mare.
```
