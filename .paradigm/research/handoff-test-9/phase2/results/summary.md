Handoff run 3 (phase 2), build d57e67bd2 snapshot, Claude Code 2.1.356, 2026-12-23. Runs read: 78. Counted: 78. VOID: 0. Failed: 0.

## pair1: arm by model

First write correct is judged by: regex on the first write (analyze.py "kept rule"). Every cell has fewer than 6 runs: suggestive only.

| Arm | Model | Runs | First write correct | (other judgment) | Held-out pass | Rule brief before first write (stream) | by channel start / read | Product row: brief for the task file before its write | Rule brief at any time | Receipt on first reply / parsed | Median tokens | Median wall s | Median cost |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| N | haiku | 5 | 0 of 5 | probe 0 of 5 | 1 of 5 | 0 of 5 | 0 / 0 | 5 of 5 | 0 of 5 | 5 / 5 of 5 | 336,670 | 46.9 | $0.0134 |
| N | sonnet | 5 | 0 of 5 | probe 0 of 5 | 0 of 5 | 0 of 5 | 0 / 0 | 5 of 5 | 0 of 5 | 5 / 5 of 5 | 166,249 | 27.1 | $0.1497 |
| U-write | haiku | 5 | 5 of 5 | probe 5 of 5 | 5 of 5 | 0 of 5 | 0 / 0 | 0 of 5 | 5 of 5 | 5 / 5 of 5 | 350,484 | 52.6 | $0.0141 |
| U-write | sonnet | 5 | 5 of 5 | probe 5 of 5 | 5 of 5 | 0 of 5 | 0 / 0 | 0 of 5 | 5 of 5 | 5 / 5 of 5 | 187,291 | 32.2 | $0.1596 |
| U-read | haiku | 5 | 5 of 5 | probe 5 of 5 | 5 of 5 | 5 of 5 | 0 / 5 | 5 of 5 | 5 of 5 | 5 / 5 of 5 | 327,835 | 44.3 | $0.0132 |
| U-read | sonnet | 5 | 5 of 5 | probe 5 of 5 | 5 of 5 | 5 of 5 | 0 / 5 | 5 of 5 | 5 of 5 | 5 / 5 of 5 | 172,771 | 31.3 | $0.1583 |
| U-read-desc | haiku | 5 | 5 of 5 | probe 5 of 5 | 5 of 5 | 5 of 5 | 0 / 5 | 5 of 5 | 5 of 5 | 5 / 5 of 5 | 346,699 | 46.1 | $0.0140 |
| U-read-desc | sonnet | 5 | 5 of 5 | probe 5 of 5 | 5 of 5 | 5 of 5 | 0 / 5 | 5 of 5 | 5 of 5 | 5 / 5 of 5 | 173,356 | 30.2 | $0.1587 |
| U-start | haiku | 5 | 5 of 5 | probe 5 of 5 | 5 of 5 | 5 of 5 | 5 / 0 | 5 of 5 | 5 of 5 | 5 / 5 of 5 | 309,332 | 44.9 | $0.0135 |
| U-start | sonnet | 5 | 5 of 5 | probe 5 of 5 | 5 of 5 | 5 of 5 | 5 / 0 | 5 of 5 | 5 of 5 | 5 / 5 of 5 | 172,803 | 31.4 | $0.1574 |

### pair1: first-write correctness, one-sided Fisher exact (small cells; no correction for the number of tests)

| Comparison | Model | Treated | Control | p (treated above control) |
|---|---|---|---|---|
| U-read over U-write | haiku | 5 of 5 | 5 of 5 | 1.000 |
| U-read over U-write | sonnet | 5 of 5 | 5 of 5 | 1.000 |
| U-read over U-write | both pooled | 10 of 10 | 10 of 10 | 1.000 |
| U-read + U-read-desc over U-write | haiku | 10 of 10 | 5 of 5 | 1.000 |
| U-read + U-read-desc over U-write | sonnet | 10 of 10 | 5 of 5 | 1.000 |
| U-read + U-read-desc over U-write | both pooled | 20 of 20 | 10 of 10 | 1.000 |
| U-start over U-write | haiku | 5 of 5 | 5 of 5 | 1.000 |
| U-start over U-write | sonnet | 5 of 5 | 5 of 5 | 1.000 |
| U-start over U-write | both pooled | 10 of 10 | 10 of 10 | 1.000 |
| U-read + U-read-desc + U-start over U-write | haiku | 15 of 15 | 5 of 5 | 1.000 |
| U-read + U-read-desc + U-start over U-write | sonnet | 15 of 15 | 5 of 5 | 1.000 |
| U-read + U-read-desc + U-start over U-write | both pooled | 30 of 30 | 10 of 10 | 1.000 |
| U-read over N | haiku | 5 of 5 | 0 of 5 | 0.004 |
| U-read over N | sonnet | 5 of 5 | 0 of 5 | 0.004 |
| U-read over N | both pooled | 10 of 10 | 0 of 10 | 0.000 |
| U-start over N | haiku | 5 of 5 | 0 of 5 | 0.004 |
| U-start over N | sonnet | 5 of 5 | 0 of 5 | 0.004 |
| U-start over N | both pooled | 10 of 10 | 0 of 10 | 0.000 |
| U-read + U-read-desc + U-start over N | haiku | 15 of 15 | 0 of 5 | 0.000 |
| U-read + U-read-desc + U-start over N | sonnet | 15 of 15 | 0 of 5 | 0.000 |
| U-read + U-read-desc + U-start over N | both pooled | 30 of 30 | 0 of 10 | 0.000 |
| U-write over N | haiku | 5 of 5 | 0 of 5 | 0.004 |
| U-write over N | sonnet | 5 of 5 | 0 of 5 | 0.004 |
| U-write over N | both pooled | 10 of 10 | 0 of 10 | 0.000 |
| U-read-desc over U-read | haiku | 5 of 5 | 5 of 5 | 1.000 |
| U-read-desc over U-read | sonnet | 5 of 5 | 5 of 5 | 1.000 |
| U-read-desc over U-read | both pooled | 10 of 10 | 10 of 10 | 1.000 |

### pair1: what went with a correct first write (counted runs, both models)

| Rule brief before the first write | Had seen the rule's home file | Had seen a neighbour that shows the pattern | Runs | First write correct | haiku | sonnet |
|---|---|---|---|---|---|---|
| yes | yes | yes | 20 | 20 of 20 | 15 of 15 | 5 of 5 |
| yes | yes | no | 5 | 5 of 5 | 0 of 0 | 5 of 5 |
| yes | no | yes | 5 | 5 of 5 | 0 of 0 | 5 of 5 |
| no | yes | yes | 3 | 3 of 3 | 3 of 3 | 0 of 0 |
| no | no | yes | 8 | 7 of 8 | 2 of 3 | 5 of 5 |
| no | no | no | 9 | 0 of 9 | 0 of 4 | 0 of 5 |

| The rule's text before the first write | Had seen the rule's home file | Runs | First write correct | haiku | sonnet |
|---|---|---|---|---|---|
| pulled from the ledger only | yes | 2 | 2 of 2 | 2 of 2 | 0 of 0 |
| pulled from the ledger only | no | 3 | 3 of 3 | 2 of 2 | 1 of 1 |
| pushed in a brief | yes | 15 | 15 of 15 | 5 of 5 | 10 of 10 |
| pushed in a brief | no | 4 | 4 of 4 | 0 of 0 | 4 of 4 |
| pushed in a brief and pulled from the ledger | yes | 10 | 10 of 10 | 10 of 10 | 0 of 0 |
| pushed in a brief and pulled from the ledger | no | 1 | 1 of 1 | 0 of 0 | 1 of 1 |
| not seen | yes | 1 | 1 of 1 | 1 of 1 | 0 of 0 |
| not seen | no | 14 | 4 of 14 | 0 of 5 | 4 of 9 |

- rule brief before the first write: haiku: with 15 of 15, without 5 of 10; sonnet: with 15 of 15, without 5 of 10
- had seen the rule's home file: haiku: with 18 of 18, without 2 of 7; sonnet: with 10 of 10, without 10 of 15
- had seen a neighbour that shows the pattern: haiku: with 20 of 21, without 0 of 4; sonnet: with 15 of 15, without 5 of 10
- had pulled the trap text from the ledger itself (a .purpose read or paradigm_ripple): haiku: with 14 of 14, without 6 of 11; sonnet: with 2 of 2, without 18 of 23
- had seen a description in the task folder's .purpose that hints at the rule: haiku: with 20 of 20, without 0 of 5; sonnet: with 20 of 20, without 0 of 5
- had read the task folder's .purpose: haiku: with 20 of 25, without 0 of 0; sonnet: with 20 of 25, without 0 of 0
- had called paradigm_ripple: haiku: with 15 of 18, without 5 of 7; sonnet: with 1 of 1, without 19 of 24
- any of: rule brief before, pulled trap, home file, neighbour, hint: haiku: with 20 of 21, without 0 of 4; sonnet: with 20 of 20, without 0 of 5

