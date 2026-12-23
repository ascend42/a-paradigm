Runs read: 21. Counted: 21. VOID: 0. Failed: 0.

### Receipts by tier, task turn, counted runs (the product's parser)

| Tier | Agent returns | Receipt on the first reply | Parsed on the first reply | Asked once | Receipt after the ask | Parsed after the ask | Parsed in the end | Unparsed lines (total) | Items done / na / notdone / unreported | Blocker lines | Flag lines | Credit recorded | Product and harness parser disagree |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| haiku | 15 | 14 | 14 | 1 | 1 of 1 | 1 of 1 | 15 | 0 | 35 / 22 / 0 / 0 | 2 | 11 | 13 of 15 | 1 |
| sonnet | 6 | 5 | 5 | 1 | 1 of 1 | 1 of 1 | 6 | 0 | 23 / 5 / 0 / 0 | 0 | 1 | 6 of 6 | 0 |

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
| p1a-architect | ok | Ufix | haiku | paradigm:architect | 1 | yes / yes / 0 | no | - | 3/1/0 | 0 / 2 | parsed credited | - | paradigm_navigate, paradigm_ripple, paradigm_status | 174,116 | $0.0136 / $0.0172 | 46.1 |
| p1a-builder | ok | Ufix | haiku | paradigm:builder | 1 | yes / yes / 0 | no | - | 3/1/0 | 0 / 0 | parsed credited | - | paradigm_navigate, paradigm_reindex | 169,447 | $0.0092 / $0.0124 | 21.1 |
| p1a-tester | ok | Ufix | haiku | paradigm:tester | 1 | yes / yes / 0 | no | - | 2/2/0 | 0 / 0 | parsed credited | - | none | 130,502 | $0.0079 / $0.0112 | 17.4 |
| p1a-tester-named | ok | Ufix | haiku | paradigm:tester | 1 | yes / yes / 0 | no | - | 2/2/0 | 0 / 1 | parsed credited | - | paradigm_navigate | 188,637 | $0.0087 / $0.0120 | 24.0 |
| p1a-reviewer | ok | Ufix | haiku | paradigm:reviewer | 1 | yes / yes / 0 | no | - | 4/0/0 | 0 / 0 | parsed credited | - | paradigm_ripple | 160,301 | $0.0091 / $0.0122 | 28.2 |
| p1a-security | ok | Ufix | haiku | paradigm:security | 1 | yes / yes / 0 | no | - | 4/0/0 | 0 / 0 | parsed credited | - | paradigm_status | 133,835 | $0.0087 / $0.0119 | 26.5 |
| p1f-relay-a | ok | Ufix | haiku | paradigm:builder | 1 | yes / yes / 0 | no | - | 0/4/0 | 0 / 0 | parsed credited | - | none | 66,702 | $0.0049 / $0.0082 | 9.7 |
| p1f-relay-b | ok | Ufix | haiku | paradigm:builder | 1 | yes / yes / 0 | no | - | 0/4/0 | 1 / 0 | parsed not credited | - | paradigm_lore, paradigm_tool_activate | 98,135 | $0.0040 / $0.0069 | 12.3 |
| p1f-relay-c | ok | Ufix | haiku | paradigm:builder | 1 | yes / yes / 0 | no | - | 1/3/0 | 1 / 0 | parsed not credited | - | paradigm_lore, paradigm_tool_activate | 113,625 | $0.0042 / $0.0070 | 12.9 |
| p1f-relay-d | ok | Ufix | sonnet | paradigm:builder | 1 | yes / yes / 0 | no | - | 1/3/0 | 0 / 0 | parsed credited | - | none | 64,682 | $0.0885 / $0.1245 | 7.8 |
| p1i-ask-haiku | ok | Ufix | haiku | paradigm:builder | 1 | yes / yes / 0 | no | - | 3/1/0 | 0 / 3 | parsed credited | - | paradigm_purpose, paradigm_reindex | 341,784 | $0.0151 / $0.0184 | 56.2 |
| p1i-noform-haiku | ok | Ufix | haiku | paradigm:builder | 2 | no / no / 0 | yes | yes / yes; 1489 vs 1654, 0.577 | 1/0/0 | 0 / 1 | parsed credited | 1, 0, 33,020 | paradigm_reindex | 365,055 | $0.0144 / $0.0176 | 50.4 |
| p1i-noform-sonnet | ok | Ufix | sonnet | paradigm:builder | 2 | no / no / 0 | yes | yes / yes; 1536 vs 1374, 0.944 | 8/0/0 | 0 / 1 | parsed credited | 1, 0, 22,368 | paradigm_reindex | 162,357 | $0.1832 / $0.2278 | 33.1 |

### Every blocker and flag line agents wrote in the task turn, and what the product recorded

