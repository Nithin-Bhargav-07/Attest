import test from "node:test";
import assert from "node:assert/strict";
import { parseQuickLine } from "../../app/src/invoice.ts";

test("parseQuickLine handles standard quick entry line without backtracking issues", () => {
  const line = "2 x Widget @ 1,299.50";
  const result = parseQuickLine(line, "USD");
  assert.equal(result.quantity, 2);
  assert.equal(result.description, "Widget");
  assert.equal(result.unitPrice, 129950);
});
