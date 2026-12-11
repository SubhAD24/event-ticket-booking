import test from "node:test";
import assert from "node:assert/strict";
import { money, searchParams } from "./format.js";

test("formats purchase totals without rounding large bigint paise", () => {
  assert.equal(money("9007199254740993"), "₹9,00,71,99,25,47,409.93");
  assert.equal(money(25000), "₹250");
});
test("converts user-facing rupees and includes the entire end date", () => {
  const form = new FormData();
  form.set("maxPrice", "250.05");
  form.set("dateTo", "2026-12-12");
  form.set("name", "  Jazz ");
  const query = searchParams(form);
  assert.equal(query.get("name"), "Jazz");
  assert.equal(query.get("maxPrice"), "25005");
  assert.equal(query.get("dateTo"), new Date(2026, 11, 13).toISOString());
});
