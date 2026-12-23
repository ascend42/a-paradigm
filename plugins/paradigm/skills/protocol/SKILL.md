---
name: protocol
description: Find a recorded implementation protocol, or keep a repeatable pattern as a note with a trigger. Use when the user says "check protocol", "any protocol for this", "record protocol", or wants a repeatable pattern kept for next time.
allowed-tools: Read, Grep, Glob, Bash
---

# Protocols

A protocol is a recorded, step-by-step pattern with file references. In 9.0 nothing
tells an agent to search protocols before it starts: what an agent needs for a file
arrives in its brief, and a pattern worth keeping is a **note with a trigger**, handed
to the right agent when the trigger is true.

## Find a protocol

```
paradigm_protocol({op:'search', task: "add a new settings page"})
```

If one matches, show its name, steps and exemplar, read the exemplar, and follow the
steps. If none matches, say so and carry on.

`paradigm_protocol({op:'validate'})` reports protocols whose files or exemplars no
longer exist.

## Keep a new pattern

Write it as a note, so it is delivered instead of waiting to be searched for:

```bash
paradigm notebook add builder \
  --trigger "file:packages/api/src/routes/**/*.ts" \
  --context "Adding a route: the four files that change together" \
  --snippet "1. handler in routes/<name>.ts, from routes/users.ts. 2. register in routes/index.ts. 3. gate in portal.yaml. 4. test beside the handler, tagged @covers."
```

Choose the trigger by when the pattern applies: a file glob, a `symbol:`, a
`medium:`, or a `situation:` such as `new-way-in` or `schema-change`. The writer
checks the trigger against the repository and refuses one that matches nothing. See
`/paradigm:teach`.

## Existing protocols after an upgrade

`paradigm migrate` turns a protocol whose trigger and steps name files or symbols
that exist into a project note with that trigger, and keeps the original in the
backup. A protocol it cannot place stays where it is and goes on the worklist as
`protocol-undecided`: `paradigm migrate --worklist`. A person or an agent decides
each one: convert it by hand, keep it, or delete it.
