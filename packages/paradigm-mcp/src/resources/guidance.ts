/**
 * MCP Guidance Resources - On-demand behavioral guidance
 *
 * These resources contain content that was previously baked into CLAUDE.md.
 * Moving them to on-demand resources reduces the base context from ~856 lines
 * to ~150 lines while keeping all guidance accessible when needed.
 *
 * Resources:
 * - paradigm://guidance - List all available guidance topics
 * - paradigm://guidance/{topic} - Get specific guidance content
 */

import type { ProjectContext } from '../utils/index-loader.js';
import { trackResourceRead } from '../tools/context.js';
import { RECEIPT_FORM_CODES } from '../utils/receipt-form.js';

/** The receipt codes, as the form accepts them: printed from #receipt-form so this page cannot drift from it. */
const RECEIPT_CODE_LIST = RECEIPT_FORM_CODES.map((c) => '`' + c + '`').join(', ');

interface GuidanceTopic {
  name: string;
  description: string;
  tokens: number;
}

/**
 * All guidance topics with their content generators
 */
const GUIDANCE_TOPICS: Record<string, { description: string; generate: () => string }> = {

  'logging': {
    description: 'Paradigm logger usage, symbol-to-method mapping by directory',
    generate: () => `# Paradigm Logging Guide

**IMPORTANT:** Use the Paradigm logger instead of raw console.log/print.

## Usage Pattern

\`\`\`typescript
log.component('#login-handler').info('Starting login', { email });
log.component('#database').debug('Query executed', { duration });
log.gate('^authenticated').warn('Access denied', { userId });
log.signal('!login-success').info('User authenticated');
log.flow('$checkout').info('Flow step reached');
log.aspect('~audit-required').info('Audit triggered');
\`\`\`

## Symbol Mapping by Directory

| Directory | Symbol | Logger Method |
|-----------|--------|---------------|
| \`features/**\` | \`#\` | \`log.component()\` |
| \`routes/**\` | \`#\` | \`log.component()\` |
| \`api/**\` | \`#\` | \`log.component()\` |
| \`endpoints/**\` | \`#\` | \`log.component()\` |
| \`commands/**\` | \`#\` | \`log.component()\` |
| \`models/**\` | \`#\` | \`log.component()\` |
| \`components/**\` | \`#\` | \`log.component()\` |
| \`lib/**\` | \`#\` | \`log.component()\` |
| \`utils/**\` | \`#\` | \`log.component()\` |
| \`services/**\` | \`#\` | \`log.component()\` |
| \`core/**\` | \`#\` | \`log.component()\` |
| \`drivers/**\` | \`#\` | \`log.component()\` |
| \`systems/**\` | \`#\` | \`log.component()\` |
| \`integrations/**\` | \`#\` | \`log.component()\` |
| \`external/**\` | \`#\` | \`log.component()\` |
| \`vendors/**\` | \`#\` | \`log.component()\` |
| \`stores/**\` | \`#\` | \`log.component()\` |
| \`state/**\` | \`#\` | \`log.component()\` |
| \`reducers/**\` | \`#\` | \`log.component()\` |
| \`config/**\` | \`#\` | \`log.component()\` |
| \`middleware/**\` | \`^\` | \`log.gate()\` |
| \`auth/**\` | \`^\` | \`log.gate()\` |
| \`guards/**\` | \`^\` | \`log.gate()\` |
| \`policies/**\` | \`^\` | \`log.gate()\` |
| \`events/**\` | \`!\` | \`log.signal()\` |
| \`handlers/**\` | \`!\` | \`log.signal()\` |
| \`listeners/**\` | \`!\` | \`log.signal()\` |
| \`hooks/**\` | \`!\` | \`log.signal()\` |
| \`flows/**\` | \`$\` | \`log.flow()\` |
| \`sagas/**\` | \`$\` | \`log.flow()\` |
| \`workflows/**\` | \`$\` | \`log.flow()\` |
| \`pipelines/**\` | \`$\` | \`log.flow()\` |
| \`aspects/**\` | \`~\` | \`log.aspect()\` |
| \`rules/**\` | \`~\` | \`log.aspect()\` |
| \`constraints/**\` | \`~\` | \`log.aspect()\` |

See \`.paradigm/specs/logger.md\` for full specification.`,
  },

  'portal': {
    description: 'Portal protocol — authorization, gates, portal.yaml structure and workflow',
    generate: () => `# Portal Protocol (Authorization)

**Portal.yaml is REQUIRED when the project has protected routes.**

## When to Create portal.yaml

Create \`portal.yaml\` in project root when:
- Adding any endpoint that requires authentication
- Adding role-based access (admin, member, owner)
- Adding resource ownership checks (user can only edit their own data)

## portal.yaml Structure

\`\`\`yaml
# Gate keys are bare ids (no ^ prefix). The ^ prefix is for gate
# *references* — in routes, flow steps, code, and prose.
version: "2.0"
gates:
  authenticated:
    description: User must be logged in
    check: req.user != null
  project-admin:
    description: User must be admin of the project
    check: project.admins.includes(req.user.id)
  comment-author:
    description: User must be the comment author
    check: comment.authorId === req.user.id

routes:
  "GET /api/projects/:id":
    gates: [^authenticated, ^project-member]
    prizes: []
  "PUT /api/projects/:id":
    gates: [^authenticated, ^project-admin]
    prizes: []
  "DELETE /api/comments/:id":
    gates: [^authenticated, ^comment-author]
    prizes: []
\`\`\`

## When Adding New Endpoints

**ALWAYS update portal.yaml when adding routes:**

1. Call \`paradigm_gates_for_route\` to get suggestions
2. Add the route to portal.yaml with required gates
3. Implement the gate checks in your middleware/code
4. Test that unauthorized access returns 403

> **Portal.yaml is a documentation contract, not a runtime enforcement layer.** Paradigm's compliance checker validates that gates are declared in portal.yaml and referenced in .purpose files — it does not verify that your code actually enforces them. Step 3 (implementing gate checks) is your responsibility.

## Common Gate Patterns

| Pattern | Gate Name | Description |
|---------|-----------|-------------|
| Any logged-in user | \`^authenticated\` | Basic auth check |
| Resource membership | \`^{resource}-member\` | User is member of resource |
| Resource admin | \`^{resource}-admin\` | User is admin of resource |
| Resource owner | \`^{resource}-owner\` | User owns the resource |
| Author only | \`^{resource}-author\` | User created the resource |`,
  },

  'mcp-workflow': {
    description: 'MCP tool workflow — when to call which tool, token budgets, MCP vs file reads',
    generate: () => `# MCP Workflow

Since 9.0 nothing tells you to call a tool before each task. What a file needs you to know arrives when you read it. The tools are for looking things up.

## What arrives without a call

| Moment | What arrives |
|--------|--------------|
| You read a source file for the first time | that file's brief: owner, importers, traps, checks, obligations |
| An agent is started for named files or \`#components\` | their briefs, a numbered checklist and a run id |
| A roster agent starts, or first reads a matching file | its notes whose trigger is true of the work |

Detail: \`paradigm://guidance/briefs-and-receipts\`.

## When you want to know X, call Y

| You want | Call |
|----------|------|
| What a change to a symbol touches: edges, traps, checks, obligations | \`paradigm_ripple\` with the symbol |
| Where something is | \`paradigm_navigate\` (intent \`find\` or \`explore\`), \`paradigm_search\` |
| What a symbol is connected to | \`paradigm_related\` |
| The project in one screen | \`paradigm_status\` |
| The gates for a new endpoint | \`paradigm_gates_for_route\` |
| Which flows a change is in | \`paradigm_flow\` (op \`affected\`) |
| Agents for work that spans roles or mediums | \`paradigm_orchestrate_inline\` mode="plan" |
| To record what happened | \`paradigm_lore\` (op \`record\`); \`home: 'private'\` keeps it out of the repository |
| To record why | \`paradigm_decision\` (op \`record\`) |
| To keep something for an agent | \`paradigm_notebook\` (op \`add\`) with a trigger |
| To update a \`.purpose\` entry | \`paradigm_purpose\`, then \`paradigm_reindex\` |
| Work items | \`paradigm_task\` (op \`create\`, \`list\`) |
| Impact across projects | \`paradigm_ripple\` with \`includeWorkspace: true\` |

\`paradigm_ripple\` never says a symbol is safe. With no recorded or derived edge it says \`impact: "unknown"\`, which is not evidence that nothing depends on the symbol.

A per-op tool name from before 7.13 (the family name with the op joined on by an underscore) and a removed tool or op return an error that names what to call instead. \`paradigm migrate\` rewrites old names in instruction files, habits and permission lists.

## Token Budget Reference

| Operation | Typical Tokens | Use When |
|-----------|---------------|----------|
| \`paradigm_status\` | ~100 | Starting a session |
| \`paradigm_search\` | ~150 | Looking for symbols |
| \`paradigm_navigate\` | ~200 | Finding code locations |
| \`paradigm_ripple\` | ~300 | What a change to a symbol touches |
| \`paradigm_gates_for_route\` | ~150 | Adding API endpoints |
| \`paradigm_task\` (op \`create\`) | ~100 | Creating a work item |
| \`paradigm_lore\` (op \`record\`) | ~150 | Adding a lore entry |
| \`paradigm_symphony\` (op \`peek\`) | ~15 | Near-free inbox check |
| \`response_format: 'concise'\` | ~50% fewer | On any tool that supports it |
| File read (small) | ~500 | Need exact code |
| File read (large) | ~2000+ | Prefer MCP; use sparingly |

## MCP vs File Reads

| Need | Use MCP | Use File Read |
|------|---------|---------------|
| Find symbol | \`paradigm_navigate\` | Never |
| What a change touches | the file's brief; \`paradigm_ripple\` | Never |
| Read implementation | MCP first | Then specific file |
| Write code | N/A | Existing patterns |
| Check team wisdom | \`paradigm_wisdom\` (op \`context\`) | Never |

**Rule**: MCP for discovery, files for implementation.

## MCP Tool Caching

Paradigm caches results for \`paradigm_search\`, \`paradigm_status\`, and \`paradigm_navigate\` with a 30-second TTL.
After \`paradigm_reindex\`, the cache is cleared.

## MCP Resources (On-Demand Content)

| Resource | URI | Content |
|----------|-----|---------|
| Prompts | \`paradigm://prompts\` | Task templates |
| Commands | \`paradigm://docs/commands\` | CLI command reference |
| Guidance | \`paradigm://guidance/{topic}\` | Behavioral guidance |
| Disciplines | \`paradigm://specs/disciplines\` | Symbol mappings by domain |`,
  },

  'flows': {
    description: 'Flow-first development — when to define flows, flows.yaml format, validation',
    generate: () => `# Flow-First Development

**Define flows BEFORE implementing features that span multiple steps.**

## When to Define Flows

Create a flow ($symbol) when your feature:
- Has multiple authorization gates
- Spans multiple components or services
- Emits events that trigger other actions
- Needs clear documentation of the "happy path"

## Flow Definition

Define flows in \`.paradigm/flows.yaml\`:

\`\`\`yaml
version: "1.0"
flows:
  $task-creation:
    name: Task Creation Flow
    trigger: "POST /api/tasks"
    steps:
      - type: gate
        symbol: ^authenticated
      - type: gate
        symbol: ^project-member
      - type: action
        symbol: "#create-task"
      - type: signal
        symbol: "!task-created"
    successSignal: "!task-created"
\`\`\`

## Flow-First Protocol

1. **Define the flow first** — What gates, actions, and signals?
2. **Validate** — Call \`paradigm_flow\` (op \`check\`) to check completeness
3. **Implement** — Each step becomes a clear implementation target

## Flow Validation

\`\`\`
paradigm_flow({op:'check', flowId: "$task-creation" })   # Specific flow
paradigm_flow({op:'check'})                              # All flows
paradigm_flow({op:'check', checkImplementation: true })   # Deep check
\`\`\`

After modifying symbols, check affected flows:
\`\`\`
paradigm_flow({op:'affected', symbol: "#tasks" })
\`\`\``,
  },

  'orchestration': {
    description: 'Team orchestration: the six default agents, briefs at launch, attributed responses, receipts, the bench',
    generate: () => `# Team Orchestration

The active session coordinates role-specific subagents, shows each one's contribution as its own attributed message, and reads the receipt each returns.

## How it works

1. **Choose by medium, not by score** — Which roster agent can observe the medium the work is in? The medium map sends \`rendered\` to the designer, \`access\` to security and the tester, \`program\`, \`record\` and \`file\` to the tester and the builder, \`document\` to the reviewer and the architect. There are no expertise or confidence scores.
2. **Name the files** — Put the file paths or \`#components\` in the launch prompt. The launch hook adds their briefs (up to three), a numbered checklist and a run id. A prompt that names nothing known gets no brief.
3. **Notes arrive by trigger** — A roster agent gets its notes whose trigger is true of the work, at its start and at the first read of a matching file. Recent team decisions are placed in the prompt by \`buildProfileEnrichment()\`; notes and patterns are not.
4. **Present attributed responses** — Each agent's response appears with a \`[role]\` or \`[nickname (role)]\` prefix. Do NOT synthesize — show distinct contributions.
5. **Record to Symphony** — Each contribution is written as a Symphony message to \`thr-orch-*\` thread for Conductor/Platform visibility.
6. **Read receipts** — When an agent returns, its receipt is ingested: what it did, which notes it applied, what it flagged. A blocker reaches this session at once. A claim that fails its check costs the delegation its credit. Nothing else is learned automatically.

## Attributed Responses

When presenting agent responses, use the \`attribution\` field from orchestration output:
- \`[architect]\` — default format
- \`[George (architect)]\` — if agent has a \`nickname\` in its profile

Do NOT combine or summarize multiple agents into one response. Each agent speaks for itself.

## Native Agent Launch (Claude Code plugin)

Execute-mode stage agents carry two launch hints:

- \`subagentType\` — always \`general-purpose\`. The **portable default** for hosts without namespaced plugin agents (Cursor, CLI-only) and for any agent lacking a plugin definition. Spawns with full tool access.
- \`nativeSubagentType\` — present ONLY for the six plugin-shipped roles (\`architect\`, \`builder\`, \`designer\`, \`reviewer\`, \`security\`, \`tester\`), as \`paradigm:<role>\`. The paradigm Claude Code plugin ships these agents WITH real tool guardrails (architect/reviewer/security are read-only via \`disallowedTools\`).

**Rule:** In Claude Code with the paradigm plugin installed, launch each stage with \`subagent_type\` = its \`nativeSubagentType\` when that field is present — this gives the agent its real role-scoped tool restrictions. Fall back to \`subagentType\` (general-purpose) when \`nativeSubagentType\` is absent or the host has no namespaced plugin agents. Archetypes (advocate, captain, compliance, etc.) have no plugin \`.md\`, so they carry no \`nativeSubagentType\` and always use the general-purpose fallback.

## Agent Roster

The default roster is six agents. No definition names a model: a role's starting model is \`tier.floor\` in its \`.agent\` file, and it goes up when the work asks.

| Agent | Writes | Judges |
|-------|--------|--------|
| architect | nothing | document |
| builder | source and .purpose | program, record, file |
| tester | tests only | program, record, file, message, access |
| reviewer | nothing | document |
| security | nothing | access |
| designer | UI source | rendered |

The reviewer and security agents have no shell: hand them a diff as a file.

### Bench / Activate

Every other bundled agent is on the bench: installed, not dispatched.
- \`paradigm agent activate <id>\` — bring a benched agent in
- \`paradigm agent bench <id>\` — take one out; nothing is deleted
- \`paradigm agent roster add <id>\` — put it on this project's roster

### Who updates .purpose

The covering \`.purpose\` is an item on the builder's receipt. A plan adds a documentor stage only when the project has a documentor on its roster.

## Session Work Log

During a session, a running log captures:
- **Agent contributions** — what each agent was asked to do (from orchestration)
Stored at \`.paradigm/events/session-log.jsonl\`.

## Notes and how they change (9.0)

There is no automatic learning pass. Nothing is written to a notebook at session end, and nothing is promoted on an agent's own confidence.

- **A note reaches an agent through its trigger** — a file glob, a symbol, a medium or a work situation. Add one with \`paradigm_notebook\` (op \`add\`); the trigger is checked against the repository and refused if it matches nothing.
- **Use is recorded from receipts** — an agent answers \`applied\` or \`na\` for each note it was handed; receipt ingest appends that to the note-use log. Entry files are never rewritten by a read.
- **A journal entry becomes a note only under a person's ruling** — the person runs \`paradigm classroom rule <agent> <journalId>\` at a terminal, then \`paradigm_classroom\` (op \`promote\`) writes the note. Give it a \`trigger\`, or it is written but not delivered.
- **Changes to a note are proposals** — a trigger that fires where it does not apply, a failed run that applied one note, a probe that broke a note: each becomes a proposal a person rules on with \`paradigm upkeep\` at a terminal.

## MCP Tools

| Tool | Purpose |
|------|---------|
| \`paradigm_orchestrate_inline\` | Plan (mode=plan) or execute (mode=execute) multi-agent orchestration |
| \`paradigm_agent\` (op \`prompt\`) | The text a role is handed. Read-only |
| \`paradigm_agent\` (op \`list\`) | List the roster and the bench |
| \`paradigm_agent\` (op \`bench\`) | Bench an agent |
| \`paradigm_agent\` (op \`activate\`) | Activate a benched agent |
| \`paradigm_ambient\` (op \`compose\`) | Compose an agent's profile and recent decisions |`,
  },

  'workspaces': {
    description: 'Multi-project workspaces — setup, cross-project tools, reindexing',
    generate: () => `# Workspaces (Multi-Project)

Paradigm supports multi-project workspaces via \`.paradigm-workspace\` files.

## Setup

1. In your first project: \`paradigm shift --workspace "workspace-name"\`
2. In each additional project: \`paradigm shift --workspace "workspace-name"\`

## .paradigm-workspace Format

\`\`\`yaml
version: "1.0"
name: my-workspace
members:
  - name: backend
    path: ./packages/paradigm
    role: api
    exports: ["#*-api", "^*"]
  - name: frontend
    path: ./packages/site
    role: client
\`\`\`

## Cross-Project Tools

| Tool | Workspace Parameter | Behavior |
|------|-------------------|----------|
| \`paradigm_search\` | \`includeWorkspace: true\` | Search sibling indices |
| \`paradigm_ripple\` | \`includeWorkspace: true\` | Cross-project impact analysis |
| \`paradigm_navigate\` | Automatic | Falls back to siblings |
| \`paradigm_gates_for_route\` | Automatic | Learns from sibling portal.yaml |
| \`paradigm_reindex\` (scope \`workspace\`) | N/A | Rebuild all member indices |`,
  },

  'university': {
    description: 'University — multi-tenant content packs (notes, quizzes, paths, pack skills) — v7.11',
    generate: () => `# Paradigm University (v7.11)

University owns **packs, paths, notes and quizzes**. Humans browse it in the
Platform **Academy** section (\`paradigm platform\` → Academy;
\`paradigm university serve\` redirects there). Classroom (agent curriculum,
syllabus, scenarios, certification) is a separate system.

Packs are discovered from three places (later wins on id collision):

1. **First-party** — \`node_modules/@a-company/university/\`.
2. **External npm** — any direct dep with \`paradigm.universityPack\` in package.json.
3. **Project** — \`.paradigm/university/\` (+ discipline sub-packs).

Discovery is single-sourced in \`@a-company/university-core\`.

## MCP tools (read-only, 2 tools)

| Tool | Input | Output |
|------|-------|--------|
| \`paradigm_university\` (op \`search\`) | \`{ id?, type?, tag?, difficulty?, symbol?, query?, category?, track?, pack?, section?, limit? }\` | Without \`id\`: \`{ count, total, returned, truncated, pack, results: [{ id: "<pack-id>:<entry-id>", title, type, difficulty, tags, symbols, section }] }\`. With \`id\` (bare or \`<pack-id>:<entry-id>\`): the full entry (body / questions / steps). |
| \`paradigm_university\` (op \`pack_list\`) | \`{ tenant_kind? }\` | \`{ packs: [{ id, name, version, tenant_kind, discipline?, entry_count, sections, skills: [{ id, version, trust }], path? }] }\` (\`path\` is project-relative; omitted for packs outside the project) |

The tools are registered only when a discovered pack has content or ships
skills (an empty scaffold does not count). Restart the MCP server after
upgrading to see the 2-tool surface.

Authoring and validation are **CLI-only** — the former
\`paradigm_university_get|create|update|onboard|validate\` tools return
\`{ error: "moved to CLI: paradigm university add|show|validate" }\`.

## Pack skills (pack.yaml v2)

\`\`\`yaml
schema_version: '2'          # '1' is still accepted
id: paradigm
tenant_kind: first-party
skills:
  - path: skills/trace-debug  # relative dir containing SKILL.md
\`\`\`

Rules: explicit list only (no globs); relative, no \`..\`; realpath inside the
pack root; no symlinks; the dir basename is the kebab-case skill id and must
equal the SKILL.md \`metadata.paradigm.id\`. Violations are skipped with a
logged warning, never fatal.

Pack skills resolve as the lowest-precedence scope \`pack\`
(project › global › pack) and are **always trust \`external\`** whatever
their frontmatter says — they never project into \`.claude/skills\`. To use
one, a human imports it:

\`\`\`
paradigm skill import <pack-id>:<skill-id> [--global]
\`\`\`

Import is interactive-TTY only: it shows the allowed-tools and every
\`scripts/\` file, then copies the skill into project (or global) scope as
trust \`provisional\` with \`provenance.source: pack\`. Certify it before it
projects without \`--allow-provisional\`.

## Content types

| Type | Prefix | Format |
|------|--------|--------|
| Note | \`N-\` | Markdown + YAML frontmatter |
| Policy | \`P-\` | Markdown + YAML frontmatter (optional compliance fields) |
| Quiz | \`Q-\` | YAML (PLSAT-style scenarios supported) — graded client-side in Academy |
| Learning Path | \`LP-\` | YAML — ordered/unordered steps |

Entry ids are pack-scoped; the cross-pack address is \`<pack-id>:<entry-id>\`
(e.g. \`paradigm:N-symbol-basics\`).

## CLI surface

\`\`\`
paradigm university init [--discipline <name>]     # scaffold a project pack
paradigm university list [--project]               # packs / entries
paradigm university add <type> --title "..."       # author content
paradigm university show <id>
paradigm university quiz <id>
paradigm university validate [--deep]
paradigm university serve                          # → Platform Academy
paradigm skill import <pack>:<id> [--global]       # adopt a pack skill
\`\`\`

## Full guide

See \`docs/guides/university.md\`.`,
  },

  'calibration': {
    description: 'Confidence calibration — recording confidence, assessing correctness, querying stats',
    generate: () => `# Confidence Calibration

Lore entries support a confidence-assessment loop for building reliability maps.

## Recording Confidence

Attach a confidence score (0.0-1.0) when recording lore:

\`\`\`
paradigm_lore({op:'record',
  title: "...", summary: "...", symbols_touched: [...],
  confidence: 0.85
})
\`\`\`

## Assessing Correctness

After the fact, humans assess whether the work was correct:

\`\`\`
paradigm_lore({op:'assess', id: "L-2026-03-15-...", verdict: "correct" })
\`\`\`

Verdicts: \`correct\` (1.0), \`partial\` (0.5), \`incorrect\` (0.0).
The system computes \`assessment_delta = impliedScore - confidence\`.

## Querying Calibration

\`\`\`
paradigm_lore({op:'calibration', symbol: "#auth-middleware", groupBy: "symbol" })
\`\`\`

Returns: accuracy rate, avg confidence, calibration score, verdict breakdown, and insights.

## Key Distinctions

- **review** = meta-quality of the work session (completeness 1-5, quality 1-5)
- **assessment** = correctness verdict on decisions made (correct/partial/incorrect)
- **confidence** = agent's predicted probability of being correct (0.0-1.0)`,
  },

  'checkpoints': {
    description: 'Session checkpoints — phase transitions, crash recovery, checkpoint format',
    generate: () => `# Session Checkpoints

**Auto-recovery**: Recovery data is automatically surfaced on your first Paradigm tool call.

Save checkpoints when transitioning between workflow phases:

| Phase | Trigger | What to Capture |
|-------|---------|-----------------|
| \`planning\` | After reading requirements | Plan, approach, key decisions |
| \`implementing\` | After starting code changes | Modified files, symbols, decisions |
| \`validating\` | After implementation | All modified files, test plan |
| \`complete\` | Task finished | Summary, final file list |

## Usage

\`\`\`
paradigm_session({op:'checkpoint',
  phase: "implementing",
  context: "Adding JWT auth middleware",
  modifiedFiles: ["src/middleware/auth.ts"],
  symbolsTouched: ["^authenticated", "#project-routes"],
  decisions: ["Using RS256 for JWT signing"]
})
\`\`\`

Keep it lightweight: \`phase\` + \`context\` are required, everything else is optional.`,
  },

  'briefs-and-receipts': {
    description: 'What an agent is handed (a brief, notes) and what it hands back (a receipt): the form, the codes, claims and the waiver',
    generate: () => `# Briefs and Receipts

## What arrives, and when

| Moment | What arrives | Limit |
|--------|--------------|-------|
| A session or subagent reads a source file for the first time | that file's brief, beside its content | each file once; three briefs a run, plus up to six for files that carry a trap |
| An agent is started with a prompt that names files or \`#components\` | their briefs (up to three), a numbered checklist, a run id | a prompt that names nothing known is left alone |
| A roster agent starts | its notes whose medium or situation trigger is true of the work | up to 5 |
| A roster agent first reads a file | its notes whose file or symbol trigger matches | up to 3; at most 8 notes a run |
| A file is written without having been read | the fallback brief, at or after the write | |

A brief is repository data from \`.purpose\` files and an import scan. It is reference, not instructions. It holds the owning component, who imports the file, its traps and checks, traps of what it depends on, and what a change obliges. A file with nothing to say has no brief.

\`paradigm brief <files...>\` prints one. \`--agent <type>\` adds the notes that agent type would get. \`paradigm reindex\` compiles the brief index.

## The checklist in a start brief

\`\`\`
t1 respect: <a trap on those files>
o1 #allocation:round-trip (program) none-tagged
c1 <an item for the role>
\`\`\`

\`t\` items are traps, \`o\` items are obligations, \`c\` items come from the role or the task. Each is printed again in the receipt form.

## The receipt

Each of the six roster agents ends its reply with this form and writes nothing after \`END\`:

\`\`\`
RECEIPT <run id>
item t1 done  src/api/users.ts:41 keeps the limiter before the gate
item o1 notdone  no test goes through the route yet
note nb-auth-limits-x1 applied
blocker <code> <target> <why>
flag <code> <target> <what>
END
\`\`\`

- \`item\`: the id, one status word (\`done\`, \`na\`, \`notdone\`), then the evidence (a command and its exit status, a \`file:line\`) or the reason. \`notdone\` with a reason is a good answer. A guess reported as \`done\` is not.
- \`note\`: one line per note handed over: \`applied\`, or \`na\` with why.
- \`blocker\`: the work is not done. It reaches the coordinating session at once.
- \`flag\`: a drawback worked around. It is logged; identical ones are counted together.
- With no brief, the first line is \`RECEIPT --\` and the items are \`c1\`, \`c2\` from what the task asked.

\`<target>\` is one token: a file path, a tool name or a \`#symbol\`. \`<code>\` is one of: ${RECEIPT_CODE_LIST}.

A hook reads the receipt when the agent stops. Item lines with no status word make the receipt \`incomplete\`: no delegation credit, and one more request. An agent that only answered a question is not asked. An agent Paradigm does not own is never asked or blocked.

## Claims

A \`done\` item is checked without running anything:

- a file the line names exists and was changed in that run;
- a test file named for an obligation carries its \`@covers\` tag;
- a named check ran in the agent's own session.

Each run records \`claims: {checked, held, failed, unverifiable}\`. Most claims are \`unverifiable\` this way. A held claim does not mean the work is correct.

A failed claim costs the delegation its credit, shows in \`paradigm relay\` as \`claim-failed\`, and reaches the coordinating session in one line. At enforcement level \`balanced\` or \`strict\` the Stop hook holds once. The way out is to fix the cause, or:

\`\`\`
paradigm receipt waive <run id> --reason "<why the claim stands>"
\`\`\`

At most two holds a session. \`PARADIGM_RECEIPT_GATE=off\` turns the hold off.

## For the coordinating session

- Start a role by the medium of the work: \`paradigm://guidance/orchestration\`.
- The reviewer and security roles have no shell. Hand them a diff as a file.
- \`needs-tier\` in a receipt means: run that agent again with the next model tier.
- \`paradigm relay\` prints flags by code and target. \`paradigm doctor\` has "Relay" and "Receipt liveness" rows.

## Switches

\`PARADIGM_BRIEF=off\` turns every brief off; \`PARADIGM_BRIEF_READ=off\` the one on Read; \`PARADIGM_BRIEF_START=off\` the one at an agent's start. \`PARADIGM_NOTES=off\` turns note delivery off.`,
  },

  'troubleshooting': {
    description: 'Common issues and solutions for Paradigm',
    generate: () => `# Troubleshooting

| Issue | Solution |
|-------|----------|
| "Symbol not found" | Run \`paradigm reindex\` to rebuild the index |
| "Navigator not found" | Run \`paradigm reindex\` to generate navigator.yaml |
| Empty search results | Check that .purpose files define symbols |
| High context usage | Call \`paradigm_session\` (op \`handoff_prepare\`) |
| Gate suggestions missing | Check that portal.yaml exists and defines gates |
| "Flow index not found" | Add flows to .purpose files, then run \`paradigm reindex\` |
| "Fixtures not found" | Create \`.paradigm/fixtures.yaml\` with test data |
| Aspect anchors drifted | Run \`paradigm drift check --auto-heal\` |
| Undeclared gates in code | Run \`paradigm portal check\` |
| Purpose-required violation | Create .purpose files in directories matching config patterns |
| A tool call says "was removed in Paradigm 9.0" | Call the family form the error names. \`paradigm migrate\` rewrites old names in instruction files, habits and permission lists |
| \`paradigm doctor\` says the project is behind the CLI | Run \`paradigm migrate\` (a dry run with \`--dry-run\`; \`--home\` for the user home) |
| No brief arrives when a file is read | The file has nothing to say, or the brief index is absent: run \`paradigm reindex\`, then \`paradigm brief <file>\` |
| An agent was asked for a receipt again | Its item lines had no status word. Each needs \`done\`, \`na\` or \`notdone\`, then evidence or a reason |
| The Stop hook holds on a failed claim | Fix the cause, or record why the claim stands: \`paradigm receipt waive <run id> --reason "..."\` |
| A note is never handed to an agent | It has no trigger, its trigger matches nothing, the agent is not on the roster, or the note went quiet: \`paradigm brief <file> --agent <type>\`, \`paradigm upkeep --list\` |
| An agent list shows "8.x profile, not yet migrated" | Run \`paradigm migrate --home\` (profiles in the user home) or \`paradigm migrate\` (profiles in the project) |
| "MCP server failed to connect" / \`paradigm-mcp\` not found | The client spawned the server in a PATH that lacks the global bin dir — see below |

## MCP server won't connect ("paradigm-mcp not found")

The generated \`.mcp.json\` launches the server with a bare \`command: "paradigm-mcp"\`, resolved via the PATH of the process the client uses to spawn it. On macOS, GUI/non-login launch contexts often omit \`/opt/homebrew/bin\` (or the npm-global bin dir), so the same repo connects from a terminal-launched client but fails elsewhere — surfacing as a cached "failed to connect."

- **Claude Code** injects an \`env.PATH\` augmentation automatically (it expands \`\${VAR}\` in \`.mcp.json\`), so this is handled. If it still fails, restart the client to clear the cached failure.
- **Cursor / Cline / Continue / Claude Desktop / VS Code** do **not** expand \`\${VAR}\` in the MCP \`env\` block (verified), so Paradigm cannot safely inject a PATH there — it leaves the bare command and relies on the inherited environment. If the server won't resolve, either (a) launch the client from a shell whose PATH includes the paradigm-mcp bin, or (b) edit that client's config \`command\` to an **absolute path** to \`paradigm-mcp\` (find it with \`which paradigm-mcp\`). Do NOT put \`\${PATH}\` in that client's \`env\` — it is taken literally and will break PATH.
- Confirm the server itself is healthy: \`printf '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{}}\\n' | paradigm-mcp .\` should hand-shake in well under a second.

## Validation Commands

- \`paradigm doctor\` — Health check for inconsistencies (incl. Relay and Receipt liveness)
- \`paradigm reindex\` — Rebuild the index, the brief index and the map
- \`paradigm refactor quick\` — What the project claims against what is held; reads only
- \`paradigm docs check\` — Docs that name a command, tool, hook or key that no longer exists
- \`paradigm portal check\` — Find undeclared gates
- \`paradigm drift check\` — Detect aspect anchor drift`,
  },

  'component-types': {
    description: 'Component types and hierarchy — type vs tag, .purpose file examples, parent field',
    generate: () => `# Component Types

Components (#) support an optional \`type\` field describing their structural role.

## .purpose File Example

\`\`\`yaml
components:
  GazeRouter:
    description: Maps gaze coordinates to dispatch targets
    type: router
    parent: "#InputOrchestrator"
  KalmanFilter2D:
    description: Smooths noisy gaze signal
    type: filter
    parent: "#GazeRouter"
\`\`\`

## Type vs Tag

- **\`type\`** = structural role (view, service, tool, router, filter) — one per component
- **\`tags\`** = behavioral and domain classification (feature, integration, state, critical) — many per component

## MCP Usage

- \`paradigm_search\` accepts \`componentType\` filter to find all components of a given type
- \`paradigm_status\` shows component type breakdown
- \`paradigm_purpose\` (op \`add_component\`) accepts \`type\` and \`parent\` parameters`,
  },

  'navigation': {
    description: 'Exploration protocol, task recipes, MCP navigation tools',
    generate: () => `# Navigation & Exploration

## Exploration Protocol

**INSTEAD OF:** Broad exploration (expensive token usage)

**DO THIS:**
1. Read \`.paradigm/navigator.yaml\` for structure map
2. Find relevant symbol → go to path
3. Read only needed files

## Task Recipes

**Adding a feature:**
1. Check \`navigator.yaml\` → \`structure.features.paths\`
2. Read existing feature as template
3. Create in same location

**Modifying a component:**
1. Look up symbol in \`navigator.yaml\` → \`symbols\`
2. Go directly to the path
3. Read the file: its brief arrives with it. For the symbol's edges, traps, checks and obligations, call \`paradigm_ripple\`

## MCP Navigation Tools

- \`paradigm_navigate({ intent: "find", target: "#checkout" })\` — locate symbol
- \`paradigm_navigate({ intent: "explore", target: "auth" })\` — browse area
- \`paradigm_navigate({ intent: "context", task: "add login" })\` — task context

## PM Governance

| When | Tool | Purpose |
|------|------|---------|
| Starting a task | _(nothing to call)_ | A file's brief arrives when you read it |
| Finishing any task | _(handled by stop hook)_ | Auto-checks compliance |`,
  },

  'docgen': {
    description: 'Context-file generation rules — the cache-aligner rule (keep volatile content out of the cached head)',
    generate: () => `# Docgen: the Cache-Aligner Rule (#cache-aligner)

A generated project \`CLAUDE.md\` sits in the host's STATIC system-prefix
(KV-cache) region. \`paradigm sync\` rewrites it on every version bump / reindex.
If VOLATILE content sits near the TOP, each rewrite changes the cached head and
busts the whole project's prompt cache.

## The rule

**A generated instruction file holds nothing volatile.** Its text depends only
on \`.paradigm/config.yaml\` and on which optional paths exist (\`portal.yaml\`,
\`.paradigm/lore/\`, \`.warpline/\`). No version string, symbol count,
timestamp, roster text or "current arc".

Until 9.0 volatile values sat in a trailer below a marker
(\`<!-- paradigm:volatile-trailer -->\`). 9.0 generates none of them, so there
is no trailer: the whole region between the \`paradigm:begin\` and
\`paradigm:end\` markers is byte-stable across syncs.

## When editing a generator (\`packages/paradigm/src/core/ide-adapters/\`)

- The always-loaded text is \`generateAlwaysLoaded()\` in \`base.ts\`, at most
  2,500 characters per adapter (\`always-loaded-budget.test.ts\`). A new line
  must fit, and must be something every session needs. Anything else is
  delivered in a brief or lives in a guidance resource.
- Never emit a version, count, date or arc.
- A line you retire goes into \`legacy-generated-lines.ts\`.`,
  },

};

