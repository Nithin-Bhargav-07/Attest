# Tools: verified facts

What was verified on this machine, on the installed versions, on **Dec 20–21, 2026**. Everything
below was observed or tested during this build; vendor docs were treated as hints until checked.

| Component | Version |
|---|---|
| Node | 22.24.0 (`/opt/homebrew/opt/node@22/bin`) |
| Tirion | 0.3.0.977+beb830df84bd |
| Omega | 1.3.0 (`@future-agi/omega-core`) |
| GitHub CLI | not installed — all GitHub calls use the REST API with `GITHUB_TOKEN` |
| SonarScanner | 7.2.0.5079 via `SonarSource/sonarqube-scan-action@v6` |
| c8 | installed devDependency; lcov remapped to `app/src` |

## 1. Tirion (by Sonar)

### Headless contract used by `src/lib/tirion.ts`

```
tirion --prompt @<prompt-file> --format result-json --session-id <unique-id>
       --timeout <seconds> --access workspace --prompt-permission-mode fail-on-ask
```

- `--prompt @path` attaches a prompt file; the prompt never appears on the command line.
- `--session-id` refuses an id that already exists unless `--resume-existing` is passed; the wrapper
  adds a random nonce per invocation so a retried step can never collide.
- `--prompt-permission-mode fail-on-ask`: an unexpected permission question fails that step instead
  of stalling an unattended night on a human reply.
- `--format result-json` prints one JSON object. A step is `ok` only when the process exits `0`,
  `exit_code === 0`, and `exit_classification === "success"`. The answer is in `final_text`.
- Verified failure shape (missing credentials): `exit_code: 1`, `exit_classification: "failure"`,
  `error: "Choose primary credentials in this Provider profile's Authentication settings"`.

### Auth and model selection (verified Dec 20)

- `tirion auth set google` stores the key in Tirion's protected credential store
  (`~/.tirion/auth/provider-credentials.json`), separate from `.env`.
- `tirion auth status` showing `google ✓ ok` is necessary but **not sufficient**: the build also
  needs a model for Tirion's roles. The default Gemini 2.5 catalog entries returned
  `404 ... no longer available to new users` on this API key. The working configuration appended to
  `~/.tirion/config/user-settings.toml` is:

```toml
[model_profiles.attest-gemini]
provider_profile = "google"
base_model = "gemini-3.5-flash-lite"

[roles]
build = "attest-gemini"
plan = "attest-gemini"
utility = "attest-gemini"
```

- `tirion config validate` and `tirion config show roles.build` confirm the role is wired.
- `tirion providers models google` lists the catalog; models that answered `200` on this key with a
  one-token chat completion: `gemini-3.5-flash-lite`, `gemini-3.5-flash`, `gemini-flash-latest`,
  `gemini-3-flash-preview`. `gemini-2.5-flash` and `gemini-2.5-pro` returned `404` (retired for new
  users). `parseQuickLine` fixes took seconds with `gemini-3.5-flash-lite`.
- Vortex is a paid add-on and is not used; there are no `tirion vortex` calls anywhere in this repo.

### Workspace commits and the wrapper's unwind (observed Dec 21)

- With `--access workspace`, a real Tirion fixer can run `git commit` itself on the current branch.
  During the Dec 21 rehearsal (`killtest7`) a fix call committed its edit to `main`; `git diff`
  then looked empty to the fix tool, which reported `changed:false`, and the agent retried, leaving
  two commits on the PR branch.
- `src/lib/tirion.ts` now records `HEAD` before every call and, after the call returns, moves
  `HEAD` back to that base with `git reset --mixed` (or discards unrelated history with
  `git reset --hard`); the edit stays as ordinary working-tree changes and the supervisor logs
  `tirion_unwind`. It also runs the mixed reset when `HEAD` did not move, so staged-only edits are
  visible to `git diff`. Verified against a fake `tirion` that runs `git add` + `git commit`:
  `HEAD` returned to the base, `app/a.ts` showed as a modification and `app/b.ts` as untracked.
- The supervisor additionally pins `baseSha` in `.attest/state/<night>.json` at shift start and
  resets `main` to it before every issue (`killtest8`: local `main` stayed at the pinned base and
  the branch ended with a single commit).

