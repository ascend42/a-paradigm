# Tagging this repository's tests, and the first prune batch

Slices 3.7 and 5.8 of Paradigm 9.0. Done 2026-12-23 on `feat/paradigm-9` (HEAD `e1d9e2d6e` plus the uncommitted work of this day). Nothing here was committed.

Files beside this one: `decisions.json` (every prune decision with its proof, every situation added, every file left untagged and why).

## The short answer

- **Tagged:** 135 test files were in scope and untagged; 111 now carry a tag (110 by this slice, about 200 `@covers` lines and 51 `@keeps`), 19 were left untagged on purpose, 5 no longer exist (2 by this batch, 3 removed by the learning-machinery work running at the same time). No test logic was changed by tagging.
- **Obligations with a tagged check:** 58 of 1,928 before, 214 of 1,953 after. For what this branch changed against `main`: 41 of 467 before, 111 of 506 after.
- **Gates with both cases:** 0 of 21 before, 8 of 21 after. 5 came from tagging tests that already existed, 3 from new tests.
- **Prune batch:** 19 files judged. 2 deleted (each after its useful cases were moved and mutations showed the kept file takes over), 6 fixed so they can fail for a real defect, 1 repeated case removed, 10 kept (2 of them because a mutation showed nothing else covers what they guard). 11 test files changed by delete, merge or fix; the cap was 40.
- **Invalid tags: 0 among the tags written here.** The validator reported 19 when the table below was taken and 20 at the last run, all on lines another builder wrote today in the learning files this slice was told to leave (one of those lines is in `commands/upkeep/index.test.ts`, a file this slice also tagged). They are listed below for that builder. The count was still moving.
- **25 situations were added, all `assumed`.** 16 cite a task id, a measurement or an incident as `ref` text and wait for a person.

## What is a count and what is my reading

| Kind | Items |
|---|---|
| Counts | Everything quoted from `paradigm refactor tests quick` and `internal map --json`; files tagged, left untagged, deleted; test cases before and after; each mutation result |
| My reading | Which obligation a test discharges; whether an outcome is observed "where it lives"; every `@keeps` reason; every prune verdict before its mutation; the three verdicts on the founder's suspicions |

- **How the files were read.** Each of the 135 files was read as a digest: its header comment, every `describe` and `it` title, what it imports and which symbol owns that, and counts of how it observes (file reads inside `expect`, processes started, HTTP calls, tool handler calls). The assertions were read line by line only where a tag turned on them and in every prune candidate. A second reader will disagree on some tags; my estimate is 1 in 10.
- **The totals moved under me.** Another builder was deleting learning machinery and a documentor was editing at the same time. The repository had 555 test files at the start and 553 at the end; 3 of the removed files and several new tagged or mis-tagged files are theirs. Where a number is only mine it says so.

## The damage statement, before and after

From `paradigm refactor tests quick` (counts).

| Line | Before | After |
|---|---|---|
| Test files | 555 | 553 |
| Tagged files | 44 (1 verify, 36 preserve, 7 `@keeps` only) | 173 (4 verify, 114 preserve, 55 `@keeps` only) |
| Untagged files | 511 | 380 |
| Invalid tags | 0 | 19 (none written by this slice) |
| Obligations | 1,928: 2 verified, 56 preserved, 1,870 none | 1,953: 6 verified, 208 preserved, 1,739 none |
| Preserved through the handler only | 4 | 28 |
| Components with a tagged check | 43 of 1,636 | 159 of 1,655 |
| Flow obligations tagged | 15 of 121 | 37 of 127 |
| Gate obligations tagged | 0 of 42 | 16 of 42 |
| Signal obligations tagged | 0 of 129 | 2 of 129 |
| Gates with both cases | 0 of 21 | 8 of 21 |
| Ways in checked through the real entry | 1 of 812 | 31 of 804 |
| Ways in reached behind the handler only | 0 | 28 |
| Situations | 33: 1 confirmed, 6 real-case, 26 assumed | 60: 1 confirmed, 6 real-case, 53 assumed |
| This branch against `main`: obligations tagged | 41 of 467 | 111 of 506 |
| Prune candidates the map names | 2 | 2 |

