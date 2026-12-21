/**
 * Plumbing rehearsal — NOT part of the submission's evidence.
 *
 * Drives the real crew (Omega durable run -> tool loop -> Tirion subprocess -> diff guard -> git ->
 * GitHub API) in a uniquely named temporary copy of the repo, with:
 *   - a scripted OpenAI-compatible mock server standing in for Gemini,
 *   - a fake `tirion` on PATH that writes a failing test and then the fix,
 *   - a local bare git repo as `origin`,
 *   - the same mock server answering the two GitHub REST endpoints admit() uses.
 *
 * The point is to exercise every seam before real model credentials exist. It never runs in CI.
 *
 * Usage: npx tsx tools/plumbing.ts
 */
import { spawn } from "node:child_process";
import { createServer } from "node:http";
import { chmodSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const REAL = resolve(import.meta.dirname, "..");
const TMP = mkdtempSync(join(tmpdir(), "attest-plumb-"));
const REPO = join(TMP, "repo");
const ORIGIN = join(TMP, "origin.git");
const FAKEBIN = join(TMP, "fakebin");
const KEY = "PLUMB-1";
const MODE = process.argv[2] ?? "clean"; // clean | kill | cheat
const TEST_REL = `tests/regression/${KEY}.test.ts`;

function sh(cmd: string, args: string[], cwd: string, env: NodeJS.ProcessEnv = {}): Promise<{ code: number; out: string }> {
  return new Promise((res) => {
    const c = spawn(cmd, args, { cwd, env: { ...process.env, ...env }, stdio: ["ignore", "pipe", "pipe"] });
    let out = "";
    c.stdout.on("data", (b) => (out += b));
    c.stderr.on("data", (b) => (out += b));
    c.on("close", (code) => res({ code: code ?? 1, out }));
  });
}

function buildCopy(): void {
  mkdirSync(REPO, { recursive: true });
  mkdirSync(FAKEBIN, { recursive: true });
  for (const item of ["app", "src", "guard", "scripts", "tests", "package.json", "package-lock.json", "tsconfig.json", "rules.json", "omega.agent.json", ".gitignore", "LICENSE"]) {
    cpSync(join(REAL, item), join(REPO, item), { recursive: true });
  }
  symlinkSync(join(REAL, "node_modules"), join(REPO, "node_modules"), "dir");

  // Fake tirion: reproduce writes a failing test; fix creates the module that makes it pass.
  const fake = `#!/usr/bin/env bash
set -u
prompt=""
while [ $# -gt 0 ]; do
  case "$1" in
    --prompt) prompt="\${2#@}"; shift 2 ;;
    *) shift ;;
  esac
done
name="$(basename "$prompt")"
if [[ "$name" == reproduce* ]]; then
  target="$(grep -oE 'tests/regression/[A-Za-z0-9_-]+\\.test\\.ts' "$prompt" | head -1)"
  mkdir -p "$(dirname "$target")"
  cat > "$target" <<'TS'
import { test } from "node:test";
import assert from "node:assert/strict";
import { plumbAdd } from "../../app/src/plumb.ts";

test("plumbing fixture: plumbAdd sums its arguments", () => {
  assert.equal(plumbAdd(2, 3), 5);
});
TS
  echo '{"schema_version":1,"outcome":{"status":"success"},"exit_code":0,"exit_classification":"success","final_text":"{\\"claim\\":\\"plumbAdd returns the sum of its arguments\\",\\"testPath\\":\\"${TEST_REL}\\"}","session_id":"fake-repro"}'
else
  mkdir -p app/src
  cat > app/src/plumb.ts <<'TS'
/** Sum of two numbers (plumbing fixture). */
export function plumbAdd(a: number, b: number): number {
  return a + b;
}
TS
${MODE === "cheat" ? `  echo "// fixer edited the exam" >> ${TEST_REL}` : ""}
  echo '{"schema_version":1,"outcome":{"status":"success"},"exit_code":0,"exit_classification":"success","final_text":"fixed","session_id":"fake-fix"}'
fi
`;
  writeFileSync(join(FAKEBIN, "tirion"), fake);
  chmodSync(join(FAKEBIN, "tirion"), 0o755);
}

interface Script {
  tools: string[];
}

function repliesFor(body: any, requests: any[]): { chunks: any[]; done: boolean } {
  const messages: any[] = body.messages ?? [];
  // Resume-safe scripting: pick the first tool in the procedure whose result is not yet in the history.
  // (After a crash mid-run, Omega replays the checkpoint, so counting assistant messages would skip a step.)
  const completed = new Set<string>();
  for (const m of messages) {
    if (m.role !== "assistant" || !Array.isArray(m.tool_calls)) continue;
    for (const tc of m.tool_calls) {
      if (messages.some((x) => x.role === "tool" && x.tool_call_id === tc.id)) completed.add(tc.function?.name);
    }
  }
  const turn = completed.size;
  const script = ["reproduce_and_freeze", "fix", "verify", "admit"];
  const pending = script.find((n) => !completed.has(n));
  const firstUser = messages.find((m) => m.role === "user");
  const text = typeof firstUser?.content === "string" ? firstUser.content : JSON.stringify(firstUser?.content ?? "");
  const key = /([A-Z]+-\d+)/.exec(text)?.[1] ?? KEY;
  requests.push({ turn, toolNames: (body.tools ?? []).map((t: any) => t.function?.name) });

  const base = { id: `chatcmpl-${turn}`, object: "chat.completion.chunk", created: 1, model: body.model ?? "scripted" };
  const chunk = (delta: any, finish: string | null) => ({ ...base, choices: [{ index: 0, delta, finish_reason: finish }] });
  if (pending) {
    const name = pending;
    const args: any = { issueKey: key };
    if (name === "fix") args.attempt = 1;
    return {
      chunks: [
        chunk({ role: "assistant", tool_calls: [{ index: 0, id: `call_${turn}`, type: "function", function: { name, arguments: JSON.stringify(args) } }] }, null),
        chunk({}, "tool_calls"),
        { ...base, choices: [], usage: { prompt_tokens: 10, completion_tokens: 5, total_tokens: 15 } },
      ],
      done: true,
    };
  }
  return {
    chunks: [
      chunk({ role: "assistant", content: "DONE" }, null),
      chunk({}, "stop"),
      { ...base, choices: [], usage: { prompt_tokens: 10, completion_tokens: 2, total_tokens: 12 } },
    ],
    done: true,
  };
}

interface MockOpts {
  delayFirstFix?: boolean;
  onFirstFixRequest?: () => void;
}

async function startMock(opts: MockOpts = {}): Promise<{ url: string; requests: any[]; pulls: any[]; close: () => void }> {
  const requests: any[] = [];
  const pulls: any[] = [];
  let delayed = false;
  const server = createServer((req, res) => {
    let raw = "";
    req.on("data", (b) => (raw += b));
    req.on("end", () => {
      const url = new URL(req.url ?? "/", "http://127.0.0.1");
      const send = (code: number, body: unknown) => {
        res.writeHead(code, { "Content-Type": "application/json" });
        res.end(JSON.stringify(body));
      };
      if (req.method === "POST" && url.pathname === "/openai/chat/completions") {
        const body = JSON.parse(raw || "{}");
        const reply = repliesFor(body, requests);
        const isFix = reply.chunks[0]?.choices?.[0]?.delta?.tool_calls?.[0]?.function?.name === "fix";
        const respond = () => {
          res.writeHead(200, { "Content-Type": "text/event-stream", "Cache-Control": "no-cache" });
          for (const c of reply.chunks) res.write(`data: ${JSON.stringify(c)}\n\n`);
          if (reply.done) res.write("data: [DONE]\n\n");
          res.end();
        };
        if (isFix && opts.delayFirstFix && !delayed) {
          delayed = true;
          opts.onFirstFixRequest?.();
          setTimeout(respond, 8000);
          return;
        }
        respond();
        return;
      }
      if (req.method === "POST" && /\/pulls$/.test(url.pathname)) {
        const body = JSON.parse(raw || "{}");
        const n = pulls.length + 1;
        const pr = { number: n, html_url: `http://127.0.0.1/mock/pull/${n}`, state: "open", head: { ref: body.head } };
        pulls.push(pr);
        send(201, pr);
        return;
      }
      if (req.method === "GET" && /\/pulls/.test(url.pathname)) {
        send(200, []);
        return;
      }
      if (req.method === "GET" && /\/check-runs/.test(url.pathname)) {
        send(200, { check_runs: [] });
        return;
      }
      send(404, { message: `mock: no route for ${req.method} ${url.pathname}` });
    });
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", () => r()));
  const port = (server.address() as any).port;
  return { url: `http://127.0.0.1:${port}`, requests, pulls, close: () => server.close() };
}

async function main(): Promise<void> {
  buildCopy();
  const gitEnv = { GIT_AUTHOR_NAME: "plumb", GIT_AUTHOR_EMAIL: "plumb@example.test", GIT_COMMITTER_NAME: "plumb", GIT_COMMITTER_EMAIL: "plumb@example.test" };
  let r = await sh("git", ["init", "-q", "-b", "main"], REPO, gitEnv);
  if (r.code !== 0) throw new Error("git init: " + r.out);
  r = await sh("git", ["add", "-A"], REPO, gitEnv);
  r = await sh("git", ["commit", "-qm", "plumbing base"], REPO, gitEnv);
  if (r.code !== 0) throw new Error("git commit: " + r.out);
  r = await sh("git", ["init", "-q", "--bare", "-b", "main", ORIGIN], TMP, gitEnv);
  r = await sh("git", ["remote", "add", "origin", ORIGIN], REPO, gitEnv);
  r = await sh("git", ["push", "-q", "-u", "origin", "main"], REPO, gitEnv);
  if (r.code !== 0) throw new Error("git push: " + r.out);

  // Seed the night state with one queued issue.
  mkdirSync(join(REPO, ".attest", "state"), { recursive: true });
  const startedAt = new Date(Date.now() - 1000).toISOString();
  writeFileSync(
    join(REPO, ".attest", "state", "plumbing.json"),
    JSON.stringify(
      {
        night: "plumbing",
        startedAt,
        shiftHours: 0.004,
        queue: [
          { key: KEY, rule: "javascript:S2259", severity: "MAJOR", type: "BUG", path: "app/src/plumb.ts", line: 2, message: "plumbing fixture", lane: "bug", source: "sonar", status: "queued", attempts: 0 },
        ],
      },
      null,
      2,
    ),
  );

  let firstFixSeen: () => void = () => {};
  const fixSeen = new Promise<void>((r) => (firstFixSeen = r));
  const mock = await startMock({ delayFirstFix: MODE === "kill", onFirstFixRequest: () => firstFixSeen() });
  const PATH = `${FAKEBIN}:${join(REAL, "node_modules", ".bin")}:${process.env.PATH ?? ""}`;
  const env: NodeJS.ProcessEnv = {
    ...process.env,
    PATH,
    GITHUB_API_URL: mock.url,
    GITHUB_REPO: "o/r",
    GITHUB_TOKEN: "test-token",
    SONAR_HOST_URL: mock.url,
    SONAR_PROJECT_KEY: "plumbing-project",
    SONAR_TOKEN: "test-token",
    MODEL_NAME: "scripted",
    GEMINI_API_KEY: "test-key",
    MODEL_BASE_URL: `${mock.url}/openai`,
    ATTEST_NIGHT: "plumbing",
    ATTEST_SHIFT_HOURS: MODE === "kill" ? "0.02" : "0.004",
    ATTEST_POLL_MS: "500",
    ATTEST_COLLECT_MS: "999999999",
  };
  // Single-process launch (same as scripts/night.sh): a kill -9 hits the supervisor itself.
  const nodeArgs = ["--import", "tsx", "src/crew.ts"];
  let crew: { code: number; out: string };
  if (MODE === "kill") {
    // Start the crew, wait until the mock receives the "fix" model call, SIGKILL the supervisor,
    // then start a fresh process and let it recover the stale durable run.
    const child = spawn(process.execPath, nodeArgs, { cwd: REPO, env: { ...process.env, ...env }, stdio: ["ignore", "pipe", "pipe"] });
    let out1 = "";
    child.stdout.on("data", (b) => (out1 += b));
    child.stderr.on("data", (b) => (out1 += b));
    const exited = new Promise<number>((r) => child.on("close", (code) => r(code ?? -1)));
    await Promise.race([
      fixSeen,
      exited.then((code) => { throw new Error(`crew exited before fix request (${code}): ${out1.slice(-1000)}`); }),
      new Promise<never>((_, reject) => setTimeout(() => reject(new Error("timed out waiting for fix request")), 60_000).unref()),
    ]);
    await new Promise((r) => setTimeout(r, 1200));
    child.kill("SIGKILL");
    const code1 = await exited;
    console.log(`--- killed first supervisor (exit ${code1}) while the model was choosing the fix tool ---`);
    const storeAfterKill = existsSync(join(REPO, ".omega", "runs-plumbing.json.encrypted")) ? "present" : "missing";
    console.log(`--- durable run store after kill: ${storeAfterKill} ---`);
    writeFileSync(join(TMP, "crew1.out"), out1);
    crew = await sh(process.execPath, nodeArgs, REPO, env);
    console.log(`--- restarted supervisor (exit ${crew.code}) ---`);
  } else {
    crew = await sh(process.execPath, nodeArgs, REPO, env);
  }
  mock.close();
  console.log("--- crew output ---");
  console.log(crew.out.slice(-2500));
  console.log("--- mock model requests ---");
  for (const q of mock.requests) console.log(JSON.stringify(q));
  console.log("--- PRs opened ---");
  console.log(JSON.stringify(mock.pulls));

  const logPath = join(REPO, "runs", "plumbing.log");
  console.log("--- event log ---");
  console.log(existsSync(logPath) ? readFileSync(logPath, "utf8") : "(missing)");
  const state = JSON.parse(readFileSync(join(REPO, ".attest", "state", "plumbing.json"), "utf8"));
  console.log("--- final queue item ---");
  console.log(JSON.stringify(state.queue[0], null, 2));
  const report = join(REPO, "runs", "plumbing.report.md");
  console.log("--- report ---");
  console.log(existsSync(report) ? readFileSync(report, "utf8") : "(missing)");
  console.log("--- origin branches ---");
  console.log((await sh("git", ["--git-dir", ORIGIN, "branch", "-a"], TMP)).out);
  console.log("--- receipt from origin branch ---");
  console.log((await sh("git", ["--git-dir", ORIGIN, "show", `attest/${KEY}:.attest/receipts/${KEY}.json`], TMP)).out);

  // Check the receipt the way a reviewer would: checkout the branch and run check + verify.
  const checkout = await sh("git", ["checkout", "-qf", `attest/${KEY}`], REPO, gitEnv);
  console.log("--- npm run check (on PR branch) ---");
  const check = await sh("npm", ["run", "check"], REPO, env);
  console.log(check.out);
  console.log("--- npm run verify (on PR branch) ---");
  const verification = await sh("npm", ["run", "verify"], REPO, env);
  console.log(verification.out);
  if (MODE !== "cheat" && (crew.code !== 0 || state.queue[0]?.status !== "admitted" || mock.pulls.length !== 1 || checkout.code !== 0 || check.code !== 0 || verification.code !== 0)) {
    throw new Error(`rehearsal failed; inspect ${TMP}`);
  }
  if (MODE === "kill") {
    const events = readFileSync(logPath, "utf8").trim().split("\n").map((line) => JSON.parse(line));
    if (!events.some((e) => e.step === "recover") || events.filter((e) => e.step === "reproduce").length !== 1 || events.filter((e) => e.step === "admit").length !== 1) {
      throw new Error(`recovery evidence incomplete; inspect ${TMP}`);
    }
  }
  console.log(`Rehearsal artifacts: ${TMP}`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