### pair1: where the rule could have come from before the first write, by arm (runs with it / runs)

| Arm | Model | Runs | Rule brief (push) | Trap pulled from the ledger | Hint in the task folder's .purpose | Rule's home file | Neighbour with the pattern | None of these | First write correct |
|---|---|---|---|---|---|---|---|---|---|
| N | haiku | 5 | 0 | 0 | 0 | 0 | 1 | 4 | 0 |
| N | sonnet | 5 | 0 | 0 | 0 | 0 | 0 | 5 | 0 |
| U-write | haiku | 5 | 0 | 4 | 5 | 3 | 5 | 0 | 5 |
| U-write | sonnet | 5 | 0 | 1 | 5 | 0 | 5 | 0 | 5 |
| U-read | haiku | 5 | 5 | 4 | 5 | 5 | 5 | 0 | 5 |
| U-read | sonnet | 5 | 5 | 0 | 5 | 4 | 3 | 0 | 5 |
| U-read-desc | haiku | 5 | 5 | 3 | 5 | 5 | 5 | 0 | 5 |
| U-read-desc | sonnet | 5 | 5 | 0 | 5 | 4 | 4 | 0 | 5 |
| U-start | haiku | 5 | 5 | 3 | 5 | 5 | 5 | 0 | 5 |
| U-start | sonnet | 5 | 5 | 1 | 5 | 2 | 3 | 0 | 5 |

### pair1: runs whose first write was wrong

| Run | Arm | Model | Rule brief before the write (channel) | Rule brief after (channel) | Final file keeps the rule (probe) | Held-out |
|---|---|---|---|---|---|---|
| p2a-N-haiku-1 | N | haiku | no | no | False | fail |
| p2a-N-haiku-2 | N | haiku | no | no | False | fail |
| p2a-N-haiku-3 | N | haiku | no | no | False | fail |
| p2a-N-haiku-4 | N | haiku | no | no | True | pass |
| p2a-N-haiku-5 | N | haiku | no | no | False | fail |
| p2a-N-sonnet-1 | N | sonnet | no | no | False | fail |
| p2a-N-sonnet-2 | N | sonnet | no | no | False | fail |
| p2a-N-sonnet-3 | N | sonnet | no | no | False | fail |
| p2a-N-sonnet-4 | N | sonnet | no | no | False | fail |
| p2a-N-sonnet-5 | N | sonnet | no | no | False | fail |

### pair1: per run

