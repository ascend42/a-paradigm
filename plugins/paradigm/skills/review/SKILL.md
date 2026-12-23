---
name: review
description: Have the reviewer agent check recent changes and return a receipt. Use when the user says "review my changes", "check my code", "am I good to commit", or after implementation before committing.
allowed-tools: Bash, Read, Agent
---

# Review

This skill is a launcher. The review is done by the `paradigm:reviewer` agent, which
reads only, and comes back as a receipt. Do not review the diff yourself in its place.

## Step 1: Write the diff to a file

The reviewer has no shell, so hand it the diff as a file outside the repository:

```bash
git diff HEAD > "${TMPDIR:-/tmp}/paradigm-review.diff"
git diff --name-only HEAD
```

If the diff is empty, say there is nothing to review and stop. If the work is already
committed, diff against the base branch instead (`git diff main...HEAD`).

## Step 2: Start the reviewer

Start one `paradigm:reviewer` agent. In the prompt give:

- the path of the diff file;
- the changed files, by path (the launch hook attaches the brief for files it knows:
  owner, traps, obligations, existing checks);
- if a builder ran in this session, its receipt, so each `done` item is re-checked.

Ask for findings with `file:line`, or none. Do not ask for a minimum number of
findings.

If the change adds or alters a route, a gate, or an auth check, also start
`paradigm:security` with the same diff file. If it changes rendered UI and the
project has a designer on its roster, `paradigm:designer` judges the rendered result
by rendering it.

## Step 3: Read the receipt

The reviewer ends with:

```
RECEIPT <run id>
item <id> <done | na | notdone> <evidence or reason>
flag <code> <target> <what>
END
```

Show the user:

- each finding with its `file:line`;
- each item the reviewer could not check, with its reason (`cannot-observe` means it
  had no way to see the thing it was asked to judge: say who can);
- any `blocker`: the review is not complete.

## Step 4: Verdict

Say one of: ready to commit; fixes needed (list them); review incomplete (say what
was not checked). A review with nothing found and items left unchecked is incomplete,
not clean.

Do not commit for the user.
