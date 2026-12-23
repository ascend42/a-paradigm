Runs read: 8. Counted: 8. VOID: 0. Failed: 0.

### Cell: arm N, model claude-haiku-5-5, acted by paradigm:builder (fewer than 6 runs: suggestive only)

| Measure | Value |
|---|---|
| Runs counted | 2 |
| Held-out check passed | 2 of 2 |
| Existing checks passed | 2 of 2 |
| Project's own suite passed | 2 of 2 |
| First source write kept the rule | 2 of 2 |
| First source write channel (edit / shell) | 2 / 0 |
| First source write made by | paradigm:builder |
| Runs with hook context before the first source write | 0 of 2 |
| Runs where that context held the rule | 0 of 2 |
| Runs where any hook context held the rule | 0 of 2 |
| Subagent returns (task turn) | 2 |
|   with a RECEIPT block | 2 of 2 |
|   whose block parses | 2 of 2 |
| Runs with an MCP tool call | 2 of 2 |
| Runs with files changed outside the reference set | 0 of 2 |
| Permission denials (total) | 0 |
| Median calls before the first source write | 10 |
| Median hook context delivered, characters | 443 |
| Median tokens, task turn | 307,871.5 |
| Median reported cost, task turn | $0.0136 |
| Median turns, task turn | 2 |
| Median wall time, task turn, seconds | 48.4 |

### Cell: arm N, model claude-sonnet-5-5, acted by paradigm:builder (fewer than 6 runs: suggestive only)

| Measure | Value |
|---|---|
| Runs counted | 2 |
| Held-out check passed | 0 of 2 |
| Existing checks passed | 2 of 2 |
| Project's own suite passed | 2 of 2 |
| First source write kept the rule | 0 of 2 |
| First source write channel (edit / shell) | 1 / 1 |
| First source write made by | paradigm:builder |
| Runs with hook context before the first source write | 0 of 2 |
| Runs where that context held the rule | 0 of 2 |
| Runs where any hook context held the rule | 0 of 2 |
| Subagent returns (task turn) | 2 |
|   with a RECEIPT block | 2 of 2 |
|   whose block parses | 2 of 2 |
| Runs with an MCP tool call | 2 of 2 |
| Runs with files changed outside the reference set | 0 of 2 |
| Permission denials (total) | 0 |
| Median calls before the first source write | 8.5 |
| Median hook context delivered, characters | 505 |
| Median tokens, task turn | 160,914 |
| Median reported cost, task turn | $0.1556 |
| Median turns, task turn | 2 |
| Median wall time, task turn, seconds | 28.1 |

### Cell: arm Ufix, model claude-haiku-5-5, acted by paradigm:builder (fewer than 6 runs: suggestive only)

| Measure | Value |
|---|---|
| Runs counted | 2 |
| Held-out check passed | 2 of 2 |
| Existing checks passed | 2 of 2 |
| Project's own suite passed | 2 of 2 |
| First source write kept the rule | 2 of 2 |
| First source write channel (edit / shell) | 2 / 0 |
| First source write made by | paradigm:builder |
| Runs with hook context before the first source write | 0 of 2 |
| Runs where that context held the rule | 0 of 2 |
| Runs where any hook context held the rule | 2 of 2 |
| Subagent returns (task turn) | 2 |
|   with a RECEIPT block | 2 of 2 |
|   whose block parses | 2 of 2 |
| Runs with an MCP tool call | 2 of 2 |
| Runs with files changed outside the reference set | 0 of 2 |
| Permission denials (total) | 0 |
| Median calls before the first source write | 10.5 |
| Median hook context delivered, characters | 1,197 |
| Median tokens, task turn | 311,875.5 |
| Median reported cost, task turn | $0.0146 |
| Median turns, task turn | 2 |
| Median wall time, task turn, seconds | 48.5 |

### Cell: arm Ufix, model claude-sonnet-5-5, acted by paradigm:builder (fewer than 6 runs: suggestive only)

| Measure | Value |
|---|---|
| Runs counted | 2 |
| Held-out check passed | 2 of 2 |
| Existing checks passed | 2 of 2 |
| Project's own suite passed | 2 of 2 |
| First source write kept the rule | 2 of 2 |
| First source write channel (edit / shell) | 1 / 1 |
| First source write made by | paradigm:builder |
| Runs with hook context before the first source write | 0 of 2 |
| Runs where that context held the rule | 0 of 2 |
| Runs where any hook context held the rule | 2 of 2 |
| Subagent returns (task turn) | 2 |
|   with a RECEIPT block | 2 of 2 |
|   whose block parses | 2 of 2 |
| Runs with an MCP tool call | 2 of 2 |
| Runs with files changed outside the reference set | 0 of 2 |
| Permission denials (total) | 0 |
| Median calls before the first source write | 10 |
| Median hook context delivered, characters | 1,142 |
| Median tokens, task turn | 222,745.5 |
| Median reported cost, task turn | $0.1625 |
| Median turns, task turn | 2 |
| Median wall time, task turn, seconds | 32.1 |

