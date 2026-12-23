---
name: agents
description: Manage the agent roster. Shows the six default agents and the bench, activates or benches an agent, adds one to the project roster, installs one from GitHub. Use when the user says "agents", "show my agents", "activate agent", "bench agent", "install agent", or wants to manage their agent team.
---

# Agent Roster

Paradigm ships six default agents: **builder, tester, reviewer, security, designer,
architect**. Each is generated from one definition and ends its work with a receipt.
Every other bundled agent is on the bench: installed, not dispatched, and one command
away.

An agent definition holds what Paradigm reads: a purpose, the mediums it can judge,
how it observes, what it writes, a few rules, its tools, its model floor, and who
checks its receipt. It holds no personality, expertise score or success rate.

## Step 1: Read the roster

```
paradigm_agent({op:'list', scope: "all"})
```

## Step 2: Do one thing

### roster (the default)

Show the active agents and the bench as returned. For each: id, one line of purpose,
the mediums it judges. Do not print scores or rates; none are kept.

```
Active (6): builder, tester, reviewer, security, designer, architect
Bench: <ids as returned>
```

### activate <id>

```
paradigm_agent({op:'activate', id: "<agent-id>"})
```

From a terminal: `paradigm agent activate <id>`. To put it on this project's roster
(`.paradigm/roster.yaml`): `paradigm agent roster add <id>`.

### bench <id>

```
paradigm_agent({op:'bench', id: "<agent-id>"})
```

From a terminal: `paradigm agent bench <id>`. Nothing is deleted.

### show <id>

```
paradigm_agent({op:'get', id: "<agent-id>"})
```

Show the purpose, the mediums it judges, its tools, its model floor, and how many
notes it has. To see what it would be handed for a file:
`paradigm brief <file> --agent <id>`.

### set up a project roster

`paradigm agent roster init` writes the six defaults for any project type and prints
other agents a project of that type may want, as a suggestion. An existing
`roster.yaml` is not changed.

### install <source>

GitHub only: `github:<user>/<repo>` or `github:<user>/<repo>/<path>`.

1. Fetch the `.agent` YAML from the repository and show it to the user.
2. Save it to `~/.paradigm/agents/<id>.agent` only after the user agrees.
3. Say that an installed agent is not one of the six generated definitions: Paradigm
   does not ask it for a receipt and does not block it.

If the source format is unclear, ask.

## Step 3: One-line status

Active count, bench count. If the user asked how the agents are doing, that is
`/paradigm:team` (this session) or `/paradigm:health` (the machinery).
