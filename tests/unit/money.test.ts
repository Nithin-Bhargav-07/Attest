import { test } from "node:test";
import assert from "node:assert/strict";
import { allocate, applyRate, formatAmount, parseAmount, roundHalfEven, sum } from "../../app/src/money.ts";

test("parseAmount handles grouping and decimals per currency", () => {
  assert.equal(parseAmount("1,234.50", "INR"), 123450);
  assert.equal(parseAmount("1234", "JPY"), 1234);
  assert.equal(parseAmount("-12.5", "USD"), -1250);
  assert.throws(() => parseAmount("12.3.4", "INR"));
});

test("formatAmount renders minor units", () => {
  assert.equal(formatAmount(123450, "INR"), "₹1,234.50");
  assert.equal(formatAmount(-505, "USD"), "-$5.05");
  assert.equal(formatAmount(500, "JPY"), "¥500");
});

test("roundHalfEven rounds halves to the even neighbour", () => {
  assert.equal(roundHalfEven(5, 2), 2);
  assert.equal(roundHalfEven(7, 2), 4);
  assert.equal(roundHalfEven(-5, 2), -2);
  assert.equal(roundHalfEven(-7, 2), -4);
  assert.equal(roundHalfEven(1, 3), 0);
  assert.equal(roundHalfEven(2, 3), 1);
});

test("applyRate uses basis points with banker's rounding", () => {
  assert.equal(applyRate(100_000, 1800), 18000);
  assert.equal(applyRate(333, 500), 17);
  assert.equal(applyRate(100, 500), 5);
});

test("allocate never loses or invents a minor unit", () => {
  const parts = allocate(-100, [1, 1, 1]);
  assert.equal(parts.reduce((a, b) => a + b, 0), -100);
  assert.deepEqual(parts, [-34, -33, -33]);
  assert.deepEqual(allocate(0, [3, 1]), [0, 0]);
  assert.deepEqual(allocate(10, [0, 0]), [0, 0]);
});

test("sum refuses non-integer input", () => {
  assert.equal(sum([1, 2, 3]), 6);
  assert.throws(() => sum([1.5]));
});