## 2. Omega 1.3.0 (`@future-agi/omega-core`)

### Imports actually used

`OmegaRuntime`, `ProviderRegistry`, `ToolRegistry`, `DurableRunController`, `DurableRunWorker`,
`FileDurableRunStore`, `ChatCompletionsCompatibleProvider`, `tool`, `jsonObjectSchema`.

```ts
const provider = new ChatCompletionsCompatibleProvider({
  id: model, model,
  baseUrl: "https://generativelanguage.googleapis.com/v1beta/openai",
  apiKey: process.env.GEMINI_API_KEY,
});
const runtime = new OmegaRuntime({ providers, tools, maxTurns: 30 });
const controller = new DurableRunController({ runtime, store });
const worker = new DurableRunWorker({ controller, recoverStaleAfterMs: 30_000, pollIntervalMs: 1000 });
await worker.run(); // returns { runs, dispatched, ... } when the queue is drained
```

- The provider registry is keyed by the model wire name, so the agent spec's `model` must equal the
  provider `id` (the crew rewrites it from `MODEL_NAME` at startup).
- Tool `execute` must return a JSON-serializable value with no `undefined` fields.
- `FileDurableRunStore` encrypts at rest (AES-256-GCM, `omega-encrypted-store v2`), key at
  `~/.omega/store.key` unless `OMEGA_STORE_KEY` is set. A plain store is refused.
- `maxTurns` defaults low (8); this crew sets 30 per issue.

### Crash semantics — verified with `kill -9` on the real supervisor (real Gemini, Dec 20–21)

- **Kill between tool steps / during a model call:** the run stays `running` in the store; on restart
  the worker waits out the 30 s stale window (`recover_wait`), requeues it (`recover`,
  `dispatched: 1`), and the run resumes after the last checkpointed tool result without redoing
  completed steps. Reproduced in `tools/plumbing.ts kill`.