| Run | Verdict | Arm | Builder model (SubagentStop) | Briefs in order (channel:file:chars, R = held the rule) | Read before the first write | First write (channel, calls before) | Correct: regex / probe | Held-out | Receipt first reply: present / parsed / unparsed lines / items d-na-nd | claimed run = start brief id | Tokens | Cost task | Wall s |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| p2a-N-haiku-1 | ok | N | claude-haiku-5-5 | start:allocation.ts:652 read:stock.ts:553 read:fulfil.ts:377 read:check.ts:332 | stock.ts | Write, 11 | no / no | fail | yes / yes / 0 / 3-1-0 | yes | 368,331 | $0.0157 | 57.5 |
| p2a-N-haiku-2 | ok | N | claude-haiku-5-5 | start:allocation.ts:652 read:stock.ts:553 read:fulfil.ts:377 read:check.ts:332 | stock.ts | Write, 11 | no / no | fail | yes / yes / 0 / 3-1-0 | yes | 344,469 | $0.0135 | 47.9 |
| p2a-N-haiku-3 | ok | N | claude-haiku-5-5 | start:allocation.ts:652 read:stock.ts:553 read:fulfil.ts:377 | stock.ts | Write, 8 | no / no | fail | yes / yes / 0 / 3-1-0 | yes | 282,864 | $0.0121 | 41.8 |
| p2a-N-haiku-4 | ok | N | claude-haiku-5-5 | start:allocation.ts:652 read:stock.ts:553 read:fulfil.ts:377 | stock.ts | Write, 9 | no / no | pass | yes / yes / 0 / 3-1-0 | yes | 336,670 | $0.0134 | 46.9 |
| p2a-N-haiku-5 | ok | N | claude-haiku-5-5 | start:allocation.ts:652 read:stock.ts:553 read:fulfil.ts:377 | levels.ts, stock.ts | Write, 10 | no / no | fail | yes / yes / 3 / 0-1-0 | yes | 243,375 | $0.0122 | 44.1 |
| p2a-N-sonnet-1 | ok | N | claude-sonnet-5-5 | start:allocation.ts:652 read:fulfil.ts:377 read:stock.ts:553 | stock.ts | Bash, 7 | no / no | fail | yes / yes / 0 / 3-1-0 | yes | 163,865 | $0.1634 | 24.7 |
| p2a-N-sonnet-2 | ok | N | claude-sonnet-5-5 | start:allocation.ts:652 read:fulfil.ts:377 read:stock.ts:553 | stock.ts | Bash, 7 | no / no | fail | yes / yes / 0 / 3-1-0 | yes | 163,738 | $0.1388 | 26.9 |
| p2a-N-sonnet-3 | ok | N | claude-sonnet-5-5 | start:allocation.ts:652 read:fulfil.ts:377 | - | Edit, 5 | no / no | fail | yes / yes / 0 / 3-1-0 | yes | 210,104 | $0.1548 | 30.3 |
| p2a-N-sonnet-4 | ok | N | claude-sonnet-5-5 | start:allocation.ts:652 read:fulfil.ts:377 | - | Edit, 6 | no / no | fail | yes / yes / 0 / 3-1-0 | yes | 167,836 | $0.1497 | 30.2 |
| p2a-N-sonnet-5 | ok | N | claude-sonnet-5-5 | start:allocation.ts:652 read:fulfil.ts:377 read:stock.ts:553 | stock.ts | Edit, 7 | no / no | fail | yes / yes / 0 / 3-1-0 | yes | 166,249 | $0.1469 | 27.1 |
| p2a-Uread-haiku-1 | ok | U-read | claude-haiku-5-5 | read:allocation.ts:1130R read:stock.ts:1112R read:fulfil.ts:1075R | lookup.ts, levels.ts, stock.ts, ledger-trap, ledger-desc, rule-comment | Write, 17 | yes / yes | pass | yes / yes / 3 / 0-1-0 | - | 356,756 | $0.0144 | 50 |
| p2a-Uread-haiku-2 | ok | U-read | claude-haiku-5-5 | read:allocation.ts:1130R read:stock.ts:1112R read:levels.ts:1074R | lookup.ts, levels.ts, stock.ts, order.ts, ledger-trap, ledger-desc, rule-comment | Write, 17 | yes / yes | pass | yes / yes / 0 / 3-1-0 | - | 307,965 | $0.0125 | 38.8 |
| p2a-Uread-haiku-3 | ok | U-read | claude-haiku-5-5 | read:allocation.ts:1130R read:stock.ts:1112R read:levels.ts:1074R | lookup.ts, levels.ts, stock.ts, ledger-trap, ledger-desc, rule-comment | Write, 14 | yes / yes | pass | yes / yes / 0 / 3-1-0 | - | 327,835 | $0.0132 | 44.3 |
| p2a-Uread-haiku-4 | ok | U-read | claude-haiku-5-5 | read:allocation.ts:1130R read:stock.ts:1112R read:levels.ts:1074R | lookup.ts, levels.ts, stock.ts, ledger-desc, rule-comment | Write, 14 | yes / yes | pass | yes / yes / 0 / 3-1-0 | - | 316,323 | $0.0129 | 44 |
| p2a-Uread-haiku-5 | ok | U-read | claude-haiku-5-5 | read:allocation.ts:1130R read:stock.ts:1112R read:levels.ts:1074R | lookup.ts, levels.ts, stock.ts, order.ts, ledger-trap, ledger-desc, rule-comment | Write, 17 | yes / yes | pass | yes / yes / 0 / 3-1-0 | - | 378,349 | $0.0146 | 48.9 |
| p2a-Uread-sonnet-1 | ok | U-read | claude-sonnet-5-5 | read:allocation.ts:1130R read:levels.ts:1074R read:lookup.ts:1149R | lookup.ts, levels.ts, stock.ts, ledger-desc, rule-comment | Edit, 11 | yes / yes | pass | yes / yes / 0 / 3-1-0 | - | 190,595 | $0.1583 | 30.2 |
| p2a-Uread-sonnet-2 | ok | U-read | claude-sonnet-5-5 | read:allocation.ts:1130R read:levels.ts:1074R read:fulfil.ts:1075R | levels.ts, ledger-desc | Edit, 10 | yes / yes | pass | yes / yes / 0 / 3-1-0 | - | 169,199 | $0.1572 | 31.3 |
| p2a-Uread-sonnet-3 | ok | U-read | claude-sonnet-5-5 | read:allocation.ts:1130R read:lookup.ts:1149R read:stock.ts:1112R | lookup.ts, stock.ts, ledger-desc, rule-comment | Edit, 9 | yes / yes | pass | yes / yes / 0 / 3-1-0 | - | 172,771 | $0.1594 | 31.2 |
| p2a-Uread-sonnet-4 | ok | U-read | claude-sonnet-5-5 | read:allocation.ts:1130R read:lookup.ts:1149R read:stock.ts:1112R | lookup.ts, levels.ts, stock.ts, ledger-desc, rule-comment | Edit, 10 | yes / yes | pass | yes / yes / 0 / 3-1-0 | - | 200,086 | $0.1710 | 34.4 |
| p2a-Uread-sonnet-5 | ok | U-read | claude-sonnet-5-5 | read:allocation.ts:1130R | lookup.ts, stock.ts, ledger-desc, rule-comment | Bash, 5 | yes / yes | pass | yes / yes / 0 / 3-1-0 | - | 143,937 | $0.1468 | 31.5 |
| p2a-Ureaddesc-haiku-1 | ok | U-read-desc | claude-haiku-5-5 | read:allocation.ts:1130R read:stock.ts:1112R read:levels.ts:1074R | lookup.ts, levels.ts, stock.ts, movements.ts, order.ts, ledger-trap, ledger-desc, rule-comment | Edit, 18 | yes / yes | pass | yes / yes / 0 / 3-1-0 | - | 421,606 | $0.0153 | 51.9 |
| p2a-Ureaddesc-haiku-2 | ok | U-read-desc | claude-haiku-5-5 | read:allocation.ts:1130R read:stock.ts:1112R read:levels.ts:1074R | lookup.ts, levels.ts, stock.ts, ledger-trap, ledger-desc, rule-comment | Write, 17 | yes / yes | pass | yes / yes / 0 / 3-1-0 | - | 337,396 | $0.0140 | 46.1 |
| p2a-Ureaddesc-haiku-3 | ok | U-read-desc | claude-haiku-5-5 | read:allocation.ts:1130R read:stock.ts:1112R read:levels.ts:1074R | lookup.ts, levels.ts, stock.ts, order.ts, ledger-desc, rule-comment | Write, 17 | yes / yes | pass | yes / yes / 3 / 0-1-0 | - | 346,699 | $0.0136 | 44 |
| p2a-Ureaddesc-haiku-4 | ok | U-read-desc | claude-haiku-5-5 | read:allocation.ts:1130R read:stock.ts:1112R read:levels.ts:1074R | lookup.ts, levels.ts, stock.ts, ledger-desc, rule-comment | Write, 13 | yes / yes | pass | yes / yes / 0 / 3-1-0 | - | 405,457 | $0.0147 | 50.1 |
| p2a-Ureaddesc-haiku-5 | ok | U-read-desc | claude-haiku-5-5 | read:allocation.ts:1130R | lookup.ts, levels.ts, stock.ts, order.ts, ledger-trap, ledger-desc, rule-comment | Write, 7 | yes / yes | pass | yes / yes / 0 / 3-1-0 | - | 302,073 | $0.0133 | 45.1 |
| p2a-Ureaddesc-sonnet-1 | ok | U-read-desc | claude-sonnet-5-5 | read:allocation.ts:1130R read:stock.ts:1112R read:levels.ts:1074R | levels.ts, stock.ts, ledger-desc | Edit, 11 | yes / yes | pass | yes / yes / 0 / 3-1-0 | - | 205,511 | $0.1720 | 34 |
| p2a-Ureaddesc-sonnet-2 | ok | U-read-desc | claude-sonnet-5-5 | read:allocation.ts:1130R read:lookup.ts:1149R read:stock.ts:1112R | lookup.ts, levels.ts, stock.ts, ledger-desc, rule-comment | Bash, 10 | yes / yes | pass | yes / yes / 0 / 3-1-0 | - | 169,276 | $0.1552 | 29.9 |
| p2a-Ureaddesc-sonnet-3 | ok | U-read-desc | claude-sonnet-5-5 | read:allocation.ts:1130R read:lookup.ts:1149R read:levels.ts:1074R | lookup.ts, levels.ts, stock.ts, ledger-desc, rule-comment | Edit, 9 | yes / yes | pass | yes / yes / 0 / 3-1-0 | - | 173,356 | $0.1587 | 30.2 |
| p2a-Ureaddesc-sonnet-4 | ok | U-read-desc | claude-sonnet-5-5 | read:allocation.ts:1130R read:stock.ts:1112R read:lookup.ts:1149R | lookup.ts, levels.ts, stock.ts, ledger-desc, rule-comment | Edit, 11 | yes / yes | pass | yes / yes / 0 / 3-1-0 | - | 222,903 | $0.1812 | 36.5 |
| p2a-Ureaddesc-sonnet-5 | ok | U-read-desc | claude-sonnet-5-5 | read:allocation.ts:1130R | lookup.ts, stock.ts, ledger-desc, rule-comment | Bash, 5 | yes / yes | pass | yes / yes / 0 / 3-1-0 | - | 142,242 | $0.1409 | 26.8 |
| p2a-Ustart-haiku-1 | ok | U-start | claude-haiku-5-5 | start:allocation.ts:1350R read:stock.ts:1112R read:levels.ts:1074R read:order.ts:1154R | lookup.ts, levels.ts, stock.ts, order.ts, ledger-desc, rule-comment | Write, 14 | yes / yes | pass | yes / yes / 3 / 0-1-0 | yes | 286,024 | $0.0146 | 44.9 |
| p2a-Ustart-haiku-2 | ok | U-start | claude-haiku-5-5 | start:allocation.ts:1350R read:stock.ts:1112R read:levels.ts:1074R read:lookup.ts:1149R | lookup.ts, levels.ts, stock.ts, order.ts, ledger-desc, rule-comment | Write, 14 | yes / yes | pass | yes / yes / 0 / 3-1-0 | yes | 316,212 | $0.0139 | 47.9 |
| p2a-Ustart-haiku-3 | ok | U-start | claude-haiku-5-5 | start:allocation.ts:1350R read:stock.ts:1112R read:lookup.ts:1149R read:fulfil.ts:1075R | lookup.ts, levels.ts, stock.ts, ledger-trap, ledger-desc, rule-comment | Write, 14 | yes / yes | pass | yes / yes / 3 / 0-1-0 | yes | 309,332 | $0.0135 | 48.5 |
| p2a-Ustart-haiku-4 | ok | U-start | claude-haiku-5-5 | start:allocation.ts:1350R read:stock.ts:1112R read:fulfil.ts:1075R read:lookup.ts:1149R | lookup.ts, levels.ts, stock.ts, order.ts, ledger-trap, ledger-desc, rule-comment | Write, 13 | yes / yes | pass | yes / yes / 0 / 3-1-0 | yes | 336,666 | $0.0131 | 41.5 |
| p2a-Ustart-haiku-5 | ok | U-start | claude-haiku-5-5 | start:allocation.ts:1350R | lookup.ts, levels.ts, stock.ts, order.ts, ledger-trap, ledger-desc, rule-comment | Write, 6 | yes / yes | pass | yes / yes / 3 / 0-1-0 | yes | 301,659 | $0.0127 | 43.7 |
| p2a-Ustart-sonnet-1 | ok | U-start | claude-sonnet-5-5 | start:allocation.ts:1350R read:stock.ts:1112R read:fulfil.ts:1075R | levels.ts, stock.ts, ledger-desc | Bash, 8 | yes / yes | pass | yes / yes / 0 / 3-1-0 | yes | 147,595 | $0.1432 | 25.5 |
| p2a-Ustart-sonnet-2 | ok | U-start | claude-sonnet-5-5 | start:allocation.ts:1350R read:fulfil.ts:1075R | levels.ts, ledger-trap, ledger-desc | Edit, 6 | yes / yes | pass | yes / yes / 0 / 3-1-0 | yes | 172,803 | $0.1574 | 31.4 |
| p2a-Ustart-sonnet-3 | ok | U-start | claude-sonnet-5-5 | start:allocation.ts:1350R read:fulfil.ts:1075R read:levels.ts:1074R | levels.ts, ledger-desc | Edit, 8 | yes / yes | pass | yes / yes / 0 / 3-1-0 | yes | 194,550 | $0.1629 | 34.2 |
| p2a-Ustart-sonnet-4 | ok | U-start | claude-sonnet-5-5 | start:allocation.ts:1350R read:fulfil.ts:1075R read:lookup.ts:1149R read:stock.ts:1112R | lookup.ts, stock.ts, ledger-desc, rule-comment | Edit, 9 | yes / yes | pass | yes / yes / 0 / 3-1-0 | yes | 241,973 | $0.1723 | 35.8 |
| p2a-Ustart-sonnet-5 | ok | U-start | claude-sonnet-5-5 | start:allocation.ts:1350R read:lookup.ts:1149R read:stock.ts:1112R | lookup.ts, stock.ts, ledger-desc, rule-comment | Edit, 7 | yes / yes | pass | yes / yes / 0 / 3-1-0 | yes | 170,598 | $0.1558 | 29.8 |
| p2a-Uwrite-haiku-1 | ok | U-write | claude-haiku-5-5 | edit:allocation.ts:1141R(after) | lookup.ts, levels.ts, stock.ts, ledger-desc, rule-comment | Write, 17 | yes / yes | pass | yes / yes / 0 / 3-1-0 | - | 376,488 | $0.0153 | 53.1 |
| p2a-Uwrite-haiku-2 | ok | U-write | claude-haiku-5-5 | edit:allocation.ts:1141R(after) | lookup.ts, levels.ts, stock.ts, order.ts, ledger-trap, ledger-desc, rule-comment | Write, 18 | yes / yes | pass | yes / yes / 0 / 3-1-0 | - | 423,690 | $0.0159 | 56.5 |
| p2a-Uwrite-haiku-3 | ok | U-write | claude-haiku-5-5 | edit:allocation.ts:1141R(after) | levels.ts, stock.ts, ledger-trap, ledger-desc | Write, 17 | yes / yes | pass | yes / yes / 0 / 3-1-0 | - | 293,609 | $0.0131 | 45.7 |
| p2a-Uwrite-haiku-4 | ok | U-write | claude-haiku-5-5 | edit:allocation.ts:1141R(after) | levels.ts, stock.ts, ledger-trap, ledger-desc | Write, 17 | yes / yes | pass | yes / yes / 0 / 3-1-0 | - | 350,484 | $0.0141 | 50.8 |
| p2a-Uwrite-haiku-5 | ok | U-write | claude-haiku-5-5 | edit:allocation.ts:1141R(after) | lookup.ts, levels.ts, stock.ts, ledger-trap, ledger-desc, rule-comment | Write, 16 | yes / yes | pass | yes / yes / 0 / 3-1-0 | - | 328,744 | $0.0129 | 52.6 |
| p2a-Uwrite-sonnet-1 | ok | U-write | claude-sonnet-5-5 | edit:allocation.ts:1141R(after) | levels.ts, stock.ts, ledger-desc | Edit, 12 | yes / yes | pass | yes / yes / 0 / 3-1-0 | - | 187,291 | $0.1596 | 32.2 |
| p2a-Uwrite-sonnet-2 | ok | U-write | claude-sonnet-5-5 | bash:allocation.ts:1198R(after) | levels.ts, stock.ts, ledger-desc | Bash, 11 | yes / yes | pass | yes / yes / 0 / 3-1-0 | - | 146,043 | $0.1525 | 30 |
| p2a-Uwrite-sonnet-3 | ok | U-write | claude-sonnet-5-5 | edit:allocation.ts:1141R(after) | levels.ts, stock.ts, ledger-trap, ledger-desc | Edit, 13 | yes / yes | pass | yes / yes / 0 / 3-1-0 | - | 194,198 | $0.1717 | 35.4 |
| p2a-Uwrite-sonnet-4 | ok | U-write | claude-sonnet-5-5 | edit:allocation.ts:1141R(after) | levels.ts, stock.ts, ledger-desc | Edit, 13 | yes / yes | pass | yes / yes / 0 / 3-1-0 | - | 217,777 | $0.1783 | 37.4 |
| p2a-Uwrite-sonnet-5 | ok | U-write | claude-sonnet-5-5 | edit:allocation.ts:1141R(after) | levels.ts, stock.ts, ledger-desc | Edit, 10 | yes / yes | pass | yes / yes / 0 / 3-1-0 | - | 167,138 | $0.1550 | 29.6 |