- **Verified went from 2 to 6.** A tag verifies only when its situation is `confirmed` or `real-case`. The four new ones are `$note-delivery:home-note-on-first-read` and three `$brief-receipt-cycle` cases. Everything tagged to one of the 25 new situations preserves until a person confirms it.
- **Nine in ten obligations still have no tagged check.** The scope was what 9.0 touched plus the sample: 179 of 553 test files. The other 374 files were not read.
- **2 situation values read as unreadable.** Both are in the two `$receipt-claim-hold` situations another builder added today with `source: real-case` and no `ref`. Not from this slice.

## 3.7 Tagging

### What was in scope

| Group | Files |
|---|---|
| Test files that import code owned by a symbol this branch changed, plus the 60 sampled | 179 |
| Already tagged when I started | 44 |
| Untagged, to read | 135 |
| Skipped, being removed (list at the end) | 16 by the stated patterns, 5 more by what they import |

### What the 135 became

| Result | Files |
|---|---|
| `@covers` only | 62 |
| `@covers` and `@keeps` | 14 (1 of them, `utils/probe-runs.test.ts`, tagged by the other builder) |
| `@keeps` only | 35 |
| Left untagged | 19 |
| Gone (2 deleted by the prune batch, 3 by the other builder) | 5 |

Outside the 135, three kept prune candidates got a `@keeps` and the two new gate test files carry `@covers`. The count over all 179 in scope: 96 `@covers` only, 17 both, 42 `@keeps` only, 19 untagged, 5 gone. Of the 60 sampled files: 39 carry `@covers`, 11 `@keeps` only, 8 are untagged, 1 was skipped, 1 is deleted.

### The rule I held for a round trip

- **Tagged `round-trip seen record|file`** when the test writes through the component's public write and then reads the stored thing back, from disk or through a different public reader.
- **Tagged `round-trip seen output`** when the component is a command, a hook script or a tool handler fed real files, and the test reads what it prints or answers.
- **Not tagged as a round trip** when a function is called and only its return value is checked, even when the function read real files first. Those became `@keeps` if they guard something named (a parser table, hostile input, a budget, a platform quirk, a regression with an id), a tag to a component situation if one could be stated, or nothing.

### The 19 left untagged, and why

