import assert from "node:assert/strict";
import test from "node:test";
import { identity, matchAccounts, swatches } from "../src/accountModel.ts";

const first = {
  id: "one",
  name: "Alex",
  email: "home@example.invalid",
  alias: "  Personal  ",
  color: "#123ACE",
};
const second = {
  id: "two",
  name: "Alex",
  email: "studio@example.invalid",
  alias: "Design",
  color: "invalid",
};
test("account display falls back safely and leaves the stable ID alone", () => {
  assert.deepEqual(identity(first), {
    display: "Personal",
    letter: "P",
    color: "#123ACE",
  });
  assert.ok(swatches.includes(identity(second).color));
  assert.equal(identity({ id: "two", email: second.email }).display, "studio");
  assert.equal(identity({ id: "two" }).display, "Drive");
  assert.equal(identity(second).color, identity({ id: "two" }).color);
});
test("the switcher finds unique profiles even with matching Google names", () => {
  const list = [first, second];
  assert.deepEqual(matchAccounts(list, "alEX"), list);
  assert.deepEqual(matchAccounts(list, " DesiGN   Stu "), [second]);
  assert.deepEqual(matchAccounts(list, "PeRSonal studio"), []);
  assert.deepEqual(matchAccounts(list, " "), list);
});
