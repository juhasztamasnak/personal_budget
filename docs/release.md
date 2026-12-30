# personal_budget – kiadás

A perjeles utasításokat a fejlesztői asszisztens értelmezi. Nincs automatikus publikálás.

1. /accepted után csak a kipróbált ágat olvaszd be zöld [tesztekkel](testing.md). A helyi main ágat csak tiszta munkafában, gyors előreléptetéssel szinkronizáld.
2. /release esetén válaszd ki a következő javító, funkció- vagy főverziót. A /release vX.Y.Z konkrét verziót kér. Ellenőrizd, hogy a címke még szabad.
3. Ellenőrizd a kiadásra szánt main commitot és a teszteket. Tiszta, elkülönített checkoutban a `python3 scripts/verify_release.py --package vX.Y.Z` helyi alkalmazásjelöltet készít a dist mappába. Ellenőrizd a MANIFEST.json állománylistáját, a generált jegyzeteket és a kicsomagolt alkalmazást. A szűrő önmagában nem igazolja, hogy minden fájl kiadható.
4. Csak üres indulást csomagolj. Tilos adatbázist, mentést, kivonatot vagy pénzügyi jelentést kiadni.
5. Készíts magyar kiadási jegyzetet az előző címke óta elfogadott változásokból. A címkét és a GitHub Release csomagot csak külön kiadási kérésre publikáld, majd töltsd vissza és ellenőrizd.
6. Hiba esetén állj meg, őrizd meg az előző kiadást és dokumentáld az eltérést.
