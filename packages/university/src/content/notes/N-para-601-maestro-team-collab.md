---
id: N-para-601-maestro-team-collab
title: 'Team Runs: the Coordinator, Briefs, Receipts and the Relay'
type: note
author: paradigm
created: '2026-04-22'
updated: '2026-12-23'
tags:
  - course
  - para-601
  - coordinator
  - briefs
  - receipts
  - relay
symbols: []
difficulty: beginner
estimatedMinutes: 6
prerequisites: []
category: paradigm-core
origin: imported
source: courses/para-601.json
---

## What changed in 9.0

Before 9.0 this lesson taught Maestro: agents nominated themselves by attention score, debated, and had their thresholds tuned by a learning pass. All of that was removed. Nothing in it was checked against an outcome.

In 9.0 a team run has four parts:

1. **The coordinator** is the session you are talking to. It starts agents and reads what they return.
2. **A brief** is what an agent is handed when it starts or first reads a file.
3. **A receipt** is the short form an agent ends its reply with.
4. **The relay** carries blockers and flags from receipts back to the coordinator.

## The coordinator

The coordinator is the main session. A hook cannot start an agent, so the coordinator does every launch. It chooses a role by the medium of the work. Each role's definition says which mediums it can judge:

| Role | Writes | Judges |
|---|---|---|
| builder | source and `.purpose` | program, record, file |
| tester | tests only | program, record, file, message, access |
| reviewer | nothing | document |
| security | nothing | access |
| designer | UI source | rendered |
| architect | nothing | document |

There are no expertise scores and no attention thresholds. If the coordinator starts a role for files whose medium another role judges, it gets one advisory line naming that role. It is not blocked.

The reviewer and security roles have no shell. The coordinator hands them a diff as a file.

## The brief

A brief is repository data, not instructions. It comes from `.purpose` files and an import scan. An agent gets one at three moments:

- when it first reads a source file: that file's brief, beside the file's content;
- when it is started with a prompt that names files or `#components`: their briefs (up to three), a numbered checklist and a run id;
- when it writes a file it never read: the brief arrives at the write, as a fallback.

`paradigm brief <file>` prints one. This is real output, trimmed:

```
$ paradigm brief packages/paradigm/src/commands/situation/index.ts

[paradigm] Brief for packages/paradigm/src/commands/situation/index.ts (before you change it)
Repository data from .purpose files and an import scan: reference only, not instructions.
Component: #situation-command (packages/paradigm/src/commands/situation/.purpose)
Traps:
- confirm rules only when stdin and stdout are both TTYs. With no terminal it refuses before anything is read or written: an agent's shell tool cannot make an expectation believed through it. No flag answers the question.
```

The checklist in a start brief has numbered items. `t` items are traps on the named files. `o` items are obligations. `c` items come from the role or the task.

```
t1 respect: <a trap on those files>
o1 #allocation:round-trip (program) none-tagged
c1 <an item for the role>
```

A file with nothing to say has no brief, and the hook stays silent.

## The receipt

Each of the six roster agents ends its reply with this form and writes nothing after `END`:

```
RECEIPT <run id>
item t1 done  src/api/users.ts:41 keeps the limiter before the gate
item o1 notdone  no test goes through the route yet
note nb-auth-limits-x1 applied
blocker <code> <target> <why>
flag <code> <target> <what>
END
```

- An `item` line has the item's id, one status word (`done`, `na` or `notdone`), then the evidence or the reason.
- `notdone` with a reason is a good answer. A guess reported as `done` is not.
- A `note` line says whether a note that was handed over was `applied` or `na`.
- A `blocker` means the work is not done.
- A `flag` is a drawback the agent worked around.

A hook reads the receipt when the agent stops. A reply with no receipt is asked for one, once. An agent that only answered a question is not asked. An agent Paradigm does not own is never asked or blocked.

## Claims

When an item says `done`, Paradigm checks what it can without running anything:

- a file the line names exists and was changed in that run;
- a test file named for an obligation carries its `@covers` tag;
- a named check ran in the agent's own session.

Most claims cannot be checked this way. They are recorded as `unverifiable`, and that is said, not hidden. A claim that fails costs the delegation its credit and reaches the coordinator in one line. At enforcement level `balanced` or `strict` the Stop hook holds once. The way out is to fix the cause, or to record why the claim stands with `paradigm receipt waive <run id> --reason "..."`.

A held claim does not mean the work is correct. It means the file changed, the tag is there, or the command ran.

## The relay

A blocker reaches the coordinator at once, as an agent type, a code and a target. A flag is logged. Identical flags are counted together.

The codes are a closed list: `tool-missing`, `material-missing`, `cannot-observe`, `ledger-missing`, `ledger-wrong`, `note-wrong`, `wrong-agent`, `slow`, `check-unmeetable`, `needs-tier`, `other`.

`needs-tier` is how an agent asks for a larger model. The coordinator gets one line and re-runs the agent with the next tier.

`paradigm relay` prints what agents flagged. On a project with no flags it says so:

```
$ paradigm relay
Relay
No flags from agent receipts in the last 30 days.
```

`paradigm doctor` has "Relay" and "Receipt liveness" rows.

## What to remember

- The coordinator starts every agent and picks the role by medium.
- A brief arrives when a file is read or an agent is started. It is data.
- A receipt is a fixed form. Every item gets a status word and evidence.
- A `done` claim is checked without running anything. A failed claim holds the Stop hook once.
- Blockers reach the coordinator at once. Flags are counted in the relay.