- **Kill inside a started tool step** (Tirion child mid-edit during `fix`): Omega refuses to replay
  the started step. Recovered run ends `failed` with:
  `Durable tool step <id>-1 is started; its external effect is indeterminate, so Omega will not execute it again.`
  Omega does **not** resume that run. The crew gives the orphaned `tirion` child a 5-second grace,
  then terminates it (`orphan_stop`, SIGTERM then SIGKILL), counts the attempt, dispatches attempt 2
  (max 2), serves `reproduce` from its cached artifact, restores the frozen test byte-for-byte
  (`freeze_restore`), and completes fix → verify → admit. Result: one PR, no test rewrite. Verified
  in `killtest4` (PR #3), `killtest7` (PR #4) and `killtest8` (PR #5); all rehearsal PRs were closed
  and their branches deleted.
- **Rehearsal findings that changed the code:**
  - `killtest5`: attempt 2's first Gemini call hit the free-tier rate limit (below) and failed the
    item; no PR. Led to `src/lib/retry.ts` and the two retry layers.
  - `killtest6`: the orphaned `tirion` child hung; the old supervisor waited up to 20 minutes for
    it, so a short rehearsal clock expired before recovery. Now a 5 s grace, then SIGTERM/SIGKILL
    (`orphan_stop`).
  - `killtest7`: exposed Tirion's own `git commit` (above); the supervisor now pins `baseSha`.
- `DurableRunWorker` returned run records including `id, status, error, sessionId`; the session id
  `attest-<night>-<safeKey>-<attempt>` maps a recovered record back to its queue item.

### Free-tier rate limits (Gemini, observed Dec 20–21)

- Gemini's free tier allows **15 requests/minute per model** for `gemini-3.5-flash-lite`, shared by
  the crew and Tirion child processes. The 429 body reads `You exceeded your current quota` /
  `Generate content requests per minute limit exceeded` / `Please retry in 747ms`.
- Omega marks a 429 containing `exceeded your current quota` as a spent quota and does not retry it.
- The crew's `ChatCompletionsCompatibleProvider` is given a custom `fetch` that reads the 429 body,
  waits `rateLimitWaitMs` (2/5/15/30/60 s, at least the vendor's `retry in`, capped at 65 s) and
  retries up to 5 times, logging `model_retry`. `src/lib/tirion.ts` does the same around a failed
  step: fresh session id, reset the call's paths, log `tirion_retry`, retry up to 5 times. Daily
  quota wording is never retried.
- Status: unit-tested in `tests/unit/retry.test.ts` (24 unit tests / 26 total tests pass); no
  rehearsal or real shift has hit a 429 under the new retry code, so live retry events would appear
  as `model_retry` / `tirion_retry` lines in a night log when they occur. The real 2026-12-21 shift
  log has **0** `model_retry` and **0** `tirion_retry` events.

## 3. SonarQube Cloud

- Free plan is sufficient for this public GitHub repo (no card). Organization `nithin-bhargav-07`,
  project key `Nithin-Bhargav-07_Attest`.
- **Automatic Analysis must be off**; the CI scan (`SonarSource/sonarqube-scan-action@v6`,
  `fetch-depth: 0`, `lcov` from `npm run test:coverage`, `sonar.qualitygate.wait=true`) is the
  analysis. Action v5 is deprecated; the job warns and reviewers see the deprecation notice.
- On success `sonar.qualitygate.wait=true` lets the job finish; on a red gate the scanner exits `3`
  (e.g. first main scan with the real finding).
- Sending `SONAR_TOKEN` with `-u "$TOKEN:"` to `https://sonarcloud.io/api/...` works; `/api/rules/show`
  needs `organization=...`, and `/api/qualitygates/project_status` accepts `projectKey` + `branch`.
- **Quality gate:** the project has the built-in default **"Sonar way"** gate assigned; it was never
  edited. First analysis of `main` (commit `b6a5f41`) evaluated the whole codebase as new code and
  returned `ERROR`: one real `typescript:S8786` MAJOR code smell (super-linear regex at
  `app/src/invoice.ts:152`) lowered the new-maintainability rating. The next `main` analysis
  (`7acfb4d`, docs/model only) computed New Code against the previous version and reported `OK`
  while the legacy issue remains `OPEN`. Commits that changed `app/src` (PR #1/#3 branches) scan and
  pass the gate on the PR (`alert_status: OK`, new coverage 100%), with report conditions:
  `new_reliability_rating`, `new_security_rating`, `new_maintainability_rating`,
  `new_security_hotspots_reviewed` (+ coverage/duplication when new code exists).
- Gate condition JSON uses `metricKey`, `actualValue`, `errorThreshold`, `comparator` (not the short
  names in older docs); `src/lib/sonar.ts` normalises them for the morning report.
- **First real scan numbers:** 94.3% coverage (486 lines to cover, 6 uncovered), 0.0% duplicated
  lines, 395 ncloc, 1 open issue (`typescript:S8786`, `app/src/invoice.ts:152`). Local c8 report:
  98.76% lines, 81.54% branches, 91.66% functions.
- **Real 2026-12-21 outcome:** the crew's PR #6 (`0959fff`) passed its receipt, CI and the Sonar PR
  gate, but the post-merge `main` scan still reported `typescript:S8786` OPEN because the narrowed
  regex still backtracked. Follow-up commit `b991d94` replaced `parseQuickLine`'s regex with
  deterministic string parsing (+ unit tests); Sonar then marked `AaKSTWoZgDY9FuzkdFj5`
  `CLOSED / FIXED`, open issues = 0, `main` gate OK, CI run `50820051177` green.
- **Rule keys checked live via `/api/rules/show`:** `javascript:S2259` (null deref),
  `typescript:S1440` (`==`/`!=`), `typescript:S6544` (promise misuse), `typescript:S3699` (void
  return used), `typescript:S4822` (rejection swallowed by `try`), `typescript:S1244` (float
  equality), `typescript:S2688` (`NaN` comparison). `npm run doctor` refuses to start a night if any
  key stops resolving.

## 4. GitHub REST details used

- Fine-grained PAT with **Contents: Read and write** and **Pull requests: Read and write** is enough
  for branches and PRs; **Secrets: Read and write** was used once to set the Actions secret
  `SONAR_TOKEN`.
- Git push authenticates through a local credential helper that echoes `username=x-access-token`
  and `password=$GITHUB_TOKEN` from the environment; the token is not stored in `.git/config`.
- Endpoints used by the crew: `POST /repos/{repo}/pulls`, `GET /repos/{repo}/pulls?state=open&head=...`.
  No `gh` CLI on this machine.
