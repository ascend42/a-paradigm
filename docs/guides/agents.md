# Paradigm Agents Guide

What a Paradigm agent is in 9.0, the six that ship as the default roster, the bench, and what an agent is handed and hands back. Covers the `paradigm agent` CLI and the `paradigm_agent` MCP tool.

## 1. What an agent is

A Paradigm agent is a short definition in a `.agent` file plus a notebook of notes. The definition holds what Paradigm reads:

| Field | Meaning |
|---|---|
| `purpose` | one sentence: what the agent is for |
| `judges` | the mediums it can observe: `program`, `record`, `file`, `rendered`, `message`, `document`, `access` |
| `observe` | how it observes (running commands, rendering, reading a diff) |
| `writes` | what it may change: source, `tests-only`, or nothing |
| `rules` | a few rules that hold for every task |
| `tools`, `paradigm_tools` | the tools it is given |
| `tier` | its starting model (`floor`) and when to go up |
| `receipt_checked_by` | which role re-checks its receipt |

9.0 removed `personality`, `expertise`, `transferable`, `contexts` and `behaviors` from the six default definitions and from the bundled bench templates. Those were numbers and prose an agent gave itself, and nothing checked them. An agent prompt no longer prints confidence or success rates.

## 2. The default six

| Id | Writes | Judges | Purpose |
|---|---|---|---|
| `builder` | source and `.purpose` | program, record, file | implements |
| `tester` | tests only | program, record, file, message, access | finds out whether the work does its job |
| `reviewer` | nothing | document | re-checks each item of a receipt against the diff |
| `security` | nothing | access | gates, and ways in that reach data |
| `designer` | UI source | rendered | builds and corrects UI; judges a rendered result by rendering it |
| `architect` | nothing | document | design; whether the recorded situations are the real ones |

The six plugin agents (`plugins/paradigm/agents/*.md`) are generated from each role's `.agent` template and one shared body by `packages/paradigm/scripts/generate-agents.mjs`. `paradigm_orchestrate_inline`, `paradigm_agent` op `prompt` and `paradigm team` hand a role the same text. CI fails when a generated file was edited by hand.

The reviewer and security agents have no shell. Hand them a diff as a file.

The medium map says which agent types can observe which medium. A project overrides it in `.paradigm/config.yaml` under `mediums:`. `paradigm doctor` has a "Medium judges" row: mediums your situations use that no agent on your roster can judge.

## 3. The roster and the bench

Paradigm bundles 68 agent templates. Six are the default roster. The other 62 are on the bench: installed, not dispatched.

```bash
paradigm agent list                 # every profile
paradigm agent show <id>            # one profile
paradigm agent activate <id>        # bring a benched agent in
paradigm agent bench <id>           # take one out; nothing is deleted
paradigm agent roster init          # write the six defaults to .paradigm/roster.yaml
paradigm agent roster add <ids...>  # add to this project's roster
paradigm agent roster remove <ids...>
```

`paradigm shift` and `paradigm agent roster init` write the same six for every project type, and print other agents a project of that type may want, as a suggestion. An existing `roster.yaml` is not changed.

On a machine that used 8.x, `paradigm migrate --home` benches every non-default agent Paradigm shipped (it deletes none) and gives the six defaults the 9.0 fields. An agent you made yourself is left alone. See [the 9.0 migration guide](./v9-migration.md).

## 4. Other CLI commands

```bash
paradigm agent create <id>      # a new .agent file in ~/.paradigm/agents/
paradigm agent sync-global      # materialize the bundled set into ~/.paradigm/agents/
paradigm agent scopes <id>      # show approved scopes
paradigm agent review [id]      # review pending scope changes
paradigm agent approve <id>
paradigm agent deny <id>
```

`paradigm agent sync` was removed in 9.0. Nothing replaces it: the expertise it wrote into a profile is no longer read. Lore is the record of who touched what.

## 5. The skills

- `/paradigm:agents`: the roster and the bench; activate, bench, show, install from GitHub.
- `/paradigm:team`: what agents did this session, from their receipts.
- `/paradigm:health`: whether briefs, receipts, the relay and the map are working.
- `/paradigm:teach`: write a note with a trigger into an agent's notebook.

