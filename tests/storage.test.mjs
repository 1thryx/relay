import { test } from "node:test";
import assert from "node:assert/strict";
import {
  analyze,
  category,
  visibleTree,
  relatedFiles,
} from "../src/storageModel.ts";
const when = Date.parse("2026-05-15T00:00Z");
function file(id, props = {}) {
  return {
    id,
    name: id,
    mimeType: "image/png",
    size: "1024",
    modifiedTime: "2026-04-10",
    owner: "main",
    ...props,
  };
}
const folder = (id, parent, owner = "main") =>
  file(id, {
    owner,
    mimeType: "application/vnd.google-apps.folder",
    parents: parent ? [parent] : [],
  });
test("duplicate groups require a checksum and size and count only extra copies", () => {
  let a = analyze(
    [
      file("a", { md5Checksum: "abc" }),
      file("b", { md5Checksum: "abc", owner: "other" }),
      file("c", { md5Checksum: "abc", size: "2048" }),
      file("d"),
      file("e"),
    ],
    when,
  );
  assert.equal(a.total, 6144);
  assert.equal(a.recover, 1024);
  assert.equal(a.duplicates.length, 1);
  assert.equal(a.duplicates[0].length, 2);
});
test("folder sizes include nested files once and keep accounts isolated", () => {
  let top = folder("a"),
    sub = folder("b", "a"),
    other = folder("a", null, "other");
  const a = analyze(
    [
      top,
      sub,
      other,
      file("c", { parents: ["b"] }),
      file("d", { parents: ["a"] }),
      file("e", { owner: "other", size: "99", parents: ["a"] }),
    ],
    when,
  );
  assert.equal(a.value(top), 2048);
  assert.equal(a.value(sub), 1024);
  assert.equal(a.value(other), 99);
  assert.equal(a.files.length, 3);
  assert.equal(a.total, 2147);
});
test("folder loops terminate and stale estimates account for recent views", () => {
  const top = folder("a", "b"),
    sub = folder("b", "a");
  const a = analyze(
    [
      top,
      sub,
      file("c", { modifiedTime: "2025-12-01", parents: ["a"] }),
      file("d", { modifiedTime: "2025-01-12", viewedByMeTime: "2026-05-04" }),
    ],
    when,
  );
  assert.equal(a.value(top), 1024);
  assert.equal(a.old.length, 1);
  assert.equal(a.old[0].id, "c");
});
test("category totals classify media and archives, and fall back to quota bytes", () => {
  const docs = file("notes", {
    mimeType: "application/vnd.google-apps.document",
    size: undefined,
    quotaBytesUsed: "512",
  });
  assert.equal(category(docs), 3);
  assert.equal(category(file("a", { mimeType: "application/zip" })), 4);
  assert.equal(category(file("b", { mimeType: "video/mp4" })), 1);
  assert.equal(analyze([docs], when).total, 512);
});

test("related names stay separate from verified copy totals and maps isolate accounts", () => {
  const a = file("1", { name: "New_Plan FINAL.png", parents: ["root"] }),
    b = file("2", {
      name: "New Plan (2).png",
      parents: ["root"],
      owner: "studio",
    });
  const rows = [a, b];
  assert.equal(relatedFiles(rows, true).length, 1);
  assert.equal(analyze(rows).recover, 0);
  assert.equal(relatedFiles([a, { ...b, size: "2048" }], true).length, 0);
  assert.equal(relatedFiles([a, { ...b, size: "2048" }], false).length, 1);
  const tree = visibleTree([
    ...rows,
    folder("root"),
    folder("root", null, "studio"),
  ]);
  assert.deepEqual(tree.get("studio/root"), [b]);
  assert.deepEqual(tree.get("main/root"), [a]);
});
