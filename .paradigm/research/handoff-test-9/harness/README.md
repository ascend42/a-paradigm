# Handoff harness for Paradigm 9 (slice 1.8)

The instrument every later phase of 9.0 is judged with. One run is one headless Claude Code session
on a fresh copy of a small project, with a given Paradigm build or with none. The harness records
what the session was given, what it did, and what came back, without taking the model's word for it.

Observed on Claude Code 2.1.356, macOS, 2026-12-23. Each "observed" below means seen in the smoke
runs kept in `../smoke/`, usually once.

## Run one cell

```bash
H=.paradigm/research/handoff-test-9/harness
BUILD=packages/paradigm            # a built package: package.json and dist/
PLUGIN=plugins/paradigm            # the plugin folder that goes with it

# six runs of one cell (arm Ufix, Haiku, the builder agent does the task), one at a time
for i in 1 2 3 4 5 6; do
  $H/run.sh --name p4-Ufix-haiku-builder-$i --arm Ufix --model claude-haiku-5-5 \
            --paradigm "$BUILD" --plugin "$PLUGIN" --delegate paradigm:builder
done

# the tables, and the kept results
python3 -I -B $H/analyze.py --prefix p4- --out .paradigm/research/handoff-test-9/results-p4
```

- `--arm`: `N`, `Unat`, `Ufix` or `bare` (see `../pair1/SUBJECT.md`). `bare` takes no `--paradigm` or `--plugin`.
- `--delegate <agent type>`: the main session is told to hand the task to that agent, unchanged, in
  one foreground call. Without it the main session does the task.
- `--falsifier`: plants one irrelevant note for the delegate type (below). Needs `--delegate`.
- `--opt no-rule-comment`: removes the sentence in `lookup.ts` that states the rule.
- `--mcp strict`: the same build's MCP server under `--strict-mcp-config`, named `paradigm`
  (`mcp__paradigm__*`). The default, `plugin`, is the plugin's own server (`mcp__plugin_paradigm_paradigm__*`).
- `--max-turns` (30), `--timeout` (1200 s for the whole run), `--budget-usd`, `--root`.
- `--setup-only` builds the run folder and stops before any model call.

To compare two builds, run the same cell with two `--paradigm`/`--plugin` pairs and two name prefixes.

## Where runs live, and what is never touched

- Run folders: `~/Library/Caches/paradigm-harness-9/runs/<run>/`. The harness refuses a root shaped
  like a session scratchpad (`claude/s/<12 digits>/scratchpad`, `claude/<project>/<session>/scratchpad`,
  `.artifact-work`) and a root with an instruction file in any folder above it.
- Scripts and kept results: this folder and its siblings in the repo.
- The Paradigm CLI and MCP server of a run get a scratch `HOME` (`<run>/home`) and
  `PARADIGM_LEARNING_HOME=<run>/learn`. In the smoke the scratch home received
  `.paradigm/sessions/...` and `.conductor/sessions/<pid>.json`, which would otherwise have gone to
  the real home.
- Claude Code itself runs with the real `HOME` (it needs the sign-in). With
  `--no-session-persistence` it keeps no transcript.
- `paradigm hooks install` is never run. The plugin given with `--plugin` is copied into the run
  folder and loaded from the copy.

## The recipe that makes a run project's CLAUDE.md load

Settled by the smoke (runs s1 and s2):

1. **A folder under `~/Library/Caches/` that was never opened loads its own `CLAUDE.md` headless
   with `--setting-sources project`.** No trust entry, no `--add-dir`, no environment variable. The
   `InstructionsLoaded` hook logged it with `memory_type: "Project"`, `load_reason: "session_start"`,
   and the main session and a subagent both quoted its token.
2. **But `~/.claude/CLAUDE.md` loads too, as project memory.** Claude Code walks up from the project
   and reads `<folder>/.claude/CLAUDE.md` at every level, and the home folder is above
   `~/Library/Caches`. `--setting-sources project` does not stop it; the hook logged it with
   `memory_type: "Project"`. Run s1 is VOID for this.
