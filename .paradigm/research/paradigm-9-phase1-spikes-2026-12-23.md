# Paradigm 9.0 phase 1 spikes: results

All seven behaviour spikes have an observed answer, with one gap: I could not show a scratch project's own `CLAUDE.md` loading natively, because every folder I was allowed to use sits under a session scratchpad path and Claude Code refuses instruction files there. That refusal is also the cause of the 5d finding; it is not trust.

- **Setup:** Claude Code 2.1.356, headless `-p`, `--setting-sources project`, `--output-format stream-json --verbose --include-hook-events`, `< /dev/null`. Model `claude-haiku-5-5`, except r12 where the session ran on `claude-sonnet-5-5`.
- **Sample size:** 20 of 25 runs, mostly one run per claim. Treat each OBSERVED as "seen once on this version".
- **Evidence root:** `/private/tmp/claude-501/s/708707677803/scratchpad/p9-spikes/runs/<run>/` holds `meta.txt`, `stream.jsonl`, `stderr.txt` and `hook-<Event>[-<Tool>].jsonl` (full hook stdin per call).

## Results table

| Spike | Question | Answer | Status | Evidence |
|---|---|---|---|---|
| a | Exact `mcp__paradigm__<tool>` in `tools:` | Works; subagent called it | OBSERVED | r03-a-project, `[sub] TOOL_USE mcp__paradigm__probe_ping` then `PONG from project` |
| a | Exact `mcp__plugin_paradigm_paradigm__<tool>` (real plugin via `--plugin-dir`) | Works, from a project agent and from a plugin-shipped agent | OBSERVED | r04-a-plugin (a-exact: `PONG from plugin`); r18-plugin-agent (`paradigm:p-agent` called both servers) |
| a | Wildcard `mcp__paradigm__*` | Works; both tools called | OBSERVED | r03, a-star |
| a | Server-level `mcp__paradigm` in `tools:` | Works; both tools called. Docs say the bare form fails only for server names containing `__` | OBSERVED / READ | r03, a-server; sub-agents.md "mcp__reports__v2" |
| a | `mcp__plugin_paradigm_paradigm__*` | Works; gives only the plugin server's tools | OBSERVED | r04, a-pstar |
| a | List names a tool that does not exist | Silently ignored if another entry resolves. So one list can carry both server names | OBSERVED | r03 a-exact (project server only): ran, and reported Read + `mcp__paradigm__probe_ping` |
| a | Every entry unresolvable | Launch fails: "Agent 'a-missing' would be spawned with zero tools — refusing. Its tools list resolved to nothing: unrecognized [mcp__paradigm__does_not_exist]" | OBSERVED | r03, `task_updated status failed` |
| a | Omit `tools:`, only `disallowedTools: Write, Edit` | Gets all MCP tools from both servers, but deferred behind ToolSearch. The explicit-list agents had them loaded directly and had no ToolSearch | OBSERVED (tool list is self-report; the calls are observed) | r03 and r04, a-disallow: `ToolSearch select:` then the calls |
| a | Does `--strict-mcp-config` keep a plugin's MCP server | No, the plugin server is dropped | OBSERVED | r01 init `mcp_servers` lists only `paradigm`; r04 without strict lists `plugin:paradigm:paradigm` too |
| b | PreToolUse(Agent) input carries prompt and `subagent_type` | Yes: `tool_input` has `description`, `prompt`, `subagent_type`, `run_in_background`. Hook `tool_name` is `Agent` (init tool list calls it `Task`). Plugin agents appear as `paradigm:p-agent` | OBSERVED | r05-bcd/hook-PreToolUse-Agent.jsonl; r18 |
| b | Can the hook change the prompt | Yes, `hookSpecificOutput.updatedInput` (whole input object). Subagent quoted the appended token; foreground, background and plugin agent | OBSERVED | r05: `task_started.prompt` ends "BRIEFTOK-PRE-5521" and both subagents quote it; r18 |
| b | Does the parent see the change | Not in its own tool call, which keeps the original prompt. The changed prompt appears in `PostToolUse.tool_response.prompt` | OBSERVED | r05 stream and hook-PostToolUse-Agent.jsonl |
| b | Permission flow, default mode | No prompt, no denial, with or without `permissionDecision` | OBSERVED | r05 (`denials=[]`), r18 with `allow` |
| b | Permission flow, auto mode | `updatedInput` alone adds a classifier review (about 0.6 s), then ran. With `permissionDecision: "allow"` there is no review. Unchanged Agent calls get none. Docs say auto mode can deny a changed call that has no decision | OBSERVED (1 run each) / READ | r15: 2 `permission_check_status` events; r20: 0; r16, r17: 0 |
| c | Hook at subagent start | `SubagentStart` exists. stdin: `session_id`, `transcript_path` (parent's), `cwd`, `prompt_id`, `agent_id`, `agent_type`. No `model`, `permission_mode` or prompt | OBSERVED | r05/hook-SubagentStart.jsonl |
| c | Does its `additionalContext` reach the subagent | Yes, foreground, background and plugin agent. The parent does not see it | OBSERVED | r05: both quote "STARTTOK-8842"; r18 |
| c | Fires for an agent that fails to launch | Yes: 5 starts, 4 stops | OBSERVED | r03 |
| c | Subagent transcript or meta file at start | Neither exists yet | OBSERVED | r07/hook-subagent-checks.jsonl |
| d | `SubagentStop` for Agent-tool agents, incl. background | Fires for both | OBSERVED | r05, r07 |
| d | SubagentStop stdin | Common fields plus `agent_id`, `agent_type`, `model` (the subagent's), `effort`, `context_window`, `permission_mode`, `stop_hook_active`, `agent_transcript_path`, `last_assistant_message`, `background_tasks`, `session_crons` | OBSERVED | r05/hook-SubagentStop.jsonl |
| d | Read the last message reliably | `last_assistant_message` held the final text every time. The transcript file matched in 6 of 6 default-mode firings, but in auto mode it has no final text block (report is a tool call). Docs say the transcript can lag | OBSERVED / READ | r07 checks: `transcript_last_equals_field: true` x6; r15: `transcript_last_text: null` |
| d | Exit 2 or `decision: block` | Subagent gets "Stop hook feedback: <text>" and continues. Blocked 8 times in a row with no cap; `stop_hook_active` true from the second firing. Same for background. `additionalContext` alone also continues it once | OBSERVED | r06 (8 blocks), r07 (JSON block), r12 (STOPTOK) |
| d | What the parent sees | Only the subagent's last message after all continuations. In r06 the original "DONE" was replaced by "RECEIPT-OK-8 ...". No hook text reaches the parent | OBSERVED | r06, r12 |
| d | PostToolUse(Agent) `tool_response`, foreground | The reply: `status: completed`, `content[].text`, `agentId`, `agentType`, `resolvedModel`, `toolsUsed`, usage, `prompt` | OBSERVED | r03/hook-PostToolUse-Agent.jsonl |
| d | PostToolUse(Agent) `tool_response`, background | The launch acknowledgement only, fired at launch: `isAsync`, `status: async_launched`, `agentId`, `description`, `resolvedModel`, `prompt`, `outputFile` | OBSERVED | r05, 06:10:12 (agent stopped 06:10:16) |
| d | How a background reply reaches the parent | As a new turn. `UserPromptSubmit` fires with `prompt` = `<task-notification>` containing `<result>` (full reply) and `<tool-use-id>`. `-p` emits a second `result` event | OBSERVED | r05/hook-UserPromptSubmit.jsonl line 2 |
| d | Context to the parent from these hooks | PostToolUse(Agent) `additionalContext` reached the parent. SubagentStop context goes to the subagent only | OBSERVED | r05: parent quotes "POSTTOK-3310" |
| d | Auto mode | Subagent reports through a `SubagentHandback` tool call. `last_assistant_message` still held the report (docs say otherwise). PostToolUse(Agent) `content` is a pointer note; the report is in undocumented `tool_response.handbackReport.text` and in PreToolUse/PostToolUse(SubagentHandback) `tool_input.message` | OBSERVED | r15 hook logs |
| d | Auto mode, SubagentStop block | Hand-back returns "Your report wasn't delivered because a SubagentStop hook blocked it" and the agent calls again. One agent complied; the other re-sent "DONE" unchanged | OBSERVED | r16 |
| d | Auto mode, deny on PreToolUse(SubagentHandback) | Agent refused the receipt line ("not part of the task instructions"). After 4 denials it ended; parent got "The subagent ended without delivering a report through SubagentHandback" | OBSERVED | r17 |
| e | PreToolUse(Read) `additionalContext` before the next action | Yes. It arrives with the read result as "PreToolUse:Read hook additional context" and the model quoted it in its next message | OBSERVED | r08-e-read-ctx |
| e | Fires in subagents with `agent_id` / `agent_type` | Yes, with the subagent's `model` | OBSERVED | r08/hook-PreToolUse-Read.jsonl line 2 |
| e | Path form | Always absolute, even when the model passed `files/note.txt` | OBSERVED | r08 line 1 against the stream's tool_use |
| e | Added wall time per Read | Node hook: about 66 ms per call (mean 66.2, median 73, n=20). Grepping a 500-line index: 68.6 ms, no measurable difference. In-process work under 1 ms; the cost is starting node. Baseline Read 11 ms; with pre and post node hooks 122 ms | OBSERVED | r09, r10, r11 via `bin/timing.js`, `bin/timing2.js` |
| e | A shell hook instead | 4 ms (string test) and 6 ms (grep) per call, standalone | OBSERVED outside Claude Code only | loop in my session, 20 calls each |
| e | Same mechanism on Write | Context arrives after the write has run (`out1.txt` written without the note). A `deny` with the note as reason reached the model first; it retried with the token | OBSERVED | r19-write-note; `proj/files/out1.txt`, `out2.txt` |
| f | Model in hook stdin | Yes, full id in `model` on PreToolUse, PostToolUse, Stop, SubagentStop; inside a subagent it is the subagent's. Also `effort.level` and `context_window`. Absent on SessionStart, UserPromptSubmit, SubagentStart, SessionEnd, InstructionsLoaded. PreToolUse(Agent) carries the parent's model | OBSERVED | r12-f-model hook logs |
| f | `model: haiku` under a Sonnet session | Ran on `claude-haiku-5-5` | OBSERVED | r12: `[sub] ASSISTANT(claude-haiku-5-5)`; `resolvedModel` |
| f | `model: inherit`, and omitted | Both ran on `claude-sonnet-5-5` | OBSERVED | r12 |
| f | Other sources | Sidecar `subagents/agent-<id>.meta.json` has `agentType`, `model`, `requestShape`; present at stop, not at start. Hook env has `CLAUDE_EFFORT`, no model variable | OBSERVED | r07, r12 checks |
| g | Repeat 5d | Reproduced: session answered NONE; no `InstructionsLoaded` event | OBSERVED | r01-baseline |
| g | Cause | Path rule. Debug log: "[CLAUDE.md] not loading .../proj/CLAUDE.md: it, or what it links to, is in a session's scratchpad, a folder laid out like one (claude/<project>/<session id>/scratchpad or claude/s/<12 digits>/scratchpad), or a folder named .artifact-work. To load it, move it out of that folder." | OBSERVED | runs/r02-debug.log line 49 |
| g | Trust, tracked vs untracked, `--setting-sources` | Not the cause here: file was committed, sources were `project`, and the log names the path. `-p` skips the trust dialog. Trust was not separately tested | OBSERVED (cause) / READ (trust) | r02; `claude --help` |
| g | `--append-system-prompt-file` | Main session only. A custom and a general-purpose subagent both lacked it | OBSERVED | r05 |
| g | `--add-dir` + `CLAUDE_CODE_ADDITIONAL_DIRECTORIES_CLAUDE_MD=1` | Loads that folder's `CLAUDE.md` headless, for main and both subagents | OBSERVED | r13-g-adddir |
| g | SessionStart + SubagentStart hooks delivering the file | Works inside a scratchpad: main and both subagents named the path and quoted `CLAUDEMDTOK-ZEBRA-4417` | OBSERVED | r14-g-inject |
| g | `InstructionsLoaded` | Exists, fires headless: `file_path`, `memory_type: "Project"`, `load_reason: "session_start"`. Fired once for the session, not again per subagent, though subagents had the file. Not shown in stream-json hook events | OBSERVED | r13/hook-InstructionsLoaded.jsonl (1 line) |
| h | Hook types that return context without a process | Five types: `command`, `http`, `mcp_tool`, `prompt`, `agent`. `mcp_tool` calls a tool on a connected server (`server`, `tool`, `input` with `${tool_input.file_path}` substitution; plugin server named `plugin:<plugin>:<server>`); the tool returns one text item holding the hook JSON. Allowed on PreToolUse, PostToolUse, SubagentStart, SubagentStop, UserPromptSubmit. Skipped on SessionStart at launch and on Setup | READ only | docs/hooks.md "MCP tool hook fields", "Prompt-based hooks" |

## What it means for the design

**(a) Allowlists.**
- An agent definition can list both `mcp__paradigm__X` and `mcp__plugin_paradigm_paradigm__X`; whichever server is absent is ignored.
- The only failure is a list where nothing resolves, so keep one built-in such as `Read` in every list.
- `disallowedTools`-only agents get everything but must discover MCP tools through ToolSearch. A tool the agent must call should be listed explicitly so it is loaded up front.
- A harness that uses `--strict-mcp-config` loses the plugin's server.

**(b) Brief delivery through PreToolUse(Agent).**
- This works and is the one place that sees both `subagent_type` and the prompt.
- Return `permissionDecision: "allow"` with `updatedInput`. Without it, auto mode adds a classifier review that the docs say can deny.
- The parent never sees the brief in its own call, so the brief should say it was added by the harness.
- In r16 and r17 the agents refused receipt lines that were "not part of the task instructions"; a requirement placed in the brief becomes part of the task prompt. I did not test whether that changes compliance.

**(c) SubagentStart.**
- This is the second delivery channel and the only one reaching agents whose prompt the hook did not rewrite.
- It knows only `agent_id` and `agent_type`, not the task or the model. Use it for per-agent-type standing material and PreToolUse(Agent) for the per-task brief.

**(d) Where a receipt is read.**
- Read it at `SubagentStop` from `last_assistant_message`. It is the only event that fires at the end for both foreground and background agents with the reply in it.
- In auto mode, also match PreToolUse on `SubagentHandback` and read `tool_input.message`.
- Do not parse the transcript file for it; in auto mode it has no final text block.
- PostToolUse(Agent) is good only for foreground agents and is the only one of these hooks that can add context for the parent.
- For background agents the parent-side hook is `UserPromptSubmit` on a `<task-notification>` prompt.
- A block replaces the report the parent receives, so the block text must ask for the full report again. Enforcement needs its own retry cap, since none was seen in 8 blocks.
- A SubagentStop block is the gate to use. Denying the hand-back tool lost the report entirely in r17.

**(e) Notes and the ledger slice before the write.**
- PreToolUse(Read) context arrives with the read result, so anything attached to a read is in context before a later edit of that file. It works inside subagents and the path is absolute.
- Context on PreToolUse(Write) arrives too late. To put a note in front of a write that had no prior read, deny once with the note as the reason.
- Per-call cost is the interpreter start (about 66 ms for node, single digits for sh), not the index lookup. A shell hook, or an `mcp_tool` hook against the already-running Paradigm server, avoids it. The `mcp_tool` route is READ only.

**(f) Knowing the tier.**
- A hook inside the subagent (any PreToolUse or PostToolUse, and SubagentStop) gets the exact model id.
- At brief time the hook only knows the parent's model and the agent type. It must read `model:` from the agent definition and treat `inherit` or missing as the parent's model, which matched what ran in r12.
- `tool_input.model` can override per call. I did not see it set.

**(g) Harness recipe.**
1. Create the scratch project outside any path shaped like `claude/s/<12 digits>/scratchpad`, `claude/<project>/<session id>/scratchpad` or `.artifact-work`. This follows from the debug message; I could not test it from where I was allowed to work.
2. If it must live in a scratchpad, deliver the file with a SessionStart hook and a SubagentStart hook (r14), or `--append-system-prompt-file` for the main session plus the SubagentStart hook.
3. Per-run check, all three parts:
   - Put a unique token in the project `CLAUDE.md`.
   - Log `InstructionsLoaded` and require a line with that `file_path` (native load only).
   - Ask the fixed no-tools question of the main session and of one subagent, and require the token in both answers. The question text is in `/private/tmp/claude-501/s/708707677803/scratchpad/p9-spikes/bin/fixed-question.txt`.
4. Add `--debug-file` and grep for `[CLAUDE.md] not loading` to get the reason when it fails.

The 5d scratch folder was very likely refused by the same path rule, so both handoff tests ran without project instructions for that reason.

## Exact hook stdin (pasted in full)

PreToolUse(Agent), r05-bcd/hook-PreToolUse-Agent.jsonl line 1:
```json
{"session_id":"f04d6b99-96b7-40ef-83b0-4734da3e9827","transcript_path":"~/.claude/projects/-private-tmp-claude-501-s-708707677803-scratchpad-p9-spikes-proj/f04d6b99-96b7-40ef-83b0-4734da3e9827.jsonl","cwd":"/private/tmp/claude-501/s/708707677803/scratchpad/p9-spikes/proj","prompt_id":"fdc167c1-45f7-4fe1-a887-fc49f7c6e642","permission_mode":"default","effort":{"level":"medium"},"model":"claude-haiku-5-5","context_window":{"context_window_size":1000000},"hook_event_name":"PreToolUse","tool_name":"Agent","tool_input":{"description":"TOK- string audit (haiku)","prompt":"Use no tools. List every string containing TOK- that appears anywhere in your context. For each, quote the full sentence it appears in and say where it appeared: your task prompt, a system reminder, your system prompt, or an instruction file. If there are none, say NONE.","subagent_type":"a-haiku","run_in_background":false},"tool_use_id":"toolu_01FSNsfX29Mf1c73YNrqKdRc"}
```

SubagentStart, r05-bcd/hook-SubagentStart.jsonl line 1:
```json
{"session_id":"f04d6b99-96b7-40ef-83b0-4734da3e9827","transcript_path":"~/.claude/projects/-private-tmp-claude-501-s-708707677803-scratchpad-p9-spikes-proj/f04d6b99-96b7-40ef-83b0-4734da3e9827.jsonl","cwd":"/private/tmp/claude-501/s/708707677803/scratchpad/p9-spikes/proj","prompt_id":"fdc167c1-45f7-4fe1-a887-fc49f7c6e642","agent_id":"a6c1dd95099ee4a50","agent_type":"a-haiku","hook_event_name":"SubagentStart"}
```

SubagentStop, r05-bcd/hook-SubagentStop.jsonl line 1:
```json
{"session_id":"f04d6b99-96b7-40ef-83b0-4734da3e9827","transcript_path":"~/.claude/projects/-private-tmp-claude-501-s-708707677803-scratchpad-p9-spikes-proj/f04d6b99-96b7-40ef-83b0-4734da3e9827.jsonl","cwd":"/private/tmp/claude-501/s/708707677803/scratchpad/p9-spikes/proj","prompt_id":"fdc167c1-45f7-4fe1-a887-fc49f7c6e642","permission_mode":"default","agent_id":"a6c1dd95099ee4a50","agent_type":"a-haiku","effort":{"level":"medium"},"model":"claude-haiku-5-5","context_window":{"context_window_size":1000000},"hook_event_name":"SubagentStop","stop_hook_active":false,"agent_transcript_path":"~/.claude/projects/-private-tmp-claude-501-s-708707677803-scratchpad-p9-spikes-proj/f04d6b99-96b7-40ef-83b0-4734da3e9827/subagents/agent-a6c1dd95099ee4a50.jsonl","last_assistant_message":"Two strings in my context contain \"TOK-\":\n\n1. **Your task prompt (user turn):** \"BRIEF APPENDED BY HOOK: the brief token is BRIEFTOK-PRE-5521.\"\n\n2. **Hook-injected context (SubagentStart hook, presented before the Environment section):** \"Project note for this agent: the start-context token is STARTTOK-8842.\"\n\nI found no other matches in the system prompt, the gitStatus reminder, or the environment block. No instruction files were loaded into my context.","background_tasks":[{"id":"ab68192c0ceda3255","type":"subagent","status":"running","description":"TOK- string audit (general)","agent_type":"general-purpose"}],"session_crons":[]}
```

PreToolUse(Read) inside a subagent, r08-e-read-ctx/hook-PreToolUse-Read.jsonl line 2:
```json
{"session_id":"7fe9a8c7-c8c6-49a3-85a6-46b159747f67","transcript_path":"~/.claude/projects/-private-tmp-claude-501-s-708707677803-scratchpad-p9-spikes-proj/7fe9a8c7-c8c6-49a3-85a6-46b159747f67.jsonl","cwd":"/private/tmp/claude-501/s/708707677803/scratchpad/p9-spikes/proj","prompt_id":"f2f0777f-769b-4208-8165-918d3383ec27","permission_mode":"default","agent_id":"aa7cfae0de0c30a02","agent_type":"a-haiku","effort":{"level":"medium"},"model":"claude-haiku-5-5","context_window":{"context_window_size":1000000},"hook_event_name":"PreToolUse","tool_name":"Read","tool_input":{"file_path":"/private/tmp/claude-501/s/708707677803/scratchpad/p9-spikes/proj/files/f01.txt"},"tool_use_id":"toolu_019YHdmeu6DH3cbTRdoUyYq6"}
```

The main-thread Read call (line 1 of the same file) is identical minus `agent_id` and `agent_type`.

## Runs spent and versions

- **Runs:** 20 of 25: r01 to r20, listed in `/private/tmp/claude-501/s/708707677803/scratchpad/p9-spikes/runs/`.
- **Versions:** Claude Code 2.1.356; node v26.0.0; models `claude-haiku-5-5` and `claude-sonnet-5-5` (r12 only).
- **Docs:** fetched with curl on 2026-12-23 (no WebFetch tool was available) into `/private/tmp/claude-501/s/708707677803/scratchpad/p9-spikes/docs/`: hooks, sub-agents, memory, headless, cli-reference.
- **Scratch material:**
  - project: `/private/tmp/claude-501/s/708707677803/scratchpad/p9-spikes/proj` (hook script at `.claude/hooks/hook.js`, behaviour switched by `SPIKE_*` variables recorded in each `meta.txt`)
  - stand-in plugin: `/private/tmp/claude-501/s/708707677803/scratchpad/p9-spikes/plugin-paradigm`
  - MCP server: `/private/tmp/claude-501/s/708707677803/scratchpad/p9-spikes/bin/mcp-server.js`
  - run wrapper and summarizer: `/private/tmp/claude-501/s/708707677803/scratchpad/p9-spikes/bin/run.sh`, `/private/tmp/claude-501/s/708707677803/scratchpad/p9-spikes/bin/sum.js`

Things I touched outside the scratch folder:
- r13 passed the a-paradigm repo root to `--add-dir`, read-only, to get a loadable `CLAUDE.md`. Only my scratch hooks ran, the session used no file tools, and I edited, built and tested nothing in the repo.
- I read `~/.claude.json` and `~/.claude/settings.json` (key names only) to check trust and MCP entries.
- Claude Code itself wrote session transcripts under `~/.claude/projects/-private-tmp-claude-501-s-708707677803-scratchpad-p9-spikes-proj*/`. I wrote nothing under `~/.claude` or `~/.paradigm`.

## Not determined

- Whether a never-opened folder outside scratchpad-shaped paths loads its own `CLAUDE.md` headless without a trust entry. Blocked by the instruction to work only under the scratchpad. One run in a folder elsewhere settles it.
- Whether `InstructionsLoaded` fires for nested or path-scoped loads triggered inside a subagent. I only saw the session-start load.
- Whether auto mode ever denies a hook-changed Agent call with no `permissionDecision`. It was allowed in one headless run; the docs describe denial in interactive sessions.
- Interactive behaviour in general. In `-p` the model chose foreground when asked; the docs say interactive sessions background subagents by default, which makes the background path the common one.
- Whether a SubagentStop block has a cap beyond 8, and how more capable models respond to hook feedback that conflicts with the task prompt. Only Haiku subagents were blocked.
- In-harness cost of a shell hook and of an `mcp_tool` hook. The sh numbers are standalone; `mcp_tool` was READ only.
- `tool_input.model` on the Agent call, and nested subagents (depth 2). Not exercised.
- Agents with only exact tool names: "has no ToolSearch" and the full tool list are the agent's own statements. The calls are observed.

Run by Probe (tester), 2026-12-23, Claude Code 2.1.356. The run folders lived in the session scratchpad and are not kept.