## 6. Adoption contracts (advisory permissions)

`.agent` files can declare a `permissions` block:

```yaml
permissions:
  paths:
    read: ["src/**", "tests/**"]
    write: ["src/components/**"]
    deny: [".env*", "*.key", "node_modules/**"]
  tools:
    allow: [Read, Edit, Bash]
    deny: [WebFetch]
  dangerous_actions: [git_push, npm_publish]
```

**These are advisory.** Per CLAUDE.md: "Adoption contracts — Agent permission scopes declared in `.agent` files are advisory text injected into agent prompts. They represent intent and guide agent behavior — they are not wired to Claude Code's tool permission system. A 'denied' scope is a recommendation, not a hard block. If hard enforcement is required, pair adoption contracts with Claude Code tool permission controls."

The intent is twofold: (1) the agent reads its own scope each session and self-restricts, (2) reviewers see exactly what an agent claims it should and shouldn't touch. Hard enforcement requires Claude Code's `.claude/settings.json` permissions, configured separately.

`paradigm agent review`, `approve`, and `deny` manage scope-change proposals — when an agent wants to expand its claimed scope, it routes through this approval queue rather than silently edits its own `.agent` file.

### Shell commands from agents run through the Anthropic API (enforced)

Unlike adoption contracts, this one is enforced in code. When `ANTHROPIC_API_KEY` is set, `paradigm team spawn`, `paradigm team orchestrate` and background orchestrations run agents through the Anthropic API provider, which gives the model four tools: `read_file`, `write_file`, `search_files` and `run_command`.

**Files stay in the project.** Every path the model gives, and the folder it asks `run_command` to use, must resolve inside the run's working directory, with symlinks followed. An absolute path such as `~/.ssh/id_ed25519`, a `../` path, a UNC or device path, or a symlink in the repo that points outside is refused, and the model is told why. An agent can't run with `/`, your home folder or a folder above it as its working directory.

**Some files are never written.** Some files run commands the next time git, your editor, a hook or your shell touches the repo, so `write_file` refuses them even while commands are off:

- `.git`, `.hg` and `.svn`, at any depth, as folders or files
- at any depth: the folders `.claude/`, `.cursor/`, `.vscode/`, `.idea/`, `.devcontainer/`, `.husky/`, `.githooks/`, `.lefthook/` and `.paradigm/` (agents change Paradigm state through Paradigm tools), and the files `.mcp.json`, `.envrc`, `.npmrc`, `.yarnrc`, `.yarnrc.yml`, `.mise.toml`, `mise.toml`, `lefthook.yml`, `lefthook.yaml`, `.pre-commit-config.yaml`, `.pnpmfile.cjs` and `bunfig.toml`
- at the project root: `.github/`, `.gitlab-ci.yml`, `.circleci/`, `.buildkite/`, `azure-pipelines.yml` and `Jenkinsfile`
- `~/.paradigm/`, `~/.claude/` and the consent setting's file (wherever its symlink points)
- any write that would leave a folder looking like a bare git repository (a `HEAD` file with `objects/` and `refs/`, or with a `commondir` or `gitdir` file)
- adding or changing an install-time script (`preinstall`, `install`, `postinstall`, `preprepare`, `prepare`, `postprepare`, `prepublish`, `prepublishOnly`, `prepack`, `postpack`, `dependencies`, `pnpm:devPreinstall`) in any `package.json`, `package.yaml` or `package.json5` (which must be plain JSON)

Names are compared the way macOS and Windows compare them: case-insensitively with full Unicode case folding, ignoring trailing dots and spaces. Names containing `:`, invisible characters, or new short names like `GIT~1` are refused, and so are symlinked or hard-linked targets. Other `package.json` edits, `portal.yaml`, `CLAUDE.md`, `.gitmodules` and `.gitattributes` are written, and listed under "Review these writes" at the end of the run. This list protects you while commands are off and before you've answered. Once commands are on it limits nothing, because a command can write any of these files itself.

**`run_command` asks once.** It is on by default, but the first time an agent tries a command, Paradigm shows the command and asks:

