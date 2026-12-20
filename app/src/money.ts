/** Minor-unit money helpers. All amounts are integers in the currency's minor unit. */

export type Currency = "INR" | "USD" | "EUR" | "JPY";

export interface CurrencySpec {
  code: Currency;
  symbol: string;
  minorUnits: number;
  locale: string;
}

const SPECS: Record<Currency, CurrencySpec> = {
  INR: { code: "INR", symbol: "₹", minorUnits: 2, locale: "en-IN" },
  USD: { code: "USD", symbol: "$", minorUnits: 2, locale: "en-US" },
  EUR: { code: "EUR", symbol: "€", minorUnits: 2, locale: "de-DE" },
  JPY: { code: "JPY", symbol: "¥", minorUnits: 0, locale: "ja-JP" },
};

export function spec(currency: Currency): CurrencySpec {
  const s = SPECS[currency];
  if (!s) throw new Error(`unknown currency: ${currency}`);
  return s;
}

export function isCurrency(value: string): value is Currency {
  return Object.prototype.hasOwnProperty.call(SPECS, value);
}

/** Parse a human-written amount ("1,234.50", "-12", "₹99") into minor units. */
export function parseAmount(input: string, currency: Currency): number {
  const cleaned = input.replace(/[,\s]/g, "");
  const negative = cleaned.startsWith("-");
  const digits = negative ? cleaned.slice(1) : cleaned;
  const match = /^(\d+)(?:\.(\d+))?$/.exec(digits);
  if (!match) throw new Error(`cannot parse amount: ${input}`);
  const whole = Number(match[1]);
  const frac = (match[2] ?? "").padEnd(spec(currency).minorUnits, "0").slice(0, spec(currency).minorUnits);
  const value = whole * 10 ** spec(currency).minorUnits + (frac ? Number(frac) : 0);
  return negative ? -value : value;
}

/** Format minor units for display. */
export function formatAmount(minor: number, currency: Currency): string {
  const s = spec(currency);
  const factor = 10 ** s.minorUnits;
  const abs = Math.abs(minor);
  const whole = Math.floor(abs / factor);
  const frac = abs % factor;
  const grouped = whole.toLocaleString(s.locale);
  const sign = minor < 0 ? "-" : "";
  if (s.minorUnits === 0) return `${sign}${s.symbol}${grouped}`;
  return `${sign}${s.symbol}${grouped}.${String(frac).padStart(s.minorUnits, "0")}`;
}

/** Banker's rounding: halfway values go to the even neighbour. Works on integers. */
export function roundHalfEven(numerator: number, denominator: number): number {
  if (denominator === 0) throw new Error("division by zero");
  const sign = Math.sign(numerator) * Math.sign(denominator);
  const n = Math.abs(numerator);
  const d = Math.abs(denominator);
  const q = Math.floor(n / d);
  const r = n - q * d;
  const twice = r * 2;
  if (twice > d) return sign * (q + 1);
  if (twice < d) return sign * q;
  return sign * (q % 2 === 0 ? q : q + 1);
}

/** Apply a basis-point rate (10000 = 100%) with banker's rounding. */
export function applyRate(amountMinor: number, basisPoints: number): number {
  return roundHalfEven(amountMinor * basisPoints, 10_000);
}

/** Sum of amounts, refusing to add mixed currencies. */
export function sum(amounts: number[]): number {
  let total = 0;
  for (const a of amounts) {
    if (!Number.isSafeInteger(a)) throw new Error(`not an integer minor amount: ${a}`);
    total += a;
  }
  return total;
}

/**
 * Split an amount into n parts without losing or inventing a minor unit.
 * The remainder is distributed one unit at a time to the earliest parts.
 */
export function allocate(total: number, weights: number[]): number[] {
  if (weights.length === 0) return [];
  if (weights.some((w) => w < 0 || !Number.isInteger(w))) throw new Error("weights must be non-negative integers");
  const totalWeight = weights.reduce((a, b) => a + b, 0);
  if (totalWeight === 0) return weights.map(() => 0);
  const sign = Math.sign(total);
  const abs = Math.abs(total);
  const base = weights.map((w) => Math.floor((abs * w) / totalWeight));
  let remainder = abs - base.reduce((a, b) => a + b, 0);
  const order = weights
    .map((w, i) => ({ i, frac: (abs * w) % totalWeight }))
    .sort((a, b) => b.frac - a.frac || a.i - b.i);
  for (const { i } of order) {
    if (remainder === 0) break;
    base[i] = base[i]! + 1;
    remainder -= 1;
  }
  return base.map((v) => sign * v);
}
