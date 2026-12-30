# NOCTIS – Personal Finance

[Terv](ROADMAP.md) · [Változások](CHANGELOG.md) · [Felépítés](docs/architecture.md) · [Tesztek](docs/testing.md) · [Kiadás](docs/release.md)

Magyar nyelvű pénzügyi dashboard HUF-alapú tranzakciók és megtakarítások nyilvántartására.

## Indítás Windows alatt

1. Töltsd le a repó main ágát (Code → Download ZIP), és csomagold ki egy írható mappába. Az indító Python 3.10-es vagy újabb verziót használ. Ha a Codex Windows-alkalmazás beépített Pythonja elérhető, külön telepítés nélkül is elindul.
2. Kattints duplán a `Start.bat` fájlra. A NOCTIS automatikusan megnyílik az alapértelmezett böngészőben.
3. Hagyd nyitva az indítóablakot. Ha a böngésző nem nyílt meg automatikusan, nyisd meg a [NOCTIS-t](http://127.0.0.1:8001/). Leállításhoz kattints a NOCTIS **Kilépés** gombjára.

Első sikeres indításkor a NOCTIS a saját mappájában létrehozza a `data/noctis.db` fájlt. Ugyanabból a mappából indítva a böngésző vagy a kiszolgáló újraindítása után is ezeket az adatokat használja. A futtatáshoz nincs szükség internetre vagy Python-csomagok telepítésére. A régi, 8000-es címen megnyitott mappalista helyett az indítóablakban kiírt címet használd. Ha a 8001-es port foglalt, az indító automatikusan szabad portot választ ugyanahhoz az adatbázishoz. Ilyenkor az újonnan megnyitott lapot vagy az indítóablakban kiírt pontos címet használd.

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

## Kategóriák

A **Kategóriák** menüben külön bevételi és kiadási fő- és alkategóriákat hozhatsz létre, saját színnel és ikonnal. A régi tranzakciók kategóriái az első megnyitáskor automatikusan megjelennek. A havi költési diagram a főkategóriák szerint összesít, a tranzakciólistában a teljes kategóriaútvonal látható.

Az archivált kategória korábbi tételei megmaradnak a kimutatásokban. Egy főkategória archiválása az alkategóriáit is elrejti az új tranzakciók választójából. A jelölés törlésével ismét elérhetővé teheted. Szerkesztéskor az adott kategóriához közvetlenül tartozó tranzakciókat egy lépésben átsorolhatod minden hónapra. A JSON-export és az SQLite-mentés a kategóriákat is tartalmazza.

## Sprint 3 – lezárva

2026. december 3-án mind a hat kézi átvételi teszt sikerült. Az ellenőrzés kiterjedt az elhatárolás rögzítésére és előnézetére, a két nézet közötti váltásra évhatáron át, a szerkesztésre és kerekítésre, a frissítés utáni megőrzésre, a törlésre és az egyszeri kiadásokra.

## Sprint 4 – éves áttekintés

Az Áttekintés oszlopai a kiválasztott év rögzített havi kiadását és megtakarítását mutatják. A szaggatott vonal a havi becsléseket jelzi. Az éves végösszeg a grafikon alatt látható. A számítás követi a kimutatás alapját.

## Sprint 5 – CIB Excel-import

A Banki import menüben válassz számlatulajdonost, majd töltsd be a CIB HUF tranzakciós jelentését (.xls). Az előnézetben soronként módosíthatod a besorolást. Az Import mentése gomb a könyvelt és a tisztázandó tételeket együtt menti. A tisztázandó sorokhoz később ugyanitt térhetsz vissza. A feldolgozás helyben fut a mellékelt xlrd 2.0.2 olvasóval.

Az ismételt import ellenőrzése a számlát, a dátumot, a típust, az összeget, a közleményt és az azonos sorok előfordulásszámát használja. Egy korábban kézzel rögzített, azonos dátumú és összegű tételhez az előnézetben kapcsolhatod a banki sort. Ismert saját számláknál a korábban átvezetésként mentett partner számlaszáma alapján jelenik meg a javaslat.

## Funkciók és tesztek

Az áttekintés havi bevételt, kiadást, egyenleget és megtakarítási rátát mutat. A tranzakciók és megtakarítások hozzáadhatók, szerkeszthetők és törölhetők.

```powershell
py -3 -m unittest -v
```

## Sprint 6 – Splitwise-egyeztetés (lezárva)

Az Import és egyeztetés oldalon a Splitwise-egyeztetés a kiválasztott hónap sorait olvassa be a Tomi–Timi csoport HUF-os CSV-exportjából. A program azonos összegű, megfelelő előjelű bankmozgást keres az adott számlán, elsőként legfeljebb három nap eltéréssel. Távolabbi dátumú egyezést kézzel is választhatsz. Több lehetséges párnál kézzel választhatsz. A párok mentés után is módosíthatók. A két import bármelyik sorrendben elvégezhető.

Az Áttekintés alapnézete a **Saját költség**. A Splitwise-vásárlások mentéskor megjelennek a résztvevők tényleges költségrészével. A közös tranzakciólistában vásárlásonként egy sor látszik. A visszafizetések külön elszámolások. A **Pénzforgalom** nézet a könyvelt banki és kézi pénzmozgásokat mutatja.

A Splitwise-importhoz opcionálisan CIB-sort vagy kézzel felvett tranzakciót kapcsolhatsz. A banki import és az új kézi tranzakció felülete is jelzi a lehetséges egyezést. A jóváhagyott kapcsolat a költséget egyszer számolja. Az önálló tételként mentett sorok külön vásárlásokként szerepelnek.

## Sprint 7 – Biztonsági másolat és kilépés (lezárva)

A tranzakciók és importok Mentés gombja azonnal ír az adatbázisba. A **Biztonsági másolat** gomb külön SQLite-másolatot készít a mentett adatokról, ellenőrzi az épségét és megmutatja a fájl helyét.

A **Kilépés** megvárja az aktuális mentést. Függő importnál a **Vissza** gombbal folytathatod a munkát. Az **Elvetés és kilépés** az el nem mentett importmódosításokat eldobja. Ha az adatok változtak a legutóbbi másolat óta, a NOCTIS leállás előtt új másolatot készít. Másolási hiba esetén az alkalmazás nyitva marad. A sikeres leállítás után bezárhatod a böngészőlapot.

A sprintet 2026. december 4-én felhasználói jóváhagyással lezártuk.

## Sprint 8 – Tételes kategórianézet és havi saját költség (lezárva)

Az Áttekintés költési diagramján a színes körcikkre vagy a kategória nevére kattintva megnyílik a havi összeghez tartozó tétellista az alkategóriákkal együtt. A **Vissza** gomb megőrzi a kiválasztott hónapot, profilt és kimutatási alapot.

A **Saját költség** az alapértelmezett nézet. A több hónapra elosztott vásárlásokból az adott hónapra jutó részt számolja, Splitwise-megosztás esetén személyenként. A **Pénzforgalom** a fizetés hónapjában mutatja a könyvelt összeget.

A sprintet 2026. december 4-én felhasználói jóváhagyással lezártuk.

## Sprint 9 – Élelmiszer-megoszlás (lezárva)

Az **Élelmiszer-megoszlás** menüben a nyugtafotóból külső AI-val kiolvasott JSON illeszthető be. Az előnézetben javíthatók a terméknevek, összegek és kategóriák. Mentéskor a tételek összegének egyeznie kell a nyugta végösszegével. Az oldal a kiválasztott hónap kategóriabontását és nyugtáit mutatja. A nyugták a banki és Splitwise-tételektől függetlenül kerülnek az adatbázisba.

A **Mentett nyugták** listában a lenyitott nyugta megerősítés után törölhető. A havi kategóriabontás törléskor azonnal frissül.

A sprintet 2026. december 4-én felhasználói jóváhagyással lezártuk.

## Sprint 10 – Havi PDF-jelentés (lezárva)

Az Áttekintésben válaszd ki a hónapot és a személyt, majd kattints a **Havi PDF exportálása** gombra. A megnyíló nyomtatási ablakban választhatsz nyomtatót vagy a **Mentés PDF-ként** lehetőséget. A **Kategóriabontás a 2. oldalon** a havi kiadásokat is hozzáadja. 48-nál több fő kategóriánál a legkisebb összegek közös sorba kerülnek.

A jelentés a Saját költség alapján mutatja a bevételt, kiadást és megtakarítást, a nettó pénzforgalmat külön feltüntetve. A táblázat és a két grafikon januártól a kiválasztott hónapig mutatja a rögzített összegeket. Az aktuális hónap jelentésén szerepel a hóközi dátum.

A jelentés a kiválasztott profilhoz aktuálisan nyilvántartott megtakarítások összértékét is feltünteti. A PDF nyomtatási képét és a megtakarítási összesítőt a felhasználó 2026. december 5-én ellenőrizte és jóváhagyta.

## Sprint 11 – Részvény- és ETF-árfolyamkövetés (tesztelésre)

A Megtakarítások menüben a kézi eszközök (állampapír, bankszámla stb.) működése változatlan. ETF vagy részvény rögzítésekor a ticker (például VWCE.DE vagy AAPL) és a darabszám megadásával bekapcsolható az automatikus árfolyamkövetés. Az aktuális forintérték opcionális kezdeti érték; nélküle a bekerülési érték vagy 0 Ft jelenik meg az első sikeres lekérésig. A bekerülési érték a teljes pozíció forintban megadott költsége, nem az egy darabra jutó ár. Sikeres lekérés után az érték és az egyszerű, nem realizált eredmény automatikusan számolódik (osztalék, adó és díjak külön elszámolása nélkül).

A Yahoo Finance nem hivatalos napi chart végpontjából a legutóbbi befejezett kereskedési nap nem osztalékkal korrigált záróárát használjuk. Az EKB napi referencia-devizaárfolyamával váltunk forintra; az ár és az FX dátuma eltérhet. Hétvégén és szünnapokon az utolsó elérhető záróár marad. Az árfolyam és a devizaárfolyam dátuma egyaránt látható; az öt naptári napnál régebbi adat jelölést kap. Az EKB által nem jegyzett devizák esetében a kézi érték marad.

A frissítés induláskor és nyitva tartott NOCTIS esetén napváltáskor automatikusan fut, sikeres frissítés után naponta egyszer. A kézi frissítés bármikor újrapróbálható. Bezárt NOCTIS esetén nincs háttérszolgáltatás; következő indításkor frissít. Hálózati hiba vagy lekérési korlátozás esetén a korábbi érték megmarad. Az árfolyamszolgáltató kizárólag a tickert kapja meg, a darabszám és a teljes portfólió a helyi adatbázisban marad. Ingyenes, API-kulcs nélküli megoldás; a Yahoo végpont nem garantált, változhat vagy korlátozható.

Az automatikus tesztek mintaválaszokkal ellenőrzik a záróárat, a devizaváltást, a tört darabszámot, a hibás lekéréskor megőrzött értéket és a SQLite mentést. Az élő adatforrást a fejlesztői sandbox hálózati korlátozásai miatt helyi NOCTIS-futtatással kell ellenőrizni.

### EUR-kötvények

Az Állampapír / kötvény típusnál HUF vagy EUR választható. EUR esetén az euróban nyilvántartott aktuális kötvényértéket kézzel kell megadni (nem a névértéket vagy automatikus kötvényárfolyamot). A forintérték az EKB EUR/HUF referenciaárfolyamával automatikusan számolódik és a napi vagy kézi frissítéskor változik. Az euróérték és annak saját értékelési dátuma nem módosul. Sikertelen lekéréskor a korábbi forintérték megmarad. A korábbi HUF-kötvények változatlanul kézi értékelésűek.

### Megtakarítások időbeli alakulása

A Megtakarítások oldalon a grafikon a nyilvántartott teljes forintérték napi utolsó rögzített állapotát mutatja, Tomi, Timi és Közös nézetben. A 30 nap, 6 hónap, 1 év, 5 év és Összesen időszakok a ténylegesen rögzített adatpontokat szűrik. Az időszak változása az első és utolsó rögzített érték különbsége és – ha a bázis nem nulla – százalékos eltérése; ez nem befektetési hozam, mert a befizetéseket, kivéteket és kézi módosításokat is tartalmazza.

Az előzmények a fejlesztés utáni első megnyitástól gyűlnek, helyi SQLite-táblában. Az alkalmazás megnyitásakor, nyitott alkalmazásnál napváltáskor és mentések után napi pillanatképet rögzítünk; ugyanazon a napon a legutolsó érték felülírja az előzőt. Az alkalmazás bezárt időszakára nincs visszamenőleges becslés. Az érték az utolsó ismert értékelésen alapul, így sikertelen árfolyamlekéréskor a korábbi árfolyam alapján készül. A teljes SQLite biztonsági másolat tartalmazza a grafikont is; a régi formátumú JSON-export csak a jelenlegi adatokat menti.

## Sprint 12 – Technikai refaktorálás

A v1.1.0 funkcióit megtartottuk. A forráskód fő felelősségei külön modulokba kerültek; a Start.bat, a meglévő SQLite-adatbázis és a felhasználói műveletek változatlanok. További részletek, fájltérkép, biztonsági audit és kézi átvételi lista az [ARCHITECTURE.md](ARCHITECTURE.md) fájlban. A fejlesztési irányelvek az [AGENTS.md](AGENTS.md) fájlban találhatók.

A Python egység- és API-tesztek a repository gyökeréből:

```powershell
py -3 -m unittest -v
```

Ha a Python Launcher nem talál telepített Pythont, a Start.bat-hoz hasonlóan a Codex beépített Pythonja is használható:

```powershell
$runtime = Get-ChildItem 'C:/Program Files/WindowsApps/OpenAI.CodexPrimaryRuntime*/dependencies/python/python.exe' -ErrorAction SilentlyContinue | Sort-Object LastWriteTime -Descending | Select-Object -First 1
& $runtime.FullName -m unittest -v
```

A JavaScript-tesztekhez Node.js szükséges:

```powershell
foreach ($test in Get-ChildItem test_*.js) {
    node $test.FullName
    if ($LASTEXITCODE -ne 0) { throw "Sikertelen teszt: $($test.Name)" }
}
```

A tesztek futtatásához nem kell saját pénzügyi adatokat megnyitni vagy az élő árfolyamszolgáltatást elérni.

## Sprint 14 – külön soralapú próba (N01)

A megszokott Start.bat továbbra is az eredeti adatbázist használja. A próba indítása a projekt gyökeréből:

```powershell
py -3 server.py serve --rows --open-browser
```

A próba külön porton nyílik meg, N01 jelöléssel. Első indításkor ellenőrzött mentést készít a data/noctis.db fájlról (ha nincs ilyen, üres mintából indul). A mentés a backups/before-rows mappába kerül. Az új data/noctis-rows.db fájlt csak egyszer hozza létre. A következő indítás a saját változtatásait folytatja. A két adatbázis között nincs automatikus szinkron. A próbában kizárólag tesztadatokkal dolgozz. Az eredeti működéshez állítsd le a próbát és indítsd a Start.bat fájlt. A próbaverzió mentései a backups/rows mappában maradnak, az eredeti indítóval nem kompatibilisek.

Az első betöltés teljes állapotot ad. Mentéskor a böngésző az előző állapothoz képest módosult sorokat és listahosszakat küldi. A meglévő tranzakció egyedi szerkesztése közvetlenül egy sort frissít. Összetett mentésnél a szerver azonos revízióból indul, a teljes eredményt validálja és csak a változásokat írja. Törlés vagy sorrendcsere több sort érinthet. A böngésző még összehasonlítja a teljes listát. Ez a próba nem állítja át az éles rendszert.

## Sprint 15 – Mentések és visszaállítás (N02)

A **Biztonsági másolat** továbbra is egy kattintással ment. A **Mentések és visszaállítás** a megnyitott adatbázishoz tartozó helyi másolatokat mutatja dátummal, típussal és mérettel. Az eredeti és a `--rows` próba mentései külön maradnak.

1. Fejezd be a szerkesztést és az importot, zárd be a többi lapot. Válassz egy mentést.
2. Az **Ellenőrzés és előnézet** megmutatja a tranzakciók és megtakarítások darabszámát és az előzmény napjainak számát. Sérült másolat esetén válassz másikat.
3. A megerősítés mindkét profilra vonatkozik. A program előbb külön mentést készít a jelenlegi állapotról, majd egyetlen adatbázis-műveletben állítja vissza a kiválasztott állapotot. Ha közben változott az adatverzió, frissíts és kezdd újra. Visszavonáshoz válaszd a „Visszaállítás előtti” példányt.

Az automatikus mentés már használt adatbázis indításakor és változás után szabályos kilépéskor készül. Alapból minden mentés megmarad. Az opcionális 5, 10, 30 vagy 60 darabos korlát a következő ellenőrzött automatikus mentésnél érvényesül. Csak az új rendszer által automatikusként jelölt, érvényes példányok törölhetők. A régi, kézi és visszaállítás előtti másolatok megmaradnak. Az új mentésekhez SHA-256 ellenőrzőösszeg készül. A korábbiaknál az adatbázis és az alkalmazás adatainak ellenőrzése elérhető.

A helyi mentéseket külön adathordozóra is érdemes másolni a teljes mentési mappával együtt. A felület működő adatbázist igényel. Sérült fájlt nem javít.

## Sprint 16 – Pénzügyi áttekintés

A Tomi, Timi és Közös nézetben a kiválasztott hónap és az előző öt hónap rögzített bevételeit és kiadásait láthatod. A Saját költség nézet figyelembe veszi a megosztásokat és az elhatárolásokat. A Pénzforgalom a tranzakció dátumát használja. Az oszlopokra mutatva vagy a Tab billentyűvel megjelennek a pontos összegek. A kategóriák továbbra is megnyithatók.

A havi egyenleg a bevétel és kiadás különbsége. Az eszközkártya a kiválasztott profilt követi, de mindig az aktuális nyilvántartott értéket jelzi. A görbe az utolsó hat hónap rögzített napi értékeit mutatja, legalább két adatponttól. A havi összefoglalót a program helyben számolja. Az éves kimutatás és az időszakok összehasonlítása lejjebb található. Nincs új adatbázis-migráció.
