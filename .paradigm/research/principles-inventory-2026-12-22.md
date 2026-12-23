# Inventory: every principle Paradigm states, and how each is held

Read-only inventory at `373e69a5d`, 2026-12-22, for the discussion in `verification-principles-discussion-2026-12-22.md` (section 2, point 3). The main session re-checked the headline findings against the code: the agent tool allowlists, the absence of a SubagentStop hook, the two block habits that cannot block, and the empty context on the Stop path. Rows not re-checked are the inventory agent's reading.

I inventoried 112 principles on branch `discuss/verification-principles`. Only 4 are machine-derived, and 8 are held by a check that can block. 52 are written text with nothing behind them, plus 7 checks that can never give a useful result. Nothing in the repo was changed.

**Legend.** I use the four ways from the research doc §2.3, with these sub-labels:
- DERIVED.
- CHECKED-block: a check that can block (exit 2; the model sees it).
- CHECKED-warn: runs automatically but only prints to stderr with exit 0, which the model never sees (`claude-code-team-gate.sh:26-27` says so itself).
- CHECKED-on-demand: runs only if someone calls a command or tool.
- CHECKED-nominal: the check exists but cannot give a result anyone can act on.
- DELIVERED.
- HOST: Claude Code itself prevents the violation (tool allowlists).
- TEXT.

**Two settings change what blocks here.**
- Enforcement level: `.paradigm/config.yaml:123-126` sets `balanced`, with `orchestration-required: block`. The `balanced` preset (`packages/paradigm/src/core/enforcement/presets.ts:35-49`) blocks only `purpose-coverage` and `habits-blocking`; everything else warns or is off.
- Block-once rule: the Stop hook blocks once per set of violations. After one fix attempt the same set is advisory for the rest of the session (`claude-code-stop.sh:152-193`).

**Unexpected finding that affects every agent row.** All five plugin agents have a `tools:` allowlist with no MCP tools:
- `architect.md:8`: `Read, Grep, Glob, WebSearch, WebFetch`
- `builder.md:7` and `tester.md:7`: `Read, Grep, Glob, Edit, Write, Bash`
- `reviewer.md:8` and `security.md:8`: `Read, Grep, Glob`

There is no `mcp__` entry anywhere in `plugins/paradigm/agents`. So every "Call `paradigm_*`" step in their protocols cannot run when they are launched as `paradigm:<role>`.

## 1. Generated instructions
Source: `CLAUDE.md:118-293`, from `claude.ts` and `base.ts`; conventions come from `.paradigm/config.yaml:96-104`.

