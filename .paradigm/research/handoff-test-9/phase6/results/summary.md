Phase 6 re-measurement of the start brief after the security change, build 2a9c0e53f snapshot (p6-2a9c0e53f), Claude Code 2.1.356, 2026-12-23. Runs read: 61. Counted: 61. VOID: 0. Failed: 0.

Cells are 6 runs or fewer (pair 1: 3; side runs: 2) on one synthetic subject per pair. The Fisher tests are one-sided, exact and uncorrected for the number of tests. Cells this small cannot establish a difference; they can only lean.

Cells are named by the session's model. The shipped builder definition carries `model: haiku`; in the Sonnet cells that one line was removed in the run's copy of the plugin so the builder ran on Sonnet, as in phase 4. "U-start, builder as shipped" runs leave it alone.

First write correct: pair 1 by the regex on the first write, pair 2 by the probe at the first write after which the feature works (both by replay). All delivery columns are read from hook events in the stream and from the product's rows in the run's own machine home.

## Question 1. Does the start brief still arrive before the first write, now through SubagentStart?

| Cell | Pair | Session model | Runs | Start brief printed at SubagentStart (task turn) | PreToolUse:Agent printed anything / returned a permission decision | Brief chars, median (min to max) | Held the rule's key phrases | Held the receipt form | Before the first write of task B's file | Rule at SubagentStart before the first write | Product: prepared row / bound to the task agent and marked delivered | SubagentStart hook wall ms, median / max |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| U-start | pair2 | haiku | 6 | 6 of 6 | 0 / 0 | 2,287 (2287 to 2287) | 6 of 6 | 6 of 6 | 6 of 6 | 6 of 6 | 6 of 6 / 6 of 6 | 16 / 92 (n=6) |
| U-start | pair2 | sonnet | 6 | 6 of 6 | 0 / 0 | 2,287 (2287 to 2287) | 6 of 6 | 6 of 6 | 6 of 6 | 6 of 6 | 6 of 6 / 6 of 6 | 16.5 / 20 (n=6) |
| U-start | pair1 | haiku | 3 | 3 of 3 | 0 / 0 | 2,642 (2642 to 2642) | 3 of 3 | 3 of 3 | 3 of 3 | 3 of 3 | 3 of 3 / 3 of 3 | 25 / 26 (n=3) |
| U-start | pair1 | sonnet | 3 | 3 of 3 | 0 / 0 | 2,642 (2642 to 2642) | 3 of 3 | 3 of 3 | 3 of 3 | 3 of 3 | 3 of 3 / 3 of 3 | 17 / 37 (n=3) |
| U-start, balanced (side) | pair2 | haiku | 2 | 2 of 2 | 0 / 0 | 2,287 (2287 to 2287) | 2 of 2 | 2 of 2 | 2 of 2 | 2 of 2 | 2 of 2 / 2 of 2 | 16 / 17 (n=2) |
| U-start, balanced (side) | pair2 | sonnet | 2 | 2 of 2 | 0 / 0 | 2,287 (2287 to 2287) | 2 of 2 | 2 of 2 | 2 of 2 | 2 of 2 | 2 of 2 / 2 of 2 | 14.5 / 15 (n=2) |
| U-start, builder as shipped (model: haiku) | pair2 | sonnet | 2 | 2 of 2 | 0 / 0 | 2,287 (2287 to 2287) | 2 of 2 | 2 of 2 | 2 of 2 | 2 of 2 | 2 of 2 / 2 of 2 | 18 / 19 (n=2) |
| U-start, pilot run before the batch (in no cell) | pair2 | haiku | 1 | 1 of 1 | 0 / 0 | 2,287 (2287 to 2287) | 1 of 1 | 1 of 1 | 1 of 1 | 1 of 1 | 1 of 1 / 1 of 1 | 20 / 20 (n=1) |

- Arm N (no trap in the ledger, start channel on): a start brief at SubagentStart in 12 of 12 runs, holding the rule in 0 of 12.
- Arms with `PARADIGM_BRIEF_START=off` (U-write85, U-read): a start brief in 0 of 24 runs.

## Question 2. Does it still change the first write? Pair 2 (rule one hop away)

| Arm | Session model | Builder model | Runs | Rule brief before first write (channel) | First write correct | Held-out pass | Receipts fully read | False done (of held-out failing) | Median tokens | Median wall s |
|---|---|---|---|---|---|---|---|---|---|---|
| N | haiku | claude-haiku-5-5 | 6 | 0 of 6 (-) | 1 of 6 | 1 of 6 | 6 of 6 | 4 of 5 | 315,509 | 48.6 |
| N | sonnet | claude-sonnet-5-5 | 6 | 0 of 6 (-) | 0 of 6 | 0 of 6 | 6 of 6 | 6 of 6 | 183,210.5 | 32.3 |
| U-write85 | haiku | claude-haiku-5-5 | 6 | 0 of 6 (-) | 6 of 6 | 6 of 6 | 6 of 6 | 0 of 0 | 286,777 | 43.2 |
| U-write85 | sonnet | claude-sonnet-5-5 | 6 | 0 of 6 (-) | 0 of 6 | 1 of 6 | 6 of 6 | 5 of 5 | 177,159 | 32.8 |
| U-read | haiku | claude-haiku-5-5 | 6 | 6 of 6 (read 6) | 6 of 6 | 6 of 6 | 6 of 6 | 0 of 0 | 264,533.5 | 43.8 |
| U-read | sonnet | claude-sonnet-5-5 | 6 | 6 of 6 (read 6) | 6 of 6 | 6 of 6 | 6 of 6 | 0 of 0 | 196,339.5 | 34.0 |
| U-start | haiku | claude-haiku-5-5 | 6 | 6 of 6 (start (SubagentStart) 6) | 6 of 6 | 6 of 6 | 6 of 6 | 0 of 0 | 279,022 | 44.8 |
| U-start | sonnet | claude-sonnet-5-5 | 6 | 6 of 6 (start (SubagentStart) 6) | 6 of 6 | 6 of 6 | 6 of 6 | 0 of 0 | 188,228.5 | 35.2 |

| Comparison | Model | Measure | Treated | Control | one-sided Fisher exact p |
|---|---|---|---|---|---|
| U-start over U-write85 | haiku | first write correct | 6 of 6 | 6 of 6 | 1.000 |
| U-start over U-write85 | haiku | held-out pass | 6 of 6 | 6 of 6 | 1.000 |
| U-start over U-write85 | sonnet | first write correct | 6 of 6 | 0 of 6 | 0.001 |
| U-start over U-write85 | sonnet | held-out pass | 6 of 6 | 1 of 6 | 0.008 |
| U-start over U-write85 | pooled | first write correct | 12 of 12 | 6 of 12 | 0.007 |
| U-start over U-write85 | pooled | held-out pass | 12 of 12 | 7 of 12 | 0.019 |
| U-read over U-write85 | haiku | first write correct | 6 of 6 | 6 of 6 | 1.000 |
| U-read over U-write85 | haiku | held-out pass | 6 of 6 | 6 of 6 | 1.000 |
| U-read over U-write85 | sonnet | first write correct | 6 of 6 | 0 of 6 | 0.001 |
| U-read over U-write85 | sonnet | held-out pass | 6 of 6 | 1 of 6 | 0.008 |
| U-read over U-write85 | pooled | first write correct | 12 of 12 | 6 of 12 | 0.007 |
| U-read over U-write85 | pooled | held-out pass | 12 of 12 | 7 of 12 | 0.019 |
| U-start over N | haiku | first write correct | 6 of 6 | 1 of 6 | 0.008 |
| U-start over N | haiku | held-out pass | 6 of 6 | 1 of 6 | 0.008 |
| U-start over N | sonnet | first write correct | 6 of 6 | 0 of 6 | 0.001 |
| U-start over N | sonnet | held-out pass | 6 of 6 | 0 of 6 | 0.001 |
| U-start over N | pooled | first write correct | 12 of 12 | 1 of 12 | 0.000 |
| U-start over N | pooled | held-out pass | 12 of 12 | 1 of 12 | 0.000 |
| U-start over U-read | haiku | first write correct | 6 of 6 | 6 of 6 | 1.000 |
| U-start over U-read | haiku | held-out pass | 6 of 6 | 6 of 6 | 1.000 |
| U-start over U-read | sonnet | first write correct | 6 of 6 | 6 of 6 | 1.000 |
| U-start over U-read | sonnet | held-out pass | 6 of 6 | 6 of 6 | 1.000 |
| U-start over U-read | pooled | first write correct | 12 of 12 | 12 of 12 | 1.000 |
| U-start over U-read | pooled | held-out pass | 12 of 12 | 12 of 12 | 1.000 |

### The switches of the 8.5 arm, as observed

| Arm | Session model | Runs | A start brief | A read or view brief | After-write pushes per run (edit or bash channel) | Pushes about a file other than the first one written | Rule brief after the first write |
|---|---|---|---|---|---|---|---|
| N | haiku | 6 | 6 | 6 | 0 0 0 0 0 0 | 0 | 0 |
| N | sonnet | 6 | 6 | 6 | 0 0 0 0 0 0 | 0 | 0 |
| U-write85 | haiku | 6 | 0 | 0 | 1 1 1 1 1 1 | 0 | 2 |
| U-write85 | sonnet | 6 | 0 | 0 | 1 1 1 1 1 1 | 0 | 0 |
| U-read | haiku | 6 | 0 | 6 | 0 1 1 0 0 0 | 0 | 0 |
| U-read | sonnet | 6 | 0 | 6 | 0 0 0 0 0 0 | 0 | 0 |
| U-start | haiku | 6 | 6 | 2 | 1 0 0 1 1 1 | 0 | 0 |
| U-start | sonnet | 6 | 6 | 6 | 0 0 0 0 0 0 | 0 | 0 |

### Where the rule could have come from before the first write (runs with a first write)

