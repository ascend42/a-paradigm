# paradigm relay

Show what agents flagged in their receipts, collected by code and target.

```bash
paradigm relay             # the last 30 days
paradigm relay --days 7
paradigm relay --json
```

It reads only. With nothing to show:

```
Relay
No flags from agent receipts in the last 30 days.
```

## What reaches it

- A **blocker**: the agent's work is not done. It also reaches the coordinating session at once, as an agent type, a code and a target.
- A **flag**: a drawback the agent worked around. Identical flags are counted together.
- **`claim-failed`**: an agent said an item was done and the check of that claim failed. See [`paradigm receipt`](./receipt.md).

The codes are listed in [Briefs, receipts and notes](../guides/briefs-receipts-notes.md).

A flag agents raise 3 times across 2 sessions becomes a proposal in [`paradigm upkeep`](./upkeep.md), to turn it into a task or a note.

`paradigm doctor` shows "Relay" and "Receipt liveness" rows, and a session start prints one line when there is something new.
