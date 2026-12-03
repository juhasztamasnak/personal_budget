# NOCTIS – Personal Finance

Magyar nyelvű pénzügyi dashboard HUF-alapú tranzakciók és megtakarítások nyilvántartására.

## Indítás Windows alatt

1. Telepítsd a Python 3.10-es vagy újabb verzióját. Ezután töltsd le a repó main ágát (Code → Download ZIP), és csomagold ki egy írható mappába.
2. Kattints duplán a `start-noctis.bat` fájlra.
3. Hagyd nyitva az indítóablakot, és nyisd meg a böngészőben a [NOCTIS-t](http://127.0.0.1:8000/). Leállításhoz nyomj Ctrl+C-t az indítóablakban.

Első sikeres indításkor a NOCTIS a saját mappájában létrehozza a `data/noctis.db` fájlt. Ugyanabból a mappából indítva a böngésző vagy a kiszolgáló újraindítása után is ezeket az adatokat használja. A futtatáshoz nincs szükség internetre vagy Python-csomagok telepítésére. Ha foglalt a 8000-es port, futtasd a `py -3 server.py serve --port 8001` parancsot, és nyisd meg a megjelenített címet.

## Korábbi adatok átvitele

1. A NOCTIS régi verzióját ugyanabban a böngészőprofilban és ugyanazon a címen nyisd meg, ahol eddig használtad. Ha az új verzió már átvette az eredeti címet, előbb állítsd le, és indítsd el a régi verziót az eredeti címen.
2. A Tranzakciók oldalon kattints a **JSON biztonsági mentés** gombra. A letöltött fájl a tranzakciókat és a megtakarításokat is tartalmazza.
3. Az új NOCTIS mappájában, PowerShellben futtasd az alábbi parancsot a saját fájlod elérési útjával. Ha a gépeden a Python a `python` paranccsal érhető el, a `py -3` helyére írd azt.

```powershell
py -3 server.py import-json "C:\Users\neved\Downloads\noctis-backup-2026-12-03.json"
```

Az import csak olyan adatbázisba ír, amelybe még nem mentettél. Indítsd el a NOCTIS-t, és ellenőrizd a tételeket. Őrizd meg az eredeti JSON-fájlt az ellenőrzés végéig. Ha már használtad az új adatbázist, készíts róla mentést, állítsd le az alkalmazást, és az importhoz dolgozz egy külön, frissen kicsomagolt NOCTIS-példányban.

## Mentés és visszaállítás

- A Tranzakciók oldalról továbbra is letölthetsz JSON-exportot.
- A NOCTIS mappájában a `py -3 server.py backup` parancs konzisztens SQLite-másolatot készít a `backups` mappa új almappájába. A parancs futó NOCTIS mellett is használható, ellenőrzi a másolat épségét, és kiírja a helyét.
- SQLite-másolat visszaállításához állítsd le a NOCTIS-t, tedd el a jelenlegi `data/noctis.db` fájlt, majd a mentésben lévő `noctis.db` fájlt másold a `data` mappába. Indítsd újra a NOCTIS-t.

A kiszolgáló a gép 127.0.0.1 címén figyel. Az adatbázis és az exportok titkosítatlanok. Az adat- és mentésmappát a Git figyelmen kívül hagyja. A nyilvános repóba ne tölts fel pénzügyi adatokat.

## Funkciók és tesztek

Az áttekintés havi bevételt, kiadást, egyenleget és megtakarítási rátát mutat. A tranzakciók és megtakarítások hozzáadhatók, szerkeszthetők és törölhetők. A banki kivonatok importja tervezett funkció.

```powershell
py -3 -m unittest -v
```
