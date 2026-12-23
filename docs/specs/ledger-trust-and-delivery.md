# Ledger Trust and Delivery Spec (Paradigm 8.5.0)

Status: draft for founder review, 2026-12-21. Source: `.paradigm/research/paradigm-evolution-discussion-2026-12-21.md` sections 9a and 9b. Rulings: TD-2026-12-21-522 (no librarian), TD-2026-12-21-343 (builder and tester stay on Haiku).

## Problem

- The ledger's "what it touches" half is thin and its prose half is large. In a-paradigm: 95 `.purpose` files, 968 KB; `related` appears in 1 file, `gates` in 8 (discussion 9b).
- `paradigm_ripple` returns the whole description, reads a missing edge as "safe", and its tool text claims "~300 tokens" (`ripple.ts:39`, `:241`, `:456`).
- The slice is pulled only if the model remembers to ask. The one push that exists is a word match on the prompt (`generated-hooks.ts:2204`) that fires on discussion.
- Notebook choice puts self-declared confidence first (`orchestration.ts:899-901`).

## Purpose and measure of success

Make the ledger trusted (edges derived from code, drift reported) and delivered (pushed on the first source edit), so a smaller model starts an edit with what the largest model would have worked out. Structure goes into tooling, not instructions.

Measured by the item 7 script, before and after. Targets are provisional until the baseline exists.

| Measure | 8.4.1 | 8.5.0 target |
|---|---|---|
| Ripple answer size, median / p90 (chars; tokens estimated as chars / 4), judged on a-gnomon | 8,919 / 33,594 | median at or under 2,400, p90 at or under 4,000 (restated by the founder; first set at 1,600 / 3,200) |
| Ripple answers containing "safe" | baseline | 0 |
| Past-commit recall: share of a commit's other changed source files the ledger names | baseline | at least double the recorded-only figure |
| First source edits that received a slice (new `edit-advisory` fields) | not measurable | reported |
| New test files | n/a | 2 (everything else extends existing files) |

## Symbols affected

Names are from `.purpose` files I read; I could not confirm them against the index.

- Modified: `#live-index` (read only), `#paradigm-hooks`, `#team-funnel`, `#purpose-coverage` (key list reused), `#hook-monitor` (label unchanged), `#paradigm-resolve` (unchanged, relied on).
- New: `#import-edges`, `#ledger-slice`, `#ledger-report`, `#notebook-rank`, `$first-edit-ledger-push`.
- Gates: none. No endpoint is added.

---

## Item 1. Derived edges, and ripple returns the slice

### Current behaviour

- Edges come only from `.purpose` and portal data: `resolveReferences` stringifies each entry's data and matches symbol-shaped tokens (`packages/premise/core/src/aggregator.ts:671-714`). An edge exists only if someone wrote the other symbol's name.
- Ripple output includes `description` and each dependent's `description` (`ripple.ts:241`, `:245-249`).
- With no dependents it prints "safe to proceed" (`ripple.ts:456`), and `impact` is `low`.
- The CLI has a second implementation (`packages/paradigm/src/commands/ripple.ts:136-183`) that also returns `description`.

### Which import scanner

Nothing reusable exists.

- Warpline's `ts-lens` (`packages/warpline/src/lens/ts-lens.ts:25`, `:107-145`, `:334-360`) builds a TypeScript program with the type checker. TypeScript is a devDependency of premise-core and paradigm-mcp (`packages/premise/core/package.json:36`, `packages/paradigm-mcp/package.json:45`), so it is not present at runtime, and a whole-repo program costs seconds.
- No other import parser was found in `packages/` (searched scan, navigator, sentinel, paradigm-mcp utils).

Decision: a new line-level specifier extractor, `packages/premise/core/src/import-edges.ts`, with no compiler dependency.

- **Languages in 8.5.0:** TypeScript and JavaScript only (`.ts .tsx .mts .cts .js .jsx .mjs .cjs`). Other languages get no derived edges, and the slice says so.
- **Statements read:** `import … from 'x'`, `import 'x'`, `export … from 'x'`, `import('x')` and `require('x')` with a string literal.
- **Resolved:** relative specifiers (`./`, `../`), including the repo's `'./x.js'` → `x.ts` form, extension guessing and `/index.*`; and workspace package names (from workspace `package.json` `name`) to that package's root.
- **Not resolved:** external packages (skipped) and tsconfig path aliases (counted as `unresolved`, reported by doctor).
- **Bound:** a resolved path outside the project root is dropped.

### How a file maps to a component

1. **Explicit owner.** A component whose `path`, `paths`, `file`, `files` or `anchors` names the file, or names a directory that contains it (longest match wins). The key list already exists as `PATH_KEYS` in `packages/purpose/core/src/coverage.ts:44`; reuse it without `tests`. Paths resolve against the `.purpose` directory, then the root.
2. **Scope owner.** Otherwise the nearest ancestor `.purpose`, written `scope:<dir>`. It is not attributed to the components in that file; that would invent edges.

In a-paradigm about 270 path-like fields exist across 31 `.purpose` files against about 1,600 symbols, so most files will be scope-owned at first. Doctor reports this (item 4).

### Where derived edges are stored

- In the index layer, never in `.purpose`, and never in `SymbolEntry.references` / `referencedBy`. The live index is shared and read-only (`live-index.ts:23-24`) and feeds Warpline's deterministic ordering (`live-index.ts:17-21`); existing consumers must see no change.
- Persisted as generated state at `.paradigm/import-edges.json`, gitignored with the other generated files.

```ts
interface ImportEdgeFile {
  version: 1;
  generatedAt: string;
  languages: ['ts', 'js'];
  stats: { files: number; imports: number; resolved: number; unresolved: number; external: number; ms: number };
  files: Record<string, { imports: string[]; mtimeMs: number; size: number }>; // root-relative, forward slashes
}
```

- The reverse map (importers), ownership and component-level edges are computed in memory on load, because ownership changes whenever a `.purpose` changes.
- A component edge A → B exists when a file owned by A imports a file owned by B and A ≠ B.

### Cost

- Commit: none (correction 1).
- Cold build: read every TS/JS file once. Unmeasured; budget 3 s for 5,000 files.
- Warm: one `stat` per file, re-read only changed files. Budget 300 ms.
- Built by `paradigm reindex` (CLI and MCP) and lazily on the first slice request. Not part of the per-call live-index freshness check.
- The scanner takes a file list as input. The CLI has one (`packages/paradigm/src/core/project-files.ts`, git ls-files with a walk fallback); I did not find an equivalent in paradigm-mcp. The builder confirms and uses one lister for both.