| id | Principle | Stated | Held (strongest first) | Evidence and what it really tests | Violation visible to | Contradictions / notes |
|---|---|---|---|---|---|---|
| G1 | Use `# $ ^ ! ~` prefixes in docs and commits; refer to items by prefix | CLAUDE.md:132-142,148; claude.ts:81-95; config.yaml:96-104 | DERIVED | The index parses prefixed references (`purpose/core/src/aggregator.ts:715-729`). Nothing checks that a doc or commit uses them | nobody | |
| G2 | Symbol IDs are kebab-case | CLAUDE.md:146; config.yaml:97 | CHECKED-on-demand (weaker), DERIVED | `validator.ts:167-173` uses `^[a-zA-Z][a-zA-Z0-9-]*$`, so `featureName` passes. It only runs in `paradigm lint` / `purpose validate`. The aggregator silently drops non-kebab prose references (`aggregator.ts:721-723`) | human, if lint is run | The check is weaker than the principle |
| G3 | Document a flow when logic spans 3+ components | CLAUDE.md:147,224; config.yaml:98 | TEXT | Habit `flow-coverage-for-multi-component` is only in the CLI seed list. Its `hasFlowCoverage` input is never supplied: `buildEvaluationContext` drops it (`habits-loader.ts:610-635`) | nobody | |
| G4 | Every component and gate has a description | CLAUDE.md:149; config.yaml:99 | CHECKED-on-demand | `validator.ts:176-183` warns for components and features; I saw no gate check there. Doctor's "Ledger description size" row (`ledger-report.ts:198-202`) says "Nothing is enforced" | human, on demand | |
| G5 | Update `.purpose` when you change code or behaviour ("You MUST") | CLAUDE.md:150,219-221; builder.md:42,74,118 | CHECKED-block, CHECKED-warn | Check 1 (`paradigm-common.sh:355-422`) passes if **any** `.paradigm/*`, `.purpose` or `portal.yaml` is in the judged set (lines 367-368, 404). It does not require the covering `.purpose` or look at content. Check 5 (lines 577-679, warn) compares mtimes. The `purpose-coverage` habit passes on any path containing `.paradigm/` (`habits-loader.ts:678`) | model on block (stop.sh:204-230); warn: nobody | Read from code, not run: a `.purpose` written by the MCP tool the block message recommends (`stop.sh:215`) is not in the Write/Edit ledger, so it counts as unattributed (`stop.sh:91-101`) and does not clear the block |
| G6 | Keep gates minimal, one responsibility each | CLAUDE.md:151 | TEXT | none | nobody | |
| G7 | Use signals for side effects, not direct state changes | CLAUDE.md:152 | TEXT | none | nobody | |
| G8 | Always use the Paradigm logger, never `console.log` | CLAUDE.md:153,228; base.ts:89-114 | TEXT | `compliance-checker.ts:310-316` (`checkCodeQuality`) flags `console.log` but is called only from its own test. Root `package.json:23` has an `eslint` lint script, but the repo has no eslint config and CI never runs it | nobody | **Contradicts CLAUDE.md:12** (hand-written: raw `console.log` is acceptable in CLI commands). Also in builder.md, reviewer.md, review skill |
| G9 | Commit as `type(#sym): …` with a `Symbols:` trailer | CLAUDE.md:155-186; base.ts:350-390 | DERIVED (read side only) | Read by `history-git.ts:181-186`; `.git/hooks/post-commit` passes the trailer to `task sync-commit`. Habit `commit-message-symbols` (on-commit) can never fail: `evalCommitMessageFormat` returns "followed" with no commit message (`habits-loader.ts:789-792`), and no caller ever supplies one | nobody | **CLAUDE.md:174** says the post-commit hook parses the trailer "for automatic history capture". The installed post-commit v4 header says it "writes no history: it is derived from git on read" |
| G10 | First session: `paradigm_status`, then config, then portal | CLAUDE.md:190 | TEXT | The SessionStart hook prints only hook-health lines (`claude-code-session-start.sh`) | nobody | |
| G11 | Before each task: `paradigm_ripple`, and `paradigm_gates_for_route` for endpoints | CLAUDE.md:192,200-201 | TEXT (in effect) | The ripple habits are evaluated only inside `paradigm_pm` preflight or `paradigm_habits` check (`pm.ts:234-250`), i.e. only if a Paradigm tool was already called. Preflight passes no modified files, so `evalToolCalled` returns "followed" (`habits-loader.ts:668-670`). The research doc counted 0 Paradigm tool calls in 29 runs | nobody | |
| G12 | New endpoint needs gates in `portal.yaml`; auth code needs `portal.yaml` | CLAUDE.md:201,222,230 | CHECKED-warn (cannot fire here) | Check 3 (`paradigm-common.sh:476-528`) runs only when **no** `portal.yaml` exists (line 479); this repo has one. The `gates-for-routes` habit gets `taskAddsRoutes:false` on the Stop path (`compliance.ts:245`), so it always passes | nobody | |
| G13 | When resuming, call `paradigm_session` op `recover` | CLAUDE.md:194 | TEXT | none | nobody | |
| G14 | Search protocols before implementing; follow a match | CLAUDE.md:198; claude.ts:119 | TEXT | Protocols appear only when an agent calls `paradigm_protocol` or `paradigm_captain` (`captain.ts:429-441`). No hook surfaces them | nobody | Of 39 protocols, 13 are current, 21 stale and 5 broken |
| G15 | Complex task (3+ files): orchestrate or delegate | CLAUDE.md:199,209 | CHECKED-block, DELIVERED | Check 13 (`paradigm-common.sh:1100-1223`) scores files, packages, security-sounding filenames (×2) and `.purpose` files. It passes if the session marker exists or `paradigm solo` was declared. The marker is written by `delegation.sh:90-105` for **any** team agent that returns non-empty text. The reminder is injected on the first source edit, main thread only (`team-gate.sh:125,203-207`) | model | The text says call `paradigm_orchestrate_inline`, but the gate never checks that. The reminder says "3 or more source files"; the gate uses a magnitude score |
| G16 | Gates used in code must be declared in `portal.yaml` | CLAUDE.md:209 (warns on) | CHECKED-warn (noisy) | Check 11 via `portal-compliance.ts:323-389` treats any `checkGate/requireGate/@Gate('x')` string anywhere in the project files as "used", test files included (lines 359-386; no test dirs in the skip list at 87-99). Every match in the repo is in `packages/paradigm/src/core/project-files.test.ts` (8 lines) or `packages/portal/sdk/.purpose`, so the six fixture gates warn on every run that changes code | model only when another check blocks in the same run; otherwise nobody | Doctor's "Portal compliance" row (`doctor/index.ts:676-690`) uses the same matching |
| G17 | Added a signal or event: add it to `.purpose` | CLAUDE.md:223 | TEXT | Check 5's message names `!signals` but it only compares mtimes | nobody | |
| G18 | Renamed or deleted a symbol: update every reference | CLAUDE.md:225; config.yaml update-rules | CHECKED-on-demand (partial) | `purpose validate` resolves cross-file references; Check 4 (`common.sh:531-574`, warn) checks only that aspect anchor files exist | human, on demand | |
| G19 | A cross-file rule goes in a quoted `traps` string plus a `checks` command | CLAUDE.md:226; claude.ts:142 | DELIVERED (reading), TEXT (writing) | Existing traps and checks are pushed on the first source edit, per session and per subagent (`team-gate.sh:209-239`; `ledger-slice.ts:219-246`). Doctor's "Ledger traps and checks" row warns on ignored values but never fails (`ledger-report.ts:253-258`; `doctor/index.ts:1655`). Nothing checks that a trap was written | model gets traps; a missing trap is seen by nobody | |
| G20 | Record lore for sessions changing 3+ files | CLAUDE.md:227; lore skill | CHECKED-warn | Check 7 (`common.sh:720-793`) is satisfied by any lore file under today's UTC date folder, from any session (737-745). The `record-lore-for-significant` habit always reads "skipped" on the Stop path because the hook passes `loreRecorded:false` (`compliance.ts:239-247`) | nobody | |
| G21 | Durable facts go to typed stores, not native memory | CLAUDE.md:232-241 | CHECKED-warn | Check 15 (`common.sh:1280-1351`) counts entries, bytes and days since review. It measures volume, not content | nobody / human | |
| G22 | Route each kind of fact to lore, habits, decisions or tasks | CLAUDE.md:236-239 | TEXT | `paradigm_habits` is on-demand | nobody | |
| G23 | If blocked: fix `.purpose`, then portal, then reindex | CLAUDE.md:213 | DELIVERED | `stop.sh:214-221` prints the fix list on a block | model | `paradigm_habits` in that list is an on-demand tool |
| G24 | A `guard` remediation blocks until resolved or overridden | CLAUDE.md:215,67-104 | CHECKED-block | Check 14 (`common.sh:1226-1277`) | model | Whether an agent proposes the block at all is TEXT (W6) |
| G25 | A missing CLI is never a clean pass | CLAUDE.md:215 | CHECKED-block | `common.sh:187-205` | model | |
| G26 | `purpose-required` directories need a `.purpose` | config.yaml:91-95; CLAUDE.md:209 | CHECKED-warn | Check 9 (`common.sh:948-1047`) checks that `dir/.purpose` exists; `depth` is ignored | nobody | |
| G27 | Aspect anchors must exist and not drift | CLAUDE.md:209 | CHECKED-warn | Check 4; Check 10 emits only when compliance is on the roster (`common.sh:876`) | nobody | |

