# paradigm upkeep

Rule on the proposals about agent notes. A person's command.

```bash
paradigm upkeep --list   # the open proposals; needs no terminal, writes nothing
paradigm upkeep --json   # the same as JSON
paradigm upkeep          # rule on each one, at a terminal
```

## What it is for

Paradigm never changes, retires or creates a note on its own. When something suggests a note should change, a proposal goes into a queue, and `paradigm upkeep` is the only place it is ruled on.

| Proposal | Raised when |
|---|---|
| correct a trigger | a note's trigger looks wrong, for example one a migration derived |
| revise a body | a run failed after applying exactly one note |
| retire a note | it has been quiet for 60 days, or is a duplicate |
| turn a flag into a task or a note | agents raised the same flag 3 times across 2 sessions |

Without `--list` or `--json` it needs a terminal and asks about each proposal. No flag answers for you. An agent's shell has no terminal, so an agent cannot rule.

## Where you see the count

- A session start says once how many proposals wait.
- `paradigm doctor` has an "Upkeep" row.

## What it never does

Apply a proposal without your answer. `paradigm refactor`, `paradigm migrate` and every skill leave upkeep to you.

## Related

- [Briefs, receipts and notes](../guides/briefs-receipts-notes.md)
- [`paradigm notebook`](./notebook.md)
