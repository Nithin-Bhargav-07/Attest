import { jsonObjectSchema, tool, type JsonValue } from "@future-agi/omega-core";
import { ROOT, log, readJson, writeJson } from "./lib/paths.js";
import { loadState, saveState, nextIssue, collectIssues, mergeQueue, type QueueItem } from "./lib/queue.js";
import { reproduce, freeze, fix, verify, admit, readArtifact, artifactPath, type Receipt } from "./lib/steps.js";
import { gateStatus } from "./lib/sonar.js";
import { git } from "./lib/github.js";

/** The supervisor writes the issue under work before submitting the run; tools read it from disk. */
export function issueInputPath(key: string): string {
  return artifactPath(key, "input.json");
}

function inputFor(key: string): { night: string; item: QueueItem } {
  const v = readJson<{ night: string; item: QueueItem } | null>(issueInputPath(key), null);
  if (!v) throw new Error(`no prepared issue for ${key}`);
  return v;
}

function markIssue(night: string, key: string, patch: Partial<QueueItem>): void {
  const state = loadState(night);
  const item = state.queue.find((q) => q.key === key);
  if (item) Object.assign(item, patch);
  saveState(state);
}

const schema = (props: Record<string, "string" | "number">, required: string[]) =>
  jsonObjectSchema(props, { required, additionalProperties: false });

/** Tool results are JSON; every branch returns a fully-defined object (no undefined values). */
function json(value: Record<string, unknown>): JsonValue {
  return value as unknown as JsonValue;
}

