# personal_budget – felépítés

Belépési pont: `index.html`

A részletes modulrajz az [ARCHITECTURE.md](../ARCHITECTURE.md) fájlban van. Az app-state.js revíziószámmal küld állapotot. A http_api.py ellenőriz, a database.py tranzakcióban ment. A db_backup.py külön SQLite másolatot ellenőriz. Az import előnézete és a mentés külön lépés.

## Megőrzendő működés

Tesztelj elkülönített, mesterséges adatbázissal. Valódi kivonat vagy mentés kiadási csomagba sem kerülhet.
