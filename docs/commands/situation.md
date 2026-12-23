# paradigm situation

List the situations a project records, or confirm one at a terminal.

A situation is a concrete case on a flow or a component: what happens, the expected result and the medium it shows in, and where that expectation came from (`assumed`, `real-case` or `confirmed`). See [Checks and the map](../guides/checks-and-the-map.md).

## list

```bash
paradigm situation list            # every situation, with its source
paradigm situation list --assumed  # only those whose expectation is assumed
paradigm situation list --json
```

It writes nothing. Output from this repository, trimmed:

```
Situations
60 recorded: 1 confirmed, 8 real-case, 51 assumed

#lore-home/private-never-in-repo  [assumed]
  when:   A lore entry is recorded with home private (by the tool, the CLI or paradigm refactor close) in a git repository.
  expect: (file) The entry file is under the user home for that repository; no file under the repository root holds any of its text, and .paradigm/lore/ is not created or changed.
  packages/paradigm-mcp/src/utils/.purpose
```

## confirm

```bash
paradigm situation confirm '$checkout/declined-card' --ref "Agreed with support, ticket 4127"
paradigm situation confirm '#invoice-pdf/zero-lines' --ref "Invoice 2026-0412" --real-case
```

`<situation>` is `$flow/case-id` or `#component/case-id`. Quote it so the shell leaves `$` and `#` alone.

- It needs a terminal. With none it refuses before anything is read or written.
- It shows the situation and the change of source, and asks once. Any answer but yes leaves it as it was.
- It sets the source to `confirmed` (or `real-case` with `--real-case`), writes the `.purpose`, and records your ruling in your home for this repository, with a fingerprint of the situation's exact words.
- That ruling is what counts. A `confirmed` or `real-case` written into a `.purpose` file by hand or by a tool, with no ruling of yours for those words, is reported as "claimed, not ruled" and read as assumed; so is a situation whose words changed after you ruled. `.paradigm/events/situation-rulings.jsonl` in the repository is a log and rules nothing.
- It prints which tagged checks now verify, and which still preserve because they are tagged `behind` the way in.

`--ref` is what confirms it: your words, quoted, or the record, task or incident it came from.

## Why it needs a person

A check verifies only against an expectation someone has said is right. If an agent could type `confirmed`, every expectation would be confirmed. So the MCP tool refuses a `confirmed` or `real-case` source with no `ref`, and this command refuses without a terminal.

## Related

- [`paradigm refactor`](./refactor.md): the "flows" line counts situations by source
