import { existsSync } from "node:fs";
import { join } from "node:path";
import { STATE_DIR, nightId, readJson, writeJson } from "./paths.js";
import { listIssues, type SonarIssue } from "./sonar.js";

export type Lane = "bug" | "refactor";
export type IssueStatus = "queued" | "claimed" | "reproduced" | "frozen" | "fixed" | "verified" | "admitted" | "refused" | "skipped";

export interface QueueItem {
  key: string;
  rule: string;
  severity: string;
  type: string;
  path: string;
  line?: number;
  message: string;
  lane: Lane;
  source: string;
  status: IssueStatus;
  attempts: number;
  note?: string;
}

export interface NightState {
  night: string;
  startedAt: string;
  shiftHours: number;
  /** Commit pinned at shift start; every reset returns here, even if a tool committed on main. */
  baseSha?: string;
  queue: QueueItem[];
  lastCollectAt?: string;
}

function statePath(night: string): string {
  return join(STATE_DIR, `${night}.json`);
}

export function loadState(night = nightId()): NightState {
  return readJson<NightState>(statePath(night), {
    night,
    startedAt: new Date().toISOString(),
    shiftHours: Number(process.env.ATTEST_SHIFT_HOURS ?? 8),
    queue: [],
  });
}

export function saveState(state: NightState): void {
  writeJson(statePath(state.night), state);
}

/**
 * Crash-class rules only. Everything else is refactor lane: a bug fix is only attempted where the
 * failure is reproducible, and the allowlist is the reason we can say that honestly.
 */
export function loadAllowlist(): Set<string> {
  const rules = readJson<{ crashClass?: string[] }>(join(process.cwd(), "rules.json"), {});
  return new Set(rules.crashClass ?? []);
}

export function classify(issue: SonarIssue, allow: Set<string>): Lane {
  return allow.has(issue.rule) ? "bug" : "refactor";
}

/** Dedupe by issue key, and keep a claimed issue claimed across restarts. */
export function mergeQueue(state: NightState, incoming: QueueItem[]): { added: number; total: number } {
  const seen = new Set(state.queue.map((q) => q.key));
  let added = 0;
  for (const item of incoming) {
    if (seen.has(item.key)) continue;
    state.queue.push(item);
    seen.add(item.key);
    added++;
  }
  return { added, total: state.queue.length };
}

export async function collectIssues(): Promise<QueueItem[]> {
  const allow = loadAllowlist();
  const issues = await listIssues();
  return issues.map((i) => ({
    key: i.key,
    rule: i.rule,
    severity: i.severity,
    type: i.type,
    path: i.path,
    line: i.line,
    message: i.message,
    lane: classify(i, allow),
    source: "sonar",
    status: "queued" as IssueStatus,
    attempts: 0,
  }));
}

const RETRYABLE_IN_FLIGHT = new Set(["claimed", "reproduced", "frozen", "fixed"]);

export function nextIssue(state: NightState): QueueItem | undefined {
  const open = state.queue.filter(
    (q) => q.status === "queued" || (RETRYABLE_IN_FLIGHT.has(q.status) && q.attempts < 2),
  );
  // Crash-class defects first (the lane with a falsifiable failing test), then refactors.
  return open.find((q) => q.lane === "bug") ?? open[0];
}

export function stateFileExists(night: string): boolean {
  return existsSync(statePath(night));
}
