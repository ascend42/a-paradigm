# paradigm notebook

Agent notes: list, show, add through the validating writer, and see what triggers could be derived.

```bash
paradigm notebook list
paradigm notebook show <id>
paradigm notebook export
paradigm notebook add <agent> --context "<line>" --snippet "<text>" --trigger <kind:value>
paradigm notebook triggers --propose
```

## add

```bash
paradigm notebook add security \
  --trigger "file:src/api/auth/**/*.ts" \
  --context "Auth routes: the rate limiter must sit before the gate" \
  --snippet "Check middleware order: limiter, then ^authenticated."
```

| Option | Meaning |
|---|---|
| `--context <line>` | when the note applies: one line the agent can judge (120 characters or less with a trigger) |
| `--snippet <text>` | what to do |
| `--snippet-file <file>` | read the body from a file |
| `--trigger <item>` | `file:<glob>`, `symbol:<#name>`, `medium:<name>` or `situation:<id>`; repeat for more |
| `--concept <name>` | a concept tag for search; repeat for more |
| `--tag <name>` | a classification tag; repeat for more |
| `--global` | write to your home (`~/.paradigm/notebooks`) instead of this repository |
| `--json` | output as JSON |

Every trigger item is checked against this repository: a glob must match a file, a symbol must be in the index, a medium and a situation must be on their lists. The command prints what each matched. **A trigger that matches nothing is refused and nothing is written.**

A note with no trigger is written, is found by search, and is never handed to an agent.

`paradigm_notebook` op `add` is the same writer from a session.

## triggers

```bash
paradigm notebook triggers --propose
paradigm notebook triggers --propose --agent tester
```

Reports which existing notes could get a trigger from a file, symbol or technology they already name. A dry run: it prints ids and triggers, never note text, and writes nothing. `paradigm migrate` is what applies derived triggers, marked `trigger_derived: true`.

## Related

- [Briefs, receipts and notes](../guides/briefs-receipts-notes.md): triggers, delivery, going quiet
- [`paradigm upkeep`](./upkeep.md): rulings on proposals about notes