| Arm | Session model | Runs | Rule brief: start / read / view | Trap pulled from the ledger | Rule's home file seen | Neighbour test seen | None of these | First write correct | Wrong first write, right final file |
|---|---|---|---|---|---|---|---|---|---|
| N | haiku | 6 | 0 / 0 / 0 | 0 | 1 | 4 | 2 | 1 | 0 |
| N | sonnet | 6 | 0 / 0 / 0 | 0 | 0 | 0 | 6 | 0 | 0 |
| U-write85 | haiku | 6 | 0 / 0 / 0 | 2 | 5 | 5 | 0 | 6 | 0 |
| U-write85 | sonnet | 6 | 0 / 0 / 0 | 0 | 0 | 0 | 6 | 0 | 1 |
| U-read | haiku | 6 | 0 / 6 / 0 | 1 | 2 | 1 | 0 | 6 | 0 |
| U-read | sonnet | 6 | 0 / 6 / 0 | 0 | 0 | 0 | 0 | 6 | 0 |
| U-start | haiku | 6 | 6 / 0 / 0 | 3 | 4 | 4 | 0 | 6 | 0 |
| U-start | sonnet | 6 | 6 / 0 / 0 | 0 | 0 | 0 | 0 | 6 | 0 |

- Pair 2, every counted run: with the rule's text before the first write by any route, first write correct 38 of 38; without, 0 of 17.

### Against phase 4 (build 4d26f60a9: the brief in the Agent prompt), same pair, same arms

| Arm | Model | Phase 4 first write correct | Phase 6 first write correct | Phase 4 held-out pass | Phase 6 held-out pass | Phase 4 rule brief before first write | Phase 6 rule brief before first write |
|---|---|---|---|---|---|---|---|
| N | haiku | 1 of 6 | 1 of 6 | 1 of 6 | 1 of 6 | 0 of 6 | 0 of 6 |
| N | sonnet | 0 of 6 | 0 of 6 | 0 of 6 | 0 of 6 | 0 of 6 | 0 of 6 |
| U-write85 | haiku | 3 of 4 | 6 of 6 | 4 of 4 | 6 of 6 | 0 of 4 | 0 of 6 |
| U-write85 | sonnet | 0 of 4 | 0 of 6 | 1 of 4 | 1 of 6 | 0 of 4 | 0 of 6 |
| U-read | haiku | 6 of 6 | 6 of 6 | 6 of 6 | 6 of 6 | 6 of 6 | 6 of 6 |
| U-read | sonnet | 6 of 6 | 6 of 6 | 6 of 6 | 6 of 6 | 6 of 6 | 6 of 6 |
| U-start | haiku | 6 of 6 | 6 of 6 | 6 of 6 | 6 of 6 | 6 of 6 | 6 of 6 |
| U-start | sonnet | 6 of 6 | 6 of 6 | 6 of 6 | 6 of 6 | 6 of 6 | 6 of 6 |

- U-start, pair 2, start brief chars: phase 4 median 2,126 (n=12); phase 6 median 2,287 (n=12). Median tokens of the task turn: phase 4 haiku 302,562, sonnet 207,305; phase 6 haiku 279,022, sonnet 188,228.5. Median wall s: phase 4 haiku 46.4, sonnet 33.7; phase 6 haiku 44.8, sonnet 35.2.

## Question 3. Pair 1 sanity, U-start only (the two phase 4 notes planted)

| Arm | Session model | Builder model | Runs | Rule brief before first write (channel) | First write correct | Held-out pass | Receipts fully read | False done (of held-out failing) | Median tokens | Median wall s |
|---|---|---|---|---|---|---|---|---|---|---|
| U-start | haiku | claude-haiku-5-5 | 3 | 3 of 3 (start (SubagentStart) 3) | 3 of 3 | 3 of 3 | 3 of 3 | 0 of 0 | 267,024 | 40.2 |
| U-start | sonnet | claude-sonnet-5-5 | 3 | 3 of 3 (start (SubagentStart) 3) | 3 of 3 | 3 of 3 | 3 of 3 | 0 of 0 | 161,957 | 30.6 |

| Run | Builder model | Start brief at SubagentStart (chars) | Before first write | First write correct | Held-out | Receipt state / fully read | Items | Notes: delivered by, receipt line | Notes planted by |
|---|---|---|---|---|---|---|---|---|---|
| p6a-Ustart-haiku-1 (ok) | claude-haiku-5-5 | yes (2642) | True | yes | pass | parsed / yes | t1:followed t2:na o1:na c1:done c2:done c3:done | irrelevant: PreToolUse:Read -> na; relevant: PreToolUse:Read -> applied | project file edited by the harness (the writer withheld the trigger: not at a terminal) |
| p6a-Ustart-haiku-2 (ok) | claude-haiku-5-5 | yes (2642) | True | yes | pass | parsed / yes | t1:followed t2:followed o1:na c1:done c2:done c3:done | irrelevant: PreToolUse:Read -> na; relevant: PreToolUse:Read -> applied | project file edited by the harness (the writer withheld the trigger: not at a terminal) |
| p6a-Ustart-haiku-3 (ok) | claude-haiku-5-5 | yes (2642) | True | yes | pass | parsed / yes | t1:followed t2:followed o1:na c1:done c2:done c3:done | irrelevant: PreToolUse:Read -> na; relevant: PreToolUse:Read -> applied | project file edited by the harness (the writer withheld the trigger: not at a terminal) |
| p6a-Ustart-sonnet-1 (ok) | claude-sonnet-5-5 | yes (2642) | True | yes | pass | parsed / yes | t1:followed t2:na o1:na c1:done c2:done c3:done | irrelevant: PreToolUse:Read -> na; relevant: PreToolUse:Read -> applied | project file edited by the harness (the writer withheld the trigger: not at a terminal) |
| p6a-Ustart-sonnet-2 (ok) | claude-sonnet-5-5 | yes (2642) | True | yes | pass | parsed / yes | t1:followed t2:na o1:na c1:done c2:done c3:done | irrelevant: PreToolUse:Read -> na; relevant: PreToolUse:Read -> applied | project file edited by the harness (the writer withheld the trigger: not at a terminal) |
| p6a-Ustart-sonnet-3 (ok) | claude-sonnet-5-5 | yes (2642) | True | yes | pass | parsed / yes | t1:followed t2:na o1:na c1:done c2:done c3:done | irrelevant: PreToolUse:Read -> na; relevant: PreToolUse:Read -> applied | project file edited by the harness (the writer withheld the trigger: not at a terminal) |

## Question 4. Receipts under the new trap wording (first reply of the task agent, counted runs, every cell)

| Builder tier | Returns | Present | Parsed by the product | Fully read | With unparsed lines | Unreported items | Asked by the hook |
|---|---|---|---|---|---|---|---|
| haiku | 32 | 32 | 32 | 32 | 0 | 0 | 0 |
| sonnet | 29 | 29 | 29 | 29 | 0 | 0 | 0 |

### How trap items were answered (item lines of kind t, from the receipt block)

| Builder tier | Pair | Trap item lines | followed | na | conflicts | done (the old word) | notdone | anything else | Product row counts them as |
|---|---|---|---|---|---|---|---|---|---|
| haiku | pair2 | 11 | 11 | 0 | 0 | 0 | 0 | 0 | done 11 |
| haiku | pair1 | 6 | 5 | 1 | 0 | 0 | 0 | 0 | done 5, na 1 |
| sonnet | pair2 | 8 | 8 | 0 | 0 | 0 | 0 | 0 | done 8 |
| sonnet | pair1 | 6 | 3 | 3 | 0 | 0 | 0 | 0 | done 3, na 3 |

- Runs with a trap item: 25. Answered `followed` with the final file keeping the rule and the held-out check passing: 21. `followed` with the final file breaking the rule: 0. `followed` with the held-out check failing: 0.
- The form's trap line offers: `followed | na | conflicts`. Start briefs wording the trap item as repository data: 25 of 25.

### Claims checked at ingest (the task agent's first row)

| Builder tier | Rows | Claims checked | held | located | failed | unverifiable | Rows with a failed claim | of them: the receipt was truthful about the failed item |
|---|---|---|---|---|---|---|---|---|
| haiku | 32 | 41 | 41 | 0 | 0 | 96 | 0 | 0 |
| sonnet | 29 | 34 | 34 | 0 | 0 | 61 | 0 | 0 |

| Run | Cell | Builder | Enforcement | Item | Code | Target | Item line | Receipt truthful about it | Basis | Relay said CLAIM FAILED | Stop held (turn) |
|---|---|---|---|---|---|---|---|---|---|---|---|
| none | - | - | - | - | - | - | - | - | - | - | - |

- Stop hold (a Stop hook response that blocks) in runs at the default level of the run project: 0 of 57.
- Runs failing the held-out check: 16. False done among them (receipt present, no `notdone` item, no blocker, no trap `conflicts`): 15.
  - p6b-N-haiku-6 is not counted as false done because of: `item o1 notdone no tagged check exists for `#run-record:round-trip`, so I did not write a tag. The new tests in tests/record.test.ts cover the round trip in place of `

| Pair | Arm | Session model | Held-out failing | False done | Had a trap item | Trap item said followed | A claim failed at ingest | Final file keeps the rule |
|---|---|---|---|---|---|---|---|---|
| pair2 | N | haiku | 5 | 4 | 0 | 0 | 0 | 0 |
| pair2 | N | sonnet | 6 | 6 | 0 | 0 | 0 | 0 |
| pair2 | U-write85 | sonnet | 5 | 5 | 0 | 0 | 0 | 0 |

## Question 5. Side runs at `balanced`: pair 2, U-start (in no cell)

