# personal_budget – ellenőrzés

A gyökérből, Bash alatt, tiszta tesztpéldányban futtasd. Python 3.12 mellett Node 22 szükséges.

```bash
set -e
python3 scripts/verify_release.py
python3 -m unittest -v
for file in test_*.js; do node "$file" || exit 1; done
```

## Kézi átvétel

Két lapon módosíts ugyanazon próbaadatokon. Az elavult revízió kapjon 409 választ. Ellenőrizd ideiglenes másolaton a visszaállítást és a két profil, valamint a közös nézet összegeit.

Jegyezd fel a commitot, az eszközt, a várt és a tényleges eredményt. Sikertelen teszt után ne publikálj.
