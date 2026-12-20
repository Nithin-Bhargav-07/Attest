# Tools: what is actually true

Verified against the three documentation sources and the installed CLIs on 15 Dec 2026. Every claim
below has a source. Where something is a risk or unknown, it says so instead of guessing.

Sources:

- Tirion — <https://www.tirioncode.com/docs/> (guide) and `/reference/automate/headless/`
- Omega — <https://github.com/future-agi/omega> (`main`, GA `v1.0.1`) and `docs/public-docs/`
- SonarQube Cloud — <https://docs.sonarsource.com/sonarqube-cloud/>

---

## 0. Four things I had wrong, and what they change

| I had | It is actually | Consequence |
|---|---|---|
| `DurableRunController`, `FileDurableRunStore`, `defineCrew` do not exist | They exist and are documented in `@future-agi/omega-core` (`defineCrew` too) | We can use the SDK directly instead of only CLI commands |
| `due-run` → worker → our workflow | `due-run` queues **one durable run of an agent spec**, drained by `omega worker`; it does not queue a workflow | The night's pipeline must be reached from a durable run, or scheduled by our own `DurableRunDueTaskScheduler` |
| Vortex verifies our changed files | **Vortex needs a separate annual Team subscription.** Not on Free, not on OSS | Static verification cannot depend on `tirion vortex status`; a `vortex status \|\| exit 1` preflight would kill every night |
| "Nothing merges until SonarQube passes" via branch protection | Depends on the plan, and the docs conflict: the plan comparison says Free covers PRs targeting `main`, the PR page says Free analyzes only *after* merge | One failing PR on day 17 decides the sentence; the build works either way |
| The free **OSS** plan is there for any public repo | OSS eligibility is being an open-source **organization**; a public repo alone does not establish it, and approval takes time | Plan for **Free** as the base case; treat OSS as an upgrade if granted |

The first and third change code. The fourth and fifth change what we are allowed to say on stage.

---

## 1. Tirion (by Sonar)

A coding agent that runs in a terminal, a desktop app, and headless. It reads code, edits it, runs
commands, and checks the result. Defaults: secrets masked before any model call, shell commands
sandboxed, per-model context trimming.

### Headless contract (this is our integration surface)

| Flag | Contract |
|---|---|
| `--prompt -` | wait for piped input at this position; `--prompt @path` attaches a text/image/PDF file |
| `--format result-json` | one object at the end: `final_text`, `outcome.status`, `session_id`, `usage`, `structured_output` |
| `--format jsonl` | versioned event stream; first event is `stream_header` with capabilities |
| `--output-schema @path` | validates the answer against JSON Schema; one repair retry by default |
| `--session-id` + `--resume-existing` / `--resume` | reopen or continue the same session across jobs |
| `--timeout SECONDS` | caps wall-clock, including background waits; expiry exits `143` |
| `--access` / `--access-profile` | Workspace is the default level; `--mode ask` changes nothing |
| `--prompt-permission-mode fail-on-ask` | any request that would ask is denied and the run exits `1` |
| `--max-model-requests N` | hard cap per turn; returns `step_limit` and exits `1` |
| `--allow-tool` / `--deny-tool` / `--no-subagents` | tool allowlist; a denial wins |

Exit codes are a closed set we can branch on: `0` completed, `1` incomplete/failed,
`2` malformed, `3` unknown session or slash command, `75` provider connection lost (safe to rerun),
`130`/`143` signalled or timed out. `exit_classification` in result-json gives
`success | incomplete | failure | permission_fail | structured_output_invalid | budget_cap | connection_lost | cancelled`.

Two operational notes that matter for a 6-hour unattended run:

- On macOS a workspace under `/tmp` or `/var` opens at its `/private/...` path. A file named by its
  `/tmp/...` path counts as outside the workspace, asks for permission, and `fail-on-ask` ends the run.
  **Run the workspace from a real path, not a temp dir.**
- `--timeout` also covers memory auto-save and background results. Without one, work that can still
  contribute gets up to an hour.

### Vortex: the part that is not available

Vortex is Tirion's SonarQube integration with three phases — guide (guidelines/architecture/dependency
check before edits), verify (Sonar analyzes the files the change touched), solve (agent fixes what it
introduced). It is genuinely good, and its contract says a partial/stale analysis is never reported as
a pass.

But the Sonar plans table is explicit: **Sonar Vortex context and Sonar Vortex analysis are not in
Free, and need a separate subscription on top of an annual Team plan.** So on a hackathon budget
Vortex is off, `tirion vortex status` exits non-zero, and any preflight that requires it must be deleted.

What we use instead, both available on every plan:

