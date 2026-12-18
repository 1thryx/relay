import { test } from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { readFileSync } from "node:fs";
const migrate = (db, name) =>
  db.exec(
    readFileSync(
      new URL("../src-tauri/migrations/" + name + ".sql", import.meta.url),
      "utf8",
    ),
  );
function before() {
  const db = new DatabaseSync(":memory:");
  migrate(db, "001_init");
  db.exec(`
    INSERT INTO settings VALUES('theme','"Nord"');
    INSERT INTO accounts VALUES('studio','{"full":false}');
    INSERT INTO transfers VALUES('queued','studio',101,'{"state":"Queued"}');
    INSERT INTO history VALUES('studio',99,'file','test');
    INSERT INTO cache VALUES('studio','thumb',42,x'ff12');
  `);
  return db;
}
function snapshot(db) {
  return ["accounts", "history", "cache", "transfers", "settings"].map(
    (table) => db.prepare("SELECT * FROM " + table + " ORDER BY rowid").all(),
  );
}
test("both shipped SQL migrations preserve the previous profile, queue and binary cache", () => {
  const db = before();
  try {
    const prev = snapshot(db);
    migrate(db, "002_workspace");
    assert.deepEqual(snapshot(db), prev);
    assert.equal(db.prepare("pragma user_version").get().user_version, 2);
    assert.equal(
      db.prepare("pragma integrity_check").get().integrity_check,
      "ok",
    );
    assert.equal(
      db.prepare("select paths from shelves where id='main'").get().paths,
      "[]",
    );
    db.exec(
      "insert into local_index values ('a','{}','visible words'),('b','{}','hidden')",
    );
    assert.deepEqual(
      db
        .prepare("select id from local_index where body MATCH ?")
        .all('"visible words"')
        .map((x) => x.id),
      ["a"],
    );
    assert.throws(
      () =>
        db.exec(
          "insert into work (id,kind,label,created,updated,state) values ('1','test','test',1,2,'unknown')",
        ),
      /constraint/i,
    );
  } finally {
    db.close();
  }
});
test("a mid-migration conflict rolls back with no partial tables or lost transfers", () => {
  const db = before();
  try {
    db.exec("create table usage_samples(old text)");
    const prev = snapshot(db);
    assert.throws(() => migrate(db, "002_workspace"), /already exists/);
    db.exec("ROLLBACK");
    assert.equal(db.prepare("pragma user_version").get().user_version, 1);
    assert.equal(
      db
        .prepare(
          "SELECT COUNT(*) AS n FROM sqlite_master WHERE name IN ('shelves','scans','work')",
        )
        .get().n,
      0,
    );
    assert.deepEqual(snapshot(db), prev);
  } finally {
    db.close();
  }
});

test("v3 preserves existing search data and isolates new vector and workflow tables", () => {
  const db = before();
  try {
    migrate(db, "002_workspace");
    const prev = snapshot(db);
    db.exec(
      "insert into scans values ('studio',11,0,'[]');insert into local_index values ('entry','{}','a phrase');",
    );
    migrate(db, "003_discovery");
    assert.equal(db.prepare("pragma user_version").get().user_version, 3);
    assert.deepEqual(snapshot(db), prev);
    assert.equal(db.prepare("select cursor from scans").get().cursor, "");
    assert.equal(
      db.prepare("select id from local_index where body MATCH 'phrase'").get()
        .id,
      "entry",
    );
    for (const t of ["workflow_runs", "local_vectors"])
      assert.equal(db.prepare("select count(*) n from " + t).get().n, 0);
  } finally {
    db.close();
  }
});

test("a schema 3 collision rolls back the cursor and keeps an existing local index", () => {
  const db = before();
  try {
    migrate(db, "002_workspace");
    db.exec(
      "INSERT INTO scans VALUES('studio',11,0,'[]'); INSERT INTO local_index VALUES('keep','{}','test corpus'); CREATE TABLE workflow_runs(legacy TEXT)",
    );
    const prev = snapshot(db);
    assert.throws(() => migrate(db, "003_discovery"), /already exists/);
    db.exec("ROLLBACK");
    assert.deepEqual(snapshot(db), prev);
    assert.equal(db.prepare("PRAGMA user_version").get().user_version, 2);
    assert.equal(
      db
        .prepare(
          "select count(*) as n from pragma_table_info('scans') where name='cursor'",
        )
        .get().n,
      0,
    );
    assert.equal(
      db
        .prepare(
          "select count(*) as n from sqlite_master where name='local_vectors'",
        )
        .get().n,
      0,
    );
    assert.equal(
      db.prepare("select id from local_index where body MATCH 'corpus'").get()
        .id,
      "keep",
    );
  } finally {
    db.close();
  }
});
