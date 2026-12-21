import { test } from "node:test";
import assert from "node:assert/strict";
import { parseQuickLine } from "../../app/src/invoice.ts";

test("parseQuickLine successfully parses valid quick lines and handles formatting", () => {
  const line = parseQuickLine(" 2 x Widget Pro @ 1,299.50 ", "INR");
  assert.equal(line.quantity, 2);
  assert.equal(line.description, "Widget Pro");
  assert.equal(line.sku, "Q-WIDGET-P");
  assert.equal(line.unitPrice, 129950);

  const lineMultiplySymbol = parseQuickLine("5 × Special Item @ 10.00", "USD");
  assert.equal(lineMultiplySymbol.quantity, 5);
  assert.equal(lineMultiplySymbol.description, "Special Item");
});

test("parseQuickLine throws on invalid or unparseable lines", () => {
  assert.throws(() => parseQuickLine("not a quick line", "INR"));
});