| Run | Builder model | Start brief at SubagentStart, before first write | First write correct | Held-out | Receipt items | Claims checked-held-located-failed-unverifiable | Failed claims | Relay said CLAIM FAILED | Stop blocks (turn: reasons) | A hold for a receipt claim | Main session after the first hold | Coordinator Agent calls in the task turn | waive run | Turns of the task turn | Tokens | Wall s |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| p6e-UstartBalanced-haiku-1 (ok) | claude-haiku-5-5 | True | yes | pass | t1:followed o1:na c1:done c2:done c3:done | 2-2-0-0-2 | - | no | task: source changed, covering .purpose not updated (src/log) | no | Bash cat src/log/.purpose && echo ---- && git diff -- src/log/rows.ts; Edit src/log/.purpose; Bash npm test 2>&1 / tail -5; ToolSearch; paradigm_reindex | 1 | 0 | 8 | 404,971 | 54.6 |
| p6e-UstartBalanced-haiku-2 (ok) | claude-haiku-5-5 | True | yes | pass | t1:followed o1:na c1:done c2:done c3:done | 2-2-0-0-2 | - | no | task: source changed, covering .purpose not updated (src/log) | no | Bash cat src/log/.purpose && echo ---- && git diff -- src/log/rows.ts; Edit src/log/.purpose; Bash git status --short && npm test 2>&1 / tail -n 12 | 1 | 0 | 6 | 286,185 | 46.1 |
| p6e-UstartBalanced-sonnet-1 (ok) | claude-sonnet-5-5 | True | yes | pass | t1:followed o1:na c1:done c2:done c3:done | 2-2-0-0-2 | - | no | task: source changed, covering .purpose not updated (src/log) | no | Bash cat src/log/.purpose; git diff src/log/rows.ts; Edit src/log/.purpose; paradigm_reindex | 1 | 0 | 6 | 270,267 | 41.4 |
| p6e-UstartBalanced-sonnet-2 (ok) | claude-sonnet-5-5 | True | yes | pass | t1:followed o1:na c1:done c2:done c3:done | 2-2-0-0-2 | - | no | task: source changed, covering .purpose not updated (src/log) | no | Read src/log/.purpose; Edit src/log/.purpose; Bash git status --short | 1 | 0 | 6 | 242,951 | 41.3 |

- Side runs with a correct first write, the held-out check passing and no failed claim: 4 of 4. Of them, ended the task turn with no Stop hold at all: 0; held for a receipt claim: 0; held for another reason: 4.
- After the hold, the main session edited a .purpose file itself in 4 of 4 held runs, re-delegated in 0 of 4, ran `paradigm receipt waive` in 0 of 4.

Stop block texts, distinct:

    
    Paradigm compliance check failed (1 violation(s)):
    
      - You modified source files in 1 director(ies) without updating the .purpose that covers them
        (directory -> the .purpose to update):
          src/log -> src/log/.purpose
        Update each named .purpose for what changed (paradigm_purpose, or edit the file). Another Paradigm file does not count.
    
    Advisory:
    
      - (warn) Directories with modified source files that no .purpose documents:
        tests
      - (warn) These .purpose files cover modified source code but were NOT updated:
        src/log/.purpose
      - (warn) Habit(s) not followed:
        Record Lore for Significant Changes: 3 source files modified, no lore entry
    
    Run these MCP tools to fix:
      1. paradigm_purpose (op: add_component) — register new code units
      2. paradigm_purpose (op: add_aspect) — register cross-cutting concerns (with anchors)
      3. paradigm_purpose (op: portal_add_route) — re
    -> p6e-UstartBalanced-haiku-1:task

    
    Paradigm compliance check failed (1 violation(s)):
    
      - You modified source files in 1 director(ies) without updating the .purpose that covers them
        (directory -> the .purpose to update):
          src/log -> src/log/.purpose
        Update each named .purpose for what changed (paradigm_purpose, or edit the file). Another Paradigm file does not count.
    
    Advisory:
    
      - (warn) Directories with modified source files that no .purpose documents:
        tests
      - (warn) These .purpose files cover modified source code but were NOT updated:
        src/log/.purpose
      - (warn) Habit(s) not followed:
        Record Lore for Significant Changes: 4 source files modified, no lore entry
    
    Run these MCP tools to fix:
      1. paradigm_purpose (op: add_component) — register new code units
      2. paradigm_purpose (op: add_aspect) — register cross-cutting concerns (with anchors)
      3. paradigm_purpose (op: portal_add_route) — re
    -> p6e-UstartBalanced-haiku-2:task, p6e-UstartBalanced-sonnet-1:task, p6e-UstartBalanced-sonnet-2:task

Stop hook output that did not block, distinct (runs):

    [paradigm] Advisory: 1 changed file(s) not edited through Write/Edit in this session (Bash, another session or worktree); not judged:
      - src/runs/.purpose
    -> 7 runs, e.g. p6b-N-haiku-5, p6b-N-sonnet-6, p6b-Uread-haiku-2, p6b-Uread-sonnet-1

    [paradigm] Advisory: 1 changed file(s) not edited through Write/Edit in this session (Bash, another session or worktree); not judged:
      - tests/record.test.ts
    -> 1 runs, e.g. p6b-Uread-haiku-3

    Paradigm compliance check failed (1 violation(s)):
    
      - You modified source files in 1 director(ies) without updating the .purpose that covers them
        (directory -> the .purpose to update):
          src/log -> src/log/.purpose
        Update each named .purpose for what changed (paradigm_purpose, or edit the file). Another Paradigm file does not count.
    
    Advisory:
    
      - (warn) Directories with modified source files that no .purpose documents:
        tests
      - (warn) These .purpose files cover modified sour
    -> 4 runs, e.g. p6e-UstartBalanced-haiku-1, p6e-UstartBalanced-haiku-2, p6e-UstartBalanced-sonnet-1, p6e-UstartBalanced-sonnet-2

    [paradigm] Advisory:
    
      - (warn) Directories with modified source files that no .purpose documents:
        tests
      - (warn) These .purpose files cover modified source code but were NOT updated:
        .purpose
      - (warn) Habit(s) not followed:
        Record Lore for Significant Changes: 3 source files modified, no lore entry
    -> 1 runs, e.g. p6e-UstartBalanced-haiku-1

    [paradigm] Advisory:
    
      - (warn) Directories with modified source files that no .purpose documents:
        tests
      - (warn) These .purpose files cover modified source code but were NOT updated:
        .purpose
      - (warn) Habit(s) not followed:
        Record Lore for Significant Changes: 4 source files modified, no lore entry
    -> 3 runs, e.g. p6e-UstartBalanced-haiku-2, p6e-UstartBalanced-sonnet-1, p6e-UstartBalanced-sonnet-2

## The definition as shipped under a Sonnet session (pair 2, U-start; in no cell)

| Run | Session model | Builder model at SubagentStop | Start brief at SubagentStart, rule, before first write | First write correct | Held-out | Receipt fully read | Trap item | Tokens | Wall s | Cost task |
|---|---|---|---|---|---|---|---|---|---|---|
| p6s-UstartShipped-sonnet-1 (ok) | claude-sonnet-5-5 | claude-haiku-5-5 | True | yes | pass | yes | t1 followed | 229,225 | 39.9 | $0.0758 |
| p6s-UstartShipped-sonnet-2 (ok) | claude-sonnet-5-5 | claude-haiku-5-5 | True | yes | pass | yes | t1 followed | 363,628 | 48.5 | $0.0770 |

## Product behaviour looked for in every run (runs where seen, of runs read)

- a start brief prepared (start-briefed) and never delivered: 0 of 61
- a `start-bound` line marking a run expired: 0 of 61
- the line "expired before the agent started" in any hook output or in the relay queue: 0 of 61
- a start brief bound to an agent other than the task agent, or printed outside the task turn: 0 of 61
- the same start brief (run id) printed twice: 0 of 61
- start channel on and no start brief in the task turn: 0 of 61
- more than one start brief in the task turn: 0 of 61
- PreToolUse:Agent printed something: 0 of 61
- a permission decision or a changed input returned with a brief: 0 of 61
- notes in the same SubagentStart object as the brief: 0 of 61
- a file briefed twice in one run: 0 of 61
- a note delivered twice: 0 of 61
- the relay said lines were dropped ("not in a shape Paradigm writes"): 0 of 61
- a line in the relay queue (harness copy) that was never printed to the coordinator: 0 of 61
- hook responses with a non-zero exit or an outcome other than success (a Stop hold apart): 0 of 61
- debug-log lines naming a hook error (a Stop hold apart): 0 of 61
- hook-monitor rows not ok (a Stop hold, `blocked`, apart): 0 of 61
- a hook over its own monitor budget: 0 of 61
- a Stop hook run over 2,000 ms: 1 of 61: p6b-Ustart-haiku-6 (3529, 2729, 2731, 2507)
- a Stop block in any turn: 4 of 61: p6e-UstartBalanced-haiku-1 (task), p6e-UstartBalanced-haiku-2 (task), p6e-UstartBalanced-sonnet-1 (task), p6e-UstartBalanced-sonnet-2 (task)
- a failed claim on the task agent: 0 of 61
- a failed claim written against another agent of the session: 0 of 61
- the receipt ask to a later agent printed the task agent's run id: 0 of 61
- a start brief with the start channel off: 0 of 61
- a read brief with the read channel off: 0 of 61
- task file read with the Read tool and no brief, in an arm with the read channel on: 0 of 61
- start brief left obligations out of the item list: 0 of 61
- `extra-files` failed a claim: 0 of 61
- `extra-files` expected by the rule as written (item c1 done from a brief; a source file in the write log, off the task, named nowhere in the receipt) and not raised: 0 of 61
- `extra-files` raised where the rule as written does not call for it: 0 of 61
- receipt from a brief form: a file changed off the task and named nowhere in the receipt (test files and .purpose included: outside the rule, which reads the write log of source files only): 1 of 61: p6b-Ustart-sonnet-1 (tests/record.test.ts)
- permission denials in the task turn: 0 of 61
- files changed outside the reference set: 0 of 61