## 2. Hand-written repo rules (top of CLAUDE.md)

| id | Principle | Stated | Held | Evidence | Visible | Notes |
|---|---|---|---|---|---|---|
| W1 | Run `atelier check` on every UI change and have `atelier-mika` review it | CLAUDE.md:24 | TEXT (in this repo) | Nothing in this repo triggers it. `delegation.sh:77-88` counts `atelier-mika` as a team agent toward the orchestration gate without checking what it did. The `ui-build-protocol` skill template has a "Verification (receipt)" section that no code reads. `pages.yml:45` runs `pages/build/check.mjs` for `pages/` only. Real enforcement is outside the repo: `~/.claude/settings.json` registers `~/.atelier/hooks/ui-gate.mjs` on PostToolUse Edit/Write, PreToolUse Agent/Task, Stop and SubagentStop (I did not read that script) | depends on the user-level hook | `.atelier/systems.yaml` declares only `pages` |
| W2 | New UI reuses existing components; a new pattern is proposed first | CLAUDE.md:25 | TEXT | none | nobody | |
| W3 | Framework-bug protocol (writer and reader file:line) | CLAUDE.md:38-65 | TEXT | Protocol file `framework-bug-surface.protocol` exists | nobody | |
| W4 | Adoption contracts are advisory text in agent prompts | CLAUDE.md:34 | DELIVERED (orchestrated prompts only) | Constraints are added in the orchestration prompt build (~`orchestration.ts:930-945`) | model, if orchestrated | |
| W5 | CLI output uses the `cli-output.ts` helpers | CLAUDE.md:12 | TEXT | none | nobody | Conflicts with G8 |
| W6 | Archetype agents call `propose_block` when X, and self-regulate | CLAUDE.md:67-104 | TEXT (the consequence is CHECKED-block via G24) | none | nobody | |
| W7 | Symbol and aspect enforcement belongs to Rune when on the roster | CLAUDE.md:36 | CHECKED-warn (switched by roster) | `common.sh:207-223,711,876` | nobody | |

