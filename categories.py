"""Category catalog, legacy name migration and reference validation."""
import re
from uuid import NAMESPACE_URL, uuid5

DEFAULTS = {
    "expense": ["Lakhatás", "Élelmiszer", "Közlekedés", "Éttermek", "Szórakozás", "Egészség",
                "Vásárlás", "Utazás", "Előfizetések", "Egyéb"],
    "income": ["Fizetés", "Bónusz", "Kamat / osztalék", "Egyéb"],
}
COLORS = ("#a78bfa", "#60a5fa", "#e879b9", "#38bdf8", "#2dd4bf", "#818cf8",
          "#fbbf77", "#c084fc", "#94a3b8", "#f472b6")


def with_categories(state):
    if "categories" in state:
        return state
    categories = {}
    def include(kind, name):
        key = (kind, name)
        if key not in categories:
            categories[key] = dict(id=str(uuid5(NAMESPACE_URL, f"noctis/{kind}/{name}")),
                                   type=kind, name=name, parent=None, archived=False,
                                   color=COLORS[len(categories) % len(COLORS)], icon="◆")
        return categories[key]["id"]

    for kind, names in DEFAULTS.items():
        for name in names:
            include(kind, name)
    rows = [dict(t, categoryId=include(t["type"], t["category"])) for t in state["transactions"]]
    return dict(state, transactions=rows, categories=list(categories.values()))


def validate_catalog(state):
    catalog = state["categories"]
    if not isinstance(catalog, list):
        raise ValueError("Érvénytelen kategórialista.")
    by_id, siblings = {}, set()
    for c in catalog:
        if (not isinstance(c, dict) or set(c) != {"id", "name", "type", "parent", "icon", "color", "archived"}
                or any(not isinstance(c[k], str) or not c[k].strip() for k in ("id", "name", "color", "icon"))
                or c["type"] not in ("income", "expense") or type(c["archived"]) is not bool
                or not re.fullmatch(r"#[0-9a-fA-F]{6}", c["color"])
                or (c["parent"] is not None and not isinstance(c["parent"], str))):
            raise ValueError("Érvénytelen kategória.")
        key = (c["type"], c["parent"], c["name"])
        if c["id"] in by_id or key in siblings:
            raise ValueError("Ismétlődő kategória.")
        by_id[c["id"]] = c
        siblings.add(key)
    for c in catalog:
        if c["parent"] is not None:
            parent = by_id.get(c["parent"])
            if not parent or parent["parent"] is not None or parent["type"] != c["type"]:
                raise ValueError("Érvénytelen főkategória.")
    for t in state["transactions"]:
        cid = t.get("categoryId")
        category = by_id.get(cid) if isinstance(cid, str) else None
        if not category or category["type"] != t["type"] or category["name"] != t["category"]:
            raise ValueError("Érvénytelen tranzakciókategória.")
