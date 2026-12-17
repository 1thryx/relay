import test from "node:test";
import assert from "node:assert/strict";
import {
  arranged,
  navPages,
  fuzzy,
  development,
  tiers,
} from "../src/workModel.ts";
test("custom navigation never duplicates or loses a visible item", () => {
  const groups = arranged({
    navOrder: ["Storage", "Storage", "foo", "Home"],
    pinned: ["Storage"],
    hidden: ["My Drive"],
  });
  assert.deepEqual(groups[0], { name: "Pinned", items: ["Storage"] });
  assert.deepEqual(
    groups.flatMap((g) => g.items).sort(),
    navPages.filter((n) => n !== "My Drive").sort(),
  );
});
test("palette fuzzy matches in order and development never gates access", () => {
  assert.ok(fuzzy("Storage Analyzer", "stga"));
  assert.ok(!fuzzy("File Tools", "tfi"));
  for (const key of Object.keys(tiers)) assert.ok(development.enabled(key));
});