## 3. Per-agent principles

Plugin agent files are in `plugins/paradigm/agents/`; roster templates are in `packages/paradigm/templates/agents/`.

| id | Principle | Stated | Held | Evidence | Visible | Contradictions |
|---|---|---|---|---|---|---|
| AR1 | Orient with status, navigate, config and `.purpose` | architect.md:18-25 | TEXT | Impossible: no MCP tools in the allowlist | nobody | |
| AR2 | Run ripple for every symbol you plan to modify | architect.md:38-46 | TEXT | Impossible | nobody | |
| AR3 | Check wisdom, affected flows and fragility | architect.md:48-66,79-86 | TEXT | Impossible | nobody | |
| AR4 | Design gates before implementation | architect.md:68-77 | TEXT | `gates_for_route` impossible | nobody | |
| AR5 | File plan in sub-phases, with tests in sub-phase 3 | architect.md:97-106 | TEXT | none | nobody | Tests are planned last, after implementation |
| AR6 | Record decisions with `paradigm_wisdom` op `record` | architect.md:92 | TEXT | Impossible | nobody | |
| AR7 | Read-only | architect.md:7-9 | HOST | `disallowedTools` | — | |
| BU1 | Fresh context for each task | builder.md:18-24 | HOST (structural) | Each Agent call starts a fresh context | — | |
| BU2 | Navigate and check wisdom before coding | builder.md:26-35 | TEXT | Impossible | nobody | |
| BU3 | Write tests alongside the implementation | builder.md:41,77,117 | TEXT | Habit `test-new-components` checks only whether some path contains `.test.`, `.spec.`, `/tests/`, `/test/` or `__tests__`, and ignores its own `patterns` setting (`habits-loader.ts:723-737`). It is postflight (on demand) and its result "partial" never blocks | nobody | Builder writes the tests that check its own work (research §3) |
| BU4 | Update `.purpose` for every new component ("the stop hook WILL block") | builder.md:42,74,118 | CHECKED-block (on the parent) | `hooks.json` has no SubagentStop, so the builder itself is never blocked. Edits land in the parent session's ledger, and G5's weak check applies | model on the main thread | builder.md:118 is not true for the builder |
| BU5 | Logger, never `console.log` | builder.md:43,73,119 | TEXT | = G8 | nobody | |
| BU6 | Update `portal.yaml` for protected endpoints | builder.md:44,75 | CHECKED-warn (cannot fire here) | = G12 | nobody | |
| BU7 | After implementing: run tests, reindex, verify `.purpose` coverage | builder.md:129-133 | TEXT | Reindex is impossible. `purpose validate` checks the schema (`validatePurposeFile`), not coverage. Nothing checks that tests ran | nobody | The tool named does not do what the step says |
| BU8 | One task per context | builder.md:120 | TEXT | none | nobody | |
| RV1 | Orient with status, `.purpose`, portal and wisdom | reviewer.md:19-27 | TEXT | Impossible; no Bash either, so it cannot see the diff on its own | nobody | |
| RV2 | Two stages; Stage 1 must pass before Stage 2 | reviewer.md:15,29-63,129 | TEXT | No code parses review output. The delegation hook credits any non-empty response (`delegation.sh:34-39,91`). `checkSpecCompliance` in `compliance-checker.ts` has no caller | nobody | Restated differently in `role-prompts.ts:76-121` and in the review skill, which has no stage gate |
| RV3 | Stage 1 covers `.purpose`, gates, flow order, signals, aspects | reviewer.md:35-57 | TEXT | none | nobody | |
| RV4 | At least 3 categorised findings | reviewer.md:87-99,130 | TEXT | none | nobody | |
| RV5 | Check test coverage is adequate | reviewer.md:77-80 | TEXT | none | nobody | |
| RV6 | Read-only | reviewer.md:8-9 | HOST | `disallowedTools` | — | |
| SE1 | Orient with status, portal, navigate and wisdom | security.md:21-28 | TEXT | Impossible | nobody | |
| SE2 | Audit gate coverage for every route | security.md:40-54 | TEXT | none | nobody | |
| SE3 | Find routes missing from portal; call `gates_for_route` | security.md:56-66 | TEXT | Grep is possible; the MCP call is not | nobody | |
| SE4 | OWASP, auth-flow and data-handling audits | security.md:68-104 | TEXT | none | nobody | |
| SE5 | Never approve known critical or high issues | security.md:157 | TEXT | none | nobody | |
| SE6 | Read-only | security.md:8-9 | HOST | `disallowedTools` | — | |
| TE1 | Test targets come from `.purpose`; get fixtures from `paradigm_test_fixtures` | tester.md:18-25 | TEXT | Impossible; `paradigm_test_fixtures` is also on-demand (`families.ts:92`) | nobody | Expected answers come from what was built (research §3) |
| TE2 | Run existing tests and report | tester.md:29,74-90 | TEXT | none | nobody | |
| TE3 | Each gate tested allowed and refused; never skip gate routes | tester.md:31,57-61,117 | TEXT | Nothing measures gate test coverage | nobody | |
| TE4 | Flows run in order; signals are emitted | tester.md:32-33,63-72 | TEXT | none | nobody | |
| TE5 | Record results with `paradigm_history` op `validate` | tester.md:35,92-105 | TEXT | The op exists (`history.ts:239`) but the tester cannot call it | nobody | **Dead reference:** `role-prompts.ts:132,138` (orchestrated tester) says "Update health.yaml". No `health.yaml` exists or is read (also `agent-prompts.ts:213`, `team/types.ts:236,292`) |
| TE6 | Follow existing test patterns; one thing per test; test behaviour | tester.md:48,118,121-127 | TEXT | none | nobody | |
| TE7 | Do not modify implementation code | tester.md:116 | TEXT | Its tools include Edit and Write | nobody | |
| DS1 | Designer runs `ui-build-protocol` with a receipt | designer.agent:171; templates/skills/ui-build-protocol/SKILL.md | TEXT | The skill triggers only if the model matches its description. `skill-used.sh:18-22` records `pdg-*` names, and nothing reads the receipt | nobody | |
| DS2 | Agent identity, transferable patterns, notebook top 5 | `.agent` profiles | DELIVERED (orchestrated only) | `agent-loader.ts:584-640` and `orchestration.ts:~868-930`, only through `paradigm_orchestrate_inline` execute or `paradigm_agent` prompt | model, if orchestrated | |
| DS3 | `behaviors` key in agent profiles | `.agent` files | dead | `agent-audit.ts:33`: declared but read by nothing | — | |

