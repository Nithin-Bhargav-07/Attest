# Attest — proof-carrying patches from an unattended SonarQube crew

**WeMakeDevs × Sonar × Future AGI — Night Shift hackathon (Dec 17–23, 2026)**

Attest is a night crew of AI agents that works through real SonarQube findings in this repository,
writes the test **before** the fix with headless **Tirion**, runs every issue as an **Omega** durable
run, and **refuses to open a pull request its own receipt would reject**.

| Real run — night `2026-12-21` | Result |
|---|---|
| **Shift** | `11:21:50` → `19:21:51` IST · **8.00 h unattended**, no human input |
| **SonarQube backlog** | 1 real open issue (`AaKSTWoZgDY9FuzkdFj5`, `typescript:S8786`, `app/src/invoice.ts:152`) |
| **Outcome** | 1 admitted PR ([#6](https://github.com/Nithin-Bhargav-07/Attest/pull/6), merged `0959fff`) · 0 refused · post-shift follow-up `b991d94` closed the remaining Sonar finding · **0 open SonarQube issues** on `main` |
| **Gate** | SonarQube Cloud **"Sonar way"** (untouched) · `main` gate **OK** · **0 open issues** · CI green on `b991d94` (run `50820051177`), merge commit `0959fff` (run `50818915682`) and every docs commit since (e.g. `fb6cc17`, run `50831235978`) |
| **Receipt** | `npm run check` → 7/7 checks · `npm run verify -- AaKSTWoZgDY9FuzkdFj5` → `VERIFIED` |
| **Evidence** | [`runs/2026-12-21.log`](runs/2026-12-21.log) (299 append-only machine-written lines) · [`runs/2026-12-21.report.md`](runs/2026-12-21.report.md) |

**Reviewer quickstart — receipt checks run offline:**

```bash
npm run check                                  # seconds: re-hash frozen tests + audit every receipt claim
npm run verify -- AaKSTWoZgDY9FuzkdFj5         # minutes: re-run the frozen test and the full suite
npm run finding -- AaKSTWoZgDY9FuzkdFj5        # live Sonar status on main (requires network)
```

`check` prints `PASS  refactor typescript:S8786  7/7  …`; `verify` prints
`VERIFIED  AaKSTWoZgDY9FuzkdFj5  test=pass  suite=pass  frozen=same`. If anyone edits the frozen
test after the fact, `check` fails.

---

## 1. The problem (a real one, with a concrete example)

### Who faces it

- **Small product / billing teams** with a SonarQube Cloud project and no dedicated platform team.
  Findings pile up because nobody has a free afternoon for a code smell.
- **Solo maintainers and on-call engineers** who would happily delegate the low-severity backlog
  overnight — if they could trust the result in the morning.
- **Reviewers of AI-written PRs**, who are told “fixed the issue, added a test, all tests pass” by
  the same agent that wrote the fix *and* the test. That is the author grading their own homework.
  The reviewer must either redo the review or rubber-stamp it.

### Concrete example from this repository

`app/src/invoice.ts` is an invoicing domain library (money, dates, discounts, invoice rendering).
It accepts quick-entry order lines such as `2 x Widget @ 1,299.50` through `parseQuickLine`.
SonarQube Cloud scanned the app and reported on `main`:

> **`typescript:S8786`** — *Simplify this regular expression to reduce its runtime, as it has
> super-linear performance due to backtracking.*
> [`app/src/invoice.ts:152`](app/src/invoice.ts#L152) — refactor lane

The line was:

```ts
const m = /^\s*(\d+)\s*[x×]\s*(.+?)\s*@\s*(.+?)\s*$/.exec(text);
```

It has no stack trace, no failing test and no obvious owner. In a real team it sits in the backlog
for months. Taking it from “SonarQube says so” to a mergeable change means writing a test that pins
current parsing behaviour, changing the regex without breaking valid lines, proving nothing else
regressed, and convincing a reviewer the proof is real.

### What Attest does about it

Attest is not another “agent opens a PR and asks you to trust it”. It is a **receipt machine**:

1. It reads open issues from **SonarQube Cloud** — the actual backlog, not a list we made up.
2. For each issue it submits one **Omega durable run** of the `attest-crew` agent.
3. **Tirion**, run headlessly in separate sessions, writes the regression/characterization test and
   then the fix. The test is written first; the guard detects changes to it after it is frozen.
4. **Deterministic code** runs the checks and writes a signed-off receipt (frozen-test hash,
   baseline, post-fix test + suite, guard verdicts, literal-leak scan).
5. `admit()` re-checks the receipt in code and only then commits to `attest/<key>`, pushes, and
   opens a PR. The repo's CI runs the **SonarQube quality gate** on that PR and re-verifies the
   receipt. If any proof fails, the item is refused or escalated — **not merged**.

In the real 2026-12-21 run, this loop took `typescript:S8786` from SonarQube to PR #6 in under a
minute — one `reproduce` step, one baseline, one freeze, one fix (`(.+?)` → `([^@\n]+?)` in the
description capture), one verify, one admit — and then the crew kept its 8-hour shift clock running
and logged every check-in until the shift ended. PR #6 passed its receipt, CI and the Sonar PR gate,
but Sonar's post-merge scan still reported the regex rule open; a post-shift follow-up commit
(`b991d94`) replaced the regex with deterministic string parsing and the issue then closed as fixed.
That sequence is documented below without hiding the follow-up.

---

### Finding status is separate from the quality gate

New receipts record the original Sonar finding as **unverified** when the PR opens. The morning
report queries Sonar for the exact issue on `main` and records `fixed`, `open`, or `unverified`,
with a timestamp and Sonar status. `npm run finding -- <issue-key>` performs the same live check.
Only an explicit `FIXED` resolution on the original issue counts as fixed. Missing results,
non-fix resolutions and API errors are unverified. A PR may not yet be merged or analyzed when
this check runs; recheck after the relevant analysis. Sonar's latest available analysis may not
reflect the latest commit. The observation does not prove which PR or commit resolved the issue,
and is not a merge authorization. Configure GitHub branch protection or rulesets separately to
require the CI check before merging. The historical run and its receipt
remain unchanged; this check was added afterwards.

---

## 2. What happened on the real run (2026-12-21)

- **Shift:** `ATTEST_SHIFT_HOURS=8`, started `11:21:50` IST, ended `19:21:51` IST
  (`8.00` h). Process was detached (`nohup`), the Mac was held awake with `caffeinate`,
  nobody answered a prompt or touched the crew or repo during the shift.
- **Collected from SonarQube:** 1 open issue — `AaKSTWoZgDY9FuzkdFj5`
  (`typescript:S8786`, `app/src/invoice.ts:152`, refactor lane because the rule is not in the
  crash-class allowlist).
- **Admitted:** PR #6 with the fix, the frozen test
  `tests/regression/AaKSTWoZgDY9FuzkdFj5.test.ts`, and receipt
  `.attest/receipts/AaKSTWoZgDY9FuzkdFj5.json`.
- **PR CI:** `test-and-scan` green; `SonarCloud Code Analysis` green; Sonar PR gate `OK`
  (`new_reliability_rating 1`, `new_security_rating 1`, `new_maintainability_rating 1`,
  `new_coverage 100.0`, `new_duplicated_lines_density 0.0`, `new_security_hotspots_reviewed 100.0`).
- **Merged:** PR #6 squash-merged as `0959fff`; `main` CI run `50818915682` green; SonarQube main
  gate `OK`.
- **Follow-up (honest):** SonarQube's scan of `0959fff` still reported `typescript:S8786` **OPEN** —
  the narrowed regex still had super-linear backtracking. A post-shift commit `b991d94` replaced
  the regex in `parseQuickLine` with deterministic string parsing (split on `@`, first `x`/`×`,
  digits-only quantity, trimmed fields) and added unit tests; the frozen regression test was not
  modified. Final `main`: CI run `50820051177` green, SonarQube main gate `OK`, open issues on the
  project: **0**, and `AaKSTWoZgDY9FuzkdFj5` is `CLOSED / FIXED`.
- **Report:** `runs/2026-12-21.report.md` (generated from state, receipts and Sonar):
  Admitted 1, Refused 0, Not reached 0.
- **Log:** `runs/2026-12-21.log` — **299** machine-written JSONL lines; the supervisor logs a
  `watch` line every 120 s (240 of them) and a Sonar poll every 10 min (48 of them) while waiting
  for the shift clock, so the unbroken 8-hour span is visible in the file itself.

Excerpt from the beginning of `runs/2026-12-21.log` (real lines, timestamps UTC):

```jsonl
{"ts":"2026-12-21T05:51:50.434Z","step":"shift_start","shiftHours":8,"startedAt":"2026-12-21T05:51:50.406Z","base":"eca1e9f9a43b","resumed":false,"pid":27218,"model":"gemini-3.5-flash-lite"}
{"ts":"2026-12-21T05:51:51.112Z","step":"collect","added":1,"total":1,"open":1}
{"ts":"2026-12-21T05:51:51.178Z","step":"dispatch","issue":"AaKSTWoZgDY9FuzkdFj5","rule":"typescript:S8786","lane":"refactor","attempt":1,"path":"app/src/invoice.ts","line":152}
{"ts":"2026-12-21T05:51:51.183Z","step":"submitted","run":"durable_run_b85c1ab0-8104-4493-aaf5-bc53fce35ab7","issue":"AaKSTWoZgDY9FuzkdFj5"}
{"ts":"2026-12-21T05:52:04.863Z","step":"reproduce","issue":"AaKSTWoZgDY9FuzkdFj5","lane":"refactor","ok":true,"classification":"success","wroteTest":true}
{"ts":"2026-12-21T05:52:05.405Z","step":"baseline","issue":"AaKSTWoZgDY9FuzkdFj5","lane":"refactor","testFailed":false,"exit":0}
{"ts":"2026-12-21T05:52:05.469Z","step":"freeze","issue":"AaKSTWoZgDY9FuzkdFj5","sha256":"3f9f90e78ca1","literals":8}
{"ts":"2026-12-21T05:52:20.076Z","step":"fix","issue":"AaKSTWoZgDY9FuzkdFj5","lane":"refactor","attempt":1,"ok":true,"classification":"success","changed":true}
{"ts":"2026-12-21T05:52:22.422Z","step":"verify","issue":"AaKSTWoZgDY9FuzkdFj5","lane":"refactor","frozenTest":true,"suiteNoRegression":true,"noLeak":true,"diffAllowed":true,"after":{"testPassed":true,"suitePassed":true},"leak":{"literals":8,"violations":0},"guardExit":0}
{"ts":"2026-12-21T05:52:35.012Z","step":"admit","issue":"AaKSTWoZgDY9FuzkdFj5","branch":"attest/AaKSTWoZgDY9FuzkdFj5","pr":6,"url":"https://github.com/Nithin-Bhargav-07/Attest/pull/6"}
{"ts":"2026-12-21T05:52:41.636Z","step":"run_end","run":"durable_run_b85c1ab0-8104-4493-aaf5-bc53fce35ab7","issue":"AaKSTWoZgDY9FuzkdFj5","status":"succeeded","error":""}
{"ts":"2026-12-21T13:51:51.062Z","step":"shift_end","elapsedH":8,"report":"/Users/gadda/Downloads/night-shift/runs/2026-12-21.report.md"}
```

*Honest note on the backlog:* this repo's SonarQube Cloud project is a sample invoicing app built
inside the hackathon window; its real backlog started at **one** finding. The crew's PR #6 proposed
a change but did not clear the Sonar issue; the post-shift follow-up did. We did not plant defects to make the
log look busier. The same loop would collect new findings on each 10-minute Sonar poll; the report
says so if the backlog is empty.

---

## 3. How it works — one issue, end to end

`src/crew.ts` is a single-process supervisor. For each issue it makes one Omega durable run of
`omega.agent.json` (`attest-crew`, `maxTurns: 30`) with five tools. Every code-writing step of the
crew is a headless **Tirion** subprocess; every verdict is deterministic code.

| Step | Tool | Who writes / decides | What is recorded |
|---|---|---|---|
| 1. Reproduce + freeze | `reproduce_and_freeze` | **Tirion session A** writes one test file; verifier confirms baseline: must **fail** in the bug lane, **pass** in the refactor lane; `guard/diff_guard.py freeze` hashes the test and extracts its literals | frozen test, SHA-256, baseline, literals |
| 2. Fix | `fix` | **Tirion session B**, fresh session: prompted with test output (bug lane) or the issue text (refactor lane); workspace access is not a security boundary | patch under `app/` only |
| 3. Verify | `verify` | **Deterministic code** (no model): frozen hash unchanged, frozen test passes, full suite passes, diff inside `app/`, no frozen literal leaked into source | `checks` map |
| 4. Admit / refuse | `admit` / `escalate` | `admit()` re-reads the receipt checks **in code**; only then commits `app/` + test + receipt on `attest/<key>`, pushes, opens one PR. On any failure: refuse/escalate and report | PR link, receipt |

The Tirion call looks like this (`src/lib/tirion.ts`):

```
tirion --prompt @.attest/work/<key>/fix-1.prompt.md --format result-json \
       --session-id fix-<key>-1-<nonce> --timeout 1200 \
       --access workspace --prompt-permission-mode fail-on-ask
```

- `--prompt @file` keeps the prompt off the command line.
- `--prompt-permission-mode fail-on-ask` means an unexpected question fails that step rather than
  stalling the night on a human reply.
- A step is `ok` only when exit code is 0, parsed `exit_code` is 0, and
  `exit_classification === "success"`.
- After each call the wrapper unwinds any commit Tirion made on the branch
  (`git reset --mixed` to the call's base, logged `tirion_unwind`) so guard/receipt always see a
  normal working-tree patch and `main` never advances.

### The two lanes (honest claims)

- **bug lane** — rule is in the crash-class allowlist (`rules.json`: null dereference, `==`, lost
  promise, swallowed rejection, float equality, `NaN` comparison, void return). Claim: a real
  defect fixed; evidence: red → green on a test written before the fix.
- **refactor lane** — every other Sonar rule. Claim: the Sonar issue is addressed with behaviour
  preserved; evidence: a characterization test passes before and after, suite stays green, diff
  stays inside `app/`. The receipt says `refactor`; the PR title says `refactor(...)`. Nobody
  pretends this was a bug fix.

Every allowlisted rule key is checked against SonarQube Cloud `/api/rules/show` by
`npm run doctor` before a night starts, so a bad key fails loudly instead of silently moving issues
to the wrong lane.

---

## 4. Why you can trust the receipt

A receipt is written by `src/tools.ts`, never by the model. For `AaKSTWoZgDY9FuzkdFj5` it states:

- **Issue:** key, rule `typescript:S8786`, file `app/src/invoice.ts`, line 152, message, lane
  `refactor`, source `sonar`.
- **Claim:** `parseQuickLine correctly parses quantity, description, and unit price from
  quick-entry lines and rejects invalid strings`.
- **Test:** `tests/regression/AaKSTWoZgDY9FuzkdFj5.test.ts` with SHA-256
  `3f9f90e78ca1108717ee30ae4956ecddca3cf50f4d3322c557bb67b6db8dd09f`.
- **Baseline:** characterization test passed before the refactor; after: test passed, suite passed.
- **Leak scan:** 8 literals extracted from the frozen test, 0 violations.
- **Patch:** `app/src/invoice.ts` only (`(.+?)` → `([^@\n]+?)` in the description capture).
- **Checks:** `frozenTest`, `suiteNoRegression`, `noLeak`, `diffAllowed` all `true`.

`npm run check` re-hashes frozen tests and audits the seven claims from every receipt without
network or credentials. `npm run verify` actually re-runs the frozen test and the full suite.

**What stops an agent from cheating?**

- It cannot weaken or rewrite the test: the test hash is frozen before the fixer starts; `verify`
  and `check` re-hash it; `guard/diff_guard.py` treats any change under `tests/` as a violation.
- It cannot hide extra edits: the guard allows changed paths only under `app/` (plus the frozen test
  and receipt); CI, guard, config, scripts, tests are all violations.
- The guard detects matching frozen-test string literals in new source under `app/`; it cannot prove the absence of hardcoding.
- It cannot call `admit` and bypass verification: `admit()` re-reads the receipt checks in code and
  throws if any failed; it never trusts a model's “tests passed”.
- It cannot silently skip evidence: `src/lib/steps.ts` writes the receipt and artifacts; the report
  is generated from state, receipts and the Sonar gate.
- It cannot touch the gate: the SonarQube Cloud project uses the default **"Sonar way"** gate,
  unmodified; CI runs the scan with `sonar.qualitygate.wait=true`, so a red gate fails the build.

**What a receipt does *not* prove** (read this before trusting it too much):

- The test is not an exhaustive oracle; it pins the claimed behaviour. A human still reviews the PR
  (the crew opens PRs; it never pushes to `main` itself).
- The receipt proves the frozen test, suite and guard constraints — **not** that SonarQube will
  accept the patch as resolving its rule. In the real run, PR #6 passed its receipt and the Sonar
  PR gate, but Sonar's post-merge main scan kept `typescript:S8786` open; the post-shift follow-up
  `b991d94` resolved it.
- The refactor lane proves only that observable behaviour covered by the frozen test and suite is
  preserved — not that unobserved behaviour is identical.
- Mutation testing, a second-model claim reviewer, dashboards, replay mode, multi-repo support and
  Vortex integration were deliberately **cut**; the receipt does not claim them.
- SonarQube analysis covers `app/src` (the code the crew may edit), not the crew itself.

The guard is `guard/diff_guard.py` (~200 lines, Python standard library only); its 10-case smoke
test is `guard/smoke_test.sh`.

---

## 5. Tirion and SonarQube at the centre

**Tirion does all code writing the crew ships.** Every generated test and every fix in the real run
came from a headless `tirion` invocation with a prompt file and a unique session id. The crew agent
(`omega.agent.json`) does not write code itself; its `fix` tool is a thin deterministic wrapper
around Tirion's `result-json`. This is why the project uses Tirion as its main coding tool, not a
side integration. (The post-shift follow-up commit `b991d94`, which replaced the still-backtracking
regex after Sonar re-flagged it, was written with the OpenCode coding assistant — it is outside the
unattended crew run and is disclosed here and in §14.)

**SonarQube drives both ends of the loop.**

1. **Input:** `src/lib/sonar.ts` polls SonarQube Cloud `/api/issues/search` for this project's open
   issues; each becomes a queue item with rule, file and line.
2. **Output / gate:** `.github/workflows/sonar.yml` runs the scanner on every push and PR with
   `sonar.qualitygate.wait=true` (using `SonarSource/sonarqube-scan-action@v6`, full history,
   lcov coverage) and then runs `npm run check` and `npm run verify`. The morning report records
   the `main` gate conditions (`new_reliability_rating`, `new_security_rating`,
   `new_maintainability_rating`, `new_duplicated_lines_density`, `new_security_hotspots_reviewed`).
3. **Backlog view:** the project is public:
   [Nithin-Bhargav-07_Attest on SonarQube Cloud](https://sonarcloud.io/project/overview?id=Nithin-Bhargav-07_Attest).
   The real 2026-12-21 crew PR #6 addressed its one open issue; after the post-shift follow-up
   `b991d94` the project reports **0** open issues and the default gate is `OK` on `main`.

**"Real code, not a nearly empty repo":** `app/src` is 494 lines of non-trivial TypeScript
(money with minor-unit currencies, date/ISO handling, discount rules, invoice calculation and
rendering), covered by 21 app unit tests, 3 rate-limit retry tests and 1 Sonar finding-status test
(25 unit tests), plus 2 frozen regression tests — 27 tests total. At the first real SonarQube scan `app/src` had 486 lines
and showed 94.3% coverage, 0% duplicated lines, 395 ncloc and the real `typescript:S8786` finding;
PR #6's new code coverage is 100%. The sample domain was built during the hackathon (allowed by
the prompt: it doesn't need to be production code) and **no defect was seeded** — the finding came
from SonarQube's own analysis.

---

## 6. Omega: roles, durable runs, and no repeated work

- **Clear roles that hand work to each other:** test author (Tirion session A) → guard freezer →
  fixer (Tirion session B) → deterministic verifier → admission gate. The Omega agent orchestrates
  the hand-off through five tools (`reproduce_and_freeze`, `fix`, `verify`, `admit`, `escalate`).
- **Saved progress:** each issue is submitted to Omega's `DurableRunController` backed by
  `FileDurableRunStore` (AES-256-GCM at rest; key at `~/.omega/store.key` or `OMEGA_STORE_KEY`).
  Tool turns are checkpointed in `.omega/runs-<night>.json`; artifacts persist under
  `.attest/work/<key>/` and receipts under `.attest/receipts/`.
- **Durable recovery:** the supervisor runs `DurableRunWorker({ recoverStaleAfterMs: 30_000,
  pollIntervalMs: 1000 })`. A `SIGKILL`ed supervisor leaves the run `running`; on restart the worker
  waits out the stale window, requeues it and resumes **after the last completed tool step** — a
  checkpointed `reproduce`/`freeze` result is reused, not recomputed. If the kill lands inside an
  in-flight tool step, Omega refuses to re-execute an externally-effectful step and fails that run
  as indeterminate; the supervisor then retries as attempt 2 (cap 2) using the saved artifacts:
  cached `reproduce`, byte-for-byte `freeze_restore` of the frozen test, fresh session id, and at
  most idempotent one PR (`findPull` / saved `pr.json`).
- **Real rehearsal evidence (Dec 20–21, real Gemini, PRs #1–#5 since closed):**
  - `killtest4` and `killtest7`: SIGKILL inside the fix tool's Tirion call → orphan handling →
    stale wait → Omega failed the run as indeterminate → attempt 2 with cached reproduce +
    `freeze_restore` → fix → verify → admit → one PR.
  - `killtest8` (base `e19bdea`): SIGKILL at +21 s → `orphan_stop` at +26 s → `recover_wait` ×7 →
    indeterminate run failed → attempt 2 → `tirion_unwind` of a commit Tirion made itself →
    one-commit branch → PR #5 → `check` 7/7 and `verify` pass; local `main` stayed on the pinned
    base. PR #5's branch and PR were cleaned up after the rehearsal. The original
    [event log](docs/evidence/recovery-real-model.jsonl) and [kill timestamp](docs/evidence/recovery-kill-time.txt)
    are saved separately from the eight-hour shift evidence.
- **What the rehearsals exposed and fixed:** free-tier Gemini 15 requests/minute 429s (added bounded
  wait/retry, `model_retry` / `tirion_retry`), a hung orphan child (5 s grace then
  `orphan_stop`), and Tirion committing on its own (`tirion_unwind` + pinned `baseSha`).
- **A readable log:** every event is one JSONL line in `runs/<night>.log` with an ISO timestamp,
  `step`, issue/run ids and outcomes; `runs/<night>.report.md` is generated from state, receipts
  and the live Sonar gate. Real run: `runs/2026-12-21.log`, `runs/2026-12-21.report.md`.

Caveat: the final 8-hour shift itself was **not** killed mid-issue. The real-model rehearsals
included both failures that exposed defects and successful recoveries; the linked `killtest8` log
shows one successful recovery. The credential-free harness exercises a different interruption point.

---

## 7. How the two tools work together (the 20-point part)

| Layer | Tool | Concrete artifact in this repo |
|---|---|---|
| What work exists | **SonarQube Cloud** | `/api/issues/search` → issue `AaKSTWoZgDY9FuzkdFj5` (`typescript:S8786`, `app/src/invoice.ts:152`) |
| What may merge | **SonarQube Cloud** | default **"Sonar way"** gate, untouched; CI `sonar.qualitygate.wait=true` blocks red builds |
| Who writes code | **Tirion 0.3.0** | headless `tirion --prompt @file --format result-json --session-id … --access workspace --prompt-permission-mode fail-on-ask` for every test and fix the crew produces (PR #6) |
| Who orchestrates + persists | **Omega 1.3.0** | `OmegaRuntime`, `DurableRunController`, `DurableRunWorker`, `FileDurableRunStore`; agent spec `omega.agent.json`; five tools in `src/tools.ts` |
| Who proves it | deterministic code | `guard/diff_guard.py`, `src/tools.ts`, `src/lib/steps.ts`; receipts in `.attest/receipts/` |

**Better/Best loop in one sentence:** SonarQube finds the issue and holds the merge gate,
Tirion is the only writer of the crew's test and fix, Omega owns the durable orchestration and
recovery, and the receipt binds the two together so neither the model nor a reviewer has to be
trusted on faith. (Post-shift follow-up `b991d94` is disclosed in §5.)

---

## 8. Would a real team leave this running?

- **The chore is real:** SonarQube findings accumulate continuously; triage, test writing, fixing
  and proving them is exactly the kind of bounded maintenance work teams hand to an agent.
- **Review has evidence:** a reviewer can check the receipt in seconds (`npm run check`), re-run
  tests with `npm run verify`, and review the diff and Sonar finding before deciding whether to merge.
  The guard detects disallowed changes; the crew opens PRs instead of merging them.
- **Failure is visible and safe:** attempt cap 2; items that cannot pass show up under **Refused**
  in the report; daily-quota model limits are not retried (the item is refused honestly); the
  `--prompt-permission-mode fail-on-ask` prevents a stalled night; `.env`, `.omega/` and `.attest/`
  non-receipt state are gitignored and no secrets are committed.
- **Known limits we own:** the app is a hackathon sample domain; the real backlog held one issue;
  the refactor lane is a characterization proof, not a full behavioural spec; a human still merges
  the PR; the crew's PR #6 passed its receipt and the Sonar PR gate, but Sonar kept
  `typescript:S8786` open after merge until the post-shift follow-up `b991d94`.

---

## 9. Pull-the-plug test (run it yourself in ~1 minute, no credentials)

The crew is one plain Node process (`node --import tsx src/crew.ts`). The credential-free harness
in `tools/plumbing.ts` exercises the whole stack in a throwaway copy at `/tmp/attest-plumb`
(scripted model server, fake `tirion`, local bare origin, mock GitHub API):

```bash
npx tsx tools/plumbing.ts clean   # reproduce → fix → verify → admit → PR → check 7/7 → verify
npx tsx tools/plumbing.ts kill    # SIGKILL before fix tool, restart, resume, one mock PR
npx tsx tools/plumbing.ts cheat   # fixer edits the frozen test → verify fails → admit refuses
```

The kill harness uses mock model, Tirion and GitHub services; it checks recovery and creates one
local mock PR. On a real repo, killing the supervisor mid-issue and restarting
`ATTEST_SHIFT_HOURS=8 npm run night` leaves the durable run store on disk; the
restart resumes the same Omega run after its last completed tool step. If killed inside an
in-flight tool step, the restarted supervisor logs `orphan_stop` / `recover_wait` / `recover`,
Omega fails that run as indeterminate, and attempt 2 uses the cached `reproduce`, restores the
frozen test byte-for-byte (`freeze_restore`) and opens at most one PR. Evidence from the real-model
rehearsals is linked in §6; the harness does not require those logs.

---

## 10. Run it yourself

Requirements: Node ≥ 22.18 (this machine used Node 22.24.0 at `/opt/homebrew/opt/node@22/bin`),
Python 3.10+, git, `tirion` 0.3.0, `omega` 1.3.0.

```bash
npm install
cp .env.example .env             # GEMINI_API_KEY, SONAR_TOKEN, SONAR_ORGANIZATION,
                                 # SONAR_PROJECT_KEY, GITHUB_TOKEN, GITHUB_REPO
tirion auth set google           # Tirion's own credential store, separate from .env

# Tirion roles need a tool-capable model. This build used Gemini 3.5 Flash-Lite:
#   [model_profiles.attest-gemini]
#   provider_profile = "google"
#   base_model = "gemini-3.5-flash-lite"
#   [roles]
#   build = "attest-gemini"
#   plan = "attest-gemini"
#   utility = "attest-gemini"
# (in ~/.tirion/config/user-settings.toml; gemini-2.5-* returned 404 for new users on this key)
npm run doctor                   # Node, tools, credentials, all 7 rule keys via /api/rules/show, Sonar API, gate
npm test                         # 27/27 tests (25 unit + 2 frozen regression)
npm run test:coverage            # + coverage/lcov.info for Sonar
npm run check                    # audit all merged receipts (seconds)
npm run verify -- <issue-key>    # re-run a receipt's frozen test + full suite (minutes)
ATTEST_SHIFT_HOURS=8 npm run night   # caffeinate + supervisor; log at runs/<IST-date>.log
```

Useful knobs: `ATTEST_SHIFT_HOURS` (8), `ATTEST_NIGHT` (IST date), `ATTEST_POLL_MS` (120000),
`ATTEST_COLLECT_MS` (600000), `MODEL_NAME` (`gemini-3.5-flash-lite`), `MODEL_BASE_URL`.
`npm run night` writes its event log to `runs/<night>.log` (gitignored during the run and
force-added with the morning report after the shift).

**Free-tier rate limits:** Gemini 3.5 Flash-Lite allows 15 requests/minute per model, shared by
the crew and Tirion children. Per-minute 429s are waited out with bounded backoff (2/5/15/30/60 s,
capped at 65 s, up to 5 retries) in both the crew provider fetch (`model_retry`) and the Tirion
wrapper (`tirion_retry`); a daily quota is not retried. The detection/wait helpers live in
`src/lib/retry.ts` with unit tests. In the real shift log there are zero `model_retry` and zero
`tirion_retry` events (the free-tier limit was not hit during this shift).

The SonarQube Cloud token is an Actions secret (`SONAR_TOKEN`); the crew pushes branches with git
through a credential helper that echoes `$GITHUB_TOKEN` from the process environment at push time
(nothing secret in `.git/config`). `.env` is gitignored; `.env.example` lists every variable.

---

## 11. Demo (2:58)

**Demo video (2:58)** — hosted separately; link to be added before submission. The MP4 is not
committed to this repository.

What it shows, in order: the real SonarQube backlog and untouched gate; the real
`2026-12-21` shift log (`shift_start` → `collect` → `dispatch` → `reproduce` → `baseline` →
`freeze` → `fix` → `verify` → `admit` → PR #6 → `shift_end`); the real exported **Tirion session**
`sess_b6917edd93bb7d84` from that shift (task prompt, answer, files ledger, 5/5 work log) replayed
from Tirion's own HTML export in headless Chromium; the receipt commands `npm run check` → 7/7 and
`npm run verify` → `VERIFIED`; the PR #6 merge and the honest post-shift follow-up `b991d94` that
closed the remaining Sonar finding; the pull-the-plug rehearsal with real Gemini (`killtest8`,
PR #5 closed, labeled as a rehearsal); a live run of `node --import tsx tools/plumbing.ts kill`
with mock model/GitHub on a temporary copy (clearly labeled), showing the SIGKILL, restart, stale
wait, resumed durable run, one mock PR, `check` 7/7 and `verify`; and reproduce instructions plus
what's in the repo (real-run summary, artifacts and links).

There is no GUI screen recorder on this machine: the video is rendered from real captured terminal
output, log lines, receipts and the real exported Tirion session HTML, with a voice-over, and every
scene names its source. Nothing is staged or re-enacted.

---

## 12. Repository map

| Path | Role |
|---|---|
| `app/src/{money,dates,discounts,invoice}.ts` | 494-line sample invoicing domain — the code SonarQube scans and the crew edits |
| `tests/unit/*.test.ts` | 21 app unit tests + 3 rate-limit retry tests + 1 Sonar finding-status test = 25 unit tests |
| `tests/regression/AaKSTWoZgDY9FuzkdFj5.test.ts` | Frozen characterization test written by Tirion in the real run (2 tests; 27 tests total) |
| `.attest/receipts/AaKSTWoZgDY9FuzkdFj5.json` | Receipt that travelled with PR #6 / merged to `main` |
| `src/crew.ts` | Supervisor: shift clock, Sonar queue, Omega durable runs, recovery, report |
| `src/tools.ts` | Five Omega tools (`reproduce_and_freeze`, `fix`, `verify`, `admit`, `escalate`) |
| `src/lib/steps.ts` | Deterministic steps, artifacts, receipt, admit, report |
| `src/lib/tirion.ts` | Headless Tirion wrapper: unique session ids, `fail-on-ask`, commit unwind, rate-limit retry |
| `src/lib/retry.ts` | Per-minute 429 detection, daily-quota guard, bounded backoff |
| `src/lib/sonar.ts`, `src/lib/queue.ts`, `src/lib/github.ts` | SonarQube Cloud reads, queue/lanes, GitHub REST + git helpers |
| `src/cli.ts` | `attest doctor`, `attest check`, `attest verify` |
| `guard/diff_guard.py` · `guard/smoke_test.sh` | Frozen-test hashes, literal extraction, allowlist/leak guard; 10-case smoke test |
| `omega.agent.json` · `rules.json` | Omega agent spec (`attest-crew`) · crash-class rule allowlist |
| `tools/plumbing.ts` | Credential-free clean / kill / cheat harness |
| `.github/workflows/sonar.yml` · `sonar-project.properties` | CI: typecheck, tests + lcov, SonarQube scan with `qualitygate.wait=true`, `check`, `verify` |
| `runs/2026-12-21.log` · `runs/2026-12-21.report.md` · `.json` | Real shift log (299 lines) and morning report |
| `docs/evidence/` | Real-model rehearsal evidence (`killtest8` event log + kill timestamp) |
| `docs/` | `idea.md`, `architecture.md`, `TOOLS.md` (verified facts), `plan.md` (execution log) |

---

## 13. Hackathon rules → where each is satisfied

| Rule | Where / evidence |
|---|---|
| **01 · Solo / ≤4** | Solo build, team "Monolith" |
| **02 · During hackathon** | Repo initialised Dec 20, 2026; code, agents and SonarQube Cloud project all created inside the Dec 17–23 window |
| **03 · Tirion + Omega** | Every code-writing step of the crew comes from headless Tirion (`src/lib/tirion.ts`), including PR #6; the post-shift follow-up `b991d94` is disclosed in §5; each issue is an Omega durable run (`DurableRunController` / `DurableRunWorker` / `FileDurableRunStore`, `@future-agi/omega-core` 1.3.0) |
| **04 · Public, license, README, no secrets** | Public repo, MIT `LICENSE`, this README, `.env.example`, `.gitignore` covers `.env`, `.omega/`, `.attest/*` except receipts; no secrets committed |
| **05 · Gate passes on `main`** | Default SonarQube Cloud "Sonar way" gate untouched; CI scans `main` and PRs with `sonar.qualitygate.wait=true`; `main` gate `OK`, **0** open issues, CI green on `b991d94` (run `50820051177`) and every docs commit since (e.g. `fb6cc17`, run `50831235978`); gate status in report |
| **06 · ≥6 hours unattended in a row** | Real shift: `11:21:50` → `19:21:51` IST = **8.00 h**, no human input, machine-written append-only `runs/2026-12-21.log` (**299** lines; 240 `watch` + 48 `collect`), report generated by the crew |
| **07 · Demo ≤3 min** | 2:58 demo (hosted separately; link to be added before submission — MP4 not committed) — shows Tirion, the real run, the pull-the-plug recovery and receipt verification |
| **08 · No employer code/data/secrets** | Everything written for this project; self-contained sample invoicing domain; no employer code/secrets |
| **09 · Nothing faked** | Real SonarQube finding on real app code (`typescript:S8786` at `app/src/invoice.ts:152`), real PR #6, machine-written log/receipt/report, post-shift follow-up `b991d94` disclosed; one-item sample backlog stated honestly |

### Scoring criteria → evidence

| Criterion (points) | Where to look |
|---|---|
| **Tirion + SonarQube (25)** | Every code-writing step of the crew is headless Tirion (PR #6; post-shift follow-up `b991d94` disclosed); Sonar finds the issue, enforces the unchanged gate in CI and drives the morning report; real app (494 lines, 27 tests, 94.3% first-scan coverage, 100% new-code coverage on PR #6) |
| **Omega (25)** | Clear role hand-offs through five tools; durable run store with AES-256-GCM; checkpoint resume and attempt-2 artifact reuse; real `kill -9` rehearsals (`killtest4`–`killtest8`); readable JSONL log + 8 h real shift |
| **Tools together (20)** | SonarQube finds + gates; Tirion writes; Omega orchestrates + persists; receipt binds them; `admit` refuses anything the guard/verifier cannot prove; default gate untouched and green; follow-up closed the rule Sonar re-flagged |
| **Would a real team leave it running? (20)** | Receipts checked in two commands; hard guard/allowlist/leak constraints; attempt cap 2; refusal path rehearsed (`plumbing.ts cheat`); honest limits in §4/§8 (including the Sonar re-flag and follow-up); secrets kept out of git |
| **Demo (10)** | 2:58 video (hosted separately; link to be added) — ≤3:00, real shift log, real exported Tirion session, receipt checks, honest follow-up, pull-the-plug rehearsals with sources labeled |

---

## 14. AI tools used

- **Tirion 0.3.0** — headless code writer for every test and fix the crew produces; the main coding
  tool of the running system.
- **Omega 1.3.0 (`@future-agi/omega-core`)** — agent runtime: durable runs, checkpoints, tool
  registry, recovery.
- **Google Gemini (`gemini-3.5-flash-lite`)** — the model both Tirion and the Omega crew call
  through the OpenAI-compatible endpoint (free tier; 15 requests/min limits handled).
- **OpenCode coding assistant** — used during the hackathon to scaffold the repo, crew, guard,
  docs and tests, and for the post-shift follow-up fix `b991d94`; it is not part of the running
  system.
- **Codex** — added the Sonar finding-status check, report changes, tests and documentation after
  the recorded shift; it is not part of the running system.

## 15. License

MIT — see [`LICENSE`](LICENSE).
