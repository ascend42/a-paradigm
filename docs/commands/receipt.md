# paradigm receipt

Agent receipts: the recorded way past a failed claim.

```bash
paradigm receipt waive <run> --reason "<why the claim stands>"
```

`<run>` is the id the hook names, such as `r-1a2b3c4d`. `--reason` needs at least 8 characters. `--json` prints the result as JSON.

## When you need it

Each Paradigm agent ends with a receipt. When it says an item is `done`, Paradigm checks what it can without running anything: a named file was changed in that run, a named test file carries its `@covers` tag, a named check ran in the agent's session.

When a claim fails, at enforcement level `balanced` or `strict` the Stop hook holds once and says which claim and which run. You then either fix the cause, or record why the claim stands:

```bash
paradigm receipt waive r-1a2b3c4d --reason "changed in an earlier run of the same task"
```

The waiver is recorded with its reason and releases the hold for that run. The same failures are advice after that. There are at most two holds a session. `PARADIGM_RECEIPT_GATE=off` turns the hold off.

An agent should not waive its own or another agent's claim. It is the person's decision. So a waiver says where it was made: run at a terminal it is recorded as made there and the claim is cleared; run anywhere else (a pipe, a command an agent ran) it is still recorded, marked as not made at a terminal, and the Stop hook keeps saying so at every stop without holding. A terminal check does not stop a process with a shell; it keeps the record honest.

## Related

- [`paradigm relay`](./relay.md): a failed claim appears there as `claim-failed`
- [Briefs, receipts and notes](../guides/briefs-receipts-notes.md): the receipt form and its codes
