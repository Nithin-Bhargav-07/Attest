import {
  ChatCompletionsCompatibleProvider,
  DurableRunController,
  DurableRunWorker,
  FileDurableRunStore,
  OmegaRuntime,
  ProviderRegistry,
  ToolRegistry,
  type AgentSpec,
} from "@future-agi/omega-core";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { ROOT, RUNS_DIR, ensureDirs, log, nightId, readJson, writeJson } from "./lib/paths.js";
import { loadState, saveState, nextIssue, mergeQueue, collectIssues, stateFileExists, type QueueItem } from "./lib/queue.js";
import { crewTools, issueInputPath } from "./tools.js";
import { admit, issueDir, readArtifact, safeKey, type Receipt } from "./lib/steps.js";
import { run } from "./lib/exec.js";
import { findingStatus, gateStatus } from "./lib/sonar.js";
import { isDailyQuotaText, isRateLimitText, MAX_RATE_LIMIT_RETRIES, rateLimitWaitMs, sleepMs } from "./lib/retry.js";

const SLEEP_MS = Number(process.env.ATTEST_POLL_MS ?? 120_000);
const COLLECT_INTERVAL_MS = Number(process.env.ATTEST_COLLECT_MS ?? 10 * 60 * 1000);
const RECOVER_MS = 30_000;
const MAX_ATTEMPTS = 2;
const MAX_TURNS = 30;

