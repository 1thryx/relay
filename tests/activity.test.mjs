import assert from "node:assert/strict";
import test from "node:test";
import { groupTasks, rememberCommand } from "../src/workModel.ts";
test("groups maintain newest appearance and separate non-batch work", () => {
  const rows = [
    { id: "1", kind: "Drive", batch: "x", state: "Paused" },
    { id: "2", kind: "Local", state: "Running" },
    { id: "3", kind: "Drive", batch: "x", state: "Running" },
  ];
  assert.deepEqual(
    groupTasks(rows, "Batch").map(([k, v]) => [k, v.length]),
    [
      ["Batch x", 2],
      ["Other tasks", 1],
    ],
  );
  assert.deepEqual(groupTasks(rows, "Status")[1][1], rows.slice(1));
  assert.equal(groupTasks(rows, "Recent").length, 1);
  assert.deepEqual(rememberCommand(["A", "B", "C", "D", "E", "F"], "B"), [
    "B",
    "A",
    "C",
    "D",
    "E",
    "F",
  ]);
  assert.deepEqual(rememberCommand(["A", "B", "C", "D", "E", "F"], "G"), [
    "G",
    "A",
    "B",
    "C",
    "D",
    "E",
  ]);
});
