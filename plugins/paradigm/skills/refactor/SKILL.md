---
name: refactor
description: Runs Paradigm's whole-project pass over the Paradigm layer. Use ONLY when the user says the two words "paradigm refactor" together (for example "paradigm refactor", "paradigm refactor deep tests", "paradigm refactor status"), invokes /paradigm:refactor, or asks Paradigm to assess, clean up or bring up to date the project's Paradigm layer, naming Paradigm and a scope word (project, ledger, tests, docs, agents, home). Never for refactoring code, functions, files or modules.
argument-hint: "[project | ledger | tests | docs | agents | home | <path> | <#symbol>] [quick | deep] | status | continue | close"
allowed-tools: Bash, Read, Agent
---

# paradigm refactor

`paradigm refactor` refactors this project's Paradigm layer (the ledger and symbols,
the map between symbols and checks, generated docs and instructions, agent and note
files) and lists what is left. It does not change source behaviour.

The process is the CLI's. This skill only runs it, starts the agents it names, and
shows what it prints. Do not add steps of your own.

## When this skill applies

The matcher, checked by `packages/paradigm/src/__tests__/refactor-skill.test.ts`:

1. the message contains the phrase `paradigm refactor`, or
2. the message contains the word `paradigm` and one of the scope words
   `project`, `ledger`, `tests`, `docs`, `agents`, `home`, and one of the verbs
   `assess`, `clean up`, `bring up to date`, `update`, `audit`.

"Refactor this function" and "can you refactor the auth module" match neither. Do
that work the ordinary way.

## Words

Scope (one, or none for `project`): `project`, `ledger`, `tests`, `docs`, `agents`,
`home`, a path, or a `#symbol`. Depth (one, or none for the default): `quick`, `deep`.
Word order does not matter. Pass the user's words through as typed.

## Steps

1. **Always start with the quick read.** Run `paradigm refactor <scope> quick`. It
   reads only. Show the user the `LARGEST GAPS` and `DAMAGE (claimed | held)` blocks
   as printed. If the user asked for `quick`, stop here.
2. **Default depth.** Check the tree is clean (`git status --short`). If tracked files
   have uncommitted changes, say so and stop: the command refuses a dirty tree unless
   the user chooses `--allow-dirty`. Then run `paradigm refactor <scope>`. It makes a
   branch `paradigm/refactor-<yyyymmdd>`, applies `paradigm migrate` there, assesses
   again and writes `.paradigm/refactor/report.md`. Show what changed, each number
   that moved, and the branch name.
3. **Deep.** Run `paradigm refactor <scope> deep --json`. The command calls no model
   and starts no agent. It prints work orders under `team`: each has an `agent`
   (`paradigm:architect`, `paradigm:security`, `paradigm:tester`, `paradigm:designer`,
   `paradigm:reviewer`), a `prompt` line and its items. Start each agent in the order
   given, with exactly that prompt line, and wait for its receipt. Then run
   `paradigm refactor continue --json`. It reads the receipts and prints the `work`
   orders (`paradigm:builder` for `.purpose` items, `paradigm:tester` for tags). Start
   those the same way, then run `paradigm refactor continue` again. If it says a
   receipt is missing, start that agent again; use `--skip-missing` only when the user
   says to move on.
4. **Close.** The default depth closes by itself. For deep, the last `continue`
   closes; `paradigm refactor close` closes early. Pass `--private` or `--public` on
   the first run when the user has said where the findings may go; away from a
   terminal the entry is private. One lore entry is written. Tell the user where it
   went, using the line the command prints: in their user home (private), or in
   `.paradigm/lore/` on the branch (public once pushed).
5. **Any time:** `paradigm refactor status` shows the change against the first
   statement, the worklist and where the run stopped. It reads only.

## Never

- Never commit, push, merge or open a pull request for the user. The command leaves
  the branch for them to review.
- Never delete a test. Prune candidates are for a person to judge.
- Never run `paradigm upkeep` or `paradigm situation confirm`: they need a person at
  a terminal.
- `paradigm refactor home` is `paradigm migrate --home` as a dry run. Run it with
  `--apply` only when the user asks for the home to be changed.
