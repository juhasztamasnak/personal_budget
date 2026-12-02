# personal_budget
A Small application budget to track expencies and portfolio


## NOCTIS – Personal Finance

Magyar nyelvű, sötét neo-noir pénzügyi dashboard, HUF alapú nyilvántartással.

### Futtatás Windows alatt
1. Töltsd le a repository ZIP-jét (Code > Download ZIP), majd csomagold ki.
2. A mappában futtasd: `python -m http.server 8000 --bind 127.0.0.1`
3. Nyisd meg: http://127.0.0.1:8000

Az index.html közvetlenül is megnyitható, de a helyi böngészőtárhely fájl URL esetén böngészőfüggő. Nincs szükség npm-re, külső könyvtárra, AI-előfizetésre vagy internetre.

### Funkciók
- Havi dashboard: bevétel, kiadás, egyenleg, megtakarítási ráta, két gyűrűdiagram.
- Tranzakciók felvitele, szerkesztése, törlése, kategorizálása.
- Megtakarítások kézi aktuális értéke, eszközmegoszlás.
- JSON export; visszaállító import még nincs.
- Banki import: tervezett modul, még nem működik.

### Adatvédelem
A repository nyilvános. Ne commitolj pénzügyi adatokat, kivonatokat vagy exportokat. Az alkalmazás localStorage-ban tárol, titkosítás nélkül, az adott böngészőprofilban és origin alatt. A böngészőadatok törlése adatvesztést okozhat. Az exportot biztonságos helyen tárold. Nincs szinkronizálás vagy bejelentkezés.

### Következő lépések
Kategóriakeretek, ismétlődő tételek, vagyonérték-idősor, mentés visszaállítása, banki CSV/Excel import előnézettel és duplikációszűréssel. A saját számlák közti átvezetést a későbbi számlamodellben külön kell kezelni, nem kiadásként.