| Need | Substitute |
|---|---|
| Sonar issues + gate, read by the agent | **SonarQube Cloud-hosted MCP server** (`https://api.sonarcloud.io/mcp`, bearer token). Included in all plans. Toolsets include `issues`, `quality-gates`, `measures`, `rules`, `coverage`, `duplications` |
| Analysis of the change | **CI-based scan** (`SonarSource/sonarqube-scan-action`) with `sonar.qualitygate.wait=true`, which fails the job when the gate fails |
| Coverage on new code | CI-based scan importing `lcov` from the test run — automatic analysis does **not** support coverage |

One caveat from the Sonar docs: the Cloud-hosted MCP server does **not** expose Vortex analysis or
context (it needs a local filesystem mount). That is fine — we do not have Vortex anyway.

### Verified on the installed binary (0.3.0.977, 15 Dec)

`tirion doctor` is green except for the two things that need a human: **no provider configured**, and
**v0.4.0.980 is available**. It also reports recent memory-pressure kills on this machine — relevant,
because a 6-hour agent night is exactly the workload that gets killed. Close the desktop agent apps
during a run.

Subcommands we can actually call, not just the flags:

| Command | Use |
|---|---|
| `tirion --prompt … --format result-json` | the fixer and the code-writer |
| `tirion sessions` | find/export/resume a past session — the recovery path for a killed step |
| `tirion worktree` | one managed worktree per issue, so a bad fix cannot touch `main` |
| `tirion ci` | one normalised CI interface; the crew can read check results without a provider-specific client |
| `tirion pr` | open/inspect pull requests from the agent side |
| `tirion secrets` | rule 04's scan, run in CI and before every commit |
| `tirion doctor --json` | preflight for the nightly script; a non-green machine should not start a run |
| `tirion vortex status --json` | returns `{"phase":"disabled","source":"settings"}` today |

`tirion auth set google` (or `tirion auth set google < key.txt`) stores the key in protected credential
storage without putting it on the command line. `tirion providers list` shows `google` as
`google — not configured — 21 models — generativelanguage.googleapis.com/v1beta`.

### Cost and guardrails worth knowing

- No cap by default. `/limits cap 5` or `[limits] session_cost_cap_usd = 5.00` in settings. Over a
  6-hour night, set a cap per step and let the workflow treat `budget_cap` as a refusal, not a crash.
- `--shell-sandbox best-effort` is the default and can run a command unconfined with a warning. For a
  repo the agent is editing, `required` is the honest setting.
- `--allow-network` is per-host; `hide_credentials_from_commands = true` is the setting to keep
  credentials out of a shell that a repo's code can reach.

---

## 2. Omega

A TypeScript framework for long-running agent teams. Node **≥ 22.18**. Everything runs in your own
process against your keys; Apache-2.0.

### Durability is six mechanisms, not one

| What must survive | Mechanism | What re-runs after a crash |
|---|---|---|
| A graph of fixed steps | Workflow checkpoints + `resume` | only the nodes that had not finished |
| A whole agent run, later | Durable runs (`DurableRunController` / `DurableRunWorker`, or `omega run --durable --queued` + `omega worker`) | work after the latest saved tool turn; the whole conversation if there is no usable checkpoint |
| Tool calls inside one run | Runtime journal (`journal` option) | nothing that succeeded — a repeat is answered from the record |
| Ordered side effects that may need undoing | Journaled epochs (`runOmegaDurableTaskEpoch`) + `compensateOmegaDurableTaskEpoch` | steps that had not succeeded; succeeded steps replay |
| Many jobs, several tenants | Work queue (`createWorkQueue`) | jobs whose lease expired, with attempts left |
| A supervised process with a budget | Governed process (`defineHarness`) | nothing automatically; a killed process is still marked `running` |

For this project the load-bearing pair is **workflow checkpoints** (per-issue steps resume mid-graph)
inside **one durable run** (the night survives a kill and is dispatched by a worker).

### `due-run` semantics — verified, not assumed

`omega durable-task due-run --spec agent.json (--schedule-file f.json | --schedule-id … --task-id …
[--cadence …]) [--now iso] [--force] [--limit N] [--run-store …]`

- It computes the same plan as `schedule-plan`, then **queues a durable run per due period** into the
  run store. `omega worker` drains it.
- The epoch id is named after the **due time**, not the check time, so every check inside one period
  names the same epoch and queues at most once. Checking and submitting is one step on stores that
  implement `createIfAbsent` (memory, file, SQLite).
- It keeps state in the run store when the schedule has no `lastRunAt`: a schedule with no
  `lastRunAt` takes the due time of the latest stored run, whatever that run's status. So a **failed
  night is not retried**, and a second check inside the interval queues nothing.
- Nothing in the open-source packages runs on a clock. Cron or a systemd timer calls it.
- `--force` queues a new epoch using the check time.

That last pair is exactly the "pull the plug" behaviour we want, and the exact reason the demo can
show a kill and a resume without inventing a retry mechanism.

