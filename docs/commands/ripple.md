# paradigm ripple

What a change to a symbol touches: its edges, its traps, its checks and what the change obliges.

```bash
paradigm ripple <symbol> [path]
```

| Option | Meaning |
|---|---|
| `-d, --depth <depth>` | hops to follow for indirect dependents, 1 to 5. Default 3, the same as the `paradigm_ripple` MCP tool |
| `--json` | print one JSON document and nothing else |
| `-q, --quiet` | suppress output |

It reads the project and changes no source file. It may save the generated import scan, `.paradigm/import-edges.json`, which git ignores.

## What it does not do

- It never says a symbol is safe to change. Until 8.5.0 it printed "safe to proceed" for any symbol with no recorded dependents. That wording is gone.
- With no recorded or derived edge it says `impact: unknown`. That is not evidence that nothing depends on the symbol.
- It does not run your checks. It lists them.

Since 9.0 nothing tells an agent to call ripple before each task. The same facts reach an agent in a file's brief when the file is first read. See [`paradigm brief`](./brief.md). Ripple is for asking about a symbol on request.

## Where the edges come from

| Source | How |
|---|---|
| recorded | a `.purpose` entry names another symbol in `components`, `gates`, `signals`, `flows` or a flow's `steps` |
| derived | `paradigm reindex` scans TypeScript and JavaScript imports, and a component owns the files its `path`, `paths`, `file`, `files` or `anchors` name |

The answer says which it had: `recorded`, `derived`, `recorded+derived` or `none`, with a reason when the import scan could not help (`not-in-scan`, for example).

## Example

Real output from this repository, trimmed:

```
$ paradigm ripple '#situation-command'

⬆️  Upstream (What this requires)
  Other:    #component, #situation-confirm

⬇️  Downstream (What would be affected)
  Other:       $situation-confirmation

🔄 Part of Flows
  $situation-confirmation (step 1 of 3)

🧪 Test Suggestion
  cd "packages/paradigm" && npx vitest run "src/commands/situation"

📊 Impact Summary
  Edges: recorded (not-in-scan)
  Impact: medium
  Dependents: 1 direct (0 components), 0 indirect
  Importers: 0

  Traps
    confirm rules only when stdin and stdout are both TTYs. With no terminal it refuses before anything is read or written: an agent's shell tool cannot make an expectation believed through it. No flag answers the question.
    A refusal is one plain line that ends by saying nothing was written, with exit 1.

  Traps of what it depends on
    #situation-confirm: confirmSituation prompts nobody and checks no terminal: who may call it is the caller's rule.

  Checks
    cd packages/paradigm && npx vitest run src/commands/situation/index.test.ts src/__tests__/readonly-commands.test.ts
    cd packages/paradigm-mcp && npx vitest run src/utils/situation-confirm.test.ts

  Review 1 direct dependent for breaking changes
  Recorded edges only: none could be derived from imports (`not-in-scan`). Search for usages before changing its interface. Run `paradigm reindex` to refresh the import scan.
```

How to read it:

- **Upstream** is what the symbol needs. **Downstream** is what names it.
- **Traps** are rules another file must respect, written on the component in its `.purpose`. **Traps of what it depends on** come from up to two imports away.
- **Checks** are the commands the component names as proof of a change. They are listed, not run.
- **Impact** counts direct dependents that are components: high from 8, medium from 5. A flow or gate among the dependents makes it at least medium. `unknown` means there was no edge to count.

## Obligations

`--json` and the MCP tool also return what a change obliges, each item marked by whether a tagged check claims it. From the same run:

```json
{
  "id": "o1",
  "symbol": "#situation-command",
  "name": "round-trip",
  "medium": "program",
  "status": "tagged",
  "discharge": "preserves",
  "checks": ["packages/paradigm/src/commands/situation/index.test.ts"],
  "state": "has a check that preserves"
}
{
  "id": "o2",
  "symbol": "#situation-command",
  "name": "entry",
  "via": "cli:situation confirm",
  "status": "none-tagged",
  "checks": [],
  "state": "has no tagged check"
}
```

A component obliges a `round-trip` and one `entry` for each way in it owns. A flow obliges its steps and each recorded situation. A gate obliges an `allowed` and a `refused` case. A signal obliges `observed`. See [Checks and the map](../guides/checks-and-the-map.md).

## The JSON shape

`paradigm ripple --json` prints only JSON. The top-level keys:

```
symbol, type, files, edgeStatus, edgeReason, impact, analysis, traps, checks,
dependencyTraps, obligations, summary, path, requires, requiredBy, downstream,
upstream, partOfFlows, testPath, testCommand, reviewScope
```

`summary` holds the counts: `directCount`, `componentDependents`, `indirectCount`, `totalAffected`, `dependsOnCount`, `levelsAnalyzed`. Long lists are cut and marked `truncated`.

Changed in 8.5.0, if your own tooling reads this: `description`, `recommendation`, `depth` and `indirectByLevel` are gone, and `suggestedReviewScope` is now `reviewScope`.

## The MCP tool

`paradigm_ripple({ symbol: "#situation-command" })` returns the same answer. Pass `includeDescription: true` for the symbol's own description, and `includeWorkspace: true` to look across the projects of a workspace.

## When the answer is thin

| You see | Do |
|---|---|
| `Edges: recorded (not-in-scan)` | run `paradigm reindex` to refresh the import scan |
| `impact: unknown` | search for usages yourself before changing the interface |
| no traps and no checks | the component's `.purpose` entry lists none. Add a `traps` string for a rule another file must respect, and the command that proves it under `checks` |
| the symbol is not found | check the spelling and the prefix; `paradigm reindex` after adding it to a `.purpose` file |

## Related

- [`paradigm brief`](./brief.md): the same facts for a file, delivered on first read
- [`paradigm refactor`](./refactor.md): what the project claims against what is held
- [Checks and the map](../guides/checks-and-the-map.md)
