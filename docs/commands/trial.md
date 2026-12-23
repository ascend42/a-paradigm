# paradigm trial

The field trial's hand-back for one project: note a finding, and collect one report.

```bash
paradigm trial note "the brief for src/api/users.ts named a trap that was fixed last month"
paradigm trial report
paradigm trial report --stdout
```

## note

Records one finding in your own words. It is kept outside the repository. `--root <dir>` names the project; `--json` prints the result as JSON.

## report

Writes one Markdown file for this project: the refactor run, the migrate result, hook timings, receipts, flags and your notes.

| Option | Meaning |
|---|---|
| `--out <file>` | where to write it (default: `.paradigm/refactor/trial-report.md`, which is not committed) |
| `--stdout` | print it instead of writing a file |
| `--root <dir>` | the project (default: the current folder) |
| `--json` | the same as data |

The report holds no file contents and no path under your home folder, so it can be handed to someone else.

## Trying a branch build in another project

A build that is not published can be packed and installed elsewhere:

```bash
node packages/paradigm/scripts/trial-pack.mjs --tag trial.1
```

It packs the built CLI and the plugin into a folder and prints the install and go-back commands.

## Related

- [`paradigm refactor`](./refactor.md): the report reads the run record it wrote
