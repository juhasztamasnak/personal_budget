# NOCTIS – architektúra és technikai audit

## Sprint 12

Cél: a v1.1.0 funkcióinak és adatainak megőrzése, a kód átláthatóságának, tesztelhetőségének és a helyi HTTP-szerver védelmének javítása. Az átalakítás nem igényel új függőséget, adatbázis-migrációt vagy felhasználói konfigurációt.

## Modulok

| Fájl | Felelősség |
|---|---|
| Start.bat, server.py | Windows indítás, parancssor, portválasztás, leállítás |
| config.py | Helyi elérési utak, alapport, kérésméretkorlát |
| http_api.py | HTTP-kérések, statikus fájlok engedélyezőlistája, útvonalak, írási zár, leállítás |
| database.py | SQLite-olvasás és -írás, revision ellenőrzés, régi JSON-import, napi megtakarítási pillanatképek |
| db_backup.py | Konzisztens SQLite-másolat és integritás-ellenőrzés |
| validation.py | Mentett adatok és JSON-export ellenőrzése |
| schema.sql | Meglévő SQLite-séma, változatlan |
| categories.py | Kategóriakatalógus és régi kategóriák hozzárendelése |
| cib_import.py, splitwise_import.py | Banki és Splitwise-fájlok feldolgozása |
| market_prices.py | Árfolyamok és EUR/HUF konverzió |
| index.html, styles.css | Felület szerkezete és stílusa |
| budget-calculations.js | Profilok, elhatárolások, havi összegek, éves előrejelzések, közös összesítés |
| app-state.js | Böngészőállapot, betöltés, szerveroldali revision, mentés |
| dashboard-ui.js | Áttekintés, grafikonok, kategóriabontás, tranzakciótábla |
| app-ui.js | Navigáció, tranzakció- és eszközűrlap, JSON-export |
| session-ui.js | Mentés és biztonságos kilépés kezelőfelülete |
| category-ui.js, bank-ui.js, splitwise-ui.js, receipt-ui.js | Kategóriák, importálás, egyeztetés és nyugták |
| monthly-report.js | Havi jelentés és nyomtatási nézet |
| investment-ui.js, savings-history.js | Megtakarítások, árfolyamfrissítés, értéktörténet |
| boot.js | Betöltés indítása a többi script után |

A klasszikus böngésző-scriptek sorrendjét az index.html határozza meg. Közös segédfüggvények és a state változó miatt fontos a sorrend; a boot.js mindig utolsó. Nem kell bundler vagy build lépés.

## Adatút

    Start.bat -> server.py -> http_api.py
                               |
                         validation.py
                               |
                          database.py -> data/noctis.db
                               |
                          db_backup.py -> backups/

    index.html -> JS modulok -> /api/catalog-state -> böngészőállapot
                               /api/state PUT     -> validáció + revision ellenőrzés
                               /api/...           -> célzott import, árfolyam, történet és mentés

A revision megakadályozza, hogy két megnyitott példány észrevétlenül felülírja egymás módosításait. A schema és a JSON-struktúra változatlan. SQLite-másolat továbbra is tartalmazza a megtakarítási előzményeket; a JSON-export a jelenlegi adatokat menti.

## Audit – elvégzett javítások

- Az index.html-ből külön fájlba került a CSS és a JavaScript kód. A CSS formázása olvashatóbbá vált, a külső szkriptek sorrendje megmaradt.
- A korábbi server.py feladatait elkülönített modulok végzik. A parancssor és a Start.bat használata változatlan.
- Az elhatárolás, éves előrejelzés és profilkezelés DOM-független; új regressziós tesztek fedik le az évváltást, kerekítést, a 60 000 Ft négy hónapra osztását, a pótolt fizetést és a közös összesítést.
- A tranzakciós űrlap korábbi általános mentőfüggvényéből eltávolítottuk a soha nem használt eszközmentési elágazást (az eszközöket a saveAsset már külön kezeli). A gyökérkategória-térképet egy renderelésen belül csak egyszer hozzuk létre.
- A kiszolgáló a meglévő loopback/Host/Origin védelem mellett elutasítja a más eredetű böngészős API-hívásokat a Sec-Fetch-Site fejléc alapján. Az olvasható útvonalak explicit listán szerepelnek.
- A HTML Content Security Policy tiltja az inline szkripteket és a külső kódot, a keretekbe ágyazást és a külső kapcsolatokat. A PDF előnézet nyomtatógombjának eseménykezelése ezért külön JS-kódból történik. Az inline stílusokat a jelenlegi felület használja, ezért azok engedélyezettek.
- Az elutasított kérés kis méretű törzsét korlátozottan elolvassuk, hogy Windows alatt a kliens megkaphassa a hibaválaszt. A hiányos kérést elutasítjuk. A hibás Splitwise CSV-fejléc 400-as választ eredményez.
- A tesztek kizárólag mintákat és ideiglenes adatbázisokat használnak.

## Ismert korlátok és későbbi lehetőségek

- A SQLite-fájl, a helyi másolatok és exportok titkosítatlanok. Nincs felhasználói hitelesítés: az alkalmazást kizárólag a saját gépen, loopback címen való használatra terveztük. A gép más helyi folyamatai hozzáférhetnek. A védelem nem helyettesít egy teljes biztonsági auditot.
- A budget tábla továbbra is JSON-állapotot tárol, revision ellenőrzéssel. A normalizált tranzakciós táblákra migrálás most indokolatlanul megnövelné a kockázatot.
- A frontend modulok között továbbra is közös globális állapot és klasszikus script-sorrend van. A későbbi nagyobb fejlesztés során ES-modulokra és elkülönített komponensekre váltás tovább javíthatja ezt. A régebbi feature-fájlok és a hosszú HTML-sablonok további formázását csak változó funkciók mellett érdemes elvégezni.
- A Yahoo Finance nem hivatalos árfolyamvégpontja változhat. Az alkalmazás megőrzi a korábbi ismert értéket frissítési hiba esetén. A megtakarítási grafikon az állomány forintértékét mutatja, nem befizetésektől független hozamot.
- A böngésző nélküli ellenőrzések nem tudják garantálni a megjelenés vagy a felugró nyomtatási nézet hibátlanságát. A tényleges PDF-nyomtatás és a vizuális átvétel kézi ellenőrzést igényel.

## Átvételi ellenőrzés

1. Indítsd újra a NOCTIS-t a Start.bat fájllal. A régi futó szerver nem ismeri az új fájlútvonalakat.
2. Ellenőrizd az áttekintést mindhárom profilban, saját költség és pénzforgalom nézetben.
3. Ellenőrizz egy elhatárolt tranzakciót, a kategória részletezőt és a meglévő éves grafikont.
4. Nyisd meg az import, élelmiszer-megoszlás és megtakarítások oldalakat. Ellenőrizd az EUR-kötvényt, az árfolyamfrissítés állapotát és az előzménygrafikont, ha vannak ilyen tételeid.
5. Nyisd meg a havi PDF előnézetét és ellenőrizd a nyomtatás gombot, majd a Biztonsági másolat és Kilépés funkciót.
6. Az esetleges próbabejegyzéseket külön tesztadatbázisban végezd, vagy a felület normál műveleteivel távolítsd el.
