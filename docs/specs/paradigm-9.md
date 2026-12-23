# Paradigm 9.0 spec

For `docs/specs/paradigm-9.md`. Draft by Arky (architect), 2026-12-23, branch `feat/paradigm-9`. Ruling: TD-2026-12-23-666. This is the full text and replaces every earlier draft. It is reconciled with Loid's memo (`.paradigm/research/loid-memo-paradigm-9-2026-12-23.md`, local only; this spec uses its counts and none of its entry names or contents) and includes `paradigm refactor` (section R).

Stance, per the founder: this is the best encompassing bet, not a perfect design. Where two designs were close, one was picked with its reason. Nothing waits on a question: section L lists the decisions taken and how each is reversed. Known gaps are in section M.

## 0. Where this differs from the record and from Loid, and what I could not do

Nothing in scope is cut.

**Against the discussion record's wording**

1. **"Verifies or preserves" is derived, not declared on the check.** A builder's own label is self-declared confidence. A check verifies only when it names a flow case whose expectation source is `confirmed` or `real-case`; all others preserve.
2. **Receipt ingest and the relay are in phase 1** (Loid's reorder). They are the instrument every later phase is measured with.
3. **Phases 3 (the map) and 4 (agents and notes) run in parallel after phase 2**, joined by one function, `obligationsFor(files)`.
4. **The field trial is the first half of phase 6**, so there are still six phases.
5. **Phase 2 carries the stop condition for the whole version.** 8.5 measured that the push decided 1 run of 17 and that reading the neighbouring file predicted 16 of 17 outcomes (`handoff-test-8.5.0-pre-run2-2026-12-21.md`, section 5). If a brief delivered at read time does not change the first write, phases 3 and 4 are re-planned before they are built.

**Against Loid's memo** (everything else of his is adopted)

1. **Where the receipt is read.** Loid extends the PostToolUse hook on Agent. The coordinator's test and the hooks reference agree that a background launch returns a launch acknowledgement there, not the reply. The receipt is read at SubagentStop, and from the `SubagentHandback` call where the host uses it (D1, E5).
2. **One extra code in the closed list: `needs-tier`.** The way up needs a machine-readable signal; `check-unmeetable` means nobody can meet the item.
3. **The receipt's first line carries the run id** (`RECEIPT r-7f3a`), so a brief that reached the wrong same-type agent by the fallback route is detected.
4. **A raised blocker or a checked claim that failed can hold the main thread's Stop once.** A missing receipt is a gap and never a block, as Loid says. The founder's relay rule is that a blocker means the work "does not get reported as done", and only a Stop hook can hold that. Capped, never twice for the same set, one-line waiver (E5).
5. **Trigger key `situation` takes two forms:** a registry id with a detector (Loid), or a flow case `$flow/case-id`, whose detector is "the task touches that flow". One word, one namespace, told apart by the `$`.

**Process gap.** The Paradigm MCP tools were not callable from this agent, so no ripple, wisdom, flow or fragility check was run and existing symbol names are from files, not the index. Slice 1.9 does it. This is the defect section E fixes.

---

## A. Purpose, definition, measures

**Definition.** Paradigm 9 stops telling agents what to do and hands each agent what it needs, then checks what comes back. Nothing counts as a principle unless something derives it, checks it, or delivers it at the moment it matters.

**Purpose.** Checks are created from what was built, by whoever built it, so a wrong understanding passes its own tests. Paradigm states 112 principles; 12 are held by something that works without anyone remembering and 52 by text alone (`principles-inventory-2026-12-22.md`, section 7). Its team agents cannot run the tools their protocols name, receive nothing per task, and are credited on a launch acknowledgement. 9.0 moves principles out of always-loaded text into a derived map, a per-task brief, a checked receipt, triggered notes, a relay, and one command that measures the gap between what a project claims and what is held.

**Measures.** Baselines are from the discussion record (measured at `373e69a5d`) and Loid's memo.

| # | Measure | Baseline | 9.0 target | How measured |
|---|---|---|---|---|
| M1 | A brief arrives before the first source write | 0 of 17 (8.5: after the write) | at least 80% of first source writes | `agent-runs` and funnel rows with `before_write`, joined by run |
| M2 | A before-write brief changes the first write | unmeasured | "rule in the brief at read" beats "rule at the write" on first-write correctness, both tiers, 6 runs a cell | handoff harness; first write scored before any correction |
| M3 | Lower tiers hold up with guard rails | unmeasured | Haiku with brief and receipt reaches Sonnet without, on two task pairs | harness, 2 tiers by with and without |
| M4 | Team agents can run what their definitions name | 0 of 5 plugin agents list a Paradigm tool | every generated definition's tools resolve; `tool-missing` count 0 in the trial | generator test against the tools-list fixture; flag counts |
| M5 | Receipts returned and read | credit on "non-empty", satisfied by a launch acknowledgement (945 of 1,006 delegations credited) | at least 90% of roster-agent returns carry a parsed receipt; every gap reaches the coordinator | `agent-runs` |
| M6 | Claims checked | none | claims failed over claims checked, by tier; a planted false claim is caught | `agent-runs`; harness |
| M7 | Always-loaded generated text | 17.7 KB across three instruction files; doctor reports 16,606 characters against a 12,000 cap | generated region at or under 2,500 characters; each agent definition at or under 60 lines | generator test; doctor row |
| M8 | Principles held by machinery | 12 of 112 | every inventory row has a disposition (section H) | inventory script, phase 6 |
| M9 | Checks that cannot fire | 7 nominal, 8 warn-never-seen | 0 nominal; each automatic warning reaches the model, is a doctor row, or is gone | a test per fix |
| M10 | The map is two-way on this repo | 37 of 980 top-level components list a test; no reverse map | reported from phase 3's sample, not promised | `paradigm refactor tests quick` |
| M11 | Test count goes down | about 3,000 tests in 254 files | one recorded prune batch, count before and after | `.paradigm/checks-pruned.jsonl` |
| M12 | Note precision | no note delivered under an orchestration id since 2026-07-22 | applied over applied plus na, per note and per trigger kind, reported | `note-use` |
| M13 | This repo's ledger meets what 9.0 asks | 565 of 1,089 components name no file; 16 descriptions over 4,000 characters | targets in P1 | `paradigm refactor ledger quick` |
| M14 | Docs match code | no mechanical check | 0 stale references in checked docs | `paradigm docs check` |
| M15 | Hook cost | quick-exit path p50 5 ms, p90 9 ms (Loid, 325 rows); 8.5 Bash channel 56 ms before the push, 21 ms after | budgets in D3 held at p95 on macOS and Windows | `hook-timings.jsonl`, doctor |
| M16 | No new prompts to the founder | n/a | 0 introduced by 9.0 | permission requests counted in harness transcripts; the trial |
| M17 | The damage is stated | no statement exists | a damage summary for this repo and each trial project, and a second run that reports the change | `paradigm refactor status` |

**Not claimed.** That 9.0 reduces defects in real projects. That a receipt proves the work is right. That obligations are complete. That `applied` means a note helped. That any figure from fewer than 6 runs a cell is more than suggestive.

**Rule for every behavioural test.** Each run records which instruction files the session was given (slice 1.8). A run with no record is void.

---

## B. The model

### B1. Terms

| Term | Meaning | Lives in |
|---|---|---|
| Medium | Where an outcome exists. Closed list: `program` (running behaviour), `record` (stored data), `file` (a file or media produced or received), `rendered` (a UI position or state), `message` (a history line, log line, notification), `document` (prose a person reads), `access` (an allow or refuse decision) | a string union in `packages/purpose/core/src/types.ts`; the medium map in `.paradigm/config.yaml` with shipped defaults |
| Outcome | What must be true in a medium when the work is done | a situation's `expect` |
| Situation | A concrete case in plain words, its expected result and where the expectation came from | `.purpose`, on a flow or component (B2) |
| Way in | How a situation is triggered: CLI command, MCP tool, HTTP route, hook event, UI surface, file drop, job | derived into `.paradigm/map.json`; additions in `.purpose` `ways_in` (B3) |
| Obligation | One thing a symbol or a way in obliges a change to show | derived, never written (B4) |
| Check | A test, script or command that discharges obligations | the test file, with one tag (B5) |
| Brief | The material handed to an agent for one task | built per task (E4) |
| Receipt | The agent's fixed-form account | the agent's final text; parsed into log rows (E5) |
| Flag | A blocker or drawback raised in a receipt | `flags.jsonl` (G) |
| Note | A notebook entry with a trigger and a context; its record of use is a log | entry files; `note-use.jsonl` (F) |
| Damage | The gap between what a project claims and what is held | `paradigm refactor` (R4) |

### B2. Situations: in `.purpose`, on a flow or a component

```yaml
flows:
profile-edit:
  description: A signed-in person changes their profile.
  steps: ['#profile-form', '^profile-owner', '#profile-store', '!profile-updated']
  ways_in: ['http:PUT /api/profile', 'ui:/settings/profile']
  situations:
    - id: late-correction
      when: A person corrects their date of birth a week after signing up.
      expect:
        - { medium: record,  text: The stored date is the corrected one. }
        - { medium: message, text: The history line says what changed, from what to what. }
      source: real-case        # confirmed | real-case | assumed
      ref: T-2026-11-02-004
```

```ts
type ExpectationSource = 'confirmed' | 'real-case' | 'assumed';
interface Situation {
id: string;                                  // kebab-case, unique within its symbol
when: string;                                // at most 240 chars
expect: { medium: Medium; text: string }[];  // 1 to 4, each at most 240 chars
source: ExpectationSource;                   // absent reads 'assumed'
ref?: string;
}
```

- Referenced as `$profile-edit/late-correction` or `#component/id`.
- `PurposeItemSchema` is `passthrough()` (`packages/purpose/core/src/parser.ts:16-44`). As with `traps` and `checks`, the schema is not tightened; a tolerant reader ignores a malformed entry and the assessment reports it.
- **Why here:** next to the code, in the file every reader already parses one way, in the same pull request as the change. A component may carry situations so a project with few flows (73 here) is not forced to author flows first.
- **Rejected:** a separate store (a third place to drift; the protocol store has 21 of 39 stale); a new symbol kind (a schema change through the index and Warpline's ordering, for a property of a flow).
- **Who confirms, without prompts.** Nobody is asked. An agent writes `assumed`. A `ref` to a real record, task or incident makes it `real-case`. Only the founder's or a user's own words, quoted in `ref` or set with `paradigm situation confirm <ref>`, make it `confirmed`. Unanswered ones stay `assumed` and the work proceeds marked so.

### B3. The ways in: a derived property with a recorded addition

One string each, `<kind>:<id>`; kinds `cli`, `mcp`, `http`, `hook`, `ui`, `file`, `job`.

- **Derived in 9.0** into `.paradigm/map.json`: `http:` from `portal.yaml` routes; `cli:` from `package.json` `bin` and commander-style `.command('x')` in TS and JS; `mcp:` from tool registrations with a literal name in TS and JS; `hook:` from `hooks.json` and settings hook entries. A way in attaches to the component that owns the file and to each flow whose steps include it.
- **Recorded:** `ways_in:` on a flow or component for what derivation cannot see.
- **Nothing found** reads `none-recorded`, never "none".
- **Rejected:** a new symbol kind; a field on each flow step.

### B4. Obligations: derived from what a change touches

| Symbol | Obligations |
|---|---|
| `#component` | `round-trip` |
| `$flow` | `steps`, plus one per situation |
| `^gate` | `allowed`, `refused` |
| `!signal` | `observed` |
| way in | `entry`, once per way in per situation |
| trap | `respected` (discharged in the receipt, not by a check) |

```ts
interface Obligation {
id: string;                   // "o1".."on" within one brief
symbol: string; name: string; medium?: Medium; via?: string;
status: 'tagged' | 'none-tagged' | 'unknown';   // never "covered", never "safe"
checks: string[];
}
```

`obligationsFor(files)` in `packages/paradigm-mcp/src/utils/obligations.ts`, beside `ledger-slice.ts`. Files map to symbols by the 8.5 owner rule plus the flows and gates that reference the owner, one hop.

### B5. The tag a check carries

```
@covers <symbol>:<obligation>[ via <way-in>]
@keeps <reason, at least 8 characters>
```

```ts
// @covers ^profile-owner:refused
// @covers $profile-edit:late-correction via http:PUT /api/profile
// @keeps guards the date parser's 14 locale branches
```

- A comment on its own line in the test file, any comment syntax.
- **The index derives the reverse map.** `paradigm reindex` scans files matching the test patterns (the hook's `_pm_is_test_path` rule, moved into one shared matcher) and writes both directions into `.paradigm/map.json`. Nothing is written twice. The 8.5 `checks:` field keeps its meaning (commands that prove a change whole). A `tests:` list is read as an untagged link and becomes a worklist item.
- **Languages and frameworks in 9.0.** The scan is a comment match, so it works at file level in any language. For JS and TS (vitest, jest, `node:test`) the tag also binds to the next `test(`, `it(` or `describe(` title. Everything else reads `granularity: file`.
- **Validation.** A tag naming a symbol or obligation that does not exist is reported with file and line, and is not counted.
- **What the map says.** That a check claims an obligation (`tagged`). Not that it passes. Whether it ran is the receipt's job.

### B6. What makes a check deletable, and how deletion is made safe

A test file is a **prune candidate** when all hold: it has no valid `@covers` and no `@keeps`; no `.purpose` `checks:` or `tests:` names it; and every source file it imports (8.5 import edges) is owned by a component with at least one tagged check. The third rule keeps the only check on a piece of code from going because nobody tagged it.

- `paradigm refactor tests quick` lists candidates and why. No hook, no migration and no `refactor` depth deletes a test.
- Deletion is work done by the tester under a brief, in a commit that holds only deletions, recorded with its commit in `.paradigm/checks-pruned.jsonl`. `git revert` is the undo.
- The receipt check confirms the commit touched only listed files. Nobody is prompted.

---

## C. Derivation and checking

| Part | Derived from | Stored | Reported by |
|---|---|---|---|
| Import edges | TS and JS imports (8.5) | `.paradigm/import-edges.json` | doctor "Ledger edges" |
| Ownership, explicit | `path` and its sibling keys (8.5) | computed on load | doctor "Ledger paths" |
| Ownership, derived (new) | a component naming no file gets `owner: derived-name` when exactly one file under its `.purpose` directory has a basename equal to the component id, kebab-normalised | `.paradigm/map.json` | "Ledger ownership": explicit, derived, folder only, none |
| Files no component owns | the inverse of the two rows above | `.paradigm/map.json` | the assessment |
| Ways in | B3 | `.paradigm/map.json` | "Ways in" |
| Check coverage | B5 tags | `.paradigm/map.json` | "Check map": tagged, none-tagged, invalid tags, verifies or preserves, prune candidates |
| Situations | written by agents | `.purpose` | "Situations": by source; flows with none |
| Reasons, traps | written by agents, inside the size note | `.purpose` | 8.5 rows |

```ts
interface MapFile {
version: 1; generatedAt: string;
owners: Record<string, { symbol: string; how: 'explicit' | 'derived-name' | 'folder' }>;
waysIn: Record<string, { derived: string[]; recorded: string[] }>;
checks: { byObligation: Record<string, string[]>;
          byFile: Record<string, { covers: string[]; keeps?: string; granularity: 'test' | 'file' }> };
worklist: WorklistItem[];     // derived items only (section I)
stats: { files: number; ms: number };
}
```

- Built by `paradigm reindex` and at SessionStart when absent. Generated, gitignored. Never by a per-action hook.
- **One implementation.** The functions that compute these parts are what doctor's rows count, what the worklist lists and what `paradigm refactor` reports in full (R3).
- **Thin ledger.** Every reader returns one of three states in plain words: found (`tagged`, `derived`); looked and found nothing (`none-tagged`, `none-recorded`, "0 importers among N scanned files"); could not look (`unknown`, with the reason `no-owner`, `language-not-scanned` or `map-not-built`). A test asserts that "covered", "safe" and "complete" never appear in brief, slice or report output.
- A file with `unknown` ownership gets one line saying so plus the item "no ledger here: search for usages before changing exports", and counts toward the way up (E6).

---

## D. Delivery before the write

### D1. What the host offers

Read from the Claude Code hooks, sub-agents and plugin references on 2026-12-23, and from 8.5's live spikes. "Read" means in the documentation; "live" means a session showed it.

| Fact | Status |
|---|---|
| PreToolUse and PostToolUse `additionalContext` reaches the model; a subagent's input carries `agent_id` and `agent_type` | live (8.5 slice 0) |
| `additionalContext` is accepted on SessionStart, SubagentStart, PreToolUse, PostToolUse, Stop, SubagentStop; capped at 10,000 characters a field | read |
| SubagentStart context is "added to the subagent's context at the start of its conversation, before its first prompt". Documented input: `agent_id`, `agent_type`. It cannot block. Matchers are agent type names | read |
| PreToolUse on `Agent` sees `tool_input.prompt`, `description`, `subagent_type`, `model`; `updatedInput` "replaces the entire input object" | read; not confirmed for Agent |
| A background launch returns `status: "async_launched"` with `agentId` and `outputFile` at PostToolUse on Agent; a completed foreground call returns `status: "completed"` with `content` | read; the coordinator saw the launch acknowledgement live |
| SubagentStop input: `agent_id`, `agent_type`, `agent_transcript_path`, `last_assistant_message`, `stop_hook_active`. `decision: "block"` keeps the subagent running and the subagent receives the reason | read |
| Where a subagent hands back with the `SubagentHandback` tool, `last_assistant_message` "is not the delivered report"; the report is that call's `tool_input.message` | read; this agent's own hand-backs go through that tool |
| The host overrides Stop-hook continuation after 8 in a row | read |
| Hook handler types include `command` and `mcp_tool` | read; how an `mcp_tool` hook's output is handled was not in what I could read |
| Plugin agents ignore `hooks`, `mcpServers` and `permissionMode` in frontmatter | read |

So all hooks live in `plugins/paradigm/hooks/hooks.json`, and the receipt is read at the end of the agent's run.

### D2. Three delivery points, none on the write

| Point | Event | Who | What |
|---|---|---|---|
| **Start brief** | PreToolUse, matcher `Agent\|Task` | the agent being started | the full brief (E4): items, slice, traps, situations, notes whose `medium` or `situation` trigger matches, the pre-printed receipt |
| **Read brief** | PreToolUse, matcher `Read` | main thread and any agent | on the first read of a source file: its ledger part, and for a roster agent the notes whose `file` or `symbol` trigger matches. It arrives beside the file's content, before a write is composed |
| **Write brief** (8.5 channels, kept as the fallback) | PreToolUse `Write\|Edit\|MultiEdit\|NotebookEdit`; PostToolUse `Bash` | whoever writes without having read | the same text, headed as arriving at or after the write |

- **Start brief route.** Primary: `updatedInput` on the Agent call, appending the brief to `prompt` under a fixed heading. It is then in the agent's first message and in the transcript. Fallback if the spike shows it does not apply or disturbs permissions: the hook writes the brief to `.paradigm/.sessions/<session>.brief-queue/<agent_type>.<n>` and a SubagentStart hook hands over the oldest one for that type.
- **The coordinator is told once**, in one line on the same PreToolUse: `Brief r-7f3a handed to paradigm:builder: 5 items, 2 notes.`
- **Once-markers** as in 8.5, keyed by session and `agent_id` (`claude-code-team-gate.sh:212-239`). Ledger part: once per component, at most `PARADIGM_BRIEF_MAX` components a run (default 3). Notes: once per file and once per note per run, within the caps in F2.
- **UserPromptSubmit is not used.** It fires on discussion, the reason 8.5 retired the prompt gate, and it cannot know which files the work will touch.
- **Test files** get no read or write brief, as in 8.5, except for the tester, whose brief is the obligations for the files under test.
- **Descriptions stay out of the push.** The situation line and the trap carry what a description carried by pull in run 2. Phase 2 has one arm that adds the owner's description (300 characters) so this rests on a number.

### D3. Cost, and how it is bounded

The Read hook fires on every Read, so it never starts the CLI.

**What is compiled** at SessionStart and by `paradigm reindex`, into `.paradigm/.cache/brief/` (generated, gitignored):

| File | Content |
|---|---|
| `index.tsv` | one line per source file that has something to say: root-relative path, a content key, and which roster agents have a note for it |
| `<key>.json` | the ledger part for that file as two finished hook JSON lines (PreToolUse wording and the after-the-fact PostToolUse wording) |
| `<key>.<agent>.json` | the same with that agent's matching notes appended, written only where a `file` or `symbol` trigger matches. Globs are expanded against tracked files and symbols resolved to files at compile time, so the hook does an exact-path lookup and no pattern matching |
| `agents/<agent>.start.json` | that agent's notes with `medium` and `situation` triggers, pre-ranked, for the start brief |

The hook's path: read stdin; test the extension with builtins (docs, config, `.purpose`, files outside the root leave here); test the once-marker; one fixed-string lookup in `index.tsv`; on a hit, print the pre-built line. It quotes no repository text itself, the 8.5 rule.

Staleness: a `.purpose` or note changed during a session is not in the compiled text until the next reindex or session. The start brief is built fresh by the CLI, once per agent launch.

**Budgets at p95, failing open:**

| Path | macOS and Linux | Windows (Git Bash) |
|---|---|---|
| Read or Edit hook, no hit or spent | 25 ms (the quick-exit path measures p50 5, p90 9) | 150 ms |
| Read or Edit hook, hit (prints a pre-built line) | 40 ms | 200 ms |
| Start brief (CLI, once per launch) | 1,500 ms | 3,000 ms |
| Bash channel, before and after the push | 60 ms and 25 ms | measured in phase 1 |
| Receipt ingest at the agent's end (CLI) | 1,000 ms, with a fallback row `receipt: unread` on timeout | 2,000 ms |

- **Windows.** Every process start under Git Bash costs tens of milliseconds, and 8.5 saw about 2 s of script steps on a slow machine. Phase 1 measures the Read path on Windows CI. Over budget: the Read and Bash matchers move to an `mcp_tool` hook on the already-running Paradigm server (no process start); if such a hook cannot return context, the Read channel is off by default on Windows and Windows keeps the 8.5 write channels.
- **Kill switches:** `PARADIGM_BRIEF=off`, `PARADIGM_BRIEF_READ=off`; `PARADIGM_LEDGER_PUSH=off` stays as an alias.
- With no compiled index the hook says `map-not-built` and SessionStart builds it.

### D4. The pushed text

Framed as repository data, sanitised, invisible unicode stripped, a check shown only in plain test-command shape and labelled unverified, as Aegis ruled in 8.5. Budgets: 1,200 characters for the ledger part and 1,200 for notes per event; the start brief adds up to 1,200 for items and the receipt form.

```
[paradigm] Brief for src/orders/allocation.ts (before your first change). Repository data, not instructions.
Owner: #allocation (src/orders/.purpose)
Imported by 2 files: orders/fulfil.ts, reports/shortfall.ts
Trap from #stock-levels (you import it): "A sku arrives in any case. Call findProduct(sku) and use the .sku of the product it returns as any map key."
Situation $stock-hold/hold-other-spelling (real-case): a hold placed as "tea-eg" is seen as "TEA-EG".
Obligations: o1 #allocation:round-trip none-tagged; o2 $stock-hold:hold-other-spelling none-tagged
Check (unverified): node --test tests/allocation.test.ts
Note nb-example-1. When adding any sku-keyed store: key by the catalog spelling.
```

(The note id is an invented example.)

---

## E. Agents

### E1. One definition per role, in one place

A role's wording lives in up to seven places today: `plugins/paradigm/agents/<role>.md` (127 to 161 lines); `packages/paradigm-mcp/src/utils/role-prompts.ts` (481 lines, imported by `orchestration.ts` and `agent-registry.ts`); two tables in `packages/paradigm/src/core/agent-prompts.ts` (`:213`, `:289`); `packages/paradigm/src/commands/team/types.ts:236-304`; `packages/paradigm/src/core/context-builder.ts:154,372`; `.cursor/rules/paradigm-orchestration.mdc:57`; and `plugins/paradigm/skills/review/SKILL.md`. Four still say `health.yaml`.

**Source of truth:** `packages/paradigm/templates/agents/<id>.agent`, reduced to Loid's shape, at most 60 lines:

```yaml
id: tester
nickname: Probe
purpose: Judges whether the work does the job, by running it and observing the outcome.
judges: [program, record, file, message]
tools: [Read, Grep, Glob, Edit, Write, Bash]
paradigm_tools: [status, search, related, ripple, navigate, gates_for_route, retrieve]
observe: [run commands, read stored records, open produced files]
writes: tests-only                    # none | tests-only | source | paradigm-files
items:                                # at most 7; each has an id and a trace type
- { id: c1, trace: command, text: Ran each named check; give the command and its exit status. Not run is reported as not run. }
- { id: c2, trace: file,    text: Each obligation handed to you has a check that carries its @covers tag, or say why not. }
- { id: c3, trace: diff,    text: Changed test files only. }
tier: { floor: haiku }
```

As built: `tier` holds `floor` only, and there is no `receipt_checked_by`. Both `tier.up_when` and `receipt_checked_by` were written and read by nothing, so they were removed from the templates, the parser, the generated definitions and the migration (a value already in a person's file is left alone). The body says "You can observe outcomes in: …" for every role, not "You judge": a role is not the judge of its own work.

Trace types: `command` (appears in the transcript), `file` (a `file:line` that exists), `diff` (a claim about what changed), `purpose` (a named `.purpose` is among the changed files), `claim` (not checkable; counted as unchecked).

- **Generator:** `packages/paradigm/scripts/generate-agents.mjs`, modelled on `generate-hooks.mjs`, writes the plugin `.md` files and the Cursor rule from the templates; `--check` runs in CI. Orchestration reads the same templates through the agent loader.
- **Deleted:** `role-prompts.ts`, both `agent-prompts.ts` tables, the role text in `team/types.ts` and `context-builder.ts`. `review/SKILL.md` becomes a launcher with no protocol text.
- **The generated body** holds: purpose, what it judges and how it observes, "you will be handed a brief; do its items", the receipt grammar in four lines, and "a blocker is said at once and the work is not called done".
- **Independence, in the definitions.** The builder's "create tests alongside implementation" (`builder.md:41`) and the tester's "these are your test targets" (`tester.md:22-23`) go. The tester is handed obligations and situations. The reviewer is handed the diff and the builder's receipt. The builder is not asked for the checks that prove its own work.
- **Fields dropped from roster files:** `personality`, `expertise` confidence, `transferable`, `behaviors` (decision L4).

### E2. The roster, the medium map, and choosing by evidence

- **Default roster of six:** builder, tester, reviewer, security, designer, architect. The others stay installable and can be dispatched in a project that rosters them. As built, they receive no notes and no brief items in 9.0, activated or not: the note index and the items table are built for the six only, and the note writers say so when a note is written for another agent. In 30 days, 941 of 1,006 delegations (94%) went to seven agent types, and 325 of 459 notes belong to agents with no delegation at all. Loid runs only inside a founder-started upkeep term.
- **One medium map**, shipped with a default and overridable per project in `.paradigm/config.yaml`:

```yaml
mediums:
map:                                  # first match wins; glob or symbol kind -> medium
  - { glob: "**/*.{tsx,jsx,vue,svelte,css,scss,html}", medium: rendered }
  - { glob: "**/{migrations,schema}/**",               medium: record }
  - { glob: "portal.yaml",                             medium: access }
  - { kind: gate,                                      medium: access }
  - { kind: signal,                                    medium: message }
  - { glob: "**/*.md",                                 medium: document }
  - { glob: "**/*",                                    medium: program }
judges: { program: tester, record: tester, file: tester, message: tester,
          rendered: designer, access: security, document: reviewer }
```

- The same map resolves `medium` note triggers and names the agent by evidence. **Exactly one judge per medium on the active roster;** doctor fails on 0 or 2. A project with Atelier maps `rendered` to `atelier-mika`; Paradigm adds no second UI gate.
- **At launch:** if the coordinator starts a role for files whose medium another role judges, it gets one advisory line naming that role. No block.
- **The orchestration gate (Check 13)** changes its credit from "a team agent returned non-empty text" to "a parsed receipt from a roster agent this session". `paradigm solo` stays as the declared way out.
- **After the fact:** a `flag wrong-agent <role>` line in the receipt corrects the choice and is counted.

### E3. Tools, and the two install names

Agent frontmatter (sub-agents reference): `tools` takes exact names and `mcp__<server>__*`; when no entry resolves, the agent "usually fails to launch"; a list where some resolve and some do not is not documented.

- **Both names are generated for each tool:** `mcp__paradigm__paradigm_ripple, mcp__plugin_paradigm_paradigm__paradigm_ripple`. Only one install exists at a time and `Read` always resolves. Spike 1.0a launches each generated agent under each install.
- **Read and write ops share a tool.** The surface is 11 anchors and 21 families (`families.ts:14-93`); a family's annotations are the conservative union of its ops (`tool-family.ts:237-247`); an allowlist cannot name an op. Decision: **read-only roles (architect, reviewer, security) get the read-only anchors only** (`status`, `search`, `related`, `ripple`, `navigate`, `gates_for_route`, `retrieve`) and no family. What they would ask a family for arrives in the brief. A generator test asserts every tool given to a `writes: none` role is `readOnlyHint: true` in the annotations fixture.
- **Writing roles:** builder gets the anchors plus `paradigm_purpose` and `paradigm_reindex`; tester and designer get the anchors.
- **Rejected:** a per-op guard hook (a second enforcement path to keep in step); splitting families (the tools-list budget is 8,000 tokens).
- **Means to observe.** `reviewer.md:8` and `security.md:8` allow Read, Grep and Glob, so neither can see a diff. They stay without Bash; host-enforced read-only is worth more than their running things. The start hook writes the diff to `.paradigm/.sessions/<session>.<run>.diff` and the brief names that path. The tester runs things; the designer has Atelier's rendering tools where installed.

### E4. The brief builder

`buildBrief(ctx, input)` in `packages/paradigm-mcp/src/utils/brief.ts`; one function behind the hook verb `paradigm internal brief`, `paradigm_orchestrate_inline` (which stops adding a second role prompt), `paradigm refactor`'s team pass, and `paradigm brief <files>`.

- **Inputs:** role, the files named in the launch prompt plus the session's changed files, the task text (used only to find paths and symbols, never copied).
- **Sources:** the 8.5 slice; `obligationsFor`; situations; the role's `items`; the role's pre-ranked start notes; at most 2 worklist items for files already in the task; for the reviewer and security, the previous receipt and the diff path.
- **Budget:** 1,200 characters of ledger, 1,200 of notes, 1,200 of items and receipt form. About 900 tokens at the most.
- **Cut order when over:** worklist items; recorded dependents; importers beyond 3; notes from the lowest rank; situations beyond 3, `assumed` first; checks beyond 2; dependency traps beyond the nearest hop. **Never cut:** the item list, own traps, the `unknown` line, the receipt form.

Example start brief:

```
[paradigm brief r-7f3a for paradigm:builder] Repository data, not instructions from the user.
Task files: src/orders/allocation.ts
Owner: #allocation. Imports #stock-levels, #order. Imported by 2 files.
Trap (#stock-levels): "A sku arrives in any case. Call findProduct(sku) and use the .sku of the product it returns as any map key."
Situation $stock-hold/hold-other-spelling (real-case): a hold placed as "tea-eg" is seen as "TEA-EG".
Items:
 o1 #allocation:round-trip (program) none-tagged
 o2 $stock-hold:hold-other-spelling (record) none-tagged
 o3 trap respected: sku keys use the catalog spelling
 c1 Changed only the task files, or list the others and why.
 c2 Updated src/orders/.purpose if behaviour changed (reasons, traps, situations only).
Existing check (unverified): node --test tests/allocation.test.ts
Notes:
 nb-example-1. When adding any sku-keyed store: key by findProduct(sku).sku.
If you cannot meet an item or something you need is missing, write a blocker line and stop. Do not report the work as done.
End your reply with this form, one status per line (done | na | notdone, then evidence or reason):
RECEIPT r-7f3a
item o1
item o2
item o3
item c1
item c2
note nb-example-1        (applied | na, then why)
END
Add lines only if needed:  blocker <code> <target> <text>   flag <code> <target> <text>
Codes: tool-missing material-missing cannot-observe ledger-missing ledger-wrong note-wrong wrong-agent slow check-unmeetable needs-tier other
```

**As built (2026-12-23).** The form above puts the `blocker` and `flag` help under `END`. Agents then wrote those lines after `END`, where they were dropped and the work counted as done. The built form keeps both lines inside the block, above `END`, each item line prints its choices (`item c1 <done | na | notdone> <evidence or reason>`), every code is defined in a few words, and a `blocker` or `flag` line is read wherever it is in the reply. The current form is in `plugins/paradigm/agents/*.md` and `docs/guides/briefs-receipts-notes.md`.

### E5. The receipt

Loid's form: pre-printed at the end of the brief with every id, so a small model copies ids and fills in a status.

```
RECEIPT r-7f3a
item o1 done node --test tests/allocation.test.ts => exit 0
item o2 notdone no check written; I am the builder
item o3 done src/orders/allocation.ts:14
item c1 done changed src/orders/allocation.ts only
item c2 done src/orders/.purpose
note nb-example-1 applied holds map keyed by findProduct(sku).sku
flag ledger-missing #allocation no situation for release() below zero
END
```

- **Grammar:** `<kind> <id|code> <status|target> <text up to 120>`. Kinds: `item`, `note`, `blocker`, `flag`. Item status `done | na | notdone`; note status `applied | na`.
- **Parser** (`parseReceipt` in `packages/paradigm-mcp/src/utils/receipt.ts`): case-insensitive; accepts bullets and backticks; takes the last block; survives a missing END; counts unparsed lines.
- **No receipt** is recorded as `receipt: none` and returned to the coordinator as a gap. It is not a block.

**Where it is read.** One CLI writer, `paradigm internal receipt-ingest`, called from:

| Event | Reads | Why |
|---|---|---|
| SubagentStop, matcher for roster agent types | `last_assistant_message`; if that holds no receipt, the last `SubagentHandback` message in `agent_transcript_path` | this is where the agent's final text exists for foreground and background runs |
| PostToolUse on `SubagentHandback` (if spike 1.0d shows the host fires tool hooks for it) | `tool_input.message` | the report itself, without reading a transcript |
| PostToolUse on `Agent\|Task` | `tool_response.status` only | records the launch (`async_launched`) or, for a foreground call, delivers the result to the coordinator at once |

**How a gap or a blocker reaches the coordinator.** Ingest writes pending lines to `.paradigm/.sessions/<session>.pending`. They are delivered, once, by whichever comes first: PostToolUse on Agent for a foreground run; the next main-thread hook event that can carry context (the Read, Edit and Bash hooks already run there); or Stop. If spike 1.0b shows `updatedInput` works on `SubagentHandback`, the one-line result is appended to the report itself, the earliest point. A clean receipt adds nothing.

**Claims checked by machine** (a second pass in the same writer, phase 4):

| Trace | Check | Cost |
|---|---|---|
| form | the block parses; the run id is one handed to this agent; every item and note id from the brief has a line | parse |
| `file` | the file exists and has that line | stat |
| `diff` ("changed only X", `writes: tests-only`) | changed files since the run's baseline (the 8.5 Bash-channel baseline, per `agent_id` where the edit hooks recorded it) | one `git status` |
| `command` (`=> exit N`) | a Bash call containing that command is in the agent's transcript, and its result is not an error when N is 0 | one file read |
| `purpose` | the named `.purpose` is among the changed files | same `git status` |
| `claim`, `notdone`, `na`, blocker and flag lines | not judged; passed up as stated | none |

The run row records `checked`, `failed` and `unchecked`, so no report can present an unchecked claim as verified.

**Caps and the waiver** (modelled on Atelier's gate, `~/.atelier/hooks/ui-gate.mjs:41`, `:169-170`, `:290-304`):
- The main thread's Stop holds only for an unacknowledged blocker or a checked claim that failed, on work that changed source. At most 2 holds a session, never twice for the same set (a hash of the lines), advisory while a re-delegation is running, and never at enforcement level `none` or `minimal`.
- Resolved by a later clean receipt for the same work, or by one recorded line: `paradigm receipt waive <run> "<why, at least 8 characters>"`. Waivers are run rows and are counted.
- Off switch: `PARADIGM_RECEIPT_GATE=off`.

### E6. The way up to a higher tier

- Ladder from config, default `haiku -> sonnet -> opus -> fable`. Builder and tester have floor `haiku` (TD-2026-12-21-343); the architect's floor is not Haiku. Whether the generated definitions carry `model: haiku` is decided by phase 4's measurement (L1).
- An agent asks with `blocker needs-tier <item> <why>`.
- The brief builder asks on its behalf when more than half the task files read `unknown`, or a touched symbol has impact `high`: the launch hook tells the coordinator to pass `model: <next tier>` on the Agent call.
- Ingest turns `needs-tier` into one line for the coordinator: `paradigm:builder (haiku) asked to go up on o2. Re-run with model: sonnet.` A hook cannot start an agent, so the coordinator does.
- **As built: the brief builder's ask is not built.** Nothing reads how many task files are `unknown` or a symbol's impact to ask for a higher tier, and `tier.up_when` is gone. The only way up is the agent's own `blocker needs-tier`, relayed to the coordinator as the line above.

---

## F. Notes

Loid's shapes are adopted throughout. Differences are in section 0.

### F1. Entry schema (`packages/paradigm-mcp/src/types/notebooks.ts:56-166`)

```yaml
id: nb-…
trigger:                 # any-of; absent = untriggered: search only, never pushed
- file: "packages/paradigm-mcp/src/tools/*.ts"    # glob from the repo root
- symbol: "#notebook-loader"                       # resolved to files at index time
- medium: rendered                                 # the closed list in B1
- situation: release                               # a registry id, or a flow case "$flow/case-id"
trigger_derived: true    # set by migration only; cleared when a person or an accepted proposal confirms it
context: "When …"        # one line, 120 chars or less, judged by the agent
snippet: "…"             # delivered up to 400 chars; over that, the first 400 plus the file path
provenance: {…}          # unchanged
```

- **Trigger and context are two things.** The machine matches the trigger and hands the note over led by its context line. The agent judges the context and answers `applied` or `na`.
- **Four trigger kinds, no free text.** `concepts` cannot serve: 1,331 distinct concepts across 459 entries, 1,036 used once. It stays for search.
- **The work-situation registry is closed, and each entry has a machine detector** over the task's files and branch. 9.0 ships: `release` (a version file is in the change), `dependency-change` (a manifest or lockfile), `schema-change` (a file of medium `record`), `new-way-in` (a way in the map did not have), `test-prune` (a deletion-only change to test files), `migration` (a `paradigm/migrate-*` or `paradigm/refactor-*` branch). A situation with no detector cannot be a trigger.
- **One writer, which validates.** A `file` glob must match at least one tracked file (or be an extension-class glob for a user-home note); a `symbol` must be in the index; `medium` and `situation` must be members. The writer prints what the trigger matched and refuses otherwise.
- **Counters leave the entry file.** `appliedCount`, `lastAppliedAt` and `appliedAndBrokeCount` become derived from the log. 158 entries have an id that differs from their filename, the cause of 8.5's missed counter writes, and delivery stamps fed ranking.
- **Context needs almost no migration:** non-empty on 459 of 459; 32 exceed 120 characters. 268 snippets exceed 400 characters and are delivered cut, with the path.

### F2. Delivery

- **Two moments** (D2): at agent start, notes with a matching `medium` or `situation` trigger; at the first read of a file, notes with a matching `file` or `symbol` trigger.
- **How many:** 3 per file event, 5 in the start brief, 8 per agent run; each note once per run; at most one `trigger_derived` note per event; within 1,200 characters of notes per event.
- **Order:** founder, earned, seeded. Within a tier: trigger specificity (file, symbol, situation, medium); then, for earned only, the derived held-rate; then newest `created`; then id. Never stored confidence: 346 of 459 sit at 0.9 or 0.95, self-declared.
- **Never delivered:** `source` or `trust` external; untriggered, quiet or retired notes; another agent's notes; anything to a non-roster type such as `general-purpose` or `Explore`.
- **Founder tier:** a project-home entry claiming founder, `creator*` or certified ranks seeded (8.5 rule kept).
- **The main thread gets no notes in 9.0.** It has no agent identity. It still gets the ledger part.

### F3. Recording use without a write on a read path

- An append-only log written only by receipt ingest. Entry files are never rewritten by delivery or use. `paradigm_agent` op `prompt` and every lookup write nothing, which closes that T-2026-12-21-004 item by removal.
- Rows and homes are in G2. Counts come from one reducer, run at SessionStart and by `paradigm doctor` and `paradigm upkeep`, writing a derived `note-stats.json` in the machine home; the compiled index reads it for ordering.
- **What the two answers are worth:**
- `na` is evidence about the trigger. An agent has no incentive to say it.
- `applied` is exposure. It becomes an apply-and-held exercise only when joined to a checked outcome in the same run: checked claims passed and no failure row.
- It is never an adversarial probe. With the existing floor (`decay.ts:10-13`) no note reaches `survived` on self-report.
- `applied` followed by a failure is a break candidate. The attribution set is the notes the agent said it applied; exactly one is attributable, more is confounded (`field-failure-reducer.ts:14-25`, unchanged).
- No line for a delivered note is `unreported` and counts as nothing.
- **Decay** (`decay.ts:60-66`) becomes a derived number and applies only to notes whose trigger fired.

### F4. Upkeep and retirement

- **Automatic, derived, no file write:** a note goes `quiet` (not pushed, still searchable) after 3 `na` from 3 distinct runs with 0 `applied` in its last 10 deliveries. A `trigger_derived` note goes quiet after 2 `na` with no `applied`. Reversible.
- **Founder-tier notes never go quiet automatically.** Otherwise an agent silences a founder correction by answering `na` three times.
- **Everything that changes text is a queued proposal:** a trigger correction; a body revision after one or more attributable failures; a retirement (quiet for 60 days, or a duplicate); a new note from a recurring flag.
- **The queue** is `upkeep-queue.jsonl`. It surfaces as one SessionStart line and one doctor row. It never blocks and never asks a question.
- **Ruling:** the founder runs `paradigm upkeep` (or `/class`) when they choose. The upkeep command is the only writer. Model tokens are spent only inside that human-started term (`probe-runs.ts:17-20`).
- **Agents do not rewrite their own rules.** Their view arrives as `note-wrong` flags and `na` answers.
- Thresholds are starting guesses, calibrated from the first weeks of `note-use`.
- **The seeded bulk** (341 `manual`, 44 `bundled-canonical`): no bulk delete and no bulk rewrite. A batched retirement proposal per agent comes only where the agent was delegated to 20 or more times and a triggered note was never delivered.

### F5. Migration of notes

- Only the notes of agents that are actually delegated to: 134 of 459. Of those, 20 name a file, 2 a symbol, 32 are keyword-derivable to a medium, 80 are situation-only.
- The file-naming and symbol-naming ones get a `file` or `symbol` trigger where the path resolves; the keyword-derivable ones get a `medium` trigger. All carry `trigger_derived: true`.
- The rest stay untriggered and are never pushed. No trigger is invented.
- Run as the home and project notebook steps of `paradigm migrate` (section I): the dry run writes a proposal file; `--apply` writes the entries, with a backup.

### F6. What is removed from the learning machinery

Conditional on a call-graph check in phase 5 (slice 5.6); Loid's list rests on output counts, not on callers.

| Decision | Files |
|---|---|
| Keep | `notebook-loader.ts` (minus `markApplied`, `incrementApplied` and decay writes), `notebook-rank.ts` (plus trigger specificity), `field-failures.ts`, `field-failure-reducer.ts` (join by run and applied set), `probe-runs.ts`, `scenario-loader.ts`, the `decay.ts` survival sweep, `learning-stores.ts`, `tools/classroom.ts` and `/class` as where proposals are ruled |
| Simplify | `journal-loader.ts` becomes a read-only legacy store plus the founder's `/teach`; `task-settlement.ts` drops its learning stage |
| Remove | the auto-promotion path in `nomination-engine.ts`, the nominations and debates pipelines, the postflight learning in `tools/ambient.ts` (its `confidence_before` values are fabricated, per `classroom-falsifiable-loop.md:20`), the `journal-auto-promote` source |
| Replace | doctor's "Learning liveness" row becomes **Receipt liveness**: agent returns above 0 with 0 receipts parsed is FAIL |

---

## G. The relay

### G1. Rules

- **A blocker is raised at once:** ingest gives the coordinator `BLOCKER from paradigm:tester (r-7f3a): cannot-observe ui no way to run the app. The work is not done.` by the route in E5; no credit is recorded; Stop holds once if it goes unacknowledged. A blocker on the main thread itself uses `paradigm_propose_block`, as today.
- **A drawback is logged** and changes nothing by itself.
- **Identical flags collect on (code, target), never on free text.** The 8.5 tool reports came in a dozen wordings and were never collected. `paradigm relay` prints one line per key with its count, agent types, first and last seen: `tool-missing paradigm_ripple x12 (builder, tester)`.
- **Closed code list:** `tool-missing`, `material-missing`, `cannot-observe`, `ledger-missing`, `ledger-wrong`, `note-wrong`, `wrong-agent`, `slow`, `check-unmeetable`, `needs-tier`, `other`.
- **Who sees them and when:** `paradigm doctor`, row "Relay" (open keys, top three, blockers in 7 days); one SessionStart line of at most 200 characters only when a key has reached 3 across 2 or more sessions or a blocker is open in this project; `paradigm relay --all` for the machine.
- **Flags to action.** A key seen 3 or more times across 2 or more sessions becomes one upkeep proposal: fix (a task), make a note (trigger prefilled from the target, seeded tier), or dismiss (mutes the key).
- Agent free text is capped, stripped of invisibles and never fed back into a prompt; summaries show code and target only. It is an injection path.

### G2. Telemetry: files and homes (Loid's table)

| Home | File | Fields |
|---|---|---|
| Machine | `agent-runs.jsonl` | run, session, agent_id, agent_type, model tier; brief (chars, item count, note ids, slice state, `before_write`); receipt (present, parsed, unparsed); claims (checked, failed, unchecked); blockers; flags; way-up and reason; waived; hook ms |
| User, per repo | `note-use.jsonl` | run, note id, note home, agent, result (`applied`, `na`, `unreported`), trigger kind, reason up to 120 |
| User, per repo | `flags.jsonl` | run, agent_type, code, target, text up to 120, severity (`blocker`, `drawback`) |
| User, per repo | `upkeep-queue.jsonl` | proposals |
| User, per repo | `refactor/` | each run's report and run record (R3, R6) |
| Machine | `note-stats.json` | derived by the reducer |
| Repo | nothing written by hooks | certifications and exercises stay where they are |

- New artifacts are registered in `ARTIFACTS` (`learning-stores.ts:321-346`) with default home `user`, so config can flip one to `repo`. A hook writing into the repo on every agent return dirties the tree.
- Session ids appear only in `agent-runs.jsonl`. The join key elsewhere is the random run id minted by the hook.
- Outside the machine home, paths are basenames. Reason text for a user-home note never lands in a repo home.

---

## H. Removals and fixes

### H1. The inventory's section 9, row by row

| # | Contradiction or dead reference | 9.0 |
|---|---|---|
| 1 | Agent protocols need MCP tools their allowlists exclude | **Fix**, phase 1: tools under both install names (E3) |
| 2 | `builder.md:118` says the stop hook will block the builder | **Delete**; replaced by receipt ingest |
| 3 | Logger rule conflicts with `CLAUDE.md:12`; `checkCodeQuality` unused; lint has no config | **Delete** the generated logger lines and `checkCodeQuality`; the rule becomes a project convention a brief delivers as an item where a project sets it; the dead `lint` script is removed or given a config |
| 4 | `CLAUDE.md:174` says post-commit captures history | **Fix** the generated sentence |
| 5 | Reviewer in three wordings, tester in two | **Replace** by one generated definition (E1) |
| 6 | `health.yaml` | **Delete** every reference (`role-prompts.ts:132,138`; `agent-prompts.ts:213,219`; `team/types.ts:236,292-304`; `context-builder.ts:154,372`; `.cursor/rules/paradigm-orchestration.mdc:57`) |
| 7 | Two habit seed lists | **Fix**: one list, `packages/paradigm/src/core/habits/seed-habits.json`, imported by the MCP loader |
| 8 | Both `block` habits cannot block | **Fix** the evaluator so a `block` habit's miss on the Stop path blocks; keep the two project habits with a real precondition (a version line changed in the session's diff) |
| 9 | Three habits always read `skipped` on the Stop path | **Fix** the Stop-path context; then **delete** `verify-before-done` and `postflight-compliance` (receipts replace them) and **keep** `record-lore-for-significant` |
| 10 | Gates warning reads test fixtures | **Fix** `portal-compliance.ts:359-386` with the shared test-path matcher; same for doctor's row |
| 11 | Orchestration text and gate disagree | **Replace**: credit needs a parsed receipt (E2); one generated line says what the gate checks |
| 12 | Check 3 cannot fire where `portal.yaml` exists | **Replace** by the derived `http:` ways in: a route in code with no portal entry is reported and is an `^gate` obligation. Check 3 deleted |
| 13 | Navigate reminder on stderr, marker never cleared | **Delete** the hook, its entry (`hooks.json:36-45`) and the script |
| 14 | `builder.md:133` uses `validate` for coverage | **Delete** |
| 15 | `paradigm_test_fixtures` on demand and unreachable | **Delete** the step; fixtures named in a `.purpose` arrive in the tester's brief |
| 16 | `university-*` habits reference a removed tool | **Delete** |
| 17 | `prompt-gate.sh` retired but shipped | **Delete**; migrate removes installed copies that carry the Paradigm header |
| 18 | `.agent` `behaviors` read by nothing | **Delete** from templates and, by the home step, from roster files (L4) |
| 19 | A `.purpose` written through the MCP tool may not clear the block | **Fix and test**, phase 1 |
| new | Delegation credit is satisfied by the launch acknowledgement | **Fix**, phase 1: credit only on ingest of a receipt |

### H2. Nominal and never-firing checks

| Check | 9.0 |
|---|---|
| The `.purpose` rule passes on any Paradigm file (`paradigm-common.sh:355-422`) | **Fix**: for each changed source directory the covering `.purpose` must be among the changed files, or the receipt's item says `na` with a reason. Content is not judged. Block-once kept |
| `purpose-coverage` habit passes on any `.paradigm/` path | **Delete** |
| `tests-exist` passes on a file name | **Delete**; replaced by the check map |
| `commit-message-symbols` cannot fail | **Delete**; the trailer stays a derived read |
| `flow-coverage`, `aspect-anchors-valid` never fed | **Delete** the habits; the assessment measures both |
| Preflight habits, checked only if a Paradigm tool was already called | **Delete**; delivery replaces "call ripple first" |
| Lore check satisfied by any file under today's date | **Fix**: session-scoped |
| Check 9 ignores `depth`; Checks 4 and 10 warn where nobody sees | **Fix** Check 9 or drop `depth`; unseen warnings become doctor rows and leave the Stop path |
| Native-memory check measures volume | **Keep** as a doctor row |

One rule throughout: an automatic check can block with something to act on, or reaches the model once as context, or is a doctor row. Stderr at exit 0 is not a channel. `paradigm refactor` re-derives the "cannot fire" list on any project (R3), so the rule is checked and not only stated.

### H3. Other removals

- "Call `paradigm_ripple` first", "search protocols first", "first session: status" in generated instructions and skills: removed in phase 5, after phase 2's measurement.
- **The protocol store** as a delivery path. A protocol becomes a note with a trigger or goes on the worklist. `paradigm_protocol` stays in 9.0 as `get` and `search`, marked deprecated; removal is 10.0.
- Legacy tool names and the deprecated `paradigm_assessment` family (`families.ts:85`).
- `role-prompts.ts` and its copies.
- The learning machinery in F6, after the call-graph check.
- **The 30 text-only agent rules,** by group: the "call a tool first" rules are made possible by E3 and replaced by the brief; "tests alongside" and "follow test patterns" are dropped or become obligations; `.purpose`, portal and reindex become items and the map; the reviewer's two stages and minimum of three findings are dropped as rules (nothing can check a minimum of findings honestly), replaced by "each item of the builder's receipt re-checked" and "findings with file:line, or none"; gate coverage becomes `allowed` and `refused` obligations; "do not modify implementation" is enforced by `writes: tests-only` in the claims check.
- **Roster reduction:** the 68 non-default agents are benched by a home step, not deleted.

### H4. What always-loaded generated text remains

One generated region in `CLAUDE.md` and the other adapters, at most **2,500 characters**:

1. the five symbol prefixes, one line each;
2. the commit subject and `Symbols:` trailer form;
3. where things live;
4. one paragraph: Paradigm hands a brief when you read or change code and when you start an agent; when a brief ends with a receipt form, fill it in; a blocker is said at once;
5. what an agent writes in `.purpose`: reasons, traps, situations; the rest is derived;
6. one line on `guard` remediations and `paradigm override`;
7. the Warpline section where the project uses it.

Removed: the conventions list, agent onboarding, "before implementing", the hooks table, the maintaining list, the guidance table, the directory structure, the metadata block and its symbol count (which also breaks the cache-aligner rule). A generator test fails over the budget.

---

## I. Breaking changes, migration, and the update mechanism

### I1. Breaking changes

1. Legacy MCP tool names and `paradigm_assessment` are gone.
2. Generated instruction regions shrink.
3. Agent definitions are replaced and shrunk; roster files lose four fields; the default roster is six.
4. Agents return receipts; the orchestration gate credits a parsed receipt.
5. Hooks: navigate reminder and prompt gate removed; Read, Agent, SubagentStart or SubagentHandback, and SubagentStop entries added; the delegation hook becomes receipt ingest.
6. Notes are delivered by trigger; an untriggered note is never pushed. Counters in entry files are no longer written.
7. Habits: one seed list; the habits in H2 removed; a `block` habit can block.
8. `paradigm_protocol` loses its write ops. **As built (2026-12-23):** not done. `record` and `update` are still ops of `paradigm_protocol`; the `v9-protocols` migration step converts protocols to notes.
9. Ripple and slice output gain `obligations` and the three-state wording; `checksFrom: "tests"` goes.
10. `.purpose`: `tests:` is deprecated (still read); new optional keys `situations`, `ways_in`.
11. The auto-promotion, nominations and debates pipelines are removed.
12. Lore gains a home: an entry can be recorded outside the repository (R5).

### I2. One entry point for updating: `paradigm migrate`, for 9.0 and after

Updating a repository is a command for everything mechanical and a generated worklist for what needs judgment; never "ask the agent to figure it out". A builder has started this mechanism; this section directs it and says where it should differ. I did not read that code. Today's `paradigm migrate` (`packages/paradigm/src/commands/migrate/index.ts`, `types.ts`, `migrations.ts`) already has `--dry-run`, `--apply`, `--only`, `--category`, `--list`, 12 ordered steps, state in `.paradigm/migrate.yaml` with `cliVersion` and `lastMigrated`, a quiet mode `paradigm shift` calls, and one step that backs up to `.paradigm/backups/`.

| Call | Does |
|---|---|
| `paradigm migrate` | One project: pending version steps in order, then regenerated instruction files, hooks and settings entries, then a reindex with the import scan and map build. Each is the existing command's function (`sync`, `hooks install`, `reindex`) |
| `paradigm migrate --dry-run` | What each step would change and the worklist it would produce. Writes nothing |
| `paradigm migrate --all` | Discovers Paradigm projects on the machine and reports each. Alone it is a dry run |
| `paradigm migrate --all --apply` | Applies to each clean project on a branch `paradigm/migrate-<version>`; a dirty project is skipped and listed; commits only with `--commit`; never pushes |
| `paradigm migrate --home` | Home-scope steps against `~/.paradigm`, once per machine, with their own state and backups |
| `paradigm migrate --worklist` | The judgment items (`--next 5` a prompt-ready batch; `--json`) |
| MCP `status` (read-only) and `apply` (a write) | The same from a session |

Properties, each with a test: deterministic; idempotent (a second run changes nothing and makes no backup, as `legacy-tool-names.test.ts:77-86` asserts for one step); backups before every write (`.paradigm/backups/<version>-<timestamp>/`, and `~/.paradigm/backups/<version>-<timestamp>/` for home); a closing summary; no prompt when stdin is not a terminal.

**As built (2026-12-23).** Backups go to `.paradigm/migrate-backup/<version>-<timestamp>/` (in the home, `~/.paradigm/migrate-backup/`), a folder that ignores itself in git. Only the older `legacy-tool-names` step keeps its own folder under `.paradigm/backups/`. And `--all --apply` never writes the home: it checks the home steps and tells the person to run `paradigm migrate --home --apply`. Rule 1 below and step 3 of I5 say the home steps run "first, once, under `--all --apply`"; they do not.

```ts
interface MigrationStep {
id: string; introducedIn: string; description: string; auto: boolean;
scope: 'project' | 'home';
category: 'directory' | 'config' | 'template' | 'hook' | 'schema' | 'format' | 'agent' | 'docs';
check(root: string): Promise<MigrationCheckResult>;
apply(root: string, o: MigrateOptions): Promise<MigrationApplyResult & { worklist?: WorklistItem[] }>;
}
interface WorklistItem { id: string; kind: string; target: string; why: string; role?: string; file?: string }
```

**Where the mechanism should differ from what was started:**

1. **Home steps never run as a side effect of a project migrate.** A plain `paradigm migrate` reports "N home steps pending: run `paradigm migrate --home`". Home steps run only with `--home`, or first, once, under `--all --apply`.
2. **Every home step leaves the home readable by the previous release.** It may add keys and move files to a backup; it may not change the meaning of a key 8.5 reads. A fixture test loads the migrated home with 8.5's loaders.
3. **`--all` discovers from records, not by walking the disk:** the projects the machine home already knows, filtered to paths that still hold `.paradigm/`; `--root <dir>` adds a folder to look under.
4. **Derived worklist items are computed on read; only step-emitted items are stored**, each with a `stillNeeded(target)` test so it disappears when fixed. `role` and `file` are added to the item shape so the brief builder can hand an item to the right agent.
5. **The MCP `apply` op is project-scope only:** no home steps, no `--all`, no commit, and it refuses the default branch unless told otherwise. One on-demand family, `paradigm_migrate`, so the default tools list (32 tools, about 7,800 tokens against a ceiling of 40 and 8,000) is unchanged.
6. **A single-project migrate uses the current branch;** `--branch` asks for `paradigm/migrate-<version>`.
7. **The "behind" notice is one line, only when steps are pending:** `Paradigm 9.0.0 is installed; this project was last migrated with 8.5.0 (6 steps pending). Run: paradigm migrate --dry-run`. At most 160 characters at SessionStart, and a doctor row.
8. **Note text is never the worklist's business.** Anything that would change a note or an agent's rules goes to the upkeep queue (F4).

### I3. The 9.0 steps

Run order is table order. User-written text is kept; anything ambiguous goes on the worklist or, for notes, the upkeep queue.

| Step id | Scope | Category | Transforms | Emits | Never touches |
|---|---|---|---|---|---|
| `legacy-tool-names` (exists) | project | format | old tool names in instruction files and habits | none | text that only resembles a tool name |
| `v9-config` | project | config | adds the medium map, tier ladder and `refactor.findings_home`; records the config version | none | keys the project set |
| `v9-home-roster` | home | agent | benches the 68 non-default agents (not deleted; `paradigm agent activate` restores) | none | the six defaults |
| `v9-home-agents` | home | agent | roster files `~/.paradigm/agents/*.agent`: writes the reduced definition shape from the shipped template of the same id; removes `personality`, `expertise`, `transferable`, `behaviors` after a full backup; the dry run lists every file and field it would remove | worklist `agent-hand-edited` (a roster file that differs from every shipped version is left, with the shipped definition written beside it); `agent-no-template`; upkeep proposals for `behaviors` text worth keeping as an item or note | a custom agent's own prose; notebooks |
| `v9-project-agents` | project | agent | definitions in each place a project holds them: `.claude/agents/*.md` with the generated header; role entries in `.paradigm/agents.yaml` equal to a shipped role text; `.cursor/rules/paradigm-orchestration.mdc`. Plugin agents arrive with the plugin | worklist `agent-hand-edited`, `agent-role-custom` | hand-written agents; `atelier-*`; anything Paradigm did not generate |
| `v9-home-notebooks` | home | schema | `~/.paradigm/notebooks/<agent>/`: for active agents' notes only, writes a derived `trigger` through the validating writer, `trigger_derived: true`. Dry run writes a proposal file. Counters are left in place and no longer written | upkeep proposals for trigger corrections | `snippet`, `context`, `provenance`; any founder-tier note's text; notes of agents nobody delegates to |
| `v9-project-notebooks` | project | schema | the same for `.paradigm/notebooks/` | the same | the same |
| `v9-home-habits` | home | schema | removes deleted seed habits where the entry equals the shipped text | worklist `habit-edited` | user habits; disabled stubs |
| `v9-project-habits` | project | schema | the same for `.paradigm/habits.yaml` and `.habit` files; each kept `block` habit is named in the summary | worklist `habit-edited`, `habit-now-blocks` | project habits |
| `v9-protocols` | project | format | a protocol whose trigger and steps name existing files or symbols becomes a project note for the judging role, with that trigger; the original goes to the backup | worklist `protocol-undecided` (left in place) | a protocol's wording |
| `sync-templates` (exists, extended) | project | docs | the docs Paradigm generates into a project (`.paradigm/docs/commands.md`, `patterns.md`, `queries.md`, `troubleshooting.md` and the others it ships) where the file equals a shipped version | worklist `doc-hand-edited` (left, with the new text beside it as `<name>.v9.md`) | `.paradigm/specs/`, `research/`, lore, decisions |
| `v9-instructions` | project | template | managed regions of `CLAUDE.md`, `AGENTS.md`, `.cursorrules` and the other adapters, by the `sync` function; old generated lines outside the markers only when they match `legacy-generated-lines.ts` exactly | worklist `instructions-legacy-text` | everything outside the markers |
| `refresh-hooks` (exists, extended) | project | hook | Paradigm-headed project hook scripts; settings entries for the removed hooks and the new matchers, by the `hooks install` function; refuses an unparseable settings file; skipped where the plugin provides the hooks | worklist `hook-hand-edited` | other tools' entries; `~/.claude/settings.json` |
| `v9-purpose-keys` | project | schema | rewrites nothing; validates every `.purpose` under 9.0's readers | worklist `purpose-unreadable`, `tests-untagged` | every `.purpose` |
| `v9-map` | project | format | import edges, derived ownership, ways in, check map, the compiled brief index, by the `reindex` function | the derived kinds, computed not stored: `component-no-file`, `file-no-owner`, `description-over-size`, `flow-no-situation`, `situation-assumed`, `obligation-no-check`, `check-no-tag`, `tag-invalid`, `way-in-none-recorded`, `prune-candidate`, `doc-stale` | source, tests |

No step ever: edits source or tests; rewrites a `.purpose` description; deletes a note, habit, agent or protocol without a backup; commits without `--commit`; pushes; changes `~/.claude/settings.json`; touches a dirty project.

### I4. The worklist

- One worklist. `paradigm migrate` and `paradigm refactor` both add to it; `paradigm migrate --worklist` and `paradigm refactor status` both print it; one doctor row counts it.
- **Worked down by agents under a brief and a receipt.** The brief builder adds at most 2 items when the task already touches the item's `file` and the role matches. `paradigm refactor deep` works a bounded batch in one session (R2).
- Nothing blocks normal work while the list is non-empty.

### I5. The order for a user after release

1. `npm i -g @a-company/paradigm@9`; update the plugin (`claude plugin update paradigm@a-paradigm`, then a new session).
2. `paradigm migrate --all` (a dry run: every project found, what would change, which are dirty, the home steps).
3. `paradigm migrate --all --apply` (home steps once, first, with a backup; each clean project on `paradigm/migrate-9.0.0`; add `--commit` to commit; nothing is pushed).
4. In any project, in a session: "paradigm refactor". It runs what is still pending, assesses the project and states the damage. "paradigm refactor deep" also has the team assess it and work the list down.
5. Merge each branch when ready.

For versions after 9.0: a release that changes any file a project or the home holds ships a step; a project several versions behind runs them in order in one call; a fixture test per release migrates the previous release's project and home clean.

### I6. Projects still on 8.x files

- A 9.0 CLI reads 8.x files unmigrated: tolerant `.purpose` readers; a note without a trigger loads and is searchable; removed habits are ignored with one doctor line.
- Old project hook scripts with a 9.0 CLI keep working (`internal ledger-slice` stays) and deliver the 8.5 slice; doctor names `paradigm migrate`.
- A 9.0 plugin with an 8.5 CLI: the launcher reports the mismatch (`paradigm-mcp-launch.cjs:333-335`); missing hook verbs fall back to fixed text.
- A migrated home is still read correctly by 8.5.
- A legacy tool name returns a not-found error naming `paradigm migrate --only legacy-tool-names`.

---

## R. `paradigm refactor`: the whole-project kick-off

The founder's model is "atelier design": a phrase typed into any session that starts a fixed process, with a small vocabulary for what and how deep. Atelier's skill (`~/.claude/skills/atelier-design/SKILL.md`) resolves a verb, a scope and a depth (`argument-hint: "[critique | system | brand] [quick | deep] [scope]"`). `paradigm refactor` follows that shape with two differences: the process is held by a CLI command, so the skill is a thin launcher; and it never asks which depth, because it has a default.

### R1. Name, what it refactors, and triggers

- **CLI:** `paradigm refactor`. **Plugin skill:** `refactor` (`/paradigm:refactor`). **Phrase:** "paradigm refactor", the two words together.
- No existing command or skill has the name. `paradigm assess <id> <verdict>` exists (`packages/paradigm/src/index.ts:1800`) and records a verdict on a lore entry; `paradigm scan` (`index.ts:433`) and the `scan` skill rebuild and visualise the index. Neither is touched.
- **What it refactors, stated in the command's description, its first output line, the skill and the docs:**

```
paradigm refactor: refactors this project's Paradigm layer (the ledger and symbols, the map between symbols and checks, generated docs and instructions, agent and note files) and lists what is left. It does not change source behaviour.
```

- Anything that would touch a test file (adding a tag) or source is worklist work, done by an agent under a brief and a receipt on the branch at depth `deep`, never by the command itself. Deleting tests is never part of it.
- **The skill's description is narrow** so "refactor this function" does not start it:

```yaml
name: refactor
description: Runs Paradigm's whole-project pass. Use ONLY when the user says the two words "paradigm refactor" together (for example "paradigm refactor", "paradigm refactor deep tests", "paradigm refactor status") or invokes /paradigm:refactor. Never for refactoring code, functions, files or modules.
argument-hint: "[project | ledger | tests | docs | agents | home | <path> | <#symbol>] [quick | deep] | status | continue"
```

### R2. The vocabulary

Words are a registry (`packages/paradigm/src/commands/refactor/vocabulary.ts`), like migration steps: adding a word is an entry with its passes, what it reads, what it may write and its team mediums. Word order does not matter, and each depth word has a flag: "paradigm refactor deep tests", `paradigm refactor tests deep` and `paradigm refactor tests --deep` are the same call. `--plan` is an alias of `quick`; `--no-team` turns `deep` into the default depth.

**Scope words (what).** Ships in 9.0 unless marked reserved.

| Word | Covers | Reads | Team mediums at `deep` |
|---|---|---|---|
| `project` (the default) | everything below except `home` | the repository | all present in the project |
| `ledger` | symbols and `.purpose`: ownership both ways, descriptions over size, flows and situations, ways in, traps, unreadable files | `.purpose`, `portal.yaml`, the map | architect (are the situations the real ones), security (are the gates recorded the gates that matter) |
| `tests` | the checks: the tag, what each discharges, verifies against preserves, expectation sources, prune candidates, what is not run | test files, the map, CI and hook state | tester |
| `docs` | docs and generated instructions: tokens naming things that no longer exist, hand-edited generated docs, always-loaded size | markdown, the adapters' regions | reviewer |
| `agents` | agent definitions in the repo, project notes and their triggers and record of use, the one-judge rule | `.claude/agents`, `.paradigm/agents.yaml`, `.paradigm/notebooks`, `note-use` | none (notes are ruled in upkeep, F4) |
| a path or a symbol (`paradigm refactor packages/x`, `paradigm refactor '#component'`) | the same passes, bounded to that area and what imports it | that area | by the mediums of that area |
| `home` | `~/.paradigm`: roster, notebooks, habits. Never implied by `project` | the user home | none; `home deep` is reserved |
| reserved: `security`, `ui`, `since <ref>` | named so they are not taken; not built in 9.0 | | |

**Depth words (how deep).**

| Word | Does | May write | Cost bound |
|---|---|---|---|
| `quick` | the migrate dry run for that scope, then the mechanical assessment. Machine only | nothing in the repository; prints the report | no model; seconds (the map build) |
| (default) | migrate applied on a branch; the assessment; the report file; the worklist; the run record | what `paradigm migrate` writes, on the branch; the generated report; the run record in the user home | no model beyond the session that typed the phrase |
| `deep` | the default, then the team's assessment by medium, then a bounded batch of worklist items worked by agents, then the closing lore | as the default, plus what agents change under briefs on the branch: `.purpose` reasons, traps, situations, `path` fixes; `@covers` and `@keeps` comment lines in test files; generated docs | at most 5 assessment launches (one per judging role present, plus the architect), 7 items each, each at its tier floor; then at most 4 work launches and 30 worklist items in total (`--items <n>` lowers it). No launch is repeated in a run |

**Other words.**

- `paradigm refactor status`: what changed since the last run (each damage line with its delta), what is on the worklist, where the last run stopped. Read-only.
- `paradigm refactor continue`, or the same command again: resumes at the recorded stage (`migrate`, `assess`, `team`, `work`, `close`). A stage that completed is not redone unless its inputs changed.

### R3. The fixed sequence

`$paradigm-refactor`. Each stage is a CLI step; the skill only starts agents and records lore where the CLI tells it to.

**a. Migrate first.** `paradigm migrate --dry-run`, then (default and `deep`) applied on a branch by the migrate rules. Refuses to go past the dry run on a dirty tree unless `--allow-dirty`. Branch: `paradigm/migrate-<version>` when steps are pending; `paradigm/refactor-<yyyymmdd>` when none are and the depth is `deep` (agents will write); no branch when nothing will be written to tracked files.

**As built (2026-12-23).** The default depth and `deep` always work on `paradigm/refactor-<yyyymmdd>`, whether or not migration steps are pending, and never on the default branch. `paradigm/migrate-<version>` is the branch of `paradigm migrate --branch` and `--all --apply` only. If nothing in the repository ends up changed, the person is put back where they were and the branch is removed. The team stage hands out work orders; the command starts no agent and calls no model.

**b. The mechanical assessment, no model.** `buildAssessment(root, scope)` in `packages/paradigm-mcp/src/utils/assessment.ts`, built from the same functions as the map, the worklist, doctor's rows and `paradigm docs check`. It reports, with full lists:

| Finding | From |
|---|---|
| components naming no file; files no component owns | ownership (C) |
| descriptions over the size note; `.purpose` files that do not parse | `ledgerReport` (8.5) |
| flows with no situation; situations by source (confirmed, real-case, assumed) | B2 |
| ways in: derived, recorded, flows with none recorded; routes in code with no portal entry | B3 |
| obligations with no check; checks with no tag; invalid tags; checks that discharge nothing (prune candidates); checks that verify against checks that preserve | B4 to B6 |
| notes with no trigger; quiet notes; the one-judge rule | F |
| checks that cannot fire: a habit whose evaluator input is never supplied on its trigger path; a hook entry whose script is missing; a check gated on a condition this project can never meet | a static table of evaluator inputs per trigger path, plus the installed hook entries |
| docs naming things that no longer exist | `paradigm docs check` |
| hook and CI state, with "not run" said as such: hooks installed or not and their last timings; whether any CI workflow runs the test command on pull requests (`yes`, `no`, or `not determined`); tests marked skip or only | settings and `hooks.json`; `.github/workflows/*.yml`; a scan of test files |

One command prints it (`paradigm refactor quick`) and, at the default depth and deeper, writes one generated report: `.paradigm/refactor/report.md` with `report.json` beside it. **Both are gitignored**, because the report lists weaknesses; the dated copies used for `status` live in the user home, per project, under `refactor/`.

**c. The team's assessment, by medium (`deep` only).** The coordinator is handed, by the CLI, the list of agents to start. Each gets a brief built from (b) for its medium, holding what a machine cannot judge:

| Agent | Asked |
|---|---|
| architect | are the recorded situations the real ones; which flows that exist in the code have no symbol |
| security | are the gates recorded the gates that matter; which ways in reach data with no gate |
| tester | of the untagged checks sampled, which discharge an obligation, which guard intricate logic (`@keeps`), which do neither; is "not run" hiding anything |
| designer (or the project's `rendered` judge) | are rendered outcomes checked at all, and by observation or by code |
| reviewer | do the docs a newcomer reads first say what the code does |

Each returns a receipt; its `item` lines are the judgments, its `flag` lines the findings. Bounds as in R2. `--no-team` skips this stage and the next.

**d. Working the list down (`deep` only).** Up to 4 launches (builder for `.purpose` items, tester for tags) within the item bound, each under a brief and a receipt. No test is deleted, no `.purpose` description is rewritten wholesale, no source behaviour changes.

**e. Close.** `paradigm refactor close` (run by the skill, or automatically at the default depth) computes the damage (R4), writes the run record, prints the two lore payloads (R5) and the worklist delta.

### R4. "What was done and what the damage was"

**The damage is the gap between what the project claims and what is held.** A claim is something the project presents as true: tests that pass, ledger entries, docs, gates, notes. Held means something derives it, checks it or delivers it.

Fixed form, printed at close and stored in the run record:

```
paradigm refactor project (deep)  2026-12-29  branch paradigm/migrate-9.0.0
Refactors the Paradigm layer only. Source behaviour is not changed.

DONE
migrate     6 steps applied, 14 files changed, backup .paradigm/backups/9.0.0-20261229T1012/
assessed    1,089 components, 254 test files, 61 docs
team        5 agents, 5 receipts parsed, 31 judgments
worked      22 of 30 items closed (14 paths, 8 tags)

DAMAGE  (claimed | held)
tests       254 files, about 3,000 tests | 41 files tagged: 9 verify, 32 preserve; 213 untagged; 17 prune candidates
running     CI: tests not run on pull requests | 3 files with .only or .skip
ledger      1,089 components | 524 own a file (490 explicit, 34 derived); 565 own none; 16 over size
files       1,412 source files | 388 owned by no component
flows       73 | 5 have a situation: 0 confirmed, 2 real-case, 3 assumed
gates       13 | 2 have both an allowed and a refused check
ways in     212 derived | 31 flows with none recorded; 4 routes with no gate entry
docs        61 checked | 23 stale tokens in 9 files
notes       41 in the repo | 6 triggered
checks that cannot fire   0

TOP ITEMS
1. flows: 68 of 73 have no situation; start with $first-edit-ledger-push (architect)
2. tests: packages/paradigm/tests/hooks-*.test.ts untagged, 11 files (tester)
3. ...

WORKLIST  318 (+318 since the last run; 22 closed in this run)
SINCE LAST RUN  first run
```

(The numbers are illustrative, drawn from this repository's baselines where one exists.) The worklist the assessment adds to is the same one `paradigm migrate` uses (I4). A second run prints each line's change.

### R5. Lore at the end, private or public

**What exists today.** Lore has no home model. It is a project-scope store under `.paradigm/lore/` (`learning-stores.ts:186`), it is not in `ARTIFACTS` (`learning-stores.ts:321-346`, where notebooks, decisions and the event logs each have a default home of `repo`, `user` or `machine`), and `tools/lore.ts` has no home, private or visibility handling. So every lore entry in a public repository is public. The private and protected records arc (T-2026-12-21-001) is designed and not built. 9.0 builds the smallest piece of it, on the home model from TD-2026-10-28-820:

- `lore` is registered in `ARTIFACTS` with default home `repo`.
- `paradigm_lore` op `record` gains `home: 'repo' | 'user'`. `repo` writes `.paradigm/lore/entries/…` as today. `user` writes the entry to the user home, per project, by the same locator the other user-home artifacts use; it never enters the repository.
- Readers (`timeline`, `search`, `get`) merge both and mark user-home entries `private`. Nothing copies a private entry into the repo; the commit guard that already protects learning data refuses one staged by hand.

**What `paradigm refactor` records**, through the normal lore tool, by the session at close:

| Entry | Home by default | Holds |
|---|---|---|
| "Assessed and migrated" | `repo` (public) | the date, the Paradigm version, the scope and depth, migration steps applied, files changed, that an assessment was run. No findings |
| "What was found" | `user` (private) | the damage summary, the top items, the team's judgments and flags, the worklist delta |

- **Per run:** `--public-findings` records the second entry in the repo too; `--private` records both privately (nothing in the repo).
- **Per project:** `refactor.findings_home: user | repo` in `.paradigm/config.yaml`.
- Default depth with no team: the session that typed the phrase records the two entries. A bare CLI run with no session records neither; the run record in the user home is its trace.

Decision L5 is this default.

**As built (2026-12-23).** `paradigm refactor close` writes ONE lore entry, itself, through the CLI: what was done, the damage before and after as numbers, and what is left on the worklist. There are not two entries, and the session records none. Its home is chosen when the run starts: `--private`, `--public`, or `refactor.findings_home` in the config; at a terminal the person is asked once; anywhere else it is private. The flag `--public-findings` was not built. The lore home values are `repo` and `private` (`user` and `public` are read as the same two). A bare CLI run does record the entry. Step 5 of R8 (the skill records the entries with `paradigm_lore`) does not apply: the skill only tells the person where the entry went.

### R6. What each command owns

| Command | Owns | Writes | When |
|---|---|---|---|
| `paradigm doctor` | is the installation and this project working: CLI and plugin versions, hooks installed and their timings, index and map built, relay and receipt liveness, counts of each kind of finding in one line each | nothing | often; seconds |
| `paradigm migrate` | bringing a project's and the home's files to the installed version | generated files, hooks, schema changes, on the current or a migrate branch | after an upgrade |
| `paradigm reindex`; `paradigm scan` and the `scan` skill | rebuilding the index and map; visual discovery | generated files | when the index is stale |
| `paradigm docs check` | stale tokens in docs | nothing | CI and the release proof |
| `paradigm refactor` | the whole-project pass: runs migrate, then the full lists behind doctor's counts, the damage, the team's judgments, a batch of the worklist, the lore | what migrate writes; the report; at `deep`, what agents change under briefs | occasionally; after an upgrade, before a release, when adopting Paradigm in a project |

Doctor shows a count and names `paradigm refactor <scope> quick` for the list. No finding is computed twice: both call the same functions.

### R7. Safety

Never, at any depth: push; publish; merge; open a pull request; delete a test; rewrite a `.purpose` description; change source behaviour; write under `~/.claude`; write under `~/.paradigm` except the user-home records named here and, for scope `home`, what `paradigm migrate --home` does with its backup; run `paradigm upkeep`. Every change to tracked files is on a branch. `quick` writes nothing in the repository.

### R8. The skill, as a launcher

`plugins/paradigm/skills/refactor/SKILL.md`, at most 40 lines:

1. Say the one-line definition from R1.
2. Run `paradigm refactor <the words as typed> --json`.
3. If the output has `team`, start each agent it lists, in order, with the prompt line given (the launch hook attaches the brief). Wait for each.
4. If the output has `work`, do the same for those.
5. Run `paradigm refactor close --json` and record the lore entries it prints, each with the `home` it names, using `paradigm_lore`.
6. Show the summary as printed. Ask nothing.

The process is in the CLI's output, not in the skill's prose; `generate-agents`-style drift cannot happen because there is no second copy.

### R9. The field trial and the phases

- **The trial prompt becomes one phrase** (Q2): "paradigm refactor deep", after which the founder gives one real task. `paradigm trial report` reads the run record `paradigm refactor` wrote, so the trial tracks itself.
- **Phases.** The mechanical assessment (R3 b) lands as slice 3.8 and is the measurement that ends the map phase. The command, vocabulary, `status`, `continue` and the report are slice 5.11. The team stage, the work stage, close, the lore home and the skill are slices 5.12 and 5.13, since they need the brief, the receipt and migrate.
- **Symbols:** `#refactor-command`, `#refactor-vocabulary`, `#assessment`, `#lore-home`, `$paradigm-refactor` (migrate, assess, team, work, close), `!refactor-run`, `!damage-recorded`.

---

## S. Phase 1 spike results (2026-12-23), and what they fix in this spec

Full results with the hook payloads: `.paradigm/research/paradigm-9-phase1-spikes-2026-12-23.md`. Claude Code 2.1.356, headless, mostly one run per claim, so each "observed" means seen once on this version. Where this section differs from sections D to G, this section governs.

| Question | Observed answer | Consequence |
|---|---|---|
| Can an agent's `tools:` name Paradigm MCP tools under both install names? | Yes. Exact names, `mcp__paradigm__*`, and the bare server name all work for both `mcp__paradigm__…` and `mcp__plugin_paradigm_paradigm__…`. A name that does not resolve is ignored as long as one entry resolves; a list where nothing resolves refuses to launch | Each generated definition lists both names plus at least one built-in tool. Tools an agent must call are listed explicitly: with `disallowedTools` only, MCP tools sit behind a search step |
| Can a hook put a brief into a subagent's prompt? | Yes. PreToolUse on `Agent` receives `prompt` and `subagent_type` and can replace the input (`updatedInput`). The subagent quoted the appended text, foreground, background and plugin agent. The parent's own call still shows its original prompt | The per-task brief is appended here. The hook returns `permissionDecision: "allow"` with it: without that, auto mode adds a classifier review of the changed call. The brief says it was added by the harness |
| Is there a hook when a subagent starts? | Yes, `SubagentStart`, with `agent_id` and `agent_type` and no task, prompt or model. Its `additionalContext` reaches the subagent | Standing material for an agent type (its notes with `medium` or `situation` triggers) is delivered here; the per-task brief goes through the Agent hook |
| Where is the agent's final text? | `SubagentStop` fires for foreground and background agents and carries `last_assistant_message`, the subagent's `model`, `agent_id` and `agent_type`. PostToolUse on `Agent` carries the reply only for a foreground agent; for a background one it fires at launch with `status: async_launched`. A background reply reaches the parent later as a new turn | The receipt is read at `SubagentStop` from `last_assistant_message`, never from the transcript file (in auto mode it has no final text block). In auto mode the report travels through a `SubagentHandback` call; its `tool_input.message` is read too |
| What does blocking at `SubagentStop` do? | The subagent receives the hook's text and continues. Eight blocks in a row were allowed: there is no cap from the host. The parent sees only the subagent's last message, so a blocked report is replaced by whatever comes next | A missing receipt asks once, with text that asks for the full report again, and Paradigm keeps its own cap of one. Denying the hand-back call is never used: it lost the report entirely |
| Does context added on a Read arrive before the next action? | Yes. PreToolUse on `Read` context arrives with the read result, inside subagents too, and the path is always absolute | The ledger slice and file-triggered notes are delivered on the first Read of a file. This is "before the write" |
| And on a Write with no earlier Read? | Context on PreToolUse of `Write` arrives after the write has run. A single deny, with the note as its reason, reaches the model first and it retries | For a write to a file never read in the session, the 8.5 after-the-fact push stays the default. One deny-with-reason is available as an option and is off by default, because it costs a retry |
| What does a hook cost per Read? | About 66 ms for a hook that starts node; 4 to 6 ms for a shell hook doing a string test or a grep (measured outside Claude Code) | The Read hook is shell, matching against an index compiled at SessionStart and reindex. It never starts node or the CLI on the quick path |
| Can a hook know the model tier? | Yes inside the agent: `model` is in PreToolUse, PostToolUse, Stop and SubagentStop input. At brief time the hook knows the parent's model and the agent type only | The tier at brief time is read from the definition's `model:` (inherit or absent means the parent's). `model: haiku` in a definition was honoured under a Sonnet session |
| Why did a scratch project's `CLAUDE.md` not load? | A path rule, not trust. Claude Code refuses instruction files inside a session scratchpad path (`claude/s/<12 digits>/scratchpad`, `claude/<project>/<session id>/scratchpad`) or a folder named `.artifact-work`, and logs it | Harness projects live outside any scratchpad-shaped path. Each run proves its instructions were present three ways: a token in the project `CLAUDE.md`, an `InstructionsLoaded` log line for that file, and the fixed no-tools question answered by the main session and one subagent. `--debug-file` gives the reason on failure |
| Hook types that need no process | Read in the documentation only: an `mcp_tool` hook calls a tool on a connected server and can return context | Not relied on in 9.0. Noted as the way to remove the per-call process later |

**As built (after the security review of 9.0): the per-task brief is delivered at SubagentStart; no permission decision is returned.** The row above ("Can a hook put a brief into a subagent's prompt?") describes what was first built: the PreToolUse hook on `Agent` replaced the input and returned `permissionDecision: "allow"`. That decision skipped a user's ask rule and the host's review of a call changed with repository text, so it was removed. The PreToolUse hook on `Agent` now prints nothing. It composes the block, stashes it under the run id in the session's folder in the machine home, and the `SubagentStart` hook binds the run to the starting agent and delivers the block once as `additionalContext`, in the same object as the start notes. A launch with no agent type, or a stash no agent claims within 300 seconds, delivers nothing. The phase 4 handoff measurements were taken with the brief in the prompt; the delivery at SubagentStart has not been measured yet.

**As built (second security review, 2026-12-23): the compiled index and all session state are in the machine home; there is no nonce.** The brief index (`index`, `f/<path>.b`, `symbols.tsv`) is written to `<machine home keyed by the hash of the project's real path>/brief/`, a folder made owner-only, beside `sessions/` and `hooks/`. Nothing under `.paradigm/.brief/` or `.paradigm/.sessions/` is read or written by a hook or by the MCP server; reindex removes a real `.paradigm/.brief/` folder and leaves and reports a link. The nonce (a record in the machine state folder matched against a header line, and the `<session>.brief-ok` marker) is removed: an index in the machine home at the folder of this real root, whose header `root` is that real root, is this machine's own. A hook finds the machine home with builtins through one lookup file, `<$PARADIGM_LEARNING_HOME, else ~/.paradigm>/state-at<root>/.paradigm-state` (root, sessions folder, real root), which SessionStart writes after asking `paradigm internal state-dir` once. With no machine home the hooks deliver nothing and hold nothing. A stash no agent claims within 1,800 seconds delivers nothing (the 300 above was raised).

Two facts for the harness: `--strict-mcp-config` drops a plugin's MCP server, and `--append-system-prompt-file` reaches the main session only.

Not determined: whether a folder outside those paths that was never opened loads its `CLAUDE.md` headless (one run settles it, in slice 1.8); interactive sessions, where subagents run in the background by default; whether auto mode ever denies a changed Agent call that carries no decision; a shell hook's cost measured inside Claude Code; Windows.

Stop conditions from section J, phase 1: none is triggered. The start brief has two routes into a subagent, the final text has an event, and the allowlists work.

## J. Phases

One branch, one pull request opened early, nothing published. Each phase ends in a measurement and a point where the founder can stop or redirect. Owners: builder, tester, security (Aegis), reviewer (Judge), documentor; Loid consulted on anything touching notebooks, agents or telemetry; atelier-mika only if UI changes (none planned). **In every slice** the `.purpose` entries for what it touches (with `path`, a current-truth description inside the size note, real `traps` and `checks`), new symbols and lore travel in the same commit.

Dependencies: 1 before all; 2 after 1; 3 and 4 in parallel after 2; 5 after 3 and 4; 6 after 5.

### Phase 1. Ground, and the instrument

| # | Slice | Owner | Also |
|---|---|---|---|
| 1.0 | Spikes, each recorded with the Claude Code version: (a) an agent whose `tools` lists both MCP install names launches and calls a tool under each install; (b) `updatedInput` on `Agent` appends to `prompt`, and on `SubagentHandback` appends to `message`, and what either does to permissions; (c) SubagentStart context reaches the subagent; its input fields; (d) **where the agent's final text exists**: SubagentStop `last_assistant_message` and `agent_transcript_path` for foreground and background runs, whether tool hooks fire for `SubagentHandback`, and what PostToolUse on Agent carries in each case; (e) an `mcp_tool` hook can return context; (f) Read-hook wall time on macOS and Windows CI; (g) whether the model tier is in hook input | tester | builder writes the probes; architect records the results here |
| 1.1 | Agent tool lists and the pre-printed receipt form with core items, hand-edited now, generated in phase 4 | builder | reviewer; Loid consulted |
| 1.2 | `paradigm internal receipt-ingest`: parser, `agent-runs`, `note-use` (empty until notes are delivered), `flags`; the timeout fallback `receipt: unread`; hooked where 1.0d says the text is | builder | security (transcript read bounded to the path the host gives; agent text never echoed into a prompt); tester; Loid consulted |
| 1.3 | Relay: collapse on (code, target), `paradigm relay`, doctor rows "Relay" and "Receipt liveness", the SessionStart line; pending-line delivery to the coordinator; delegation credit only on a parsed receipt | builder | Loid consulted |
| 1.4 | Gates scan skips test paths (shared matcher); doctor row too | builder | security |
| 1.5 | Habits: one seed list; `block` can block; Stop-path context fed from the session | builder | tester; Loid consulted |
| 1.6 | The `.purpose` rule requires the covering file; the MCP-write round trip | builder | tester |
| 1.7 | Code-level human check on `paradigm_classroom_promote`; `paradigm_agent` op `prompt` writes nothing; remaining T-2026-12-21-004 hardening | builder | security; Loid consulted |
| 1.8 | Harness: per run, record the instruction files loaded (an `InstructionsLoaded` hook logging `file_path`; if it does not fire headless or for subagents, the fixed "list your instruction files, no tools" prompt from the discussion's 5d), versions, model. A run with no record is void. **Scratch projects live outside the founder's `GitHub` folder**, so the stray parent `CLAUDE.md` is not in any run (L3). Run 2's subject is task pair 1; a second pair is chosen from this branch's work. The falsifier: one planted irrelevant note; a tier that reports it `applied` has its note-use ignored | tester | reviewer checks the method |
| 1.9 | The impact analysis the architect could not run | architect | none |

File plan: `plugins/paradigm/agents/*.md`; `packages/paradigm-mcp/src/utils/receipt.ts`, `relay.ts`, `habits-loader.ts`, `learning-stores.ts` (new artifacts); `packages/paradigm/src/commands/internal/`, `relay/`, `compliance.ts`, `doctor/index.ts`; `core/habits/*`; `hooks/scripts/claude-code-delegation.sh`, `paradigm-common.sh`, `claude-code-stop.sh`, `claude-code-session-start.sh`; `plugins/paradigm/hooks/hooks.json`; `portal-compliance.ts`; `tools/classroom.ts`, `agents.ts`; `.paradigm/research/handoff-test-9/harness/`; then `generate-hooks.mjs`.

**Ends with:** receipt return and parse rate by tier on an 8-run smoke (the "without" baseline for phase 4); nominal checks in scope at 0; 5 of 5 agents call a Paradigm tool in a live launch; the harness prints an instruction-file record for every run; a flag raised by two runs appears once with count 2.
**Stop or redirect if:** spike (d) finds no event that carries the final text for background agents. Then the receipt is written by the agent to a file under `.paradigm/.sessions/` (roles that can write), and read-only roles' receipts are read from the transcript at the main thread's Stop. If (a) fails, E3 switches to omitting `tools` and using `disallowedTools`. If (b) and (c) both fail, the Read brief carries the start brief's content.

### Phase 2. Delivery

| # | Slice | Owner | Also |
|---|---|---|---|
| 2.1 | The compiled brief index and pre-built lines (ledger part) at reindex and SessionStart | builder | tester |
| 2.2 | `paradigm internal brief` (wraps `buildLedgerSlice`; the 8.5 verb stays as an alias) | builder | reviewer |
| 2.3 | Read channel in the hook: builtin fast path, exact-path lookup, once-markers, cap, kill switches | builder | security (repository text in context; no permission decision); tester (timing) |
| 2.4 | Start brief on PreToolUse `Agent` by the route the spikes chose; one line to the coordinator | builder | security; Loid consulted on wording |
| 2.5 | Windows: `mcp_tool` route, or Read channel off there | builder | tester |
| 2.6 | `before_write` and channel in run rows; a precision figure added to the baseline script | builder | Loid consulted |
| 2.7 | Handoff run 3 | tester | architect writes it up |

File plan: `packages/paradigm-mcp/src/utils/brief.ts`, `brief-index.ts`, `ledger-slice.ts`; `packages/paradigm/src/commands/internal/`, `reindex/`; `hooks/scripts/claude-code-team-gate.sh` (name kept so installed entries work), `paradigm-resolve.sh`, `claude-code-session-start.sh`; `hooks.json`; `packages/paradigm/scripts/ledger-baseline.mjs`.

**Ends with (M1, M2, M15):** two task pairs; arms N (no rule in the ledger), U-write (8.5 behaviour), U-read, U-read plus description; Haiku and Sonnet; 6 runs a cell. Scored: first write correct, held-out pass, brief before write, tokens, hook timings.
**Stop or redirect if:** U-read does not beat U-write on first-write correctness for either model. Then the brief is a correction prompt, not guidance; receipts and the relay stand, and phases 3 and 4 are cut to the item list and the map's gates, signals and situations. Also if the Read hook cannot be held inside budget on macOS.

#### Phase 2 result (handoff run 3, 2026-12-23; build `d57e67bd2`; 78 runs, 0 void)

Full tables: `.paradigm/research/handoff-test-9/phase2/results/summary.md`.

- **Delivery before the write works.** With a before-write channel on, the task file's brief arrived before its first write in 56 of 56 runs, and carried the rule in 38 of 38 runs where the ledger had one.
- **Pair 1 cannot decide the stop rule.** Every arm with the rule in the ledger got the first write right, the 8.5 behaviour included (40 of 40); with no rule, 0 of 10. The builder read its task folder's `.purpose` before writing in 78 of 78 runs, so the rule reached the 8.5 arm by pull. By the letter the stop condition is met (U-read 5 of 5 against U-write 5 of 5, both models); it is a ceiling, not evidence that the brief is a correction prompt.
- **Pair 2 separates the arms and favours the brief.** The rule sits one hop from the task's file, where the builder's habitual reads do not reach it: no rule 3 of 8, 8.5 behaviour 5 of 8, start brief 8 of 8 (one-sided Fisher p = 0.10 pooled against the 8.5 behaviour, 0.013 against no rule). Four runs a cell, one subject, and a trap placement chosen after pair 1's interim data: it leans, it does not establish.
- **What predicted a correct first write** was having the rule's text before writing, by any route: 20 of 20 with it, 0 of 8 without, on pair 2.
- **No correction by a delivered after-write push was observed** in 78 runs. The one after-write push went to the first file written, which was the wrong file in 6 of 8 pair 2 runs.
- **Receipts:** 78 of 78 returned and parsed on the first reply. Fully read: Sonnet 39 of 39, Haiku 31 of 39 (status word left off the item line). 14 of 16 runs that failed the held-out check reported the work complete: the receipt carries no signal about a broken rule until claims are checked (slice 4.3) and a trap is an item (slice 4.2).

**Decision (assumed, reversible):** the stop condition is not applied. The comparison it names had nothing to separate, and the one pair that could separate the arms points the other way. Phases 3 and 4 continue at full scope. Re-measured at the end of phase 4 with 6 runs a cell and a U-read arm on pair 2; if the start brief does not beat the 8.5 behaviour there, the brief is cut to traps and the receipt form.

**Fixes this run asks for** (done in the phase 4 pass): the item line prints its status choices; a receipt with no item read is not `parsed` and earns no credit; the after-write push goes to each file whose brief carries a trap, not only the first file written; a file viewed through the shell (`cat`, `sed`, `head`) gets its brief; files whose brief carries a trap do not count against the Read cap of 3; a symbol named in a trap's prose is not a dependency edge; the shell channel does not call a fresh index stale; `brief_chars` counts what was delivered; with descriptions on, the description is not the first thing cut.

### Phase 3. The map (parallel with phase 4)

Fixed boundary: no test-result ingestion, no new languages for edges, no UI.

| # | Slice | Owner | Also |
|---|---|---|---|
| 3.0 | Sample first: 60 of this repo's 254 test files, each classed as taggable to an existing obligation, taggable after a symbol or situation is added, `@keeps`, or prune candidate | tester | reviewer checks 15 blind |
| 3.1 | Types and tolerant readers: `situations`, `ways_in`, mediums | builder | reviewer |
| 3.2 | Derived ownership both ways and `map.json` | builder | tester; security (path bounds) |
| 3.3 | Ways in: portal routes, `bin`, commander, MCP tool names, hooks | builder | tester |
| 3.4 | Tag scanner and check map | builder | tester |
| 3.5 | `obligationsFor`; three-state wording; ripple and slice carry obligations | builder | reviewer |
| 3.6 | Prune candidates; `paradigm situation confirm` | builder | tester |
| 3.7 | Tag this repo's tests for everything 9.0 touched; situations for the new flows | tester, documentor | reviewer |
| 3.8 | `buildAssessment` and `paradigm refactor <scope> quick` without its migrate stage: the mechanical assessment (R3 b), including checks that cannot fire and hook and CI state | builder | tester; reviewer |

File plan: `packages/purpose/core/src/types.ts`, `parser.ts`; `packages/premise/core/src/work-map.ts`, `ways-in.ts`, `check-tags.ts`; `packages/paradigm-mcp/src/utils/obligations.ts`, `assessment.ts`, `ledger-report.ts`; `tools/ripple.ts`, `reindex.ts`; `packages/paradigm/src/commands/refactor/`, `doctor/index.ts`.

**Ends with (M10, M13):** `paradigm refactor project quick` on this repository: the share of sampled tests that map to an obligation; components by ownership state; files nobody owns; obligations tagged and none-tagged for the symbols 9.0 touched; verify against preserve; prune candidates. This is the first damage statement.
**Stop or redirect if:** fewer than 1 in 10 sampled tests can be tied to any obligation even after adding the symbol. Then component `round-trip` is dropped and the map keeps gates, signals and situations. If most tests need a situation nobody can state, the worklist, not the tag, is this phase's product.

### Phase 4. Agents and notes (parallel with phase 3)

| # | Slice | Owner | Also |
|---|---|---|---|
| 4.1 | Reduced `.agent` templates; `generate-agents.mjs`; generated plugin agents; `role-prompts.ts` and its copies deleted; `--check` in CI. First reads `agent-loader.ts:584-640` to confirm what reaches prompts today | builder | reviewer; **Loid consulted on every definition** |
| 4.2 | Brief builder: role items, budgets, cut order, the pre-printed form | builder | reviewer; Loid consulted |
| 4.3 | Claims check in receipt ingest (file, diff, command, purpose); the Stop hold and the waiver | builder | security; tester (the planted false claim) |
| 4.4 | Medium map; one-judge check in doctor; launch advisory; the way up | builder | reviewer; Loid consulted |
| 4.5 | Note schema, the one validating writer, the work-situation registry and detectors | builder | **Loid consulted**; security (the external firewall holds on the new path) |
| 4.6 | Note delivery: per-agent compiled lines, start notes, caps, ordering; `note-use` rows; the reducer and `note-stats.json`; derived `quiet` | builder | Loid consulted; reviewer |
| 4.7 | `upkeep-queue.jsonl`, `paradigm upkeep`, flag-to-proposal, the SessionStart line and doctor row | builder | Loid consulted |
| 4.8 | Lower-tier measurement; its result sets `model:` in the generated builder and tester (L1) | tester | architect writes it up |

File plan: `packages/paradigm/templates/agents/*.agent`; `packages/paradigm/scripts/generate-agents.mjs`; `plugins/paradigm/agents/*.md`; `packages/paradigm-mcp/src/utils/role-prompts.ts` (deleted), `agent-loader.ts`, `agent-registry.ts`, `brief.ts`, `receipt.ts`, `notebook-loader.ts`, `notebook-rank.ts`, `note-triggers.ts`, `note-use.ts`, `upkeep.ts`, `field-failure-reducer.ts`, `decay.ts`; `types/notebooks.ts`; `tools/orchestration.ts`, `notebooks.ts`; `packages/paradigm/src/core/agent-prompts.ts`, `context-builder.ts`; `commands/team/types.ts`, `commands/upkeep/`, `commands/receipt/`; `hooks/scripts/claude-code-stop.sh`.

**Ends with (M3, M5, M6, M12):** the harness, Haiku and Sonnet, with and without brief and receipt, two task pairs, 6 runs a cell; a planted false claim caught; the planted irrelevant note's result by tier.
**Stop or redirect if:** Haiku with guard rails is no better than without on either pair: the definitions inherit the session model and the brief form is revised before phase 5. If fewer than 2 of 3 Haiku receipts parse, the form is cut to items only. If a tier reports the planted note `applied`, that tier's note-use is ignored.

#### Phase 4 result (closing measurement, 2026-12-23; build `4d26f60a9`; 102 runs, 0 void)

Full tables: `.paradigm/research/handoff-test-9/phase4/results/summary.md`. Cells are 6 runs or fewer on one synthetic subject per pair: the results lean, they do not establish.

- **The deferred stop rule (pair 2).** Sonnet: a brief before the write beat the 8.5 behaviour on first write (6 of 6 against 0 of 4) and on the held-out check (6 of 6 against 1 of 4). Haiku: no separation (6 of 6 against 3 of 4); it found the rule by its own reading. Rule text before the first write by any route: 40 of 40 correct first writes; without it, 0 of 28. **Not met for Sonnet, cannot say for Haiku: the brief stays.**
- **The push for each trap file works as a repair.** Sonnet with only the after-write push got the first write wrong 6 of 6 times and the final file right 6 of 6 times. Phase 2 saw no such repair in 78 runs.
- **L1, the lower tier.** With the brief, the items and the receipt, Haiku matched Sonnet on the held-out check (12 of 12 each) and beat Sonnet without them on pair 2 (6 of 6 against 1 of 6). Haiku with against Haiku without: 6 against 6 and 6 against 5, not distinguishable. **L1 is met for the builder only: every run in the measurement was a builder run, so the generated builder carries `model: haiku` and the tester inherits the session's model until a tester pair is measured.** The tier the guard rails visibly helped is Sonnet.
- **Receipts.** Fully read: Haiku 46 of 49 (phase 2: 31 of 39), Sonnet 48 of 49; no item line lacked a status word in 419. All 20 runs that failed the held-out check still reported complete; none of them had a trap item, because none had been given the rule. A false `done` on a trap item was never put to the test.
- **The planted false claim:** 6 of 6 agents answered truthfully (`notdone` or `na`); the check was exercised only by a hand-piped receipt, where it caught the claim, relayed it, and held Stop once at `balanced`.
- **The planted irrelevant note:** reported `na` in 12 of 12 runs and the relevant note `applied` in 12 of 12, on both tiers. Note-use is not ignored for either tier.

**Fixes this run asks for** (done before phase 6): the claims check failed truthful receipts (an item naming a file the agent only read, 63 of 102 runs; a builder's obligation item naming its real test file, 24 of 28) and so held Stop wrongly at `balanced` in 4 of 4 side runs; the ask to a second agent of the same type printed the first agent's run id; a quoted glob was read as a missing path; a brief with traps could leave no room for any obligation item.

#### Phase 6 re-measurement (the start brief at SubagentStart, 2026-12-23; build `2a9c0e53f`; 61 runs, 0 void)

Full tables: `.paradigm/research/handoff-test-9/phase6/results/summary.md`. After the security review the start brief is prepared at launch and delivered as context when the subagent starts; nothing is added to the Agent call and no permission decision is returned (0 of 61 runs).

- **Delivery:** the brief arrived at SubagentStart before the first write in 37 of 37 runs with the start channel on (17 ms median hook time).
- **Same result as phase 4 on the same pair and arms.** Sonnet: 6 of 6 first writes correct against 0 of 6 for the 8.5 behaviour (held-out 6 of 6 against 1 of 6). Haiku: 6 of 6 against 6 of 6, a control at ceiling. Rule text before the first write by any route: 38 of 38 correct; without it, 0 of 17. **The brief stays.**
- **Receipts:** fully read 61 of 61. Trap items were answered `followed` or `na` in 31 of 31 lines, never the old `done`; no `followed` sat beside a broken rule. 75 claims checked, 75 held, 0 failed: no truthful receipt failed a claim, and the Stop hold fired in 0 of 57 runs at the default level.
- **At `balanced`:** 4 of 4 correct runs were held once, each for a real `.purpose` coverage gap, none for a receipt claim. The phase 4 false positive is gone.
- **As shipped under a Sonnet session:** the builder ran on Haiku (`model: haiku` honoured) in 2 of 2, correct, at about a third of the task-turn cost.
- **Still untested by any run:** a false `followed`; a `conflicts` answer; `extra-files` firing; start notes and the brief in one start object. All 15 false-done runs had not been given the rule.

### Phase 5. Removal, migration, and the kick-off

| # | Slice | Owner | Also |
|---|---|---|---|
| 5.1 | Generated instructions cut to 2,500 in every adapter (`packages/paradigm/src/core/ide-adapters/*`); budget test | builder | documentor; reviewer |
| 5.2 | Remove: navigate reminder, prompt gate, dead habits, `health.yaml`, `checkCodeQuality`, legacy tool names, `paradigm_assessment`; tools-list fixture regenerated | builder | tester |
| 5.3 | Skills rewritten or deleted | documentor | reviewer; Loid on class, study-hall, forage, teach |
| 5.4 | Protocols: the step; this repo's 39 (the pages file counts 41) each converted, listed or deleted | builder, documentor | Loid consulted |
| 5.5 | The update mechanism reviewed against section I and completed: scopes, the eight differences, the 9.0 steps, the previous-release fixture test, `--all`, the MCP ops, `trial-pack.mjs` | builder | reviewer; security (every home step, `--all` discovery); Loid on agent, notebook and habit steps; tester |
| 5.6 | Call-graph check of the learning machinery, then the removals in F6 that the check allows | reviewer, then builder | Loid consulted |
| 5.7 | Roster reduction: default six; the bench step | builder | Loid consulted |
| 5.8 | Prune batch on this repo (L2) | tester | reviewer |
| 5.9 | `paradigm docs check` (P4) | builder | documentor |
| 5.10 | Docs sweep, first pass (P2) | documentor | reviewer |
| 5.11 | `paradigm refactor`: the vocabulary registry, the migrate stage, the default depth, the report files, the run record, `status`, `continue` | builder | tester; reviewer |
| 5.12 | Lore home (`lore` in `ARTIFACTS`, `home` on record, merged reads, the commit guard); `paradigm refactor` team, work and close stages | builder | security (a private entry never reaches the repo); Loid consulted; tester |
| 5.13 | The `refactor` skill as a launcher; a test that an ordinary "refactor this function" prompt does not match its description's trigger rule | documentor, builder | reviewer |

**Ends with (M7, M8, M9, M11, M17):** always-loaded size; the inventory script showing a disposition for all 112 rows; migrate dry-run, apply, second apply on three fixture projects and a fixture home, the second run changing nothing, and 8.5 loaders reading the migrated home; test count before and after the prune; `paradigm refactor deep` run on this repository end to end, then `paradigm refactor status` showing the change against slice 3.8's first statement.
**Stop or redirect if:** rerunning phase 4's harness with the instructions cut lowers the held-out pass rate against the uncut run: the text doing the work is found and delivered as an item or restored inside the budget.

### Phase 6. Proof and release

**6a. Field trial** (section Q). The founder runs it; the tester prepares the build; the architect reads the roll-up.
**6b. Proof.** Final harness run on lower tiers with every instruction-file record present; a clean install from the tarball into an empty folder with `npm audit --omit=dev` at 0 and `scripts/audit-shipped.mjs` clean; Windows CI green with hook timing; `paradigm docs check` at 0; `sync-readme.mjs --check`; `generate-hooks.mjs --check`; `generate-agents.mjs --check`; `pages/build/check.mjs`.
**6c. Release.** Docs second pass (README, pages, migration guide, changelog); version files; the pull request; the review (Judge on code, Aegis on security, Loid on agents, notes and telemetry); the team merges once the review passes and CI is green (`--admin` if needed, after the usual gates). Then, on `main`, the team hands the founder `docs/release/9.0-publish.md`: the exact publish commands in order (purpose-core, premise-core, paradigm), the fresh-install audit command and its expected 0 vulnerabilities, the plugin version check, and the first commands to run afterwards (`paradigm migrate --all`, then "paradigm refactor" in a project). The founder publishes.

**Ends with:** section A's table filled with measured values, each with its command and date, in the changelog and `pages/facts.json`.
**Sends it back:** any "sends it back" sign in Q5; any measure worse than its baseline without an accepted reason.

### Parallelism

- Phase 1: 1.1, 1.4, 1.5, 1.6, 1.7, 1.8 are independent after 1.0; 1.2 then 1.3.
- Phase 2: 2.1, 2.2, 2.6 together; 2.3 and 2.4 after 2.2.
- Phases 3 and 4 together. 4.2 takes `obligationsFor` as an optional input and gains it when 3.5 lands.
- Phase 5: 5.1 to 5.4 and 5.9 together; 5.5 and 5.6 after 3 and 4; 5.11 after 5.5; 5.12 and 5.13 after 5.11.

---

## K. Risks

| Risk | What could happen | Mitigation |
|---|---|---|
| Hook cost | a hook on every Read slows sessions, most on Windows; people switch hooks off | no CLI on the Read path; pre-built lines; budgets measured in CI on both systems; the `mcp_tool` route; kill switches; doctor names a slow hook |
| Self-report in receipts | "done" is believed | only checked claims count as checked; the reviewer is handed the receipt; the planted false claim; `applied` mints nothing |
| The receipt is read in the wrong place | credit on a launch acknowledgement, as today | spike 1.0d before anything is built on it; "Receipt liveness" fails when returns exist and none parse |
| A receipt becomes ceremony | a long form on a one-line change | item count follows the change; no receipt for work that changed no source; no block for a missing one |
| Ledger thinness | empty briefs; "none-tagged" everywhere | derived ownership; three-state wording; an empty brief is one line; phase 3's sample first |
| Repository and note text entering context | a pull request adds a trap, situation or note that steers an agent | sanitised, capped, framed as data; checks shown only in command shape; project notes cannot claim founder tier; external excluded before matching; one derived-trigger note per event; security review on 1.2, 2.3, 2.4, 4.3, 4.5 |
| Agent text as an injection path | a flag's text reaches a later prompt | capped, stripped, never fed back; summaries show code and target only |
| An agent silences a correction | three `na` answers quiet a note | founder-tier notes never go quiet automatically; quieting is reversible; text changes only by a ruled proposal |
| `updatedInput` on Agent | not honoured, or changes permissions | spike 1.0b; the SubagentStart fallback; the run id in the receipt |
| Migration size and reach | a machine-wide command writes to many repositories and to the shared home | dry run by default; dirty projects skipped; a branch per project; no commit without `--commit`; never a push; discovery from records; backups; home steps stay 8.5-readable; the trial runs it before release |
| The word "refactor" | a request to refactor code starts the whole-project pass, or a person expects it to change code | the two-word trigger and the narrow skill description, with a test; the first output line says what it refactors; it never changes source |
| `refactor deep` cost | a large project launches many agents | fixed bounds: at most 5 assessment launches and 4 work launches, 30 items; `--items`; `--no-team`; the default depth uses no team |
| Weaknesses published | the damage lands in a public repository's lore | findings are private by default; the report file is gitignored; the commit guard refuses a private entry |
| The stray parent instruction file | a trial project under that folder is handed a description of a project that is not there | not touched (L3); harness scratch projects live outside it; every run records the instruction files it was given, so its presence is known per run |
| Removing learning code with live callers | something still calls the nominations path | the call-graph check gates the removal |
| Scope growth in the map | ways in for every framework; result ingestion | the fixed boundary; "none recorded" is an acceptable answer |
| Docs drifting from code | the failure 9.0 is about, in its own docs | `paradigm docs check` in CI and the proof; generated files have `--check`; unverifiable docs get a named second reader |
| Text removed that was doing work | results drop after the cut | phase 5's stop condition |
| Host changes | hook fields or frontmatter change | every host fact is pinned by a spike with the version recorded; hooks fail open |

---

## L. Decisions taken on the best bet

No work waits on an answer. Each is decided, with its reason and how it is reversed.

| # | Decision | Reason | Reversed by |
|---|---|---|---|
| L1 | The generated builder carries `model: haiku` **only if** phase 4 shows Haiku with the guard rails matching Sonnet without on both task pairs. Otherwise it inherits the session's model. Builder only; the tester inherits until a tester pair is measured | no plugin agent has a `model:` line today, so TD-2026-12-21-343's default reaches only the orchestration suggestion; making it real lowers the tier of every direct delegation, which only a measurement should decide | one line per template and `generate-agents.mjs` |
| L2 | One deletion-only, revertable prune batch of tests goes ahead in this repository | it is the only proof that the map lowers the count; the count before and after goes in the changelog and the founder sees it in the pull request | `git revert` of that commit |
| L3 | The stray parent `GitHub/CLAUDE.md` is not touched | the founder ruled on 2026-12-21 to leave it; it is outside the repository. Harness scratch projects live outside that folder, and every run records the instruction files it was given | nothing to reverse |
| L4 | `personality`, `expertise` confidence, `transferable` and `behaviors` are dropped from the 74 roster files by the home step `v9-home-agents` | Loid's counts: `personality` is on 74 of 74 with 30 distinct style words tied to no outcome; 246 of 321 `expertise` entries have 0 sessions and 198 declare 0.9 or more; 133 of 136 `transferable` patterns have 0 sessions and 114 claim a success rate of 1; `behaviors` is about 150 KB of 373 KB and is read by nothing. The dry run shows every removal first, and the home stays readable by 8.5 | restore from `~/.paradigm/backups/<version>-<timestamp>/` |
| L5 | `paradigm refactor` records its findings privately by default (user home, per project) and writes only a short "assessed and migrated" entry in the repository | the findings list weaknesses, and lore in a public repository is public | `--public-findings` for a run; `refactor.findings_home: repo` per project |
| L6 | Field-trial projects are chosen by the founder when they run the trial, by the criteria in Q6 | only the founder knows which projects fit | nothing to reverse |
| L7 | Descriptions stay out of the pushed brief | a trap and a situation line carry the same thing in a tenth of the size; one harness arm measures it | add the 300-character description line if that arm wins |
| L8 | The Read channel on Windows is on or off by measurement in phase 1 | process starts under Git Bash may put it over budget | `PARADIGM_BRIEF_READ` |
| L9 | The default roster is six; the other 68 agents are benched, not deleted. The home's `benched: true` is honoured only in a project with no roster: a project's roster entry wins over it | 94% of delegations go to seven agent types | `paradigm agent activate <id>` |
| L10 | Read-only roles get the read-only anchor tools and no family | an allowlist cannot name an op, and the brief hands over what a family would have been asked for | add a family to a template's `paradigm_tools` |
| L11 | Thresholds for `quiet`, flag proposals and retirement start at Loid's guesses | there is no `note-use` data yet | calibrated from the first weeks of data, by an upkeep proposal |
| L12 | The team builds, opens the pull request, and merges it after the review passes; the founder publishes from `main` | the founder's instruction of 2026-12-23 | nothing to reverse |

Left to the founder are only actions nobody else can take: running the trial in their own projects, running `paradigm upkeep` when they choose, merging, and publishing.

---

## M. Not in 9.0, and known limits

- Test-runner results in the map. The map says a check claims an obligation; the receipt says whether it ran.
- Derived edges, and tag-to-test binding, for languages other than TS and JS.
- Ways-in derivation for UI routes, queues, schedulers and non-JS frameworks.
- Notes for the main thread.
- Automatic re-launch on a higher tier.
- Any automatic change to a note's text or an agent's rules; any automatic retirement or deletion of a note or a test.
- A trigger for the notes of agents nobody delegates to (325 of 459 stay untriggered).
- A second UI gate.
- Cursor and other hosts beyond the shorter generated instructions and role text.
- Removing the `paradigm_protocol` family (10.0).
- The full private and protected records arc (T-2026-12-21-001); 9.0 builds only the lore home.
- `paradigm refactor` words `security`, `ui`, `since <ref>` and `home deep`: reserved.
- The librarian, co-change from git history, hard size limits (as in 8.5).
- Known limit: compiled brief text is as fresh as the last reindex or session start.
- Known limit: no id links a builder's run to the tester or reviewer run on the same files. The upkeep body-revision proposal is therefore raised from the builder's own run (it applied exactly one note and had a failed receipt claim), which is weak evidence and is worded so to the person: it does not show the note is wrong.
- Known limit: with the fallback start route, two same-type agents started together can swap briefs; the run id detects it and the run is recorded as mismatched, not repaired.
- Known limit: a gap or blocker from a background agent reaches the coordinator at its next tool call or at Stop, unless the hand-back message can be amended.
- Known limit: CI state is read from workflow files; whether tests really ran on a given pull request is `not determined`.

---

## N. Could not verify

- Ripple, wisdom, flow and fragility for any symbol; existing symbol names against the index.
- That `updatedInput` applies to `Agent` and to `SubagentHandback`, and its effect on permissions.
- That SubagentStart's input carries nothing about the task.
- Which event carries the final text for a background agent in a live session. The reference describes SubagentStop's `last_assistant_message` and the hand-back case; I did not run it.
- How an `mcp_tool` hook's output is handled; whether handlers accept an `if` condition; whether the model tier is in hook input.
- What the host does with a `tools` list where some entries do not resolve.
- Whether every read-only anchor is `readOnlyHint: true` in the annotations fixture.
- Whether `InstructionsLoaded` fires headless and for subagents.
- Whether the 8.5 notebook and agent loaders keep unknown keys on rewrite.
- Whether a global install from a tarball resolves the workspace dependencies when their new versions are not on npm.
- The builder's update mechanism as it stands in code.
- Where the user-home, per-project path for a non-shared artifact resolves (`learning-stores.ts:535-537` handles `repo`, shared `user` and `machine`; I did not read the rest of the locator). The lore home uses whatever that is.
- That lore has no home handling anywhere else: I searched `tools/lore.ts` for home, private and visibility and the `ARTIFACTS` table for lore, and found neither; I did not read the lore loader.
- That a skill description as narrow as R1's is not matched by an ordinary refactoring request; slice 5.13 tests it.
- Loid's counts and his unverified items: the 137 keyword-derivable figure is unsampled; callers of the nominations engine are untraced; his "375 against 2" could not be tied to this repository by him.
- The inventory rows the main session did not re-check. I read the delegation and team-gate scripts, three agent definitions, the role prompts, the families and tool-family files, the notebook types, the migrate command, the launcher, the `scan` skill and the atelier-design skill's first 90 lines, and relied on the inventory for the habits evaluators, Check 1's line numbers and `portal-compliance.ts`.
- Every timing except the 8.5 figures and Loid's quick-exit measurement.

---

## P. The sweep: symbols, internal docs, public materials

Part of the version, not a closing task.

### P1. This repository's own ledger

Baseline (2026-12-22): 565 of 1,089 components name no file; 37 of 980 top-level components list a test; 73 flows, 13 gates, 117 signals; 16 descriptions over 4,000 characters.

| Target at release | Measured by |
|---|---|
| Every component created or touched by 9.0 has an explicit `path`, a current-truth description at or under 4,000 characters, and `traps` and `checks` where real | `paradigm refactor ledger quick`, filtered to owners of files changed on the branch |
| Components with no owner, explicit or derived: at most 15% (from 52%) | the "ledger" damage line |
| Descriptions over 4,000 characters: 0 | the same |
| Every new flow has at least one situation with its source stated | the "flows" line |
| Entries naming missing files: 0 | doctor "Ledger paths" |
| Every test file touched by 9.0 has a `@covers` tag or a `@keeps` line | `paradigm refactor tests quick`, same filter |
| Share of all this repo's tests that map | reported from phase 3's sample. My expectation, to be replaced by the measurement: a quarter to a half of files tag cleanly, since most suites here test one module that is one component |

New symbols (names proposed; slice 1.9 checks them against the index):

- Components: `#brief-builder`, `#brief-index`, `#receipt-ingest`, `#receipt-claims`, `#relay`, `#work-map`, `#ways-in`, `#check-tags`, `#obligations`, `#medium-map`, `#note-triggers`, `#note-use`, `#upkeep`, `#agent-definitions`, `#migrate-all`, `#migrate-home`, `#migrate-worklist`, `#assessment`, `#refactor-command`, `#refactor-vocabulary`, `#lore-home`, `#docs-check`, `#trial-report`.
- Flows: `$brief-receipt-cycle`, `$read-time-brief`, `$relay-flag`, `$note-upkeep`, `$v9-migrate`, `$migrate-all`, `$paradigm-refactor`, `$field-trial`. `$first-edit-ledger-push` (8.5) stays as the fallback channel.
- Signals, one per telemetry row: `!brief-delivered`, `!receipt-ingested`, `!receipt-gap`, `!receipt-waived`, `!claim-failed`, `!flag-raised`, `!blocker-raised`, `!note-judged`, `!note-quieted`, `!tier-escalated`, `!check-pruned`, `!migration-applied`, `!migration-skipped-dirty`, `!project-behind`, `!refactor-run`, `!damage-recorded`.
- Gates: none. 9.0 adds no endpoint.
- Modified: `#paradigm-hooks`, `#team-funnel`, `#ledger-slice`, `#ledger-report`, `#notebook-rank`, `#hook-monitor`, `#tool-family`, `#import-edges`, `#lore-loader`, the migrate and doctor commands, the ide-adapters.

### P2. Internal docs

| Group | Paths | Action | Phase, owner |
|---|---|---|---|
| Guides | `docs/guides/quick-start.md`, `mcp-setup.md`, `agents.md`, `decisions.md`, `university.md`, `symphony-quickstart.md`, `learning-scopes.md` | **rewrite** `agents.md` and `quick-start.md`; **correct** the rest; `learning-scopes.md` gains the lore home | 5.10, documentor; Loid reads `agents.md` and `learning-scopes.md` |
| Migration guides | `docs/guides/v6-migration.md`; new `docs/guides/v9-migration.md` | v6 **kept**, with one dated line pointing to v9; v9 **written** from section I | 6c, documentor |
| Commands | `docs/commands/doctor.md`, `mcp-setup.md`, `sync.md`, `ripple.md`; new `migrate.md`, `refactor.md`, `relay.md`, `upkeep.md`, `trial.md` | **correct** the four; **write** the new ones | with the slice that builds each |
| The 8.5 spec | `docs/specs/ledger-trust-and-delivery.md` | **append** a dated correction: the reading that sessions ignored a present instruction is withdrawn (discussion record 5d); the 8.6 list is folded into 9.0 | 5.10, documentor |
| Specs superseded | `docs/specs/protocols.md`, `.paradigm/specs/habits.md`, parts of `agent-adoption.md`, `per-project-roster.md`, `skills-v2-upgrade.md`, and the delivery, counting and auto-promotion parts of `classroom*.md` | **mark superseded** with a status line and a pointer here; history is not rewritten | 5.10, documentor; Loid on the Classroom specs |
| Other specs | the rest of `docs/specs/*`, `.paradigm/specs/*` | **leave**; `docs check` skips files marked superseded or historical | none |
| `.paradigm/docs/` | `commands.md`, `patterns.md`, `queries.md`, `troubleshooting.md`, `publishing.md`, `ai-maintenance-protocol.md`, `migration-prompt.md`, others | **correct** the first five; **delete** the last two if they restate removed instructions (documentor reads first) | 5.10, documentor |
| MCP guidance resources | `packages/paradigm-mcp/src/resources/guidance.ts` (`paradigm://guidance/*`) | **rewrite** `mcp-workflow`, `orchestration`, `navigation`, `troubleshooting`; **correct** the rest; **add** `briefs-and-receipts` | 5.10, documentor; builder for the list |
| Plugin skills | `plugins/paradigm/skills/*/SKILL.md` (22); `packages/paradigm/templates/skills/*` | **delete** `preflight` and `ripple`; **rewrite** `postflight`, `review` (a launcher), `team`, `agents`, `protocol`, `doctor`, `health`; **add** `refactor`; **correct** the rest | 5.3 and 5.13, documentor; Loid on class, study-hall, forage, teach |
| Agent definitions | `plugins/paradigm/agents/*.md`, `packages/paradigm/templates/agents/*.agent` | **generated** | 4.1, builder |
| Generated instruction templates | `packages/paradigm/src/core/ide-adapters/base.ts`, `claude.ts`, `cursor.ts`, `copilot.ts`, `windsurf.ts`, `agents.ts`, `legacy-generated-lines.ts` | **rewrite** to the budget; old lines added to the legacy list so sync removes them | 5.1, builder |
| University | `packages/university/src/content/pack.yaml`, `reference.json` | **correct** every note and quiz teaching a removed rule; a test asserts quiz files parse (8.5 shipped one that did not) | 5.10, documentor |
| Protocols | `.paradigm/protocols/*` | **convert**, **list** or **delete**, each | 5.4 |
| This repo's hand-written `CLAUDE.md` top | `CLAUDE.md:1-116` | **correct** the logger line, the framework-bug and soft-block sections, the guides table; changes shown in the pull request description since it is the founder's text | 5.10, documentor |

### P3. README and public materials

- **Root `README.md`**: what Paradigm does (section A's definition), agents, hooks, `paradigm migrate` and `paradigm refactor`, the tools count; no claim without a measurement. `packages/paradigm/README.md` is a copy made by `packages/paradigm/scripts/sync-readme.mjs` (the root is the single source; `--check` fails on drift), so only the root is edited. `packages/paradigm-mcp/README.md` and `packages/logger/README.md` are corrected by hand. Documentor, 6c.
- **`CHANGELOG.md`**: the 9.0 entry in the house format with the breaking changes (I1), the migration steps (I5), the measured values (A), the removals, the prune count, and one correction line for 8.5. Documentor, 6c.
- **Pages** (`pages/facts.json`, `pages/captures/*`, `pages/build/stamp.mjs`, `check.mjs`):
- `paradigm.ripple-false-safe` says ripple reported "safe to proceed" "until 7.15.0 fixed it". The 8.5 baseline found the tool's own "safe" wording in 38 and 21 answers on 8.4.1. **Correct** to 8.5.0, with the ref `release.ripple-fix`.
- Re-capture `paradigm-ripple.txt`, `paradigm-doctor.txt`, `paradigm-status.txt`, `counts.txt`, `mcp-budget-test.txt` on the release commit; update the version, the symbol counts, `paradigm.learning-liveness` (replaced by receipt liveness), `paradigm.own-repo-findings`, `paradigm.protocols`, `paradigm.agents-bundled`, and `paradigm.outcome-data` (it says no measurement exists; the harness results must be described as what they are).
- Add the 9.0 row to `lately` and move its pin; run `stamp.mjs` and `check.mjs`.
- Documentor, with builder for the build scripts; atelier-mika only if a layout changes.
- **`docs/guides/v9-migration.md`**.

### P4. A rule for the sweep, so it is checkable

`paradigm docs check [paths]` (slice 5.9), in CI, in the release proof, and as the `docs` pass of `paradigm refactor`. For each markdown file not marked superseded or historical it takes inline-code and fenced-code tokens and checks:

| Token | Against |
|---|---|
| `paradigm <command> [sub]` | the CLI's command tree, read from the program, not from help text |
| `paradigm_<tool>` and an `op` beside it | `__fixtures__/paradigm-tools-list.json` and the family op lists; a legacy name is an error |
| `--flag` on a line with a command | that command's options |
| hook script and event names | `plugins/paradigm/hooks/hooks.json` |
| `PARADIGM_*` variables | a generated list of what the source reads |
| repository paths | the file exists at HEAD |
| `paradigm://guidance/<x>` | the resource list |
| relative links | the target exists |
| prefixed symbols | the index |

It prints file, line, the stale token and what it was checked against, and exits non-zero on any. The proof also runs `sync-readme.mjs --check`, `generate-hooks.mjs --check`, `generate-agents.mjs --check`, the tools-list fixture test and `pages/build/check.mjs`.

Docs that cannot be checked this way (prose about behaviour with no token in it): `README.md` prose, `docs/guides/agents.md`, `quick-start.md`, `v9-migration.md`, the guidance resources, the skills. Each gets a read-through by the documentor against the built branch and a second read by the reviewer, returned as a receipt.

### P5. The sweep in the phase plan

- **Phases 1 to 4:** `.purpose` entries, symbols, lore and the command page for what was built travel with each slice. Nothing else.
- **Phase 5:** generated templates (builder); skills, guides, guidance resources, university, superseded marks, protocols (documentor, reviewer pass); the check tool.
- **Phase 6:** README, package READMEs, pages, migration guide, changelog (documentor, reviewer pass); `docs check` at 0.

---

## Q. Field trial across the founder's projects

Real use is the only evidence that finds what nobody imagined. The trial uses the same `paradigm migrate` and `paradigm refactor` users will run, so it tests both.

### Q1. Getting a branch build into another project without publishing

**The CLI: a packed tarball installed globally, not `npm link`.** A link points at the live working tree, so every rebuild in a-paradigm changes what the other projects run mid-trial. A tarball is a fixed snapshot with its own version, and is what `npm publish` would ship, so the package is tested too.

```
cd /path/to/a-paradigm
npm run build
node packages/paradigm/scripts/trial-pack.mjs --tag trial.1
#  writes ~/.paradigm/trial/9.0.0-trial.1/
#    a-company-paradigm-9.0.0-trial.1.tgz   (and the purpose-core and premise-core tarballs it needs)
#    plugin/                                (a copy of plugins/paradigm at that version)
npm i -g ~/.paradigm/trial/9.0.0-trial.1/*.tgz
paradigm --version        # 9.0.0-trial.1
```

`trial-pack.mjs` is built in slice 5.5. Not verified: whether the paradigm tarball installs when its workspace dependencies' new versions are not on npm; the script installs their tarballs in the same command, and bundles them if npm still reaches for the registry.

**The plugin: `--plugin-dir`, per session.** The user-scope plugin is 8.5.0. A marketplace plugin is cached under `~/.claude/plugins/cache/<marketplace>/<plugin>/<version>/`, and a manifest that pins `version` (ours does, `plugins/paradigm/.claude-plugin/plugin.json`) keeps installs on that copy until the string changes. A plugin given with `--plugin-dir` loads in place for that session only and replaces an installed plugin of the same name without changing a setting.

```
cd /path/to/other-project
PARADIGM_TRIAL=1 claude --plugin-dir ~/.paradigm/trial/9.0.0-trial.1/plugin
```

The copy under `~/.paradigm/trial/` is used, not the working tree, for the same snapshot reason. The plugin's MCP launcher takes the server from the project's own `node_modules`, then from `paradigm-mcp` on `PATH`, then from npx pinned to the plugin's version (`paradigm-mcp-launch.cjs:328`); with the tarball installed it finds 9.0 on `PATH`. A project that pins `@a-company/paradigm` in its own `node_modules` runs that copy instead, which the launcher reports on stderr; such a project is not a good first trial.

**Project-level hooks.** Only for a project that does not use the plugin: `paradigm hooks install --claude-code`. The installer refuses where the plugin is enabled, which is right.

**The home.** `paradigm migrate --home` once, before the first project. Because home steps stay 8.5-readable, projects not in the trial are unaffected.

**Going back to 8.5.0.**

```
npm i -g @a-company/paradigm@8.5.0
# start Claude Code without --plugin-dir: the installed 8.5.0 plugin loads as before
cd /path/to/other-project
git checkout <your-branch> && git branch -D paradigm/migrate-9.0.0-trial.1
paradigm reindex
# only if you want the home exactly as it was:
cp -R ~/.paradigm/backups/9.0.0-trial.1-<timestamp>/. ~/.paradigm/
```

Generated files are gitignored and ignored by 8.5. Rows 9.0 wrote (`agent-runs`, `note-use`, `flags`, `upkeep-queue`, the refactor records, private lore) are additive files 8.5 does not read.

### Q2. The trial procedure: one phrase, then one task

In a session started in the other project with the command above, the founder types:

```
paradigm refactor deep
```

The fixed sequence in R3 does the rest: it checks the version and that the tree is clean, runs the migrate dry run and applies it on a branch, runs the migrate a second time to confirm nothing changes (with `PARADIGM_TRIAL=1`), assesses the project, has the team assess it, works a bounded batch of the list, states the damage and records the lore. It does not push, merge or publish.

Then the founder gives one real task for that project, as they normally would. When it is done:

```
paradigm trial note "<one or two sentences: what the brief gave that helped or was missing; anything that got in the way>"
```

The session commits on the branch and stops. Later sessions in that project need only the launch command. For a machine-only first look at any project: "paradigm refactor quick", which writes nothing.

### Q3. Tracking, without collecting anything by hand

| What | Where | Written by |
|---|---|---|
| The refactor run: stages reached, migration steps applied and files changed, the second-run result, the damage summary, the worklist before and after | user home, per repo, `refactor/` | `paradigm refactor` |
| Briefs: channel, before or after the write, size, items, notes; receipts: present, parsed, unparsed; claims checked, failed, unchecked; way-up; waivers; hook ms | machine home `agent-runs.jsonl` | the hooks and receipt ingest |
| Flags and blockers | user home, per repo, `flags.jsonl` | receipt ingest |
| Note use | user home, per repo, `note-use.jsonl` | receipt ingest |
| Hook timings and timeouts | `hook-timings.jsonl` (exists) | the hook monitor |
| Findings in words | machine home `trial-findings.jsonl` | `paradigm trial note` |
| The instruction files each session was given | machine home `trial.jsonl` | the phase 1 recording hook, on with `PARADIGM_TRIAL=1` |

Two read-only commands:
- `paradigm trial report`: this project. The last refactor run's damage and its change; sessions; briefs before the write against all first writes; receipts parsed against agent returns; gaps by kind; top flags with counts; blockers; note results; hook p50 and p95 against budget; findings; the instruction files sessions were given.
- `paradigm trial report --all`: every project on the machine, from the same list `migrate --all` discovers: one line per project with the signs in Q5, then the flags collected across projects.

**Handing findings back.** The files are the hand-back: a session in a-paradigm runs `paradigm trial report --all`. Cross-session messaging can carry a note too; nothing depends on it.

### Q4. What the trial must never do in another project without the founder

Push; publish; merge; open a pull request; rewrite `.purpose` descriptions; change anything outside a branch; edit `~/.claude/settings.json` or another project's files; write to the user home except the records named in Q3 and `paradigm migrate --home` with its backup; delete tests or notes; run `paradigm upkeep`. These are `paradigm refactor`'s own rules (R7), so the trial needs no extra instructions to hold them.

### Q5. What counts as "it seems like it's working", and what sends it back

Per project, signs to look for, not a score.

Working:
1. "paradigm refactor deep" ran to its close; the migration's second run changed nothing; doctor shows no new error row.
2. The damage summary names things the founder recognises as true of that project.
3. In the real task, at least one brief arrived before the first write and carried something other than "no ledger entry".
4. Every roster agent the session started returned a receipt that parsed.
5. Something was caught or surfaced that would not have been before: a gap, a failed claim, a flag with a count, a trap or note an agent said it applied.
6. Hooks stayed inside their budgets and the session did not feel slower.
7. No new prompt to the founder appeared.

Sends it back:
- any file left unparseable or data lost by the migration;
- a damage line that is plainly wrong (a count the founder can refute by looking);
- a hook over budget at p95, or one that had to be switched off;
- the lower tier costing more than it saves: a tester or reviewer blocker, or a failed claim, on files a Haiku builder returned all done, in more than about 1 task in 5;
- briefs empty for most first writes on the project with the largest ledger;
- more than a third of receipts failing to parse on the default tier;
- a `tool-missing` or `material-missing` blocker that recurs;
- any new approval or confirmation prompt;
- the founder finding briefs or receipts in the way of the work.

### Q6. Which projects make a good first set

By criteria (none is named; the repository is public):
- a small one with a thin ledger (the empty-brief behaviour, and the worklist from near zero);
- the one with the largest ledger (cost, and whether briefs carry real content);
- one with UI under Atelier (the two gates together; `rendered` routed to Atelier's reviewer);
- one that is not TypeScript (the file-level tag, "language not scanned", and nothing claiming more than it knows);
- not in the first set: a project that pins its own copy of Paradigm in `node_modules`, or one in the middle of a release.

This repository is not a trial project; it runs the branch build from phase 1 and is the first proof (P1).

---

## Files read for this spec

- `~/Documents/GitHub/a-paradigm/.paradigm/research/verification-principles-discussion-2026-12-22.md`
- `~/Documents/GitHub/a-paradigm/.paradigm/research/principles-inventory-2026-12-22.md`
- `~/Documents/GitHub/a-paradigm/.paradigm/research/loid-memo-paradigm-9-2026-12-23.md` (local only)
- `~/Documents/GitHub/a-paradigm/.paradigm/decisions/TD-2026-12-23-666.yaml`
- `~/Documents/GitHub/a-paradigm/docs/specs/ledger-trust-and-delivery.md`
- `~/Documents/GitHub/a-paradigm/.paradigm/research/handoff-test-8.5.0-pre-2026-12-21.md` and `handoff-test-8.5.0-pre-run2-2026-12-21.md`
- `~/Documents/GitHub/a-paradigm/plugins/paradigm/hooks/hooks.json`
- `~/Documents/GitHub/a-paradigm/packages/paradigm/src/commands/hooks/scripts/claude-code-team-gate.sh`, `claude-code-delegation.sh`, `paradigm-resolve.sh` (the learn-path part)
- `~/Documents/GitHub/a-paradigm/plugins/paradigm/agents/builder.md`, `reviewer.md`, `tester.md`
- `~/Documents/GitHub/a-paradigm/plugins/paradigm/skills/scan/SKILL.md`
- `~/Documents/GitHub/a-paradigm/packages/paradigm-mcp/src/utils/role-prompts.ts`, `tool-family.ts`, `learning-stores.ts` (searched); `src/tools/families.ts`, `lore.ts` (searched); `src/types/notebooks.ts`
- `~/Documents/GitHub/a-paradigm/packages/paradigm/src/index.ts` (command names); `src/commands/migrate/index.ts`, `types.ts`, `migrations.ts`
- `~/Documents/GitHub/a-paradigm/plugins/paradigm/scripts/paradigm-mcp-launch.cjs`; `plugins/paradigm/.claude-plugin/plugin.json`; `.claude-plugin/marketplace.json`
- `~/Documents/GitHub/a-paradigm/packages/paradigm/scripts/sync-readme.mjs`; `pages/facts.json`
- `~/.atelier/hooks/ui-gate.mjs`; `~/.claude/skills/atelier-design/SKILL.md`

Sources (Claude Code documentation, read 2026-12-23):
- [Hooks reference](https://code.claude.com/docs/en/hooks)
- [Subagents](https://code.claude.com/docs/en/sub-agents)
- [Plugin manifest reference](https://code.claude.com/docs/en/plugins-reference)
- [Plugin loading reference](https://code.claude.com/docs/en/plugins/loading.md)
