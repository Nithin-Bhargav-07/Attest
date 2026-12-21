import test from "node:test";
import assert from "node:assert/strict";
import { parseQuickLine } from "../../app/src/invoice.ts";

test("parseQuickLine pins behavior for valid and invalid inputs", () => {
  const line = parseQuickLine("2 x Widget @ 1,299.50", "USD");
  assert.equal(line.quantity, 2);
  assert.equal(line.description, "Widget");
  assert.equal(line.unitPrice, 129950);

  assert.throws(() => {
    parseQuickLine("invalid line", "USD");
  }, /cannot parse line/);
});
