# NOCTIS – Personal Finance

Magyar nyelvű pénzügyi dashboard HUF-alapú tranzakciók és megtakarítások nyilvántartására.

## Indítás Windows alatt

1. Töltsd le a repó main ágát (Code → Download ZIP), és csomagold ki egy írható mappába. Az indító Python 3.10-es vagy újabb verziót használ. Ha a Codex Windows-alkalmazás beépített Pythonja elérhető, külön telepítés nélkül is elindul.
2. Kattints duplán a `Start.bat` fájlra. A NOCTIS automatikusan megnyílik az alapértelmezett böngészőben. A korábbi `start-noctis.bat` indító továbbra is használható.
3. Hagyd nyitva az indítóablakot. Ha a böngésző nem nyílt meg automatikusan, nyisd meg a [NOCTIS-t](http://127.0.0.1:8001/). Leállításhoz nyomj Ctrl+C-t az indítóablakban.

Első sikeres indításkor a NOCTIS a saját mappájában létrehozza a `data/noctis.db` fájlt. Ugyanabból a mappából indítva a böngésző vagy a kiszolgáló újraindítása után is ezeket az adatokat használja. A futtatáshoz nincs szükség internetre vagy Python-csomagok telepítésére. A régi, 8000-es címen megnyitott mappalista helyett az indítóablakban kiírt címet használd. Ha a 8001-es port foglalt, állítsd le a korábbi NOCTIS-példányt, vagy telepített Python esetén indítsd másik porton a `py -3 server.py serve --port 8002` paranccsal.

## Korábbi adatok átvitele

Ha a régi NOCTIS-t ugyanabban a böngészőprofilban és pontosan ugyanazon a címen használtad, a még érintetlen SQLite-adatbázisba az első megnyitáskor automatikusan átkerülnek a tranzakciók és a megtakarítások. Az eredeti böngészőadatok megmaradnak. Az ismételt import nem duplikálja és nem állítja vissza a később módosított vagy törölt tételeket.

A böngésző címenként külön tárolja az adatokat. Ha a régi címet másik porttal, `localhost` néven vagy fájlként nyitottad meg, használd a JSON-exportot:

1. A NOCTIS régi verzióját ugyanabban a böngészőprofilban és ugyanazon a címen nyisd meg, ahol eddig használtad. Ha az új verzió már átvette az eredeti címet, előbb állítsd le, és indítsd el a régi verziót az eredeti címen.
2. A Tranzakciók oldalon kattints a **JSON biztonsági mentés** gombra. A letöltött fájl a tranzakciókat és a megtakarításokat is tartalmazza.
3. Az új NOCTIS mappájában, PowerShellben futtasd az alábbi parancsot a saját fájlod elérési útjával. Ha a gépeden a Python a `python` paranccsal érhető el, a `py -3` helyére írd azt.

```powershell
py -3 server.py import-json "C:\Users\neved\Downloads\noctis-backup-2026-12-03.json"
```

Az import csak olyan adatbázisba ír, amelybe még nem mentettél. Indítsd el a NOCTIS-t, és ellenőrizd a tételeket. Őrizd meg az eredeti JSON-fájlt az ellenőrzés végéig. Ha már használtad az új adatbázist, készíts róla mentést, állítsd le az alkalmazást, és az importhoz dolgozz egy külön, frissen kicsomagolt NOCTIS-példányban.

## Mentés és visszaállítás

- A Tranzakciók oldalról továbbra is letölthetsz JSON-exportot.
- A NOCTIS indításkor automatikusan menti a már használt SQLite-adatbázist. Ha a futás alatt változtak az adatok, Ctrl+C-vel leállítva új mentés készül. A parancssori JSON-import után szintén automatikusan létrejön egy mentés. A másolatok a `backups` mappában gyűlnek, és az alkalmazás nem törli őket.
- A NOCTIS mappájában a `py -3 server.py backup` parancs konzisztens SQLite-másolatot készít a `backups` mappa új almappájába. A parancs futó NOCTIS mellett is használható, ellenőrzi a másolat épségét, és kiírja a helyét.
- SQLite-másolat visszaállításához állítsd le a NOCTIS-t, tedd el a jelenlegi `data/noctis.db` fájlt, majd a mentésben lévő `noctis.db` fájlt másold a `data` mappába. Indítsd újra a NOCTIS-t.

A kiszolgáló a gép 127.0.0.1 címén figyel. Az adatbázis és az exportok titkosítatlanok. Az adat- és mentésmappát a Git figyelmen kívül hagyja. A nyilvános repóba ne tölts fel pénzügyi adatokat.

## Funkciók és tesztek

Az áttekintés havi bevételt, kiadást, egyenleget és megtakarítási rátát mutat. A tranzakciók és megtakarítások hozzáadhatók, szerkeszthetők és törölhetők. A banki kivonatok importja tervezett funkció.

```powershell
py -3 -m unittest -v
```
