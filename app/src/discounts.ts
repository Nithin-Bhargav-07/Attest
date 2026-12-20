import { applyRate, type Currency } from "./money.js";

export type DiscountKind = "percent" | "fixed" | "tiered";

export interface DiscountRule {
  code: string;
  kind: DiscountKind;
  /** percent: basis points off. fixed: minor units off. tiered: unused. */
  value: number;
  /** Order subtotal (minor units) at or above which the rule applies. */
  minimum?: number;
  /** fixed: currency the amount is expressed in. */
  currency?: Currency;
  /** tiered: ascending thresholds with the basis points to use at each. */
  tiers?: { from: number; basisPoints: number }[];
  /** Cannot be combined with another exclusive rule. */
  exclusive?: boolean;
  /** Rule only applies while this predicate holds. */
  when?: (context: DiscountContext) => boolean;
}

export interface DiscountContext {
  subtotal: number;
  currency: Currency;
  customerSince?: string;
  couponCodes?: string[];
  today?: string;
}

export interface AppliedDiscount {
  code: string;
  amount: number;
}

export function validateRule(rule: DiscountRule): void {
  if (!rule.code) throw new Error("discount rule needs a code");
  if (rule.kind === "percent") {
    if (!Number.isInteger(rule.value) || rule.value < 0 || rule.value > 10_000) {
      throw new Error(`percent rule ${rule.code} must be 0..10000 basis points`);
    }
  }
  if (rule.kind === "fixed") {
    if (!Number.isInteger(rule.value) || rule.value < 0) throw new Error(`fixed rule ${rule.code} must be non-negative minor units`);
    if (!rule.currency) throw new Error(`fixed rule ${rule.code} must name its currency`);
  }
  if (rule.kind === "tiered") {
    if (!rule.tiers || rule.tiers.length === 0) throw new Error(`tiered rule ${rule.code} needs tiers`);
    let last = -1;
    for (const t of rule.tiers) {
      if (t.from <= last) throw new Error(`tiered rule ${rule.code} tiers must ascend`);
      if (t.basisPoints < 0 || t.basisPoints > 10_000) throw new Error(`tiered rule ${rule.code} bad rate`);
      last = t.from;
    }
  }
}

export function eligible(rule: DiscountRule, context: DiscountContext): boolean {
  if (rule.minimum !== undefined && context.subtotal < rule.minimum) return false;
  if (rule.kind === "fixed" && rule.currency !== context.currency) return false;
  if (context.couponCodes && context.couponCodes.length > 0 && !context.couponCodes.includes(rule.code)) return false;
  if (rule.when && !rule.when(context)) return false;
  return true;
}

export function rateFor(rule: DiscountRule, subtotal: number): number {
  if (rule.kind === "percent") return rule.value;
  if (rule.kind === "fixed") return 0;
  let chosen = 0;
  for (const tier of rule.tiers ?? []) {
    if (subtotal >= tier.from) chosen = tier.basisPoints;
  }
  return chosen;
}

/** Amount discounted by one rule on a given subtotal. Never exceeds the subtotal. */
export function discountAmount(rule: DiscountRule, subtotal: number, context: DiscountContext): number {
  if (!eligible(rule, context) || subtotal <= 0) return 0;
  if (rule.kind === "fixed") return Math.min(rule.value, subtotal);
  return Math.min(applyRate(subtotal, rateFor(rule, subtotal)), subtotal);
}

/**
 * Choose the best set of rules that can be combined.
 * Exclusive rules cannot be combined with anything, including each other.
 * Non-exclusive rules are applied in order of descending discount, each on the remaining subtotal.
 */
export function bestCombination(rules: DiscountRule[], context: DiscountContext): AppliedDiscount[] {
  const candidates = rules.filter((r) => eligible(r, context)).sort((a, b) => discountAmount(b, context.subtotal, context) - discountAmount(a, context.subtotal, context));
  if (candidates.length === 0) return [];

  const exclusive = candidates.filter((c) => c.exclusive);
  const combinable = candidates.filter((c) => !c.exclusive);

  let best: AppliedDiscount[] = [];
  let bestTotal = 0;

  for (const rule of exclusive) {
    const amount = discountAmount(rule, context.subtotal, context);
    if (amount > bestTotal) {
      best = [{ code: rule.code, amount }];
      bestTotal = amount;
    }
  }

  let remaining = context.subtotal;
  const combined: AppliedDiscount[] = [];
  for (const rule of combinable) {
    const amount = discountAmount(rule, remaining, context);
    if (amount === 0) continue;
    combined.push({ code: rule.code, amount });
    remaining -= amount;
  }
  const combinedTotal = combined.reduce((sum, d) => sum + d.amount, 0);
  if (combinedTotal > bestTotal) return combined;
  return best;
}

/** Human-readable summary, e.g. "DIWALI10 −₹1,200.00". */
export function describe(applied: AppliedDiscount[], format: (minor: number) => string): string[] {
  return applied.map((a) => `${a.code} −${format(a.amount)}`);
}
