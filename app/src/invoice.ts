import { applyRate, formatAmount, isCurrency, parseAmount, spec, sum, type Currency } from "./money.js";
import { addDays, formatIsoDate, parseIsoDate } from "./dates.js";
import { bestCombination, validateRule, type AppliedDiscount, type DiscountRule } from "./discounts.js";

export interface TaxRegion {
  code: string;
  /** Basis points added to the discounted subtotal. */
  rate: number;
  /** Some regions also tax shipping. */
  taxShipping: boolean;
}

export interface OrderLine {
  sku: string;
  description: string;
  quantity: number;
  unitPrice: number;
}

export interface Order {
  id: string;
  currency: Currency;
  lines: OrderLine[];
  shipping: number;
  region: string;
  placedOn: string;
  dueInDays?: number;
  couponCodes?: string[];
}

export interface InvoiceLine {
  sku: string;
  description: string;
  quantity: number;
  unitPrice: number;
  amount: number;
}

export interface Invoice {
  orderId: string;
  currency: Currency;
  issuedOn: string;
  dueOn: string;
  lines: InvoiceLine[];
  subtotal: number;
  discounts: AppliedDiscount[];
  discountedSubtotal: number;
  shipping: number;
  tax: number;
  total: number;
  formatting: {
    subtotal: string;
    tax: string;
    total: string;
  };
}

export const REGIONS: Record<string, TaxRegion> = {
  IN: { code: "IN", rate: 1800, taxShipping: true },
  DE: { code: "DE", rate: 1900, taxShipping: true },
  US: { code: "US", rate: 0, taxShipping: false },
  JP: { code: "JP", rate: 1000, taxShipping: false },
};

export function lineAmount(line: OrderLine): number {
  if (!Number.isInteger(line.quantity) || line.quantity <= 0) throw new Error(`bad quantity for ${line.sku}`);
  if (!Number.isInteger(line.unitPrice) || line.unitPrice < 0) throw new Error(`bad price for ${line.sku}`);
  return line.quantity * line.unitPrice;
}

export function orderSubtotal(order: Order): number {
  return sum(order.lines.map(lineAmount));
}

export function issueDate(order: Order): string {
  return order.placedOn;
}

export function dueDate(order: Order): string {
  return addDays(order.placedOn, order.dueInDays ?? 14);
}

/**
 * Build an invoice from an order. Pure: no I/O, no clock.
 * Tax is computed on the discounted subtotal, and on shipping where the region taxes it.
 */
export function buildInvoice(order: Order, rules: DiscountRule[] = [], issuedOn?: string): Invoice {
  if (!isCurrency(order.currency)) throw new Error(`unsupported currency: ${order.currency}`);
  const region = REGIONS[order.region];
  if (!region) throw new Error(`unknown region: ${order.region}`);
  for (const rule of rules) validateRule(rule);

  const lines: InvoiceLine[] = order.lines.map((l) => ({
    sku: l.sku,
    description: l.description,
    quantity: l.quantity,
    unitPrice: l.unitPrice,
    amount: lineAmount(l),
  }));
  const subtotal = sum(lines.map((l) => l.amount));

  const discounts = bestCombination(rules, {
    subtotal,
    currency: order.currency,
    couponCodes: order.couponCodes,
    today: order.placedOn,
  });
  const discountedSubtotal = Math.max(0, subtotal - discounts.reduce((a, d) => a + d.amount, 0));
  const shipping = Math.max(0, order.shipping);
  const taxable = region.taxShipping ? discountedSubtotal + shipping : discountedSubtotal;
  const tax = applyRate(taxable, region.rate);
  const total = discountedSubtotal + shipping + tax;

  const issued = issuedOn ?? issueDate(order);
  const fmt = (m: number) => formatAmount(m, order.currency);
  return {
    orderId: order.id,
    currency: order.currency,
    issuedOn: issued,
    dueOn: dueDate({ ...order, placedOn: issued }),
    lines,
    subtotal,
    discounts,
    discountedSubtotal,
    shipping,
    tax,
    total,
    formatting: { subtotal: fmt(subtotal), tax: fmt(tax), total: fmt(total) },
  };
}

/** Plain-text invoice for email. */
export function renderInvoice(invoice: Invoice): string {
  const fmt = (m: number) => formatAmount(m, invoice.currency);
  const out: string[] = [];
  out.push(`INVOICE ${invoice.orderId} · ${invoice.issuedOn} · due ${invoice.dueOn}`);
  for (const l of invoice.lines) {
    out.push(`${l.quantity} × ${l.description} @ ${fmt(l.unitPrice)} = ${fmt(l.amount)}`);
  }
  out.push(`Subtotal: ${fmt(invoice.subtotal)}`);
  for (const d of invoice.discounts) out.push(`Discount ${d.code}: −${fmt(d.amount)}`);
  if (invoice.shipping > 0) out.push(`Shipping: ${fmt(invoice.shipping)}`);
  out.push(`Tax: ${fmt(invoice.tax)}`);
  out.push(`TOTAL: ${fmt(invoice.total)}`);
  const s = spec(invoice.currency);
  out.push(`All amounts in ${s.code} (${s.minorUnits} minor units).`);
  return out.join("\n");
}

/** Parse a "2 x Widget @ 1,299.50" quick-entry line. */
export function parseQuickLine(text: string, currency: Currency): OrderLine {
  // Parse deterministically instead of one backtracking regex (SonarQube typescript:S8786).
  const at = text.indexOf("@");
  const separator = at === -1 ? -1 : text.slice(0, at).search(/[x×]/);
  if (at === -1 || separator < 1) throw new Error(`cannot parse line: ${text}`);
  const quantityText = text.slice(0, separator).trim();
  const description = text.slice(separator + 1, at).trim();
  const priceText = text.slice(at + 1).trim();
  if (!/^\d+$/.test(quantityText) || !description || !priceText) {
    throw new Error(`cannot parse line: ${text}`);
  }
  return {
    sku: `Q-${description.slice(0, 8).toUpperCase().replace(/\s+/g, "-")}`,
    description,
    quantity: Number(quantityText),
    unitPrice: parseAmount(priceText, currency),
  };
}

export function validateOrder(order: Order): string[] {
  const problems: string[] = [];
  if (!order.id) problems.push("order id is required");
  if (!isCurrency(order.currency)) problems.push(`unsupported currency ${order.currency}`);
  if (!REGIONS[order.region]) problems.push(`unknown region ${order.region}`);
  if (order.lines.length === 0) problems.push("an order needs at least one line");
  try {
    parseIsoDate(order.placedOn);
  } catch {
    problems.push(`placedOn is not an ISO date: ${order.placedOn}`);
  }
  if (order.shipping < 0 || !Number.isInteger(order.shipping)) problems.push("shipping must be a non-negative integer");
  for (const l of order.lines) {
    if (l.quantity <= 0) problems.push(`${l.sku}: quantity must be positive`);
    if (l.unitPrice < 0) problems.push(`${l.sku}: price must not be negative`);
  }
  if ((order.dueInDays ?? 14) < 0) problems.push("dueInDays must not be negative");
  return problems;
}

export function invoiceFilename(invoice: Invoice): string {
  return `invoice-${invoice.orderId}-${formatIsoDate(parseIsoDate(invoice.issuedOn))}.txt`;
}
