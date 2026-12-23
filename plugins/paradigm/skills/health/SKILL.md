---
name: health
description: Check that the agent machinery is working. Reads the doctor rows for briefs, receipts, the relay, the work map and note upkeep. Use when the user says "health", "agent health", "are receipts working", "how are agents doing", or wants to know if briefs and receipts are being delivered and read.
allowed-tools: Bash, Read
---

# Agent Machinery Health

You are reporting whether the parts that hand agents what they need, and check what
comes back, are working in this project. Report what the commands print. Do not
compute scores of your own.

## Step 1: Doctor

```bash
paradigm doctor
```

Read these rows and show each as printed:

| Row | Says |
|---|---|
| Paradigm version | whether the project is behind the installed CLI, and how many migrate steps are pending |
| Claude Code hooks | whether the hooks are installed, and which entries are missing |
| Hook timings | whether a hook is over its budget or was killed |
| Work map | components by ownership, ways in, obligations by state, valid and invalid tags |
| Medium judges | mediums the project's situations use that no roster agent can judge |
| Receipt liveness | whether Paradigm agents are returning receipts that parse |
| Relay | open blockers and flags from receipts |
| Upkeep | proposals about notes waiting for a person |
| Migration worklist | items left for a person or an agent |

A row that says a thing has not been built or not been run means exactly that. Say
"not run", not "fine".

## Step 2: What agents reported

```bash
paradigm relay
```

It prints what agents flagged in their receipts, collected by code and target, for
the last 30 days (`--days <n>` changes the window). A `claim-failed` entry means an
agent said an item was done and the check of that claim failed.

## Step 3: What waits for a person

```bash
paradigm upkeep --list
```

It lists proposals about notes: correct a trigger, revise a body, retire a note, turn
a recurring flag into a task or a note. Only a person rules on them, at a terminal,
with `paradigm upkeep`. Do not run that for them.

## Step 4: Report

```
Agent machinery
  Version:   <row>
  Hooks:     <row>
  Receipts:  <row>
  Relay:     <n blockers, n flags, or none>
  Work map:  <row>
  Upkeep:    <n proposals waiting, or none>
```

Then one line per problem, with the command that addresses it:

- project behind: `paradigm migrate --dry-run`
- hooks missing: `paradigm hooks install` (or the plugin provides them)
- map not built: `paradigm reindex`
- a medium nobody can judge: `paradigm agent activate <id>` for an agent that can
- proposals waiting: the person runs `paradigm upkeep`
- for the full lists behind any count: `paradigm refactor quick`