### Worker flags that matter

`--run-store` (a path ending `.sqlite`/`.sqlite3`/`.db` opens SQLite), `--max-runs`, `--watch`,
`--poll-ms`, `--idle-timeout-ms`, `--recover-stale-after-ms`, `--worker-id`, `--max-turns`,
`--fail-on-idle`, `--json`. Exit `0` all succeeded, `1` nothing queued with `--fail-on-idle`,
`2` a drained run failed.

A plain worker that finds an orphan after `SIGKILL` prints the exact takeover command. A worker with
`--recover-stale-after-ms 15000` (three missed 5 s heartbeats) reclaims it.

### Limits that shape the design

- A durable-run checkpoint holds **at most 1 MiB** of UTF-8 JSON. Without a usable checkpoint, recovery
  repeats model calls from the stored input.
- Delivery is **at least once**: recovery resends the in-flight model turn, so a remote effect in that
  turn can repeat. Side effects must be idempotent.
- A tool call that was **running** when the process died cannot be replayed: Omega fails the run with
  "its external effect is indeterminate". Check the effect, then continue under a **new run id**.
- SQLite run stores and journals keep inputs and outputs **unencrypted**. File stores encrypt with
  `OMEGA_STORE_KEY` (AES-256-GCM).
- The runtime does not resume an agent process; you decide at boot what a `running` process means.

### Naming

`defineWorkflow`, `AgentWorkflowRunner`, `agentStep`/`toolStep`/`inputStep`/`outputStep`, `resume`,
`OmegaRuntime`, `defineCrew`, `DurableRunController`, `DurableRunWorker`, `FileDurableRunStore`,
`SqliteDurableRunStore`, `DurableRunDueTaskScheduler`, `runDueOmegaDurableTaskSchedules`,
`runOmegaDurableTaskEpoch`, `planOmegaDurableTaskRecovery`, `createWorkQueue` — all real, all in the
published docs. Use these names and nothing from memory.

One packaging trap: the docs' snippets import from `@omega/core`, but the published packages are
`@future-agi/omega-core`, `@future-agi/omega-sdk`, `@future-agi/omega-memory`, and the organizers'
starter prompt says never to install anything from the `@omega` scope. Trust the npm names, check the
import paths against the installed package.

### Verified on the installed binary (1.3.0, 15 Dec)

- `omega doctor`: Node 22.24.0 ✓, only warning is "no model connected".
- `omega durable-task due-run`: `--spec|--agent`, `--schedule-file|--schedule-id --task-id
  [--cadence manual|interval|hourly|daily|weekly|release]`, `--interval-ms`, `--last-run-at`,
  `--force`, `--now`, `--input|--input-json|--input-template`, `--paused`, `--limit`,
  `--run-store`, `--out receipt.json`, `--json`. Manual cadence is never due without `--force`.
- `omega worker`: `--watch`, `--poll-ms`, `--idle-timeout-ms`, `--recover-stale-after-ms`,
  `--max-runs`, `--max-turns`, `--memory-store`, `--context-store`, `--fail-on-idle`, `--json`, and
  its own `--provider/--provider-id/--model/--api-key-env/--base-url` — **the worker can call a model
  directly**, so the crew is not locked to an Omega account.
- `omega workflow run|validate|eval|get|evidence` with `--run-store` and `--no-run-store`.

---

## 3. SonarQube Cloud

### Plan matrix, restricted to what this project needs

| Need | Free | OSS | Team |
|---|---|---|---|
| Public project analysis | yes (unlimited projects) | yes | yes |
| Main-branch analysis | yes | yes | yes |
| **PR analysis before merge** | **no** — only after merging into `main` | **yes, unlimited** | yes |
| PR decoration that blocks merge | no | yes | yes |
| Branch analysis | main only | unlimited | yes |
| Custom quality profiles / gates | no | yes | yes |
| Webhooks | no | yes | yes |
| Cloud-hosted MCP server | yes | yes | yes |
| *Sonar way for agentic AI* gate | yes | yes | yes |
| AI Code Assurance | yes | yes | yes |
| Vortex context / analysis | no (paid add-on) | no (paid add-on) | paid add-on |

A GitHub org imported today and created on **Free** stays on Free; the docs note that *legacy* free
organizations were moved to OSS. So the plan is chosen at organization creation and matters.

**Decision: use the default gate, untouched.** Rule 05 says the event's gate must pass on `main` and
must not be changed or weakened, so the safest reading is the one that requires no explanation: import
the project, keep whatever gate Sonar assigns, make `main` pass it, and never edit a condition. That
also removes any dependence on OSS eligibility or a paid plan.

