import test from "node:test";
import assert from "node:assert/strict";
import {
  initialRename,
  renamePlan,
  filterJobs,
  completedLinks,
  matchesOrder,
  selectionBytes,
} from "../src/features.ts";
const file = (name, id = name) => ({ name, id, mimeType: "image/png" });
const plan = (files, patch) =>
  renamePlan(files, { ...initialRename, ...patch });
test("rename preview preserves image extensions, hidden names and dotted folders", () => {
  const files = [
    file("spot.edit.png"),
    file(".notes"),
    { ...file("Ads.2026"), mimeType: "application/vnd.google-apps.folder" },
  ];
  const p = plan(files, {
    prefix: "Launch-",
    number: true,
    start: 8,
    suffix: "-en",
  });
  assert.deepEqual(
    p.changes.map((r) => r.name),
    [
      "Launch-spot.edit-en-08.png",
      "Launch-.notes-en-09",
      "Launch-Ads.2026-en-10",
    ],
  );
  assert.equal(files[0].name, "spot.edit.png");
  assert.equal(p.issue, "");
});
test("find and replace uses literal strings, skips unchanged names and supports non-Latin text", () => {
  const p = plan([file("مصر.ar.png"), file("a.png")], {
    find: ".ar",
    replacement: "-$&",
  });
  assert.deepEqual(
    p.changes.map((r) => r.name),
    ["مصر-$&.png"],
  );
});
test("rename validation blocks blank names, invalid characters, overlong UTF-8 and collisions", () => {
  for (const name of ["/", "\\", "\u0000", "ع".repeat(126)])
    assert.ok(plan([file("a")], { prefix: name }).issue);
  assert.ok(plan([file("ad.png")], { find: "ad" }).issue);
  assert.equal(
    plan([file("ad.png"), file("ADa.png")], { find: "a", replacement: "" })
      .issue,
    "",
  );
  assert.ok(
    plan([file("a.png"), file("b.PNG")], { find: "b", replacement: "a" }).issue,
  );
  assert.ok(plan([file("a")], { number: true, start: -1 }).issue);
});
test("multi-select numbering follows visible order and size totals count only known bytes", () => {
  const a = { ...file("a"), size: "17" },
    b = { ...file("b"), size: "23" },
    c = file("c");
  assert.deepEqual(matchesOrder([a, b, c], [c, a]), [a, c]);
  assert.deepEqual(selectionBytes([a, b, c]), { known: 2, total: 40 });
});
const jobs = [
  {
    name: "Board B",
    size: 11,
    created: 3,
    kind: "upload",
    state: "Completed",
    link: "b",
  },
  {
    name: "Board A",
    size: 22,
    created: 2,
    kind: "upload",
    state: "Completed",
    link: "a",
  },
  {
    name: "Poster",
    size: 5,
    created: 4,
    kind: "upload",
    state: "Failed",
    link: "z",
  },
  {
    name: "Video",
    size: 23,
    created: 8,
    kind: "download",
    state: "Completed",
    link: "download",
  },
  { name: "Photo", size: 28, created: 5, kind: "upload", state: "Uploading" },
  { name: "Photo2", size: 7, created: 6, kind: "upload", state: "Queued" },
];
test("transfer search combines direction, case-insensitive title, status and sort without changing source order", () => {
  assert.deepEqual(
    filterJobs(jobs, "Uploads", " BOARD ", "Completed", "Largest").map(
      (j) => j.name,
    ),
    ["Board A", "Board B"],
  );
  assert.deepEqual(
    filterJobs(jobs, "All", "", "Active", "Oldest").map((j) => j.name),
    ["Photo", "Photo2"],
  );
  assert.equal(filterJobs(jobs, "Downloads", "", "All", "Newest").length, 1);
  assert.equal(jobs[0].name, "Board B");
});
test("bulk copy includes only unique completed upload links", () => {
  assert.deepEqual(completedLinks([...jobs, jobs[0]]), ["b", "a"]);
  assert.deepEqual(
    completedLinks(filterJobs(jobs, "All", "photo", "All", "Name")),
    [],
  );
});
test("jump to a pinned path then navigate to the parent and clear search safely", async () => {
  globalThis.window = {};
  globalThis.location = new URL("http://localhost/");
  const s = await import("../src/store.ts");
  s.set({ active: "test", selected: [file("b")] });
  const path = [
    s.root,
    { name: "Board", id: "b" },
    { name: "Review", id: "r" },
  ];
  s.jump(path);
  assert.deepEqual(s.get().trail, path);
  assert.deepEqual(s.get().selected, []);
  s.set({ search: "term" });
  s.upFolder();
  assert.equal(s.get().search, "");
  assert.deepEqual(s.get().trail, path);
  s.upFolder();
  assert.deepEqual(s.get().trail, path.slice(0, -1));
});

test("templates and reserved devices", () => {
  assert.equal(
    plan([file("My art.jpg")], {
      template: "Project_{original_name}_{number}",
      spaces: "Hyphens",
      casing: "Uppercase",
      width: 4,
    }).changes[0].name,
    "PROJECT_MY-ART_0001.jpg",
  );
  for (const name of ["nul", "lpt9", "x:y", "COM1", ".."])
    assert.ok(plan([file("a")], { template: name }).issue);
});
