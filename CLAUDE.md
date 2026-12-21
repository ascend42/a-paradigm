# a-paradigm

> **Paradigm** (symbol schema v2) | For Claude Code, Claude API, and Claude-native interfaces
>
> **Author:** Matt Canoy ([@ascend42](https://github.com/ascend42)) | **Repo:** [github.com/ascend42/a-paradigm](https://github.com/ascend42/a-paradigm) | **npm:** [@a-company/paradigm](https://www.npmjs.com/package/@a-company/paradigm) | **Plugin:** `paradigm` via Claude Code marketplace

This top part is hand-written for this repo and kept by `paradigm sync`. Paradigm's generated guidance follows, between the `paradigm:begin` and `paradigm:end` markers.

## Repo conventions

- **Logging:** Library code (packages/paradigm-mcp, packages/sentinel, etc.) — use Paradigm logger, never console.log
- **CLI output:** CLI commands (packages/paradigm/src/commands/) — use the `packages/paradigm/src/utils/cli-output.ts` helpers (`out()`, `success()`, `warn()`, `error()`, `dim()`, `header()`, `kv()`, `json()`) for user-facing output. Raw console.log is acceptable but helpers are preferred for consistency

## Running tests

- `npm test` runs the CLI suite (`@a-company/paradigm`) and Warpline (built first). Run one package with `npm run test:cli`, `npm run test:warpline`, or `npx vitest run <file>` inside the package.
- `npm run typecheck` checks paradigm-mcp, paradigm and sentinel.
- CI path-filters by package in `.github/workflows/paradigm-ci.yml`: sentinel, paradigm-mcp, paradigm, warpline and the root typecheck each run only when their paths (or the shared root files) change.
- Gnomon's tests, browser tests and CI live in its own repo, [ascend42/a-gnomon](https://github.com/ascend42/a-gnomon).

## UI Design Systems (Atelier)

- Gnomon's design system (the console) now lives in [ascend42/a-gnomon](https://github.com/ascend42/a-gnomon), in that repo's Atelier systems folder.
- Find a file's system with `atelier system which <file>`. Run `atelier check <files>` on every UI change before calling it done, and have `atelier-mika` review it.
- New UI uses the existing components and zones. A new pattern is proposed to the system first, never shipped as a one-off.
- Warpline, Platform and the site have parked drafts in `.atelier/systems/<id>/` and are not enforced yet.

## Agent notes

**Tool names:** Paradigm tools are documented as `paradigm_status`, `paradigm_ripple`, etc. When loaded as a Claude Code plugin, the same tools may appear as `plugin_paradigm_paradigm_status`, `plugin_paradigm_paradigm_ripple`, etc. Both names refer to the same tool — use whichever appears in your available tool list.

**Orchestration modes:** `paradigm_orchestrate_inline` supports two execution models. In Claude Code, agents launch as isolated Task tool contexts (true multi-agent — separate memory per agent). In Cursor and other IDEs without Task tool support, agents run sequentially in the same context (sequential roleplay). The active mode is configured via `orchestration.default_mode` in `.paradigm/agents.yaml` (defaults to `faceted`).

**Adoption contracts:** Agent permission scopes declared in `.agent` files are advisory text injected into agent prompts. They represent intent and guide agent behavior — they are not wired to Claude Code's tool permission system. A "denied" scope is a recommendation, not a hard block. If hard enforcement is required, pair adoption contracts with Claude Code tool permission controls.

**Symbol/aspect enforcement is agent-owned.** When the `compliance` archetype agent (Rune) is on the roster, he owns symbol/aspect enforcement; the framework surfaces metrics via `paradigm doctor` but does not block in his absence. Run `paradigm shift` to add Rune to the roster.

## Framework-Bug Protocol

If an MCP tool gives unexpected output and you can identify the cause is in framework code (not project state), surface it via the framework-bug protocol — do NOT hand-edit project files to work around the bug.

**When to file:**
- An MCP write tool succeeds but the corresponding read tool reports the data as missing/wrong
- An MCP tool's behavior contradicts its documented contract
- You can name TWO code locations: a writer file:line and a reader file:line that demonstrate the divergence

**How to file (Option α, current):**
```
paradigm_task({op:'create',
  blurb: "FRAMEWORK BUG: <one-line summary>. Writer at <file:line>; reader at <file:line>; symptom: <what user/agent sees>",
  priority: "high",
  tags: ["framework-bug", "<#affected-tool>", "<archetype-domain>"]
})
```

**Soft-block primitive (shipped):** `paradigm_propose_block` with `claimant: 'framework'` lets agents surface framework bugs as soft-blocks that persist across sessions until upstream fixes. See `.paradigm/research/path-bug-and-agent-protocol-analysis.md` §3.

**Domain ownership** (per agent-owned enforcement, TD-2026-04-25-417):
- Compliance tool bugs (`paradigm_aspect` (op `check`), `paradigm_drift_*`) → Rune triages
- Security tool bugs (`paradigm_portal_*`) → Aegis triages
- Learning tool bugs (`paradigm_notebook_*`) → Scholar/Loid co-triage
- Navigation tool bugs (`paradigm_status`, `paradigm_navigate`) → Cid triages
- Other → first archetype to surface owns triage

**Calibration gate:** without writer file:line + reader file:line evidence, downgrade the report to a plain task (no `framework-bug` tag). Same evidentiary bar a human bug report would clear.

## Agent-Owned Soft-Blocks

When you (an archetype agent — Rune, Aegis, Jinx, etc.) detect a condition the user should resolve before continuing, call `paradigm_propose_block`. The Stop hook reads `.paradigm/remediations/` and will refuse-with-override on your next run if `severity: guard`.

**When to call:**
- Coverage drop on a tracked aspect (Rune)
- Missing portal gate on a new endpoint (Aegis)
- Symbol drift you cannot auto-heal (Rune)
- Edge case the user agreed to handle but hasn't (Jinx)

**Do NOT call for:**
- Things you can fix yourself (do that instead)
- Things only the user can decide and that don't block correctness (use a wisdom note)
- Nag-loops on the same scope (cap at one active remediation per concern)

**Severity guidance:**
- `advise` — informational stderr line, no block. FYI-class findings.
- `auto-author` — same as advise; signals you intend to author the fix.
- `guard` — hard block. Use sparingly. User must `paradigm override <id>` to proceed.

**Example invocation** — Rune detects #payment-form imports stripe but lacks an aspect:
```
paradigm_propose_block({
  claimant: 'compliance',
  severity: 'guard',
  reason: '#payment-form imports stripe → suggested ~payment-pii aspect',
  unblock_hint: 'Add ~payment-pii to <package>/src/components/payment-form/.purpose, OR run `paradigm aspect stub-create rmd-<id>`'
})
```

The user can:
- `paradigm override <id>` — interactive escape hatch (clears the remediation, archives YAML, writes event)
- `PARADIGM_OVERRIDE=<id> <cmd>` — one-shot scripted escape (no archive, just session-scoped skip)
- Resolve the underlying issue and re-run

Override events written to `.paradigm/events/overrides.jsonl` for Loid's calibration pass — if you generate too many overrides, Loid will surface your block as noise. **Self-regulate.**

**Advanced controls:** JSONLogic predicates for `unblock_hint` (auto-clears when condition met), per-archetype override-cluster auto-coaching, and durable scope opt-out via `paradigm_optout_register` are available. Plain-string hints + manual override remain the baseline.

## User-facing guides

| Guide | When to read |
|-------|--------------|
| [`docs/guides/quick-start.md`](./docs/guides/quick-start.md) | First-time install + setup |
| [`docs/guides/mcp-setup.md`](./docs/guides/mcp-setup.md) | MCP server configuration per IDE |
| [`docs/guides/agents.md`](./docs/guides/agents.md) | Roster, onboard, bench/activate, install agents |
| [`docs/guides/decisions.md`](./docs/guides/decisions.md) | `paradigm_decision` (op `record`) + the post-v6.0 decision store |
| [`docs/guides/v6-migration.md`](./docs/guides/v6-migration.md) | Upgrading from v5.x; the six breaking changes |
| [`docs/guides/university.md`](./docs/guides/university.md) | Multi-tenant content packs + PLSAT |
| [`docs/guides/symphony-quickstart.md`](./docs/guides/symphony-quickstart.md) | Symphony multi-agent relay |

<!-- paradigm:begin — generated by `paradigm sync`; edits between these markers are replaced -->
# a-paradigm - Claude Context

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
| `#` | Component | `#checkout` |
| `$` | Flow | `$checkout-flow` |
| `^` | Gate | `^authenticated` |
| `!` | Signal | `!login-success` |
| `~` | Aspect | `~audit-required` |

## Conventions

- Use kebab-case for all symbol IDs (feature-name, not featureName)
- Document flows when logic spans 3+ components
- Reference related items using symbol prefixes (# $ ^ ! ~)
- Add descriptions to all components and gates
- Update .purpose files when changing feature behavior
- Keep gates minimal - one responsibility per gate
- Use signals for side effects, not direct state mutations
- ALWAYS use Paradigm logger, NEVER raw console.log/print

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
- The `Symbols:` trailer is parsed by the post-commit hook for automatic history capture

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
| **Stop** | Blocks on: source changed and no Paradigm file updated; unmet blocking habits; large changes made without team orchestration. Warns on: changed source directories no .purpose documents; route code changed in a project with no portal.yaml; aspect anchors naming files that do not exist; .purpose files covering changed source but not updated; 3+ changed source files and no lore entry (projects with .paradigm/lore/); purpose-required directories with no .purpose; drifted aspect anchors (compliance agent on the roster only); gates used in code but not declared in portal.yaml, or the compliance check not running |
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

<!-- warpline:begin -->
## Version control: Warpline
This project uses git plus Warpline, which records the meaning of each change alongside commits. Use git as usual. Start with `warpline orient`; `warpline status` shows what changed by meaning, `warpline mirror status` shows whether the ledger is in step, `warpline health` diagnoses it. Never edit `.warpline/` by hand.
<!-- warpline:end -->

## Directory Structure

`.purpose` files exist in:
- `packages/*`
- `apps/*`

<!-- paradigm:volatile-trailer -->

## Project Status & Metadata

> **Paradigm** (symbol schema v2) | For Claude Code, Claude API, and Claude-native interfaces
>
> **Author:** Matt Canoy ([@ascend42](https://github.com/ascend42)) | **Repo:** [github.com/ascend42/a-paradigm](https://github.com/ascend42/a-paradigm) | **npm:** [@a-company/paradigm](https://www.npmjs.com/package/@a-company/paradigm) | **Plugin:** `paradigm` via Claude Code marketplace

### Project Overview

This project uses Paradigm for structured AI-assisted development.
All context, symbols, and specifications live in the .paradigm/ directory.


- **Symbols indexed:** 1594

---

*See `.paradigm/specs/` for specifications. Run `paradigm sync` to regenerate.*
<!-- paradigm:end -->
