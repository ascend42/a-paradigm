---
id: N-para-701-per-project-rosters
title: 'Lesson 5: The Six-Agent Roster and the Bench'
type: note
author: paradigm
created: '2026-04-22'
updated: '2026-12-23'
tags:
  - course
  - para-701
  - roster
  - bench
  - default-six
symbols: []
difficulty: beginner
estimatedMinutes: 6
prerequisites: []
category: paradigm-core
origin: imported
source: courses/para-701.json
---

## Six on the roster, the rest on the bench

Paradigm bundles 68 agent templates. Six are the default roster: builder, tester, reviewer, security, designer and architect. The other 62 are the bench. A bench agent is installed and is handed nothing until you bring it in.

Before 9.0 a roster was picked by project type, and a project with no `roster.yaml` treated every installed agent as active. In 9.0 `paradigm shift` and `paradigm agent roster init` write the same six for every project type.

```
$ paradigm agent roster init

Agent Roster Initialized

  Project: shop
  Detected type: generic
  Active agents: 6 of 68

  architect, builder, designer, reviewer, security, tester

✓ Roster written to .paradigm/roster.yaml
  Modify with paradigm agent roster add/remove <agent-id>
```

The file it writes:

```yaml
version: '1.0'
project: shop
type: generic
active:
  - architect
  - builder
  - designer
  - reviewer
  - security
  - tester
```

An existing `roster.yaml` is never changed by `init`.

## What the six are for

| Id | Writes | Judges |
|---|---|---|
| `builder` | source and `.purpose` | program, record, file |
| `tester` | tests only | program, record, file, message, access |
| `reviewer` | nothing | document |
| `security` | nothing | access |
| `designer` | UI source | rendered |
| `architect` | nothing | document |

"Judges" is the list of mediums a role can observe. A role is chosen for work by its medium, not by a score.

## Reading a definition

`paradigm agent show <id>` prints what a 9.0 definition holds: its purpose, what it judges, how it observes, what it writes, its tier and model, whether it is on the roster or the bench, and where its file lives.

```
$ paradigm agent show tester

  Role: Unit and integration test engineer
  Purpose: You find out whether the work does its job, by running it and observing the outcome where it exists.
  Judges: program, record, file, message, access
  Observes by: running commands; reading stored records; opening produced files
  Writes: tests-only
  Tier: haiku floor, runs on haiku
  Receipt checked by: reviewer
  Paradigm tools: status, search, related, ripple, navigate, gates_for_route, retrieve
  Standing: roster
  File: ~/.paradigm/agents/tester.agent (global)
```

`paradigm agent list` shows the same in two lines for each agent. A bench agent has no definition, and the list says so:

```
  advocate (Jinx) — Devil's advocate and assumption breaker
    No 9.0 definition | Tier: opus floor, inherits the session's model
    On the bench | ~/.paradigm/agents/advocate.agent

  architect (Arky) — System architect
    You design. You analyse the request, choose an approach and write a specification a builder can follow.
    Judges: document | Writes: none | Tier: sonnet floor, inherits the session's model
    On the roster | ~/.paradigm/agents/architect.agent
```

A profile that still carries 8.x fields (personality, expertise, transferable patterns) is labelled "8.x profile, not yet migrated". The next step is `paradigm migrate`.

## Bench and activate

The roster is per project. Benching an agent removes it from this project's `roster.yaml`. Nothing is deleted.

```
$ paradigm agent bench designer

  Agent "designer" removed from this project's roster.
  Orchestration does not dispatch it in this project. Its profile stays where it is.

$ paradigm agent activate designer

  ▶ Agent "designer" added to this project's roster.
  Orchestration can dispatch it in this project. The roster is per project.
```

After `bench`, `paradigm agent show designer` prints `Standing: bench`. The `.agent` file, the agent's notebook and its project state are all still on disk.

`paradigm agent roster add <ids...>` and `paradigm agent roster remove <ids...>` do the same for several agents at once.

## What a bench agent does not get

- Orchestration does not dispatch it.
- It is handed no notes. Only the six roster roles get notes by trigger.
- It has no generated plugin agent. The six plugin agents are generated from the six templates.

## Moving from 8.x

On a machine that used 8.x, `paradigm migrate --home` is a dry run that lists every file and field it would change. With `--apply` it gives the six defaults the 9.0 fields, removes personality, expertise, transferable, contexts and behaviors from every agent Paradigm shipped, and marks the shipped agents outside the six as benched. It deletes none. An agent you made yourself is left alone. Each file is backed up first.

A project's own `roster.yaml` is not touched by the migration.

## What to remember

- The default roster is six agents, the same for every project type.
- Everything else Paradigm ships is on the bench: installed, not dispatched, handed no notes.
- `bench` and `activate` change one project's `roster.yaml` and delete nothing.
- `paradigm agent show` prints the 9.0 definition, the standing and the file.
