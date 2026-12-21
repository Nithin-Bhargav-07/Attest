# Attest — execution plan (compressed schedule)

Product design lives in `idea.md`. Tool facts live in `TOOLS.md`. Architecture lives in
`architecture.md`. This file is only *when* and *what order*.

**Event:** WeMakeDevs × Sonar × Future AGI · Dec 17 00:01 → Dec 23 23:59 IST · solo (team "Monolith")
**Project:** Attest — proof-carrying patches. The crew fixes SonarQube debt in the repo it ships in.

> **Schedule change (Dec 21):** most of the original 7-day build window was not usable. Build and
> real-model rehearsals ran Dec 20–21. The real ≥6h shift ran **Dec 21 11:21:50 → 19:21:51 IST**
> (`ATTEST_SHIFT_HOURS=8`) after the machine could be kept awake from late morning; it logged 8.00
> continuous hours and PR #6 was admitted during it. Morning work was done the same evening:
> PR #6 merged as `0959fff`, but Sonar kept `typescript:S8786` open on that scan, so follow-up
> commit `b991d94` replaced the regex with deterministic parsing and closed the issue (0 open,
> gate OK, CI green). Demo (2:26, kept outside the repo; link to be added), evidence commit and
> README are prepared Dec 21; Dec 22–23 remain buffer before the 23:59 IST deadline. Everything in `idea.md` §limits that is
> not in `README.md` (mutation testing, claim-check, replay mode, dashboards) is cut.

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
- `runs/2026-12-21.log` is append-only, machine-written, spans **≥6 continuous hours**, with no
  human reply to the crew during the shift.
- `kill -9` on the supervisor mid-issue, restart, and the shift recovers without a human: an
  inter-step kill resumes the same Omega run after its last completed tool step; an in-tool kill
  fails that run as indeterminate and attempt 2 reuses the cached reproduce result and restores
  the frozen test byte-for-byte (`freeze_restore`). Rehearsed against real Gemini on Dec 20–21
  (inter-step in `tools/plumbing.ts kill`; in-tool in `killtest4`, `killtest7`, `killtest8`);
  repeated on the real night only if a kill happens.
- The real night admits at least one PR whose receipt passes `npm run check` (7/7 on every
  receipt) and `npm run verify`; any failed item appears under Refused with its reason rather than
  being merged (the refusal path is rehearsed with `tools/plumbing.ts cheat`).
- Demo ≤3:00 built from the real run and evidence: crew running, Tirion writing/checking, `kill -9`
  + resume, morning report and receipt commands. Captured on this machine from actual logs and
  terminal output; any beat from a rehearsal is labeled as such.
- Submitted before Dec 23 23:59 IST with repo URL, Sonar link, log/report paths and demo link.

## 3. Schedule (IST)

| When | What | Gate |
|---|---|---|
| **Dec 20, 11:00–20:00** | Repo, guard, crew, tools, sample app + unit tests, plumbing harness (clean/kill/cheat), CI workflow, coverage, credentials, SonarQube Cloud project, first real scan, first real end-to-end rehearsal | `tsc` clean · tests pass · guard 10/10 · plumbing 3 modes pass · `npm run doctor` ok · CI + gate green on `main` |
| **Dec 21, 00:00–11:00** | Real `kill -9` rehearsals and hardening (`killtest4`–`killtest8`): attempt-2 recovery, free-tier 429 backoff (`src/lib/retry.ts`, `model_retry`, `tirion_retry`), stuck-orphan termination (`orphan_stop`), pinned `baseSha`, Tirion commit unwind (`tirion_unwind`) | `tsc` clean · 23/23 unit tests · guard 10/10 · plumbing 3 modes pass · `main` CI + gate green |
| **Dec 21, daytime** | Docs updated to verified facts; clean tree at `main`; `npm run doctor`; close desktop agents; keep machine awake | doctor ok; 0 open rehearsal PRs or branches; clean worktree |
| **Dec 21, 11:21:50 → 19:21:51** | **Real shift (actual):** `ATTEST_SHIFT_HOURS=8` launched detached with `nohup` (launchd was blocked by macOS TCC on `~/Downloads`); stdout/stderr redirected **outside** the repo (`~/Downloads/attest-demo-evidence/real-night/crew.out`). No prompts answered, no messages to the crew, no commits during the shift | `runs/2026-12-21.log` = 299 lines, 8.00 h continuous (240 `watch`, 48 `collect`), 0 refused, 0 retries; PR #6 admitted |
| **Dec 21, 19:40–19:55** | Post-shift: verify log/report; `npm run check` (7/7) + `npm run verify -- AaKSTWoZgDY9FuzkdFj5` (`VERIFIED`); merge PR #6 (`0959fff`; CI `50818915682` green, gate OK). Sonar kept `typescript:S8786` OPEN on `0959fff`; follow-up `b991d94` replaced the backtracking regex with deterministic parsing + unit tests; CI `50820051177` green, gate OK, issue `CLOSED / FIXED`, 0 open. README rewritten, log/report force-added, demo rendered | `main` CI green · gate OK · 0 open issues · receipt 7/7 |
| **Dec 22–23** | Buffer / submission before Dec 23 23:59 IST; no new features | submitted before deadline |

