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
