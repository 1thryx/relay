BEGIN IMMEDIATE;
ALTER TABLE scans ADD COLUMN cursor TEXT NOT NULL DEFAULT '';
CREATE TABLE local_vectors (
    id TEXT PRIMARY KEY,
    kind TEXT NOT NULL CHECK(kind IN ('meaning','image')),
    embedding BLOB NOT NULL
);
CREATE TABLE workflow_runs (
    id TEXT PRIMARY KEY,
    owner TEXT NOT NULL,
    rule TEXT NOT NULL,
    created INTEGER NOT NULL,
    jobs TEXT NOT NULL,
    summary TEXT NOT NULL
);
CREATE INDEX workflow_history ON workflow_runs(owner,rule,created DESC);
PRAGMA user_version=3;
COMMIT;