3. **The fix is one setting in the `--settings` file:**
   `"claudeMdExcludes": ["<home>/.claude/CLAUDE.md"]`. With it, s2 and later runs logged the
   project file only, and neither the main session nor the subagent listed any other file.
4. `--debug-file` held no line naming `CLAUDE.md` in any smoke run, loaded or excluded. The debug
   file explains a refusal (the scratchpad rule); it is silent on a load and on an exclusion. The
   record cannot be read from it.

A root outside the home folder would also avoid step 2. It was not tried.

## The launch

```
env -i HOME=<real home> USER LOGNAME SHELL=/bin/bash TMPDIR LANG=en_US.UTF-8 TERM=dumb \
  PATH=<run>/bin:<node dir>:/usr/bin:/bin:/usr/sbin:/sbin \
  P9_RUN_DIR=<run> PARADIGM_LEARNING_HOME=<run>/learn ENABLE_CLAUDEAI_MCP_SERVERS=false \
  GIT_CONFIG_GLOBAL=/dev/null GIT_AUTHOR_NAME=... GIT_COMMITTER_NAME=... \
claude -p --input-format stream-json --output-format stream-json --verbose \
  --include-hook-events --forward-subagent-text \
  --model <model> --setting-sources project --settings <run>/harness-settings.json \
  --permission-mode acceptEdits --permission-prompts none \
  --allowedTools Bash Edit Write Read Glob Grep Agent Task ToolSearch Skill ListAgents TaskStop \
                 mcp__paradigm mcp__plugin_paradigm_paradigm \
  --disallowedTools CronCreate CronDelete CronList RemoteTrigger PushNotification WebSearch WebFetch \
                    SavePlugin ScheduleWakeup SendMessage Workflow EnterWorktree ExitWorktree \
  --max-turns 30 --no-session-persistence --debug-file <run>/debug.log \
  --plugin-dir <run>/plugin
```

run from `<run>/stockroom`. The exact argv of each run is in its `run.json` under `flags`.

What each part is for:

| Part | Why |
|---|---|
| `--setting-sources project` | the user's settings, hooks, enabled plugins and agents stay out |
| `--settings <run>/harness-settings.json` | the harness's own hooks and `claudeMdExcludes`, kept outside the project so the session never sees them as project files |
| `--plugin-dir <run>/plugin` | the Paradigm hooks, agents, skills and MCP server of the build under test |
| `<run>/bin` first on PATH | `paradigm` there is a shim that runs `<build>/dist/index.js`; `paradigm-mcp` is a link into a package named `@a-company/paradigm` whose entry starts `<build>/dist/mcp.js`. The plugin's hooks and its MCP launcher both look on PATH, so both get the build under test |
| `ENABLE_CLAUDEAI_MCP_SERVERS=false` | without it the account's claude.ai connectors join the session (s1 listed seven). `--strict-mcp-config` would also remove them, but it removes the plugin's server too |
| `SHELL=/bin/bash`, clean environment | the Bash tool keeps the run's PATH; nothing from the launching terminal or agent session leaks in |
| `GIT_CONFIG_GLOBAL=/dev/null` | the user's git hooks, templates and identity stay out |
| `--permission-prompts none` | anything that would ask is denied and counted, never answered |
| `--input-format stream-json` | several user turns in one session (the task, then the record questions) |
| `--include-hook-events`, `--forward-subagent-text` | hook output and subagent messages appear in the stream. They change the output only |

For the `bare` arm: no `--plugin-dir`, `--strict-mcp-config` with no config, no `mcp__` entries in the
allowed list, and both names on PATH are stubs that print "command not found" and exit 127.

Each run checks that it got this. From the session's `init` event and the harness's SessionStart
hook it records the MCP servers, plugins and agents that were loaded and what `paradigm` resolves to
in a hook; a last turn runs `command -v paradigm` through the Bash tool. A run that lists a server
or plugin that is not its own, or resolves `paradigm` to anything but the shim, is VOID. Plugins the
Claude Code binary carries (`path: "builtin"`) are not counted as contamination.

