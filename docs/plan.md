# Attest — execution plan (compressed schedule)

Product design lives in `idea.md`. Tool facts live in `TOOLS.md`. Architecture lives in
`architecture.md`. This file is only *when* and *what order*.

**Event:** WeMakeDevs × Sonar × Future AGI · Dec 17 00:01 → Dec 23 23:59 IST · solo (team "Monolith")
**Project:** Attest — proof-carrying patches. The crew fixes SonarQube debt in the repo it ships in.

> **Schedule change (Dec 20):** most of the original 7-day build window was not usable. Build is
> compressed into Dec 20–22. Everything described in `idea.md` §limits that is not in `README.md`
> (mutation testing, claim-check, replay mode, dashboards) is cut. One 8-hour night (Dec 20→21) is
> the guaranteed ≥6h run; Dec 21→22 is the backup.

## 1. Pass/fail rules (as published)

- **01** Solo or team of ≤4.
- **02** Code, agents and the SonarQube project must be created during the hackathon window.
- **03** Built with Tirion; agents run on Omega.
- **04** Public repo, open-source license, README, no secrets committed.
- **05** `main` passes the event's SonarQube quality gate; the default gate is untouched.
- **06** Agents run unattended for ≥6 hours in a row, with a log. Answering them counts as touching them.
- **07** Demo ≤3 min, showing Tirion, the agents running, and the pull-the-plug test.
- **08** No employer code, data or secrets.
- **09** Faked logs, staged demos or recycled projects mean disqualification.

## 2. Definition of done

- `main` pushes and passes the default SonarQube Cloud gate, untouched; CI is green.
- `runs/<night>.log` is append-only, machine-written, spans **≥6 continuous hours**, with no human
  reply to the crew during the shift.
- `kill -9` on the supervisor mid-issue, restart, and the shift recovers without a human: an
  inter-step kill resumes the same Omega run after its last completed tool step; an in-tool kill
  fails that run as indeterminate and attempt 2 reuses the cached reproduce result and restores
  the frozen test byte-for-byte (`freeze_restore`). One PR, at most two model attempts (rehearsed
  against real Gemini on Dec 20; repeated on the real night if a kill happens).
- A real night produces at least one admitted PR with a receipt that passes `npm run check` (7/7)
  and `npm run verify`, and at least one refused item in the report.
- Demo ≤3:00 recorded with real footage: crew running, `kill -9` + resume, morning report and the
  receipt commands.
- Submitted before Dec 23 23:59 IST with repo URL, Sonar link, log, report, demo link.

## 3. Schedule (IST)

