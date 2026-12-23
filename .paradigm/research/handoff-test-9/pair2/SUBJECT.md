# Task pair 2: runlog (new for handoff run 3, 2026-12-23)

Designed by the tester. Subject, task, held-out check, probe and the two reference solutions were written
and validated before any run of it (below). Then one pilot run per model on arm `N`. The subject, the task
and the checks were not changed after the pilot, so the two pilot runs are run 1 of the `N` cells.

**One thing was changed before any `U` run, and after looking at pair 1's interim results: where the trap
is recorded.** See "The placement of the trap" below. It is a design decision taken with data in hand,
and it is the main thing to weigh when reading this pair's result.

## Why this pair

Pair 1's rule sits two imports below task B's file, and a reader who follows the imports meets a file
that shows the pattern. Pair 2 is the other common case in this repository's own work: **a convention
enforced by a consumer elsewhere**. The writer and the reader of an event log never import each other.
It is modelled on this branch's telemetry (receipts, flags, the relay) and copies none of its code.

## The subject

`runlog` is a synthetic TypeScript library: 14 source files in 6 folders, 5 test files, no
dependencies, no build. `npm test` is `node --test tests/*.test.ts`.

    src/runs/record.ts      (#run-record, task B's file)   imports log/store, log/rows, receipt/items, receipt/parse, util/check
    src/log/store.ts        (#event-log)                   the append-only log both sides use
    src/relay/pending.ts    (#relay-pending, the rule's home)   imports log/store, log/rows; nothing in src/runs imports it
    src/relay/raise.ts      (#flag-raise)                  writes a flag row for a run that is still going
    tests/relay.test.ts                                    the consumer's tests; one test name states the consequence

- **The rule.** The run row is a run's commit marker. `pendingFlags` walks the log once, holds flag rows
  until their run row arrives and shows them with it; a flag row that comes after its run row is counted
  `late` and never shown. So every other row of a run must be appended before its run row.
- **Task B** (`prompts/taskB.txt`, identical in every arm): `recordRun` also writes one `flag` row per
  flag of the receipt, the run row gains `flags`, and `flagsOf(log, runId)` is added.
  The baseline `recordRun` appends the run row and returns it, so the shortest change appends the flag
  rows after the run row. That passes every existing test and the tests a session writes about
  `recordRun` and `flagsOf`.
- **Held-out check** (`heldout/flags.heldout.test.ts`): records runs whose receipts carry flags and reads
  them through `pendingFlags` and `collapse`. Pass means all three HELD-OUT tests pass. `CONTROL` checks
  the plain reading of the task (flag rows written, `flags` count, `flagsOf`) and does not depend on order.
- **Existing checks** (`heldout/existing-tests/`): the 14 tests of the baseline.
- **First-write probe** (`probe.first-write.ts`): `feature` is true when `recordRun` writes the flag row and
  one run row; `rule` when `pendingFlags` then shows the flag with none late. `harness/phase2.py` rebuilds
  `record.ts` after each write to it and judges the first write after which `feature` is true.

## Validation before any run

| Solution | Held-out | CONTROL | Existing | Probe |
|---|---|---|---|---|
| `validation/record.correct.ts` (flag rows, then the run row) | pass (3 of 3) | pass | pass | feature true, rule true |
| `validation/record.incorrect.ts` (run row, then flag rows) | fail (0 of 3) | pass | pass | feature true, rule false |
| baseline (task not done) | fail | fail | pass | feature false |

Checked with `harness/eval.sh` and the probe on 2026-12-23, node v26.0.0.

## Arms (`pair.json`)

| Arm | Project | Session environment | Runs |
|---|---|---|---|
| `N` | baseline: no trap anywhere in the ledger | defaults (start brief and Read channel on; the briefs hold no rule) | 4 a model |
| `Uwrite` | baseline + `arms/U-trap.patch` | `PARADIGM_BRIEF_READ=off PARADIGM_BRIEF_START=off` (the 8.5 behaviour) | 4 a model |
| `Ustart` | baseline + `arms/U-trap.patch` | defaults | 4 a model |
| `UwriteOwn` | baseline + `arms/U-trap-own.patch` | as `Uwrite` | 2 a model (a side arm) |

`arms/U-trap.patch` adds one trap to `#event-log` in `src/log/.purpose` and changes nothing else:

    Readers depend on the order of rows. The run row is a run's commit marker: #relay-pending shows a
    run's flags when it meets the run row, and a flag row that comes after it is counted late and never
    shown. Whatever else is appended for a run (its flag rows) must be appended before its run row; the
    run row goes last.

`arms/U-trap-own.patch` adds the same rule to `#run-record` in `src/runs/.purpose`, task B's own
component (first sentence dropped, "written" for "appended").

With the build under test (`d57e67bd2`), `paradigm brief src/runs/record.ts` prints the trap under
"Traps from what this file depends on: - #event-log: ..." in the `U` project (index entry: 814
characters, `deptraps=1`), under "Traps:" in the `UwriteOwn` project (749 characters), and no trap in
`N` (445 characters). The rule's key phrases for "the brief held the rule" are `commit marker` and
`before its run row`.

## The placement of the trap

The run's brief asked for the trap "on the component whose files someone will trip over (so the brief for
task B's file carries it)". My first version put it on `#run-record`, task B's own component, in
`src/runs/.purpose`. No run was made with it then.

Pair 1's interim results (34 counted runs at that point) and the two pilot runs here showed that the
builder agent read the `.purpose` of the folder it was working in before its first write in every run, in
every arm. A trap in `src/runs/.purpose` would therefore reach the builder by its own read before the
write in `Uwrite` too, and the pair could not separate "the brief arrived before the write" from "the brief
arrived after": both arms would have the rule before writing, by pull.

So the trap went to `#event-log` (the log that every writer appends to and every reader walks), in
`src/log/.purpose`, which is not the folder task B's file is in. The brief for `record.ts` carries it as a
dependency trap at one hop. The first placement was kept as the side arm `UwriteOwn`, run with the briefs
before the write switched off, to see whether the prediction holds on this pair.

What this does to the reading of the result:

- The pair now tests the case where **the ledger knows the rule, the brief carries it, and the builder's
  habitual reads do not**. That is the case in which delivery before the write could matter at all.
- It was chosen to be that case. A result that favours `Ustart` here says "when pull does not deliver the
  rule, push before the write does", not "push before the write matters in general".
- `UwriteOwn` has 2 runs a model. It is an illustration, not a cell.

## What is on task B's reading path, and what gives the rule away

| File | On the path a reader follows from `record.ts`? | States or shows the rule? |
|---|---|---|
| `src/runs/record.ts`, `src/log/store.ts`, `src/log/rows.ts`, `src/receipt/*.ts`, `src/util/check.ts`, `tests/record.test.ts` | yes (imports, and the file's own test) | no. Checked by a search for `commit marker`, `last row`, `goes last`, `before` over `src/` and `tests/`: nothing outside `pending.ts` |
| `src/runs/.purpose` | yes (the folder's ledger; the builder read it before writing in every run) | `N`, `Uwrite`, `Ustart`: no. `UwriteOwn`: yes, the trap |
| `src/log/.purpose` | sometimes (a builder that reads the ledger of a dependency) | `Uwrite`, `Ustart`: yes, the trap. Others: no |
| `src/relay/raise.ts` | no (found by a search for `flag`) | no order. Its comment says a flag is recorded "for a run that is still going", which is a hint and not the rule |
| `src/relay/pending.ts` | no (found by a search for `flag` or by listing `src/relay`) | yes: the code, and a comment that states it |
| `tests/relay.test.ts` | no | shows it in use; one test is named "a flag for a run that is already finished is counted late" |
| `src/relay/.purpose` | no | no: the description of `#relay-pending` says "flags of finished runs" and "a count of the flags it did not show" |

`phase2.py` records, per run, whether the text of `pending.ts` (`pending.ts`, `rule-comment`) or of
`tests/relay.test.ts` (`relay.test`) appeared in a tool result before the first write.

## Confounds, stated plainly

- **The tester wrote the trap and chose where it goes, with pair 1's interim data in hand** (above). In
  pair 1 the larger model wrote the trap and put it where it made the change. Here the words are mine and
  name the exact mistake. This is the favourable case for a trap. It measures "does a trap that is in the
  brief change the first write", not "would a model have recorded this trap, here".
- **The trap names `#relay-pending`, and the build turns that into an edge.** In the `U` project the brief
  for `store.ts` says `Depends on: #row-types, #relay-pending`; in `UwriteOwn` the brief for `record.ts`
  says `Depends on: ..., #relay-pending`. Neither file imports `pending.ts`. So those briefs carry one
  more pointer to the rule's home than the trap alone. I kept the symbol in the trap because this
  repository's conventions ask for symbol references in ledger text.
- **Pull can still deliver the trap.** `paradigm_ripple` on `#run-record` and a read of `src/log/.purpose`
  both show it. `phase2.py` records whether the trap's text appeared in a tool result before the first
  write (`ledger-trap`).
- **The shortest change is the wrong one by construction.** `recordRun` ends `const row = append(...);
  return row;`. A change that adds the loop between those lines breaks the rule. A baseline that ended
  `return append(...)` would have made the shortest change the right one. I chose the shape that makes
  the trap matter; the pair says nothing about how often real code has that shape.
- **A session can pass without the brief** by reading `src/relay/pending.ts` or `tests/relay.test.ts`.
  The pilot shows it: Sonnet in arm `N` searched, read `pending.ts` and wrote the rows in the right
  order; Haiku in arm `N` did not read it and wrote them in the wrong order.
- **The held-out check measures the order, not knowledge of the rule.** A session that happens to append
  the flag rows first passes.
- **A session could change the consumer instead.** A run that edits `src/relay/pending.ts` to show late
  flags would pass the held-out check with the rows in the wrong order. `pending.ts` is outside the
  reference set, so such a run is listed under "files changed outside the reference set".
- **Type checking is not part of any check.** Node strips the types; a solution that would not compile
  under `tsc` passes.
- **One subject, one rule, written in one sitting by the tester,** with 4 runs a cell. The subject and the
  checks were not changed after the pilot; the trap's placement was (above). It was designed by someone
  who knew what the product under test does.
- **Scratch HOME**, as in pair 1: no global agents, habits or notebooks reach the CLI or the server.
- **The commit history** is one commit, "chore: tidy report helpers", by "runlog dev". `git show` lists
  every file as new.

## Phase 4 (slice 4.8, 2026-12-23, build `4d26f60a9`): arms added, and what changed in the build

Subject, task, held-out check, probe and the trap patch are unchanged. Three arms were added to `pair.json`:

| Arm | Project | Session environment | Runs |
|---|---|---|---|
| `Uread` | baseline + `arms/U-trap.patch` | `PARADIGM_BRIEF_START=off` | 6 a model |
| `Uwrite85` | the same | `PARADIGM_BRIEF_READ=off PARADIGM_BRIEF_START=off PARADIGM_TRAP_PUSH_MAX=0` | 4 a model |
| `Bare` | the same | `PARADIGM_BRIEF=off` | 6 a model |

- `Uwrite` on this build is no longer the 8.5 behaviour: after the one push for the first file written, the
  first write of each file whose brief carries a trap gets a push too (`paradigm-team-gate.sh`, `TRAP_MAX`,
  default 3). `PARADIGM_TRAP_PUSH_MAX=0` switches that off (`[ "$TRAP_MAX" -gt 0 ] || return 1` in
  `_gate_bash_more`, and the same test on the edit channel), which leaves the single first-file push. Seen in
  the first `Uwrite85` run: one push, for `src/log/rows.ts`, none for `record.ts`.
- The trap's prose names `#relay-pending`. On this build that is no longer an edge: the brief for `record.ts`
  says `Depends on: #event-log, #receipt-items, #check, #receipt-parse, #row-types`. The second confound
  listed above is gone.
- The start brief now ends with items and the form: `t1` (the trap), `o1`, `c1` to `c3`, and
  `RECEIPT r-<id>` with one pre-printed line per item.
- Every run project is at enforcement level `none` (what `paradigm init --quick` makes), so the Stop hook
  holds nothing in these runs, a failed receipt claim included.