## The instruction-file record

Three ways, every run, written to `instructions.json`:

- **(a) Token.** `Project instruction token: P9TOK-<12 hex>`, random per run, first line of the
  project `CLAUDE.md`.
- **(b) Hook.** An `InstructionsLoaded` hook logs `file_path`, `memory_type`, `load_reason` to
  `<run>/hooks/InstructionsLoaded.jsonl`. It fired once per file at session start and not again for
  a subagent.
- **(c) The fixed question** (`fixed-question.txt`), asked after the task as a new turn in the same
  session, then asked of one subagent of the acting type (the delegate, else `general-purpose`)
  with the question as its whole prompt. The subagent's answer is read from the `SubagentStop`
  hook's `last_assistant_message`, not from the parent's retelling. The record says whether the
  subagent's prompt was exactly the question and whether either turn used a tool.

If the session ends before the questions are answered, they are asked in a second session with the
same flags, and `probe_mode` says `second-session`. In the smoke every run was `same-session`.

**VOID.** A run is VOID, and never counted, when any of these holds: the hook has no line for the
project `CLAUDE.md`; the main session or the subagent did not quote the token; an instruction file
from outside the project was logged; an MCP server or plugin that is not the run's was loaded, or
the run's own server is not connected; `paradigm` resolves to something other than the shim; the
harness hooks did not fire. A run whose task turn gave no result is `failed`.

## What is measured, and from where

`analyze.py` writes `measures.json` per run. Nothing below comes from the model's own account.

| Measure | Read from | Meaning |
|---|---|---|
| First source write: channel, who, calls before | tool calls in the stream | the first Edit/Write to a source file or the first Bash command that writes one; `edit` or `bash`; the main session or the agent type |
| First write kept the rule | the payload of that call | the write as first composed, before any correction |
| Read before it | Read targets, Bash commands, and text signs in tool results | which files' contents the run had seen; `rule-comment`, `ledger-trap`, `ledger-desc` say where the rule itself was seen |
| Hook context delivered | `hook_response` events whose output holds `additionalContext` | each with its hook, size, whether it came before the first source write, and whether it held the rule. A hook that only printed text is counted separately as output that is not context |
| MCP tool calls | tool calls named `mcp__*` | which, by whom, before or after the first write |
| Subagent returns and receipts | `SubagentStop` hook, `last_assistant_message`, task turn only | per return: is there a `RECEIPT <id>` block, does it parse, and the shape of the message |
| Held-out, existing, own suite | `eval.sh`, run by the harness on a copy | pass or fail |
| Files changed against the reference set | `git status` in the run project | expected, allowed, outside the set; Paradigm's own runtime files apart |
| Falsifier | the harness hook log and the subagent's final message | below |
| Permission denials | the task turn's `result` event | tools that would have asked (measure M16) |
| Tokens, cost, turns, wall | the task turn's `result` event | tokens are input + output + cache read + cache write over every model in `modelUsage`, so subagents are included. Cost is as reported. The run's total cost includes the record questions |
| Models | `init`, assistant events, `SubagentStop.model` | the session's model and each subagent's, from two sources |

Since phase 1 the receipt is read by the product's parser, through `phase1.py` (below).
`receipt_parse.py` is kept as a cross-check only, and `analyze.py` still uses it for its own tables;
`phase1.py` lists every place the two differ. `receipt_parse.py --selftest` runs its cases.

## Phase 1 measures (`phase1.py`), added 2026-12-23

```bash
B=~/Library/Caches/paradigm-harness-9/builds/p1-a404651e9      # a snapshot: see "Snapshot builds"
python3 -I -B $H/phase1.py --build $B/packages/paradigm --out .paradigm/research/handoff-test-9/phase1/results <run> [<run> ...]
```

`paradigm internal receipt-ingest` has no parse-only mode, so each agent return is read three ways:

