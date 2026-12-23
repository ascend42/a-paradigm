# Paradigm

Paradigm hands an AI coding agent what it needs to know about a file before it changes it, and checks what the agent says it did.

A rule written in an instruction file is advice. In Paradigm 9 a principle counts only if something derives it, checks it, or delivers it at the moment it matters.

- **Structure.** Each part of your code is described in plain YAML next to the code: `.purpose` files for components, flows and signals, and `portal.yaml` for authorization gates. From these and an import scan, Paradigm derives who owns each file, the ways into the project, and what a change obliges.
- **Delivery.** The first time a session or an agent reads a file, a hook adds that file's brief: its owner, what imports it, its traps, its checks. An agent started for named files gets their briefs and a numbered checklist. The generated part of `CLAUDE.md` is at most 2,500 characters.
- **Receipts.** A Paradigm agent ends with a short form: each item done, not applicable or not done, with evidence. A hook reads it. A claim that can be checked without running anything is checked. A blocker reaches the session that started the agent at once.
- **A map between symbols and checks.** One comment line in a test file (`@covers <symbol>:<obligation>`) says what the test claims to check. Paradigm reports which obligations have a tagged check and which have none. A tag is a claim, not a test result.

Paradigm also installs **Gnomon**, a local console for your Claude Code sessions on Apple silicon Macs. Gnomon lives in its own repository, [ascend42/a-gnomon](https://github.com/ascend42/a-gnomon).

## What is derived and what is claimed

Paradigm keeps these apart, and so should you when you read its output.

| Derived by the tool | Claimed by a person or an agent |
|---|---|
| Who imports a file (TypeScript and JavaScript import scan) | A component's description, traps and reasons in `.purpose` |
| Which component owns a file, by path or by name | A situation: a concrete case and its expected result |
| Ways in: routes, CLI commands, MCP tools, hook entries | That an expected result is right (`confirmed` needs a person at a terminal) |
| What a change obliges: a round trip, a flow's steps, an allowed and a refused case for a gate | A `@covers` tag: what a test says it checks |
| Whether a receipt's claim holds: the file changed, the tag is there, the check ran in that session | Whether the check passes. Paradigm does not run your tests |

We have not measured a token or speed saving. `paradigm refactor quick` prints how far this project's claims are held, and a list of what it did not look at.

## Good fits

A codebase that has outgrown one person's head, several agents working in parallel, auth-sensitive apps, and long-running projects where context gets lost between sessions.

## Install

```bash
npm install -g @a-company/paradigm
cd your-project
paradigm shift
```

You need Node 24 or later. `paradigm shift` creates `.paradigm/`, a root `.purpose`, `portal.yaml`, instruction files for Claude Code, Cursor, Copilot and Windsurf, plus `AGENTS.md`, a roster of six agents, and the hooks. Running it again keeps your existing `.paradigm/`, `.purpose` and `portal.yaml`, but it regenerates the instruction files (`CLAUDE.md`, `AGENTS.md` and the Cursor, Copilot and Windsurf files) every time. If you have hand-written instruction files (`CLAUDE.md`, `AGENTS.md`, `.cursor/rules/`, `.github/instructions/` or `.windsurfrules`), back them up before you run `paradigm shift`. An old `.cursorrules` file is renamed to `.cursorrules.bak`.

If you use Claude Code, also install the plugin. It adds the hooks, skills, agents and the MCP server for every project:

```
/plugin marketplace add ascend42/a-paradigm
/plugin install paradigm@a-paradigm
```

### The first five minutes

1. **Bring the project up to the installed version.** On a new project `paradigm shift` has done this. On a project set up with an earlier release:

   ```bash
   paradigm migrate --dry-run   # what would change; writes nothing
   paradigm migrate             # applies it; every replaced file is backed up first
   ```

   See [the 9.0 migration guide](https://github.com/ascend42/a-paradigm/blob/main/docs/guides/v9-migration.md).

2. **Ask for a first read.** Open your agent in the project and type:

   ```
   paradigm refactor quick
   ```

   It reads only. It prints the largest gaps and a statement of what the project claims against what is held, for example:

   ```
   DAMAGE  (claimed | held)
   tests       555 files | 115 tagged: 2 verify, 83 preserve, 30 @keeps only; 440 untagged
   ledger      1,191 components | 802 own a file (626 explicit, 176 by name); 389 own none
   flows       91 | 11 have a situation; situations 33: 1 confirmed, 6 real-case, 26 assumed
   ```

   (This repository, 2026-12-23, trimmed. Those are our own gaps.)

3. **Go further when you want to.** `paradigm refactor` migrates on a branch, assesses and writes a report. `paradigm refactor deep` also hands work orders to agents your session starts. Neither commits, pushes or merges. The words: a scope (`project`, `ledger`, `tests`, `docs`, `agents`, `home`, a path or a `#symbol`) and a depth (`quick`, the default, `deep`).

4. **Give a real task.** Read a file and the brief arrives with it. `paradigm brief <file>` shows what an agent would be handed.

### Turn on the checks

A new project starts at enforcement level `none`: every check is off and the Stop hook does not block. `paradigm enforcement status` shows the current level and each check.

```bash
paradigm enforcement set minimal    # warnings only, nothing blocks
paradigm enforcement set balanced   # blocks on missing .purpose coverage and blocking habits; most other checks warn
paradigm enforcement set strict     # most checks block
```

These levels govern the Stop hook's checks only. Briefs, receipts and the relay work at every level. The one hold for a failed receipt claim applies at `balanced` and `strict`.

## Gnomon

Gnomon runs your Claude Code sessions on an Apple silicon Mac and asks you before anything that matters happens. It is developed in its own repository, [ascend42/a-gnomon](https://github.com/ascend42/a-gnomon), which has the guide, requirements and design.

Installing Paradigm also installs Gnomon: `@a-company/paradigm` pins an exact `@a-company/gnomon` version and provides the `gnomon` command, which hands off to that pinned package's launcher.

```bash
gnomon
```

## The CLI and the MCP server

| Command | What it does |
|---|---|
| `paradigm shift` | Set up a project |
| `paradigm migrate` | Bring a project up to the installed CLI: pending steps, instruction files, hooks, reindex. `--dry-run` writes nothing |
| `paradigm refactor [scope] [depth]` | Assess the Paradigm layer, migrate on a branch, print what is left. `quick` reads only |
| `paradigm doctor` | Is the installation and this project working; one count per kind of finding |
| `paradigm brief <files...>` | The brief an agent gets for a file |
| `paradigm relay` | What agents flagged in their receipts |
| `paradigm situation list` | Recorded situations and where each expectation came from |
| `paradigm upkeep` | Rule on proposals about agent notes (needs a terminal) |
| `paradigm docs check` | Names in docs that no longer exist: commands, tools, hook scripts, config keys |
| `paradigm status` | Project overview and symbol counts |
| `paradigm ripple <symbol>` | What a change to a symbol affects |
| `paradigm integrity` | Broken references, duplicates, orphans |
| `paradigm sync <ide>` | Regenerate instruction files (`claude`, `cursor`, `copilot`, `windsurf`, `agents`) |
| `paradigm scan auto` | Draft `.purpose` files from existing code |
| `paradigm lint` | Validate `.purpose` files |
| `paradigm hooks install` | Reinstall the hooks |
| `paradigm serve` | Open Platform, the local web UI (lore, graph, Academy, Brain) |
| `paradigm mcp setup --client <client>` | Add the MCP server to `cursor`, `claude-desktop`, `continue` or `cline` |

`paradigm --help` lists every command. Read-only commands such as `status`, `doctor`, `ripple`, `brief`, `relay` and `refactor quick` make no writes and no network calls.

The package includes the MCP server as `paradigm-mcp`. It lists **32 tools** by default (11 core tools and 21 grouped families such as `paradigm_lore` and `paradigm_task`). 13 more (Sentinel, Symphony, University, `paradigm_migrate` and others) are switched on with `paradigm_tool_activate` or in `.paradigm/config.yaml`.

Five symbols name things across code, docs and commits: `#` component, `$` flow, `^` gate, `!` signal, `~` aspect.

## Agents, notes and skills

The default roster is six agents: builder, tester, reviewer, security, designer and architect. Each is generated from one definition and returns a receipt. `paradigm shift` writes these six for every project type. The other 62 bundled agents are on the bench: `paradigm agent activate <id>` brings one in, and `paradigm agent roster add <id>` puts it on a project's roster.

- **Notes** hold what an agent should remember (`paradigm notebook`). A note has a trigger (a file glob, a symbol, a medium or a work situation) and is handed to the agent when the trigger is true. A note with no trigger is found by search and never handed over. The writer refuses a trigger that matches nothing in the repository.
- **Upkeep.** Proposals about notes (correct a trigger, retire a note) wait in a queue. Only a person rules on them, at a terminal: `paradigm upkeep`. Nothing is promoted or retired automatically.
- **Skills** carry repeatable procedures (`paradigm skill list`). In Claude Code, typing "paradigm refactor" starts the `refactor` skill.
- **Lore** is the project's timeline. An entry can be private: `paradigm lore record --private` keeps it in your user home and out of the repository.

Guides: [checks and the map](https://github.com/ascend42/a-paradigm/blob/main/docs/guides/checks-and-the-map.md) · [briefs, receipts and notes](https://github.com/ascend42/a-paradigm/blob/main/docs/guides/briefs-receipts-notes.md) · [agents](https://github.com/ascend42/a-paradigm/blob/main/docs/guides/agents.md).

## Maintained alongside Paradigm

- **Sentinel**: incident tracking tied to your symbols (`paradigm sentinel`, `sentinel-mcp`).
- **University**: content packs, quizzes and the PLSAT, shown in Platform's Academy (`paradigm university`).
- **Symphony**: messages between Claude Code sessions (`paradigm symphony`).
- **Warpline** (experimental): merge prediction from the symbol graph ([@a-company/warpline](https://www.npmjs.com/package/@a-company/warpline)).
- **Workspaces**: shared symbols across related repos (`paradigm workspace`).
- **Brain**: structure for a personal notes folder, private by default (`paradigm brain`).
- **Atelier**, a separate product, works with Paradigm's designer agent.

## Parked

These still exist in the repository but get no active work:

- Conductor, the SwiftUI session overlay. It builds only from a repository clone.
- The VS Code extension.
- `sentinel-rs`, `sentinel-web`, `paradigm-runtime` and the Warpline GitHub Action.
- The standalone `portal-*`, `purpose-core`, `premise-core` and `probe-core` npm packages. Paradigm bundles its own copies, and the npm versions are out of date.

## Links

- Repository: [github.com/ascend42/a-paradigm](https://github.com/ascend42/a-paradigm)
- Docs: [docs/README.md](https://github.com/ascend42/a-paradigm/blob/main/docs/README.md) · [Quick start](https://github.com/ascend42/a-paradigm/blob/main/docs/guides/quick-start.md) · [MCP setup](https://github.com/ascend42/a-paradigm/blob/main/docs/guides/mcp-setup.md) · [Agents](https://github.com/ascend42/a-paradigm/blob/main/docs/guides/agents.md) · [Migrating to 9.0](https://github.com/ascend42/a-paradigm/blob/main/docs/guides/v9-migration.md)
- [Changelog](https://github.com/ascend42/a-paradigm/blob/main/CHANGELOG.md)
- License: MIT