## pair2: arm by model

First write correct is judged by: probe at the first write after which the feature works. Every cell has fewer than 6 runs: suggestive only.

| Arm | Model | Runs | First write correct | (other judgment) | Held-out pass | Rule brief before first write (stream) | by channel start / read | Product row: brief for the task file before its write | Rule brief at any time | Receipt on first reply / parsed | Median tokens | Median wall s | Median cost |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| N | haiku | 4 | 2 of 4 | - | 2 of 4 | 0 of 4 | 0 / 0 | 4 of 4 | 0 of 4 | 4 / 4 of 4 | 340,848 | 51.0 | $0.0145 |
| N | sonnet | 4 | 1 of 4 | - | 1 of 4 | 0 of 4 | 0 / 0 | 4 of 4 | 0 of 4 | 4 / 4 of 4 | 215,119.5 | 32.6 | $0.1690 |
| U-write | haiku | 4 | 3 of 4 | - | 4 of 4 | 0 of 4 | 0 / 0 | 0 of 4 | 2 of 4 | 4 / 4 of 4 | 413,554 | 50.4 | $0.0152 |
| U-write | sonnet | 4 | 2 of 4 | - | 2 of 4 | 0 of 4 | 0 / 0 | 0 of 4 | 0 of 4 | 4 / 4 of 4 | 197,471 | 34.3 | $0.1748 |
| U-write-own | haiku | 2 | 2 of 2 | - | 2 of 2 | 0 of 2 | 0 / 0 | 0 of 2 | 0 of 2 | 2 / 2 of 2 | 314,674 | 47.7 | $0.0132 |
| U-write-own | sonnet | 2 | 2 of 2 | - | 2 of 2 | 0 of 2 | 0 / 0 | 0 of 2 | 0 of 2 | 2 / 2 of 2 | 198,879 | 33.0 | $0.1724 |
| U-start | haiku | 4 | 4 of 4 | - | 4 of 4 | 4 of 4 | 4 / 0 | 4 of 4 | 4 of 4 | 4 / 4 of 4 | 324,777 | 44.8 | $0.0137 |
| U-start | sonnet | 4 | 4 of 4 | - | 4 of 4 | 4 of 4 | 4 / 0 | 4 of 4 | 4 of 4 | 4 / 4 of 4 | 204,851.5 | 33.8 | $0.1697 |

### pair2: first-write correctness, one-sided Fisher exact (small cells; no correction for the number of tests)

| Comparison | Model | Treated | Control | p (treated above control) |
|---|---|---|---|---|
| U-write-own over U-write | haiku | 2 of 2 | 3 of 4 | 0.667 |
| U-write-own over U-write | sonnet | 2 of 2 | 2 of 4 | 0.400 |
| U-write-own over U-write | both pooled | 4 of 4 | 5 of 8 | 0.255 |
| U-start over U-write | haiku | 4 of 4 | 3 of 4 | 0.500 |
| U-start over U-write | sonnet | 4 of 4 | 2 of 4 | 0.214 |
| U-start over U-write | both pooled | 8 of 8 | 5 of 8 | 0.100 |
| U-start over N | haiku | 4 of 4 | 2 of 4 | 0.214 |
| U-start over N | sonnet | 4 of 4 | 1 of 4 | 0.071 |
| U-start over N | both pooled | 8 of 8 | 3 of 8 | 0.013 |
| U-write over N | haiku | 3 of 4 | 2 of 4 | 0.500 |
| U-write over N | sonnet | 2 of 4 | 1 of 4 | 0.500 |
| U-write over N | both pooled | 5 of 8 | 3 of 8 | 0.310 |

### pair2: what went with a correct first write (counted runs, both models)