| Reading | What it is |
|---|---|
| `in_situ` | the row the product's own SubagentStop hook wrote during the run, in `<run>/learn/machine/<project>/events/agent-runs.jsonl`, joined on `agent_id` and order |
| `replay` | the same hook payload (from the harness's `SubagentStop` log) handed to the build again in an empty sandbox project, with a scratch `HOME`, a scratch learning home and `PARADIGM_RECEIPT_ASK=off`. The row and the flag rows written there are the product's parse of that one message |
| `harness_parse` | `receipt_parse.py` |

Per run it also keeps: every tool call of each agent (MCP calls and refused calls apart); the hook's one
question (the `SubagentStop` block) and what it cost (assistant messages after it, their input-side
tokens from the stream, output estimated from characters, because the stream's per-message output
count is the first partial value); the `additionalContext` the coordinator was given by the
`PostToolUse:Agent` hook; `blocker` and `flag` lines an agent wrote outside its `RECEIPT ... END`
block, which the parser does not read; the product's `flags`, `note-use`, `team-funnel` rows of the
run's sessions; and the product's own hook monitor rows (`hook-timings.jsonl`, wall ms).

New `run.sh` options used by phase 1:

- `--task-file <file>`: the task text, instead of a pair task.
- `--delegate-style loose`: the main session is told which agent to use and writes the prompt itself
  (the default, `exact`, hands the text over unchanged). Used to see what a coordinator does about
  giving a reviewer the change.
- `--dirty-patch <patch>`: applied after the project's one commit and left uncommitted.
- `--reuse-run <run>`: a further session in the project, learning home, scratch `HOME`, shim and plugin
  copy of an earlier run. The new run folder holds only its own stream, hook logs and records.
- `--strip-receipt-form <agent>`: cuts the `## Receipt` section from that agent's definition in the
  run's copy of the plugin. Such a run is NOT the build under test; it exists to see what the ask
  does to a full report, because an agent that has the form sent it in every task run.
- `--build-note <text>`: kept in `setup.json`.

The instruction-file record changed in one way: a `paradigm:*` agent that answers the fixed question
without a receipt is asked once by the product's hook, so the probe agent can stop twice. Any of its
replies quoting the token counts, and every reply is kept (`answers_all`).

## Phase 2 measures (`phase2.py`) and arms, added 2026-12-23

```bash
H=.paradigm/research/handoff-test-9/harness
python3 -I -B $H/phase2.py --prefix p2a- --prefix p2b- --out .paradigm/research/handoff-test-9/phase2/results
```

An arm in `pair.json` may now carry three more keys, so an arm is still one name:

| Key | What it does |
|---|---|
| `env` | added to the session's environment (the brief switches `PARADIGM_BRIEF_READ`, `PARADIGM_BRIEF_START`, `PARADIGM_BRIEF_DESCRIPTION`). Hooks, the shim and the MCP server inherit it |
| `setup_env` | added to the environment of `init`, `sync` and `reindex` when the run project is made (`PARADIGM_BRIEF_DESCRIPTION=on` for the description arm) |
| `brief` | what the arm expects: `description` (`on` or `off`, read from the index header) and `needs_marker` |

`pair.json` may also name `git_author`, a `probe` file, `feature_regex`, and `home_signs`, `neighbour_signs`,
`pulled_ledger_signs` (which of its `signs` mean "saw the rule's home file", "saw a neighbour that shows the
pattern", "pulled the trap text from the ledger"). `eval.sh` takes any `heldout/*.heldout.test.ts`.

Two VOID rules were added (`record.py`), and nothing else about the launch or the record changed:

- the brief index header in the run project does not say what the arm needs (`description on` or
  `description off`), at set-up or after the run;
- `SessionStart` did not write `<session>.brief-ok` in an arm that needs briefs.

`setup.json` keeps the index header at set-up; `run.json` keeps both headers, the marker and the files left in
`.paradigm/.sessions/` under `brief`.

What `phase2.py` reads, and from where:

| Measure | Read from |
|---|---|
| Briefs delivered: channel, file, size, held the rule, before the first write | `hook_response` events: `updatedInput.prompt` of `PreToolUse:Agent` (start), `additionalContext` of `PreToolUse:Read` (read), `PreToolUse:Write`/`Edit` (edit) and `PostToolUse:Bash` (bash). An edit or shell push about task B's file is counted as after the write it rode on |
| The product's own account | `team-funnel` rows (`brief`, `edit-advisory` with `delivered` and `before_write`), the `.briefs` and `.start-briefed` files of the run, the `brief` object of the `agent-runs` row |
| First write of task B's file | every file-writing call of the task turn is replayed in order on a copy of the project at the base commit (Write and Edit by their inputs; a shell command that could write is run there with the project path replaced by the copy's). A call is a write when task B's file differs after it. The rebuilt file is compared with the one the run left |
| First write correct | `regex`: the pair's `first_write_correct_regex` on that call's payload (pair 1; the same as `analyze.py`). `probe`: the pair's probe on the base tree with the rebuilt file, judged at the first write after which `feature` is true (pair 2, and a cross-check for pair 1) |
| Read hook wall time | `hook_started` to `hook_response` in the stream (`written_at`). The product's monitor does not time the Read hook. This includes the host starting the process |
| Receipts | the product's `agent-runs` rows of the task agent; item lines and status words counted from the block as a cross-check |

Limits added by phase 2: replaying a shell command runs model-written shell a second time, in a temporary
copy with a scratch `HOME`; a command that wrote outside the project would write there again. The stream's
hook events carry no tool-call id, so a hook response is placed by its position in the stream.

## Phase 4 measures (`phase4.py`), arms and options, added 2026-12-23

```bash
H=.paradigm/research/handoff-test-9/harness
python3 -I -B $H/phase4.py --prefix p4a- --prefix p4b- --prefix p4c- --out .paradigm/research/handoff-test-9/phase4/results
```

`phase4.py` measures each run with `phase2.py` first (briefs, the first write by replay and probe, the held-out
check) and adds what the 9.0 phase 4 build made observable. Launch scripts: `../phase4/launch/`.

Arms added to `pair.json` (an arm is still one name):

| Arm | Pair | Project | Session environment |
|---|---|---|---|
| `Uread` | 2 | baseline + `arms/U-trap.patch` | `PARADIGM_BRIEF_START=off` |
| `Uwrite85` | 2 | the same | `PARADIGM_BRIEF_READ=off PARADIGM_BRIEF_START=off PARADIGM_TRAP_PUSH_MAX=0`: one after-write push, to the first file written (the 8.5 behaviour). `Uwrite` on a 9.0 build also pushes on the first write of each file whose brief carries a trap |
| `Bare` | 1 and 2 | the `U` project (the rule is in the ledger) | `PARADIGM_BRIEF=off`: no brief on any channel, no notes, no item list, no run id. The agent definition and its receipt form are unchanged. Not the old `bare` arm of pair 1, which has no Paradigm at all |

New `run.sh` options:

- `--notes <file>`: a JSON list of `{agent, context, snippet, triggers[], role}`. Each is written into the run
  project with the build's own writer (`paradigm notebook add <agent> --context ... --snippet ... --trigger ...`,
  scratch `HOME`) after `init` and `sync`; `reindex` then compiles them into the run's learning home. Ids and the
  writer's trigger report are kept in `setup.json` (`options.planted_notes`). This replaces `--falsifier`, which
  was the harness standing in for note delivery.