function loadEnv(): void {
  try {
    const text = readFileSync(join(ROOT, ".env"), "utf8");
    for (const line of text.split("\n")) {
      const m = /^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/.exec(line);
      if (m && !process.env[m[1]!]) process.env[m[1]!] = m[2]!.replace(/^["']|["']$/g, "");
    }
  } catch {
    /* no .env: rely on the environment */
  }
}

function modelName(): string {
  return process.env.MODEL_NAME ?? "gemini-3.5-flash-lite";
}

function agentSpec(): AgentSpec {
  const spec = JSON.parse(readFileSync(join(ROOT, "omega.agent.json"), "utf8")) as AgentSpec;
  // The registry is keyed by provider id, which is the model wire name. Keep them consistent.
  return { ...spec, model: modelName() };
}

function buildRuntime(night: string): OmegaRuntime {
  const apiKey = process.env.GEMINI_API_KEY ?? process.env.GOOGLE_API_KEY;
  if (!apiKey) throw new Error("GEMINI_API_KEY is not set (see .env.example)");
  const model = modelName();
  const baseFetch = globalThis.fetch;
  // The free tier's 15 requests/minute limit is per model and shared with Tirion child processes.
  // Wait out a per-minute 429 here so a busy minute never fails the durable run; give up at once on
  // a daily quota, which waiting cannot cure.
  const rateLimitAwareFetch: typeof fetch = async (input, init) => {
    let response = await baseFetch(input, init);
    for (let attempt = 0; response.status === 429 && attempt < MAX_RATE_LIMIT_RETRIES; attempt += 1) {
      const body = await response.clone().text().catch(() => "");
      if (isDailyQuotaText(body)) break;
      const waitMs = rateLimitWaitMs(body, attempt);
      log(night, { step: "model_retry", status: response.status, attempt: attempt + 1, waitMs });
      await response.body?.cancel().catch(() => undefined);
      await sleepMs(waitMs);
      response = await baseFetch(input, init);
    }
    return response;
  };
  const provider = new ChatCompletionsCompatibleProvider({
    id: model,
    model,
    baseUrl: process.env.MODEL_BASE_URL ?? "https://generativelanguage.googleapis.com/v1beta/openai",
    apiKey,
    fetch: rateLimitAwareFetch,
  });
  const providers = new ProviderRegistry().register(provider);
  const tools = new ToolRegistry();
  for (const t of crewTools) tools.register(t);
  return new OmegaRuntime({ providers, tools, maxTurns: MAX_TURNS });
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Back to a clean main at the night's pinned base: the next issue must branch from it, not from the previous fix. */
async function resetTreeToMain(night: string): Promise<void> {
  const head = await run("git", ["rev-parse", "--abbrev-ref", "HEAD"], { cwd: ROOT });
  if (head.code !== 0) return;
  const base = loadState(night).baseSha;
  await run("git", ["checkout", "-f", "main"], { cwd: ROOT });
  // Move the main ref itself back to the pinned base: a Tirion child with workspace access can
  // commit on the current branch, and that commit must never become the next issue's base.
  await run("git", ["reset", "--hard", base ?? "main"], { cwd: ROOT });
  await run("git", ["clean", "-fd", "app", "src", "tests/regression"], { cwd: ROOT });
}

function describeRunFailure(rec: { status: string; error?: string; id: string }): string {
  return `run ${rec.id} ended ${rec.status}${rec.error ? `: ${String(rec.error).slice(0, 200)}` : ""}`;
}

const IN_FLIGHT = new Set(["claimed", "reproduced", "frozen", "fixed"]);

/**
 * A durable run that failed or ended without reaching admit leaves its issue in an in-flight
 * status (claimed / frozen / fixed — the model may already have called some tools). Count the
 * attempt, keep the item retryable while attempts remain, and refuse it when the cap is reached.
 */
function noteRunStopped(night: string, key: string, rec: { status: string; error?: string; id: string }): void {
  const st = loadState(night);
  const q = st.queue.find((x) => x.key === key);
  if (!q || !IN_FLIGHT.has(q.status) || q.note) return;
  q.note = rec.status === "failed" ? describeRunFailure(rec) : "run ended before the procedure finished";
  if (q.attempts >= MAX_ATTEMPTS) {
    q.status = "refused";
    log(night, { step: "refused", issue: q.key, reason: q.note });
  }
  saveState(st);
}

/** Map a recovered run record back to its queue item via its durable session id. */
function keyForRun(night: string, rec: { sessionId?: string }): string | undefined {
  const st = loadState(night);
  const prefix = `attest-${night}-`;
  const sid = typeof rec.sessionId === "string" ? rec.sessionId : "";
  if (sid.startsWith(prefix)) {
    const slug = sid.slice(prefix.length).replace(/-\d+$/, "");
    const found = st.queue.find((q) => safeKey(q.key) === slug);
    if (found) return found.key;
  }
  const inflight = st.queue.filter((q) => IN_FLIGHT.has(q.status));
  return inflight.length === 1 ? inflight[0]!.key : undefined;
}

/**
 * Put back the exam and the saved fix for an item that reached `verified` before its admit step
 * was interrupted. Runs on a tree reset to main; admits only what the receipt already verified.
 */
async function reconstructVerified(item: QueueItem, receipt: Receipt, night: string): Promise<void> {
  const dir = issueDir(item.key);
  const hash = (s: string) => createHash("sha256").update(s).digest("hex");
  const savedTest = join(dir, "frozen.test.ts");
  if (!existsSync(savedTest)) throw new Error("no saved frozen test to restore");
  const bytes = readFileSync(savedTest);
  if (hash(bytes.toString("utf8")) !== receipt.test.sha256) {
    throw new Error("saved frozen test does not match the receipt hash");
  }
  mkdirSync(join(ROOT, "tests/regression"), { recursive: true });
  writeFileSync(join(ROOT, receipt.test.path), bytes);

  const diffs = readdirSync(dir)
    .map((name) => ({ name, m: /^fix-(\d+)\.diff$/.exec(name) }))
    .filter((x) => x.m)
    .sort((a, b) => Number(a.m![1]) - Number(b.m![1]));
  const last = diffs
    .reverse()
    .find((d) => readFileSync(join(dir, d.name), "utf8").trim().length > 0);
  if (!last) throw new Error("no saved fix diff to re-apply");
  const patch = join(dir, "reapply.patch");
  writeFileSync(patch, readFileSync(join(dir, last.name)));
  const ap = await run("git", ["apply", "--whitespace=nowarn", patch], { cwd: ROOT });
  if (ap.code !== 0) throw new Error(`saved fix diff did not apply: ${(ap.stderr || ap.stdout).slice(0, 200)}`);
  log(night, { step: "reconstruct", issue: item.key, test: receipt.test.path, diff: last.name });
}

/** Re-apply the deterministic steps that need no model: admitting an already verified issue. */
async function admitVerified(night: string): Promise<boolean> {
  let did = false;
  const st = loadState(night);
  for (const item of st.queue) {
    if (item.status !== "verified") continue;
    const existing = readArtifact<{ number: number; url: string } | null>(item.key, "pr.json", null);
    if (existing) {
      item.status = "admitted";
      item.note = undefined;
      saveState(st);
      log(night, { step: "admit_recovered", issue: item.key, pr: existing.number });
      did = true;
    }
  }
  const ready = loadState(night).queue.filter(
    (q) => q.status === "verified" && !readArtifact<unknown>(q.key, "pr.json", null),
  );
  if (ready.length === 0) return did;
  for (const item of ready) {
    const receipt = readArtifact<Receipt | null>(item.key, "receipt.json", null);
    if (!receipt) {
      markItem(night, item.key, { status: "refused", note: "verified item has no receipt on disk" });
      log(night, { step: "refused", issue: item.key, reason: "verified item has no receipt on disk" });
      continue;
    }
    try {
      await resetTreeToMain(night);
      await reconstructVerified(item, receipt, night);
      const pr = await admit(item, receipt, night);
      markItem(night, item.key, { status: "admitted", note: undefined });
      log(night, { step: "admit_recovered", issue: item.key, pr: pr.number });
    } catch (err) {
      const reason = `admit failed: ${String(err).slice(0, 200)}`;
      markItem(night, item.key, { status: "refused", note: reason });
      log(night, { step: "refused", issue: item.key, reason });
    }
  }
  return true;
}

function markItem(night: string, key: string, patch: Partial<QueueItem>): void {
  const state = loadState(night);
  const item = state.queue.find((q) => q.key === key);
  if (item) Object.assign(item, patch);
  saveState(state);
}

async function main(): Promise<void> {
  loadEnv();
  ensureDirs();
  const night = process.env.ATTEST_NIGHT ?? nightId();
  const shiftHours = Number(process.env.ATTEST_SHIFT_HOURS ?? 8);

  const resumed = stateFileExists(night);
  const state = loadState(night);
  state.shiftHours = shiftHours;
  // startedAt persists in the state file: a restart resumes the same shift clock, it does not reset it.
  const startedAt = new Date(state.startedAt);
  if (!state.baseSha) {
    // Pin the base once. Local main can move if a workspace shell commits; resets use this SHA.
    const base = await run("git", ["rev-parse", "main"], { cwd: ROOT });
    if (base.code === 0 && base.stdout.trim()) state.baseSha = base.stdout.trim();
  }
  saveState(state);

  const runtime = buildRuntime(night);
  const store = new FileDurableRunStore(join(ROOT, ".omega", `runs-${night}.json`));
  const controller = new DurableRunController({ runtime, store });
  const spec = agentSpec();

  const elapsed = () => (Date.now() - startedAt.getTime()) / 3_600_000;

  // After a hard kill, a child tirion from the dead supervisor can still be running (possibly
  // stuck, since its parent is gone). Its tool turn is already recorded as started, so Omega marks
  // it indeterminate and attempt 2 runs from persisted artifacts; a short grace lets a finishing
  // child leave cleanly, then the orphan is terminated so it cannot hold recovery hostage or race
  // the tree reset.
  async function orphanTirionPids(): Promise<string[]> {
    // Only consider children using this workspace, never another Attest installation.
    const escapedRoot = ROOT.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const pg = await run("pgrep", ["-f", `tirion .*--prompt @${escapedRoot}/\\.attest/work/`], { cwd: ROOT });
    return pg.code === 0 && pg.stdout.trim() ? pg.stdout.trim().split(/\s+/) : [];
  }
  async function waitForOrphanTirion(): Promise<void> {
    let pids = await orphanTirionPids();
    if (pids.length === 0) return;
    log(night, { step: "orphan_wait", pids, note: "a killed supervisor left a tirion child; waiting briefly before terminating it" });
    for (let i = 0; i < 5; i += 1) {
      await sleep(1000);
      pids = await orphanTirionPids();
      if (pids.length === 0) return;
    }
    for (const signal of ["SIGTERM", "SIGKILL"] as const) {
      for (const pid of pids) {
        try {
          process.kill(Number(pid), signal);
        } catch {
          /* already gone */
        }
      }
      log(night, { step: "orphan_stop", pids, signal });
      const polls = signal === "SIGTERM" ? 10 : 20;
      for (let i = 0; i < polls; i += 1) {
        await sleep(500);
        pids = await orphanTirionPids();
        if (pids.length === 0) return;
      }
    }
    log(night, { step: "orphan_timeout", pids });
  }
  log(night, {
    step: "shift_start",
    shiftHours,
    startedAt: startedAt.toISOString(),
    base: state.baseSha?.slice(0, 12),
    resumed,
    pid: process.pid,
    model: spec.model,
  });

  try {
    for (;;) {
      // 1. Drain what a previous process left behind. The worker requeues a stale running run and
      //    the runtime resumes it from its last saved tool turn.
      const leftovers = (await store.list()).filter((r) => r.status === "queued" || r.status === "running");
      if (leftovers.length > 0) {
        await waitForOrphanTirion();
        const worker = new DurableRunWorker({ controller, recoverStaleAfterMs: RECOVER_MS, pollIntervalMs: 1000 });
        const res = await worker.run();
        if (res.dispatched === 0) {
          // The run is younger than the stale threshold (no heartbeat since the kill): let it age out.
          log(night, { step: "recover_wait", runs: leftovers.map((r) => ({ id: r.id, status: r.status })), staleAfterMs: RECOVER_MS });
          await sleep(3000);
          continue;
        }
        log(night, { step: "recover", runs: leftovers.map((r) => ({ id: r.id, status: r.status })), dispatched: res.dispatched });
        for (const rec of res.runs) {
          log(night, { step: "run_end", run: rec.id, status: rec.status, error: rec.error ?? null });
          if (rec.status !== "succeeded") {
            const key = keyForRun(night, rec as { sessionId?: string });
            if (key) noteRunStopped(night, key, rec);
          }
        }
        await resetTreeToMain(night);
        continue;
      }

      // 2. Admit anything verified whose PR step was interrupted.
      if (await admitVerified(night)) {
        await resetTreeToMain(night);
        continue;
      }

      // 3. Shift clock. A run in flight always finishes; we only stop between issues.
      if (elapsed() >= shiftHours) break;

      // 4. Next issue, or wait for Sonar to show new work.
      let s = loadState(night);
      let item = nextIssue(s);
      if (!item) {
        const dueCollect = !s.lastCollectAt || Date.now() - Date.parse(s.lastCollectAt) > COLLECT_INTERVAL_MS;
        if (dueCollect) {
          try {
            const incoming = await collectIssues();
            s = loadState(night);
            const merged = mergeQueue(s, incoming);
            s.lastCollectAt = new Date().toISOString();
            saveState(s);
            log(night, { step: "collect", added: merged.added, total: merged.total, open: incoming.length });
            item = nextIssue(loadState(night));
          } catch (err) {
            log(night, { step: "collect_failed", error: String(err).slice(0, 300) });
            s.lastCollectAt = new Date().toISOString();
            saveState(s);
          }
        }
      }

      if (!item) {
        const waiting = loadState(night).queue.filter((q) => q.status === "queued" || (q.status === "claimed" && q.attempts < MAX_ATTEMPTS)).length;
        log(night, { step: "watch", elapsedH: Number(elapsed().toFixed(2)), queueWaiting: waiting, note: "no dispatchable work; sleeping" });
        await sleep(Math.min(SLEEP_MS, Math.max(1000, (shiftHours - elapsed()) * 3_600_000)));
        continue;
      }

      // 5. Dispatch one durable run for this issue.
      await resetTreeToMain(night);
      const fresh = loadState(night);
      const q = fresh.queue.find((x) => x.key === item!.key)!;
      q.attempts += 1;
      q.status = "claimed";
      q.note = undefined;
      saveState(fresh);
      writeJson(issueInputPath(q.key), { night, item: q });

      log(night, { step: "dispatch", issue: q.key, rule: q.rule, lane: q.lane, attempt: q.attempts, path: q.path, line: q.line ?? null });
      const runRec = await controller.submit(spec, {
        input: [
          `Process Sonar issue ${q.key} (${q.rule}) in ${q.path}${q.line ? `:${q.line}` : ""}.`,
          `Lane: ${q.lane}. Attempt ${q.attempts} of ${MAX_ATTEMPTS}.`,
          "Follow your procedure with issueKey " + JSON.stringify(q.key) + ".",
        ].join(" "),
        sessionId: `attest-${night}-${safeKey(q.key)}-${q.attempts}`,
      });
      log(night, { step: "submitted", run: runRec.id, issue: q.key });
      const worker = new DurableRunWorker({ controller, recoverStaleAfterMs: RECOVER_MS, pollIntervalMs: 1000 });
      const res = await worker.run();
      for (const rec of res.runs) {
        log(night, { step: "run_end", run: rec.id, issue: q.key, status: rec.status, error: rec.error ?? null });
      }

      // If the run ended without reaching admit (failed tool step, model stopped early), count the attempt.
      for (const rec of res.runs) noteRunStopped(night, q.key, rec);
      const still = loadState(night).queue.find((x) => x.key === q.key);
      if (still && IN_FLIGHT.has(still.status) && !still.note) {
        noteRunStopped(night, q.key, { id: "none", status: "incomplete" });
      }
      await resetTreeToMain(night);
    }
  } catch (err) {
    log(night, { step: "supervisor_error", error: String(err).slice(0, 500) });
    await writeReport(night, startedAt, shiftHours);
    throw err;
  }

  const report = await writeReport(night, startedAt, shiftHours);
  log(night, { step: "shift_end", elapsedH: Number(elapsed().toFixed(2)), report });
}

export async function writeReport(night: string, startedAt: Date, shiftHours: number): Promise<string> {
  const state = loadState(night);
  let gate: Awaited<ReturnType<typeof gateStatus>> | undefined;
  try {
    gate = await gateStatus("main");
  } catch {
    /* the report should never fail because Sonar is unreachable */
  }
  const admitted = state.queue.filter((q) => q.status === "admitted");
  const findings = await Promise.all(admitted.map((q) => findingStatus(q.key, "main")));
  const refused = state.queue.filter((q) => q.status === "refused");
  const waiting = state.queue.filter((q) =>
    ["queued", "claimed", "reproduced", "frozen", "fixed", "verified"].includes(q.status),
  );
  const elapsedH = ((Date.now() - startedAt.getTime()) / 3_600_000).toFixed(2);
  const lines: string[] = [];
  lines.push(`# Night report — ${night}`);
  lines.push("");
  lines.push(`Unattended ${elapsedH}h of a ${shiftHours}h shift · SonarQube gate on \`main\`: **${gate ? gate.status : "unknown"}**`);
  if (gate?.conditions?.length) {
    lines.push("");
    for (const c of gate.conditions) lines.push(`- ${c.metric}: ${c.status} (actual ${c.actual ?? "—"}${c.error ? `, threshold ${c.error}` : ""})`);
  }
  lines.push("");
  lines.push(`## Admitted (${admitted.length})`);
  for (const [index, q] of admitted.entries()) {
    const r = readArtifact<{ number: number; url: string } | null>(q.key, "pr.json", null);
    const rec = readArtifact<Receipt | null>(q.key, "receipt.json", null);
    lines.push(`- \`${q.rule}\` ${q.path}${q.line ? `:${q.line}` : ""} · ${q.lane} · ${r?.url ? `[#${r.number}](${r.url})` : "PR ?"} · claim: ${rec?.claim ?? "—"}`);
    const finding = findings[index]!;
    lines.push(`  - Original finding on \`main\`: **${finding.verdict}** · ${finding.reason} · checked ${finding.checkedAt}${finding.status ? ` · Sonar status ${finding.status}` : ""}${finding.resolution ? ` / ${finding.resolution}` : ""}`);
  }
  if (admitted.length) lines.push("", "Finding status reflects the latest available Sonar analysis of main, not proof that this PR caused the change or that the latest commit was analyzed. An open PR may not yet be reflected there; review it and recheck after analysis.");
  lines.push("");
  lines.push(`## Refused (${refused.length})`);
  for (const q of refused) lines.push(`- \`${q.rule}\` ${q.path}${q.line ? `:${q.line}` : ""} · ${q.lane} — ${q.note ?? "refused"}`);
  lines.push("");
  lines.push(`## Not reached (${waiting.length})`);
  for (const q of waiting) lines.push(`- \`${q.rule}\` ${q.path}${q.line ? `:${q.line}` : ""} · ${q.lane} · ${q.status} · attempts ${q.attempts}`);
  lines.push("");
  lines.push(`Generated by the crew from \`.attest/state/${night}.json\` and the receipts. Raw log: \`runs/${night}.log\`.`);
  const body = lines.join("\n") + "\n";
  const jsonPath = join(RUNS_DIR, `${night}.report.json`);
  const mdPath = join(RUNS_DIR, `${night}.report.md`);
  writeJson(jsonPath, {
    night,
    startedAt: startedAt.toISOString(),
    elapsedHours: Number(elapsedH),
    shiftHours,
    gate: gate?.status ?? "unknown",
    queue: state.queue.length,
    admitted: admitted.length,
    refused: refused.length,
    waiting: waiting.length,
    findings,
  });
  writeFileSync(mdPath, body);
  return mdPath;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