The real ≥6 h shift ran Dec 21 11:21:50 → 19:21:51 IST (8.00 h). The only backup is a Dec 22→23
night (~05:00 finish, ~19 h before the deadline), used only if the Dec 21 shift is invalidated by an
external failure and only to fix what the log shows was broken.

## 4. Night protocol

1. Before starting: `npm run doctor`, `npm test`, `git status` clean, `git log origin/main..HEAD`
   empty, 0 open rehearsal PRs and no rehearsal branches on origin.
2. The real shift started 11:21:50 IST so the 8-hour shift ended 19:21:51 IST with margin over the
   6-hour minimum. It ran detached from the terminal (`nohup … &`); `caffeinate` is invoked by
   `scripts/night.sh`; desktop agent apps were closed (Tirion's doctor reports past memory-pressure
   kills on this machine).
3. Do not answer prompts, do not message the crew, do not commit during the shift. The rule's
   "answering them counts as touching them" is why the crew uses `--prompt-permission-mode fail-on-ask`.
   Reading `runs/2026-12-21.log` to check health is fine; do not edit the repo or interact with the crew.
4. In the morning: read `runs/2026-12-21.log` and `runs/2026-12-21.report.md`; the report is
   generated from `.attest/state/2026-12-21.json`, receipts and the Sonar gate.

## 5. Demo (≤3:00) — built: 2:26, kept outside the repo (link to be added)

| Time | Beat in the rendered video |
|---|---|
| 0:00–0:09 | Title: Attest, real shift numbers, tool badges |
| 0:09–0:25 | Problem: real SonarQube finding `typescript:S8786` at `app/src/invoice.ts:152` and the original regex |
| 0:25–0:45 | How the crew works: Sonar → Omega durable run → Tirion test → Tirion fix → deterministic verify → admit/refuse |
| 0:45–1:12 | Real shift: exact lines from `runs/2026-12-21.log`, 299 lines / 8.00 h / 0 refused / 0 retries |
| 1:12–1:36 | Receipt `npm run check` 7/7 + `npm run verify` `VERIFIED`; PR #6 merge, Sonar re-flag disclosed, follow-up `b991d94` closes issue, 0 open, gate OK |
| 1:36–2:05 | Pull-the-plug: `killtest8` real-model rehearsal (SIGKILL → orphan stop → stale wait → indeterminate run → attempt 2 → `freeze_restore` / `tirion_unwind` → one PR, labeled rehearsal) |
| 2:05–2:26 | Reproduce without credentials (`plumbing.ts` clean/kill/cheat), honest limits, repo + Sonar links |

There is no GUI screen recorder on this machine: the demo is rendered from real captured terminal
output, log lines, receipts and artifacts with a synthesized voice-over, and every clip names its
source. It is not a staged re-enactment of a night that did not happen.

Judges run the pull-the-plug test themselves on finalists: the harness in `tools/plumbing.ts`
(`clean`/`kill`/`cheat`) lets anyone reproduce the behaviour without credentials in ~40 seconds,
and the live crew is one process so `kill -9` is unambiguous.

## 6. Submission checklist

