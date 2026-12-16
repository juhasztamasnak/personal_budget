CREATE TABLE IF NOT EXISTS budget (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    revision INTEGER NOT NULL CHECK (revision >= 0),
    payload TEXT NOT NULL
);

INSERT OR IGNORE INTO budget (id, revision, payload)
VALUES (1, 0, '{"transactions":[],"assets":[]}');

CREATE TABLE IF NOT EXISTS legacy_import (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    digest TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS category_catalog (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    payload TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS savings_history (
    day TEXT PRIMARY KEY,
    tomi INTEGER NOT NULL CHECK (tomi >= 0),
    timi INTEGER NOT NULL CHECK (timi >= 0)
);
