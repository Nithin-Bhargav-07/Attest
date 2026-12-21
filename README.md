# Attest — a self-maintaining repo with receipts

Submission for **WeMakeDevs Night Shift** (Dec 17–23, 2026): a night crew of AI agents that fixes
SonarQube debt in the repository it ships in, proves each change with a test written *before* the
fix, and **refuses to open a pull request its own receipt would reject**.

Every PR carries `.attest/receipts/<issue-key>.json`. A reviewer runs two commands:

```bash
npm run check                  # seconds —  re-hash every frozen test, audit every recorded claim
npm run verify -- <issue-key>  # minutes —  re-run that receipt's frozen test and the full suite
```

`check` prints `7/7` for every receipt it trusts. If someone edits the frozen test after the fact,
`check` fails. If the fixer hardcoded a literal from the test or touched a file outside the
allowlist, the receipt never reaches a branch: `admit` refuses to commit it.

---

## What runs during the night

One supervisor (`src/crew.ts`) keeps a shift clock and, for each open SonarQube issue in the
project, submits **one Omega durable run** of the `attest-crew` agent (`omega.agent.json`). The
agent orchestrates four tools; all code writing and test writing is done by **Tirion headlessly**
(`tirion --prompt @file --format result-json --session-id … --access workspace
--prompt-permission-mode fail-on-ask`):

| Step | Tool | Who does it | What is recorded |
|---|---|---|---|
| 1. Reproduce | `reproduce_and_freeze` | Tirion writes one test file; the step confirms the baseline (must **fail** in the bug lane, **pass** in the refactor lane), then `guard/diff_guard.py freeze` hashes it and extracts its literals | frozen test + manifest |
| 2. Fix | `fix` | Tirion, in a fresh session, sees only the failing test's **output** (bug lane) or the issue text (refactor lane) — never the test's assertions | diff under `app/` |
| 3. Verify | `verify` | Deterministic code: frozen hash unchanged, frozen test passes, full suite passes, guard finds no test/CI/out-of-allowlist edit and no frozen literal in `app/` | `checks` map |
| 4. Admit or refuse | `admit` / `escalate` | `admit` re-checks the receipt **in code** (not trusting the model), commits `app/` + `tests/regression/` + `.attest/receipts/` on `attest/<key>`, pushes, opens a PR | PR link, receipt |

Nothing writes "tests passed" but the process that ran the tests: receipts are written by
`src/tools.ts`, never by the model.

### Two lanes, one honest boundary

- **bug lane** — rule is in the crash-class allowlist (`rules.json`): the test must fail on the
  unfixed code and pass after. This is a falsifiable claim of a fixed defect.
- **refactor lane** — everything else Sonar reports: a characterization test pins current
  behaviour (passes before and after) and the fix must resolve the static-analysis issue without
  changing observable behaviour. The receipt says `refactor`; nobody pretends it was a bug.

Every allowlisted rule key is verified against SonarQube Cloud's `/api/rules/show` by
`npm run doctor` before a night starts. A wrong key would not error at runtime — it would
silently route issues to the refactor lane — so failing `doctor` is a hard stop.

## Pull the plug

The crew is a plain single-process Node program (`node --import tsx src/crew.ts`), designed to be
killed mid-issue and restarted:

- Each issue is an **Omega durable run** stored in `.omega/runs-<night>.json` (AES-256-GCM
  encrypted at rest by Omega, key in `~/.omega/store.key`). Tool results are checkpointed. If the
  kill lands between tool calls (or during a model call), the restarted run is requeued after the
  30-second stale window and resumes **after the last completed step** — it does not redo
  reproduce/freeze.
- If the kill lands **inside a tool's external effect** (for example while a Tirion child is
  mid-edit), Omega refuses to re-execute the started step and fails that run as indeterminate. On
  restart the supervisor gives the orphaned `tirion` child a short 5-second grace, then terminates
  it (`orphan_stop`) so it cannot hold recovery hostage or race the tree reset, counts the attempt,
  and retries the issue as attempt 2 (cap 2) using persisted artifacts: the frozen test is restored
  byte-for-byte from its saved copy (`freeze_restore`) and the reproduce result comes from cache.
  At most two model attempts, one PR.
- **Pinned base and Tirion commits:** the supervisor records `baseSha` at shift start and returns
  to it before every issue (`main` never advances during the night). A Tirion child with workspace
  access can run `git commit` itself — observed in a rehearsal — so the wrapper records `HEAD`
  before each call, unwinds any commit back to that base keeping the edits as working-tree changes
  (`tirion_unwind`), and always unstages so the guard and receipt see a normal patch.
