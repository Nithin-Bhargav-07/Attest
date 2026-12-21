# Architecture — why the oracle cannot be self-generated

Three roles are kept apart, and each one is enforced by code rather than by prompting:

1. **Test author (Tirion, session A)** writes one test from the issue text.
2. **Fixer (Tirion, session B)** sees the failing test's *output* (bug lane) or the issue text
   (refactor lane) — never the test's assertions. It may only change `app/`.
3. **Verifier** is deterministic code (`src/lib/steps.ts`, `src/tools.ts`, `guard/diff_guard.py`).
   Receipts are written by the verifier, never by a model.

```
SonarQube Cloud ──(/api/issues/search)──▶ queue (lane = rule ∈ rules.json ? bug : refactor)
                                              │
                          one Omega durable run per issue  (attest-crew, omega.agent.json)
                                              │
  ┌───────────────────────────────────────────┼───────────────────────────────────────────┐
  │ reproduce_and_freeze   fix              verify                admit / escalate         │
  │  Tirion → test         Tirion → app/    deterministic        receipt-gated git+PR      │
  │  baseline run          fresh session    test+suite+guard     idempotent by issue key   │
  │  guard freeze          diff captured    receipt written      escalate marks refused    │
  └───────────────────────────────────────────┴───────────────────────────────────────────┘
                                              │
                        .attest/state/<night>.json · .attest/work/<key>/* · runs/<night>.log
```

## Enforcement in the guard (`guard/diff_guard.py`)

- `freeze --manifest M --paths tests/regression/<key>.test.ts` records the SHA-256 of each frozen
  test and extracts string literals from it (relative imports and framework names are filtered).
- `check --manifest M --base main --allow app --receipt R`:
  1. re-hashes every frozen file — a changed or missing test is a violation;
  2. scans `git status`/diff against `base` for changed paths, including untracked files; frozen
     files that still match their hash are not "changes"; anything else must match an `--allow`
     prefix or is a violation (tests, `.github/`, `package.json`, `guard/`, `src/`, `runs/` …);
     `.attest/` and `.nightshift/` are ignored;
  3. searches the new source under the allowed roots for literals extracted from the frozen test;
  4. writes the verdict JSON used by the verifier (`ok`, `violations` with `literal` only for
     leaks).

The frozen paths are excluded from step 2 only after step 1 has verified their hashes. That is what
lets a newly written regression test be "untracked" at verify time without being mistaken for an
edit.

## Verification and the receipt

`verify` runs in-process (no model): frozen test via `npx tsx --test <file>`, full suite via
`npm run test`, guard check via `python3 guard/diff_guard.py check ... --allow app`. The receipt
(`.attest/receipts/<safeKey>.json`) stores the issue identity and lane, the claim, test path and
hash, baseline outcome, after outcomes, leak count, patch summary and the four guard checks plus
the baseline check (`check` expands these into seven audited claims).

`admit()` repeats the receipt checks in code:

```ts
if (failedChecks.length > 0) throw new Error("refusing to admit: receipt checks failed ...");
if (!receipt.after.testPassed || !receipt.after.suitePassed) throw ...;
```

Then it writes the receipt, commits `app/`, `tests/regression/`, `.attest/receipts/` on
`attest/<safeKey>` (reusing an existing commit on that branch after an interrupted admit), pushes
with `--force-with-lease`, and opens one PR (idempotent via `findPull` before `POST`). The PR body
names the receipt and the two reviewer commands.

`npm run check` needs no credentials or network: it re-hashes frozen tests and re-evaluates the
seven claims from each receipt. `npm run verify` re-runs the frozen test and the suite for each
receipt (or one key).

## Crew runtime

- **Supervisor** `src/crew.ts`: plain single-process Node (`node --import tsx src/crew.ts`).
  Holds `startedAt` in `.attest/state/<night>.json`, loads `.env`, builds one `OmegaRuntime`
  (provider registry + tool registry, `maxTurns: 30`) and a `FileDurableRunStore` at
  `.omega/runs-<night>.json`. Omega encrypts file stores with AES-256-GCM; key lives at
  `~/.omega/store.key` unless `OMEGA_STORE_KEY` is set.
- **Per issue:** reserve attempt (max 2) → write `.attest/work/<key>/input.json` → reset tree to
  `main` → `controller.submit(spec, {input, sessionId})` → `DurableRunWorker.run()` until the queue
  is empty. The agent spec is `omega.agent.json`; tools are the five in `src/tools.ts`.
- **Tools** receive `issueKey`, read the prepared item from disk, call the deterministic steps and
  return JSON. Every branch writes a fully-defined object (Omega requires JSON tool results).
  When the model calls `verify` before any fix exists the tool refuses to judge and points it back
  to `fix`; it reads live queue state from the state file, not the dispatch snapshot.
