---
name: teach
description: Teach an agent a rule or pattern by writing a note with a trigger into its notebook. Use when the user says "teach", "train agent", "agent should know", "remember this for agent", or wants to give an agent a standing instruction.
---

# Teach an Agent

You are writing a note into an agent's notebook. A note has a trigger, which the
machine matches, and a context line, which the agent reads. A note with a trigger is
handed to that agent when the trigger is true of its work. A note with no trigger is
found by search and is never handed over.

Nothing is promoted and nothing is scored. The note is written once, by one writer,
and that writer refuses a trigger that matches nothing.

## Step 1: Agent and instruction

From the user's words, find:

- **Agent**: which roster agent learns it (builder, tester, reviewer, security,
  designer, architect, or a bench agent the project activated).
- **Instruction**: what it should do.

If either is missing, ask. Check the agent exists with
`paradigm_agent({op:'get', id: "<agent-id>"})`.

## Step 2: The home

A note lives in one home:

- **repo**: `.paradigm/notebooks/`, committed and shared with the team.
- **user**: `~/.paradigm/notebooks/`, this person only, in every project. Its text
  never enters a repository.

Read the home from the user's words ("for this repo" is repo; "for me" or
"everywhere" is user). If the words do not settle it, ask one question, exactly:

```
This repo or just you?
```

Do not ask twice. In a public repository, do not write a repo note on a guess: ask.

## Step 3: The trigger

Choose when the note should be handed over. One or more of:

| Trigger | Matches | Example |
|---|---|---|
| `file:<glob>` | the agent reads a file the glob matches | `file:src/api/**/*.ts` |
| `symbol:<#name>` | the work touches that symbol | `symbol:#checkout` |
| `medium:<name>` | the work is in that medium (`program`, `record`, `file`, `rendered`, `message`, `document`, `access`) | `medium:rendered` |
| `situation:<id>` | a work situation (`release`, `dependency-change`, `schema-change`, `new-way-in`, `test-prune`, `migration`, or a recorded case such as `$flow/case-id`) | `situation:release` |

Prefer the narrowest trigger that is true. If the user's instruction names no file,
symbol, medium or situation, ask which work it applies to. If they want it found by
search only, write it with no trigger and say it will never be handed over.

## Step 4: Write the note

```
paradigm_notebook({op:'add',
  agentId: "<agent-id>",
  context: "<when it applies, one line, 120 characters or less>",
  snippet: "<what to do, in the user's meaning, specific enough to act on>",
  trigger: ["<kind:value>", ...],
  tags: ["human-taught", "<other tags>"],
  scope: "<project | global>"
})
```

`scope: "global"` is the user home; `project` is the repo. Keep the `human-taught`
tag: a person's own notes are delivered first and never go quiet on their own.

The same writer from a terminal:

```bash
paradigm notebook add <agent-id> --trigger "file:src/api/**/*.ts" \
  --context "<one line>" --snippet "<what to do>" --tag human-taught
```

Add `--global` for the user home.

## Step 5: Read the answer

The writer checks each trigger item against the repository and says what it matched:
a glob must match a file, a symbol must be in the index, a medium and a situation
must be on their lists. **If a trigger matches nothing, the note is refused and
nothing is written.** Show the user the refusal, fix the trigger with them, and write
again. Do not drop the trigger to get past the refusal unless the user chooses a
search-only note.

## Step 6: Confirm

```
Taught: <agent-id>
  Home: <repo | user>
  Trigger: <each item, and what it matched>
  Context: <the context line>
```

Say when the note will be handed over: at the agent's start for a medium or situation
trigger, with its first read of a matching file for a file or symbol trigger. To see
it: `paradigm brief <file> --agent <agent-id>`.

For a note already in the repo notebooks, `paradigm teach --home repo` confirms it
stays in the repo and `paradigm teach --home user` moves it to the user home. In a
public repository the commit guard refuses a repo note whose home was only inferred
until the person confirms it that way.