- **Free-tier rate limits:** Gemini 3.5 Flash-Lite allows 15 requests/minute per model. Gemini's
  per-minute HTTP 429 says "exceeded your current quota", which Omega's built-in retry treats as a
  spent quota. Both the crew's provider fetch and the Tirion wrapper therefore wait out per-minute
  429s with bounded backoff (2/5/15/30/60 s, capped at 65 s, up to 5 retries; logged as
  `model_retry` / `tirion_retry`) and never retry a daily quota.
- The shift clock (`startedAt`) is persisted in `.attest/state/<night>.json`, so a restart
  continues the same 8-hour shift rather than starting a new one.
- After a run ends without reaching admit, the attempt is noted; after 2 attempts the item is
  refused and reported. Deterministic cleanup admits an already-verified item whose admit step was
  interrupted: it restores the frozen test, re-applies the saved fix diff, re-checks the receipt
  in code, and opens the PR through idempotent pull-request lookup. The working tree is reset to
  `main` between issues.

`tools/plumbing.ts` is a credential-free rehearsal of the whole stack in a throwaway copy of the
repo at `/tmp/attest-plumb` (scripted model server, fake `tirion`, local bare origin, mock GitHub
API). It has three modes:

```bash
npx tsx tools/plumbing.ts clean   # reproduce → fix → verify → admit → PR → check 7/7 → verify
npx tsx tools/plumbing.ts kill    # SIGKILL the supervisor mid-fix, restart, resume, one PR
npx tsx tools/plumbing.ts cheat   # fixer edits the frozen test → verify fails → admit refuses
```

This is a test harness, not evidence for the hackathon: it never runs in CI and is not the
night's log. The real night runs in this repo with real credentials and its machine-written log is
`runs/<night>.log` with the morning report `runs/<night>.report.md`.

## Repository map

| Path | Role |
|---|---|
| `app/src/*.ts` | Sample invoicing domain (money, dates, discounts, invoice) — the code Sonar scans and the crew edits |
| `tests/unit/*.test.ts` | Unit tests (including coverage of `app/src` for the Sonar gate) |
| `tests/regression/*.test.ts` | Frozen tests written by Tirion during the night, one per admitted issue |
| `src/crew.ts` | Supervisor: shift clock, queue, durable runs, recovery, commit-free morning report |
| `src/tools.ts` | The five Omega tools (`reproduce_and_freeze`, `fix`, `verify`, `admit`, `escalate`) |
| `src/lib/steps.ts` | Deterministic implementations of the steps and the receipt |
| `src/lib/tirion.ts` | Headless Tirion wrapper (`result-json`, unique session ids, `fail-on-ask`, commit unwind, rate-limit retry) |
| `src/lib/retry.ts` | Per-minute 429 detection, daily-quota guard and bounded backoff helpers |
| `src/lib/sonar.ts`, `src/lib/queue.ts`, `src/lib/github.ts` | SonarQube Cloud reads, queue/lanes, GitHub REST + git helpers |
| `src/cli.ts` | `attest doctor`, `attest check`, `attest verify` |
| `guard/diff_guard.py` | `freeze` / `check`: frozen-test hashes, literal extraction, allowlist and leak guard; zero third-party deps |
| `guard/smoke_test.sh` | 10 block/pass cases for the guard in a throwaway repo |
| `omega.agent.json` | The Omega agent spec (`attest-crew`) |
| `rules.json` | Crash-class rule allowlist (bug lane) |
| `sonar-project.properties`, `.github/workflows/sonar.yml` | CI: typecheck, tests + lcov coverage, SonarQube Cloud scan with `sonar.qualitygate.wait=true`, `npm run check`, `npm run verify` |
| `docs/` | `idea.md` (product and limits), `architecture.md` (why it cannot be gamed), `plan.md` (execution), `TOOLS.md` (verified tool facts) |
| `runs/` | Machine-written event log and morning report of each night |
| `.attest/receipts/` | Receipts that travel with merged PRs |

## Run it yourself

Requirements: Node ≥ 22.18 (this machine uses `/opt/homebrew/opt/node@22/bin`), Python 3.10+,
git, `tirion` 0.3.0, `omega` 1.3.0.

```bash
npm install
cp .env.example .env             # fill in GEMINI_API_KEY, SONAR_*, GITHUB_*, OMEGA_STORE_KEY optional
tirion auth set google           # Tirion's own credential store, separate from .env
# Tirion also needs a tool-capable model for its roles. This build used Gemini 3.5 Flash-Lite:
#   [model_profiles.attest-gemini]
#   provider_profile = "google"
#   base_model = "gemini-3.5-flash-lite"      # or another from `tirion providers models google`
#   [roles]
#   build = "attest-gemini"                   # in ~/.tirion/config/user-settings.toml
#   plan = "attest-gemini"
#   utility = "attest-gemini"
npm run doctor                   # Node, tools, credentials, all 7 rule keys via /api/rules/show, Sonar API
npm test                         # unit tests
npm run test:coverage            # + coverage/lcov.info for Sonar
ATTEST_SHIFT_HOURS=8 npm run night   # starts caffeinate + the supervisor, appends runs/<IST-date>.log
```

