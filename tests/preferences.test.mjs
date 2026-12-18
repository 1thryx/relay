import test from "node:test";
import assert from "node:assert/strict";
import { exported, imported } from "../src/preferencesModel.ts";
test("settings never include credentials, queries, actions or paths", () => {
  const str = exported({
    accent: "#abcdef",
    theme: "Nord",
    pinned: ["Drop Shelf", "secret"],
    keys: { a: "secret" },
    startup: true,
    access: { role: "writer" },
    savedQueries: ["secret"],
    token: "secret",
    folder: "secret",
  });
  assert.doesNotMatch(str, /secret|startup|access/);
  assert.deepEqual(imported(str), {
    accent: "#abcdef",
    theme: "Nord",
    pinned: ["Drop Shelf"],
  });
  assert.throws(() => imported('{"version":1,"preferences":{"workers":50}}'));
  assert.throws(() =>
    imported('{"version":1,"preferences":{"explorer":true}}'),
  );
});

test("workspace defaults survive export with bounded sync, wait and vault times", () => {
  const p = {
    defaultSyncMinutes: 360,
    vaultTimeout: 5,
    defaultWait: 10080,
    largeFileMiB: 2048,
    inactiveDays: 90,
  };
  assert.deepEqual(imported(exported(p)), p);
  for (const [k, v] of Object.entries({
    defaultSyncMinutes: 0,
    vaultTimeout: 2,
    defaultWait: -1,
    largeFileMiB: 2.5,
    inactiveDays: 4000,
  })) {
    assert.throws(
      () => imported(JSON.stringify({ version: 1, preferences: { [k]: v } })),
      /Invalid/,
    );
  }
});
