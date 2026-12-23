# paradigm docs check

List names in this project's docs that no longer exist. Reads only. Exit 1 when anything is found.

```bash
paradigm docs check                 # the default set of docs
paradigm docs check docs/guides     # only these files or folders
paradigm docs check --json
```

## What it reports

| Kind | A finding is |
|---|---|
| `command` | a `paradigm <command> [sub]` the CLI does not register. The command tree is read from the program, not from help text |
| `tool` | a `paradigm_<tool>` that is not a tool: a per-operation name removed in 9.0, or a removed family |
| `tool-op` | a real tool named beside an op it does not have |
| `hook` | a `paradigm-*.sh` script Paradigm does not ship |
| `config-key` | a key 9.0 ignores, or a dotted key under a section of `.paradigm/config.yaml` whose schema does not hold it (only on a line that names `config.yaml`) |
| `version` | a Paradigm version older than the previous minor, on a line that presents it as current |

Each line is `file:line`, the kind, the name, and a replacement when the tool knows one:

<!-- docs-check: off -->
```
docs/guides/agents.md:128  command  paradigm agent sync  ->  removed in 9.0; nothing replaces it
docs/guides/university.md:57  tool  paradigm_university_search  ->  paradigm_university({op:'search'})

docs check: 188 stale names in 51 of 375 files (command 71, tool 85, tool-op 27, config-key 2, version 3); 131 skipped as history.
```

<!-- docs-check: on -->

(This repository before the 9.0 docs sweep.)

## What is read

By default: `README.md`, `docs/**`, `.paradigm/docs/**`, `.paradigm/specs/**`, each `plugins/<name>/skills/**/SKILL.md`, plugin and package READMEs, the text sources under `pages/`, and university notes, quizzes and paths.

## What is skipped as history

A record of the past is not a claim about the present:

- changelogs, lore, research, decisions, `docs/specs/**` (a design spec describes the day it was written), `docs/private/**`, `docs/competitive/**`, `docs/runbooks/**`;
- any file whose first 15 lines carry a status line saying `superseded`, `historical`, `archived` or `withdrawn`, or the comment `<!-- docs-check: history -->`;
- a region between `<!-- docs-check: off -->` and `<!-- docs-check: on -->`;
- **a line that says the thing is gone** ("removed", "no longer", "replaced", "deprecated", "legacy" and similar). This is what lets a migration guide name what was removed.

A path you name on the command line is checked even when it would be skipped.

## The allow file

`.paradigm/docs-check-allow.yaml`:

```yaml
# Replace the default set of docs.
include:
  - README.md
  - docs/**/*.md

# More history, skipped whole.
history:
  - docs/guides/v6-migration.md

# Names to accept, everywhere or in files matching a glob.
allow:
  - paradigm frobnicate
  - name: paradigm decision record
    file: docs/guides/decisions.md
```

## What it cannot see

It checks names, not meaning. A sentence with no command, tool, hook or key in it passes whatever it says. A clean run means no stale name was found. It does not mean the docs are correct. Flags on a command line, `PARADIGM_*` variables, file paths and links are not checked.

## In `paradigm refactor`

`paradigm refactor docs quick` and `paradigm refactor quick` print the same count as one line:

```
docs        375 checked | 188 stale names in 51 files (command 71, tool 85, tool-op 27, config-key 2, version 3). The list: paradigm docs check
```

## Related

- [`paradigm refactor`](./refactor.md)
