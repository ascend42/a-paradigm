# paradigm refactor

The whole-project pass over a project's Paradigm layer: the ledger and symbols, the map between symbols and checks, generated docs and instructions, agent and note files. It lists what is left. It does not change source behaviour.

```bash
paradigm refactor quick            # the assessment, printed. Reads only
paradigm refactor                  # on a branch: migrate, assess again, write the report, close
paradigm refactor deep             # the same, then work orders for agents
paradigm refactor status           # the change against the first statement. Reads only
paradigm refactor continue         # resume where the run stopped
paradigm refactor close            # the closing statement and one lore entry
paradigm refactor home             # the home steps, as a dry run (--apply applies them)
```

A call is at most one scope word and one depth word, in either order. Scope: `project` (the default), `ledger`, `tests`, `docs`, `agents`, `home`, a path, or a symbol. Depth: `quick`, none (the default), or `deep`.

## What the default depth does

1. **Checks.** It refuses, and writes nothing, when tracked files have uncommitted changes (`--allow-dirty` goes ahead), when `.paradigm` is a symbolic link, or when `.paradigm/config.yaml` does not read.
2. **A first statement.** The mechanical assessment, taken before anything is written.
3. **A branch.** `paradigm/refactor-<yyyymmdd>`, made from where you are. It never works on your default branch. If nothing in the repository ends up changed, you are put back where you were and the branch is removed.
4. **Migrate.** The same run as `paradigm migrate --apply`, with a backup of every file it replaces. It then checks that a second run would change nothing, and says so.
5. **A second statement,** and the report: `.paradigm/refactor/report.md` and `report.json`. The folder holds its own `.gitignore`: the report lists weaknesses and is never committed. `run.json` beside them is the run record.
6. **Close.** The statement is printed: what was done, the damage (what the project claims against what is held), each number that changed, the top items, the worklist, and what to do next. One lore entry is recorded.

Nothing is committed, pushed or merged. Review the branch and merge it yourself.

## The lore entry: private or public

`close` records one lore entry: what was done, the damage before and after as numbers, and what is left on the worklist. It states weaknesses, so you choose where it goes when the run starts:

| How | Where it goes |
|---|---|
| `--private` | Your user home, per repository. Never in the repository |
| `--public` | `.paradigm/lore/` in the repository, on the branch |
| `refactor.findings_home: user \| repo` in `.paradigm/config.yaml` | That home, for every run |
| None of these, at a terminal | You are asked once |
| None of these, away from a terminal | Private |

## deep: agents work the list, and you launch them

`paradigm refactor deep` calls no model and starts no agent. After the default stages it prints **work orders**: which agent role takes which items, with the files and the obligation keys. Your session's coordinator starts those agents; each returns a receipt.

1. `paradigm refactor deep` prints the **team** stage: at most five launches (the architect, and security, tester, designer and reviewer where the project has something for them), at most seven items each. They judge; they change no file.
2. `paradigm refactor continue` reads the receipts. With all of them in, it prints the **work** stage: at most four launches and thirty items (`--items <n>` lowers it), a builder for `.purpose` items and a tester for tags. If a receipt is missing it says whose; `--skip-missing` moves on without it.
3. `paradigm refactor continue` again reads those receipts, rebuilds the map, takes the final statement and closes.

`--no-team` makes `deep` the default depth. `--json` gives one document with `team` or `work` and a `next` list, for a skill to read.

A run is continued and closed only from its own branch.

A receipt answers an order only when it carries that order's id (`order ro-…`, printed in the prompt line). A run whose stage was handed out by a build from before orders had ids can never be answered: `continue` says so, exits non-zero and names the way out, `paradigm refactor close` and then the run again (`--skip-missing` also moves on). It does not wait.

## The docs scope

`paradigm refactor docs quick` runs [`paradigm docs check`](./docs-check.md) and prints its count: names in the project's docs that no longer exist. `paradigm refactor quick` (the project scope) prints the same line. Hand-edited generated docs and the always-loaded size are listed under "NOT LOOKED AT".

## status

```bash
paradigm refactor status
```

Each counted line that differs from the first statement taken in this project, the worklist, the stage the run is at, and who a hand-out is still waiting for. It reads only.

## home

`paradigm refactor home` is `paradigm migrate --home`: it prints the home path first and is a dry run unless you add `--apply`. A project scope never implies it. See [`paradigm migrate`](./migrate.md).

## What it never does

Push, publish, merge, open a pull request, delete a test, rewrite a `.purpose` description, change source, work on the default branch, or write under your home folder anything but its own records (a closed run, a private lore entry) and, for the scope `home`, what `paradigm migrate --home` does with its backup.

## Related

- [`paradigm migrate`](./migrate.md): the migration alone, and the worklist
- [`paradigm doctor`](./doctor.md): the health check
- [`paradigm docs check`](./docs-check.md), [`paradigm situation`](./situation.md), [`paradigm upkeep`](./upkeep.md), [`paradigm relay`](./relay.md), [`paradigm receipt`](./receipt.md), [`paradigm brief`](./brief.md), [`paradigm notebook`](./notebook.md), [`paradigm trial`](./trial.md)