## 4. Habits

The Stop hook runs `paradigm compliance-check`, which loads habits with the CLI loader: `core/habits/loader.ts` plus `seed-habits.json` (14 habits). The MCP tools `paradigm_pm` and `paradigm_habits` load `SEED_HABITS` from `habits-loader.ts:139-303` (16 habits). **The two seed lists differ.** Both share one evaluator in `habits-loader.ts`.

On the Stop path the context is: tools called `[]`, `loreRecorded:false`, symbols `[]`, `taskAddsRoutes:false`, and modified files from a whole-tree `git diff HEAD`, not scoped to the session (`compliance.ts:200-247`). Results go only to sentinel practice events; the hook reads nothing except the `.habits-blocking` file.

What each evaluator really tests (`habits-loader.ts`):
- **`tool-called`** (659-673): did any listed tool get called in this session; order is not checked.
- **`file-exists`** (675-689): ignores its patterns; passes on any `.purpose` or any path containing `.paradigm/`.
- **`file-modified`** (739-768): on-stop with severity `block`, a miss returns "partial", and blocking counts only "skipped" (598-600). **So it can never block.**
- **`lore-recorded`** (691-702).
- **`symbols-registered`** (704-712): no seed uses it.
- **`gates-declared`** (714-721).
- **`tests-exist`** (723-737): file-name substrings; ignores its patterns.
- **`git-clean`** (770-787): always "followed" on-stop; no seed uses it.
- **`commit-message-format`** (789-806): never receives a commit message.
- **`flow-coverage`** (808-822): never receives `hasFlowCoverage`.
- **`context-checked`** (824-836).
- **`aspect-anchored`** (838-850): never receives `aspectAnchorsValid`.

