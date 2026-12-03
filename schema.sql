CREATE TABLE IF NOT EXISTS budget (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    revision INTEGER NOT NULL CHECK (revision >= 0),
    payload TEXT NOT NULL
);

INSERT OR IGNORE INTO budget (id, revision, payload)
VALUES (1, 0, '{"transactions":[],"assets":[]}');