```
A Paradigm agent wants to run a shell command:
  command: "npm test"
  in:      "/path/to/your/project"

Paradigm agents can run shell commands on your machine with your permissions. Keep this on? [y/N]
```

Your answer is saved in `~/.paradigm/config.yaml` and used from then on:

```yaml
agent-provider:
  allow-commands: true   # false turns run_command off; delete the line to be asked again
```

| Situation | `run_command` |
|---|---|
| `--allow-commands` on this run | Offered and runs without asking. Not saved. |
| `--no-allow-commands` on this run | Not offered. Not saved. |
| Saved `true` | Offered and runs. |
| Saved `false` | Not offered. |
| Not decided, you're at a terminal | Offered. The first call asks the question above. |
| Not decided, no terminal (`--background`, orchestrated from MCP, piped, CI) | Not offered until you decide. |

The command and folder in the question are escaped and cut to 500 characters, the answer is read from `/dev/tty`, and agent output waits until you've answered, so nothing the model writes can draw a fake question. Only `y` or `yes` turns commands on; Enter means no.

The setting is per user, found through your account's home folder (not `$HOME`). It is never read from a project's `.paradigm/config.yaml`, so a repo you clone can't turn commands on for itself, and the agent's file tools can't reach it. A saved value is ignored if the file resolves inside the project, belongs to another user, or is writable by your group or others. It is saved with mode 0600. `CI` being set counts as no terminal. Tools that drive a pseudo-terminal (expect, node-pty) count as a person at the terminal, so pass `--allow-commands` or `--no-allow-commands` from them. Whether `run_command` is offered is fixed when the run starts. Note that once commands are on, a command can do anything you can; keeping its folder inside the project does not limit what the command itself touches. Turn it on only for repos and tasks you trust.

**Commands run without your secrets.** Before a command runs, variables are removed when the name contains `TOKEN`, `SECRET`, `PASSWORD`, `PASSWD`, `CREDENTIAL`, `API_KEY`, `ACCESS_KEY`, `PRIVATE_KEY`, `AUTHTOKEN` or `SESSION_KEY`, ends in `_KEY`, `_AUTH` or `_PAT`, or starts with `AWS_`, `AZURE_`, `GCP_`, `GCLOUD_`, `CLOUDSDK_`, `GOOGLE_APPLICATION_`, `ANTHROPIC_` or `OPENAI_`. Names ending in `_PASS`, `_PW`, `_PWD` or `_DSN`, containing `CREDS`, `COOKIE` or `JWT`, or starting with `TF_VAR_`, `GIT_CONFIG_KEY_` or `GIT_CONFIG_VALUE_` go too, as do `SSH_AUTH_SOCK`, `KUBECONFIG`, `DOCKER_AUTH_CONFIG`, `DOCKER_CONFIG`, `VAULT_ADDR`, `GIT_CONFIG_COUNT`, `GIT_ASKPASS`, `SSH_ASKPASS`, `NETRC`, and any variable whose value holds a URL with a password (`scheme://user:password@host`). `PWD` and `OLDPWD` are kept. This is a safety net, not a sandbox: a command you allowed can still read credential files on disk. Commands get no stdin. Each runs in its own process group (on Windows, its process tree is killed with `taskkill /T /F`), which is killed when it times out and when Paradigm exits or is interrupted. A command that calls `setsid` leaves the group and survives. Agent text streamed to your terminal has escape sequences removed.

**Every command is logged.** Each `run_command`, whether it ran or was refused, is appended to `~/.paradigm/logs/<project-hash>/agent-commands.jsonl` (mode 0600, outside the repo so neither the repo nor the agent can edit it). Each line has the project, command (cut to 4 KB, with its full length), folder, exit code, agent and time. Environment values are never written. Set `DEBUG=1` to also see each command in the Paradigm log output on stderr.

## 7. What an agent is handed, and what it hands back

This replaced the 8.x learning loop. The full description is in [Briefs, receipts and notes](./briefs-receipts-notes.md).