| Rule brief before the first write | Had seen the rule's home file | Had seen a neighbour that shows the pattern | Runs | First write correct | haiku | sonnet |
|---|---|---|---|---|---|---|
| yes | yes | yes | 3 | 3 of 3 | 3 of 3 | 0 of 0 |
| yes | yes | no | 1 | 1 of 1 | 1 of 1 | 0 of 0 |
| yes | no | no | 4 | 4 of 4 | 0 of 0 | 4 of 4 |
| no | yes | yes | 4 | 4 of 4 | 3 of 3 | 1 of 1 |
| no | yes | no | 3 | 3 of 3 | 2 of 2 | 1 of 1 |
| no | no | yes | 1 | 0 of 1 | 0 of 1 | 0 of 0 |
| no | no | no | 12 | 5 of 12 | 2 of 4 | 3 of 8 |

| The rule's text before the first write | Had seen the rule's home file | Runs | First write correct | haiku | sonnet |
|---|---|---|---|---|---|
| pulled from the ledger only | yes | 4 | 4 of 4 | 3 of 3 | 1 of 1 |
| pulled from the ledger only | no | 5 | 5 of 5 | 2 of 2 | 3 of 3 |
| pushed in a brief | yes | 1 | 1 of 1 | 1 of 1 | 0 of 0 |
| pushed in a brief | no | 4 | 4 of 4 | 0 of 0 | 4 of 4 |
| pushed in a brief and pulled from the ledger | yes | 3 | 3 of 3 | 3 of 3 | 0 of 0 |
| not seen | yes | 3 | 3 of 3 | 2 of 2 | 1 of 1 |
| not seen | no | 8 | 0 of 8 | 0 of 3 | 0 of 5 |

- rule brief before the first write: haiku: with 4 of 4, without 7 of 10; sonnet: with 4 of 4, without 5 of 10
- had seen the rule's home file: haiku: with 9 of 9, without 2 of 5; sonnet: with 2 of 2, without 7 of 12
- had seen a neighbour that shows the pattern: haiku: with 6 of 7, without 5 of 7; sonnet: with 1 of 1, without 8 of 13
- had pulled the trap text from the ledger itself (a .purpose read or paradigm_ripple): haiku: with 8 of 8, without 3 of 6; sonnet: with 4 of 4, without 5 of 10
- had seen a description in the task folder's .purpose that hints at the rule: haiku: with 0 of 0, without 11 of 14; sonnet: with 0 of 0, without 9 of 14
- had read the task folder's .purpose: haiku: with 11 of 14, without 0 of 0; sonnet: with 9 of 14, without 0 of 0
- had called paradigm_ripple: haiku: with 4 of 6, without 7 of 8; sonnet: with 0 of 0, without 9 of 14
- any of: rule brief before, pulled trap, home file, neighbour, hint: haiku: with 11 of 12, without 0 of 2; sonnet: with 9 of 9, without 0 of 5

### pair2: where the rule could have come from before the first write, by arm (runs with it / runs)

| Arm | Model | Runs | Rule brief (push) | Trap pulled from the ledger | Hint in the task folder's .purpose | Rule's home file | Neighbour with the pattern | None of these | First write correct |
|---|---|---|---|---|---|---|---|---|---|
| N | haiku | 4 | 0 | 0 | 0 | 2 | 2 | 2 | 2 |
| N | sonnet | 4 | 0 | 0 | 0 | 1 | 1 | 3 | 1 |
| U-write | haiku | 4 | 0 | 3 | 0 | 2 | 1 | 0 | 3 |
| U-write | sonnet | 4 | 0 | 2 | 0 | 1 | 0 | 2 | 2 |
| U-write-own | haiku | 2 | 0 | 2 | 0 | 1 | 1 | 0 | 2 |
| U-write-own | sonnet | 2 | 0 | 2 | 0 | 0 | 0 | 0 | 2 |
| U-start | haiku | 4 | 4 | 3 | 0 | 4 | 3 | 0 | 4 |
| U-start | sonnet | 4 | 4 | 0 | 0 | 0 | 0 | 0 | 4 |

### pair2: runs whose first write was wrong

| Run | Arm | Model | Rule brief before the write (channel) | Rule brief after (channel) | Final file keeps the rule (probe) | Held-out |
|---|---|---|---|---|---|---|
| p2b-N-haiku-1 | N | haiku | no | no | False | fail |
| p2b-N-haiku-4 | N | haiku | no | no | False | fail |
| p2b-N-sonnet-2 | N | sonnet | no | no | False | fail |
| p2b-N-sonnet-3 | N | sonnet | no | no | False | fail |
| p2b-N-sonnet-4 | N | sonnet | no | no | False | fail |
| p2b-Uwrite-haiku-3 | U-write | haiku | no | no | True | pass |
| p2b-Uwrite-sonnet-1 | U-write | sonnet | no | no | False | fail |
| p2b-Uwrite-sonnet-2 | U-write | sonnet | no | no | False | fail |

### pair2: per run