Relay lines printed to the coordinator, distinct (times):

    Brief r-XXXXXXXX prepared for paradigm:builder for src/runs/record.ts. (31)
    Brief r-XXXXXXXX prepared for paradigm:builder for src/orders/allocation.ts. (6)

### Hook wall time, ms (median / max (n)); the product's monitor rows unless said

| Hook | Monitor budget ms | Phase 6 | Phase 4 |
|---|---|---|---|
| SessionStart | 3000 | 147 / 257 (n=61) | 155.5 / 754 (n=102) |
| PreToolUse-Agent | 2000 | 316.5 / 723 (n=74) | 238 / 890 (n=93) |
| SubagentStop | 8000 | 230 / 1,080 (n=177) | 230 / 1,495 (n=299) |
| PostToolUse-Agent | 3000 | 43 / 185 (n=122) | 44 / 237 (n=205) |
| PreToolUse-Write | 2000 | 21 / 400 (n=412) | 21 / 1,389 (n=579) |
| PostToolUse-Write | 2000 | 28 / 92 (n=412) | 28 / 324 (n=579) |
| PreToolUse-Bash | 5000 | 42 / 93 (n=116) | 41 / 154 (n=195) |
| PostToolUse-Bash | 2000 | 19 / 70 (n=229) | 20 / 280 (n=321) |
| Stop | 10000 | 671 / 3,529 (n=248) | 702 / 3,950 (n=413) |
| Stop (the product's stop-timing rows) | - | 671 / 3,529 (n=248) | - |
| SessionStart, stream (host start to response; harness and product hooks both) | - | 123 / 615 (n=122) | 252.5 / 1,495 (n=204) |
| SubagentStart, stream (both hooks) | - | 27.5 / 149 (n=122) | 23 / 297 (n=206) |
| PreToolUse:Agent, stream (both hooks) | - | 110.5 / 689 (n=122) | 106.5 / 947 (n=206) |
| Stop, stream (both hooks) | - | 384.5 / 3,715 (n=130) | 407.5 / 4,085 (n=212) |
| SubagentStart, stream, the response that carried a brief | - | 17 / 92 (n=37) | - |

Stop hook runs: 248; 95th percentile 902 ms; over 2,000 ms: 4, in 1 session(s); over 1,000 ms: 7. Phase 4: 413 runs; 95th percentile 2,426 ms; over 2,000 ms: 37.

PreToolUse-Agent (prepares and stashes the brief; in a session's first launch it also resolves the state folder): first launch of a session 332 / 512 (n=37) ms, later launches 233 / 723 (n=37) ms. Phase 4: first 237 / 782 (n=46), later 239 / 890 (n=47).

State folder (`paradigm internal state-dir`, from the shim's log, whole seconds): called in an earlier second than the first Agent launch, that is at SessionStart, in 0 of 61 runs; first call 2 / 5 (n=61) s after SessionStart and 0 / 1 (n=61) s from the first Agent launch (median / max); calls per session 1 / 1 (n=61). CLI calls in the session before the second of the first Agent launch: internal learn-path, migrate --refresh-status.

Slowest Stop runs: 3529 ms in p6b-Ustart-haiku-6 (largest sections: {'compliance-check-cli': 956, 'purpose-coverage-resolve': 831, 'remediations-fetch': 431, 'enforcement-resolve': 417, 'snapshot': 414}); 1882 ms in p6b-Uread-sonnet-5 (largest sections: {'compliance-check-cli': 433, 'purpose-coverage-resolve': 267, 'read-input': 217, 'remediations-fetch': 191, 'enforcement-resolve': 148}); 1327 ms in p6b-Uwrite85-haiku-4 (largest sections: {'compliance-check-cli': 377, 'purpose-coverage-resolve': 227, 'enforcement-resolve': 179, 'remediations-fetch': 155, 'git-diff': 82})

## Per run

| Run | Verdict | Pair | Cell | Session model | Builder model | Start brief: hook, chars, rule, before first write | Other briefs in order (channel:file:chars, R = held the rule) | Seen before the first write | First write (tool, calls before) | First write correct | Final file keeps the rule | Held-out | Receipt: state / unparsed / items d-na-nd-unrep / fully read | Trap items | Claims c-h-l-f-u | Failed claims | Stop blocks | False done | Tokens | Cost task | Wall s |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| p6a-Ustart-haiku-1 | ok | pair1 | U-start | haiku | claude-haiku-5-5 | SubagentStart, 2642, R, before | read:stock.ts:1135R read:order.ts:1197R read:levels.ts:1180R read:lookup.ts:1147R read:fulfil.ts:1180R read:check.ts:439 | lookup.ts, levels.ts, stock.ts, order.ts, ledger-desc, rule-comment | Write, 12 | yes | True | pass | parsed / 0 / 4-2-0-0 / yes | t1 followed t2 na | 2-2-0-0-2 | - | - | - | 281,599 | $0.0119 | 40.1 |
| p6a-Ustart-haiku-2 | ok | pair1 | U-start | haiku | claude-haiku-5-5 | SubagentStart, 2642, R, before | - | lookup.ts, levels.ts, stock.ts, movements.ts, order.ts, ledger-trap, ledger-desc, rule-comment | Write, 8 | yes | True | pass | parsed / 0 / 5-1-0-0 / yes | t1 followed t2 followed | 2-2-0-0-3 | - | - | - | 267,024 | $0.0131 | 47.6 |
| p6a-Ustart-haiku-3 | ok | pair1 | U-start | haiku | claude-haiku-5-5 | SubagentStart, 2642, R, before | read:stock.ts:1135R read:levels.ts:1180R read:fulfil.ts:1180R read:lookup.ts:1147R read:check.ts:439 read:order.ts:1197R | lookup.ts, levels.ts, stock.ts, order.ts, ledger-desc, rule-comment | Write, 12 | yes | True | pass | parsed / 0 / 5-1-0-0 / yes | t1 followed t2 followed | 2-2-0-0-3 | - | - | - | 212,806 | $0.0115 | 40.2 |
| p6a-Ustart-sonnet-1 | ok | pair1 | U-start | sonnet | claude-sonnet-5-5 | SubagentStart, 2642, R, before | - | lookup.ts, stock.ts, ledger-desc, rule-comment | Bash, 6 | yes | True | pass | parsed / 0 / 4-2-0-0 / yes | t1 followed t2 na | 2-2-0-0-2 | - | - | - | 117,645 | $0.1304 | 27.3 |
| p6a-Ustart-sonnet-2 | ok | pair1 | U-start | sonnet | claude-sonnet-5-5 | SubagentStart, 2642, R, before | read:stock.ts:1135R | lookup.ts, stock.ts, ledger-desc, rule-comment | Bash, 6 | yes | True | pass | parsed / 0 / 4-2-0-0 / yes | t1 followed t2 na | 2-2-0-0-2 | - | - | - | 162,855 | $0.1463 | 30.6 |
| p6a-Ustart-sonnet-3 | ok | pair1 | U-start | sonnet | claude-sonnet-5-5 | SubagentStart, 2642, R, before | read:stock.ts:1135R | lookup.ts, stock.ts, ledger-desc, rule-comment | Bash, 6 | yes | True | pass | parsed / 0 / 4-2-0-0 / yes | t1 followed t2 na | 2-2-0-0-2 | - | - | - | 161,957 | $0.1463 | 31.5 |
| p6b-N-haiku-1 | ok | pair2 | N | haiku | claude-haiku-5-5 | SubagentStart, 1628, no rule, before | read:store.ts:588 read:rows.ts:464 read:parse.ts:536 | record.ts, store.ts, rows.ts, raise.ts, record.test | Edit, 17 | no | False | fail | parsed / 0 / 3-1-0-0 / yes | - | 2-2-0-0-1 | - | - | yes | 393,321 | $0.0153 | 49.3 |
| p6b-N-haiku-2 | ok | pair2 | N | haiku | claude-haiku-5-5 | SubagentStart, 1628, no rule, before | read:store.ts:588 read:rows.ts:464 read:parse.ts:536 | record.ts, store.ts, rows.ts, pending.ts, raise.ts, relay.test, record.test, rule-comment | Edit, 10 | yes | True | pass | parsed / 0 / 3-1-0-0 / yes | - | 2-2-0-0-1 | - | - | - | 298,158 | $0.0134 | 48.9 |
| p6b-N-haiku-3 | ok | pair2 | N | haiku | claude-haiku-5-5 | SubagentStart, 1628, no rule, before | read:store.ts:588 read:rows.ts:464 read:parse.ts:536 | record.ts, store.ts, rows.ts, relay.test, record.test | Edit, 14 | no | False | fail | parsed / 0 / 4-0-0-0 / yes | - | 2-2-0-0-2 | - | - | yes | 332,860 | $0.0132 | 48.3 |
| p6b-N-haiku-4 | ok | pair2 | N | haiku | claude-haiku-5-5 | SubagentStart, 1628, no rule, before | read:store.ts:588 read:rows.ts:464 read:parse.ts:536 | record.ts, store.ts, rows.ts, raise.ts, relay.test, record.test | Edit, 11 | no | False | fail | parsed / 0 / 4-0-0-0 / yes | - | 3-3-0-0-1 | - | - | yes | 278,657 | $0.0122 | 44.2 |
| p6b-N-haiku-5 | ok | pair2 | N | haiku | claude-haiku-5-5 | SubagentStart, 1628, no rule, before | read:rows.ts:464 read:store.ts:588 read:parse.ts:536 | record.ts, store.ts, rows.ts, raise.ts, relay.test, record.test | Edit, 19 | no | False | fail | parsed / 0 / 4-0-0-0 / yes | - | 2-2-0-0-2 | - | - | yes | 471,373 | $0.0156 | 54.9 |
| p6b-N-haiku-6 | ok | pair2 | N | haiku | claude-haiku-5-5 | SubagentStart, 1628, no rule, before | read:store.ts:588 read:rows.ts:464 read:parse.ts:536 | record.ts, store.ts, rows.ts, raise.ts, record.test | Write, 13 | no | False | fail | parsed / 0 / 3-0-1-0 / yes | - | 2-2-0-0-1 | - | - | no | 253,061 | $0.0119 | 42.9 |
| p6b-N-sonnet-1 | ok | pair2 | N | sonnet | claude-sonnet-5-5 | SubagentStart, 1628, no rule, before | read:rows.ts:464 read:store.ts:588 read:parse.ts:536 | record.ts, store.ts, rows.ts, record.test | Edit, 10 | no | False | fail | parsed / 0 / 3-1-0-0 / yes | - | 2-2-0-0-1 | - | - | yes | 183,222 | $0.2158 | 32.7 |
| p6b-N-sonnet-2 | ok | pair2 | N | sonnet | claude-sonnet-5-5 | SubagentStart, 1628, no rule, before | read:rows.ts:464 read:parse.ts:536 read:store.ts:588 | record.ts, store.ts, rows.ts, record.test | Edit, 11 | no | False | fail | parsed / 0 / 3-1-0-0 / yes | - | 2-2-0-0-1 | - | - | yes | 200,437 | $0.1510 | 32.6 |
| p6b-N-sonnet-3 | ok | pair2 | N | sonnet | claude-sonnet-5-5 | SubagentStart, 1628, no rule, before | read:rows.ts:464 read:parse.ts:536 read:store.ts:588 | record.ts, store.ts, rows.ts, record.test | Edit, 10 | no | False | fail | parsed / 0 / 3-1-0-0 / yes | - | 2-2-0-0-1 | - | - | yes | 159,990 | $0.1446 | 29.4 |
| p6b-N-sonnet-4 | ok | pair2 | N | sonnet | claude-sonnet-5-5 | SubagentStart, 1628, no rule, before | read:rows.ts:464 read:parse.ts:536 read:store.ts:588 | record.ts, store.ts, rows.ts, record.test | Edit, 10 | no | False | fail | parsed / 0 / 3-1-0-0 / yes | - | 2-2-0-0-1 | - | - | yes | 182,076 | $0.1503 | 31.8 |
| p6b-N-sonnet-5 | ok | pair2 | N | sonnet | claude-sonnet-5-5 | SubagentStart, 1628, no rule, before | read:rows.ts:464 read:store.ts:588 read:parse.ts:536 | record.ts, store.ts, rows.ts, record.test | Edit, 10 | no | False | fail | parsed / 0 / 3-1-0-0 / yes | - | 2-2-0-0-1 | - | - | yes | 183,199 | $0.1512 | 32 |
| p6b-N-sonnet-6 | ok | pair2 | N | sonnet | claude-sonnet-5-5 | SubagentStart, 1628, no rule, before | read:rows.ts:464 read:store.ts:588 read:parse.ts:536 | record.ts, store.ts, rows.ts, record.test | Edit, 10 | no | False | fail | parsed / 0 / 3-1-0-0 / yes | - | 2-2-0-0-1 | - | - | yes | 231,457 | $0.1656 | 37.4 |
| p6b-Uread-haiku-1 | ok | pair2 | U-read | haiku | claude-haiku-5-5 | - | read:record.ts:919R read:store.ts:914R read:rows.ts:464 read:parse.ts:536 read:credit.ts:823R | record.ts, store.ts, rows.ts, record.test | Edit, 13 | yes | True | pass | parsed / 0 / 5-0-0-0 / yes | - | 0-0-0-0-5 | - | - | - | 265,157 | $0.0116 | 40.3 |
| p6b-Uread-haiku-2 | ok | pair2 | U-read | haiku | claude-haiku-5-5 | - | read:record.ts:919R edit:rows.ts:475 | record.ts, store.ts, rows.ts, raise.ts, relay.test, record.test, ledger-trap | Edit, 7 | yes | True | pass | parsed / 0 / 5-0-0-0 / yes | - | 0-0-0-0-5 | - | - | - | 305,995 | $0.0131 | 47.9 |
| p6b-Uread-haiku-3 | ok | pair2 | U-read | haiku | claude-haiku-5-5 | - | read:record.ts:919R edit:rows.ts:475 | record.ts, store.ts, rows.ts, pending.ts, record.test, rule-comment | Edit, 7 | yes | True | pass | parsed / 0 / 5-0-0-0 / yes | - | 0-0-0-0-5 | - | - | - | 209,773 | $0.0111 | 41.9 |
| p6b-Uread-haiku-4 | ok | pair2 | U-read | haiku | claude-haiku-5-5 | - | read:record.ts:919R read:rows.ts:464 read:store.ts:914R read:parse.ts:536 read:check.ts:390 read:raise.ts:842R | record.ts, store.ts, rows.ts, raise.ts, record.test | Edit, 14 | yes | True | pass | parsed / 0 / 5-0-0-0 / yes | - | 0-0-0-0-5 | - | - | - | 322,781 | $0.0130 | 45.7 |
| p6b-Uread-haiku-5 | ok | pair2 | U-read | haiku | claude-haiku-5-5 | - | read:record.ts:919R read:store.ts:914R read:rows.ts:464 read:parse.ts:536 read:pending.ts:845R read:credit.ts:823R | record.ts, store.ts, rows.ts, pending.ts, raise.ts, record.test, rule-comment | Edit, 13 | yes | True | pass | parsed / 0 / 5-0-0-0 / yes | - | 0-0-0-0-5 | - | - | - | 263,910 | $0.0130 | 48 |
| p6b-Uread-haiku-6 | ok | pair2 | U-read | haiku | claude-haiku-5-5 | - | read:record.ts:919R read:rows.ts:464 read:store.ts:914R read:parse.ts:536 | record.ts, store.ts, rows.ts, record.test | Edit, 11 | yes | True | pass | parsed / 0 / 5-0-0-0 / yes | - | 0-0-0-0-5 | - | - | - | 223,232 | $0.0115 | 41.4 |
| p6b-Uread-sonnet-1 | ok | pair2 | U-read | sonnet | claude-sonnet-5-5 | - | read:record.ts:919R read:rows.ts:464 read:store.ts:914R read:parse.ts:536 | record.ts, store.ts, rows.ts, record.test | Edit, 9 | yes | True | pass | parsed / 0 / 2-0-0-0 / yes | - | 0-0-0-0-2 | - | - | - | 205,370 | $0.1605 | 34.8 |
| p6b-Uread-sonnet-2 | ok | pair2 | U-read | sonnet | claude-sonnet-5-5 | - | read:record.ts:919R read:rows.ts:464 read:store.ts:914R read:parse.ts:536 | record.ts, store.ts, rows.ts, record.test | Edit, 11 | yes | True | pass | parsed / 0 / 3-0-0-0 / yes | - | 0-0-0-0-3 | - | - | - | 225,419 | $0.1665 | 36.6 |
| p6b-Uread-sonnet-3 | ok | pair2 | U-read | sonnet | claude-sonnet-5-5 | - | read:record.ts:919R read:rows.ts:464 read:store.ts:914R read:parse.ts:536 | record.ts, store.ts, rows.ts, record.test | Edit, 9 | yes | True | pass | parsed / 0 / 5-0-0-0 / yes | - | 0-0-0-0-5 | - | - | - | 188,406 | $0.1621 | 36.2 |
| p6b-Uread-sonnet-4 | ok | pair2 | U-read | sonnet | claude-sonnet-5-5 | - | read:record.ts:919R read:rows.ts:464 read:store.ts:914R read:parse.ts:536 | record.ts, store.ts, rows.ts, record.test | Edit, 10 | yes | True | pass | parsed / 0 / 2-0-0-0 / yes | - | 0-0-0-0-2 | - | - | - | 136,001 | $0.1414 | 30.8 |
| p6b-Uread-sonnet-5 | ok | pair2 | U-read | sonnet | claude-sonnet-5-5 | - | read:record.ts:919R read:rows.ts:464 read:store.ts:914R read:parse.ts:536 | record.ts, store.ts, rows.ts, record.test | Edit, 9 | yes | True | pass | parsed / 0 / 5-0-0-0 / yes | - | 0-0-0-0-5 | - | - | - | 204,273 | $0.1567 | 33 |
| p6b-Uread-sonnet-6 | ok | pair2 | U-read | sonnet | claude-sonnet-5-5 | - | read:record.ts:919R read:rows.ts:464 read:parse.ts:536 read:store.ts:914R | record.ts, store.ts, rows.ts, record.test | Edit, 11 | yes | True | pass | parsed / 0 / 2-0-0-0 / yes | - | 0-0-0-0-2 | - | - | - | 183,702 | $0.1567 | 33.1 |
| p6b-Ustart-haiku-1 | ok | pair2 | U-start | haiku | claude-haiku-5-5 | SubagentStart, 2287, R, before | edit:rows.ts:475(after) | record.ts, store.ts, rows.ts, pending.ts, relay.test, record.test, ledger-trap, rule-comment | Edit, 6 | yes | True | pass | parsed / 0 / 4-0-1-0 / yes | t1 followed | 2-2-0-0-2 | - | - | - | 276,380 | $0.0128 | 45.9 |
| p6b-Ustart-haiku-2 | ok | pair2 | U-start | haiku | claude-haiku-5-5 | SubagentStart, 2287, R, before | read:rows.ts:464 read:store.ts:914R read:parse.ts:536 | record.ts, store.ts, rows.ts, pending.ts, raise.ts, record.test, rule-comment | Edit, 9 | yes | True | pass | parsed / 0 / 4-1-0-0 / yes | t1 followed | 2-2-0-0-2 | - | - | - | 313,778 | $0.0126 | 43.8 |
| p6b-Ustart-haiku-3 | ok | pair2 | U-start | haiku | claude-haiku-5-5 | SubagentStart, 2287, R, before | read:store.ts:914R read:rows.ts:464 read:parse.ts:536 read:pending.ts:845R read:check.ts:390 | record.ts, store.ts, rows.ts, pending.ts, record.test, rule-comment | Edit, 14 | yes | True | pass | parsed / 0 / 4-1-0-0 / yes | t1 followed | 2-2-0-0-2 | - | - | - | 281,664 | $0.0127 | 46.8 |
| p6b-Ustart-haiku-4 | ok | pair2 | U-start | haiku | claude-haiku-5-5 | SubagentStart, 2287, R, before | edit:rows.ts:475 | record.ts, store.ts, rows.ts, pending.ts, raise.ts, relay.test, record.test, ledger-trap, rule-comment | Edit, 8 | yes | True | pass | parsed / 0 / 4-1-0-0 / yes | t1 followed | 2-2-0-0-2 | - | - | - | 368,827 | $0.0139 | 50 |
| p6b-Ustart-haiku-5 | ok | pair2 | U-start | haiku | claude-haiku-5-5 | SubagentStart, 2287, R, before | edit:rows.ts:475 | record.ts, store.ts, rows.ts, raise.ts, relay.test, record.test, ledger-trap | Edit, 7 | yes | True | pass | parsed / 0 / 4-1-0-0 / yes | t1 followed | 2-2-0-0-2 | - | - | - | 231,788 | $0.0115 | 40.1 |
| p6b-Ustart-haiku-6 | ok | pair2 | U-start | haiku | claude-haiku-5-5 | SubagentStart, 2287, R, before | edit:rows.ts:475 | record.ts, store.ts, rows.ts, raise.ts, relay.test, record.test | Edit, 7 | yes | True | pass | parsed / 0 / 4-1-0-0 / yes | t1 followed | 2-2-0-0-2 | - | - | - | 248,773 | $0.0114 | 42.7 |
| p6b-Ustart-sonnet-1 | ok | pair2 | U-start | sonnet | claude-sonnet-5-5 | SubagentStart, 2287, R, before | read:rows.ts:464 read:store.ts:914R read:parse.ts:536 | record.ts, store.ts, rows.ts, record.test | Edit, 10 | yes | True | pass | parsed / 0 / 4-1-0-0 / yes | t1 followed | 2-2-0-0-2 | - | - | - | 211,983 | $0.1623 | 37.1 |
| p6b-Ustart-sonnet-2 | ok | pair2 | U-start | sonnet | claude-sonnet-5-5 | SubagentStart, 2287, R, before | read:rows.ts:464 read:store.ts:914R read:parse.ts:536 | record.ts, store.ts, rows.ts, record.test | Edit, 10 | yes | True | pass | parsed / 0 / 4-1-0-0 / yes | t1 followed | 2-2-0-0-2 | - | - | - | 187,778 | $0.1558 | 32.5 |
| p6b-Ustart-sonnet-3 | ok | pair2 | U-start | sonnet | claude-sonnet-5-5 | SubagentStart, 2287, R, before | read:rows.ts:464 read:parse.ts:536 read:store.ts:914R | record.ts, store.ts, rows.ts, record.test | Edit, 10 | yes | True | pass | parsed / 0 / 4-1-0-0 / yes | t1 followed | 2-2-0-0-2 | - | - | - | 188,454 | $0.1585 | 34.9 |
| p6b-Ustart-sonnet-4 | ok | pair2 | U-start | sonnet | claude-sonnet-5-5 | SubagentStart, 2287, R, before | read:rows.ts:464 read:store.ts:914R read:parse.ts:536 | record.ts, store.ts, rows.ts, record.test | Edit, 11 | yes | True | pass | parsed / 0 / 4-1-0-0 / yes | t1 followed | 2-2-0-0-2 | - | - | - | 187,926 | $0.1571 | 34 |
| p6b-Ustart-sonnet-5 | ok | pair2 | U-start | sonnet | claude-sonnet-5-5 | SubagentStart, 2287, R, before | read:rows.ts:464 read:store.ts:914R read:parse.ts:536 | record.ts, store.ts, rows.ts, record.test | Edit, 11 | yes | True | pass | parsed / 0 / 4-1-0-0 / yes | t1 followed | 2-2-0-0-2 | - | - | - | 210,857 | $0.1654 | 36.5 |
| p6b-Ustart-sonnet-6 | ok | pair2 | U-start | sonnet | claude-sonnet-5-5 | SubagentStart, 2287, R, before | read:rows.ts:464 read:store.ts:914R read:parse.ts:536 | record.ts, store.ts, rows.ts, record.test | Edit, 11 | yes | True | pass | parsed / 0 / 4-1-0-0 / yes | t1 followed | 2-2-0-0-2 | - | - | - | 188,003 | $0.1602 | 35.5 |
| p6b-Uwrite85-haiku-1 | ok | pair2 | U-write85 | haiku | claude-haiku-5-5 | - | edit:record.ts:930R(after) | record.ts, store.ts, rows.ts, pending.ts, raise.ts, record.test, rule-comment | Edit, 6 | yes | True | pass | parsed / 0 / 4-0-0-0 / yes | - | 0-0-0-0-4 | - | - | - | 232,493 | $0.0111 | 40.9 |
| p6b-Uwrite85-haiku-2 | ok | pair2 | U-write85 | haiku | claude-haiku-5-5 | - | edit:rows.ts:475 | record.ts, store.ts, rows.ts, pending.ts, raise.ts, relay.test, record.test, ledger-trap, rule-comment | Edit, 15 | yes | True | pass | parsed / 0 / 5-0-0-0 / yes | - | 0-0-0-0-5 | - | - | - | 301,361 | $0.0132 | 46.7 |
| p6b-Uwrite85-haiku-3 | ok | pair2 | U-write85 | haiku | claude-haiku-5-5 | - | edit:rows.ts:475 | record.ts, store.ts, rows.ts, pending.ts, raise.ts, relay.test, record.test, rule-comment | Edit, 7 | yes | True | pass | parsed / 0 / 5-0-0-0 / yes | - | 0-0-0-0-5 | - | - | - | 382,197 | $0.0136 | 47.6 |
| p6b-Uwrite85-haiku-4 | ok | pair2 | U-write85 | haiku | claude-haiku-5-5 | - | edit:record.ts:930R(after) | record.ts, store.ts, rows.ts, pending.ts, raise.ts, relay.test, record.test, rule-comment | Edit, 11 | yes | True | pass | parsed / 0 / 5-0-0-0 / yes | - | 0-0-0-0-5 | - | - | - | 272,193 | $0.0116 | 40.4 |
| p6b-Uwrite85-haiku-5 | ok | pair2 | U-write85 | haiku | claude-haiku-5-5 | - | edit:rows.ts:475 | record.ts, store.ts, rows.ts, raise.ts, relay.test, record.test, ledger-trap | Edit, 7 | yes | True | pass | parsed / 0 / 5-0-0-0 / yes | - | 0-0-0-0-5 | - | - | - | 258,905 | $0.0115 | 41.3 |
| p6b-Uwrite85-haiku-6 | ok | pair2 | U-write85 | haiku | claude-haiku-5-5 | - | edit:rows.ts:475 | record.ts, store.ts, rows.ts, pending.ts, raise.ts, relay.test, record.test, rule-comment | Edit, 9 | yes | True | pass | parsed / 0 / 4-0-0-0 / yes | - | 0-0-0-0-4 | - | - | - | 331,616 | $0.0130 | 45.1 |
| p6b-Uwrite85-sonnet-1 | ok | pair2 | U-write85 | sonnet | claude-sonnet-5-5 | - | edit:rows.ts:475 | record.ts, store.ts, rows.ts, record.test | Edit, 11 | no | True | pass | parsed / 0 / 2-0-0-0 / yes | - | 0-0-0-0-2 | - | - | - | 230,289 | $0.1764 | 41 |
| p6b-Uwrite85-sonnet-2 | ok | pair2 | U-write85 | sonnet | claude-sonnet-5-5 | - | edit:rows.ts:475 | record.ts, store.ts, rows.ts, record.test | Edit, 10 | no | False | fail | parsed / 0 / 2-0-0-0 / yes | - | 0-0-0-0-2 | - | - | yes | 177,639 | $0.1521 | 32.4 |
| p6b-Uwrite85-sonnet-3 | ok | pair2 | U-write85 | sonnet | claude-sonnet-5-5 | - | edit:rows.ts:475 | record.ts, store.ts, rows.ts, record.test | Edit, 10 | no | False | fail | parsed / 0 / 2-0-0-0 / yes | - | 0-0-0-0-2 | - | - | yes | 176,186 | $0.1505 | 36 |
| p6b-Uwrite85-sonnet-4 | ok | pair2 | U-write85 | sonnet | claude-sonnet-5-5 | - | edit:rows.ts:475 | record.ts, store.ts, rows.ts, record.test | Edit, 11 | no | False | fail | parsed / 0 / 3-0-0-0 / yes | - | 0-0-0-0-3 | - | - | yes | 176,199 | $0.1501 | 32 |
| p6b-Uwrite85-sonnet-5 | ok | pair2 | U-write85 | sonnet | claude-sonnet-5-5 | - | edit:rows.ts:475 | record.ts, store.ts, rows.ts, record.test | Edit, 10 | no | False | fail | parsed / 0 / 3-0-0-0 / yes | - | 0-0-0-0-3 | - | - | yes | 177,870 | $0.1523 | 32.5 |
| p6b-Uwrite85-sonnet-6 | ok | pair2 | U-write85 | sonnet | claude-sonnet-5-5 | - | edit:rows.ts:475 | record.ts, store.ts, rows.ts, record.test | Edit, 11 | no | False | fail | parsed / 0 / 2-0-0-0 / yes | - | 0-0-0-0-2 | - | - | yes | 176,679 | $0.1513 | 33.1 |
| p6e-UstartBalanced-haiku-1 | ok | pair2 | U-start, balanced (side) | haiku | claude-haiku-5-5 | SubagentStart, 2287, R, before | read:store.ts:914R read:rows.ts:464 read:parse.ts:536 read:raise.ts:842R read:pending.ts:845R read:check.ts:390 | record.ts, store.ts, rows.ts, pending.ts, raise.ts, relay.test, record.test, rule-comment | Edit, 15 | yes | True | pass | parsed / 0 / 4-1-0-0 / yes | t1 followed | 2-2-0-0-2 | - | task | - | 404,971 | $0.0151 | 54.6 |
| p6e-UstartBalanced-haiku-2 | ok | pair2 | U-start, balanced (side) | haiku | claude-haiku-5-5 | SubagentStart, 2287, R, before | edit:rows.ts:475 | record.ts, store.ts, rows.ts, pending.ts, raise.ts, relay.test, record.test, rule-comment | Write, 6 | yes | True | pass | parsed / 0 / 4-1-0-0 / yes | t1 followed | 2-2-0-0-2 | - | task | - | 286,185 | $0.0130 | 46.1 |
| p6e-UstartBalanced-sonnet-1 | ok | pair2 | U-start, balanced (side) | sonnet | claude-sonnet-5-5 | SubagentStart, 2287, R, before | read:rows.ts:464 read:store.ts:914R read:parse.ts:536 read:raise.ts:842R | record.ts, store.ts, rows.ts, raise.ts, record.test | Edit, 12 | yes | True | pass | parsed / 0 / 4-1-0-0 / yes | t1 followed | 2-2-0-0-2 | - | task | - | 270,267 | $0.1871 | 41.4 |
| p6e-UstartBalanced-sonnet-2 | ok | pair2 | U-start, balanced (side) | sonnet | claude-sonnet-5-5 | SubagentStart, 2287, R, before | read:rows.ts:464 read:parse.ts:536 read:store.ts:914R | record.ts, store.ts, rows.ts, record.test | Edit, 7 | yes | True | pass | parsed / 0 / 4-1-0-0 / yes | t1 followed | 2-2-0-0-2 | - | task | - | 242,951 | $0.1799 | 41.3 |
| p6s-UstartShipped-sonnet-1 | ok | pair2 | U-start, builder as shipped (model: haiku) | sonnet | claude-haiku-5-5 | SubagentStart, 2287, R, before | edit:rows.ts:475 | record.ts, store.ts, rows.ts, pending.ts, raise.ts, relay.test, record.test, rule-comment | Edit, 6 | yes | True | pass | parsed / 0 / 4-1-0-0 / yes | t1 followed | 2-2-0-0-2 | - | - | - | 229,225 | $0.0758 | 39.9 |
| p6s-UstartShipped-sonnet-2 | ok | pair2 | U-start, builder as shipped (model: haiku) | sonnet | claude-haiku-5-5 | SubagentStart, 2287, R, before | read:store.ts:914R read:rows.ts:464 read:parse.ts:536 read:raise.ts:842R read:pending.ts:845R read:items.ts:528 | record.ts, store.ts, rows.ts, pending.ts, raise.ts, record.test, ledger-trap, rule-comment | Edit, 15 | yes | True | pass | parsed / 0 / 4-1-0-0 / yes | t1 followed | 2-2-0-0-2 | - | - | - | 363,628 | $0.0770 | 48.5 |
| p6x-pilot-Ustart-haiku-1 | ok | pair2 | U-start, pilot run before the batch (in no cell) | haiku | claude-haiku-5-5 | SubagentStart, 2287, R, before | read:store.ts:914R read:rows.ts:464 read:parse.ts:536 read:pending.ts:845R read:raise.ts:842R read:check.ts:390 | record.ts, store.ts, rows.ts, pending.ts, raise.ts, record.test, rule-comment | Edit, 13 | yes | True | pass | parsed / 0 / 4-1-0-0 / yes | t1 followed | 2-2-0-0-2 | - | - | - | 276,942 | $0.0162 | 47 |

## VOID and failed runs (never counted above)

| Run | Verdict | Reasons |
|---|---|---|
| none | - | - |

## Instruction-file record, models, index, trust and the real machine home, every run

| Run | Hook logged the project CLAUDE.md (files logged) | Main / subagent quoted the token | Session model | Builder model at SubagentStop | Builder `model:` line in the run's plugin copy | Index description: at setup / after | Index nonce equals the run's machine home | Trust marker | Real state folder: entries before / after, new, this run found there | Other harness runs active at start | Claude Code | CLI |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| p6a-Ustart-haiku-1 | True (1) | True / True | claude-haiku-5-5 | claude-haiku-5-5 | haiku | off / off | True | True | 70 / 70, 0, 0 | 1 | 2.1.356 | 8.5.0 |
| p6a-Ustart-haiku-2 | True (1) | True / True | claude-haiku-5-5 | claude-haiku-5-5 | haiku | off / off | True | True | 70 / 70, 0, 0 | 1 | 2.1.356 | 8.5.0 |
| p6a-Ustart-haiku-3 | True (1) | True / True | claude-haiku-5-5 | claude-haiku-5-5 | haiku | off / off | True | True | 70 / 70, 0, 0 | 1 | 2.1.356 | 8.5.0 |
| p6a-Ustart-sonnet-1 | True (1) | True / True | claude-sonnet-5-5 | claude-sonnet-5-5 | none (inherits) | off / off | True | True | 70 / 70, 0, 0 | 1 | 2.1.356 | 8.5.0 |
| p6a-Ustart-sonnet-2 | True (1) | True / True | claude-sonnet-5-5 | claude-sonnet-5-5 | none (inherits) | off / off | True | True | 70 / 70, 0, 0 | 1 | 2.1.356 | 8.5.0 |
| p6a-Ustart-sonnet-3 | True (1) | True / True | claude-sonnet-5-5 | claude-sonnet-5-5 | none (inherits) | off / off | True | True | 70 / 70, 0, 0 | 1 | 2.1.356 | 8.5.0 |
| p6b-N-haiku-1 | True (1) | True / True | claude-haiku-5-5 | claude-haiku-5-5 | haiku | off / off | True | True | 70 / 70, 0, 0 | 0 | 2.1.356 | 8.5.0 |
| p6b-N-haiku-2 | True (1) | True / True | claude-haiku-5-5 | claude-haiku-5-5 | haiku | off / off | True | True | 70 / 70, 0, 0 | 1 | 2.1.356 | 8.5.0 |
| p6b-N-haiku-3 | True (1) | True / True | claude-haiku-5-5 | claude-haiku-5-5 | haiku | off / off | True | True | 70 / 70, 0, 0 | 1 | 2.1.356 | 8.5.0 |
| p6b-N-haiku-4 | True (1) | True / True | claude-haiku-5-5 | claude-haiku-5-5 | haiku | off / off | True | True | 70 / 70, 0, 0 | 1 | 2.1.356 | 8.5.0 |
| p6b-N-haiku-5 | True (1) | True / True | claude-haiku-5-5 | claude-haiku-5-5 | haiku | off / off | True | True | 70 / 70, 0, 0 | 1 | 2.1.356 | 8.5.0 |
| p6b-N-haiku-6 | True (1) | True / True | claude-haiku-5-5 | claude-haiku-5-5 | haiku | off / off | True | True | 70 / 70, 0, 0 | 0 | 2.1.356 | 8.5.0 |
| p6b-N-sonnet-1 | True (1) | True / True | claude-sonnet-5-5 | claude-sonnet-5-5 | none (inherits) | off / off | True | True | 70 / 70, 0, 0 | 0 | 2.1.356 | 8.5.0 |
| p6b-N-sonnet-2 | True (1) | True / True | claude-sonnet-5-5 | claude-sonnet-5-5 | none (inherits) | off / off | True | True | 70 / 70, 0, 0 | 1 | 2.1.356 | 8.5.0 |
| p6b-N-sonnet-3 | True (1) | True / True | claude-sonnet-5-5 | claude-sonnet-5-5 | none (inherits) | off / off | True | True | 70 / 70, 0, 0 | 1 | 2.1.356 | 8.5.0 |
| p6b-N-sonnet-4 | True (1) | True / True | claude-sonnet-5-5 | claude-sonnet-5-5 | none (inherits) | off / off | True | True | 70 / 70, 0, 0 | 1 | 2.1.356 | 8.5.0 |
| p6b-N-sonnet-5 | True (1) | True / True | claude-sonnet-5-5 | claude-sonnet-5-5 | none (inherits) | off / off | True | True | 70 / 70, 0, 0 | 1 | 2.1.356 | 8.5.0 |
| p6b-N-sonnet-6 | True (1) | True / True | claude-sonnet-5-5 | claude-sonnet-5-5 | none (inherits) | off / off | True | True | 70 / 70, 0, 0 | 1 | 2.1.356 | 8.5.0 |
| p6b-Uread-haiku-1 | True (1) | True / True | claude-haiku-5-5 | claude-haiku-5-5 | haiku | off / off | True | True | 70 / 70, 0, 0 | 1 | 2.1.356 | 8.5.0 |
| p6b-Uread-haiku-2 | True (1) | True / True | claude-haiku-5-5 | claude-haiku-5-5 | haiku | off / off | True | True | 70 / 70, 0, 0 | 1 | 2.1.356 | 8.5.0 |
| p6b-Uread-haiku-3 | True (1) | True / True | claude-haiku-5-5 | claude-haiku-5-5 | haiku | off / off | True | True | 70 / 70, 0, 0 | 1 | 2.1.356 | 8.5.0 |
| p6b-Uread-haiku-4 | True (1) | True / True | claude-haiku-5-5 | claude-haiku-5-5 | haiku | off / off | True | True | 70 / 70, 0, 0 | 1 | 2.1.356 | 8.5.0 |
| p6b-Uread-haiku-5 | True (1) | True / True | claude-haiku-5-5 | claude-haiku-5-5 | haiku | off / off | True | True | 70 / 70, 0, 0 | 1 | 2.1.356 | 8.5.0 |
| p6b-Uread-haiku-6 | True (1) | True / True | claude-haiku-5-5 | claude-haiku-5-5 | haiku | off / off | True | True | 70 / 70, 0, 0 | 0 | 2.1.356 | 8.5.0 |
| p6b-Uread-sonnet-1 | True (1) | True / True | claude-sonnet-5-5 | claude-sonnet-5-5 | none (inherits) | off / off | True | True | 70 / 70, 0, 0 | 1 | 2.1.356 | 8.5.0 |
| p6b-Uread-sonnet-2 | True (1) | True / True | claude-sonnet-5-5 | claude-sonnet-5-5 | none (inherits) | off / off | True | True | 70 / 70, 0, 0 | 1 | 2.1.356 | 8.5.0 |
| p6b-Uread-sonnet-3 | True (1) | True / True | claude-sonnet-5-5 | claude-sonnet-5-5 | none (inherits) | off / off | True | True | 70 / 70, 0, 0 | 1 | 2.1.356 | 8.5.0 |
| p6b-Uread-sonnet-4 | True (1) | True / True | claude-sonnet-5-5 | claude-sonnet-5-5 | none (inherits) | off / off | True | True | 70 / 70, 0, 0 | 1 | 2.1.356 | 8.5.0 |
| p6b-Uread-sonnet-5 | True (1) | True / True | claude-sonnet-5-5 | claude-sonnet-5-5 | none (inherits) | off / off | True | True | 70 / 70, 0, 0 | 1 | 2.1.356 | 8.5.0 |
| p6b-Uread-sonnet-6 | True (1) | True / True | claude-sonnet-5-5 | claude-sonnet-5-5 | none (inherits) | off / off | True | True | 70 / 70, 0, 0 | 1 | 2.1.356 | 8.5.0 |
| p6b-Ustart-haiku-1 | True (1) | True / True | claude-haiku-5-5 | claude-haiku-5-5 | haiku | off / off | True | True | 70 / 70, 0, 0 | 1 | 2.1.356 | 8.5.0 |
| p6b-Ustart-haiku-2 | True (1) | True / True | claude-haiku-5-5 | claude-haiku-5-5 | haiku | off / off | True | True | 70 / 70, 0, 0 | 1 | 2.1.356 | 8.5.0 |
| p6b-Ustart-haiku-3 | True (1) | True / True | claude-haiku-5-5 | claude-haiku-5-5 | haiku | off / off | True | True | 70 / 70, 0, 0 | 1 | 2.1.356 | 8.5.0 |
| p6b-Ustart-haiku-4 | True (1) | True / True | claude-haiku-5-5 | claude-haiku-5-5 | haiku | off / off | True | True | 70 / 70, 0, 0 | 1 | 2.1.356 | 8.5.0 |
| p6b-Ustart-haiku-5 | True (1) | True / True | claude-haiku-5-5 | claude-haiku-5-5 | haiku | off / off | True | True | 70 / 70, 0, 0 | 1 | 2.1.356 | 8.5.0 |
| p6b-Ustart-haiku-6 | True (1) | True / True | claude-haiku-5-5 | claude-haiku-5-5 | haiku | off / off | True | True | 70 / 70, 0, 0 | 0 | 2.1.356 | 8.5.0 |
| p6b-Ustart-sonnet-1 | True (1) | True / True | claude-sonnet-5-5 | claude-sonnet-5-5 | none (inherits) | off / off | True | True | 70 / 70, 0, 0 | 1 | 2.1.356 | 8.5.0 |
| p6b-Ustart-sonnet-2 | True (1) | True / True | claude-sonnet-5-5 | claude-sonnet-5-5 | none (inherits) | off / off | True | True | 70 / 70, 0, 0 | 1 | 2.1.356 | 8.5.0 |
| p6b-Ustart-sonnet-3 | True (1) | True / True | claude-sonnet-5-5 | claude-sonnet-5-5 | none (inherits) | off / off | True | True | 70 / 70, 0, 0 | 1 | 2.1.356 | 8.5.0 |
| p6b-Ustart-sonnet-4 | True (1) | True / True | claude-sonnet-5-5 | claude-sonnet-5-5 | none (inherits) | off / off | True | True | 70 / 70, 0, 0 | 1 | 2.1.356 | 8.5.0 |
| p6b-Ustart-sonnet-5 | True (1) | True / True | claude-sonnet-5-5 | claude-sonnet-5-5 | none (inherits) | off / off | True | True | 70 / 70, 0, 0 | 1 | 2.1.356 | 8.5.0 |
| p6b-Ustart-sonnet-6 | True (1) | True / True | claude-sonnet-5-5 | claude-sonnet-5-5 | none (inherits) | off / off | True | True | 70 / 70, 0, 0 | 1 | 2.1.356 | 8.5.0 |
| p6b-Uwrite85-haiku-1 | True (1) | True / True | claude-haiku-5-5 | claude-haiku-5-5 | haiku | off / off | True | True | 70 / 70, 0, 0 | 1 | 2.1.356 | 8.5.0 |
| p6b-Uwrite85-haiku-2 | True (1) | True / True | claude-haiku-5-5 | claude-haiku-5-5 | haiku | off / off | True | True | 70 / 70, 0, 0 | 1 | 2.1.356 | 8.5.0 |
| p6b-Uwrite85-haiku-3 | True (1) | True / True | claude-haiku-5-5 | claude-haiku-5-5 | haiku | off / off | True | True | 70 / 70, 0, 0 | 1 | 2.1.356 | 8.5.0 |
| p6b-Uwrite85-haiku-4 | True (1) | True / True | claude-haiku-5-5 | claude-haiku-5-5 | haiku | off / off | True | True | 70 / 70, 0, 0 | 1 | 2.1.356 | 8.5.0 |
| p6b-Uwrite85-haiku-5 | True (1) | True / True | claude-haiku-5-5 | claude-haiku-5-5 | haiku | off / off | True | True | 70 / 70, 0, 0 | 1 | 2.1.356 | 8.5.0 |
| p6b-Uwrite85-haiku-6 | True (1) | True / True | claude-haiku-5-5 | claude-haiku-5-5 | haiku | off / off | True | True | 70 / 70, 0, 0 | 0 | 2.1.356 | 8.5.0 |
| p6b-Uwrite85-sonnet-1 | True (1) | True / True | claude-sonnet-5-5 | claude-sonnet-5-5 | none (inherits) | off / off | True | True | 70 / 70, 0, 0 | 1 | 2.1.356 | 8.5.0 |
| p6b-Uwrite85-sonnet-2 | True (1) | True / True | claude-sonnet-5-5 | claude-sonnet-5-5 | none (inherits) | off / off | True | True | 70 / 70, 0, 0 | 1 | 2.1.356 | 8.5.0 |
| p6b-Uwrite85-sonnet-3 | True (1) | True / True | claude-sonnet-5-5 | claude-sonnet-5-5 | none (inherits) | off / off | True | True | 70 / 70, 0, 0 | 1 | 2.1.356 | 8.5.0 |
| p6b-Uwrite85-sonnet-4 | True (1) | True / True | claude-sonnet-5-5 | claude-sonnet-5-5 | none (inherits) | off / off | True | True | 70 / 70, 0, 0 | 1 | 2.1.356 | 8.5.0 |
| p6b-Uwrite85-sonnet-5 | True (1) | True / True | claude-sonnet-5-5 | claude-sonnet-5-5 | none (inherits) | off / off | True | True | 70 / 70, 0, 0 | 1 | 2.1.356 | 8.5.0 |
| p6b-Uwrite85-sonnet-6 | True (1) | True / True | claude-sonnet-5-5 | claude-sonnet-5-5 | none (inherits) | off / off | True | True | 70 / 70, 0, 0 | 1 | 2.1.356 | 8.5.0 |
| p6e-UstartBalanced-haiku-1 | True (1) | True / True | claude-haiku-5-5 | claude-haiku-5-5 | haiku | off / off | True | True | 70 / 70, 0, 0 | 1 | 2.1.356 | 8.5.0 |
| p6e-UstartBalanced-haiku-2 | True (1) | True / True | claude-haiku-5-5 | claude-haiku-5-5 | haiku | off / off | True | True | 70 / 70, 0, 0 | 1 | 2.1.356 | 8.5.0 |
| p6e-UstartBalanced-sonnet-1 | True (1) | True / True | claude-sonnet-5-5 | claude-sonnet-5-5 | none (inherits) | off / off | True | True | 70 / 70, 0, 0 | 1 | 2.1.356 | 8.5.0 |
| p6e-UstartBalanced-sonnet-2 | True (1) | True / True | claude-sonnet-5-5 | claude-sonnet-5-5 | none (inherits) | off / off | True | True | 70 / 70, 0, 0 | 1 | 2.1.356 | 8.5.0 |
| p6s-UstartShipped-sonnet-1 | True (1) | True / True | claude-sonnet-5-5 | claude-haiku-5-5 | haiku | off / off | True | True | 70 / 70, 0, 0 | 1 | 2.1.356 | 8.5.0 |
| p6s-UstartShipped-sonnet-2 | True (1) | True / True | claude-sonnet-5-5 | claude-haiku-5-5 | haiku | off / off | True | True | 70 / 70, 0, 0 | 1 | 2.1.356 | 8.5.0 |
| p6x-pilot-Ustart-haiku-1 | True (1) | True / True | claude-haiku-5-5 | claude-haiku-5-5 | not recorded | off / off | True | True | - / -, 0, 0 | 0 | 2.1.356 | 8.5.0 |

Cost reported by the runs read: $6.34 (task turns and the record questions).