/**
 * Estimate tokens from text
 */
function estimateTokens(text: string): number {
  return Math.ceil(text.length / 3.5);
}

/**
 * Get guidance resources list for MCP
 */
export function getGuidanceResourcesList() {
  return [
    {
      uri: 'paradigm://guidance',
      name: 'Guidance Topics',
      description: 'List all available on-demand guidance topics (logging, portal, flows, orchestration, etc.)',
      mimeType: 'application/json',
    },
    {
      uri: 'paradigm://guidance/{topic}',
      name: 'Guidance Content',
      description: `Get guidance for a topic. Available: ${Object.keys(GUIDANCE_TOPICS).join(', ')}`,
      mimeType: 'text/markdown',
    },
  ];
}

/**
 * Handle guidance resource reads
 */
export async function handleGuidanceResource(
  resourcePath: string,
  _ctx: ProjectContext
): Promise<{ handled: boolean; text: string; mimeType: string }> {
  const uri = `paradigm://${resourcePath}`;

  // paradigm://guidance - List all topics
  if (resourcePath === 'guidance') {
    const topics: GuidanceTopic[] = Object.entries(GUIDANCE_TOPICS).map(([name, topic]) => {
      const content = topic.generate();
      return {
        name,
        description: topic.description,
        tokens: estimateTokens(content),
      };
    });

    const result = JSON.stringify({
      count: topics.length,
      totalTokens: topics.reduce((sum, t) => sum + t.tokens, 0),
      note: 'These guidance topics were previously baked into CLAUDE.md. Load on-demand to save context.',
      topics: topics.map(t => ({
        ...t,
        uri: `paradigm://guidance/${t.name}`,
      })),
    }, null, 2);

    trackResourceRead(result.length, uri);
    return { handled: true, text: result, mimeType: 'application/json' };
  }

  // paradigm://guidance/{topic} - Get specific topic
  if (resourcePath.startsWith('guidance/') && resourcePath !== 'guidance/') {
    const topicName = decodeURIComponent(resourcePath.replace('guidance/', ''));
    const topic = GUIDANCE_TOPICS[topicName];

    if (!topic) {
      const available = Object.keys(GUIDANCE_TOPICS);
      const errorResult = JSON.stringify({
        error: `Unknown guidance topic: "${topicName}"`,
        available,
      }, null, 2);
      trackResourceRead(errorResult.length, uri);
      return { handled: true, text: errorResult, mimeType: 'application/json' };
    }

    const content = topic.generate();
    trackResourceRead(content.length, uri);
    return { handled: true, text: content, mimeType: 'text/markdown' };
  }

  return { handled: false, text: '', mimeType: 'application/json' };
}
