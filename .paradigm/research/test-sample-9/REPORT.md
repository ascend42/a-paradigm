# What this repository's tests are: a sample of 60

Slice 3.0 of Paradigm 9.0. Drawn and read 2026-12-23 on `feat/paradigm-9`. Read-only: no test was edited, tagged, deleted or run.

Files beside this one: `sample.json` (the list, how to re-draw it, every file's record, the computed counts) and `blind-check.md`.

## The short answer

- **The stop condition is not triggered.** 54 of 60 sampled files (9 in 10) can be tied to an obligation, 45 today and 9 after a symbol or a situation is added. The condition was "fewer than 1 in 10".
- **Few tests are deletable.** 1 file of 60 and 55 of 666 test cases (8%) are prune candidates. 21 of those 55 sit in two files.
- **About a third of expected answers restate the code** (208 of 666 cases, by my reading). About half come from a stated rule, about one in seven from a real case.
- **The thin spots are the ways in and what a person sees.** No sampled test renders a screen. No sampled test starts the `paradigm` program. 34 of 60 exercise no way in at all. 18 of 60 look only at a function's return value.
- **One caution on the headline.** 26 of the 45 "taggable now" files rest on the component `round-trip` obligation alone, and that obligation stretches. Read loosely it covers 57 of 60 files, which means it would stop telling tests apart.

## What is a count and what is my reading

| Kind | Items |
|---|---|
| Counts | Population size, sample size, strata, test cases per file, which symbols exist, which gates a file names, skipped cases, the blind agreement |
| My reading | Each file's class, where its expected answers come from (rough shares per file), what it observes, which cases are prune candidates, the defect each would catch |

- The ranges given are rough 95% ranges for a sample of 60 from 265. They cover sampling only. They do not cover a second reader classifying differently, which is the larger uncertainty.
- Nothing here says anything about other projects. This is the framework's own repository, reviewed heavily; it is likely a best case.

## The population and the draw

- **Population: 265 test files** in `packages/paradigm` and `packages/paradigm-mcp` (264 `.test.ts` and one `.mjs`), holding 2,996 test cases by pattern count. The spec says 254; the list has grown.
- Listed with `git ls-files`, kept where `isTestPath` (`packages/paradigm-mcp/src/utils/test-path.ts`) is true, minus two `.purpose` files that sit in `tests/` folders.
- **Strata:** package, and whether the file starts a process (it imports `child_process`: a shell, a hook script, git) or not.

| Stratum | Population | Sampled |
|---|---|---|
| paradigm-mcp, in-process | 108 | 24 |
| paradigm, in-process | 107 | 24 |
| paradigm, starts a process | 42 | 10 |
| paradigm-mcp, starts a process | 8 | 2 |

- **Rule:** sort each stratum by path; step = stratum size / quota, not rounded; offset = step / 2; take index `floor(offset + i * step)`, counting from 0. `sample.json` holds the indices.
- **The 60 files hold 666 test cases** (written `it(` and `test(` sites; a loop that registers several counts once).

## What counts as each class

The spec gives a component one obligation, `round-trip`, in the words "what goes in comes back". I had to fix what that means before classifying:

- **(a) Taggable now.** A symbol exists, and the test either checks a gate's allowed and refused cases, walks a flow's steps, drives a way in, or feeds the component what it receives in use (files on disk, a stored record, a request, a process) and reads the result where its users read it.
- **(b) Taggable after.** A pure function called on values made up in the test, which pins a real case that could be written as a situation, or a file no symbol names.
- **(c) Keeps.** Pure logic with branches worth guarding, which no obligation would name.
- **(d) Prune candidate.** Restates the code, repeats another test, tests a stand-in, or cannot fail.

A file gets the class of most of its cases. Prune candidates inside a useful file are counted separately.

## Class shares

| Class | Files | Share | Rough range | Test cases | Share |
|---|---|---|---|---|---|
| (a) Taggable now | 45 | 75% | 64 to 83% | 507 | 76% |
| (b) Taggable after | 9 | 15% | 9 to 25% | 47 | 7% |
| (c) Keeps | 5 | 8% | 4 to 17% | 57 | 9% |
| (d) Prune candidate | 1 | 2% | 1 to 8% | 55 | 8% |

- Case counts move each file's prune candidates into (d) and leave the rest in the file's class.
- **By stratum:** all 12 files that start a process are (a), with 2 prune candidates in 100 cases. The 48 in-process files are 33 (a), 9 (b), 5 (c), 1 (d), with 53 prune candidates in 566 cases.

### How much of (a) rests on the stretchy obligation

| What the (a) file discharges | Files |
|---|---|
| A declared gate, allowed and refused | 4 |
| A flow it names, or a real way in (HTTP server, hook script, a started process, the registered tool handler), not already counted | 15 |
| Component `round-trip` only | 26 |

- If any test of a component that has a symbol counted as `round-trip`, (a) would be 57 of 60 and the class would say nothing.
- If `round-trip` were dropped, as the redirect in section J describes, 19 files would still tie today to a gate, a flow or a real way in.

## Where the expected answers come from

Rough share per file, weighted by its number of cases.

| Source | Cases | Share | Files where it is the majority |
|---|---|---|---|
| A stated rule (a spec section, a decision or task id, a security finding, a written contract) | 356 | 53% | 30 |
| The code restated (exact output fragments, tables, constants, a snapshot, a value from the same function) | 208 | 31% | 12 |
| A real case (a regression with an id, a captured input, a real incident) | 98 | 15% | 13 |
| Cannot tell | 4 | 1% | 1 |

4 files have no majority.

- **So about 68% rule or real case against 31% restated.** This is the softest number in the report. A header that cites a decision id tells me a rule existed; it does not tell me the test's values were written from the rule instead of from the code.
- Only one file says its test was written before the fix (`integrity-checker.test.ts`, T-2026-10-13-001). One more states falsifiers in advance (`history-from-git.test.ts`, F1 to F8).
- The restated share is highest in the command coverage files: `team-command.test.ts` (about 85%), `agent-command.test.ts` (75%), `tool-registry.test.ts` (95%), `lore/filter.test.ts` (95%).

## What the tests observe

A file can observe more than one thing.

| Observed | Files of 60 |
|---|---|
| A function's return value | 35 |
| Only a return value, nothing else | 18 |
| A stored record or file | 32 |
| Program output or exit status | 27 |
| Something a person would read, delivered the real way (printed text, a hook's line, an error body, a generated document on disk) | 16 |
| A rendered screen | 0 |
| A declared gate's allowed and refused cases | 4 |
| A refusal of any kind | 15 |
| A side effect or history line | 7 |

How the code under test is entered:

| Entry | Files |
|---|---|
| No way in: functions called directly | 34 |
| The tool handler or command function called directly, skipping registration and argument parsing | 14 |
| The real entry: HTTP server 3, hook script 3, started process 4, registered tool handler 2 | 12 |

- **No sampled test starts the `paradigm` program.** The 8 command tests call the command function.
- The 3 hook tests run the real hook scripts with a stand-in `paradigm` on the PATH that prints fixed JSON. The hook's reading of the real CLI's output is not exercised in them. This is the shape of the 8.5 baseline-script failure.

## Obligations with no check, for the symbols these tests are about

The sample names 66 distinct components and flows.

- **Gates: 4 touched, 0 missing a case.** `^brain-default-deny`, `^brain-owner-write`, `^local-only` and `^command-execution-consent` are each tested allowed and refused. The root portal file declares 4 more that no sampled file touches; the sample cannot say whether they are tested.
- **Refusals with no gate symbol: 11 files.** They test a refusal (a path that leaves the folder, a write into the wrong home, a promotion with no human ruling, a publish with a missing dependency) that no gate names, so no `allowed` and `refused` obligation can be derived for it.
- **Signals: 3 declared on touched symbols, 0 observed.** `!orchestration-started`, `!orchestration-completed`, `!oracle-record-appended`. Another test outside the sample may observe them.
- **Flows: 6 named.** 1 has situations (`$relay-flag`, 2 of them). By my reading 2 are walked in order by a sampled test (`$history-derivation`, `$relay-flag`), 2 in part (`$handoff-roundtrip`, `$ide-sync-flow`), 1 only at function level (`$agent-orchestration-flow`), and 1 records no steps (`$migrate-state`).
- **Ways in:** see the table above. 48 of 60 files do not go through a real entry.

## The 10 clearest prune candidates

All paths are under `packages/`.

1. `paradigm/src/__tests__/integration-tool-cache.test.ts` (the file): repeats `paradigm-mcp/src/utils/tool-cache.test.ts` from the other package. Its expiry case (L24) has no obvious twin and should move, not go.
2. `paradigm-mcp/src/utils/tool-registry.test.ts` L356: branches on whether the machine's home has an agents folder and accepts either answer. It cannot fail.
3. Same file, L371: computes the expected answer with the same expression the code uses.
4. Same file, L325-419, 12 more cases: each restates one existence check; the true side is already pinned by the tools-list fixture.
5. `paradigm/src/core/university/storage.test.ts` L332-355, 4 cases: run the option-parser library on a command tree built inside the test. They pass whatever the real CLI does.
6. `paradigm/src/core/agent-matcher.test.ts` L88: a weaker repeat of L63-80. The assertion at L127 accepts every possible value.
7. `paradigm-mcp/src/tools/orchestration-native-subagent.test.ts` L63 and L73: repeat the loops at L46 and L55.
8. `paradigm-mcp/src/sync/registry.test.ts` L81: the equality checks at L67 and L72 already prove it.
9. `paradigm/tests/platform-warpline-router.test.ts` L139: reads the router's internal list; L150 proves the same thing over HTTP.
10. `paradigm-mcp/src/utils/task-loader.test.ts` L347 and L357: restate the transition table line for line.

## The 10 clearest "this test is doing real work"

1. `paradigm/src/commands/history/history-from-git.test.ts`: eight falsifiers written for a task, run with real git and the installed hooks.
2. `paradigm/tests/platform-brain-router.test.ts` L305: over 100 probe queries against a corpus built apart from the router; gates refused and allowed over HTTP.
3. `paradigm-mcp/src/utils/decay.test.ts` L279: the spec's own guard, that time alone never marks a certification survived.
4. `paradigm-mcp/src/utils/safe-git.test.ts` L54: a file name that would run two commands if it ever reached a shell.
5. `paradigm/tests/check-gnomon-published.test.ts` L46: the real publish incident, the real script, the exit status.
6. `paradigm/src/core/providers/claude-command-consent.test.ts` L58: a declared gate, both cases, with the log line.
7. `paradigm-mcp/src/utils/integrity-checker.test.ts` L61: written before the fix.
8. `paradigm-mcp/src/utils/relay.test.ts` L107: replays real agent replies from the phase 1 measurement.
9. `paradigm/src/commands/compliance.test.ts` L170: this repository's own two blocking habits, shown able to block.
10. `paradigm/tests/hooks-monitor.test.ts` L91 and L121: a hook killed by the host is reported to the next session, and forged records cannot put text there.

## Duplicates: clusters asserting the same thing

- **The cache:** `integration-tool-cache.test.ts` against `tool-cache.test.ts` in the other package.
- **Feature detection:** `tool-registry.test.ts` L323-419 against the tools-list fixture, and `university-tools-v711.test.ts` L55 against the same fixture.
- **Secret detector strings:** `brain-security.test.ts` L129-139 against `brain-hardening.test.ts` L85-99 (the same literals).
- **The permission-widening note:** `legacy-tool-names.test.ts` L100-126 and `doctor-legacy-permissions.test.ts` L16 assert the same sentence, through two different entries. Partial; keep both.
- **Session recovery text:** `auto-recovery-off.test.ts` L96 and L112 and `recovery-banner.test.ts` L96. Partial.
- **Inside one file:** items 6 to 9 above, plus `scoped-learning.test.ts` L380 under L385 and `classify-task-local.test.ts` L40 inside L90.

I looked for twins only among the sample and by file name. Duplicates between a sampled file and an unsampled one are undercounted.

## Tests that pass while measuring nothing, or less than they say

The same kinds as section 4 of the verification discussion, found in the sample:

- **Two cases skipped on a named fault since 2026-04-27.** `active-remediations.test.ts` L56 and L75 are `it.skip`, citing BUG-V6.1-EXPIRES-AT. The comparison the comment describes is still at `packages/paradigm/src/commands/internal/active-remediations.ts:92`. A one-line check here: an unquoted timestamp in YAML loads as a date, and the comparison against a string is then false, so that entry never expires; a quoted one compares correctly. I did not trace whether every writer quotes it.
- **Expected answer taken from the machine or the code:** `tool-registry.test.ts` L356 and L371; `enforcement/loader.test.ts` L32, L40 and L65.
- **A stand-in written by the test:** `personas-sentinel-validation.test.ts` re-creates the store's ordering in its mock; `university/storage.test.ts` L301-355 re-creates the command tree.
- **Cases that do not run on a fresh checkout:** `sentinel-assets-no-maps.test.ts` L107 and L114 skip when nothing is built. They are the only two that look at what ships.
- **Passes if the input disappears:** `protocol-is-skill.test.ts` L33-42 asserts eight real files are not flagged, and would pass if they were deleted.
- **Will need editing as 9.0 proceeds:** `legacy-deprecation.test.ts` pins a notice saying old names go in 9.0; `migrate.test.ts` L244 asserts no 9.x step is registered.

## The stop condition

- **Stated:** "fewer than 1 in 10 sampled tests can be tied to any obligation even after adding the symbol".
- **Count: 54 of 60 files (90%, rough range 81 to 94%), 554 of 666 cases (83%).** Not triggered.
- Under the strictest reading I can defend, counting only gates, named flows and real ways in, 19 files tie today and the 9 in (b) would follow: 28 of 60. Still well above 1 in 10.
- **Do most tests need a situation nobody can state? No.** 9 files need a symbol or a situation. For each I could write the situation in one sentence from the test's own title or header; they are in `sample.json`. 3 of the 9 also need a component that does not exist (`tools/flows.ts`, `purpose-writer.ts`, `incidentCopy.ts`).
- **What the sample does say about phase 3:** the tag will be easy to place and weak in meaning unless `round-trip` is defined narrowly. The worklist items worth more than tags are the 11 refusals with no gate symbol and the 5 flows with no situation.

## The founder's suspicion, on this evidence

| Part | Verdict | Counts |
|---|---|---|
| Tests are overblown | **Partly supported** | 8% of cases are prune candidates (55 of 666), in 22 of 60 files, and 21 of the 55 are in two files. 1 whole file of 60 is a duplicate. Separately, 31% of cases take their expected answer from the code, and 12 files do so for most of their cases. |
| Many do not matter | **Not supported here** | 54 of 60 files tie to an obligation. I could name a concrete defect each of the 60 would catch (for the one prune-candidate file, only through one of its six cases). |
| The minimal cases are covered poorly | **Partly supported** | Good: all 4 gates touched have both cases. Poor: 0 of 60 render a screen; 0 start the real program; 34 use no way in; 16 observe what a person reads; 0 of 3 declared signals observed; 5 of 6 flows have no situation; 11 refusals have no gate to hang an obligation on. |

In plain words:

- The volume is not mostly waste. Deleting every candidate found here would remove about 1 case in 12.
- The weakness is direction, not size. The tests are thick where a function can be called directly and thin at the edges a person or an agent touches.
- "Do not matter" and "preserve" are different. About a third of cases would not catch a wrong design, only a later change. They still matter as guards; they should not be counted as proof the thing does its job.

## What I could not judge

- **18 of the 60 files were skimmed** (header, every test title and every assertion line), not read line by line. They are marked `skim` in `sample.json`. Their prune counts are the least reliable.
- **The code under test was not read for every file.** I read it where a class turned on it (the remediation expiry, the cache twin, the CLI's parser setting, the `.purpose` entries for every symbol named). For the rest, the class rests on the test and its symbol's description.
- **I ran no test.** "Would fail for this defect" is a reading of the assertions, not the result of breaking the code and watching.
- Whether a printed line in a test is the visible form of a declared signal.
- Whether `#navigator-generator` names `commands/scan/navigator.ts`.
- Twins outside the sample.
- How any of this carries to other projects.

## Blind check

14 of 15 agreed. It is a self-consistency check by one reader and is weaker than an independent reviewer. Detail in `blind-check.md`.
