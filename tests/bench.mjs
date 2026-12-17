import { performance } from "node:perf_hooks";
import { searchFilter } from "../src/query.ts";
import { analyze } from "../src/storageModel.ts";
import assert from "node:assert/strict";
const items = Array.from({ length: 20000 }, (_, i) => ({
  owner: "a",
  id: "" + i,
  name: i % 4 === 0 ? "report" + i + ".pdf" : "image" + i + ".png",
  size: "3344556",
  mimeType: i % 4 === 0 ? "application/pdf" : "image/png",
  modifiedTime: "2025-11-15T00:00:00Z",
  parents: ["folder" + (i % 100)],
  md5Checksum: i.toString(16).padStart(32, "0"),
}));
for (const [label, run] of [
  [
    "Filter",
    () =>
      assert.equal(
        items.filter(
          searchFilter(
            "name:report type:pdf size:>1MB account:studio",
            { a: "Studio" },
            {},
          ),
        ).length,
        5000,
      ),
  ],
  ["Analyze", () => assert.equal(analyze(items).files.length, 20000)],
]) {
  const times = [];
  for (let i = 0; i < 25; i++) {
    const start = performance.now();
    run();
    times.push(performance.now() - start);
  }
  console.log(
    label,
    "20,000 records, median of 25 runs",
    times.sort((a, b) => a - b)[12].toFixed(2),
    "ms",
  );
}