| When | What | Gate |
|---|---|---|
| **Dec 20, 11:00–13:30** | Repo, guard, crew, tools, sample app + unit tests, plumbing harness (clean/kill/cheat modes), CI workflow, coverage, docs | `tsc` clean · 20/20 unit tests · guard 10/10 · plumbing 3 modes pass |
| **Dec 20, 13:30–14:30** | Credentials: Gemini key, public GitHub repo + PAT, SonarQube Cloud org/project + token, disable automatic analysis, fill `sonar-project.properties` and `.env.example` | `npm run doctor` all ok |
| **Dec 20, 14:30–16:00** | First push to `main` (single root commit with guard + crew + app + CI), fix any CI/Sonar failures, confirm gate green with real coverage, inspect the real Sonar backlog (`curl` or the first collect log) | CI green on `main`; gate green |
| **Dec 20, 16:00–18:00** | One real issue end-to-end (Tirion with Gemini): confirm prompt contract, `result-json` parsing, fix quality, receipt 7/7. Record Tirion working. Rehearse real `kill -9` on the supervisor and restart | One real PR + receipt verified |
| **Dec 20, ~20:30** | Start the 8-hour shift: `ATTEST_SHIFT_HOURS=8 npm run night` (caffeinate, machine awake, desktop agents closed). Do not touch the repo until morning | `runs/<night>.log` growing |
| **Dec 21, ~06:30** | Morning report `runs/<night>.report.md`. Commit log + report + receipts (force-add `runs/`), confirm `main` gate still green. Fix what the log shows was broken | log spans ≥6h; report written |
| **Dec 21, day** | Fix top bugs from the log. Record the 3-minute demo while fresh. Optional Dec 21→22 second night using the same crew (only if the first night's log is clean enough that a second adds value) | demo ≤3:00 recorded |
| **Dec 22** | Submission text, README fact-check against the actual night numbers, merge/wait on Sonar state, submit | Submitted |
| **Dec 23** | Buffer only; no new features | — |

The backup night exists only because a single night can expose a prompt/format bug that leaves the
report thin. If the Dec 20 night works, do not gamble on new code on Dec 21: record, document, submit.

## 4. Night protocol

1. Before starting: `npm run doctor`, `npm test`, `git status` clean, `git log origin/main..HEAD` empty.
2. Start in a terminal that survives your absence (`ATTEST_SHIFT_HOURS=8 npm run night`). `caffeinate`
   is invoked by `scripts/night.sh`; close desktop agent apps (Tirion's doctor reports past
   memory-pressure kills on this machine).
3. Do not answer prompts, do not message the crew, do not commit during the shift. The rule's
   "answering them counts as touching them" is why the crew uses `--prompt-permission-mode fail-on-ask`.
4. In the morning: read `runs/<night>.log` and `runs/<night>.report.md`; the report is generated from
   `.attest/state/<night>.json`, receipts and the Sonar gate.

## 5. Demo (≤3:00)

| Time | Beat |
|---|---|
| 0:00–0:20 | Hook: "Your agent says tests pass. That's the author grading their own homework." |
| 0:20–0:50 | Repo + `/api` scan: SonarQube backlog on `main`, gate green. Show `omega.agent.json` and that every code-writing step is `tirion --prompt`. |
| 0:50–1:30 | One live issue: `npm run night` (short shift) → log lines reproduce → baseline fail → freeze → fix → verify → admit. Cut to the PR and its receipt. |
| 1:30–2:05 | Pull the plug: `kill -9` mid-issue, restart `npm run night`; log shows the stale wait, recovery, and either the same Omega run resuming after its last step or (in-tool kill) attempt 2 with `freeze_restore` and no re-run of reproduce; one PR only. (Footage from the Dec 20 real-model rehearsal, or the real night's log; say which.) |
| 2:05–2:30 | `npm run check` → 7/7; tamper with the frozen test → `check` fails; show the refused item in the morning report. |
| 2:30–3:00 | Real night numbers: hours unattended, PRs admitted, items refused, gate green. Honest limits on screen. |

Judges run the pull-the-plug test themselves on finalists: the harness in `tools/plumbing.ts`
(`clean`/`kill`/`cheat`) lets anyone reproduce the behaviour without credentials in ~40 seconds,
and the live crew is one process so `kill -9` is unambiguous.

## 6. Submission checklist

- [ ] Public repo, license visible, README accurate, first commit inside the window
- [ ] `LICENSE` (MIT) + README lists every AI tool used
- [ ] SonarQube Cloud project link; default gate untouched; gate green on `main`
- [ ] `runs/<night>.log` spanning ≥6 continuous hours + `runs/<night>.report.md` committed
- [ ] Real PRs opened by the crew with receipts under `.attest/receipts/`
- [ ] `npm run check` prints 7/7; `npm run verify` re-runs green from a clean clone
- [ ] `.env` never committed; `.env.example` present; `tirion secrets` clean
- [ ] Demo ≤3:00 uploaded, link submitted

## 7. Prep status (Dec 20, 13:00 IST)

Done:

- [x] Node 22.24.0 at `/opt/homebrew/opt/node@22/bin`; Omega 1.3.0; Tirion 0.3.0.977
- [x] Guard implemented and tested (10/10 cases)
- [x] Sample invoicing app + 20 unit tests, 98.8% line coverage, lcov produced
- [x] Crew: supervisor, Omega durable runs, 5 tools, Tirion headless wrapper, 2 lanes, receipts
- [x] CI workflow + `sonar-project.properties` (org `nithin-bhargav-07`, project `Nithin-Bhargav-07_Attest`)
- [x] Credential-free plumbing harness: clean / kill (crash recovery) / cheat (refusal) all pass
- [x] README + docs rewritten to match what is shipped
- [x] Credentials: `tirion auth set google`, `.env` (Gemini key, Sonar token/org/key, GitHub PAT);
      public GitHub repo `Nithin-Bhargav-07/Attest`; SonarQube Cloud project imported; Automatic
      Analysis off; `SONAR_TOKEN` Actions secret set; `npm run doctor` all ok
- [x] First real scan on `main`: 94.3% coverage, 0% duplication, 1 real issue
      (`typescript:S8786`, super-linear regex, `app/src/invoice.ts:152`); default "Sonar way" gate
      fails on `main` until that issue is fixed (it includes new-maintainability-rating A)
- [x] Real model run with Gemini 3.5 Flash-Lite through the crew on that issue (rehearsal night):
      test written by Tirion, frozen, fixed, verified 7/7, PR opened; PR CI green including Sonar
      gate (new coverage 100%). Rehearsal PR is closed and reset so the real night redoes it
- [x] Real `kill -9` rehearsal on the supervisor with Gemini 3.5 Flash-Lite (`killtest4`): SIGKILL
      inside the fix tool's Tirion call → orphan wait → `recover_wait` ×8 → Omega failed the run as
      indeterminate ("external effect is indeterminate") → attempt 2: cached reproduce (no new
      reproduce/baseline/freeze), `freeze_restore`, fix, verify, admit → PR #3, one PR, CI success;
      rehearsal PR/branch closed and reset. Two earlier rehearsals exposed and fixed real bugs:
      (a) items were stranded in `frozen` after an in-flight kill because only `claimed` counted as
      retryable; (b) the gate report printed undefined condition names (Sonar returns `metricKey` /
      `actualValue` / `errorThreshold`); `admitVerified` also now really restores the frozen test and
      re-applies the saved diff. `tools/plumbing.ts` clean/kill/cheat re-passed after the fix
- [ ] Real 8-hour night → PR admitted → morning merge → `main` gate green; night log/report committed

Sign-off (Dec 20): `tirion config` roles point at `attest-gemini` (`gemini-3.5-flash-lite`);
`gemini-2.5-flash` returns 404 "no longer available to new users" on this key, so the model name is
part of the run instructions, not a default to assume. Nothing secret is stored in `.git/config`:
the local credential helper only echoes `$GITHUB_TOKEN` from the process environment at push time.

## 8. Kill switches

| Risk | Trigger | Response |
|---|---|---|
| Gemini quota/rate limit | first real issues | switch `MODEL_NAME` (e.g. `gemini-flash-latest`; `gemini-3.5-flash-lite` was the build default), reduce collection; report still spans the shift |
| Prompt contract drift (Tirion text output) | first real issue | tighten prompt; the harness catches plumbing only, not model behaviour |
| Gemini returns tool calls in an order the crew rejects | first real issue | tools already tolerate out-of-order calls where safe; otherwise add explicit next-step hints |
| Sonar gate fails on `main` after first scan | first CI run | fix the code/coverage (real fix), never edit the gate |
| Only a few Sonar issues exist | first collect | refactor lane covers all non-crash rules; if still thin, report says the backlog was drained; do not plant defects |
| A second night would overlap submission work | Dec 21 | skip it; one ≥6h night satisfies rule 06 |