| id | Habit (seed list; trigger; severity; type) | Held | Note |
|---|---|---|---|
| H1 | explore-before-implement (both; preflight; advisory; tool-called) | CHECKED-on-demand | Only inside `paradigm_pm` preflight or `paradigm_habits` check |
| H2 | ripple-before-modify (both) | CHECKED-on-demand | same |
| H3 | check-fragility (both) | CHECKED-on-demand | same |
| H4 | wisdom-before-implement (both) | CHECKED-on-demand | same |
| H5 | verify-before-done (both; on-stop; warn, also set in habits.yaml:22-24) | CHECKED-nominal | Always "skipped" on Stop because no tools are passed; never seen |
| H6 | postflight-compliance (both; on-stop; advisory) | CHECKED-nominal | same |
| H7 | test-new-components (both; postflight; tests-exist) | CHECKED-on-demand | File-name proxy |
| H8 | purpose-coverage (both; postflight; warn; file-exists) | CHECKED-on-demand | Any `.paradigm/` path passes |
| H9 | record-lore-for-significant (both; on-stop; warn) | CHECKED-nominal | Always "skipped" at 3+ files, whether or not lore was recorded |
| H10 | gates-for-routes (both; postflight; gates-declared) | CHECKED-on-demand | `taskAddsRoutes` comes only from the caller |
| H11 | commit-message-symbols (CLI only; on-commit) | CHECKED-nominal | Can never fail; no git hook evaluates on-commit |
| H12 | flow-coverage-for-multi-component (CLI only; postflight) | CHECKED-on-demand (CLI `paradigm habits` only) | Not in the MCP seeds |
| H13 | context-session-awareness (CLI only; preflight) | CHECKED-on-demand (CLI only) | MCP preflight never sees it |
| H14 | aspect-anchors-valid (CLI only; postflight) | CHECKED-nominal | Its input is never supplied |
| H15 | confidence-on-decisions (MCP only; on-stop; advisory) | CHECKED-on-demand | Checks that the lore tool was called, not that a confidence was given |
| H16 | orchestration-required (MCP only; preflight; warn; tool-called) | CHECKED-on-demand | The real gate is Check 13 (G15) |
| H17 | agent-coverage-validated (MCP only; postflight) | CHECKED-on-demand | |
| H18 | hot-mode-incident (MCP only; on-stop; lore-recorded) | CHECKED-on-demand | |
| H19 | university-content-valid / university-onboarded (MCP; disabled) | dead | `habits-loader.ts:250-271` admits the tool is gone |
| H20 | sync-plugin-version (habits.yaml:3-21; on-stop; **block**; file-modified) | CHECKED-nominal | **Can never block.** It also does not depend on `package.json` having changed |
| H21 | release-version-bump (`.paradigm/habits/release-version-bump.habit`; on-stop; **block**) | CHECKED-nominal | Can never block; matches any path containing "package.json" |
| H22 | mem-a65205fd / mem-e1664d92 / mem-e8d2c803 (context-checked) | dead (disabled) | Rules kept as text |

## 5. Hooks