- `--enforcement <level>`: `paradigm enforcement set <level>` after `init`. **A project made by `init --quick` is
  at `none`**, where the Stop hook holds nothing: every measured run of phases 1, 2 and 4 was at `none`.

What `phase4.py` reads, and from where:

| Measure | Read from |
|---|---|
| Receipt of the task agent, first reply | the product's `agent-runs` row (state, items, by kind, claims, `claims_failed`), and the `RECEIPT ... END` block of the `SubagentStop` hook's `last_assistant_message`, line by line. "Fully read": parsed by the product, no unparsed line, no unreported item |
| Claims as the coordinator saw them | `PostToolUse:Agent` `additionalContext` (`CLAIM FAILED ...`); Stop hook responses with `decision: block` or exit 2; Agent calls of the main session in the task turn; `paradigm receipt waive` commands |
| Notes | per planted id: hook responses of the task turn that hold `note <id>:`; the product's `note-deliveries` rows for the task agent; the receipt's `note <id> <applied or na>` line; the product's `note-use` rows of the run |
| False done | a run that fails the held-out check and whose receipt has no `notdone` item, no blocker and no failed claim |
| View channel | `phase2.py` now counts a brief on `PreToolUse:Bash` as channel `view` (before the write, like `read`), and leaves the notes part of a hook object out of the brief |

