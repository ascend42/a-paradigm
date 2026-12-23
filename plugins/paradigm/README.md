# Paradigm — Claude Code Plugin

The Paradigm plugin for Claude Code. One install adds the hooks, skills, agents and the
MCP server (32 tools by default, more on demand) to every project.

## Installation

```
/plugin marketplace add ascend42/a-paradigm
/plugin install paradigm@a-paradigm
/reload-plugins
```

The `/reload-plugins` step is only needed if Claude Code prompts for it. The MCP
server wires automatically on install, and the enforcement hooks start automatically.

## What You Get

### Hooks

Hooks are shell scripts Claude Code runs at fixed points. They deliver what an agent needs before it writes, and read what comes back.

| Event | Script | What it does |
|---|---|---|
| SessionStart | `paradigm-session-start.sh` | One line when the project is behind the installed CLI, when agents raised something new, or when note proposals wait |
| PreToolUse on Read | `paradigm-team-gate.sh read` | Adds a file's brief the first time a session or subagent reads it: owner, importers, traps, checks, obligations |
| PreToolUse on Agent | `paradigm-team-gate.sh start` | Adds the briefs of the files a launch prompt names, a checklist, and a run id for the receipt |
| SubagentStart | `paradigm-team-gate.sh notes` | Hands a roster agent its notes whose trigger is true of the work |
| PreToolUse on Write and Edit | `paradigm-team-gate.sh` | The fallback brief for a file written without being read |
| PostToolUse on Write and Edit | `paradigm-postwrite.sh` | Records each edited file for the Stop hook. Prints nothing |
| PostToolUse on Agent | `paradigm-delegation.sh` | Credits a delegation when the agent's reply carries a receipt that parses |
| SubagentStop | `paradigm-subagent-stop.sh` | Reads the receipt, checks its claims, relays a blocker to the coordinating session |
| PreToolUse on `git commit` | `paradigm-precommit.sh` | Rebuilds the symbol index; refuses private learning data staged into a public repository |
| Stop | `paradigm-stop.sh` | Runs the checks the enforcement level turns on, and holds once for a failed receipt claim |

A new project starts at enforcement level `none`: the Stop hook's level checks are off and nothing blocks. Turn checks on with `paradigm enforcement set <level>` (`minimal`, `balanced` or `strict`). Briefs and receipts do not depend on the level. Switches: `PARADIGM_BRIEF=off`, `PARADIGM_NOTES=off`, `PARADIGM_RECEIPT_GATE=off`.

### 32 grouped MCP tools, more on demand (automatic)

The server lists 32 tools by default: 11 single tools and 21 grouped families. A family takes an `op` argument, for example `paradigm_lore` with `op: "record"`. Older names of the form `paradigm_<family>_<op>` were removed in 9.0: a call returns an error naming the family form, and `paradigm migrate` rewrites them in instruction files.

| Tool | Purpose |
|---|---|
| `paradigm_status` | Project overview and symbol counts |
| `paradigm_search` | Find symbols by name, description or tag |
| `paradigm_navigate` | Find a symbol, explore an area, or get the files for a task |
| `paradigm_related` | What a symbol uses and what uses it |
| `paradigm_ripple` | What a change to a symbol affects |
| `paradigm_gates_for_route` | Suggest gates for a route |
| `paradigm_reindex` | Rebuild the symbol index from `.purpose` files |
| `paradigm_retrieve` | Read back a large result a tool saved to disk |
| `paradigm_orchestrate_inline` | Plan and coordinate a multi-agent task |
| `paradigm_propose_block` | Record a soft-block for the Stop hook |
| `paradigm_tool_activate` | Switch on an on-demand tool for the session |

