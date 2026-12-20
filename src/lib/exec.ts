import { spawn } from "node:child_process";
import { ROOT } from "./paths.js";

export interface RunResult {
  code: number;
  stdout: string;
  stderr: string;
}

export function run(cmd: string, args: string[], opts: { cwd?: string; timeoutMs?: number; env?: NodeJS.ProcessEnv } = {}): Promise<RunResult> {
  return new Promise((res) => {
    const child = spawn(cmd, args, {
      cwd: opts.cwd ?? ROOT,
      env: { ...process.env, ...opts.env },
      stdio: ["ignore", "pipe", "pipe"],
    });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (b) => (stdout += b.toString()));
    child.stderr.on("data", (b) => (stderr += b.toString()));
    const timer = opts.timeoutMs
      ? setTimeout(() => child.kill("SIGKILL"), opts.timeoutMs)
      : undefined;
    child.on("error", (err) => {
      if (timer) clearTimeout(timer);
      res({ code: 127, stdout, stderr: String(err) });
    });
    child.on("close", (code) => {
      if (timer) clearTimeout(timer);
      res({ code: code ?? 1, stdout, stderr });
    });
  });
}

export function truncate(s: string, n = 4000): string {
  return s.length <= n ? s : s.slice(0, n) + `\n…[${s.length - n} chars truncated]`;
}
