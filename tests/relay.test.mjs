import { test } from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { readFileSync, mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
globalThis.window = {};
globalThis.location = new URL("http://localhost/");
const app = await import("../src/store.ts");
test("disconnected startup uses an empty queue and private defaults", async () => {
  await app.init();
  assert.equal(app.get().active, "");
  assert.equal(app.get().transfers.length, 0);
  assert.deepEqual(app.get().access, { role: "private", emails: [] });
  assert.equal(app.get().quota, undefined);
  assert.equal(app.get().ready, true);
  assert.equal(app.requireUser(), false);
  assert.equal(app.get().modal, "account");
});
test("routing resets selection without leaking the search into other pages", () => {
  app.go("My Drive", "a");
  assert.equal(app.get().search, "a");
  app.go("Quick Share");
  assert.deepEqual(app.get().selected, []);
  assert.equal(app.get().search, "");
  assert.equal(app.get().back.at(-1), "My Drive");
});
test("types and sizes distinguish zero length and unknown size", () => {
  assert.equal(app.bytes(0), "0 B");
  assert.equal(app.bytes(undefined), "—");
  assert.equal(app.bytes("1099511627776"), "1 TB");
  assert.equal(
    app.workspace({ mimeType: "application/vnd.google-apps.document" }),
    true,
  );
  assert.equal(
    app.workspace({ mimeType: "application/vnd.google-apps.folder" }),
    false,
  );
});
test("migration persists account-specific history across an actual database reopen", () => {
  const dir = mkdtempSync(join(tmpdir(), "relay-"));
  const path = join(dir, "test.sqlite");
  let db = new DatabaseSync(path);
  try {
    db.exec(
      readFileSync(
        new URL("../src-tauri/migrations/001_init.sql", import.meta.url),
        "utf8",
      ),
    );
    assert.equal(db.prepare("pragma user_version").get().user_version, 1);
    db.prepare("insert into history values (?,?,?,?)").run(
      "first",
      123,
      "f",
      "reader",
    );
    db.close();
    db = new DatabaseSync(path);
    const count = db.prepare("select count(*) as n from history where owner=?");
    assert.equal(count.get("first").n, 1);
    assert.equal(count.get("second").n, 0);
  } finally {
    db.close();
    rmSync(dir, { recursive: true, force: true });
  }
});
test("production app allows only local windows and no general filesystem or shell commands", () => {
  const config = JSON.parse(
    readFileSync(new URL("../src-tauri/tauri.conf.json", import.meta.url)),
  );
  const cap = JSON.parse(
    readFileSync(
      new URL("../src-tauri/capabilities/default.json", import.meta.url),
    ),
  );
  assert.match(config.app.security.csp, /object-src 'none'/);
  assert.doesNotMatch(config.app.security.csp, /unsafe-eval/);
  assert.equal(cap.remote, undefined);
  assert.deepEqual(cap.windows, ["main", "quick"]);
  assert.ok(
    cap.permissions.every(
      (p) => p.startsWith("core:window:") || p.startsWith("core:event:"),
    ),
  );
});

test("permission descriptions distinguish private, restricted, viewer and editor", () => {
  const owner = { type: "user", role: "owner" };
  const viewer = { type: "anyone", role: "reader", allowFileDiscovery: false };
  assert.equal(app.accessLabel({ permissions: [owner] }), "Private");
  assert.equal(app.accessLabel({ shared: true }), "Restricted");
  assert.equal(
    app.accessLabel({ permissions: [owner, viewer] }),
    "Anyone with link · Viewer",
  );
  assert.equal(
    app.accessLabel({ permissions: [{ ...viewer, role: "writer" }] }),
    "Anyone with link · Editor",
  );
  assert.equal(
    app.accessLabel({ permissions: [{ ...viewer, allowFileDiscovery: true }] }),
    "Public · Viewer",
  );
  assert.equal(app.accessLabel({}), "Check access");
});
test("an upload share target never leaks into new-upload defaults", async () => {
  app.set({ active: "account", transferShare: { id: "old" }, selected: [] });
  app.modal("share");
  assert.equal(app.get().transferShare, undefined);
  app.modal();
  for (const job of [
    { owner: "other", state: "Completed", kind: "upload", remote: "file" },
    { owner: "account", state: "Uploading", kind: "upload", remote: "file" },
    { owner: "account", state: "Completed", kind: "download", remote: "file" },
    { owner: "account", state: "Completed", kind: "upload", remote: "" },
  ])
    await app.shareUpload(job);
  assert.equal(app.get().modal, undefined);
  app.set({ active: "" });
});
