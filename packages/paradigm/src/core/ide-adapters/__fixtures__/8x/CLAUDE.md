# test-project - Claude Context

## Quick Orientation

```
.paradigm/config.yaml  → Project configuration
.paradigm/specs/       → Detailed specifications
.paradigm/docs/        → Commands, patterns, troubleshooting
.cursorrules           → IDE instructions (if using Cursor)
portal.yaml            → Security/auth definitions
.paradigm/lore/        → Project timeline and history
```

## Symbol System

Use these prefixes in documentation and commits:

| Symbol | Meaning | Example |
|--------|---------|---------|
| `#` | Component | `#Button` |
| `$` | Flow | `$checkout-flow` |
| `^` | Gate | `^authenticated` |
| `!` | Signal | `!payment-completed` |
| `~` | Aspect | `~audit-required` |

## Conventions

- Use kebab-case for all symbol IDs (feature-name, not featureName)
- Document flows when logic spans 3+ components
- Reference related items using symbol prefixes (# $ ^ ! ~)
- Add descriptions to all components and gates
- Update .purpose files when changing feature behavior
- Keep gates minimal - one responsibility per gate
- Use signals for side effects, not direct state mutations

## Commit Messages

Use v2 symbols in commits for history tracking:

### Format
```
type(#primary-symbol): short description

- Detail with #component references
- Gate changes: ^gate-name
- Signals emitted: !signal-name

Symbols: #symbol-a, #symbol-b, !signal-c
```

### Convention
- **Subject**: `type(#symbol): description` — primary symbol in parens
- **Body**: Reference affected symbols with prefixes (# $ ^ ! ~)
- **Trailer**: `Symbols: #a, #b, !c` — machine-readable list of ALL affected symbols
- The `Symbols:` trailer is read from git when history is asked for; the post-commit hook only passes it to linked tasks

### Examples
```
feat(#payment-form): add Apple Pay support

- Add #apple-pay-button component
- Update $checkout-flow with new payment step
- Emit !payment-method-added signal
- Gate: ^authenticated required

Symbols: #payment-form, #apple-pay-button, $checkout-flow, !payment-method-added
```

## Agent Onboarding

**First session:** Call `paradigm_status` → read `.paradigm/config.yaml` → check `portal.yaml`

**Before each task:** `paradigm_ripple` for impact, `paradigm_gates_for_route` for new endpoints

**Resuming:** Call `paradigm_session` (op `recover`)

## Before Implementing

0. Call `paradigm_protocol` (op `search`) — if a protocol matches, follow it
1. Complex task (3+ files)? → `paradigm_orchestrate_inline` mode="plan"
2. Affects symbols? → `paradigm_ripple`
3. Adds endpoints? → `paradigm_gates_for_route`

## Automatic Enforcement (Hooks)

Enforcement level: `balanced` with 1 per-check override. The stop hook **blocks once** for each new set of violations; the same set is advisory after that.

| Hook | Behavior |
|------|----------|
| **Stop** | Blocks on: source changed and the .purpose that covers it was not; 3+ changed source files and no lore entry (projects with .paradigm/lore/); unmet blocking habits. Warns on: changed source directories no .purpose documents; route code changed in a project with no portal.yaml; aspect anchors naming files that do not exist; .purpose files covering changed source but not updated; purpose-required directories with no .purpose; drifted aspect anchors (compliance agent on the roster only); gates used in code but not declared in portal.yaml, or the compliance check not running; large changes made without team orchestration |
| **First source edit** | Adds the file's ledger slice (importers, traps, checks) and a team reminder to context — never blocks |
| **Post-write** | Records each edited file for the Stop hook — prints nothing, never blocks |

**If blocked:** Update .purpose files → update portal.yaml if needed → `paradigm_reindex` → finish

At any level: a `guard` remediation blocks until resolved or overridden (`paradigm override <id>`), and if the `paradigm` CLI cannot be found the hook cannot read this level, so it blocks and runs every check at its built-in default.

## Maintaining Paradigm Files

**You MUST update Paradigm files when making code changes:**

- Add feature → create `.purpose` in directory
- Add protected route → update `portal.yaml` with gates
- Add signal/event → add to `.purpose`
- Add multi-step flow → document as `$flow`
- Rename/delete symbol → update all references
- Change makes a rule another file must respect → add it as a quoted `traps` string on the component that owns the files where someone will trip over it, and the command that proves it in `checks`. A file's first edit shows its traps and checks, never descriptions
- Record lore via `paradigm_lore` (op `record`) for sessions modifying 3+ files
- Use Paradigm logger (`log.component()`, `log.gate()`, etc.) — never raw console.log

**Auth requires portal.yaml** if your code has JWT, role checks, ownership checks, or protected endpoints.

### Native Memory Hygiene

Do NOT dump durable facts into native memory (`~/.claude/.../MEMORY.md`). Route them to the typed store that owns them:

- **What happened** → lore via `paradigm_lore` (op `record`)
- **A rule / tip / preference** → the habits system via `paradigm_habits` (op `add`). It is an on-demand tool: if it is not listed, call `paradigm_tool_activate({feature:'habits'})` first
- **The "why" behind a choice** → `paradigm_decision` (op `record`)
- **Status / plans / next steps** → tasks

Native memory is for **ephemeral session scratch only**. The Steward (`paradigm memory review` / `paradigm memory sync`) keeps that native memory index lean — dedup, demote stale entries, project durable knowledge back in.

## On-Demand Guidance

Detailed guidance is available via MCP resources — load only what you need:

| Topic | Resource |
|-------|----------|
| Logging rules & directory mapping | `paradigm://guidance/logging` |
| Portal protocol & gate patterns | `paradigm://guidance/portal` |
| MCP workflow & token budgets | `paradigm://guidance/mcp-workflow` |
| Flow-first development | `paradigm://guidance/flows` |
| Multi-agent orchestration | `paradigm://guidance/orchestration` |
| Workspaces (multi-project) | `paradigm://guidance/workspaces` |
| University (knowledge base) | `paradigm://guidance/university` |
| Confidence calibration | `paradigm://guidance/calibration` |
| Session checkpoints | `paradigm://guidance/checkpoints` |
| Navigation & task recipes | `paradigm://guidance/navigation` |
| Component types & hierarchy | `paradigm://guidance/component-types` |
| Troubleshooting | `paradigm://guidance/troubleshooting` |
| Docgen & the cache-aligner rule | `paradigm://guidance/docgen` |

## Directory Structure

`.purpose` files exist in:
- `src/features/*`
- `src/components/*`

<!-- paradigm:volatile-trailer -->

## Project Status & Metadata

> **Paradigm** (symbol schema v2) | For Claude Code, Claude API, and Claude-native interfaces
>
> **Author:** Matt Canoy ([@ascend42](https://github.com/ascend42)) | **Repo:** [github.com/ascend42/a-paradigm](https://github.com/ascend42/a-paradigm) | **npm:** [@a-company/paradigm](https://www.npmjs.com/package/@a-company/paradigm) | **Plugin:** `paradigm` via Claude Code marketplace

### Project Overview

test-project uses Paradigm for structured planning and context management.

- **Symbols indexed:** 42

---

*See `.paradigm/specs/` for specifications. Run `paradigm sync` to regenerate.*