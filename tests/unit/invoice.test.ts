import { test } from "node:test";
import assert from "node:assert/strict";
import { buildInvoice, parseQuickLine, renderInvoice, validateOrder, type Order } from "../../app/src/invoice.ts";
import { bestCombination, discountAmount, validateRule, type DiscountRule } from "../../app/src/discounts.ts";

const order: Order = {
  id: "ORD-1001",
  currency: "INR",
  lines: [
    { sku: "WID-1", description: "Widget", quantity: 2, unitPrice: 50_000 },
    { sku: "GAD-2", description: "Gadget", quantity: 1, unitPrice: 120_000 },
  ],
  shipping: 5_000,
  region: "IN",
  placedOn: "2026-12-20",
  couponCodes: ["DIWALI10"],
};

test("buildInvoice totals, discount, shipping and tax", () => {
  const rules: DiscountRule[] = [{ code: "DIWALI10", kind: "percent", value: 1000 }];
  const inv = buildInvoice(order, rules);
  assert.equal(inv.subtotal, 220_000);
  assert.deepEqual(inv.discounts, [{ code: "DIWALI10", amount: 22_000 }]);
  assert.equal(inv.discountedSubtotal, 198_000);
  assert.equal(inv.tax, Math.round((198_000 + 5_000) * 0.18));
  assert.equal(inv.total, 198_000 + 5_000 + inv.tax);
  assert.equal(inv.dueOn, "2027-01-03");
});

test("buildInvoice respects the issue date override for the due date", () => {
  const inv = buildInvoice(order, [], "2027-01-31");
  assert.equal(inv.issuedOn, "2027-01-31");
  assert.equal(inv.dueOn, "2027-02-14");
});

test("bestCombination prefers the larger of exclusive vs combinable sets", () => {
  const rules: DiscountRule[] = [
    { code: "FLAT", kind: "fixed", value: 30_000, currency: "INR", exclusive: true },
    { code: "TEN", kind: "percent", value: 1000 },
    { code: "SMALL", kind: "percent", value: 500 },
  ];
  const picked = bestCombination(rules, { subtotal: 220_000, currency: "INR" });
  assert.equal(picked[0]!.code, "TEN");
  assert.equal(picked.reduce((a, d) => a + d.amount, 0), 22_000 + 9_900);
});

test("tiered discounts pick the highest reached tier", () => {
  const rule: DiscountRule = {
    code: "TIER",
    kind: "tiered",
    value: 0,
    tiers: [{ from: 0, basisPoints: 0 }, { from: 100_000, basisPoints: 500 }, { from: 200_000, basisPoints: 1000 }],
  };
  validateRule(rule);
  assert.equal(discountAmount(rule, 50_000, { subtotal: 50_000, currency: "INR" }), 0);
  assert.equal(discountAmount(rule, 150_000, { subtotal: 150_000, currency: "INR" }), 7_500);
  assert.equal(discountAmount(rule, 250_000, { subtotal: 250_000, currency: "INR" }), 25_000);
});

test("fixed discounts require a matching currency", () => {
  const rule: DiscountRule = { code: "FLAT", kind: "fixed", value: 5_000, currency: "USD" };
  assert.equal(discountAmount(rule, 100_000, { subtotal: 100_000, currency: "INR" }), 0);
  assert.equal(discountAmount(rule, 4_000, { subtotal: 4_000, currency: "USD" }), 4_000);
});

test("validateRule rejects bad definitions", () => {
  assert.throws(() => validateRule({ code: "X", kind: "percent", value: 20_000 }));
  assert.throws(() => validateRule({ code: "X", kind: "fixed", value: 100 }));
  assert.throws(() => validateRule({ code: "X", kind: "tiered", value: 0, tiers: [] }));
  assert.throws(() => validateRule({ code: "X", kind: "tiered", value: 0, tiers: [{ from: 100, basisPoints: 1 }, { from: 100, basisPoints: 2 }] }));
});

test("parseQuickLine and renderInvoice round-trip readable text", () => {
  const line = parseQuickLine("3 x Widget Pro @ 1,299.50", "INR");
  assert.equal(line.quantity, 3);
  assert.equal(line.unitPrice, 129950);
  const inv = buildInvoice({ ...order, lines: [line], shipping: 0 }, []);
  const text = renderInvoice(inv);
  assert.match(text, /TOTAL: ₹4,600\.23/);
  assert.match(text, /INVOICE ORD-1001/);
});

test("parseQuickLine handles whitespace, multiplication sign and rejects malformed lines", () => {
  const line = parseQuickLine("  4 ×  Long Widget Name @ 1,299.50  ", "INR");
  assert.equal(line.quantity, 4);
  assert.equal(line.description, "Long Widget Name");
  assert.equal(line.sku, "Q-LONG-WID");
  assert.equal(line.unitPrice, 129950);
  for (const bad of ["2 x Widget", "2 Widget @ 10", "two x Widget @ 10", "2 x @ 10", "2 x Widget @ "]) {
    assert.throws(() => parseQuickLine(bad, "INR"));
  }
});

test("validateOrder collects every problem instead of throwing", () => {
  const problems = validateOrder({ ...order, id: "", placedOn: "20-12-2026", shipping: -1 });
  assert.ok(problems.length >= 3);
  assert.deepEqual(validateOrder(order), []);
});