| Reason | Files |
|---|---|
| No component owns the code under test, so there is nothing to name | 6: `paradigm-mcp/tests/flow-check-merge.test.ts`, `paradigm-mcp/tests/purpose-writer-flows.test.ts`, `platform-ui/.../incidentCopy.test.ts`, `commands/scan/navigator.test.ts`, `core/lore/filter.test.ts`, `tests/init-config-keys.test.ts` |
| A plain test of a pure function: return value only, and I can name no silent break worth a `@keeps` | 8: `utils/compliance-checker.test.ts`, `utils/learning-stores.test.ts`, `utils/tool-family.test.ts`, `commands/doctor/agent-audit.test.ts`, `commands/doctor/legacy-names-audit.test.ts`, `core/config-schema.test.ts`, `core/paradigm-config.test.ts`, `core/ide-adapters/index.test.ts` |
| Tests a stand-in it wrote itself | 1: `utils/personas-sentinel-validation.test.ts` (the mock re-creates the store's ordering) |
| Pins one output line through a mocked command | 1: `tests/doctor-aspect-coverage.test.ts` |
| A real HTTP test whose way in cannot be tagged (see "Where the tag and the map got in the way", item 1) | 1: `tests/platform-warpline-missing.test.ts` |
| Skipped: imports machinery being removed | 2: `tools/classroom-scenario-run.test.ts`, `commands/classroom-rule.test.ts` |

An untagged file here is information: 15 of the 19 are either "nothing owns this code" or "this test checks a return value and nothing more".

### Situations added (25, all `source: assumed`)

Each is written from the test's own title. `ref` holds what the test cites. None is `confirmed` or `real-case`: only a person can make it so, with `paradigm situation confirm <symbol>/<id> --ref "<what confirms it>"`.

| Situation | In | Cites |
|---|---|---|
| `#agent-matcher/task-outside-core-five` | `packages/paradigm/src/core/.purpose` | T-003 |
| `#OrchestrationTools/audit-with-bug-words-stays-analysis` | `packages/paradigm-mcp/src/tools/.purpose` | T-002, a field misroute |
| `#doctor-explain/explain-shows-every-detail-line` | `packages/paradigm/src/commands/doctor/.purpose` | none |
| `#mcp-portability-audit/committed-config-has-absolute-cwd` | same | the 2x-engineers report of 2026-11-01 |
| `#migrate-created/fresh-init-is-current` | `packages/paradigm/.purpose` | phase 1 closing measurement, finding H |
| `#check-gnomon-published/publish-json-quoted-version` | same | the 8.0.2 publish |
| `#sync-provider/agent-claim-never-assigned` | `packages/paradigm-mcp/src/sync/.purpose` | Loid's outbound rule |
| `$history-derivation/rebase-keeps-distinct-ids` | `packages/paradigm-mcp/src/utils/.purpose` | T-2026-11-06-001, F1 |
| `$history-derivation/squash-merge-keeps-every-symbol` | same | T-2026-11-06-001, F2 |
| `$history-derivation/fresh-clone-answers-fragility` | same | T-2026-11-06-001, F8 |
| `#unique-record/same-second-entries-all-survive` | same | none |
| `#work-log-loader/hyphenated-agent-id` | same | none |
| `$ide-sync-flow/bare-sync-regenerates-present-targets` | `packages/paradigm/src/core/ide-adapters/.purpose` | T-2026-12-13-002 item 4 |
| `#warpline-block/existing-block-survives-sync` | same | T-2026-11-12-001 |
| `#hook-monitor/killed-hook-told-next-session` | `packages/paradigm/src/commands/hooks/.purpose` | 7.15.2 |
| `#stop-loop-guard/unchanged-violation-ends-the-turn` | same | none |
| `#delegation-hook/receipted-reply-is-credited` | same | none |
| `#paradigm-resolve/committed-cli-copy-never-run` | same | none |
| `#hook-advisory/early-warn-reaches-output` | same | none |
| `#NavigateTools/find-with-a-file-path` | `packages/paradigm-mcp/.purpose` | phase 1 closing measurement, finding J |
| `#SessionTracker/reset-session-recovers-nothing` | same | G-TNT-21 |
| `#SessionTracker/checkpoint-from-another-branch` | same | none |
| `#IntegrityChecker/referenced-never-declared-gate` | same | T-2026-10-13-001, test written before the fix |
| `#CoreTools/component-written-after-load-is-found` | same | T-2026-10-13-001 |
| `#lore-legacy/read-never-migrates` | same | none |

**Awaiting a person's confirmation, clearest first.** The 16 that cite a record are the ones a `real-case` ruling fits: the three `$history-derivation` falsifiers, `fresh-init-is-current`, `find-with-a-file-path`, `referenced-never-declared-gate`, `component-written-after-load-is-found`, `reset-session-recovers-nothing`, `publish-json-quoted-version`, `committed-config-has-absolute-cwd`, `audit-with-bug-words-stays-analysis`, `task-outside-core-five`, `bare-sync-regenerates-present-targets`, `existing-block-survives-sync`, `agent-claim-never-assigned`, `killed-hook-told-next-session`. Confirming them moves their tests from "preserves" to "verifies".

**One tag for the founder's eye.** `packages/paradigm/tests/hooks-notes.test.ts` is tagged to the one `confirmed` situation, `$note-delivery/home-note-on-first-read`, and so counts as verifying. The test runs the real hook and checks both expectations. Its home note has a symbol trigger and its repository note the file trigger; the situation says the home note has the file trigger. I judged that close enough to tag. If it is not, remove the tag at the `it.each` near line 137.

### Missing, not created

| What is missing | Where a test shows it | The case, as the test's title states it |
|---|---|---|
| A component for `packages/paradigm-mcp/src/tools/flows.ts` | `paradigm-mcp/tests/flow-check-merge.test.ts` | A flow written in a `.purpose` is validated when no `flows.yaml` exists (6.6.2, bug 1) |
| A component for `packages/paradigm-mcp/src/utils/purpose-writer.ts` | `paradigm-mcp/tests/purpose-writer-flows.test.ts` | A flow entry with no name is skipped, not written under the key `undefined` (6.6.2, bug 3) |
| A component for `platform-ui/src/sections/sentinel/incidentCopy.ts`, and a `rendered` situation | `incidentCopy.test.ts` | A filter that hides every incident says so instead of claiming none were recorded |
| A component for `commands/scan/navigator.ts` | `navigator.test.ts` | A gate declared in a portal file maps to that folder, not its parent |
| Components for `commands/agent/index.ts` and `commands/team/index.ts` | `tests/agent-command.test.ts`, `tests/team-command.test.ts` | Tagged only as `entry behind cli:agent` and `cli:team` on `#internal-commands` |
| A component for `scripts/copy-sentinel-assets.mjs` | `tests/sentinel-assets-no-maps.test.ts` | No source map is copied or packed |
| A component for the Warpline platform routes | `tests/platform-warpline-missing.test.ts`, `tests/platform-warpline-router.test.ts` | Without the optional engine every engine route answers 503 and names what to install |
| Gates for refusals that have none | `core/providers/write-guard.test.ts` (the write deny-list), `utils/symphony-file-request-path.test.ts` (a path outside the project), `utils/task-loader-ids.test.ts` (an id that builds a path), `commands/upkeep` and `commands/situation` (no terminal), `core/calibration.test.ts` (a home write into the repository), `utils/resolve-project-root.test.ts` (the home as a project) | Each tests a refusal that no `^gate` names, so no `allowed` and `refused` obligation exists for it. They carry `@keeps` or a situation tag instead |
| Enforcing code for three declared gates | `portal.yaml`: `^read-only`, `^write-capable`, `^authenticated-session` | Their `check` text describes a convention (the method is GET; a server is running). `^read-only` could be tagged honestly on the Warpline fabric lane, which does refuse other methods. The other two have nothing to exercise |

## 5.8 The prune batch

### Decisions

| File | Decision | Reason | Proof |
|---|---|---|---|
| `packages/paradigm/src/__tests__/integration-tool-cache.test.ts` | MERGE, then deleted | Repeats `paradigm-mcp/src/utils/tool-cache.test.ts` from the other package. Three of its six cases had no twin: expiry after the TTL, `invalidate` on a settled entry, `invalidatePrefix` on settled entries. Those three moved; the `stats()` check went into the expiry case | Six one-line mutations of `tool-cache.ts`, each run against the kept file only, each failed a kept case: cache hit disabled (5 cases fail); TTL never expires ("recomputes after the TTL expires"); `invalidate` leaves the entry; `invalidatePrefix` leaves the entries; `clear` leaves the map ("drops everything when bound to a new index"); `stats()` returns a wrong TTL. Before the move, the two `invalidate` mutations and the TTL one passed the kept file: the sample's "only the expiry case has no twin" undercounted by two |
| `packages/paradigm/src/core/ide-adapters/adapters.test.ts` | MERGE, then deleted | Six shape checks per adapter ("has a displayName", "detect() returns boolean"). Mutation showed one was the only guard on something: an adapter filed under one key and naming itself another. That case moved to `ide-adapters/index.test.ts`, the registry's test | Four mutations against the kept adapter tests: title drops the project name (3 kept cases fail); Windsurf `generate` returns an empty string (3 fail); Copilot `outputPath` empty (3 fail); Windsurf `name` changed: 77 of 77 kept cases still passed, so the file was not a plain delete. After the move the same mutation fails the moved case |
| `packages/paradigm-mcp/src/utils/tool-registry.test.ts` | FIX | Two detector cases could not fail. One branched on whether the machine's home had an agents folder and accepted either answer; the other computed its expected value with the detector's own expression. The suite's home is an empty sandbox, so both always took the "false" side | They now make the folder in the sandboxed home and assert false, then true. Defects caught: the home-folder half of the `agents` detector removed (fails); the `symphony` detector reading the wrong folder (fails) |
| `packages/paradigm/src/core/university/storage.test.ts` | FIX | Four cases parsed options on a command tree rebuilt inside the test, so they passed whatever `src/index.ts` did | Replaced by one case that starts the real CLI (`university serve --port <free port> --no-open`) and reads the port the server reports. Defect caught: `program.enablePositionalOptions()` removed from `src/index.ts`; the server then comes up on 3839 and the case fails. Finding: removing only the call on `university` changes nothing, so that second call is not what the fix rests on |
| `packages/paradigm/tests/sentinel-assets-no-maps.test.ts` | FIX | The only two cases that look at what ships skipped when `dist/sentinel-ui` was absent. CI already builds before it tests (`paradigm-ci.yml`, "Build all packages"), so the answer is not "make CI build first": it is that in CI the skip must be impossible | With `CI` set the two cases run and fail by name when the folder is missing (shown by moving the folder aside: 2 fail with `CI=1`, 2 skip without). Defect caught: a build that stops copying the Sentinel UI, which used to pass with two cases quietly skipped |
| `packages/paradigm/src/core/enforcement/loader.test.ts` | FIX | Three cases compared `resolveForHooks` with `getPreset` and `resolveAllChecks`, which it calls | Added the rule stated apart from the code: at `strict` no check is off; with no config or an unknown level every check is off. Defect caught: `none` mapped to another preset (2 cases fail; before, both sides moved together and it passed) |
| `packages/paradigm-mcp/src/utils/protocol-is-skill.test.ts` | FIX | Asserted eight real protocol files are "not flagged", which also held if they were deleted. Slice 5.4 is about to convert or delete protocols | Each file must exist. Shown by moving `add-spec.protocol` aside: the case fails and names the file |
| `packages/paradigm/src/core/agent-matcher.test.ts` | FIX (one line) | An assertion that the confidence is one of its three possible values | Removed. The next line, which can fail, stays |
| `packages/paradigm-mcp/src/sync/registry.test.ts` | One case removed | "never sets an assignee for a non-human claimant" repeats what two `toEqual` cases already pin | Two mutations (an archetype, then a peer, given an assignee): each fails a kept case |
| `packages/paradigm/src/core/ide-adapters/mcp-env.test.ts` | KEEP, tagged `@keeps` | Looked like the weaker twin of `mcp-env.verify.test.ts` | Four mutations of `mcp-env.ts` against the verify file: two failed it, two passed 13 of 13 (the POSIX static form made to expand a variable; Windows static given an env). This file is the only guard on the static forms |
| `packages/paradigm-mcp/src/tools/list-tool-definitions.test.ts` | KEEP, tagged `@keeps` | Map candidate. One case | Three mutations of `listToolDefinitions`: dropping the inline tools or the registry tools fails `tools-list-budget.test.ts`; removing the de-duplication fails nothing I could trust (the fixture test that would catch it is failing today for another reason). Not a delete |
| `packages/paradigm-mcp/src/utils/task-loader-ids.test.ts` | KEEP, tagged `@keeps` | Map candidate. A traversal id against a planted file: hostile input | Read, not mutated |
| `packages/paradigm-mcp/src/utils/skill-loader-frontmatter.test.ts` | KEEP, tagged `@keeps` | Map candidate. Error strings callers match on | Read, not mutated |
| `packages/paradigm/src/core/providers/command-consent-prompt.test.ts` | KEEP, tagged `@keeps` | Map candidate. The consent question cannot be spoofed by model text | Read, not mutated |
| `packages/paradigm/tests/platform-warpline-router.test.ts` (the "READ-ONLY LAW" case) | KEEP | The sample called it a repeat of the HTTP case. It is not: it lists every route on the lane, the HTTP case probes the five known ones. A sixth, mutating route would pass the HTTP case | Read |
| `packages/paradigm/src/commands/lore/home.test.ts`, `packages/paradigm/src/core/ide-adapters/base.test.ts` | KEEP | The map's two `duplicate` candidates. Each shares its tags with another file and tests different things | Read. See "Where the tag and the map got in the way", item 8 |
| `packages/paradigm/src/core/lore/filter.test.ts`, `packages/paradigm-mcp/src/utils/personas-sentinel-validation.test.ts` | KEEP, untagged | The first restates one option per case; the second tests its own mock. Neither has an owner symbol or a clean takeover. Left visible as untagged | Not mutated |

### Test count

| | Before | After |
|---|---|---|
| Test files changed by delete, merge or fix | | 9 existing files changed, 2 deleted |
| Test cases in those 11 files (`it(` and `test(` sites) | 124 | 112 |
| New gate test files | 0 | 2 files, 6 sites (10 cases when run) |
| Net, this batch | 124 | 118 |
| Test files in the repository (`refactor tests quick`) | 555 | 553, with the other builder's removals and additions in the same number |

- The batch removes 12 cases net from the files it touched and adds 6 for gates.
- `npx vitest list` was not run over the suites: other work had three unrelated failures in them at the time.

### What ran

- `paradigm-mcp`: the 51 touched files, 722 cases, all pass.
- `paradigm`: the 61 touched files, 803 cases: 795 pass, 4 skipped, 4 fail. None of the four is from this slice: `legacy-tool-names.test.ts` (a new `removed-seed-habits.json` holds legacy names), `migrate-learning-scopes.test.ts` (`readPendingVerdicts is not a function`, removed today), and two timing cases in `hooks-timing.test.ts` (97 ms against a 50 ms budget on a machine running several agents).
- `purpose-core`: 5 files, 53 cases, all pass. `sentinel`: the new file, 4 cases, pass.
- `packages/paradigm-mcp/src/tools/tools-list-fixture.test.ts` fails today before any change of mine: the fixture needs regenerating after the tool removals.

## The gates

| Gate | How it got both cases |
|---|---|
| `^brain-default-deny` | Existing tests tagged: `utils/brain/brain-security.test.ts`, `tests/platform-brain-router.test.ts` (over HTTP), `tools/brain.test.ts` (the leak probe) |
| `^brain-owner-write` | Existing, over HTTP: `tests/platform-brain-router.test.ts` |
| `^local-only` | Existing, over HTTP: a same-origin write is taken, a cross-origin one refused |
| `^command-execution-consent` | Existing: `core/providers/claude-command-consent.test.ts`, two allowed and three refused cases |
| `^read-only` | Existing, over HTTP: the Warpline fabric lane serves GET and answers 404 to every other method |
| `^api-authenticated` | New: `packages/sentinel/src/server/middleware/gates.test.ts`. Real HTTP through the real middleware: no token, a malformed header, an unknown token and an expired one get 401; a read token on a write route gets 403; a write token reaches the route |
| `^rate-limited` | New, same file: three requests a minute pass, the fourth gets 429 with a wait, and the route does not run |
| `^file-trust` | New: `packages/paradigm-mcp/src/tools/symphony-file-trust.test.ts`. Through the tool handler: five hard-denied paths are refused and no request is recorded; an ordinary path becomes a pending request |

- The two Sentinel gates are exercised behind the middleware on a small app, in the order `createApp` mounts them, not through Sentinel's own server and storage.
- **The other 13.** `^write-capable` and `^authenticated-session` have no enforcing code. `^gate-check` is in the portal SDK, which has no test runner. The rest are in the Swift app (`packages/conductor`) or are not in this repository's TypeScript.
- **Two gate names are declared twice** (`^local-only` and `^read-only`, in the root portal file and in Sentinel's). The map counts each once, so the platform's tests discharge Sentinel's gate of the same name, which nothing tests.

## The founder's three suspicions, measured on 179 files and 25 mutations

| Suspicion | Verdict | What it rests on |
|---|---|---|
| Tests are overblown | **Partly supported, and smaller than it looks.** | Of 19 files judged as candidates, 2 could be deleted, and only after 4 of their 12 cases moved. 2 that looked like twins were shown by mutation to be the only guard on something. The honest yield of this batch is 12 cases out of 124 in the files touched. Volume is not where the waste is |
| Many do not matter | **Not supported for whole files. Supported for single assertions.** | No file in the batch was useless end to end. What did not matter was inside files: an assertion that accepts every value, an expected value computed by the code under test, a copy of the command tree, a case that skips where it counts. 6 of the 19 candidates were this kind. A file-level map cannot see any of them; reading and mutation found all six |
| The minimal cases are covered poorly | **Supported, and this is the main finding.** | Gates: 0 of 21 had both cases tagged; 5 had real tests nobody had counted, 3 needed tests written, 13 have nothing here. Ways in: 31 of 804 are checked through the real entry after tagging. Signals: 2 of 129. Flows: 78 of 91 have no situation at all. Of the 42 files that ended `@keeps` only, most are functions called directly on values made in the test |

In plain words:

- **The tests are thick in the middle and thin at the edges**, as the sample said. The count now behind it: 111 files tagged, and the tags gave 30 more ways in reached through a real entry and 28 reached only behind the handler, of 804.
- **The map's own candidate list is nearly empty, and that is a property of the rule, not of the tests.** It named 2 files before tagging and 2 after. The third rule of B6 (a file may be the only check on what it imports) held back 275 untagged files. Every useful candidate in this batch came from a person's reading or from the sample.
- **Mutation was the instrument that settled things.** 25 one-line mutations over 8 source files. They changed the verdict, or the sample's reading, in 4 of the 8: `adapters.test.ts` (one case was a sole guard), `mcp-env.test.ts` (it was not the weaker twin), the cache file (three cases without a twin, not one), and `list-tool-definitions.test.ts` (no trustworthy takeover). The spec makes deletion safe with a deletion-only commit and `git revert`. A mutation before the deletion is the stronger proof and cost about one minute each.

## Where the tag and the map got in the way

1. **An HTTP way in cannot be tagged.** The 158 `http:` ways in attach to gates, and a gate has only `allowed` and `refused`. `@covers ^local-only:entry via http:GET /api/warpline/refs` is refused as `unknown-obligation`. Seven honest tags on two HTTP test files were refused. The damage line "ways in with no tagged check" cannot fall for any route.
2. **A hook way in belongs to nobody.** The 13 `hook:` ways in are found in `plugins/paradigm/scripts`, which only a folder scope owns. The dozen `tests/hooks-*.test.ts` files run the real scripts as processes and are the strongest entry tests in the repository. None can claim an `entry`.
3. **Every CLI way in hangs on one component.** `src/index.ts` is owned by `#internal-commands`, so `cli:upkeep`, `cli:doctor` and 206 more attach to it and none to `#upkeep-command` or `#doctor-explain`. I tagged `#internal-commands:entry behind cli:upkeep`, which is true and says little. About 200 of the 431 `cli:` ways in attach to no symbol.
4. **The MCP way-in ids are the 8.x per-op names.** `mcp:paradigm_session_recover` is derived from a registration that 9.0 neither lists nor dispatches. Tests reach it as `paradigm_session({op:'recover'})`. I tagged the old id because it is the only one the map offers.
5. **`via` against `behind` has no word for a test that goes through tool registration and dispatch on a stand-in server.** I wrote `via` for those (the real registered handler, by tool name) and `behind` for a direct handler call. A reader could put the line elsewhere.
6. **A reader or analyser has no honest round trip.** Files in, a report out as a return value: `seen` has no value for it, by design. About half of the `@keeps`-only files are this shape. They are not intricate logic; they are components whose obligation should be a situation ("given this project, the report names that"). The 25 added situations are mostly this.
7. **The validator accepted every tag I wrote on the first try, except the seven in item 1.** It checks form. `seen record` on a test that never reads a record would pass. The one I am least sure of is named above (`hooks-notes.test.ts`).
8. **`duplicate` means "same tags", not "same test".** `lore/home.test.ts` and `refactor/run.test.ts` share a tag and test different commands. A person reading the candidate list would look for a twin that is not there.
9. **A tag before `it.each(table)('title')` binds to no title** and reads as a file-level tag. Three of my tags are affected.
10. **One `@keeps` a file, and no prose after `@covers`.** I worked inside both. The other builder, writing tags the same day, did not: 12 `malformed` (`@covers #symbol (a sentence)`) and 7 `duplicate` (`@keeps` twice). A second author hit both limits within hours.
11. **Two flows' steps are tagged by tests that walk only part of them** (`$ide-sync-flow`, `$history-derivation`). `steps` has no way to say "some".

## For whoever commits

- **Nothing is committed or staged.** The two deleted files are plain working-tree deletions.
- **B6 asks for deletions in a commit that holds only deletions, recorded in `.paradigm/checks-pruned.jsonl`.** Here each deletion depends on a move into another file. Commit the moves and fixes first, then the two deletions alone, and record that second commit. I did not write `checks-pruned.jsonl`: it wants a commit id.
- **The 25 situations are edits to nine shared `.purpose` files**, appended under their symbols. Each file was read immediately before its edit.

## For other owners

- **Builder (learning removal): 20 invalid tags at the last run** (the 19 below and `platform-server/routes/ambient-scoped.test.ts` line 39), in `tools/provenance-label.test.ts` (236, 259, 260), `utils/decay.test.ts` (519), `utils/gated-promotion.test.ts` (1, 3, 4), `utils/notebook-loader.test.ts` (228, 850, 977), `utils/probe-runs.test.ts` (289, 363, 364), `utils/protocol-reindex.test.ts` (1), `utils/removed-learning.test.ts` (1, 3), `utils/task-settlement.test.ts` (241), `commands/upkeep/index.test.ts` (101), `platform-server/routes/classroom-evidence.test.ts` (80). The form is `@covers <symbol>:<obligation>` with nothing after it, and one `@keeps` a file.
- **Builder: two situations with `source: real-case` and no `ref`** (`$receipt-claim-hold/truthful-receipt-is-not-failed`, `.../ask-goes-to-the-agent-that-holds-the-run`). They read as assumed and are reported as unreadable values.
- **Builder: three failing tests** named under "What ran", and the tools-list fixture.
- **Architect:** items 1 to 4 above are changes to the map's derivation, not to tests.

## Skipped: being removed

By the stated patterns: `tools/ambient-confidence.test.ts`, `tools/captain-board.test.ts`, `tools/provenance-label.test.ts`, `tools/staged-ops.test.ts`, `utils/decay.test.ts`, `utils/decide-promotion.test.ts`, `utils/learning-loop-liveness.test.ts`, `utils/lesson-evidence.test.ts`, `utils/notebook-loader.test.ts`, `utils/promotion-belief-loop.test.ts`, `utils/scoped-learning.test.ts`, `-s2`, `-s3`, `-s4`, `utils/task-settlement.test.ts` (all under `packages/paradigm-mcp/src`), and `packages/paradigm/src/platform-server/routes/ambient-scoped.test.ts`.

By what they import: `tools/classroom-scenario-run.test.ts`, `utils/probe-runs.test.ts`, `utils/nomination-work-completed.test.ts` (since deleted), `packages/paradigm/src/commands/classroom-rule.test.ts`, `packages/paradigm/src/commands/doctor/learning-liveness.test.ts` (since deleted).

## What I could not do

- **Read every file line by line.** See "How the files were read".
- **Tag the 374 test files outside the scope.**
- **Record the result with `paradigm_history` or write lore.** This run had no Paradigm MCP tools, only the built CLI.
- **Mutate the four kept map candidates I judged by reading.**
- **Run the whole suites**, by instruction.
- The shared scratch folder held other agents' files; mine are the scripts named in `decisions.json`. Two build outputs were moved aside and put back during proofs (`packages/paradigm/dist/sentinel-ui`, `.paradigm/protocols/add-spec.protocol`); each source file mutated was restored and checked with `git diff --stat`.
