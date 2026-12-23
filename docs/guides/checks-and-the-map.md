# Checks and the map

Paradigm 9 keeps a map between the symbols a project declares and the checks that claim to cover them. It goes both ways: from a symbol to its checks, and from a test file to what it says it checks.

The map is built by `paradigm reindex` and written to `.paradigm/map.json` (generated, ignored by git). It is a measurement. It never blocks.

## Obligations: what a change obliges

Each kind of symbol gives a short, fixed list of obligations.

| Symbol | Obligation | Meaning |
|---|---|---|
| `#component` | `round-trip` | put something in, and see the result where it lands |
| `$flow` | each step, and each situation | the steps happen in order; each recorded case gives its expected result |
| `^gate` | `allowed` and `refused` | one case let through, one turned away |
| `!signal` | `observed` | the signal is seen to fire |
| a way in | `entry` | the real entry is exercised |

`paradigm_ripple`, the ledger slice and each file's brief carry this list. Each item is marked:

- **verifies**: a tagged check names a situation whose expectation is confirmed or a real case, and goes through the real entry;
- **preserves**: a tagged check exists, and it holds today's behaviour in place without anyone having said that behaviour is right;
- **none-tagged**: no check carries a tag for it;
- **unknown**, with the reason, when the ledger cannot say.

## The tag

One comment line in a test file, in any language with comments:

```
@covers <symbol>:<obligation> [via|behind <way-in>] [seen <where>]
@keeps <reason>
```

Examples from this repository:

```ts
// @covers #situation-command:round-trip seen file
// @covers $situation-confirmation:no-terminal-nothing-written behind cli:situation confirm
// @covers $paradigm-refactor:quick-writes-nothing behind cli:refactor
// @covers #trial-command:report-holds-no-contents seen file
```

- `via <way-in>`: the check goes through the real entry (the HTTP route, the CLI command, the MCP tool).
- `behind <way-in>`: the check calls the handler directly. It counts as **preserving**, even when the situation is confirmed, because the real entry was not exercised.
- `seen <where>`: where the result is observed: `record`, `file`, `output`, `document` and so on. A component round trip must say it. A test of a return value alone is not a round trip.
- `@keeps <reason>`: this test guards intricate logic and maps to no obligation. It says so, and is left alone.

A tag that names a symbol or an obligation that does not exist is listed with its file and line (`tag-invalid`).

**A tag is a claim, not a test result.** Paradigm does not run your tests. The tag says what the test's author says it checks.

To see what a branch still owes:

```bash
paradigm internal map --untagged
```

It lists, for the code the branch changed, the obligations with no tagged check and the test files beside that code.

## Situations, and confirmation

A flow or component can record concrete cases in its `.purpose`:

```yaml
situations:
  - id: second-apply-changes-nothing
    when: A person runs paradigm migrate --apply twice on a project written by the previous release.
    expect:
      - { medium: file, text: "The second run changes no file and makes no backup." }
    source: assumed
```

`medium` is where the result shows: `program`, `record`, `file`, `rendered`, `message`, `document` or `access`.

`source` says where the expectation came from:

| Source | Means |
|---|---|
| `assumed` | someone wrote down what they believe should happen |
| `real-case` | it came from a real record, task or incident, named in `ref` |
| `confirmed` | a person said it is right, at a terminal |

An agent can write an `assumed` situation. It cannot make one believed. `paradigm_purpose` refuses a `confirmed` or `real-case` source with no `ref`, and confirming is a person's command:

```bash
paradigm situation list --assumed
paradigm situation confirm '$checkout/declined-card' --ref "Agreed with support, ticket 4127"
```

`confirm` needs a terminal, shows the situation, asks once, records the ruling, and prints which tagged checks now verify. `--real-case` records a real record in place of your words. See [`paradigm situation`](../commands/situation.md).

On this repository today:

```
Situations
60 recorded: 1 confirmed, 8 real-case, 51 assumed
```

## Verifies versus preserves

The distinction is the point of the map.

A test that passes shows the code does what the test expects. It does not show the expectation is right. Most tests were written from the code, so they hold today's behaviour in place: they **preserve**.

A check **verifies** only when three things are true: it carries a tag, the tag names a situation whose expectation is `confirmed` or `real-case`, and the check goes `via` the real entry.

So a project can have thousands of passing tests and very few that verify. That is the honest number. On this repository:

```
obligations 2,007 | verifies 8, preserves 206 (28 handler only), none-tagged 1,793
```

## Prune candidates: for a person to judge

A test file is listed as a prune candidate when:

- it carries no tag and everything it imports already has a tagged check, or
- another tagged file checks the same thing the same way, or
- every test in it is skipped.

A file that may be the only check on its code is never listed, and each count says why files were left off.

**Nothing in Paradigm deletes a test.** A prune candidate is a question for a person: is this test still earning its keep? No agent is handed the job of deleting one.

## Ownership and ways in

- **Ownership.** A component that names a `path` owns that file. One that names none is matched to the one source file under its `.purpose` folder that carries its name. Each file reads as owned by a path, by name, by folder only, or by nothing.
- **Ways in** are found, not typed: routes in `portal.yaml`, `bin` entries, `.command('x')` calls, MCP tool names and hook entries, each tied to its file. Add the ones a scan cannot see under `ways_in` in a `.purpose`.

## Reading the map

```bash
paradigm doctor                  # the "Work map" row: one line of counts
paradigm refactor quick          # the full statement and the largest gaps
paradigm refactor tests quick    # only the checks
paradigm internal map --symbol '#checkout'
```

## What the map cannot see

Say these out loud when you report from it.

- **Whether any check passes, or ran.** A tag says what a check claims.
- **Ways in that are not code it reads.** `ui`, `file` and `job` ways in are never derived. CLI and MCP ways in are read from TypeScript and JavaScript only.
- **A command or tool whose name is not a string literal.**
- **Imports in other languages.** Importers come from a TypeScript and JavaScript import scan. Path aliases are not followed.
- **Tests outside TypeScript and JavaScript** are not read for skipped tests or judged as prune candidates.
- **CI systems other than GitHub workflows.**
- **Whether a situation is the right situation.** That is a judgment. `paradigm refactor deep` asks the architect.

`paradigm refactor quick` prints its own "NOT LOOKED AT" list each run. Trust that list over this page.
