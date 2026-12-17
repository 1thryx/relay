import assert from "node:assert/strict";
import test from "node:test";
import { recipe, parseRecipe, graph } from "../src/workflowModel.ts";
const rule = {
  title: "Work",
  source: "private-file",
  parent: "account-123",
  destination: "project",
  public: true,
  include: true,
  daily: "",
  minimum: 0,
  maximum: 0,
  contains: "",
  extensions: "",
  recurse: false,
  optimize: true,
  rename: "{number}",
  copy: true,
  group: false,
  logic: "all",
};
test("workflow graph is ordered and importing cannot grant access or bind credentials", () => {
  const data = recipe(rule);
  assert.doesNotMatch(data, /private-file|account-123|project|public|include/);
  const d = parseRecipe(data, rule);
  assert.equal(d.public, false);
  assert.equal(d.include, false);
  assert.equal(d.source, "");
  assert.equal(d.parent, "root");
  assert.deepEqual(graph(d).nodes, [
    "watch",
    "filter",
    "optimize",
    "rename",
    "upload",
    "clipboard",
  ]);
  assert.throws(() => parseRecipe('{"version":2}', rule));
  assert.throws(() => parseRecipe(data.replace('"all"', '"run"'), rule));
});

test("branch attaches to filter and imports cannot bind an alternate destination", () => {
  const d = {
    ...rule,
    interval: 30,
    manual: false,
    branchParent: "private-remote",
    branchExtensions: "pdf",
    branchLabel: "Contracts",
  };
  assert.deepEqual(graph(d).edges.at(-1), ["filter", "alternate"]);
  assert.doesNotMatch(recipe(d), /private-remote|Contracts/);
  const imported = parseRecipe(recipe(d), d);
  assert.equal(imported.interval, 30);
  assert.equal(imported.branchParent, "");
  assert.equal(imported.public, false);
  assert.ok(!graph(imported).nodes.includes("alternate"));
  assert.throws(() => parseRecipe(recipe({ ...d, interval: -1 }), rule));
});