- **Tirion** is invoked as a subprocess with a prompt file on disk (`--prompt @path`), a unique
  session id (prefix + random nonce; Tirion refuses to reuse an id), `--format result-json`,
  `--access workspace`, `--prompt-permission-mode fail-on-ask`. A step is `ok` only when the
  process exit code is 0, the parsed `exit_code` is 0 and `exit_classification` is `success`.
  Timeouts: 900s reproduce, 1200s fix.
- **Crash recovery:** `DurableRunWorker({recoverStaleAfterMs: 30000, pollIntervalMs: 1000})`.
  A `SIGKILL`ed supervisor leaves its run `running` in the store. On restart the supervisor:
  1. waits briefly for any orphaned `tirion` child (matched by its prompt path) to finish, then
     terminates it (`orphan_stop`, SIGTERM then SIGKILL) so it cannot hold recovery hostage or
     race the resumed run;
  2. lets the worker wait for the run to go stale, requeue it and resume it after the last saved
     tool turn — no repeat of reproduce/freeze/fix already completed;
  3. logs `recover_wait` while the run is still inside the stale window, `recover` when it
     dispatches;
  4. if the dead run had an in-flight tool step (external effect indeterminate — e.g. killed while
     a `tirion` child was editing), Omega fails that run instead of re-executing the step. The
     supervisor logs `run_end ... failed`, counts the attempt, and retries the item as attempt 2
     while attempts remain; cached `reproduce.json` is served without a new model call and
     `freeze()` restores the saved frozen test byte-for-byte (`freeze_restore`);
  5. after each run, returns the working tree to the night's pinned `baseSha` on `main` (recorded
     at shift start) and clears `app/`, `src/` (none expected), `tests/regression/` working files,
     so the next issue branches from a clean base and `main` never moves.
  If a run ends without reaching admit in any in-flight status (`claimed`, `frozen`, `fixed`), the
  attempt is noted; after 2 attempts the item is refused and reported. Already-`verified` items
  whose admit was interrupted are admitted deterministically at the top of the loop
  (`admitVerified`): it restores the frozen test from the artifact, re-applies the last saved
  `fix-*.diff`, re-checks the receipt in `admit()`, and uses idempotent PR lookup (`pr.json` /
  `findPull`) so a crash never opens a second PR.
- **Retries:** the frozen test is cached under `.attest/work/<key>/` (copy of the bytes + manifest).
  On attempt 2 the tree is clean, so `freeze()` restores the copy only if its hash still equals
  the cached freeze hash; the fix prompt includes the previous verifier detail.
- **Tirion commits:** before each Tirion call the wrapper records `HEAD`; afterwards it moves
  `HEAD` back to that base with `git reset --mixed`, keeping any Tirion-made commit's changes as
  working-tree edits (`tirion_unwind`). Even when `HEAD` did not move it runs the mixed reset so
  staged-only edits are visible to `git diff` and the guard.
- **Rate limits:** the Gemini free tier allows 15 requests/minute per model. Per-minute 429s are
  waited out with bounded backoff (2/5/15/30/60 s, capped at 65 s, up to 5 retries) in both the
  crew provider's custom `fetch` (`model_retry`) and the Tirion wrapper around a failed step
  (`tirion_retry`, which resets the call's paths and uses a fresh session id). Daily-quota failures
  are not retried. Detection and waits live in `src/lib/retry.ts` and are unit-tested.
- **Shift clock:** the loop checks elapsed hours only between issues. When the queue is idle it
  re-collects from Sonar at most every 10 minutes, sleeps 120s between checks (shorter near the
  end), and exits at `ATTEST_SHIFT_HOURS`. `writeReport()` regenerates
  `runs/<night>.report.md`/`.json` from state, receipts and Sonar gate status.

## Threat model notes

- **Prompt injection via issue text:** issue titles/messages are untrusted; they are wrapped in
  `<issue>` tags and the tool prompts say so. The real containment is structural: the verifier and
  guard never consult the model, and `admit()` never trusts the model's claim that checks passed.
- **Model misbehaviour:** out-of-order tool calls are answered with a corrective result; repeated
  `fix` calls use the supervisor's attempt number; a run that never terminates is bounded by
  `maxTurns` and then by the per-issue attempt cap.
- **Secrets:** `.env` and `.omega/` are gitignored. The GitHub token is only sent to the GitHub
  API and to git via a local credential helper that echoes `$GITHUB_TOKEN` from the process
  environment at push time; nothing secret is stored in `.git/config`. Tirion keeps its own
  credential store. Receipts, logs and reports contain no secrets.
- **Filesystem race after kill:** handled by a 5-second grace, then `orphan_stop` (SIGTERM, then
  SIGKILL) on any surviving `tirion` child before recovery; the started tool step is already
  indeterminate, so attempt 2 runs from persisted artifacts. If a child somehow survives the kill
  polls the supervisor logs `orphan_timeout` and proceeds.

## What was cut and why it is not claimed

Mutation testing (Stryker), a second-model claim reviewer, Vortex integration, a demo replay mode
and a dashboard are not implemented. The receipts and docs say only what the code does.