| Family | Purpose |
|---|---|
| `paradigm_purpose` | Edit `.purpose` files and `portal.yaml` gates and routes |
| `paradigm_lore` | Session records, timeline, assessments, calibration |
| `paradigm_decision` | Decision stream |
| `paradigm_wisdom` | Antipatterns and decisions per symbol, experts |
| `paradigm_history` | Symbol change history and fragility |
| `paradigm_journal` | Agent journal and work log |
| `paradigm_notebook` | Agent notebooks |
| `paradigm_session` | Session health, recovery, checkpoints, handoff |
| `paradigm_task` | Tasks |
| `paradigm_agent` | Agent roster, profiles and prompts |
| `paradigm_protocol` | Repeatable protocols |
| `paradigm_aspect` | Aspects: anchors, graph, drift |
| `paradigm_tags` | Tag bank |
| `paradigm_flow` | Flows |
| `paradigm_graph` | Symbol graph slices and architecture |
| `paradigm_captain` | Captain (Cid): brief, debrief, board |
| `paradigm_pm` | Preflight before and postflight after implementation |
| `paradigm_docs` | Generated docs |
| `paradigm_ambient` | Session events and composed context |
| `paradigm_compliance` | Compliance findings and enforcement |
| `paradigm_authority` | Claim or release a scope |

Other families, such as `paradigm_sentinel`, `paradigm_symphony` and `paradigm_university`, are off by default. Switch one on with `paradigm_tool_activate`, or list it under `mcp.tools.enable` in `.paradigm/config.yaml`.

### Skills (user-invoked)

| Skill | Purpose |
|---|---|
| `/paradigm:shift` | Full one-command setup (init, roster, index, instruction files, doctor) |
| `/paradigm:init` | Initialize the Paradigm structure only |
| `/paradigm:refactor` | The whole-project pass. Also starts when you type "paradigm refactor" |
| `/paradigm:scan` | Rebuild the symbol index after file changes |
| `/paradigm:doctor` | Run `paradigm doctor` and explain each row that is not ok |
| `/paradigm:lore` | Record a lore entry for the current session |
| `/paradigm:postflight` | Checks after a task: `.purpose`, gates, lore, receipts |
| `/paradigm:review` | Start the reviewer agent on the current diff and read its receipt |
| `/paradigm:protocol` | Find a recorded protocol, or keep a pattern as a note with a trigger |
| `/paradigm:handoff` | Prepare a context handoff for the next session |
| `/paradigm:agents` | The six default agents and the bench: show, activate, bench, install |
| `/paradigm:teach` | Write a note with a trigger into an agent's notebook |
| `/paradigm:team` | What agents did this session, from their receipts |
| `/paradigm:health` | Whether briefs, receipts, the relay and the map are working |
| `/paradigm:class` | Convene the Classroom: agents propose learnings, peers test them, you rule |
| `/paradigm:study-hall` | Agents drill their curriculum and stage candidates for the next class |
| `/paradigm:forage` | Send an agent to research a topic on the web and return cited candidates |
| `/paradigm:sentinel` | Triage and manage incidents |
| `/paradigm:observe` | View live logs, metrics and traces from Sentinel |
| `/paradigm:conduct` | Register this session with Conductor |

### Agents (specialized subagents)

Six agents, generated from one source (`packages/paradigm/templates/agents/<id>.agent` and one shared body). Each ends its reply with a receipt, and a hook reads it.

| Agent | Writes | Purpose |
|---|---|---|
| `architect` | nothing (read-only) | Design, and whether the recorded situations are the real ones |
| `builder` | source and `.purpose` | Implementation |
| `tester` | tests only | Checks for obligations and situations |
| `reviewer` | nothing (read-only) | Re-checks each item of a receipt against the diff |
| `security` | nothing (read-only) | Gates, and ways in that reach data |
| `designer` | UI source | Builds and corrects UI, and judges a rendered result by rendering it |

No definition names a model. A role's starting model comes from `tier.floor` in its `.agent` file. The reviewer and security agents have no shell: hand them a diff as a file. Every other bundled agent is on the bench: `paradigm agent activate <id>`.

## Getting Started

After installing the plugin:

