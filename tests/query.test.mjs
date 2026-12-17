import test from "node:test";
import assert from "node:assert/strict";
import { searchFilter } from "../src/query.ts";
const hit = {
  id: "1",
  name: "Draft invoice.pdf",
  owner: "a",
  mimeType: "application/pdf",
  modifiedTime: "2026-04-09T11:00:00",
  shared: false,
  size: "104857601",
};
const match = (q) =>
  searchFilter(
    q,
    { a: "Business" },
    { "a/1": ["Orders"] },
    new Date("2026-04-09T14:00:00"),
  )(hit);
test("combined global search filters", () => {
  assert.ok(
    match(
      'type:pdf name:"draft invoice" size:>100MB modified:today shared:false provider:drive account:business tag:orders',
    ),
  );
  assert.ok(!match("size:<=100MB"));
  assert.ok(!match("provider:local"));
  assert.ok(!match("type:pdf shared:true"));
  assert.throws(() => match("size:wrong"));
  assert.throws(() => match("created:never"));
});