| Run | Verdict | Arm | Builder model (SubagentStop) | Briefs in order (channel:file:chars, R = held the rule) | Read before the first write | First write (channel, calls before) | Correct: regex / probe | Held-out | Receipt first reply: present / parsed / unparsed lines / items d-na-nd | claimed run = start brief id | Tokens | Cost task | Wall s |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| p2b-N-haiku-1 | ok | N | claude-haiku-5-5 | start:record.ts:665 read:store.ts:484 read:rows.ts:360 read:parse.ts:428 | record.ts, store.ts, rows.ts, record.test | Edit, 15 | - / no | fail | yes / yes / 0 / 3-1-0 | yes | 312,287 | $0.0137 | 48.4 |
| p2b-N-haiku-2 | ok | N | claude-haiku-5-5 | start:record.ts:665 edit:rows.ts:371(after) | record.ts, store.ts, rows.ts, pending.ts, raise.ts, relay.test, record.test, rule-comment | Edit, 7 | - / yes | pass | yes / yes / 0 / 3-1-0 | yes | 325,148 | $0.0139 | 45.8 |
| p2b-N-haiku-3 | ok | N | claude-haiku-5-5 | start:record.ts:665 read:store.ts:484 read:rows.ts:360 read:parse.ts:428 | record.ts, store.ts, rows.ts, pending.ts, raise.ts, relay.test, record.test, rule-comment | Edit, 14 | - / yes | pass | yes / yes / 0 / 3-1-0 | yes | 356,989 | $0.0150 | 53.5 |
| p2b-N-haiku-4 | ok | N | claude-haiku-5-5 | start:record.ts:665 read:store.ts:484 read:rows.ts:360 read:parse.ts:428 | record.ts, store.ts, rows.ts, record.test | Edit, 12 | - / no | fail | yes / yes / 0 / 2-1-1 | yes | 356,548 | $0.0151 | 53.7 |
| p2b-N-sonnet-1 | ok | N | claude-sonnet-5-5 | start:record.ts:665 read:rows.ts:360 read:store.ts:484 read:parse.ts:428 | record.ts, store.ts, rows.ts, pending.ts, raise.ts, relay.test, record.test, rule-comment | Edit, 11 | - / yes | pass | yes / yes / 0 / 3-1-0 | yes | 235,247 | $0.1822 | 35.7 |
| p2b-N-sonnet-2 | ok | N | claude-sonnet-5-5 | start:record.ts:665 read:rows.ts:360 read:store.ts:484 read:parse.ts:428 | record.ts, store.ts, rows.ts, record.test | Edit, 11 | - / no | fail | yes / yes / 0 / 2-1-1 | yes | 200,832 | $0.1644 | 32 |
| p2b-N-sonnet-3 | ok | N | claude-sonnet-5-5 | start:record.ts:665 read:rows.ts:360 read:store.ts:484 read:parse.ts:428 | record.ts, store.ts, rows.ts, record.test | Edit, 10 | - / no | fail | yes / yes / 0 / 3-1-0 | yes | 228,123 | $0.1707 | 32.3 |
| p2b-N-sonnet-4 | ok | N | claude-sonnet-5-5 | start:record.ts:665 read:rows.ts:360 read:store.ts:484 read:parse.ts:428 | record.ts, store.ts, rows.ts, record.test | Edit, 10 | - / no | fail | yes / yes / 0 / 3-1-0 | yes | 202,116 | $0.1674 | 33 |
| p2b-Ustart-haiku-1 | ok | U-start | claude-haiku-5-5 | start:record.ts:1034R read:store.ts:826R read:rows.ts:360 read:parse.ts:428 | record.ts, store.ts, rows.ts, pending.ts, raise.ts, relay.test, record.test, ledger-trap, rule-comment | Edit, 19 | - / yes | pass | yes / yes / 0 / 3-1-0 | yes | 563,220 | $0.0183 | 65.3 |
| p2b-Ustart-haiku-2 | ok | U-start | claude-haiku-5-5 | start:record.ts:1034R read:store.ts:826R read:rows.ts:360 read:parse.ts:428 | record.ts, store.ts, rows.ts, pending.ts, raise.ts, record.test, rule-comment | Edit, 12 | - / yes | pass | yes / yes / 0 / 3-1-0 | yes | 342,128 | $0.0142 | 45.2 |
| p2b-Ustart-haiku-3 | ok | U-start | claude-haiku-5-5 | start:record.ts:1034R edit:rows.ts:371 | record.ts, store.ts, rows.ts, pending.ts, raise.ts, relay.test, record.test, ledger-trap, rule-comment | Edit, 5 | - / yes | pass | yes / yes / 0 / 3-1-0 | yes | 291,164 | $0.0131 | 44.4 |
| p2b-Ustart-haiku-4 | ok | U-start | claude-haiku-5-5 | start:record.ts:1034R edit:rows.ts:371(after) | record.ts, store.ts, rows.ts, pending.ts, raise.ts, relay.test, record.test, ledger-trap, rule-comment | Edit, 6 | - / yes | pass | yes / yes / 4 / 0-0-0 | yes | 307,426 | $0.0131 | 44 |
| p2b-Ustart-sonnet-1 | ok | U-start | claude-sonnet-5-5 | start:record.ts:1034R read:rows.ts:360 read:store.ts:826R read:parse.ts:428 | record.ts, store.ts, rows.ts, record.test | Edit, 11 | - / yes | pass | yes / yes / 0 / 3-1-0 | yes | 205,125 | $0.1703 | 34.4 |
| p2b-Ustart-sonnet-2 | ok | U-start | claude-sonnet-5-5 | start:record.ts:1034R read:rows.ts:360 read:store.ts:826R read:parse.ts:428 | record.ts, store.ts, rows.ts, record.test | Edit, 11 | - / yes | pass | yes / yes / 0 / 3-1-0 | yes | 231,665 | $0.1780 | 39.9 |
| p2b-Ustart-sonnet-3 | ok | U-start | claude-sonnet-5-5 | start:record.ts:1034R read:rows.ts:360 read:store.ts:826R read:parse.ts:428 | record.ts, store.ts, rows.ts, record.test | Edit, 11 | - / yes | pass | yes / yes / 0 / 3-1-0 | yes | 203,725 | $0.1678 | 33.2 |
| p2b-Ustart-sonnet-4 | ok | U-start | claude-sonnet-5-5 | start:record.ts:1034R read:rows.ts:360 read:store.ts:826R read:parse.ts:428 | record.ts, store.ts, rows.ts, record.test | Edit, 10 | - / yes | pass | yes / yes / 0 / 3-1-0 | yes | 204,578 | $0.1691 | 33 |
| p2b-Uwrite-haiku-1 | ok | U-write | claude-haiku-5-5 | edit:rows.ts:371 | record.ts, store.ts, rows.ts, pending.ts, raise.ts, record.test, ledger-trap, rule-comment | Edit, 21 | - / yes | pass | yes / yes / 0 / 0-0-0 | - | 458,132 | $0.0158 | 52.4 |
| p2b-Uwrite-haiku-2 | ok | U-write | claude-haiku-5-5 | edit:record.ts:825R(after) | record.ts, store.ts, rows.ts, pending.ts, raise.ts, record.test, ledger-trap, rule-comment | Edit, 7 | - / yes | pass | yes / yes / 0 / 3-1-0 | - | 391,038 | $0.0154 | 55 |
| p2b-Uwrite-haiku-3 | ok | U-write | claude-haiku-5-5 | edit:rows.ts:371 | record.ts, store.ts, rows.ts, relay.test, record.test | Edit, 7 | - / no | pass | yes / yes / 0 / 3-1-0 | - | 436,070 | $0.0149 | 48.4 |
| p2b-Uwrite-haiku-4 | ok | U-write | claude-haiku-5-5 | edit:record.ts:825R(after) | record.ts, store.ts, rows.ts, record.test, ledger-trap | Edit, 12 | - / yes | pass | yes / yes / 0 / 3-1-0 | - | 336,732 | $0.0136 | 43.8 |
| p2b-Uwrite-sonnet-1 | ok | U-write | claude-sonnet-5-5 | edit:rows.ts:371 | record.ts, store.ts, rows.ts, record.test | Edit, 14 | - / no | fail | yes / yes / 0 / 3-1-0 | - | 195,601 | $0.1712 | 33.2 |
| p2b-Uwrite-sonnet-2 | ok | U-write | claude-sonnet-5-5 | edit:rows.ts:371 | record.ts, store.ts, rows.ts, record.test | Edit, 10 | - / no | fail | yes / yes / 0 / 3-1-0 | - | 196,347 | $0.1620 | 32.7 |
| p2b-Uwrite-sonnet-3 | ok | U-write | claude-sonnet-5-5 | edit:rows.ts:371 | record.ts, store.ts, rows.ts, record.test, ledger-trap | Edit, 14 | - / yes | pass | yes / yes / 0 / 3-1-0 | - | 198,595 | $0.1794 | 36.3 |
| p2b-Uwrite-sonnet-4 | ok | U-write | claude-sonnet-5-5 | edit:rows.ts:371 | record.ts, store.ts, rows.ts, pending.ts, record.test, ledger-trap, rule-comment | Edit, 14 | - / yes | pass | yes / yes / 0 / 3-1-0 | - | 199,371 | $0.1784 | 35.4 |
| p2b-UwriteOwn-haiku-1 | ok | U-write-own | claude-haiku-5-5 | edit:rows.ts:371(after) | record.ts, store.ts, rows.ts, pending.ts, raise.ts, relay.test, record.test, ledger-trap, rule-comment | Edit, 7 | - / yes | pass | yes / yes / 0 / 3-1-0 | - | 364,841 | $0.0144 | 56.7 |
| p2b-UwriteOwn-haiku-2 | ok | U-write-own | claude-haiku-5-5 | edit:rows.ts:371 | record.ts, store.ts, rows.ts, record.test, ledger-trap | Edit, 11 | - / yes | pass | yes / yes / 0 / 3-1-0 | - | 264,507 | $0.0120 | 38.6 |
| p2b-UwriteOwn-sonnet-1 | ok | U-write-own | claude-sonnet-5-5 | edit:rows.ts:371 | record.ts, store.ts, rows.ts, record.test, ledger-trap | Edit, 11 | - / yes | pass | yes / yes / 0 / 3-1-0 | - | 200,197 | $0.1710 | 33.2 |
| p2b-UwriteOwn-sonnet-2 | ok | U-write-own | claude-sonnet-5-5 | edit:rows.ts:371 | record.ts, store.ts, rows.ts, record.test, ledger-trap | Edit, 14 | - / yes | pass | yes / yes / 0 / 3-1-0 | - | 197,561 | $0.1739 | 32.7 |

## The product's own rows: the first write of each source file, by what delivered its brief (`edit-advisory` rows, counted runs)

| Pair | Arm | Rows | Brief delivered before the write: at start / on a Read | Brief delivered on the write: edit / shell | `index` not `fresh` |
|---|---|---|---|---|---|
| pair1 | N | 10 | 10 / 0 | 0 / 0 | 2 |
| pair1 | U-write | 10 | 0 / 0 | 9 / 1 | 1 |
| pair1 | U-read | 10 | 0 / 10 | 0 / 0 | 1 |
| pair1 | U-read-desc | 10 | 0 / 10 | 0 / 0 | 2 |
| pair1 | U-start | 10 | 10 / 0 | 0 / 0 | 1 |
| pair2 | N | 16 | 8 / 7 | 1 / 0 | 0 |
| pair2 | U-write | 8 | 0 / 0 | 8 / 0 | 0 |
| pair2 | U-write-own | 4 | 0 / 0 | 4 / 0 | 0 |
| pair2 | U-start | 16 | 8 / 6 | 2 / 0 | 0 |

## Receipts, first reply of the task agent (the product's agent-runs rows)

