import { randomBytes } from "node:crypto";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { run, truncate } from "./exec.js";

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
}): Promise<TirionResult> {
  const slug = opts.sessionPrefix.replace(/[^a-zA-Z0-9._-]/g, "_").slice(0, 100);
  const sessionId = `${slug}-${randomBytes(3).toString("hex")}`;
  const timeoutSeconds = opts.timeoutSeconds ?? 900;
  const args = [
    "--prompt", `@${opts.promptPath}`,
    "--format", "result-json",
    "--session-id", sessionId,
    "--timeout", String(timeoutSeconds),
    "--access", opts.access ?? "workspace",
    "--prompt-permission-mode", "fail-on-ask",
  ];
  const r = await run("tirion", args, { cwd: opts.cwd, timeoutMs: timeoutSeconds * 1000 + 30_000 });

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
  return {
    ok,
    finalText: typeof parsed?.final_text === "string" ? parsed.final_text : truncate(r.stdout, 1500),
    sessionId: parsed?.session_id ?? sessionId,
    classification: classification ?? (r.code === 0 ? "unknown" : "process_failed"),
    exitCode: r.code,
    stdout: r.stdout,
    stderr: r.stderr,
  };
}

export function writePrompt(dir: string, name: string, body: string): string {
  const path = join(dir, name);
  writeFileSync(path, body);
  return path;
}
