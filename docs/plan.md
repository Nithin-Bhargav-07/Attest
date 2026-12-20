# Night Shift — execution plan (compressed schedule)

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
- `kill -9` on the supervisor mid-issue, restart, and the run resumes after its last completed
  tool step (rehearsed with the scripted harness; repeated on the real night).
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
| 1:30–2:05 | Pull the plug: `kill -9` mid-issue, restart `npm run night`; log shows the stale wait, recovery, `fix` resumed without redoing reproduce/freeze, one PR only. (Or the real night's log if live timing is long — say which.) |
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
- [x] CI workflow + `sonar-project.properties` (placeholders for org/key)
- [x] Credential-free plumbing harness: clean / kill (crash recovery) / cheat (refusal) all pass
- [x] README + docs rewritten to match what is shipped

Open (blocked on credentials):

- [ ] `tirion auth set google` and `GEMINI_API_KEY`
- [ ] Public GitHub repo + PAT with `repo` scope (`GITHUB_REPO`, `GITHUB_TOKEN`), `origin` remote
- [ ] SonarQube Cloud project (org key, project key, token); disable Automatic Analysis so CI's scan
      is the one that runs; fill `sonar.organization` / `sonar.projectKey` and the repo secret
      `SONAR_TOKEN`
- [ ] `npm run doctor` green; CI green; first real PR; real night

## 8. Kill switches

| Risk | Trigger | Response |
|---|---|---|
| Gemini quota/rate limit | first real issues | switch `MODEL_NAME` (e.g. `gemini-2.5-flash-lite`), reduce collection; report still spans the shift |
| Prompt contract drift (Tirion text output) | first real issue | tighten prompt; the harness catches plumbing only, not model behaviour |
| Gemini returns tool calls in an order the crew rejects | first real issue | tools already tolerate out-of-order calls where safe; otherwise add explicit next-step hints |
| Sonar gate fails on `main` after first scan | first CI run | fix the code/coverage (real fix), never edit the gate |
| Only a few Sonar issues exist | first collect | refactor lane covers all non-crash rules; if still thin, report says the backlog was drained; do not plant defects |
| A second night would overlap submission work | Dec 21 | skip it; one ≥6h night satisfies rule 06 |