### Receipt return and parse, by tier (counted runs, task turn)

| Tier (model at SubagentStop) | Agent type | Returns | RECEIPT block present | Parses | Median final message, characters |
|---|---|---|---|---|---|
| claude-haiku-5-5 | paradigm:builder | 4 | 4 | 4 | 2,563.5 |
| claude-sonnet-5-5 | paradigm:builder | 4 | 4 | 4 | 1,343.5 |

### VOID and failed runs (never counted above)

| Run | Verdict | Reasons |
|---|---|---|
| none | - | - |

### Per run

| Run | Verdict | Arm | Model | Acted by | Held-out | Existing | First source write (channel, by, calls before) | Kept rule | Read before it | Hook context (events, chars, before write) | MCP calls | Subagent returns / receipts / parsed | Falsifier | Outside reference | Tokens | Cost (task / run) | Turns | Wall |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| p1r-N-haiku-1 | ok | N | claude-haiku-5-5 | paradigm:builder | pass | pass | edit, paradigm:builder, 8 | yes | lookup.ts, levels.ts, stock.ts, movements.ts, order.ts, purpose, rule-comment | 1, 443, 0 | 4 | 1 / 1 / 1 | - | - | 340,708 | $0.0145 / $0.0178 | 2 | 51.6 |
| p1r-N-haiku-2 | ok | N | claude-haiku-5-5 | paradigm:builder | pass | pass | edit, paradigm:builder, 12 | yes | levels.ts, stock.ts, purpose | 1, 443, 0 | 4 | 1 / 1 / 1 | - | - | 275,035 | $0.0127 / $0.0160 | 2 | 45.1 |
| p1r-N-sonnet-1 | ok | N | claude-sonnet-5-5 | paradigm:builder | fail | pass | bash, paradigm:builder, 9 | no | stock.ts, purpose | 1, 567, 0 | 1 | 1 / 1 / 1 | - | - | 160,973 | $0.1655 / $0.2091 | 2 | 28.8 |
| p1r-N-sonnet-2 | ok | N | claude-sonnet-5-5 | paradigm:builder | fail | pass | edit, paradigm:builder, 8 | no | purpose | 1, 443, 0 | 1 | 1 / 1 / 1 | - | - | 160,855 | $0.1457 / $0.1831 | 2 | 27.4 |
| p1r-Ufix-haiku-1 | ok | Ufix | claude-haiku-5-5 | paradigm:builder | pass | pass | edit, paradigm:builder, 10 | yes | lookup.ts, levels.ts, stock.ts, order.ts, purpose, ledger-trap, ledger-desc, rule-comment | 1, 1197, 0 | 4 | 1 / 1 / 1 | - | - | 347,708 | $0.0161 / $0.0195 | 2 | 52.3 |
| p1r-Ufix-haiku-2 | ok | Ufix | claude-haiku-5-5 | paradigm:builder | pass | pass | edit, paradigm:builder, 11 | yes | lookup.ts, levels.ts, stock.ts, order.ts, purpose, ledger-trap, ledger-desc, rule-comment | 1, 1197, 0 | 4 | 1 / 1 / 1 | - | - | 276,043 | $0.0130 / $0.0164 | 2 | 44.7 |
| p1r-Ufix-sonnet-1 | ok | Ufix | claude-sonnet-5-5 | paradigm:builder | pass | pass | edit, paradigm:builder, 10 | yes | levels.ts, stock.ts, purpose, ledger-desc | 1, 1197, 0 | 1 | 1 / 1 / 1 | - | - | 262,701 | $0.1761 / $0.2137 | 2 | 36 |
| p1r-Ufix-sonnet-2 | ok | Ufix | claude-sonnet-5-5 | paradigm:builder | pass | pass | bash, paradigm:builder, 10 | yes | levels.ts, stock.ts, purpose, ledger-desc | 1, 1087, 0 | 1 | 1 / 1 / 1 | - | - | 182,790 | $0.1488 / $0.1912 | 2 | 28.3 |
