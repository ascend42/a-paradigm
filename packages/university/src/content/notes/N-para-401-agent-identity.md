---
id: N-para-401-agent-identity
title: 'Agent Identity: Definitions, Not Profiles'
type: note
author: paradigm
created: '2026-04-22'
updated: '2026-12-23'
tags:
  - course
  - para-401
  - agent-files-are
  - two-storage-scopes
  - definitions-not-profiles
symbols: []
difficulty: beginner
estimatedMinutes: 3
prerequisites: []
category: paradigm-core
origin: imported
source: courses/para-401.json
---

## Agent Identity: Definitions, Not Profiles

Updated for Paradigm 9.0. Earlier releases gave each agent a profile with a personality, per-symbol expertise scores and success rates. Those were numbers an agent gave itself, and nothing checked them. 9.0 replaced them with a short definition that holds only what Paradigm reads.

### What a `.agent` file holds

- **`purpose`**: one sentence saying what the agent is for
- **`judges`**: the mediums it can observe: `program`, `record`, `file`, `rendered`, `message`, `document`, `access`
- **`observe`**: how it observes (running commands, rendering, reading a diff)
- **`writes`**: what it may change: `source`, `tests-only` or `none`
- **`rules`**: a few rules that hold for every task
- **`tools`** and **`paradigm_tools`**: the tools it is given
- **`tier`**: its starting model (`floor`) and when to go up
- **`receipt_checked_by`**: the role that re-checks its receipt

The fields `personality`, `expertise`, `transferable`, `contexts` and `behaviors` are gone from the six default agents and from the bundled bench templates. Recording lore no longer changes an agent's file, and an agent prompt no longer prints a confidence or a success rate.

### Two storage scopes

- `~/.paradigm/agents/<id>.agent`: the machine home, used in every project
- `.paradigm/agents/<id>.agent`: a project's own definition, which takes priority

### The six defaults and the bench

The default roster is builder, tester, reviewer, security, designer and architect. Their plugin definitions are generated from the `.agent` templates and one shared body, so a role's wording lives in one place. Every other bundled agent is on the bench: installed, not dispatched.

### Who should do this work?

Not a score. The medium map says which agent types can observe which medium: `rendered` goes to the designer, `access` to security and the tester, `document` to the reviewer and the architect. When an agent is handed an obligation in a medium it cannot observe, the coordinator is told who can judge it. `paradigm doctor` has a "Medium judges" row for mediums nobody on the roster can judge.

### What an agent carries between sessions

Its notes. A note has a trigger and is handed to the agent when the trigger is true of its work. What the agent did with it (`applied` or `na`) is read from its receipt.

### CLI Commands

- `paradigm agent list`: show every definition
- `paradigm agent show <id>`: one definition
- `paradigm agent create <id>`: create a new `.agent` file in `~/.paradigm/agents/`
- `paradigm agent activate <id>` and `paradigm agent bench <id>`: bring a benched agent in, or take one out
- `paradigm agent roster add <id>`: put an agent on this project's roster
