---
id: N-para-701-learning-feedback-loop
title: 'Lesson 9: How Feedback Reaches an Agent in 9.0'
type: note
author: paradigm
created: '2026-04-22'
updated: '2026-12-23'
tags:
  - course
  - para-701
  - receipts
  - notes-with-triggers
  - upkeep
symbols: []
difficulty: beginner
estimatedMinutes: 6
prerequisites: []
category: paradigm-core
origin: imported
source: courses/para-701.json
---

## What this lesson used to teach

Before 9.0 this lesson described a six-phase loop. A verdict moved an agent's confidence on a symbol by a fixed step (+0.03, -0.02, -0.01). A postflight pass wrote journal entries. Journal entries were promoted into notebooks. A nomination engine scored events against attention patterns.

9.0 removed all of it. The numbers were ones an agent gave itself or earned by being present, and nothing tied them to an outcome. No profile is updated from lore or from a verdict. An agent prompt prints no confidence and no success rate.

What 9.0 keeps is smaller, and each step is checked or ruled on by a person.

## Step 1: the work comes back as a receipt

An agent ends its reply with a receipt. Each item is `done`, `na` or `notdone`, with evidence or a reason. A hook reads it when the agent stops.

```
RECEIPT r-7f3a
item t1 done  src/api/users.ts:41 keeps the limiter before the gate
item o1 notdone  no test goes through the route yet
note nb-auth-limits-x1 applied
flag ledger-missing #users-api  no trap says the limiter order matters
END
```

A `done` claim is checked without running anything: the named file changed in the run, the named test carries its tag, the named check ran. Each run records how many claims were checked, held, failed or could not be verified.

## Step 2: what went wrong is a flag or a blocker

A `blocker` reaches the coordinating session at once. A `flag` is logged, and identical flags are counted together. `paradigm relay` prints them by code and target.

A flag is the raw material for a correction. `ledger-missing` says a `.purpose` file is silent about something. `note-wrong` says a note the agent was given is wrong. `check-unmeetable` says a check cannot be run as written.

## Step 3: what should be remembered is a note with a trigger

A note has a trigger, which the machine matches, and one line of context, which the agent reads.

| Trigger | True when |
|---|---|
| `file:<glob>` | the agent reads a file the glob matches |
| `symbol:<#name>` | the work touches that symbol |
| `medium:<name>` | the work is in that medium |
| `situation:<id>` | a named situation holds, such as `release` or `schema-change` |

Only one writer adds a note: `paradigm notebook add`, which is the same function as `paradigm_notebook` op `add`. It checks each trigger against the repository and refuses one that matches nothing. A note with no trigger is found by search and is never handed over.

## Step 4: the note's use is recorded

A note is handed to a roster agent with its receipt line. The agent answers `note <id> applied` or `note <id> na <why>`. When the agent stops, one row is written for each delivered note: `applied`, `na` or `unreported`.

This is a record of use. `applied` does not mean the note helped.

## Step 5: a note that keeps missing goes quiet

After 3 `na` answers from 3 runs with no `applied` in its last 10 deliveries, a note is no longer handed over. For a trigger a migration derived, 2 `na` answers are enough. The note stays on disk and in search. Nothing in its file changes. Your own notes never go quiet this way.

## Step 6: a person rules in upkeep

`paradigm upkeep` is the queue of proposals about notes. It is the only place they are ruled on.

| Proposal | Raised when |
|---|---|
| correct a trigger | a note's trigger looks wrong |
| revise a body | a run failed after applying exactly one note |
| retire a note | it has been quiet for 60 days, or is a duplicate |
| turn a flag into a task or a note | agents raised the same flag 3 times across 2 sessions |

It runs only at a terminal and asks about each one. Nothing is applied on its own. No agent, skill or `paradigm refactor` runs it. `paradigm upkeep --list` shows what waits and writes nothing:

```
$ paradigm upkeep --list

Upkeep
No proposal waits for a ruling.
```

## The Classroom, kept as a gated term

A journal entry becomes a note only under a person's ruling. `paradigm classroom rule <agent> <journalIds...>` shows each entry and asks once, at a terminal. No flag skips the question. Without that ruling, `paradigm_classroom` op `promote` refuses the entry.

## The path, end to end

```
1. A tester returns a receipt with: flag ledger-missing #users-api ...
2. The same flag is raised 3 times across 2 sessions.
3. paradigm upkeep proposes turning it into a note or a task.
4. A person rules: a note for security, trigger file:src/api/**/*.ts.
5. The next security agent that reads a matching file is handed the note.
6. Its receipt says: note nb-... applied. One row is written.
```

Every step that changes what an agent is handed passes through a check or a person. Nothing adjusts itself.

## What to remember

- There are no confidence scores, verdict deltas, nominations or automatic promotion in 9.0.
- A receipt and its flags are how an agent reports what went wrong.
- A note needs a trigger that matches something, and one writer adds it.
- Note use is recorded as `applied`, `na` or `unreported`. A note that keeps missing goes quiet.
- Changes to notes are proposed in `paradigm upkeep` and ruled on by a person at a terminal.