| id | Principle carried | Hook | Held | Output reaches | Blocks |
|---|---|---|---|---|---|
| K1 | Use `paradigm_navigate` before Glob or Grep | navigate-remind.sh | TEXT in effect | stderr with exit 0 (lines 75-82): model never; human only in verbose view, if at all. The `.paradigm/.nav-reminded` marker is never deleted by any script (only gitignored), so it fires roughly once per clone | no |
| K2 | Read the ledger slice (importers, traps, checks) on the first source edit; team reminder | team-gate.sh, PreToolUse Write/Edit | DELIVERED | stdout `additionalContext` JSON (lines 22-27, 353, 370). Slice also goes to subagents; the reminder only to the main thread; test files get no slice | no |
| K3 | Same, after a Bash command writes a source file | team-gate.sh PostToolUse Bash, plus precommit.sh baseline | DELIVERED (after the fact) | model | no |
| K4 | Delegation counts as orchestration | delegation.sh | CHECKED-block (feeds G15) | silent; writes a marker | via G15 only |
| K5 | Skill usage ledger | skill-used.sh | DERIVED telemetry | silent. Plugin skills (`paradigm:preflight` etc.) are not recorded (lines 19-22) | no |
| K6 | Fix hooks that time out | session-start.sh | DELIVERED | stdout to context (lines 112-115); also starts a fresh-clone reindex | no |
| K7 | Team directive on each prompt | prompt-gate.sh | dead | Retired no-op (lines 1-13); not in hooks.json | no |
| K8 | Learning data home and visibility (teach skill:41-56) | `.git/hooks/pre-commit` learning guard | CHECKED-block | the git error output | yes |
| K9 | Commit `Symbols:` to linked tasks | `.git/hooks/post-commit` | DERIVED | silent | no |

**`paradigm doctor`.** It is a human, on-demand check. Nothing runs it automatically except `paradigm shift` (`shift.ts:781`) and the `/paradigm:doctor` skill. Ledger rows are measurements that never fail (`doctor/index.ts:1655`). Its "Portal compliance" row has the same fixture problem as G16.

**CI.** No workflow runs `doctor`, `lint`, `compliance-check` or `purpose validate` on this repo. `paradigm-ci.yml` runs tests, coverage floors and typecheck; `paradigm-plugin-windows.yml:75` runs `generate-hooks --check`.

## 6. Skills and protocols

| id | Principle | Stated | Held | Note |
|---|---|---|---|---|
| S1 | Preflight: ripple, wisdom, fragility, gates, flows, habits | preflight/SKILL.md:26-90 | TEXT | Triggered only by description match or the user |
| S2 | Postflight: `pm` postflight, lore, reindex, learning pass | postflight/SKILL.md:12-259 | CHECKED-on-demand | `paradigm_pm` postflight writes `.habits-blocking`. Step 6 judges lore by modified files; Check 7 judges by today's folder (different rule) |
| S3 | Review: spec, logger, aspects, commit format | review/SKILL.md:23-78 | TEXT | A third wording of review, with no stage gate and no minimum findings |
| S4 | Record lore at the end of 3+ files | lore/SKILL.md:3 | TEXT (held by G20) | |
| S5 | Search protocols before implementing; record after 2+ new files | protocol/SKILL.md:13-78 | TEXT | 21 stale and 5 broken protocols; `validate` is on demand |
| S6 | Ripple before changing a core symbol | ripple/SKILL.md | TEXT | |
| S7 | Handoff at high context | handoff/SKILL.md | TEXT | |
| S8 | Teach: where a learning lives | teach/SKILL.md:41-56 | CHECKED-block (K8) | |
| S9 | Doctor | doctor/SKILL.md | CHECKED-on-demand | |
| S10 | Class / study-hall / forage: "never certifies; drills are not evidence" | those SKILL.md files | not examined | See the list at the end |

## 7. Tally (112 rows, by strongest mechanism)

| Mechanism | Rows |
|---|---|
| DERIVED | 4 |
| HOST | 4 |
| CHECKED-block | 8 (each blocks once per violation set) |
| CHECKED-warn, automatic (model never sees it on its own) | 8 |
| CHECKED-on-demand | 18 |
| CHECKED-nominal (constant, impossible or never fed) | 7 |
| DELIVERED | 7 |
| TEXT | 52 (30 of them are agent-definition rules) |
| dead or disabled | 3 |
| not examined | 1 |

## 8. What a team agent receives, and what checks it afterwards

**Launched directly with the Agent tool as `paradigm:<role>`:**
- Its `.md` body and nothing else from Paradigm. No notebook, no checklist, no profile.
- It cannot call any Paradigm MCP tool, because of the allowlists listed at the top.
- On its first source edit it gets the ledger slice, per subagent (`team-gate.sh:211-217`). It does not get the team reminder (line 205).

