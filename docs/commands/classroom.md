# paradigm classroom

The two things a person records for a class term, each at a terminal only: the ruling that a journal entry may be promoted to a note, and the confirmation of a scenario run's result.

```bash
paradigm classroom rule <agent> <journalIds...> [--allow-refined --refined "<text>"] [--term <name>]
paradigm classroom confirm-run <scenarioId> <entryId> --result <held|broke> [--term <name>]
```

## rule

| Option | Meaning |
|---|---|
| `--allow-refined` | let a reworded form be stored instead of the entry's own text; needs `--refined` and exactly one journal id |
| `--refined <text>` | the reworded text itself: it is shown before the question, and only this text can then be promoted |
| `--term <name>` | the class term this ruling belongs to |

### Why it exists

9.0 removed automatic promotion. A journal entry becomes a note only through `paradigm_classroom` op `promote`, and that op refuses an entry nobody ruled on. This command is the only writer of a ruling.

A ruling is a person's decision. So the command:

- runs only when stdin and stdout are both terminals;
- prints each entry: its id, its trigger, its insight, and its pattern when it has one;
- asks once, `Rule "promote" for <n> entries of <agent>? [y/N]`, and records nothing unless you type `y`;
- has no flag that skips the question.

An agent's shell tool, a hook or a pipe has no terminal, so none of them can record a ruling. This is the real answer in that case:

```
$ paradigm classroom rule builder LJ-2026-12-23-001
✗ paradigm classroom rule needs a terminal: a ruling is a person's decision, and nothing was recorded.
Run it yourself in a terminal window. An agent cannot record a ruling.
```

### What it skips

- A journal id the agent does not have: `<agent> has no journal entry <id>; skipped.`
- An entry that is already promoted.

If nothing is left after that, it asks nothing and records nothing.

### After the ruling

The class can promote the entries you ruled on. The promoted note is written by the same checked writer as every other note, so it needs a trigger that matches something in the repository. See [Briefs, receipts and notes](../guides/briefs-receipts-notes.md).

With `--allow-refined` the refined text is printed before the question, under the entry it replaces, and the ruling records its fingerprint. The promotion stores a refined form only when it is that text; any other wording is refused and you are asked to rule on it. A ruling never covers wording you were not shown.

## confirm-run

```bash
paradigm classroom confirm-run SC-retry-payment nb-builder-retry --result held --term december
```

A confirmed scenario run is what marks a note's certification survived, or overturns it. `paradigm_classroom` op `scenario_run` takes a `human_confirmed` argument from its caller, which is a model, so that argument alone confirms nothing. The confirmation is this command:

- it runs only when stdin and stdout are both terminals, and has no flag that skips the question;
- it shows the scenario, the entry it probes, the learner and the result you are confirming, and what that result will do;
- it asks once, `Did you see this run end as "held"? [y/N]`, and records nothing unless you type `y`.

It confirms that result, for that scenario and entry, in that term, for the certification that exists now. A run recorded with `human_confirmed: true` and no confirmation on record is stored as unconfirmed, changes no certification, and its result names this command. Record the confirmation first, then let the class record the run.

## Related

- [`paradigm upkeep`](./upkeep.md): the queue of proposals about notes, also ruled on at a terminal
- [`paradigm notebook`](./notebook.md): the one writer of notes
- [`paradigm situation`](./situation.md): the other ruling a person makes at a terminal
