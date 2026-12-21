import { existsSync, readdirSync, readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { join } from "node:path";
import { RECEIPT_DIR, ROOT, readJson } from "./lib/paths.js";
import { findingStatus, ruleExists, gateStatus, listIssues, projectKey } from "./lib/sonar.js";
import { run } from "./lib/exec.js";

function loadEnv(): void {
  try {
    for (const line of readFileSync(join(ROOT, ".env"), "utf8").split("\n")) {
      const m = /^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/.exec(line);
      if (m && !process.env[m[1]!]) process.env[m[1]!] = m[2]!.replace(/^["']|["']$/g, "");
    }
  } catch {
    /* no .env */
  }
}

const sha = (s: string) => createHash("sha256").update(s).digest("hex");

async function doctor(): Promise<number> {
  let failures = 0;
  const ok = (label: string, detail: string) => console.log(`  ok    ${label.padEnd(24)} ${detail}`);
  const bad = (label: string, detail: string) => {
    failures++;
    console.log(`  FAIL  ${label.padEnd(24)} ${detail}`);
  };
  const info = (label: string, detail: string) => console.log(`  info  ${label.padEnd(24)} ${detail}`);

  const [major, minor] = process.versions.node.split(".").map(Number);
  if (major! > 22 || (major === 22 && minor! >= 18)) ok("node", process.version);
  else bad("node", `${process.version} — Omega needs >=22.18; prepend /opt/homebrew/opt/node@22/bin`);

  // Tools the crew shells out to.
  for (const [cmd, args] of [
    ["git", ["--version"]],
    ["python3", ["--version"]],
    ["tirion", ["--version"]],
    ["omega", ["--version"]],
  ] as const) {
    const r = await run(cmd, [...args]);
    if (r.code === 0) ok(cmd, (r.stdout || r.stderr).trim().split("\n")[0]!.slice(0, 60));
    else bad(cmd, "not runnable on PATH");
  }

  // Tirion credential: headless runs need a configured provider even though the crew calls it as a process.
  const ta = await run("tirion", ["auth", "status"]);
  if (/google\s+[^-\n]*configured|google\s+✓|google\s+ok/i.test(ta.stdout + ta.stderr) && !/google\s+[−-]\s+not configured/.test(ta.stdout + ta.stderr)) {
    ok("tirion provider", "google configured");
  } else {
    bad("tirion provider", "google not configured — run: tirion auth set google");
  }

  for (const v of ["GEMINI_API_KEY", "SONAR_ORGANIZATION", "SONAR_PROJECT_KEY", "SONAR_TOKEN", "GITHUB_TOKEN", "GITHUB_REPO"]) {
    if (process.env[v]) ok(v, "set");
    else bad(v, "missing (see .env.example)");
  }

  // Every allowlisted rule key must exist, or the issue silently routes to the refactor lane.
  const rules = readJson<{ crashClass: string[] }>(join(ROOT, "rules.json"), { crashClass: [] });
  if (rules.crashClass.length === 0) bad("rules.json", "no crash-class rules");
  for (const key of rules.crashClass) {
    if (!process.env.SONAR_ORGANIZATION) {
      bad(`rule ${key}`, "cannot verify without SONAR_ORGANIZATION");
      continue;
    }
    const r = await ruleExists(key);
    if (r.exists) ok(`rule ${key}`, r.name ?? "");
    else bad(`rule ${key}`, "not found by /api/rules/show — would silently become refactor lane");
  }

  try {
    const issues = await listIssues({ maxPages: 1 });
    ok("sonar issues", `${issues.length} open on ${projectKey()}`);
    const g = await gateStatus("main");
    info("gate on main", g.status);
  } catch (err) {
    bad("sonar api", String(err).slice(0, 180));
  }

  console.log(failures === 0 ? "\ndoctor: all checks passed" : `\ndoctor: ${failures} check(s) failed`);
  return failures === 0 ? 0 : 1;
}

export interface Receipt {
  issue: { key: string; rule: string; lane: string; path: string; message: string };
  claim: string;
  test: { path: string; sha256: string };
  baseline: { testFailed: boolean };
  after: { testPassed: boolean; suitePassed: boolean };
  checks: { frozenTest: boolean; suiteNoRegression: boolean; noLeak: boolean; diffAllowed: boolean };
}

function receipts(): { path: string; r: Receipt }[] {
  if (!existsSync(RECEIPT_DIR)) return [];
  return readdirSync(RECEIPT_DIR)
    .filter((f) => f.endsWith(".json"))
    .sort()
    .map((f) => {
      const path = join(RECEIPT_DIR, f);
      return { path, r: readJson<Receipt>(path, {} as Receipt) };
    });
}

/**
 * Seconds. No re-runs: re-hash the frozen tests and check every recorded claim is consistent with
 * the receipt. This is the receipt's own tamper check.
 */
function check(only?: string): number {
  const all = receipts().filter(({ r }) => !only || r.issue?.key === only);
  if (all.length === 0) {
    console.log(only ? `no receipt for ${only}` : "no receipts in .attest/receipts yet — nothing to check");
    return only ? 1 : 0;
  }
  let bad = 0;
  for (const { r } of all) {
    const testAbs = join(ROOT, r.test.path);
    const baselineOk = r.issue.lane === "bug" ? r.baseline.testFailed === true : r.baseline.testFailed === false;
    const c: [string, boolean][] = [
      ["frozen test exists and hash matches the receipt", existsSync(testAbs) && sha(readFileSync(testAbs, "utf8")) === r.test.sha256],
      [r.issue.lane === "bug" ? "reproduction failed before the fix" : "characterization passed before the refactor", baselineOk],
      ["test passed after the change", r.after.testPassed === true],
      ["full suite passed after the change", r.after.suitePassed === true && r.checks.suiteNoRegression === true],
      ["frozen test hash unchanged across the fix", r.checks.frozenTest === true],
      ["no frozen literal leaked into source", r.checks.noLeak === true],
      ["diff inside allowlist", r.checks.diffAllowed === true],
    ];
    const passed = c.filter(([, v]) => v).length;
    const good = passed === c.length;
    if (!good) bad++;
    console.log(`${good ? "PASS" : "FAIL"}  ${r.issue.lane.padEnd(8)} ${r.issue.rule.padEnd(18)} ${passed}/${c.length}  ${r.claim.slice(0, 70)}`);
    for (const [name, v] of c) if (!v) console.log(`        x ${name}`);
  }
  console.log(`\n${all.length - bad}/${all.length} receipts verified`);
  return bad === 0 ? 0 : 1;
}

/** Minutes. Re-runs the frozen test and the full suite for each receipt. */
async function verify(only?: string): Promise<number> {
  const all = receipts().filter(({ r }) => !only || r.issue?.key === only);
  if (all.length === 0) {
    console.log(only ? `no receipt for ${only}` : "no receipts to verify yet");
    return only ? 1 : 0;
  }
  let bad = 0;
  for (const { r } of all) {
    const testAbs = join(ROOT, r.test.path);
    if (!existsSync(testAbs)) {
      bad++;
      console.log(`REJECTED  ${r.issue.key}  frozen test missing: ${r.test.path}`);
      continue;
    }
    const same = sha(readFileSync(testAbs, "utf8")) === r.test.sha256;
    const t = await run("npx", ["tsx", "--test", r.test.path], { cwd: ROOT, timeoutMs: 180_000 });
    const suite = await run("npm", ["run", "test"], { cwd: ROOT, timeoutMs: 300_000 });
    const good = t.code === 0 && suite.code === 0 && same;
    if (!good) bad++;
    console.log(
      `${good ? "VERIFIED" : "REJECTED"}  ${r.issue.key}  test=${t.code === 0 ? "pass" : "FAIL"}  suite=${suite.code === 0 ? "pass" : "FAIL"}  frozen=${same ? "same" : "CHANGED"}`,
    );
  }
  return bad === 0 ? 0 : 1;
}

const cmd = process.argv[2] ?? "help";
const arg = process.argv[3];
loadEnv();
if (cmd === "doctor") process.exit(await doctor());
else if (cmd === "check") process.exit(check(arg));
else if (cmd === "verify") process.exit(await verify(arg));
else if (cmd === "finding") {
  if (!arg) { console.error("usage: attest finding <issue-key>"); process.exit(2); }
  const result = await findingStatus(arg, "main");
  console.log(JSON.stringify(result, null, 2));
  process.exit(result.verdict === "fixed" ? 0 : 1);
}
else {
  console.log("usage: attest <doctor|check|verify|finding> [issue-key]");
  process.exit(cmd === "help" ? 0 : 2);
}
