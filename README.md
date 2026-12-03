# NOCTIS – Personal Finance (cloud database)

Magyar nyelvű, HUF-alapú neo-noir pénzügyi dashboard. Ez a branch Supabase/PostgreSQL adatbázist használ. A main branch a korábbi verzió, amíg az új konfiguráció nincs tesztelve.

## Egyszeri konfiguráció

1. Hozz létre egy saját projektet a https://supabase.com/dashboard oldalon, lehetőleg EU régióban.
2. A projekt SQL Editor felületén futtasd a `supabase/schema.sql` teljes tartalmát. A táblát ne tedd nyilvánosan írhatóvá vagy olvashatóvá.
3. Authentication → Users: hozd létre a saját felhasználódat e-mail címmel és erős, egyedi jelszóval. A privát alkalmazáshoz kapcsold ki a nyilvános regisztrációt az Auth beállításokban.
4. A projekt Connect / API Keys részében keresd meg a projekt HTTPS URL-jét (https://<project-ref>.supabase.co) és a **publishable** (sb_publishable_...) kulcsot.
5. A `config.js` fájlban töltsd ki a két mezőt. Titkos (sb_secret_...), service_role kulcsot, adatbázisjelszót és felhasználói jelszót soha ne tegyél a frontendbe vagy GitHubra.
6. Töltsd le a cloud-database branch fájljait; a mappában futtasd a `python -m http.server 8000 --bind 127.0.0.1` parancsot. Nyisd meg a http://127.0.0.1:8000 címet. Bejelentkezés szükséges. Távoli használathoz a statikus frontendet HTTPS-en kell publikálni.

## Adattárolás

- A pénzügyi adatok a PostgreSQL budget_state táblában, felhasználónként egy JSONB dokumentumban tárolódnak. Ez MVP-megoldás; később külön tranzakció- és számlatáblákra migrálható.
- A Row Level Security csak a bejelentkezett tulajdonosnak ad hozzáférést. A publishable kulcs nem jogosít önmagában pénzügyi adatok olvasására.
- A kliens nem használ localStorage-t vagy sessionStorage-t. Az adatok és az auth tokenek kizárólag memóriában vannak a böngészőben, amíg az oldal nyitva van. Újratöltéskor újra be kell jelentkezni.
- A mentés csak sikeres adatbázis-válasz után módosítja a dashboardot; az optimista revíziószám megakadályozza, hogy két kliens csendben felülírja egymás mentését. Hiba esetén frissítés szükséges.
- Internetkapcsolat szükséges. Nincs automatikus valós idejű szinkron, az adatok belépéskor és az Adatok frissítése gombbal olvashatók újra. A szolgáltatói tárolás nem jelent automatikus, független biztonsági mentést.

## Régi adatok átvitele

1. Még a main branch régi verziójában, az eredeti böngészőben és címen nyisd meg a Tranzakciók oldalt.
2. Kattints a JSON biztonsági mentés gombra. A fájl érzékeny adatokat tartalmaz, tárold biztonságos helyen; ne commitold.
3. Az új verzióban jelentkezz be, majd Tranzakciók → JSON visszaállítása. Csak üres adatbázisba importálható, ellenőrzés és megerősítés után.
4. Ellenőrizd a darabszámokat, az összegeket, a megtakarításokat és a belépést másik böngészőből is. A régi adatokat csak az ellenőrzés és független biztonsági mentés után töröld.

## Tesztelési ellenőrzőlista (élesítés előtt)

- Hibás jelszó, helyes bejelentkezés, kijelentkezés, újratöltés.
- Tranzakció és megtakarítás létrehozása, szerkesztése, törlése; másik böngészőben új belépés után azonos adatok.
- Két külön tesztfelhasználó: egyik ne tudja a másik rekordját olvasni vagy módosítani, anonim kérések ne férjenek hozzá.
- Két párhuzamos munkamenet: az elavult revíziójú mentés hibát jelezzen.
- Hálózati hiba esetén ne jelezzen sikeres mentést. Frissítés után ellenőrizd, történt-e mentés.
- Érvénytelen JSON, duplikált rekordazonosító, nem üres adatbázis, érvényes régi export.
- SQL séma és RLS ellenőrzése az élő projekten; böngészős teszt mobilon és desktopon.

A banki kivonat import még tervezett modul. Ne tölts fel valódi kivonatot a nyilvános GitHub repositoryba.
