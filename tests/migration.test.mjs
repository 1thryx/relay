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