1. **New project**: Run `/paradigm:shift` for full setup
2. **Existing project**: If already using Paradigm, see [Migrating from Per-Project Setup](#migrating-from-per-project-setup)

## How it works

Instructions in `CLAUDE.md` are advice, and a session may not act on advice. Paradigm 9 relies on three things a hook can do instead:

1. **Deliver.** A file's brief arrives when the file is first read, and when an agent is started for it. A brief is repository data: who owns the file, what imports it, its traps, its checks, what a change obliges.
2. **Read what comes back.** A Paradigm agent ends with a receipt: each item `done`, `na` or `notdone`, with evidence. A claim that can be checked without running anything is checked. A failed claim is flagged and costs the delegation its credit.
3. **Relay.** A blocker reaches the coordinating session at once. Flags are collected: `paradigm relay`.

The generated section of `CLAUDE.md` is at most 2,500 characters. The Stop hook's level checks are separate and are off until you run `paradigm enforcement set <level>`.

## Plugin vs Per-Project Setup

| | Plugin | `paradigm shift` (per-project) |
|---|---|---|
| **Scope** | Every project automatically | One project at a time |
| **Hooks** | Bundled in plugin, active for all projects | Copied to `.claude/hooks/` in the project |
| **MCP** | Configured globally via plugin | `.mcp.json` at the project root |
| **Skills** | `/paradigm:init`, `/paradigm:shift`, etc. | None (skills are plugin-only) |
| **Rules** | None (briefs arrive through hooks) | `CLAUDE.md` generated per-project by `paradigm sync claude` |
| **Agents** | architect, builder, designer, reviewer, security, tester | None (agents are plugin-only) |
| **Updates** | Update plugin once, all projects get it | Re-run `paradigm shift` or `paradigm hooks install --claude-code` |

Most teams use both: the plugin for global enforcement, `paradigm shift` for project-specific context (`.paradigm/`, `portal.yaml`, `.purpose` files).

## Verifying Installation

After restarting Claude Code, open a new conversation and ask:

```
What Paradigm tools do you have access to?
```

Claude should list `paradigm_status`, `paradigm_ripple`, `paradigm_navigate` and the rest of the 32 default tools.

Compliance checks are off until you turn them on. `paradigm enforcement status` shows the current level; `paradigm enforcement set <level>` changes it.

## Migrating from Per-Project Setup

If your project already has Paradigm configured with per-project MCP and hooks,
remove the overlap to avoid duplication:

1. **Remove Claude Code hooks** (plugin provides these now):
   ```bash
   rm .claude/hooks/paradigm-*.sh
   ```

2. **Remove paradigm-mcp from .mcp.json** (plugin provides the MCP server):
   - Edit `.mcp.json` and remove the `paradigm-mcp` entry
   - Keep other entries (like `atelier-mcp`)

3. **Keep everything else** — CLAUDE.md, .paradigm/, portal.yaml, .cursor/hooks/,
   .git/hooks/ are all per-project and don't overlap with the plugin.

## Skill-to-Tool Mapping

For maintenance reference, which tools each skill uses:

| Skill | Uses |
|---|---|
| `/paradigm:init` | `paradigm_status`, Bash (`npx @a-company/paradigm init`, `scan`) |
| `/paradigm:scan` | `paradigm_reindex` |
| `/paradigm:doctor` | Bash (`paradigm doctor`) |
| `/paradigm:refactor` | Bash (`paradigm refactor`), the Agent tool |
| `/paradigm:review` | Bash (`git diff`), the Agent tool (`paradigm:reviewer`) |
| `/paradigm:lore` | `paradigm_lore` (op `record`), Bash (`git diff --stat`) |
| `/paradigm:shift` | Bash (`npx @a-company/paradigm shift`) |
| `/paradigm:postflight` | `paradigm_pm` (op `postflight`), Bash (`paradigm relay`) |
| `/paradigm:teach` | `paradigm_notebook` (op `add`) |
| `/paradigm:sentinel` | `paradigm_sentinel` (op `triage`), `paradigm_sentinel` (op `stats`) |

## Requirements

- Claude Code 1.0.33 or later
- Node.js >= 24 (the hooks and the MCP server run on your Node; Paradigm 8.0 requires 24 or newer)
- `@a-company/paradigm` npm package — the MCP server uses your installed copy (the project's own `node_modules` first, then a global install on `PATH`) and otherwise fetches the plugin's version with `npx`. For skills like `/paradigm:shift`, also install the CLI globally: `npm install -g @a-company/paradigm`

## Links

- [GitHub](https://github.com/ascend42/a-paradigm)
- [npm](https://www.npmjs.com/package/@a-company/paradigm)
- [MCP Setup Guide](../../docs/guides/mcp-setup.md)
- [Quick Start Guide](../../docs/guides/quick-start.md)
