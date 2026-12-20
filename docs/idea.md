# Attest — proof-carrying patches for agents that work while you sleep

> The chore is the vehicle. The product is the proof.

## 1. The problem

An agent opens a PR at 3am. The description says:

> Fixed the null dereference. Added a regression test. All tests pass.

Every word of that is unverifiable without redoing the work, because **the same agent wrote the fix
and the test that judges the fix**. "Tests pass" is the agent grading its own homework. The
reviewer either re-reviews the whole change (the same work as writing it) or rubber-stamps it.

## 2. The idea

**Every change ships with a receipt that is independently checkable, and the receipt is the only
way a change is allowed to reach a pull request.**

```
issue (SonarQube)
  → test written by Tirion BEFORE any fix exists
  → baseline: bug lane must FAIL on the current code; refactor lane must PASS
  → freeze: hash the test, extract its literals
  → fix: Tirion in a fresh session sees the failing test's OUTPUT, never its assertions
  → verify: frozen test green, full suite green, hash unchanged, diff inside app/, no frozen literal in source
  → admit: receipt checks re-asserted in code, commit on attest/<key>, push, open PR with the receipt
```

A reviewer reads the receipt, not the patch, and opens the diff only when a claim fails or they
want to.

## 3. What the reviewer runs

Two commands, both from the repo root, no credentials needed:

```bash
npm run check                  # seconds: no re-runs, re-hash frozen tests, audit every receipt
npm run verify -- <issue-key>  # minutes: re-run that receipt's frozen test and the full suite
```

`npm run check` prints one line per receipt:

```
PASS  bug      javascript:S2259   7/7  <claim>
```

The seven checks: frozen test exists and its SHA-256 matches the receipt; the baseline was the
right outcome for the lane; the frozen test passed after the change; the full suite passed after
the change; the frozen test hash was unchanged across the fix; no frozen literal leaked into
source; the diff stayed inside `app/`.

## 4. Why it cannot be gamed by the fixer

| Way an overnight agent can cheat | What stops it in Attest |
|---|---|
| Write a test that cannot fail | Bug lane requires the frozen test to **fail** on the unmodified code before the fixer starts |
| Weaken or edit the test after it was approved | Test hash is frozen before the fixer runs; `verify` and `check` re-hash it |
| Let the fixer rewrite the exam | The fixer runs in a fresh Tirion session and sees only test *output*, never the test file's assertions; the diff guard blocks changes under `tests/` |
| Touch CI, the guard, config, lockfiles | Diff guard blocks any changed path outside `app/` (the frozen test itself is accepted only while its hash matches) |
| Hardcode the value the test expects | The guard extracts literals from the frozen test and rejects any literal appearing in the new source under `app/` |
| Skip verification and call `admit` anyway | `admit()` re-reads the receipt in code and refuses if any check is false; it does not trust the model's tool call |
| Open two PRs for one issue after a crash | PR link is persisted per issue key and branches are deterministic (`attest/<key>`); admit is idempotent |
| Run the shift short and exit at hour two | Shift clock persisted across restarts; the crew only stops at `ATTEST_SHIFT_HOURS` or when the clock says so |

The guard is `guard/diff_guard.py` (~200 lines, stdlib only); its 10-case smoke test is
`guard/smoke_test.sh`.

## 5. The two lanes

- **Bug lane** — the Sonar rule is in `rules.json` (crash-class: null dereference, lost `this`,
  unawaited promise, swallowed rejection, `==` coercion, float equality, `NaN` comparison, …).
  Claim: "the defect is fixed"; evidence: red → green on a test written before the fix.
- **Refactor lane** — every other Sonar finding (code smells and maintainability issues). Claim:
  "behaviour is preserved and the issue is addressed"; evidence: a characterization test passes
  before and after, the suite stays green, the diff stays inside `app/`. The receipt says
  `refactor`; the PR title says `refactor(...)`. Nobody pretends this was a bug fix.

A wrong rule key would silently downgrade a bug to the refactor lane — so `npm run doctor` checks
every allowlisted key against `/api/rules/show` before a night starts.

## 6. What it does NOT prove

- The test is not an exhaustive oracle; it pins one behaviour (the claim), reviewed by a human.
- The refactor lane cannot prove unobserved behaviour did not change — only what the suite and
  characterization test observe.
- There is no mutation-testing step and no second-model claim reviewer in this version. Both were
  designed and cut for time; receipts do not claim them.
- SonarQube analysis covers `app/src` (the code the crew may edit), not the crew itself.

## 7. Why a team would leave it running

SonarQube finds debt continuously; someone has to triage and fix it. Attest turns the flood into
PRs a reviewer can dispose of in seconds, refuses the ones it cannot prove, and leaves a
machine-written report of what it did, what it refused and why. The receipt is the product; the
overnight Sonar chores are the first use case.

Cut list (deliberately not built): mutation testing on changed lines, second-model claim review,
Tirion/Vortex integration (Vortex is a paid tier), replay/demo mode, dashboards, Slack, multi-repo,
dependency updates.
