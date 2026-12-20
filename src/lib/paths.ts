import { mkdirSync, readFileSync, writeFileSync, existsSync, appendFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";

export const ROOT = resolve(import.meta.dirname, "..", "..");
export const ATTEST = join(ROOT, ".attest");
export const STATE_DIR = join(ATTEST, "state");
export const WORK_DIR = join(ATTEST, "work");
export const RECEIPT_DIR = join(ATTEST, "receipts");
export const RUNS_DIR = join(ROOT, "runs");

export function ensureDirs(): void {
  for (const d of [ATTEST, STATE_DIR, WORK_DIR, RECEIPT_DIR, RUNS_DIR]) mkdirSync(d, { recursive: true });
}

export function nightId(now = new Date()): string {
  // IST, because the event and the operator are in IST and "the night of the 20th" must not drift.
  const ist = new Date(now.getTime() + 5.5 * 3600 * 1000);
  return ist.toISOString().slice(0, 10);
}

export function readJson<T>(path: string, fallback: T): T {
  if (!existsSync(path)) return fallback;
  try {
    return JSON.parse(readFileSync(path, "utf8")) as T;
  } catch {
    return fallback;
  }
}

export function writeJson(path: string, value: unknown): void {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, JSON.stringify(value, null, 2) + "\n");
}

/** Append-only, machine-written. This is the log rule 06 and rule 09 are about. */
export function log(night: string, event: Record<string, unknown>): void {
  mkdirSync(RUNS_DIR, { recursive: true });
  const line = JSON.stringify({ ts: new Date().toISOString(), ...event });
  appendFileSync(join(RUNS_DIR, `${night}.log`), line + "\n");
}
