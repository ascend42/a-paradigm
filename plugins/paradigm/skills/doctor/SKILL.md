---
name: doctor
description: Check that Paradigm is installed and working in this project. Runs `paradigm doctor` and explains each row that is not ok. Use when something seems wrong, after an upgrade, or when the user says "check paradigm health", "paradigm doctor", or "is paradigm set up correctly".
allowed-tools: Bash, Read
---

# Paradigm Doctor

`paradigm doctor` answers one question: is the installation and this project
working. It reads only. This skill runs it and explains the result. Do not rebuild
its checks by hand with file searches.

## Step 1: Run it

```bash
paradigm doctor
```

If there is no `.paradigm/` folder, stop and suggest `/paradigm:shift`.

## Step 2: Read the rows

Each row is ok, a warning, a failure, or a measurement. A measurement never changes
doctor's result. Show every row that is not ok, with its own `Fix:` line. The rows
that matter most after an upgrade:

| Row | What to do when it is not ok |
|---|---|
| Paradigm version | the project is behind the installed CLI: `paradigm migrate --dry-run`, then `paradigm migrate` |
| Claude Code hooks | `paradigm hooks install`, unless the plugin provides the hooks |
| Purpose files parse | fix the file it names; `paradigm lint` shows the line |
| portal.yaml, Gates | a gate used in code and not declared: add it to `portal.yaml` |
| Ledger paths | a `.purpose` names a file that is not there: correct or remove the path |
| Work map | "has not been built": `paradigm reindex` |
| Medium judges | a medium no roster agent can judge: activate an agent that can |
| Receipt liveness, Relay | see `/paradigm:health` |
| Upkeep | proposals about notes wait for a person: `paradigm upkeep` at a terminal |
| Migration worklist | `paradigm migrate --worklist` |
| Legacy tool names | old `paradigm_<family>_<op>` names in instruction files or permission lists; `paradigm migrate` rewrites the first, a person decides the second |

`paradigm doctor --json` has the full lists behind any row that shortens them.
`paradigm doctor --explain` says what each check reads.

## Step 3: Report

```
Paradigm doctor
  ok: <n>   warnings: <n>   failures: <n>

Not ok:
  <row>: <message>
    Fix: <the row's fix line>
```

Say what doctor does not cover: it counts findings, it does not list them. The full
lists (unowned files, obligations with no tagged check, flows with no situation,
stale names in docs) come from `paradigm refactor quick`, which also reads only.

Do not run a fix that writes without the user asking for it.