- **A brief at the start.** When a launch prompt names files or `#components` the index knows, their briefs (up to three) are added to the prompt, with a numbered checklist: one item per trap, one per obligation, a few for the role.
- **A brief on first read.** The first time the agent reads a source file it gets that file's brief.
- **Its notes.** A roster agent gets its notes whose trigger is true of the work: up to 5 at the start, up to 3 with a file, at most 8 a run.
- **A receipt at the end.** Each item `done`, `na` or `notdone`, with evidence; a `blocker` if the work is not done; `flag` lines for drawbacks. A hook reads it when the agent stops.
- **The relay.** A blocker reaches the coordinating session at once. `paradigm relay` prints flags by code and target.

A delegation is credited when the agent's reply carries a receipt that parses, not when the agent is launched. A claim that fails its check costs that credit.

Nothing is learned automatically. 9.0 removed automatic promotion of journal entries, nominations, debates, attention thresholds and applied counters. A note is written by `paradigm notebook add` (or `paradigm_notebook` op `add`) with a trigger. The Classroom still exists as a gated term a person runs, and `paradigm classroom rule` is the person's ruling that lets one entry be promoted. Proposals about existing notes are ruled on in `paradigm upkeep`.

## 8. MCP tools

`paradigm_agent` is one family tool with an `op`:

| Call | Does |
|---|---|
| `paradigm_agent({op:'list'})` | the roster and the bench |
| `paradigm_agent({op:'get', id})` | one definition |
| `paradigm_agent({op:'prompt', id})` | the text the role is handed. Read-only |
| `paradigm_agent({op:'activate', id})`, `({op:'bench', id})` | move an agent in or out |
| `paradigm_notebook({op:'add', ...})` | write a note through the validating writer |
| `paradigm_notebook({op:'search', ...})` | find notes |
| `paradigm_orchestrate_inline` | plan a multi-agent task |

The orchestration mode is set by `orchestration.default_mode` in `.paradigm/agents.yaml`.

## 9. Common workflows

### First time on a project

```bash
paradigm shift          # writes the six-agent roster
paradigm doctor         # the "Medium judges" row names a medium nobody can judge
```

### Adding a specialty agent

```bash
paradigm agent activate mobile
paradigm agent roster add mobile
```

A bench agent is not one of the six generated definitions. Paradigm does not ask it for a receipt and does not block it.

### An agent keeps getting a note that does not apply

Do nothing. After 3 `na` answers from 3 runs with no `applied` in its last 10 deliveries, the note is no longer handed over. It stays on disk and in search. Your own notes never go quiet this way. A proposal to correct or retire it appears in `paradigm upkeep`.

### An agent reports it cannot observe something

Its receipt carries `flag cannot-observe <target>` or a blocker. Start the agent that can judge that medium, or activate one.

## 10. The `.agent` file format

A default definition, trimmed (`packages/paradigm/templates/agents/tester.agent`):

```yaml
id: tester
role: Unit and integration test engineer
version: 9.0.0
purpose: You find out whether the work does its job, by running it and observing the outcome where it exists.
judges: [program, record, file, message, access]
observe: [running commands, reading stored records, opening produced files]
writes: tests-only
rules:
  - You are handed obligations and situations. A check for one observes its outcome in the medium it names, not a return value alone.
tools: [Read, Grep, Glob, Edit, Write, Bash]
paradigm_tools: [status, search, related, ripple, navigate, gates_for_route, retrieve]
tier: { floor: haiku, up_when: [needs-tier, ledger-unknown, impact-high] }
receipt_checked_by: reviewer
```

`permissions` (section 6) and `partners` (section 11) are still read. A definition holds no checklist: the items an agent answers arrive in its brief.

## 11. Partners (v6.0.3)

Agents can declare reciprocal **partners** — other agents they pair with for a body of work. Scholar (research) pairs with Sheila (educator). Builder might pair with Tester. The field is structural metadata: it shapes how agents appear next to each other in `paradigm agent show`/`agent list` and reserves the surface for future learning-loop coupling.

### Field shape

```yaml
# in agents.yaml or .agent file
partners:
  - id: sheila
    relation: educator-pair          # optional, free-form label
    share_notebooks: off             # off (default) | read | read-write
```

`relation` is human-readable context shown in `paradigm agent show`. `share_notebooks` is reserved — it currently has no runtime effect; pair-learning will read it.