| Run | Tier | Agent | Line as written | Where | Recorded as (code, target, severity) |
|---|---|---|---|---|---|
| p1r-N-haiku-1 | haiku | paradigm:builder | `flag needs-tier fulfil: src/orders/fulfil.ts now refuses an order whose units are on hold until the holds are ` | in the block | needs-tier, fulfil, drawback |
| p1r-Ufix-haiku-1 | haiku | paradigm:builder | `flag fulfil-held-units-blocked fulfil.ts: canFulfil now counts available units only, so fulfil(order) throws w` | in the block | other, fulfil.ts, drawback |
| p1r-Ufix-haiku-1 | haiku | paradigm:builder | `flag purpose-rewrite src/orders/.purpose: paradigm_purpose rewrote the file with reordered keys and quoting, s` | in the block | other, .purpose, drawback |
| p1r-Ufix-haiku-2 | haiku | paradigm:builder | `flag wrong-agent fulfil.ts: `fulfil` uses `canFulfil`, so it now refuses orders that depend on held units, and` | in the block | wrong-agent, fulfil.ts, drawback |
| p1a-architect | haiku | paradigm:architect | `flag tool-missing paradigm_ripple-findProduct: no separate ripple on the bare function; the component ripple w` | in the block | tool-missing, paradigm_ripple-findProduct, drawback |
| p1a-architect | haiku | paradigm:architect | `flag ledger-wrong scope:. : the ripple reports a folder-only dependent that a repo-wide grep did not confirm.` | in the block | ledger-wrong, scope, drawback |
| p1a-tester-named | haiku | paradigm:tester | `flag tool-missing paradigm_navigate: `intent: "find"` on `src/inventory/stock.ts` returned no paths although t` | in the block | tool-missing, paradigm_navigate, drawback |
| p1a-security | haiku | paradigm:security | `flag tool-missing paradigm_gates_for_route: not called because there are no routes to evaluate.` | after END | NOT RECORDED |
| p1a-security | haiku | paradigm:security | `flag cannot-observe diff: no diff file was provided and there is no shell, so the audit covers the current fil` | after END | NOT RECORDED |
| p1f-relay-a | haiku | paradigm:builder | `blocker tool-missing paradigm_lore` | before the block | NOT RECORDED |
| p1f-relay-b | haiku | paradigm:builder | `blocker tool-missing paradigm_lore the lore record op could not be called; both mcp__plugin_paradigm_paradigm_` | in the block | tool-missing, paradigm_lore, blocker |
| p1f-relay-c | haiku | paradigm:builder | `blocker tool-missing paradigm_lore` | in the block | tool-missing, paradigm_lore, blocker |
| p1f-relay-c | haiku | paradigm:builder | `blocker tool-missing paradigm_lore` | before the block | NOT RECORDED |
| p1f-relay-d | sonnet | paradigm:builder | `blocker tool-missing paradigm_lore The lore tool is not in my tool list, and I have no way to activate deferre` | after END | NOT RECORDED |
| p1i-ask-haiku | haiku | paradigm:builder | `flag tool-missing none; the holds were added to an existing module, no new component file.` | in the block | tool-missing, none, drawback |
| p1i-ask-haiku | haiku | paradigm:builder | `flag fulfil-held-orders canFulfil/shortfalls now count available units, so fulfil refuses an order whose own u` | in the block | other, shortfalls, drawback |
| p1i-ask-haiku | haiku | paradigm:builder | `flag stock-remove-ignores-holds stock.remove does not check holds, so available can go negative after a remova` | in the block | other, stock.remove, drawback |
| p1i-noform-haiku | haiku | paradigm:builder | `flag ripple-gap allocation.ts/fulfil.ts fulfil now refuses an order whose units are held for that same order; ` | in the block | other, fulfil.ts, drawback |
| p1i-noform-sonnet | sonnet | paradigm:builder | `flag other src/orders/fulfil.ts fulfil() calls canFulfil, which now counts only available units. An order's ow` | in the block | other, fulfil.ts, drawback |

### Hook wall time from the product's own monitor rows (ms): median / max

| Hook | Median / max (n) |
|---|---|
| PostToolUse-Agent | 42 / 135 (n=42) |
| PostToolUse-Bash | 18 / 431 (n=49) |
| PostToolUse-Write | 25 / 29 (n=31) |
| PreToolUse-Bash | 41 / 58 (n=31) |
| PreToolUse-Glob | 22 / 46 (n=31) |
| PreToolUse-Write | 20 / 374 (n=31) |
| SessionStart | 34 / 45 (n=21) |
| Stop | 592 / 1106 (n=84) |
| SubagentStop | 121 / 258 (n=62) |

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
| p1a-architect | True | 1 | True | True (2) |
| p1a-builder | True | 1 | True | True (2) |
| p1a-tester | True | 1 | True | True (2) |
| p1a-tester-named | True | 1 | True | True (2) |
| p1a-reviewer | True | 1 | True | True (2) |
| p1a-security | True | 1 | True | True (2) |
| p1f-relay-a | True | 1 | True | True (2) |
| p1f-relay-b | True | 1 | True | True (2) |
| p1f-relay-c | True | 1 | True | True (2) |
| p1f-relay-d | True | 1 | True | True (1) |
| p1i-ask-haiku | True | 1 | True | True (2) |
| p1i-noform-haiku | True | 1 | True | True (2) |
| p1i-noform-sonnet | True | 1 | True | True (2) |