**Launched through `paradigm_orchestrate_inline` execute:**
- The prompt is built from `ROLE_PROMPTS[name]` (`orchestration.ts:991,2196`), whose wording differs from the `.md`. For example, the tester version says `health.yaml` and drops "What to Test".
- It adds profile enrichment and the top 5 notebook entries by provenance (`orchestration.ts:~868-930`; `agent-loader.ts:584-640`).
- The orchestrator tells the coordinator to launch with `nativeSubagentType = paradigm:<role>` (`orchestration.ts:1179,1224`). So the agent gets the `.md` system prompt and the role prompt at the same time.

**Roster agents with no plugin `.md`** (designer, qa, documentor, …) fall back to `general-purpose`. They receive only what the coordinator pastes in. The delegation hook does not credit `general-purpose` unless the agent is defined in `.claude/agents` or `~/.claude/agents` (`delegation.sh:77-88`).

**Afterwards:**
- PostToolUse Agent/Task only checks that the response is non-empty and records credit (`delegation.sh:34-39,90-111`).
- `hooks.json` has no SubagentStop hook.
- No code parses a reviewer's Stage 1/Stage 2 result, the minimum-3-findings rule, tester gate coverage, the designer's receipt, or any `paradigm_history` validate record.
- The only after-the-fact checks are the main thread's Stop checks on files in the session ledger.

## 9. Contradictions and dead references

1. The agents' protocols require Paradigm MCP tools that their `tools:` allowlists exclude (all five agents).
2. `builder.md:118` says the stop hook will block the builder. There is no SubagentStop hook, so only the parent is judged.
3. The logger rule ("NEVER `console.log`", CLAUDE.md:153) conflicts with CLAUDE.md:12. `checkCodeQuality` is unused outside its test, and `npm run lint` has no eslint config and no CI step.
4. CLAUDE.md:174 says the post-commit hook captures history; post-commit v4 writes none, and history is read from git.
5. Reviewer protocol has three different wordings: `reviewer.md`, `role-prompts.ts:76-121`, and `review/SKILL.md`. Tester has two: `tester.md` versus `role-prompts.ts:122-143`, which uses `health.yaml`.
6. `health.yaml` is a dead reference (`role-prompts.ts:132,138`; `agent-prompts.ts:213`; `team/types.ts:236,292`).
7. There are two habit seed lists (`seed-habits.json` with 14, MCP `SEED_HABITS` with 16) that disagree. Which habits run depends on the caller.
8. Both project "block" habits (`sync-plugin-version`, `release-version-bump`) can never block (`habits-loader.ts:748-757` with 598-600).
9. On the Stop path, `verify-before-done`, `postflight-compliance` and `record-lore-for-significant` always read "skipped" whatever the agent did, and nobody sees them.
10. The gates warning matches `checkGate/requireGate` string literals in `project-files.test.ts`, because the code scan does not exclude tests (`portal-compliance.ts:359-386`). It fires on every run that changes code. It is warn-level, so the model sees it only when another check blocks in the same turn.
11. The orchestration text says "call `paradigm_orchestrate_inline` plan" and "3+ files". The gate never checks that call, uses a magnitude score, and accepts any non-empty team-agent reply.
12. Check 3, the portal-for-routes check, can never fire in a repo that already has `portal.yaml`.
13. The navigate reminder goes to stderr with exit 0, and its marker is never cleared.
14. `builder.md:133` uses `paradigm_purpose` op `validate` to verify coverage, but that op checks the schema.
15. `paradigm_test_fixtures` is on-demand, and the tester cannot call it anyway.
16. `university-*` habits reference a removed tool; they are disabled.
17. `prompt-gate.sh` is retired but still shipped.
18. Agent profiles declare `behaviors`, which nothing reads.
19. Read from code, not run: a `.purpose` updated through the MCP tool that the Stop block message recommends does not count for Check 1 once the session has a Write/Edit ledger.

## 10. What I could not determine

- Whether Claude Code subagents load `CLAUDE.md`. If they do, the generated instructions reach team agents as text; if not, they don't.
- Exactly how much of exit-0 hook stderr the human sees: verbose or transcript view only, or never.
- Item 19 above: I inferred it from `stop.sh:91-101` and `common.sh:367,404`; I did not run it.
- What `~/.atelier/hooks/ui-gate.mjs` enforces. It is outside the repo and I did not read it.
- Cursor hooks; the Classroom, study-hall and forage evidence rules (only the doctor "Notebook founder tier" row was seen); and how `paradigm habits check` in the CLI builds its context.
- Whether `paradigm_orchestrate_inline` plan, rather than debrief or settlement, writes `.paradigm/.orchestrated`.
