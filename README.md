# NOCTIS – Personal Finance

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
