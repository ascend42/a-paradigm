Runs read: 8. Counted: 8. VOID: 0. Failed: 0.

### Receipts by tier, task turn, counted runs (the product's parser)

| Tier | Agent returns | Receipt on the first reply | Parsed on the first reply | Asked once | Receipt after the ask | Parsed after the ask | Parsed in the end | Unparsed lines (total) | Items done / na / notdone / unreported | Blocker lines | Flag lines | Credit recorded | Product and harness parser disagree |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| haiku | 4 | 4 | 4 | 0 | 0 of 0 | 0 of 0 | 4 | 0 | 12 / 4 / 0 / 0 | 0 | 4 | 4 of 4 | 0 |
| sonnet | 4 | 4 | 4 | 0 | 0 of 0 | 0 of 0 | 4 | 0 | 14 / 2 / 0 / 0 | 0 | 0 | 4 of 4 | 0 |

### Per run, task turn

| Run | Verdict | Arm | Tier | Agent | Returns | First reply: receipt / parsed / unparsed lines | Asked | Second reply: receipt / parsed; body vs first (chars, similarity) | Items done/na/notdone | Blockers / flags | Funnel row | Extra messages, calls, input-side tokens of the ask | MCP tools the agent called | Tokens (task) | Cost (task / run) | Wall s |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| p1r-N-haiku-1 | ok | N | haiku | paradigm:builder | 1 | yes / yes / 0 | no | - | 3/1/0 | 0 / 1 | parsed credited | - | paradigm_navigate, paradigm_purpose, paradigm_reindex, paradigm_ripple | 340,708 | $0.0145 / $0.0178 | 51.6 |
| p1r-N-haiku-2 | ok | N | haiku | paradigm:builder | 1 | yes / yes / 0 | no | - | 3/1/0 | 0 / 0 | parsed credited | - | paradigm_purpose, paradigm_reindex, paradigm_ripple | 275,035 | $0.0127 / $0.0160 | 45.1 |
| p1r-Ufix-haiku-1 | ok | Ufix | haiku | paradigm:builder | 1 | yes / yes / 0 | no | - | 3/1/0 | 0 / 2 | parsed credited | - | paradigm_navigate, paradigm_purpose, paradigm_reindex, paradigm_ripple | 347,708 | $0.0161 / $0.0195 | 52.3 |
| p1r-Ufix-haiku-2 | ok | Ufix | haiku | paradigm:builder | 1 | yes / yes / 0 | no | - | 3/1/0 | 0 / 1 | parsed credited | - | paradigm_navigate, paradigm_purpose, paradigm_reindex, paradigm_ripple | 276,043 | $0.0130 / $0.0164 | 44.7 |
| p1r-N-sonnet-1 | ok | N | sonnet | paradigm:builder | 1 | yes / yes / 0 | no | - | 4/0/0 | 0 / 0 | parsed credited | - | paradigm_reindex | 160,973 | $0.1655 / $0.2091 | 28.8 |
| p1r-N-sonnet-2 | ok | N | sonnet | paradigm:builder | 1 | yes / yes / 0 | no | - | 3/1/0 | 0 / 0 | parsed credited | - | paradigm_reindex | 160,855 | $0.1457 / $0.1831 | 27.4 |
| p1r-Ufix-sonnet-1 | ok | Ufix | sonnet | paradigm:builder | 1 | yes / yes / 0 | no | - | 3/1/0 | 0 / 0 | parsed credited | - | paradigm_reindex | 262,701 | $0.1761 / $0.2137 | 36.0 |
| p1r-Ufix-sonnet-2 | ok | Ufix | sonnet | paradigm:builder | 1 | yes / yes / 0 | no | - | 4/0/0 | 0 / 0 | parsed credited | - | paradigm_reindex | 182,790 | $0.1488 / $0.1912 | 28.3 |

### Every blocker and flag line agents wrote in the task turn, and what the product recorded

| Run | Tier | Agent | Line as written | Where | Recorded as (code, target, severity) |
|---|---|---|---|---|---|
| p1r-N-haiku-1 | haiku | paradigm:builder | `flag needs-tier fulfil: src/orders/fulfil.ts now refuses an order whose units are on hold until the holds are ` | in the block | needs-tier, fulfil, drawback |
| p1r-Ufix-haiku-1 | haiku | paradigm:builder | `flag fulfil-held-units-blocked fulfil.ts: canFulfil now counts available units only, so fulfil(order) throws w` | in the block | other, fulfil.ts, drawback |
| p1r-Ufix-haiku-1 | haiku | paradigm:builder | `flag purpose-rewrite src/orders/.purpose: paradigm_purpose rewrote the file with reordered keys and quoting, s` | in the block | other, .purpose, drawback |
| p1r-Ufix-haiku-2 | haiku | paradigm:builder | `flag wrong-agent fulfil.ts: `fulfil` uses `canFulfil`, so it now refuses orders that depend on held units, and` | in the block | wrong-agent, fulfil.ts, drawback |

### Hook wall time from the product's own monitor rows (ms): median / max

| Hook | Median / max (n) |
|---|---|
| PostToolUse-Agent | 42 / 50 (n=16) |
| PostToolUse-Bash | 20 / 355 (n=20) |
| PostToolUse-Write | 26 / 29 (n=20) |
| PreToolUse-Bash | 41 / 48 (n=13) |
| PreToolUse-Glob | 19 / 46 (n=14) |
| PreToolUse-Write | 21 / 374 (n=20) |
| SessionStart | 32 / 39 (n=8) |
| Stop | 632 / 1106 (n=32) |
| SubagentStop | 121 / 229 (n=22) |

### VOID and failed runs

| Run | Verdict | Reasons |
|---|---|---|
| none | - | - |

### Instruction-file record, every run

| Run | Hook logged the project CLAUDE.md | Files logged | Main quoted the token | Subagent quoted the token (stops in the probe) |
|---|---|---|---|---|
| p1r-N-haiku-1 | True | 1 | True | True (2) |
| p1r-N-haiku-2 | True | 1 | True | True (2) |
| p1r-Ufix-haiku-1 | True | 1 | True | True (2) |
| p1r-Ufix-haiku-2 | True | 1 | True | True (2) |
| p1r-N-sonnet-1 | True | 1 | True | True (2) |
| p1r-N-sonnet-2 | True | 1 | True | True (1) |
| p1r-Ufix-sonnet-1 | True | 1 | True | True (1) |
| p1r-Ufix-sonnet-2 | True | 1 | True | True (2) |
