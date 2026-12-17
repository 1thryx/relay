BEGIN IMMEDIATE;
CREATE TABLE work (
 id TEXT PRIMARY KEY, kind TEXT NOT NULL, label TEXT NOT NULL,
 created INTEGER NOT NULL, updated INTEGER NOT NULL,
 state TEXT NOT NULL CHECK(state IN ('Queued','Running','Completed','Failed','Cancelled','Interrupted')),
 error TEXT NOT NULL DEFAULT '', outputs TEXT NOT NULL DEFAULT '[]',
 bytes_in INTEGER NOT NULL DEFAULT 0, bytes_out INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX work_recent ON work(created DESC);
CREATE TABLE shelves (
 id TEXT PRIMARY KEY, name TEXT UNIQUE COLLATE NOCASE NOT NULL,
 pinned INTEGER NOT NULL DEFAULT 0, paths TEXT NOT NULL DEFAULT '[]'
);
INSERT INTO shelves(id,name) VALUES ('main','Inbox');
CREATE TABLE rename_log (
 id TEXT PRIMARY KEY, created INTEGER NOT NULL, changes TEXT NOT NULL
);
CREATE TABLE scans(owner TEXT PRIMARY KEY, at INTEGER NOT NULL, partial INTEGER NOT NULL, files TEXT NOT NULL);
CREATE TABLE usage_samples(owner TEXT NOT NULL, day TEXT NOT NULL, used INTEGER NOT NULL, capacity INTEGER, PRIMARY KEY(owner,day));
CREATE VIRTUAL TABLE local_index USING fts5(id UNINDEXED,meta UNINDEXED,body);
PRAGMA user_version=2;
COMMIT;
