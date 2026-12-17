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
