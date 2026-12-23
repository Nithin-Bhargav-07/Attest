# Attest — proof-carrying patches from an unattended SonarQube crew

**WeMakeDevs × Sonar × Future AGI · Night Shift 2026 (Dec 17–23)** · solo build, team **Monolith**

Attest works on real SonarQube findings in this repository. Headless **Tirion** writes the test
before the fix, **Omega** runs each issue as a durable workflow, and deterministic code verifies
the result. A pull request opens only when its receipt passes.

**Links:** [GitHub repository](https://github.com/Nithin-Bhargav-07/Attest) ·
[SonarQube Cloud project](https://sonarcloud.io/project/overview?id=Nithin-Bhargav-07_Attest) ·
Demo (2:58): link to be added before submission (MP4 is not committed to this repository)

| Real run — 2026-12-21 | Result |
|---|---|
| **Shift** | `11:21:50` → `19:21:51` IST · **8.00 h unattended**, no human input |
| **Real SonarQube backlog** | 1 issue: `AaKSTWoZgDY9FuzkdFj5` · `typescript:S8786` · `app/src/invoice.ts:152` |
| **Outcome** | 1 PR admitted ([#6](https://github.com/Nithin-Bhargav-07/Attest/pull/6), merged `0959fff`) · 0 refused · post-shift follow-up `b991d94` closed the finding · **0 open issues** on `main` |
| **Gate** | SonarQube Cloud **"Sonar way"** gate untouched · `main` gate **OK** · CI **green** |
| **Receipt** | `npm run check` → **7/7** · `npm run verify -- AaKSTWoZgDY9FuzkdFj5` → **VERIFIED** |
| **Evidence** | [`runs/2026-12-21.log`](runs/2026-12-21.log) (299 machine-written lines) · [`runs/2026-12-21.report.md`](runs/2026-12-21.report.md) · [`docs/evidence/`](docs/evidence/) |

**Reviewer check — runs offline after `npm install`:**

```bash
npm run check                                  # seconds: re-hash frozen tests + audit every receipt claim
npm run verify -- AaKSTWoZgDY9FuzkdFj5         # minutes: re-run the frozen test and the full suite
npm run finding -- AaKSTWoZgDY9FuzkdFj5        # live Sonar issue status on main (needs network)
```

`check` prints `PASS  refactor typescript:S8786  7/7 …`; `verify` prints
`VERIFIED  AaKSTWoZgDY9FuzkdFj5  test=pass  suite=pass  frozen=same`. Editing the frozen test after
the fact makes `check` fail.

---

## 1. What the evaluation asks for

### Pass / fail rules

| Rule | Requirement | How Attest meets it |
|---|---|---|
| **01** | Solo or team ≤ 4 | Solo build, team "Monolith". |
| **02** | Code, agents and SonarQube project created during the hackathon | Repo initialised Dec 20, 2026; app, crew, agents and SonarQube Cloud project all built inside the Dec 17–23 window. |
| **03** | Built with Tirion; agents run on Omega | Every test and fix the crew produces is written by headless Tirion (`src/lib/tirion.ts`, PR #6; post-shift follow-up `b991d94` disclosed in §3). Each issue is an Omega durable run (`@future-agi/omega-core` 1.3.0). |
| **04** | Public repo, open-source license, README, no secrets committed | Public repo, MIT [`LICENSE`](LICENSE), this README, [`.env.example`](.env.example); secrets stay in `.env` (gitignored) and GitHub Actions; no secrets in git history or `.git/config`. |
| **05** | `main` passes the event's SonarQube gate; default gate untouched | Default **"Sonar way"** gate never modified; CI runs the scanner with `sonar.qualitygate.wait=true`; `main` gate **OK**, **0 open issues**, CI green. |
| **06** | Agents run unattended ≥ 6 hours in a row, with a log | Real shift **8.00 h continuous** (`11:21:50` → `19:21:51` IST), no human input. Machine-written append-only [`runs/2026-12-21.log`](runs/2026-12-21.log): **299 lines** (240 `watch` + 48 `collect`). |
| **07** | Demo ≤ 3 minutes | **2:58** demo covering Tirion, the real run, pull-the-plug recovery and receipt verification; hosted separately (link to be added; MP4 not committed). |
| **08** | No employer code, data or secrets | Everything written for this project; self-contained sample invoicing domain; no employer code or secrets. |
| **09** | No faked logs or recycled projects | Real SonarQube finding on real app code, real PR #6, machine-written log/receipt/report; post-shift follow-up `b991d94` disclosed; one-item backlog stated plainly. |

### Scored criteria

| Criterion (points) | What evaluators look for | Where to find it |
|---|---|---|
| **Tirion + SonarQube (25)** | Tirion is the main coding tool; SonarQube drives real work and the merge gate; a real app, not a stub | Every crew code-writing step is headless Tirion; SonarQube Cloud supplies the issue queue and enforces the untouched gate in CI; 494-line invoicing app, 27 tests, 94.3% coverage at first scan, 100% new-code coverage on PR #6 (§4.2, §4.3). |
| **Omega (25)** | Clear agent roles, durable execution, saved progress, recovery, readable observability | `attest-crew` agent hands off through five tools; `DurableRunController` / `DurableRunWorker` / `FileDurableRunStore` (AES-256-GCM); checkpoint resume, attempt-2 artifact reuse, orphan stop, commit unwind; real `kill -9` rehearsals in [`docs/evidence/`](docs/evidence/); 299-line real shift log (§4.4, §6.1). |
| **Tools together (20)** | SonarQube + Tirion + Omega form one integrated loop, not three separate demos | SonarQube finds + gates → Tirion writes test then fix → Omega orchestrates + persists → deterministic verifier + receipt → `admit()` refuses unproven changes; refusal path rehearsed with `tools/plumbing.ts cheat` (§4, §5). |
| **Would a real team leave it running? (20)** | Safe, reviewable, trustworthy, honest about what it proves | Two-command receipt audit and re-verification; guard blocks test edits, out-of-scope diffs and literal leaks; attempt cap 2; PRs only (human merges); no secrets in git; honest limits and the Sonar re-flag/follow-up documented in §3 and §5. |
| **Demo (10)** | ≤ 3 min; shows Tirion, running agents, pull-the-plug (`kill -9` + resume), real evidence | 2:58 video: real Sonar backlog, real shift log, real exported Tirion session replay, receipt checks, real-Gemini `killtest8` rehearsal and live mock-services kill run; every scene names its source (§7). |

---

## 2. The problem

SonarQube Cloud reported one real issue on this repository's `main`:

> **`typescript:S8786`** — *Simplify this regular expression to reduce its runtime, as it has
> super-linear performance due to backtracking.*  
> [`app/src/invoice.ts:152`](app/src/invoice.ts#L152) · refactor lane

```ts
const m = /^\s*(\d+)\s*[x×]\s*(.+?)\s*@\s*(.+?)\s*$/.exec(text);
```

It is a typical piece of maintenance debt: no stack trace, no failing test, no obvious owner.
Fixing it properly means pinning current parsing behaviour in a test, changing the regex without
breaking valid input, proving nothing else regressed, and convincing a reviewer the proof is real.

The usual agent problem is that the same model writes the fix *and* the test that judges the fix;
"tests pass" is the author grading their own homework. Attest makes the verification itself
checkable:

1. **SonarQube Cloud** provides the real backlog and holds the merge gate.
2. **Omega** runs one durable workflow per issue.
3. **Tirion** writes the regression/characterization test first, then the fix in a fresh session.
4. **Deterministic code** freezes the test, checks hashes/tests/diffs/leaks, writes a receipt, and
   refuses to open a PR if any proof fails.

---

## 3. The real run — 2026-12-21

- **11:21:50 IST:** shift started with `ATTEST_SHIFT_HOURS=8`, detached with `nohup` and kept awake
  with `caffeinate`. No prompts were answered and nobody touched the crew or repo during the shift.
- **11:21:51 IST:** first Sonar poll found 1 open issue (`AaKSTWoZgDY9FuzkdFj5`); the supervisor
  submitted one Omega durable run.
- **11:52:35 IST:** PR #6 admitted — under a minute later — with the fix, the frozen test
  [`tests/regression/AaKSTWoZgDY9FuzkdFj5.test.ts`](tests/regression/AaKSTWoZgDY9FuzkdFj5.test.ts)
  and receipt [`.attest/receipts/AaKSTWoZgDY9FuzkdFj5.json`](.attest/receipts/AaKSTWoZgDY9FuzkdFj5.json).
  PR CI passed (`test-and-scan` green, `SonarCloud Code Analysis` green, Sonar PR gate **OK**,
  new-code coverage 100%).
- **PR #6 merged** as `0959fff` (squash); CI run `50818915682` green; Sonar main gate OK.
- **Post-shift follow-up:** Sonar's main scan of `0959fff` still reported `typescript:S8786` **OPEN**
  — the narrowed regex still backtracked. Follow-up commit `b991d94` (written with the OpenCode
  coding assistant, outside the unattended crew run) replaced the regex with deterministic string
  parsing plus unit tests; the frozen test was untouched. CI run `50820051177` green, gate OK,
  `AaKSTWoZgDY9FuzkdFj5` **CLOSED / FIXED**, **0 open issues**.
- **19:21:51 IST:** shift ended after **8.00 h**. The crew logged 240 `watch` events (every 120 s)
  and 48 Sonar polls (every 10 min) while waiting, for **299 lines** total. Report:
  Admitted 1, Refused 0, Not reached 0.

Selected events from [`runs/2026-12-21.log`](runs/2026-12-21.log) (timestamps UTC; IST = UTC+5:30):

| UTC | Step | Detail |
|---|---|---|
| `05:51:50` | `shift_start` | 8 h shift · base `eca1e9f9a43b` · model `gemini-3.5-flash-lite` |
| `05:51:51` | `collect` / `dispatch` | `added=1`, `open=1` · issue `AaKSTWoZgDY9FuzkdFj5` · lane `refactor` |
| `05:52:05` | `freeze` | test SHA-256 `3f9f90e78ca1…` · 8 literals extracted |
| `05:52:22` | `verify` | `frozenTest`, `suiteNoRegression`, `noLeak`, `diffAllowed` all `true` |
| `05:52:35` | `admit` | PR #6 on branch `attest/AaKSTWoZgDY9FuzkdFj5` |
| `05:52:41` | `run_end` | `status=succeeded` |
| `13:51:51` | `shift_end` | `elapsedH=8`, report written |

**Honest note on the backlog:** the sample invoicing app was built during the hackathon and its
real SonarQube backlog started at **one** finding; no defects were planted. PR #6 did not clear
the Sonar finding — the follow-up did. Both facts are stated here rather than hidden.

---

## 4. How it works

### 4.1 One issue, end to end

```text
SonarQube open issue
  → Omega durable run (agent: attest-crew)
      → reproduce_and_freeze  Tirion session A writes one test; guard freezes its SHA-256
      → fix                   Tirion session B writes the fix in a fresh session
      → verify                deterministic checks (hash, frozen test, full suite, diff, leaks)
      → admit / escalate      admit() re-checks the receipt in code → commit, push, one PR
```

| Step | Tool | What is recorded |
|---|---|---|
| `reproduce_and_freeze` | **Tirion session A** + guard | Test file, SHA-256, baseline (`fail` in bug lane, `pass` in refactor lane), extracted literals. |
| `fix` | **Tirion session B** (fresh) | Patch under `app/` only. |
| `verify` | Deterministic code, no model | Frozen hash unchanged, frozen test passes, full suite passes, diff allowed, no literal leak. |
| `admit` / `escalate` | `admit()` in code | Commits `app/` + test + receipt on `attest/<key>`, pushes, opens one PR; any failed check refuses/escalates. |

**Two lanes, honest claims:**

- **Bug lane** — rule is in the crash-class allowlist (`rules.json`: null dereference, `==`, lost
  promise, swallowed rejection, float equality, `NaN` comparison, void return). Claim: a real
  defect is fixed; evidence: red → green on a test written before the fix.
- **Refactor lane** — every other Sonar rule. Claim: the issue is addressed with behaviour
  preserved; evidence: a characterization test passes before and after, suite stays green, diff
  stays inside `app/`. The receipt says `refactor` and the PR title says `refactor(...)`.

`npm run doctor` checks every allowlisted rule key against SonarQube Cloud `/api/rules/show` before
a night starts, so a bad key fails loudly.

### 4.2 Tirion + SonarQube

**Tirion does all code writing the crew ships.** Every generated test and fix comes from a headless
`tirion` invocation with a prompt file and a unique session id; `omega.agent.json` does not write
code itself. The call (`src/lib/tirion.ts`):

```bash
tirion --prompt @.attest/work/<key>/fix-1.prompt.md --format result-json \
       --session-id fix-<key>-1-<nonce> --timeout 1200 \
       --access workspace --prompt-permission-mode fail-on-ask
```

- `--prompt @file` keeps the prompt off the command line; `fail-on-ask` prevents a stalled night.
- A step is `ok` only when exit code is 0, parsed `exit_code` is 0, and classification is `success`.
- After each call the wrapper unwinds any commit Tirion made (`git reset --mixed`, logged
  `tirion_unwind`) so `main` never advances and the receipt sees a normal working-tree patch.
- The post-shift follow-up `b991d94` was written with the OpenCode coding assistant, outside this
  unattended crew run, and is disclosed in §3 and §9.

**SonarQube drives both ends of the loop:**

- **Input:** `src/lib/sonar.ts` polls SonarQube Cloud `/api/issues/search` for open issues; each
  becomes a queue item with rule, file, line and lane.
- **Merge gate:** [`.github/workflows/sonar.yml`](.github/workflows/sonar.yml) scans every push/PR
  with `SonarSource/sonarqube-scan-action@v6`, full history and lcov, `sonar.qualitygate.wait=true`,
  then runs `npm run check` and `npm run verify`. The project uses the untouched default
  **"Sonar way"** gate.
- **Live status:** [Nithin-Bhargav-07_Attest on SonarQube Cloud](https://sonarcloud.io/project/overview?id=Nithin-Bhargav-07_Attest)
  — gate **OK**, **0 open issues**.

**The app is real code, not an empty repo:** `app/src` is 494 lines of TypeScript (money with
minor-unit currencies, date/ISO handling, discounts, invoice calculation and rendering), covered by
25 unit tests (21 app + 3 rate-limit retry + 1 Sonar finding-status) plus 2 frozen regression tests
= **27 tests**. At the first real scan it had 486 lines, 94.3% coverage, 0% duplication, 395 ncloc
and the real `typescript:S8786` finding; PR #6's new-code coverage was 100%. No defect was seeded.

### 4.3 Omega: roles, durable runs, recovery

- **Role hand-off:** Tirion session A (test author) → guard freezer → Tirion session B (fixer) →
  deterministic verifier → admission gate. Omega orchestrates through five tools in
  [`src/tools.ts`](src/tools.ts): `reproduce_and_freeze`, `fix`, `verify`, `admit`, `escalate`.
- **Saved progress:** every issue is an Omega `DurableRunController` run backed by
  `FileDurableRunStore` (AES-256-GCM at rest; key at `~/.omega/store.key` or `OMEGA_STORE_KEY`).
  Checkpoints live in `.omega/runs-<night>.json`; artifacts in `.attest/work/<key>/`; receipts in
  `.attest/receipts/`.
- **Durable recovery:** the supervisor runs `DurableRunWorker({ recoverStaleAfterMs: 30_000,
  pollIntervalMs: 1000 })`. After a `SIGKILL`, restart waits out the stale window and resumes the
  run **after its last completed tool step** — cached `reproduce`/`freeze` results are reused. If
  the kill lands inside an in-flight tool step, Omega fails that run as indeterminate rather than
  re-running an externally effectful step; the supervisor retries as attempt 2 (cap 2) using cached
  reproduce, byte-for-byte `freeze_restore`, a fresh session id, and an idempotent single PR
  (`findPull` / saved `pr.json`). Orphaned Tirion children get 5 s grace then `orphan_stop`.
- **Real-model rehearsals (Dec 20–21, Gemini, PRs #1–#5 since closed):** `killtest4` and `killtest7`
  exercised in-tool kills → orphan handling → stale wait → indeterminate run → attempt 2 → one PR.
  `killtest8` (base `e19bdea`) logged SIGKILL at +21 s → `orphan_stop` at +26 s → `recover_wait` ×7
  → failed indeterminate run → attempt 2 → `tirion_unwind` → one-commit branch → PR #5 → `check`
  7/7 and `verify` green, with local `main` pinned at base. Evidence:
  [`recovery-real-model.jsonl`](docs/evidence/recovery-real-model.jsonl) and
  [`recovery-kill-time.txt`](docs/evidence/recovery-kill-time.txt).
- **What rehearsals exposed and fixed:** free-tier Gemini 429 retries (`model_retry` /
  `tirion_retry` in `src/lib/retry.ts`), hung orphans (`orphan_stop`), and Tirion committing on its
  own (`tirion_unwind` + pinned `baseSha`).
- **Observability:** every event is one JSONL line in `runs/<night>.log` with timestamp, step and
  outcome; `runs/<night>.report.md` is generated from state, receipts and the live Sonar gate.
- **Caveat:** the final 8-hour shift itself was not killed mid-issue; recovery is proven by the
  real-model rehearsals above and the credential-free harness in §6.1.

### 4.4 How the tools fit together

| Layer | Tool | Concrete artifact |
|---|---|---|
| What work exists | **SonarQube Cloud** | `/api/issues/search` → `AaKSTWoZgDY9FuzkdFj5` (`typescript:S8786`, `app/src/invoice.ts:152`) |
| What may merge | **SonarQube Cloud** | Default **"Sonar way"** gate, untouched; CI `sonar.qualitygate.wait=true` |
| Who writes code | **Tirion 0.3.0** | Headless `tirion --prompt @file --format result-json --session-id …` for every test and fix (PR #6) |
| Who orchestrates + persists | **Omega 1.3.0** | `OmegaRuntime`, `DurableRunController`, `DurableRunWorker`, `FileDurableRunStore`; `omega.agent.json`; five tools |
| Who proves it | Deterministic code | `guard/diff_guard.py`, `src/tools.ts`, `src/lib/steps.ts`; receipts in `.attest/receipts/` |

SonarQube finds the issue and holds the gate, Tirion is the only writer of the crew's test and fix,
Omega owns durable orchestration and recovery, and the receipt binds them together.

---

## 5. Trust the receipt

A receipt is written by `src/tools.ts`, never by the model. For the real issue it records: issue and
lane; the claim; the frozen test path and SHA-256; baseline and post-fix results; leak scan (8
literals, 0 violations); patch (`app/src/invoice.ts` only); and the checks map (`frozenTest`,
`suiteNoRegression`, `noLeak`, `diffAllowed` all true).
See [`.attest/receipts/AaKSTWoZgDY9FuzkdFj5.json`](.attest/receipts/AaKSTWoZgDY9FuzkdFj5.json).

- `npm run check` re-hashes frozen tests and audits every receipt claim **offline**.
- `npm run verify -- <issue-key>` re-runs the frozen test and the full suite.
- `npm run finding -- <issue-key>` queries live Sonar issue status on `main`.

**What stops an agent from cheating:**

- It cannot weaken the test: the hash is frozen before the fixer starts and re-checked by `verify`
  and `check`; any change under `tests/` is a guard violation.
- The fixer runs in a fresh Tirion session and only sees test output (bug lane) or issue text, not
  the test assertions.
- The guard allows changed paths only under `app/` (plus the frozen test and receipt); CI, guard,
  config, scripts and other tests are violations.
- The guard rejects frozen-test string literals appearing in new source under `app/`; it cannot
  prove the absence of all hardcoding.
- `admit()` re-reads the receipt checks in code and throws on failure; it never trusts a model's
  "tests passed".
- The report is generated from state, receipts and the Sonar gate; the Sonar gate is untouched.

**Finding status is separate from the quality gate.** New receipts mark the original Sonar finding
as `unverified` when the PR opens; the morning report queries Sonar on `main` and records
`fixed`/`open`/`unverified` with a timestamp and status. Only an explicit `FIXED` resolution on the
original issue counts as fixed; missing results, non-fix resolutions and API errors are unverified.
This check is an observation, not a merge authorization (configure branch protection separately).
It does not prove which commit closed the issue. The historical 2026-12-21 run and receipt remain
unchanged; the check was added afterwards.

**What a receipt does not prove:**

- The test is not an exhaustive oracle; it pins the claimed behaviour. A human still reviews and
  merges the PR (the crew only opens PRs).
- The receipt proves the frozen test, suite and guard constraints — not that SonarQube will accept
  the patch. In the real run, PR #6 passed its receipt and the Sonar PR gate, but Sonar kept
  `typescript:S8786` open until follow-up `b991d94`.
- The refactor lane proves only that behaviour observed by the frozen test and suite is preserved.
- Mutation testing, a second-model claim reviewer, dashboards, replay mode, multi-repo support and
  Vortex integration were deliberately cut. SonarQube analysis covers `app/src`, not the crew code.

The guard is [`guard/diff_guard.py`](guard/diff_guard.py) (Python stdlib only, ~200 lines) with a
10-case smoke test in [`guard/smoke_test.sh`](guard/smoke_test.sh).

---

## 6. Try it yourself

### 6.1 Pull-the-plug test — credential-free, ~1 minute

```bash
npx tsx tools/plumbing.ts clean   # reproduce → fix → verify → admit → mock PR → check 7/7 → verify
npx tsx tools/plumbing.ts kill    # SIGKILL supervisor, restart, resume same durable run, one mock PR
npx tsx tools/plumbing.ts cheat   # fixer edits the frozen test → verify fails → admit refuses
```

The harness runs in a temporary copy with a scripted model server, fake `tirion`, local bare git
origin and mock GitHub API. It checks exit codes and recovery evidence, so it needs no credentials.
Real repo usage is the same process: `ATTEST_SHIFT_HOURS=8 npm run night`; if the supervisor dies,
restarting it resumes from the durable store (details in §4.3).

### 6.2 Full setup

Requirements: Node ≥ 22.18 (this build used Node 22.24.0), Python 3.10+, git, `tirion` 0.3.0,
`omega` 1.3.0.

```bash
npm install
cp .env.example .env             # GEMINI_API_KEY, SONAR_TOKEN, SONAR_ORGANIZATION,
                                 # SONAR_PROJECT_KEY, GITHUB_TOKEN, GITHUB_REPO
tirion auth set google           # Tirion's own credential store, separate from .env
npm run doctor                   # Node, tools, credentials, rule keys via /api/rules/show, Sonar API, gate
npm test                         # 27/27 tests (25 unit + 2 frozen regression)
npm run test:coverage            # + coverage/lcov.info for Sonar
npm run check                    # audit merged receipts (seconds)
npm run verify -- <issue-key>    # re-run frozen test + full suite (minutes)
ATTEST_SHIFT_HOURS=8 npm run night   # caffeinate + supervisor; log at runs/<IST-date>.log
```

Tirion roles need a tool-capable model; this build used Gemini 3.5 Flash-Lite
(`~/.tirion/config/user-settings.toml`):

```toml
[model_profiles.attest-gemini]
provider_profile = "google"
base_model = "gemini-3.5-flash-lite"
[roles]
build = "attest-gemini"
plan = "attest-gemini"
utility = "attest-gemini"
```

Knobs: `ATTEST_SHIFT_HOURS` (8), `ATTEST_NIGHT` (IST date), `ATTEST_POLL_MS` (120000),
`ATTEST_COLLECT_MS` (600000), `MODEL_NAME` (`gemini-3.5-flash-lite`), `MODEL_BASE_URL`.

**Free-tier rate limits:** Gemini 3.5 Flash-Lite allows 15 requests/minute shared by the crew and
Tirion children. Per-minute 429s wait with bounded backoff (2/5/15/30/60 s, cap 65 s, 5 retries) in
the crew fetch (`model_retry`) and Tirion wrapper (`tirion_retry`); daily quota is not retried.
The real shift logged zero `model_retry`/`tirion_retry` events.

**Secrets:** `.env` is gitignored; `.env.example` lists every variable. `SONAR_TOKEN` is a GitHub
Actions secret; the crew pushes with a credential helper that echoes `$GITHUB_TOKEN` from the
process environment at push time (nothing secret in `.git/config`). `.omega/` and non-receipt
`.attest/` state are gitignored.

---

## 7. Demo (2:58)

**Demo video (2:58) — hosted separately; link to be added before submission. The MP4 is not
committed to this repository.**

In order, the video shows: the real SonarQube backlog and untouched gate; the real `2026-12-21`
shift log; the real exported **Tirion session** `sess_b6917edd93bb7d84` (task prompt, answer, files
ledger, 5/5 work log) replayed from Tirion's HTML export; the receipt commands `check` 7/7 and
`verify` VERIFIED; PR #6 merge and the post-shift follow-up `b991d94`; the real-Gemini
pull-the-plug rehearsal (`killtest8`, PR #5 closed, labeled as a rehearsal); a live run of
`node --import tsx tools/plumbing.ts kill` with mock model/GitHub on a temporary copy (clearly
labeled); and reproduce commands plus a real-run summary and links.

There is no GUI screen recorder on this machine: the video is rendered from real captured terminal
output, log lines, receipts and the real exported Tirion session HTML, with a voice-over. Every
scene names its source. Nothing is staged or re-enacted.

---

## 8. Repository map

| Path | Role |
|---|---|
| `app/src/{money,dates,discounts,invoice}.ts` | 494-line sample invoicing domain — scanned by SonarQube and edited by the crew |
| `tests/unit/*.test.ts` | 25 unit tests: 21 app + 3 rate-limit retry + 1 Sonar finding-status |
| `tests/regression/AaKSTWoZgDY9FuzkdFj5.test.ts` | Frozen characterization test written by Tirion in the real run (2 tests; 27 total) |
| `.attest/receipts/AaKSTWoZgDY9FuzkdFj5.json` | Receipt merged with PR #6 on `main` |
| `src/crew.ts` | Supervisor: shift clock, Sonar queue, Omega runs, recovery, report |
| `src/tools.ts` · `src/lib/steps.ts` | Five Omega tools and deterministic step/receipt/admit/report logic |
| `src/lib/tirion.ts` · `src/lib/retry.ts` | Headless Tirion wrapper; rate-limit detection/backoff |
| `src/lib/sonar.ts` · `src/lib/queue.ts` · `src/lib/github.ts` | SonarQube reads, lanes/queue, GitHub + git helpers |
| `src/cli.ts` | `attest doctor`, `check`, `verify`, `finding` |
| `guard/diff_guard.py` · `guard/smoke_test.sh` | Frozen hashes, literal extraction, allowlist/leak guard; 10-case smoke test |
| `omega.agent.json` · `rules.json` | Omega agent spec (`attest-crew`) and bug-lane rule allowlist |
| `tools/plumbing.ts` | Credential-free clean / kill / cheat harness |
| `.github/workflows/sonar.yml` · `sonar-project.properties` | CI: typecheck, tests + lcov, Sonar scan with `qualitygate.wait=true`, check, verify |
| `runs/2026-12-21.log` · `.report.md` · `.json` | Real shift log (299 lines) and generated morning report |
| `docs/evidence/` | Real-model rehearsal evidence (`killtest8` event log + kill timestamp) |
| `docs/` | `idea.md`, `architecture.md`, `TOOLS.md` (verified tool facts), `plan.md` (execution log) |

---

## 9. AI tools used

- **Tirion 0.3.0** — headless code writer for every test and fix the crew produces; the main
  coding tool of the running system.
- **Omega 1.3.0 (`@future-agi/omega-core`)** — agent runtime: durable runs, checkpoints, tool
  registry, recovery.
- **Google Gemini (`gemini-3.5-flash-lite`)** — model called by Tirion and the Omega crew through
  the OpenAI-compatible endpoint (free tier; rate limits handled).
- **OpenCode coding assistant** — used during the hackathon to scaffold the repo, crew, guard,
  docs and tests, and for the post-shift follow-up fix `b991d94`; not part of the running system.
- **Codex** — added the Sonar finding-status check, report changes, tests and docs after the
  recorded shift; not part of the running system.
- **ElevenLabs** — voice-over narration for the demo video.

---

## 10. License

MIT — see [`LICENSE`](LICENSE).