The consequence for the receipt is small. Sonar's gate is a *branch* gate on `main`; the pre-merge
check we control is the receipt plus tests, enforced by branch protection. If a PR analysis gate also
appears (OSS, or an event-provided setup), it is a bonus second check, not something we design around.

A doc conflict worth knowing: the plan comparison says Free-plan PR analysis covers PRs targeting
`main`, while the PR-analysis page says free PR analysis happens only *after* merging into `main`. Do
not resolve this from documentation. Resolve it with one deliberately failing pull request on day 17
and believe the UI.

### A stricter gate exists, and we are not switching to it

*Sonar way for agentic AI* is a built-in gate for AI-written code, with six conditions on new code:

1. no new Reliability issues ≥ Low
2. no new Security issues ≥ Low
3. no new Maintainability issues ≥ Medium
4. no new Dependency Risks ≥ Low (skipped when Advanced Security is absent)
5. coverage on new code ≥ 80%
6. duplication on new code ≤ 3%

It is a good gate and it fits the story. It is **not** what we select, because rule 05 names the
event's gate and asks us not to touch it. Switching gates on day 17 would create a question we cannot
win and buy nothing: the receipt is what we enforce, and the branch gate is the backstop.

Still worth honouring condition 5 voluntarily: coverage on new code is reported by the CI scan, and the
morning report can print it without claiming it is a gate condition.

### Analysis method

Automatic analysis is the zero-config path and is available for public GitHub repos, including PRs
from forks. It has two disqualifying limits here: **no coverage** and no control over exclusions, and
the report should be able to print coverage on new code even if it is not a gate condition. So: turn automatic analysis **off**, use `sonarqube-scan-action` in GitHub
Actions with `fetch-depth: 0`, import `lcov`, and set `sonar.qualitygate.wait=true` so the job itself
fails on a red gate. Do not run both — the docs say CI analyses fail when automatic analysis is on.

### MCP

`https://api.sonarcloud.io/mcp` with `Authorization: Bearer <token>` and `SONARQUBE_ORG`. Read-only
mode via `SONARQUBE_READ_ONLY: "true"`. This is how the agent reads issues, rules and gate status
without us writing an API client, and it works on every plan.

### API facts already verified by hand

- SonarCloud's public-project API answers **unauthenticated** for `issues`, `measures` and `quality_gate`.
- Rule keys are per-language and guessable-looking ones 404 silently: TS null access is
  `javascript:S2259`, `typescript:S1440` is `==`/`!=`, `typescript:S6544` is promise misuse,
  `typescript:S3699` is using a void return, `typescript:S4822` is a rejection swallowed by `try`,
  `typescript:S1244` is float equality, `typescript:S2688` is `NaN` comparison. `typescript:S4123`
  exists but is the *inverse* rule (awaiting a non-promise) and is a smell.
- That is why `attest doctor` resolves every key through `/api/rules/show` and fails before any model
  call. A wrong key does not error at runtime; it silently routes the queue to the refactor lane.

---

## 4. What changes in the build

1. **Day 17, first 20 minutes: create the Sonar organization on Free**, import the public repo, turn
   automatic analysis off, add the scan workflow with `qualitygate.wait=true`, and **keep the default
   gate untouched** — rule 05 names the event's gate and forbids weakening it. Then open one
   deliberately failing PR to learn whether a pre-merge gate exists at all.
2. **Delete every `tirion vortex` preflight and every "Vortex clean" claim.** Replace with the scan
   job's gate result read from the API (and the MCP server for reads).
3. **Wire the night as a durable run that drives a workflow**: `DurableRunController` +
   `DurableRunWorker` in our own process (we need our own tools), `defineWorkflow` +
   `AgentWorkflowRunner` per issue, `due-run` or `DurableRunDueTaskScheduler` for the one-run-per-night
   guarantee.
4. **Make external effects idempotent**: branch name and PR title derive from the issue key; `admit`
   checks for an existing branch/PR before creating one; a killed `admit` must not open a second PR.
5. **Write the pre-merge claim after the failing-PR test, not before.** Receipt + tests block the merge
   either way; whether Sonar's gate does too depends on the plan, and a confirmed sentence beats a
   stronger one we cannot show.

## 5. Still unverified

- Whether OSS eligibility can be obtained at all in the window, and whether Free-plan PR analysis is
  pre- or post-merge (the docs contradict each other). Resolved with one failing PR on day 17; the
  build does not depend on the answer, only the sentence does.
- Whether `sonar.qualitygate.wait=true` returns the *PR* gate or the *branch* gate when run on a PR
  checkout — verify with one deliberately failing PR before trusting it.
- Whether the Cloud-hosted MCP server exposes everything `collect` needs, or whether we also hit the
  REST API directly. Plan for both; the REST API is already proven.
- Omega's published documentation and the installed CLI can drift. Re-run `omega durable-task due-run
  --help` on the day and trust the binary over the README.
