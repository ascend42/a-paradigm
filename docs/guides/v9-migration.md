# Migrating to Paradigm 9.0

9.0 changes how Paradigm works with an agent. It stops telling the agent what to do in long instruction files, and starts handing it what it needs when it reads a file or starts a task, and checking what it reports back.

This guide covers what changes, the commands to run, the backups and how to go back, what was removed and what replaces each thing, and the worklist of what a command cannot decide for you.

The command reference is [`paradigm migrate`](../commands/migrate.md).

## The short version

```bash
npm install -g @a-company/paradigm@9.1.0
# in Claude Code: update the plugin, then start a new session

paradigm migrate --all              # a dry run across every project this machine knows
paradigm migrate --home             # a dry run of the steps for ~/.paradigm
paradigm migrate --home --apply     # apply them; backups first
paradigm migrate --all --apply      # each clean project, on a branch; nothing is committed or pushed
```

Then, in a project, in a session, type `paradigm refactor`.

For one project only:

```bash
cd your-project
paradigm migrate --dry-run
paradigm migrate
```

## What changes for you

| Area | Before | In 9.0 |
|---|---|---|
| Generated instructions | A long generated section in `CLAUDE.md` and the editor rule files | At most 2,500 characters. The rest arrives as a brief when a file is read |
| Agent tools | `paradigm_lore_record`, `paradigm_task_create` and other per-operation names, now removed | The family form only: `paradigm_lore` with `op: "record"` |
| Default roster | 10 to 26 agents by project type | Six: builder, tester, reviewer, security, designer, architect. The rest are on the bench |
| Agent definitions | `personality`, `expertise`, `transferable`, `contexts`, `behaviors` | A purpose, the mediums it judges, how it observes, what it writes, a few rules, tools, a model floor |
| Agent output | Free text | A receipt at the end, read by a hook |
| Delegation credit | Counted when the agent was launched | Counted when the reply carries a receipt that parses |
| Notes | Promoted from journal entries automatically; counters in each file | Written once with a trigger; handed over when the trigger is true; use is read from receipts |
| Habits | Two seed lists; some checks could not fire | One list; fourteen removed; a `block` habit can block |
| Hooks | A navigate reminder and a prompt gate | Both removed. New entries on Read, Agent, SubagentStart and SubagentStop |
| Lore | Always in the repository | In the repository, or private in your user home |
| `.purpose` | `tests:` lists | `tests:` is still read. New optional keys `situations` and `ways_in` |

A 9.0 CLI reads 8.x files that have not been migrated. Nothing stops working the moment you upgrade; `paradigm doctor` shows a "Paradigm version" row and a session start prints one line while steps are pending.

## `paradigm migrate --dry-run`

Prints exactly what would change and writes nothing. Trimmed output from this repository:

```
paradigm migrate
  Project: a-paradigm
  Last migrated with: 3.34.0

Pending steps (7)
  ● v9-config                    Would append paradigm_schema: '9.0' to .paradigm/config.yaml (1 file; no existing line changes)
  ● v9-project-notebooks         Would add derived triggers to notes in .paradigm/notebooks: 14 files
      112 notes of the default roster read; 0 already triggered; 0 external or retired (not touched); 39 with no derivable trigger (left untriggered)
      .paradigm/notebooks/security/nb-portal-yaml-mn53xthp.yaml: add trigger file:portal.yaml with trigger_derived: true (from a path); nothing else in the file changes
  ● v9-protocols                 Would convert 32 protocols to project notes and move them to the backup
```

Every file and field a step would touch is named. Read it before you apply.

## `paradigm migrate` and `--apply`

