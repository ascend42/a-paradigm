# Where learning lives (learning scopes)

Paradigm keeps what your agents learn and record: notebooks, journals, verdicts, calibration samples, lore and more. Each of these records lives in one of three **homes**. Decision: TD-2026-10-28-820.

9.0 removed nominations and debates, so they are no longer stores.

## The three homes

| Home | Where | Shared with |
|------|-------|-------------|
| `repo` | `.paradigm/` in the repository, committed | everyone who clones the repo |
| `user` | `~/.paradigm` | just you; per-repository stores sit under `projects/<repoId>` |
| `machine` | your OS state folder (for example `~/Library/Application Support/paradigm/state` on macOS) | this computer only |

Defaults: project notebooks, decisions, wisdom, habits, overrides and classroom certifications are `repo`. Journals, verdicts and calibration samples are `user`. Lore is `repo` unless you say otherwise (see "Lore: the repository or private" below). Hook timings, liveness probes, the team funnel and compliance history are `machine`. You can change a default in `.paradigm/config.yaml` under `learning.default_home.<store>`.

A folder that is not in a git repository, or is your home folder, has no repo home. Everything then goes to the user home.

## Teaching: "This repo or just you?"

When you teach an agent (`/paradigm:teach`), Paradigm picks the home from your words:

- "for this repo" or "in this project" puts it in the **repo**.
- "for me", "everywhere" or "every project" keeps it for **you** (user).
- Naming a repo symbol (`#checkout`) or path (`src/...`) only suggests the repo. In a public repository Paradigm asks rather than guess.

When your words point both ways or nowhere, it asks one question: "This repo or just you?" The confirmation always says which home was picked.

Each lesson also records `home_source`. It is `explicit` when your words named the home or you answered the question, and `inferred` when it was only guessed. In `/paradigm:class`, every candidate shows its home at sign-off and you can flip it.

To confirm or flip lessons already in the repo notebooks:

```
paradigm teach --home repo            # keep them in the repo (confirmed)
paradigm teach --home user nb-kit-x   # move one to just you
```

## Visibility and the commit guard

`paradigm init` asks once whether the repository is public or private and stores it as `learning.visibility` (public when unset). `paradigm hooks install` adds a pre-commit check on learning data. It refuses a commit that adds:

- a record whose home is `user` or `machine`;
- one of this computer's own paths;
- in a public repository, a lesson you taught whose home was only inferred. Confirm it with `paradigm teach --home repo`, or move it with `--home user`.

It looks only at what the commit adds, and only at learning stores. `PARADIGM_OVERRIDE=learning-guard git commit ...` lets one commit through, and the override is logged.

## Lore: the repository or private

A lore entry can be recorded outside the repository.

```bash
paradigm lore record --private --title "..." --summary "..."
```

The MCP form is `home: 'private'` on `paradigm_lore` op `record`.

- A private entry is kept in your user home, per repository. It never enters the repository.
- Lists and searches show entries from both places and mark the private ones.
- The default is the repository. Set `lore.default_home: private` in `.paradigm/config.yaml` to change it.
- The pre-commit guard refuses a private entry that was copied into the repository.
- An entry in either place counts for a project that requires lore at the end of a session.

`paradigm refactor` records one lore entry when it closes. That entry states weaknesses, so you choose where it goes when the run starts: `--private`, `--public`, or `refactor.findings_home` in the config. At a terminal you are asked once. Anywhere else it is private.

## Moving older records

Records written before homes existed stay readable. `paradigm migrate learning-stores --scopes` shows what it would move; `--apply` copies your own rows to your user home, marks the repo copies as migrated, and updates rows that still carry your plain OS username to your hashed author id. Running it again changes nothing.

## Checking the state

`paradigm doctor` shows:

- **Learning census**: for each store, how many records sit in each home, how many are legacy, the last write, and any hook writes that were skipped.
- **Possible learning conflicts**: a repo lesson and a user lesson about the same thing that may disagree; review them. Nothing is resolved for you.
- **Repeat-failure rate**, labelled by population (`repo`, `user`, `machine` or `legacy-prior`).

`paradigm calibrate` and the planner's token estimate label their numbers the same way. Numbers from different populations are never added together.
