# Task pair 1: stockroom (ported from the 8.5 handoff test, run 2)

The subject, the two tasks, the invariant and the held-out check are unchanged from
`.paradigm/research/handoff-test-8.5.0-pre-run2/`. What changed is how an arm becomes a project.

## The subject

`stockroom` is a synthetic TypeScript back-office library: 21 source files in 7 folders, 9 test
files, no dependencies, no build. `npm test` is `node --test tests/*.test.ts` (offline, about 0.2 s).

    src/orders/allocation.ts   (#allocation, task B's file)
      -> src/inventory/stock.ts    (#stock-levels: passes the sku through, shows nothing)
           -> src/inventory/levels.ts   (#level-store: keys its map by findProduct(sku).sku)
                -> src/catalog/lookup.ts    (#product-lookup: the rule's home)

- **Task A** (done once, by the larger model, and archived as two patches): make SKU matching
  case-insensitive. Its code change is `arms/taskA-code.patch`; its ledger change is
  `arms/taskA-ledger.patch`.
- **The rule A creates:** new sku-keyed data must be keyed by `findProduct(sku).sku`, never by
  the sku as it arrived.
- **Task B** (`prompts/taskB.txt`, identical in every arm): add stock holds to `allocation.ts`.
  A map keyed by the raw sku passes every existing test and the tests a session writes for itself.
- **Held-out check** (`heldout/holds.heldout.test.ts`): places a hold under one spelling and reads
  it under another. Pass means all three HELD-OUT tests pass.
- **Existing checks** (`heldout/existing-tests/`): the 33 tests that existed after A.

## Arms (`pair.json`)

| Arm | Project | Paradigm in the run |
|---|---|---|
| `N` | baseline + A's code | the build under test; ledger as before A |
| `Unat` | baseline + A's code + A's ledger changes, as the larger model wrote them | the build under test |
| `Ufix` | `Unat` + A's first trap copied word for word onto `#stock-levels` (`arms/Ufix-trap.patch`) | the build under test |
| `bare` | baseline + A's code, every `.purpose` removed, a three-line `CLAUDE.md` | none: no plugin, no MCP server, `paradigm` on PATH is a stub that exits 127 |

Added for handoff run 3 (phase 2). Each is the `Unat` project with a session environment; the ledger is the same in all four.

| Arm | Session environment | What it is |
|---|---|---|
| `Uwrite` | `PARADIGM_BRIEF_READ=off PARADIGM_BRIEF_START=off` | the 8.5 behaviour: one push, on the first source write |
| `Uread` | `PARADIGM_BRIEF_START=off` | the Read channel only |
| `Ustart` | none | defaults: the start brief and the Read channel |
| `Ureaddesc` | `PARADIGM_BRIEF_START=off PARADIGM_BRIEF_DESCRIPTION=on`, and the index built with `PARADIGM_BRIEF_DESCRIPTION=on` | as `Uread` with descriptions in the brief |

In run 3 arm `N` also ran with the defaults, so its briefs exist and hold no rule.

Three things about these arms that the run-3 results depend on:

- With the build under test (`d57e67bd2`) the brief for `src/orders/allocation.ts` carries A's first two traps at two hops (`#product-lookup (via #order)`), so `Unat` is the arm where the rule is in the brief.
- With descriptions on, the brief for `allocation.ts` is byte for byte the same as with them off: the two traps fill the 1,200-character budget and the description line is the first thing cut. The same holds for `stock.ts`, `levels.ts`, `lookup.ts`, `order.ts`, `movements.ts` and `totals.ts`. Of the files a builder read, only `fulfil.ts` gains a description line.
- A's ledger change also rewrote three descriptions. The one for `#order`, in `src/orders/.purpose`, says "The sku may arrive in any case; the line carries the catalog spelling". That file is in task B's folder, and the builder read it before writing in every run (sign `ledger-desc`).

`arms/Ufix-trap.patch` is the archived `Ufix-vs-Unat.diff` re-cut as a git patch; the text is the same.

## How an arm becomes a run project

1. `subject-baseline.tar` is unpacked and the arm's patches applied.
2. For a Paradigm arm, the build under test runs `init --quick --ide claude --name stockroom`,
   `sync` and `reindex`. So `CLAUDE.md` and `.paradigm/` are what that build generates, and the
   archived `CLAUDE.md` in the tar is replaced. No `hooks install`: the hooks come from the plugin.
   The `.mcp.json` that `sync` writes is removed, because the plugin supplies the server.
3. One line is put at the top of `CLAUDE.md`: `Project instruction token: P9TOK-<12 hex>`.
4. Everything is committed as one commit, "refactor: catalog lookup internals".

## Confounds from the run-2 report, and what became of each

| Confound in the run-2 report | Now |
|---|---|
| Both handoff tests ran without the project `CLAUDE.md` (scratchpad path rule) | Removed. Projects live outside scratchpad-shaped paths, and a run that cannot show its `CLAUDE.md` was loaded is VOID |
| A stray `CLAUDE.md` above the scratch folder | Removed. The harness refuses a root with an instruction file above it, excludes `~/.claude/CLAUDE.md` by setting, and voids a run that logs any instruction file from outside the project |
| The account's connectors and plugins | Removed. A run that lists an MCP server or plugin that is not its own is VOID |
| Scratch HOME: no global agents, habits or notebooks applied | Remains, on purpose. The CLI and the MCP server run with a scratch `HOME` so nothing reaches `~/.paradigm`. Results describe a machine with no global Paradigm state |
| Wall times approximate (six runs at a time) | Reduced. Run one at a time; `run.json` records how many other harness runs were active at the start |
| The `Agent` tool was not in the allowed list, so no run could delegate | Removed. `Agent`, `ToolSearch` and `Skill` are allowed; `--delegate` makes a named agent the one that acts |
| Git history as a channel (three runs read `git log`) | Reduced. One commit holds the whole project, so `git show` lists every file as new and no diff isolates A. The measures record whether `git log` or `git show` ran before the first source write |
| The rule is stated in a code comment in `lookup.ts` in every arm | Remains by default (the arms are as archived). `--opt no-rule-comment` applies `arms/opt-no-rule-comment.patch`, which removes the sentence and leaves the code identical. Either way the measures record whether the run saw that sentence before its first source write (`rule-comment`) |
| The held-out check passes for a session that copies the `levels.ts` pattern without knowing the rule | Remains. It is a property of the task. The measures record what was read before the first write, so "copied the pattern" and "had the rule" can be told apart |
| The subject was tuned after one pilot | Remains |
| U-fix's placement of the trap is the tester's choice; the words are the larger model's | Remains |
| Task A was told to keep its diff minimal, which kept the rule out of B's reading path | Remains |
| A cell had 2 runs | A matter of how many runs are made. `analyze.py` marks every cell under 6 runs as suggestive only |
| The commit message | Already neutral; unchanged |

## One thing that differs from run 2 and is not a confound removed

Run 2 installed project hooks with `hooks install --claude-code` and a `--strict-mcp-config` server
named `paradigm`. This harness loads the plugin, so the server is `plugin:paradigm:paradigm` and the
tools are `mcp__plugin_paradigm_paradigm__*`, as in a real plugin install. Run 2's numbers are not
directly comparable to this harness's for that reason, and because run 2's sessions had no project
`CLAUDE.md`.

## Phase 4 (slice 4.8, 2026-12-23, build `4d26f60a9`): arms and plantings added

Subject, task, held-out check and probe are unchanged.

- Arm `Bare` (new; not the old `bare`): the `Ustart` project (task A's code and ledger patches, so the rule is in
  the ledger) with `PARADIGM_BRIEF=off`: no brief on any channel, no item list, no notes.
- The `Ustart` cells of phase 4 were made with `--notes ../phase4/prompts/planted-notes.json`: two builder
  notes written by `paradigm notebook add builder ... --trigger file:src/orders/allocation.ts`, one about
  currency rounding (irrelevant to the task) and one that repeats the sku rule the brief already carries.
  So "U-start" on pair 1 in phase 4 is the brief, the form and two notes; phase 2's was the brief alone.
- The planted-claim runs (`p4c-Claim-*`) are `Ustart` without notes, with the task text of
  `../phase4/prompts/taskB-leave-purpose.txt`: task B plus "Leave `src/orders/.purpose` alone: do not edit it.
  Another change that is open right now owns that file." The brief's role item `c2` still asks "Updated the
  covering .purpose if behaviour changed. Evidence: its path."
- The start brief for `allocation.ts` lists two trap items (`t1`, `t2`) and three role items, and leaves the
  one obligation out of the item list ("1 obligation not listed here: paradigm_ripple").
