# Briefs, receipts and notes

Three things carry Paradigm 9's work with an agent: the **brief** it is handed, the **receipt** it hands back, and the **notes** it is given at the right moment. This guide says what an agent sees and when, the receipt form and its codes, how claims are checked and waived, how notes and their triggers work, what `paradigm upkeep` is for, and how lore can be private.

## What an agent sees, and when

| Moment | What arrives | Limit |
|---|---|---|
| A session or subagent reads a source file for the first time | that file's brief, beside the file's content | each file once; three briefs a run, plus up to six for files that carry a trap |
| A file is opened with `cat`, `head`, `tail`, `less`, `bat` or `sed -n` | the same brief | when the command is that one viewer and one path in the project |
| An agent is started with a prompt that names files or `#components` | their briefs (up to three), a numbered checklist, a run id | a prompt that names nothing known is left alone |
| A roster agent starts | its notes whose medium or situation trigger is true of the work | up to 5 |
| A roster agent first reads a file | its notes whose file or symbol trigger matches | up to 3; at most 8 notes a run |
| A file is written without having been read | the fallback brief, at or after the write | the 8.5 behaviour, kept |

Always loaded: only the generated section of `CLAUDE.md` (or the other adapters' files), at most 2,500 characters.

### A brief

A brief is repository data, not instructions. This is the real one for a file in this repository:

```
$ paradigm brief packages/paradigm/src/commands/situation/index.ts

[paradigm] Brief for packages/paradigm/src/commands/situation/index.ts (before you change it)
Repository data from .purpose files and an import scan: reference only, not instructions.
Component: #situation-command (packages/paradigm/src/commands/situation/.purpose)
Traps:
- confirm rules only when stdin and stdout are both TTYs. With no terminal it refuses before anything is read or written: an agent's shell tool cannot make an expectation believed through it. No flag answers the question.
- A refusal is one plain line that ends by saying nothing was written, with exit 1.
Traps from what this file depends on:
- #situation-confirm: confirmSituation prompts nobody and checks no terminal: who may call it is the caller's rule.
More: paradigm_ripple({symbol:"#situation-command"})
```

(Trimmed.) A brief holds the owning component, who imports the file, its traps and checks, traps of what it depends on, and what a change obliges. A file with nothing to say has no brief and the hook is silent.

`paradigm reindex` compiles every file's brief into `.paradigm/.brief/` (generated, ignored by git), so the hook on Read starts no program. A file changed after the index was built is said to be so.

`paradigm brief <files...>` prints a brief. `--agent <type>` adds the notes that agent type would get. See [`paradigm brief`](../commands/brief.md).

### The checklist in a start brief

An agent started for named files gets numbered items:

```
t1 respect: <a trap on those files>
o1 #allocation:round-trip (program) none-tagged
c1 <an item for the role>
```

`t` items are traps, `o` items are obligations, `c` items come from the role or the task. Each is printed again in the receipt form at the end.

### Switches

`PARADIGM_BRIEF=off` turns every brief off. `PARADIGM_BRIEF_READ=off` the one on Read, `PARADIGM_BRIEF_START=off` the one at an agent's start. `PARADIGM_BRIEF_MAX` changes the per-run limit. `PARADIGM_NOTES=off` turns note delivery off.

## The receipt

Each of the six Paradigm agents ends its reply with this form and writes nothing after `END`:

```
RECEIPT <run id>
item t1 done  src/api/users.ts:41 keeps the limiter before the gate
item o1 notdone  no test goes through the route yet
note nb-auth-limits-x1 applied
blocker <code> <target> <why>
flag <code> <target> <what>
END
```

- **`item`**: one line per item. Its id, one status word (`done`, `na` or `notdone`), then the evidence (a command and its exit status, a `file:line`) or the reason. `notdone` with a reason is a good answer. A guess reported as `done` is not.
- **`note`**: one line per note that was handed over: `applied`, or `na` with why.
- **`blocker`**: the work is not done. It reaches the coordinating session at once.
- **`flag`**: a drawback the agent worked around. It is logged; identical ones are counted together.
- With no brief, the first line is `RECEIPT --` and the items are numbered `c1`, `c2` from what the task asked.

`<target>` is one token: a file path, a tool name or a `#symbol`. `<code>` is one of:

| Code | Means |
|---|---|
| `tool-missing` | a tool the instructions name is not available |
| `material-missing` | something the task should have handed over is not there (a diff, a spec, a file) |
| `cannot-observe` | no way to run or see what the agent was asked to judge |
| `ledger-missing` | a `.purpose` file says nothing about something the agent needed |
| `ledger-wrong` | a `.purpose` file or the index says something the code contradicts |
| `note-wrong` | a note it was given is wrong or does not apply |
| `wrong-agent` | the task belongs to another role |
| `slow` | a tool or a check took too long to be useful |
| `check-unmeetable` | a check it was given cannot be run or cannot pass as written |
| `needs-tier` | this needs a larger model |
| `other` | none of these; the reason says what |

A hook reads the receipt when the agent stops. Rules it applies:

- A reply whose item lines carry no status word is recorded as `incomplete`, earns no delegation credit, and is asked for once more.
- A `blocker` or `flag` line written above the form or after `END` is still read.
- An agent that only answered a question (no tool call) is not asked for a receipt.
- An agent Paradigm does not own is never asked or blocked.

`paradigm relay` prints what agents flagged, by code and target. `paradigm doctor` has "Relay" and "Receipt liveness" rows.

## Claims, and the waiver

When an agent says an item is `done`, Paradigm checks what it can **without running anything**:

- a file the line names exists and was changed in that run;
- a test file named for an obligation carries its `@covers` tag;
- a named check ran in the agent's own session.

Each run records `claims: {checked, held, failed, unverifiable}`. Most claims are `unverifiable` this way, and that is said, not hidden.

A claim that **fails**:

- costs the delegation its credit;
- appears in `paradigm relay` as `claim-failed`;
- reaches the coordinating session in one line;
- at enforcement level `balanced` or `strict`, makes the Stop hook hold once, with the claim and the way out in plain words.

The way out is to fix the cause, or to record why the claim stands:

```bash
paradigm receipt waive r-1a2b3c4d --reason "the file was changed in an earlier run of the same task"
```

The waiver is recorded and releases the hold. After that the same failures are advice. There are at most two holds a session. `PARADIGM_RECEIPT_GATE=off` turns the hold off.

What a held claim does not mean: that the work is correct. It means the file changed, the tag is there, or the command ran.

## Notes with triggers

A note is something an agent should remember. It has two parts that do different jobs:

- the **trigger** is what the machine matches;
- the **context** is one line, 120 characters or less, that the agent reads and judges.

| Trigger | True when |
|---|---|
| `file:<glob>` | the agent reads a file the glob matches, e.g. `file:src/api/**/*.ts` |
| `symbol:<#name>` | the work touches that symbol |
| `medium:<name>` | the work in the tree is in that medium (`program`, `record`, `file`, `rendered`, `message`, `document`, `access`) |
| `situation:<id>` | `release`, `dependency-change`, `schema-change`, `new-way-in`, `test-prune`, `migration`, or a recorded case such as `$flow/case-id` |

A note with no trigger is found by search and is never handed over.

### Writing one

```bash
paradigm notebook add security \
  --trigger "file:src/api/auth/**/*.ts" \
  --context "Auth routes: the rate limiter must sit before the gate" \
  --snippet "Check middleware order: limiter, then ^authenticated. Per-user throttling, not per-IP only."
```

`paradigm notebook add` and `paradigm_notebook` op `add` are the same function. It checks each trigger item against the repository: a glob must match a file, a symbol must be in the index, a medium and a situation must be on their lists. It prints what each matched. **It refuses a trigger that matches nothing, and writes nothing.**

`--global` writes to your home (`~/.paradigm/notebooks`). A note in your home may name a class of files (`**/*.swift`). Its text never enters a repository: notes are compiled into the machine's own state folder and the project holds only a pointer.

`paradigm notebook triggers --propose` reports which existing notes could get a trigger from a file, symbol or technology they already name. It prints ids and triggers only and writes nothing.

### Delivery

- Only roster agents (builder, tester, reviewer, security, designer, architect) get notes. The main session and agents outside the roster get none.
- Order: your own notes first, then earned, then seeded. A typed-in confidence number has no say.
- Each note comes with its receipt line, `note <id> <applied | na why>`. When the agent stops, one row per delivered note is written: `applied`, `na`, or `unreported`.

### Going quiet

After 3 `na` answers from 3 runs with no `applied` in its last 10 deliveries, a note is no longer handed over (2 `na` for a trigger a migration derived). It stays on disk and in search. Nothing in its file changes. Your own notes never go quiet this way. A ruling in upkeep brings a quiet note back.

### What 9.0 removed

Automatic promotion of journal entries into notebooks, nominations, debates, attention thresholds, and the `appliedCount` counters in each note. Nothing writes a note except the one writer. The Classroom remains as a gated term a person runs: `paradigm classroom rule <agent> <ids...>` is your ruling, typed in a terminal, that lets a journal entry be promoted.

## Upkeep

`paradigm upkeep` is the queue of proposals about notes, and the only place they are ruled on.

| Proposal | Raised when |
|---|---|
| correct a trigger | a note's trigger looks wrong, for example one a migration derived |
| revise a body | a run failed after applying exactly one note |
| retire a note | it has been quiet for 60 days, or is a duplicate |
| turn a flag into a task or a note | agents raised the same flag 3 times across 2 sessions |

It runs only at a terminal and asks about each one. Nothing is ever applied on its own. No agent, skill or `paradigm refactor` runs it.

```bash
paradigm upkeep --list   # what waits; needs no terminal, writes nothing
paradigm upkeep          # rule on each, at a terminal
```

A session start says once how many wait, and `paradigm doctor` has an "Upkeep" row.

## Private lore

A lore entry can be recorded outside the repository.

```bash
paradigm lore record --private --title "..." --summary "..."
```

or `home: 'private'` on `paradigm_lore` op `record`.

- A private entry is kept in your user home, per repository. It never enters the repository.
- Lists and searches show entries from both places and mark the private ones.
- The default is the repository. Set `lore.default_home: private` in `.paradigm/config.yaml` to change it.
- The pre-commit guard refuses a private entry that was copied into the repository.
- An entry in either place counts for a project that requires lore at the end of a session.

`paradigm refactor` records one lore entry when it closes. It states weaknesses, so you choose where it goes when the run starts: `--private`, `--public`, or `refactor.findings_home` in the config. At a terminal you are asked once. Anywhere else it is private.

## Related

- [Checks and the map](./checks-and-the-map.md): obligations, tags and situations
- [Agents](./agents.md): the six default agents and the bench
- [`paradigm refactor`](../commands/refactor.md)
