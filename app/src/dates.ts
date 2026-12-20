/** Calendar helpers for billing periods. Dates are ISO yyyy-mm-dd and are handled in UTC. */

const DAY_MS = 86_400_000;

export function parseIsoDate(value: string): Date {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) throw new Error(`bad ISO date: ${value}`);
  const [y, m, d] = [Number(match[1]), Number(match[2]), Number(match[3])];
  const date = new Date(Date.UTC(y, m - 1, d));
  if (date.getUTCFullYear() !== y || date.getUTCMonth() !== m - 1 || date.getUTCDate() !== d) {
    throw new Error(`not a calendar date: ${value}`);
  }
  return date;
}

export function formatIsoDate(date: Date): string {
  return date.toISOString().slice(0, 10);
}

export function isLeapYear(year: number): boolean {
  return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
}

export function daysInMonth(year: number, month: number): number {
  if (month < 1 || month > 12) throw new Error(`month out of range: ${month}`);
  const lengths = [31, isLeapYear(year) ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  return lengths[month - 1]!;
}

export function addDays(iso: string, days: number): string {
  const d = parseIsoDate(iso);
  return formatIsoDate(new Date(d.getTime() + days * DAY_MS));
}

export function daysBetween(from: string, to: string): number {
  return Math.round((parseIsoDate(to).getTime() - parseIsoDate(from).getTime()) / DAY_MS);
}

/**
 * The anniversary of `anchor` in the month of `on`, clamped to the last day of that month.
 * A subscription anchored on the 31st renews on the 30th (or 28/29 Feb) in shorter months.
 */
export function anniversary(anchor: string, on: string): string {
  const a = parseIsoDate(anchor);
  const o = parseIsoDate(on);
  const day = Math.min(a.getUTCDate(), daysInMonth(o.getUTCFullYear(), o.getUTCMonth() + 1));
  return formatIsoDate(new Date(Date.UTC(o.getUTCFullYear(), o.getUTCMonth(), day)));
}

/** The next renewal after `after`, given a billing anchor and a number of months per cycle. */
export function nextRenewal(anchor: string, after: string, cycleMonths: number): string {
  if (cycleMonths < 1) throw new Error("cycle must be at least one month");
  const start = parseIsoDate(anchor);
  const cut = parseIsoDate(after);
  let periods = 0;
  while (periods < 1200) {
    const month = start.getUTCMonth() + periods * cycleMonths;
    const year = start.getUTCFullYear() + Math.floor(month / 12);
    const day = Math.min(start.getUTCDate(), daysInMonth(year, (month % 12) + 1));
    const candidate = new Date(Date.UTC(year, month % 12, day));
    if (candidate.getTime() > cut.getTime()) return formatIsoDate(candidate);
    periods += 1;
  }
  throw new Error("renewal search exceeded 100 years");
}

/** Months of service between two dates, counting a started month as one. */
export function billableMonths(from: string, to: string): number {
  const a = parseIsoDate(from);
  const b = parseIsoDate(to);
  if (b.getTime() < a.getTime()) return 0;
  let months = (b.getUTCFullYear() - a.getUTCFullYear()) * 12 + (b.getUTCMonth() - a.getUTCMonth());
  if (b.getUTCDate() > 0) months += 1;
  return Math.max(months, 1);
}