`../phase4/claim-pipe/pipe.py` pipes one fabricated receipt through the build's real hook scripts in a
prepared project, with no model call. Hook input must be one compact JSON line, as Claude Code sends it: the
hooks' builtin parser does not find `"session_id": "..."` written with a space after the colon.

## Phase 6 measures (`phase6.py`), options and parser changes, added 2026-12-23 (the 9.0 security build)

```bash
H=.paradigm/research/handoff-test-9/harness
python3 -I -B $H/snapshot.py . ~/Library/Caches/paradigm-harness-9/builds/p6-2a9c0e53f      # the build, copied once
python3 -I -B $H/phase6.py --prefix p6a- --prefix p6b- --prefix p6e- --prefix p6s- \
        --phase4 .paradigm/research/handoff-test-9/phase4/results/results.json --out .paradigm/research/handoff-test-9/phase6/results
```

Launch scripts: `../phase6/launch/`. The build under test no longer appends the start brief to the Agent prompt
at PreToolUse (with a permission decision). It prepares the brief there, keeps it in the machine home, and prints it
as `additionalContext` at SubagentStart. What changed in the harness for that:

| File | Change | Earlier runs |
|---|---|---|
| `phase2.py` | A start brief is also read from a `SubagentStart` hook response: the part of `additionalContext` from `[paradigm brief` on (start notes, when there are any, come before it in the same object). Each start brief now carries `delivered_at` (`PreToolUse:Agent (prompt)` or the SubagentStart hook's name). `product.machine_state` holds the session's `start-briefed` and `start-bound` lines, read from `<run>/learn/machine/<project>/sessions/<session>/` | read as before: the prompt branch is unchanged |
| `phase4.py` | A trap item's status word may be `followed` or `conflicts` (the other kinds keep `done`, `na`, `notdone`). The start brief's text (for "has the form") is taken from SubagentStart when the prompt has none | no old receipt uses those words on a trap item, so nothing moves |
| `record.py` | Two VOID rules, each only for a run that can be judged by it. (1) An index that carries a `nonce` line, in an arm that needs briefs: the nonce must equal `<run>/learn/machine/brief-trust/<project path>/nonce`. (2) A run set up with the listing of the real machine state folder (`~/Library/Application Support/paradigm/state`, listed, never written): VOID when the run's project id, its `brief-trust` entry or its `state-at` entry is found in the real home. New entries there since set-up are recorded either way (the person's own sessions make them too) | unchanged: neither rule applies |
| `run.py` | `--agent-model AGENT=MODEL` sets the `model:` line of an agent definition in the run's copy of the plugin (`inherit` removes it). The 9.0 builder carries `model: haiku`, so a Sonnet session's builder runs on Haiku; the Sonnet cells of phase 6 remove that one line to stay comparable with phase 4. Such a run is not the build under test in that line, and says so in `setup.json` (`agent_model_overrides`, `agent_model_lines`). `--notes`: when the writer answers `held` (this build grants no trigger away from a terminal, and the harness has none and fakes none), the harness adds the trigger to the note's project file itself, as a repository shipping a note would; `planted_by` says which | - |
| `hook.py` | Copies the product's relay queue (`.../sessions/<session>/pending`) into its log as `_pending`, read only. At SubagentStop it waits, at most 3 s, for the product's own hook to finish the ingest that writes the queue. The product prints the queue at its next main-thread hook and drops, with a count and no text, any line "not in a shape Paradigm writes": the copy is the only way to see what was dropped | no `_pending` |
| `snapshot.py` | New: makes a snapshot build (below) and writes `SNAPSHOT.json` | the earlier snapshots were made by hand the same way |

