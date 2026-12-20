import { test } from "node:test";
import assert from "node:assert/strict";
import { addDays, anniversary, billableMonths, daysBetween, daysInMonth, isLeapYear, nextRenewal, parseIsoDate } from "../../app/src/dates.ts";

test("leap years and month lengths", () => {
  assert.equal(isLeapYear(2024), true);
  assert.equal(isLeapYear(2100), false);
  assert.equal(isLeapYear(2000), true);
  assert.equal(daysInMonth(2024, 2), 29);
  assert.equal(daysInMonth(2025, 2), 28);
  assert.throws(() => daysInMonth(2025, 13));
});

test("parseIsoDate rejects impossible calendar dates", () => {
  assert.throws(() => parseIsoDate("2025-02-29"));
  assert.equal(parseIsoDate("2024-02-29").toISOString().slice(0, 10), "2024-02-29");
});

test("addDays and daysBetween cross month and year boundaries", () => {
  assert.equal(addDays("2026-12-30", 3), "2027-01-02");
  assert.equal(daysBetween("2026-01-01", "2026-03-01"), 59);
});

test("anniversary clamps to the last day of shorter months", () => {
  assert.equal(anniversary("2026-01-31", "2026-02-10"), "2026-02-28");
  assert.equal(anniversary("2024-01-31", "2024-02-10"), "2024-02-29");
  assert.equal(anniversary("2026-01-15", "2026-03-31"), "2026-03-15");
});

test("nextRenewal finds the first cycle date strictly after the cutoff", () => {
  assert.equal(nextRenewal("2026-01-31", "2026-02-28", 1), "2026-03-31");
  assert.equal(nextRenewal("2026-01-15", "2026-01-15", 1), "2026-02-15");
  assert.equal(nextRenewal("2026-01-15", "2026-01-14", 3), "2026-01-15");
  assert.throws(() => nextRenewal("2026-01-15", "2026-01-14", 0));
});

test("billableMonths counts a started month as one", () => {
  assert.equal(billableMonths("2026-01-01", "2026-01-31"), 1);
  assert.equal(billableMonths("2026-01-01", "2026-03-02"), 3);
  assert.equal(billableMonths("2026-03-02", "2026-03-01"), 0);
});
