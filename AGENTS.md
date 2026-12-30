# NOCTIS – fejlesztési irányelvek

## Projekt

A NOCTIS egy magyar nyelvű, helyben futó, kétprofilos személyes pénzügyi alkalmazás. Az indítási pont a Start.bat, a Python 3.10+ szerver csak a 127.0.0.1 címen figyel. A frontend natív HTML/CSS/JavaScript, a perzisztencia SQLite. A rendszer használatához nincs szükség fizetős szolgáltatásra vagy további telepítendő Python-csomagra.

## Fejlesztés

- A funkciókat külön sprintágon fejleszd. A felhasználó jóváhagyása (/accepted) után kerüljenek a main ágba.
- A meglévő kezelőfelületet, pénzügyi definíciókat és adatbázis-formátumot őrizd meg, kivéve kifejezett változtatási igény esetén.
- Az új pénzügyi számításokat lehetőség szerint DOM- és hálózatfüggetlen függvényben írd meg, és adj hozzá ellenőrizhető példákat.
- A szerver, a validáció, az adatbázis és az automatikus mentések felelősségei maradjanak külön. A részletes fájltérképet az ARCHITECTURE.md tartalmazza.
- HTML-be illesztett felhasználói vagy importált szöveget escape-elj. A statikus kiszolgálást explicit engedélyezőlistán tartsd. Külső adatforrásra csak a szükséges lekérdezési paraméterek kerüljenek.
- A data/ és backups/ mappákat, valódi banki kivonatokat, nyugtákat és pénzügyi exportokat ne committáld. Tesztben használj ideiglenes adatbázist és mesterséges adatokat. Éles adatbázis-szerkezet változásakor gondoskodj a visszaállításról és a kompatibilitási tesztről.
- A meglévő Python- és JavaScript-teszteket futtasd, a változás érintette részeket bővítsd tesztesetekkel. Ha az élő böngészős vagy hálózati ellenőrzés nem sikerül, jelezd a felhasználónak.
- Az átadásnál foglald össze a módosított viselkedést, a teszteredményeket, a korlátokat és az esetleges kézi átvételi lépéseket.

## Ellenőrzés

PowerShell a repository gyökérmappájában:

    py -3 -m unittest -v
    foreach ($test in Get-ChildItem test_*.js) { node $test.FullName; if ($LASTEXITCODE -ne 0) { throw "Sikertelen teszt: $($test.Name)" } }

Ha csak a Codex beépített Pythonja érhető el, a README-ben lévő alternatív parancsot használd.

## Átvételi rend

Tesztelj elkülönített, mesterséges adatbázissal. Valódi kivonat vagy mentés kiadási csomagba sem kerülhet.

- A ROADMAP.md döntései szerint dolgozz külön ágon. Halasztott vagy elutasított feladatot csak új döntéssel nyiss meg.
- Arculatváltás előtt mutass látványtervet. A működő változat maradjon elérhető a main ágon.
- Kövesd a docs/testing.md lépéseit. Külön jelöld, amit csak eszközön vagy felhőben lehetett volna ellenőrizni.
- A /accepted csak a kipróbált változás beolvasztását és a tiszta helyi main szinkronját jelenti. Meglévő helyi módosítást ne írj felül.
- Kiadást csak /release vagy /release vX.Y.Z kérésre készíts a docs/release.md alapján. Fizetős hanggeneráláshoz külön engedély kell.