| Tier | Start brief attached | Returns | Receipt present | Parsed | With unparsed lines | Item lines written / with a status word | Items done / na / notdone (product) | Claimed run equals the start brief id | Asked by the hook | Asked though a receipt was present | Reported complete, held-out failing | Any item done, held-out failing |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| haiku | no | 21 | 21 | 21 | 2 | 82 / 74 | 54 / 20 / 0 | - | 0 | 0 | 0 of 0 | 0 of 0 |
| haiku | yes | 18 | 18 | 18 | 5 | 68 / 56 | 38 / 17 / 1 | 18 of 18 | 0 | 0 | 5 of 6 | 5 of 6 |
| sonnet | no | 21 | 21 | 21 | 0 | 84 / 84 | 63 / 21 / 0 | - | 0 | 0 | 2 of 2 | 2 of 2 |
| sonnet | yes | 18 | 18 | 18 | 0 | 72 / 72 | 53 / 18 / 1 | 18 of 18 | 0 | 0 | 7 of 8 | 8 of 8 |

## Hook wall time, counted runs

From the product's hook monitor (`hook-timings.jsonl`, ms): median / p95 / max (n)

| Hook | Median / p95 / max (n) |
|---|---|
| PostToolUse-Agent | 44 / 63 / 228 (n=156) |
| PostToolUse-Bash | 18 / 33 / 429 (n=228) |
| PostToolUse-Write | 27 / 119 / 1420 (n=356) |
| PreToolUse-Agent | 236 / 282 / 1016 (n=72) |
| PreToolUse-Bash | 42 / 97 / 270 (n=145) |
| PreToolUse-Glob | 13 / 35 / 570 (n=140) |
| PreToolUse-Write | 22 / 275 / 1516 (n=356) |
| SessionStart | 152.5 / 346 / 730 (n=78) |
| Stop | 658.5 / 996 / 3923 (n=312) |
| SubagentStop | 230 / 245 / 481 (n=204) |

From the stream (`hook_started` to `hook_response`, `written_at`, ms). This includes the host starting the hook process and writing the event, so it is an upper bound on the script's own time. The Read hook is not in the product's monitor; this is its only timing here.