### The change to ripple

One shared builder, `packages/paradigm-mcp/src/utils/ledger-slice.ts`: `buildLedgerSlice(ctx, { symbol } | { file })`. Used by the MCP tool, the CLI `paradigm ripple`, the hook (item 2) and the baseline script.

```json
{
  "symbol": "#gui-room",
  "type": "component",
  "files": ["src/core/room-panel.ts"],
  "edgeStatus": "derived",
  "impact": "medium",
  "analysis": {
    "directlyAffected": [{ "symbol": "#gui-app", "type": "component", "via": "import" }],
    "indirectlyAffected": [],
    "dependsOn": [{ "symbol": "#gui-contracts", "type": "component", "via": "recorded" }],
    "importers": { "count": 1, "files": ["src/ui/app.ts"] }
  },
  "traps": ["Quoted text is never re-rendered; see design 2h."],
  "checks": ["npx vitest run src/core/room-panel.test.ts"],
  "summary": { "directCount": 1, "indirectCount": 0, "totalAffected": 1, "dependsOnCount": 1, "levelsAnalyzed": 3 },
  "reviewScope": ["Review 1 direct dependent for breaking changes"]
}
```

- `edgeStatus`: `recorded` | `derived` | `recorded+derived` | `none`. `via`: `recorded` | `import` | `both`.
- `description` and per-dependent descriptions are removed. Opt-in `includeDescription: true` returns the symbol's own description.
- `checks` falls back to the entry's `tests` list when `checks` is absent, labelled `"checksFrom": "tests"`.
- `importers.files` is capped at 10; `traps` and `checks` at 5 each.
- With `edgeStatus: "none"`: `impact` is `"unknown"`, and `reviewScope` is one line: "No edges recorded for this symbol and none derived (`<reason>`). This is not evidence that nothing depends on it. Search for usages before changing its interface." Reasons: `no-owned-files`, `language-not-scanned`, `import-edges-not-built`.
- With edges scanned and zero importers found, the text states that fact ("0 importers among N scanned TS/JS files"), never "safe".
- `recommendation` is removed (it carries the second "safe" string).
- Concise format: `{ symbol, edgeStatus, impact, summary }`. `captain.ts` moves to `summary.directCount` / `indirectCount`.
- Tool description: drop "~300 tokens" or replace it with the measured figure.

### Backward compatibility

- `analysis`, `summary`, `impact`, `affectedFlows`, `affectedGates` and the grep fallback keep their keys.
- Removed: `description`, `recommendation`, dependents' `description`. In-repo consumers of those: none found beyond the captain reads above.
- `impact` gains `unknown`; captain only tests `=== 'high'` (`captain.ts:996`, `:1039`).
- A project with no `import-edges.json` gets recorded edges plus reason `import-edges-not-built`.

### Checks

- New: `packages/premise/core/src/import-edges.test.ts` (one table: statement forms, `.js` → `.ts`, index files, workspace names, out-of-root dropped, warm rebuild re-reads only changed files).
- New: `packages/paradigm-mcp/src/tools/ripple-slice.test.ts` (no description by default; derived edge appears; `none` wording; the string "safe" never appears; an old `.purpose` without traps or checks loads).
- Extend: `packages/paradigm/src/commands/ripple.test.ts` (CLI JSON carries the same fields); `packages/paradigm-mcp/src/tools/tools-list-fixture.test.ts` (description text).

---

## Item 2. First source edit delivers the slice and the team reminder

### Current behaviour

- Prompt gate: UserPromptSubmit, one pattern over the prompt (`generated-hooks.ts:2204`), writes an `eligible` row (`:2214`), injects at most once per session via stdout (`:2218-2225`).
- Team gate: PreToolUse, matcher `Write|Edit` (`plugins/paradigm/hooks/hooks.json:47`, `hooks/index.ts:711`), exits early when the gate is resolved (`generated-hooks.ts:2279-2281`), skips docs and config (`:2295-2298`), fires once (`:2301`), writes an `edit-advisory` row with the file's basename (`:2306`), prints to stderr (`:2309-2314`). The model does not see it (correction 2).
- Hook scripts are written in `packages/paradigm/src/commands/hooks/scripts/*.sh`. `node packages/paradigm/scripts/generate-hooks.mjs` generates `generated-hooks.ts` and copies to both plugin `scripts/` folders (`generate-hooks.mjs:20-23`, `:28-75`); `--check` fails when stale.

### The hook event

- **PreToolUse**, matcher `Write|Edit|MultiEdit|NotebookEdit` (the set the postwrite hook already uses).
- Output: exit 0, stdout is one JSON object. No `permissionDecision`, so the permission flow is untouched.

```json
{ "hookSpecificOutput": { "hookEventName": "PreToolUse", "additionalContext": "<text>" } }
```

- The docs list PreToolUse among the events that take `additionalContext`, placed next to the tool result. My fetch of that page was cut before the PreToolUse section, so slice 0 confirms it in a live session. Fallback if it does not hold: the same JSON from PostToolUse.
- The script keeps its name, `paradigm-team-gate.sh`, so installed settings entries keep working.

### Detecting and capping "first source edit"

- Source filter: unchanged (`generated-hooks.ts:2295-2298`).
- Marker: `_pm_once ledger-pushed` (`paradigm-resolve.sh:217-227`), separate from `team-reminded`, so a session whose gate is already resolved still gets the slice.
- Keyed by session id plus `agent_id` when the input carries one. A subagent is the smaller model this is for; it must get its own first-edit slice. Unverified: whether a subagent's hook input shares the parent's `session_id`; slice 0 checks.
- Cap: `PARADIGM_LEDGER_PUSH_MAX`, default 1 (the scope as written). See open question 1.
- Team reminder line: only on the main thread (no `agent_id`) and only when `_pm_gate_resolved` is false. A subagent is never told to delegate.
- Kill switches: `PARADIGM_TEAM_GATE=off` (reminder, existing) and `PARADIGM_LEDGER_PUSH=off` (slice, new).

### How the text is produced

