# paradigm migrate

Bring a project up to the Paradigm you have installed. One call.

## The one-call rule

After you upgrade the CLI (or the plugin), run `paradigm migrate` in a project and nothing else. It does, in order:

1. Every pending migration step, oldest version first.
2. The docs Paradigm installs into `.paradigm/` (`specs/`, `docs/`).
3. The hook scripts and settings entries (`paradigm hooks install`).
4. The symbol index and the import scan (`paradigm reindex`).
5. The instruction files: `CLAUDE.md`, `AGENTS.md`, editor rules, `.paradigm/.gitignore` (`paradigm sync`).

Steps 3 to 5 call the same functions as the commands named, so there is one implementation of each. You do not need to run `sync`, `hooks install` or `reindex` after a migrate.

A second run reports nothing to do, changes no file and makes no backup.

## Usage

```bash
paradigm migrate --dry-run     # what would change; writes nothing
paradigm migrate               # asks before applying (at a terminal)
paradigm migrate --apply       # applies without asking
```

Without `--apply` and without a terminal (a script, an agent's shell) it never prompts: it prints the plan and stops.

The summary at the end lists the steps applied, the files changed, the backups made, and what still needs a person or an agent.

## Every project on the machine

```bash
paradigm migrate --all                    # a dry run: one table, nothing written
paradigm migrate --all --apply            # apply to each clean project
paradigm migrate --all --apply --commit   # and commit each one
```

The table has one row per project: project, config version, the version it was last migrated with, pending steps, result. The first row is the home (`~/.paradigm`).

**Which projects.** The ones this machine already knows: every project the Paradigm MCP server has been started in leaves a record under `~/.paradigm/sessions/`. Records whose folder is gone, temp directories, anything inside `node_modules`, and worktree checkouts of a listed project are left out. There is no disk walk. To add a folder of projects the machine has not seen yet:

```bash
paradigm migrate --all --root ~/code --root ~/clients
```

Each `--root` is scanned two levels deep for `.paradigm/config.yaml`.

**What `--all --apply` does in someone else's repository.**

| Rule | Detail |
|---|---|
| Home steps first | Once per machine, before any project |
| A dirty project is skipped | Uncommitted changes to tracked files. The row says so. `--allow-dirty` migrates it anyway |
| A new branch | `paradigm/migrate-<version>`, from the current HEAD. `--no-branch` stays on the current branch |
| Nothing changed | The original branch is restored and the new branch removed |
| An old migrate branch | If `paradigm/migrate-<version>` already exists the project is skipped: merge or delete it first |
| No commit | Unless `--commit`: one commit, `chore(#paradigm-migrate): migrate to <version>`, holding only the files the migration changed |
| No push | Never |
| One project fails | It is reported and the run continues. The exit status is non-zero only then |

## One project, on a branch

A single-project migrate works on the branch you are on. Ask for the migrate branch with `--branch`:

```bash
paradigm migrate --apply --branch
```

With `PARADIGM_TRIAL=1` set, a migrate refuses to run on the default branch or with a dirty tree.

## The home (`~/.paradigm`)

Some steps belong to the machine, not to a project: the agent roster in `~/.paradigm/agents/`, notebooks in `~/.paradigm/notebooks/`, your own habits.

```bash
paradigm migrate --home            # a dry run
paradigm migrate --home --apply
```

- A project migrate never runs them. It says `N home steps pending: run paradigm migrate --home`.
- They keep their state in `~/.paradigm/migrate.yaml` and their backups in `~/.paradigm/backups/<version>-<timestamp>/`.
- Every home step leaves the home readable by the previous release, so a project still on the older CLI keeps working.

This version ships no home step.

## What is left for a person or an agent: the worklist

Some things a command cannot decide: a doc you edited, a description that has grown too long.

```bash
paradigm migrate --worklist            # grouped by kind, with counts
paradigm migrate --worklist --next 5   # five items as a prompt you can hand to an agent
paradigm migrate --worklist --json
```

An item is `{ id, kind, target, why }`, with `role` and `file` when the step knows them.

- **Derived items** are computed each time you ask and never stored: fix the cause and the item is gone.
- **Items a step emitted** (a file it left alone because you edited it) are stored in `.paradigm/migrate.yaml`, which is committed so a team works one list. Each is dropped as soon as its step sees it is fixed.

Kinds today:

| Kind | Means |
|---|---|
| `description-over-size` | A component description over 4,000 characters |
| `doc-needs-review` | A doc under `.paradigm/` that differs from the one Paradigm ships and is not recorded as unedited, so it was left |
| `doc-obsolete` | A doc Paradigm installed and no longer ships |
| `config-unreadable` | `.paradigm/config.yaml` does not load, so the instruction files were not regenerated |

Nothing blocks normal work while the list is non-empty. `paradigm doctor` shows the count.

## Knowing a project is behind

- **`paradigm doctor`** has a `Paradigm version` row: `project migrated with X, CLI is Y, N steps pending`. It warns only when steps are pending.
- **A new session** prints one line when steps are pending:

  ```
  Paradigm 9.0.0 is installed; this project was last migrated with 8.5.0 (6 steps pending). Run: paradigm migrate --dry-run
  ```

  The count is cached per project and CLI version (`.paradigm/.migrate-status`, gitignored), so a session start reads a file and starts no process. After an upgrade the count is measured once in the background, and the line shows from the next session.

`.paradigm/migrate.yaml` records the CLI version the project was last migrated with.

## From an agent

`paradigm_migrate` is an on-demand MCP tool: `paradigm_tool_activate({feature:'migrate'})`.

| Op | Does |
|---|---|
| `status` | Read-only. The version last migrated with, the pending count the installed CLI last measured, worklist counts |
| `apply` | Runs the project migration (the same run as `paradigm migrate --apply`). This project only: never the home, never `--all`. It makes no branch and no commit, and refuses on the default branch unless you pass `allowDefaultBranch: true` |

Hook scripts and settings entries are read when a session starts, so changes to them take effect in the next session.

## Options

| Flag | Meaning |
|---|---|
| `--dry-run` | Print what would change; write nothing |
| `--apply` | Apply without asking |
| `--all` | Every known project (a dry run unless `--apply`) |
| `--root <dir>` | With `--all`: also look under `<dir>`. Repeatable |
| `--allow-dirty` | With `--all --apply`: do not skip dirty projects |
| `--branch` / `--no-branch` | Work on `paradigm/migrate-<version>` / stay on the current branch |
| `--commit` | With `--all --apply`: one commit per changed project |
| `--home` | The home-scope steps (a dry run unless `--apply`) |
| `--worklist` | Print the worklist. With `--next <n>`: a prompt-ready batch |
| `--status` | Pending steps and worklist counts; read-only |
| `--list` | Every step with its status |
| `--only <ids...>` | Only these steps |
| `--category <cat>` | Only one category: `directory`, `config`, `template`, `hook`, `schema`, `format`, `agent`, `docs` |
| `--no-sync` | Skip the reindex and the instruction files |
| `-f, --force` | Run steps again even if recorded as applied |
| `--json` | One JSON document |
| `-v, --verbose` | Every file, each step's detail, and the output of the commands the steps call |

## What a migrate never does

- Edit your source or test files.
- Rewrite text you wrote: in an instruction file only the region between the `paradigm:begin` and `paradigm:end` markers is replaced; a hook script is refreshed only if Paradigm wrote it; a doc is refreshed only if it is unchanged since Paradigm wrote it.
- Add an editor you do not use: it refreshes the instruction files, hooks and MCP config already in the project. (A project with no instruction file at all gets the default set, as `paradigm sync` does.)
- Change a file without a backup when that file could hold your text. Backups go to `.paradigm/backups/`; a replaced hook script is kept beside the new one as `<name>.bak`.
- Commit without `--commit`, or push.

## Related

- [`paradigm sync`](./sync.md): the instruction files alone
- [`paradigm doctor`](./doctor.md): the health check, including the `Paradigm version` row