- [x] Public repo, license visible, README accurate, first commit inside the window
- [x] `LICENSE` (MIT) + README lists every AI tool used
- [x] SonarQube Cloud project link; default gate untouched; gate green on `main` (0 open issues)
- [x] `runs/2026-12-21.log` spanning ≥6 continuous hours (8.00 h, 299 lines) + `runs/2026-12-21.report.md` committed
- [x] Real PR opened by the crew with a receipt under `.attest/receipts/`, merged to `main` (PR #6, `0959fff`)
- [x] `npm run check` prints 7/7; `npm run verify` re-runs green from a clean clone
- [x] `.env` never committed; `.env.example` present; no secrets in git history or `.git/config`
- [x] Demo ≤3:00 built from real evidence (2:26, kept outside repo; link to be added — MP4 not committed)
- [ ] Submission form completed with repo URL, Sonar link, log/report paths and demo link (before Dec 23 23:59 IST)

## 7. Prep status (Dec 21, ~19:55 IST)

Done:

- [x] Node 22.24.0 at `/opt/homebrew/opt/node@22/bin`; Omega 1.3.0; Tirion 0.3.0.977
- [x] Guard implemented and tested (10/10 cases)
- [x] Sample invoicing app + 24 unit tests (21 app tests + 3 retry tests) + 2 frozen regression tests = 26 tests, ~99% line coverage, lcov produced
- [x] Crew: supervisor, Omega durable runs, 5 tools, Tirion headless wrapper, 2 lanes, receipts,
      pinned base, commit unwind, orphan termination, per-minute rate-limit retry
- [x] CI workflow + `sonar-project.properties` (org `nithin-bhargav-07`, project `Nithin-Bhargav-07_Attest`)
- [x] Credential-free plumbing harness: clean / kill (crash recovery) / cheat (refusal) all pass
- [x] Credentials: `tirion auth set google`; `.env` (Gemini key, Sonar token/org/key, GitHub PAT);
      public GitHub repo `Nithin-Bhargav-07/Attest`; SonarQube Cloud project imported; Automatic
      Analysis off; `SONAR_TOKEN` Actions secret set; `npm run doctor` all ok
- [x] Real Sonar backlog on `main`: 1 open issue `AaKSTWoZgDY9FuzkdFj5` (`typescript:S8786`,
      super-linear regex, `app/src/invoice.ts:152`); default "Sonar way" gate OK on the current
      `main` (`e19bdea`); CI run `50733848040` success; no rehearsal PRs/branches remain
- [x] Real-model rehearsals (all rehearsal PRs closed, branches deleted, artifacts cleaned; saved
      evidence is outside the repo at `~/Downloads/attest-demo-evidence/` and is not submission evidence):
  - first real end-to-end runs with Gemini 3.5 Flash-Lite: Tirion wrote test, fixed, verified 7/7,
    PR CI green including the Sonar gate (new coverage 100%)
  - `killtest4`: SIGKILL inside the fix tool's Tirion call → orphan wait → `recover_wait` ×8 →
    Omega failed the run as indeterminate → attempt 2: cached reproduce (no new reproduce call),
    `freeze_restore`, fix, verify, admit → PR #3. Exposed and fixed: items stranded in `frozen`
    after an in-flight kill, and gate report condition names (`metricKey` / `actualValue` /
    `errorThreshold`)
  - `killtest5`: exposed the free-tier limit — a Gemini 15 requests/minute 429 on attempt 2 was
    classified by Omega as spent quota, item refused, no PR. Added `src/lib/retry.ts`, provider
    `model_retry`, Tirion `tirion_retry`, 3 unit tests (23/23 pass)
  - `killtest6`: an orphaned `tirion` child hung; the old 20-minute orphan wait let the short
    rehearsal clock expire before recovery. Now: 5 s grace, then SIGTERM/SIGKILL (`orphan_stop`)
  - `killtest7`: PR #4 succeeded, but Tirion had run `git commit` on `main` itself during the fix
    call; the fix tool saw an empty diff and retried, leaving two commits. Added `tirion_unwind`
    and pinned `baseSha`; verified against a fake committing `tirion`
  - `killtest8` (on `e19bdea`): SIGKILL at +21 s → `orphan_stop` at +26 s → `recover_wait` ×7 →
    `recover` dispatched → indeterminate run failed → attempt 2 with cached reproduce and
    `freeze_restore` → `tirion_unwind` of Tirion's commit `077a744` → one-commit branch `abc53e3`
    → PR #5 → `check` 7/7 and `verify` pass; local `main` stayed on the pinned base. PR #4's CI
    (including Sonar PR gate) was green; PR #5 was closed during CI once the recovery behavior was
    confirmed
- [ ] Per-minute 429 retry observed live (unit-tested only; it logs `model_retry` /
      `tirion_retry` when hit; the real shift had 0 such events)
- [x] Real 8-hour shift (`2026-12-21` 11:21:50 → 19:21:51 IST) → PR #6 admitted → merged `0959fff`
      → Sonar kept `typescript:S8786` open on the merge commit → follow-up `b991d94` replaced the
      backtracking regex with deterministic parsing → `main` CI `50820051177` green, gate OK,
      issue `CLOSED / FIXED`, 0 open; night log/report force-added to `main`
- [x] Demo ≤3:00 built from real evidence (2:26, kept outside repo; link to be added — MP4 not committed)
- [ ] Submission form completed and link submitted (before Dec 23 23:59 IST)

Sign-off (Dec 21): `tirion config` roles point at `attest-gemini` (`gemini-3.5-flash-lite`; the
2.5 models return 404 for new users on this key). Nothing secret is stored in `.git/config`: the
local credential helper only echoes `$GITHUB_TOKEN` from the process environment at push time.

## 8. Kill switches

| Risk | Trigger | Response |
|---|---|---|
| Gemini per-minute rate limit | first real issues | automatic: provider `model_retry` and Tirion `tirion_retry` wait out per-minute 429s (2/5/15/30/60 s, capped at 65 s, up to 5 tries). No human action |
| Gemini daily quota | any 429 naming a daily limit | not retried by design; item is refused and reported. Do not restart mid-shift to switch models — finish the shift and record the limit honestly |
| Prompt contract drift (Tirion text output) | first real issue | tighten the prompt in a later fix; the harness catches plumbing, not model behaviour |
| Gemini returns tool calls in an order the crew rejects | first real issue | tools tolerate out-of-order calls where safe; otherwise add explicit next-step hints |
| Sonar gate fails on `main` after first scan | first CI run | fix the code/coverage (real fix), never edit the gate |
| Only a few Sonar issues exist | first collect | refactor lane covers all non-crash rules; if the backlog is thin, the report says it was drained; do not plant defects |
| A backup night would overlap submission | Dec 22 | skip it unless the Dec 21→22 night is invalid; one ≥6h night satisfies rule 06 |