export const crewTools = [
  tool({
    name: "reproduce_and_freeze",
    description:
      "For the issue given to this run: have Tirion write a failing regression test, run it to confirm it fails, and freeze its hash. Call this first.",
    inputSchema: schema({ issueKey: "string" }, ["issueKey"]),
    async execute(input: any) {
      const { night, item } = inputFor(String(input.issueKey));
      const rep = await reproduce(item, night);
      if (!rep.ok) {
        markIssue(night, item.key, { status: "refused", note: rep.reason ?? "could not produce a test" });
        log(night, { step: "refused", issue: item.key, reason: rep.reason ?? "no test" });
        return json({ ok: false, reason: rep.reason ?? "no usable test was produced", next: "escalate" });
      }
      const frozen = await freeze(item, rep.testPath, night);
      markIssue(night, item.key, { status: "frozen" });
      return json({
        ok: Boolean(frozen),
        issueKey: item.key,
        testPath: rep.testPath,
        claim: rep.claim,
        literals: frozen?.literals ?? 0,
        next: frozen ? "fix" : "escalate",
      });
    },
  }),

  tool({
    name: "fix",
    description:
      "Hand the failing test's output (never its assertions) to Tirion and let it change source under app/. Returns whether the tree changed.",
    inputSchema: schema({ issueKey: "string", attempt: "number" }, ["issueKey"]),
    async execute(input: any) {
      const { night, item } = inputFor(String(input.issueKey));
      // The supervisor's attempt counter is authoritative; a model repeating "attempt 1" must not
      // overwrite the previous attempt's prompt or diff.
      const attempt = item.attempts || Number(input.attempt ?? 1);
      const rep = readArtifact<{ testPath: string } | null>(item.key, "reproduce.json", null);
      if (!rep) return json({ ok: false, reason: "nothing was reproduced for this issue" });
      const r = await fix(item, rep.testPath, night, attempt);
      if (!r.diff.trim()) {
        return json({ ok: false, changed: false, diffBytes: 0, classification: r.ok ? "no_change" : "tirion_failed", next: "retry_or_escalate" });
      }
      markIssue(night, item.key, { status: "fixed" });
      return json({ ok: true, changed: true, diffBytes: r.diff.length, next: "verify" });
    },
  }),

  tool({
    name: "verify",
    description:
      "Independently check the frozen test passes, the full suite does not regress, and the guard blocks test edits or leaked literals.",
    inputSchema: schema({ issueKey: "string" }, ["issueKey"]),
    async execute(input: any) {
      const { night, item } = inputFor(String(input.issueKey));
      const rep = readArtifact<{ testPath: string } | null>(item.key, "reproduce.json", null);
      const frozen = readArtifact<{ literals?: number } | null>(item.key, "freeze.json", null);
      if (!rep) return json({ ok: false, reason: "nothing was reproduced for this issue" });
      // Out-of-order tool calls are a model mistake, not a verdict on the issue: do not refuse it.
      // Read the live queue item: input.json is the snapshot taken when the issue
      // was dispatched, before fix() advanced the status.
      const live = loadState(night).queue.find((q) => q.key === item.key);
      if (live && live.status !== "fixed" && live.status !== "verified") {
        return json({ ok: false, reason: "there is no fix in the tree to verify yet; call fix first", next: "fix" });
      }
      const v = await verify(item, rep.testPath, night);
      const baseline = readArtifact<{ failed: boolean } | null>(item.key, "baseline.json", null);
      const baselineOk = item.lane === "bug" ? Boolean(baseline?.failed) : baseline?.failed === false;
      const allOk = baselineOk && v.checks.frozenTest && v.checks.suiteNoRegression && v.checks.noLeak && v.checks.diffAllowed && v.after.testPassed;
      const receipt: Receipt = {
        version: 1,
        issue: { key: item.key, rule: item.rule, path: item.path, line: item.line, message: item.message, lane: item.lane, source: item.source },
        claim: readArtifact<{ claim?: string } | null>(item.key, "reproduce.json", { claim: "" })?.claim ?? "",
        test: { path: rep.testPath, sha256: readArtifact<{ sha256: string } | null>(item.key, "freeze.json", { sha256: "" })!.sha256 },
        baseline: { testFailed: Boolean(baseline?.failed), detail: baseline?.failed ? "test failed before the fix" : "characterization test passed before the refactor" },
        after: { testPassed: v.after.testPassed, suitePassed: v.after.suitePassed },
        leak: { literals: frozen?.literals ?? 0, violations: v.leak.violations },
        patch: await patchSummary(),
        checks: v.checks,
        sonarFinding: { verdict: "unverified", reason: "The original finding has not yet been confirmed fixed on main; the quality gate alone is not proof." },
        night,
        createdAt: new Date().toISOString(),
      };
      writeJson(artifactPath(item.key, "receipt.json"), receipt);
      writeJson(artifactPath(item.key, "verify.json"), { ok: allOk && baselineOk, detail: v.detail, baselineOk });
      markIssue(night, item.key, { status: allOk && baselineOk ? "verified" : "refused", note: allOk && baselineOk ? undefined : v.detail });
      return json({ ok: allOk && baselineOk, detail: v.detail, baselineOk, next: allOk && baselineOk ? "admit" : "escalate" });
    },
  }),

  tool({
    name: "admit",
    description: "Commit the verified change on a branch named for the issue, push it, and open a pull request. Safe to call twice.",
    inputSchema: schema({ issueKey: "string" }, ["issueKey"]),
    async execute(input: any) {
      const { night, item } = inputFor(String(input.issueKey));
      const receipt = readArtifact<Receipt | null>(item.key, "receipt.json", null);
      if (!receipt) return json({ ok: false, reason: "no receipt to admit" });
      try {
        const pr = await admit(item, receipt, night);
        writeJson(artifactPath(item.key, "receipt.json"), receipt);
        markIssue(night, item.key, { status: "admitted", note: undefined });
        return json({ ok: true, pr: pr.number, url: pr.url });
      } catch (err) {
        log(night, { step: "admit_failed", issue: item.key, error: String(err).slice(0, 300) });
        return json({ ok: false, reason: String(err).slice(0, 300) });
      }
    },
  }),

  tool({
    name: "escalate",
    description: "Stop work on this issue and record why, for the morning report. Use when a check failed or the issue cannot be verified.",
    inputSchema: schema({ issueKey: "string", reason: "string" }, ["issueKey", "reason"]),
    async execute(input: any) {
      const { night, item } = inputFor(String(input.issueKey));
      markIssue(night, item.key, { status: "refused", note: String(input.reason).slice(0, 300) });
      log(night, { step: "escalate", issue: item.key, reason: String(input.reason).slice(0, 300) });
      return json({ ok: true, recorded: true });
    },
  }),
];

async function patchSummary(): Promise<{ files: string[]; sha256: string }> {
  const { createHash } = await import("node:crypto");
  const diff = await git(["diff", "--name-only"]);
  const files = diff.split("\n").map((s) => s.trim()).filter(Boolean);
  const stat = await git(["diff", "--stat"]);
  return { files, sha256: createHash("sha256").update(stat).digest("hex") };
}

/** Used by `attest doctor` and the supervisor, not by the model. */
export async function discover(night: string): Promise<{ added: number; total: number }> {
  const state = loadState(night);
  const incoming = await collectIssues();
  const merged = mergeQueue(state, incoming);
  state.lastCollectAt = new Date().toISOString();
  saveState(state);
  log(night, { step: "collect", added: merged.added, total: merged.total, gate: undefined });
  return merged;
}

export { gateStatus, nextIssue, ROOT };
export type { QueueItem };