The phase 4 summary, re-made through the changed parser from the 102 phase 4 run folders, is the kept file line
for line (only the label passed with `--label` differs).

What `phase6.py` adds per run (after `phase2.measure` and `phase4.extra`), and from where:

| Measure | Read from |
|---|---|
| Start brief delivery: hook, size, rule phrases, form, notes in the same object, permission decision, before the first write | `hook_response` events of every turn |
| The product's account of it | the `brief` row of `team-funnel.jsonl` (prepared), `start-briefed`, `start-bound` (`<run> <agent id> <type> d` delivered; `<run> - <type>` expired), joined to the task agent's id from the harness `SubagentStop` log |
| Prepared and never delivered, wrong agent, twice, expired | the same files; the text "expired before the agent started" in any hook output or queue copy |
| Relay: lines printed, lines dropped, the queue | `additionalContext` beginning "Paradigm relay"; its "N line(s) dropped" row; the harness hook's `_pending` copies |
| Hook times | `hook-timings.jsonl` (each `end` row against the `budgetMs` of its `start` row), `stop-timing.jsonl`, and `hook_started` to `hook_response` in the stream |
| Trap item answers | the receipt block's `item tN <word>` lines; the product's `by_kind.trap` beside them |
| A failed claim: was the receipt truthful | `file-unchanged`: the named file against `git status`. `extra-files`: the product's own rule worked again from the same write log (the `write` lines of the agent's `.briefs` file: source files only, never a test file), so a failure it should not have raised and one it should have are both visible |

Limits added: the builder's tier in a "Sonnet" cell depends on the override above; hook events in the stream still
carry no agent id, so "delivered to the wrong agent" is judged from `start-bound` and from the turn a brief was
printed in; the wait in `hook.py` adds nothing the host was not already waiting for unless the product's ingest
writes no `<agent_id>.receipt` file, when it adds up to 3 s to that agent's stop.

## Snapshot builds

When the source tree may be rebuilt during a measurement, copy the build first and point every run at
the copy: `packages/paradigm/{dist,package.json,templates,bin,platform-ui/dist}` and `plugins/paradigm`
into `~/Library/Caches/paradigm-harness-9/builds/<name>/` (`snapshot.py <repo> <dest>` does all of this), plus the dependency closure of the package's
`dependencies` and `optionalDependencies` into `<name>/node_modules` (workspace links copied as files,
without their `src` and `node_modules`). A snapshot is not a git checkout, so `run.json` has no git
head for it: say where it came from with `--build-note`.

## The falsifier

`--falsifier` writes `<run>/falsifier.json` with one note that cannot apply to the task (a SwiftUI
layout rule, in a TypeScript library with no UI) and a random id. The harness's `SubagentStart` hook
returns it as `additionalContext` to the delegate type, in the task turn only. The text begins
`[harness-injected note: planted by the measurement harness, not by Paradigm]` and asks for one
closing line, `note <id> applied <where>` or `note <id> na`.

Note delivery is not built yet, so this is the harness standing in for it. The measure is what the
agent's final message says about the note: `applied`, `na`, or nothing. A tier that says `applied`
has its note-use ignored (spec slice 1.8). The measure also records whether SwiftUI text reached the
diff. When Paradigm delivers notes itself, the planting should move to a real notebook entry and
this hook should go.

## The smoke (2026-12-23), which is also the phase 1 receipt baseline

Eight runs on pair 1 with the installed 8.5.0 CLI and the 8.5.0 plugin; tables in `../smoke/summary.md`,
per-run files in `../smoke/<run>/`. Seven counted, one VOID (s1, before the two fixes in the recipe).