`paradigm migrate` asks before applying when you are at a terminal. `--apply` applies without asking. Away from a terminal (a script, an agent's shell) and without `--apply`, it prints the plan and stops.

One call does, in order: the pending steps, the docs Paradigm installs into `.paradigm/`, the hook scripts and settings entries, the index and the map, and the instruction files. You do not run `sync`, `hooks install` or `reindex` afterwards. A second run changes nothing and makes no backup.

A single-project migrate works on your current branch. `--branch` makes `paradigm/migrate-<version>` first.

## `paradigm migrate --home`

Some steps belong to the machine, not to a project: the agent profiles, notebooks and habits under `~/.paradigm`.

- They run only with `--home`. A project migrate and `--all` only count them and tell you.
- The command prints the home path before it does anything, and is a dry run unless you add `--apply`.
- State is in `~/.paradigm/migrate.yaml`; backups are in `~/.paradigm/migrate-backup/<version>-<timestamp>/`.
- A migrated home is still read correctly by 8.5, so a project still on the older CLI keeps working.

What the home steps do: the six default profiles get the 9.0 fields and lose `personality`, `expertise`, `transferable`, `contexts` and `behaviors`. Every other agent Paradigm shipped loses the same fields, gains a model floor, and is benched, not deleted. An agent you made yourself is not changed. Notes of the six default agents that have no trigger get one derived from their own words, marked `trigger_derived: true`. Seed habits 9.0 deleted are removed where your copy still holds the shipped text.

## `paradigm migrate --all`

Reports every Paradigm project this machine knows. Alone it is a dry run.

- Projects come from records the Paradigm MCP server left under `~/.paradigm/sessions/`, not from a disk walk. `--root <dir>` adds a folder to look under, two levels deep.
- `--all --apply` applies to each **clean** project on a new branch `paradigm/migrate-<version>`. A project with uncommitted tracked changes is skipped and named (`--allow-dirty` overrides).
- It commits only with `--commit`, and never pushes.
- It never writes the home. Run `paradigm migrate --home --apply` yourself.
- A project whose `.paradigm/config.yaml` does not read, or whose `.paradigm` is a symbolic link, is skipped by name.

## Permissions that would widen

Paradigm 9.0 has one tool per family, so a retired permission such as `mcp__paradigm__paradigm_lore_record` has only a wider replacement: `mcp__paradigm__paradigm_lore` also allows deleting lore. `paradigm migrate` does not make that choice for you:

- An `allow` entry that would grant more is left and listed on the worklist as `permission-would-widen`. It matches nothing in 9.0, so Claude Code asks you when the tool is used.
- In a terminal, `paradigm migrate` asks about these entries on their own, and the default is no.
- `paradigm migrate --apply --allow-wider-permissions` says yes for one project. It is refused with `--all`.
- `deny` and `ask` entries are still rewritten, because a retired name there no longer restricts anything.

## Backups, and how to go back

Every file a step replaces or removes is copied first, the instruction files, editor rules and MCP configs included:

| Scope | Backup folder |
|---|---|
| project | `.paradigm/migrate-backup/<version>-<timestamp>/` |
| home | `~/.paradigm/migrate-backup/<version>-<timestamp>/` |
| the older `legacy-tool-names` step | `.paradigm/backups/` |

The folder ignores itself in git, so a backup is never committed. A backup is never overwritten.

To go back:

1. **A project migrated on a branch:** do not merge the branch. Check out your previous branch and delete `paradigm/migrate-<version>`.
2. **A project migrated in place:** `git checkout -- .` restores tracked files. For untracked files, copy them back out of the backup folder; each file sits at its original relative path.
3. **The home:** copy the files back from `~/.paradigm/migrate-backup/<version>-<timestamp>/` to `~/.paradigm/`. To bring one benched agent back without restoring anything: `paradigm agent activate <id>`.
4. **The CLI:** `npm install -g @a-company/paradigm@8.5.0`. A migrated project and home are still readable by 8.5.

## What was removed, and what replaces it

<!-- docs-check: off -->
| Removed | Replacement |
|---|---|
| Per-operation tool names (`paradigm_lore_record` and the rest) | The family form: `paradigm_lore` with `op: "record"`. A call to an old name returns an error naming it. `paradigm migrate` rewrites old names in instruction files and habits |
| `paradigm_assessment` | `paradigm_lore`: an assessment is a lore entry, an arc is an `arc:<id>` tag |
| `paradigm graduate`, `paradigm_graduation`, `.paradigm/graduation.yaml` | Nothing. A habit's tier changed no behaviour. The file is moved to the backup |
| `paradigm agent sync` | Nothing. The expertise it wrote is no longer read |
| The navigate reminder hook | Nothing. The brief on first read carries what it pointed at |
| The prompt gate hook | Nothing. `paradigm migrate` deletes an installed copy Paradigm wrote, with its settings entry |
| Automatic promotion of journal entries to notebooks | `paradigm notebook add` with a trigger, or the Classroom with your ruling (`paradigm classroom rule`) |
| `paradigm_ambient` ops `promote`, `learn`, `learn_postflight`, `health`, `nominations`, `engage`; the `paradigm ambient` command | `paradigm upkeep` for rulings on notes; `paradigm relay` for what agents reported; `paradigm doctor` for health |
| `paradigm_notebook` op `promote` | `paradigm_notebook` op `add`, which validates the trigger |
| Nominations and debates | Nothing. A flag an agent raises reaches the relay |
| `appliedCount` and the other counters in a note | The record of what agents reported in receipts. Old counters are left in place and no longer written |
| Fourteen built-in habits that could not fire or tested only a file name | The map between symbols and checks, and the receipt |
| From generated instructions: the conventions list, agent onboarding, "before implementing", the hooks table, the maintaining list, the guidance table, the symbol count | The brief, and the `paradigm://guidance/*` resources |
| Ten Cursor rule files and four Copilot instruction files | One rule that always loads (`paradigm-core.mdc`). `paradigm sync` deletes the files it no longer writes; a rule file of your own is left alone |
| The `mcp.tools.legacy_listing` setting | Ignored |
| The university lesson "Orchestration Enforcement" | Removed with the habits it taught |
<!-- docs-check: on -->

## The worklist

Some things a command cannot decide: a doc you edited, a description that has grown too long, a protocol that names nothing that exists. They go on a worklist. Nothing blocks normal work while it is non-empty.

```bash
paradigm migrate --worklist            # grouped by kind, with counts
paradigm migrate --worklist --next 5   # five items as a prompt you can hand to an agent
paradigm migrate --worklist --json
```

`paradigm doctor` shows the count. On this repository today:

```
Migration worklist   189 items left for a person or an agent (description-over-size 16, doc-needs-review 16, file-no-owner 63, flow-no-situation 80, protocol-undecided 7, prune-candidate 7)
```

| Kind | Means |
|---|---|
| `file-no-owner` | source files in a folder no component owns (one item per folder) |
| `flow-no-situation` | a flow with no concrete case recorded |
| `description-over-size` | a `.purpose` description over 4,000 characters |
| `doc-needs-review` | a generated doc that may hold your own text, left untouched |
| `protocol-undecided` | a protocol the migration could not turn into a note |
| `tag-invalid` | a `@covers` tag that names nothing real |
| `prune-candidate` | a test file for a person to judge. Nothing deletes a test |
| `refusal-no-gate` | a gate checked in code and not declared, or a route listed with no gate |

`paradigm refactor deep` hands a bounded batch of these to agents your session starts. See [`paradigm refactor`](../commands/refactor.md).

## After migrating

1. `paradigm doctor`: the "Paradigm version" row should be ok.
2. In a session: `paradigm refactor quick` for a first read. It writes nothing.
3. `paradigm upkeep --list`: proposals about notes the migration raised. Rule on them at a terminal with `paradigm upkeep`.
4. If the project names itself (`repoId` in `.gnomon/project.yaml`) and you have it in more than one folder: `paradigm doctor` shows a "repo id" row for a folder whose name another folder already holds. That folder keeps its own records, shared with nothing, until you run `paradigm repo-id confirm` there at a terminal. `paradigm repo-id` shows the name in use.
5. If the project already has situations marked `confirmed` or `real-case`: run `paradigm situation confirm` on each once. A source word in a `.purpose` file is a claim; what counts is your ruling, kept in your home for that repository.
6. If this project's docs name Paradigm commands or tools: `paradigm docs check`.
7. Review the branch and merge it yourself.

## What a migration never does

Edit source or tests. Rewrite a `.purpose` description. Delete a note, habit, agent or protocol that is not in the backup first. Commit without `--commit`. Push. Change `~/.claude/settings.json`. Write the home from a project run or from `--all`.