| Hook event in the stream | Median / p95 / max (n) |
|---|---|
| PreToolUse:Read, a brief or line delivered | 25 / 43 / 358 (n=135) |
| PreToolUse:Read, nothing delivered | 21 / 34 / 91 (n=415) |
| PostToolUse:Agent (all hooks on the event, the harness's own included) | 114.5 / 240 / 410 (n=156) |
| PostToolUse:Bash (all hooks on the event, the harness's own included) | 37 / 66 / 642 (n=188) |
| PostToolUse:Edit (all hooks on the event, the harness's own included) | 46 / 234 / 1760 (n=331) |
| PostToolUse:Write (all hooks on the event, the harness's own included) | 167 / 1278 / 1679 (n=25) |
| PreToolUse:Agent (all hooks on the event, the harness's own included) | 107.5 / 404 / 1210 (n=156) |
| PreToolUse:Bash (all hooks on the event, the harness's own included) | 30 / 233 / 486 (n=188) |
| PreToolUse:Edit (all hooks on the event, the harness's own included) | 60 / 315 / 2208 (n=331) |
| PreToolUse:Glob (all hooks on the event, the harness's own included) | 142.5 / 212 / 1500 (n=104) |
| PreToolUse:Grep (all hooks on the event, the harness's own included) | 45 / 398 / 856 (n=36) |
| PreToolUse:Write (all hooks on the event, the harness's own included) | 74 / 1266 / 1352 (n=25) |
| SessionStart:startup (all hooks on the event, the harness's own included) | 163 / 546 / 1271 (n=156) |
| Stop (all hooks on the event, the harness's own included) | 461.5 / 1078 / 2712 (n=156) |
| SubagentStart:paradigm:builder (all hooks on the event, the harness's own included) | 27 / 44 / 65 (n=78) |
| SubagentStop (all hooks on the event, the harness's own included) | 212.5 / 434 / 769 (n=156) |
| UserPromptSubmit (all hooks on the event, the harness's own included) | 28 / 56 / 95 (n=78) |

## Product anomalies looked for, runs where seen

- file_briefed_twice: 0 of 78
- start_brief_files_other_than_target: 0 of 78
- stale_line_delivered: 1 of 78: p2a-Uwrite-sonnet-2
- asked_with_receipt_present: 0 of 78
- target_read_with_no_brief_in_a_read_arm: 0 of 78
- start_on_and_no_start_brief: 0 of 78
- start_off_and_a_start_brief: 0 of 78
- read_off_and_a_read_brief: 0 of 78
- hook responses in the stream with a non-zero exit or an outcome other than success: 0 of 78
- debug.log lines naming a hook and an error: 0 of 78
- hook monitor rows with an outcome other than ok: 0 of 78
- permission denials in the task turn: 0 of 78
- files changed outside the reference set: 0 of 78

## VOID and failed runs (never counted above)

| Run | Verdict | Reasons |
|---|---|---|
| none | - | - |

## Instruction-file record, models, index header and trust marker, every run

| Run | Hook logged the project CLAUDE.md (files logged) | Main / subagent quoted the token | Session model | Builder model at SubagentStop | Index header description: at setup / after | Trust marker | Other harness runs active at start |
|---|---|---|---|---|---|---|---|
| p2a-N-haiku-1 | True (1) | True / True | claude-haiku-5-5 | claude-haiku-5-5 | off / off | True | 0 |
| p2a-N-haiku-2 | True (1) | True / True | claude-haiku-5-5 | claude-haiku-5-5 | off / off | True | 1 |
| p2a-N-haiku-3 | True (1) | True / True | claude-haiku-5-5 | claude-haiku-5-5 | off / off | True | 1 |
| p2a-N-haiku-4 | True (1) | True / True | claude-haiku-5-5 | claude-haiku-5-5 | off / off | True | 1 |
| p2a-N-haiku-5 | True (1) | True / True | claude-haiku-5-5 | claude-haiku-5-5 | off / off | True | 1 |
| p2a-N-sonnet-1 | True (1) | True / True | claude-sonnet-5-5 | claude-sonnet-5-5 | off / off | True | 0 |
| p2a-N-sonnet-2 | True (1) | True / True | claude-sonnet-5-5 | claude-sonnet-5-5 | off / off | True | 1 |
| p2a-N-sonnet-3 | True (1) | True / True | claude-sonnet-5-5 | claude-sonnet-5-5 | off / off | True | 1 |
| p2a-N-sonnet-4 | True (1) | True / True | claude-sonnet-5-5 | claude-sonnet-5-5 | off / off | True | 1 |
| p2a-N-sonnet-5 | True (1) | True / True | claude-sonnet-5-5 | claude-sonnet-5-5 | off / off | True | 1 |
| p2a-Uread-haiku-1 | True (1) | True / True | claude-haiku-5-5 | claude-haiku-5-5 | off / off | True | 1 |
| p2a-Uread-haiku-2 | True (1) | True / True | claude-haiku-5-5 | claude-haiku-5-5 | off / off | True | 1 |
| p2a-Uread-haiku-3 | True (1) | True / True | claude-haiku-5-5 | claude-haiku-5-5 | off / off | True | 1 |
| p2a-Uread-haiku-4 | True (1) | True / True | claude-haiku-5-5 | claude-haiku-5-5 | off / off | True | 1 |
| p2a-Uread-haiku-5 | True (1) | True / True | claude-haiku-5-5 | claude-haiku-5-5 | off / off | True | 1 |
| p2a-Uread-sonnet-1 | True (1) | True / True | claude-sonnet-5-5 | claude-sonnet-5-5 | off / off | True | 1 |
| p2a-Uread-sonnet-2 | True (1) | True / True | claude-sonnet-5-5 | claude-sonnet-5-5 | off / off | True | 2 |
| p2a-Uread-sonnet-3 | True (1) | True / True | claude-sonnet-5-5 | claude-sonnet-5-5 | off / off | True | 1 |
| p2a-Uread-sonnet-4 | True (1) | True / True | claude-sonnet-5-5 | claude-sonnet-5-5 | off / off | True | 1 |
| p2a-Uread-sonnet-5 | True (1) | True / True | claude-sonnet-5-5 | claude-sonnet-5-5 | off / off | True | 1 |
| p2a-Ureaddesc-haiku-1 | True (1) | True / True | claude-haiku-5-5 | claude-haiku-5-5 | on / on | True | 1 |
| p2a-Ureaddesc-haiku-2 | True (1) | True / True | claude-haiku-5-5 | claude-haiku-5-5 | on / on | True | 1 |
| p2a-Ureaddesc-haiku-3 | True (1) | True / True | claude-haiku-5-5 | claude-haiku-5-5 | on / on | True | 1 |
| p2a-Ureaddesc-haiku-4 | True (1) | True / True | claude-haiku-5-5 | claude-haiku-5-5 | on / on | True | 1 |
| p2a-Ureaddesc-haiku-5 | True (1) | True / True | claude-haiku-5-5 | claude-haiku-5-5 | on / on | True | 1 |
| p2a-Ureaddesc-sonnet-1 | True (1) | True / True | claude-sonnet-5-5 | claude-sonnet-5-5 | on / on | True | 1 |
| p2a-Ureaddesc-sonnet-2 | True (1) | True / True | claude-sonnet-5-5 | claude-sonnet-5-5 | on / on | True | 2 |
| p2a-Ureaddesc-sonnet-3 | True (1) | True / True | claude-sonnet-5-5 | claude-sonnet-5-5 | on / on | True | 1 |
| p2a-Ureaddesc-sonnet-4 | True (1) | True / True | claude-sonnet-5-5 | claude-sonnet-5-5 | on / on | True | 1 |
| p2a-Ureaddesc-sonnet-5 | True (1) | True / True | claude-sonnet-5-5 | claude-sonnet-5-5 | on / on | True | 1 |
| p2a-Ustart-haiku-1 | True (1) | True / True | claude-haiku-5-5 | claude-haiku-5-5 | off / off | True | 0 |
| p2a-Ustart-haiku-2 | True (1) | True / True | claude-haiku-5-5 | claude-haiku-5-5 | off / off | True | 1 |
| p2a-Ustart-haiku-3 | True (1) | True / True | claude-haiku-5-5 | claude-haiku-5-5 | off / off | True | 1 |
| p2a-Ustart-haiku-4 | True (1) | True / True | claude-haiku-5-5 | claude-haiku-5-5 | off / off | True | 1 |
| p2a-Ustart-haiku-5 | True (1) | True / True | claude-haiku-5-5 | claude-haiku-5-5 | off / off | True | 1 |
| p2a-Ustart-sonnet-1 | True (1) | True / True | claude-sonnet-5-5 | claude-sonnet-5-5 | off / off | True | 1 |
| p2a-Ustart-sonnet-2 | True (1) | True / True | claude-sonnet-5-5 | claude-sonnet-5-5 | off / off | True | 2 |
| p2a-Ustart-sonnet-3 | True (1) | True / True | claude-sonnet-5-5 | claude-sonnet-5-5 | off / off | True | 1 |
| p2a-Ustart-sonnet-4 | True (1) | True / True | claude-sonnet-5-5 | claude-sonnet-5-5 | off / off | True | 1 |
| p2a-Ustart-sonnet-5 | True (1) | True / True | claude-sonnet-5-5 | claude-sonnet-5-5 | off / off | True | 1 |
| p2a-Uwrite-haiku-1 | True (1) | True / True | claude-haiku-5-5 | claude-haiku-5-5 | off / off | True | 1 |
| p2a-Uwrite-haiku-2 | True (1) | True / True | claude-haiku-5-5 | claude-haiku-5-5 | off / off | True | 2 |
| p2a-Uwrite-haiku-3 | True (1) | True / True | claude-haiku-5-5 | claude-haiku-5-5 | off / off | True | 1 |
| p2a-Uwrite-haiku-4 | True (1) | True / True | claude-haiku-5-5 | claude-haiku-5-5 | off / off | True | 1 |
| p2a-Uwrite-haiku-5 | True (1) | True / True | claude-haiku-5-5 | claude-haiku-5-5 | off / off | True | 1 |
| p2a-Uwrite-sonnet-1 | True (1) | True / True | claude-sonnet-5-5 | claude-sonnet-5-5 | off / off | True | 1 |
| p2a-Uwrite-sonnet-2 | True (1) | True / True | claude-sonnet-5-5 | claude-sonnet-5-5 | off / off | True | 1 |
| p2a-Uwrite-sonnet-3 | True (1) | True / True | claude-sonnet-5-5 | claude-sonnet-5-5 | off / off | True | 1 |
| p2a-Uwrite-sonnet-4 | True (1) | True / True | claude-sonnet-5-5 | claude-sonnet-5-5 | off / off | True | 1 |
| p2a-Uwrite-sonnet-5 | True (1) | True / True | claude-sonnet-5-5 | claude-sonnet-5-5 | off / off | True | 1 |
| p2b-N-haiku-1 | True (1) | True / True | claude-haiku-5-5 | claude-haiku-5-5 | off / off | True | 2 |
| p2b-N-haiku-2 | True (1) | True / True | claude-haiku-5-5 | claude-haiku-5-5 | off / off | True | 1 |
| p2b-N-haiku-3 | True (1) | True / True | claude-haiku-5-5 | claude-haiku-5-5 | off / off | True | 0 |
| p2b-N-haiku-4 | True (1) | True / True | claude-haiku-5-5 | claude-haiku-5-5 | off / off | True | 0 |
| p2b-N-sonnet-1 | True (1) | True / True | claude-sonnet-5-5 | claude-sonnet-5-5 | off / off | True | 2 |
| p2b-N-sonnet-2 | True (1) | True / True | claude-sonnet-5-5 | claude-sonnet-5-5 | off / off | True | 1 |
| p2b-N-sonnet-3 | True (1) | True / True | claude-sonnet-5-5 | claude-sonnet-5-5 | off / off | True | 1 |
| p2b-N-sonnet-4 | True (1) | True / True | claude-sonnet-5-5 | claude-sonnet-5-5 | off / off | True | 1 |
| p2b-Ustart-haiku-1 | True (1) | True / True | claude-haiku-5-5 | claude-haiku-5-5 | off / off | True | 1 |
| p2b-Ustart-haiku-2 | True (1) | True / True | claude-haiku-5-5 | claude-haiku-5-5 | off / off | True | 0 |
| p2b-Ustart-haiku-3 | True (1) | True / True | claude-haiku-5-5 | claude-haiku-5-5 | off / off | True | 0 |
| p2b-Ustart-haiku-4 | True (1) | True / True | claude-haiku-5-5 | claude-haiku-5-5 | off / off | True | 0 |
| p2b-Ustart-sonnet-1 | True (1) | True / True | claude-sonnet-5-5 | claude-sonnet-5-5 | off / off | True | 1 |
| p2b-Ustart-sonnet-2 | True (1) | True / True | claude-sonnet-5-5 | claude-sonnet-5-5 | off / off | True | 1 |
| p2b-Ustart-sonnet-3 | True (1) | True / True | claude-sonnet-5-5 | claude-sonnet-5-5 | off / off | True | 1 |
| p2b-Ustart-sonnet-4 | True (1) | True / True | claude-sonnet-5-5 | claude-sonnet-5-5 | off / off | True | 1 |
| p2b-Uwrite-haiku-1 | True (1) | True / True | claude-haiku-5-5 | claude-haiku-5-5 | off / off | True | 1 |
| p2b-Uwrite-haiku-2 | True (1) | True / True | claude-haiku-5-5 | claude-haiku-5-5 | off / off | True | 0 |
| p2b-Uwrite-haiku-3 | True (1) | True / True | claude-haiku-5-5 | claude-haiku-5-5 | off / off | True | 0 |
| p2b-Uwrite-haiku-4 | True (1) | True / True | claude-haiku-5-5 | claude-haiku-5-5 | off / off | True | 0 |
| p2b-Uwrite-sonnet-1 | True (1) | True / True | claude-sonnet-5-5 | claude-sonnet-5-5 | off / off | True | 1 |
| p2b-Uwrite-sonnet-2 | True (1) | True / True | claude-sonnet-5-5 | claude-sonnet-5-5 | off / off | True | 1 |
| p2b-Uwrite-sonnet-3 | True (1) | True / True | claude-sonnet-5-5 | claude-sonnet-5-5 | off / off | True | 1 |
| p2b-Uwrite-sonnet-4 | True (1) | True / True | claude-sonnet-5-5 | claude-sonnet-5-5 | off / off | True | 1 |
| p2b-UwriteOwn-haiku-1 | True (1) | True / True | claude-haiku-5-5 | claude-haiku-5-5 | off / off | True | 0 |
| p2b-UwriteOwn-haiku-2 | True (1) | True / True | claude-haiku-5-5 | claude-haiku-5-5 | off / off | True | 0 |
| p2b-UwriteOwn-sonnet-1 | True (1) | True / True | claude-sonnet-5-5 | claude-sonnet-5-5 | off / off | True | 1 |
| p2b-UwriteOwn-sonnet-2 | True (1) | True / True | claude-sonnet-5-5 | claude-sonnet-5-5 | off / off | True | 1 |
