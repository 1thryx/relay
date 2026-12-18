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

test("launch recipes and delays survive a safe round trip", () => {
  const d = {
    ...rule,
    startup: true,
    waitMinutes: 120,
    modifiedDays: 5,
    recurse: true,
    folderContains: "cuts",
    branchParent: "other",
    branchExtensions: "mov",
  };
  const copy = parseRecipe(recipe(d), rule);
  assert.equal(copy.waitMinutes, 120);
  assert.equal(copy.modifiedDays, 5);
  assert.equal(copy.folderContains, "cuts");
  assert.equal(copy.startup, true);
  assert.deepEqual(graph(d).edges.at(-1), ["wait", "alternate"]);
  assert.throws(() => parseRecipe(recipe({ ...d, manual: true }), rule));
  assert.throws(() => parseRecipe(recipe({ ...d, waitMinutes: 10081 }), rule));
  const old = JSON.parse(recipe(rule));
  for (const k of ["startup", "waitMinutes", "folderContains", "modifiedDays"])
    delete old[k];
  assert.equal(parseRecipe(JSON.stringify(old), rule).waitMinutes, 0);
});

test("versioned branches share a wait and never import permissions or destinations", () => {
  const r = {
    ...rule,
    waitMinutes: 30,
    routes: [
      {
        parent: "private-123",
        label: "hidden-label",
        minimum: 1,
        extensions: "jpg",
        mime: "",
        contains: "",
        rename: "report",
        optimize: true,
        public: true,
      },
    ],
  };
  assert.equal(graph(r).version, 2);
  assert.deepEqual(graph(r).edges.at(-1), ["wait", "route1"]);
  const data = recipe(r);
  assert.doesNotMatch(data, /private-123|hidden-label|public/);
  const parsed = parseRecipe(data, rule);
  assert.equal(parsed.routes[0].parent, "");
  assert.equal(parsed.routes[0].optimize, true);
  assert.throws(() =>
    parseRecipe(recipe({ ...r, routes: Array(7).fill(r.routes[0]) }), rule),
  );
});