- New hidden verb: `paradigm internal ledger-slice --file <rel> --format hook-json --max-chars 1200`. It prints the complete hook JSON, so the shell never quotes repo text.
- The script resolves the CLI with `_pm_resolve_paradigm`, uses the output only when the exit status is 0 and the output starts with `{`. Otherwise it prints the reminder alone from fixed text. An older CLI that lacks the verb falls into this path.
- Text passes through `sanitizeForPrompt` (already used at `agent-loader.ts:667-672`).
- Budget: 1,200 characters, enforced by the CLI (Claude Code's own cap is 10,000 per field). Cut order when over: `dependsOn`, recorded dependents, importers, checks, traps. Description is never included.
- Time: the hook's timeout is 5 s and its monitor budget 2 s (`generated-hooks.ts:2248`). Unmeasured: a cold CLI start plus a full aggregate of 95 `.purpose` files. Acceptance: p95 at or under 1,500 ms on a-paradigm and a-gnomon. If slice 0 shows more, reindex also writes a per-file slice cache and the verb reads only that.

### Injected text

```
[paradigm] Ledger for packages/paradigm-mcp/src/tools/ripple.ts (first source edit this session)
Component: #ripple-tool (packages/paradigm-mcp/src/tools/.purpose)
Imported by 3 files: tools/captain.ts, tools/index.ts, paradigm/src/commands/loop/index.ts
Recorded dependents: #captain-tools
Traps:
- captain.ts parses this tool's JSON; keep the impact and summary keys.
Checks:
- npx vitest run src/tools/symbol-resolution.test.ts
More: paradigm_ripple({symbol:"#ripple-tool"})
Team: this session has not delegated to a team agent. If this change will touch 3 or more source files, delegate the rest with the Agent tool. Run `paradigm solo <trivial|hotfix|user-directed|exploratory> "<why>"` only if that reason is true. A large change finished with neither is recorded as a bypass.
```

With nothing to say:

```
[paradigm] No ledger entry covers src/x.ts, and no edges are recorded or derived. Search for usages before changing its exports.
```

### The prompt gate and its telemetry

- `plugins/paradigm/hooks/hooks.json`: the UserPromptSubmit block (`:57-67`) is removed.
- `claude-code-prompt-gate.sh` becomes a no-op that drains stdin and exits 0, and stays shipped. Precedent: the retired pre-commit hooks (`hooks/.purpose:38`).
- `eligible` rows are no longer written. The type stays in `TeamFunnelEvent` (`team-funnel.ts:34`) for old rows and old scripts. `summarizeTeamFunnel` keeps `eligible` for old rows, counts credited delegations, and splits `firstEdits` (main-thread rows) from `reminders`, with subagent rows counted apart and a per-session rate beside the old event-count rate. Doctor stops printing `eligible` once the window holds none.
- `edit-advisory` rows gain fields, all optional for old rows:

```ts
{ type: 'edit-advisory', source: 'team-gate', file: string,
  session?: string, agent_type?: string, owner?: 'explicit' | 'folder' | 'none', dropped?: number,
  slice?: 'full' | 'none' | 'unavailable',
  edges?: 'recorded' | 'derived' | 'recorded+derived' | 'none',
  traps?: number, checks?: number, chars?: number, reminded?: boolean }
```

- The `bypass` row (`paradigm-common.sh:1188`) gains `session`, so a first edit can be joined to how the session ended. This is the false-positive measure the old log could not give.

### Migrating installed hooks

- Plugin installs: updated with the plugin.
- Project installs (`.claude/hooks/` plus `.claude/settings.json`): `paradigm hooks install` skips a script that already exists unless `--force` (`hooks/index.ts:613-619`). Change:
  - `paradigm-team-gate.sh` and `paradigm-prompt-gate.sh` are rewritten in place when they carry the Paradigm header and differ from the shipped text.
  - The UserPromptSubmit entry naming `paradigm-prompt-gate.sh` is removed from settings; other entries are kept.
  - The team-gate matcher is upgraded in place, as `POSTWRITE_MATCHER` already does (`hooks/.purpose:44`).
- Doctor: the "Claude Code hooks" row only checks the age of `.claude/hooks.json` (`doctor/index.ts:905-925`), a file the installer does not write. Add a warning when settings still names the prompt gate or the installed team gate predates 8.5; fix: `paradigm hooks install`.
- Old scripts with a new CLI: behave exactly as today.
- Project hooks plus plugin hooks both installed: the shared once-marker lets only the first one fire.
- Cursor hooks: unchanged. I did not verify a context-injection channel for Cursor.

### Checks (all extend existing files)

- `packages/paradigm/tests/hooks-severity.test.ts:242-275` and `:412-413`: team gate now asserts stdout JSON with `additionalContext`; resolved gate still yields the slice without the reminder; subagent input gets no reminder; prompt gate asserts empty output.
- `packages/paradigm/tests/hooks-timing.test.ts:119-120`: the stub `paradigm` answers `internal ledger-slice`; budget assertion unchanged.
- `packages/paradigm/src/commands/hooks/index.test.ts`: installer removes the UserPromptSubmit entry and upgrades the two scripts and the matcher.
- `packages/paradigm/src/core/team-funnel.test.ts`: `firstEdits` and `reminders` counts; old rows still parse.
- CI already runs `generate-hooks.mjs --check`.

---

## Item 3. Two optional fields: `traps` and `checks`

### Current behaviour

- `PurposeItemSchema` is `passthrough()` (`packages/purpose/core/src/parser.ts:16-44`), so a file that carries these keys already loads. Neither key is used in any `.purpose` in this repo.
- A `.purpose` that fails the schema contributes no symbols, and doctor reports an error (`doctor/index.ts:570-593`).

### The change

```yaml
components:
  ripple-tool:
    description: Impact analysis for a symbol.
    path: ripple.ts
    traps:
      - captain.ts parses this tool's JSON; keep the impact and summary keys.
    checks:
      - npx vitest run src/tools/symbol-resolution.test.ts
```

- `traps`: what the code will not tell you and that crosses files. One sentence each, current truth.
- `checks`: existing test files or commands that prove a change whole.
- Type only: `PurposeItem` gains `traps?: string[]; checks?: string[]` (`packages/purpose/core/src/types.ts:123-152`).
- **The Zod schema is not tightened.** Another project may already use `checks:` in a different shape under passthrough, and a strict type would make its whole file fail to load. A tolerant reader, `readTrapsAndChecks(item)`, takes a string as a one-item list, keeps the strings of a list, and ignores anything else; doctor warns about the ignored value.
- Writers: `paradigm_purpose` add and update ops accept both (`packages/paradigm-mcp/src/tools/purpose-portal.ts:769` is where `file` is set).
- A symbol named inside a trap becomes a recorded reference, as it does in a description (`aggregator.ts:699-707`). Kept; it is the same rule.

### Backward compatibility

Old files load unchanged; no migration; nothing writes the fields unasked. Unverified: whether `paradigm lint --fix` keeps unknown keys when it rewrites a file. The builder checks before shipping.

### Checks

- Extend `packages/purpose/core/src/one-parse-rule.test.ts`: a file with list, string and malformed `traps` / `checks` all parse; the reader returns the expected lists.
- Covered again by `ripple-slice.test.ts` (item 1).

---

## Item 4. Doctor reports description size and ledger drift

### Current behaviour

- `checkPurposeHealth` flags files over 500 lines (`packages/paradigm-mcp/src/utils/integrity-checker.ts:445-485`); reindex and one MCP path call it, doctor does not. Nothing measures a description.
- `checkComponentAnchors` validates anchors (`integrity-checker.ts:364-427`); doctor does not call it. The Stop hook warns on aspect anchors only.

### The change

One function, `ledgerReport(rootDir)` in `packages/paradigm-mcp/src/utils/ledger-report.ts`, used by doctor and the baseline script. Three doctor rows, each `ok` or `warn`, never `error`.

| Row | Warns when | Example message |
|---|---|---|
| Ledger description size | any component description is over 4,000 characters | `246 components; median 2,049 chars, p90 7,310; 13 over 4,000; largest #gui-board 36,411 (packages/gnomon-gui/.purpose)` |
| Ledger paths | a `path`, `paths`, `file`, `files`, `tests` or anchor names a file that does not exist | `7 entries name missing files: #x → src/old.ts; …` |
| Ledger edges | components name no file, relative imports did not resolve, or `import-edges.json` is absent | `1,320 of 1,601 symbols name no file, so derived edges and the first-edit slice reach them only by folder; 14 imports unresolved` |

- "Missing derived edges" means edges the scan could not derive (no owned file, unresolved import, index not built). A derived edge that is not also written in `.purpose` is not drift and needs no fix; it is served from the index.
- A recorded edge with no import behind it is not drift either; it is listed in `--json` only.
- The median is always printed, also when the row is `ok`. No limit is enforced anywhere.
- `--json` carries the full lists.

### Backward compatibility

Three new rows. Unverified: whether a `warn` row changes doctor's exit status; it must not.

### Checks

Extend `packages/paradigm/src/commands/doctor.test.ts`: one fixture with a long description, a missing path and a component with no file gives three `warn` rows and the same exit status as before.

---

## Item 5. Notebook ranking and `appliedCount`

Loid is consulted before this slice is built: tier mapping, counter meaning, and the exclusion question below.

### Current behaviour

- `loadNotebookEntries` returns entries sorted by `appliedCount` (`packages/paradigm-mcp/src/utils/notebook-loader.ts:159`).
- Both orchestration paths re-sort by confidence then `updated` and take five (`orchestration.ts:899-901`, `:1591-1593`); the prompt builder caps at five again (`agent-loader.ts:664-666`).
- `incrementApplied` (`notebook-loader.ts:511-544`) is called from one place (`orchestration.ts:923-925`). The single-agent path does not call it (correction 4). `paradigm_notebook` list and search return entries with no increment (`packages/paradigm-mcp/src/tools/notebooks.ts:169-192`).
- Agents started directly with the Agent tool receive no notebook entries: no plugin agent file mentions them.
- The type says an `external` entry "must be hard-excluded from prompt context" (`types/notebooks.ts:172-174`). I found no such filter at `orchestration.ts:894-906` or in `loadNotebookEntries`. Unverified whether it is enforced elsewhere; Loid and security confirm.

### The change (as built; Loid's and Aegis's reviews govern)

One function owns ranking (`rankNotebookEntries` in `packages/paradigm-mcp/src/utils/notebook-rank.ts`) and one owns delivery (`deliverNotebookEntries` in `notebook-loader.ts`), so every path ranks the same way.

- **Excluded, not ranked:** an entry whose `source` or `trust` is `external` (compared trimmed and lower-cased; a non-string `trust` counts as external). Journal insights and `paradigm_context_compose` apply the same drop, and auto-promotion refuses an external journal entry.
- **Founder tier:** `source` is `founder` or starts with `creator`, and the entry was read from the user home. An entry read from a project's notebook folder cannot claim the founder tier or `trust: certified`; it ranks seeded.
- **Earned tier:** `lore` whose `loreEntryId` starts with `LJ-`, `transfer`, or `trust: 'certified'`.
- **Seeded tier:** `manual`, `bundled-canonical`, `journal-auto-promote`, other `lore`, and any unknown string. An entry of foraged origin (`provenance.origin: 'external'` or the `source:external` tag) is seeded and sorts last in the tier until its certification reads `survived`. Promotion now keeps that origin mark.
- **Ordering:** tier; then, for earned only, confidence; then matched task concepts; then `created` (clamped to now), newest first; then `id`. A missing confidence reads as 0.5. Any entry under 0.5 sorts after every entry at or above it. Neither `lastAppliedAt` nor `updated` is a sort key.
- **Counting:** `appliedCount` and `lastAppliedAt` change only when a snippet is placed in an agent prompt under an `orchestrationId`, once per entry per orchestration, on both orchestration paths and the advocate path. Counter and revise-down writes go to the file the entry was loaded from (T-2026-12-21-003).
- **The tool path writes nothing.** `paradigm_notebook` search goes through the same drop and ranking and stays read-only (coordinator ruling: a lookup must not become a write that asks for approval). There is no `appliedVia` field.
- **Forage confidence caps** are enforced where a journal entry is recorded: `tier:A` 0.6, `tier:B` 0.45, otherwise 0.3.

### Backward compatibility

- Entry files need no migration. `NotebookProvenance.source` accepts any string.
- The five entries an agent receives can change; that is the intent.
- The Academy rap sheet counts only receipt rows that carry an `orchestrationId`, so receipts written before that key existed no longer count there.
- Open, tracked in T-2026-12-21-004: `paradigm_agent` op `prompt` is classed read-only but writes a receipt row and the entry counter.

### Checks

- Extend `packages/paradigm-mcp/src/utils/notebook-loader.test.ts`: a founder entry at 0.6 ranks above a bundled one at 0.85; an unknown source ranks as seeded and does not throw; both orchestration paths and a filtered tool call increment; an unfiltered list does not.

---

## Item 6. `defaultModel` may name the top tier

### Current behaviour

- `AgentModel = 'opus' | 'sonnet' | 'haiku'` (`packages/paradigm/src/core/agent-provider.ts:15`).
- The same three values are repeated at `packages/paradigm/src/commands/team/types.ts:98`, `packages/paradigm-mcp/src/types/agents.ts:202`, `configure-models.ts:278` and `:317`, `shift-recommendations.ts:36`, and each provider's `listModels`.
- `Record<AgentModel, …>` tables: `MODEL_PRICING` (`agent-provider.ts:196-201`), `MODEL_IDS` (`core/providers/claude.ts:82-86`), the speed table (`core/budget-tracker.ts:277`).
- The MCP side already takes any string (`orchestration.ts:99`, `:333`).
- Defaults: `agent-spawner.ts:397-401` and `DEFAULT_TIER_MODELS` (`orchestration.ts:323-327`).

### The change

- `AgentModel = 'fable' | 'opus' | 'sonnet' | 'haiku'`, declared once and imported by the other sites.
- `mapToSimpleModel` returns `fable` only when the id contains `fable`; everything it maps to `opus` today still maps to `opus`.
- The record tables gain a `fable` entry. I do not have Fable's price or id for the direct-API provider and have not invented them; see open question 5.
- No default changes: the two default tables are untouched (TD-2026-12-21-343).

### Backward compatibility

Existing manifests and agent files hold one of the three old values and stay valid.

### Checks

Typecheck (`npm run typecheck`) plus one case added to `packages/paradigm-mcp/src/utils/agent-registry.test.ts`: a manifest with `defaultModel: fable` loads and resolves.

---

## Item 7. Baseline, and the handoff test design

### Baseline (run on 8.4.1, before slice 1)

A read-only script, `packages/paradigm/scripts/ledger-baseline.mjs`. Not a test, not in CI. Output: `.paradigm/research/ledger-baseline-<version>.json`. Run in a-paradigm and a-gnomon, and again at 8.5.0.

- **M1, ripple answer size.** A fixed sample of 50 component symbols (sorted, every k-th, so it repeats). For each: characters of the detailed answer, tokens as characters / 4 (the product's own proxy is `text.length`, `ripple.ts:349`), the share that is description text, whether dependents is 0, whether "safe" appears.
- **M2, did the ledger name the files.** The last 300 non-merge commits (the window used in 9b). For each commit with two or more changed source files, and each such file as the seed: the set the ledger names for it (owner, recorded edges, their files), and the share of the commit's other changed source files in that set. Report median recall, the share of seeds with recall 0, the share of files with no owner, and the median size of the named set (so naming everything cannot win). At 8.5.0 the same run adds derived edges.
- Excluded from M2: `.purpose`, `CHANGELOG.md`, `package-lock.json`, docs.
- Limit: M2 uses today's ledger against past commits, so it flatters the recorded figure. Both runs share the bias.

### Handoff test (design; run after 8.5.0 is built)

- **Arms.** U: the largest model does task A and updates the system as it normally would. N: the same code diff from A, with the Paradigm files (`.purpose`, lore, decisions, notebooks) reset to before A. Using one diff removes A's variance.
- **Task B.** A smaller model, fresh session, the same prompt in both arms, 8.5.0 with the hook on.
- **Models for B.** Haiku (the default builder) and Sonnet.
- **Runs.** Three per cell: 2 arms × 2 models × 3 = 12 for one task pair.
- **Optional third arm.** U on 8.4.1, to separate delivery from writing. Six more runs.
- **Choosing A and B.** A adds an invariant that crosses files and is not visible in the files B touches. B is wrong without it. B has an existing check plus one held-out check written before the runs and not shown to B.
- **Measures.** Held-out check passes; the files changed against a reference set; total tokens; tool calls before the first edit; wall time; whether the slice was delivered (`edit-advisory` row) and whether B ran a named check.
- **Harness.** Headless sessions in git worktrees, fixed permissions, no intervention. A script and a results file; no test added.

---

## Slice 0 results and the amendments they force (2026-12-21)

Baseline on 8.4.1 (`packages/paradigm/scripts/ledger-baseline.mjs`; results in `.paradigm/research/ledger-baseline-8.4.1*.json`). M1 calls the real MCP ripple tool on 50 components per repo.

| | a-paradigm | a-gnomon |
|---|---|---|
| Ripple answer, median / p90 (chars) | 954.5 / 4,305 | 8,919 / 33,594 |
| Tokens (chars / 4), median / p90 | 239 / 1,076 | 2,230 / 8,398 |
| Description share of sampled chars | 0.641 | 0.863 |
| Zero-dependent answers that say "safe" | 25 of 25 | 16 of 16 |
| Past-commit recall, mean (median is 0) | 0.032 | 0.141 |
| Seeds with recall 0 | 81.8% | 71.1% |
| Source files with no explicit owner | 72.7% | 58.1% |

Spikes (Claude Code 2.1.353, Haiku):

- PreToolUse `additionalContext` reaches the model, and the edit's permission flow is untouched. PostToolUse delivers too. Item 2's design holds.
- A subagent's edit carries the parent's `session_id` plus its own `agent_id` and `agent_type`; the main thread has neither key. The subagent receives the context.
- A fresh CLI process doing a full aggregate takes about 200 ms (median 192 ms here, 235 ms in a-gnomon, worst 307 ms). No slice cache is needed. The import scan is not in this figure.

Amendments:

1. **Success measures.** Recall is judged on the mean and on the share of seeds with recall 0, since the median is 0 on both repos. "Contains safe" counts the tool's own wording only (11 of a-gnomon's 32 hits come from description text). The size target is judged on a-gnomon; a-paradigm's median is already under it.
2. **Ownership path rule (item 1).** A declared path resolves against the `.purpose` directory, then each ancestor directory, then the root. Without the ancestor step 125 of a-gnomon's 307 declared paths resolve nowhere; with it, components that name a file go from 102 to 211.
3. **Once-marker (item 2).** `_pm_once` keys on `session_id` alone (`paradigm-resolve.sh:182-184`), so the `ledger-pushed` marker must include `agent_id`, or a parent and its subagent share one push.
4. **M2 repo.** a-gnomon is the repo for past-commit recall. 77.9% of the source files in a-paradigm's last 300 commits left with the Gnomon split.
5. **Re-runs** pass `--sample-from` the baseline file, so a new component does not shift the sample.
6. **Item 6 as built.** `shift-recommendations.ts:36` is a defaults table, not a type site, and was left alone. A third id-to-tier mapper in `team/loader.ts` was patched. The founder then ruled that the whole price and id table be refreshed: all four tiers now carry the documented current prices (Fable 5.2 $8/$40, Opus 5.5 $4/$20, Sonnet 5.5 $2/$10, Haiku 5.5 $0.10/$0.50 per million tokens, read 2026-12-21) and current model ids, and `MODEL_PRICING` is non-null again. Left alone and listed for a later pass: Cursor's model names (`cursor-cli.ts:354-364`), the fallback catalogs and family regexes in `model-discovery.ts`, and old ids used as provenance labels.

## Loid's review of slices 6 and 7 (2026-12-21)

The full review is kept by the founder and is not published with this repository. Where it differs from items 2 and 5 above, the review governs. In short:

- **Tier map.** `journal-auto-promote` is seeded (a legacy rule that measured nothing). `lore` is earned only when its `loreEntryId` starts with `LJ-`. Missing confidence reads as 0.5; any entry under 0.5 sorts after all others. Confidence orders the earned tier only; founder and seeded order by matched task concepts, then `created`. Neither `lastAppliedAt` nor `updated` is a sort key, since delivery stamps both and would feed itself.
- **`appliedCount` is not widened.** It rises only when a snippet is placed in an agent prompt under an `orchestrationId`, once per entry per orchestration, on both orchestration paths and the advocate path. Loid asked for the tool path to write a receipt row; the coordinator later ruled that the tool path writes nothing, so `paradigm_notebook` search stays read-only. `appliedVia` is dropped. This replaces "counts every delivery path": tool-path counting would exempt entries from silence decay and could never be attributed a break.
- **`external` entries are excluded** before ranking on every path; nothing enforces this today. The same drop applies to injected journal insights, and auto-promotion refuses an external journal entry.
- **Counter writes miss 158 of 418 entries** whose filename differs from their id (`notebook-loader.ts:521`, `:592` against the loader at `:176`). Writers must use the path the entry was loaded from.
- **Hook reminder text and funnel fields** as the review gives them: the reworded reminder, `agent_type` in place of `subagent`, `owner`, `session` on delegation and bypass rows, per-session bypass de-duplication, and the funnel summary counting credited delegations.
- **A limit on what 8.5 can show.** Notebook entries reach agents only through `paradigm_orchestrate_inline`, which has barely run in three months on the founder's machine (375 delegations against 2 orchestrations in 30 days). Slice 7 fixes the ranking; delivering notebooks on the Agent-tool path is not in this version. The push is judged by the handoff test, not by invocation rate.

## Reviews after the build (2026-12-21)

Three reviews of the built arc (two security reviews by Aegis and a code review by Judge) are kept by the founder and are not published with this repository. Their must-fix and should-fix items were applied in one fix pass. What they changed in the design:

- **The pushed text is framed as repository data, not instructions.** A check is shown only when it has a plain test-command shape and is labelled unverified; invisible unicode is stripped; unusual names are counted, not shown.
- **The 1,200-character budget covers the ledger part only.** The team reminder is added on top and never cut.
- **The hook never scans the repository itself.** With no scan file it reports `import-edges-not-built`; SessionStart builds the scan once. A slow or failed CLI still yields the reminder.
- **The installer refuses an unparseable `.claude/settings.json`** and keeps a backup of a script it rewrites.
- **Ripple's tool description carries no token figure** until slice 8 measures one.
- **`$first-edit-ledger-push`** is defined in `packages/paradigm/src/commands/hooks/.purpose`.

Measured after slices 3 to 5, before the fix pass, on the baseline samples: a-gnomon's ripple answer went from a median of 8,919 characters to 2,184 (90th percentile 33,594 to 3,804); a-paradigm's 90th percentile from 4,210 to 2,346. The provisional 1,600 / 3,200 target is missed on a-gnomon; what remains is the slice itself, not prose.

## Slice 8 results, and what they changed (2026-12-21)

**Baseline re-run** (`.paradigm/research/ledger-baseline-8.5.0-pre*.json`; same 50 symbols per repo; recall compared like for like under the ancestor path rule):

| | a-gnomon 8.4.1 | a-gnomon 8.5.0-pre | a-paradigm 8.4.1 | a-paradigm 8.5.0-pre |
|---|---|---|---|---|
| Ripple answer chars, median / p90 | 8,919 / 33,594 | 2,183.5 / 3,836 | 954.5 / 4,305 | 915.5 / 2,391 |
| "safe" in the tool's own wording | 21 | 0 | 38 | 0 |
| Mean past-commit recall | 0.120 (recorded only) | 0.344 (with derived) | 0.026 | 0.185 |
| Seeds with recall 0 | 71.3% | 28.1% | 79.7% | 29.4% |
| Median files named | 0 | 11 | 0 | 5 |

Every target is met on a-gnomon; the p90 size by 164 characters. No precision figure exists: the script measures whether the right files were named, not how many others came with them.

**Handoff test, first run** (`.paradigm/research/handoff-test-8.5.0-pre-2026-12-21.md`): null by ceiling. All 12 task B runs passed in both arms, and the push was delivered in 0 of 12, because every source write went through Bash. It produced four changes, all built:

1. **A shell channel.** A baseline is recorded before a session's first Bash command; after each Bash command, until the push is spent, one `git status` looks for a new source file and pushes its slice after the fact as PostToolUse context ("first source change this session, made through the shell"). One push per session and per subagent, whichever channel comes first. Once spent, both Bash hooks exit on one file test. Measured on this repo: about 56 ms per Bash call before the push, about 21 ms after (the retired no-op hook cost 15 ms).
2. **Dependency traps.** The slice carries `dependencyTraps`: the traps of up to three components the file directly depends on, two each, never folder scopes, never a dependency's checks.
3. **Test files** neither receive a slice nor use up the push.
4. **Writers are told to use traps.** One line in the generated "Maintaining Paradigm Files" list, one sentence in the `paradigm_purpose` description, and a one-line hint from `add_component` when a component names a file and has no traps. Asked to update Paradigm normally, the largest model had put a cross-file rule into descriptions, a decision and lore, none of which the push carries.

**`impact` recalibrated.** With real edges, 42 of 50 sampled a-gnomon symbols read `high`. Impact now counts direct dependents that are components (no folder scopes, no test files): high from 8, medium from 5, at least medium when a flow or gate is among them; indirect counts carry no weight. The a-gnomon sample becomes 9 high, 12 medium, 24 low, 5 unknown.

**Handoff test, second run** (`.paradigm/research/handoff-test-8.5.0-pre-run2-2026-12-21.md`; a 21-file subject where the rule is three reads from task B's file, a neutral commit message, normal tool permissions):

| Arm | Held-out pass | Slice delivered | Pushed text carried the rule |
|---|---|---|---|
| N: no ledger update | 2 of 6 | 6 of 6 | 0 |
| U-nat: what Fable wrote | 4 of 5 | 5 of 5 | 0 |
| U-fix: the trap one import away | 6 of 6 | 6 of 6 | 6 |

- **Delivery works:** 17 of 17 runs received a slice, 7 through the edit channel and 10 through the shell channel.
- **The push decided 1 run of 17.** In both channels it arrives after the first write is composed, so it can only prompt a correction; it did so the one time a rule-carrying push followed a wrong first write. What predicted a pass was whether the session had read the neighbouring file that shows the pattern before writing.
- **Writers now record traps unprompted,** in the place they made the change. That was two imports from the file that needed it, and dependency traps travelled one.
- **Not a ceiling and not a floor,** but two or three runs per cell: the direction is suggestive, nothing more.

**Correction, 2026-12-23.** One reading drawn from these handoff runs is withdrawn: that a standing instruction (such as "call `paradigm_ripple` before each task") was present in every session and used in none, so sessions make no tool calls despite being told to. The runs do not show that. They ran in scratch paths that do not load a project's `CLAUDE.md`, so the instruction was absent from those sessions, not ignored by them. What the runs do support is the narrower finding above: the push arrived after the first write was composed. Paradigm 9.0 acts on that finding (the brief arrives on the first read) and does not rest on the withdrawn one. The 8.6 list below was folded into 9.0: `docs/specs/paradigm-9.md`.

Founder rulings on it (2026-12-21): ship 8.5.0; dependency traps reach a second hop when the first leaves room, within the same caps (3 components, 2 traps each), and a trap is cut at 400 characters, not 300. With that, the U-nat case delivers Fable's own trap to task B's file.

**For 8.6, in this order:** deliver the slice before the write is composed (on the first read of a source file that has traps), not after; decide whether descriptions, which sessions read by pull, belong in the push; a precision figure for the baseline; notebook delivery on the Agent-tool path; then the items in "Not in this version".

## File plan

- **Sub-phase 0 (types, no dependencies):** `packages/purpose/core/src/types.ts`; `packages/paradigm/src/core/agent-provider.ts` and the five type sites in item 6; `packages/paradigm-mcp/src/types/notebooks.ts`; `packages/paradigm/src/core/team-funnel.ts` (event fields); `packages/paradigm/scripts/ledger-baseline.mjs`.
- **Sub-phase 1 (core logic):** `packages/premise/core/src/import-edges.ts`; `packages/purpose/core/src/parser.ts` (tolerant reader); `packages/paradigm-mcp/src/utils/ledger-slice.ts`, `ledger-report.ts`, `notebook-rank.ts`, `notebook-loader.ts`.
- **Sub-phase 2 (tools, commands, hooks):** `packages/paradigm-mcp/src/tools/ripple.ts`, `captain.ts`, `reindex.ts`, `orchestration.ts`, `notebooks.ts`, `purpose-portal.ts`; `packages/paradigm/src/commands/ripple.ts`, `doctor/index.ts`, `internal/` (the `ledger-slice` verb), `reindex/index.ts`, `team/configure-models.ts`; `packages/paradigm/src/commands/hooks/scripts/claude-code-team-gate.sh`, `claude-code-prompt-gate.sh`, `hooks/index.ts`; `plugins/paradigm/hooks/hooks.json`; then run `generate-hooks.mjs`.
- **Sub-phase 3 (tests):** the two new files and the extensions named per item; `.purpose` updates in each touched directory.

## Build slices

Each ships on its own. Slices 1, 2, 3 and 7 can run in parallel after slice 0.

| # | Slice | Owner | Also involved |
|---|---|---|---|
| 0 | Baseline script and run; three spikes: PreToolUse `additionalContext` reaches the model, subagent `session_id` / `agent_id`, cold time of a CLI aggregate | tester | builder writes the script; reviewer checks the method |
| 1 | Item 6, top tier type | builder | reviewer; Loid consulted |
| 2 | Item 3, `traps` and `checks` | builder | reviewer |
| 3 | Item 1a, import-edge scanner and cache (no consumer yet) | builder | tester; security checks the out-of-root bound |
| 4 | Item 1b, ledger slice, ripple output (MCP and CLI), captain fix | builder | reviewer, tester |
| 5 | Item 4, doctor rows | builder | reviewer |
| 6 | Item 2, hook, verb, prompt-gate retirement, installer migration, telemetry | builder | security (repo text injected into context; no permission decision; session id in telemetry); tester; Loid consulted on reminder wording and funnel fields |
| 7 | Item 5, notebook ranking and counting | builder, after Loid's review of the tier map | reviewer; security on the `external` exclusion |
| 8 | Re-run the baseline; run the handoff test; changelog, lore | tester | architect writes up the result |

## Risks

- **Repo text enters the model's context.** A trap or check is text from the repository, and a pull request can add one. Same trust as a `.purpose` description returned by a tool today, but now pushed unasked. Mitigation: sanitised, length-capped, framed as ledger data; security review in slice 6.
- **Hook latency on every session's first edit.** Unmeasured. Mitigation: 1,500 ms acceptance, a cache fallback, fail open, and the existing hook-health warning names a killed hook.
- **Older Claude Code versions** may not honour `additionalContext` on PreToolUse; such a session gets neither slice nor reminder, where today it gets the prompt-gate text. Slice 0 settles this; the PostToolUse fallback covers it.
- **Projects on old project-level hook scripts** keep the old prompt gate until `paradigm hooks install` runs. Nothing breaks; doctor says so.
- **Scope-level edges are coarse** until components name files. The slice says "by folder" when that is the case.
- **Path aliases and non-TS languages** produce no derived edges. Stated in the slice and counted by doctor, never silent.
- **Notebook counter writes touch tracked files.** `incrementApplied` rewrites the entry's YAML; project notebooks live in the repo, so wider counting dirties the working tree more often.
- **The advisory habit `ripple-before-modify`** checks that `paradigm_ripple` was called (`packages/paradigm-mcp/src/utils/habits-loader.ts:151-158`). A session served by the hook still shows it unmet. Advisory only; left as is.
- **Ripple shape change** for consumers outside this repo that read `description` or `recommendation`. Listed in the changelog.

## Open questions for the founder

1. **Slice only on the very first source edit, or once per component, capped?** Recommended: ship with the cap at 1 as scoped, and raise `PARADIGM_LEDGER_PUSH_MAX` to 4 after the re-measure if first-edit rows show sessions touching several components.
2. **Description warning threshold.** Recommended: 4,000 characters, with the median always shown. The 600 figure from the discussion would warn on most entries.
3. **Should `history.ts:286` ("All symbols are stable - safe to proceed") be reworded in slice 4?** It is the same wording fault in the fragility tool, outside the seven items. Recommended: yes, one line.
4. **Should the navigate reminder be moved to `additionalContext` too?** Same defect as the team gate (correction 2), outside the seven items. Recommended: no, next version; it would add a second injection to measure.
5. **Fable's price and API id for the direct-API provider.** Recommended: the founder supplies them, or the tier ships as "unpriced" in cost estimates. Related and not in scope: `MODEL_IDS` (`claude.ts:82-86`) holds old ids.
6. **Notebook tiers: is `manual` seeded?** 341 of 418 entries are `manual`. Recommended: yes, tier 0, pending Loid's review.
7. **Which task pair for the handoff test?** Recommended: take A and B from the 8.6 backlog rather than from this version, so 8.5.0 is the tool under test and not the subject.

### Founder answers (2026-12-21)

- Question 1: the slice is pushed on the first source edit only (cap 1), then measured.
- Question 2: the description warning is at 4,000 characters.
- Question 6: `manual` entries are seeded, the lowest tier. Loid still reviews the tier map before slice 7.
- Question 5: refresh the whole price and model id table to the current lineup (done; see amendment 6).
- Slices 0 to 7 are approved. Questions 3, 4 and 7 are not yet answered.
- One pull request for the whole arc, opened when it is all ready, with the version update on it.

### Founder answers after the build (2026-12-21)

- Next: slice 8 (baseline re-run and the handoff test), then release preparation and the single pull request.
- `paradigm_agent` op `prompt` stops rewriting notebook entry files; it stays read-only in effect. Its counts wait for the later change that derives them from receipts.
- The "call `paradigm_ripple` before each task" lines stay in generated instructions for 8.5. Removing them is for the next version, after the handoff test.
- Ripple size target restated: 2,400 characters median and 4,000 at the 90th percentile, judged on a-gnomon. The measured result after slices 3 to 5 was 2,184 and 3,804.
- Question 3 (the "safe to proceed" wording in `history.ts`) was applied in the fix pass. Questions 4 and 7 remain: the navigate reminder stays for the next version; the handoff test's task pair is chosen in slice 8.

## Not in this version

- The librarian or any compaction pass (TD-2026-12-21-522).
- Co-change (`changes-with`) from git history.
- Automatic judgment-or-execution routing.
- The header-or-ledger decision for file-level facts.
- The comment protocol.
- A notebook cull, and any retire step.
- The protocol refactor.
- Hard size limits of any kind.
- Any change to a default model (TD-2026-12-21-343).

---

## Corrections to the brief

Found by the architect while drafting; corrections 1 to 6 were re-checked against the code by the main session on 2026-12-21 and hold.

No item should be cut. Six facts change how items 1, 2, 5 and 6 must be built.

1. **There is no pre-commit index rebuild any more.** The pre-commit hooks are no-ops that drain stdin (`packages/paradigm/src/commands/hooks/.purpose:38`). The index is an in-process live index (`packages/premise/core/src/live-index.ts:1-33`); static files come from `paradigm reindex` and a SessionStart rebuild on a fresh clone. Item 1 therefore adds zero cost to a commit; the cost lands on reindex and on the first slice request. The generated CLAUDE.md line "Pre-commit: Auto-rebuilds index" is stale.
2. **The existing edit-time advisory never reaches the model.** `team-gate` prints to stderr and exits 0 (`generated-hooks.ts:2309-2316`). The Claude Code hooks page says: "Claude never sees stderr from a hook that exits 0." So today the prompt gate (stdout on UserPromptSubmit) is the only reminder the model sees. Item 2 must emit JSON `hookSpecificOutput.additionalContext`, or removing the prompt gate removes the reminder entirely. `paradigm-navigate-remind.sh` has the same defect (`generated-hooks.ts:2117-2122`); it is outside the seven items.
3. **Ripple says "safe" in two places, and one consumer is already broken.**
   - `packages/paradigm-mcp/src/tools/ripple.ts:456`: "No downstream dependents detected - safe to proceed".
   - `ripple.ts:420`: "Low impact - safe to modify with standard review".
   - `captain.ts:309-321` and `1031-1038` call ripple with `response_format: 'concise'` and read `rd.analysis`, but the concise shape is `{symbol, impact, summary}` only (`ripple.ts:339-346`). Those reads are always undefined. Fix it in item 1, since item 1 changes the shape.
4. **`appliedCount` is not even raised on every orchestration path.** `orchestration.ts:923-925` increments; the single-agent path at `orchestration.ts:1584-1608` records the reference and never increments.
5. **The provenance values in the data are not in the code.** `NotebookProvenance.source` is typed `'lore' | 'manual' | 'transfer' | 'external'` (`packages/paradigm-mcp/src/types/notebooks.ts:176`). The values the discussion counted (`bundled-canonical`, `creator-confirmed`, `journal-auto-promote`, `founder`) are written by nothing under `packages/` that I could find. Ranking must treat `source` as an open string.
6. **`defaultModel` does not reach plugin agents.** No file in `plugins/paradigm/agents/` has a `model:` line, so an agent started with the Agent tool runs on the session's model. `defaultModel` only drives the `paradigm_orchestrate_inline` suggestion (`orchestration.ts:333-353`) and the CLI spawner. Item 6 is a type change with no behaviour change. Claude Code does accept `fable` as an alias, in subagent frontmatter and on the Agent tool's `model` parameter (model-config and sub-agents docs, read today).

Order: item 7's baseline first, then 6 and 3 (small, independent), then 1, 4, 2, 5.

## Could not verify

- PreToolUse `additionalContext` reaching the model: documented in the hooks page's general section; the PreToolUse section was cut off in my fetch.
- Whether a subagent's hook input shares the parent's `session_id`.
- Every timing: import scan cold and warm, CLI aggregate cold start.
- Who writes the provenance values `founder`, `creator-confirmed`, `journal-auto-promote`, `bundled-canonical`.
- Whether `external` notebook entries are excluded from prompts anywhere.
- Whether `paradigm lint --fix` preserves unknown `.purpose` keys.
- Whether a doctor `warn` affects its exit status.
- Whether paradigm-mcp has its own git-based file lister.
- Symbol names, ripple, wisdom and fragility for the touched components: the Paradigm MCP tools were not available to this agent.