The SonarQube Cloud secrets belong in the repository's Actions secrets (`SONAR_TOKEN`); locally the
same token is in `.env`. The crew pushes branches with git using the token, and opens pull requests
through the GitHub REST API (`GITHUB_TOKEN`, Contents + Pull requests read/write).

The repo's CI (`.github/workflows/sonar.yml`) runs on every push and PR: typecheck, unit tests with
lcov coverage, the SonarQube Cloud scan with `sonar.qualitygate.wait=true`, then `npm run check` and
`npm run verify`. On a PR opened by the crew that is the independent second check: the scanner
waits for the default gate to pass, and the receipt is re-verified from the pushed tree.

Useful knobs: `ATTEST_SHIFT_HOURS` (8), `ATTEST_NIGHT` (defaults to the IST date),
`ATTEST_POLL_MS` (120000), `ATTEST_COLLECT_MS` (600000), `MODEL_NAME` (`gemini-3.5-flash-lite`),
`MODEL_BASE_URL` (Google's OpenAI-compatible endpoint).

`.env` is gitignored; `.env.example` lists every variable without values. No secrets are committed.

## What a receipt proves — and what it does not

It proves, for that issue key on that commit:

1. a test file exists whose SHA-256 equals the hash frozen before the fix ran;
2. the test failed before the change (bug lane) or passed before it (refactor lane);
3. the test and the full suite pass after the change;
4. no file outside `app/` (other than the frozen test and the receipt) changed;
5. no literal extracted from the frozen test appears in the new source;
6. the SonarQube issue that started it is named, with rule, file, line and message.

It does **not** prove: that the test is an *exhaustive* oracle for the defect, that the refactor
lane changed no unobserved behaviour (only behaviour the tests pin), or that the issue text was
interpreted the way a human would — which is why the PR shows the claim, the receipt and the
diff to a person. There is no mutation-testing step and no second-model judge in this version;
those were cut deliberately, and the receipt does not claim them.

## Hackathon rules → where each is satisfied

| Rule | How |
|---|---|
| 01 · solo / ≤4 | Solo build, team "Monolith" |
| 02 · during the hackathon | Repo initialised Dec 20, 2026; crew, agent spec, guard, tests and the SonarQube Cloud project are all created Dec 20–21, inside the Dec 17–23 window. First commit contains the guard and crew; no pre-window code is shipped |
| 03 · Tirion + Omega | Every test and fix is written by headless Tirion (`--prompt @file`, separate session per step); every issue is an Omega durable run driven through `DurableRunController`/`DurableRunWorker` with Omega tools (`@future-agi/omega-core`) |
| 04 · public, license, README, no secrets | Public GitHub repo, MIT `LICENSE`, this README, `.env.example`, `.gitignore` covers `.env`, `.omega/`, `.attest/*` except receipts |
| 05 · gate passes on `main` | SonarQube Cloud project; default gate untouched; CI scans `main` and every PR with the scanner and waits on the gate (`sonar.qualitygate.wait=true`); gate status is in the morning report |
| 06 · ≥6 hours unattended in a row | One continuous overnight shift (`ATTEST_SHIFT_HOURS=8`), machine-written append-only `runs/<night>.log`; no prompt is answered or touches the crew while the shift runs; `caffeinate` keeps the machine awake |
| 07 · demo ≤3 min | Shows Tirion writing/checking, the crew running, `kill -9` + resume, and the morning report |
| 08 · no employer code/data/secrets | Everything here is written for this project |
| 09 · nothing faked | The backlog is real SonarQube findings in the sample app; logs are written by the running process; the morning report is generated from state and receipts |

## AI tools used

- **Tirion 0.3.0** — headless code writer for every test and fix the crew produces overnight (the
  main coding tool of the product).
- **Omega 1.3.0 (`@future-agi/omega-core`)** — agent runtime: durable runs, checkpoints, tool
  registry, recovery.
- **Google Gemini (`gemini-3.5-flash-lite`)** — the model both Tirion and the Omega crew call, through
  the OpenAI-compatible endpoint.
- **OpenCode coding assistant** — used during the hackathon as a pair-programming assistant to
  scaffold the repo, crew and tests; it is not part of the running system.

## License

MIT — see `LICENSE`.
