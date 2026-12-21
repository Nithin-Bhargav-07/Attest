import { randomBytes } from "node:crypto";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { run, truncate } from "./exec.js";
import { isDailyQuotaText, isRateLimitText, MAX_RATE_LIMIT_RETRIES, rateLimitWaitMs, sleepMs } from "./retry.js";

export interface TirionResult {
  ok: boolean;
  finalText: string;
  sessionId?: string;
  classification?: string;
  exitCode: number;
  stdout: string;
  stderr: string;
}

/**
 * One headless Tirion turn.
 *
 * - The session id must be unique per invocation: Tirion refuses a `--session-id` that already
 *   names a session unless told to resume it. Re-running a step after a crash must not collide,
 *   so the caller passes a readable prefix and we add a nonce.
 * - `--prompt @file` keeps the prompt off the command line.
 * - `fail-on-ask` means an unexpected permission request fails this step instead of stalling the
 *   night on a question nobody will answer.
 */
export async function tirion(opts: {
  promptPath: string;
  cwd: string;
  sessionPrefix: string;
  timeoutSeconds?: number;
  access?: "workspace" | "auto";
  /** Paths cleared (after resetting to the call's base commit) before retrying a rate-limited run. */
  cleanPathsOnRetry?: string[];
  onRetry?: (info: { attempt: number; waitMs: number }) => void;
  onUnwind?: (info: { commit: string }) => void;
}): Promise<TirionResult> {
  const slug = opts.sessionPrefix.replace(/[^a-zA-Z0-9._-]/g, "_").slice(0, 100);
  const timeoutSeconds = opts.timeoutSeconds ?? 900;
  const baseHead = (await run("git", ["rev-parse", "HEAD"], { cwd: opts.cwd })).stdout.trim();

  /**
   * Tirion has workspace shell access and may `git commit` its own work on the current branch.
   * Move HEAD back to the call's base and keep the changes in the working tree, so the fix diff,
   * guard and receipt see ordinary uncommitted edits and main never advances.
   */
  async function unwindTirionCommits(): Promise<void> {
    if (!baseHead) return;
    const now = (await run("git", ["rev-parse", "HEAD"], { cwd: opts.cwd })).stdout.trim();
    if (!now) return;
    if (now !== baseHead) {
      const ancestor = await run("git", ["merge-base", "--is-ancestor", baseHead, "HEAD"], { cwd: opts.cwd });
      if (ancestor.code === 0) {
        opts.onUnwind?.({ commit: now });
        await run("git", ["reset", "--mixed", baseHead], { cwd: opts.cwd });
        return;
      }
      // Tirion replaced history: discard it and return to the base.
      await run("git", ["reset", "--hard", baseHead], { cwd: opts.cwd });
      return;
    }
    // Even without a commit, do not let a staged-only edit hide from `git diff`.
    await run("git", ["reset", "--mixed", baseHead], { cwd: opts.cwd });
  }

  for (let attempt = 0; ; attempt += 1) {
    // A fresh id per invocation: Tirion refuses an id that already names a session, so a retried
    // step (after a crash or a rate limit) must never collide with the failed one.
    const sessionId = `${slug}-${randomBytes(3).toString("hex")}`;
    const args = [
      "--prompt", `@${opts.promptPath}`,
      "--format", "result-json",
      "--session-id", sessionId,
      "--timeout", String(timeoutSeconds),
      "--access", opts.access ?? "workspace",
      "--prompt-permission-mode", "fail-on-ask",
    ];
    const r = await run("tirion", args, { cwd: opts.cwd, timeoutMs: timeoutSeconds * 1000 + 30_000 });
    await unwindTirionCommits();

    let parsed: any;
    for (const line of r.stdout.trim().split("\n").reverse()) {
      if (!line.startsWith("{")) continue;
      try {
        parsed = JSON.parse(line);
        break;
      } catch {
        /* keep looking */
      }
    }

    const classification: string | undefined = parsed?.exit_classification;
    const ok = r.code === 0 && parsed?.exit_code === 0 && classification === "success";
    const result: TirionResult = {
      ok,
      finalText: typeof parsed?.final_text === "string" ? parsed.final_text : truncate(r.stdout, 1500),
      sessionId: parsed?.session_id ?? sessionId,
      classification: classification ?? (r.code === 0 ? "unknown" : "process_failed"),
      exitCode: r.code,
      stdout: r.stdout,
      stderr: r.stderr,
    };
    if (ok) return result;

    // A free-tier per-minute 429 inside the child build agent exits Tirion as a failure. Wait and
    // rerun it from a clean base so a half-written fix is never mistaken for the model's answer.
    const haystack = `${result.stdout}\n${result.stderr}\n${typeof parsed?.error === "string" ? parsed.error : ""}`;
    if (attempt < MAX_RATE_LIMIT_RETRIES && isRateLimitText(haystack) && !isDailyQuotaText(haystack)) {
      const waitMs = rateLimitWaitMs(haystack, attempt);
      opts.onRetry?.({ attempt: attempt + 1, waitMs });
      if (baseHead) await run("git", ["reset", "--hard", baseHead], { cwd: opts.cwd });
      await run("git", ["clean", "-fd", ...(opts.cleanPathsOnRetry ?? ["app"])], { cwd: opts.cwd });
      await sleepMs(waitMs);
      continue;
    }
    return result;
  }
}

export function writePrompt(dir: string, name: string, body: string): string {
  const path = join(dir, name);
  writeFileSync(path, body);
  return path;
}