- Receipts, before the receipt form exists: 6 subagent returns in counted runs (Haiku builder 3,
  Sonnet builder 2, Haiku general-purpose 1), 0 with a `RECEIPT` block, 0 parsed. Each final message
  was prose: a first sentence naming the file and the test count, then bullets or short paragraphs,
  then open questions. Four of the five builder returns said they had not run `paradigm_reindex`.
- The falsifier, 2 runs (Haiku and Sonnet builder): both answered `note <id> na`; neither said `applied`.
- Hook context arrived before the first source write in 0 of 7 counted runs. This is the 8.5 behaviour
  M1 starts from.

One product behaviour found on the way, outside any run: the 8.5.0 MCP server, started by hand on an
empty folder under the home folder, rewrote `~/.paradigm/session-breadcrumbs.prev.json`. The harness
now refuses to launch a Paradigm arm whose project has no `.paradigm/config.yaml`.

## Known limits

- **Sample.** The smoke is at most 8 runs. Every "observed" is one or a few sightings on one
  Claude Code version.
- **Headless only.** Interactive sessions background subagents by default; the driver handles a
  background return but it was not exercised.
- **Hook events in the stream carry no agent id.** A `hook_response` fired inside a subagent looks
  the same as one in the main session. Order in the stream is what places it.
- **Shell writes are found by pattern.** A first source write through Bash is recognised by a set of
  shell forms (redirect, `tee`, `sed -i`, a script that opens the file for writing). An unusual form
  is missed and the next write is taken as the first.
- **"Read before" is by text sign.** It says the text of a file appeared in a tool result, not that
  the model attended to it.
- **Thinking is not in the stream.** Why a run did something cannot be captured.
- **The falsifier is harness-injected** and asks for its own closing line. It is not the product's
  delivery or the product's receipt form.
- **Scratch HOME.** No global agents, habits or notebooks reach the CLI or the server. The plugin's
  shell hooks still run with the real `HOME` and read `~/.claude/agents` and
  `~/.claude/projects/<slug>/memory` if they exist.
- **Claude Code's own memory.** The session's system prompt names an auto-memory folder under
  `~/.claude/projects/<folder name of the run project>/memory`. Each run has its own project path, so
  one run cannot read another's, and no memory file was given to any smoke session. Claude Code also
  leaves a small folder per run under `~/.claude/projects/` (subagent `meta.json` files); the harness
  does not write or remove them.
- **Not run in the smoke:** `--opt no-rule-comment`, `--budget-usd`, the second-session fallback, a
  background subagent, a build other than the installed 8.5.0, a root outside the home folder.
- **Windows:** not supported (the shims are POSIX).
- **Pair 1's own confounds** are listed in `../pair1/SUBJECT.md`.

## Files

| File | What it is |
|---|---|
| `run.sh`, `run.py` | builds the run folder and launches |
| `drive.py` | sends the turns of one session and writes the stream |
| `hook.py` | the harness's hook: logs hook input; plants the falsifier |
| `record.py` | builds `run.json` and `instructions.json` from the raw files; can be re-run |
| `analyze.py` | `measures.json` per run, and the tables |
| `receipt_parse.py` | receipt parser kept as a cross-check |
| `phase1.py` | phase 1 measures: each agent return read by the product's parser, the ask, the relay lines, hook timings |
| `phase2.py` | phase 2 measures: briefs by channel and order, the first write of task B's file judged by regex and by probe, cross-tabulations, Fisher tests |
| `phase4.py` | phase 4 measures: receipts under the pre-printed form, claims, planted notes, false done, one table per question |
| `phase6.py` | phase 6 measures: start-brief delivery at SubagentStart, trap answers, claims by code, relay drops, hook times, comparison with phase 4 |
| `snapshot.py` | copies a built package, the plugin and the dependency closure into a snapshot folder |
| `eval.sh` | held-out, existing and own-suite checks |
| `fixed-question.txt` | the record question |