### Reciprocal vs pending

When A lists B and B lists A, the pairing is **reciprocal** — shown with a green ✓ in `paradigm agent show`. When A lists B but B doesn't list A back, the pairing is **pending** (yellow ⚠) — legal. One-way is intentional in mentor/lead patterns, accidental in typos; the surface lets you tell at a glance.

```
$ paradigm agent show scholar

  Partners (1)
    sheila  ✓ reciprocal  — educator-pair
```

If a declared partner isn't installed locally:

```
  Partners (1)
    sheila  (not installed) — paradigm agent sync-global (bundled) or paradigm agent create sheila
```

### Pair notebook namespace (reserved)

Each reciprocal pair has a canonical notebook path: `.paradigm/notebooks/_pairs/{a-b}/` (alphabetically sorted ids, regardless of who declared the pair). The directory is reserved — no learning entries are written there yet. Pair-learning will use it so partner state lives next to the pair, not inside either agent's profile.

---

## 12. Framework-Bug Protocol (v6.0.5+)

When an agent encounters an MCP tool that misbehaves — write tool reports success but the read tool can't find the data, behavior contradicts the documented contract, etc. — and the cause is in framework code (not your project), the framework-bug protocol gives the agent a sanctioned place to surface it instead of silently hand-editing files to work around the bug.

### What it is

A convention layered on the existing `paradigm_task` (op `create`) primitive. Agents file a high-priority task tagged `framework-bug` with two pieces of code-location evidence: a writer file:line and a reader file:line that demonstrate the divergent contract. Without that evidence, the report is downgraded to a plain task (no `framework-bug` tag). This is the same evidentiary bar a human bug report would clear.

### When agents file these

- A write tool succeeds but the corresponding read tool reports the data as missing or wrong (the v6.0.4 aspect-anchor path-resolution bug is the canonical example — see `.paradigm/research/path-bug-and-agent-protocol-analysis.md` §1).
- A tool's behavior contradicts its documented contract.
- Two locations in framework code can be cited demonstrating where writer and reader disagree on a convention.

The agent should continue the session, not block on the framework bug. The task is a signal to you (and to triage-owning archetypes), not a halt instruction.

### Triaging one in your task list

When `paradigm_task` (op `create`) lands one of these in your local list, ownership follows the broken tool's domain:

| Tool domain | Triage owner |
|-------------|--------------|
| Compliance (`paradigm_aspect` (op `check`), `paradigm_drift_*`) | Rune |
| Security (`paradigm_portal_*`, gate verification) | Aegis |
| Learning (`paradigm_notebook_*`, nomination) | Scholar / Loid (paired) |
| Navigation / coverage (`paradigm_status`, `paradigm_navigate`) | Cid |
| Other | First archetype to surface owns triage |

If the tool's domain crosses archetypes (e.g., a path-resolution helper used by both compliance and security), the first archetype to surface the bug owns triage and adds the second as reviewer — same partner pattern Scholar+Sheila use.

### What NOT to do

Hand-editing the affected `.purpose`, `portal.yaml`, or other Paradigm-owned files to work around the framework bug. That converts a framework defect into project-state drift; the bug ships unfixed for every other adopter, and your project accumulates a hand-edit that the next MCP write will overwrite or invalidate.

### v6.1 escalation path

The soft-block primitive is available: framework bugs that actively mislead session decisions can additionally be surfaced via `paradigm_propose_block(claimant: 'framework', ...)`. The block persists across session resumes until upstream fixes (or the user overrides it locally). The protocol is: file the framework-bug task AND propose a soft-block when the bug blocks correctness, not just convenience.

For the full team analysis behind this protocol — including the rejected-for-now tool-surface option (`paradigm_framework_issue`) and the calibration rationale — see `.paradigm/research/path-bug-and-agent-protocol-analysis.md`.

---

*Source of truth: `packages/paradigm/templates/agents/*.agent`, `packages/paradigm/scripts/generate-agents.mjs`, `packages/paradigm/src/commands/agent/*.ts`, `packages/paradigm-mcp/src/tools/agents.ts`.*
