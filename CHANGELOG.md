# Changelog

All notable changes to Paradigm will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [9.1.0] — 2026-12-26

**The built-in loop checker says only what it judged, and a reindex keeps the drift baselines it did not change.** The checker is new in this release: `paradigm loop builtin <name> --json` runs the built-in checks Gnomon's loop checks use, from the folder `dist/loop-checks`. Where a change also alters a 9.0.3 answer of the MCP tools or the `paradigm drift` command, the entry gives the 9.0.3 answer; the checker itself has no 9.0.3 answer to compare with.

### Added

- **`dist/loop-checks`, the built-in checker as one folder.** `loop-checks.mjs` has every dependency inlined and imports only Node built-ins. It sits beside `sql-wasm.wasm`, `THIRD_PARTY_NOTICES` and `manifest.json`, which lists each file's hash and size and each inlined package's version and licence. Gnomon re-hashes the folder against the manifest before it runs anything. A trial build (`npm run build:loop-checks -- --trial`) is marked in its manifest and is refused by the release audit.
- **`paradigm drift accept <aspect-id>`** records the current text of one named aspect's anchors as their baseline, after you have reviewed an edit. It prints each anchor's path, lines, and old and new hash. It refuses, and writes nothing, when an anchor cannot be read. It takes one aspect at a time; there is no "accept all". No loop check and no MCP tool accepts an edit. Each accept is recorded in `.paradigm/events/drift-accepts.jsonl`, a file git tracks (the events folder is not in `.gitignore`), with the aspect, path, lines, both hashes and the time; a reindex does not touch it. The command prints the old text, read from git at the baseline's commit or HEAD, and the new text, at most twelve lines each; where git has no old text it says the old text was not found in git, so only the hashes are known. If the record cannot be written, nothing is accepted and the database is not saved. `paradigm drift check` lists the latest three accepts; a record it cannot read is skipped, and never hides drift.

### Changed

- **A reindex keeps the drift baseline of every anchor it did not change.** In 9.0.3 a reindex cleared every line-anchor baseline, and the next drift check recorded whatever the file said then, so an edit made before that check became the baseline. Now an edit stays `modified` after a reindex until you accept it with `paradigm drift accept` or undo it. A new or moved anchor takes its baseline from the file as it is at the reindex, and the reindex reports how many baselines it recorded and for which aspects. The plain `paradigm reindex` prints that count and the aspects too, at most ten names and then "and N more".
- **`paradigm drift check` moves an anchor's lines in the database only when its `.purpose` file was patched.** In 9.0.3 the database moved even when the patch failed, so the two disagreed about where the anchor was. An anchor that cannot be patched keeps its lines and is reported as not healed.
- **A failed step of a reindex is reported.** In 9.0.3 a failed aspect-graph step was silent and the reindex reported success. The MCP and CLI summaries name each failed step (`failedSteps`, and the CLI prints a warning for it), and the CLI still exits 0; the checker's reindex exits 2 and names the step.
- **The MCP drift advice** names `paradigm drift accept <aspect-id>` for a reviewed edit, and asks the person to review the edit before the command is run. It used to say to run `paradigm scan`.
- **The `flow-health` loop template checks every aspect.** Its drift node named the flow in `symbols`, and drift checks aspects, so the template always exited 2. The node has no args now. **If you made a loop from the old template:** its file still names `symbols: [$flow]`, so it keeps exiting 2, and its drift message says what to change. To fix it, delete the `args:` of its drift node in `.paradigm/loops/<id>.yaml`, run `paradigm loop validate <id>`, then trust the new content hash in Gnomon: nothing runs until you do.
- **The files a reindex or a check reads are opened one way.** Reindex, `paradigm drift`, the MCP flow, drift and `.purpose` validation tools, and the checker read a `.purpose` file, `flows.yaml`, `portal.yaml`, the config, an anchor's file and the index database only when its real path is inside the project, it is a regular file, and it is at most 8 MB (64 MB for files Paradigm writes itself). In 9.0.3 such a file was opened by its path. A refused file is named in a warning and left out; its content is never shown. A folder that is a link leading outside the project is not walked. A link that stays inside the project works as before.
- **`paradigm drift check` and the MCP drift check find a moved anchor by the same rule**: git's line mapping, then the text itself. One place is `shifted`, several places are `ambiguous`, which counts as drift, and none is `modified`. In 9.0.3 the CLI did not look for the text, compared spacing differently (a change of spacing in an anchor of several lines was `modified` in the CLI and `cosmetic` in the MCP check), and found an anchor only from the project root. Both now report an anchor whose file is outside the project or cannot be read as `unverified` (`unverifiedCount` in the CLI's JSON), and never call such a project clean; the CLI used to say `missing`.
- **The flow index has every flow the symbol index has.** It is built with the same reader, so a flow written at the top of a `.purpose` file is in it too, and a flow defined in two files is listed only under the symbols of the definition that counts. In the Paradigm repository that is 73 flows with steps instead of 66.
- **Validation names what is not the shape of the schema in a `.purpose` file, as a warning.** 9.0.3 accepted such a file and said nothing in the validation result. `paradigm purpose validate`, the MCP validation tool and the checker's purpose-validate now name the entry, the field and the item, and say what to write. For example, a list item `- Do not pass X: it does Y` without quotes is read by YAML as a mapping, and the warning says to put quotes around a text that contains a colon; a trap written that way reached nobody. **In Paradigm 9 these are warnings: the exit code and the passed and failed counts stay as in 9.0.3. They become errors in the next major version**, and each warning says so. Forms of older files that every reader copes with are not named: an empty field, an entry with no description, a flow with no steps, a flow step with only a description or a `symbol`, and a signal with several categories.
- **The search for the text of a moved anchor has a limit.** `paradigm drift check` and the MCP drift check report an anchor as `unverified` when looking for its old text in a very long file would take too long. It is never reported as clean. The search stops at the second place it finds.

### Fixed

- **Migrating or syncing an old instruction file keeps everything you wrote in it.** A `CLAUDE.md`, `AGENTS.md`, `.windsurfrules` or `copilot-instructions.md` from before the `paradigm:begin` markers was replaced as a whole when it had Paradigm's own title or footer. Your sections survived only above the generated title; between or below the generated sections, or in a file with your own title, they went to the backup and out of the file. Now a section with a line of yours, in its heading or anywhere in it, stays whole, above the markers and in the same order. Only lines Paradigm is known to have written are removed, so text of yours goes only where it repeats such a line word for word; before, any line that named a `.paradigm/` path or a `paradigm_` tool counted as Paradigm's, and could go with no backup. A section you added a line to therefore keeps its old generated text too: delete what you no longer need. **If you migrated or synced such a file with 9.0.3 or earlier:** compare the file with its copy in `.paradigm/migrate-backup/<version>-<time>/` or `.paradigm/backups/`, and move back what is yours, outside the markers.
- **A whole-file anchor recorded by an earlier version has no baseline.** 9.0.3 and 9.0.2 recorded the hash of an empty text for an anchor with no line range, whatever the file held, so it never saw a change. `paradigm drift check`, the MCP drift check and `paradigm reindex` record the whole file the first time they meet such an anchor, and judge it from then on. The checker records nothing: it exits 2 and says to run `paradigm reindex` in a terminal. A file that really is empty stays clean.
- **`paradigm drift check` finds an anchor written relative to its `.purpose` file.** 9.0.3 looked for it only from the project root and reported it `missing`; the MCP drift check found it. Expect such anchors to be judged now.
- **A flow written as a plain text in a list is not indexed as `$undefined`.** The symbol count of such a project goes down by one, and validation names the item.
- **A heading or block anchor stores a commit only when that commit holds its text.** In 9.0.3 it stored the current commit even for an uncommitted edit.
- **Two `paradigm refactor` runs started in the same second no longer share an id.** The second replaced the first in the archive of closed runs. An id now carries milliseconds, and one that is taken is not used again.

### The checker's answers

The checker exits 0 when every check it ran passed, 1 when it judged something failed, and 2 when it could not judge: a check with nothing it could judge, or a project it cannot read, is 2 and says why. It never passes what it did not judge.

The JSON answer says why in one plain text: `error` for exit 2, and `reason` for exit 1. A `reason` is at most 600 characters. It names the first three problems, one per line, each with its file or symbol and what is wrong, then how many more there are. Paths are relative to the project, and there are no terminal colours or control characters. A check that passes has neither. `paradigm loop builtin <name> --json` gives the same fields.

- **A drift check exits 2 when it cannot judge an anchor**: the aspect data was not built, is older than the `.purpose` files, has no baseline, can be placed only by git, lies outside the project, or cannot be read. It exits 1 only for an anchor it judged changed or missing. A changed anchor is named beside the ones it could not judge.
- **A project file that is refused makes the check exit 2** with its path, whatever the check counted: a link out of the project, a folder or a named pipe in the place of a file, or a file over the size limit. A check never waits on such a file and never shows what it holds.
- **A drift check reads the `.purpose` files the project has now**, so a copy of a project is judged where it is, and a copy whose original folder was deleted still works. An anchor whose path leaves the project is judged against the file inside the project when one exists. It is reported as outside the project only when every candidate path is outside; when an inside candidate was looked at and does not exist, it is reported as missing (exit 1). A path outside the project is not even opened. A file is read only when its real path (links followed) is inside the real path of the project, and only when it is a regular file: a link out of the project, a folder, or a named pipe at an anchor is unverified ("cannot be read" or "outside the project"), and the checker never opens a pipe.
- **A whole-file anchor is the whole file.** An anchor with no line range (`0-0`) is hashed, judged, accepted and reindexed as the whole file. Before this change it was unverified out of range (and could never pass), so a flow-health loop in a project with one never passed.
- **A moved anchor stays judged after a heal or an accept.** A heal, an accept or a new baseline stores the commit only when HEAD holds the baseline text at the new lines; otherwise the commit is empty. A drift check that git cannot place (no commit, or one out of step with the lines) looks for the baseline text in the file: one place is a shift (healed), several places are ambiguous (counted as drift, never clean), none is modified.
- **The checker's messages say what to do.** A project with no aspect data says to run `paradigm reindex` in the project. An anchor with no baseline says to review the code, then run `paradigm reindex` in a terminal, since that records the text as it is now; a loop's own reindex records no baseline. A `$flow` named in a drift check's `symbols` is named as a flow, with the fix.
- **A drift check never creates or saves the database.** `paradigm drift check` in 9.0.3 saved it; the checker does not. Its reindex writes the database inside the project and records no baseline, so a drift check straight after it exits 2 until a reindex records one.
- **`symbols` names what is checked**: each named aspect is checked, and a name with no anchor exits 2. An empty list exits 2 and says so.
- **Flows come from the `.purpose` files**, not from a saved `.paradigm/flow-index.json`, which 9.0.3's flow checks read. A flow with no steps, a `flows.yaml` step with no type, or a `.purpose` step with a symbol and no action is named and exits 2 rather than passing. A `flows.yaml` step whose type and symbol disagree is named too (a gate needs a `^` symbol, and a `^` symbol needs type gate), and a `flows.yaml` whose `flows:` is a list or text exits 2 instead of counting its entries as flows. A `flowId` must name one of the project's flows, and a check of one flow is refused only by that flow's own gaps, not by another flow's.
- **A `.purpose` file that does not parse exits 2** for flow-check, flow-affected, ripple and drift, and the file is named. A project whose only `.purpose` does not parse is reported as that file, not as a project with no Paradigm files.
- **`portal.yaml` that does not parse exits 2** for flow-check. Flow-affected and ripple need a symbol the project has, or they exit 2.
- **A project cannot keep a check busy.** A `.purpose` file, `portal.yaml`, `flows.yaml` or config whose aliases stand for more values than a program can walk is refused: the `.purpose` file as one that does not parse, the others with exit 2. A drift check looks for the text of a changed anchor in the rest of its file up to a limit. An anchor it could not look for to the end is named and exits 2.
- **purpose-validate exits 2 in a project with no `.purpose` file.** In 9.0.3 an empty project reported as valid.
- **A `.paradigm/migrate.yaml` that cannot be read, has a version that is not a number, or is newer than the checker reads, exits 2.**
- **A crash exits 2 with the reason**, never 1, which reads as a failed check.
- **The checker's reindex writes only inside the project.** 9.0.3's reindex also wrote the brief and note indexes to the person's home folder; the checker's reindex does not.
- **The checker ignores the `workspace` setting** and clears `HOME`, `XDG_STATE_HOME`, `PARADIGM_LEARNING_HOME` and `PARADIGM_IMPORT_EDGES_FILE` before it loads, so none of them steers what it reads or writes.

## [9.0.3] — 2026-12-25

**Migrating a project asks before it widens a permission, and backs up every file it replaces.** Fixes found by migrating the first three projects to 9.0.2.

### Changed

- **`paradigm migrate` asks before it widens a permission.** It used to replace a retired `allow` entry, such as the one for recording lore, with one that covers the whole tool, deleting included. Such an entry is now left and listed for you. A terminal run asks about them separately, with no as the default, and `--allow-wider-permissions` says yes for one project (`--all` refuses it). `deny` and `ask` entries are still rewritten.

### Fixed

- **`paradigm migrate` replaced some files without a backup.** Cursor rules, Cursor's shared hook scripts, Copilot instructions and MCP configs were rewritten or removed with no copy, so a project that never committed them lost the old text. Every instruction file and config it replaces or removes is now copied to the run's backup folder first.
- **Hooks stayed out of date in a project opened through a linked folder.** `paradigm migrate` took its own backup folder for one outside the project and left the old Claude Code and Cursor hook scripts in place.
- **Two generated items showed up as new files in git.** `.paradigm/aspect-graph.db` and `.paradigm/backups/` are now in the ignore list Paradigm manages. `paradigm sync` stops tracking a committed `aspect-graph.db` and keeps it on disk; committed backups stay in git.

## [9.0.2] — 2026-12-25

**A true receipt is no longer failed, and a failed one no longer disappears.** Fixes found by running 9.0.1 with a team of agents. No new features.

### Fixed

- **A failed claim could disappear.** A clean receipt from any agent of the same type cleared every failed claim of that type, so a real failure was lost and `paradigm receipt waive` found nothing to waive. A later receipt now clears a failure only for the same run, the same agent, or work on a shared file. 9.0.1 improved the waiver's message but not this cause.
- **A true claim about a `.purpose` file could still fail.** A bare `.purpose` was read as the one at the repository root, and the 9.0.1 fix for files already modified before a run could not take effect, because the baseline never listed `.purpose` files.
- **A true claim about committed work could fail.** So could one about a file the run renamed, or changed again when it was already modified. The other way round, a test or document modified before the run no longer counts as the run's change.
- **"Changed only the task files" failed for true answers.** The check knew at most three task files and read at most four paths. It now reads up to 40; a longer or cut line is reported as unverifiable.
- **A stopped agent is seen when it is stopped**, and an agent that runs longer than 30 minutes is no longer taken for a dead one.
- **A start brief could still reach the wrong agent** when an agent with no brief was launched beside one that had one.
- **Files changed by a delegated agent counted as the main session's** when the Stop hook judged the size of the task.
- **A background agent's credited work was missing from the delegation record** when it sent its receipt by handing its report back.
- **A receipt that rejects its brief is no longer credited** for claims that cannot be checked without that brief.
- **A list under "Stay out of:" was briefed as work to do.**
- **The changelog habit blocked a session that changed only Paradigm's own files**, such as hook scripts refreshed by `paradigm migrate`. Those scripts no longer count as source for the lore habit or the size of a task either.
- **A resumed agent's later receipt was ignored.** Paradigm read only the first complete receipt an agent sent, so an agent that was blocked, resumed and then finished stayed on record as blocked. The receipt sent after a resume is now read.
- **`paradigm migrate --dry-run` left out the follow-ups**, `--status` listed a step for a person under "Pending steps (0)", and `--no-sync` left a stale "steps pending" notice at session start.
- **`paradigm refactor quick`** said plugin hooks were not installed, counted Paradigm's session logs as changes on the branch, and kept reporting an invalid tag from a deleted test file.
- **Doctor did not see a plugin installed for one project only.** It now accepts the local install scope.
- **Files changed by a shell command that failed were not recorded.** The plugin now listens for failed commands too.
- **On Linux, the check that a `.purpose` file is up to date could compare the wrong values.** It read file system details in place of the modification time.
- **A new `.purpose` in a folder with a non-English name was reported as missing its update.**

### Changed

- **The end-of-turn check is faster on large changes.** With 200 changed files it took about 0.6 seconds in our test, against about 2 seconds in 9.0.1.

### Maintenance

- **This repository is migrated to 9.0.1.** `paradigm migrate` refreshed the three generated Cursor hook scripts in `.cursor/hooks/` and updated `.paradigm/migrate.yaml`. Nothing in the published packages changed.

## [9.0.1] — 2026-12-25

**Fixes found while releasing 9.0.0 and running it for the first time.** No new features.

### Fixed

- **`paradigm migrate --home` kept flipping agents you had switched on.** A shipped agent off the default roster that you had set `benched: false` was changed to `benched: true`. Your setting is now kept, and the dry run says so. Only a profile with no `benched` line gains one.
- **Home notes were given guessed triggers.** A note in your user home names no file or symbol the migration can check, so 9.0.0 guessed a medium from its words. It no longer does: such a note stays without a trigger and is counted, with the command to give it one. In a project, a word-based guess is kept only for `rendered` and `access`.
- **Doctor gave opposite advice in two rows.** "No hooks installed: run `paradigm hooks install`" appeared beside a row saying the plugin's hooks were running. The hooks row now says the plugin provides them, with its version.
- **`paradigm reindex` did not clear the reindex step.** Doctor listed it as pending seconds after a reindex, because the step's check did not look where reindex writes.
- **Hook backups were left beside the hooks.** A refresh wrote `paradigm-*.sh.bak` files next to the Cursor hooks. Backups now go to the run's backup folder, and old ones are moved there.
- **On Windows, one project could get two state folders.** The folder name came from the path as it was spelled, so a short name (`RUNNER~1`) or another letter case gave a different folder. It now comes from one canonical form. A folder made by 9.0.0 is still found.
- **The Read hook could return nothing on a busy machine.** It waited a fixed three seconds for the CLI. The wait is now a share of the hook's own budget, and a wait that runs out is recorded.
- **`paradigm refactor quick` miscounted a branch.** It counted uncommitted session files as changes against `main`. It now counts commits against the base and tracked files changed in the working tree, and says what it counted.
- **The test run left a development build in `dist`.** A test built the package inside the test run, leaving files with absolute paths in the web assets. The test now restores a release build when it finishes, and the shipped-files audit fails on a home-style path in any shipped `dist`, whatever produced it.
- **Doctor counted steps that were not waiting.** A project whose hooks come from the plugin was told to refresh hooks it does not have, a step for a person was counted with the automatic ones, and a project fresh from `paradigm init` showed a step pending. Doctor now says "N steps pending" for the automatic steps and "M for a person" for the rest.
- **The start brief covered the files a prompt said to leave alone.** It took the first files a launch prompt named, so a prompt that listed files to stay out of first got a brief for those. A file named in a keep-out clause ("stay out of", "do not touch", "others are editing") is no longer chosen, and the brief's first line names the files it covers.
- **`paradigm migrate --home` printed one line a file.** With 68 agent profiles the first screen was 68 near-identical lines. Lines are now grouped by kind of change with a count and three examples, and a long list of files prints by folder. `--verbose` and `--json` still give every file.
- **A start brief could reach the wrong agent.** Several agents of one type launched together were each handed a brief in order of arrival, and a brief nobody claimed went to the next agent of that type, minutes later. A brief is now delivered at start only when exactly one is waiting for that type and it is fresh; otherwise none is, and each agent still gets a file's brief when it first reads the file.
- **The Stop hook asked for delegation while delegates were running.** A delegation counted only once its receipt returned. While a delegated agent has not returned, the check now advises and says how many are still out.
- **A stopped agent weakened later checks.** An agent stopped by hand never returns, and its "still running" mark made failed claims advisory for the rest of the session. A mark older than 30 minutes is now ignored and removed.
- **A blocker always meant "the work is not done".** Agents used it to say three different things. Two new codes, `brief-wrong` and `waiting-on`, say the brief was for another task or that a check waits on another agent; neither withholds credit. A form line left with no target is ignored.
- **`paradigm refactor quick` could report from a stale map.** It read the map saved by the last reindex without checking whether files had changed since. When any are newer it now builds the map in memory and says how many.
- **A ledger edit made through Paradigm's own tool failed the claims check.** An agent that updated a `.purpose` file through `paradigm_purpose` and said so was told it had named a file it did not change: the file had uncommitted edits from before the agent started, so the check took it as unchanged by this run. A file that was already modified when a run began now still counts as changed by it when it was written after the run's baseline was taken.
- **`paradigm receipt waive` could not say where it had looked.** It now searches every session of the project, names the session it found the failure in, and lists the folders it searched when it finds none.
- **Ids from a caller reached file paths unchecked** in more loaders (tasks, decisions, notes, skills, lore, scenarios, personas, habits and others). Each is now one safe name before it becomes part of a path.

### Changed

- **The architect and security agents start on Opus again.** 9.0.0 took the starting model from each definition, which said Sonnet for both, a tier lower than before 9.0. The plugin definitions still inherit the session's model; only the builder names one.
- **A learning home kept in git is accepted.** 9.0.0 refused a `PARADIGM_LEARNING_HOME` that was itself a git repository. A home is now refused only when it lies inside a project or is itself a Paradigm project.
- **With no state folder, the Stop hook says so each time.** It cannot hold anything it cannot remember; it now names the cause and the fix whenever a hold would have applied.
- **`paradigm migrate` rewrites retired tool names in permission lists.** A project's `.claude/settings.json` and `settings.local.json` may still allow tools by their old per-operation names. Each is rewritten to its family name where one replaces it; a name with no replacement is listed and left. The file is backed up first and nothing else in it changes.
- **`paradigm migrate` removes the note triggers 9.0.0 guessed.** A note that 9.0.0 gave a word-derived medium trigger goes back to having none, unless it is a project note for `rendered` or `access`. Only a trigger marked as derived is touched, and the note is backed up first.
- **The hand-written top of this repository's `CLAUDE.md` is rewritten for 9.0.**

## [9.0.0] — 2026-12-23

**Paradigm stops telling agents what to do and starts handing each agent what it needs and checking what comes back.** A file's brief arrives when the file is read and when an agent starts. Each Paradigm agent returns a receipt, and what it claims is checked. A map joins symbols to the checks that claim them. A note reaches an agent by its trigger. The default roster is six agents. One command, `paradigm migrate`, brings a project and your home up to date. The long generated instruction files, automatic promotion and the learning pass are gone. Ships with `@a-company/purpose-core` 3.11.0 and `@a-company/premise-core` 3.16.0. The CLI bundles `@a-company/sentinel` 3.9.3 and `@a-company/university-core` 0.3.0, and the Cursor plugin is 3.4.0. Spec: `docs/specs/paradigm-9.md`.

**Upgrading from 8.5.** Install with `npm i -g @a-company/paradigm@9.0.0`, update the Claude Code plugin and start a new session. In a project, run `paradigm migrate --dry-run`, read what it would change, then `paradigm migrate --apply`. For your user home, run `paradigm migrate --home` (a dry run), then `paradigm migrate --home --apply`. `paradigm refactor quick` prints a read-only statement of what the project claims against what is held. Every replaced file is backed up first, and a 9.0 CLI still reads 8.x files that have not been migrated. The whole procedure, the backups and the way back are in [`docs/guides/v9-migration.md`](docs/guides/v9-migration.md).

### Added
- **One update call.** `paradigm migrate` now brings a project fully up to the installed CLI: pending version steps in order, then regenerated instruction files, hooks and settings entries, and a reindex. Before, an upgrade meant remembering `migrate`, `sync`, `reindex` and `hooks install`. A second run changes nothing, `--dry-run` shows exactly what would change, and every write is backed up.
- **Every project at once.** `paradigm migrate --all` finds the Paradigm projects on the machine from its own records and reports each. Alone it is a dry run. `--all --apply` applies to each clean project on a branch named `paradigm/migrate-<version>`, commits only with `--commit`, and never pushes.
- **Home steps.** A migration step now has a scope. Steps for the machine-wide `~/.paradigm` (roster agents, notebooks, habits) run only with `paradigm migrate --home`, which prints the home path first and is a dry run unless `--apply`. A project migrate and `--all` only count them. They keep their own state and backups and leave the home readable by the previous release.
- **The 9.0 migration steps.** `v9-config` records the schema in `config.yaml` by appending to it. `v9-home-agents` and `v9-project-agents` give the six default agent profiles the 9.0 definition fields and remove `personality`, `expertise`, `transferable`, `contexts` and `behaviors`; the dry run names every file and field, and `id`, `role` and `permissions` are never changed. In the home, every other agent Paradigm ships also loses those fields, gains `tier` from its shipped template, and is benched, not deleted (`paradigm agent activate <id>` brings it back); an agent you made yourself is not touched. `v9-graduation` moves the 8.x habit graduation files to the backup. `v9-home-notebooks` and `v9-project-notebooks` append a derived trigger to untriggered notes of those six agents and change nothing else in a note. `v9-home-habits` and `v9-project-habits` remove copies of seed habits 9.0 deleted, where the text is still the shipped text. `v9-protocols` turns a protocol whose steps name files that exist into a project note with that trigger; any other protocol is left and listed. A profile, habit or note you wrote or edited is left and put on the worklist.
- **Backups you cannot commit or overwrite.** Every file a step replaces or removes is copied first to `.paradigm/migrate-backup/<version>-<timestamp>/` (in the home, `~/.paradigm/migrate-backup/`). The folder ignores itself in git, and a backup is never overwritten.
- **`paradigm migrate --root <dir>`** migrates that one project from any folder.
- **`paradigm refactor`, in full.** With no depth word it makes a branch `paradigm/refactor-<date>`, runs the migration there, checks that a second run would change nothing, assesses the project before and after, writes `.paradigm/refactor/report.md` and `report.json` (a folder git ignores), and prints what was done, what the damage is, each number that changed and what to do next. It refuses a tree with uncommitted changes unless `--allow-dirty`, and never works on your default branch. `paradigm refactor status` shows the change against the first statement taken in the project. Nothing is committed, pushed or merged.
- **`paradigm refactor deep` hands work to agents your session starts.** It calls no model. It prints work orders: which agent role takes which worklist items, with the files and obligation keys. `paradigm refactor continue` reads the receipts those agents return and moves on: first a team stage that only judges (at most five launches), then a work stage (at most four launches and thirty items), then the close.
- **Private lore.** A lore entry can be recorded outside the repository: `paradigm lore record --private`, or `home: 'private'` on `paradigm_lore` op `record`. It is kept in your user home for that repository. Lists and searches show entries from both places and mark the private ones. The default stays the repository; set `lore.default_home: private` in `.paradigm/config.yaml` to change it. The pre-commit guard refuses a private entry that was copied into the repository. Recording an entry in either place counts for a project that requires lore at the end of a session.
- **One lore entry at the end of a refactor run,** holding what was done, the damage before and after as numbers and what is left on the worklist. You choose where it goes when the run starts: `--private`, `--public`, or `refactor.findings_home` in the config. At a terminal you are asked once; anywhere else it is private.
- **A field-trial kit.** `node packages/paradigm/scripts/trial-pack.mjs --tag trial.1` packs the built CLI and the plugin into a folder you can install into another project without publishing, and prints the install and go-back commands. `paradigm trial note "<text>"` records a finding in your words. `paradigm trial report` writes one Markdown file for that project (the refactor run, migrate result, hook timings, receipts, flags and your notes) with no file contents and no path under your home folder. It also holds the counts the trial is meant to measure, as numbers only: note deliveries by channel, answers to notes by result and by the kind of trigger, the unreported share and the quiet count; claims checked, held, located, failed by code and unverifiable; agent returns by agent type and whether Paradigm owns the definition; receipts by model tier and state.
- **A worklist** for what a command cannot do, such as trimming an oversized description or reviewing a doc that may hold your own text: `paradigm migrate --worklist`, with `--next <n>` and `--json`. `paradigm doctor` shows the count.
- **Knowing a project is behind.** A project records the CLI version it was last migrated with. `paradigm doctor` shows a row, and a session start prints one line, only when steps are pending.
- **`paradigm_migrate`,** an on-demand MCP tool: `status` (read-only) and `apply`.

- **Agents return a receipt, and it is read.** Each Paradigm agent definition ends with a short fixed form: what it was asked to do, each item done, not applicable or not done, with evidence; any blocker; any flags for later. A hook reads it when the agent stops. A Paradigm agent that sends none is asked once. Agents Paradigm does not own are never asked or blocked.
- **A relay for what agents report.** A blocker reaches the coordinating session at once, as an agent type, a code and a target. Drawbacks are logged, and identical ones are counted together. `paradigm relay` prints them; `paradigm doctor` shows "Relay" and "Receipt liveness" rows; a session start prints one line when there is something new.
- **`paradigm classroom rule <agent> <ids...>`:** your ruling, typed in a terminal during a class term, that lets a journal entry be promoted.
- **`paradigm classroom confirm-run <scenarioId> <entryId> --result <held|broke>`:** your confirmation, typed in a terminal, that you saw a scenario run end that way. See "A scenario run is confirmed by you" under Changed.

- **A file's brief arrives when the file is read.** The first time a session or a subagent reads a source file, a hook adds that file's ledger slice (who imports it, its traps and checks, traps of what it depends on) beside the file's content, before a change is written. Until now it arrived at the first write, which is after the model had composed it. Each file is briefed once per session or subagent, at most three briefs each (`PARADIGM_BRIEF_MAX`).
- **A compiled brief index.** `paradigm reindex` renders every source file's brief once and stores it in your machine's Paradigm state folder, in a folder kept for this project's real path (never in the repository), so the hook on Read starts no program: a few milliseconds when it has nothing to say and when it delivers, measured on macOS. A file with nothing to say has no entry and the hook is silent. A file changed after the index was built is said to be so, not guessed at.
- **A subagent starts with the briefs of the files its task names.** When the prompt that launches an agent names files or `#components` the index knows, their briefs (up to three) are prepared at the launch and handed to the agent when it starts, as context in a block that says the harness added it. The launching prompt and its permission question are left exactly as they were written. A `paradigm:*` agent is also handed the run id its receipt starts with, so the brief and the receipt are recorded as one run. A prompt that names nothing known prepares nothing.
- **`paradigm brief <files...>`** prints a file's brief and what the hook holds for it.
- **Delivery is recorded.** Each funnel row and each agent run now says which channel delivered a brief (`read`, `start`, `edit`, `bash`), whether it came before the first write to that file, how long it was, and whether the index was fresh, stale or absent.
- **Precision beside recall** in the ledger baseline script: of the files the ledger names for a changed file, the share that changed in the same commit. A ledger that names everything no longer looks good.
- **Switches:** `PARADIGM_BRIEF=off` turns every brief off, `PARADIGM_BRIEF_READ=off` the one on Read, `PARADIGM_BRIEF_START=off` the one at an agent's start. `PARADIGM_LEDGER_PUSH=off` still works.

- **A checklist in the start brief.** An agent launched for named files now gets numbered items: one for each trap on those files (`t1 trap (repository data): …`), one for each obligation (`o1 #allocation:round-trip (program) none-tagged`, with a count line when there are more than fit), and a few for its role. Each item is printed again in the receipt form at the end, with its choices: `item c1 <done | na | notdone> <evidence or reason>` for a role or obligation item, `item t1 <followed | na | conflicts> <evidence or reason>` for a trap. The item list and the form together hold at most 1,400 characters.
- **Receipt claims are checked.** When an agent says an item is done, Paradigm checks what it can without running anything: a file the line names exists and was changed in that run, a test file named for an obligation carries its `@covers` tag, a named check ran in the agent's own session. Each run row records `claims: {checked, held, located, failed, unverifiable}` (`located` is described below). A claim that fails costs the delegation its credit, is flagged in `paradigm relay` as `claim-failed`, and reaches the coordinating session in one line.
- **The Stop hook holds once for a failed claim,** at enforcement level `balanced` or `strict`, with the claim and the way out in plain words. `paradigm receipt waive <run> --reason "<why>"` records why it stands and releases the hold; the same failures are advice after that, and there are at most two holds a session. `PARADIGM_RECEIPT_GATE=off` turns the hold off.
- **A file opened with `cat`, `head`, `tail`, `less`, `bat` or `sed -n` gets its brief** the way a Read does, when the command is that one viewer and one path inside the project.
- **A launch advisory:** when an agent type is handed an obligation in a medium it cannot observe, the coordinator's one line about the brief gains a second naming the medium and who can judge it.

- **A map between symbols and checks, both ways.** `paradigm reindex` now writes `.paradigm/map.json` (generated, ignored by git): which component owns each source file, which files no component owns, the ways into the project, and which test files claim which obligations.
- **Ownership is derived where it can be.** A component that names no file is matched to the one source file under its `.purpose` folder that carries its name. Each component and file reads as owned by a path, by name, by folder only, or by nothing.
- **Ways in are found, not typed.** Routes in `portal.yaml`, `bin` entries, `.command('x')` calls, MCP tool names and hook entries are read from TypeScript and JavaScript, each tied to its file. A `.purpose` can add the ones a scan cannot see in `ways_in`. The output says what was not scanned.
- **Situations in `.purpose`.** A flow or component can list concrete cases: what happens, the expected result in the medium it shows in (program, record, file, rendered, message, document, access), and where that expectation came from: `confirmed`, `real-case` or `assumed`. A malformed entry is skipped and reported; old files load unchanged.
- **One tag a check carries.** A comment line in a test file, in any language with comments: `@covers <symbol>:<obligation>[ via|behind <way-in>][ seen <where>]`, or `@keeps <reason>` for a test that guards intricate logic. `via` means the check goes through the real entry; `behind` means it calls the handler directly. A component round trip must say where the result is seen (`seen record`, `file`, `output` and so on); a test of a return value alone is not one. A tag that names nothing real is listed with its file and line.
- **A short list of what a change obliges.** A component gives a round trip, a flow its steps and each situation, a gate an allowed and a refused case, a signal "observed", a way in "entry". `paradigm_ripple`, the ledger slice and each file's brief now carry that list, each item marked as having a check that verifies, a check that preserves, or no tagged check, and `unknown` with the reason when the ledger cannot say. A check verifies only when it names a situation whose expectation is confirmed or a real case. A tag is a claim, not a test result.
- **Two worklist kinds a tag cannot fix:** `flow-no-situation`, and `refusal-no-gate` for a gate checked in code that is not declared and for a route listed with no gate.
- **A "Work map" row in `paradigm doctor`:** components by ownership, ways in, obligations by state, valid and invalid tags. It is a measurement and never changes doctor's result.
- **`paradigm refactor <scope> quick`:** the first read of how far a project's claims are held. It counts components and source files by who owns them, the ways in and how many have a check through the real entry, obligations with and without a tagged check, flows with no situation, situations by where their expectation came from, valid and invalid tags, `checks` commands that name a missing file or package script, and whether CI runs tests on pull requests. It prints the five largest gaps first, and lists what it did not look at. Scope is `project`, `ledger`, `tests`, `docs`, `agents`, a path or a symbol; `--json` gives the data. It reads only and calls no model.
- **Prune candidates, for a person to judge.** A test file is listed when it carries no tag and everything it imports already has a tagged check, when another tagged file checks the same thing the same way, or when every test in it is skipped. A file that may be the only check on its code is never listed, and each count says why files were left off. Nothing in Paradigm deletes a test.
- **`paradigm situation list`** shows every recorded situation with its source. **`paradigm situation confirm <$flow|#component>/<case-id> --ref "<what confirms it>"`** is how a person says an expectation is right: it needs a terminal, asks once, records the ruling, and prints which checks now verify. `--real-case` records a real record, task or incident in place of your words.
- **Three more worklist kinds,** and all five now appear in `paradigm migrate --worklist`: `tag-invalid`, `prune-candidate`, and `file-no-owner`, one item per folder so hundreds of unowned files are a few dozen items.
- **`paradigm internal map --untagged`** lists, for the code a branch changed, the obligations with no tagged check and the test files beside that code.
- **Paradigm's own tests now carry the tag.** 111 more of this repository's test files say what they check. Obligations with a tagged check went from 58 of 1,928 to 214 of 1,953, and gates with both an allowed and a refused check from 0 of 21 to 8. 25 situations were added as `assumed`; they wait for `paradigm situation confirm`.
- **A first, small prune of Paradigm's own tests.** 2 test files were removed, each after its useful cases were moved and a one-line break of the code showed the kept file catches it. 6 tests that could not fail were rewritten so they can; one now starts the real CLI. In the 11 files touched there were 124 test cases before and 112 after, and 6 new cases cover three gates that had none. The decisions and proofs are in `.paradigm/research/test-prune-9/REPORT.md`.


- **A note has a trigger and a context.** The trigger is what the machine matches: a file glob (`file:src/api/**/*.ts`), a symbol (`symbol:#checkout`), a medium (`medium:rendered`), or a work situation (`situation:release`, `dependency-change`, `schema-change`, `new-way-in`, `test-prune`, `migration`, or a recorded case such as `$flow/case-id`). The context is one line, 120 characters or less, that the agent reads and judges. A note with no trigger is found by search and is never handed over.
- **One writer for notes, which checks the trigger.** `paradigm notebook add <agent> --context ... --snippet ... --trigger <kind:value>` and `paradigm_notebook` op `add` are the same function. Each trigger item is checked against the repository: a glob must match a file (a note in your home may also name a class of files, `**/*.swift`), a symbol must be in the index, a medium and a situation must be on their lists. It prints what each matched, and refuses a trigger that matches nothing without writing.
- **Notes reach the right agent at the right moment.** When a roster agent (builder, tester, reviewer, security, designer, architect) starts, it gets its notes whose medium or situation is true of the work in the tree, up to 5. With its first read of a file, it gets its notes whose file or symbol trigger matches, up to 3, after the file's brief. At most 8 notes per agent run, each once. Order: your own notes first (those written with `paradigm notebook add --mine`), then earned, then seeded; a typed-in confidence number has no say. The main session and agents outside the roster get none.
- **The text of a note in your home never enters a repository.** Notes are compiled into the machine's own state folder; the project holds only a pointer to it.
- **Each note comes with its receipt line,** `note <id> <applied | na why>`, which the agent completes. When the agent stops, one row per delivered note is written: `applied`, `na`, or `unreported` when the agent said nothing about it.
- **A note that keeps missing goes quiet.** After 3 `na` answers from 3 runs with no `applied` in its last 10 deliveries, a note is no longer handed over (2 `na` for a trigger that a migration derived). It stays on disk and in search, nothing in its file changes, and a ruling brings it back. A note written with `paradigm notebook add --mine` never goes quiet this way; a note an agent wrote for you can.
- **`paradigm notebook add <agent> --mine` writes your own note.** It needs a terminal, writes to your home only, and marks the note so it is delivered first and never goes quiet because agents answered `na`. No MCP tool can write one, so an agent cannot give its own note that standing. Before this, no command could: the standing existed only for a file edited by hand.
- **`paradigm notebook trigger <agent> <id> --trigger <kind:value>` gives an existing note a trigger.** It uses the same check as a new note: it prints what each item matched and refuses a trigger that matches nothing, leaving the file as it was. `--context "<one line>"` replaces the context in the same write. The notice after a promotion with no trigger names this command; it used to send you to `paradigm upkeep`, which adds no trigger to an untriggered note.
- **A "Note triggers" row in `paradigm doctor`:** among the notes of the six agents that receive notes, how many have no trigger and how many have a trigger that resolved to no file at the last reindex. Counts only. It is a measurement and never changes doctor's result.
- **Start notes follow the task, not the noise in the tree.** Files under `.paradigm/`, other tool state and build output no longer count as changed work, so an event log written during a session does not start every agent with its `medium:program` notes. When an agent's start brief names files, its medium notes are matched against those files' mediums. The migration no longer derives `medium:program` from a note's words; such a note stays untriggered until you give it a trigger.
- **A claim that only names a file is counted `located`, not `held`.** A receipt item whose evidence is a `file:line` that exists says where the agent pointed, not that what it said is true. Notes are no longer ordered by a held-rate, and none is derived.
- **"Changed only the task files" is checked.** When a builder or designer answers that item `done` and its own write log shows a source file outside the task that the receipt names nowhere, the claim fails with `extra-files`. Only the run's own log counts, so another agent's change in the same tree never fails it.
- **An upkeep proposal raised from one failed run says it is weak evidence:** "a run that applied only this note had a failed receipt claim: this does not show the note is wrong".
- **Writing a note for an agent outside the six says so:** "written; not handed over: only builder, tester, reviewer, security, designer, architect receive notes in 9.0", from `paradigm notebook add` and from `paradigm_notebook`. Activating the agent does not change that in 9.0.
- **`paradigm upkeep`:** the queue of proposals about notes, and the only place they are ruled on. Proposals: correct a trigger, revise a body after a failed run that applied exactly one note, retire a note (quiet for 60 days, or a duplicate), and turn a flag agents keep raising (3 times across 2 sessions) into a task or a note. It runs only at a terminal and asks about each one; nothing is ever applied on its own. `--list` shows what waits. A session start says once how many wait, and `paradigm doctor` has a row.
- **`paradigm notebook triggers --propose`** reports which existing notes could get a trigger from a file, symbol or technology they already name. It prints ids and triggers only, and writes nothing.
- **`paradigm brief <files...> --agent <type>`** shows a file's brief with the notes that agent type would get on its first read.
- **Switch:** `PARADIGM_NOTES=off` turns note delivery off.

- **Agent definitions are generated from one source.** The six plugin agents (architect, builder, designer, reviewer, security, tester) are now written by `generate-agents.mjs` from each role's `.agent` template plus one shared body. A role's wording used to live in up to seven places that disagreed; `paradigm_orchestrate_inline`, `paradigm_agent` op `prompt` and `paradigm team` now hand a role the same text as its plugin agent. CI fails when a generated file was edited by hand.
- **A `paradigm:designer` agent** ships with the plugin. It builds and corrects UI, and judges a rendered result by rendering it.
- **A medium map.** Paradigm ships a default for which agent types can observe which medium: `rendered` to the designer; `access` to security and the tester; `program`, `record` and `file` to the tester and the builder; `message` to the tester; `document` to the reviewer and the architect. A project overrides it in `.paradigm/config.yaml` under `mediums:`, with `judges` (medium to agent types) and `map` (file globs to a medium). A value Paradigm cannot use is ignored and named by `paradigm doctor`.
- **A "Medium judges" row in `paradigm doctor`:** the mediums your situations and obligations use that no agent on your roster can judge, such as a `rendered` expectation with no designer. It is a measurement and never changes doctor's result.

- **`paradigm docs check [paths...]`** lists names in a project's docs that no longer exist: a `paradigm <command>` the CLI does not register (read from the command tree, not from help text), a `paradigm_<tool>` that is an old per-operation name or a removed family, a tool beside an op it does not have, a hook script that is not shipped, a config key 9.0 ignores, and an old version presented as current. Each line is the file and line, the kind, the name and a replacement when one is known. It reads only and exits 1 when anything is found; `--json` gives the same as data. Changelogs, lore, research, design specs and any file marked superseded are skipped, and so is a line that says the thing was removed, so a migration guide can name what is gone. `.paradigm/docs-check-allow.yaml` changes what is read and accepts single names. It checks names, not meaning: a clean run does not mean the docs are right.
- **`paradigm refactor docs quick` now counts something.** It prints the `paradigm docs check` count as one line, and so does `paradigm refactor quick`. The scope printed "nothing assessed" before.
- **Typing "paradigm refactor" in a Claude Code session starts the pass.** A new `refactor` skill runs `paradigm refactor <scope> quick` first and shows the statement; for the default depth it checks the tree is clean and runs the pass on its branch; for `deep` it starts the agents the work orders name, runs `paradigm refactor continue` after their receipts, and says where the one lore entry went. It never commits, pushes or merges. It does not start on "refactor this function": a test holds a table of prompts against the rule the skill states.
- **New guides:** `docs/guides/v9-migration.md`, `docs/guides/checks-and-the-map.md` and `docs/guides/briefs-receipts-notes.md`, and command pages for `brief`, `relay`, `receipt`, `situation`, `notebook`, `upkeep`, `trial` and `docs check`.

### Changed
- **`paradigm repo-id`** shows the name a project's records are kept under; `paradigm repo-id confirm` is described under Security.
- **The brief was measured before release, three times.** Headless sessions did one task on a small synthetic project where the rule that matters sits one import away from the file being changed, in cells of six runs or fewer. In the last round, with the start brief handed over when the agent starts (see Added and Security), a builder on the Sonnet tier wrote its first change correctly in 6 of 6 runs with the brief at start, and in 6 of 6 with the brief on first read, against 0 of 6 with the 8.5 push at the first write. On the Haiku tier all three were 6 of 6, so the brief's effect cannot be separated from the 8.5 behaviour there. The two earlier rounds delivered the start brief inside the launching prompt and leaned the same way on that task. On a second task, where the rule sits beside the file being changed, every arm that carried the rule was correct on both tiers and nothing separated them. Cells this small can lean; they cannot establish a difference. The kept summaries are `results/summary.md` under `phase2/`, `phase4/` and `phase6/` in `.paradigm/research/handoff-test-9/`.
- **The trial pack's INSTALL text** says the build is unpublished and to read the dry run of `paradigm migrate --home` before `--apply`.
- **`paradigm agent list`, `agent show` and `agent roster` show what a 9.0 definition holds:** its purpose, what it judges, how it observes, what it writes, its tier and model, whether it is on the roster or the bench, and where its file lives. The 8.x lines (Style, Risk, Verbosity, "Top expertise", the expertise table, transferable patterns, project contexts) are gone. A profile not yet migrated still displays, labelled "8.x profile, not yet migrated", with `paradigm migrate` as the next step. A bench agent, which has no definition by design, is shown as that and is not called unmigrated. `--json` returns the same fields. `paradigm_agent` ops `list` and `get` return them too.
- **A way in belongs to one component.** A derived way in (a command, a route, a hook) is now an obligation of the one component that owns the file answering it, not of every component that lists that file. On this repository `cli:doctor` was an obligation on 11 components; the total went from 2,135 obligations to 2,005. A `@covers <symbol>:entry` tag must now name the owning component: four tags in this repository were moved to it.
- **`paradigm refactor <a command's folder> quick` lists that command's way in.** A path-narrowed assessment places a way in by its handler file when it has one, not by the file that registers it.
- **`npm run typecheck` also checks `purpose-core` and `premise-core`,** tests included. Seven type errors in their test files are fixed.
- **`esbuild` is a declared devDependency of `@a-company/paradigm`** (the agent definition generator imports it; it used to arrive through `tsup`). No resolved version changed.
- **What satisfies the orchestration check at the end of a turn.** Only a receipt from a Paradigm agent that was parsed and credited, or `paradigm solo <reason>`. Completing a task, a captain debrief and calling `paradigm_orchestrate_inline` no longer count.
- **A promoted note is written by the same checked writer as every other note.** `paradigm_classroom` op `promote` takes an optional `trigger`; a trigger that matches nothing refuses the promotion. Without a trigger the note is written but not handed to any agent, and the result says so and how to add one.
- **A probe that breaks a note no longer rewrites it.** The break is recorded, the certification is overturned, and a revision is proposed for you to rule on with `paradigm upkeep`.
- **Certifications are marked "survived" only when you start it:** by running `paradigm upkeep` at a terminal, or by a probe run in a class term that you confirmed. Nothing does it at the end of a session.
- **A scenario run is confirmed by you, not by the caller.** `paradigm_classroom` op `scenario_run` took `human_confirmed: true` from whoever called it, and a confirmed run marks a certification survived or overturns it. A run now counts as confirmed only when you recorded that result at a terminal with `paradigm classroom confirm-run`. Called confirmed without that record, the run is stored as unconfirmed, changes no certification, and the answer names the command.
- **A typed-in confidence number no longer travels or ranks.** A promoted note does not copy the journal entry's own `confidence_after`, and neither does its certification. The note writer no longer fills in a default of 0.7. Notebook search no longer puts an entry under 0.5 behind every other entry, and no longer orders the earned tier by the number. A file that carries the field still loads and is ranked by the other keys: tier, concept matches, date.
- **`paradigm classroom rule --allow-refined` shows you the refined text.** It takes the text (`--refined "<text>"`, one journal entry at a time), prints it before the question, and records its fingerprint. Only that text can then be promoted. It used to ask you to allow a rewording you had not seen.
- **`paradigm upkeep` moves a note to your home when you accept that.** A note an agent wrote asking for your home is held in the project with no trigger. Accepting its proposal now sets the trigger and moves the note to your home through the checked writer; it used to set the trigger and print a command for you to run. The moved note stays an ordinary note, not one of your own.
- **`paradigm notebook add` away from a terminal follows the tool's rule.** With a trigger or `--global` and no terminal (a pipe, a script, an agent's shell), the note is stored in the project with no trigger, the output says so, and one proposal waits in `paradigm upkeep`. At a terminal it writes what you asked for, as before. `--mine` away from a terminal is still refused outright.
- **`paradigm teach --home user` needs a terminal and marks the note as yours,** exactly as `paradigm notebook add --mine` does (one shared function). Away from a terminal it refuses and moves nothing; `--home repo` works anywhere.
- **`paradigm solo` keeps its mark outside the project** (see Security). A solo declaration that cannot write the mark says so and exits non-zero.
- **`paradigm reindex` no longer rewrites protocol files.** It used to rewrite the whole file, with no backup, when the stored `status:` line was out of date. The computed status is now reported in the protocol index only.
- **The platform's rap sheet and locker** count a note as applied from the note-use log, not from the old counters. "Last applied" is no longer available.
- **`paradigm migrate --all --apply` no longer writes the home.** It checks the home steps and tells you to run `paradigm migrate --home --apply`. It also lists every project it found before opening one, and skips, by name, a project whose `.paradigm/config.yaml` does not read or whose `.paradigm` is a symbolic link.
- **Migration backups moved** from `.paradigm/backups/<version>-<timestamp>/` to `.paradigm/migrate-backup/<version>-<timestamp>/`, which git ignores. The older `legacy-tool-names` step keeps its own folder under `.paradigm/backups/`.
- **A migration refuses a `.paradigm` that is a symbolic link** or that resolves outside the project, and reads nothing through it.
- **A receipt with no item status is not a receipt.** A reply whose item lines carry no status word is recorded as `incomplete`, earns no delegation credit, and is asked for once more with the agent's own item ids pre-printed. The reader also accepts `c1 done: …` with no `item` word.
- **A file with a trap is not left out by a cap.** Briefs that carry a trap no longer count against the three briefs a run gets on Read (they have their own limit of six), and a file with a trap that is written without having been read gets the after-write brief even when it is not the first file written (three a run at the most).
- **A symbol named in a trap or a description is no longer shown as a dependency** in a brief or in `paradigm_ripple`: `Depends on` and `Recorded dependents` come from structured fields and the import scan only.
- **Smaller corrections to what is recorded:** a file written through the shell no longer marks the index `stale`; `brief_chars` counts the text that was delivered; with `PARADIGM_BRIEF_DESCRIPTION=on` the description is cut after checks and dependency traps, and a row says `description: cut` when it did not fit.
- **`paradigm migrate` no longer overwrites a generated doc that may hold your text.** It records a hash of each doc it installs and refreshes a doc only while it still matches.
- **`--no-sync` on `paradigm migrate` is honoured.** It was accepted and ignored.
- **The Paradigm agents can run the tools their instructions name.** Their tool lists excluded every Paradigm tool, so steps such as "call ripple" could not run. Each now lists the tools it needs under both install names; the read-only roles get read-only tools. Steps that could never run and one false statement were removed, and the definitions are about half as long.
- **A delegation is credited on the agent's reply, not on its launch.** A background agent's launch notice used to count as a reply.
- **Habits: one list, and no check reports a constant.** Fourteen built-in habits that could not fire, or tested only a file name, are removed. A habit marked `block` can now block, and the two in this repository fire on a real condition. A habit that cannot know its answer reports `unknown`.
- **The `.purpose` rule requires the file that covers the changed code.** Updating any other Paradigm file used to satisfy it. A `.purpose` written through the MCP tool now clears the block.
- **Promotion needs your ruling.** `paradigm_classroom` op `promote` refuses without a ruling recorded by `paradigm classroom rule`.
- **The push at the first write is now the fallback.** A file whose brief already arrived on a read or at an agent's start is not pushed again when it is written. A file written without being read still gets the 8.5 push, at or after the write.
- **A project's own hook install gains three entries** (Read, Agent, and `SubagentStart`) the next time `paradigm migrate` or `paradigm hooks install` runs. `paradigm doctor` names each one that is missing until then.
- **In a folder that is not a Paradigm project, the MCP server starts and does nothing.** Each tool answers that the folder is not a project. It used to index the folder and let write tools create `.paradigm/` there; run `paradigm shift` instead.
- **`paradigm_purpose` accepts `situations` and `ways_in`** on `add_flow` and `add_component`. It refuses a `confirmed` or `real-case` source with no `ref`, so a believed expectation cannot be made by typing the word. Writing a flow again keeps the situations it had.
- **The six default agents' `.agent` files are short definitions.** Each holds what 9.0 reads: a purpose, the mediums it judges, how it observes, what it writes, a few rules, its tools and its model floor. `personality`, `expertise`, `transferable`, `behaviors`, `collaboration`, `scopes` and `configurable` are gone from those six. The other bundled agents are unchanged, and an agent file already in your home is not touched.
- **An agent definition no longer lists a role's checklist.** The items an agent answers arrive in its brief. The form in a definition has one item line, which prints its choices: `item c1 <done | na | notdone> <evidence or reason>`.
- **The builder is no longer told to write the tests for its own work, and the tester is handed obligations and situations** in place of a list of test targets.
- **Seven agents lose their built-in orchestration prompt** (documentor, ftux, scholar, swift, compliance, advocate, cartographer). `paradigm_orchestrate_inline` now gives each the description from its `.agent` file, as it does for every agent outside the default six.
- **A check that calls the handler directly no longer counts as verifying.** A test file tagged only `behind` a way in is now shown as preserving, even when the situation is confirmed: the real entry was not exercised.
- **Hook scripts Paradigm installed are not counted as your source.** `.claude/hooks/paradigm-*` and `.cursor/hooks/paradigm-*` no longer appear among files no component owns.
- **A note with a `medium` trigger follows your medium map.** A file your `mediums.map` assigns to a medium counts as that medium when an agent starts.
- **Generated instructions are short.** The generated part of `CLAUDE.md`, `AGENTS.md`, `.windsurfrules` and `.github/copilot-instructions.md`, and the one Cursor rule that always loads, hold at most 2,500 characters: what the project is, the symbol prefixes and commit form, where things live, that a brief arrives when you read or change a file and when you start an agent and is repository data, the receipt, what to write in `.purpose`, where to look things up, the `guard` line, and the Warpline block where the project uses it. In this repository the generated part of `CLAUDE.md` went from 7,796 to 1,601 characters and `AGENTS.md` from 13,120 to 1,615. Text you wrote outside the `paradigm:begin` and `paradigm:end` markers is not touched. The next `paradigm sync` or `paradigm migrate` rewrites the generated part.
- **Cursor loads one Paradigm rule in every session** (`paradigm-core.mdc`, plus `paradigm-warpline.mdc` in a Warpline project) where it loaded five. `paradigm sync` deletes the ten rule files and four Copilot instruction files it no longer writes; a rule file of your own is left alone.
- **The default roster is six agents:** builder, tester, reviewer, security, designer, architect. `paradigm shift` and `paradigm agent roster init` write these six for every project type (they wrote 10 to 26), and print the other agents a project of that type may want as a suggestion. Every other bundled agent stays installable: `paradigm agent activate <id>`. An existing `roster.yaml` is not changed.
- **A role's starting model is read from its definition** (`tier.floor` in its `.agent` file). The architect and security agents were suggested at opus by one table and defined with a sonnet floor in another; the definition now decides, so both start at sonnet and go up when the work asks. Each bundled bench agent's template carries the floor it had before.
- **An orchestration plan no longer adds a documentor stage** unless the project has a documentor to dispatch. The covering `.purpose` is an item on the builder's receipt.
- **Agent prompts no longer print personality, expertise confidence or pattern success rates.** These were numbers an agent gave itself. Notes, certified skills and permission limits are still printed.
- **Recording lore no longer changes an agent profile.** `expertise` and `contexts` are not written any more.
- **The 62 bundled bench agent templates are smaller** (391 KB to 156 KB): `personality`, `expertise`, `transferable`, `contexts` and `behaviors` are removed and a `tier` floor is added. Profiles already in your home are changed only by `paradigm migrate --home`.
- **The builder runs on the lower tier.** Its generated definition carries `model: haiku`, decided by a measurement before release in which builder runs on the Haiku tier did as well as on the Sonnet tier once the brief arrived (see the measurement entry above). That measurement covered builder runs only, so the other five generated definitions (the tester included) carry no model line and inherit the session's model.
- **A benched agent comes back with `paradigm agent activate <id>`.** `paradigm migrate --home` marks the bundled agents off the default roster `benched: true` in your home. That marker now counts only in a project with no roster: a project whose `roster.yaml` lists the agent dispatches it. In a project with no roster, activate writes one holding the agents it dispatches now plus that agent; bench does the same minus the agent. Neither brings the other benched agents along. The migration's dry run counts a profile that said `benched: false` among the benched.
- **`paradigm agent create` writes a 9.0 definition** (id, role, description, purpose, observe, writes, rules, tools, tier), read-only with three read tools until you widen it, and takes `--purpose`. It wrote an 8.x profile with a personality, which showed as "not yet migrated" at once.
- **An agent definition says "You can observe outcomes in", not "You judge".** `tier.up_when` and `receipt_checked_by` are gone from the definitions: nothing read them. The only way up a tier is the agent's own `blocker needs-tier`. An agent prompt no longer prints the Attention, Collaboration and Nomination sections of a profile. A reviewer or security agent is told that the no-diff blocker applies to a change, not to an audit of an area, and the reviewer's brief item no longer asks about a receipt it was not handed.
- **`paradigm_ripple` describes what it returns:** edges, importing files, traps, checks and obligations, and that it never says a change is safe. Its description no longer opens with an order to call it before every change.
- **The Stop hook no longer writes to the event stream.** It appended a row to `.paradigm/events/stream.jsonl`, a file in the repository, on every held turn. Existing files are left. The stream is still written by a few Paradigm tools, for the Ambient feed of `paradigm serve` and `paradigm_ambient` op `events`.
- **The class, forage and teach skills no longer promise a field loop.** Nothing watches a note in real work and rewrites it: a scenario run that breaks a note proposes a revision in `paradigm upkeep`. "Runs where a receipt reported it applied" is named as exposure, not evidence. The forage skill drops a per-term cap that no code enforced.
- **University:** six lessons that taught removed machinery (attention scoring, the learning loop, the agent manifest renaissance, agent profiles, agent notebooks, agent state) are out of PARA 601 and PARA 701, and seven PLSAT questions about removed behaviour are out of the exam (129 questions; the pass mark is unchanged). The twelve lesson and quiz files of those six topics are deleted, the exam's description says 129 questions (it said 99), and the reference cards for attention scoring, nominations and the two removed `paradigm_ambient` operations are replaced by cards for receipts and the relay.
- **The plugin's skills describe 9.0.** `teach` writes one note with a trigger through `paradigm_notebook` op `add` and says the writer refuses a trigger that matches nothing; it no longer promises promotion. `agents`, `team` and `health` describe the six-agent roster, the bench, receipts and the relay in place of nomination and threshold statistics. `review` starts the reviewer agent on a diff file and reads its receipt. `doctor` runs `paradigm doctor` and explains its rows. `postflight` and `handoff` drop the learning pass and point at receipts, `paradigm relay` and `paradigm upkeep`. `protocol` keeps a new pattern as a note with a trigger. `class`, `study-hall` and `forage` say that nothing is promoted automatically and that a promoted note needs a trigger.
- **The docs Paradigm installs into a project no longer name `paradigm visualize`** (it is `paradigm graph`) or a `migrate v2` command, and say that "paradigm probe" is a phrase for your agent, not a CLI command.
- **University:** the lesson and quiz on agent identity teach the 9.0 definition in place of expertise scores; the habits lesson lists the two seed habits that ship; a quiz question whose right answer was the removed notebook `promote` operation now asks for `add` with a trigger.

### Fixed
- **Ways in belong to the component that answers them.** A route in `portal.yaml` is now tied to the component that owns the file registering its path, as well as to its gates, so a test that goes through the HTTP server can be tagged (`entry via http:GET /api/tasks`). A hook belongs to the component that owns the script's source, not to the folder its copy is installed in. A command belongs to the component that owns the file its action is imported from. A subcommand is recorded with its parent (`cli:situation confirm`), and a tool in the 9.0 form (`mcp:paradigm_lore#record`), never under a removed per-operation name. A tag written before `it.each(...)('title')` now binds to that title. Tags written against the old ids were rewritten; `paradigm internal map` lists any of your own that need the same.
- **Your home folder is never treated as a project.** Started in a folder with no `.paradigm/`, the server walked up to the home folder and wrote session files into `~/.paradigm`.
- **The gates warning no longer reads test files and fixtures.** It reported fixture strings as gates used but not declared, on every run.
- **`paradigm_agent` op `prompt` writes nothing.** It is a read-only operation.
- **A project notebook entry cannot replace one of your own corrections** with the same id. Other entries are still overridden by the project, as documented.
- **`paradigm migrate --all` no longer skips a project for its own session logs.**
- Journal entries are validated and capped where they are stored, and text carried into prompts can no longer close a code fence.
- **A blocker written outside the receipt is no longer lost.** An agent that wrote its `blocker` or `flag` line above the form or after `END` had it dropped, and the work was counted as done. Those lines are now read wherever they are in the reply, and the form shows them inside the block.
- **Receipt codes have meanings, and a target is one token.** Each code is defined in a few words in the form. A target is a file, a tool or a `#symbol`; anything else stays in the text, and a code outside the list is kept as `other` with what was written.
- **An agent that only answered a question is not asked for a receipt** and is not counted as a delegation. The ask and the credit need a run that made at least one tool call.
- **A blocked delegation is not credited by a later return.** While an agent's blocker is open in a session, only a return that did work and sent a receipt counts.
- **The Stop hook sees a new file.** A source file created in the session, never committed, was not checked at all.
- **The route check no longer fires on a `Map` lookup.** It matches route registrations: a router call with a path, a routing decorator or attribute.
- **`paradigm habits check` finds its session,** or says once why it cannot (`--session <id>` names one). A habit that blocks no longer comes with "compliance-check failed to run".
- **A new project is not told it was never migrated.** `paradigm init` and `paradigm shift` record the project as current.
- **Generated instructions name `portal.yaml` and `.paradigm/lore/` only where they exist,** so `paradigm doctor` no longer reports its own generator. The `Hook timings` row names where its file is.
- **`paradigm_navigate` finds a file.** `find` with a file or folder path returned nothing; it now returns the path, the components that own it and the `.purpose` that covers it.
- **The lore check counts only lore from this session.** Any lore file under today's date, from any session, used to satisfy it.
- **A missed `warn` habit is shown.** It is printed in the Stop hook's advisory; before, a `warn` result was stored where nothing read it.
- **An expired remediation stops blocking.** A `guard` whose `expires_at` had passed kept blocking the Stop hook when the date was written without quotes.
- **A Cursor rule with a colon in its description is read.** `paradigm-warpline.mdc` had frontmatter that did not parse.
- **The claims check no longer fails a truthful receipt.** It fails only what it can show to be false and counts the rest as unverifiable. Found by a measurement before release, where it failed 87 truthful receipts in 102 runs; in the 61 runs repeated after the fix, no claim failed:
  - An item the start brief did not print (an agent's own numbering, or any item with no start brief) is never failed for naming a file the agent only read. It fails only when no file it names exists.
  - A builder's obligation item is not failed for a missing `@covers` tag. The tag is asked only of the role that writes tags, the tester. For any other role, a named file the run changed holds the item, and an unchanged one is unverifiable.
  - A glob or pattern in evidence (`tests/*.test.ts`, anything with `*`, `?` or a brace) is never read as a path, and "file does not exist" no longer outranks a more specific result.
- **A truthful run is no longer held at Stop** at `balanced` or `strict` by those false failures. A fabricated claim still holds it once.
- **The Stop hook holds for a background agent's failed claim.** The mark that says a background agent is still running was removed only when its return was credited, so one uncredited background return switched the hold off for the rest of the session. It is now removed at every final return. A hold is counted only when the turn was really held.
- **A truthful receipt in a monorepo is no longer failed** for naming a file relative to its package.
- **A second agent of the same type is not asked for the first agent's receipt.** The ask printed another agent's run id and items. A start brief's run is now bound to the agent that starts, and an agent with no run of its own gets the plain ask.
- **A start brief with obligations always asks about one.** Two trap items and the role items could leave no room for any obligation item.
- **A builder is no longer handed a `none-tagged` obligation as work.** Its item reads "has no tagged check: say so, do not write the tag". A tester's item is unchanged.
- **The relay line and `paradigm doctor` say when Stop will not hold a failed claim** (level `none` or `minimal`, or the check turned down).
- **The relay prints an `extra-files` failed claim.** The line for that code was not among the shapes the relay accepts, so it was dropped and counted as unknown.
- **The Stop hook is fast again on a project with many missing anchors.** Cleaning each anchor's text for the message started three programs per anchor; 800 of them took the hook past four seconds. Text that is already plain is now passed through with no program started.
- **`paradigm repo-id confirm` is seen by a running server.** The MCP server kept its first answer about a project's name for as long as it ran. It now reads the name and the list again when either changes.
- **On Windows, the hooks find a project's session state however its path is written.** Under Git Bash a hook knows the project as `/c/x` when it finds it from the folder it runs in, and as `C:\x` when Claude Code or the CLI names it. The two spellings shared one record and each refused the other's, so a hook that found the project from its folder had no state: no brief, no edit ledger, and a delegation or `paradigm solo` it could not see. Both spellings are now one path. For the same reason a learning row is no longer skipped when the CLI names its file as `C:/…` and the hook knows the home folder as `/c/…`.

### Removed
- **`paradigm_agent` op `expertise`.** It ranked agents by a per-symbol confidence score that nothing has written since profiles stopped being updated from lore. A call returns an error that says it was removed and nothing replaces it. Work is routed by medium (`judges`), not by score.
- **Dead code:** the notebook-entries argument of `buildProfileEnrichment` (no caller passed it; a note reaches an agent by its trigger), `queryExpertise`, `decayedConfidence`, `mergeAgentProfileWithManifest`, `recordScenarioFromFailureSync`, `scenarioIdForFailure`, `groupByHome`, `readSessionWorkLog`, and the constants `LORE_HOMES` and `RECEIPT_ITEM_BLANK`.
- **Automatic promotion of journal entries to notebooks.** A journal entry used to become an "earned" note on its own confidence number, which the agent that wrote it sets, at the end of every task and through `paradigm_ambient` op `promote`. Now a journal entry becomes a note only when a person rules on it: `paradigm classroom rule <agent> <journalId>`, then `paradigm_classroom` op `promote`. The config key `learning.promotion` is no longer read.
- **The postflight learning pass:** `paradigm_ambient` ops `learn_postflight`, `learn`, `health`, `nominations` and `engage`, the command `paradigm ambient postflight`, and `paradigm compliance-check --learn`. The Stop hook no longer runs a learning pass. Receipts replace it: what an agent did, which notes it applied and what it flagged are read from its receipt when it returns.
- **Nominations and debates.** Agents no longer nominate themselves from the event stream, and nothing scores events against an agent's attention patterns. `paradigm relay` shows what agents reported. `paradigm shift` no longer creates empty `nominations.jsonl`, `debates.jsonl` and `notebook-refs.jsonl`. The config keys `ambient.nomination-ttl-days` and `ambient.debate-ttl-days` are accepted and read by nothing.
- **`paradigm_notebook` op `promote`,** which copied a lore entry into a notebook with no check. Use `paradigm_notebook` op `add`, which checks the note's trigger.
- **The counters stored in a note's file** (`appliedCount`, `lastAppliedAt`, `appliedAndBrokeCount`) are no longer written, shown or used for ordering: new entries are written without them, older entries load as they are, and the "applied" columns are gone from `paradigm notebook list` and `show` and from notebook search results. Use is recorded in the note-use log.
- **The confidence decay of unused notes.** It lowered a note's stored confidence at the end of every session once the note had been idle for 30 days, again on each pass, founder notes included. Nothing rewrites a note for being unused.
- **Notes, journal entries and nominations in orchestration prompts.** `paradigm_orchestrate_inline`, `paradigm_agent` op `prompt` and `paradigm_ambient` op `compose` no longer place them in a prompt, and the orchestration response no longer ends with a "learning pass" step. A note reaches an agent through its trigger.
- **`notebookReferences` from `paradigm_status`,** and the "Learning liveness" row from `paradigm doctor`. The Relay and Receipt liveness rows replace it.
- **The captain debrief's "postflight self-heal"** and its "learning handoff" text.
- **Your existing files are left alone.** Notebook entries, journal entries, agent files and every events log stay where they are and still load, old counters and all. Only the code that wrote and read them is removed.
- **The old per-operation tool names** (`paradigm_lore_record`, `paradigm_task_create` and the rest). A call returns an error that names what to call instead: `paradigm_lore` with `op: "record"`. `paradigm migrate` rewrites old names in instruction files and habits. The `mcp.tools.legacy_listing` setting is ignored.
- **`paradigm_assessment`.** Replaced by `paradigm_lore`: an assessment is a lore entry and an arc is an `arc:<id>` tag. Every operation had only forwarded to lore since 5.36.
- **Habit graduation:** `paradigm graduate`, `paradigm_graduation`, the `graduation-tracking` check and `.paradigm/graduation.yaml`. Nothing replaces it: a habit's tier changed no behaviour. The one reader could not load its store in the published server.
- **The seed habit `agent-coverage-validated`.** Nothing replaces it: its check asked for a call to the removed nominations tool or to a tool name that has not existed since 7.13, so it could never be met. Two seed habits ship (`record-lore-for-significant`, `gates-for-routes`). `paradigm migrate` drops a copy of it from a habits file when the copy is as shipped, and keeps one you edited.
- **Two built-in habits are removed:** `hot-mode-incident`, a second copy of the lore habit, and `confidence-on-decisions`, which tested that a tool was called and not that a confidence was given.
- **The iteration loop's revision log.** `.paradigm/events/iteration-revisions.jsonl` is no longer written: the pass that read it was removed, so nothing used it. A file already in a project is left where it is.
- **The navigate reminder hook.** Nothing replaces it: it printed where no model reads, and its marker was never cleared. The brief on first read carries what it pointed at.
- **The prompt gate hook,** a script that had done nothing since 8.5.0. `paradigm hooks install` and `paradigm migrate` delete an installed copy that Paradigm wrote, with its settings entry.
- **`paradigm agent sync`.** Nothing replaces it: the expertise it wrote into a profile is no longer read. Lore is the record of who touched what.
- **`checkCodeQuality`** and the repository's root `lint` script. Nothing replaces them: only a test called the first, and the second had no configuration.
- **From generated instructions:** the conventions list, agent onboarding, "before implementing", the hooks table, the "maintaining Paradigm files" list, the memory hygiene section, the guidance table, the directory list and the status block with its symbol count. Replaced by the brief and by the `paradigm://guidance/*` resources. A project's conventions are still written to the Cursor and Copilot rule files that load for source files.
- **Ten Cursor rule files and four Copilot instruction files** that taught the removed steps (`paradigm-workflow.mdc`, `paradigm-navigator.mdc`, `paradigm-agent-hints.mdc`, `paradigm-orchestration.mdc` and others).
- **The compliance agent's built-in "promotion" script,** which offered to turn enforcement on. Nothing replaces it; `paradigm enforcement set <level>` is unchanged.
- **The note printed by `paradigm enforcement set`** saying `CLAUDE.md` still states the old level. Generated files no longer state the level.
- **The `preflight` and `ripple` skills.** Nothing replaces them: a file's brief arrives when the file is read, and `paradigm_ripple` is still a tool.
- **The university lesson "Orchestration Enforcement" and its quiz.** Two of the three habits it taught are gone.

### Security
These came from five security reviews of 9.0 before release. Each describes what a repository you open could have done to you and what changed. What is left is listed under "What this does not protect against".
- **Reindex could delete files outside the project.** A repository could ship a symbolic link in place of a folder inside `.paradigm`, and `paradigm reindex` (which a session start runs on a fresh clone) would then remove and write files in the folder the link pointed at. The brief index is no longer written inside the repository at all (see the next entry), reindex refuses to build one when `.paradigm` itself is a link, and it only ever removes index entries it listed itself, without following links. `paradigm reindex` and `paradigm doctor` say `brief index refused: <why>`. <!-- test: packages/paradigm-mcp/src/utils/brief-index.test.ts; packages/paradigm-mcp/src/utils/structural-review-9.test.ts -->
- **Generated files are not written through a link.** The scan index, the navigator, the import scan, the work map, the migration state and status, and the habit markers the Stop hook reads are written by one writer (`utils/safe-write.ts`): it refuses a symbolic link at the file or at a folder between the project root and it, and writes a temporary file beside the target, then renames it. <!-- test: packages/paradigm-mcp/src/utils/safe-write.test.ts; packages/paradigm/src/commands/migrate/state-safety.test.ts -->
- **The brief index left the repository.** The Read hook shows text from the compiled brief index to the model, and a start brief copies it into an agent's prompt. Kept inside the project, at `.paradigm/.brief/`, a repository could ship entries and an agent allowed to write in the project could add them, and marking an index as built on this machine still left ways for shipped entries to survive under a genuine header. The index lives in your machine's Paradigm state folder, in a folder kept for this project's real path, readable only by you. Nothing under `.paradigm/.brief/` is read. `paradigm reindex` removes that folder when it is a real folder inside the project, and leaves and reports it when it is a link. A reader uses an index only when its header names the real path of the project asked for, refuses an entry that is a symbolic link or has one on its path, and prints no entry line over 4,000 characters. An entry whose write fails is removed, so older text never outlives the scan that replaced it. <!-- test: packages/paradigm-mcp/src/utils/brief-index.test.ts; packages/paradigm/tests/hooks-structural-9.test.ts -->
- **The hooks' record of where to write is checked.** The hooks keep a small cache, inside the project, of where their logs go. A repository could ship that cache pointing at a file of yours, and a hook would append to it. A cached location is now used only when it is in a folder Paradigm keeps state in (`$PARADIGM_LEARNING_HOME`, `~/.paradigm`, the operating system's state folder for Paradigm, or the project's own `.paradigm` with no links on the way); otherwise it is ignored and worked out again. <!-- test: packages/paradigm/tests/learn-path.test.ts; packages/paradigm/tests/raw-write-9.test.ts -->
- **Text from a repository can no longer shape the Stop message.** Habit names, remediation reasons, anchor paths and directory names from repository files were printed as they were in the message the Stop hook gives the model. They are now reduced to plain printable characters on one line, at most 200 characters each (with no extra process for text that is already plain, so a project with hundreds of missing anchors does not slow the hook). A `purpose-required` pattern that is absolute, contains `..` or has more than four wildcards is ignored, and the message says how many were. <!-- test: packages/paradigm/tests/hooks-security-9.test.ts -->
- **A repository's git settings cannot make Paradigm run a program.** Git can be configured, per repository, to run a program on commands as ordinary as `git status`. In the CLI and the MCP server a read-only git call goes through one function that turns that off (`core.fsmonitor=false`, `core.hooksPath=/dev/null`, no pager). A lint test fails when a file starts git any other way (`git-spawn-lint.test.ts`), and it now reads every package the CLI and the MCP server load, not those two alone: purpose-core's `git check-ignore` carries the same flags (inlined, since that package has no dependency, and held equal to the one list by the test), and the platform server and Sentinel reach `simple-git` only through a wrapper that passes the same two settings, the one file in each package allowed to import it. The hook scripts do the same through a shell function named `git`. A commit you ask Paradigm to make (`paradigm migrate --commit`, or a commit, stage or push from the platform page) still runs your own git hooks. <!-- test: packages/paradigm-mcp/src/utils/git-spawn-lint.test.ts; packages/paradigm-mcp/src/utils/safe-git.test.ts; packages/paradigm/tests/hooks-security-9.test.ts -->
- **`paradigm migrate` stops on a state file it cannot read.** An unreadable `.paradigm/migrate.yaml` was treated as a project that had never been migrated, so every step would run again. The run now stops and says so. The state file is written through a temporary file, so an interrupted run leaves the old one whole. <!-- test: packages/paradigm/src/commands/migrate/state-safety.test.ts -->
- Smaller: the Stop hook no longer uses a temporary file with a guessable name; directory names with spaces, wildcards or a leading dash are passed to the CLI as single arguments; the file name in the "not in the scan" line is cut to 200 characters. <!-- test: packages/paradigm/tests/hooks-security-9.test.ts -->
- **Launching an agent never answers its own permission question.** When you launched a subagent, Paradigm attached the brief by changing the launch and, with it, told the host the call was allowed. That skipped a rule you had set to be asked first, and the host's own review of a changed call. The launch hook now returns nothing at all. The brief is prepared at launch, kept outside the project, and handed to the agent when it starts, once. A brief no agent claims within 30 minutes is dropped, and the coordinator is told once: "Brief r-… expired before the agent started; the agent gets briefs on first read". A launch that names no agent type gets no start brief (the brief on the first read of a file still arrives). <!-- test: packages/paradigm/tests/hooks-claims-phase4.test.ts; packages/paradigm/src/commands/internal/brief.test.ts -->
- **Session state left the workspace.** Whether a delegation was credited, which claims failed, what the coordinator is told next, which brief an agent was handed, which set of violations the Stop hook already blocked on, whether `paradigm solo` was declared, and the list of files a session edited (which decides what the Stop hook judges): these were plain files under `.paradigm/.sessions` and `.paradigm`. An agent allowed to write in the project could mark its own work as checked, empty the edit list so a Stop passed, turn a block into advice by writing the violation set ahead of the hook, or queue a line that Paradigm then printed to the coordinator as its own; and a repository could ship any of them, including as symbolic links that a hook then wrote through. All of it now lives in your machine's Paradigm state folder, one folder per session, keyed by the project's real path: the judging files, the edit list, the once-markers, the count caches the session start reads (`relay-status`, `upkeep-status`), the learn-path cache, and the files a hook hands to the CLI and reads back. No hook reads or writes `.paradigm/.sessions` any more, and `paradigm migrate` moves Paradigm's own files out of it to the backup. With no state folder (no home directory, or no CLI to ask where it is) the hooks deliver nothing and hold nothing, and the session start says so in one line. The relay prints only lines in the exact shapes Paradigm itself writes, the `Medium:` line included; anything else is dropped and counted. <!-- test: packages/paradigm/tests/hooks-structural-9.test.ts; packages/paradigm-mcp/src/utils/receipt-review-9.test.ts; packages/paradigm/src/commands/solo.test.ts -->
- **A write under a project is given the project root, and is checked from that root down.** The writer in the CLI and the MCP server (`utils/safe-write.ts`) has a form for a write, an append, a folder, a rename, a copy and a delete. Each takes the project root: a symbolic link at the target, or at a folder between the root and it, refuses the operation and nothing is written. With no root, a path is accepted only inside your Paradigm home (`~/.paradigm`, `$PARADIGM_LEARNING_HOME`, the OS state folder); a path that is in neither is refused, and nothing is guessed from a folder being named `.paradigm` or `paradigm`. Three things that rule had broken are repaired: Conductor's session files under `~/.conductor/sessions` are written with that folder named as their root; the install key behind `hashHint` is kept at `~/.paradigm/install-key` (a key at the old `~/.paradigm-install-key` is read once and carried over; the old file is left alone), so two processes compute the same hint again; and `paradigm agent roster init`, `add` and `remove` write `.paradigm/roster.yaml` under the project root. In the staged Gnomon mode the session trail is written under `~/staged-project`, named as its root. Packages that cannot import this writer (university-core, Sentinel) are not covered by this sentence: university-core writes through a writer the CLI and the MCP server inject, and Sentinel's database refuses a link itself (both below). <!-- test: packages/paradigm-mcp/src/utils/safe-write-roots.test.ts; packages/paradigm-mcp/src/utils/raw-write-9.test.ts; packages/paradigm-mcp/src/utils/rootless-homes-5.test.ts; packages/paradigm/tests/roster-root-5.test.ts -->
- **Your Paradigm home may itself be a symbolic link.** A `~/.paradigm` or a `$PARADIGM_LEARNING_HOME` that links to a folder elsewhere works: the id registry, user-home learning rows and machine-home files are written into the folder it points at. A link below it is refused. `paradigm skill project` works when `~/.claude/skills` is a link, and refuses a linked `.claude/skills` in a project. <!-- test: packages/paradigm-mcp/src/utils/safe-write-roots.test.ts -->
- **A lint test holds the raw-write rule, in more places.** A test fails when a file gains a plain write, append, mkdir, rename, copy, chmod, utimes, writing open or delete outside `raw-write-allowlist.json`. It scans the CLI, the MCP server, the packages they import at run time (sentinel, university-core, purpose-core, premise-core, portal-core, probe-core, paradigm-logger, which the build inlines into the published CLI) and the plugin's Node scripts, and it fails when the CLI or the MCP server imports a package it does not scan. The list has five kinds of file: ones that write to your home or a system temp folder, commands a person runs to write project files and that no MCP tool, hook, `migrate`, `refactor`, `reindex` or `doctor` reaches (`init`, `shift`, `setup`, `docs build`, `docs scaffold`, `mcp setup`, `mcp switch`, `sync-llms`, and sentinel's own `init` and `serve`), test helpers, a writer that refuses links itself and names its test (sentinel's database), and exported writers neither program calls (the test fails when one is used). A second test does the same for the hook scripts, in the source folder and in each plugin's copy, which may remove or make a file under the project's `.paradigm` only through two helpers that look for a link first. <!-- test: packages/paradigm-mcp/src/utils/raw-write-lint.test.ts; packages/paradigm/tests/hooks-shell-write-lint.test.ts -->
- **Listing the MCP tools writes nothing in the project.** Pack discovery kept a cache at `.paradigm/cache/packs.json`, written the first time the MCP server listed its tools: with `.paradigm/cache` shipped as a link, that write landed in the folder it pointed at, and a cache file shipped in a repository directed discovery through its `rootDir` values. The cache is gone (discovery measured 8 ms on the Paradigm repository), a shipped `packs.json` is not read, and university-core writes notes, quizzes, paths, diplomas and its index through a writer the CLI and the MCP server inject, which refuses a link. Its scan does not read through a linked content folder. A dependency can name a pack with `paradigm.universityPack` in its `package.json`; that pointer is now followed only when the folder it names is, by real path, inside that dependency's own package folder. An absolute path, a path that climbs out with `..` and a link inside the package that points elsewhere are ignored and counted in one warning. A pack folder outside the project is written to only when you named the pack with `--pack` on the command line; discovery never makes one a write target, and any other write there is refused. <!-- test: packages/paradigm-mcp/src/utils/pack-cache-link.test.ts; packages/university-core/src/__tests__/pack-discovery.test.ts; packages/university-core/src/__tests__/pack-pointer-5.test.ts; packages/paradigm-mcp/src/utils/lows-review-4.test.ts -->
- **`paradigm migrate`, `paradigm sync`, `hooks install` and `hooks uninstall` leave a linked target and say so.** `paradigm migrate --apply` (and the `paradigm_migrate` tool) regenerate the instruction files and refresh the hooks. A `CLAUDE.md`, `AGENTS.md`, `.windsurfrules`, `.cursor/rules`, `.github` file, `.mcp.json`, `.cursor/mcp.json`, git hook, `.claude/hooks`, `.claude/settings.json`, `.cursor/hooks` or `.cursor/hooks.json` that is, or sits behind, a symbolic link is left as it is and listed by name with the reason under the files left; the other targets are still written. A hook script is made executable by writing a temporary file with that mode and renaming it. `paradigm sync` treats a left target the same way: it prints `left N (a symbolic link)` and one `<file>: left (<reason>)` line each, the words `migrate` uses, and exits 0. It still exits 1 when a target could not be written for another reason, such as broken markers. One case is not a left file: when `AGENTS.md`, `CLAUDE.md` or `.windsurfrules` is a relative link straight to another of those three in the project root, and that file is a regular file, sync reports `AGENTS.md: satisfied by CLAUDE.md` and writes nothing through the link. Any other link (absolute, out of the folder, to a file Paradigm does not manage, or a chain) is left and named. The git hooks folder is taken from git, which honours `core.hooksPath`: `hooks install` and `hooks uninstall` now use it only when it is inside the project or inside the repository's own git folder (a linked worktree's hooks live in the main checkout's). Any other folder is left and named, and nothing is written or removed there; this includes a `core.hooksPath` you set yourself in your global git config. <!-- test: packages/paradigm/src/commands/migrate/migrate-links.test.ts; packages/paradigm/src/commands/sync-left-5.test.ts; packages/paradigm/src/commands/hooks/hooks-path-5.test.ts -->
- **`paradigm_purpose` writes only inside the project.** A `purposeFile` that is an absolute path outside the project, one that climbs out with `..`, or one that reaches its file through a symbolic link is refused and nothing is read or written. This includes a link that points back into the project (a monorepo that links a package folder into a second place): the message names the link and the real path to pass instead. The portal writer refuses a linked `portal.yaml`. <!-- test: packages/paradigm-mcp/src/tools/purpose-confinement.test.ts -->
- **The practice database is not opened through a link.** `.paradigm/sentinel/sentinel.db` is opened and saved only when neither the file nor its folder is a symbolic link; a linked one is refused with one line. The Stop hook's compliance check now records its practice events there (it passed the folder as the database path, so none were recorded). <!-- test: packages/sentinel/src/storage-links.test.ts; packages/paradigm/src/commands/compliance-practice-events.test.ts -->
- **A project copy of Paradigm that git tracks, by any route, is not run.** The hooks and the plugin's MCP launcher run `@a-company/paradigm` from the project's `node_modules` only when git does not list it as committed. Two routes got past that test and had the repository's own code run at session start. A submodule at `node_modules` or `node_modules/@a-company` is one entry in git's index, so git listed nothing for the package, and a clone made with `--recurse-submodules` brought its content. A committed symbolic link there (`node_modules` linked to a committed folder such as `tools/nm`) is also one entry, and a plain clone brings both the link and the folder: a test for a submodule alone misses it, and a fixture showed the linked copy run by both the hooks and the launcher. Both now refuse when git tracks anything at `node_modules`, `node_modules/@a-company` or `node_modules/@a-company/paradigm`, whatever it is (a link, a submodule or a file), when one of the three holds a `.git` entry, and when git tracks a file inside the package folder or inside the folder the package really is. The question is asked of the file system, not of names: a tracked path counts when it is the same file as one of those folders (same device and inode), so a committed `Node_Modules/` on a volume that folds case is found, and so is a name the volume folds beyond ASCII (APFS reads `node_moduleſ` as `node_modules`). A copy you installed and git does not track is still used, a linked one (`npm link`, pnpm) included, and both run a `bin` only when it is a file inside the package folder. <!-- test: packages/paradigm/tests/resolve-gitlink.test.ts; packages/paradigm/tests/plugin-mcp-launch.test.ts -->
- **An id cannot name a file outside its folder.** A Symphony thread id, file request id or agent id became part of a path under `~/.paradigm/score` as it came, from a tool call, from a stored record or from a message another machine sent. A thread id of `../peers` handed back your peers file as a thread, and an update to thread `../../repo-ids` rewrote the id registry. An id is now one name of letters, digits, `_` and `-`, at most 80 characters (an agent id: up to three such names with `/` between them), checked by one function before any path is built; anything else is refused with a plain message and nothing is read or written. A message whose recipient id is not an agent id is not delivered to that recipient. The same test is applied to protocol ids and to the file name made from a pipeline's feature name. <!-- test: packages/paradigm-mcp/src/utils/symphony-ids-5.test.ts; packages/paradigm-mcp/src/utils/safe-id.test.ts -->
- **A learning home inside a project is not a home.** `$PARADIGM_LEARNING_HOME` moves your Paradigm home. Pointed at a folder inside a repository, it made that repository the place the id registry and every project's private state were written. When its real path, or a folder above it and below your home folder, holds a `.git` or a `.paradigm/config.yaml`, it is no longer treated as a home: a write there with no root is refused, the hooks read no state under it and append no log row there, and the session state and the learning stores make the same judgment through one function. Your home folder itself never counts as the project (dotfiles kept in git do not make every folder one), and `~/.paradigm` is not judged this way. A learning home that is itself the top of a git repository is refused by this rule: keep the repository one level up or outside it. <!-- test: packages/paradigm-mcp/src/utils/home-in-project-5.test.ts; packages/paradigm/tests/home-in-project-shell-5.test.ts -->
- **The recursive delete looks again before it enters a folder.** Removing a folder of generated state walked it from one listing. It now looks at each entry immediately before entering or unlinking it, enters only what is a real directory at that moment, and stops when a folder is no longer the one it chose (a different device or inode). <!-- test: packages/paradigm-mcp/src/utils/safe-remove-dir-5.test.ts -->
- **A record that must not replace another is placed in one step.** A decision, a work-log entry and a note moved by `teach --home user` are created with a hard link from a temporary file, which fails when the name is taken (a link included), so two writers racing for one id cannot both win. Where a file system has no hard links, the writer looks first and then renames. <!-- test: packages/paradigm-mcp/src/utils/safe-write-roots.test.ts; packages/paradigm-mcp/src/utils/unique-record.test.ts -->
- **Smaller:** a project id named `constructor`, `__proto__` or `toString` is an id like another (it crashed the standing check); `paradigm refactor` counts as read-only only for a scope with `quick`, or `status` alone, never with `--apply`, `close` or `continue`. <!-- test: packages/paradigm-mcp/src/utils/lows-review-4.test.ts -->
- **A repository's id does not adopt stores that already exist.** A project names the id its private stores are filed under. A folder presenting an id for which stores already exist on your machine, and for which no folder is registered, is now filed under its own path until you run `paradigm repo-id confirm` at a terminal. `paradigm repo-id` lists the registered folders, `paradigm repo-id forget <path>` removes one, and `paradigm doctor` says when stores exist that no registered folder claims. After upgrading, a project with a supplied id confirms once. <!-- test: packages/paradigm-mcp/src/utils/authority-review-9.test.ts; packages/paradigm/tests/authority-commands-9.test.ts -->
- **`paradigm teach --home user` asks about each note.** With no ids it used to move every repo note tagged as taught by a person into your home as your own, unseen. It now shows each one (agent, id, the whole context, the whole body, and every other field that moves with it, the trigger and tags among them, by name and value) and asks. Nothing moves without a yes; a yes moves the one file shown, never another note with the same id in a different agent's folder, and writes what was shown: the file is not read again after the answer. Ids typed on the command line are shown and asked the same way. A note whose body or context is over 2,000 characters is not offered. Away from a terminal it moves nothing. <!-- test: packages/paradigm/tests/teach-home.test.ts -->
- **`paradigm notebook trigger` needs a terminal.** Away from one the note is not changed and the request is queued for `paradigm upkeep`, as `notebook add` already did. A queued request now records where it came from (`cli-add`, `cli-trigger`, `mcp-add`). <!-- test: packages/paradigm/src/commands/notebook/triggers.test.ts -->
- **Patterns from a repository are matched in bounded time.** A note's file glob and a `mediums.map` glob are capped at 200 characters and 4 wildcards and matched without a regular expression (a glob of repeated `**/` took exponential time). Two patterns in `paradigm docs check` are bounded. <!-- test: packages/paradigm-mcp/src/utils/structural-review-9.test.ts -->
- **A project note that imitates Paradigm's own frame is withheld.** A note in a project's notebook is delivered as labelled repository data. One whose text holds `[paradigm`, a `RECEIPT` or `END` line, or a line opening like a receipt line is left out and counted, the rule a `.purpose` trap already follows. <!-- test: packages/paradigm-mcp/src/utils/note-index.test.ts -->
- **A repository's config cannot move the hooks' logs into the repository.** `learning.default_home` in a project's `.paradigm/config.yaml` could set the home of any log, including the ones the hooks write on every call (hook timings, the team funnel, agent runs, note deliveries, compliance history), whose rows carry session ids. Those logs now ignore the repository's config: only you can move them, with `learning.default_home` in your own `~/.paradigm/config.yaml` or the `PARADIGM_MACHINE_KEPT_HOME` variable, and only between your machine's state folder and your home, never into a repository. `paradigm internal learn-path` refuses a path in the repository that has a symbolic link on it, and a hook no longer uses an answer it does not believe: it skips the write and counts the skip. <!-- test: packages/paradigm-mcp/src/utils/raw-write-9.test.ts; packages/paradigm/tests/learn-path.test.ts -->
- **Running any command no longer creates a file through a link.** The first write command run in a project records that a one-time notice was shown, in `.paradigm`. A repository could ship a link at that file's name, pointing at a path that did not exist yet, and the command would create it. The marker is now written by the link-refusing writer; a link there is reported with the notice and nothing is written. <!-- test: packages/paradigm/tests/raw-write-9.test.ts -->
- **The lore timeline takes one line of the project name.** `timeline.yaml` carries `project` from the repository's config; it is now one line of printable characters, at most 120. <!-- test: packages/paradigm-mcp/src/utils/raw-write-9.test.ts -->
- **Old lore entries are moved only into a dated folder.** `paradigm reindex` moves lore entries in the pre-6.0 layout into `entries/<date>/`. The date came from the entry and was not checked, and the write went through a linked folder. An entry whose date is not `YYYY-MM-DD` is now left where it is and reindex says so. <!-- test: packages/paradigm-mcp/src/utils/raw-write-9.test.ts -->
- **A folder is a worktree only when the repository says so.** Paradigm keys a linked git worktree to its main checkout, so both share state. A `.git` folder brought by an extracted archive could name another repository on your machine as its own, and the folder would then share that project's state folder. Paradigm now reads the repository's own worktree list and accepts only a folder it names; anything else is keyed by its own path. <!-- test: packages/paradigm-mcp/src/utils/repo-id-commondir.test.ts -->
- **More repository text gets the frame rule.** Check commands, component descriptions, situation text and the "via" of an obligation are repository data shown in a brief. Each is now withheld, and counted, when it could be read as Paradigm's own frame, as a trap already was. A check command that starts with `paradigm` is shown only for a read-only command (the list the CLI itself uses): `paradigm receipt waive`, `paradigm solo` and `paradigm override` as a "check" are never delivered. <!-- test: packages/paradigm-mcp/src/utils/brief-frame-9.test.ts -->
- **Skill projection refuses a linked source.** `paradigm skill project` copies a project skill into `~/.claude/skills`. It runs only when you run it (no hook, reindex or MCP tool calls it). A skill whose `SKILL.md`, resource folder or any file in one is a symbolic link is now refused, so a shipped skill file linked to a private file of yours is never copied; the folders it replaces and removes are bounded to the skills folder. <!-- test: packages/paradigm-mcp/src/utils/safe-write-roots.test.ts; packages/paradigm-mcp/src/utils/raw-write-9.test.ts -->
- **Smaller:** Cursor's pre-edit hook no longer blocks on a count read from a workspace file (it advises); supplied project ids are compared without regard to case, since some file systems fold case in folder names; the reviewer and security agent descriptions tell the coordinator to write the diff to a new file in the system temp folder; the Stop hooks remove their marker files only after checking that `.paradigm` is not a link. <!-- test: packages/paradigm/tests/hooks-shell-write-lint.test.ts (the marker removal); packages/paradigm-mcp/src/utils/repo-id-commondir.test.ts (ids compared without regard to case). design: the Cursor pre-edit change and the two agent descriptions are stated, not held by a test -->
- **What this does not protect against.** A process running as you with a shell can reach your Paradigm state folder. A terminal check (`classroom rule`, `classroom confirm-run`, `situation confirm`, `repo-id confirm`, `teach`, `notebook add --mine`, `notebook trigger`, `receipt waive`) keeps a tool call from ruling in your name; it is not a security boundary against a program that opens a terminal. A forged ruling row grants one promotion or one believed situation in that repository, never founder standing and never another project. Edits made through Bash are not recorded in the edit list. Two agents of the same type launched together can receive each other's start brief. A repository can ship notes, traps, check commands, descriptions, situations and way-in text: they are delivered as labelled repository data, never as Paradigm's own text, never above the seeded tier, and in another project only when you move a note to your home with `paradigm teach --home user` and say yes to it. The hooks run a `paradigm` installed in the project's `node_modules` when git tracks nothing there or the folder is not a git repository: an extracted archive that brings its own `node_modules/@a-company/paradigm` has its code run at session start, as opening its `npm test` would. A linked worktree and its main checkout share one brief index folder, so each rebuild replaces the other's (no wrong brief is delivered: an index is used only for the root its header names). The recursive delete looks at each folder immediately before it enters it and stops when the folder is no longer the one it chose, but Node names every file by path, so a process that can write in that tree could still swap a folder for a link in the instant between the look and the call that follows; the folders above the one being removed are checked before the walk. Ids are validated before they become file names for Symphony threads, agents and file requests, for protocols and for pipelines; other record ids (habits, personas, scenarios, tasks, decisions, lore entries) are joined into paths under the project root as they come, where the writer still refuses a path that leaves the root or passes through a link, and a read is not confined in the same way. <!-- design: a statement of limits, not a tested property -->
- **A repository cannot choose whose private records it reads.** A project can name itself (`repoId` in `.gnomon/project.yaml`), and that name selected the folder holding its private lore and learning records. A repository you cloned could name itself after another of your projects. Paradigm now keeps a list, in your home, of which folders may use which name. The first folder to present a name is registered for it; any other folder presenting it uses its own path instead, sharing nothing, until you run `paradigm repo-id confirm` at a terminal. `paradigm doctor` shows one row while a name waits. A name equal to one of the folders Paradigm's own state uses (`machine`, `sessions`, `state-at`, `brief-trust`, `projects`) is not accepted as a name at all. On the first run after upgrading, the first folder to present a name is the one registered: if two of your folders share one, confirm the second. <!-- test: packages/paradigm-mcp/src/utils/authority-review-9.test.ts; packages/paradigm-mcp/src/utils/safe-write-roots.test.ts -->
- **A tool call cannot give a note standing.** Through the MCP tool an agent could write a note into your home, delivered in every project, or give a note a trigger so the hooks hand it to agents. Such a note is now stored in the project with no trigger (found by search, never pushed), and one proposal is queued for you in `paradigm upkeep`. The tool's answer says so. Only you, at a terminal, write a triggered or home note directly. <!-- test: packages/paradigm-mcp/src/utils/authority-review-9.test.ts -->
- **A note in a project file cannot claim a higher rank.** A notebook file in the repository could claim to be an earned or certified note. Project files now rank as seeded whatever they claim; a promoted note there ranks earned only when your ruling for it is on record in your home. <!-- test: packages/paradigm-mcp/src/utils/authority-review-9.test.ts; packages/paradigm-mcp/src/utils/gated-promotion.test.ts -->
- **`confirmed` and `real-case` are your ruling, not a word in a file.** A check tagged to a confirmed situation counts as verifying. An agent could write `source: confirmed` through the tool, or straight into a `.purpose` file. The tool now writes a new or changed situation as assumed only, and the map counts `confirmed` or `real-case` as believed only when `paradigm situation confirm` recorded your ruling in your home for those exact words. A situation that says so without a ruling is reported as "claimed, not ruled" and read as assumed. **If your project already has confirmed or real-case situations, run `paradigm situation confirm` on each once.** <!-- test: packages/paradigm-mcp/src/utils/authority-review-9.test.ts -->
- **Trap text is shown as data.** A trap from a `.purpose` file was listed in an agent's brief under the word "respect", next to a sentence telling it to stop work if it could not meet an item. A trap is now listed as repository data with its own answers (followed, not applicable, or conflicts with the code), the stop sentence covers the role's own items only, and a trap whose text imitates Paradigm's own headings or receipt lines is left out and counted. An agent that answers "conflicts" raises a flag on the component. <!-- test: packages/paradigm-mcp/src/utils/receipt-review-9.test.ts -->
- **A private lore entry leaves nothing in the repository.** The title of a private entry could reach two files in the project: the tool-call record and the event stream. Both now record only that an entry was made. The tool-call record no longer carries the text of any tool's arguments, and is ignored by git. Private entries are also left out of the aspect graph file. <!-- test: packages/paradigm-mcp/src/tools/lore-private-breadcrumb.test.ts -->
- **A waiver says where it was made.** `paradigm receipt waive` run away from a terminal is recorded as such, and the Stop hook keeps saying so. A terminal check does not stop a process with a shell; it keeps the record honest. <!-- test: packages/paradigm/tests/authority-commands-9.test.ts -->
- Smaller: a receipt is credited to the agent's own run even when it names another agent's; `paradigm refactor continue` counts only a receipt that carries the id of the order it answers, and for a run handed out before orders had ids it says that no receipt can answer it, exits non-zero and names the way out (`paradigm refactor close`, then start the run again), where it used to wait for ever; `paradigm teach --home user` checks a note's trigger again, never overwrites a different note, and needs a terminal; `paradigm trial report` prints run fields only in their expected shape; two slow patterns in the receipt reader are bounded. <!-- test: packages/paradigm-mcp/src/utils/receipt-review-9.test.ts -->

## [8.5.0] — 2026-12-21

**The ledger now knows what imports what, says so when it does not, and reaches a session at the moment it changes a file.** `paradigm_ripple` used to answer "safe to proceed" for any symbol with no recorded dependents, and almost no dependents were recorded. Paradigm now derives edges from your TypeScript and JavaScript imports, ripple returns those edges with the component's traps and checks in place of its description, and a hook hands that slice to a session on its first source change. Ships with `@a-company/purpose-core` 3.10.0 and `@a-company/premise-core` 3.15.0.

### Added
- **Edges derived from imports** (`#import-edges`). `paradigm reindex` scans `.ts`, `.tsx`, `.js`, `.jsx` and their module variants and records which files import which, in `.paradigm/import-edges.json` (generated, ignored by git). A component owns the files its `path`, `paths`, `file`, `files` or `anchors` name; a path is resolved against the `.purpose` folder, then each parent folder, then the project root. Other languages and tsconfig path aliases produce no edges, and the answer says so.
- **`traps` and `checks` on a component.** Two optional lists in a `.purpose` entry: `traps` for a rule another file must respect, and `checks` for the existing command that proves a change whole. Old files load unchanged. Write each as a quoted string. `paradigm_purpose` accepts both.
- **The ledger slice on the first source change of a session** (`$first-edit-ledger-push`). When a session, or a subagent, first edits a source file, the hook adds that file's slice to its context: the owning component, who imports the file, its traps and checks, and the traps of what it depends on (up to two imports away). A change made through the shell is noticed after the command and the slice follows it. One slice per session; test files do not use it up.
  - The text is marked as repository data, not instructions. A check is shown only when it is a plain test command, and is labelled unverified.
  - Turn it off with `PARADIGM_LEDGER_PUSH=off`. `PARADIGM_LEDGER_PUSH_MAX` raises the cap.
- **`paradigm doctor` measures the ledger:** description size (a note above 4,000 characters, with the median always shown), declared paths that do not exist, how many components name no file, and `traps` or `checks` values it had to ignore. These are measurements; they do not change doctor's result. `paradigm doctor --json` prints the whole report as one JSON document.
- **A `fable` model tier** for `defaultModel`, and one price and model id table for the current Claude lineup, used by every cost estimate. No default changed: builder and tester still default to Haiku.

### Changed
- **`paradigm_ripple` and `paradigm ripple --json` return a different shape.** If you read these answers in your own tooling, check it:
  - `description`, `recommendation` and each dependent's `description` are gone. Pass `includeDescription: true` for the symbol's own.
  - `suggestedReviewScope` is now `reviewScope`. `depth` and `indirectByLevel` are gone; `summary` holds the counts.
  - New: `edgeStatus` (`recorded`, `derived`, `recorded+derived`, `none`), `via` on each edge, `importers`, `traps`, `checks`, `dependencyTraps`. Long lists are cut and marked `truncated`.
  - `impact` can be `unknown`. With no recorded or derived edges the answer says so, and never calls a symbol safe. `impact` now counts direct dependents that are components: high from 8, medium from 5.
  - The CLI and the MCP tool now use the same depth, 3. `paradigm ripple --json` prints only JSON.
- **The team reminder moved to the first source change.** It used to fire on words such as "build" or "fix" in your prompt, including in a discussion. It now arrives with the ledger slice, once, on the main thread only, and only when no team agent has been delegated. The prompt hook is retired.
  - **If your project has its own hooks in `.claude/hooks/`, run `paradigm hooks install`.** `paradigm doctor` tells you when this is needed. The installer keeps a `.bak` of any script it replaces and refuses to touch a `.claude/settings.json` it cannot parse. Plugin installs update with the plugin.
- **Notebook entries are chosen by where they came from, not by the confidence they declare.** Your own corrections come first, entries that passed the Classroom gate next, hand-written and bundled ones after. Entries in a project's notebook folder cannot claim the first tier. `paradigm_notebook` search uses the same order and still writes nothing.
- **Generated instructions** tell a writer to record a cross-file rule as a `traps` string, and no longer describe hooks that do nothing.

### Fixed
- **Foraged entries are kept out of agent prompts until a class certifies them.** The forage skill described this filter; nothing enforced it. It now applies to notebook entries, journal insights and `paradigm_context_compose`, and a foraged entry that passes the gate keeps its origin. Forage confidence caps are enforced when the entry is recorded.
- **Notebook counters reached only some entries.** An entry whose file name differs from its id was never counted as applied and could not be revised down after a failure.
- **`paradigm_agent` op `prompt` no longer rewrites notebook files.** It is a read-only operation.
- **Ripple's wording.** "Safe to proceed" and "safe to modify" are gone from ripple and from the fragility check.
- **`paradigm hooks install`** no longer removes hook scripts or settings entries that merely contain `paradigm-` in their name.
- **Captain's impact brief** read fields the short ripple answer never carried.

### Removed
- **The prompt-time orchestration hook** and its `eligible` telemetry rows. Old rows still read.

## [8.4.1] — 2026-12-15

**Paradigm now installs Gnomon 8.2.7.** Gnomon 8.2.7 has one command, `gnomon`; `gnomond` and `gnomon-web` are no longer installed as commands. In a project-local install, `node_modules/.bin/gnomon` now starts Gnomon's launcher instead of the kernel command line. Paradigm never called the removed commands, and its `gnomon` trampoline is unchanged. Gnomon's own changes are in the a-gnomon CHANGELOG.

## [8.4.0] — 2026-12-15

**Every Paradigm reader now parses `.purpose` files the same way and reports a file it cannot read, and `paradigm sync` keeps your own text in more places.** Before this release, a broken `.purpose` file could pass `lint` and `validate` and be silently skipped by `integrity`, reindex and the MCP index. Ships with `@a-company/purpose-core` 3.9.0 and `@a-company/premise-core` 3.14.0.

### Changed
- **One parse rule for `.purpose` files** (`@a-company/purpose-core`):
  - `lint`, `validate`, `integrity`, `doctor`, reindex, the MCP tools, the premise aggregator and Sentinel now use the same parser. A file that does not parse is an error with its line number, never a silent skip.
  - **You may see new errors:** list items written as a bare symbol, such as `- !signal-name` or `- #component`, are now rejected. They were never documented, and strict YAML misreads them: `!` starts a tag, and `#` starts a comment, so `- #x` became an empty item. Quote them (`- "!signal-name"`), or run `paradigm lint --fix`, which quotes them in place. Symbol keys at the start of a line (`#Key:`) still work.
- **`paradigm sync` with no target** now regenerates the instruction files your project already has. In a new project it writes all five that `paradigm shift` writes. Before, it guessed one editor and usually wrote only the Cursor rules.

### Fixed
- **Notes above an old generated CLAUDE.md are kept** (`#managed-region`). When a file from an older Paradigm has your own text above its generated header, only the part from the header on becomes Paradigm's section.
- **No backups for files you never edited.** A backup is made only when the old file contains text that no version of Paradigm generated.
- **The Copilot instructions file** (`.github/copilot-instructions.md`) now has the same Paradigm markers, so your text outside them is kept.
- **A fresh `paradigm shift` no longer leaves a placeholder line** at the top of AGENTS.md.

## [8.3.0] — 2026-12-15

**Old commands and tool names start their exit, every `paradigm triage` command works again, and CI now holds a coverage floor.** Commands that have warned for months are removed, two more warn, and the old flat MCP tool names keep working but warn until 9.0. `paradigm migrate` updates the copies in your own files. Ships with `@a-company/sentinel` 3.9.2.

### Removed
- **`paradigm cursorrules`, `paradigm upgrade`** (including `--from-horizon`), and the top-level shortcuts `sync-llms`, `probe`, `constellation`/`const`, `beacon`, `echo` and `thread`. Each has printed a deprecation warning for months. Use `paradigm sync cursor`, `paradigm migrate`, and `paradigm util <command>` instead. `paradigm --help` lists 67 commands, down from 75.

### Deprecated
- **`paradigm index`** now runs `paradigm reindex` and says so. Use `reindex`.
- **`paradigm setup`** still runs, but points you to `paradigm shift`. It no longer writes a `.cursorrules` file naming commands that do not exist.
- **Old MCP tool names** (`paradigm_lore_record` and the other `paradigm_<family>_<op>` names; `#tool-family`) still work. Each one adds a one-time notice naming the new form, `paradigm_lore` with op `record`. They are removed in Paradigm 9.0.
  - `paradigm migrate --only legacy-tool-names` rewrites them in your habits, protocols, agents, Claude skills and commands, and in CLAUDE.md and AGENTS.md outside the Paradigm markers. Use `--dry-run` to preview. It backs up each changed file to `.paradigm/backups/` first.
  - It never edits `.claude/settings.json`. The new names cover a whole tool family, so rewriting a single-op permission would silently grant more. `paradigm doctor` lists those permission entries and says what the new name would also allow.
- **`paradigm_assessment`** (every op already deprecated) no longer loads automatically. Activate it with `paradigm_tool_activate` if you still need it.

### Fixed
- **`paradigm triage` works from the command line** (`#triage-command`). Every triage command crashed with a TypeError because its store was never started.
- **`triage patterns seed` loads its 25 patterns.** The seed files were missing from the published package, and patterns without symbols crashed matching.
- **Symphony file requests stay inside the project** (`#symphony-loader`). The containment check compared paths as text, so a sibling folder such as `proj-evil` next to `proj`, or a symlink pointing out of the project, could be read. It now compares real paths.
- **`paradigm symphony serve` reports a busy port and exits.** On macOS it printed "listening" and hung when the port was taken.
- **`paradigm agent sync` saves an auto-created agent where it said it would**, in the project's `.paradigm/agents`, not in `~/.paradigm/agents`.
- **`paradigm habits`:** `edit`, `enable`, `disable` and `remove` now find all 14 built-in habits (4 answered "not found"). Practice data is recorded and shown. `habits add` and `habits edit` accept every check type the built-in habits use, from one shared list.
- **`paradigm lint --json`** prints only JSON, with no log line before it.

### Changed
- **Shipped files use the new tool names.** This covers templates, skills, the plugin, docs, the site course and the generated instructions. A guard test keeps them that way.
- **Builder and tester agents get 200 turns** (`#plugin-agents`). They ran out at 100 while still building and testing. Architect, reviewer and security stay at 100.
- **Coverage floor in CI.** The paradigm and paradigm-mcp checks now run with coverage and fail below paradigm 29% and paradigm-mcp 53% statements. New tests for `agent`, `team`, `symphony`, `habits`, `triage` and `lint` take each from 0% to between 78% and 95%. Paradigm overall is about 35%.

## [8.2.9] — 2026-12-14

**A cleanup release: dead code, dead settings and stale symbols are gone, doctor recognizes every setting Paradigm reads, and the orchestration threshold now reaches the Stop hook.** Nothing you use was removed; removals with a deprecation step come in 8.3.0.

### Fixed
- **`enforcement.orchestration.threshold` now works** (`#enforcement-resolve`). The Stop hook reads the threshold from `paradigm enforcement resolve --json`, which never included it, so the hook always used 3. It now uses your setting.
- **Doctor and the config schema agree with the code** (`#config-schema`):
  - `drift`, `ambient`, `mcp`, `rune`, `orchestration`, `scan`, `graph` and `context.tiers` are now known keys, so doctor stops warning about settings Paradigm itself reads.
  - `features`, which nothing reads, is no longer allowed.
  - The template's default `discipline: auto` now validates.
  - `init` no longer writes an unused `stack:` key.
- **The tutorial ends on a real step** (`#tutorial-command`). Its last step ran `paradigm dream aggregate` and pointed at `paradigm visualize`, which no longer exist. It now runs `paradigm doctor`. The old Dreamscape text is also gone from the default config and from `paradigm setup`.
- **No more nevr.land hints.** The notebook promote message named a `nevr` command that no longer exists; it now names `paradigm notebook show`.

### Changed
- **The symbol map is clean** (`.purpose` files, `portal.yaml`, `flows.yaml`):
  - Two corrupted feature blocks are repaired.
  - 15 conductor components that were filed as aspects are moved back.
  - Every anchor resolves.
  - Duplicate definitions went from 50 to 0, and dangling references in live files from 125 to 25. The remaining 25 are prose that happens to look like a symbol, or commands removed in 8.3.0.
  - Gnomon references point at ascend42/a-gnomon.
- **`portal.yaml` drops 11 routes no code serves** (canvas, courses, plsat, reference), after a security review.
- **13 unused source files removed** (about 2,100 lines).
- **Docs:** broken links fixed (56 down to 0 real ones). The outdated `docs/commands/{beacon,constellation,index,init}.md` are retired. `DISTRIBUTION.md` describes npm and the plugin marketplace. The Sentinel upgrade runbook moved to `docs/runbooks/`. Environment variables that were undocumented are now documented.
- **Coverage measurement:** `npm run test:coverage` in paradigm and paradigm-mcp. 43 new tests cover the config schema, the hook threshold, the CLAUDE.md managed region and the tutorial.

## [8.2.8] — 2026-12-13

**`paradigm shift` and `paradigm sync` no longer replace a CLAUDE.md you wrote, and a fresh setup passes its own `paradigm doctor`.** Both showed up setting up two new repos the same day. Paradigm now owns only the text between its markers in the instruction files it writes; everything else in those files is yours.

### Fixed
- **Your CLAUDE.md is kept** (`#managed-region`). Paradigm writes its section between `<!-- paradigm:begin -->` and `<!-- paradigm:end -->` lines in CLAUDE.md, AGENTS.md, `.windsurfrules` and the Copilot instructions, and replaces only what is between them. Text above or below is never touched. A hand-written CLAUDE.md is kept, with Paradigm's section added after it. A file an older Paradigm wrote becomes the managed section on the next sync; if you had edited it, the old copy is saved to `.paradigm/backups/` first, so move your own text outside the markers. Broken markers stop the sync for that file and say why.
- **A fresh `paradigm shift` passes `paradigm doctor`** (`#context-audit`, `#adapter-base`, `#config-schema`). The generated instruction files pointed at `.paradigm/docs/commands.md` and `.paradigm/prompts/`, which `init` deliberately does not copy because the MCP server serves them. They now name the MCP resources (`paradigm://docs/commands`, `paradigm://prompts`). Doctor no longer reports Paradigm's own rebuildable index files as dead references, no longer reports `.paradigm/prompts/` as missing, and recognizes the `learning` and `sync` config keys. New projects get a `.paradigm/specs/.index.yaml`.

## [8.2.7] — 2026-12-11

**Gnomon now lives in its own repository, ascend42/a-gnomon** (https://github.com/ascend42/a-gnomon). Installing Paradigm still installs Gnomon, and the `gnomon` command works as before. Paradigm pins `@a-company/gnomon` 8.2.6, the first Gnomon release from a-gnomon; its changes are in a-gnomon's CHANGELOG. A fresh install audits at 0 vulnerabilities. Warpline is unchanged at 0.3.3.

### Changed
- **`gnomon` hands off to Gnomon's own launcher** (`#gnomon-shim`). Paradigm's `gnomon` command is now a short trampoline: it finds `@a-company/gnomon` inside this Paradigm install, checks it is exactly the pinned version, checks that `launcher/launch.js` is a regular file inside that package, loads it, and runs it. The installer and launcher moved into `@a-company/gnomon`. A missing, mismatched or tampered Gnomon is refused with one line and exit 69, naming how to reinstall (global or in your project).
- **Gnomon's code, docs, design system, scripts and CI left this repository** (`#gnomon-split`). Every Gnomon package, its docs, its Atelier system and sessions, its release scripts and `gnomon.yml` moved to a-gnomon with their history. `.paradigm/gnomon-split-manifest.json` lists every lore entry, decision and task that moved or was copied. README and CLAUDE.md link to a-gnomon.
- **`npm run gnomon:bump <version>`** (`#gnomon-bump`, new) sets the Gnomon pin in paradigm and paradigm-mcp and updates the lock. It refuses a version that is not on npm or whose package has no launcher.
- **The release preflight reads the workspace folders that exist** (`#release-publish`) and requires every external `@a-company` dependency to be an exact pin, the same everywhere, and already on npm. `audit-shipped` no longer has the Gnomon GUI mode (`#audit-shipped`).
- **The repoId parity check reads Gnomon's published contract** (`#repo-id`). It compares Paradigm's `repoIdOf` with `@a-company/gnomon/seam.json` (pattern, fallback and test vectors) instead of reading Gnomon's source, and no longer passes silently when the source is absent.

## [8.2.6] — 2026-12-04

**A security fix: Paradigm no longer ships its own frozen copies of glob and minimatch.** Paradigm 8.2.5 and earlier carried vulnerable copies of both inside its built files, where `npm audit` can't see them, so a clean audit said nothing about them. Paradigm now loads glob, minimatch and js-yaml from `node_modules` like any other dependency, and a new check fails CI, the release and the Gnomon publish if anything we ship inlines a third-party package again. Upgrade; a fresh install of 8.2.6 audits at 0. Gnomon is unchanged at 8.2.5, and Warpline at 0.3.3.

### Security
- **No vulnerable glob or minimatch inside paradigm or sentinel** (`#paradigm-cli`, `#sentinel`, `#portal-core`, `#purpose-core`, `#shipped-deps`). The build inlined `@a-company/portal-core` and `@a-company/purpose-core`, and with them glob 14.0.3 (GHSA-qxr8-q827-836c, moderate) and minimatch 11.0.5 (GHSA-cf2h-pxjq-68xw, GHSA-c859-jr93-m5j4 and GHSA-hqmv-qgp3-jx75, up to high) into `paradigm`, `paradigm-mcp`, `sentinel` and `sentinel-mcp`. glob, minimatch and js-yaml now stay external in every paradigm and sentinel entry, and paradigm no longer inlines Warpline (with its `ignore` and `yaml`) either: it loads Warpline from `node_modules`, as documented.
- **Every glob import uses `glob/raw`** (`~glob-raw-import`). glob's package root is a prebuilt bundle with its own frozen minimatch 11.0.5 (in glob 14.0.7 and 15.0.0 alike), which `npm audit` can't see. The raw entry imports minimatch and path-scurry from `node_modules`. portal-core 3.5.2 and purpose-core 3.8.0 carry the same change, and premise-core 3.13.0 requires them, so Warpline's chain can't keep the old versions.
- **The MCP bundle carries only audited versions** (`#mcp-bundle`). `dist/mcp-bundle` still inlines everything by design; `dist/mcp-bundle.packages.json` now records each inlined package, and it must match the audited lock (glob 14.0.7 and minimatch 11.0.10, was 14.0.3 and 10.2.6).
- **The Paradigm platform UI** (`packages/paradigm/platform-ui`, its own lock, inlined into the shipped `platform-ui/dist`): lodash 4.17.23 → 4.18.1 and nanoid 3.3.11 → 3.3.20 (2 high → 0).
- **A guard on what ships** (`#audit-shipped`, `#record-bundle-inputs`, `#release-publish`, `#gate-gnomon-publish`, `#audit-shipped-weekly`). `scripts/audit-shipped.mjs` runs `npm audit --omit=dev` on the root and platform-ui locks (`--root`); fails any paradigm or sentinel output that inlines a path under `node_modules`, carries a minimatch or path-scurry signature, imports bare `glob`, or is not a recorded build output (`--dist`); audits everything the Gnomon GUI bundle inlines, dev or not (`--gui`); and packs, installs and audits paradigm, gnomon and warpline in an empty folder (`--installed`). CI runs `--root --dist` on every PR, the release runs `--root --dist --installed` before publishing, `publish:gnomon` runs `--root --dist --gui`, and a weekly job runs `--root --gui` on `main`.
- **The root lock audits at 0** (was 1 critical, 3 high, 4 moderate): cross-spawn 7.1.2, ws 8.23.1, hono 4.13.23, @hono/node-server 2.1.11, glob 14.0.7, minimatch 11.0.10, and next 15.5.29 with postcss ^8.5.31 for the site.

### Fixed
- **Warpline routes answer 503 when Warpline is not installed** (`#WarplineRouter`). Warpline is an optional dependency. With `--omit=optional`, the platform server's Warpline routes answered 500 with a raw module-not-found error carrying an absolute path; they now answer 503 "Warpline is not installed" with what to install. `/refs` and `/ledger` never load it.
- **Warpline route errors no longer leak paths** (`#WarplineRouter`). A 500 from `/ledger`, `/refs` or an engine route logs its cause on the server and answers a generic detail ("see the Paradigm platform server log for the cause") instead of the error text.

### Changed
- **Declared dependencies** (`#paradigm-cli`, `#sentinel`, `#portal-core`, `#purpose-core`, `#premise-core`). `@a-company/paradigm` declares glob ^14.0.7 and minimatch ^11.0.10 (new); `@a-company/sentinel` 3.9.1 declares glob ^14.0.7 and js-yaml ^4.1.0 (new); portal-core 3.5.2 and purpose-core 3.8.0 require glob ^14.0.7; premise-core 3.13.0 requires purpose-core ^3.8.0 and portal-core ^3.5.2. Publish portal-core 3.5.2, purpose-core 3.8.0, premise-core 3.13.0 and sentinel 3.9.1 before paradigm 8.2.6.

## [8.2.5] — 2026-12-03

A Gnomon release that widens auto-work: more checks run with no card, the app says why auto-work is off, and today's grant can include it. Ships with `@a-company/warpline` 0.3.3.
- **Auto-work runs more checks.** Besides `npm`/`pnpm`/`yarn`/`bun test`, allowed scripts and `npx tsc`, auto-work now runs `npx vitest`, `npx eslint` and `cargo test`, `check`, `clippy` and `build`, each inside the same sandbox with no network, no keys and no writes to config or build files. Every check was measured inside that sandbox before it was offered. Cargo needs the Command Line Tools; on a Mac with only Xcode it asks you to install them.
- **Why auto-work is off.** The kernel now says why auto-work is off for a session, and the run mode menu shows it: "off in your home folder or above it", or the strictness level the folder is at. A folder that only looks like a home folder, such as `/Users/Shared`, is offered again.
- **Auto-work in today's grant.** The toast that offers today's grant has a second key, "Also auto-work in <folder>", and the run mode menu has the same row under auto-work. Both file the request and show the grant card; you still decide it there. Settings shows every live grant as one "Today's grant", and Revoke ends all of them.
- **Outside-text wording.** What outside text changes now follows your run mode: in manual, Always takes Touch ID or your password; in ask and auto-edits, reads outside this folder ask first as well; in auto-work, contained checks ask first too. Cards the kernel raises say "by gnomon", and the rewind and checkpoint notes are shorter, with the long form one hover away.
- **Release safety.** `publish:gnomon` stops until the repaired platform lock is on `main`, CI checks that lock on every PR and every push to `main`, `--help` and a mistyped flag never publish, and the packaging checks read npm 12's `npm pack --json`.

**Changes you may notice:**
- `npm test` running vitest in a fresh repo fails under auto-work unless the repo's vitest config sets `fsModuleCache: false`. Vitest's module cache is code a later run executes, so a check may never write it. `npx vitest` runs with `--no-fsModuleCache`.
- A cargo check runs `--offline --locked`, builds into Gnomon's own cache (never `<root>/target`), uses a shadow `CARGO_HOME`, and cannot read cargo's credentials or config. It links with the Command Line Tools, even when `xcode-select` points at Xcode.
- When the kernel cannot clear `node_modules/.vite-temp` after a check, auto-work pauses and names that folder. Remove it, then resume.
- `warpline judge` (live) needs `@anthropic-ai/sdk` installed by hand. It is no longer installed with Warpline; without it the live judge stops with "install @anthropic-ai/sdk to run the live judge".
- Work-check residuals (Aegis, accepted): a cargo run can leave a binary in the checks' cache that the session's next contained cargo run executes, under the same sandbox; a process that leaves its group with `setsid` can outlive the run inside the sandbox; and a run that renames an ancestor of `node_modules` away takes its `.vite-temp` with it, and the session pauses.
- The `clientApiId` moved once (`sha256:2ee22b3b…` → `sha256:acd79d92…`, in full `sha256:acd79d92c54c9a567686725bd27b0c72d6ce58b6830bd2764c4cf97dbd2631b0`; `kitId` is unchanged; the `8.2.5:auto-work` move adds the auto-work off reasons, `status.autoWork.why`, `status.runModes.sessions[].autoWorkOff` and the `work.check` row family `unknown`), so an older GUI that connects to an 8.2.5 kernel can't read why auto-work is off.

### Added
- **Gnomon: auto-work runs `npx vitest`, `npx eslint` and cargo** (`#work-check`, `#auto-work`, `#work-check-verb`, `#work-check-linker`, `#gnomon-probes`; Aegis 825). `AUTO_WORK_OFFERED` is now js, npx (`tsc`, `vitest`, `eslint`) and cargo, and stays within the passes `p-work-check-families` measured on the built kernel (every pass held and all 64 negatives were refused). `eslint` takes no `--ext`. A cargo check gets the real `CARGO_HOME` and `RUSTUP_HOME` (refused inside a root or at `$HOME` or above), a kernel-made shadow `CARGO_HOME` whose registry and git links are re-checked before every run, a private `CARGO_TARGET_DIR`, `RUSTUP_AUTO_INSTALL=0`, `CARGO_NET_OFFLINE` and a forced `--locked`. A rustup proxy keeps its real path as argv[0]. The linker's developer dir is the Command Line Tools first, root-owned and outside `$HOME`; an Xcode-only Mac gets cargo refused as unavailable.
- **Gnomon: why auto-work is off** (`#work-check`, `#auto-work`, `#approval-broker`, `#gnomon-contracts`, `#gui-auto-work-825`, `^auto-work-gate`; contract move `8.2.5:auto-work`). `workCheckAvailability()` names the first machine reason (`platform`, `macos-version`, `sip`, `no-sandbox-exec`); `status.autoWork.why` carries it while auto-work is off. `status.runModes.sessions[].autoWorkOff` adds `home-root` and `level` after it. The GUI reads the kernel's reason instead of the path's shape; a machine reason or an unknown one keeps the row hidden.
- **Gnomon: auto-work in today's grant** (`#gui`, `#gui-toast`, `#gui-settings`, `#gui-auto-work-825`, `#gnomon-design-system`). The `standing-offer` toast variant adds one quiet key on its own second line, bound to the repo its face names. The run mode menu's `autoWorkGrantRow` sits under auto-work (offered, asking, card waiting, hidden) with a busy look. `todaysGrantOf` folds every live grant into one: their union, uses summed, the earliest end. A grant minted with auto-work shows an info toast, and Revoke says how many grants ended.

### Changed
- **Gnomon: the taint consequence follows the run mode** (`#session-taint`, `#contract-taint-consequence`, `#gui-session-flags`, `#outside-text-choice`; Luna S6). One `taintConsequence(mode)` in `@a-company/gnomon-contracts` words it for the kernel's card body and up-front line and for the GUI's key and chip titles, sheet row and transcript note, so they can't drift. Paused auto-work reads as auto-work; an unknown mode reads as manual.
- **Gnomon: the `work.check` row family `unknown`** (`#work-check`, `#gnomon-contracts`). A requested or refused row whose input named no valid family says `unknown` instead of a guess from the script.

### Fixed
- **Gnomon: outside-text should-fixes** (`#gui`, `#gui-outside-ledger`, `#gui-net-guard`, `#gui-checkpoint-review`, `#gui-session-flags`; Luna S7, S9, S10, S12, S17, S18, Mika 825). The activity line's intake part replaces "other tool" and comes before the duration (S7). Rewind notes read "back to before it · files stay" or "back to the start · files stay", and a key's long form sits in a screen-reader span its `aria-describedby` names (S9). The checkpoint mirror's stripped mark takes no advance (S10). Cards the kernel raises read "by gnomon" (S12). The rail's outside-text mark is ink in its own span (S17). The restart card reads "<title>: restart from a checkpoint", cut at 32 characters with the whole title on hover (S18).
- **Gnomon: the platform lock must reach `main`** (`#publish-gnomon`, `#release-publish`). `refresh-platform-lock.mjs --check --if-published` fails a placeholder, a stale version or a missing entry for a platform package already on npm, and a registry error fails too. `paradigm-ci.yml` runs it on every PR and `release.yml` on every push to `main`; the release preflight runs the same check. `publish:gnomon` exits 2 with the commit instruction while `package-lock.json` differs from `HEAD` or `origin/main`.
- **Gnomon: `publish:gnomon --help` and unknown flags never publish** (`#publish-gnomon`). `--help` / `-h` prints the usage and exits 0; any other unknown argument, such as `--dryrun`, exits 2 before anything runs.
- **Gnomon: npm 12 `npm pack --json`** (`#gnomon-npm-packaging`; T-2026-12-03-001). npm 12 prints an object keyed by package name, not an array; the pack round trip and `sec-01` read both.

### Security
- **Gnomon: work-check profile v2 to v4** (`#work-check`; Aegis 825 §1, must-fix A, final pass). v2 carves `node_modules/.vite-temp` back (direct children, file writes only, no symlinks) and reads `/private/etc/hosts` so localhost resolves with no mach-lookup. v4 narrows the carve-out to the run's nearest real `node_modules`, pinned and re-computed before the spawn, and re-denies `.vite-temp/node_modules`. The kernel clears `.vite-temp` before the spawn and at run end with no link followed, removing user flags and ACLs; a failed run-end clear pauses auto-work (`!auto-work-suspended`). The `WORK_CHECK_PROFILE` declaration now matches the rendered profile line by line.
- **Gnomon: cargo grants and denies, profile v3** (`#work-check`, `#work-check-linker`; Aegis 825 §2-3, addendum). Read and exec of `<CARGO_HOME>/bin` and the toolchains, read-only registry and git caches by realpath, and a last deny, by path and by realpath, on `credentials`, `credentials.toml`, `config` and `config.toml` of the real and the shadow `CARGO_HOME`. In every family, a root holding a `Cargo.toml` gets `target/` write-denied. `DEVELOPER_DIR` is pinned and re-checked before the spawn. `execVia` is allowed only for a cargo plan, never from the Gnomon home, private dir or cache.
- **Gnomon: per-family toolchain and the argv0 rule** (`#work-check`, `#auto-work`; Aegis 825 §4-5). Only cargo gets `~/.rustup/toolchains`, so a js check cannot run `rustc`. argv0 and node grant their prefix outside `$HOME` and only their own folder under it, and a program directly in `$HOME` is refused; the plan pins every grant and the run re-checks them.
- **Warpline: no vulnerable dependency in a fresh install** (`#warpline`, `#judge`; `@a-company/warpline` 0.3.3). `standardwebhooks` 1.4.0 and 1.4.1 (2026-12-02), a dependency of `@anthropic-ai/sdk`, pull in `@stablelib/ed25519` 1.x (GHSA-x3ff-w252-2g7j, moderate), so every fresh paradigm install audited at 2 moderate. The SDK is used only by the operator's live `warpline judge`, so it moves from `optionalDependencies` to an optional peer dependency (`^0.120.0`) and is never installed with Warpline. The live judge says to install it when it is missing. Publish warpline 0.3.3 before paradigm 8.2.5: paradigm keeps its `^0.3.1` range (so it never installs without Warpline), which then resolves to 0.3.3, and a fresh install of the 8.2.5 packages audits at 0.

## [8.2.4] — 2026-12-01

A Gnomon release about safe autonomy: contained checks with no card, and a session that took in outside text asks again, can be rewound, and loses its network.
- **Auto-work mode.** A new run mode above auto-edits. Everything auto-edits passes, plus contained checks with no card: `npm`/`pnpm`/`yarn`/`bun test`, the repo's allowed scripts and `npx tsc`, run through the kernel's `gnomon_check` verb inside a sandbox with no network, no keys and no writes to config or build files. Entering auto-work takes your password, or a standing grant you made for it; it is never one click. A loop, local or tainted session gets a card for each check instead.
- **Session taint.** A Claude Code session is tainted for the rest of its life when outside text comes in: it reads the web (WebFetch or WebSearch, a subagent's included), runs a Bash network command, calls a third-party MCP server not marked "only reads my machine", loads a third-party plugin skill, reads a file or Paradigm entry written after outside text, was opened by a loop, or resumes a tainted conversation. It shows an "outside text" mark and a ledger of what came in. Reads that would have passed ask first, tool-scope Always rules stop matching, every Always takes a fresh password, and a contained check asks first.
- **Continue, rewind or restart.** The first time outside text comes in, one card asks what to do, and the session's requests wait for it. **Continue** keeps the guards. **Rewind to before it came in** forks the conversation at the message before it, with a note the kernel writes about what changed since. **Restart from a checkpoint** starts fresh from notes you review plus facts the kernel checked. Back is free, and an ended session can be reset too.
- **No network after outside text (macOS).** A tainted session restarts under a guarded sandbox profile. Only the `claude` process reaches the model API, through a per-session kernel proxy that checks which process is asking. A command that needs the network goes through `gnomon_run`: a card for each command, run by the kernel. An allowed WebFetch opens a short window for its host. Auto-work and the read pass-throughs come back only once the guard is verified.
- **File marks and review.** Files and Paradigm entries written after outside text are marked until you review them. Reading marked content taints the reader. The review shows the diff, or the entry's text as written, and a review binds to exactly what you were shown.
- **Paradigm labels outside text.** In a Gnomon session that took in outside text, lore, decisions, tasks, notebooks, journals, habits and protocols it writes are stamped, and every read of them (agent prompts included) says "written after outside text". A reset session does not recover the tainted session's checkpoint or handoffs.
- **Mod servers have no network by default.** A relayed mod MCP server reaches the network only through its own proxy and only to hosts it was granted. A git credential grant reaches its own remote's host and port, ssh included, so the Neurons vault push works. Constellation's server reads its random localhost port from Constellation's `connection.json`.
- **App identity instead of the per-launch password.** With Touch ID off, the kernel now asks the signed helper to check that the Gnomon app that started it is the real, signed app, and then arms click approvals with no password. This needs helper 1.12.0 and is pending the founder's signed-build probe (P-C1); until it passes, the once-per-launch password stays.
- **Smaller fixes.** Card and activity times show your local time, not UTC. The site's "lately" rows have their own pin. The dimension mod's `dim-view` takes an `offset` and says where to read on (dimension 1.2.1). A process group whose only members are zombies reads as `zombie`, so a stalled reaper no longer reports that the group survived. Always rules are keyed on a re-clone-aware repo key. A mod that crashes while restarting shows as down, with the reason. TaskCreate works inside Gnomon sessions again. On Windows, the kernel finds `git.exe`.
- **Sandbox hardening.** Sessions can no longer write 12 more config files: `~/.npmrc`, `~/.yarnrc`, `~/.yarnrc.yml`, `~/.bunfig.toml`, `~/.cargo/config`, `~/.cargo/config.toml`, `~/.config/pip`, `~/.pip`, `~/.gemrc`, `~/.curlrc`, `~/.wgetrc` and `~/.config/direnv` (v11). A session can write only its own transcript, not another session's (v13), and its own task list (v14). No symlink or hard link can be made inside the carved-back paths (v15). The guarded profile also denies the system daemons that fetch or open URLs for a process (v16).

**Changes you may notice:**
- A standing grant made under 8.2.3's repo key stops covering after the upgrade, so its cards ask again until you renew it. This fails closed. An Always rule from 8.2.3 is re-keyed once, the first time it matches.
- Repo-key residuals (Aegis, accepted): a legacy rule re-keys once in whatever repo now sits at its path, and on Linux without file birth times only the folder's device and inode tell a re-clone apart.
- Edits to `node_modules` and to Yarn PnP files (`.pnp.cjs`, `.pnp.loader.mjs`, `.pnp.data.json`) now raise a card in auto-edits and auto-work.
- A session that takes in outside text stops for one card, then (on macOS) restarts with no network. Your own allow rules in Claude Code settings no longer skip that hold: Gnomon writes `ask` rules for Bash, WebFetch and each non-kernel MCP server into a tainted session's policy, and `ask` beats `allow`.
- A relayed mod MCP server that relied on the network without an egress grant now gets none. The Constellation mod moves to 1.3.0, which declares the localhost port it needs.
- Net-guard residuals (Aegis, accepted): configd and other unprobed system daemons are not denied by the guarded profile, and a cwd's Claude Code `memory` folder stays shared by every session of that cwd (writes to it are marked).
- The `clientApiId` moved twice (`sha256:61119c09…` → `sha256:928d73d4…` → `sha256:2ee22b3b…`, in full `sha256:2ee22b3bc0f5e856b00df6d0b0c6d7455fabf835715c62ede3a1189924f28fb1`; `kitId` is unchanged; the taint arc's contract folded into the second move, which stood at `sha256:cb783a06…` before it, and the outside-text choice added the card's Continue, Rewind and Checkpoint decisions, voice's Continue-only row, `rewindWhy`, the held count and the `held-reset` reason, then stood at `sha256:0bdfbda8…` before the D4 contract added the net guard, file marks and review, at `sha256:9a250707…` before C7 added the rewind since list and Back, and at `sha256:7d061dec…` before the last contract move closed the kernel gaps: the guarded pass flag, Paradigm-id intakes, the sweep timeout, the checkpoint review ticks, the file-review and netguard-resume cards, the held step's tool id and the context-marks count, then stood at `sha256:437415fc…` before the review fixes bound a Paradigm review to the text shown, added the sweep-kill and carve-link anomaly rows, the `gnomon_run` orphan count, and the review, reset and rewind refusal reasons), so an older GUI that connects to an 8.2.4 kernel can't read auto-work, taint, outside-text or app-identity rows.

### Added
- **Gnomon: auto-work mode** (`#auto-work`, `#work-check`, `^auto-work-gate`, `$auto-work-check`; T-2026-11-29-009, TD-2026-11-30-560). The `gnomon_check` kernel verb classifies a check (`npm`/`pnpm`/`yarn`/`bun test`, allowed scripts, `npx tsc`), writes `approval.auto{modeRef:'mode:auto-work:check'}` and runs it under the darwin `work-check` profile: default deny, no network, no mach-lookup, keys, credential stores and persistence paths denied, protected and gate-class files write-denied, hard links, renames and symlinks to them refused, its own tool cache. Auto-work is suspended when a file in the check closure changes, and resumes after a re-snapshot. Entering it takes fresh presence or a standing `mode.loosen:auto-work` grant; the default standing grant leaves it out, and it is never a click.
- **Gnomon: Claude-lane session taint** (`#session-taint`, `^session-taint-clamp`; T-2026-11-29-011). Causes: `web-fetch`, `web-search`, `loop-origin`, `peer-handoff`, `inherited`, `bash-network`, `mcp-outside`, `plugin-skill` and `inherited-file`, plus the local lane's `local-tool-result` and `skill-template`. One `session.tainted` row per cause, names and ids only. The GUI shows an "outside text" chip, and cards that taint changed carry one line saying why.
- **Gnomon: the outside-text intake and ledger** (`#intake`, `#net-class`, `#mcp-outside`, `#mcp-instructions-pin`, `#gui-outside-ledger`; TD-2026-12-01-787, TD-2026-12-01-726). One intake entry point records each arrival (host, query, tool, subagent) in a per-session ledger, read over the socket. Bash network commands are classified by `#net-class`. An unknown third-party MCP server can be marked "only reads my machine" (a presence card, then pinned with its listing); its instructions text is pinned beside its tools. The GUI shows the ledger, `◌` marks on the rail and on intake tool lines, the MCP desk mark row and a re-pin data box.
- **Gnomon: the outside-text choice** (`#outside-text-choice`, `^outside-text-choice`, `#session-rewind`, `#reset-checkpoint`, `#session-reset`, `#gui-checkpoint-review`; TD-2026-12-01-787, TD-2026-12-01-894). One card per session: Continue (also by voice), Rewind to before it came in (a CLI fork with `--resume-session-at`, with a kernel-written since note and the earlier history above a divider), or Restart from a checkpoint (notes validated and sanitized as data, plus kernel-checked git facts, reviewed tick by tick). Requests are held while the card waits. `request.session.back` is free. Ended sessions can be rewound.
- **Gnomon: D4, no-network tainted sessions** (`#net-guard`, `#session-egress`, `#net-run-verb`, `$tainted-egress-guard`, `~no-egress-when-tainted`; TD-2026-12-01-734, TD-2026-12-01-196). On darwin a tainted session is respawned (`--resume`, same hsid) under the guarded session profile (v12, now v16): network-outbound denied except the session's `SessionEgressProxy`, which admits only the `claude` pid (by peer pid) to `api.anthropic.com` and `platform.claude.com`, the composed http/sse MCP hosts, and live 120 s WebFetch windows. `gnomon_run` runs one command with network as a kernel child after a human card per call, names operands with unreviewed marks, carries its own spawn marker and is swept at exit. A failed guard raises the `netguard-resume` card. Passes come back (`approval.auto{guarded: true}`) only while the guard is `on`; `git.push` and network mod tools are carded on a tainted session. The sweep helper (`gnomon-sweep`) verifies its own integrity before every run and kills an orphan only after re-checking it inside the helper; more than 64 unattributed orphans kills nothing.
- **Gnomon: file marks and review** (`#file-marks`, `#git-sweep`, `#paradigm-id-scan`, `#file-review`, `^file-review-gate`, `#gui-file-review`, `#gui-net-guard`). Files written after outside text (git sweep, Bash writes into the Claude memory folder included) and Paradigm entries are marked, keyed on the git common folder so worktrees share them. Reads of marked content taint the reader, and the read check fails closed. Review shows the diff, or the Paradigm entry's text, and binds to the hash of what was shown. The GUI adds the files-to-review view, the Run with network card, the failed-restart card and the spawn banner.
- **Paradigm: provenance labels and the recover gate** (`#paradigm-provenance`, `#session-tracker`; `@a-company/paradigm-mcp` 8.2.4). With `PARADIGM_PROVENANCE=outside-text`, which Gnomon sets on guarded spawns, every created lore entry, decision, task, notebook, journal, habit and protocol gets `provenance.tainted`. Reads add `provenance_label: 'written after outside text'`, and entries carried into agent prompts, `paradigm_context_compose` and Captain briefs keep the tag as data. `PARADIGM_AUTO_RECOVERY=0` skips the first-call recovery preamble, and an explicit `paradigm_session` recover says why it returns nothing. Both are backward-compatible: unset, nothing changes.
- **Gnomon: mod server network** (`#mod-mcp-sandbox`, `#mod-mcp-relay`, `#mod-host`, `#manifest-loader`, `#constellation-mod`; TD-2026-12-01-576, TD-2026-12-01-828). The mod MCP profile (v2 to v4) has no network without a grant; with one, only the server's own `EgressProxy`. A passed git credential grant admits the exact host:port of the write roots' remotes, ssh included (through an `nc` ProxyCommand). A manifest may declare `requires.loopback` ports, or a port read from a file in the app-data folder; Constellation 1.3.0 reads its port from `Constellation/connection.json`, which the kernel reads with no-symlink, owner and size checks and fails closed on.
- **Gnomon: app identity for click approvals** (`#wrapper-identity`, `^click-armed`; T-2026-11-30-001). The wrapper's kernel channel is a socketpair, and helper 1.12.0's `wrapper.identity` op checks the kernel's parent against the signed wrapper's requirement (strict validation, hardened runtime, no debug entitlements, strict release/dev pairing). A pass arms click mode with `via:'app-identity'`. Pending the signed P-C1 probe.

### Fixed
- **Gnomon: local times** (`#gui-session-options`). A card's "raised" time and the activity line used the UTC clock.
- **Gnomon: `lately` pin** (`#pages-build`). The lately rows have their own `lately.pinned_to`, separate from `excerpts_pinned_to`.
- **Gnomon: `dim-view` offset** (`#dimension-mod`). `dim-view` takes `offset` and returns `truncated.next`; dimension 1.2.1.
- **Gnomon: zombie process groups** (`$daemon-lifecycle`). `probeGroup` reads a zombie-only group as `zombie`, not `foreign` (macOS) or `alive` (Linux).
- **Gnomon: repo key** (`#always-rules`). Legacy rules re-key once (`approval.rule.rekeyed`); the key is domain-separated and tells re-clones apart by the git folder's device, inode and birth time.
- **Gnomon: a starting session's roots count** (`#supervisor-mod-relay`). The cross-session PATH filter now sees a session between its open row and its registration.
- **Gnomon: a mod that crashes while restarting ends down** (`#mod-host`, `#mods-admin`; T-2026-11-30-004). One restart loop owns every automatic restart, and each attempt takes a slot of the cap (3 per 10 min). A failed `init` writes `mod.health{why:'init-failed'}`; at the cap the mod is down with `restart-cap`, and the Mods panel says so. An `init` that hung past its timeout no longer deadlocks its own start.
- **Gnomon: TaskCreate inside a session** (`#session-sandbox`). Claude Code keeps a session's task list in `~/.claude/tasks/<session-id>/`, which the sandbox denied, so every task call failed. Session profile v14 carves back only the session's own folder.
- **Gnomon: kernel git on Windows** (`#loop-git`, `#file-review`). The kernel looked for an extensionless `git`, which Git for Windows never has, so checkpoint git facts came back empty. It now resolves `git.exe`. A symlinked Paradigm entry reads as unreadable on every platform.

### Security
- **Gnomon: a standing grant no longer covers an Always that needs a fresh password** (`#approval-broker`, `standingMayCover`). The 8.2.3 notes say an Always on a loop session needs a fresh password, but a live `permission:always` standing grant covered it. That is fixed for loop sessions and for tainted ones.
- **Gnomon: sandbox persistence denies v11** (`#session-sandbox`). The 12 package-manager and fetch-tool config files above are write-denied in every session.
- **Gnomon: allow rules no longer skip the taint hold** (`#net-guard`, `#mcp-servers`, `#supervisor`; Aegis 824 B1). A human `allow` for Bash, WebFetch or an MCP server meant Claude Code never asked Gnomon, so a tainted session's requests weren't held. A tainted spawn now writes `ask` rules for them into the session's policy; a probe confirmed `ask` beats `allow` across settings sources.
- **Gnomon: kernel git runs nothing the session chose** (`#git-sweep`, `#file-review`, `#file-marks`, `#reset-checkpoint`, `#session-rewind`; Aegis 824 M4). The sweep, the review diff, the mark anchor and checkpoint git facts ignore in-tree `.gitattributes` and blank every filter driver, so a planted clean filter can't hide a change.
- **Gnomon: session sandbox v13 to v16** (`#session-sandbox`, `#session-sbpl`; Aegis 824 H2, H5). v13 narrows the transcript carve to the session's own paths (T-2026-10-21-013). v15 refuses symlinks and hard links inside every carve-back. v16 denies the guarded profile the fetch and URL-open daemons (nsurlsessiond, trustd, ocspd, LaunchServices, Apple events).
- **Gnomon: no Always for an egress tool on a tainted session** (`#always-rules`; Aegis 824 M7). No Always rule matches an MCP tool that holds egress while the session is tainted.
- **Gnomon: wrapper identity defence in depth** (`#wrapper-identity`; Aegis 8.2.4 L1/L2). A dev helper matches only `gnomon.wrapper.dev` and a release helper only `gnomon.wrapper`. The wrapper's CLI passthrough refuses `--wrapper`, so only the app itself starts a wrapper-mode kernel; plain `gnomon up` keeps working.

## [8.2.3] — 2026-11-29

A Gnomon fix release about approvals: far fewer passwords.
- **Approvals.** Always now uses the unlock you already opened instead of asking for a fresh password. Rules are shared across a repo's worktrees. Safe reads and first-party Paradigm reads pass without a card. Claude Code updates pass on their own, and if you revert one, the revert holds after a restart.
- **Touch ID off.** A new switch for when Touch ID or the password prompt gets in the way. With it off, approving a card in the Gnomon app is one click, after one password per app launch. Root acts still ask for your password: install, uninstall, grants, pairing, re-pins, mod config and the like.
- **Neurons setup.** A Neurons setup from 8.2.1 or earlier no longer fails in every session. It asks once for its vault approval, in one press.
- **The session panel.** Each session row has a `⋯` key. It opens a sheet with the session's details and actions. A session that has not taken a turn yet reads "new". The sheet shows the session's branch and its token totals.

**Known risks with Touch ID off** (Aegis):
- The kernel does not yet check that the Gnomon app is really the app that asks. Until that check ships, a program that imitates the app can show the once-per-launch unlock prompt. If you type your password into it, that program gets click approvals. Only type it right after you open the Gnomon app yourself.
- Accepting a peer's handoff is one click while Touch ID is off.

**Changes you may notice:**
- The `clientApiId` moved (`sha256:4fe6765b…` → `sha256:61119c09…`), so an older GUI that connects to an 8.2.3 kernel can't read click approvals and shows them as unknown.
- Settings › Permissions has a new toggle, "Ask for Touch ID or password to approve". Turning it off takes one password on one card. While it is off, the header shows a "Touch ID off" mark.
- After an Always, a "Rule learned: … · Revoke" toast says what passes next time and what still asks. Revoke needs no password.

### Added
- **Gnomon: click approvals on macOS ("Touch ID off")** (`#click-approvals`, `#gui-click-approvals`; T-2026-11-29-010, TD-2026-11-29-496, which amends TD-2026-10-29-894). Settings › Permissions › "Ask for Touch ID or password to approve". Turning it off is one root card, and turning it back on asks for nothing. Each kernel start, click mode is armed by one ordinary password on the app's own connection. When the app opens with the switch off, a held toast offers "Unlock with password". Only a connection that the wrapper opened with a launch token from its own channel can arm it. `gui.open`, the terminal and browser tabs never can, and `gui.open` refuses while the switch is off. After arming, cards in the click list are one click: Aegis's table, plus run-mode loosening, cloud fallback, voice share, peer handoff accept and declassify accept. These always keep a password: a root-class card, a repo-edits Always, any CLI decision, an Always on a tainted or loop session, and any kind the helper cannot click-approve. A click Always signs its scope digest. New `approval.click.opened` and `approval.click.revoked` rows let replay check every click against a live mode-off row. Click keys are bound to their connection and revoked when it closes. At start the kernel reads the helper's mode and fails closed, back to Touch ID on. The Rules view marks rules made with a click ("made with a click, Touch ID off"). There is one batched `clientApiId` move (`8.2:click`, with `8.2:session-panel`): `sha256:4fe6765bdaae3fbdbc983175d02fc25b0eb2c195f0819e05fa58fc9f5dc916da` → `sha256:61119c09c6495a86c81ce04f1962800ce879830e40c59231ec1a76b74a1ec4f3`. `kitId` is unchanged.
- **Gnomon: the session panel** (`#gui-session-options`, `#gui-session-hide`, `#budget-fuse`, `#supervisor`; T-2026-11-29-005). A session row's one key is now a 28px `⋯` ("Options for <title>"). It opens a sheet hung from the row, with a head (`■ project · mark state`), a readout and the actions for the session's state. ⇧F10, the context-menu key and a right-click open it too, and on a removed row Restore comes first. Delete on an ended row removes it at once, with its undo line. Delete on a live row opens the sheet with focus on Stop and remove. Stop and Stop and remove ignore presses for the first 0.5 s. A press outside the sheet only closes it, and focus goes back to the row. A session that has opened but taken no turn reads `new`, and a stopping one reads `◐ stopping`. The kernel now records the session's git branch at spawn (`session.open{branch}`). It also keeps lifetime token totals per session from trusted `budget.usage` rows, which now carry an input/output split, and serves them to the owner only in `status.sessions.list`. The sheet shows "branch" and "tokens · in … + out …". The wide "Remove" / "Stop and remove" row key is retired.

### Changed
- **Gnomon: Always uses the cached unlock** (`#approval-broker`, `#always-rules`; T-2026-11-29-010, TD-2026-11-29-483). An Always on an exact, prefix, file or non-destructive tool scope now uses the device's cached unlock, not a fresh password. These still need a fresh password: a repo-edits Always, an Always on a tainted local session or a loop session, and an irreversible card. A destructive tool rule stays root, and peer cards still refuse Always. A rule made with the unlock lapses after 30 days unused. The Rules view says how each rule was made: password, unlock, today's grant, the terminal or a click.
- **Gnomon: rules and standing grants are shared across a repo's worktrees** (`#repo-identity`). They are keyed on the repo's git common folder, so a rule made in one worktree also applies in its linked worktrees. A linked worktree counts only when its `.git` file links back from the common folder. Old rules still match where they did. Run modes, strictness and local-lane tool rules stay per folder.
- **Gnomon: per-tool Always for first-party Paradigm MCP tools** (`#first-party-reads`). It is offered only on the verified first-party Paradigm server and only for a non-destructive op. It is keyed on the tool and its `op`, and it matches only while the server's identity still checks out.

### Fixed
- **Gnomon: fewer cards for reads** (`#first-party-reads`). In ask mode these now pass without a card, each with an `approval.auto` row written first: reads from the first-party Paradigm server on a closed allowlist, and Read, Glob and Grep under your other Gnomon repos, `/usr`, `/opt/homebrew`, the node prefix and `~/.claude/plans`. Paths are checked after realpath. Dot-paths under your home folder, `.env*` files and keychains never pass. Neither passes in manual mode or in a loop session.
- **Gnomon: Claude Code updates pass on their own** (`#approval-broker`). A new Claude Code binary is re-pinned without a card when its signer is the expected team and the same as before, its version is higher, and it comes from the same versions folder. A toast shows it, with one key to revert. A revert is saved in the pin, so after a restart that build raises its card instead of passing again. In any other case you still get the card.
- **Gnomon: the "Rule learned" toast says what really happens** (`#gui-rule-learned-toast`). It replaces "no card next time" with what passes next time and what still asks, plus a Revoke key.
- **Gnomon: a mod server that needs approval now says so instead of failing** (`#mod-mcp-relay`, `#mcp-setup`, `#mods-admin`, `#gui-mod-setup`; T-2026-11-29-008, T-2026-11-29-006). In 8.2.2, Neurons failed in every session. Its 8.2.1 launch override (`gnomon-mcp-overrides:v2`) had no write-folder pin, so the relay started it plain and it exited on EPERM, with no card. On macOS, the relay now refuses such a server before it starts and raises the one-press `mod.mcp.setup` card, prefilled from the launch in force. It never raises a second card while one is waiting. Allow writes the v3 pins, and the next session starts the server with its vault. The Mods row reads "needs your approval: its vault folder and git sign-in", with **Approve…**. The session line gives the kernel's reason: "neurons needs your approval for its vault folder · Approve in Mods", "waits on its approval card in the stack · Show the card", "can't write its vault folder", "exited (code N); see Mods", or "wasn't started: the kernel refused it". "Gnomon can't see why" now shows only when the kernel has no reason. A session opened before the approval says "neurons approved: starts in new sessions". A denied card is not raised again while the launch stays the same. The `clientApiId` is unchanged by this fix, and Windows is unchanged.

## [8.2.2] — 2026-11-29

A Gnomon fix release. Mod MCP servers now run in their own sandbox, outside the session, so Neurons works in a session and can write its vault. A mod whose server isn't set up can be set up in one press from your Claude Code config. You can remove a session from the sidebar, with undo. The session sandbox moves to v10, which closes a way a session could plant git hooks in a nested repo; that gap was already in 8.2.1 and earlier. The rest are kernel and GUI follow-ups to 8.2.

**Requires:** for the Neurons and Constellation mods, a-neurons 0.1.1 (main) and a-constellation (main). Under Gnomon, start the Constellation app outside the session; a server in a session's sandbox never starts it.

**Changes you may notice:**
- Inside a session you can no longer write a nested repo's git config (`git config`, `push -u`, `remote add`), commit in a nested repo's linked worktree, or run `git worktree add` on the session's own repo. Gnomon's own git actions still do these.
- Neurons asks you once to re-approve its update (mod 1.2.0), because it now declares its vault folder and git sign-in.
- A mod server whose code sits inside a folder your session can change is refused. Run it from outside the session's folders.
- Remote changes to hidden files in the vault, such as `.obsidian`, are no longer pulled in the background. They wait for `neurons sync` in your terminal, which lists them and asks first.

### Added
- **Gnomon: remove a session from the sidebar, with undo** (`#session-names`, T-2026-11-28-002). One press removes an ended session; the row turns into "Removed · Undo" for 8 seconds, and "▸ Removed" lists removed sessions with Restore. A running session offers "Stop and remove": the first press moves focus there, the second stops it, and the row then reads "Stopped and removed · Show again". Resuming a removed session shows it again. Only the owner can remove a session, and the kernel refuses one that is live or still starting. Cards and counts are never filtered. `gnomon session hide|unhide <hsid>` is the terminal form. On the way, renaming from the session list works again (it never opened), and a double click now renames.

### Changed
- **Gnomon: every mod's MCP server now runs outside the session, in its own sandbox, and Neurons can write its vault** (`#mod-mcp-relay`, `#mod-mcp-sandbox`, `#mcp-write-roots`, `#mcp-passthrough`, `#neurons-mod`; T-2026-11-28-004). The session reaches each mod server through an SDK relay under the same name. The kernel starts the server under a new `mod-mcp` profile (v1). Env values no longer land in the session's `mcp.json`. A mod may declare `config.writeEnv`, and a first-party mod may declare `config.credentials: ['git']`. The vault is pinned when you approve the card: it must be strictly inside your home folder or on a local drive under `/Volumes`. Only the server can write it, and agents change it only through its tools. Each request times out after 5 minutes. Neurons 1.2.0 declares its vault and git sign-in, and its first-party pin moves; the 1.1.0 pin stays, so an existing install keeps its tier until you approve its Update card. The override store moves to `gnomon-mcp-overrides:v3` and still reads v2. The session profile moves to v10: a nested repo's git control files below a session folder are now write-protected (its files and commits are not), which also closes a way a session could plant a hook you later ran. It pairs with the Neurons-side `Vault.abs` containment fix in a-neurons 0.1.1 (T-2026-11-28-005).

### Fixed

- **Gnomon: set up a mod's MCP server from your Claude Code config** (T-2026-11-28-001). A mod whose server is not set up now says so in the Mods panel, in Settings › MCP servers and in the session ("gm_gnomon_neurons isn't set up, so this session doesn't have it"). One press, **Set up from your Claude Code config**, copies the matching server from your `~/.claude.json` or plugin into the mod's launch, on one card you allow in the stack. **Review first** shows what would be copied. Values never leave the kernel: the card and status show names only. `gnomon mod config <mod> --from-claude` is the terminal form.
- **Gnomon: a mod's launch can no longer be rewritten by a session.** The command and script paths of a mod launch override are write-denied in every session, as enabled MCP servers already were.
- **Gnomon: a relayed mod MCP server now knows it is sandboxed.** The kernel sets `GNOMON_MOD_NAME` in its env, as it does for every other mod, so a server such as Constellation no longer starts an opener with a sign-in token on its command line. A mod's manifest still cannot set any `GNOMON_*` name.
- **Gnomon: a relayed mod MCP server's PATH skips folders your sessions can write.** Your session folders, temp folders, the session cache and the like are dropped from its PATH, and the server's own folder goes first, so a program a session planted can't run in its place. Folders such as `/opt/homebrew/bin` stay. On Windows, where there is no relay, a mod's server now gets `GNOMON_MOD_NAME` too. Neither change asks you to approve a mod again.
- **Gnomon: a relayed server's PATH also skips every open session's folders**, not just those of the session it serves.
- **Gnomon: a mod server whose code sits in a folder your session can change no longer starts**, even when it has no write folders. Mods says "this server's code is inside a folder this session can change: open the session elsewhere, or install the server outside it". You'll see this if you run a mod's server from its repo and open a session in that repo.
- **Gnomon: a secret-looking argument is refused** when you set a mod's launch, because the card would print it.
- **Gnomon: the Mods panel shows the launch in force**, not the manifest's default, and hides secret-looking arguments.
- A mod server that fails to start now reads "neurons failed to start in this session · Gnomon can't see why from here" in the session, with **Open Mods**, instead of the model guessing why. A setup card that is waiting says so, with **Show the card**.
- `gnomon mod config --from-claude` takes a server without being named only when it is safe in one press; otherwise it lists the candidates and asks you to name one.
- **Gnomon: a setup card's "skipped" line clears once the mod is set up another way** (T-2026-11-28-006). If you configure the mod with **Configure** or `gnomon mod config` after a setup card skipped it, the Mods row no longer says it was skipped. Before, the line stayed until the daemon restarted.
- **Gnomon: an argument holding both `'` and `"` reads back unchanged in Review first** (T-2026-11-28-006). Before, such an argument came back split, so an untouched field was sent as an edit ("edited by you: args"). The arguments field now joins adjacent quoted pieces, as a shell does.
- **Gnomon: a session that ends on its own no longer leaves its tool processes running** (T-2026-11-28-007). When Claude or a local runner exits without a stop, anything it left in its process group is now stopped (SIGTERM, then SIGKILL) before the session is recorded as exited, as a stop already did. The exit row says `tree: exited, treeDetail: group-reaped-after-exit`, or `tree: alive, treeDetail: group-survived-exit` when one will not die. Windows is unchanged (its process groups cannot be probed yet).
- **Gnomon: two resumes of the same session at once** (T-2026-11-28-007). The second is refused "already resumed" while the first is still starting. Before, the first one's end cleared the session's `starting` state while the second was still in preflight.
- **Gnomon: a mod call whose answer is too big for one frame now fails at once** (T-2026-11-26-003). A `kernel.call` answer over the 4 MiB mod frame (or one that is not JSON) is answered with an error, mod-host code `FRAME`, instead of being dropped, so the mod no longer waits until its call times out. Production `log.read` pages are capped at 2 MiB, so they never hit it.
- Gnomon preview (dev only): the board preview's stand-in mod now stops an undo with `more` when a mark does not fit the bytes left in the call, as the real mod does, instead of counting it as refused (T-2026-11-27-010 L-1). The spec now says that a re-point counts as an op naming a mark, so a mark can keep its sign after an undo split across rows (L-3).
- **Gnomon: a mod MCP server's own error messages are kept** (`#mod-mcp-relay`). The relay used to discard a server's stderr, so messages such as Neurons' "push failed" or the cause of an EPERM were lost. The kernel now reads it continuously and removes URL credentials and the server's env values from it. The last few lines (at most 400 characters) are attached to `mcp.relay.failed`, and the full text is kept in `~/.gnomon/logs/mcp-relay/<session>/<server>.log`. That file is capped at 256 KiB per server per session, and sessions cannot read it. Argument values are redacted too. The tail is kept in `~/.gnomon/logs/mcp-relay/relay-events.jsonl`, not in the app's `kernel.log`. A server that writes endlessly to stderr no longer risks blocking.
- **Gnomon GUI test harness: real-Chrome runs no longer leave folders in the system temp folder** (`#gui-chrome-temp`, T-2026-11-27-007). Each Chrome the harness starts keeps its profile and temp files (`TMPDIR`, and `MAC_CHROMIUM_TMPDIR` on a Mac) in a run folder the harness removes, and a new run sweeps only the marked run folders of runs whose process is gone. Before, every run left `com.google.Chrome.*` and `scoped_dir*` folders behind; about 1.2 GB of them once failed a full run with ENOSPC.
- **Gnomon GUI tests: the board-in-the-real-app suite no longer flakes under load** (`#gui-preview`, T-2026-11-28-009). The double-press tests press the same point twice instead of re-finding a key the fold had hidden; G-DDL-08 core waits for every board command to be answered and settles the selection, which a frame race used to send or drop; card presses wait out the stack's 300 ms re-layout guard instead of a fixed sleep. Every assertion is kept. And a real fix: a fast double press on **show chat** could land its second press on the turn strip in the moment it was still drawn after the fold, and the chat lost the focus; it now keeps it.
- **Gnomon: in the night theme the folded Stack no longer shows the card behind through the gaps** (`#gui-stack-pile`, T-2026-11-27-003). The night sheets keep the fold under-shadow day already had, so "Allow Bash …" of the next card no longer shows between cards.
- **Gnomon board: the two upward "+k" menus are one component** (`#gui-up-menu`, T-2026-11-27-004). The notices' +k and the hands foot's +k share their placement and keys (`ui/up-menu.ts`), written into the design record as `components.menu.upward`. The notices' menu now also moves between rows with ↑ ↓, and ↑ from the first row returns to +k.
- **Gnomon: the chat head gives the session title room at a 1024 window** (`#gui-chat-head-fit`, T-2026-11-28-007). The title is no longer cut to "Totals a…" by the model and run mode keys: on a narrow head the project shows as its colour swatch (its name in the swatch's tooltip and still read by screen readers), and the keys keep their words.
- **Gnomon: a mod server that floods its stderr no longer slows the relay** (`#mod-mcp-relay`). Redacting URL credentials re-scanned every line from each letter, so 8 MiB of stderr took seconds to drain; it now takes milliseconds, and every URL's credentials are still removed.

## [8.2.1] — 2026-11-28

A fix release for Gnomon. Use 8.2.1, not 8.2.0.

### Fixed
- **8.2.0's platform package carried a stale 8.0.0 app, so `gnomon` refused to update** (`#gnomon-npm-packaging`, `#release-darwin`). `@a-company/gnomon-darwin-arm64@8.2.0` shipped the Gnomon.app.zip of 8.0.0 (kernel `package.json` 8.0.0, build stamp commit e9fb52f9). The 8.2.0 notarize run stopped before stapling, so no 8.2.0 zip was made and the old one stayed in the package. That app was properly signed and notarized, so the publish gate let it through, and nothing checked its version. After `npm i -g @a-company/paradigm@latest`, `gnomon` stopped with `the unpacked Gnomon.app is 8.0.0, not 8.2.0`. The publish gate (`scripts/gate-gnomon-publish.mjs`) and the seal (`seal-npm-release.mjs`) now refuse an app whose kernel `package.json` or `dist/build-id.json` version differs from the package's: `the packaged Gnomon.app is 8.0.0, not 8.2.1: rebuild with release-darwin.mjs --notarize`. `release-darwin.mjs` runs the same check before it copies a zip into the platform package. Any failure, a failed notarize or staple included, now exits 1 with a `RELEASE FAILED` banner that says what the platform package still holds and not to seal or publish.
- **Deprecate 8.2.0** of `@a-company/gnomon`, `@a-company/gnomon-darwin-arm64` and `@a-company/paradigm`: they cannot update Gnomon. Install 8.2.1.

## [8.2.0] — 2026-11-27

Gnomon dimensions: agents can view, draw on, edit and undo on a board; edit-anything with symmetric undo; the gnomon-mods bridge on. Ships with `@a-company/warpline` 0.3.2.

**What Paradigm says about itself in the first hour is now true.** A teaching audit found the product telling newcomers things that were wrong: a generated CLAUDE.md that said the stop hook blocks when its checks are off by default, setup that ended without a first thing to do, commands that did not exist, and stale names and versions.

### Added
- **Gnomon boards, S1.4 P5: the gnomon-mods bridge is on, so an agent can view, draw on and undo on a board** (`#mod-tool-bridge`, `#dimension-mod`). The bridge's allowlist now names the dimension mod's three tools, `dim-view`, `dim-draw` and `dim-undo`, and nothing else; a fourth tool name is refused. An attached session's agent reaches them through the `gnomon-mods` server the kernel answers on the session's own channel, and a local session is offered none. The agent writes only while the person's draw key for that session reads `may edit`, and every limit in the entries below holds: the receipt row before a result reaches the model, 64 ops a turn, the limits on changing other hands' marks, one call at a time per session and two per mod across sessions. Tested through the real kernel with the real dimension mod: view, draw and its signed receipt, a repeat that writes nothing twice, an edit of another hand's mark with its notice and undo both ways, a second real session, and the gates. The "nothing draws in production yet" notes of the arc's earlier steps are removed from the entries below.
- **Gnomon boards, S1.4: the Dimensions list under the head key, and no draw key out of reach** (`#gui-board-leaf`, `#gui-board-open`, `#gui-board-dock`, `#dimension-list`, `#draw-grant`). The head's `Dimensions ▾` key opens the leaf's own list under it: two-line rows with a mark, the title, the time and what opening does (`open here · <the check>`, `attached ◇ <session>`, `opening attaches this session`, `folded · opening starts it again`), the open board's row first, rows that keep their order while it is open, and `Find a dimension…` for the palette's list, which `/boards` and ⌘K still open. A row opens only on the person's own press on that row, never while the link is down, and never when who is attached changed since it was drawn. When the hands foot is full, the hands that do not fit go behind `+<k> ▾`, whose menu lists each hand whole with its own draw key, so no draw key is ever clipped. On a board too short to hang it above the foot, the menu lists every hand over the foot, and a key never moves when another agent's mark arrives.
- **Gnomon boards, S1.4 E3: edit-anything in the GUI** (`#gui-dim-session`, `#gui-dim-notices`, `#gui-dim-live`, `#gui-board-turn`, `#gui-board-overlay`, `#gui-board-dock`). A mark another hand changed carries a countermark at its foot (a ring, or a disc for you), words by another hand carry a dashed rule, and a mark an undo put back keeps its original hand. An agent turn that changed or removed your marks, another agent's marks, or undid your change stands as a notice in the turn strip with `undo` and `dismiss` until you press one; older ones are behind `+k ▾`. Keys take a trusted press only, ignore a double click's second press and anything within 500 ms of being drawn, and are dropped, never replayed, while pending or disconnected. Cmd+Z of a delete of another hand's mark is planned by the dimension mod, so the mark comes back in its own hand. Every action now carries its own `act` and is never merged with another. The dimension mod's `dim.open` and `dim.check` answers now carry `pins` (the sets it still holds pinned, GUI answers only), and the page's notices follow them, so a dismissal made on another page is seen and a reload keeps what stands. Selecting one changed mark, or the cut-out of a removed one, shows its own `undo` or `put back`.
- **Gnomon boards, S1.4 E2: an agent can undo a change it was shown** (`#dimension-mod`). The new `dim-undo` tool reverses one change-set, field by field, through the same core as the person's `dim.undo`. Undo is fully symmetric: an agent may undo its own turn, another agent's turn or a person's action. It may undo only a set that `dim-view` listed to it, and at most one person's change-set per turn. Every mark it changes counts against the turn's 64 ops and the foreign limits before anything is written, and a revoked grant stops it at the next row. The person can undo the agent's undo.
- **Gnomon board, S1.4 P4a: an agent's hand.** An agent's stroke is the engine's dashed `line` (only for an engine id the fold maps to a non-human stroke; every other `line` is removed); an agent's frame edge is dashed by a counted patch; the dash is 2w on 3w off with a 4px/3px screen floor; under 50% seals become 6px rings; short runs ring at every zoom; agent text keeps a box, a tight box or a dashed rule per mark; hover and selection name the hand; two Claudes in one board carry their session. The Library components are out of the board chunk's bytes. Known gap (Mika L3): on a 1x display an agent frame's vertical sides at 25% land on a half pixel and read 2.14:1 by day and 2.45:1 at night, under 3:1; fix before Windows or 1x support. Noted (Mika L4): between 41% and 49% a lone side dash can stand beside a text's first and last letters; no change. Known gap (Mika L5): an agent stroke's last point can fall in a gap of its dash, so its end is not drawn.
- **Gnomon boards, S1.4 P4b: the board live while an agent draws** (`#gui-dim-session`, `#gui-dim-store`, `#gui-board-turn`, `#gui-board`, `#gui-board-dock`). Each attached session's agent has a draw key in the hands foot (`may edit` / `may not edit`): one trusted press sends an explicit target from what the board last confirmed, never a toggle; a press while pending, while the link is down or for a session that is not running is dropped, and on return the key waits for the grant map. Counts sit in fixed slots, so no agent activity moves a key, and nothing but a key's own press focuses it. The page sends `dim.select` (lowest priority, latest wins) and asks `dim.check` once per agent turn on the person's next press, recording its hash and attr. One spoken line per agent turn (`Claude added 3 marks`), `Claude removed the mark you were moving` when another hand deletes a mark in the person's hand (the drop then makes no op), and the turn strip's ` · drew N on the board`, counted from rows. Review fixes: a held Enter presses a key once; hands give way (session name, then name) before a key is clipped; a key whose change was never answered waits for the board; a flip made on another page is spoken; the removed line names your other page or an unknown hand too.
- **Gnomon boards: the check in words, where the hands leave room** (`#gui-board`, `#gui-board-dock`, `#gui-dim-store`). The foot reads `checked up to the last change`, `checked up to 2 changes ago`, `checked up to an older change`, `nothing to check yet`, `not checked yet` or `doesn’t match the saved board`, never a log row number (those are in its title). It is in the foot only when its longest wording fits after the hands; it always reads on the open board's row of `/boards`. An unchecked board whose check is not in the foot says `not checked yet · ` under the head, and an out-of-date board's fact is in the failed colour.
- **Gnomon boards: the short rail and the too-short board, as the design-foot pass rules** (`#gui-board`, `#gui-board-dock`). A chosen folded tool takes one key's place without a tick of its own, so it no longer costs two tools between 230 and 238px; the shortest rail keeps its graduations; a rail menu that scrolls stops half a row into a row. Under 140px of board (the tight rail's own need, it was 148) the board stays in view, held still: no rail, the hands foot kept, no key reaching the board or an open text, Esc and the head keys still working, and the line `No room to draw · decide a card or make the window taller` (`… make the window taller` with no card pinned; `… your words are kept on this page` while a text is open) said once per entry.
- **Gnomon boards: undo of any hand's change, and limits on changing others' marks, built in the dimension mod** (`#dimension-mod`, `#contract-dim-shape`). A person can undo an agent's turn, another person's action or their own undo (redo) with `dim.undo`, field by field: later changes by anyone are left in place and counted, and a removed mark comes back under a new id that keeps its original hand. Changes that touched a person's marks stay undoable while their notice stands (up to 8 a board), and `dim.seen` dismisses one. An agent may change at most 32 marks of other hands a turn (16 removals, 16 rewritten words). It can send `base` so that it does not overwrite a mark someone changed after its view. Answers carry `attr` beside `hash`, so the page can check who changed what. `dim-view` names each change's set and undo, and lists attribution compactly so 500 marks fit one answer. Keyframes move to v3. The fold also refuses a restore marker naming a mark that was never deleted, or naming another hand. Version 1.2.0.
- **Gnomon boards: the content palette's contrast rule** (`#contract-content-palette`, `#contract-dim-shape`, `#dimension-mod`, `#gui-board`). Aegis's S1.2 nit 6, on Luna's ruling: a line keeps 3:1 against the board's ground and paper in both themes, a text colour 4.5:1, a fill keeps 4.5:1 for the ink, and a mark's line keeps 3:1 against its own fill. Every hand gets the same `colour-bad` refusal with one offered swatch; the tray says why in plain words ("too faint to see on the board", "… at night"). A stored colour that now fails is not rewritten: the board paints it as ink or no fill. Orange, gold and #1E90FF now pass as fills and not as lines.
- **Gnomon boards: the board tools and write grants, built in the dimension mod** (`#dimension-mod`, `#contract-dim-shape`, `#mod-host`, `#manifest-loader`). `dim-view` gives an attached session's agent the board with each mark's hand. `dim-draw` checks the whole batch once, splits it into at most four rows, applies what it can, and lists every refused op by index with a fixed fix. It keeps an op id so a retry writes nothing twice, and allows 64 ops a turn, counted before the first row. Write grants are rows set by a person on the window (`dim.grant`), read by the mod and the page through one shared fold, and checked again between rows. `dim.check` gives the page a hash point after an agent's turn; `dim.select` tells the agent what is selected (memory only). A tool can append only op rows and its refused-count row, honours cancel, and keeps its fold when the host refuses an append for its rate. A command without declared `effects` is now read-only for every mod (`G-MOD-20`). `PLAYBOOK.md` in the mod tree holds the rules for agents.
- **Gnomon boards: a board can be opened in the app** (`#gui-board-dock`, `#gui-board-open`, `#gui`, `#gui-board`, `#gui-dim-session`). `/board`, `/board <title>`, the ⋯ menu's Open board row, ⌥B, the edge tab and a row of `/boards` open the board leaf over the chat header and the chat, against the real kernel and the `gnomon.dimension` mod. Each opens only on its own trusted event. The engine stays in its lazy chunk: the app bundle grew by the board's host layer (about 165 kB), not by the engine. Words being typed when the link drops are held in page memory and come back into a text the person opens after the reconnect; while the link is down the board is read-only and still folds. The Dimensions list surface, the keep line's final words and the full layout matrix of `G-DDL-08` are the next pass.
- **Gnomon boards: the review fixes of the mounted board** (`#gui`, `#gui-board-dock`, `#gui-board-open`, `#gui-board`). A mod- or agent-rendered button can no longer open a board: the commands a block may name are now an allowlist, and a new command is not block-safe until someone decides it is. The page no longer keeps a "current event"; each opener is handed the event of its own press. Typed words are never lost unsaid: Esc from outside the leaf does not fold a held-still board that holds words or unsaved changes, a fold from the leaf says what went with it, the cue that words are waiting stays up while they are held, and the Reconnect dialog sits clear of the leaf. `/board` sent with the send key opens a board instead of costing a turn. `/boards` no longer lists another project's dimensions when the session's repo cannot be told. A refused title says why, and an ordinary emoji title is cleaned and accepted. The stored title is the session's whole name. Nothing under an open board takes focus.
- **Gnomon boards: the latest turn under an open board** (`#gui-board-turn`, `#gui-board-dock`). While a board is open, a strip under it shows the message you sent and then the agent's working key or its reply, with how the turn ended. Esc in the composer folds the board and leaves you typing; show chat folds it and puts you at the latest row of the chat. A board held still with your words is never folded by either. Choices, offers and runs stay in the chat, where the strip says they wait.
- **Gnomon boards: the review fixes of the turn strip** (`#gui-board-turn`, `#gui-board-dock`, `#gui`). The strip's working key names a new step at once. The strip and the chat rows show your local time, not UTC, and a message not yet taken says "waiting". A second press on show chat no longer loses where focus went, show chat keeps focus when the strip repaints, and the row count follows the board's own size. Rows read from the kernel can no longer carry fields only the page sets on its own lines.
- **Gnomon boards: the edge tabs no longer cover the chat** (`#gui-board-dock`). The folded board's tab and the Loops tab sat over the right edge of the chat and hid 6px of a message; the messages now step in and keep 8px clear of them.
- **Gnomon boards: the review's low items** (`#gui`, `#gui-board-dock`, `#gui-board-open`, `#gui-board`). After Reconnect from the palette, the socket it replaced is closed and can no longer feed rows into the page or restart the follow. A synthetic press on a board control says nothing at all. Esc from outside a board that is held still repeats its held line instead of doing nothing. Reopening a board folded on an earlier page says "That board was folded", the word the list uses. A typed `/board` sent with the send key is recorded as typed, the same as Enter.
- **Gnomon mods: the kernel can hand a mod's tools to an agent, with a receipt for every result** (`#mod-tool-bridge`, `#supervisor`, `#mod-host`, `#identity`). Groundwork for agents drawing on boards (Dimensions S1.4); P5 above names the tools the bridge offers. A Claude Code session can reach a first-party mod's tools through a server named `gnomon-mods` that the kernel answers itself on the session's own channel: no extra process, no socket and no credential an agent's shell could read. The kernel takes the caller from the channel, so nothing an agent writes in a request changes who a result is attributed to. Before a mod's result reaches the model, a receipt row is in the log; if the receipt cannot be written, the result is not handed over. A result is passed as data inside a fence, with control and formatting characters written as visible escapes. The bridge refuses a session in manual mode with no approved plan and a loop session on its own, whether or not Claude Code asked for permission, and a call that skipped the permission request is recorded as suspect. A session gets 4 tool calls a second and one at a time, and a mod serves at most 2 tool calls across all sessions, so a person's edit never waits behind more than two. The principal name `mods-mcp` is now reserved: no device, agent or read token can use it.
- **Gnomon boards: the board fits every layout and every short window** (`#gui-board`, `#gui`). On a short board (about 150 to 230px tall: a 640-high window with a pinned card, a 520-high one with none) the tool rail's last key lay over the foot's "you 0". The rail now folds until it fits: under the height its always-visible tools need, Text and then Sticky go into ⋯ as well, and at the very shortest the rail is its keys alone; every tool keeps its letter and its row in ⋯, and a chosen tool no longer adds a row. The ⋯ menu stays inside the board. **Layout: Focus showed an empty desk** at every window wider than 900px (so did hiding the sessions pane): the chat fell into the hidden pane's column, which is 0 wide. Each pane now keeps its own column. G-DDL-08 is tested in a real Chrome under the Desk, Focus and Decide presets at 1024×768, 1280×800 and 640×400: the board and the strip under it meet no other zone, and with a card focused no key reaches the board.
- **Gnomon boards: the check can be read, and the line under the head says what is true** (`#gui-board`, `#gui-board-dock`). What a board's page was compared with ("Checked up to change 12 of 14") was a hover title on an 8px glyph. It now stands at the right end of the board's foot, whole at every desktop width: "Not checked yet" until there is something to compare, and "Did not match at change 12" in the failed colour when the page's copy is not the record's. The line under the head never says a bare "Not saved": a change is unsaved only while the link is down, and the line says which. A board the page holds only in part, or whose rows it could not keep, says so there. These words are not yet ruled by the design record.
- **Gnomon boards: the board's Dimensions key works** (`#gui-board-dock`, `#gui-board`). The "Dimensions ▾" key in a board's head was drawn disabled. It now opens this project's dimensions, the same list `/boards` opens, on your own press; Esc closes the list and leaves the board as it was. The list is still the command palette's: a surface of its own waits for the design record.
- **Gnomon boards: a board held still takes no key** (`#gui-board`). While a board was reconnecting or out of date, a tool letter still changed the tool and ⌘A still selected every mark. No key from the board reaches the drawing engine now; the zoom keys and Tab still work.
- **Gnomon boards: the board in the real app is tested on CI** (`#gui-board-dock`). `test/board-app.test.ts` (the real app in a real Chrome with real pointer and key input) ran only on a developer Mac; a new CI job, `board in a real Chrome (macos-15)`, runs it alone on every Gnomon change, and fails rather than skips when Chrome is missing. **Still not on CI:** `packages/gnomon/test/dimension-board-browser.test.ts`, the same page served by the real kernel with a real session. A session starts only with System Integrity Protection on, GitHub's macOS runners have it off, and the test does not get a switch around that rule; so "a board opens in the kernel-served app against the real kernel" is checked on a SIP-on Mac before a merge, not by CI.
- **Gnomon boards: review fixes of the short boards and the check** (`#gui-board`, `#gui-board-dock`, `#gui`). In a narrow board (the Decide layout at 1024) a long check ran out of the foot unseen; it now ends in an ellipsis with its whole words on hover, and "Did not match" is never shortened. A board with marks missing, or shown in part, says so in ink instead of the quietest text. A board that lost height in one step could keep a rail a few pixels too tall. Holding Enter on the Dimensions key no longer picks the first board in the list, and a board that is reconnecting or out of date lets ⌘K, ⌥B, ⌘, and ⌘N through again.
- **Gnomon mods: only a full mod id owns event kinds** (`#manifest-loader`, `#mod-host`). The rule that decides which mod may write a `modns.*` kind would have let a mod whose id was the bare word `gnomon` write every first-party kind. No door installs or loads such an id (tested: fresh installs, legacy pins, the host's admission), and the rule itself now refuses anything that is not `<publisher>.<name>`.
- **Gnomon mods: a command can declare its effects, and people's edits keep their share of a mod's writes** (`#mod-host`, `#manifest-loader`). Groundwork for agents drawing on boards (Dimensions S1.4); nothing an installed mod does changes today. A command in a mod manifest may now carry `effects`, `read` and `write` only; `network` or `spend` on a command is refused when the manifest is loaded. A command that declares them runs with exactly that set, and a command that does not keeps the union of the mod's tool effects, as before. A command of a mod that is not first-party stays read-only whatever it declares. A tree that adds `write` to a command raises an Update card that says so (`effects +cmd:<id>:write`), and so does a tree that removes the field from a command (`effects +cmd:<id>:*default`), because a command without it still gets every effect the mod's tools declare. A command's declared `write` gives a mod its write paths at start only when the mod is first-party. Of the 20 rows a second a mod may append, at most 5 may now come from tool calls, so commands a person sends always keep 15. Spec Appendix A was regenerated in full from its checker (143 nodes, as before). Ten rows moved: `#kernel-sea`, `#kernel-custody` and `#log-anchor` are listed under §3.1.1; `#identity` and `#approval-broker` gain G-ID-14; `#kernel-log` gains G-ID-15; `#gnomon-helper` loses G-ID-14; `#dimension-mod` and `$dimension-session` gain G-GUI-04 and G-MOD-17; `#mod-host` gains the new G-MOD-21. No contract id moved.
- **Gnomon boards: the live loop works end to end, and is proven against the real kernel** (`#gui-dim-session`, `#gui-dim-live`, `#gui-dim-clipboard`, `#gui-board`, `#gui-preview`). When this landed nothing the kernel served opened a board; the entry above mounts it.
  - **One session object per open dimension** ties the followed log, the fold, pending edits, the one `mod.command` sender and the board. `dim.open` is sent once; after a reconnect the page reads on from its cursor and checks its fold against the hash the mod last gave.
  - **One action is one undo step, whatever it took to send.** A paste of 64 marks or a long scribble that does not fit one log row is sent as up to 4 rows on one gesture stamp, and one Cmd+Z takes all of it back. An action that would need more than 4 rows is refused whole and said.
  - **Two open boards share one send limit**, so together they stay under what the host lets the mod append, and one stamp finishes its rows before another is sent (found by the test below: two boards sending at once made a stamp's number go backwards and the kernel-side rule would have refused it).
  - **Tested against the real kernel and the real mod** (`packages/gnomon/test/dimension-dogfood.test.ts`): open, draw, undo back to the earlier hash, two tabs of one person, a refusal that rolls back with one notice, disconnect and reconnect with the same hash from the cursor, from a full re-read and from the mod, and a burst over three boards with nothing refused.
  - **The preview shows the real loop** (`?fixture=board&board=live`): the fake kernel answers with the dimension mod's own checks and fold.
  - **Every action you can make, you can undo.** An action too large to undo in one step is refused when you make it: a delete of more than 64 marks deletes nothing and says so. One Cmd+Z never brings back an older version of a mark someone else changed in between.
  - **A lost link holds the board still instead of discarding work.** The board stays as it was, takes no drawing, and says "Not saved · reconnecting" for as long as the link is down. When it comes back the board opens where you were looking and says how many changes were not saved, if any.
  - **A slow save shows.** The keep line says when a save is taking long, and when the kernel does not answer, everything that was waiting falls together with one line.
  - **Nothing is said lost and then written.** A change that was still waiting its turn is no longer given up on while it can still be sent; one stuck change no longer stalls the others; a board whose copy of the log does not match the kernel's goes read-only.
  - **Review leftovers closed**: any field in the leaf keeps its own paste and copy; selected words in the leaf's head are copied as themselves; a paste that is too long only after cleaning is refused with its line; a copied mark keeps its frame only when it lands inside that frame, in the same board, while the frame still stands; repeated pastes step and the step starts again after any other action; three lines that were cut off at a 1024 window are shorter.
- **Gnomon boards: the page-side data path for live dimensions** (`#gui-dim-map`, `#gui-dim-store`, `#gui-dim-live`, `#gui-dim-undo`, `#gui-dim-clipboard`, `#gui-gesture`, `#gui-mod-command`). Seven modules the board runs on, all pure logic with tests. A two-way map between a stored dimension and the drawing engine's elements that builds every element from a closed key list (a stored link or embed can never reach the engine), draws an agent's or an unknown hand's mark dashed, and shows a kind it cannot draw as a labelled box. A store that keeps each dimension's rows with a kept state every 512 rows, so scrubbing through history folds from the nearest one. A live controller with one send in flight per dimension: an edit shows at once, is confirmed when its row comes back, and when it is refused or unanswered it is rolled back with one notice naming the field and the reason, so a mark never disappears without a line. Undo as inverse edits (undoing a delete re-adds the mark under a new id and re-points what was tied to it; undoing a delete of an agent's mark re-adds it as yours). A copy register, so a paste is either clones of your own earlier copy or plain text, never parsed. And the gesture stamp with the one place that may send a mod command: it sends nothing without a recent trusted event, and only to the dimension mod. The stamp proves nothing about a human; it fails closed against a code path that forgot the gate. No contract id moves.
- **Gnomon dimension contracts** (`#gnomon-contracts`, `#contract-dim-shape`, `#contract-content-palette`, `#contract-secret-rules`). The contracts package (`@a-company/gnomon-contracts` 1.1.0, an internal version) now publishes the vocabulary for dimensions, the shared space that boards and doodles draw in: the shapes and edits a dimension accepts, a reader that keeps anything a later version adds, a strict check for what may be written (unknown kinds and fields, colours too close to the console's own state colours, and text that looks like a credential are refused by name), and the content colour palette. One deliberate `clientApiId` move (`sha256:af070b92…` to `sha256:e21ffbb2…`); `kitId` and `modAbiId` are unchanged. The move also reserves seven first-party mod names (`dimension`, `dimensions`, `dim`, `dims`, `board`, `boards`, `doodle`), registers the `dim` ref scheme, and adds `canvas` as an offer reach. `canvas` is published only: the manifest loader refuses it by name (next entry), and no mod may use it until boards raised by an offer ship. Removed from the v1 schemas, founder-approved because nothing ever emitted them: the `doodle` ref scheme, the `ds` id prefix and the `paradigm.doodle.exported` event kind (now `paradigm.dimension.exported`).
- **Gnomon mods are told who acted, and cannot say otherwise** (`#mod-host`, `#manifest-loader`, `#gnomon-mod-sdk`). Every row a mod writes during a command or a tool call now carries a `relayedFor` stamp written by Gnomon itself: who acted, from which surface, and for an agent, which agent. A mod that supplies its own stamp has it removed. Only a first-party mod, or one you granted `log.read`, is told which session, principal and turn called it; any other mod is told only that an agent acted and through which surface. A command from anything but a human connection carries no surface, so what it draws is shown as an unknown hand, never as yours. This is one deliberate `modAbiId` move (`sha256:7aaf92f4…` to `sha256:fb9bd26a…`); `kitId` and `clientApiId` are unchanged. **Third-party mods must be rebuilt against `@a-company/gnomon-mod-sdk` 1.1.0**: a mod built against 1.0.0 is refused when it starts. The bundled Workshop (1.1.1), Ledger (1.1.1) and Paradigm Context (1.1.2) are rebuilt. **The copies you already have installed keep working after you upgrade**: Gnomon recognises those three exact builds and runs them as they are, and the Mods panel offers their Update whenever you want it. Any other mod built for the old interface is stopped once, is not restarted in a loop, and reads "needs an update for this Gnomon" in the Mods panel. An older bundled build can no longer be installed afresh. The manifest loader now refuses an offer with `reach: canvas` by name (it stays unusable until boards raised by an offer ship), and refuses the seven reserved dimension names for any publisher but Gnomon.
- **Gnomon can take a mod command from its own window, and only Gnomon's own mods can write through one** (`#socket`, `#mod-host`). Until now the kernel refused every mod command sent from the Gnomon window. It now accepts one that carries a gesture stamp, a counter the window attaches to each command it sends after a press, a key, a paste or a menu choice. The stamp proves nothing about a human: it stops a part of the window that forgot the rule, and a replay on the same connection, and anything that holds the window's credential can produce one. So the limit that matters is a second rule: a mod command may change state or write a row only when it comes from a human in the Gnomon window and the mod is published by Gnomon. From the command line, from an agent, a session or voice, and for every third-party mod, a command can only read. **If you wrote a mod whose command saves state, that command now fails with a refusal; move the write into a tool.** Gnomon also composes a command's arguments itself: a mod is never handed a session id or a repository it could have been lied to about, and a first-party mod is told the session in focus and that session's repository scope (an id, never a path) only when the session is live and the caller may see it. Rows written that way carry the repository scope. A mod row holding a `__proto__`, `constructor` or `prototype` key at any depth is refused. No contract id moves.
- **Gnomon boards: the board draws a folded dimension and reports what you change as ops** (`#gui-board`, `#gui-dim-map`, `#gui-preview`). This is the engine wrapper the leaf drives.
- **Gnomon boards: paste, copy, cut, drop and duplicate never reach the drawing engine** (`#gui-board`, `#gui-dim-clipboard`). This closes condition C8 on the engine wrapper. Whatever you paste on a board is treated as words and never parsed: SVG source, engine clipboard data and HTML become one text mark, and a file or a paste with no plain text is refused with a line that says so. A paste into a text you are typing is plain text. Copy puts only plain text on the system clipboard and remembers the copied marks in the page; pasting that text back adds copies that are yours, with new ids, and only their shape, words and colour. The memory is dropped when the window loses focus, so a later paste arrives as the bare words. Alt+drag is now an ordinary move and every dropped file is refused. The option that let scripted input count as a person's is removed from the shipped board chunk at build time and exists only in a probe build. After a paste, what you pasted is what is selected, and it lands where you are looking. A copied or cut frame takes the marks inside it; a cut removes exactly what was copied, and a selection too large to copy whole is not cut at all. Words copied from a board are cleaned of control characters before they reach the system clipboard.
  - **Render from state**: `handle.render(state)` maps the fold to engine elements, completes each one to the board's normal form before the engine sees it, lets the engine measure texts, and updates the scene outside the engine's history. A mark you have in hand is left alone and compared when the gesture ends.
  - **Edits as ops**: `handle.onEdit` fires at pointer-up, at a text commit, at a delete and at a restyle of the selection, with ops against exactly the state last rendered. A drag is one `move`. A render, a selection, a pan, a zoom and a hover report nothing, also on a board holding a malformed order key. The engine's own element version is the signal for a real change.
  - **Whose hand**: authorship, sticky and stub are read from the rendered state only. The handle's `add()`, `undo()`, `redo()` and its authorship record are removed. An engine id is minted by the handle and is never a node id.
  - **Diamond and arrowheads**: a stored diamond is drawn, filled and edited (the rail has no diamond tool). An arrow keeps the heads its `head` says (none, end or both) in one head shape.
  - **Other hands**: the engine dashes a rectangle, an ellipse, a diamond and an arrow for an agent or an unknown hand. It does not dash a stroke, a frame or a text, so those always carry the seal or the hollow pin.
  - **Undo**: the engine's history is not used. Cmd+Z in the board is handed to the host (`handle.onUndoKey`), and the engine history is emptied at every render and report.
  - **Yielded**: while a card has the keyboard, the engine's document-level keyup and gesture listeners do nothing (four counted patches).
  - **Long strokes**: a freehand stroke is fitted to 1,900 points and 12 KiB before it is sent, under each limit the mod refuses at, dropping only points within the smallest tolerance that fits.
  - **Mod view kit**: `Canvas{ds}` is `Canvas{dim, readOnly?}`. `kitId` does not move.
  - **Only your own changes are reported**: an edit carries ops for the marks you touched and nothing else. A change another hand made to the mark you are holding is kept when you drop it. An engine change nobody made is put back once and never reported. Only trusted events count as input. A label opened and left as it was reports nothing. Moving one shape of a stored bound arrow moves only that end.
  - **Strokes**: a stroke rendered from the log is drawn to its last point. A stroke too long for one row within a tolerance of 4 board units is split into several strokes end to end instead of being flattened. A stroke drawn above 100% zoom loses its whole-unit steps. A stroke of one point is a dot.
  - **Marks this build cannot draw** start no drag and show no handles; pressing one says why. A long kind stays on one line.
  - **Seals** on another hand's stroke or frame stand clear of the first point and stay in view when that point is scrolled off. An agent's name can never read as "you" or "unknown hand".
  - **Mod view kit**: `Canvas.dim` must be a dimension id.
  - **Board chunk**: it now carries the dimension shape from the contracts (`content-palette.ts`, `dim.ts`, `secret-rules.ts`, `internal.ts`, exactly). The GUI bundle is re-pinned.
- **Gnomon has a dimension mod, and two commands to read a board from the log** (`#dimension-mod`, `#dim-cli`). `gnomon.dimension` is the one writer of board rows. It takes four commands from the Gnomon window (open, attach, draw, close), checks every op with the published board rules before it writes, and refuses anything not sent by a person using the window: an agent, a session, the voice app, another mod and a person on the command line all get the refusal `not-human-gui` and write nothing. `gnomon dim replay <dim> [--to <seq>]` verifies the log and prints one board as it stood, with who drew each mark; board text is stripped of control characters before it is printed. `gnomon dim stats` reports how boards are used: reopens, how many agent marks survive, round trips, voice rows, and boards closed inside a minute untouched. One thing to know when reading it: undoing the delete of an agent's mark puts the mark back as yours, so it counts as an agent mark that did not survive.
- **`paradigm reindex`** (`#reindex-command`). Rebuilds the symbol index from the command line: the same rebuild the MCP tool `paradigm_reindex` runs (`scan-index.json`, `navigator.yaml`, the flow index), with `--json` for the same summary and `-q` for silence. It refuses to run outside a Paradigm project. `paradigm doctor` now names it for a missing or stale index, where it used to say "run paradigm scan first" (bare `paradigm scan` only prints usage) or "Fix: paradigm index".
- **`paradigm compliance-check --timings`** (`#compliance-check-timings`). Shows where the Stop hook's compliance pass spends its time: start-up, habits (including its two git calls), drift, the portal check (file list, reference scan, nested declarations) and the learning pass. With `--json` the result gains a `timings` key, which also says whether the file list came from git or from the directory walk and why; without the flag the output is exactly as before, and the hooks do not pass it. Measured with it in a copy of this repository, no section costs a second; that the Stop hook's 3.3 to 3.9 s here was the two directory walks plus about 0.35 s for everything else is an inference from separate measurements, not something timed inside a real Stop. It writes the same state as any `compliance-check` run, so use a copy of the project if you only want to measure.

### Changed
- **Gnomon boards: the board's head down to a 300px leaf** (`#gui-board`, `#gui-board-dock`). When the title would be cut the head gives up the ◰ glyph, then, under 340px and only while show chat folds the board, its esc key; the title is cut last, and rename and Dimensions never go. It is measured in one draw, and again when the theme or the title changes.
- **Gnomon boards: the lines under the board's head, as the design-foot pass words them** (`#gui-board`). Passing readouts are quiet and lower case (`opening the board…`, `folding the board…`, `saving…`); stated lines are sentences in ink with contractions (`Earlier marks aren’t shown here · the saved board has them`, `Some marks may be missing here · the saved board has them`, `The words you were typing weren’t saved`, `A part of it didn’t load.`). The lines about missing marks now outrank the passing ones, and `This board is out of date` outranks every standing line, a board too short or a card with the keys included.
- **Gnomon mods: a budget refusal of an append has its own code** (`#mod-host`). **Changed for mod authors:** a `log.append` refused by a budget (20 rows a second, 5 tool-call rows a second, or 64 KiB a call) now carries the mod-host code `APPEND_BUDGET` where it carried `LOG`, with `written: false`, the `budget` it met and, for the row budgets, `retryAfterMs`. A mod reads it at `error.data.data.modCode`. It means nothing was written and the append can be tried again; no other failed append promises that. The socket code (`BAD_REQUEST`) is unchanged.
- **The portal compliance check no longer walks the whole tree** (`#portal-compliance`, `#project-files`). On every code-touching turn the Stop hook's compliance pass ran `find` from the project root twice to collect the `.purpose` and `portal.yaml` files that can name gates. In a repository with large generated state (Warpline objects under `.warpline/`, Swift `.build/` trees) each walk visited tens of thousands of entries: 1.2 to 1.5 s per walk in this repository, and the whole portal check took 2.5 s (it now takes 0.2 s). The list is now built once per run, from git when the project is a git repository and from a directory walk when it is not. Both leave out `node_modules`, `.git`, `.warpline`, `.build`, `.loom` and `.claude/worktrees`. What changes inside a git repository:
  - **A `.purpose` or nested `portal.yaml` inside a gitignored directory, a git submodule or another nested repository no longer counts as a gate source.** Gates it references are not counted as used, and gates it declares are not counted as declared.
  - **Code in those same places is no longer scanned for `checkGate(...)`, `requireGate(...)` and `@Gate(...)`.** The code scan and the gate-file list now cover the same tree. Otherwise a gate used and declared only inside a submodule would be reported as used but undeclared and block every session. A gate whose only use is in such code now reads as declared but unused, which is a warning.
  - **Nothing else is hidden.** Tracked files and untracked files that are not ignored count exactly as before, and so do the files of a project that is not a git repository. If the ignore rules match the gate file names themselves (a pattern such as `.*` or `*.yaml`, a global excludes file, or an enclosing repository that ignores the project), git would not show a newly added gate file, so the check walks the directory tree as it did before. It does the same when git fails, is missing, or takes more than 5 seconds.
  - In this repository the list went from 134 files to 132 (the two dropped are in gitignored directories) and the check reports the same 528 gate references, 26 nested declarations and compliance result as the old one.
- **`paradigm doctor` reads the project's files once** (`#doctor-shared-file-list`, `#project-files`). Doctor had five separate recursive directory walks, each with its own skip list, and ran the portal compliance walk above twice more. All of them now filter one file list taken once per run (from git when the project is a git repository, otherwise the same pruned walk). In a copy of this repository with its Warpline state, Swift build trees and four agent worktrees, a doctor run went from 2.8 s to 0.5 s. As with the compliance check, files in gitignored directories are no longer counted inside a git repository. A new `Project file list` line says whether the list came from git or from the directory walk, and warns, with the fix, when the walk was used for a reason other than the project not being a git repository.
- **The Gnomon agent client no longer carries the daemon and the GUI** (`#gnomon-ts-client`, `#loop-agent-ops`, `$daemon-lifecycle`, `#mod-cli`). `@a-company/gnomon/agent` is the small client the Paradigm MCP server uses to ask a running kernel for loop operations. It imported two helpers from CLI modules and two more through a barrel file, and each path led to the daemon, the web endpoint and the embedded GUI bundle, so megabytes of base64 GUI files were bundled into code that never serves a GUI: once in Gnomon's `dist/agent.js` and three times in the Paradigm CLI. The helpers (`kernelPinOf`, `homeTrust`) now live in leaf modules that the CLI re-exports, and the client imports leaves only. Nothing the client, the CLI or the daemon does has changed; `gnomon` and `gnomond` keep the GUI bundle because they serve it, and the GUI bundle and its pin are untouched. Measured on one build of this branch before and after (bytes):
  - `@a-company/gnomon` `dist/agent.js`: 6,629,187 to 353,541. `dist/cli/gnomon.js` 7,017,020 to 7,017,097, `dist/cli/gnomond.js` 6,722,280 to 6,722,332, `dist/index.js` 733,007 unchanged.
  - `@a-company/paradigm`: the two `dist/agent-*.js` chunks 5,513,646 to 177,325 each; `dist/mcp-bundle/paradigm-mcp.mjs` 7,603,973 to 2,250,724. None of the three holds GUI base64 any more.
  - `npm pack --dry-run --ignore-scripts`: Gnomon 21,717,276 to 15,441,759 unpacked (tarball 6,782,438 to 4,797,016); Paradigm 26,410,594 to 9,755,530 unpacked (tarball 8,613,752 to 3,029,898), which includes the source map below.
  - Parse time of `dist/agent.js`, `node --check`, median of 9 runs on an Apple M4 with Node 26.0.0: 74.8 ms to 41.4 ms, where the smaller `dist/index.js` took 43.8 ms in the same runs. Most of what is left is Node starting.
  - A new test (`packages/gnomon/test/agent-entry-fence.test.ts`) fails if the client's imports reach `kernel/web/` again or if the built `dist/agent.js` contains the GUI bundle.
- **The Sentinel UI's source map no longer ships in the npm package** (`#sentinel-assets-copy`). `dist/sentinel-ui/assets/index-*.js.map` (629,147 bytes) was copied into `@a-company/paradigm` by the build. The copy now leaves `.map` files out and removes the `sourceMappingURL` comment from the one file that pointed at it, so browser dev tools do not request a missing file. `npm pack` and `npm publish` now refuse (at `prepack`) if a `.map` file is in a published directory.
- **`foldDimRow` documents its cost** (`#contract-dim-shape`). Folding a dimension's rows one call at a time copies the whole board on every row, which is quadratic; `foldDim(rows, upToSeq, from)` copies once. Nothing calls the row-by-row form in a loop today. Its doc comment now says so and tells a scrubber to fold from a kept state, and a test counts the copies (one for `foldDim` at 500, 2,000 and 8,000 rows; n(n-1)/2 entries for n rows one at a time). The fold, its hash and every contract id are unchanged.

### Fixed
- **Gnomon boards, S1.4 E-fix: a mark you undid to what it was shows no sign** (`#contract-dim-shape`, `#dimension-mod`, `#gui-board`). After you undo an agent's change, the mark no longer keeps the agent's countermark or its words sign: your undo now carries, for each mark it undoes whole, who had changed and written into it before that change, and the board puts that back. A mark only partly undone, or changed by someone else since, keeps its signs. If the agent undoes your undo, or you redo, the signs come back. An undo now keeps all of one mark's changes in one step, so a mark is never left half undone, or unsigned, when the rest of a long undo has to wait. The sandbox line now reads "The board can’t run here · this Mac can’t sandbox it".
- **Gnomon boards: the review fixes of the too-short board and the check** (`#gui-board`, `#gui-board-dock`, `#gui`, `#gui-dim-session`). Words held by a board too short to draw on are never thrown away silently: opening another board is refused, and a session switch says which words went. The open `/boards` list keeps its order and its selection while agents write. An out-of-date board folds even while it holds words, only the app's own chords reach a held text, the check follows held words, out of date survives a dropped link, and "Reconnected · everything here is saved" is said only for a checked board. On the two lines about missing marks, `not checked yet` now follows the fact.
- **Gnomon boards: a fast double press on show chat kept focus in the chat** (`#gui-board-turn`, `#gui`). The second press could land on the page header after the board folded, and moved focus off the chat. Within half a second of show chat, a press on something that takes no focus leaves the focus in the chat.
- **Gnomon boards: the write checks are tightened before agents draw** (`#contract-dim-shape`, `#dimension-mod`, `#manifest-loader`). The secret check on board text is now bounded: a mark with more than 16 free strings is read as one text instead of pair by pair, and a batch of more than 4,096 strings is refused whole (`field-range` on `ops`); one call that used to take about 4.6 seconds on a 4,096-string op now takes about 2 ms. A credential cut by combining marks, variation selectors or other invisible code points is caught, accents included, and what the check still does not find is written down beside it and in the spec. The view a tool or an export reads leaves out any stored ref, colour or over-long text that would not pass today's check, a mark stored under a malformed id, and a title or dimension id that could not be written today. Two row kinds for later use (`modns.gnomon.dimension.grant`, `modns.gnomon.dimension.draw.refused`) and one shared rule for who may draw are added; the rule fails closed on a row version it does not know and on an older row delivered again. The dimension mod is 1.0.1 and its pin is replaced. An installed 1.0.0 keeps working as it is until you approve the Update card the Mods panel shows; after that, 1.0.0 cannot be put back by a rollback, and it can no longer be installed fresh. No contract id moves.
- **A refused Gnomon mod install leaves nothing behind** (`#manifest-loader`, `#mod-host`). A security triage found leftovers, all low severity. A stage that was refused used to leave the empty `mods/<id>/pinned/` and `mods/<id>/` directories; a stage that failed after the manifest was accepted (the current pin's files missing, a card that did not validate, a staged record that could not be written) left the whole copied tree. Both now leave nothing, and a snapshot that was already there for an installed or staged mod is never removed. A manifest path that is a symlink, a FIFO or any other non-regular file is refused before it is read, so a FIFO there can no longer hang the kernel. Copies a dead process left in `mods/.staging` are removed when the kernel starts (entries less than an hour old are kept, because `gnomon mod install` may be copying). With more than 256 directories under `mods/`, the scans used to look at the first 256 by name and silently skip the rest; leftover directories with no pin, no staged card and no file of their own are now skipped first (a directory holding only a pause marker or a start or uninstall request still counts), and one warning is logged if real mods alone still exceed the cap. A file swapped for a FIFO while a mod's files are being read is refused without blocking, an install decision that cannot rewrite its card record no longer deletes it, and a card is never left naming a snapshot that another failed stage removed. What a staged, undecided or denied install card leaves on disk is unchanged.
- **`paradigm status` and `paradigm doctor` report the same numbers** (`#project-counts`, `#doctor-honest-counts`). The two commands counted the same things in different ways and disagreed about one repository. Both now read one module. **Reported numbers change**, in this repository as follows:
  - **Gates**: `status` said 42 and doctor said 20. Doctor counted the keys of the root `portal.yaml` only; `status` counted reference stubs. Both now report 35: distinct declared gates across `portal.yaml` files and `.purpose` (22 in 2 `portal.yaml` files, 13 in `.purpose` only), and both say that is what they count. Doctor's `portal.yaml` line still describes the root file and now says "20 gates in this file".
  - **`.purpose` files**: `status` said 128 and doctor's hook check said 132. `status` used a glob that skipped dot-directories, so `.github/actions/.purpose`, `.github/workflows/.purpose`, `.paradigm/agents/.purpose` and one under `.paradigm/research/` were invisible to it and to the symbol index, and it could count untracked build output. Both now count the `.purpose` files in the shared project file list that are symbol sources (131), and the symbol index reads the same files: the three under `.github/` and `.paradigm/agents/` are new to it. A `.purpose` under Paradigm's own records (`.paradigm/lore`, `events`, `history`, `work-log`, `research`) or under tool and build output (`.venv`, `.cache`, `.next`, `.turbo`, `dist`, `build`) is not a symbol source and is neither counted nor indexed, which is why the file under `.paradigm/research/` is not in the 131. Those directories are not walked. `status` names any listed file the index could not read.
  - **Isolated symbols**: doctor read `related` from the generated `scan-index.json`, where flows carry no edges, so it called every symbol reached only through a flow step isolated (591 where `paradigm integrity` said 435 in the audited checkout), and it could not run at all in a checkout that had not been scanned. Doctor, `integrity`, `status` and the MCP integrity check now share one definition on the live index: declared, references nothing, referenced by nothing. A gate named on a `portal.yaml` route is connected, as is an aspect with a code anchor or an `applies-to` pattern, and a symbol named by a bare id in a structured field (`parent: shell`, a flow step's `component: session-row`). All four report 465 here; `status` prints the number for the first time.
  - **Lore entries**: doctor counted `*.yaml` files at the top of `.paradigm/lore/` and reported one file, or none. Entries are files under `.paradigm/lore/entries/<date>/`; doctor now reports 700.
- **Doctor's route check finds the routes nothing serves, and stops reporting `WS /ws`** (`#doctor-honest-counts`). The `stale-portal` check accepted a route when any source file's name or path contained the route's first word, so `/api/reference` passed in any repository with a file called "reference"; and it read only HTTP methods, so `WS /ws` was always reported. It now looks for the route's path written as a string literal in source code (a handler, a router mounted in two parts within one package, a WebSocket server path) or a route file at that path, outside tests. In this repository it reported 5 routes, one of them the implemented `WS /ws`; it now reports the 11 that have no handler (`/api/canvas/files` ×4, `/api/courses` ×3, `/api/plsat` ×3, `/api/reference`). The finding is now a **warning**; it was an error. The check is a heuristic: a handler whose path is built from constants or a template is not found, and a route can pass because another literal in the package shares its static prefix. A client call (`fetch('/api/x')`) and a UI component file are not read as handlers. `portal.yaml` is unchanged: whether those routes are planned is for a person to decide. A project whose handlers are found only by file name may see new findings.
- **`paradigm doctor --explain` explains what failed** (`#doctor-explain`). It narrated four check names and otherwise printed what plain `doctor` prints. It now explains every check that failed, is missing, warned or raised an advisory: what the check looks at, what it found, every detail line (plain `doctor` shows five) and the fix. When there is nothing to explain it says so.
- **Warpline sees a one-off semantic delta after this upgrade** (`#warpline`). Warpline reads the same live symbol index, so the first absorb, oracle run or native fabric read after upgrading differs from the last one before it without any change to your code: flows, gates and signals that were filed double-prefixed (`$$name`) are now `$name`; reference stubs made from prose that is not a symbol are gone; `.purpose` files under tracked dot-directories are indexed for the first time and those under `.paradigm` records are not; and symbols named by bare id in structured fields gain edges. Expect one delta of renames, removals and additions, then stable results.
- **A saved `$$name` still resolves** (`#double-prefix-tolerance`). Ids written by the older index in the doubled form are still in saved graphs (`.paradigm/graphs/auto.graph.json`), lore entries and decisions. `paradigm ripple`, the MCP ripple, related and navigate tools, graph roots and the `paradigm://symbol/…` resource read `$$name`, `^^name`, `!!name`, `~~name` and `##name` as the single-prefixed symbol. Records are not rewritten.
- **A symbol list printed beside a total holds what the total counts** (`#symbol-counts`). The `paradigm://symbols` resource and `paradigm beacon` returned a declared-only total next to a list that included reference stubs. Both now list declared symbols only; the resource returns stubs separately as `undeclaredReferences`.
- **`paradigm lint` warns about a key in the wrong section** (`#purpose-key-normalizer`). A key carrying another kind's prefix (`^gate:` under `flows:`) was accepted in silence and indexed as a flow named `^gate`. It is still read as written, and lint now says which section it belongs in.
- **A key that repeats its section's prefix is no longer indexed double-prefixed** (`#purpose-key-normalizer`). A `.purpose` key written `$fleet-spawn:` under `flows:` (or `^gate:` under `gates:`, `'!signal':` under `signals:`, `'#component':` under `components:`, `~aspect:` under `aspects:`) was indexed as `$$fleet-spawn`, so every reference to `$fleet-spawn` read as undeclared and `paradigm integrity` printed names such as `^^symphony-enabled`. The parser now reads such a key as the plain id, and `paradigm lint` warns that the prefix is redundant (a warning, so lint still exits 0). When a section holds both spellings the plain key wins. **Reported numbers change**: 27 `.purpose` files in this repository write keys this way, so `lint` now reports 136 such warnings; `status` went from 88 flows and 113 signals to 87 and 112 where the two spellings named one symbol, and undeclared references fell from 151 to 148. A symbol that tools addressed as `$$name` is now `$name`.
- **Symbol counts no longer include things that are not symbols** (`#symbol-counts`, `#prose-symbol-filter`). `paradigm status`, the MCP `paradigm_status` tool and every other caller of `getSymbolCounts` counted reference stubs: index entries made for anything a `.purpose` description mentions with a symbol prefix, declared or not. Environment variables were counted as flows (`$HOME`, `$CLAUDE_PROJECT_DIR`), DOM ids and CSS colours as components, and a gate at the end of a sentence (`^peer-paired.`) as a second gate. Counts now cover declared symbols only, and `status` prints how many undeclared references it left out. Prose is also read more strictly: a trailing full stop is trimmed, and all-caps names, ids that are not kebab-case and hex colours never become references. **Reported numbers drop**: in this repository `status` went from 1,886 symbols to 1,654 (gates from 42 to 35) with 151 undeclared references left out, down from 232, and `paradigm integrity` lists fewer undeclared references because the junk ones are gone. A structured reference (`gates: [^x]`) to something undeclared is still indexed and still reported.
- **Generated CLAUDE.md states the real enforcement level** (`#enforcement-section`, `#claude-adapter`). The "Automatic Enforcement" section used to say "The stop hook **BLOCKS**" in every project. It is now written from the project's resolved level (preset plus per-check overrides) and from what the hook does: at the default `none` it says this level's checks are off and names `paradigm enforcement set <level>`; at `minimal` it says they warn and do not block; otherwise it lists what blocks and what warns, and says the hook blocks once per set of violations. Every level also states the two things that block regardless: a `guard` remediation, and a `paradigm` CLI the hook cannot find.
- **`paradigm shift` ends with a first action** (`#shift-first-prompt`, `#ShiftCommand`). Shift used to close by telling you to hand-edit `.purpose`. It now ends with one prompt for your agent, in which you name a module you know: "Map this codebase with Paradigm: draft .purpose files for the main directories, then tell me what would be affected if I changed <a module I know>." The recommendation `paradigm doctor --verify` (an option that does not exist) is now `paradigm doctor`.
- **Stale identity strings** (`#agents-adapter`, `#claude-adapter`, `#ShiftCommand`). The generated AGENTS.md header linked `github.com/anthropics/paradigm` and said "v2.0"; it now links `github.com/ascend42/a-paradigm` and carries no version, so upgrades do not rewrite it. The generated CLAUDE.md trailer said "Paradigm v2.0", which is the symbol-schema version; it now reads "Paradigm (symbol schema v2)". The shift compliance prompt no longer names "paradigm 6.0.4".
- **`paradigm doctor` recommends `paradigm shift`** (`#doctor-fix-commands`). In a directory that is not set up, doctor said "Fix: paradigm init"; it now names the documented entry point, `paradigm shift`. It no longer points at `.paradigm/docs/troubleshooting.md` unless that file exists, and suggests `paradigm doctor --explain` instead.
- **`paradigm enforcement set --help` lists every level** (`#enforcement-levels`). The help and the invalid-level error named "strict, balanced, minimal" and left out `none`, the default. Both now come from one list (`ENFORCEMENT_LEVELS`). After a change, `set` notes that a generated CLAUDE.md still states the old level, and that `paradigm sync` regenerates the file and overwrites hand edits.
- **`warpline orient` no longer calls existing files "missing"** (`#warpline-orient`, `@a-company/warpline` 0.3.2). In a repo whose AGENTS.md and CLAUDE.md exist without the Warpline block, orient said "AGENTS.md missing, CLAUDE.md missing". It now says the file "has no Warpline guidance block", and "no AGENTS.md" only when the file is absent. `--json` is unchanged.
- **The `paradigm:agents` skill no longer offers nevr.land** (`#claude-code-plugin`). Its description and its `install` section still offered installing agents from nevr.land, which was removed in 8.0.2. Both mentions are gone, along with the `paradigm:health` skill's suggestion to publish agent profiles there; GitHub install is unchanged. The `paradigm:shift` skill no longer says the stop hook "will enforce compliance": it says the checks are off until you turn them on.
- **Stop hook warnings were silently dropped** (`#hook-advisory`). The hook reset its warning list halfway through, so every check before that point (source changed without a `.purpose` update, undocumented directories, routes with no `portal.yaml`, missing aspect anchors, stale `.purpose` files, and the "paradigm CLI not found" warning) lost its message when set to `warn`: `warn` behaved like `off`. The list is now set up once and only appended to. **You will see more warnings**, most of all at `balanced`, where four of those checks warn. They are advisory and do not block. Hook scripts changed: update the plugin, or run `paradigm hooks install` for per-project hooks.
- **Journal entries, decisions and work logs could overwrite each other** (`#unique-record`). Their ids ended in a random number from 1 to 999 and the file was written without checking. Two journal entries in the same second collided about once in 999; decisions and work logs share one number space per day, so collisions there were far more likely. The later record silently replaced the earlier one. Records are now created exclusively and take the next free number, widening to six digits when a window is full.
- **`paradigm cost` no longer prints a savings figure** (`#cost-handler`, `#token-estimator`). It used to print "MCP vs Static: N% reduction" and "Est. savings per conversation: ~$…". Neither was measured: the MCP side was a fixed 150 tokens per query times 7, and the baseline assumed every `.purpose` file and `scan-index.json` was loaded in every conversation. The command now reports only what it reads: the size of the `.purpose` files, portal files, `scan-index.json` and Cursor rules, in estimated tokens (characters / 3.5), and it says that these are sizes and how they were counted. **Breaking for scripts:** `--json` changed shape: `static`, `dynamic`, `savings` and `recommendations` are replaced by `sizes`, `method`, `scope`, `mcpConfigured` and `notes`.
- **The site no longer states numbers nobody measured** (`$homepage-experience`). The homepage said "90% less context / tokens saved vs file reads", "<1min setup", "Install Paradigm in under one minute" and "Free forever", and showed hand-written terminal output, including gate suggestions from `paradigm_gates_for_route` that the tool does not produce. The figures are now ones with a command or test behind them (5 symbol kinds, 32 default MCP tools at about 7,800 tokens, a test that fails past 40 tools or at 8,000 estimated tokens, 68 bundled agent profiles), the licence line says "MIT licensed", and the "How it works" terminal blocks are excerpts of captured output, labelled as example runs. The eyebrow and page title say "Structure for AI-assisted development" where they said "The Context Engineering Framework". The MCP tools page no longer says "~100-300 tokens vs ~2000+ for files", and its per-tool "Tokens" column of unsourced estimates is gone. The hero's animated terminal is captioned "illustration, not real output". The `paradigm shift` summary says "Claude Code hooks (checks follow your enforcement level)" where it said "Claude Code enforcement hooks" (`#ShiftCommand`).
- **`warpline oracle` says what it writes** (`#warpline-cli`, `#oracle`, `@a-company/warpline` 0.3.2). `warpline --help` called the oracle "read-only forecasts" and the package README listed it under "Read instruments". It leaves git history and your files alone, but it is not write-free: each run records under `.warpline/` in the repo it runs in (a row in `oracle.jsonl`, plus `states/` and `warp/`), creating the directory if needed, and reads each ref through a temporary `git worktree` that it removes. The help for `warpline` and `warpline oracle` and the README now say that. `weave --preview` and `consolidate` write nothing, as before. Behaviour is unchanged.
- **Guides and specs no longer promise nevr.land** (`#agent-registry`). The Symphony quickstart advertised a hosted relay at `relay.nevr.land` and a `paradigm symphony join --relay` option that does not exist; the section is gone. The University guide named `nevr.land/telemetry` as a metrics endpoint; it now says the `metrics.remote_consent` key is reserved, nothing acts on it, and no metrics are sent. The agent-adoption, Classroom and Warpline flow specs and two code comments described the registry as planned; they now say it was removed.
- **A blocked Stop no longer points at a guide the project may not have** (`#hook-help-pointer`). The Stop hooks for Claude Code and Cursor ended every block with "Help: See .paradigm/docs/troubleshooting.md". Projects set up by `paradigm shift` have that file; others, this repository among them, do not. The line now names the file only when it exists, and otherwise says to run `paradigm doctor` (`paradigm doctor --explain` describes each issue). Hook scripts changed: update the plugin, or run `paradigm hooks install` for per-project hooks.
- **Work-log lookups by id took the slow path for agents with a hyphen in their id** (`#work-log-loader`). The date was read from the id with a pattern that allowed no hyphen in the agent part, so an id such as `WL-ui-builder-2026-11-23-001` never matched and the lookup scanned every date folder. The entry was still found; the direct lookup now works.
- **`paradigm doctor` counted agent worktree copies as project files** (`#doctor-shared-file-list`, `#context-audit`). None of doctor's directory walks skipped `.claude/worktrees/`, where each agent worktree is a full copy of the repository. In this repository doctor reported "60 oversized .purpose files", naming a file inside a worktree as the largest, when the project has 12. Purpose coverage counted every copy's source directories (1,461 instead of 290 in a copy of this repository with four worktrees), and a `portal.yaml` route could be judged live because of a file that exists only in a copy. Doctor's file checks no longer read `.claude/worktrees/`, `.warpline/`, `.build/` or `.loom/`, whether or not git ignores them. The hook-health check that lists nested repositories still reports worktrees.

## [8.1.3] — 2026-11-12

**Agents now know when a project uses Warpline.** An agent in a Warpline project used to start with no idea what Warpline was, because nothing it reads mentioned it. `warpline init` now writes a short guide into the project's AGENTS.md (and CLAUDE.md, if there is one), and `paradigm sync` writes the same guide into the files it generates. The new `warpline orient` tells an agent where it is and what it can do next. Ships with `@a-company/warpline` 0.3.1.

### Added
- **Warpline agent guide** (`#warpline-agent-guide`). `warpline init` writes a marked `<!-- warpline:begin -->` … `<!-- warpline:end -->` block: what Warpline is, start with `warpline orient`, the save cycle (fork → propose → admit), stop and ask the human on a KNOT, never edit `.warpline/` by hand. Native and git projects get their own wording (git mode is detected from any parent folder). Only the text between the markers is ever replaced; markers inside code examples, inline mentions, duplicate or unpaired markers and unclosed fences leave the file untouched with a note. Writes are atomic, and a file that can't be written is skipped instead of failing init. `--no-agent-guide` turns it off.
- **`warpline orient`** (`#warpline-orient`). A read-only "where am I, what next" summary: mode, whether init ran, the daemon and MCP setup, this agent's position and next allowed steps, what only a human can do, and the key limits. In a subfolder it points to the project root instead of suggesting a second `init`. `--json` gives the documented `orient:v1` shape, which only ever gains fields.
- **Paradigm writes the same guide** (`#warpline-detect`, `#warpline-block`). When a project has `.warpline/` or `.warpignore`, `paradigm sync` adds the block to CLAUDE.md, AGENTS.md, Copilot and Windsurf instructions and a Cursor rule, and keeps Warpline's own copy if one is there. Projects without Warpline get no Warpline text. Opt out with `integrations.warpline.guidance: off` (and `warpline init --no-agent-guide`).
- **`paradigm doctor` and `paradigm_status`**: doctor flags generated files missing the block or holding a malformed one; `paradigm_status` reports Warpline's mode and whether the files are in step.

### Changed
- **The always-on budget** counts the Warpline block as Warpline's own text, outside Paradigm's cap. The Session Checkpoints example in generated files is shorter.
- **F4 cold-agent runs** (Warpline): a cold agent now sees exactly what `warpline init` ships; runs are stamped with the guide version and never pooled across versions.
- **Warpline skips its own interrupted temp files** (`*.warpline-tmp.*`), and `warpline init`'s KNOT hint prints the `--native` form.
- **Docs**: the Warpline setup guide is corrected for 0.3.x (install from npm, what init writes, the `mirror` commands, branching).

## [8.1.2] — 2026-11-06

**Commits no longer leave your tree dirty.** Paradigm's commit hook used to write its history file after every commit, and Warpline's auto-seal rewrote its ledger after every commit, so every repo was dirty right after you committed and switching branches or pulling could conflict. Paradigm now reads commit history straight from git, and Warpline 0.3.0 records its ledger on its own protected branch, `warpline/fabric`. History ids no longer collide across branches. Agents told to record rules as habits now learn how to turn the habits tool on. Ships with `@a-company/warpline` 0.3.0.

**Migrate each repo once:** `paradigm sync`, commit, then `paradigm hooks install`. For Warpline repos, first add a GitHub ruleset on `warpline/fabric` (block force pushes and deletion, no bypass), then run `warpline mirror migrate`, commit through a PR, and `warpline hook install`. `paradigm doctor` and `warpline health` say what is left.

### Added
- **Commit history from git** (`#history-git`, `$history-derivation`). Each commit's history row is derived from git (every `Symbols:` line, so squash bodies count), cached per commit on this machine, and filtered to commits reachable from HEAD. A commit with no trailer takes only the `.purpose` symbols whose files it changed. Shallow and partial clones, failed git calls and huge repos are handled without caching a wrong row.
- **`paradigm doctor` history checks** (`#doctor-history-audit`): a pre-v4 commit hook, a still-tracked `history/index.yaml`, a missing `merge=union`, and duplicate legacy ids.
- **`warpline mirror status | migrate | adopt | push | claim | pin | audit`** (`#fabric-mirror`, `#fabric-mirror-sync`). `migrate` moves an existing repo over in one step and untracks nothing unless the record verified, pushed and was confirmed on the remote. `adopt` rebuilds an empty or behind ledger from the verified record.
- **One writer per record** (`#fabric-writer`). Each worktree gets a random writer id and its own ref (`refs/warpline/writers/<id>`). Only the canonical writer advances `warpline/fabric`; linked worktrees and other clones seal into their own refs as forks, so nothing is ever overwritten.
- **Verified adoption** (`#fabric-adopt`). A fresh clone, or one that pulled the untrack commit, rebuilds its ledger from the record after checking every incoming strand (pickIds, chain, signatures, grants, bindings). It never starts a second history; `.warpline/config.json` pins the first strand.
- **Record audit** (`#mirror-audit`). Every client checks each new commit of `warpline/fabric` is append-only and that the branch was not rewound. New `fabric verify` failures: `mirror-orphan`, `mirror-unavailable`, `mirror-chain-truncation`, `canonical-rewound`, and `mirror-unrecorded` (ledger strands the record lacks). A scheduled CI workflow (run from main) audits the branch. `fabric verify` now records what it audited: a clean audit advances the audit cursor in `.git/warpline/audit.json`, so it is no longer strictly read-only.
- **`warpline init` pins the genesis** (`.warpline/config.json` `fabricMirror.genesis`), and `fabricMirror.signedFrom` / `keyIds` pin the signing epoch so a fresh clone checks signatures against the record's key registry.
- **`warpline hook install --push`** — an opt-in pre-push block that hands the record to a detached push and returns at once (never prompts, never blocks your push).

### Changed
- **Git hooks v4** (`#git-history-hooks`). The post-commit hook writes no history; pre-push and pre-commit are stubs. Hook upgrades keep blocks other tools added (Warpline's) and place them where they run, back up anything they replace under `.git/paradigm-hook-backups`, install where git actually runs hooks (worktrees, `core.hooksPath`), and refuse to write into a hooks folder inside your repo without `--force`.
- **`.paradigm/history/index.yaml` is generated and untracked**; `log.jsonl` keeps only rows tools write on purpose, merged line by line across branches (`merge=union`), with ids that can't collide (`h-…`). `paradigm sync` migrates an existing repo.
- **Habits** (`#paradigm-habits`). Generated CLAUDE.md and AGENTS.md name `paradigm_tool_activate({feature:'habits'})` where they send agents to habits, and `paradigm_status` shows detected-feature hints in concise mode too.
- **Warpline 0.3.0** — **Warpline's history no longer dirties your tree, and it is harder to lose.** The fabric ledger (`.warpline/fabric.jsonl`) and its tip pointers used to be committed with your project, so every commit left the tree dirty (the auto-seal appends after the commit) and two branches that both sealed conflicted on the ledger. The ledger's record now lives in git on its own branch, `warpline/fabric` (a new branch in your repository and on your remote — protect it with a ruleset that blocks force-push and deletion), written with plumbing only (it never touches your index, HEAD or files). The file is a cache of it: each seal is recorded in git first, so a deleted, shortened or reordered ledger is restored or refused, never sealed on top of.
- **Git is called one way** (`#git-run`): redirecting `GIT_*` variables are stripped, git is found even when it is not on PATH, and calls time out. If a `.git` exists and git fails, writes are refused rather than left unprotected.
- **Hook blocks go before a trailing `exit`/`exec`** in an existing hook, so they actually run, and they keep your hook's exit status (a hook ending in `npm test` or `exit $?` still fails when it should).
- `health` reports the layout, this worktree's role, pending adoption, the audit cursor and push opt-in.

## [8.1.1] — 2026-11-04

**The learning loop now tells the truth about what it knows.** A certified learning used to be marked "survived" just because time passed. It now survives only after real evidence: two test scenarios you confirm in a class term, run by an agent other than the one that learned it. Old learnings that were only aged read `unproven`. A failure that could have come from several learnings no longer blames all of them. Nothing in this spends tokens on its own: probes run only in a class term you start, and the class asks first. Paradigm also stops writing your machine's folder into committed MCP configs, so a teammate's clone gets working Paradigm tools. Gnomon is unchanged in this release (still 8.1.0).

### Added
- **Probe runs** (`#probe-runs`, `paradigm_classroom` op `scenario_run`). A test scenario run against a pending learning counts as evidence only when you confirm the result, it runs inside a class term, the assessor is not the learner, and it runs after the learning was certified. Two such runs on different scenarios let a learning survive. A run that breaks the learning lowers its confidence and overturns its certification.
- **Re-probe at the start of a class term**, with `classroom.reprobe: ask | off` in `.paradigm/config.yaml` (default `ask`). The class lists the pending learnings, how many runs it would do and a rough token cost, and runs nothing without your yes. Study hall and forage run only when you start them; you may schedule them yourself, and their drills never count as evidence.
- **Lesson evidence** (`#lesson-evidence`). Journal and notebook entries can carry a `cue` (the situation the lesson applies to) and `evidence`. Each piece of evidence gets its verdict from Paradigm's own records, never from the author. Promotion warns when the evidence is only unattributable or points the other way, and never blocks.
- **Always-on budget** (`paradigm doctor`, check 10). Measures the text Paradigm loads into every agent session (CLAUDE.md and skill descriptions for Claude Code, always-apply rules for Cursor, AGENTS.md) against `context.always-on-max-chars` (default 12000, a starting estimate). Informational only; `paradigm sync` warns when a file it writes goes over.
- **Skill trigger lint.** `DESCRIPTION_NO_TRIGGER` warns when a skill's description names no situation ("Use when …"). In Claude Code the description is what decides whether a skill is opened.
- **MCP config portability check** (`paradigm doctor`). Warns when a committed project MCP config names an absolute folder.
- **The orchestration log records `baseCommit` and `dirty`**, so a task's repo state can be rebuilt later.

### Changed
- **Survival needs evidence, not age** (T-2026-11-03-001). Only recorded uses and deliberate probes let a learning survive. An aged learning with neither reads `unproven`, and the repeat-failure rate in doctor, classroom status and the classroom board leaves those out. Until a project records any probe, status says so plainly.
- **Unattributable failures** (T-2026-11-03-002). When a brief carried more than one learning, a failure is recorded as `confounded` with every suspect listed, and no learning loses confidence or certification.
- **The field-failure and exercise logs are never trimmed**, so an old failure can't be forgotten and then counted again.

### Fixed
- **Committed MCP configs no longer name your machine's folder.** `.mcp.json`, `.cursor/mcp.json` and `paradigm mcp setup`'s project configs drop the absolute `cwd`. The server finds the project by walking up to `.paradigm/`. Cursor's config names the project with `PARADIGM_PROJECT_DIR=${workspaceFolder}`, and an unexpanded value is ignored. `paradigm sync` and `paradigm shift` remove the old path from existing files. Claude Desktop and Continue keep the absolute path, since their configs live in your home folder.
- The orchestration log's `git status` never takes git's lock, so it can't break a commit you are running.
- **Security: `glob` 14.0.3** in `@a-company/paradigm`, `@a-company/portal-core` 3.5.1 and `@a-company/purpose-core` 3.7.1. It fixes the `glob` AbortSignal traversal advisory (GHSA-3g3m-2fjr-6pw4) and, through `minimatch` 11, the pattern denial-of-service advisory (GHSA-g3hv-75wg-m249). A fresh install of 8.1.1 audits at 0 vulnerabilities.
- **A fresh clone builds again.** `build:platform-ui` installs the platform UI's own dependencies when they are missing; it used to fail on `@xyflow/react` in any checkout without them.

## [8.1.0] — 2026-10-29

**Local models in Gnomon can use tools, and you stay in charge of every one.** A local-model session can now read and search your project, keep a working memory, and call tools from your MCP servers. Each model gets a tool tier that matches what it can handle. You trust a server before its tools run, and a tool that changes things asks first. You can make an Always rule for it, and destructive tools carry extra safeguards. Type "/" in the composer to run a tool or skill yourself, and open the Tools drawer to see what the session has. In Paradigm, every learning record now has a home: the repo, you, or this machine. The Stop hook no longer interrupts long sessions, and commits no longer pick up `.paradigm` index files. 8.1.0 is also the first npm release of the 8.0.5 security fix for agents run through the Anthropic API.

### Added
- **Local models get tools** (`#local-runner`, `#local-tool-broker`, `#gnomon-local`). A local-model session can list, read, search and edit files in its project, with paged reads and results cut to fit the model's context. Edits go through the same cards as a Claude session. Its context is measured and compacted around the goal of the turn, and a run that reaches its step limit still ends with an answer.
- **Working memory for local sessions** (`#local-working-memory`). The model can note and forget facts that survive compaction. You can compact a session, set its context target and delete a memory yourself. Notes are treated as data, never as instructions.
- **Your MCP servers in local sessions** (`#local-mcp-client`, `#capability-index`, `#tool-selector`). Gnomon starts the MCP servers you turned on and offers a local model a small set of their tools at each step, picked for the task, with a `find_tool` for the rest. Tool descriptions from a server are cleaned before a model sees them. Servers start in a neutral folder, with their own environment, and a launch that runs a shell or inline code is refused.
- **Paradigm's MCP server runs in local sessions** (`#local-mcp-client`, `#paradigm-stage`, `#paradigm-mcp`). Gnomon stages its own pinned copy of the Paradigm MCP and checks it before every start. In that mode Paradigm's read tools write nothing into your repo, network and command tools are refused, and file access stays inside the project.
- **Tool tiers** (`#local-tool-tier`, `#gui-tool-tier`). Gnomon measures what each local model can handle with a short probe and gives each session a tier from 0 to 3. The context size you set caps it, and the tier sets how many tools the model is offered. Tier 0 offers none. A tier key beside the model picker shows the tier and why. You can raise or lower it with a preview first, and remember your choice for that model. Settings › Local model shows the measured tier, with Re-measure and Reset to measured. A tier never changes what needs a card.
- **Server trust and Always rules for tools** (`#mcp-servers`, `#local-tool-broker`, `#gui-mcp-servers`, `^local-tool-grant`). Settings › MCP servers shows each server as untrusted, trusted or first-party. Trusting a server takes a fresh Touch ID or password and binds to its exact launch and tool list; a changed server is not trusted. When a tool asks, its card can offer "Always" for that one tool of that server. A rule runs only while the server is still trusted with the same launch and tools, and a toast says when a rule ran a call and who started it. If a server's trust drops, its rules pause and say so in the Rules view.
- **The "/" menu** (`#gui-slash-menu`, `#gui-slash-runs`). Type "/" in a local session's composer to run a tool or a skill yourself. A run shows as a row in the transcript. A tool that changes things still raises its card. The first time a tool's result could go to the model, the run row asks you whether to send it. You can send one result with "Send this one", and the choice is remembered per tool. A sent result reaches the model as marked data in your next turn.
- **The Tools and memory drawer** (`#gui-capability-browser`). It lists what the open session can use: tools by server with their kind (read, change, destructive), what the model is offered this step, whether sending results is on, and the session's working memory. From there you can pin a tool, restart a server, stop sending a tool's results, and delete a memory. Settings › Local model › Kept memory lists the memory of ended sessions.
- **Learning records have a home** (`#learning-stores`, `#repo-id`, `#teach-home`, TD-2026-10-28-820). Guide: `docs/guides/learning-scopes.md`. Each learning record lives in one of three homes. `repo` is committed and shared. `user` follows you: `~/.paradigm`, and per repository `~/.paradigm/projects/<repoId>/`. `machine` stays on this machine. The field is `home`, because notebook `scope` already names the content class.
  - The home comes from the record's own `home`, then `learning.default_home.<artifact>` in `.paradigm/config.yaml`, then the default. Project notebooks, decisions, wisdom, habits, overrides, classroom certifications and notebook refs default to `repo`. Verdicts, journals, global notebooks, nominations, debates, promotion decisions, mined provisional candidates and estimate actuals default to `user`. Hook timings, liveness, team funnel and compliance history default to `machine`.
  - A write that would put user or machine data under the repository root throws, and so does repo data outside it.
  - Readers combine the repo and user copies. On the same id the repo copy wins. An older row with no `home` and no author counts under the home it was read from, as a separate legacy population.
  - A folder that is your home directory, or is not in a git repository, has no repo home. Its records go to the user home. **Behaviour change in a project without git:** records that default to the repo home now land in the user home. Rows already in `.paradigm/` are still read.
  - The repo id is the `.gnomon/project.yaml` `repoId`, else a hash of the real path of the main checkout. Every linked worktree shares its main checkout's id. The root commit is never used, because template repositories and forks share one.
  - The machine home is the OS state directory: `~/Library/Application Support/paradigm/state/<repoId>` on macOS, `$XDG_STATE_HOME/paradigm/<repoId>` (or `~/.local/state`) on Linux, `%LOCALAPPDATA%\paradigm\state\<repoId>` on Windows. `PARADIGM_LEARNING_HOME` overrides it.
  - Authors are `$PARADIGM_AUTHOR`, else `ue:` plus 12 hex characters of the hashed, lowercased git email, else a hash of the OS username. A raw email or username is never stored.
  - **Older repo logs are frozen, still read.** Verdicts, nominations, debates, promotion decisions, mined provisional candidates and estimate actuals in `.paradigm/events/` stay tracked and readable. New rows go to the user home.
  - `paradigm internal learn-path <artifact>` prints where a store's rows go. The hooks call it and cache the answer in `.paradigm/.sessions/learn-paths`. Team funnel, overrides, compliance history, the hook timing ring, the liveness probes, the override command and the symphony relay's forwarded nominations are written through it. The relay used to write them to a path nothing read.
  - Promotion follows the journal. A lesson taught with `transferable: false` becomes a repo notebook, and its certification and promotion-decision row go to the repo too. Before, every promotion went to the global notebook.
  - Verdicts are written to the user home with an author. Postflight skips a teammate's verdict in the repository when the row names a different author.
  - Every calibration rate names its population (repo, user, machine or legacy-prior) and is computed per home: `paradigm calibrate`, the planner's token estimate (`estimatedTokens.population`), nomination accept rates, the attention threshold, the ambient learn note, the postflight accept rate, graduation suggestions, the Neverland metrics (`aggregate.population`) and the doctor's repeat-failure rate. Legacy rows are used only as a labelled cold-start prior when a home has no data. The learned token table is written next to the actuals it is learned from, in the user home by default; the planner still reads an older repo copy when no user copy exists.
- **`/paradigm:teach` picks a home** (`#teach-home`, `#teach-command`). "For this repo" or "in this project" means repo; "for me", "everywhere" or "every project" means user. A repo symbol or path alone only suggests repo, and in a public repository teach asks instead of guessing. Otherwise it asks once: "This repo or just you?" The confirmation line always names the home. `paradigm_journal` record takes `home`, `home_source` and `taught_text`. Journal and notebook entries carry `home_source: explicit | inferred`, and at `/paradigm:class` sign-off you can confirm or flip each candidate's home (`paradigm_classroom` promote `home`, `homeConfirmed`). `paradigm teach --home repo|user [ids]` confirms inferred lessons in the repo notebooks, or moves them to your user notebooks.
- **`paradigm migrate learning-stores --scopes`** (`#migrate-learning-scopes`). A dry run by default. `--apply` copies your own rows to your user home, stamps the repo rows `migrated: true`, and restamps rows stamped with a plain OS username to your hashed author id. Authorless legacy verdicts are taken once, by whoever runs it, after a prompt. After `git init` it offers to move records written without git back to the repo. Running it twice changes nothing.
- **A commit guard for learning stores** (`#learning-commit-guard`). `paradigm hooks install` adds a git pre-commit hook that runs `paradigm internal learning-guard --staged`. It checks only learning stores and only what the commit adds. It refuses an added `home: user` or `home: machine` row, or a path from this machine. When `learning.visibility` is `public`, the default, it also refuses a human-taught entry whose home was only inferred, and asks you to confirm it with `paradigm teach --home repo`. It blocks only on a real refusal; a crash or an older CLI lets the commit through. `PARADIGM_OVERRIDE=learning-guard` lets one commit through, and the override is logged. `paradigm init` asks for the visibility once.
- **`paradigm doctor` counts per home** (`#doctor-handler`). A census line per store (repo, user and machine counts, legacy rows, last write, learn-path skips), whether the commit guard is installed, and possible conflicts (repo and user lessons on the same concept that may disagree). Nothing is resolved automatically.
- **The `paradigm://tool-annotations` resource** (`#tool-family`, `#paradigm-mcp`). The MCP server serves the per-op annotations of its `paradigm_<family>` tools as a JSON resource: `{ schema: "io.gnomon/op-annotations:v1", tools: { <family tool>: { <op>: { readOnlyHint?, destructiveHint?, idempotentHint?, openWorldHint? } } } }`. Each op carries only the hints its per-op tool declares; an op with none is left out and read as one that writes. It covers the family tools in the current `tools/list`. Gnomon uses it to split a family into one tool per op. It is a resource, not `_meta` on each tool, so `tools/list` stays the same size for every client.

### Changed
- **Family tool annotations are true for every op** (`#tool-family`). `destructiveHint` is `false` only when every op is read-only or declares itself non-destructive. An op that declares nothing counts as destructive, which is the MCP default, so `paradigm_compliance` and `paradigm_graduation` now report `destructiveHint: true`. A family reports `idempotentHint: true` only when all its ops do, and `openWorldHint` when any op does.
- **Commits no longer stage `.paradigm` files** (`#precommit-hooks`, `#session-markers-gitignore`). The pre-commit hooks no longer rebuild or `git add` scan-index.json, navigator.yaml and flow-index.json.
  - Gitignored as generated state: the indexes, manifest.consistency.json, session-breadcrumbs.prev.json, `lore/timeline.yaml`, and the generated protocols, personas, curriculum, scenarios and university `index.yaml`.
  - Gitignored as machine-only telemetry: the `compliance-history`, `team-funnel`, `postflight-liveness` and `settlement-liveness` event logs, and the hook-timings trim files.
  - Learning records (verdicts, overrides, debates, nominations, promotion decisions, the event stream and its cursor) and `history/` stay committed.
  - `paradigm sync` untracks these files and any committed session markers, in `.paradigm/` and in nested `.paradigm/` folders (`git rm --cached`; the files stay on disk). Run `paradigm sync` once and commit the removal.
  - **Teammates:** before pulling that commit, run `paradigm sync` (with this version) or discard your local copies of the untracked logs. Otherwise git refuses the pull, because it would delete files you changed locally.

### Fixed
- **The Stop hook judges the session's own edits** (`#touched-files-ledger`, `#paradigm-hooks`). The PostToolUse hook (Write, Edit, MultiEdit and NotebookEdit) records each edited file in `.paradigm/.sessions/<session_id>.touched`. The Stop hook blocks only on those files. Other changed files (Bash edits, other sessions, other worktrees) are listed as an advisory.
  - A session with no record of its edits (it edited only through Bash, or the postwrite hook is not registered) is judged on the files changed since it started. When the start is unknown, the whole tree is judged.
  - Without a session id the whole tree is judged, as before.
  - `paradigm hooks install --claude-code` registers the postwrite hook with the `Write|Edit|MultiEdit|NotebookEdit` matcher and upgrades older entries in place. The old `Edit,Write` matcher never fired.
- **One block per problem** (`#stop-loop-guard`). After one block, the same set of problems is advisory on the retry and, with a session id, on later turns of that session. A changed set blocks again. Without a session id, a later turn blocks again, so one session never silences another.
- **The project root is found reliably** (`#paradigm-resolve`). The root is `$CLAUDE_PROJECT_DIR`, then the main checkout (from `git rev-parse --git-common-dir`), then the current folder. A linked worktree the session did not start in is judged at the project root. A Paradigm project in a subfolder of its repository is found and judged on `git diff --relative`. Windows backslash paths from Claude Code are normalised. Cursor still takes its first workspace root.
- **Delegation is credited per session** (`#delegation-hook`, `#team-invocation-gates`). A credited delegation with a session id writes only that session's marker at the project root, and it lasts for the session. The shared marker is written only without a session id, and it and `paradigm solo` keep the 4h window. The team and prompt reminders fire once per session. They now recommend delegating to a team agent with the Agent tool; `paradigm_orchestrate_inline` does not satisfy the gate. Agents in `~/.claude/agents` count as team agents, matched by name.
- **A fresh clone rebuilds its indexes** (`#IndexCommand`, `#hook-health-warning`). SessionStart runs `paradigm index` in the background when scan-index.json or navigator.yaml is missing. `paradigm index` also rebuilds the generated YAML indexes.

### Security
- **Agents run through the Anthropic API ask before running shell commands, and their file tools stay in the project** (`#claude-provider`, `#command-consent`, `^command-execution-consent`; affects 8.0.4 and earlier). This fix was prepared as 8.0.5, which was never published to npm, so 8.1.0 is the first release that carries it. With `ANTHROPIC_API_KEY` set, `paradigm team spawn`, `paradigm team orchestrate` and background orchestrations could run any shell command without asking, and read or write files anywhere on your disk. Now `run_command` asks you once at the terminal and saves your answer in `~/.paradigm/config.yaml` for your user account only; a project's config can't turn it on. Until you answer, background, MCP, piped and CI runs don't offer it. File tools are confined to the run's working directory, and files that would run commands later (`.git`, hook and editor config, CI config, install scripts and others) are refused. Commands run without your tokens and keys in their environment, and every command is logged outside the repo. If you use Paradigm agents with an API key, upgrade. The full list is in the 8.0.5 notes below.
- **Destructive tools in Gnomon have extra safeguards** (`#local-tool-broker`, `#always-rules`, `#prefix-policy`, `#local-result-policy`). A card for a destructive tool is marked irreversible: allowing it always takes a fresh Touch ID or password, never a cached unlock or a standing grant. An Always rule for a destructive tool can only come from that fresh answer, never from voice, the CLI or a standing grant. It never expires on its own, matches only that destructive tool, and passes at most 3 calls per session per minute and 30 per rule per day; past that, the call gets a card again. A destructive shell program (and one that overwrites files) is never offered as a command-prefix rule. Once a turn carries a tool result you sent to the model, or a skill's text, destructive rules pass nothing the model asks for in that session, so text from a tool can't steer a destructive call through a rule. "/" runs you start yourself are not affected.
- **A destructive Always needs helper 1.10.0** (`#gnomon-helper`). The helper signs the destructive rule's decision row. Gnomon offers "Always" on a destructive card only when the running helper is 1.10.0 or newer; with an older helper the card offers Allow and Deny only. The helper ships inside the signed `Gnomon.app`.

### Known limitations
- **Loops stay off in release builds.** The refusal now reads "Loops are off in this release while they are finished." Messages that promised other features "in 8.1" (LAN endpoints for local models, write checks, auto-land, Claude in loops, sentinel triggers) now say they are not in this release yet.
- Gnomon's repo id does not yet follow linked worktrees, while Paradigm's learning homes key on the main checkout. The two agree for a plain checkout.
- Gnomon runs on Apple silicon Macs only.

### Packages
- `@a-company/paradigm` 8.1.0, plugin 8.1.0, `@a-company/paradigm-mcp` 8.1.0 (private, bundled)
- `@a-company/gnomon` 8.1.0 and `@a-company/gnomon-darwin-arm64` 8.1.0
- Gnomon helper 1.10.0 (inside `Gnomon.app`)
- Unchanged: `@a-company/sentinel` 3.9.1, `@a-company/university` 7.0.0, Conductor 0.5.2

## [8.0.5] — 2026-10-28 (not published)

**Agents run through the Anthropic API ask before running commands, and stay in the project.** With `ANTHROPIC_API_KEY` set, the agents `paradigm team spawn`, `paradigm team orchestrate` and background orchestrations start could run any shell command without asking, and read or write files anywhere on your disk. Now `run_command` asks you once and remembers your answer for your user account only, and file tools are confined to the run's working directory. Files that would run commands later are refused. If you use Paradigm agents with an API key, upgrade. Gnomon is unchanged at 8.0.2.

### Security
- **Agents run through the Anthropic API ask before running shell commands, and their file tools stay in the project** (`#claude-provider`, `#command-consent`, `^command-execution-consent`; found by Aegis; affects 8.0.4 and earlier). When `ANTHROPIC_API_KEY` is set, `paradigm team spawn`, `paradigm team orchestrate` and background orchestrations use the API provider, which gave the model a `run_command` tool that ran any shell command with no approval, in any folder it named. Its `read_file` and `write_file` accepted absolute paths, so it could read `~/.ssh` or edit your shell startup files. What the model asks for can be steered by the task text, by repo files it reads and by the repo's agent definitions.
  - `run_command` stays on by default, but the first time an agent uses it, Paradigm asks once at the terminal: `Paradigm agents can run shell commands on your machine with your permissions. Keep this on? [y/N]`, and saves the answer as `agent-provider.allow-commands` in `~/.paradigm/config.yaml`. The setting is per user and is never read from a project's config, so a cloned repo can't turn it on. It is ignored if the file resolves inside the project, belongs to another user or can be written by others, and it is saved with mode 0600. Your home folder comes from your account, not `$HOME`.
  - The question shows the command and folder escaped and cut to 500 characters, reads your answer from `/dev/tty`, and holds agent output until you answer, so model text can't draw a fake question.
  - Until you answer, background, orchestrated, MCP, piped and CI runs don't offer `run_command` to the model. If you answered no, it isn't offered at all. Whether it is offered is fixed when the run starts, so changing the setting mid-run can't turn it on.
  - `--allow-commands` and `--no-allow-commands` on `team spawn` and `team orchestrate` decide for one run and are not saved.
  - `read_file`, `write_file`, `search_files` and the `run_command` folder must resolve, symlinks followed, inside the run's working directory; anything else, including UNC and device paths, is refused. An agent can't run with `/`, your home folder or anything above it as its working directory.
  - `write_file` also refuses files that would run commands later, even while commands are off: `.git` (and `.hg`, `.svn`) at any depth, editor, hook and env configuration at any depth (`.claude`, `.mcp.json`, `.vscode`, `.husky`, `.envrc`, `.npmrc`, `.pnpmfile.cjs` and others), CI configuration at the project root (`.github`, `.gitlab-ci.yml` and others), all of `.paradigm`, folders that would look like a bare git repository, and new or changed install scripts in `package.json`, `package.yaml` or `package.json5`. Names are compared the way macOS and Windows compare them (case folding, ignored invisible characters), and symlinked and hard-linked targets are refused. Edits to `package.json`, `portal.yaml`, `CLAUDE.md`, `.gitmodules` and `.gitattributes` are allowed and listed at the end of the run for you to review. Once you turn commands on, this list no longer limits anything, because a command can write those files itself.
  - Commands run without your secrets: variables named like tokens, secrets, passwords, cookies, API or access keys, and cloud credentials (`ANTHROPIC_API_KEY`, `GITHUB_TOKEN`, `AWS_*`, `TF_VAR_*` and so on), and any variable whose value holds a URL with a password, are removed. This is a safety net, not a sandbox: a command can still read credential files. Commands get no stdin. Each command runs in its own process group (its process tree on Windows), which is killed on timeout and when Paradigm exits; a command that calls `setsid` can escape it. Agent text streamed to your terminal has escape sequences removed.
  - Every `run_command`, run or refused, is recorded in `~/.paradigm/logs/<project-hash>/agent-commands.jsonl` (mode 0600, outside the repo) with the command (cut to 4 KB, full length kept), folder, exit code and time. Environment values are never recorded.

## [8.0.4] — 2026-10-28

**A security fix, and the plugin works in pnpm repos.** Aspect drift, `paradigm tutorial`, flow validation and Conductor could run commands hidden in a cloned repo's file names or config, because they built shell strings from repo content or model input. Every one of those calls now runs without a shell. If you run Paradigm on repos you did not write, upgrade. The Claude Code plugin's MCP server and hooks now start in repos whose `devEngines` require pnpm, and Cid, doctor and the Stop hook share one honest `.purpose` coverage rule. Gnomon is unchanged at 8.0.2.

### Security
- **Aspect drift no longer runs commands hidden in file names** (`#aspect-graph`, `#aspect-fingerprint`, `#safe-git`; found by Aegis; affects 8.0.3 and earlier). Drift built a shell string from an anchor path taken from a `.purpose` file: ``git diff <commit>..HEAD -- "<path>"``. Double quotes do not stop `$(…)` or backticks, so a cloned repo with a file named like `a$(cmd).ts`, anchored in a `.purpose` file, ran `cmd` as soon as anyone ran aspect drift (`paradigm_aspect` drift over MCP, or `paradigm drift`). The rename lookup (`git log --follow -- "<path>"`) had the same flaw. Both now run git with an argument list and no shell (`execFileSync`), with `--no-ext-diff --no-textconv` and `--` before the path. The stored commit id is checked against `^[0-9a-f]{7,64}$`; any other value is refused and the anchor falls through to the next drift layer. If you run drift on repos you did not write, upgrade.
- **The same class of bug is fixed everywhere else it could be reached** (`#flow-validator`, `#lore-storage`, `#fallback-grep`, `#background-orchestrator`, `ReviewCommand`). A sweep of every package for `exec`/`execSync`/`spawn` given a built command string found these, and each now uses an argument list:
  - `paradigm flow validate` with implementation checks grepped for flow step symbols from `flows.yaml` or `.purpose` inside a shell string, so a symbol such as `#x$(cmd)` ran `cmd`. Source matches are now fixed-string, which also fixes `$flow` symbols that the shell used to expand to nothing.
  - `paradigm_ripple`'s fallback search put the model-supplied symbol into a shell string (the escaping missed `"` and backticks).
  - Lore symbol validation and flow discovery ran `find "<project path>"` through a shell.
  - The macOS desktop notification for background orchestrations spliced the task text into AppleScript source, where a `"` could reach `do shell script`. The text is now passed as a run argument.
  - `paradigm review --pr` passed its value through a shell; it is now one `gh` argument and must not start with `-`.
  - Hardening with no reachable input: `bash -n` syntax checks in `paradigm hooks install`, and the Conductor `ps` and `osascript` calls (the script is constant and the pid is the process's own).
- **`paradigm tutorial check` and `next` no longer run commands from the repo** (`#tutorial-command`; found by Aegis). A `command-success` checkpoint ran the `command` text from `.paradigm/tutorial/curriculum.yaml` through a shell, so a cloned repo could run anything when you checked a tutorial step. The text is now only a lookup key: `paradigm status` and `paradigm dream aggregate` map to built-in arguments for the same CLI, run without a shell. Any other command fails the checkpoint and is not run.
- **Conductor can no longer be made to run AppleScript through a project path** (`#terminal-launcher`). The terminal launcher put the project path (shell-quoted, but not AppleScript-quoted) inside `do script "…"` and `write text "…"`, so a folder name containing `"` could reach `do shell script`. Every value placed in AppleScript, including the window and session ids used to close terminals, is now escaped as an AppleScript string.
- **Smaller hardening from the same review** (`#safe-git`, `#flow-validator`, `#lore-storage`, `#github-provider`, `#portal-compliance`, `#claude-cli-provider`, `#background-orchestrator`, `#drift-command`):
  - Drift's git calls use `--literal-pathspecs`, so an anchor path such as `:(glob)**` or `*.ts` names only that file. A path starting with `-` was already safe after `--`; a test now covers it.
  - Flow validation escapes signal names before using them as grep patterns, times out grep and find after 10 seconds, and passes an absolute project path to find. Lore symbol validation does the same, and it now imports `execFileSync` at the top level. It used `require` inside the ES module build, which can fail there and leave the check silently empty.
  - GitHub task sync accepts only an issue number, `owner/repo#N` or a github.com issue URL as an issue reference, so a reference stored in a task file can't pass an option to `gh`.
  - Portal compliance passes gate patterns to rg and grep after `-e`, with the project root after `--`.
  - The Claude CLI provider puts `--` before the prompt, so a prompt starting with `-` is not read as a flag.
  - A missing `osascript` or `notify-send` no longer crashes a background orchestration's notification.
  - `paradigm hooks install` writes its syntax-check script into a fresh private temp folder.
  - `paradigm drift` heals only a real `.purpose` file inside the project, and reports an anchor whose path leaves the project as missing. Both paths come from the aspect graph database.
  - `paradigm tutorial` reads step files only from `.paradigm/tutorial`, and a `file-exists` checkpoint counts only paths inside the project (symlinks followed), so `curriculum.yaml` can't make the tutorial print a file from elsewhere on your disk. Tutorial text from the repo (step files, titles, descriptions) is printed with terminal control characters removed, so it can't send escape sequences to your terminal.
  - The Cursor CLI provider passes `-p -- <prompt>` (Cursor's `-p` is a boolean flag), so a prompt starting with `-` is not read as an option.
  - Conductor's AppleScript escaping is now also tested against curly quotes, line and paragraph separators and `«data …»` inside a value; all stay data. The terminal launcher is Conductor's only AppleScript code.

### Added
- **`paradigm purpose coverage <dirs...>`** (`#purpose-coverage-command`, `#purpose-coverage`). Reports whether each folder is covered by its own `.purpose` or by a parent `.purpose` that documents it, using the rule Cid, doctor and the Stop hook now share. `--queue` files the uncovered folders as one `purpose-coverage` task, and `--require-own` counts only a folder's own `.purpose`. The Stop hook calls it once per run.
- **`{ respectGitignore: true }` for `findPurposeFiles` and `getAllPurposeFiles`** (`#aggregator`). An opt-in purpose-core option that skips gitignored folders (and `release/` by name outside a git checkout). It is off by default; `paradigm purpose validate`, doctor and the symbol index turn it on.

### Changed
- **Doctor and the Stop hook use the same coverage rule as Cid** (`#purpose-coverage`, `#context-audit`, `#stop-hook-purpose-coverage`, `#purpose-coverage-command`). A folder counts as covered by its own `.purpose`, or by a parent `.purpose` that documents it; placeholder stubs never count. **Your coverage numbers may drop**: `paradigm doctor` used to count any parent `.purpose`, stub or not, and the Stop hook's Check 2 used to pass any folder with a `.purpose` somewhere above it. Now the Stop hook's Check 2 also lists folders that only a stub or an unrelated parent `.purpose` covers. The hook asks the new `paradigm purpose coverage <dirs...>` command once per run (about 150 ms). If your CLI is too old to answer, the hook keeps the old rule.
- **`PARADIGM_AUTO_FIX=1` no longer writes `.purpose` stubs** (`#stop-hook-purpose-coverage`, `#purpose-coverage-queue`). The Stop hook used to write a TODO `.purpose` declaring `components: <folder name>` for each uncovered folder, and for each folder matching a `purpose-required` pattern. Now it files those folders as one `purpose-coverage` task, the same task Cid's debrief creates, and an open task is never duplicated. That task is the only record of a coverage gap: neither Cid nor the Stop hook writes coverage gaps into `.paradigm/.pending-review`, which the Stop hook clears every turn. It still names the folders and the task in the block message, so with auto-fix on, these gaps now block until they are documented. `paradigm purpose coverage` gains `--queue` and `--require-own` for this.

### Fixed
- **The plugin's MCP server and hooks work in repos that require pnpm** (`#paradigm-mcp-launch`). npm 11 applies the nearest `package.json`'s `devEngines` to `npx`, so in a repo with `devEngines.packageManager` set to pnpm and `onFail: "error"`, the plugin's `npx --package=@a-company/paradigm paradigm-mcp` exited with `EBADDEVENGINES` (the server showed as `CONNECTION_CLOSED`), and the hooks' `npx --no-install paradigm` failed silently (Stop reported the CLI as missing, pre-commit skipped the index rebuild).
  - The MCP server now starts through `plugins/paradigm/scripts/paradigm-mcp-launch.cjs`. It uses the `@a-company/paradigm` package found the same way the hooks find the `paradigm` CLI: the project root's own `node_modules` first (never a parent folder's, never a copy committed to git, and only a real `@a-company/paradigm` package), so a project that pins Paradigm gets its version, then `paradigm-mcp` on `PATH`. Otherwise `npx --prefer-offline`, pinned to the plugin's version and run from a private folder of its own in the system temp directory (its `package.json` stops npm from reaching a project's `devEngines`), only locates or fetches the package. It names node, the launcher and the shell npm uses by absolute path, so nothing planted in a parent folder's `node_modules/.bin` can stand in for them, and only the fetched package is accepted. When the system temp directory is shared (Linux `/tmp`), that folder lives in the per-user cache (`$XDG_CACHE_HOME/paradigm` or `~/.cache/paradigm`) instead. If that fails, the MCP log says why. The launcher starts the server itself, in the project, with its own environment. A version that differs from the plugin's is reported in the MCP log. If the project argument is missing or unexpanded, the launcher uses `CLAUDE_PROJECT_DIR`, then the current directory, and says so. `npx --prefix` was not used: it also moves npm's global prefix and global config, so a global install and the global `npmrc` would be ignored.
  - The Stop and pre-commit hooks (`paradigm-common.sh`, both pre-commit hooks, and the copies `paradigm hooks install` writes) find the CLI through one shared script, `paradigm-resolve.sh`: the project root's own `@a-company/paradigm` (its own `paradigm` entry, never a copy committed to git), then `paradigm` on `PATH`. The hooks no longer fall back to `npx`. The pre-commit hooks look in the project root, not the subdirectory `git commit` runs in. `paradigm-skill-used.sh` stays PATH-only (Aegis L3).
  - The git `post-commit` and `pre-push` hooks (`paradigm hooks install`) ran `npx paradigm …`, which without a terminal could install and run the unrelated public `paradigm` package. They now find the CLI the same way (hook version 3). `paradigm hooks install` upgrades an older Paradigm-written hook without `--force` and keeps the previous file as `<hook>.paradigm-v<N>.bak`; hooks Paradigm did not write are never touched. `paradigm doctor` and `paradigm hooks status` report outdated ones.
  - Windows: the hook scripts, plugin `.cjs` scripts and the generated hook module are pinned to LF line endings (a CRLF checkout broke bash), and `paradigm hooks install` no longer aborts when no usable `bash` is on `PATH` (it skips the syntax check, as it already did when bash could not run at all). A new workflow runs the launcher, hook, install and doctor suites on Windows (hooks through Git Bash) and Linux, plus a real-npm end-to-end launch.
  - The Stop hook's memory nudge and the learning-stores census now use Claude Code's real project key for `~/.claude/projects/<key>/memory` (every character other than a letter or digit becomes `-`, e.g. `C--Users-me-repo` on Windows). The hook replaced only `/` and the census only `/` and `.`, so on Windows (and for paths with `_`, spaces or dots) they looked in a folder that does not exist and the nudge never fired.
  - The Cursor plugin's MCP launch is unchanged: Cursor support is being deprecated.
- **Cid's debrief no longer writes placeholder `.purpose` stubs or invents generic symbols** (`#captain`, `#purpose-coverage`, T-2026-10-27-003). The debrief used to write a TODO `.purpose` declaring `components: <folder name>` into every touched folder without one of its own. That made symbols such as `#cli`, `#core`, `#ui` and `#test` that collide across packages, failed Gnomon's symbol-drift test, and counted itself as coverage. Now a folder counts as covered when its own `.purpose`, or a parent `.purpose` that names its files or paths, documents it. Placeholder stubs (Cid's old header, the stop hook's auto-fix stub, TODO-only descriptions) never count. The debrief writes nothing into your working tree: folders that really are undocumented go into one `purpose-coverage` task, and nothing else. The report adds `uncoveredDirs`, `coverageTaskId` and `placeholderPurposes`; `coverageAdded` is always empty, and the before and after scores are the same real score. Cid's brief uses the same coverage rule.
- **Cid's queue entries no longer trip the Stop hook's freshness check** (`#stop-hook-purpose-coverage`). Check 5 read every line of `.paradigm/.pending-review` as a file path, so a JSON entry from Cid's debrief (it still queues new-symbol areas there) could flag the root `.purpose` as not updated. It now skips those lines.
- **`paradigm purpose validate` and `paradigm doctor` skip build and release output** (`#purpose-validate-command`, `#context-audit`, `#aggregator`). Gitignored folders, such as the `packages/gnomon/release/Gnomon.app` copy of a `.purpose`, are no longer validated or counted as source. Outside a git checkout, `release/` is skipped by name. `findPurposeFiles` and `getAllPurposeFiles` in purpose-core take a new `{ respectGitignore: true }` option for this; it is off by default.
- **The symbol index skips build and release output too** (`#aggregator`, `#live-index`). Reindex, the live MCP index, `paradigm_purpose` validate and symbol rename now skip gitignored folders. Before, the `packages/gnomon/release/Gnomon.app` copy of a `.purpose` was indexed, and because it sits deeper than the original it won duplicate-symbol resolution.

## [8.0.3] — 2026-10-24

**A clean `npm audit` for anyone installing Paradigm.** 8.0.2 listed packages it bundles into its own build (`@a-company/premise-core`, `@a-company/university-core`, `@a-company/portal-core`) as runtime dependencies with `"*"`, so npm installed old published copies that nothing loads, and those pulled zod 3 back into every user's audit. Gnomon is unchanged at 8.0.2.

### Fixed
- **Bundled packages are no longer runtime dependencies** (`#paradigm-cli`). They move to `devDependencies`. The only `@a-company` runtime dependencies left are `@a-company/gnomon` (the `gnomon` command) and `@a-company/warpline`, which is loaded from `node_modules` at runtime.
- **No `"*"` ranges on the runtime chain.** paradigm now needs `@a-company/warpline ^0.2.2`, warpline needs `@a-company/premise-core ^3.12.0`, and premise-core needs `@a-company/purpose-core ^3.7.0` and `@a-company/portal-core ^3.5.0`, all on zod 4. A stale published version can no longer satisfy them. `tests/runtime-deps.test.ts` fails if a bundled package returns as a runtime dependency or a `"*"` range comes back.

## [8.0.2] — 2026-10-24

**Gnomon 8.0 for testers, with loops switched off for this round.** 8.0.1 is skipped too: it reached only the Claude Code plugin, as a partial build for a few hours on 2026-10-24, and was never published to npm. 8.0.2 is the first npm release of 8.0, and its new version makes every plugin install refresh. 8.0.0 is skipped: `@a-company/paradigm@8.0.0` was published from the wrong checkout on 2026-10-22 and unpublished, and npm never reuses a version, so the real 8.0 ships as 8.0.2. Everything in the 8.0.0 notes below applies to 8.0.2. The 8.0.0 entry stays in this file as the feature list.

### Changed
- **Loops are off in release builds** (`#loops-gate`, TD-2026-10-24-447, G-LOOP-29). The signed Gnomon.app bundles no Paradigm CLI, so builtin loop checks (flow-check, purpose-validate, drift, reindex, ripple) could only end in `error`. Until the builtins ship inside Gnomon (8.1, T-2026-10-22-016), the kernel builds no loop registry, runner, timers or watchers in a release build, and every `request.loop.*`, `loop.request` and `gnomon loop *` is refused with "Loops are off in this build. They arrive in Gnomon 8.1." `GNOMON_LOOPS` can never turn them on in a release build. Existing loop files and log rows stay on disk, untouched and inert. The desk hides the loops word, shows one line in the Loops view and hides stale loop cards.
- **The release script refuses a kernel that isn't a release build.** `release-darwin.mjs` checks the staged kernel and the assembled app, and fails unless the kernel's pins are release mode and loops are off.

### Added
- **`gnomon economy stats`** (`#turn-economy`). A read-only per-turn view of model calls, exploration before the first edit, context size per call, cache-read share and subagent tokens by model. It is derived from the verified log and adds no new row kinds. It is the baseline for the orchestration work after 8.0.
- **`paradigm learn routing --backfill`** (`#routing-backfill`). Writes `.paradigm/learned/routing.json` from git history: counts per area of fixes and reverts, tagged history-only with a frozen cutoff. It is a risk-ordering prior, not a clean/unclean outcome count.

### Fixed
- **The Stop hook no longer warns "without orchestration" when you did delegate** (`#orchestration-marker`, `#delegation-hook`, TD-2026-10-24-893). Before, only a settlement or debrief satisfied the orchestration check, and the Stop hook deleted the marker at the end of every turn. Now a Paradigm agent (`paradigm:*`, or one defined in `.claude/agents/`) that returns a result through the Agent tool satisfies it, and the marker lasts for the gate window (`PARADIGM_GATE_TTL_HOURS`, default 4h), like `paradigm solo`. Every delegation is logged to `team-funnel.jsonl`. The hint now says to delegate to a roster agent, run a debrief, or declare `paradigm solo`.
- **Paradigm and Warpline state inside a package is no longer counted as source** (`#paradigm-common`). Hook checks skipped `.paradigm/` and `.warpline/` only at the repo root, so files such as `packages/x/.paradigm/events/*.jsonl` raised the change size and triggered false orchestration warnings.
- **The Stop hook no longer blocks every reply forever when a violation can't be fixed inside the turn** (`#stop-loop-guard`). Claude Code's `stop_hook_active` (and Cursor's `loop_count`) is now read. When the agent's fix attempt leaves the same violations (numbers inside a message are ignored), or after three blocks in a row, the hook prints the violations, ends the turn and logs `stop-block-unresolved` to `team-funnel.jsonl`. The next turn is checked and blocked again as usual. `PARADIGM_OVERRIDE` works as before.
- **Gnomon never starts git auto-maintenance in your checkout** (`#loop-git`). Kernel git calls now pass `maintenance.auto=false`, so no background job writes `.git/objects/maintenance.lock` in your repo.


**Gnomon, the Paradigm 8.0 kernel, ships as a signed Mac app installed through npm.** `npm i -g @a-company/paradigm`, then `gnomon`, opens first-run setup. After two Touch ID (or password) prompts you reach the desk. You don't build or sign anything, and your own Node version doesn't matter. Gnomon is one daemon per user. It owns your sessions, your identity, a hash-chained log, the approvals and a localhost GUI, and it drives Claude Code as a sandboxed headless backend on your own subscription (decision TD-2026-10-21-758). 8.0 runs on Apple silicon Macs only (TD-2026-10-22-310). The Paradigm CLI and MCP server also get the read-only command guarantee and hook fixes that were prepared as 7.15.2, plus a typecheck to zero that turned up live bugs.

### Added
- **Zero-build install** (`#gnomon-wrapper`, `#gnomon-kernel`). `@a-company/paradigm` adds a `gnomon` command. It installs `Gnomon.app` from the `@a-company/gnomon-darwin-arm64` platform package into `/Applications`, or `~/Applications` when `/Applications` isn't writable. The app is Developer ID signed and notarized, and it bundles a pinned Node, the kernel with the GUI embedded, `GnomonHelper.app` and `GnomonVoiceIO.app`. `gnomon` alone opens the app. `gnomon <args>` runs the kernel CLI through the app's wrapper, never through system Node. Upgrades swap the app only after the new one verifies, and your identity is kept.
- **The kernel** (`#gnomon-kernel`, `#kernel-log`, `#supervisor`). One daemon per user (`gnomon up`, `gnomon daemon status|stop`). Every session, approval and grant is recorded in one hash-chained kernel log. `gnomon log`, `gnomon replay` and `gnomon trace` give you a read-only audit timeline, with optional raw capture per project. A budget meter tracks usage across sessions; it measures and does not enforce (P8-D92). When the kernel updates itself, it offers an upgrade card and resumes your sessions afterwards.
- **Identity in the Secure Enclave** (`#identity`, `#gnomon-helper`). `gnomon identity init` creates a root key and an approvals key on this Mac's Secure Enclave. Every signature asks for Touch ID, or your login password when Touch ID isn't available. Approving a decision card takes one presence check. `gnomon identity` supports rotation and purging old keys.
- **The decision stack** (`#approval-broker`, `#always-rules`, `#standing-grant`). Tool requests from sessions arrive as decision cards, and you sign each answer. "Always allow" rules are derived from rows the kernel signed, can be scoped to a command prefix, and are listed and revoked with `gnomon rules list|revoke`. A daily standing grant ("Make it standing") notifies you instead of asking. In auto-edits mode, Bash commands that are provably read-only (read-only git subcommands included) run without a card.
- **Sessions in a sandbox** (`#session-runner`, `#claude-adapter`, `#session-sandbox`). Claude Code runs as a headless `claude -p` backend under a default-deny macOS `sandbox-exec` profile. The profile denies `~/.gnomon`, `~/.ssh`, `~/.aws` and other credential stores, and only Claude's transcripts can be written under `~/.claude/projects`. New sessions have a model picker. You can re-pin the `claude` binary from the GUI with one Touch ID prompt and a signer check. A root-config switch sets whose hooks run in sessions: `audited` (the default: your user hooks run, and each repo hook needs your approval on a gate-class card), `all`, `user-only` or `none`.
- **The GUI** (`#gui`, `#web-endpoint`). A shell served on localhost, papercraft by day and phosphor by night. The desk shows named sessions with one hue per project. Mods can make offers, which appear as a slip under the reply that made them. Notices share one toast style. Settings holds identity, voice and the session model. The UI now follows the Gnomon design system (`.atelier/systems/gnomon/`): four text sizes, 24px keys, one chip style.
- **Voice, on device** (`#gnomon-voice`, `#gnomon-voice-io`). Speech recognition and speech synthesis run locally (sherpa-onnx). Models are hash-pinned and come from upstream, with a mirror as fallback. There are four ways to speak:
  - **Dictate** fills the composer, and only Enter sends.
  - **Talk** is two-way table talk: replies are spoken aloud, with clickable reply options.
  - **Send word** sends when you say a word you trained in a guided dialog.
  - **Pieces** sends in spoken pieces.

  Send word and Pieces ask you to acknowledge the risk first, and the kernel records that acknowledgement. You can enrol and forget your voice for speaker checks.
- **Unverified speech is marked, not dropped** (`#gnomon-voice`). In Dictate, speech that isn't recognised as you still fills the draft, marked "unverified voice". Talk, Send word and Pieces, which send without a key, still require a speaker match. If a sent turn contains unverified words, Claude asks before making edits. Other people's speech is never stored in the permanent log; only its hash is.
- **Mods** (`#mod-host`, `#mod-cli`, `#workshop-mod`). Mods run out of process. `gnomon mod install|link|list|status|pause|start|uninstall` manages them, and linked folders can be pinned, paused and re-approved. First-party mods ship inside the app:
  - the **Workshop**, for building mods, with structured drawing and layout caps;
  - the **Ledger**, a context and budget meter;
  - **Paradigm Context**;
  - Desk mods for **Neurons** and **Constellation**.
- **`gnomon guide [<topic>]`**: how-to text compiled into the app, shown only when you ask for it.
- **Mika's design process ships with her, as skills** (`#designer-agent`, from 7.15.2). The bundled `designer.agent` owns `ui-build-protocol` and `design-options-protocol`. `a11y-audit` gains passes for contrast in every state, keyboard-only use and the thumb zone. Earlier drafts shipped these as behaviours, which agents never read at runtime.
- **Hook self-monitoring** (`#hook-monitor`, `#hook-health-warning`, `#doctor-hook-health`, from 7.15.2). Every plugin hook records its wall time and outcome in `.paradigm/events/hook-timings.jsonl`. A SessionStart line warns when a hook was killed or ran slow. `paradigm doctor` reports per-hook timings, repo traits that slow hooks down, and stale plugin caches.
- `paradigm notices` and `paradigm notices ack <id|all>`. `PARADIGM_NO_NOTICES=1` hides notices without writing anything.

### Changed
- **Read-only commands are read-only** (`#command-policy`, from 7.15.2). `status`, `doctor`, `ripple`, `integrity`, `purpose validate`, `portal validate`, `task ls|show`, `lore list|show` and `notices` make no filesystem writes and no network calls. Migration notices go to stderr, so `--json` stdout stays clean. Lore reads, in the CLI and the MCP server, no longer migrate legacy entries.
- **Hooks honour configured enforcement severities** (`#paradigm-common`, from 7.15.2). Before, every check ran at its hard-coded default whatever `.paradigm/config.yaml` said. **If your config differs from the defaults, checks will now block, warn or stay off as configured.**
- **Hook session markers are gitignored** (`#session-markers-gitignore`, from 7.15.2). `paradigm init` and `paradigm sync` write a managed block to `.paradigm/.gitignore`.
- CI runs `npm run typecheck` across `paradigm`, `paradigm-mcp`, `sentinel` and `gnomon`. The script used to print `tsc` help and exit, so nothing was checked.

### Fixed
- **Typecheck to zero exposed live bugs** (`#paradigm-mcp`). The type errors went from 335 to 0 in `paradigm` and from 150 to 0 in `paradigm-mcp`, and fixing them fixed these:
  - every `paradigm_platform` tool threw, because it read `ctx.projectDir`, which was always undefined;
  - Sentinel seed patterns were never loaded;
  - persona Sentinel validation read a missing field, and now keeps the latest event per step;
  - `paradigm_captain` read `r.file` instead of `r.filePath`;
  - tag suggestions dropped their description.
- **The Stop hook finishes in about 1 s instead of hitting its 30 s timeout** (`#stop-hook`, from 7.15.2). Before, it timed out in repos with agent worktrees, so its checks never actually enforced anything. No hook leaves a child holding Claude Code's pipe, and the pre-commit hook no longer downloads the unrelated public `paradigm` package.
- **Portal gate scan** (`#portal-compliance`). It skips agent worktrees, build copies and Markdown. Gates declared in a nested `portal.yaml`, in a `.purpose` `gates:` mapping or on a `^gate:` line now count as declared. `file.md#^block-id` is no longer read as a gate.
- **Sentinel and Platform UI** (`#IncidentsTab`, `#SidebarNav`). Incidents get detail and resolve flows, confirmation, pending and failure states, and a filtered-empty state. Muted text and symbol chips meet WCAG AA in both themes. The sidebar fits short viewports.
- Project-level installs register the SessionStart hook-health warning (`#paradigm-hooks`).

### Security
- **Ids never build a path outside their store** (from 7.15.2). A crafted id such as `L-…/../../x` could make `paradigm lore show` print a file outside the project. Ids containing a separator, a dot or `..` are now refused wherever an id becomes a path: lore, tasks and `paradigm override`.
- **Every Gnomon binary is pinned to the exact release build.** The kernel compiles in the sha256 of the helper and voice binaries, so a validly signed but different build is still refused. The app is checked with `codesign` before every launch; one that fails is moved aside and reinstalled. Before running, the wrapper re-hashes Node and the kernel and applies an environment allow-list, so `NODE_OPTIONS` and `GNOMON_*` from your shell never reach the kernel.
- **The `gnomon` command in paradigm** resolves Gnomon only inside its own `node_modules`. Packages planted elsewhere and `NODE_PATH` are refused.
- **Publishing gates.** `npm run publish:gnomon` refuses any app that isn't signed, notarized, stapled and a release build. The platform package has no scripts and no dependencies. CI never publishes Gnomon, and it refuses to publish paradigm until the matching Gnomon version is on npm.
- **Hook-health warnings reach the next session's context as hook names and numbers only.** No other text from the timing ring is passed on.
- **simple-git 4** (`#GitRouter`, `#OverviewHandler`, `#WarplineRouter`, `#GitHistoryLoader`). simple-git 3 had a critical advisory: its unsafe-operation guard could be bypassed (GHSA-jcxm-m3jx-f287 and related), which allowed command execution. paradigm and sentinel now require `simple-git ^4.0.2`, which also refuses abbreviated git options. Platform git, overview and Warpline refs routes and the Sentinel git loader behave as before, and new tests run each one against a real temporary repo.
- **The platform server's stage route refuses option-shaped paths** (`#GitRouter`). `POST /api/git/stage` accepted any value as a path and passed it to `git add` with no `--`, so a value such as `--chmod=+x` was read as an option. Paths must now be non-empty strings that don't start with `-`, and they reach git after `--`. The MCP SDK floor is now `^1.32.2` everywhere it is declared, so an install can't settle on an older, vulnerable copy.
- **zod 4** (`#config-schema-validator`, `#pack-schema`, `#zod-schemas`, `#yaml-validator`). zod before 4.6.6 could exhaust memory while validating oversized constrained collections (GHSA-mrhx-c7xc-m3w5). paradigm, paradigm-mcp, sentinel, university-core, purpose-core and premise-core now require `zod ^4.6.7`. Custom error messages for pack sections and MCP tool input are unchanged; zod's own default messages now use zod 4 wording. `@a-company/registry-client` still pulls in zod 3 through `@a-company/agent-format` until that package moves to zod 4.
- **uuid removed** (`#SentinelClient`, `#IncidentStorage`). Sentinel creates ids with `crypto.randomUUID()` (the Web Crypto global in the client SDK, so it still works in browsers). paradigm declared `uuid` without using it.
- **Transitive fixes from `npm audit fix`.** These include qs (DoS) and `@modelcontextprotocol/sdk` 1.32. Sentinel's express 4 moves to 4.22.3 so it picks up the fixed qs.
- **Dev tooling moved to vitest 5 and tsup 9 / esbuild 0.28** (not shipped to users). vitest 3/4 pulled in tinypool, which had a critical prototype-pollution gadget leading to remote code execution (GHSA-5gmw-xhrv-c9v3, GHSA-85c8-ppgw-ccpr), and `@vitest/mocker` had path-traversal and mock-injection advisories. Every workspace package now uses `vitest ^5.0.5`. esbuild before 0.28.1 let its dev server read arbitrary files on Windows (GHSA-g7r4-m6w7-qqqr): every package that builds with tsup now uses `tsup ^9.0.0` (esbuild 0.28), and `@a-company/gnomon-gui` uses `esbuild ^0.28.2`. tsup 9 needs Node 22.18+ or 24.11+ to build. The embedded Gnomon GUI bundle was rebuilt with esbuild 0.28; its pin moved, and the only change is declared class fields. The repo root declares tsup once and sets `engines.node` to `>=24.11.0` for contributors; published packages keep `>=24.0.0`, since users never build.

### Breaking
- **Node 24 or newer is required (Node 20 reached end of life in April 2026; Node 22 users must upgrade).** Every published package declares `engines.node >=24.0.0`, the Claude Code plugin's hooks and the MCP server run on your Node, and the Gnomon app still bundles its own pinned Node.
- **nevr.land support is removed** (`#agent-registry`). `paradigm agent install`, `paradigm agent search` and `paradigm agent publish` talked to the nevr.land registry, which Paradigm no longer supports, and they are gone, along with the `@a-company/registry-client` dependency. Bundled agents still install with `paradigm agent sync-global`, and your own with `paradigm agent create <id>`. No other commands, MCP tools or files were removed.
- On Apple silicon Macs, installing paradigm also downloads the zipped `Gnomon.app` (an optional dependency). Other platforms skip it.

### Known limitations
- **Apple silicon Macs with macOS 15 or later only.** On an Intel Mac, `gnomon` prints "Gnomon 8.0 runs on Apple silicon Macs; Intel support is planned." and exits 69. On Linux and Windows it prints one plain line and exits. Windows and Linux support are planned; the Paradigm CLI and MCP server work everywhere as before.
- **Local models are not in the app yet.** The kernel can run local-model sessions against OpenAI-compatible endpoints on loopback or your LAN, through a root-signed, pinned `gnomon-local` runner. That runner isn't bundled in 8.0.
- Speaker verification is a convenience filter, not a security boundary.
- **The Mac helper doesn't yet check which program is calling it** (decision D68 isn't built; T-2026-10-22-004). Another program running as you could start it and ask it to sign, but every signature still needs your Touch ID or password.
- After you empty an unverified draft, Send word stays blocked until your next voice turn (T-2026-10-21-026).
- At 1024px wide, a toast covers the Settings close key (T-2026-10-21-024).
- `paradigm_gates_for_route` and the pm checks never see `portal.yaml` `routes`, because the parser drops them. They now return an empty list explicitly instead of reading undefined (T-2026-10-22-002).
- Specified but not in 8.0: spawning from contracts (the armada), kernel linking, the Doodle and gnome-persona mods, and CI signing (planned for 8.1).

### Packages
- `@a-company/paradigm` 8.0.0, plugin 8.0.0, `@a-company/paradigm-mcp` 8.0.0 (private, bundled)
- `@a-company/gnomon` 8.0.0 and `@a-company/gnomon-darwin-arm64` 8.0.0 (new, public)
- `@a-company/sentinel` 3.9.1 (seed patterns load)

## [7.15.2] — 2026-10-22

**The Stop hook finishes in about 1 s, and read-only commands write nothing.** This patch brings the hook and CLI fixes from the 8.0 line to 7.x. It contains no Gnomon code, and the Node floor stays at 20.

### Added
- **Hook self-monitoring** (`#hook-monitor`). Every plugin hook appends a start record and an end record to `.paradigm/events/hook-timings.jsonl`, a ring capped at about 500 lines. The end record carries wall-clock ms, the exit code, and the outcome: `ok`, `blocked`, `error`, or `killed` (on SIGTERM). A hook the host killed with SIGKILL leaves a start record with no end; once that record is older than the hook's timeout plus 5 s, it counts as killed. Each run costs about 4 ms, with no CLI or node process. Monitoring fails open: it never writes to stdout, never changes an exit code, and records nothing when a write is denied. `PARADIGM_HOOK_MONITOR_OFF=1` turns it off.
- **SessionStart hook-health warning** (`#hook-health-warning`). A new plugin SessionStart hook prints one line to the agent for each hook that was killed or ran over budget since the last warning. It warns at most once per session. Only allowlisted hook names and numbers from the ring reach the agent's context. Project-level installs (`paradigm hooks install --claude-code`) register it too (`#paradigm-hooks`).
- **`paradigm doctor` hook-health section** (`#doctor-hook-health`), with a remedy line on every warning. It reports:
  - per-hook p50, p95 and max wall time, kills and over-budget runs, read from the ring;
  - repo traits that make hooks slow: nested git repos or worktrees under the root, the `.purpose` count, the number of aspect-anchor lines and the number of untracked files;
  - plugin cache staleness: the installed user-scope plugin against the marketplace version, and project-scope pins older than the user install.
- **Hook timing harness** (`packages/paradigm/tests/hooks-timing.test.ts`). It runs every plugin hook the way Claude Code does and times it until EOF on both pipes. Each hook must finish in under 2 s (`PARADIGM_HOOK_BUDGET_MS`), and an undetached background child fails the run. A lint check rejects any `&` that doesn't redirect all three fds.

### Changed
- **Read-only commands are read-only** (`#command-policy`). `status`, `doctor`, `ripple`, `integrity`, `purpose validate`, `portal validate`, `task ls|show`, `lore list|show` and `notices` make no filesystem writes and no network calls. Migration notices go to stderr, so `--json` stdout stays clean, and notices are acknowledged only on write paths. Lore reads, in the CLI and the MCP server, no longer migrate legacy entries.
- **Hooks honour configured enforcement severities** (`#paradigm-common`). Before, every check ran at its hard-coded default whatever `.paradigm/config.yaml` said. **If your config differs from the defaults, checks will now block, warn or stay off as configured.**
- **Hook session markers are gitignored** (`#session-markers-gitignore`). `paradigm init` and `paradigm sync` write a managed block to `.paradigm/.gitignore`.

### Fixed
- **The Stop hook finishes in about 1 s instead of hitting its 30 s timeout** (`#stop-hook`). In repos with agent worktrees it timed out, so Claude Code killed it and its checks never actually enforced anything. `.purpose` discovery now uses `git ls-files` (skipping nested repos and ignored trees), and the aspect-anchor check runs in one `awk` pass. On a fixture with 16 nested worktrees the hook drops from 176 s to 0.9 s, and it still blocks exactly as before.
- **No hook leaves a child holding Claude Code's pipe.** The Stop hook's duplicate background `ambient postflight` is gone, and background `event emit` is fully detached. Ancestor walks stop at `/`. The pre-commit hook uses `npx --no-install`, so it no longer downloads the unrelated public `paradigm` package.
- **One shared lore migration** (`#lore-legacy`, `#lore-storage`). The CLI and the MCP server migrate legacy lore through the same code, and only on writes. The MCP lore loader's author fallback no longer returns `unknown` because of a missing `os` import.

### Security
- **Ids never build a path outside their store** (`#task-loader`). A crafted id such as `L-…/../../x` could make `paradigm lore show` print a file outside the project. Ids containing a separator, a dot or `..` are now refused wherever an id becomes a path: lore, tasks and `paradigm override`.

### Packages
- `@a-company/paradigm` 7.15.2
- `@a-company/paradigm-mcp` 7.15.2 (private, bundled)
- plugin 7.15.2

## [7.15.1] — 2026-10-20

### Changed
- **Agent turn limits raised to 100** for every core agent: builder (was 50), architect and tester (were 30), reviewer and security (were 20). Large slices kept hitting the old caps before they could report. Plugin-only change; the npm packages are unchanged.

## [7.15.0] — 2026-10-14

**Symbol integrity, Phase 1** (T-2026-10-13-001, TD-2026-10-13-661). A three-agent review of the symbol layer found the deterministic core sound, but found that identity and freshness gave silently wrong answers. The worst case: `paradigm_ripple` reported **0 dependents and "safe to proceed" for a `portal.yaml` gate used by a `.purpose` component** (reproduced). This release fixes correctness only. Typed edges, one ripple engine and aliases are Phase 2 (T-2026-10-13-002); efficiency and cleanup are Phase 3 (T-2026-10-13-003).

### Fixed
- **One canonical entry per symbol** (#symbol-integrity, premise-core). Declarations of the same symbol from `.purpose`, `portal.yaml` and `.premise` now merge into one entry: portal wins for gates, and a real declaration beats a reference stub. All contributors are listed in `SymbolEntry.sources`. References are resolved over every contributor's data, so a merge never drops an edge. Portal gates now also reference the prize signals they award.
- **`getSymbol` is O(1) and exact.** Edge resolution (`getReferencesTo`/`From`) and Warpline also stay exact. Forgiving lookup is available through `resolveSymbol`: exact first, then case-insensitive, then an unambiguous bare name, otherwise a list of candidates. It is used only where a person types a name: MCP and CLI ripple, `paradigm_related`, navigate, and the root of a graph slice. An ambiguous name lists its candidates instead of reporting "not found".
- **Dangling references are reported.** Reference-only stubs carry `declared: false`. The integrity checker no longer counts them as defined and reports them as `undeclared` broken references. These are warnings: they appear in `danglingCount` but not in `issues`.
- **Duplicate IDs are surfaced.** A component defined in two `.purpose` files used to lose one definition silently; it now appears in `duplicateSymbols` with both files. A portal gate plus a `.purpose` declaration is still exempt.
- **The MCP server sees hand edits** (#context-freshness). The context is backed by the live index, and every tool call checks for changes on disk (debounced to 500 ms) and swaps index, aggregation and gate config atomically. Edits made with Edit/Write or by `git checkout` show up without `paradigm_reindex`. The search cache is cleared whenever the index changes.
- **Refreshes are safe.** A refresh failure logs a warning and the tool call continues with the current context, so it never fails a call, including `paradigm_reindex`. After a refresh, `flow-index.json`, `navigator.yaml` and `scan-index.json` are rebuilt in the background, coalesced. Targeted cache invalidations can no longer be overwritten by a slower, older result.
- **One duplicate rule.** `AggregationResult.duplicateSymbols` and the integrity checker use the same rule. Undeclared references in flows count as warnings, not errors. CLI ripple suggests test paths from a gate's `.purpose` source.
- **`paradigm_reindex` rebuilds once, from fresh data.** It used to write static files from the stale snapshot and then rebuild again in the background. Hints now say `paradigm_reindex` instead of `paradigm scan`.

### Removed
- The dead `ensureFreshIndex`/`isContextStale` 30 s TTL path (`index-loader.ts`), which had no callers.

### Packages
- `@a-company/paradigm` 7.15.0
- `@a-company/paradigm-mcp` 7.15.0
- plugin 7.15.0
- `@a-company/premise-core` 3.12.0
- `@a-company/purpose-core` 3.7.0 (an optional `onShadow` callback on the `extract*` functions)
- `@a-company/warpline` 0.2.2 (`injectCodeUnits` registers through `addSymbolEntry`). No Warpline golden or hash changed.

### Tests
- premise-core 127, paradigm-mcp 774, paradigm 725 and purpose-core 11 pass. A full parallel run also shows load-related flakes in `skill.test` and `platform-warpline-router`; both pass when run alone.
- Warpline passes 1328–1330 of 1333. The 1–3 failures are 60 s timeouts in heavy real-repo tests under machine load. They pass in isolation and fail the same way without this change.

## [7.14.0] — 2026-09-29

**Paradigm Brain MVP** (Phase 5 of the skills arc, T-2026-09-29-002, TD-2026-09-29-204). The Brain gives a personal folder (notes, an Obsidian vault, a folder of mixed files) structure without touching the folder. The index, labels and logs live in `~/.paradigm/brains/<sha256(realpath)[0:16]>/`, and nothing is ever written inside the folder. Everything is private by default. Agents see only files a person explicitly shares, and only after that person turns agent access on.

### Added
- **`paradigm brain` CLI:** `init <folder>` allow-lists the folder, flags private zones, scans it and, on a terminal, opens Platform. The other commands are `scan` (index plus a read-only health report), `suggest` (the next ≤10 topic suggestions, folders first), `confirm <id> [--reject|--skip]`, `status [--acceptance]`, `share <pattern>` / `unshare`, `access off|metadata`, `suggestions auto|on|off`, `purge [--yes]` and `egress` (what left this computer). `share` and `access metadata` only work when a person confirms at a TTY. `purge` needs `--yes` when it is not run from a terminal.
- **Engine** (`paradigm-mcp/src/utils/brain/`):
  - **Scan:** a metadata-only JSON index (path, size, mtime, hash, title, headings, links, frontmatter tags/aliases/relates; no bodies). It is incremental by mtime+size+inode, hashes only changed files, detects renames by inode/hash and is rewritten atomically.
  - **Walk:** uses lstat and never follows symlinks out of the root. Caps are 2 MB/file, 20k files and 200 ms parse time.
  - **Parse:** reads `.md`/`.txt` only (lenient frontmatter, headings, `[[wikilinks]]` including `#heading`/`^block`, relative markdown links). No other file type is opened.
- **Health** (`#brain-health`): reports broken links, loose notes and same-name notes over the gated view.
- **Suggestions** (`#brain-suggest`, `heuristic@1`, deterministic, no model):
  - **Heuristics:** folder names (dates, numbering and stopwords stripped), shared frontmatter tags/aliases, title/heading n-grams that recur in ≥3 files of a folder, and wikilink hubs (in-degree ≥3). Each suggestion comes with a plain rationale.
  - **Staleness:** when a suggestion's `sourceHash` changes it is stale and cannot be accepted, and an old reject no longer suppresses it. Only open, undecided suggestions are reported stale.
  - **Skip means "not now":** a skipped suggestion moves to the back of the queue and comes back once the others are decided. It is never hidden for good.
  - **Acceptance** is measured as accept / (accept + reject).
  - **Feature flag** (`features.yaml`, `auto|on|off`): in `auto`, suggestions switch off when acceptance is below 60% after ≥10 decisions. Scan, zones and health keep working.
- **Declared labels** (`#brain-declared`): `declared.yaml` is the only source of Brain symbols. Every write makes a backup (the last 10 are kept) and then writes atomically. Obsidian `#tags` become tags and never become symbols, and document bodies are never symbol-scanned.
- **Brain → code cross-links with a staleness proof** (`#brain-crosslink`): frontmatter `relates: ['member/#symbol']` and confirmed relates are resolved against a workspace member's `scan-index.json` after `exports` filtering. Each gets one of three verdicts:
  - `valid`
  - `provably-stale`: the member index loaded and the symbol is absent
  - `unknown`: the member is missing, the index is unreadable (no symbol categories or zero symbols), the index is out of date (a member `.purpose` is newer than `scan-index.json`) or the symbol is not exported. The tool never calls a link stale without proof, and `paradigm brain scan` says how many links could not be checked.
- **MCP:** `paradigm_brain({op: status|search|stale})` is an on-demand family. It is listed only while some brain has `agent_access: metadata`, and neither config enable nor `paradigm_tool_activate` can override that. Output is metadata only, and headings are wrapped as `<untrusted_document_text>`. It has no write op and is not mixed into `paradigm_search`. The default tool list is unchanged (32 tools).
- **Platform Brain section:**
  - **Routes:** `GET /api/brain/overview|health|suggestions|find` go through `openBrainView(…, 'owner')`. `POST /api/brain/verdict` calls the same `recordVerdict` as the CLI.
  - **Section UI:** an egress badge ("Nothing has left this Mac"), a map by type/size/recency, a Private & Locked panel with counts only, health, keyboard-triaged suggestions (A/R/S) with the rationale beside each, and Find.
- **Red-team corpus and harness:** injection text in headings and frontmatter, secrets in odd formats, card and MRZ numbers, a Slack DM export, symlink escapes and a fake `.kdbx`. Also a reusable leak-probe harness (≥100 queries) and a benchmark (1k files <2 s in CI, 3k with `BENCH=1`).

### Security
- **Default-deny gates:** the order is `open < private < {medical, financial, identity, third-party-data} < quarantined`, and the strictest zone wins. Name-based zones are Health, Medical, Tax(es), Bank(ing), Finance, Passport, IDs and Legal. Code may only add stricter zones. Only a human `share` can lower a gate, and share never lowers a sensitive zone.
- **Hard blocks** apply even when a path is allow-listed: `~/Library`, `.ssh`, `.gnupg`, browser profiles, mail stores and password-manager exports.
- **Local detectors run before anything is saved:** PEM keys, AWS/GitHub/Slack/Anthropic/OpenAI key shapes, `KEY|SECRET|TOKEN|PASSWORD=`, Luhn card numbers, US SSNs and passport MRZ lines. A hit quarantines the file and keeps only its path and size. Chat exports are marked `third-party-data`.
- **Single choke point:** `view.ts` is the only reader of the index (a lint test enforces this). It filters before matching, so hidden records never affect counts, ordering or timing. Links to hidden files show as `[private]`. If gate resolution fails, the file is quarantined.
- **Egress:** every agent response goes through `respond()`, which appends to `egress.log` and blocks any payload that references a gated path. `paradigm brain purge` archives the egress log and then removes the brain's storage. It never touches the user's folder.
- **Platform:** every `/api/brain` request must have a loopback Host, and any `Origin` it sends must be exactly the Platform's own origin (`^local-only`). The verdict write also needs the owner credential (`^brain-owner-write`; see the hardening pass below).
- **Leak probes:** zero gated or private sentinels leak across all probe queries through the view, the MCP handler, the Platform routes and the egress log.
- **Hardening pass** (pre-ship security review):
  - **ReDoS-safe detectors:** `secret-assignment` is now a hand-written scanner (find `:`/`=`, check the key token against an anchored `^[A-Za-z0-9_.-]{1,64}$` plus keyword segments, then require a value of at least 8 characters). Every other pattern was rewritten without nested quantifiers. Lines are scanned in 4096-character windows that overlap, so a secret deep in a long line is still found. A 2 MB `key_key_…` line went from about 28 minutes (quadratic; 64k chars took 1.7 s) to about 10 ms. `limits.parse_ms` is now a pre-emptive budget: a file that exhausts it is quarantined with `skipReason: detector-timeout`.
  - **Case- and Unicode-safe hard blocks:** paths are resolved with `fs.realpathSync.native`. Hard blocks compare case-folded, NFC-normalized paths on every platform, and `isInside` folds on darwin/win32. Both the configured brain home and the OS home are blocked. So `~/library`, `~/.config/Google-Chrome` and NFD spellings are refused.
  - **TOCTOU-safe reads:** files are opened with `O_RDONLY | O_NOFOLLOW`, then `fstat` checks that the inode and device match the walk entry, and the bytes are read from that fd. On a mismatch the file is skipped (`skipReason: changed-during-read`) and a log line is written.
  - **Exact-origin Brain API and owner cookie:** `/api/brain/*` sets ACAO only for the Platform's own origin (the loopback Host whose port equals the socket's port). Any other `Origin`, including another localhost port, and any `Sec-Fetch-Site` other than `same-origin`/`none` gets a 403. `/overview` no longer returns `writeToken`. It sets an `HttpOnly; SameSite=Strict; Path=/api/brain` cookie named `brain_owner`. `POST /verdict` requires that cookie AND an `Origin` equal to the Platform's own origin. The `x-brain-token` header is gone.
  - **Full injection envelope:** the MCP `paradigm_brain` output wraps every document-derived string (title, topics, relpath, folder, headings, cross-link relpath and target, brain folder name) as untrusted document text. Tags that look like the envelope are stripped case-insensitively and tolerantly (whitespace, `-`/`_`/space separators, attributes, zero-width characters, NFKC full-width `＜＞`, nested), repeating until stable. Agents see the cross-link reason `not-exported` as `unknown`. Agents also see links to hidden files exactly like broken links (`status: missing`, target `[missing]`, no heading or block). The owner still sees `[private]`.
  - **`brain.yaml` tamper detection:** every Paradigm write records a sha256 in `<brain>/.config-hash`. If the hash doesn't match on load (or `.config-hash` is missing), `loadBrainConfig` returns `tampered: true`, forces `agent_access` to `off` in memory, writes a sticky `.config-tampered` marker and appends one egress event `{channel:'config', op:'tamper-detected'}`. That event does not count as "left this Mac". `paradigm brain status` and the Platform overview (`banner` field) show: "Settings changed outside Paradigm — agent access paused. Run `paradigm brain status` to review." The pause clears only when a person runs `paradigm brain access <off|metadata>` at a terminal. That command first shows a plain diff of shared patterns, zones, workspace and agent access between `.config-lastgood.yaml` (snapshotted on every trusted save, never while paused) and the current file, and asks the person to confirm. Off a terminal it refuses. The engine's `setAgentAccess` refuses a tampered config unless it is called with `acknowledgeTamper`. Saves are race-free: `.config-hash.pending` is written first, then `brain.yaml`, then the pending file is renamed to `.config-hash`. The loader accepts either hash and re-checks once after ~50 ms before pausing, so a concurrent save never reads as tampering. This is tamper *evidence* against careless or out-of-band edits. A local writer who recomputes the hash is not stopped; signing is a follow-up.
  - **New detectors:** Google API keys (`AIza…`), Stripe live keys (`sk_live_…`), JWTs (`eyJ…` header and three base64url segments), and IBANs (country-length table plus mod-97). The placeholder check now looks at the value only. BIP39 seed phrases are NOT detected yet (the wordlist was not embedded).
  - **Name zones match word tokens:** "Health Records", "Taxes 2024", "MedicalBills" and "my-bank" are all zoned. "Kids" and "Healthy Recipes" are not.
  - **`paradigm brain purge --forget-log`** deletes the egress log instead of archiving it, and deletes every earlier archive for that brain. Retention: by default, `_archive/<id>-<timestamp>.egress.log` is kept indefinitely.
  - **Leak guard and padding:** the agent leak guard compares hidden paths case-insensitively. Detectors collapse whitespace runs before windowing, so padding can't split a key from its value.
  - **Owner cookie scope:** the cookie stops browser pages on other origins. Any local process can still get it with a no-Origin GET, which is within the threat model.
  - **Test isolation:** the new `PARADIGM_BRAIN_HOME` env var overrides the brain home. The paradigm-mcp vitest `setupFiles` points it at an empty temp dir, so no test can see the real `~/.paradigm/brains`. `listBrains` is cached using stat signatures of the brains directory and each brain's config files.
  - **Platform:** `/overview` and `/suggestions` now include `paused` (suggestions were auto-paused).

### Fixed
- **#captain board** proposes claimants from the same dispatch set as the orchestrator (`resolveDispatchableAgents`: roster.yaml + `.agent` profiles) instead of the legacy `agents.yaml`, so it never proposes an agent the orchestrator cannot dispatch (T-2026-09-26-006).
- **Same-name notes** now also groups notes that share a title (frontmatter `title`, else the first H1 after frontmatter), compared case-insensitively and trimmed. `Home/Lease.md` and `Work/lease-copy.md`, both titled "Apartment Lease", used to report 0.
- **Near-duplicate suggestions:** "Recipe" (n-gram) and "Recipes" (folder) for the same folder collapse to the higher-scoring one, and its evidence is kept.
- **`paradigm brain suggest --limit abc`** now exits 1 with a message. The engine also treats a non-finite limit as the default instead of returning nothing.
- **`paradigm brain init` on a terminal returns.** It starts the Platform in the background (or reuses one on port 3850), opens `http://localhost:3850/brain` and exits. `--no-open` still skips this.
- **Quieter CLI:** brain commands no longer print library INFO log lines (`#brain-config INFO …`) unless `LOG_LEVEL` is set. The padlock emoji in the locked-zones list is replaced by the standard CLI bullet.
- **Paused suggestions:** when `auto` mode has turned suggestions off, `status`, `suggest` and the Platform say "Suggestions paused (too many dismissed). Turn back on with `paradigm brain suggestions on`."
- **Live Platform refresh:** the Brain section listens for `brain:changed` and refreshes the overview and health. It refreshes suggestions too, unless you are partway through a batch.

### Changed
- `workspace-loader.ts` now exports `buildIndexFromScanData`, which the cross-link resolver uses.
- Versions: `@a-company/paradigm`, `@a-company/paradigm-mcp` and `plugin.json` → 7.14.0.

## [7.13.0] — 2026-09-29

**MCP surface cut + incremental index** (Phase 4 of the skills arc, T-2026-09-26-005). The default `tools/list` goes from ~134 per-op tools (~30k tokens) to 32 tools (~7.7k tokens on this repo). Eleven anchors keep their names and 21 op families replace the rest. Every pre-7.13 name still works as a hidden alias until 7.15. The live symbol graph is now cached and reparses only the `.purpose` files that changed.

### Changed
- **Default tools: 134 → 32.** 11 anchors (`paradigm_status`, `search`, `related`, `ripple`, `navigate`, `gates_for_route`, `reindex`, `retrieve`, `tool_activate`, `propose_block`, `orchestrate_inline`) plus 21 op families: `paradigm_lore`, `purpose`, `wisdom`, `history`, `decision`, `journal`, `session`, `task`, `agent`, `protocol`, `aspect`, `tags`, `flow`, `graph`, `notebook`, `captain`, `pm`, `docs`, `ambient`, `compliance`, `authority`. Call them as `paradigm_<family>({op:'<op>', ...params})`. `paradigm_plugin_check` is now `paradigm_status({check:'plugins'})` and `paradigm_workspace_reindex` is now `paradigm_reindex({scope:'workspace'})`. `paradigm_tags` defaults to `op:'list'`, so old calls keep working.
- **On-demand tier (12 tools):** `sentinel`, `symphony`, `classroom`, `habits`, `persona`, `university`, `assessment`, `conductor`, `platform`, `pipeline`, `graduation`, `test_fixtures`. They are listed only when named in `config.yaml` `mcp.tools.enable` or activated this session with `paradigm_tool_activate`. Detected features are no longer auto-listed. `paradigm_status` shows a hint for them instead.
- **Handlers are unchanged.** A family call resolves `op` to the canonical legacy name and dispatches to the existing handler. That canonical name (for example `paradigm_lore_record`) is what gets written to breadcrumbs, `toolsCalled` and post-dispatch events, so habits, pm postflight and nominations behave as before. `tools/legacy-tool-map.ts` is the single source of truth for all 184 legacy names.
- **Family schemas:** an `op` enum plus the union of the old tools' properties. Property descriptions are left out to stay within budget. Nested array-item and object shapes are kept (property names plus nested `required`, no descriptions), so array-of-object params such as lore `decisions` can be built correctly. To fit the budget, primitive leaf types inside nested objects and the `items` of plain string arrays are omitted; handlers still validate the full shape. The family description lists each op's params: `lore`, `purpose` and `task` list every param with required ones marked `*` and nested shapes inline (for example `record(title*,summary*,symbols_touched*,type,…,decisions[{id*,decision*,rationale*}],…)`). The other families list only required params. Family blurbs no longer repeat the op list. The default surface on this repo is ~7.7k tokens.
- **Family calls validate `required` params; direct legacy calls never did.** The MCP SDK does not enforce `required`, so a pre-7.13 call that left out a required param reached the handler. A family call now returns a validation error that lists that op's params. The exception is params whose handler clearly supplies a default: `protocol` `record` treats `trigger`, `tags` and `steps` as optional (they default to `[]`). The lore, purpose, task, decision, journal, protocol and session handlers were audited. No other clear defaults were found, so the other required params are still enforced. Their handlers have no fallback, or they return their own guidance error (lore `delete` `confirm`, purpose `add_aspect` `anchors`). Hidden legacy aliases skip family validation and behave exactly as before.
- **Anchor listings** are compacted: description ≤400 chars, property descriptions ≤80.
- **Habits evaluation** now accepts family references (`paradigm_lore({op:'record'})`, `paradigm_lore.record`, or a bare family) as well as legacy names. `seed-habits.json` intentionally keeps legacy names because they are matched against `toolsCalled`.
- **Reference rewrite (codemod):** `scripts/migrate-tool-names.mjs` is driven by the legacy map and is idempotent. It rewrote 585 references in 76 files (102 files changed in total, including regenerated hooks) across plugins, IDE adapters, hook scripts, role prompts, guidance and context resources, `.cursor`, protocols, agents, `CLAUDE.md`, `AGENTS.md` and user-facing docs. A grep test fails if a legacy name reappears on an agent-facing surface. Historical records (CHANGELOG, lore, history, docs/specs, docs/private) are allowlisted.
- **Agent-facing runtime strings** (the lore/assessment `type:'decision'` rejection, compliance and pm suggestions, the Rune promotion prompt, the Symphony task protocol) now use the family form. The rejection envelope's `successor_tool` is now `paradigm_decision` with a new `successor_op: 'record'`.
- **Conductor:** `getHistoryContext` now calls `paradigm_history` with `op:'context'`, and the related strings are updated.

### Added
- **`mcp.tools.enable: [...]`** (config.yaml): lists on-demand tools by default.
- **`mcp.tools.legacy_listing: true`**: an escape hatch that relists the pre-7.13 per-op tools alongside the families.
- **`notifications/tools/list_changed`**: the server declares `tools.listChanged` and `paradigm_tool_activate` sends the notification.
- **Server `instructions`**: legacy `paradigm_<family>_<op>` = `paradigm_<family>({op:'<op>'})`.
- **Deprecation breadcrumb**: every hidden-alias call writes a `tool-deprecated-alias` breadcrumb.
- **`paradigm doctor` legacy-name audit**: flags legacy tool names in the user's `CLAUDE.md`, `AGENTS.md`, `.cursor/rules` and `.claude/settings.json` permission allowlists. Allowlist entries like `mcp__paradigm__paradigm_lore_record` no longer match anything. For permission hits it suggests the allowlist form (`mcp__paradigm__paradigm_lore`, keeping the server prefix the entry already uses), not call syntax.
- **Incremental index:** a purpose-core `parse-cache` (abs path → mtime/size/sha1/parsed; fast path on mtime+size, hashing only when mtime changes) and a premise-core `getLiveIndex` / `invalidateLiveIndex`. Unchanged trees return the cached index and graph. On a change, only the changed files are reparsed, and the aggregate is rebuilt from cached parses in the same depth-then-path order, which keeps Loom Merkle determinism. `paradigm_reindex` invalidates the cache. `searchSymbols` precomputes lowercased haystacks.
- **Recent-edit safety + bounded cache:** the parse cache and the live index content-hash any file whose mtime is within 2s of now, so a same-size edit inside one mtime tick is never served stale. The live index keeps at most 8 roots (LRU).
- **`DEFAULT_PURPOSE_IGNORE`** (purpose-core) adds `.claude/**`, `**/.worktrees/**`, `.warpline/**`, `build`, `.build`, `coverage`, `.next`, `.turbo`, `Pods` and `DerivedData`.

### Fixed
- **`paradigm_tool_activate` could not surface tools** in Claude Code: the server never declared `listChanged` and never sent the notification.
- **`aliases` leaked into `tools/list`**: it is intent-routing metadata and is now stripped from every listed definition.
- **`paradigm_wisdom_promote` was declared twice.**
- **`paradigm_assessment_*` tools were never registered.** The module is now registered and reachable as the on-demand `paradigm_assessment` family.
- **Invalid premise-core `.purpose`.**

### Performance
- Cached live graph: warm `graph_slice` 16.7 ms; cold 43 ms (was 63 ms).

### Deprecated
- All `paradigm_<family>_<op>` names. They still dispatch as hidden aliases through 7.14 and will be removed in 7.15.

### Versions
- `@a-company/paradigm`, `@a-company/paradigm-mcp`, plugin → 7.13.0; `@a-company/premise-core` 3.10.0 → 3.11.0; `@a-company/purpose-core` 3.5.0 → 3.6.0. The Conductor build number comes from the commit count.

## [7.12.0] — 2026-09-29

**Learning-store consolidation + loop teeth** (Phase 3 of the skills arc, T-2026-09-26-004). The learning loop now has a real promotion gate and a liveness alarm that can actually see. Legacy stores are retired behind a backed-up, idempotent migration, and the Brain prerequisites (one frontmatter parser, heading/block anchors) land in premise-core.

### Added
- **`paradigm migrate learning-stores`** (`--dry-run`, `--apply`, `--json`): (1) backs up every original it will touch to `.paradigm/backups/learning-stores-<ts>/`, (2) converts legacy `.paradigm/wisdom/decisions/*.yaml` into the TD store (reusing the `migrate decisions` wisdom converter, idempotent via the `wisdom-decision:<id>` tag) and removes the empty dir, (3) moves unengaged "Work completed … — review outcome" nominations to `nominations-boilerplate.jsonl` in the backup, (4) reports habits whose patterns point at removed University paths (moves them only with `--apply`), (5) writes `.paradigm/migrations/learning-stores.done`. `--dry-run` writes nothing; a second run is a no-op. The global `~/.paradigm/wisdom/decisions` is reported, never touched. Also registered in `paradigm migrate` as `learning-stores-7.12` (not auto-applied).
- **Learning-store registry** (`#learning-stores`, `listLearningStores`): a read-only facade naming every store with its class (`ledger` | `knowledge` | `pipeline` | `policy` | `native`), path, scope, owner and count. Loid's must-not-consolidate list stays as separate rows (journals vs notebooks; promotion-decisions / classroom-certifications / notebook-refs ledgers; decisions vs antipatterns). Claude Code native memory is registered read-only and never migrated.
- **`paradigm doctor` learning-store census**: one line listing every non-empty store as `id[class]=count`, plus a warning when a legacy `.paradigm/wisdom/decisions/` is still present.
- **Shared frontmatter parser in premise-core** (`parseFrontmatter(raw, { mode: 'lenient' | 'strict' })`, `FRONTMATTER_RE`): memory-scan, skill-loader's `splitFrontmatter` (same signature and error messages) and docs-loader now all use it.
- **Heading and block anchors**: `docs/x.md#Heading Text` and `docs/x.md#^block-id` (Obsidian-compatible) alongside `path:15-20` line anchors. `CodeAnchor` gains optional `kind` / `heading` / `block`. The aspect graph resolves them to the section's current line range and stores `anchor_kind` / `anchor_key` (idempotent `ALTER TABLE`). A renamed or missing heading/block counts as drift.
- **`SourceType` `'frontmatter'`**.
- **`PROTOCOL_IS_SKILL` lint** (`lintProtocol` in `#protocol-loader`): warns when no protocol step names a repo path, since that is portable know-how and belongs in a skill. It is the reverse of `SKILL_IS_PROTOCOL` and reuses skill-loader's `repoPathTokens` detector. Warn only; protocol status is unchanged.

### Changed
- **Belief-delta promotion gate** (`decidePromotion`, `loadPromotionBands`): journal→notebook promotion is now decided by how much belief moved against the notebook prior (`notebookPrior`, never the journal's `confidence_before`). Order: no `confidence_after` → skip; `human_feedback` → floor only; below floor → skip; no prior → the old absolute 0.8 bar (`novelBar`, now the novel-concept fallback only); |delta| < epsilon → hold; delta ≥ deltaMin → promote; a regression is skipped. Bands are configurable in `config.yaml` under `learning.promotion.{floor, deltaMin, epsilon, novelBar}` (snake_case accepted). The defaults of 0.7 / 0.10 / 0.05 / 0.8 are uncalibrated. `/class` human certification (`gatedPromoteJournalEntry`) never passes through this gate.
- **Promotion instrument rows** (`promotion-decisions.jsonl`) now record `gate: 'belief-delta-v1'`, `reason`, `floor` and a shadow `absoluteWouldPromote`. `PromotionDecision` / `PromotionGate` / `PromotionReason` are exported from `types/knowledge-streams.ts`.
- **Learning liveness reads both probe files**: `summarizeLearningLiveness` works over the union of `postflight-liveness.jsonl` and `settlement-liveness.jsonl`. RED (error): 0 journals over ≥5 completions. AMBER: under 0.2 journals per completion over ≥10. "Probe silent" warning: ≥5 settlement rows but no postflight rows. No data is reported as NO DATA and is never green.
- **`paradigm://wisdom/decisions` and `paradigm://wisdom/decision/{id}`** are now aliases of the canonical TD store (`.paradigm/decisions/`).
- **Habits are classified as hook policy**, not a learning store. They stay separate from skills.

### Removed
- **"Work completed" nominations**: `work-completed` events stay in `stream.jsonl` but no longer produce nominations (`NON_NOMINATING_EVENT_TYPES`). Every one of them had been the same boilerplate.
- **Legacy wisdom/decisions read path**: `wisdom-loader` no longer reads `.paradigm/wisdom/decisions/` (project or global). `WisdomContext.decisions` is always empty. `loadGlobalDecisions` is deprecated and kept only for the promote-to-global duplicate check.
- **Stale `.paradigm/habits/university-content-sync.habit`**: its University paths were removed in 7.11.0.

### Fixed
- **Blind liveness alarm**: doctor used to read only `postflight-liveness.jsonl`, which was absent in practice, while `settlement-liveness.jsonl` held settlements with `journalsWritten: 0`. The flatline is now visible.
- **`confidence_after ?? 0` artifact**: a missing `confidence_after` is recorded as `after: null` with reason `no-after`, not as a fabricated 0.

### Versions
- `@a-company/paradigm`, `@a-company/paradigm-mcp`, plugin → 7.12.0; `@a-company/premise-core` 3.9.0 → 3.10.0.

## [7.11.0] — 2026-09-29

**University overhaul** (Phase 2 of the skills arc, T-2026-09-26-003). University content now lives in a Platform section called the **Academy**. Packs can ship skills. The MCP surface is down to two read-only tools, and pack discovery comes from one place (`@a-company/university-core`). The Academy is the University UI label; Classroom keeps curriculum, syllabus, scenario and certify. The CLI noun stays `paradigm university`.

### Added
- **Platform Academy section (`#AcademySection`, `/api/academy`)**: a read-only view of every discovered pack. You pick a pack, then a learning path, then its steps. Notes render as markdown using the Platform's shared renderer. Quizzes are graded in the browser, and results are kept only in that browser's localStorage. A read-only pack-skills table labels each skill "external — not active". Routes (all GET, `^local-only` + `^read-only`): `/packs`, `/packs/:packId/paths`, `/paths/:id` (steps resolved to note/quiz titles), `/notes/:id`, `/quizzes/:id` (answers included for local grading), `/skills`, and `/search?q=&type=&pack=`. An unknown pack returns 404 and a malformed id returns 400. Content is loaded by id through the core loader, and no absolute paths are returned. A local `.paradigm/university/` that has content but no `pack.yaml` shows up as an implicit project pack. Keyboard shortcut `6` and the command palette point to the Academy, and old `/university` / `#university` links redirect there.
- **pack.yaml v2 `skills:`** (`PACK_SCHEMA_VERSION` `'2'`; `'1'` is still accepted): an explicit list of `{ path }` skill directories. `resolveSkillDirs` checks that each path is relative, has no `..`, resolves inside the pack root, contains no symlinks, and has a kebab-case basename with a `SKILL.md`. Entries that fail are skipped with a classifier-only warning, never fatally. `PackLocation.skillDirs` is re-resolved on every discovery and never cached.
- **Pack skill scope (`#skill-loader`)**: a third scope, `pack`, read-only and lowest precedence (project › global › pack). Pack skills are always loaded as `trust: external`, and any certification block is dropped. New `listPackSkills` (every pack skill, including shadowed ones, with `scriptCount` and `shadowedBy`), `findPackSkill` and `importPackSkill`. New lint `PACK_SHADOWED`, which warns in both directions. The projector refuses pack skills.
- **`paradigm skill import <pack-id>:<skill-id> [--global]`**: works only on an interactive TTY. It shows the skill's `allowed-tools` and its `scripts/` files, then requires you to type the id back. It copies the skill as `trust: provisional` with `provenance.source: pack` and `upstream <pack>:<id>@<ver>`, and never overwrites an existing skill. `skill list` / `show` display `scope pack:<packId>`.

### Changed
- **University MCP tools cut from 7 to 2**: `paradigm_university_search` (a new `id` argument returns the full entry body, replacing `get`) and `paradigm_university_pack_list` (now lists `skills: [{id, version, trust}]` per pack). For one release, calls to the removed `get`, `create`, `update`, `onboard` and `validate` tools return `{error: "moved to CLI: paradigm university add|show|validate"}`. `paradigm_platform_navigate` accepts `academy`, with `university` kept as an alias.
- **Pack discovery comes from one place, `@a-company/university-core`**: the MCP copies `utils/pack-loader.ts` and `utils/pack-schema.ts` were deleted, and their tests moved to `university-core/src/__tests__/pack-discovery.test.ts` (the SECRET_SENTINEL cases were kept). The drift guard stays in place.
- **Pack-based University tool detection** (`detectUniversityPacks` in `#tool-registry`): the tools turn on only when a discovered pack has entries or skills, or when an implicit project pack has content. Detection fails closed, so an empty scaffold no longer turns the tools on.
- **`paradigm university serve` redirects**: it prints "University moved to Platform → Academy", starts the Platform with only the Academy section, and opens `/academy`.
- **Habits**: the onboarding habit now checks for `paradigm_university_search`. The validate habit is disabled, because validation is CLI-only now.
- **`paradigm doctor`**: a missing or empty `.paradigm/university/` is no longer reported as a finding.
- University guidance resource, `docs/guides/university.md` and `docs/guides/v6-migration.md` updated for the new surface.
- The Classroom section's headings now read "The Classroom", so they no longer clash with the Academy.

### Removed
- **The standalone University UI and server**: `packages/university/ui/**`, `packages/university/src/server/**`, the `./server` export, the express/open/chalk dependencies, `portal.yaml`, and the CLI's `university-ui` / `university-content` asset copy step. `@a-company/university` is now just the first-party content pack (major bump).
- **`/api/university`**, which included `/diplomas`. Diploma records are gone. The PLSAT remains as static quiz content in the paradigm pack.
- **The `paradigm shift` University scaffold** (`.paradigm/university/{content,diplomas}` and its `config.yaml`) and **the University metrics snapshot** that shift and doctor wrote (`core/university/metrics.ts`). The config schema still accepts an existing `metrics:` block.
- The unwired legacy `src/commands/university.ts`.
- The paradigm-mcp metrics files `src/utils/university-metrics.ts`, `src/types/university-metrics.ts` and `tests/university-metrics.test.ts`. Nothing used them once shift stopped writing the snapshot.

### Fixed
- The Platform's University section was reading JSON course files that no longer exist, so it showed nothing. The Academy reads real pack content instead.

### Notes
- Restart your MCP servers to see the 2-tool University surface.

Symbols: #AcademySection, #academyStore, #AcademyRouter, #skill-loader, #skill-projector, #skill-cli, #pack-discovery, #pack-schema, #tool-registry, #university-tools, #UniversityServe, #ShiftCommand, #doctor-handler, #university-pack

## [7.10.0] — 2026-09-28

**Skills primitive** (Phase 1 of the skills arc, T-2026-09-26-002). Agents now own `SKILL.md` procedures, validated by one loader and projected one-way into the host's skills directory. Certification reuses the Classroom scenario bank, the certifications ledger and a TTY founder sign-off. No new MCP tools: the host `Skill` tool loads the bodies.

### Added
- **Skill sources + `#skill-loader`**: `SKILL.md` (agentskills.io / Claude Code format) with Paradigm metadata NESTED under `metadata.paradigm` (id, semver version, steward, triggers, trust `certified|provisional|external`, provenance, notebooks, protocols, tool pins, hosts, certification). Sources resolve from project `.paradigm/skills/<id>/` before global `~/.paradigm/skills/<id>/`. Status is computed, never stored: `ok | uncertified | stale | invalid`. The content hash covers the frontmatter (minus `certification`), the body, and `references/`, `assets/` and `scripts/`, so a certified skill whose content changes reads as `uncertified` (tamper-evident).
- **Skill lint**: `SKILL_IS_PROTOCOL` (a step references a repo path), `SKILL_IS_NOTEBOOK` (body is too thin), `OWNED_SKILL_CAP` (a steward owns more than 5), missing notebook or protocol citations, an unresolved steward, and non-kebab names/ids or non-semver versions.
- **Tool pins**: `paradigm_*` pins are sha256 hashes of the canonical `inputSchema` JSON, checked against the new exported `listToolDefinitions()` (every tool the server registers, regardless of tier). Host tools are pinned as `host`. Third-party MCP tools report `unknown` unless you pass a `tools/list` dump with `--tools`. A mismatch marks the skill `stale` and projection refuses.
- **`#skill-projector`**: projects to `~/.claude/skills/pdg-<id>/`, or to `<root>/.claude/skills` with `--target project`. Only certified skills project by default. `--allow-provisional` adds a `PROVISIONAL — not certified.` banner. The projected `metadata` is FLATTENED to a string→string map (`paradigm-id`, `paradigm-version`, `paradigm-steward`, `paradigm-trust`, `paradigm-source`), and `certification` is dropped. A `.pdg-generated.json` sidecar marks ownership. Projection refuses anything under `~/.claude/skills/synced/`, any unmarked destination, and any destination edited downstream; writes are atomic. `adopt` pulls downstream edits back into the source as patch+1: the skill becomes provisional with `provenance.source: adopted`, the prior version is archived to `.versions/<ver>/`, and the metadata is un-flattened.
- **`$skill-certification`**: `paradigm skill certify <id>` requires an interactive TTY, lint clean, no stale pins, and at least one scenario that has a `fixture:`, a NON-steward probe on `skill:<id>@<ver>`, `expected.must: survive`, and a human-confirmed survival for that exact key. The founder (git `user.name`) then types the skill id. The command writes the `certification` block (GLOBAL, records `project`) and appends a `kind: skill` row to the classroom certifications ledger. It is CLI-only, never an MCP tool.
- **`paradigm skill` CLI (`#skill-cli`)**: `list`, `show`, `lint`, `check`, `project`, `adopt`, `certify`, `sync-global` (bundled `templates/skills` → `~/.paradigm/skills`, skips existing, `--force` replaces).
- **`!skill-used`**: `.paradigm/events/skill-usage.jsonl` (pruned to 500 rows), keyed `skill:<id>@<ver>`, the same key as the scenario probe and the cert row. New Claude Code **PostToolUse `Skill` hook** (`paradigm-skill-used.sh`, in the plugin and in `paradigm hooks install --claude-code`) records invocations of `pdg-*` projections through the hidden `paradigm skill record-usage`. It is silent and always exits 0.
- **"## Your Skills" in agent prompt enrichment** (`#agent-loader`, `#orchestration`): each line reads `<name> (<role>, <trust>): <description> — <path>`. Certified skills show to every agent. Provisional or uncertified skills show only to their steward, labelled. Stale or invalid skills are omitted.
- **Three bundled seed skills** (provisional, `provenance.source: bundled`): `design-system-extract` and `ui-critique-loop` (steward designer), and `a11y-audit` (steward a11y, used by designer).
- `AgentProfile.skills` (`[{id, role: owns|uses}]`, a known key, excluded from `integrityHash`); `Scenario.fixture`; `ClassroomCertRow.kind | approvedBy | contentHash` (additive).
- **`paradigm doctor`**: prints an info line when a profile still carries a `behaviors.<block>` that a skill's `provenance.migratedFrom` names ("migrated to skill X").

### Changed
- Bundled `designer.agent`: the `design-system-maintenance` and `review-checklist` behaviors blocks moved into the `design-system-extract` and `ui-critique-loop` skills, and the profile now declares `skills:`. Bundled `a11y.agent` declares `skills:`. Existing global profiles are untouched, because `agent sync-global` skips existing files.

### Security
- **Skill id validation**: skill ids must be kebab-case everywhere they come in (CLI arguments, source directories, projected `pdg-<id>` names, hook payloads). Anything else is rejected before it can be joined into a path, so an id cannot traverse outside the skills directories.
- **`scripts/` withheld for non-certified skills**: projection copies a skill's `scripts/` only when the skill is certified and hash-valid. A provisional skill projected with `--allow-provisional` gets its prose and `references/`, but no executables. `paradigm skill certify` lists every `scripts/` file (name, sha256, first 20 lines) before the founder confirms, so the sign-off covers what will run.
- **Adopt `allowed-tools` guard**: `paradigm skill adopt` shows the diff. If the downstream edit widens `allowed-tools`, it asks for confirmation on a TTY; without a TTY it requires `--confirm-allowed-tools`. It also refuses when the source changed since projection unless `--force` is passed. The certification ledger is cross-checked against the SKILL.md `certification` block.
- **Hook hardening**: the `Skill` PostToolUse hook only runs a `paradigm` that is already on PATH (the `npx --no-install` fallback was removed). When there isn't one, it exits 0 silently. The recorder prefers `CLAUDE_PROJECT_DIR` over the payload's `cwd`.
- **Posture, stated plainly**: certification is drift-detection, not tamper-proof. Any local agent with shell access can forge it by editing SKILL.md, the scenario bank and the ledger. Cryptographic signing is a tracked follow-up. The TTY gate on `certify` is advisory: it stops an agent calling the CLI through a non-interactive tool, not a determined local process.

### Notes
- Scenarios have no runner, so the "executable" check is a human-confirmed attestation.
- The seeds cite notebooks that live in `~/.paradigm/notebooks/<agent>/`, which is not bundled. On a machine without those notebooks, or without the steward `.agent` profiles (run `paradigm agent sync-global`), the seeds lint `invalid` and will not project.

Symbols: #skill-loader, #skill-projector, #skill-cli, $skill-certification, !skill-used, #agent-loader, #agent-profiles, #orchestration, #agent-audit, #scenario-loader, #classroom-certifications, #paradigm-hooks

## [7.9.1] — 2026-09-26

**Dispatchability inversion** (Phase 0 of the skills arc — TD-2026-09-26-846, T-2026-09-26-001). `.paradigm/roster.yaml` + loaded `.agent` profiles are now **authoritative** for which agents the orchestrator can dispatch; `.paradigm/agents.yaml` becomes an optional overlay. Agents that can't be dispatched are reported, never silently dropped.

### Fixed
- **The orchestrator silently dropped roster agents absent from `agents.yaml` (`#orchestration`)** — dispatch loaded `agents.yaml` then filtered it by the roster, so any rostered agent without an `agents.yaml` entry (forge, cid, compliance, advocate, …) vanished from `agents` overrides and classification recommendations without a trace. The dispatch set is now resolved by the new `#agent-registry` from roster + profiles (agents.yaml fields still override profile-derived ones), growing this repo's dispatchable set from 11 to every rostered agent with a profile.
- **Legacy `transferable[].pattern` normalized to `id` at load (`#agent-loader`)** — ~35 bundled templates use `- pattern:` instead of `id:`, which rendered as `undefined: … (learned in undefined)` in prompt enrichment. `normalizeAgentProfile` maps `pattern` → `id` (explicit `id` wins); legacy `pattern:` is migrated to `id:` on the profile's next save. No other defaults are injected — `learnedIn`/`appliedIn` stay optional and "learned in" is omitted from enrichment when absent. Bundled template sources are untouched; `id`/`role`/`permissions` are never modified, so integrity hashes still verify.
- **`paradigm index` wrote `navigator.yaml` with 0 symbol mappings (`#scan-command`)** — `buildSymbolMap` read `symbol.path`/`symbol.directory`, but premise-core's aggregator emits `filePath`. Symbols now map to their project-relative containing directory (e.g. `packages/paradigm/src/commands/doctor/`) instead of nothing (previously-committed values were machine-specific absolute paths).
- **Non-canonical personality values accepted** — templates use ~25 `style` values (`opinionated`, `pragmatic`, `confrontational`, …), `risk: moderate`, and `verbosity: precise|thorough|structured`. `AgentPersonality` fields are now `Known* | string` (display-only; no behaviour change).

### Added
- **`undispatchable` in `paradigm_orchestrate_inline` (plan / execute / quick) and `paradigm_agent_prompt`** — each entry is `{ name, reason: 'no-profile' | 'not-on-roster' | 'benched' | 'unknown-override' }` with a one-line `undispatchableNote` covering the agents *this plan* asked for; roster-level gaps (benched / profile-less roster members) are reported separately as `rosterUndispatchable`, and responses carry `deprecation` when `agents.yaml` was read. Override chains now depend on the last *planned* agent, so an undispatchable entry mid-list leaves no dangling dependency. `paradigm_agent_prompt` returns `{ warning, reason }` for a benched / profile-less roster member instead of faking a builder prompt.
- **`#agent-registry` (`resolveDispatchableAgents`)** — role = agents.yaml › `ROLE_PROMPTS` › profile role; focus from `attention.paths`; triggers from `attention.concepts`/`symbols` (tagged `derived`, matched case-insensitively on word boundaries, and a lone derived concept hit is not enough to suggest an agent — explicit agents.yaml triggers keep substring matching); `handoff_to` from agents.yaml › `partners` › `collaboration.with`. `ROLE_PROMPTS` moved to `utils/role-prompts.ts` to avoid a circular import.
- **`paradigm doctor` — "Agent profile keys" and "Roster dispatchability" (`#agent-audit`)** — warns on unknown top-level `.agent` keys, notes `behaviors:` (declared, unread until skills Phase 1), and warns on roster members with no project/global profile and no `agents.yaml` entry (e.g. cinematographer, composer, showrunner) or benched on the roster.
- `AgentProfile` declares `behaviors?` and `tags?`; `KNOWN_AGENT_KEYS` exported from `types/agents.ts`.

### Deprecated
- **`.paradigm/agents.yaml` as an agent-definition source** — still read (back-compat overlay, one-time warning) and still the home of the `orchestration:` block (`default_mode`, `budget`). It is not deleted.

Symbols: #orchestration, #agent-registry, #agent-loader, #agent-audit, #doctor-handler, #role-prompts, #AgentTypes, #scan-command

## [7.9.0] — 2026-09-19

The **Memory Steward** — Paradigm's native answer to the `MEMORY.md` junk drawer. Native Claude Code memory (`~/.claude/projects/<slug>/memory/`) accumulates stale statuses, tips, and rules with no typing, decay, or dedup — the "Obsidian second-brain" failure mode, inside Claude's own head. The Steward treats it as a curatable artifact, not a store: it scores every entry and surfaces what to prune/route/merge for **human decision — never auto-deleting** (Phase A; TD-2026-09-19-110, L-2026-09-19-ascend-074539-001).

### Added
- **`paradigm memory review` (`#memory-cli`, `#memory-scan`)** — scans native memory and scores each entry by age + type-decay + **graph-validity**: an entry referencing a symbol or file that no longer exists in the symbol graph is *provably* stale. This is the differentiator native memory can't do — staleness you can prove, not guess. Clusters near-duplicates and prints a batched digest with stable ids + apply commands. Supports `--json` and `--interactive`.
- **Apply-by-id actions** — `prune` (path-safe archive), `route --to habits|decisions|task|lore`, `merge` (near-dups), `pin` (protect durable knowledge from decay). Prune is gated to status-type entries; durable guidance (tips/preferences/references) routes for a reference-update instead of being deleted.
- **Advisory Stop-hook nudge (Check 15)** — a cheap, metadata-only heuristic (entry count / `MEMORY.md` size / days-since-review) appends one advisory line when review is due. Fail-open, never blocks, zero added tokens on the common path (the expensive scan runs only on explicit `paradigm memory review`).
- Findings surface as `severity: advise` remediations (claimant `memory`), **idempotent** (path-derived ids, dedup by target) with a ~14-day self-clearing `expires_at` so ignored advice never nags. Owned by Loid (past-tense knowledge curation); no new agent, per TD-2026-06-14-467.
- **Source redirect (Phase B1)** — the generated CLAUDE.md now carries a "Native Memory Hygiene" directive steering agents to write durable facts to their typed home (lore / habits / decisions / tasks) instead of dumping them in native memory. Stops the junk at the source.
- **`paradigm memory sync` (Phase B2) — keep `MEMORY.md` lean without ever touching your curation.** Advisory by default: reports demotable stale *leaf* entries, dedup candidates, and size before/after; `--write` applies. Strict guards learned from a real-file dry-run: it **never** demotes `##` sections or anything active-marked (`⭐` / `START HERE` / `ACTIVE` / `IN PROGRESS` / recent dates / …) — only genuinely graph-stale leaf `###`+ entries. A curated file is a no-op. `--write` backs up to `MEMORY.md.bak-<ts>` first, writes atomically (temp+rename, original intact on any error), preserves your prose verbatim, and demotes-not-deletes (real deletion stays `memory prune`). An opt-in `--projection` injects a compact (≤8, deduped, capped) managed block of durable knowledge from the typed stores; off by default.
- **Platform "Memory" section (Phase C, `#memory-section`)** — a visual ledger in `paradigm serve`: findings grouped by suggestion (prune / route / merge / pin) with per-row score + verdict + rationale + one-click apply, and a sync-preview panel (size before/after, demotions, dedup, opt-in projection, unified diff) with an explicit **"Apply sync"** button — the human accept-path for demotions too risky to automate. A thin view over the existing `buildDigest`/`computeSync` engines (no new memory logic); the four appliers were extracted to return-shaped functions (`applyPrune`/`applyRoute`/`applyMerge`/`applyPin`) with the CLI wrappers preserved byte-identical.

### Security
- **Platform `/api/*` mutations now enforce `^local-only` at request time (`#local-guard`)** — the server bound loopback but sent `Access-Control-Allow-Origin: *` and never validated Origin/Host per request, so any web page the user had open could POST to `http://127.0.0.1:<port>/api/...` and mutate local state (surfaced by the new Memory write endpoints that touch `~/.claude`; the pre-existing task-write routes shared the exposure). A new guard rejects state-changing requests whose `Host` or (present) `Origin` is non-loopback (CSRF + DNS-rebinding), and CORS now reflects only loopback origins instead of `*`. Reads and same-origin UI calls are unaffected. Memory HTTP responses also return basenames instead of absolute `~/.claude` paths, and error bodies are generic.

### Fixed
- **`@a-company/premise-core` did not re-export `CodeAnchor` / `AspectRelation` / `AspectSeverity` / `AspectCategory`** — the types were defined in `types.ts` but missing from the package index, so a clean rebuild broke `paradigm-mcp` / `paradigm` consumers importing them (masked only by a stale `dist/`). Now re-exported from the index.
- **Removed a mis-scoped "Pull Requests / `no-review` label" section from this repo's `CLAUDE.md`** — added in `bc133d17` (v7.5.0) from a relayed note about another project's CI reviewer; this repo has no such reviewer or label, and the note caused an agent to misreport PR #46's merge gate. Project-specific PR rules belong in that project's `.paradigm/config.yaml` `conventions:` list (rendered into CLAUDE.md / AGENTS.md / Cursor rules by `paradigm sync`), not in the framework repo's instructions.

## [7.8.6] — 2026-09-04

### Fixed
- **Orchestrated agents ran as generic `general-purpose`, losing their role guardrails (`#orchestrator`)** — `paradigm_orchestrate_inline` execute mode emitted `subagentType: 'general-purpose'` for every stage, so a launcher spawned each agent with **full tool access** — the plugin agents' role-scoped restrictions (architect / reviewer / security are read-only via `disallowedTools: Write, Edit, Bash`) were never enforced. Execute output now also carries a `nativeSubagentType` per stage — `paradigm:<role>` for the five plugin-shipped agents (architect, builder, reviewer, security, tester), omitted for archetypes with no plugin definition. Launchers in Claude Code use `nativeSubagentType` when present (real guardrails), falling back to the unchanged `general-purpose` default for portability (Cursor / CLI-only hosts) and for non-plugin agents. Updated `executionInstructions`, the `claudeCode` example, and `paradigm://guidance/orchestration`. Surfaced by @DChan0319 (PR #44) — this supersedes that PR's sync-to-global approach, which would have collided with Claude Code's native `paradigm:*` namespacing.

## [7.8.5] — 2026-09-03

### Fixed
- **`npm install -g @a-company/paradigm` could 404 on `@a-company/warpline` (`#warpline-cli`)** — warpline was a **hard** dependency but is deliberately **excluded from the CLI bundle** (its code-lens pulls in `typescript`, whose dynamic `require('fs')` doesn't survive ESM bundling), so it had to resolve from the registry at install time. Whenever warpline wasn't published (or a version was missing), the entire CLI install failed with a fatal 404 — masked locally by `npm link`, which resolves warpline from the workspace. warpline is now an **`optionalDependency`**: npm tolerates a resolution failure and continues, and the CLI degrades gracefully (every `@a-company/warpline` import is a lazy, try/caught `import()` confined to the platform-server routes — the core CLI/MCP never load it). This includes everything from the unpublished 7.8.4 (CLAUDE.md `symbolCount` display + MCP-connect troubleshooting).

## [7.8.4] — 2026-09-02

Accessibility follow-ups from 7.8.3 — make the framework connect and display cleanly across setups.

### Changed
- **`CLAUDE.md` "Symbols indexed" now renders (`#cache-aligner`, T-2026-09-02-001)** — 7.8.3 moved volatile display to the trailer but left it unpopulated; `loadParadigmFiles` now fills `meta.symbolCount` from the scan-index. `generatedAt` is intentionally left unpopulated (a per-sync timestamp would dirty `CLAUDE.md` in git on every sync); `paradigmVersion` keeps its schema-version default.

### Fixed
- **MCP-connect troubleshooting for non-Claude-Code clients (`#mcp-config`, T-2026-09-01-005)** — verified against primary sources that **none** of Cursor / Cline / Continue / Claude Desktop / VS Code expand `${VAR}` inside the MCP `env` block, confirming 7.8.2's Claude-Code-only PATH augmentation is correct and cannot be safely extended (a literal `${PATH}` would break PATH on those clients). Added a `paradigm://guidance/troubleshooting` section explaining the macOS GUI/non-login PATH gap and the per-client fix (inherit the parent environment, or set an absolute-path `command` — never `${PATH}` in a non-expanding client's `env`).

## [7.8.3] — 2026-09-02

Ideas surfaced by a hard assessment of [Headroom](https://github.com/headroomlabs-ai/headroom) — adopted natively where they were Paradigm-shaped, delegated where they were host-layer. The compression engine itself was **not** adopted (host concern; a lossy black box in front of the deterministic meaning-graph would violate the fail-closed thesis).

### Fixed
- **The learning loop was silently broken — now closed and falsifiable (`#nomination-engine`, T-2026-06-13-004)** — the postflight learning chain (`recordWorkLog → runPostflightLearning → autoPromoteJournalEntries`) fired only from `settleParentIfComplete`, gated on a completed task having a `parentTaskId` with all siblings terminal. A **standalone/root task completion — the common case — fired nothing**, and `runPostflightLearning`'s zero-journal early-return was byte-identical to a healthy pass, so the broken loop was indistinguishable from a quiet one (it wrote 0 journals, invisibly). Now: (1) a new `settleLeafTask` runs the full chain for a parentless terminal leaf (mutually exclusive with the parent-settlement path — no double-fire); (2) a **liveness invariant** — every pass appends `postflight-live{journalsWritten}` or `postflight-noop{reason}` to `.paradigm/events/postflight-liveness.jsonl`, and `paradigm doctor` gained a "Learning liveness" line (journals-per-completion with a real denominator, flatline warning) so broken ≠ healthy is now observable; (3) session-mined failure signals (overrides, dismissed/revised verdicts) enter as **floor-trust provisional candidates** staged for the Classroom gate — never auto-promoted into notebooks. Falsifiable: reverting the wiring makes the guard tests 5/5 fail. Steals the *trigger discipline* (close at session boundary) from Headroom's `learn`; keeps Paradigm's *gate* (adjudicated promotion).
- **`warpline admit` dumped a 4.4 MB uncapped change list (`#warpline-cli`, T-2026-07-17-009)** — the non-JSON `agentChanged`/`otherChanged` output printed the full array to stdout. A new generic **spill-and-handle** primitive (`spillLargeOutput` / `retrieveSpilled` in `@a-company/premise-core`, generalizing `graph_generate`'s spill-to-file pattern) now caps the inline list at 50 + total, spills the full set to `.paradigm/spill/{handle}.json`, and prints a handle. Lossless, retrieve-on-demand.

### Added
- **`paradigm_retrieve` MCP tool (`#paradigm-retrieve`)** — rehydrates any spilled large payload by handle (with offset/limit windowing and a path-traversal guard). The retrieve half of spill-and-handle; the deterministic, structured answer to Headroom's CCR for the non-graph payloads Paradigm's semantic projection can't bound.

### Changed
- **`CLAUDE.md` generation keeps a byte-stable cacheable head (`#mcp-config`)** — the generated project `CLAUDE.md` sits in the host's KV-cached system-prefix, but `paradigm sync` rewrote volatile content (version, symbol counts, timestamp, current arc) near the *top*, busting the whole project's prompt cache on every version bump / reindex. The generator now splits into a byte-stable HEAD (structure, legend, conventions) and a volatile TRAILER below a marker; volatile values are relocated, not lost. Adopts Headroom's CacheAligner principle (stable prefix, volatile-at-end) as an authoring rule; new `paradigm://guidance/docgen` topic documents it. (Follow-up T-2026-09-02-001 wires the loader to populate the trailer's new symbol-count/generated/arc display.)

## [7.8.2] — 2026-09-01

### Fixed
- **`paradigm_search` never matched multi-word / descriptive queries (`#symbol-index`)** — `searchSymbols` tested the *entire* lowercased query as one literal substring against symbol / description / tags / componentType, so any multi-token query (e.g. `"session recovery checkpoint"`) returned 0 results despite the tool advertising name + description + tags + fuzzy matching. The names-only Levenshtein fallback (cap 3) never rescued a phrase either. `searchSymbols` now tokenizes on whitespace, matches entries on ≥1 token across a per-entry haystack, and ranks by matched-token count → symbol-name match → shorter symbol. Single-token queries keep the exact prior substring behavior (no regression). Fix lives in `@a-company/premise-core`; a rebuild is required for the MCP server to pick it up. 8 new tests.
- **`paradigm purpose validate <file>` silently reported "Found 0 purpose files" (`#purpose-validate`)** — the command globbed `**/.purpose` with the argument as the glob cwd, so a *file* path yielded a non-directory cwd → 0 matches → a green pass. It now `stat`s the path: a `.purpose` file is validated directly, a directory globs as before, a missing path or a non-`.purpose` file each emit a clear error and exit 1.
- **Generated MCP config couldn't find `paradigm-mcp` in GUI/non-login launch contexts (`#mcp-config`)** — the generated MCP config launched the server with a bare `command: paradigm-mcp` and no `env`, so when Claude Code spawned it from a PATH-deficient context — the classic macOS GUI/non-login-shell gap where `/opt/homebrew/bin` is missing from PATH — the command failed to resolve and the server never started. For **Claude Code** (whose `${VAR}` expansion in `.mcp.json` is confirmed) the generator now emits an `env.PATH` **append** form, `${PATH}:/opt/homebrew/bin:/usr/local/bin:${HOME}/.local/bin:${HOME}/.npm-global/bin` (Windows: `${PATH};${APPDATA}\npm`), which **augments — never replaces** — the inherited PATH so the global bin dir resolves. `command`/`args`/`cwd` are untouched. **Scope is deliberately Claude-Code-only:** for every other client (Cursor, Cline, Continue, Claude Desktop) `${VAR}` expansion is unconfirmed, and neither augmentation form is safe without it — an unexpanded literal `${PATH}` would *destroy* PATH, and a static absolute list would *replace* it (regressing nvm/Volta users) — so those clients keep the bare command (today's behavior, no regression) until their expansion is verified. The config is a **committed, per-machine artifact** regenerated by `paradigm sync` / `paradigm mcp setup`. Same launch-context-independence class as 7.8.1's project-root fix. New shared `mcpServerEnv()` helper; new tests.
- **Stop-hook false-green when the CLI is absent (`#hooks`)** — every `paradigm` call was guarded by `command -v paradigm … || true`, so a *missing* CLI was byte-identical to a *clean* run. The hook now resolves `PARADIGM_BIN` once (real `paradigm`, else an `npx --no-install` probe that can't auto-install the unrelated public package, else none), emits a loud stderr banner and a fail-closed blocking violation when none is found, and the exit-127 compliance-run branch is gated on availability so a missing CLI reports exactly once with an actionable install hint (a present-but-crashing CLI still trips it). 4 new tests.

### Changed
- **Session-recovery banner annotates the checkpoint's source branch (`#session-tracker`, TD-2026-09-01-136)** — recovery stays deliberately branch-blind (filtering by branch would blank recovery right after a branch switch), but `SessionCheckpoint` now carries the branch it was saved on and the recovery preamble appends `(from branch <saved> — you are now on <current>)` when they differ, making cross-branch checkpoints legible instead of confusing. Also corrected two stale "7 days" docstrings and the mirror `.purpose` aspect to the real 30-day retention window. 4 new tests.

## [7.8.1] — 2026-08-25

### Fixed
- **Session checkpoint / recovery reliability (`#session-tracker`)** — `paradigm_session_checkpoint` / `paradigm_session_recover` scattered state across launch contexts, so checkpoints often failed to recover ("something around the Claude directory location", reported by multiple instances). Root cause: the MCP server derived the project root from `process.argv[2] || process.cwd()`, and the plugin manifest passed `"."` with no pinned cwd, so `resolve(".")` hashed whatever directory Claude Code launched from — different launch contexts hashed to different `~/.paradigm/sessions/{hash}/` buckets. New `resolveProjectRoot()` anchors the root independent of cwd (explicit hint → `$PARADIGM_PROJECT_DIR` / `$CLAUDE_PROJECT_DIR`, which Claude Code sets in every MCP server's env → walk up to the nearest `.paradigm/` → cwd last); the plugin `.mcp.json` now passes `${CLAUDE_PROJECT_DIR}`. Also: breadcrumb rotation so `session_recover` returns the real previous session instead of the current empty one; the checkpoint retention window widened 7 → 30 days (a fortnight-old checkpoint used to silently vanish); and a latent crash on summary-less breadcrumbs is guarded. 10 new tests.
- **Syllabus validation fixtures were a time-bomb (`#syllabus`)** — hardcoded `2026-06-01` ratification dates + a 30-day TTL made four status tests fail once real time passed the TTL. Fixtures are now time-relative; `validateSyllabus` logic unchanged.

## [7.8.0] — 2026-08-24 — Warpline: field-test readiness (experimental, in progress)

**Warpline is very much in progress** — an experimental package (`@a-company/warpline`, 0.2.0), bundled with the Paradigm CLI but not yet a finished product. This release merges a long-lived feature branch: the deterministic merge-adjudication substrate ("meaning judges, bytes execute, disagreement fails closed") reaches the point where a pre-registered field test *can be run* on a real app. Nothing here changes the Paradigm framework's own surfaces; treat every Warpline feature as a research instrument, not a stable API.

### Added — Warpline
- **M2.5 durable branches, merged by meaning** — branch/switch/checkout, multi-branch log/diff/show, protected `main` (anti agent-self-merge gate), merge-by-meaning that fails **closed** on blind classes. The founder's divergent-branch falsifier passes (config×code + no-shared-token invariant held, not silently sealed).
- **Field-test run pipeline** (`warpline field oracle | cards | fallback | judge | join | score`) — the full harness for a pre-registered study: a CLEAN-seal green-gate oracle with the both-parents power rule, resolve-time blinded rating cards, a hash-chained tamper-evident denominator ledger with write-before-reveal + git-witnessed heads, a cold LLM-judge instrument (blocking twin-invariant + injection-corpus pre-flight, N=3 majority), and a §-by-§ falsifier report (two-denominator bounds, Wilson-gated seed calibration, honest INCONCLUSIVE/VOID defaults).
- **M3-lite integrity** — Ed25519 **agent-signed strands** (signature bound into the pickId, human-gated key mint), `warpline fsck` (fabric + objects + refs + registry + signatures in one verb), and **auto-resolve grants** (`warpline grant auto-resolve`): a human-issued, scoped, expiring, revocable exception that lets agents continue through KNOTs on long autonomous builds — off by default. Adversary falsifier green. The human/agent boundary is enforced procedurally (permissions + gates); agent-to-agent attribution is cryptographic. Honest limits are documented, not hidden.
- **Pre-app kit** — `warpline field seed corpus|planted|classify|verify` and `warpline field init-subject`, so an operator can seal the injection corpus + planted control and bootstrap a subject app; `field seed verify` runs the run's own loader as a pre-freeze proof.
- **Operator runbook** (`docs/guides/warpline-field-test-runbook.md`) and the ratified, locked pre-registration v2.

### Notes
- **Experimental.** `@a-company/warpline` is 0.x; the interface will keep moving. The field test itself has not been run — the remaining steps require a subject app and are founder-gated (see the runbook's §C freeze checklist).
- Also included from the branch: the Academy / Classroom experience (7.6.x–7.7.0 entries below) already merges to `main` with this release.
- Still experimental surfaces report their own versions until a publish.

## [7.7.0] — 2026-06-25 — The Academy chrome: Roster · Rap Sheet · Agent Locker (experimental)

The Academy was a single Term Board. This makes it a navigable surface — the gated-learning ledger you can actually read.

### Added
- **Tabbed Academy** (`#ClassroomSection`): Term Board · **Roster** · **Rap Sheet** · **Agent Locker**, with the Bootstrap Doorway still gating an un-bootstrapped project.
- **Roster** — per-enrolled-agent curriculum **traffic-lights**: a colored light for syllabus health (`current`/`stale`/`broken`/`expired`), a one-line "what this means" hint, and the agent's certified / on-trial counts. Data from `/api/classroom/status`; no new endpoint.
- **Rap Sheet** — the **learning lineage**: a new read-only `GET /api/classroom/rapsheet` joins the three loop spines (born = the cert ⋈ applied = `notebook-refs.jsonl` by entryId ⋈ broke = `field-failures.jsonl` by entryId). Each certified learning is traced born → applied N× → broke (→ spawned scenario). The honest-null thesis made visual: a learning applied without ever breaking reads **"untested, not proven,"** never green — `breaks: []` is surfaced as exactly that.
- **Agent Locker** — per-agent notebook vetting via a new read-only `GET /api/classroom/locker`, scoped to the **project roster** (enrolled agents ∪ agents with a project notebook, not the whole installed library). Each agent's entries (global overlaid with project, deduped by id) are split **Vetted** (`trust: certified`) vs **Backlog** (provisional / external / legacy-untiered — knowledge not yet earned), each row carrying its trust badge, applied·broke counts, scope and confidence. Legacy auto-promoted entries (no trust) read as backlog, never vetted.
- **Trust-ladder badges** — a unified `TrustBadge` renders the tier consistently across Staged + Locker: certified (green) ▸ provisional (orange) ▸ **external** (cyan, dashed — the foraged, context-excluded floor), so the trust gradient reads at a glance.
- **University course PARA 901 — "The Academy: Gated Learning (the Classroom)"** (first-party pack → 6.6.0): a 6-lesson course (note + quiz each, 24 questions) teaching the whole model — provisional-by-default, the two loops → one certifier, study-hall-stages-vs-class-certifies, THE STAND (dissent-first, no-scenario-no-assessment, refine = "X except Y"), Expeditions (the 5-gate firewall, refine-as-localization), and reading the honest (often null) scoreboard + the four Academy tabs. Authored by the team (Scholar brief → Sheila structure → Loid loop-accuracy review); teaches the context-firewall as a **structural** guarantee and hard-demote as intended-next (not shipped), per the accuracy pass. This is "the huge agent-learning change, taught."

### Notes
- Still **experimental**. `bin/paradigm` (Homebrew) still reports 7.6.x until a publish.

## [7.6.1] — 2026-06-25

### Fixed
- **`#notebook` / the gated promote path** — promoting two or more **distinct** learnings that shared a concept slug silently collapsed them into one notebook entry, the last write clobbering the rest (`addNotebookEntry` derived the id from `concepts[0]` alone, with no read-before-write). Surfaced live running the first real Expedition term: three foraged externals all tagged `[expedition, source:external, typescript, architecture, …]` certified as **one** entry. Two-part fix: (1) the id slug is now drawn from the **topical** concept, skipping grouping/structured tags (`expedition`, `source:external`, `tier:a`); (2) a **collision guard** — when the base id is already held by a genuinely different learning (different source lore id *and* different content), a stable content discriminator is appended so neither is lost. Re-promoting the same evolving insight still updates one entry ("latest measurement wins"). Filed `T-2026-06-25-012`; 3 regression tests.

## [7.6.0] — 2026-06-25 — The Academy: the Classroom you can see, run, and forage (experimental)

7.5.0 shipped the Classroom *engine* — but it had never run a term and had no GUI. This makes it **real**: bootstrapped on a project in two calls, a visible Suite surface, the first live gated term run end-to-end, the two competing learning loops reconciled in data, and agents that forage the open web. Still **experimental**. Spec `docs/specs/classroom-experience.md`; decision `TD-2026-06-25-044`.

### Added
- **The visual Academy Suite section** (the long-tracked #30), read-only: a `/api/classroom` router (`/status`, `/staged`, `/certifications`, `/refinements`) + a `ClassroomSection` — the **Term Board** with the *honest ghosted-denominator scoreboard* (a null `repeat-failure-rate` reads "no settled exams yet," never a confident green), the Bootstrap Doorway empty-state, and `GATED`/`LEGACY`/`SURVIVED`/`OVERTURNED` badges. Portal-gated `^local-only ^read-only`.
- **`/paradigm:forage` — Expeditions:** agents forage the wild (Reddit · Medium · articles · Anthropic docs) for **cited** external candidates, staged at the floor `trust:'external'`, never certifying. The firewall: cite-or-drop, per-tier confidence caps, an intake breaking-scenario authored against *our* repo (no scenario → Field Notes), conflicts as challengers, and the field as the final examiner.
- **The gated promotion path:** `gatedPromoteJournalEntry` + the `paradigm_classroom_promote` MCP tool — a `/class` sign-off promotes to provisional with a cert stamped `certifiedBy:'peer'|'quorum'` (no 0.8 floor; the human's ruling *is* the gate), distinct from the legacy auto-promote's `'gate'`. The two-loops **visible-quarantine** resolution: the GUI derives GATED vs LEGACY from `certifiedBy`.
- `paradigm_journal_record` gains an optional **`provenance`** envelope (`source`/`trust`/`sourceSet`) — the staging plumbing for foraged knowledge (backward-compatible; omitted ≡ unchanged output).

### Changed
- **`/paradigm:class`** — added **Step 0** (the Orientation cold-start divert, so a fresh project isn't an empty review) and rebuilt the review arm as **THE STAND**: a fixed dissent-first turn order, the one causal question with a *rule-or-interrogate* fork, `@`-interrogation on the record, a refine read-back, the "no one could break it ⇒ *untested, not strong*" rule, and an External-candidates section (citation-first, no benefit-of-the-doubt, provisional ceiling).
- `/api/classroom/staged` reads **gated** journal candidates (not the Ambient nomination firehose) and excludes already-promoted entries.

### Fixed
- **`#aspect-graph`** — an aspect declared with a leading `~` key (e.g. `~determinism`) was indexed under a **double-tilde** id and was unreachable by `aspect_check`/`aspect_get`, while `purpose_validate` still passed clean. Root-fixed in the `premise/core` aggregator (idempotent symbol prefixing) + a canonicalize-and-dedup at the aspect-graph DB layer. A green validate is **not** proof an aspect is queryable.
- **`#essence-hash`** — the `f:N` slot-substitution regex matched `f:N` *inside string literals* (`str:"f:0"`), silently corrupting code-unit content-addresses. Fixed with a U+001F-anchored slot token + a regression test.
- **`#git-exec` / the `/api/warpline` route** — argument-injection hardening (`--end-of-options` on every user ref), a real `isRef` allowlist validator (its docstring had over-claimed), `portal.yaml` gates for `/api/warpline`, and a `127.0.0.1` bind default so the `^local-only` gate is enforced at the socket.
- **`#oracle`** — positive test coverage for the previously-untested `agreeConflict` + `divergeGitOnly` confusion-matrix cells.

### Docs
- `docs/specs/classroom-experience.md` — the full Academy experience vision (the conversation model + the GUI) and the Expeditions external-knowledge design with its ratified trust/trigger decisions.

## [7.5.0] — 2026-06-22 — The Classroom: agents that learn from failure (experimental)

The biggest change to how agents learn since the notebook itself — shipped **experimental** (the engine is built and tested; the skills are drafts and it hasn't run a full term yet). A new model: **learnings are provisional by default**, and the engine is the *failure → reinforcement* loop, not an entry exam. A certified learning that breaks in the real work is attributed back to the exact entry that caused it, revised down, and corrected — so the team gets *stronger over time*, measurably. Decision `TD-2026-06-19-007`; spec `docs/specs/classroom.md`.

### Added (non-visual engine — the visual Suite "academy" section is tracked as #30)

- **The failure→reinforcement loop** (`#field-failure-reducer`, `#notebook-loader`): the keystone. The orchestrator already records *which notebook entries it injects into which agent* (`appliedCount`); we threaded a stable `orchestrationId` to make that an attribution **join key**. At postflight a reducer joins field-failure signals (a reviewer/human `dismissed`/`revised` verdict) back to the entry that was applied, writes `.paradigm/events/field-failures.jsonl`, bumps `appliedAndBrokeCount`, and **revises the entry's confidence down** (via the existing latest-wins path — the long-open down-revision gate, now real). Guards: a break can't be blamed on an entry that was never loaded (no anti-grief), and one revision per `(entry, orchestration)` (durable dedupe, seeded from the ledger).
- **Refinement — "X except Y"** (`#notebook-loader`): a broken learning doesn't just lose confidence, it **accretes an exception** (`{when, then, sourceFailureId}`) — the counterexample becomes part of the rule. The reducer captures the exception *material* mechanically; the corrective prose is authored at the gated `/paradigm:class refine` step (no LLM in the reducer, by design).
- **The decay pass** (`#classroom-decay`): a pending certification that survives a window with no break flips to `survived`; long-unused entries gently decay (silence is signal; no deletion). This is what makes the **repeat-failure-rate honest** — before it, "resolved" meant "overturned" only and the rate was structurally pinned at 1.0; now a mix of survived + overturned yields a real ratio.
- **Certifications + the scoreboard** (`#classroom-metrics`): every promotion writes a `pending` `classroom-certifications.jsonl` row that the field later flips to `survived` or `overturned`. `paradigm doctor` gains a **Classroom / learning health** section showing the per-agent and global **repeat-failure-rate** (team stronger ⇔ the same learning doesn't break twice) — computed in one canonical place in `@a-company/premise-core`, shared with the `paradigm_classroom_status` tool so the number can't drift.
- **Curriculum artifacts** (`#syllabus-loader`, `#scenario-loader`): a per-agent `.syllabus` (under `.paradigm/curriculum/`, reusing the protocol machinery — with `current|stale|broken|expired` gate-zero staleness), and a **scenario bank** — where every field failure becomes a reusable test-case scenario, so the next assessment can probe the blind spot that the field (not the same-family peers) discovered. Plus `paradigm_syllabus_*` / `paradigm_scenario_*` / `paradigm_classroom_status` MCP tools.
- **The two skills** (drafts, pending UX review — #32): `/paradigm:class` (the **gated** term — the only certifier; peer-refutation with "no scenario, no assessment", a de-anesthetized review gate that shows dissent first) and `/paradigm:study-hall` (the **autonomous** half — follows the approved curriculum, drills the scenario bank, **stages** candidates, and can never certify or write a notebook).
- **`#scan` ingests bare-string flow steps** — `parseFlowSteps` now captures the `- "#symbol"` step form, fixing flows that silently never reached `flow-index.json`.

### Provenance

- `NotebookProvenance` gains `source: 'external'` + a `trust` tier + `sourceSet`, so a learning scraped from a source is distinguishable from one earned in the field (additive, backward-compatible).

### Tracked (not in this release)

The visual Suite **academy** section (#30 — roster, protocol browser, local+global notebook vetting, the game-y enact-change UI), Phase 3 falsifiability hardening (#31 — poison-pill control + peer-catch-rate + doctor alarms), proving the skills with a live term (#32), Paradigm University content (#33), and the nevr.land registry impact (#34).

## [7.4.0] — 2026-06-18 — The symbol graph becomes visible (experimental)

An experimental wave. The npm-facing change is small and sharp; the bulk is the **Conductor native-app revival** (macOS, not an npm artifact) merged in from the long-lived `conductor-revival-phase0` branch. Shipped behind the *experimental* label — the surfaces are real, built, and tested, but young.

### Added

- **Render-by-projection — `paradigm graph slice`** (`#graph-slice-projector`, experimental): a new CLI command + `paradigm_graph_slice` MCP tool that project a **bounded, deterministic slice of the project's REAL symbol graph** (`#component`/`$flow`/`^gate`/`!signal`/`~aspect`) and emit it as a `mermaid` block (renders anywhere) or a `conductor-visual` envelope. `paradigm graph slice <symbol> [--radius N] [--mode ego|ripple|flow] [--format mermaid|envelope|json] [--as-lightbox]`. Sourced from the **live parse** (aggregate → `buildSymbolIndex` → references + flow membership — the same path `ripple` uses), so it never renders a stale or improvised graph: grounding and rendering become one act, and improvised-mermaid drift is structurally impossible. Bounded (radius 1 / max 3, degree cap 8 + `truncated`), deterministic topology (nodes/edges sorted), fail-loud did-you-mean. Shared projector lives in `@a-company/premise-core`. +18 tests.
- **`#scan` ingests bare-string flow steps**: `parseFlowSteps` now captures the `- "#symbol"` step form (used by Swift/Conductor `.purpose` files) that was silently dropped — the reason some flows never reached `flow-index.json`.

### Experimental — Conductor (native macOS app; built via `packages/conductor/build-conductor.sh`, not published to npm)

- The whole **ATRIUM / THE BRIDGE cockpit revival** merged in: a full-screen N-session fleet cockpit (spine │ ATRIUM conversation │ CHORUS sub-agent rail), real `claude -p` stream sessions with a native composer / voice keywords / interrupt-stop / background-shell inspect-kill, inspectable per-session transcripts, inline decision cards, and **THE LIGHTBOX** visual canvas (offline mermaid + comparison tables).
- **The symbol graph as default discourse substrate** (this wave's headline): Conductor agents now ground proposals and decisions in the real symbol graph and render **native graph slices** in THE LIGHTBOX *by default* (no improvised mermaid) — consuming the `paradigm graph slice` projector above. Hover a decision option to **spotlight its symbols** in the graph while the rest dim. Decisions carry `symbols[]` / per-option `affectedSymbols[]`. A **falsifiable decision-divergence learning instrument** (Loid's gate: a grounded decision logs a learning signal only when you override the recommendation; agreements are the denominator; reopen-after-settle is the stale-graph watchdog) writes to `~/.paradigm/conductor/decisions/*.jsonl` — producer only; the notebook consumer is a tracked follow-up.

## [7.3.0] — 2026-06-15 — Paradigm Suite renaissance

The surfaces catch up to the substrate. A six-lens team audit (decision TD-2026-06-14-853) found the renaissance is a *substrate-to-surface gap*, not fragmentation: the unified Suite shell already exists (`paradigm serve` → one React/Vite SPA, 11 sections), but it was frozen for two months while the v7 task DAG / learned calibration / learning loop shipped — and zero surfaces render them. Direction: **web-primary** (Conductor benched, vscode frozen), Tasks as the spearhead with **story-points = learned calibration estimates** as the headline. Frame: subtractive-then-additive.

### Added

- **WS firehose split into channels** (`#serve`, T-2026-06-15-001 → closes #19): the platform WebSocket `broadcast()` hit every client regardless of what they were viewing. Now it's channel-routed — the channel is the segment before `:` in a message `type` (`agent`/`tasks`/`sentinel`/`symphony`/`ambient`) — and a client can `{ type: 'subscribe', channels: [...] }` to narrow to only what it needs. Backward-compatible: a client that never subscribes defaults to all channels (the old firehose), so nothing regresses; the infrastructure is there for selective consumers (e.g. a native Conductor that only wants `tasks` + `agent`).
- **True two-way GitHub sync — the foundation** (`#task-sync`, `#github-provider`): the GitHub link goes bidirectional, and `done` stops being strictly terminal so a reopened issue can reopen a task. (1) **State machine: `done → open` is now a legal REOPEN** — reopening clears the completion/settlement stamps so the learning loop can re-settle cleanly (mistakenly-completed tasks can be reopened too). (2) The `SyncProvider` seam gains `pull()` + `reopen()` + `edit()` and a provider-agnostic `RemoteState` (structured fields only — never the free-text body, closing the injection vector); GitHub flips to `pull: true` and implements them via `gh issue view --json` / `reopen` / `edit`. (3) A **pure `reconcile()` brain** computes the inbound plan — local stays canonical, a remote change only applies when the implied transition is *legal* (`assertTransition`), an illegal one is a surfaced conflict; symmetric reopen drives a remote-open issue back to `open` on a local `done`. (4) A **`sync-layer`** executes plans **only through the enforced `updateTask`/`completeTask`/`shelveTask` writers** — a pull can never bypass the state machine — plus `projectTransition()` for best-effort outbound push. +20 tests across the seam, the reconcile brain, and the reopen path.
- **Two-way sync — wired to the web + a background poll** (`#task-sync`, `#serve`): the web write verbs (claim/start/done/block/unblock) now **fire an outbound GitHub projection** after the enforced local write (fire-and-forget — a `gh` failure never blocks the response or undoes the write; unlinked tasks cost nothing). A new **`POST /api/tasks/sync`** is the real inbound Pull — it reconciles linked issues back through the enforced writers and returns per-task verdicts (synced/agree/conflict/skipped), broadcasting `tasks:synced` so the board refreshes. And a **background poll** in `paradigm serve` (every 120s, `PARADIGM_SYNC_POLL=off` / `PARADIGM_SYNC_POLL_MS` to tune) pulls linked issues on a timer so the board reflects GitHub changes *without* a manual sync — non-overlapping, self-skipping when nothing is linked or `gh` is unavailable, dies with the process.
- **Two-way sync — the CLI + the web button** (`#task-sync`, `#task-cli`): the CLI verbs (`task start`/`done`/`shelve`, `task edit --reopen`) now project outbound to the linked issue too, and a new **`paradigm task sync [ref]`** does the inbound reconcile from the terminal (per-task synced/conflict/unchanged verdicts; no ref = all linked). On the web, the Tasks GitHub strip's button is now a **real Sync** — it POSTs `/api/tasks/sync`, renders the summary (✓ synced · *N* conflict — amber, never red — · unchanged), makes conflicted task ids clickable, and degrades to a calm "GitHub not available" hint when `gh` isn't authed; the board also live-refreshes off the `tasks:synced` WS broadcast (so the background poll's changes appear without clicking). The full loop: drag a card to Done → the issue closes; a teammate closes/reopens the issue → the poll (or Sync) moves your card through the **same enforced state machine**.

- **Board-health banner** (`#tasks-section`): the three Cid/Loid governance detections (DAG integrity, settlement-debt, stale claims) were returned on the board but invisible — now a compact, advisory (amber, never red) banner surfaces them at the top of the board, collapsed to a count summary ("⚠ 2 DAG issues · 1 settlement-debt · 3 stale claims") and expandable to clickable detail rows that open the offending task. Self-hides entirely on a healthy board. Makes "Cid surfaces it" true on the web surface, not just via the MCP captain tool.
- **Stale archetype-claim surfacing** (`#captain-board`, governance T-010): an archetype-claimed task that's still `open` (never started) past a 7-day window is a candidate to release back to unclaimed — the board now flags these as `staleClaims[]` (Cid-owned, advise-only). Human/peer claims are sticky and never flagged; release stays a deliberate act, never automatic.
- **Claimant-accuracy guard at settle** (`#task-settlement`, governance T-013): the learning a settlement promotes must credit the agent that *did* the work. An orchestration epic is typically claimed by a generic `orchestrator`, so settling under it would promote the journal/work-log to the wrong notebook. When the parent's claimant is absent or the generic orchestrator, settlement now re-attributes to the **dominant child archetype** (the one owning the most child tasks), so learnings land in the right agent's notebook.
- **Settlement-debt detection** (`#captain-board`, governance T-012): Loid's "a never-settling subtree is a learning blindspot" protocol. The board now flags runs whose children are *all* terminal but whose epic never stamped `settledAt` — work that finished but never closed the learning loop. Detect-only (`settlementDebt[]` on the board); Loid surfaces it, Cid owns any graph fix. Settlement writes `settledAt` only, never status (the one-way arrow stays intact).
- **`blocked_on` auto-clear** (`#task-loader`, governance T-008): a `blocked_on` reason was set by Cid's `advance` but nothing ever cleared it — the CLI/board showed a task as blocked until a manual edit. Now, when a task goes terminal, any dependent that was blocked AND whose `dependsOn` are *all* now terminal has its `blocked_on` cleared automatically. Conservative: only clears when there's a real structural dependency edge to the just-finished task (a `blocked_on` set for a non-dependency reason is left for a human to clear); gated on the terminal transition so it can't recurse. +3 tests.
- **Aggregate-on-settle — the calibration loop closes itself** (`#calibration`, governance T-011): learned story-points only refreshed when a human ran `paradigm calibrate` by hand — the actuals captured during orchestration piled up while the table the Tasks moat renders went stale. The aggregation (read actuals → group by archetype×taskType → p10/p90 bands at n≥8) was extracted from the CLI into a shared `paradigm-mcp` util (`calibration-aggregate.ts`, so the settlement chain can call it — MCP can't import the CLI), and `runSettlementChain` now folds it in as a best-effort adjacent step: the moment a task subtree settles, the learned table is rebuilt, so estimates stay current automatically. `paradigm calibrate` keeps its rich report but now shares the one write path. +5 tests (the learned-graduation path proven end-to-end on disk). The mtime-cached loader picks the refresh up transparently.
- **Tasks section — review polish batch 2** (`#tasks-section`): four more team-review refinements. A **collapsed calibration strip now shows a one-line "{pct}% · {graduated}/{total} learned" summary** and force-expands on a cold-start project (the moat is never fully hidden). **Cold-start CellGrid cells now ramp by progress-to-graduation** — a cell with `n=5` actuals looks visibly closer to learning than an empty one, with an in-cell "{n}/8" tick, so the grid reads as a live map of where calibration is forming, not a dead texture. **`proposedClaimant` is surfaced** as a subtle "→ owner" hint on unclaimed cards (Cid's suggestion, distinct from a real claim), and an empty Unclaimed lane is hidden rather than shown as an alarming orange void. **Cross-run `dependsOn` ids now resolve** via `/api/tasks/:id` (deduped, cached) so the Inbox dependency chain stops rendering real deps as "unknown". Also fixed a latent crash — `blocked_on` (a reason string) was mistyped as an array and `.join()`-ed, which would throw whenever a blocked task rendered.
- **Full-forest captain board** (`#captain-board`, governance T-009): the board was run-centric — it only surfaced orchestration epics + their children and the ripple-ranked unclaimed pile, so a human/CLI-**claimed standalone task** (no orchestration parent) was *invisible* on the board. The swim-lanes literally couldn't show claimed work. Added a `loose` category to `assembleCaptainBoard` — non-terminal root tasks that are neither a run nor unclaimed (claimed standalone + in-progress unclaimed standalone) — which the Tasks board renders as claimant lanes (Cid's "see the whole forest" protocol, TD-2026-06-14-467). Loose nodes carry the same estimate + taskType enrichment as run nodes.
- **The agent face gets enforced write verbs** (`#tasks-section`, `#task-loader`): the Inbox and detail panel can now **claim / start / done / block / unblock** a task — the change the team review ranked highest for making the agent-experience first-class instead of read-only. Crucially, this does **not** bypass enforcement: a new write router exposes narrow `POST /api/tasks/:id/{verb}` endpoints that each **proxy the same `updateTask` state-machine path** the CLI/MCP use, so `assertTransition` and the settlement/learning chain fire identically — a browser POST is just another caller of the one enforced writer. The claim verb carries the captain's guard (an archetype claim can't displace a human/peer claim → 409), illegal transitions 409, and a successful settle broadcasts a live `agent:annotate` badge on the task's symbol so the board reflects it in real time. Verbs are status-aware (a verb that would 409 isn't shown), and "Claim to me" resolves the human ref via `/whoami`. Routes declared `^write-capable` in `portal.yaml` (distinct from the read router's `^read-only`).
- **Tasks section — team-review fixes** (`#tasks-section`, `#calibration`): a 6-lens design review of the shipped section drove a batch of high-impact-per-effort fixes. **`taskType` is now plumbed end-to-end** — `/api/tasks` and `/board` attach the classified family per task, so the calibration cell→board filter (the moat's headline interaction, a guaranteed dead-end before) actually works; the card now names the producing `archetype×taskType` cell so an estimate is auditable against the grid. **Confidence drives type scale** — a learned story-point keeps the big green treatment, a cold-start `~prior~` shrinks and leads with its label (the loudest pixel is now always the most trustworthy one). **Claimant lanes resolve to their Team color** (no more hashed hues for named agents) with a widened distinct fallback. **The cold-start strip now names the way out** (`paradigm calibrate`). **GitHub strip honesty** — the un-performable "Pull" button is relabeled "Sync via CLI ↗" and the always-0 "drifted" stat is cut. Human-claimant inboxes no longer assert a calibration % (a category error — learned bands are archetype-keyed). The captain board's governance backlog is now claimed by its owners, so the swim-lanes demonstrate real multi-claimant load.
- **`loadLearnedTokenTable` is mtime-cached** (`#calibration`): the Tasks surface read the learned table 3× per 10s poll per tab (uncached `readFileSync`+`JSON.parse` on the event loop); now cached by file mtime, reloading transparently on any `paradigm calibrate` write.
- **DAG integrity validator** (`#task-loader`, `#captain-board`): the first governance-backlog item (T-2026-06-14-007). `assertTransition` validated task *status* but nothing validated the *graph* — a cyclic or dangling subtree never settles and the learning loop never closes on it. New `validateTaskDag()` detects self-parent, dangling `parentTaskId`/`dependsOn` (refs to nonexistent tasks), and cycles (iterative DFS over parent ∪ dependsOn edges, each cycle reported once, diamonds safe). Cid surfaces violations on the captain board as an advise-only `integrity[]` field — never auto-edits, never blocks (per TD-2026-06-14-467). +7 tests.
- **The Tasks section — Inbox/agent face, live agents, GitHub strip + detail panel** (`#tasks-section`): the first cut, completed. An **Inbox tab** is the agent face of the same task object — a claimant pill-row (Me, resolved via a new `GET /api/tasks/whoami`, + one pill per agent) drives a focused single-claimant column with a rolled-up calibration header, a NEXT-ACTIONABLE hero card, a dependsOn chain ribbon, and "inbox zero" empty states. **Live agents**: each card registers by its derived symbols and consumes the existing agent-effect store (`useTaskAgentEffect`), so an agent's `highlight`/`annotate` pulses/badges the matching card — the board is now somewhere Cid can drive attention live. A **GitHubSyncStrip** footer aggregates per-task sync state with an affordance-only Pull (copies the `paradigm task sync` CLI line — the read router never mutates). A right-slide **TaskDetailPanel** opens on card click: full dependsOn DAG, estimate+provenance breakdown, symbol chips, GitHub section, related lore. The `/api/tasks/*` routes are declared read-only in `portal.yaml` (`^local-only`, `^read-only`), matching the existing platform routes.
- **The Tasks section — Board view, swim lanes + the calibration hero strip** (`#tasks-section`): the spine and the moat-proof. The Board (now the default view) renders **people swim-lanes** — one lane per claimant, colored to match their Team-section identity (agents-as-teammates), each lane header showing name · count · **summed story-points**, plus trailing Unclaimed and Done lanes. A LaneModeToggle regroups the same cards by Claimant | State | Symbol/Flow (persisted). A FilterBar (status/priority/search) narrows the board. Above it sits a **default-on, collapsible calibration hero strip** — an archetype×taskType CellGrid where graduated cells glow solid in agent-color (●) and cold-start cells dim to `░`, with a coverage StatCard ("calibrated cells {pct}% · {graduated} of {total} graduated"). Renders honestly cold-start: an all-`░` grid with a "learning in progress" badge and an all-Unclaimed board, both styled to read as intentional. TaskCard + CalibrationBlock from the prior round render verbatim on the board.
- **The Tasks section — scaffold + List + the calibration moat** (`#tasks-section`): the spearhead surface, first slice. A new Platform section (`▤ Tasks`) following the established lazy-section pattern — header band with a live `{n} open · {n} in-flight` stat + a Board|List|Inbox ViewSwitcher (List wired this round; Board/Inbox next). The headline is real on every card: a **CalibrationBlock** renders the task's story-point (a tunable token-band→Fibonacci mapping) with a green `◆ LEARNED n{count}` badge when the estimate is learned from actuals, or a dimmed `~prior~` when it's a cold-start guess — the learned-vs-prior contrast IS the moat made visible. TaskCards clone the `.lore-card` aesthetic, color claimants via the Team section's `AGENT_COLORS` (agents-as-teammates), and badge GitHub-linked tasks. Design chosen from a three-direction team design pass: "Crew Board" spine + calibration hero strip + scoped Inbox lens.
- **Learned-calibration estimates, surfaced** (`#calibration`, `#tasks`): the planner's `resolveAgentEstimate` always *had* the sample count `n` and learned-vs-prior provenance in its `LearnedBand` cells — it just discarded them, returning bare `{min,max}`. Widened it to `{min, max, n, source:'learned'|'prior'}` (additive — `{min,max}` callers unaffected) and added `estimateForTask()` (resolves the responsible archetype → classifies the blurb → looks up the band) and `assembleCalibrationGrid()` (the archetype×taskType grid + coverage). `/api/tasks` and `/api/tasks/board` now attach a computed `estimate` per task, and a new `/api/tasks/calibration` serves the grid. This is the data spine for the Tasks section's headline feature — story-points = estimates *learned from the team's own actuals*. +8 tests. (Renders honestly cold-start: with no `token-estimates.json` every cell is `source:'prior'`.)
- **The v7 claimant task DAG is web-reachable** (`#tasks`): a new read-only `/api/tasks/*` route — `/` (list, with `status`/`priority`/`tag`/`claimant` filters), `/board` (the captain run-DAG, lifting `assembleCaptainBoard` onto HTTP for the first time — it was MCP/CLI-only), `/inbox?kind=&ref=` (a claimant's active tasks), and `/:id`. Owns no storage; task mutation stays on the CLI/MCP write path with its state-machine enforcement. `tasks` is now an always-on Platform section. This is the data spine the Tasks UI renders.
- **Claimant query primitive** (`#task-loader`): `TaskFilter` gained a `claimant` field (match by `ref`, narrow by `kind`) and a `tasksForClaimant()` convenience (active-by-default, generous limit) in `paradigm-mcp`. The `Task` already carried `claimant`, but nothing could query on it — the prerequisite for both the agent claimant-inbox and the human swim-lanes. +5 loader tests.

### Fixed

- **The build hole** (`#serve`): `build:platform-ui` was orphaned from the main `build` chain, so `paradigm serve` shipped a 2-month-stale committed SPA (frozen 2026-04-22). Wired `build:platform-ui` into the `build` script — a clean build now regenerates the platform-ui dist. Without this, any Suite work would have shipped invisibly.
- **`paradigm serve` crashed on boot** (`#serve`): the canvas routes registered the Express-4 bare-wildcard pattern `/files/*`, invalid under Express 5 / path-to-regexp v8 — the server threw `PathError` before listening. Resolved by removing the canvas section (below); `serve` now boots clean.
- **Port collision is no longer fatal** (`#serve`): when `--port` is not pinned, `serve` auto-increments through up to 10 sequential ports instead of erroring on `EADDRINUSE`. An explicit `--port` still fails fast.

### Removed

- **The duplicate `lore-ui` + `graph-ui` standalone SPAs, deleted** (`#serve`, ~135 MB): two whole Vite apps that were verbatim older twins of the `lore` and `graph` sections already living inside the Platform. Removed the packages, their orphaned `build:lore-ui`/`build:graph-ui` scripts, and their `lore-ui/dist`/`graph-ui/dist` entries in `files`. The bare `paradigm lore` and `paradigm graph` launchers are **repointed to `paradigm serve`** with the matching section (one UI entry point, muscle memory preserved); their subcommands (`lore list`, `graph generate`, …) and the `src/lore-server`/`src/graph-server` route handlers the Platform sections use are untouched. (Folding standalone `sentinel/ui` + `university/ui` into their existing sections is deferred — needs a parity check.)
- **Canvas section deleted** (`#canvas`): the Craft.js design-editor section (~26 UI files + backend route + ~234-line CRUD API) was confirmed dead chrome — stub CSS serializer ("coming in Sprint 1"), zero `.canvas` files anywhere, empty symbols map, no substrate linkage, frozen since March. It was also the source of the boot crash above. Removed the section, route, nav/command/shortcut entries, and `.purpose` coverage. The graph section's own (unrelated) canvas is untouched.

## [7.2.0] — 2026-06-13

**Enforcement made true + task management for humans.** Two arcs: v7's "Teeth" are completed (enforcement now verifies that work *happened*, not just that a tool was pinged), and the task system gets a human-facing CLI plus provider-agnostic external sync (GitHub out of the gate, fully local-first).

### Added

- **A human-facing `paradigm task` CLI** (`#task-cli`): tasks were agent/MCP-only — a human couldn't capture or triage one without invoking an AI agent (the #1 personal-use blocker from the task-system audit). Now there's `task add/ls/start/done/show/shelve/edit`, a thin local-only skin over the existing store (no new schema). Highlights: **2-second capture** (`task add fix the parser` — variadic, no quotes, prints the id first), human-friendly refs (`@last`, short suffix `004`, fuzzy blurb match — never guesses on a destructive op), a grouped **triage view** (`task ls` = active by default, priority-ranked, `(you)` vs agent ownership, blocked markers, `--board` for the full run-DAG via the captain board), and `task done` closes the learning loop **from the terminal**. CLI-created tasks stamp a `human` claimant. The competing `thread todo` store is deprecated in favor of `task add` (with an explicit `--from-thread` import). Fully local — zero external dependency.
- **Provider-agnostic external sync, GitHub out of the gate** (`#sync-provider`, `#github-provider`): tasks can now project to an external tracker — one-way (task → issue), with the local YAML store remaining the **canonical source of truth**. A thin `SyncProvider` seam (designed to be agnostic-*ready* for GitLab/Jira/others, with **GitHub the only implemented provider**) shells `gh` — no OAuth, no server, no token in config. `task push` creates/links a GitHub issue and writes the link into the generalized `external_ref` (`{kind}`→`{provider}`, healed on read); `task link` records a link with no network. **The symbol-aware wedge** — the reason to use this over a raw tracker: `task done` runs **ripple** and prints what else just got fragile, and a commit's `Symbols:` trailer drops a comment on the linked issue (via a best-effort, provider-agnostic post-commit delegate that never blocks a commit). Claimant projection is lossy-by-design: a human claimant → the authenticated pusher (`@me` — GitHub assignees are logins, not emails); an agent/peer claimant → unassigned, never a false human assignment. (Tags + claimant ride in the issue body; arbitrary tags-as-labels are deferred since `gh` rejects labels that don't already exist. Verified live against the repo before release.) **Fully local-first and additive**: with no provider configured everything works unchanged and `push` is a clean no-op; the core never imports provider code; two-way sync and GitLab/Jira impls are gated until a real asker appears.

### Fixed

- **Enforcement verifies *completion*, not *invocation*** (`#orchestration-marker`): the `.paradigm/.orchestrated` marker that satisfies the Stop-hook orchestration-required gate was written on `orchestrate_inline` tool *entry* for **every mode** — so a single `mode=quick` ping checked the box before any agent ran. The framework's "enforcement verifies the work happened" claim was provably false in code. Removed the entry-write; the marker is now written **only by real completion signals** (a `chainLive` settlement, or a captain debrief with real agent verdicts — captured *before* any synthetic fallback so an empty session can't satisfy it). The `mode=quick` tool description no longer claims it "satisfies enforcement." Enforcement now rides the same completion signal as the learning-loop liveness probe: a real run that settled and cross-checked. (Completes the unshipped third leg of v7's "Teeth.")

## [7.1.0] — 2026-06-13

**The v7.x fast-follows** — completing the loop-closure work v7.0 deliberately scoped down. All three execution worlds (MCP, CLI, Symphony/peer) now close the learning loop through the same settlement primitive; token estimates become learned from actuals; and the notebook learning loop's silent open-loop bug is fixed. The belief-delta promotion *gate* was deliberately deferred after adversarial review found it unfalsifiable — v7.1 ships its measurable prerequisites instead.

### Added

- **The CLI orchestrator joins the loop** (`#task-bridge`): v7.0 closed the learning loop only for the MCP path; the standalone `paradigm` CLI orchestrator emitted no tasks and completed via an in-memory marker. A new `core/task-bridge.ts` adapter mints an epic + per-stage task DAG at run start and calls `completeTask` as stages finish — which triggers settlement and the `chainLive` learning chain exactly as the MCP path does. Wired into both the solo and multi-stage orchestration paths; every bridge call is best-effort, so a task-write failure never alters the CLI run. Reuses the low-level `task-loader` primitives via the established relative-import precedent (not the MCP-coupled `emitTaskDag`).
- **Token estimates become learned, not hardcoded** (`#calibration`): the literal "self-improving" payoff v7.0 deferred. The CLI orchestrator now captures each agent's *actual* token usage per `(archetype, taskType)` to `.paradigm/events/estimate-actuals.jsonl` (best-effort, never alters a run). A new **`paradigm calibrate`** command aggregates these into `.paradigm/learned/token-estimates.json` (robust p10/p90 bands, only for groups with ≥8 samples), and the orchestration planner now **prefers the learned table**, falling back to the hardcoded `AGENT_TOKEN_ESTIMATES` only as a cold-start prior. The estimate the planner shows you is now computed from what the crew actually spent.
- **The notebook learning loop actually closes** (`#nomination-engine`): a real open-loop bug — `addNotebookEntry` never persisted `confidence` despite the type requiring it, so a promoted entry's confidence was silently absent. Promotion now writes the entry's `confidence_after` to the notebook (latest measurement wins — deliberately **no** `max()` ratchet, so a belief can still be revised downward later). And a new **promotion-decisions instrument** (`.paradigm/events/promotion-decisions.jsonl`) records `{before (the agent's real notebook prior), after, delta, promoted, priorFound}` on every live promotion decision. *The belief-delta promotion gate itself was deliberately **not** shipped* — an adversarial review found it unfalsifiable (no signal measures whether a promotion was correct, so its bands can't be calibrated) and its ratchet broke downward revision. So v7.1 ships the **prerequisites** — the closed loop + the measurement — and defers the gate until the instrument has real data to set bands from a histogram, not intuition (`T-2026-06-13-012`). The proven absolute `≥0.8` gate runs unchanged.
- **The Symphony/peer path joins the loop** (`!symphony-status-flowback`): the consumer side the emission round deferred. When `paradigm_symphony_poll` delivers a `progress`/`task-complete`/`task-failed` note carrying `metadata.task.taskId`, it now maps it to a local task update (`in-progress`/`done`/`shelved`) — so a peer or Cursor agent reporting completion drives settlement + the learning chain exactly as the MCP and CLI paths do. Best-effort and local-only: a note for a task this machine doesn't have is a clean no-op (the parked multi-machine case), and no flow-back failure can affect `poll`'s behavior.

## [7.0.0] — 2026-06-13

**Close the loop.** A two-slice self-audit (the task system, then the orchestration engine that runs every other audit) proved with file:line evidence that Paradigm *records that it was asked to do the right thing but does not verify it did* — the classifier misroutes silently, the best agents aren't routable, the learning loop's broken state is byte-identical to its healthy state, enforcement checks invocation not work, and the Captain owns nothing. v7 makes the framework's own value proposition **true instead of asserted**, via one keystone: a persisted, symbol-bound, claimant-owned task DAG that orchestration emits, completion feeds back as learning, and Cid captains. It is **not** a project-management product (decision **TD-2026-06-13-718**; design in `docs/specs/v7-close-the-loop.md`).

v7.0 scopes loop-closure to the MCP path; deferred to v7.x: the CLI orchestrator `task-bridge`, a real pre-task confidence prior + belief-delta promotion, the Symphony peer status-flow-back watcher, multi-machine/multi-human teams, and the calibration learned-table.

### Added

- **The Spine — claimant-owned task DAG** (`#task-loader`): the `Task` schema gains a `claimant: { kind: 'archetype'|'human'|'peer', ref }` tagged union (not a flat assignee string), an `in-progress` status (v7.0 ships 4 states; `claimed`/`blocked` are fast-follow), DAG edges (`parentTaskId`/`dependsOn`/`stage`), `started_at`/`settledAt`, and a typed `external_ref` (the orphan `session_link` is lazily healed into it). Storage stays git-native YAML — no SQLite — via edge-list-in-node. A one-function `assertTransition` state machine, a `normalizeTask` load-shim, NaN-guarded sort, an `'active'` meta-filter, and a roots-aware index round it out. **The task system gains its first tests** (the audit found zero) — 23 unit tests.
- **Typed agent handoff** (`#agent-relay`): a new `AgentRelay` contract (`artifacts`/`decisions`/`handoffTo`/`filePlan`) + `parseAgentRelay`, replacing the free-text prose handoff between orchestration stages. The legacy hand-rolled regex parsers (`parseFilePlan`/`parseFilePlanFromResponse`) are **deleted** — `planBuilderStages` now consumes the typed `filePlan` field.
- **Orchestration emits the DAG** (`#orchestrator`): in `execute` mode, orchestration stops discarding the topo-sorted handoff graph it computes and **persists it as real tasks** — one epic task (`claimant: orchestrator`, `external_ref: {orchestration}`) plus one child per stage-agent with `parentTaskId`/`stage`/`dependsOn`/`claimant`. Each agent's prompt carries its `taskId` with instructions to flip `in-progress`/`done`, so status flows back and the loop has a durable spine to settle on. Emission is execute-only (plan/quick emit nothing) and degrades gracefully if a task-write fails. The Symphony (Cursor/peer) status-flow-back watcher is deferred to fast-follow — v7.0 scopes loop-closure to the MCP path.
- **The loop closes — task settlement feeds learning** (`#task-settlement`): when every sibling under a parent task reaches a terminal state, the parent *settles* exactly once and runs the wired learning chain `recordWorkLog → runPostflightLearning → autoPromoteJournalEntries` — the joint the audit found dead (`task_done` used to feed nothing). Settlement is triggered from inside `updateTask` (so `done`/`shelved`/direct sets all fire it, no drift), is idempotent (`settledAt`), self-settles orphans, and a **reaper** crashes abandoned `in-progress` tasks (stale past a time window) so a dead run can't wedge the subtree. Settlement only ever writes `settledAt`/crash markers — never live status — holding the Cid↔Loid boundary.
- **"Self-improving" is now falsifiable** (`#task-settlement`): each settlement appends a `chainLive` record to `.paradigm/events/settlement-liveness.jsonl` (per-stage `ok|threw|skipped`, written in a `finally` so a mid-chain throw still records *which* stage died). A new **`paradigm doctor` learning-loop-liveness check** screams when the chain is severed — comment out postflight, settle once, and the check flips red. This replaces the circular JPS metric (which couldn't tell a clean run from a dead chain).
- **Cid becomes a real Captain** (`#captain-board`): a new `paradigm_captain_board` tool gives the Captain a durable owned artifact — the live run-DAG (epic tasks + their stage children ordered by `dependsOn`, plus ripple-ranked `unclaimed`). At **session-open**, Cid now runs the reaper, reads the board, and **proposes claimants by writing them back** (a real per-session mutation, replacing the old anonymous task dump) — falling back safely to the plain list if the board read fails. At **session-close**, the debrief reads the liveness probe to check the learning chain actually ran; if it didn't, Cid **self-heals** (runs postflight himself) rather than blocking, and only ever proposes an `advise` block — never `guard`, so a learning-loop gap can't deadlock a human. Resolves the audit's "the Captain owns nothing / never does anything" finding; holds the Cid↔Loid boundary (Cid writes `claimant`/live state, never `settledAt`).
- **The framework teaches the new model** (`#university-content`): a new Paradigm University course, **PARA 801 "Closing the Loop (v7)"** — 6 notes + 6 quizzes + a learning path (24 assessment items) covering the claimant-owned task DAG, orchestration emission, settlement, the falsifiable `chainLive` probe, Cid's Captain board, and the self-audit/adversarial-review method that produced v7. The framework eats its own dog food. v7 symbols (`#task-settlement`, `#captain-board`) registered via `paradigm_purpose_*`.

### Changed

- **Notebook promotion gates on a real `confidence_after`** (`#nomination-engine`): the absolute `≥0.8` promotion gate stays, but its input is no longer a branch literal — agents emit an optional `confidence` that `runPostflightLearning` prefers (falling back to the old literal only when absent). `confidence_before` remains a literal, now explicitly marked *not gated on*; the belief-delta gate is deferred to v7.x (a real pre-task prior needs unbuilt elicitation + corpus migration — designed honestly rather than shipped on synthetic numbers).
- **Honest classification** (`#orchestrator`): the keyword classifier is rebuilt as confidence-scored with intent-verb anchoring. The "bugfix poison-pill" is gone (an audit of a *broken* system no longer routes to `[security, builder]`); new `audit`/`design`/`research` families map to **read-only analyst rosters that never route to a fixer**; every mode response now surfaces `{type, confidence, alternativeType, overrideHint}` so a misroute is visible and correctable. The second divergent inline classifier is collapsed — `classification.type` is authoritative.
- **Full-roster routability** (`#orchestrator`): the trigger-based `agent-matcher` becomes the primary roster/suggestion source so previously-unroutable specialists (`product`/North, `forge`/Loid, `researcher`/Scout, `dx`/Helix) can actually be assembled by auto-orchestration, not only by hand.

### Fixed

- **Notebook retrieval could never match its own writes** (`#notebook-loader`, `#nomination-engine`): promoted entries stored concepts like `symbol:payment-form` while queries arrived as bare slugs (`payment-form`), so `relevantEntries` was structurally always 0 — the entire notebook-grounding layer silently returned nothing. A shared `normalizeConcept` (strips `symbol:` prefix + Paradigm sigils, lowercases) now normalizes on **both** store and query sides. (Framework-bug T-2026-06-13-001.)

## [6.8.0] — 2026-06-10

**Pillar 0: invocation reliability.** The most common field failure isn't that the agent team works badly — it's that the main agent never invokes it. CLAUDE.md mandates and memory notes are instructions, and instructions leak; hooks are deterministic. This release graduates team-invocation from the instruction tier to the hook tier, advisory-first: measure the funnel before gating it (team-ratified: Arky's mechanism ladder, Loid's telemetry + anti-distortion amendments).

### Added

- **Prompt gate** (`UserPromptSubmit` hook) — classifies each incoming prompt; orchestration-eligible tasks get a decision-time directive injected into model context ("standing opt-in exists — orchestrate or declare solo"), at most once per TTL window. Telemetry fires on **every** match so the classifier's false-positive rate is measurable from day one.
- **Team edit-gate** (`PreToolUse` Write|Edit hook) — one-time advisory before source edits in sessions that have neither orchestrated nor declared solo. Never blocks at this tier.
- **`paradigm solo <reason> [note]`** — declare a deliberate no-team session with an *enumerated* reason (`trivial` | `hotfix` | `user-directed` | `exploratory`). Satisfies all orchestration gates for the work window and records a structured `solo-declared` event — bypass becomes a legible choice instead of silent drift ("enums give distributions, strings give vibes" — Loid).
- **Team-funnel telemetry** (`.paradigm/events/team-funnel.jsonl`) — `eligible` / `edit-advisory` / `orchestrated` / `solo-declared` / `bypass` events; the stop hook's orchestration check (Check 13) now records **deduped** bypass events even at warn severity, and `paradigm_orchestrate_inline` records `orchestrated`. New `#team-funnel` core module computes the **team-invocation rate** and **legible-resolution rate**, surfaced in `paradigm doctor` (warns when bypasses outnumber team runs).
- **TTL-based gate markers** — `.solo-declared` / `.team-prompted` / `.team-reminded` expire by age (`PARADIGM_GATE_TTL_HOURS`, default 4h) instead of being stop-cleared. Review-caught: the Stop hook fires per assistant *turn*, so clearing there would erase solo declarations mid-session, re-nag every turn, and double-count bypasses — corrupting the very telemetry the gates are calibrated from. Kill switch: `PARADIGM_TEAM_GATE=off`.

### Notes

- **Advisory-everywhere first, ~4 weeks** (Loid): no gate graduates to blocking until baseline data exists — graduation criteria live in the funnel metrics, not vibes. Planned follow-ups: hollow-invocation detector (quarantine compliance-theater sessions from expertise updates), Cursor-side gate parity, `team-funnel.jsonl` rotation, and the TEP compiler (strategy decision recorded in lore).

## [6.7.1] — 2026-06-09

### Fixed

- **`paradigm_wisdom_record` (antipattern) crash** — recording an antipattern threw `Cannot read properties of undefined (reading 'push')` when an existing `antipatterns.yaml` parsed to an object without an `antipatterns` array (an empty file, or one hand-edited down to just `version:`). `recordAntipattern` overwrote its safe default with `yaml.load(...)` and never re-normalized before `.push`. Now both the project writer (`recordAntipattern`) and the global writer (`recordGlobalAntipattern`) normalize the loaded data — coercing a missing/`null` `antipatterns` to `[]` and falling back to a fresh store on malformed YAML — so the write never crashes. (Field-reported by the dealoracle agent team; the root cause was the defensive-load gap, **not** an unregistered symbol as first suspected.) Regression-tested for the empty-file, no-key, fresh, and append cases.

## [6.7.0] — 2026-06-09

A new orchestration primitive, born from a team debate about persistent subagents. The not-chat project asked whether Paradigm should adopt Claude Code's experimental warm/`SendMessage` subagents so multi-round work with the same specialist resumes a warm instance instead of re-contexting each round. The team (Architect, Builder, Loid) reframed it: the re-context tax only bites in *intra-specialist iteration loops*, and we don't even have an iteration-loop primitive — so build that first, statelessly, with no dependency on the experimental flag (decision **TD-2026-06-09-522**).

### Added

- **Stateless iteration-loop primitive** (`Orchestrator.runIterationLoop`) — runs the SAME specialist across multiple rounds (re-review / iterate-with-same-role) without warm/persistent subagents. Each round is a fresh spawn; continuity is carried by a typed `IterationDelta` threaded into the next round's task. Three guardrails are baked in:
  - **Typed convergence** — the verdict is read from a typed `` ```iteration-verdict `` block the agent emits (`approved` / `changes-requested`), never inferred from free-text. In ping-pong mode only the **reviewer's** approval is authoritative (a fixer can't self-approve the loop closed).
  - **Required `maxRounds`** — no implicit infinite path. Exhausting the cap without convergence returns a structured `unresolved` result (`max-rounds` / `unparseable-verdict` / `spawn-failed`); the last attempt is never returned as a pass.
  - **Belief-revision promotion** — at each round boundary, genuine belief revisions (not mere progress) are externalized to the learning loop, so insight isn't trapped in a discarded round.
- **Agent self-revision learning channel** — `.paradigm/events/iteration-revisions.jsonl`, written by the orchestrator and consumed by the postflight learning pass into `self_reflection` journal entries. Kept strictly separate from the human-verdict channel (`verdicts.jsonl`) so agent self-revisions never pollute human-feedback provenance or nudge expertise scores. Defaults to project-scoped (`transferable: false`).
- **`orchestration.iteration` config** in `agents.yaml` (`enabled`, `defaultMaxRounds`, `defaultMode`) — convenience defaults for callers; `runIterationLoop` still requires `maxRounds` explicitly.
- **Live wiring into the faceted pipeline** — when `orchestration.iteration.enabled` and the plan has both builder + reviewer, the reviewer is asked for a typed verdict; a `changes-requested` verdict escalates into a bounded builder↔reviewer re-review loop (`maxRounds` forced even so it ends on a reviewer round). The loop's rounds fold into the orchestration result (per-round cost + tokens, honoring `agentBudgets`); an unconverged loop is surfaced as `iterationOutcome` and is **non-blocking** (the reviewer stage is itself non-required). The tester re-runs once against the converged code. Off by default — no behavior change unless a project opts in.
- **Relay text surfacing** — the spawner now keeps a bounded (32KB) rolling tail of the agent's final text on `AgentRelay.rawResponse`, so `parseIterationVerdict` reaches the trailing `iteration-verdict` block on real providers. The parser matches the **last** block (an agent often echoes the instruction's placeholder template first).

### Notes

- **Scope:** ships the primitive + faceted-pipeline escalation + 14 unit tests. Still tracked as follow-ups: an interactive MCP→Task iteration protocol, and single-role auto-use. Warm/`SendMessage` resume remains a documented future accelerator only — addable to this seam later, behind our own config, never the experimental flag.

## [6.6.6] — 2026-06-01

A structural refactor, not a behavior change: the pack/content-loading logic that we fixed *the same way three times* across v6.6.2–6.6.5 (because it was copy-pasted into the MCP tools, the CLI, and the serve server) is now extracted into **one shared package**, `@a-company/university-core`. Future pack-loading fixes land once, for all three surfaces. Read-path behavior is byte-identical; the only user-visible delta is a tiny search improvement (D5 below).

### Added

- **`@a-company/university-core`** — a lean, dependency-light package (only `js-yaml` + `zod`, **zero `@a-company` deps**) that now owns the content loader, pack discovery, content-base resolution, the university types, a unified write path, and a logger seam. The MCP loader, CLI storage, and serve server all import it; their old copies are thin re-export shims (the `anchor-path.ts` precedent). The probe behind `T-2026-05-31-001` and the duplication behind `T-2026-06-01-001` are unified away.

### Changed

- **Pack-loading is now single-source.** `packages/paradigm-mcp/.../university-loader.ts`, `packages/paradigm/.../core/university/storage.ts`, and the serve server's `resolveContentBase` are now shims/imports over `university-core`. The serve server's previously-divergent content-base probe (it omitted `policies/` and had no fallback) is replaced by the canonical one. The lean core is **bundled** into both the server and CLI outputs (verified inlined — no external resolution at runtime).
- **`paradigm university` search now matches tags** in addition to title and id (D5). Previously the CLI search matched only title+id; it now also matches tags, bringing it in line with the MCP search (which already did). Strictly more results — additive.

### Tests

- `university-core`: 28 new (golden read-path over `content/` + `src/content/` fixtures, `normalizeSections` golden matrix, drift-guards incl. probe parity). Suites hold: paradigm-mcp 286, CLI 360, university 46 (+1 pre-existing, unrelated). End-to-end **built-CLI serve smoke** verified: `serve --pack ai-literacy` → `mode:project`, 5 sections.

### Versions

- `@a-company/university-core`: **0.1.0** (NEW — must be published *first*; the others depend on it)
- `@a-company/paradigm`: 6.6.5 → **6.6.6**
- `@a-company/paradigm-mcp`: 6.6.5 → **6.6.6**
- `@a-company/university`: 6.5.1 → **6.5.2**
- Plugin `plugin.json`: 6.6.5 → **6.6.6**

---

## [6.6.5] — 2026-05-31

A thorough sweep of the University `pack` selector across **all three surfaces** — the v6.6.4 fix only covered the MCP read tools, but the CLI commands and the `serve` server had the same bug class (the logic was duplicated and only one copy was fixed). Triaged into ~14 findings across three packages; fixed, reviewed, and live-verified (`serve --pack ai-literacy` now mounts the pack's 5 sections; `serve --port` is honored).

### Fixed

- **`paradigm university serve --pack <id>` now mounts the selected pack.** The CLI resolved the pack context but never forwarded it to the HTTP server, which hardcoded first-party detection — so `/api/pack-config` always returned "Paradigm University" regardless of `--pack`. The server's `ServerOptions` now carries `packRoot`/`packId`, and a new exported `buildPackConfig()` resolves the selected pack's manifest (mode, branding, version, sections) with a dual-base content probe. (`packages/university`, `commands/university/serve.ts`)
- **`paradigm university serve --port <n>` is now honored.** `--port` was declared on both the parent `university` command and the `serve` subcommand, so commander applied the parent default (3839). Fixed with `enablePositionalOptions()` so the subcommand wins. (`packages/paradigm/src/index.ts`)
- **All CLI university subcommands now honor `--pack`/`--discipline`.** `list`, `search`, `status`, `validate`, `show`, `quiz`, and `add` resolved the pack but passed the project root to a separate `core/university/storage.ts` that had no `packRoot` awareness (hardcoded `.paradigm/university/` + `content/`-only). Ported the v6.6.4 loader contract into `storage.ts` (pack-root threading, `content/`↔`src/content/` dual-base probe, scan-fallback `loadPackIndex`), so discipline and first-party packs are now visible/editable from the CLI.
- **`paradigm_university_onboard` now works for sections-only packs.** Onboarding loaded categories from the *project* config and partitioned by category; a pack that uses **sections** (no categories), like a fresh discipline pack, produced an empty/wrong sequence. It now loads pack-scoped config and, when the pack declares `sections:`, partitions and orders by section. Diplomas are also pack-scoped. (`packages/paradigm-mcp`)

### Changed

- **`paradigm_university_search` now reports truncation.** Results include `total`/`returned` so callers know when the default page (20) cut the list. The dead `discipline` filter (declared but never applied) was removed from the search schema. Index rebuilds are now guarded to the project pack only. (`packages/paradigm-mcp`)

### Tests

- +12 MCP (286 total), +10 university pack-config (headline: `buildPackConfig({packRoot})` → the pack's sections without launching a server), +21 CLI storage/wiring (355 total). Every no-selector path is asserted byte-identical across all three surfaces.

### Known follow-ups

- `T-2026-06-01-001` — extract a shared `@a-company/university-core` so the pack-loading logic (now ported into MCP loader, CLI storage, and serve server) stops being duplicated; folds in the latent dual-base predicate divergence and the `reference.json` packRoot inconsistency.
- `T-2026-05-31-001` — re-scoped onto the same extraction (probe rule now aligned on "first base that contains content").

### Versions

- `@a-company/paradigm`: 6.6.4 → **6.6.5**
- `@a-company/paradigm-mcp`: 6.6.4 → **6.6.5** (onboard section-aware; search truncation meta)
- `@a-company/university`: 6.5.0 → **6.5.1** (serve server pack resolution — bundled into the CLI, so it ships with the `@a-company/paradigm` publish)
- Plugin `plugin.json`: 6.6.4 → **6.6.5**

---

## [6.6.4] — 2026-05-31

Fixes the University `pack` selector being silently ignored by the read tools — discovered while authoring a multi-section discipline pack. The v6.0 `pack` argument is documented to "target a specific content pack," but `search`, `onboard`, and `validate` resolved the right pack root and then discarded it.

### Fixed

- **`paradigm_university_search` / `_onboard` / `_validate` now honor the `pack` selector.** All three resolved the correct `packRoot` via `resolveActivePack` and then called a loader hardcoded to `<rootDir>/.paradigm/university/index.yaml` — so selecting any non-default pack returned the project pack's content (or nothing). `search pack=<discipline>` and `search pack=paradigm` (first-party) both returned `0`. There were two root causes: the index path was hardcoded to the project pack, **and** the content base was hardcoded to `content/` while the first-party pack ships under `src/content/`. (`utils/university-loader.ts`, `tools/university.ts`)

### Changed

- **Pack entry loading is now pack-root-aware with a scan fallback.** New `resolveContentBase()` probes `content/` then `src/content/` (matching `countPackEntries`), `loadPackIndex()` reads a pack's `index.yaml` when present and otherwise builds entries in-memory by scanning the pack's content dirs (non-project packs ship no `index.yaml`), and `scanPackEntries()` is now the single source the on-disk index rebuild also uses. The default (no `pack` argument) path is byte-identical to before — it still reads the project `index.yaml` and keeps the rebuild-on-missing fallback. The CLI's separate University storage is unaffected.

### Tests

- `paradigm-mcp/tests/university-pack-selector.test.ts` (8) — `content/` and `src/content/` layouts both resolve; section filter works; `pack_list` count equals unfiltered search count; onboard/validate over a selected pack load bodies correctly; project-pack path unchanged; scan output equals the index-rebuild output. Suite: 274 passing.

### Versions

- `@a-company/paradigm`: 6.6.3 → **6.6.4**
- `@a-company/paradigm-mcp`: 6.6.3 → **6.6.4** (`university_search`/`_onboard`/`_validate` now honor `pack`)
- `@a-company/university`: 6.5.0 (unchanged)
- Plugin `plugin.json`: 6.6.3 → **6.6.4**

> Note: a follow-up (`T-2026-05-31-001`) tracks unifying `countPackEntries` onto `resolveContentBase` so the two content-base probes can't drift — latent, no shipped pack triggers it.

---

## [6.6.3] — 2026-05-29

Follow-up to v6.6.2's aspect-anchor fix, prompted by a second field report (`not-chat`). Fixes a duplication bug in `pm_postflight`, and — more importantly — discovers and fixes the **same false positive still live in `paradigm review`**: the aspect-anchor existence check was triplicated across three code paths, and v6.6.2 had only fixed one. All three now share a single helper.

### Fixed

- **`paradigm_pm_postflight` no longer emits duplicate stale-aspect warnings.** The anchor-existence check was nested inside `for (applies-to pattern) → for (touched symbol)`, so an aspect matching multiple touched symbols had each missing anchor reported once *per matching symbol* — N copies of the same warning. Findings are now deduped per `(aspect, anchor)`.
- **`paradigm review` (CLI) no longer reports false-positive aspect drift.** This surface still carried the pre-v6.6.2 bug — it resolved anchors with `path.join(cwd, anchor.path)` + `existsSync`, missing purpose-dir-relative and `../`-relative anchors and flagging valid anchors as "points to missing file." It now uses the correct shared resolver. (`commands/review/index.ts`)

### Changed

- **Consolidated the triplicated aspect-anchor check into one shared helper.** Extracted `checkAspectAnchors()` into `@a-company/premise-core` (the only package all three callers can import) — encapsulating applies-to matching, per-aspect dedup, purpose-dir anchor resolution via `resolveAnchorPath`, and emitting a neutral result each caller maps to its own output shape. `pm_postflight`, `paradigm review`, and the (dormant) `compliance-checker` now delegate to it, so this logic can't fork and drift again. `resolveAnchorPath` moved to premise-core with a back-compat re-export shim left in `paradigm-mcp/src/utils/anchor-path.ts`. premise-core gained test infra (vitest); its source is bundled into the published packages, so no separate publish.

### Tests

- `premise-core/src/aspect-anchors.test.ts` (6) — the consolidated helper: purpose-dir + `../`-relative resolution (no false positive), per-aspect and multi-aspect dedup, no-anchors. Plus `paradigm-mcp/tests/postflight-aspect-dedup.test.ts` (3) as the integration guard. Suites: premise-core 16, paradigm-mcp 276.

### Versions

- `@a-company/paradigm`: 6.6.2 → **6.6.3**
- `@a-company/paradigm-mcp`: 6.6.2 → **6.6.3** (`pm_postflight` dedup; bundles the relocated premise-core helper)
- `@a-company/premise-core`: 3.6.0 (source changed — `checkAspectAnchors` + `anchor-path` moved here — but bundled into consumers, not published separately)
- `@a-company/university`: 6.5.0 (unchanged)
- Plugin `plugin.json`: 6.6.2 → **6.6.3**

---

## [6.6.2] — 2026-05-29

Three framework-bug fixes surfaced from a field report in a downstream project (`dealoracle`). All three were confirmed against framework code with writer/reader evidence before fixing, reviewed (261/261 tests pass, no blocking findings), and are MCP-tool behavior changes.

### Fixed

- **`paradigm_pm_postflight` no longer false-flags every aspect anchor as a missing file** (was: high-impact). The stale-aspect check reimplemented anchor path resolution inline (`path.join(ctx.rootDir, anchor.path)`), which ignored purpose-dir-relative and `../`-relative anchors — so it reported anchors that `paradigm_aspect_check` resolves as `exists: true` as "points to missing file." It now uses the shared `resolveAnchorPath()` helper, the same resolver `aspect_check` uses, deriving `purposeDir` identically. This makes `aspect-anchors` enforcement safe to set to `block`. (`tools/pm.ts`)
- **`paradigm_flow_check` now sees flows defined in `.purpose` files** (was: silent blind spot). `flow_check` read only `.paradigm/flows.yaml`, while `purpose_add_flow` writes flows into `.purpose` files that `reindex` indexes into `flow-index.json`. Flows created via `purpose_add_flow` appeared in `search`/`reindex`/`flows_affected` but returned "Flow not found" from `flow_check`. It now merges both sources (flows.yaml wins on id collision) so `.purpose`-defined flows validate. (`tools/flows.ts`)
- **`paradigm_purpose_add_flow` no longer writes a junk `undefined: {}` key** into the `flows:` block (was: cosmetic / parse noise). `normalizeFlowsToRecord` keyed array-form flow entries by `flow.name`; a nameless entry coerced to the literal string key `"undefined"`. Both the array and record-passthrough branches now guard against missing/`"undefined"` keys. (`utils/purpose-writer.ts`)

### Tests

- Added regression coverage for the `flow_check` two-source merge (`tests/flow-check-merge.test.ts`) and the `normalizeFlowsToRecord` undefined-key guards (`tests/purpose-writer-flows.test.ts`) — 12 new tests, suite now at 273.

### Versions

- `@a-company/paradigm`: 6.6.1 → **6.6.2**
- `@a-company/paradigm-mcp`: 6.6.1 → **6.6.2** (`pm_postflight`, `flow_check`, `purpose_add_flow` behavior changed)
- `@a-company/university`: 6.5.0 (unchanged)
- Plugin `plugin.json`: 6.6.1 → **6.6.2**

---

## [6.6.1] — 2026-05-26

Follow-up polish on the v6.6.0 agent roster. Closes two naming loose ends (architect had no real nickname; cartographer was tier-1-known but unbundled and shared "Atlas" with devops) and advertises the now-68-agent roster in the README so its scope is visible from the front door.

### Added

- **`cartographer.agent` (Topo)** — bundled tier-1 architecture-cartographer profile. Maintains `.paradigm/arch.yaml`, computes drift between declared architecture and live symbols, renders Mermaid diagrams, advisory-only. Previously referenced in `AGENT_TIERS` and orchestration prompts but had no `.agent` file in the bundle — so it never appeared in `paradigm agent list` and never synced.
- **README agent roster** — replaces the prior "core team of 8 + 3 specialists" paragraph with the full 68-agent roster grouped by model tier, plus the `paradigm agent sync-global` CTA.

### Changed

- **architect nickname: `architect` → Arky** — every other tier-1 agent had a real handle; architect's placeholder nickname is fixed in both `architect.agent` and `CORE_AGENT_META` (fallback path, previously "Apex").
- **cartographer prompt identity: ATLAS → TOPO** in `orchestration.ts`. Devops keeps "Atlas" (it owned the name in the bundled v6.6.0 set); cartographer is now Topo, resolving the long-standing collision.

### Versions

- `@a-company/paradigm`: 6.6.0 → **6.6.1**
- `@a-company/paradigm-mcp`: 6.6.0 → **6.6.1** (orchestration.ts cartographer prompt updated)
- `@a-company/university`: 6.5.0 (unchanged — no university changes)
- Plugin `plugin.json`: 6.6.0 → **6.6.1**

---

## [6.6.0] — 2026-05-22

The full agent roster now ships with the package. All 67 canonical archetypes are bundled, every one has a behavior-shaping persona, and a new `paradigm agent sync-global` command materializes them into your global dir — fixing the long-standing "frozen roster" problem where a global update could never expand the agents available to you.

### Added

- **Bundled agent roster** — all 67 canonical archetypes ship as `.agent` profiles in the package (`packages/paradigm/templates/agents/`, distributed via the `files` field, no build step). Previously there was no shipped set; agents only existed ad-hoc in users' home dirs.
- **`paradigm agent sync-global`** — materializes the bundled agents into `~/.paradigm/agents/`. Default **skip-if-exists** (never destroys customizations); `--force` overwrites; `--dry-run` previews. This is how an update now actually delivers new agents to you.
- **8 new/promoted archetypes** — `agent-evaluator` (Crucible, generalized from a project-specific evaluator), `data-model` (Lattice), `domain` (Lexicon), `regulatory` (Codex), `geo` (Carto), `offline` (Tide), `forms` (Quill), `report-gen` (Press) — all brought from thin stubs to full canonical personas.

### Changed

- **Prompt assembler uses rich personas** (`agent-prompts.ts`) — resolution is now `ROLE_PROMPTS[name] → agent.description → agent.role → builder`. The 5 battle-tested hardcoded prompts (architect, builder, reviewer, security, tester) still win; the other ~62 agents now render with their rich multi-paragraph `description` instead of a thin one-line role or a generic builder fallback. Most agents behaved like "builder" before this fix.
- **`AGENT_TIERS` + `DEFAULT_MODELS` cover all 67** (`orchestration.ts`) — explicit tier assignments for every archetype plus a deterministic `tier-2`/`sonnet` fallback so unmapped agents resolve predictably instead of undefined.
- **Nickname collision resolved** — `mobile` (was "Swift") renamed to "Dash"; `swift` keeps "Swift". All 67 bundled agents now have unique nicknames.

### Fixed

- **Frozen-roster problem** — a global `npm update` never touched `~/.paradigm/agents/`, so users were stuck at whatever count they first onboarded (e.g. 26) regardless of framework growth. Bundling + `sync-global` closes this: `npm update` then `paradigm agent sync-global` gets you the full team.

### Migration

Existing users: run `paradigm agent sync-global` after updating to pull in any agents you're missing. Your customized profiles are preserved (skip-if-exists); use `--force` only if you want to reset to the bundled versions.

**Behavior change:** custom `role:` overrides in `agents.yaml` for the 5 hardcoded archetypes (architect, builder, reviewer, security, tester) no longer take precedence over the bundled prompts — the battle-tested constants now win for those 5. If you relied on overriding a core agent's persona, move the override into that agent's `description:` field in its `.agent` profile instead. All other archetypes are unaffected and now render from their `.agent` description.

### Versions

- `@a-company/paradigm`: 6.5.0 → **6.6.0**
- `@a-company/paradigm-mcp`: 6.5.0 → **6.6.0**
- `@a-company/university`: 6.5.0 (unchanged — no university changes)
- Plugin `plugin.json`: 6.5.0 → **6.6.0**

---

## [6.5.0] — 2026-05-18

University Sections — packs can group entries into named tracks, indexes, chronological streams, or featured shelves. The first-party Paradigm pack now ships a Core / Courses track plus a Field Notes index for nuanced explainers. Existing packs render unchanged via implicit-default back-compat.

### Added

- **`sections: Section[]`** field on `pack.yaml` (Zod-validated `Section = { id, name, order, style, description?, default? }`). The `style` enum is `track | index | chronological | featured`.
- **Optional `section?` and `order?`** frontmatter on note, quiz, policy, and path entries. Entries without `section:` land in the section marked `default: true`.
- **First-party pack manifest** declares two sections — Courses (track, default) + Field Notes (index). First Field Notes entry: `N-fieldnotes-pack-authoring.md` teaching project-pack authoring end-to-end.
- **`LP-fieldnotes-authoring.yaml`** — one-step learning path scaffolding the Field Notes section (Field Notes is index-style; a one-step path is acceptable until more entries land).
- **`docs/guides/university.md` §4.5** — new "Sections" section covering the four styles, the implicit-default back-compat rule, the `section` field disambiguation (pack-level vs question-level), and a worked example matching the first-party layout.
- **CLI flags**: `paradigm university add --section <id> --order <n>` for scoping new entries; `paradigm university list --section <id>` filter; sections-count annotation on pack rows.
- **FTUX advisories**: `paradigm university init` prints a one-line sections tip; `paradigm university serve` emits a one-shot advisory when running a pack without sections so authors know the primitive exists.
- **Section integrity checks** in `paradigm university validate`: duplicate id, two defaults, unknown section ref on entry, invalid style value, dangling section warning.
- **MCP**: `paradigm_university_search` accepts `section: <id>` filter; `paradigm_university_pack_list` returns `sections[]` per pack so agents can route queries appropriately.
- **UI**: `SectionNav` tab strip (collapsed for single-section packs to preserve v6.4 visuals) + `SectionView` style dispatcher. Track-only renderer at v6.5 — `index`, `chronological`, `featured` fall back to track with a dev-console warning until content demand justifies dedicated renderers.

### Changed

- **`packages/university/src/content/pack.yaml`** — declares two sections (Courses, Field Notes). Two sections triggers `SectionView` rendering end-to-end.
- **`/api/pack-config` payload** — includes `sections` so the UI can render the tab strip without a second round trip.
- **`/api/courses` summary items** — include `section` so the courses route can be filtered client-side.

### Migration

Packs authored without `sections:` continue to work unchanged. The server synthesizes an implicit default `main` section and the UI collapses SectionNav for single-section packs — pixel-identical to v6.4 for those packs. Declaring `sections:` is opt-in for packs that want the tab strip.

### Versions

- `@a-company/paradigm`: 6.4.0 → **6.5.0**
- `@a-company/paradigm-mcp`: 6.3.1 → **6.5.0**
- `@a-company/university`: 6.1.0 → **6.5.0**
- Plugin `plugin.json`: 6.4.0 → **6.5.0**

---

## [6.4.0] — 2026-05-10

University white-label support — any project with `.paradigm/university/pack.yaml` now gets its own branded experience: custom name, tagline, logo, favicon, tab set, and library. First-party Paradigm content is hidden in project mode.

### Added

- **`/api/pack-config` endpoint** — new server route returning `{ mode, branding, theme, version, hasProjectLibrary }`. The UI fetches this on mount to configure itself. No more hardcoded "Paradigm University" strings baked into the bundle.
- **`packConfigStore` (UI)** — Zustand store that loads `/api/pack-config` once on mount and provides `config` to all components. Falls back to Paradigm defaults on fetch error.
- **`BrandLogo` component (UI)** — renders a custom `<img>` when `branding.logo` is set, falls back to the Paradigm `<Seal>` SVG otherwise. Used in Header, HomeView hero, and CertificateView.
- **`UniversityBranding.tabs` + `startCourse` fields** (`packages/paradigm-mcp/src/types/university.ts`) — pack authors can now specify which tabs appear and which course the "Start Learning" button links to.

### Changed

- **`packages/university/src/server/index.ts`** — mode detection at startup (`paradigm` vs `project`); loads `pack.yaml`; merges branding with defaults; builds `packConfig` with `hasProjectLibrary` flag; serves `/api/pack-config`; project-mode `/api/reference` returns the project's `reference.json` or a clean 404 with `{ error: 'No reference library configured for this project.' }`
- **`packages/university/src/server/routes/courses.ts`** — `collectContentDirs()` skips the first-party `contentDir` entirely in project mode so Paradigm courses never appear in a white-labeled instance
- **`Header.tsx`** — branding name/tagline from store; tabs rendered from `config.branding.tabs` array (dynamic, not hardcoded); version badge reads from pack config
- **`HomeView.tsx`** — hero uses `BrandLogo`; name/tagline/motto from store; Paradigm-only description hidden in project mode; course cards no longer mangle IDs with `para-` string surgery; Quick Links section respects active tab set; "Start Learning" link uses `branding.startCourse` if set
- **`CoursesView.tsx`** — removed `para-` ID formatting; shows full `course.title` as-is
- **`CertificateView.tsx`** — heading and sub-title from pack config branding; `BrandLogo` replaces hardcoded `Seal`
- **`ReferenceView.tsx`** — detects non-OK HTTP response; surfaces the API's error message in the empty state (project mode without a reference.json shows "No reference library configured for this project." instead of a generic error)

### Versions

- `@a-company/paradigm`: 6.3.4 → **6.4.0**
- `@a-company/paradigm-mcp`: 6.3.0 → **6.3.1**
- `@a-company/university`: 6.0.5 → **6.1.0**
- Plugin `plugin.json`: 6.3.4 → **6.4.0**

---

## [6.3.4] — 2026-05-10

Fix: `paradigm university serve` now shows project packs — dealoracle, agency-intelligence, and any other `.paradigm/university/` pack created by an agent team.

### Fixed

- **Project packs invisible in the UI** — `universityCommand` never passed `projectDir` to `startServer`, so the server had no idea where the user's project was. Even if it had, `createCoursesRouter` had a hardcoded `.filter(p => p.id.startsWith('LP-para-'))` that silently dropped every non-Paradigm course. Three files changed:
  - `packages/paradigm/src/commands/university.ts` — pass `projectDir: process.cwd()` to `startServer`
  - `packages/university/src/server/index.ts` — forward `projectDir` to `createCoursesRouter`
  - `packages/university/src/server/routes/courses.ts` — add `collectContentDirs()` helper that discovers `.paradigm/university/` and its discipline sub-packs; update router to scan all content dirs and drop the `LP-para-` prefix filter

### How it works now

`paradigm university serve` run from `~/projects/dealoracle/` will serve:
1. First-party Paradigm courses (bundled in the CLI)
2. All courses in `~/projects/dealoracle/.paradigm/university/` (root pack + discipline sub-packs)

First-party wins on course id collision. Project packs appear alongside Paradigm courses on the home page.

### Versions

- `@a-company/paradigm`: 6.3.3 → **6.3.4**
- `@a-company/university`: 6.0.4 → **6.0.5**
- Plugin `plugin.json`: 6.3.3 → **6.3.4**

---

## [6.3.3] — 2026-05-07

Agent roster corrections and docs accuracy pass — Loid, Atlas, Rune now appear on all relevant surfaces.

### Changed

- **`README.md`** — "The agent team" paragraph: added Loid, Atlas, Rune as named additional specialists; they were absent from the only agent-roster sentence users see before clicking into the agents guide
- **`docs/guides/agents.md`** — "six core + three specialty" framing replaced with non-numbered section headers; Rune (compliance, promotion state machine) added to core table; Atlas (cartographer, `arch.yaml`) added to specialty table; roster shift comment updated
- **`plugins/paradigm/README.md`** — Getting Started step 1: removed `/paradigm:init` as an equal-weight alternative to `/paradigm:shift` — init is available in the skills table for reference but should not be presented as the recommended first-run path
- **`docs/guides/university.md`** — §9.2: "v6.3 (~Q3 2026) will review" updated to reflect that v6.3 shipped May 2026 and the first review has been triggered
- **`docs/guides/mcp-setup.md`** — "Last Updated" date corrected from 2026-04-07 to 2026-05-07

### Versions

- `@a-company/paradigm`: 6.3.2 → **6.3.3**
- Plugin `plugin.json`: 6.3.2 → **6.3.3**

---

## [6.3.2] — 2026-05-07

Docs polish pass for public launch — migration guide extended through v6.3, enforcement default explained, agent roster corrected.

### Changed

- **`docs/guides/v6-migration.md`** — renamed to "v6 Migration Guide"; TL;DR flags the enforcement default change; new §11 covers v6.1–v6.3 behavioral changes (enforcement default `minimal` → `none`, Rune promotion state machine, Atlas + `arch.yaml`, soft-block + `paradigm override`); audience track map updated with v6.x-upgrader paths
- **`docs/guides/quick-start.md`** — `paradigm sync --all` step annotated as already done by `paradigm shift` (without `--quick`); new "About enforcement" section explains the `none` default and Rune onboarding
- **`docs/guides/symphony-quickstart.md`** — version floor corrected from v3.35.0+ to v6.0.0+; "Coming Soon" nevr.land relay header updated to "Roadmap"
- **`docs/guides/mcp-setup.md`** — plugin agents table updated: added documentor, ftux (Nora), captain (Cid) to the previously incomplete 5-agent list

### Versions

- `@a-company/paradigm`: 6.3.1 → **6.3.2**
- Plugin `plugin.json`: 6.3.1 → **6.3.2**

---

## [6.3.1] — 2026-05-06

University bug fix release — crash on course load, PLSAT inaccessible, five broken quiz files.

### Fixed

- **`CourseView.tsx` crash on course load** — `activeLesson.keyConcepts` and `activeLesson.quiz` were both accessed without null guards. Any lesson without quiz data threw `TypeError: Cannot read properties of undefined (reading 'length')`. Both guarded with optional chaining.
- **Server never set `keyConcepts` or `quiz` on lessons** — `courses.ts` now initializes both fields to `[]` on every lesson, consistent with the `ClientLesson` type.
- **PLSAT completely inaccessible** — `PLSATView.tsx` hardcoded `fetch('/api/plsat/3.0')`. PLSAT v3 YAML had a parse error, causing the server to return 500 and the UI to silently dead-end on "PLSAT Unavailable". Fixed by dynamically fetching available versions via `/api/plsat` and loading the highest available.
- **PLSAT v3 YAML parse errors** (`Q-plsat-v3.yaml`) — two unquoted YAML scalars containing `: ` caused `js-yaml` to throw on load. Both quoted.
- **PARA 701 quiz YAML parse errors** — `Q-para-701-arch-mcp-tools.yaml` had three unquoted colon-space patterns; `Q-para-701-arch-yaml-format.yaml` had one. All four fixed.
- **Wrong quiz schema** — `Q-para-401-notebooks-permissions.yaml` and `Q-para-501-review-compliance.yaml` used `options: []` + integer `correct` (legacy format) instead of `choices: {A:…}` + letter `correct`. Both rewritten to current schema; UI was silently rendering blank choice lists.

### Versions

- `@a-company/paradigm`: 6.3.0 → **6.3.1**
- `@a-company/university`: 6.0.3 → **6.0.4**
- Plugin `plugin.json`: 6.3.0 → **6.3.1**

---

## [6.3.0] — 2026-05-02

`none` enforcement preset — the new global default. Adds Rune's promotion state machine so teams that want symbol tracking can opt in when they're ready, not before.

### Added

- **`none` enforcement preset** — fourth preset level, all 13 checks set to `off`. Fresh `paradigm shift` now produces `enforcement.level: none`. Teams adopting Paradigm for agents, Sentinel, or Conductor are never interrupted by compliance warnings they didn't ask for.
- **Rune promotion state machine** (`packages/paradigm-mcp/src/utils/rune-promotion.ts`) — detects readiness signals (symbol syntax usage, auth/dependency questions, 3+ file sessions) and invites users to enable symbol tracking via `minimal` or `balanced`. State persisted in `rune.promotion` section of `.paradigm/config.yaml`. Snooze defers 7 days; `never` suppresses permanently.
- **`paradigm_compliance_promote` MCP tool** — records user's response to Rune's promotion offer. `minimal`/`balanced` both write the enforcement level and promotion state; `snooze` and `never` record preference without changing enforcement. Used by Rune and callable directly.
- **Rune Promotion Protocol in orchestration ROLE_PROMPTS** — Rune (compliance agent) now checks for the `none` default and presents the symbol-tracking invitation when readiness signals appear. Self-regulates to one invitation per session.
- **`paradigm shift` awareness line** — `paradigm shift` success output now surfaces `Enforcement: none — symbol tracking available when you're ready. Rune will guide you.`
- **University: N-para-301-rune-promotion.md** — new note covering Rune's promotion model, readiness signals, and the "enforcement you earn, not endure" philosophy.
- **University: Q-para-301-enforcement-levels.yaml q4–q5** — two new quiz questions covering `none` as default and Rune's promotion flow.
- **University: Q-para-701-orchestration-enforcement.yaml q6** — new question covering `none` enforcement gating off the `orchestration-required` check.

### Changed

- **Global default enforcement level**: `minimal` → `none`. Existing projects with an explicit `level:` in their config are unaffected.
- **University N-para-301-enforcement-levels.md** — updated to "Four Enforcement Levels", `none` section added, progression strategy rewritten to opt-in model, `minimal` description corrected (no longer described as the default).
- **University N-para-001-shift-setup.md** — updated "Hooks Are Installed" paragraph to reflect `none` default.
- **University N-para-501-hook-enforcement.md** — clarifying paragraph added: stop hook checks are gated by enforcement level; at `none` they are all off.
- **University N-para-301-paradigm-shift.md** — `config.yaml` entry annotated with `enforcement.level: none by default`.
- **University N-para-701-orchestration-enforcement.md** — clarifying note added under `orchestration-required`: off at `none`, can be overridden individually.

### Versions

- `@a-company/paradigm`: 6.2.1 → **6.3.0**
- `@a-company/paradigm-mcp`: 6.2.1 → **6.3.0**
- Plugin `plugin.json`: 6.2.1 → **6.3.0**

---

## [6.2.1] — 2026-05-02

Capability discovery and orientation — new users asking "what can Paradigm do?" in an active Claude session now get a purpose-built answer. Adds North (product strategist, agent #68) to the agent roster.

### Added

- **Capability preamble in `paradigm://context/agent-protocol`** — "What Paradigm Is" section prepended to the agent-protocol resource: what it does, 50+ tool surface organized by category, setup command. Replaces the previous 7-tool stub table.
- **`capabilities` pointer in `paradigm_status` output** — every status call now includes `"capabilities": "paradigm://context/agent-protocol"` so agents route to the capability guide without needing to enumerate resources separately.
- **Atlas auto-activation signal** — `paradigm_status` includes `"arch": { "present": true, "tiers": N, "links": N }` when `.paradigm/arch.yaml` is detected. Atlas (cartographer) reads this at session start and activates automatically to explain and diagram the project architecture.
- **North (`product`, agent #68)** — product strategist agent. Evaluates features and direction against the core value proposition. Tier-1/opus, advisory-only. Added to roster and `.paradigm/agents/product.agent`.

### Fixed

- **`paradigm_status` description drift** — removed false "available features" claim from tool description.
- **F-03 doc drift** — `docs/guides/quick-start.md` (6 locations) and `docs/guides/mcp-setup.md` (1 location) updated to use `paradigm shift` instead of the legacy `paradigm init --quick` sequence. First-session path now matches README and installs enforcement hooks correctly.

### Versions

- `@a-company/paradigm`: 6.2.0 → **6.2.1**
- `@a-company/paradigm-mcp`: 6.2.0 → **6.2.1**
- Plugin `plugin.json`: 6.2.0 → **6.2.1**

---

## [6.2.0] — 2026-04-28

Atlas the Cartographer — Agent #67, architecture map agent. Introduces `.paradigm/arch.yaml` as the canonical project architecture manifest (tiers, stacks, links), two new MCP tools for status and Mermaid diagram generation, a `paradigm arch` CLI, and the `cartographer` archetype registered in the orchestration tier system.

### Added

- **Atlas (`#atlas-agent`, archetype: `cartographer`, tier-1/opus)** — Agent #67. Fires during orchestration after Builder to detect architectural changes and keep `.paradigm/arch.yaml` current. Advisory-only: reads arch.yaml, .purpose files, and symbols; no write permissions beyond the arch manifest itself.
- **`.paradigm/arch.yaml` artifact** — canonical architecture manifest. Fields: `tiers` (list of named tiers each with `label`, `tech`, `components`), `links` (directed tier relationships with `type`). Supports any project structure (monolith, monorepo, microservices).
- **`paradigm_arch_status` MCP tool** — returns tier summary + drift report (unassigned symbols, components missing .purpose). Read-only.
- **`paradigm_arch_diagram` MCP tool** — generates a Mermaid `graph TD` flowchart from arch.yaml. Optional `format` param (`mermaid` default, `json`).
- **`paradigm arch` CLI command** with two subcommands:
  - `paradigm arch status` (default) — prints tier table + drift summary
  - `paradigm arch diagram` — prints Mermaid flowchart to stdout
- **`arch-loader.ts` utility** (`packages/paradigm-mcp/src/utils/arch-loader.ts`) — shared `loadArchMap`, `saveArchMap`, `getArchDrift`, `generateMermaid` helpers.
- **Feature-tier registration** for `arch` — activates only when `.paradigm/arch.yaml` exists (no-op on projects that haven't adopted it).
- **`archMap?` on `ContextBrief`** — captain brief includes arch map when present so orchestration agents have architectural context.
- **University PARA 701, Lessons 11–13** — three new notes + three paired quizzes covering arch.yaml schema, Atlas agent behavior, and MCP tool usage.
- **PLSAT slots 129–133** — five new exam items for arch/cartographer concepts.

### Changed

- `AGENT_TIERS` — `cartographer: 'tier-1'` registered alongside all other archetypes.
- `AGENT_TOKEN_ESTIMATES` — `cartographer: { min: 1000, max: 5000 }`.
- `LP-para-701.yaml` learning path extended with 6 steps (lessons 11–13).

### Versions

- `@a-company/paradigm`: 6.1.0 → **6.2.0**
- `@a-company/paradigm-mcp`: 6.1.0 → **6.2.0**
- `@a-company/university`: 6.0.2 → **6.0.3**
- Plugin `plugin.json`: 6.1.0 → **6.2.0**

---

## [6.1.0] — 2026-04-28

Sprint 1 of v6.1 closes the agent-owned soft-block primitive arc. Building on v6.0.5 (which shipped Sprint 1 Waves 1-2 + path-bug fix), this release adds the user-facing CLI (`paradigm override`), full regression test coverage, and agent-prompt teaching docs.

### Added

- **`paradigm override` CLI command** (Wave 3). Three subcommands:
  - `paradigm override <id>` — clears single remediation, archives YAML to `.paradigm/remediations/.archived/<id>.yaml` with `archived_at` stamp, appends override event to `.paradigm/events/overrides.jsonl` with `mechanism: cli`
  - `paradigm override list` — table of active remediations (or JSON in non-TTY)
  - `paradigm override clear-all --force` — bulk clear, one event row per cleared remediation
- **CLAUDE.md "Agent-Owned Soft-Blocks (v6.1)" section** teaching agents when to call `paradigm_propose_block`, severity guidance, override mechanics, and v6.2 forward-compat notes.
- **Regression test suite** (Wave 5) covering all 10 spec §9 cases (cohorts A-J).

### Internal

- Refactored `packages/paradigm/src/commands/internal/active-remediations.ts` to expose pure `getActiveRemediations()` helper + `RemediationOutput` type — direct-imported by `paradigm override list` (no subprocess), Stop hook still uses the helper command output unchanged.
- Atomic `fs.rename` for archive moves (crash-safe).

---

## [6.0.5] — 2026-04-28

Path-bug fix + early v6.1 Sprint 1 work. Headline: writer/reader path-resolution mismatch in `paradigm_purpose_add_aspect` ↔ `paradigm_aspect_check` is fixed. Anchors with `..` prefix (crossing directories) now resolve correctly. Includes Sprint 1 Waves 1-2 of v6.1's agent-owned soft-block primitive — additive, no breaking changes.

### Fixed

- **`paradigm_aspect_check` and `paradigm_aspect_drift` path-resolution.** Writer (`paradigm_purpose_add_aspect`) stores anchors as `.purpose-dir-relative` (e.g., `../component.ts`); both readers previously resolved as project-root-relative, marking valid anchors as "missing." Affects v6.0.0–v6.0.4. Fix: shared `resolveAnchorPath()` helper at `packages/paradigm-mcp/src/utils/anchor-path.ts` tries absolute → project-root → purpose-dir; first to `fs.existsSync` wins. No data migration required. Both `aspect_check` and `aspect_drift` (Jinx audit caught the second tool had identical bug) now share the helper. Roundtrip integration test (`aspect-roundtrip.test.ts`) is the first writer→reader test in the codebase — now a category requirement going forward. See `.paradigm/research/path-bug-and-agent-protocol-analysis.md` for full team analysis.
- **`paradigm_aspect_check` returns `resolution_hint`** when a base mismatch is detected (Helix DX scaffolding) — surfaces the framework-bug protocol entry point so future writer/reader drifts of this class don't nudge agents toward hand-editing.

### Added

- **`paradigm_propose_block` MCP tool** (v6.1 Sprint 1 Wave 1). Agent-initiated remediation: writes `.paradigm/remediations/<id>.yaml` with `severity: advise | auto-author | guard`. Stop hook honors at next run. User overrides via `paradigm override <id>` (CLI coming in Sprint 1 Wave 3) or `PARADIGM_OVERRIDE=<id>` env var.
- **`paradigm_authority_claim` / `paradigm_authority_release` MCP tools** (v6.1 Sprint 1 Wave 1). Read/write `.paradigm/authority.yaml` schema shipped at v6.0.4. Idempotent on `scope` key — single-claimant-per-scope at v6.1.
- **Stop hook Check 14 — remediation gate** (v6.1 Sprint 1 Wave 2). Reads `.paradigm/remediations/` via new `paradigm internal active-remediations --json` helper (avoids YAML parsing in bash). Honors `PARADIGM_OVERRIDE` env var with comma-separated id list. Override events written to `.paradigm/events/overrides.jsonl` for Loid calibration.
- **Framework-bug protocol** (`.paradigm/protocols/framework-bug-surface.protocol`). Decision tree for agents: when an MCP tool gives unexpected output and the cause is in framework code (writer file:line + reader file:line evidence), file `paradigm_task_create` with tag `framework-bug`. Domain ownership follows the broken tool (Rune for compliance tools, Aegis for security, Scholar/Loid for learning, Cid for navigation). v6.1 will add soft-block escalation via `paradigm_propose_block(claimant: 'framework')`. CLAUDE.md and `docs/guides/agents.md` updated with the protocol.
- **Migration notice append** for projects with `~aspects` defined: notes that v6.0.5+ fixes the reader path-resolution bug, no data migration required. Folded into existing v6.0.4 cohort-C notice text — no new marker file.

### Changed

- **`packages/paradigm/src/core/authority.ts`** extended with reader/mutator API (`readAuthority`, `getActiveClaims`, `upsertClaim`, `removeClaim`) consumed by the new authority MCP tools. v6.0.4 shipped only the writer.
- **PARA 451 `N-para-451-tiers`** appended "Updated in v6.0.5" callout pointing at the shared `resolveAnchorPath()` helper for learners curious about path-resolution semantics.

### Internal

- New `paradigm internal active-remediations --json` hidden CLI command (mirrors `migrate decisions` pattern). Backs Stop hook Check 14 — bash never parses YAML directly.
- 12 new tests in paradigm-mcp (10 anchor-path unit tests + 2 aspect-roundtrip integration tests). 233 paradigm-mcp tests pass.
- 320 paradigm tests pass / 1 skip (no regression from v6.0.4).
- `paradigm-mcp` package version bumped 6.0.3 → 6.0.5 (was held at 6.0.4 release per TD-2026-04-26-546; bumped now because new MCP tools shipped).

---

## [6.0.4] — 2026-04-26

Agent-owned enforcement pivot. Symbol/aspect enforcement (aspect drift, aspect coverage) is now claimed by the `compliance` archetype agent (Rune); when no compliance archetype is on the roster, the Stop hook no longer blocks on aspect drift / aspect coverage. The framework continues to surface metrics via `paradigm doctor` and writes `compliance-history.jsonl` unconditionally so observability/learning loops stay intact. Anchor existence (Check 4) and lore-required (Check 7) remain framework-level — they are syntax/hygiene, not policy.

### Changed

- **Stop hook no longer blocks aspect drift when no compliance archetype is rostered.** Check 6 (aspect coverage advisory) and Check 10 (aspect drift block) emissions are guarded by `HAS_COMPLIANCE_CLAIMANT`. Drift is still computed and flows to `compliance-history.jsonl` for data continuity. v5.37.12 fail-closed audit fix (`paradigm-common.sh:533-547`) preserved — guard wraps emission, not invocation.
- **`CLAUDE.md`** updated to reflect agent-owned enforcement: aspect drift removed from Stop-hook block list; new paragraph clarifying that Rune (compliance archetype) owns symbol/aspect enforcement when rostered.

### Added

- **`paradigm doctor`** — new `Aspect coverage` line item in the coverage/compliance cluster (slotted between Portal compliance and `.paradigm/flows.yaml`). Renders `components:aspects` ratio with claimant indicator: `(no claimant active)` when compliance is benched, `(claimant: rune)` when rostered. New `'info'` status enum value with gray `⠂` icon for the no-claimant case (per TD-2026-04-25-417 — surface state without implying action required).
- **`paradigm shift` — Step 2c-nominate-compliance prompt** for cohort-C upgraders (existing project defines `~aspects` but no compliance archetype on roster). On Y: appends `compliance` to `roster.active` and writes `.paradigm/authority.yaml` archetype-defaults. On N: writes `.paradigm/.compliance-nomination-skipped` marker so the prompt never re-fires without `--force`. Non-TTY and `--no-prompt` skip silently and write the marker — never auto-Y in CI.
- **`.paradigm/authority.yaml` schema** (writers only, no readers in v6.0.4). New module `packages/paradigm/src/core/authority.ts` exposes `writeArchetypeDefaults()` — writes `aspect-coverage` / `aspect-drift` / `anchor-staleness` claims for the compliance archetype at severity `advise` (per TD-2026-04-26-284 default). Schema locked at `v0-experimental` so v6.1's `paradigm_authority_claim` MCP tool ships without migration. Idempotent: never overwrites an existing file. Three triggers write at v6.0.4: shift Step 2c-nominate-compliance (on Y), shift default-adoption (when fresh project's roster includes `compliance`), and existing-project upgrade where roster already includes `compliance` but `authority.yaml` does not yet exist.
- **One-time migration notice** for cohort C — `packages/paradigm/src/core/migration-notices.ts` exposes `checkAndEmitMigrationNotices()`, wired via `program.hook('preAction', ...)` in `src/index.ts` so `--version` / `--help` short-circuit before emission. Writes `.paradigm/.v6-0-4-migration-acknowledged` marker after first emission so the message never repeats. Failures are silent — never blocks CLI startup.

### Migration

Cohort-C upgraders (projects with `~aspects` defined but no compliance archetype on the roster) see a one-time notice on first paradigm CLI invocation and silently lose Stop-hook aspect-drift blocking. Run `paradigm shift` to nominate Rune (compliance) and restore aspect enforcement, or ignore the notice to opt out for this project.

---

## [6.0.3] — 2026-04-25

Partners primitive — Full B (a) contracts-only. Agents can declare reciprocal pairings (e.g., scholar↔sheila); marketplace SKU shapes are typed for forward-compat with nevr.land but have no live consumer at v6.0.3. Design pass orchestrated with architect / Jinx (advocate) / Helix (DX) / Loid (intelligence officer) per always-use-team protocol; user picked Full B over team-recommended B-lite synthesis after weighing the migration-risk trade-off.

### Added

- **`partners: PartnerRef[]`** field on `AgentDefinition` (`packages/paradigm/src/commands/team/types.ts`) and `AgentProfile` (`packages/paradigm-mcp/src/types/agents.ts`). Object-array shape (not `string[]`) per Loid — `{ id, relation?, share_notebooks?: 'off'|'read'|'read-write' }` — durable for v6.1+ pair-learning knob without forcing a string→object migration. **Excluded from `AgentProfile.integrityHash`** (existing `computeIntegrityHash` only stringifies `{id, role, permissions}` so existing `.agent` files are not invalidated).
- **`packages/paradigm/src/commands/agent/registry-types.ts`** — new file with three typed marketplace primitives: `PartnerBundle` (groups partnered agents into single SKU), `ReciprocalInstallMeta` (typed install-prompt metadata), `PartnerCoverage` (registry-index indicator marking paired agents). Contracts only — no live wiring at v6.0.3.
- **`packages/paradigm/src/commands/agent/partners.ts`** — new pure-helpers module: `validateReciprocity()`, `findMissingPartners()`, `pairLabel()` (alphabetically canonical), `pairNotebookPath()` (returns `_pairs/{a-b}/`), `getPartnerStatus()` returning `'reciprocal' | 'pending' | 'not-installed'`. Pair notebook namespace is reserved for v6.1+ pair-learning; nothing writes there at v6.0.3.
- **`loadAgentsManifestWithReciprocity()`** in `packages/paradigm/src/commands/team/loader.ts` — wraps `loadAgentsManifest` and runs `O(n)` Map-based reciprocity detection over the full roster. Returns `{ manifest, pending: [{ id, pendingPartners[] }] }`. Single-agent flows (`loadAgentsManifest`, `getAgent`) intentionally do NOT run the check — avoids false-positive storms when partial roster is loaded.
- **`Nomination.partner_id?: string`** annotation in `packages/paradigm-mcp/src/types/ambient.ts` — written-but-unused at v6.0.3. Loid uses it in v6.1+ for cross-pair analytics; reserving the field now means nomination event consumers don't break when emission begins.
- **CLI rendering** in `packages/paradigm/src/commands/agent/index.ts`:
  - `paradigm agent get <id>` — Partners block (only when `partners.length > 0`) with three variants per partner: `✓ reciprocal` (green), `⚠ pending (X does not list Y)` (yellow), `(not installed) — paradigm agent install <id>` (yellow + dim command). Loads all profiles to compute reciprocity status.
  - `paradigm agent list` — `Partners: a, b*` line per agent (only when partners non-empty); yellow `*` suffix for partners not installed locally; single dim footer `* not installed — run: paradigm agent install <id>` after the loop only if any agent had a `*`.
- **`paradigm agent search`** registry rendering surfaces `PartnerCoverage` from registry response when present (`paired: ↔ name1, name2` line; green ↔ for fully reciprocal, yellow for partial). Type-cast on registry response — no `@a-company/registry-client` dependency bump.
- **`saveAgentsManifest` partners-hygiene** — strips empty/undefined `partners` arrays before YAML emit. Never writes `partners: null` (would corrupt older clients).
- **20 unit tests** added across `partners.test.ts` (13 — reciprocity, missing partners, pair label canonicalization, pair notebook path, partner status) and `loader.test.ts` (7 — reciprocity wrapper, partners YAML round-trip, hygiene).
- **`docs/guides/agents.md` §11 — Partners** — field shape, reciprocal vs pending semantics, pair notebook namespace, marketplace primitives note.

### Activated / new agents

- **Scholar (tier-1, core)** — research-and-curation specialist, paired with Sheila (educator) via reciprocal `partners` field with `relation: 'research-pair'` and `share_notebooks: 'read-write'`. Owns research briefs + curated University content + docs/guides accuracy + citations; never writes code. First test of the partners primitive in production. Registered in `AGENT_TIERS`, `ROLE_PROMPTS`, `paradigm_agent_prompt` enum, `roster.yaml`, `agents.yaml`, `adoptions.yaml`, and `~/.paradigm/agents/scholar.agent`.
- **Swift (tier-2, ecosystem)** — Swift/SwiftUI/Apple-platform specialist with global cross-project notebook compounding. Auto-rosters on `*.swift` / `Package.swift` / `*.xcodeproj` detection. No partners (ecosystem agents stay decoupled from project-local agents per Loid's design input). Initial transferable patterns: `mainactor-on-protocols` (from Conductor v6 work) + `read-platform-version-first`. Same registration sites as Scholar.
- **Loid (forge)** activated on the project roster — paired with Captain (Cid) as the intelligence officer in core team. Was benched; brought forward for the partners-design orchestration since the partners primitive shapes the v6.1+ learning loop she owns.
- **Nora (ftux)** activated — was registered in agents.yaml/adoptions/roster but missing global `~/.paradigm/agents/ftux.agent` profile (registration was incomplete at v5.37.4 publish). Created the profile from the existing agents.yaml entry; activate now succeeds. Filed under "investigate Nora missing-from-roster" task during this session.
- **Sheila (educator)** updated globally with reciprocal `partners: [{id: 'scholar', relation: 'research-pair', share_notebooks: 'read-write'}]`. Version bumped 1.0.0 → 1.1.0.

### Notes

- **Marketplace primitives are contracts only.** `PartnerBundle`/`ReciprocalInstallMeta`/`PartnerCoverage` exist as typed shapes; no install behavior, no bundle resolution, no registry-side enforcement. nevr.land MVP will plug in as the live consumer; the local code surface is graceful-default when registry response lacks the field. User-acknowledged trade-off: chose "completeness" framing over team-recommended "B-lite + Loid enrichment" cut. Migration risk noted and accepted.
- **Failure Ledger primitive PUNTED to v6.1.** Was on the v6.0.3 candidate list as Sage's expansion idea #1; user opted to ship lore-rejection telemetry first and design the ledger from real data.
- **Nora/ftux activation deferred.** `paradigm_agent_activate ftux` returned "not found" despite memory note indicating publish at v5.37.4. Surface flagged; not blocking v6.0.3.
- **Conductor full 16-bug triage planning** still pending — separate session.
- **Partners-graph `paradigm doctor` integration** noted as v6.0.4 follow-up — not in this scope.

### Verification

- paradigm-mcp build clean; paradigm CLI build clean.
- Test suite: paradigm CLI 277 passed (was 257 + 20 new); paradigm-mcp 221 passed (unchanged).

---

## [6.0.2] — 2026-04-18

Launch-readiness patch. Three streams of work landed in one coherent ship: pre-existing test failures triaged + fixed, missing user-facing guides authored, and two same-class schema-drift bugs the test work surfaced (which then chained into a third — the cross-cutting `specs/scan.md` → `specs/probe.md` rename that had been left half-done). Per user direction "no rush, just proper fixes" — each fix is at the source, not patched at call sites; regression tests added for every config-shape change so future drift fails CI.

### Fixed

- **17 pre-existing test failures resolved.** Test-scaffold drift only — zero production code touched in the test-fix pass. paradigm-mcp `tool-registry.test.ts` (10 failures) had a module-level cache that leaked across tests; added `invalidateFeatureCache()` to `beforeEach`. paradigm-mcp `notebook-loader.test.ts` (2 ID-format expectations) — production removed random suffixes from notebook IDs deliberately for nevr.land merge-by-id; tests updated to match. paradigm CLI `hooks/index.test.ts` (3 failures + 2 Check-7) — tests were reading the developer's real `~/.claude/settings.json` and seeing the paradigm plugin enabled, which made `installClaudeCodeHooks` early-return; fixed via per-test `process.env.HOME` to a temp dir. paradigm CLI `Check 7 — Lore enforcement` — assertions updated to read `paradigm-common.sh` (where the lore check lives after the hook script split). paradigm CLI `__tests__/integration-build.test.ts` `tsc --noEmit` — now intentionally skipped (paradigm CLI imports paradigm-mcp source files via relative paths in many places; tsup/esbuild bundles fine, vitest runs fine, but `tsc --noEmit` rightly rejects this; documented for v6.1 architectural cleanup).
- **`getDefaultParadigmConfig()` produced configs that failed their own schema.** Two same-class bugs at the source:
  - `project` field was missing from default factory output — the `projectName` argument was passed in but never assigned. Fresh `paradigm init` produced a config that failed `ParadigmConfigSchema` validation.
  - `scan: { enabled, autoInclude }` block was emitted by the factory but `KNOWN_TOP_LEVEL_KEYS` lists `probe` (the canonical post-rename key) — every fresh init triggered "Unrecognized config key: scan" warning. The factory was the lone stale emitter.
  - Both fixes at `packages/paradigm/src/core/paradigm-config.ts`. Added 2 regression tests in `paradigm-config.test.ts` that round-trip the factory output through `validateConfig()` and assert zero errors AND zero warnings — future drift between factory and schema fails CI immediately.
- **Windsurf adapter probe-protocol section was silently dead.** `core/ide-adapters/base.ts:137` `generateScanProtocol()` was reading `config.scan?.enabled` — but the canonical config key is `probe`. The whole rendered "Paradigm Scan" section never appeared in `.windsurfrules` for any post-rename project. Renamed function `generateScanProtocol` → `generateProbeProtocol` (single caller in monorepo: `windsurf.ts`), switched read to `config.probe?.enabled`, updated the rendered section to canonical "Paradigm Probe / `paradigm probe` / `probe-index.json` / `specs/probe.md`" naming so users aren't told to invoke a nonexistent command. Added 4 new tests in `base.test.ts` including a legacy-revert guard.
- **`metrics` config field triggered "Unrecognized config key" warning** on every fresh project. The field was added for v6.0 D7 (local-snapshots opt-in seed), wired into the TypeScript interface, emitted into the template — but never added to `KNOWN_TOP_LEVEL_KEYS` in `config-schema.ts`. Added a proper `metricsSchema` (zod enum guard on `remote_consent`, boolean `local_snapshots_enabled`) and added `'metrics'` to `KNOWN_TOP_LEVEL_KEYS`. Added 2 happy-path + invalid-enum tests in `paradigm-config.test.ts`.
- **`specs/scan.md` → `specs/probe.md` cross-cutting rename completed across 9 sites.** The doc file was supposed to be renamed (CHANGELOG line 4200 documents the intent; `commands/upgrade.ts:711-715` migrates the legacy name; `paradigm-config.ts` Bug 2 above already used `probe`) but several call sites still expected the legacy name. Visible symptom: `paradigm doctor` on fresh projects reported `○ .paradigm/specs/scan.md  Spec file not found`. Fixed:
  - `templates/paradigm/specs/scan.md` → `probe.md` (git rename preserved history)
  - `commands/init.ts` `MCP_SERVED_CONTENT` skip list — was listing `specs/scan.md`, meaning the file was deliberately NOT copied during init (it was meant to be served via MCP). Removed `specs/probe.md` from the skip list so init now copies it. This was the actual root cause of the missing-spec warning.
  - 8 caller sites updated: `commands/{upgrade,summary,doctor/index}.ts`, `core/ide-adapters/{index,copilot,types,base}.ts`, `test-utils.ts`. `SpecFiles.scan?` field renamed to `probe?` cleanly (no readers needed back-compat, all consumers in the same package updated in the same commit).
  - One additional caller found beyond the previous builder's grep: `core/ide-adapters/base.ts:660` `generateFooter()` was listing "specs/scan.md - Scan protocol" in every synced IDE-rules footer. Without this fix, every `paradigm sync`-generated `CLAUDE.md` / cursor rule would silently tell agents to read a nonexistent file.
  - Added doctor regression test asserting `probe.md` is present on a fresh project and zero spec-file warnings appear.
- **`docs/guides/university.md:3` outdated header.** Was "v5.39.0 — first release of the multi-tenant content-pack framework"; now reflects v6.0.1 content refresh + v6.x patch path.

### Added

- **Three user-facing guides** (architect's launch-readiness Tier 3 finding):
  - `docs/guides/agents.md` (~336 lines) — roster vs. activation model, full CLI surface, MCP tools, advisory adoption contracts, learning loop (lore→journal→notebook), `.agent` file format, common workflows
  - `docs/guides/decisions.md` (~278 lines) — the canonical post-v6 decisions reference: `TeamDecision` shape, the `.paradigm/decisions/TD-*.yaml` store, the D3 companion-lore pattern, `paradigm_decision_record` examples, `paradigm migrate decisions` walkthrough, why type='decision' was removed from lore (asymmetric: hard on lore, soft on wisdom), forensic recovery via the `v6-migrated:from-decision` tag, supersession semantics
  - `docs/guides/v6-migration.md` (~339 lines) — TL;DR of all 6 v6.0 breaking changes, per-change before/after with replacement code, skip-upgrade safety contract (v5.37.11 → v6.0 still fail-closes), per-step upgrade checklist with code-search items
- **README + CLAUDE.md** updated with links to the 3 new guides. CLAUDE.md gained a new "User-facing guides" subtable under On-Demand Guidance covering all 8 `docs/guides/` files.

### Verification

- All baselines green: paradigm-mcp 221 passed (was 211 + 10 fixed), paradigm CLI 257 passed + 1 intentionally skipped (was 242 passed + 7 fixed + 6 new regression tests + 1 new doctor test; the skipped test is the cross-package `tsc --noEmit` debt documented above), university 11 passed / 20 skipped / 0 failed (graceful-skip mode unchanged)
- Build clean across `paradigm`, `paradigm-mcp`, `university`
- Manual smoke on a fresh `/tmp` project: `paradigm shift --quick && paradigm doctor` shows `✓ .paradigm/specs/probe.md  Present` with zero "Unrecognized config key" warnings AND zero "Spec file not found" warnings
- `install.sh` URL verified live (HTTP 307 → 200, content correct)

### Notes — production debt surfaced (not in this ship)

Three real production bugs surfaced during the test-fix work and **deliberately not patched here** to keep the v6.0.2 scope coherent:

- **Cross-package relative imports break `tsc --noEmit`.** paradigm CLI imports paradigm-mcp source files via relative paths in many places (`symphony`, `habits/evaluator`, `platform-server` routes, `ambient.ts`, etc.). tsup/esbuild bundle fine; vitest runs fine; `tsc --noEmit` rightly rejects as outside `rootDir`. Right fix is project references / composite builds OR publish-as-workspace-package OR shared-utility extraction. Architectural debt; v6.1 work.
- **Runtime `scan-index.json` filename still legacy across ~12 reader sites.** `commands/upgrade.ts:711-715` already expects to migrate `scan-index.json → probe-index.json`, meaning the rename was planned but never executed. Visible symptom: `paradigm doctor --quick` reports `○ .paradigm/scan-index.json Not generated`. Coherent same-class follow-up to v6.0.2's specs rename; ships as v6.0.3 or v6.1.
- **A test that was previously failing on `assessment.ts:71,113` enum lists ('decision') was already addressed in v6.0.0 Bundle A patch** (back-door closed); confirming as resolved here, not a new bug.

### Process recommendation

The fact that v6.0.2 surfaced 3 same-class drift bugs (factory→schema, adapter→config, type-rename half-done) suggests a CI drift detector for v6.x: when `KNOWN_TOP_LEVEL_KEYS` or `LoreType` enum changes, fail the build if removed values appear in `getDefaultParadigmConfig()` factory output, in templates, or in University content. Would prevent the next compounding drift cycle. Tracking as v6.x candidate.

Versions: `@a-company/paradigm` 6.0.1 → 6.0.2 (always-bumps rule); `plugins/paradigm` 6.0.1 → 6.0.2; `@a-company/paradigm-mcp` stays at 6.0.0 (no MCP/CLI tool surface changes — only test/utility fixes); `@a-company/university` stays at 6.0.1 (no content changes).

Symbols: #paradigm-config, #ide-adapters, #config-schema, #specs-probe, #docs-guides, #test-fixes, #docs-readiness

## [6.0.1] — 2026-04-23

University content patch. v6.0.0 shipped the multi-tenant framework + breaking removals (LoreType.decision, loadPortalConfigLegacy, legacy PLSAT JSON paths) but the course content itself wasn't refreshed in the same cut — Sheila (educator) audit + Jinx (advocate) pre-mortem caught material staleness across PARA 001/301/501/601/401 + the PLSAT v2/v3 certification exams. **PLSAT exam integrity was broken** (multiple slots marked `decision` as a valid lore type, which v6.0.0 hard-removed). Fixing in place is safe — no v3 PLSAT diplomas exist anywhere, so the silent answer-key swap doesn't invalidate any past credentials.

### Fixed (content)

- **PLSAT v3 + v2 exam integrity restored.**
  - `Q-plsat-v3.yaml` slot-051 fully replaced (not key-swap — would have been pedagogically degenerate per Jinx's pre-mortem; replacement tests the actual decision-recording workflow).
  - `Q-plsat-v3.yaml` slot-033 + slot-044 + slot-115 distractor refresh; slot-027 + slot-033 explanation prose updated to reflect v6 hard-removal of `wisdom_record(type:decision)`.
  - `Q-plsat-v2.yaml` mirror fixes at lines 541, 611, 776 (line 870 was a false positive in the original audit — "unresolved decisions" there is colloquial English, not the lore type).
- **N-para-501-lore-system structurally rewritten.** Was teaching "six lore types" with `decision` as one of them; v6 has 7 types (`agent-session, human-note, review, incident, milestone, retro, insight`). Also fixed: pre-v6 entry ID format (line 34), nested-object `author` shape (lines 38-50; v6 uses string author + separate `agent: { provider, model }`).
- **N-para-301-wisdom-system structurally rewritten.** Was structured around "three wisdom types" with decision as ~40% of body content; v6 wisdom has two types and decisions live in `.paradigm/decisions/`. New "Where Decisions Went" section with full `paradigm_decision_record` example + companion-lore pattern explanation.
- **N-para-001-meet-the-team team rewrite.** Was listing "8 Core Agents" with stale names (Sage, Jinx, Sentinel, Vigil, Doc, Rune as personal names) — current canonical roles are 6+1 (architect, builder, reviewer, security, tester, documentor + ftux/Nora). Cleaned to canonical role names; ftux/Nora introduction added.
- **N-para-401-mcp-tools-overview lore tools section expanded.** Was listing ~15 tool modules (significant understatement) and missing 6+ lore-adjacent tools. Now includes `paradigm_decision_record`, `paradigm_decision_search`, `paradigm_journal_*`, `paradigm_work_log_*`, `paradigm_lore_assess`, `paradigm_lore_calibration`. New "Knowledge Streams Tools" subsection.
- **N-para-601-knowledge-streams Auto-Classification section rewritten.** Reframed `LORE_TYPE_TO_STREAM` reference (which DOES exist at `knowledge-streams.ts:205` with a residual `'decision': ['decision']` mapping for backward compat with v1/v2 migrated entries) to explain the v6 stream/type distinction and the companion-lore pattern.
- **8 sibling quizzes corrected** for stale agent-name and lore-type references — `Q-para-001-meet-the-team`, `Q-para-001-shift-setup`, `Q-para-301-history-system`, `Q-para-301-ripple-analysis`, `Q-para-401-agent-roles`, `Q-para-401-mastery-review`, `Q-para-401-quick-check`, `Q-para-501-lore-system`.
- **`reference.json`** — `paradigm_lore_record` description in `tools.lore-tools[2].usage` was still listing `'decision'` as a valid type; updated to v6 reality. Lore-search example also updated.
- **`N-para-301-operations-review`, `N-para-401-agent-roles`, `N-para-401-mastery-review`, `N-para-401-quick-check`** — surgical edits to remove residual stale agent-name (Sentinel/Vigil/Rune) and `decision`-type references.

### Added (content)

- **New note `N-para-301-decisions.md`** — canonical "what changed and why" lesson explaining the D3 synthesis (lore hard-remove + companion-lore pattern + asymmetric wisdom soft-deprecation). Full `paradigm_decision_record` example. Migration discoverability via the `v6-migrated:from-decision` tag covered.
- **New paired quiz `Q-para-301-decisions.yaml`** — 6 questions on the v6 decision-store consolidation. Wired into `LP-para-301` learning path.

### Notes

- **No PLSAT version bump.** User confirmed no v3 PLSAT diplomas exist anywhere — silent answer-key swap is safe; no retroactive credential invalidation. If PLSAT diplomas existed, this would have been v3.1 with v3 frozen as archived (per Jinx pre-mortem). Recorded as a pattern for future content patches.
- **Two Jinx pre-mortem claims verified WRONG by builder during fix:** `LORE_TYPE_TO_STREAM` does exist (in knowledge-streams.ts); slot-053's "0.6 similarity threshold" is fact-correct (matches `sentinel/src/grouper.ts:15`). Both kept as-is. Honesty in the content fix process — pre-mortems are pressure tests, not gospels.
- **Builder caught additional stale agent-name references** in `Q-para-401-quick-check`, `Q-para-401-agent-roles`, `Q-para-001-shift-setup`, `Q-para-001-meet-the-team`, `N-para-401-quick-check`, `reference.json` beyond what either Sheila's audit or Jinx's pre-mortem listed. Sibling sweep widened to 25 files.
- **PARA 801 (multi-tenant University framework course)** deferred to v6.1 per Sheila's tier C — not stale-fact-removal, requires new curriculum work.
- **Process learning: release-time content review should become a habit.** Several v5.x→v6.0 stale facts compounded silently because no release gate prompted "did you update University?" Considering a CI drift detector for v6.x: when `LoreType` enum or `paradigm_*` tool signatures change, fail build if removed values appear in `packages/university/src/content/`.
- Audit trail: `docs/private/plans/v6.0-university-content-audit.md`, `docs/private/plans/v6.0-content-fix-plan.md`, `docs/private/plans/v6.0-content-fix-premortem.md`.

### Baselines preserved
University tests: 11 passed / 20 skipped / 0 failed (graceful-skip mode unchanged). `paradigm university validate`: all checks pass. Grep audit: `type: 'decision'` only appears in explanatory prose contexts (the new decision-store note + distractor explanations). Zero teaching content presents `type:'decision'` as a valid path.

Versions: `@a-company/paradigm` → 6.0.1 (always-bumps rule), `@a-company/university` → 6.0.1 (content changes), `plugins/paradigm` → 6.0.1. `@a-company/paradigm-mcp` stays at 6.0.0 (no MCP/CLI tool changes).

Symbols: #university-content, #plsat-exam, #lore-system, #wisdom-system, #meet-the-team, #mcp-tools-overview, #decision-store-note, #knowledge-streams

## [6.0.0] — 2026-04-22

**The breaking final.** v5.39.0 shipped the multi-tenant University framework as the additive bridge; v6.0 ships the legacy removals it deferred. Single-day major-version cut following the bridge release earlier today. All v5.39.0 deferred breaking items now landed.

Team triage: architect (final builder spec at `docs/private/plans/v6.0-final-builder-spec.md`), Jinx (pre-mortem at `docs/private/plans/v6.0-final-premortem.md` with 2 must-fix mitigations), security (audit at `reviews/2026-04-22-v6.0-security-audit.md` clearing the `loadPortalConfigLegacy` clean delete; verifying v5.37.11 → v6.0 skip-upgrade still fail-closes correctly). Builder ran four bundles (A/B/C/D) with reviewer pass on Bundle A given lore-criticality.

### BREAKING

- **`LoreType.decision` removed across 4 sites.** `paradigm_lore_record({type:'decision'})` and `paradigm_assessment_record({type:'decision'})` now return a structured rejection envelope: `code: 'lore_type_decision_removed'`, `successor_tool: 'paradigm_decision_record'`, `removed_in: '6.0.0'`, with the migration target named both as a structured field and in the human-readable message body. Storage-layer guard at `recordLore()` rejects from the CLI side too — single point of enforcement defends against runtime-cast back-doors. Per D3 locked: lore is the three-way fracture offender that needed hard removal; wisdom `type='decision'` stays as a soft-deprecation route for one more release per the asymmetric justification.
- **`loadPortalConfigLegacy` deleted.** The one-minor back-compat shim from v5.37.12 is gone. Callers must use `loadPortalConfig` and switch on `status` (`'missing' | 'unparseable' | 'ok'`). Security audit verified: symbol was never on the public npm surface (`packages/paradigm` has no `exports` map), so external silent breakage is impossible — at worst, a runtime dynamic-import caller would hit a loud `ERR_MODULE_NOT_FOUND`.
- **Legacy PLSAT/courses JSON content removed** from `@a-company/university`. `packages/university/src/content/courses/*.json` (8 files), `packages/university/src/content/plsat/*.json` (2 files), and the now-empty `courses/`/`plsat/` directories all gone. Server routes (`courses.ts`, `plsat.ts`) read exclusively from the v6 pack layout (`content/notes/`, `content/quizzes/`, `content/paths/`). PLSAT regression harness (31 tests) was load-bearing for this deletion; ran green at v5.39.0 ship.
- **`@a-company/paradigm-logger@3.5.2`** stays at 3.5.2 — independent cadence; no logger changes in v6.0. CLI / MCP / university / plugin all bump to **6.0.0**.

### Added

- **Shared `lore-rejection.ts` utility** at `packages/paradigm-mcp/src/utils/`. Holds `RejectionEnvelope`, `rejectionErr`, and the `DECISION_REMOVED_ENVELOPE` constant — single source of truth so the lore + assessment rejection surfaces can never drift on the literal code/message/successor_tool/doc/removed_in fields.
- **Forensic discovery tag for migrated lore.** v1→v2 migration shims at `lore-loader.ts` + `storage.ts` remap any pre-v6 entries with `type='decision'` → `type='insight'` on read AND tag them with `v6-migrated:from-decision`. Users with legacy decisions can find them later via `paradigm_lore_search` filtered on that tag (Jinx mitigation flagged in the v6.0 pre-mortem).
- **Orphan `.purpose` cleanup in `migrate-plsat --delete-sources`.** `deleteSources()` now also removes `.purpose` files in source directories so the empty-dir cleanup actually empties them — `rmdirSync` was previously silent-on-non-empty, leaving orphans (Jinx mitigation). Both `courses/.purpose` (20029 bytes) and `plsat/.purpose` (6098 bytes) cleaned at finalization.
- **Graceful-skip mode in PLSAT regression harness.** `packages/university/tests/plsat-migration.test.ts` now skips byte-equivalence assertions when source JSONs are absent (post-v6.0 state). Forward-compatible — downstream adopters running the harness on a clean v6 install get the structural assertions; the source-vs-pack equivalence checks gracefully no-op. Pre-deletion: 31/31 passed. Post-deletion: 11 passed / 20 skipped / 0 failed.
- **CLI parity rejection tests** (`packages/paradigm-mcp/tests/{lore,assessment}.test.ts`) — 6 new tests verifying both rejection paths return the structured envelope, name `paradigm_decision_record` literally, and write nothing to disk on rejection.

### Changed

- **UI parity for lore type narrowing.** Both `lore-ui` and `platform-ui` `FilterBar` `ENTRY_TYPES` arrays drop `'decision'` so dropdown surfaces match the type narrowing. No surprise dead options.
- **`.purpose` files updated** at `packages/paradigm-mcp/src/tools/`, `packages/paradigm/src/core/lore/`, and `packages/paradigm/src/commands/university/` to reflect v6.0 rejection and orphan-cleanup behavior.
- **Server route headers** in `courses.ts` + `plsat.ts` updated from "old JSON files retained on disk (bridge)" to "old JSON layout removed in v6.0."

### Migration paths (each breaking change)

| Removed | Migration |
|---|---|
| `paradigm_lore_record({type:'decision'})` | Use `paradigm_decision_record`. Companion lore insight entry with `references.decision_id` written automatically (preserves timeline). |
| `paradigm_assessment_record({type:'decision'})` | Same — assessment was a back-door to the same code path. |
| Legacy lore entries with `type:'decision'` | Auto-migrated on read to `type:'insight'` with `v6-migrated:from-decision` tag. Searchable for forensic recovery. |
| `loadPortalConfigLegacy(rootDir)` returning `null` | Replace with `loadPortalConfig(rootDir)` and switch on `result.status`. The `'unparseable'` branch is fail-closed (returns violations, not compliant). |
| Direct import of `@a-company/university/src/content/courses/*.json` | Use the pack-loader API (new in v5.39.0). Content layout is now `notes/`, `quizzes/`, `paths/`. |
| Direct import of `@a-company/university/src/content/plsat/*.json` | Use `quizzes/Q-plsat-v{2,3}.yaml`. Same content, YAML format with `exam: { kind: proctored }` + `timeLimit` + `totalSlots`. |
| Lore UI filtering on `type: 'decision'` | Filter on the `v6-migrated:from-decision` tag instead. Decisions themselves live in `.paradigm/decisions/TD-*.yaml`. |

### Notes

- **Wisdom `type='decision'` stays soft this release.** Per D3 locked + Jinx + architect agreement: symmetry-for-its-own-sake undoes the asymmetric justification (lore was the three-way-fracture offender; wisdom was the documented ADR path that earned a longer grace). Remove or hard-error in a later release once adopters have migrated.
- **Skip-upgrade safety verified.** A consumer pinning v5.37.11 and jumping to v6.0 still fail-closes correctly. The contract lives in the v6.0 binary they install, not their TypeScript: parse error → `loadPortalConfig` returns `{status:'unparseable'}` → compliance returns `violations` with `__portal_unparseable__` sentinel → stop hook blocks. They inherit v5.37.12's contract automatically.
- **Companion-lore pattern unchanged.** `paradigm_decision_record` continues to write a companion lore insight entry with `references.decision_id`. This is how the lore timeline stays complete after `type='decision'` is gone — load-bearing per user feedback that lore is paramount.
- Audit trail: `docs/private/plans/v6.0-final-builder-spec.md` (architect), `docs/private/plans/v6.0-final-premortem.md` (Jinx), `reviews/2026-04-22-v6.0-security-audit.md` (security), `reviews/2026-04-22-bundle-a-lore-removal-review.md` (reviewer Bundle A pass).

### Baseline test counts
- paradigm-mcp: 10 failed / 211 passed (baseline + Bundle A's +6 lore/assessment tests)
- paradigm CLI: 7 failed / 242 passed (baseline; -3 from Bundle B's deleted shim tests)
- university: 0 failed / 11 passed / 20 skipped (PLSAT harness in graceful-skip mode post-deletion)

Symbols: #lore, #lore-loader, #lore-storage, #lore-rejection-util, #paradigm-lore-record, #paradigm-assessment-record, #portal-compliance, #migrate-plsat, #university-content, #university-server-routes

## [5.39.0] — 2026-04-22

Multi-tenant University framework lands. This is the **additive bridge** release that sets up v6.0's breaking removal of the legacy content layout. Per the D5 locked decision (`docs/private/plans/v6.0-decisions-locked.md`), `@a-company/university` had 805 downloads/month on npm, so a one-release bridge is required: both old and new content layouts coexist here; v6.0 removes the old paths.

### Added

- **`pack.yaml` multi-tenant content-pack contract.** New manifest format at each pack's root. First-party pack (`@a-company/university`), per-project pack (`.paradigm/university/`), and discipline sub-packs (`.paradigm/university/<discipline>/`) all carry a `pack.yaml` with identity (id, name, version, schema_version), classification (tenant_kind: `first-party | project | external`), content declaration, optional branding/theme/categories, optional compliance fields, and cross-pack dependencies. Full schema in `docs/guides/university.md` §7.
- **Three-source pack discovery** — `packages/paradigm-mcp/src/utils/pack-loader.ts`. Scans (1) well-known first-party `node_modules/@a-company/university/`, (2) direct-deps with a `paradigm.universityPack` pointer in their package.json, (3) local `.paradigm/university/` + discipline sub-dirs. Precedence: later wins on id collision. Cached at `.paradigm/cache/packs.json` keyed by `node_modules` + local-university mtimes. v5 layouts without `pack.yaml` still work (implicit default project pack fabricated by the loader).
- **Cross-pack entry addressing** — canonical form `<pack-id>:<entry-id>`. Bare ids resolve to the active pack; ambiguous bare ids (same id in multiple active packs) throw with a candidate list. `paradigm_university_search` results now return ids in this form.
- **New MCP tool `paradigm_university_pack_list`** — lists discovered packs with manifest metadata. Input filter: optional `tenant_kind`. Output: pack id, name, version, tenant_kind, discipline, entry_count, path. ~200-token response budget.
- **Pack arg on all six existing `paradigm_university_*` tools** — search, get, create, update, onboard, validate now accept optional `pack?: string`. Defaults preserve current behavior. `create` also accepts optional `origin: 'authored' | 'promoted' | 'imported'`.
- **New CLI selectors `--pack`, `--project`, `--discipline`** on `paradigm university` subcommands (list, show, quiz, status, validate, serve, add). Selectors live on subcommands only — bare `paradigm university` still launches the Paradigm teaching app unchanged.
- **New `paradigm university init` subcommand** — scaffolds `.paradigm/university/pack.yaml` with a project-kind manifest (id derived from `.paradigm/config.yaml` project name). With `--discipline <name>`, scaffolds `.paradigm/university/<name>/pack.yaml` as a discipline sub-pack. Idempotent; does not overwrite existing manifests.
- **New hidden `paradigm university migrate-plsat` subcommand** — one-shot migration from the hand-rolled JSON content layout to the new pack-conformant layout. Idempotent (`--force` to overwrite). `--delete-sources` flag exists but is not used in v5.39.0 — old JSON stays on disk per the bridge contract; v6.0 invokes `--delete-sources` to finalize.
- **New `paradigm migrate decisions` subcommand** — converts `.paradigm/wisdom/decisions/*.yaml` and `lore.type='decision'` entries to the canonical `.paradigm/decisions/TD-*.yaml` streams store with `migrated_from` provenance. User-invoked, idempotent.
- **Privacy-preserving University metrics** — `packages/paradigm-mcp/src/utils/university-metrics.ts` + CLI-side mirror at `packages/paradigm/src/core/university/metrics.ts`. Captures snapshots to `.paradigm/university/.metrics/snapshot-YYYY-MM-DD.json` on lifecycle boundaries (`paradigm shift`, `paradigm doctor`). Snapshots contain ONLY counts, fixed classifiers, and a hashed project salt — no content bodies, no entry titles, no gate names, no file paths. 90-day local retention (`pruneOldSnapshots`). **Local-only at v5.39.0** — no remote send. `.paradigm/config.yaml` gains `metrics.remote_consent: pending` seed so v6.1 can add an opt-in prompt without a schema migration.
- **Compliance schema fields** (all optional) on University entries:
  - Policies: `policy_version` (semver), `policy_hash` (sha256), `compliance: { retention_years, revoke_on_change, severity: advisory | required | enforced }`
  - Diplomas: `status: active | expired | revoked`, `revoked_reason`, `policy_versions: Record<address, version>`, `content_hashes: Record<address, sha256>`, `pack_id`
  - Enforcement tooling (retention workers, revocation workers, policy-version drift invalidation) is **not** shipping at v5.39/v6.0 — schema ships now so v6.x tooling can add without another breaking change.
- **Sub-pack origin field** on entries: `origin: 'authored' | 'promoted' | 'imported'`. Defaults to `authored`. Stamps automatically on create; for imports, the migration script stamps `'imported'` with `source` provenance.
- **LoreEntry `references` field** — new optional `{ decision_id?, wisdom_id?, notebook_id?, protocol_id? }`. Lore keeps its role as the immutable narrative timeline; canonical structured storage lives in the referenced store. `paradigm_decision_record` now automatically writes a companion lore insight entry with `references.decision_id` populated (D3 synthesis — preserves lore-as-timeline without re-introducing the three-way fracture).
- **`TeamDecision.supersedes: string[]`** — new field, inverse of existing `superseded_by`. Enables bidirectional graph traversal without a separate index (D2 Loid addendum).
- **ADR-style fields on `TeamDecision`** — `context`, `consequences: { positive, negative, mitigations }`, `date`, `migrated_from` (absorbed from the legacy wisdom-decisions schema).
- **First tests in `packages/university/`** — `packages/university/tests/plsat-migration.test.ts` + `vitest.config.ts`. The PLSAT regression harness (31 tests) is load-bearing: it gates v6.0's `--delete-sources` by asserting byte-normalized equivalence between the old JSON layout and the new pack layout across all 8 courses + 2 PLSAT exam banks + server-route smoke.
- **48 new tests in `packages/paradigm-mcp/`** across `pack-loader`, `university-multi-tenant`, `decision-migration`, `university-metrics`. Includes SECURITY assertions that pack-loader errors and metrics snapshots never contain sentinel strings planted as entry titles / gate names / route paths.
- **`docs/guides/university.md`** — the guide the v5.38.1 cleanup cited but couldn't yet link to. 11 sections, 3 audience tracks (project owner adding compliance, first-party pack author, discipline sub-pack creator). Fixes the broken link on README line 332.
- **Rewrote the `paradigm://guidance/university` MCP resource** to match the new multi-tenant shape and link out to the full guide.

### Changed

- **`paradigm_university_search` result `id` format is now `<pack-id>:<entry-id>`.** Minor-breaking for consumers that parse ids: strip the pack prefix for display if needed. Spec-documented, CLI and MCP examples updated.
- **`@a-company/university` content layout** — the PLSAT migration ran once and produced the new pack-conformant layout at `packages/university/src/content/{notes,quizzes,paths}/` (82 notes + 82 course quizzes + 2 PLSAT exam quizzes + 8 learning paths) alongside `pack.yaml` at the package root. Server routes (`courses.ts`, `plsat.ts`) now read from the new layout — API response shape preserved. **Old `src/content/{courses,plsat}/*.json` files are retained** for the bridge release; v6.0 removes them.
- **`wisdom-loader`** emits a one-time-per-path deprecation warning via Paradigm logger when `.paradigm/wisdom/decisions/` contains entries. Content is still read; migration ships in v6.0.
- **`paradigm_wisdom_record({type:'decision'})`** at project scope now routes to `recordDecision` with a one-time-per-session deprecation warning. Global-scope wisdom decisions still write to the wisdom store (out of scope at v5.39.0).
- **`paradigm_lore_record({type:'decision'})`** emits a deprecation warning pointing at `paradigm_decision_record`. **Still writes the lore entry at v5.39.0** — hard error ships in v6.0 per D3 asymmetric (lore hard-removes; wisdom soft-deprecates one more release out of respect for doc-followers).
- **`paradigm shift`** gains two additional steps at the end: `captureSnapshot` (University metrics) + `seedMetricsConsent` (idempotent `metrics.remote_consent: pending` seed in `.paradigm/config.yaml`).
- **`paradigm doctor`** calls `captureSnapshot` after health checks.

### Fixed

- **`migrate-plsat` dropped answer banks for alternate-schema lessons** (regression caught by the new PLSAT harness). Two course lessons used `options: string[]` + `correct: number` instead of the canonical `choices: {A..E}` + letter-correct shape: `para-401/notebooks-permissions` (5 questions) and `para-501/review-compliance` (5 questions). Migration now handles both shapes via discriminated union with explicit type guards; migrated YAMLs regenerated.
- **`university-loader.normalizeFrontmatter` dropped v6 additive fields on read** (`origin`, `source`, `pack_id`, `discipline`). Fields stamped correctly on save but didn't round-trip through load. Now preserved via presence-gated pass-through.

### Notes

- **D5 bridge sequencing.** v5.39.0 is additive — both old and new content layouts coexist. v6.0 ships the breaking removals: `loadPortalConfigLegacy` deletion, `LoreType.decision` removal (hard error on `paradigm_lore_record({type:'decision'})`), and deletion of legacy `@a-company/university/src/content/{courses,plsat}/*.json`.
- **Claude Learning site is NOT a tenant** of Paradigm's University. Per memory `project_claude_learning_site.md`, the user plans a separate free site for Claude/Claude-Code learning materials, independent of Paradigm. Paradigm's University at v5.39.0/v6.0 has exactly two tenants: Paradigm University (first-party content pack) + per-project user content.
- **v6.3 sunset-review contract (docs-only commitment).** The per-project University primitive is a candidate for consolidation if ALL FOUR hold simultaneously at the review: median project-pack entries < 3; median `last_modified_days_ago` > 45; median `quiz_completions_last_30d` < 1; `adopters_with_project_pack / total_adopters < 0.2`. Thresholds locked via Loid's calibration (D8).
- **`@a-company/paradigm-mcp`** follows CLI versioning this release (5.38.1 → 5.39.0) because MCP tools changed (new pack arg on 6 tools + new `paradigm_university_pack_list`).
- **`@a-company/university`** bumps from 5.31.0 to 5.39.0 (University content shipped) — re-aligning this package's version with the main release after a period of independent cadence.
- Audit trail: `docs/private/plans/v6.0-decisions-locked.md`, `docs/private/plans/v6.0-university-builder-spec.md`, sub-phase WIP commits `d60b319f`, `efe2cb9f`, `94511e0d`, `6696e169`, `c985782c`.

### Baseline test counts
paradigm-mcp: 10 failed / 205 passed (+48 new tests since v5.38.1). paradigm CLI: 7 failed / 245 passed (unchanged). university: 0 failed / 31 passed (new test suite; PLSAT harness fully green after migration fix).

Symbols: #university, #pack-loader, #university-metrics, #decision-loader, #wisdom-loader, #lore-loader, #university-cli, #paradigm-decision-record, #plsat-migration, #decision-migration, ^*

## [5.38.1] — 2026-04-22

### Fixed

- **`@a-company/paradigm-logger` exports condition ordering** — `package.json` had `types` last in the exports map; esbuild (and any tool that respects conditional exports ordering) warned that `types` was unreachable because `import` and `require` came first. Reordered so `types` is first. Noticed during v5.38.0 publish warnings.
- **Stray tsup build artifacts in `packages/paradigm-mcp/src/utils/`** — four files (`tool-cache.{js,d.ts,js.map,d.ts.map}`) had been committed into the `src/` tree alongside the `.ts` sources. Deleted them; confirmed tsup config already outputs to `dist/` (stray artifacts were historical). Added a scoped root `.gitignore` pattern (`packages/**/src/**/*.{js,js.map,d.ts,d.ts.map,mjs,mjs.map}`) with explicit negation for the three intentional hand-authored `sql.js.d.ts` stubs in paradigm, sentinel, and paradigm-mcp so future tsup leakage is caught automatically.
- **Root `.next/` now gitignored.** `packages/site/.next/` was already scoped-ignored, but a root-level `.next/` appeared in `git status`. Added `/.next/` to the root `.gitignore`.
- **`@types/node` version aligned to `^22.10.0` across all packages.** Prior mix of `^20` and `^22` caused subtle type-resolution differences. LTS baseline.
- **5 broken internal doc links removed from README.** The `./docs/guides/{orchestration,sentinel,university,conductor,workspaces}.md` link trailers pointed at files that don't exist yet — stripped the trailers, kept the bullet prose. The University guide ships in v6.0 per the University spec; others ship alongside their respective v6.x bundles.

### Notes

- Logger gets its own patch bump (`3.5.1 → 3.5.2`) because it has an independent cadence from the main CLI. Paradigm CLI and plugin.json follow the standard bump to `5.38.1`.
- No feature changes. No test changes beyond baseline hygiene.
- Full audit trail: `reviews/2026-04-22-cleanup-audit-findings.md`, `reviews/2026-04-22-cleanup-audit-triage.md`, `docs/private/plans/cleanup-release-plan.md`.

Symbols: #logger, #paradigm-mcp, #paradigm-cli

## [5.38.0] — 2026-04-22

### Added

- **`writeAndConfirm()` — atomic-write + verify envelope for schema-mutating tools.** New `packages/paradigm-mcp/src/utils/write-and-confirm.ts`. Writes content atomically (`.tmp` sibling + `fs.renameSync`), reads back, runs a caller-supplied `verify()` callback, and returns an envelope `{ written, path, hashHint, bytes }`. `hashHint` is a truncated HMAC-SHA256 (12 hex chars) keyed with a per-install secret at `~/.paradigm-install-key` (0o600, 32 random bytes) — advisory, not cryptographic, but immune to pre-image attack on tiny YAML files (security concern flagged in the 2026-04-22 audit). `WriteVerificationError` messages are classifier-only — no file paths, gate names, or route paths leak to logs or telemetry. Applied to 5 mutation handlers: `portal_add_gate`, `portal_add_route`, `purpose_add_component`, `purpose_link`, `purpose_remove`. Response envelopes gain `hashHint` + `bytes` additively; existing consumers continue to work.
- **Round-trip consistency manifest.** New `packages/paradigm-mcp/src/utils/consistency-tracker.ts`. Every `paradigm_reindex` now tracks lossy transformations applied during indexing and emits both a `consistency` field on the response envelope and a durable `.paradigm/manifest.consistency.json` artifact. Shape: transformation **classes** (`prefix-stripped`, `array-coerced`, `default-applied`, `duplicate-key-detected`, `case-normalized`) + fixed **surface** classifiers (`portal.yaml`, `purpose.yaml`) + counts. Never gate names, route paths, or file contents — redaction verified by an integration test that feeds a portal.yaml with distinctive secret names and asserts those strings are absent from the serialized manifest.
- **`PARADIGM_STRICT=1` environment flag.** New `packages/paradigm-mcp/src/utils/strict-mode.ts`. When set: `safeLoad` throws on any non-`ok`/non-`missing` result (including `other` error classes previously non-fatal); `paradigm_reindex` aborts with a classifier-only error when lossy transformations land; duplicate YAML keys, Array→Object coercions, and prefix-stripping all become hard errors. Default **OFF** in v5.38.0 — intended as opt-in for projects wanting fail-fast CI semantics. Field observation in v5.38.x informs whether to flip default `ON` in v5.39.0 or v6.0.
- **Near-match suggestion engine in compliance errors.** New `packages/paradigm/src/core/near-match.ts`. When `compliance-check` reports gates used in code but undeclared in portal.yaml (the legitimate case, not the `__portal_unparseable__` sentinel), a Levenshtein-based suggestion appears: `Did you mean: ^authenticated? (declared in portal.yaml)`. Threshold: distance ≤ 2 OR distance/longer ≤ 0.3. Bidirectional — also suggests corrections when a declared gate never appears in code (possible typo on either side). Closes Jinx's "diagnosis failed" complaint from the 2026-04-22 pattern reflection. Output surfaces locally only (CLI stdout, JSON envelope); never flows to telemetry.
- **4 new regression suites + extended coverage.**
  - `packages/paradigm-mcp/tests/write-and-confirm.test.ts` — 8 tests (envelope shape, atomic write, verify callback failure, truncated-HMAC uniqueness, SECURITY assertion that thrown errors don't leak paths/content)
  - `packages/paradigm-mcp/tests/consistency-manifest.test.ts` — 8 tests (reindex with crafted secret gate names asserts manifest redaction)
  - `packages/paradigm/tests/near-match.test.ts` — 18 tests (threshold behavior, false-positive resistance, bidirectional suggestions)
  - Extended `packages/paradigm/tests/portal-compliance.test.ts` and `packages/paradigm-mcp/tests/portal-writer.test.ts` for Bug 1 lenient parsing + strict-mode behavior + envelope additions.

### Fixed

- **Bug 1 — Scanner treats `^` prefix as part of gate id.** Field-reported 2026-04-21 (Quakeee-web). `packages/portal/core/src/parser.ts` `normalizeGate` was taking the raw YAML key (`^authenticated`) as `Gate.id`, then `packages/premise/core/src/aggregator.ts:createGateSymbol` produced `symbol: '^^authenticated'` (double caret). Compliance check normalized the "used in code" set to bare ids and every declared gate was reported as undeclared, training developers to *delete gate references* instead of fixing the key form. **Parser now strips leading `^` at every gate-key site; aggregator adds defensive double-strip.** Back-compat: projects still on prefixed form work unchanged; canonical form is bare keys going forward.

### Changed

- **`classifyYamlError` single-source-of-truth.** Extracted to `@a-company/portal-core` at `packages/portal/core/src/classify-yaml-error.ts`. `paradigm-mcp`'s `yaml-validator.ts` and `paradigm` CLI's `portal-compliance.ts` both import from there — the duplicated copies introduced in v5.37.12 (deliberately, to avoid a build-dep direction change during a security patch) are now collapsed. Resolves Finding 4 of the v5.37.12 review. `packages/paradigm/package.json` gains explicit `@a-company/portal-core` dep.
- **Site docs + MCP guidance resource + landing-page example now teach bare gate-key form.** 8 markdown files updated (portal-and-gates, concepts, purpose-files, migration-prompt, add-gate, symbols × 3) plus 2 TS-string surfaces (MCP `paradigm://guidance/portal` resource teaching example; landing page step-2 code snippet). Key vs reference distinction documented with inline notes: gate **keys** are bare (`authenticated:`), gate **references** are prefixed (`^authenticated` in routes, flow steps, `requires:`/`blocks:` arrays, prose).

### Notes

- **Deferred to v5.38.x or v5.39.0** (per reviewer's 5 non-blocking findings): wiring the remaining purpose handlers (`add_aspect`, `add_signal`, `add_flow`, `add_gate`, `add_state`, `rename`, `init`) to `writeAndConfirm` — they currently use inline verification from v5.37.11 which is sound but not envelope-uniform; adding a portal-core test harness so Bug 1 gets covered in portal-core directly (currently tested via the CLI package); expanding `PARADIGM_STRICT` to additionally escalate `case-normalized` and `default-applied` transformations.
- **Three live in-repo `.purpose` files** still use `^`-prefixed gate keys (`packages/conductor/.purpose`, `packages/conductor/Sources/Conductor/Symphony/.purpose`, `packages/sentinel/.purpose`). These auto-heal on next `paradigm scan` because Bug 1 is fixed; no urgent action, but a one-shot cleanup pass would demonstrate canonical shape in the monorepo.

Symbols: #portal-core, #paradigm-mcp, #paradigm-cli, #write-and-confirm, #consistency-tracker, #strict-mode, #near-match, ^*

## [5.37.12] — 2026-04-22

### Security

- **Fail-closed portal compliance — closes multiple auth-bypass vectors.** Field report from a downstream project (2026-04-21) plus a dedicated security audit surfaced five scenarios where Paradigm's portal compliance pipeline could silently fail open, letting authorization config vanish without the stop hook blocking. Scenarios resolved in this release:
  - **Bash wrapper silently masked compliance failures.** `plugins/paradigm/scripts/paradigm-common.sh` wrapped the `paradigm compliance-check` subprocess in `2>/dev/null) || true` — any non-zero exit (including an uncaught `YAMLException` from downstream) silently emptied `COMPLIANCE_RESULT` and let the stop hook pass. Removed the `|| true` mask so non-zero exit propagates and the hook blocks with a clear "compliance-check failed to run" message.
  - **Duplicate YAML mapping keys silently accepted across all read sites.** js-yaml throws `YAMLException: duplicated mapping key`, but every portal-adjacent read site swallowed the throw with `try { yaml.load(...) } catch { return null }`. With `loadPortalConfig` returning `null` on failure, the compliance check treated the file as "no portal declared" and flagged every gate reference as undeclared, training developers to delete gate references rather than fix duplicates. Real-world impact: a project's second `GET /api/admin` entry with looser gates would silently override the stricter earlier declaration.
  - **`loadPortalConfig` now returns a discriminated union** — `{ status: 'missing' } | { status: 'unparseable', errorClass, detail } | { status: 'ok', data }`. The `unparseable` state produces a **violations** result (not "compliant"), so any parse error fail-closes. A one-minor deprecation shim `loadPortalConfigLegacy` preserves the old `null`-on-failure signature for downstream consumers.
  - **`Object.keys(Gate[])` silently produced numeric-index gate names.** `compliance-checker.ts` and `pm.ts` called `Object.keys()` on `ctx.gateConfig.gates`, which is a `Gate[]` Array (not a Record) per `portal/core/src/types.ts`. `Object.keys` on Arrays returns `['0', '1', '2']` — none of which match live gate identifiers, so compliance flagged every gate as undeclared. New `extractDeclaredGateNames` helper handles both `Gate[]` and raw-Record shapes, and **throws loudly** on unrecognized shapes rather than silently degrading. Type annotation at `compliance-checker.ts:52` updated to match runtime shape so TypeScript catches future regressions.
  - **Error-message redaction.** Every user-visible surface that now reports unparseable-portal errors (stop hook, `paradigm portal check`, structured violations, MCP error envelopes) emits only a short classifier (`"duplicate mapping key"`, `"YAML syntax error"`) — never raw file contents, line excerpts, gate names, or route paths. Gate names could previously reach telemetry and LLM context via `YAMLException.toString()` / `mark.buffer`. The `yaml-validator.ts` test suite includes an explicit security assertion that feeds a portal containing a sentinel gate name and asserts the error `detail` does not contain that string.

### Added

- **`safeLoad<T>()`** — `packages/paradigm-mcp/src/utils/yaml-validator.ts`. Discriminated-union YAML loader (`ok` | `missing` | `unparseable` with `errorClass: 'duplicate-key' | 'syntax' | 'other'`). Applied to portal-adjacent read sites: `portal-writer.ts` (read leg), `index-loader.ts`, and via a duplicated classifier in `portal-compliance.ts` (CLI-side, kept self-contained to avoid cross-package build deps — extraction to `portal-core` deferred to v5.38.0). Broader migration of the ~250 `yaml.load` call sites across 101 files is explicitly deferred; this release covers the security-critical portal paths.
- **Two new regression suites.**
  - `packages/paradigm-mcp/tests/yaml-validator.test.ts` — 11 tests covering each `LoadResult` variant, each `errorClass` branch, and the **security assertion** that `detail` strings never contain file contents.
  - `packages/paradigm/tests/portal-compliance.test.ts` — first test file in the `paradigm` CLI package; 14 tests covering scenarios A–E from the security audit, including a bash-level regression that reads `paradigm-common.sh` and greps for `|| true` near the compliance-check invocation so future edits re-introducing the mask fail CI.

### Changed

- **`paradigm portal check` output now splits "Portal Unparseable" from "Undeclared Gates".** The internal `__portal_unparseable__` sentinel used by the stop hook is filtered from both formatted and JSON output so consumers never see it as a gate name; when present, the JSON output surfaces a `portalError` field instead.

### Notes

- **Scope deliberately narrow per security's bundle order.** Shipping the lenient `^`-prefix parser fix (Bug 1 from the triage doc) before the fail-closed contract would leave fail-open paths live in the wild. Bug 1, the `writeAndConfirm` wrapper, round-trip consistency manifest, `PARADIGM_STRICT` flag, site-doc fixes, and near-match suggestion engine all ship in v5.38.0.
- `loadPortalConfigLegacy` is deprecated; removal in v5.39.0 or v6.0.
- Duplicated `classifyYamlError` across paradigm-mcp and paradigm CLI is intentional for this release (avoids a new build dep direction from CLI → MCP) — extraction to `portal-core` tracked for v5.38.0.

Symbols: #portal-compliance, #yaml-validator, #compliance-checker, ^*, #hooks

## [5.37.11] — 2026-04-20

### Fixed

- **`paradigm_portal_add_gate` + sibling mutation tools silently no-op'd on v2 scaffold** — Root cause in `packages/paradigm-mcp/src/utils/portal-writer.ts`: the guard `if (!data.gates) data.gates = {}` failed when `gates` parsed as `[]` (truthy Array). Subsequent `data.gates[id] = gate` set a named property on the Array, which `js-yaml.dump` silently dropped — rewriting the file byte-for-byte identical. The handler then built its success response from the input `id` without reading back, returning perfect-looking fake success. Compounded by `packages/paradigm/src/commands/shift-files.ts` emitting `gates: []` / `routes: []` as the v2 init scaffold, so every newly-shifted project was in the vulnerable state by default. Field-reported by an agent running 11 `portal_add_gate` calls that all returned success while `gates: []` stayed empty.
- **Fix applied (three parts):**
  - `portal-writer.ts` — `addGateToPortal` and `addRouteToPortal` now normalize Array-shaped `gates`/`routes` to `{}` before mutation, and read back the file after write to assert the mutation landed (throws descriptive error on silent no-op).
  - `purpose-portal.ts` — same Array→{} normalization + post-write read-back added defensively to `handleAddGate`, `handleAddSignal`, `handleAddState`, `handleAddAspect`, `handleAddFlow`. Returns `err()` envelope on verification failure instead of fake success.
  - `shift-files.ts` — v2 scaffold now emits `gates: {}` / `routes: {}` so newly-shifted projects never enter the vulnerable state. Existing projects self-heal on first mutation because the writer normalizes on read.
- **First `tests/` directory in `paradigm-mcp`** — `packages/paradigm-mcp/tests/portal-writer.test.ts` with 8 regression tests covering Array scaffold, Object scaffold, preservation of existing gates, symbol-prefix stripping, route variants, and verification failure (via `/dev/null` symlink on POSIX). `vitest.config.ts` include glob updated to cover `tests/**/*.test.ts`.

### Notes

- Scope deliberately narrow — this is a hotfix. The `writeAndConfirm` wrapper, response envelope extensions (`content_hash`, `bytes_written`), and broader test suite are tracked as follow-up work in `docs/private/plans/silent-no-op-prevention.md`.
- Residual silent-no-op risk in `handleAddComponent` / `handleLink` / `handleRemove` / `handleRename` tracked as follow-up — not in the blast radius of this specific bug but share the family pattern.

Symbols: #portal-writer, #purpose-portal, #shift-files, ^authenticated

## [5.37.10] — 2026-04-18

### Changed

- **README rewrite — `paradigm shift` as the single entry point** — Team audit (Nora FTUX + architect + reviewer) found the previous README buried `paradigm shift` at line 218, pushed a 6-command Quick Start chain, dead-ended readers at an undefined `.purpose` step, and threw ~20+ undefined jargon terms (`beacon`, `constellation`, `symbol graph`, `auth topology`, etc.) before the first runnable command. New structure: hero → npm install → `paradigm shift` (with realistic CLI output snippet) → what you just got (`.purpose` and `portal.yaml` skeletons) → why this works (efficiency study) → Concepts (symbols, hooks, agent team, below the fold) → Integrations → Ecosystem → commands reference. All 8 `shift` flag overloads in a single table. `.purpose` skeleton and filled example now appear in-line. Re-audit by Nora: all 4 critical original findings fixed, verdict "ship-it" after 3 copy polishes.

Symbols: #readme, #paradigm-shift

## [5.37.9] — 2026-04-18

### Fixed

- **`paradigm-navigate-remind.sh` execute bit — actually committed this time** — v5.37.8 claimed to fix the missing execute bit but only touched CHANGELOG and version strings; the file's mode in the git tree remained `100644`, so the plugin cache installed via Claude Code still produced `Permission denied` when the PreToolUse hook fired. Applied `git update-index --chmod=+x` so the executable bit is recorded in the tree itself. Verified via `git ls-files --stage` before commit.

Symbols: #hooks, #navigate

## [5.37.8] — 2026-04-10

### Fixed

- **`paradigm-navigate-remind.sh` missing execute bit** — Script was created in v5.37.7 without `chmod +x`, causing `Permission denied` when Claude Code tried to run it as a hook. Set execute bit on the source file in `plugins/paradigm/scripts/`.

Symbols: #hooks, #navigate

## [5.37.7] — 2026-04-09

### Added

- **PreToolUse navigation-remind hook** — New `paradigm-navigate-remind.sh` hook fires once per session before `Glob`/`Grep` tool calls. Reads scan-index stats and emits an advisory message: "Context available — use `paradigm_navigate` before searching." Non-blocking (exit 0). Fires only once per session via `.paradigm/.nav-reminded` marker. Writes `.paradigm/.nav-called` sentinel in `paradigm_navigate` so the hook stays silent after navigation is used. Installed by `paradigm hooks install --claude-code`; also included in the Claude Code plugin (`hooks.json`).
- **`init-report.md` first-run artifact** — `paradigm init` now writes `.paradigm/init-report.md` after completing. The report summarises what was created (files, MCP tools available, next steps, maintenance contract). Provides an immediately shareable, human-readable artifact from the first run instead of just YAML.
- **`inferred: true` on auto-suggested aspects** — `paradigm_aspect_suggest_scan` response now includes `inferred: true` on every suggestion entry. `paradigm_aspect_graph` BFS traversal edges now include `origin` and `inferred: boolean` fields. Agents and developers can now distinguish auto-inferred relationships from explicitly authored ones.

### Changed

- **Stop hooks surface troubleshooting doc** — `claude-code-stop.sh` and `cursor-stop.sh` now append `Help: See .paradigm/docs/troubleshooting.md | paradigm doctor` when blocking. Reduces first-run abandonment.
- **`paradigm init` terminal output includes maintenance contract** — `displaySummary()` appends a three-line maintenance contract note.
- **Quick-start guide adds Maintenance Cost section** — `docs/guides/quick-start.md` gains a `## Maintenance Cost` section with honest cost/benefit framing.

Symbols: #paradigm-mcp, #hooks, #init, #aspect-graph, #navigate

## [5.37.6] — 2026-04-06

### Added

- **`scope` + `publishable` on `NotebookEntry`** — New fields required by the nevr.land notebook publishing pipeline. `scope: 'generalizable' | 'project-specific' | 'platform-specific'` (default: `generalizable`) controls which audiences receive the entry when the agent is published. `publishable: boolean` (default: `true`) is the owner's binary kill switch. Both fields are optional with defaults — existing YAML files load without changes.
- **`NotebookScope` exported type** — Matches `@a-company/agent-format`; Paradigm is the local source until full cross-package import is wired.
- **`classifyNotebookScope()` auto-classifier** — Detects platform-specific (Paradigm/nevr.land internals: MCP tool names, `.paradigm/` paths, lore/aspect/gate terminology) and project-specific (absolute paths, Paradigm symbol IDs like `#x-y`) signals. Defaults to `generalizable`. Applied at `addNotebookEntry` time. Owner confirms/overrides via `nevr notebook audit`.
- **`paradigm_notebook_promote` shows auto-classified scope** — Output includes `publishScope`, `publishable`, and a note when scope is non-generalizable prompting `nevr notebook audit` review.
- **`paradigm_notebook_add` accepts `scope` + `publishable` args** — Explicit override of auto-classification.

### Fixed

- **`autoPromoteJournalEntries` provenance schema** — Was writing `source: 'journal-auto-promote'` with a non-existent `sourceId` field. Changed to `source: 'lore'` + `loreEntryId` per the `NotebookProvenance` type.
- **`prepareForPublish` updated** — Now uses `scope` + `publishable` instead of old `shareability` logic. `project-specific` entries never publish; `publishable: false` is an absolute kill switch; everything else passes through.

Symbols: #paradigm-mcp, #notebook-entry, $notebook-publish-flow

## [5.37.5] — 2026-04-06

### Fixed

- **Null crash in `paradigm_ambient_nominations`** — `scoreEventForAgent` in `event-stream.ts` crashed with `Cannot read properties of null (reading 'toLowerCase')` when an agent's `attention.concepts` array contained a null entry. Added null guard: `if (concept && ...)`. Also guarded `event.type` to avoid the string `"null"` appearing in keyword matching.
- **Ambient learning loop never closing** — Verdicts recorded via `paradigm_ambient_engage` were written only to `session-log.jsonl`, which is cleared at every session start. If postflight didn't run in the same session as the engagement, verdicts were silently lost and `runPostflightLearning` returned `journalsWritten: 0` every time. Fixed by introducing a durable `.paradigm/events/verdicts.jsonl` that is NOT cleared on session start. `paradigm_ambient_engage` now writes to both files. Postflight reads from the durable file and marks entries consumed after processing. The cold-start path can now close across multiple sessions.
- **Deterministic notebook IDs** — `addNotebookEntry` was generating IDs as `nb-{concept}-{randomTimestamp}`, making them non-stable across republishes. Changed to `nb-{agentId}-{conceptSlug}` — deterministic, human-readable, required for the nevr.land merge-by-id algorithm.

### Added

- **`paradigm ambient postflight` CLI command** — Thin wrapper around `runPostflightLearning`. Reports pending verdict count, journals written, and entries promoted to notebooks. Accepts `--dry-run` and `--project`.
- **Stop hook auto-runs postflight** — `paradigm-stop.sh` now fires `paradigm ambient postflight` in the background (non-blocking) when `.paradigm/events/verdicts.jsonl` exists. The learning loop now closes automatically at session end without manual intervention.

Symbols: #paradigm-mcp, #orchestration

## [5.37.4] — 2026-04-05

### Added

- **Nora (ftux) — First-Time User Experience agent** — New core tier-1 agent that simulates a first-time user actively trying to use any feature or documentation surface. Nora reads only user-facing content (README, --help, docs, changelogs, error strings) — never source code or internal specs; her confusion is the data. She walks step-by-step through tasks, classifies every friction point by type (`missing_coverage`, `assumed_context`, `undefined_term`, `broken_flow`, `buried_info`, `contradictory`) and severity (critical / high / medium / low), and stores structured reports at `.paradigm/ftux/reports/YYYY-MM-DD.md`. Position in orchestration: after Builder (when task touches user-visible surface), before Documentor. Registered in `AGENT_TIERS` as tier-1 (opus), added to `ROLE_PROMPTS` with full simulation integrity rules, added to `paradigm_agent_prompt` enum, `.paradigm/roster.yaml`, `.paradigm/agents.yaml`, `.paradigm/adoptions.yaml`. Reports directory bootstrapped at `.paradigm/ftux/`.

Symbols: #paradigm-mcp, #orchestration

## [5.37.3] — 2026-04-05

### Fixed

- **Conductor "Show Container" not working** — `switchToContainer()` never called `NSApp.setActivationPolicy(.regular)`, which only ran at launch. Container window was opening while the app remained in `.accessory` mode, so macOS treated it as a background app and wouldn't bring the window forward. Fixed by calling `setActivationPolicy(.regular)` + `NSApp.activate()` in `switchToContainer()`, and `setActivationPolicy(.accessory)` in `switchToSidebar()` for symmetry.
- **Conductor crash on "Show Sidebar"** — `ContainerView.onAppear` registered an `NSEvent.addLocalMonitorForEvents` monitor but never stored the token or removed it. When the container window closed, the monitor remained live and fired into the torn-down view, causing a crash. Fixed by storing the monitor token in `@State var keyEventMonitor` and removing it in `.onDisappear`.
- Conductor VERSION bumped to 0.5.1.

Symbols: #conductor-app, #container-view

## [5.37.2] — 2026-04-05

### Changed

- **`paradigm conductor` — smart auto-install flow** — Command now detects OS (macOS-only, exits clearly on Linux/Windows), checks if the binary is already installed, and auto-installs on first run without requiring an explicit `--install` flag. Install priority: (1) build from monorepo source if the a-paradigm repo is found anywhere up the directory tree, (2) download pre-compiled binary from GitHub releases for the detected arch (arm64 / x86_64). After install, launches automatically. Future calls detect the installed binary and launch instantly. `--install` now forces a reinstall. `--build` forces a source rebuild (requires monorepo + Swift toolchain, now with a clear Xcode install prompt on failure). Removed the cryptic "Cannot install — not in the Paradigm monorepo" dead-end; replaced with clear clone instructions and a releases link.

Symbols: #conductor-app, #paradigm-cli

## [5.37.1] — 2026-04-05

### Fixed

- **paradigm-mcp crash on startup** — `paradigm-mcp` was crashing with `Error: Dynamic require of "async_hooks" is not supported` on every launch, taking down the entire MCP server. Root cause: `@a-company/paradigm-logger` lacked an `exports` field in its `package.json`, so tsup (via esbuild) resolved the CJS build (`dist/index.js`) when bundling inline into the ESM output. The CJS build uses `require("async_hooks")` which hits esbuild's dynamic-require shim and crashes in ESM context. Added `exports` + `module` fields to `packages/logger/package.json` so esbuild now correctly picks `dist/index.mjs` (ESM) when bundling, which uses proper `import` statements.

Symbols: #paradigm-mcp, #paradigm-logger

## [5.37.0] — 2026-04-03

### Fixed

- **B2 — Drift thresholds now read from config** — `paradigm_aspect_drift` was using hardcoded `0.7` (suggest) and `0.85` (auto-heal) thresholds even though `.paradigm/config.yaml` supports `drift.suggest-threshold` and `drift.auto-heal-threshold`. `checkDrift` now accepts threshold parameters with those defaults; `handleAspectDrift` reads config.yaml and passes the configured values through. Configuring `drift` in config.yaml now actually takes effect.
- **B4 — Notebook appliedCount incremented on inject** — When orchestration execute mode injects notebook entries into agent prompts, `incrementApplied` was never called. Entries were injected but their `appliedCount` stayed at 0 permanently, breaking popularity-based sorting. Added `incrementApplied` call for each injected entry after `recordNotebookReference`.

### Not reproduced

- **B3 — purpose-tracker.ts v1 symbols** — No `purpose-tracker.ts` exists. `captain.ts` `buildPurposeStub` already uses v2 format (`components:` with `tags:`). No v1 symbol generation (`@feature`, `&integration`) found in any stub-generating code path. Bug does not exist in current codebase.
- **B5 — team/orchestrate.ts cross-package import** — `packages/paradigm/src/commands/team/orchestrate.ts` imports only from `../../core/` (within package). No `paradigm-mcp/src` imports present. Other files (`commands/symphony/`, `platform-server/`) do import from paradigm-mcp/src but are intentional monorepo patterns with documented rationale.

Symbols: #aspect-fingerprint, #orchestration, #notebook-loader

## [5.36.9] — 2026-04-03

### Changed

- **U2 — Conductor section reorder** — Main overlay sections now ordered by usage priority: Input & Buffer → Team → Sessions & Workspace → Monitoring. Team (agents, tasks, approvals, Symphony threads) was previously buried behind Sessions. Sessions & Workspace now collapses by default (`showSessions = false`).
- **U4 — Approval flow: Approve with notes** — Added `.approvedWithNotes` to `ApprovalDecision` enum. Approval UI gains an "Approve with notes" checkbox toggle; when checked, button label updates and feedback is attached to the approval response with distinct decision semantics. Plain Approve still sends no feedback. Redirect + Feedback behavior unchanged.

Symbols: #conductor-app, #approval-view

## [5.36.8] — 2026-04-03

### Changed

- **E3 — Gate enforcement framing** — `paradigm_portal_add_gate` input field `location` description updated from "Where the gate is enforced" to "Where the gate is checked in your code". Portal guidance resource (`paradigm://guidance/portal`) now explicitly states that portal.yaml is a documentation contract, not a runtime enforcement layer — the compliance checker validates declarations, not code execution.
- **A1 — Orchestration mode clarity** — `paradigm_orchestrate_inline` tool description now documents both execution models: faceted (default, Claude Code Task tool, true multi-agent with isolated context windows per agent) vs. sequential/solo (same session context, works in Cursor and IDEs without Task tool support). CLAUDE.md updated with a one-paragraph explanation.
- **A3 — Adoption contracts framing** — CLAUDE.md and `docs/specs/agent-adoption.md` now state that scoped permissions in `.agent` files are advisory text instructions injected into agent prompts, not wired to Claude Code's tool permission system. A "denied" scope is a recommendation, not a hard block.
- **U1 — Eyebrow detection marked experimental** — `EyebrowCalibrationView`, `EyebrowCalibrationWindowController`, and `EyebrowDetector` header comments updated with `[EXPERIMENTAL]`. Calibration UI title updated to "Eyebrow Calibration (Experimental)". Conductor help screen expanded to explicitly name eyebrow detection in the experimental notice. Feature is maintained at fixes-only priority; use voice + hotkeys for reliable input.

Symbols: #portal-gate, #orchestration, #agent-adoption, #eyebrow-calibration

## [5.36.7] — 2026-04-03

### Removed

- **Heatmap system** (`paradigm_heatmap_record`, `paradigm_heatmap_query`, `paradigm_heatmap_stats`) — required AI to manually record keyword→symbol associations into a data store that was never populated. `paradigm_navigate` and `paradigm_search` cover the use case without the overhead. ~3 tools, ~350 lines removed from schema.
- **Assessment deprecated tools** (`paradigm_assessment_record`, `paradigm_assessment_list`, `paradigm_assessment_get`, `paradigm_assessment_search`, `paradigm_assessment_arc_create`, `paradigm_assessment_arc_close`) — source file opened with `[DEPRECATED]` and all 6 were thin wrappers forwarding to lore tools. Removed from active MCP schema. `assessment.ts` and `assessment-loader.ts` retained as dead files pending migration audit. Use `paradigm_lore_record`, `paradigm_lore_search`, `paradigm_lore_get` directly. Docs updated.
- **University quiz/diploma MCP tools** (`paradigm_university_quiz`, `paradigm_university_submit`, `paradigm_university_diplomas`) — diplomas were YAML files consulted by nothing; quizzes had no behavioral consequence for agents. The quiz/diploma experience continues in the standalone university UI and platform server API. MCP layer kept to: `search`, `get`, `create`, `update`, `validate`, `onboard`.

### Changed

- **`paradigm_flow_validate` renamed to `paradigm_flow_check`** — the old name implied code-level execution path tracing. The tool only checks that gates referenced in `flows.yaml` exist in `portal.yaml` and required fields are present. Updated description is honest about scope. Backward-compat alias retained.
- **`paradigm_ambient_neverland` renamed to `paradigm_ambient_health`** — "Neverland" is the nevr.land product codename; using it for a local learning health check conflated two distinct things. New name matches what the tool returns: agent learning health metrics (cold-start → accumulating → calibrating → mature). Backward-compat alias retained. 3 skill files, guidance resource, and university course para-601 updated.
- **Canvas and University checklist entries corrected** — both `docs/polish-checklist.md` entries were stale. Canvas: base Craft.js editor is wired, Paradigm symbol integration (symbol cards, `.canvas` files, MCP tools) is not built — corrected to `[~]`. University Platform UI: component, store, and server routes are all complete — corrected to `[x]`.

Symbols: #heatmap, #assessment, #university, #flow-loader, #ambient-learning, #context-tools

## [5.36.6] — 2026-04-03

### Added

- **`paradigm docs scaffold`** — new command that generates `.index.yaml` stubs for docs-class `.paradigm/` subdirectories (`specs/`, `implementation-guides/`, `prompts/`, `decisions/`). Supports `--dry-run` and `--quiet`. Only writes to directories that exist and are missing an index; silently skips system-written runtime dirs (`events/`, `agent-state/`, `tasks/`, etc.).
- **Doctor check: docs-class indexes** — `paradigm doctor` now warns when any of the four docs-class directories exists but is missing `.index.yaml`. Status: `warn` (not error). Fix suggestion: `paradigm docs scaffold`.

### Changed

- **`paradigm docs` subcommand group** — `scaffold` joins the existing `serve` and `build` subcommands under `paradigm docs`.

Symbols: #doctor, #docs-scaffold

## [5.36.5] — 2026-04-03

### Changed

- **`paradigm_context_check` renamed to `paradigm_session_health`** — All four session continuity tools now share the `paradigm_session_*` prefix: `session_health`, `session_checkpoint`, `session_recover`, `handoff_prepare`. The old name is preserved as a deprecated alias (routes to the same handler) and will be removed in a future version.
- **`handoff_prepare` silent data loss fixed** — `persisted: true` was hardcoded regardless of whether the disk write succeeded. Now accurately reflects actual write result.
- **Duplicate `session_checkpoint` registration removed** — Tool was registered twice in `getContextToolsList()`, with the second incomplete entry (missing `annotations`) silently overwriting the first. Second registration removed.
- **`loadRecoveryData` extracted** — `buildRecoveryPreamble` (auto-fires on first tool call) and the `session_recover` handler shared near-identical checkpoint/handoff loading logic in two separate copies. Consolidated into one private function to eliminate drift risk.
- **`session_recover` description updated** — Now documents that auto-recovery fires on the first tool call of every session, making explicit calls redundant in most cases (retained for direct inspection or forcing a second recovery pass).

Symbols: #context-tools, #session-tracker, #habits-loader, #ide-adapters, #university

## [5.36.4] — 2026-04-03

### Changed

- **`console.*` eliminated from `packages/paradigm-mcp/`** — Library code must never use `console.*` (stdout = JSON-RPC wire in stdio MCP servers). All 51 violations replaced with Paradigm logger calls across 12 files.
- **`mcp-logger.ts` singleton** — New module at `packages/paradigm-mcp/src/utils/mcp-logger.ts`. Pre-configured `ParadigmLogger` that writes to stderr (not stdout), safe for stdio MCP context. All files in `paradigm-mcp` import from this singleton rather than `@a-company/paradigm-logger` directly.
- **`symphony-loader.ts` migrated** — Was importing `log` directly from `@a-company/paradigm-logger` (bypassing the stderr override). Now uses `mcp-logger.ts`.
- **ESLint config added to paradigm CLI** — `packages/paradigm/eslint.config.js` with `no-console: warn` scoped to `src/commands/**`. Flags future violations in CLI command files without breaking CI. `paradigm lint` script added.
- **Commands refactor queued** — The 2,676 `console.*` violations in `packages/paradigm/src/commands/` are logged as a separate team task. Convention enforcement is now: ESLint warns on new violations; existing ones addressed in waves.

Symbols: #paradigm-mcp, #mcp-logger, #symphony-loader, #cli-surface

## [5.36.3] — 2026-04-03

### Changed

- **`paradigm util` namespace** — Six standalone CLI commands (`beacon`, `constellation`, `echo`, `sync-llms`, `thread`, `probe`) are now grouped under `paradigm util <subcommand>`. The top-level aliases are preserved as deprecated shims that print a migration notice to stderr on use (not on `--help`). Reduces default help surface from ~70+ commands; the util group is a single entry.
- **`#util-namespace` component** — New component registered at `packages/paradigm/src/commands/util/`. Uses Paradigm logger for activity tracking. All 6 subcommands use dynamic imports to avoid startup cost for non-invoked commands.

Symbols: #util-namespace, #cli-surface

## [5.36.2] — 2026-04-03

### Changed

- **Ring 1 content filtering moved to the loader layer** — `RING1_CONTENT_CATEGORIES` filtering is no longer embedded in the Symphony relay transport. The relay is now a pure forwarder with no content policy knowledge. Two unsafe `as unknown as Record` casts eliminated.
- **`isRing1Content(message)`** — new exported predicate in `symphony-loader.ts`. Authoritative Ring 1 classifier, operates on properly-typed `SymphonyMessage.contentType?: ContentCategory`. Single source of truth for all filtering decisions.
- **`recordRing1Interception(agentId, message, boundary)`** — new exported function. Writes a structured `AuditEntry` to `~/.paradigm/events/audit-ring1.jsonl` on every Ring 1 interception at the relay boundary. Previously silent drops now produce an auditable record. Uses Paradigm logger for write failures; non-fatal.
- **`readOutbox` is now filtered by default** — returns only non-Ring-1 messages. Raw access available via `readOutboxRaw` (exported, `@internal`, used by relay for accurate position tracking).
- **`getThreadMessages` filtered** — `paradigm_symphony_thread` MCP tool and Platform UI thread view no longer return Ring 1 content.
- **Outbox watcher position tracking fixed** — `startOutboxWatcher` now tracks raw JSONL line count (not filtered array length) to prevent cursor drift when Ring 1 messages exist at arbitrary positions in the outbox file.
- **`SymphonyMessage` interface** — added `contentType?: ContentCategory` field, typed against the `ContentCategory` union rather than `string`.
- **Audit entries use `destination_ring: 'network-public'`** — relay peers are arbitrary network machines; `'user-scoped'` (Ring 2) was incorrect for a cross-machine relay boundary.

Symbols: #symphony-loader, #symphony-relay, ~ring1-filtering

## [5.36.1] — 2026-04-02

### Changed

- **Loid (Forge) consolidated as Agent Intelligence Officer** — Loid now owns the full agent lifecycle: strategic (designs agents, roster analysis, team composition) AND reactive (session learning after every orchestrated session). She is no longer a meta-agent who only activates on demand — she is Cid's partner in closing every session with learning, not just navigation.
- **Loid's `session-learning` behavior** — After Cid's debrief, Loid receives `sessionInsights` and processes per-agent: what was accomplished, what patterns are notebook-worthy, what nominations are targeted enough to be actionable. Journal entry quality standard enforced: no file-path templates, only grounded insights that a future agent would actually use.
- **Cid debrief produces `sessionInsights`** — `paradigm_captain_debrief` now parses `.paradigm/events/session-log.jsonl` to build per-agent contribution data, emits a `learningHandoff` block in its output, and passes `sessionInsights` to Loid's learning pass.
- **Orchestration final step is now a three-step sequence** — (1) `paradigm_captain_debrief`, (2) `paradigm_ambient_learn_postflight` with `sessionInsights` (Loid's learning pass), (3) session complete. The session is not done until both Cid and Loid have run.
- **Cid and Loid cross-reference each other** — Both agent files updated with explicit `pairs_well_with` entries describing the handoff: Cid closes navigation, Loid closes learning.

Symbols: #cid, #forge, #orchestration, #session-learning, #ambient-learning

## [5.36.0] — 2026-04-02

### Added

- **Cid — The Captain Agent** — New protected core agent who runs as the mandatory first and last stage of every orchestration. Named after Final Fantasy's recurring engineer-captain archetype. Cid cannot be benched via normal roster operations — requires `PARADIGM_SKIP_CAPTAIN=1` to disable.
- **`paradigm_captain_brief`** — Pre-task context discovery tool. Takes the task description, extracts keyword clusters, runs symbol search + navigate + ripple on top symbols, checks gates for any route patterns, surfaces wisdom antipatterns, finds matching protocols, queries recent lore, computes a coverage confidence score, and returns a structured Context Brief. The brief is injected into every agent's prompt in the orchestration chain.
- **`paradigm_captain_debrief`** — Post-task maintenance tool. Audits `.purpose` coverage for every touched directory, creates stubs for uncovered areas, queues rich-doc gaps to `.pending-review` for Documentor, records the session to lore, updates coverage scores, and writes the `.cid-briefed` marker that signals the stop hook to run a lightweight check instead of the full suite.
- **Context Brief injection** — Every agent in execute mode now receives Cid's Context Brief in their prompt: territory, symbols, blast radius, gates, matched protocol, warnings, and coverage confidence. Agents start from a map, not from scratch.
- **Coverage confidence score** — Cid computes a `0.0–1.0` coverage score for the affected area on every brief (`sparse → partial → reliable → comprehensive`). Makes the value of `.purpose` investment legible in real time.
- **Stop hook integration** — If `.cid-briefed` marker exists, the stop hook runs only the route-without-portal check and exits. Full 13-check compliance suite runs only when Cid was not invoked. Enforcement is cooperative rather than adversarial.
- **ADR-CID-001** — Architecture decision recorded at `.paradigm/decisions/ADR-CID-001.yaml`.
- **Cid added to project roster** — `cid` is now the first agent in `.paradigm/roster.yaml`.

### Changed

- **Orchestration quick mode** — Cid brief (quick depth) now runs before the Advocate stress-test, giving Jinx a map to challenge rather than working blind.
- **Orchestration execute mode** — Final step instructs the orchestrating session to call `paradigm_captain_debrief` after all agents complete.

Symbols: #cid, #orchestration, #paradigm-mcp, #purpose-files, #stop-hook

## [5.35.1] — 2026-04-01

### Fixed

- **Agent benching is now per-project, not global** — Previously `paradigm_agent_bench` set `benched: true` on the global `~/.paradigm/agents/*.agent` file, disabling the agent across ALL projects. Now bench/activate modify the project's `.paradigm/roster.yaml` instead. Agents not on the roster are skipped by orchestration and nomination for that project only. Other projects are unaffected.
- **Orchestration uses roster for agent filtering** — `orchestration.ts` no longer checks `profile.benched`. Uses `loadProjectRoster()` to determine which agents are active per project. If no roster exists, all agents are available (backward compatible).
- **Nomination engine uses roster for agent filtering** — `nomination-engine.ts` now calls `isAgentActive(id, rootDir)` instead of checking `profile.benched`.
- **`paradigm_agent_activate` uses roster** — Previously wrote `benched: false` to the global `.agent` file. Now adds the agent to the project roster.
- **Stripped `benched: true` from all global .agent files** — The `benched` field on global profiles is now deprecated. Activation is controlled entirely by per-project rosters.

Symbols: #agent-roster, #orchestration, #nomination-engine, #agent-loader

## [5.35.0] — 2026-04-01

### Changed

- **Analyst agent (Sage) reworked to general-purpose data savant** — Broadened from product-metrics specialist to a number-crunching generalist that handles any dataset: financial, operational, market, product, and client reporting. New behaviors: `financial-analysis` (P&L, unit economics, cash flow, forecasting), `operational-reporting` (throughput, SLA, bottleneck identification, capacity planning), `report-generation` (structured reports adapted to audience depth), `anomaly-detection` (statistical outliers, trend breaks, correlation shifts). All existing depth retained (SQL, A/B testing, dashboards, cohorts, tracking plans). Unbenched.
- **Analyst added to roster suggestions** — Now auto-rostered for `saas-web-app`, `backend-api`, and `python-project` project types.

Symbols: #analyst, #agent-roster

## [5.34.0] — 2026-03-31

### Added

- **Agent Adoption Contracts** — New `.paradigm/adoptions.yaml` as single source of truth for adopted agents. Records adoption date, source (core/ecosystem/marketplace), defaults accepted, user overrides, and scope approval status. Unified model for core roster agents and future Neverland marketplace agents.
- **Scoped Permissions (PAN-2)** — Agents declare capabilities as typed scopes (`read:`, `write:`, `tool:`, `net:`, `exec:`) in `.agent` profiles. 5 coarse categories with human-readable descriptions. `dangerous` scopes list for runtime confirmation. All 55 agent profiles updated with role-appropriate scopes.
- **Agent Configurable Behaviors (PAN-1)** — `configurable` section in `.agent` profiles declares per-agent behavioral options with types, defaults, and descriptions. Users override via adoption records. All 55 agent profiles updated with 1-3 configurable options each (e.g., builder: `run-tests-before-handoff`, documentor: `write-university-notes`, security: `vulnerability-threshold`).
- **Shift Guaranteed Files** — `paradigm shift` now ensures 36 core files/directories exist after completion. Skeletal YAML and empty JSONL files created idempotently via `GUARANTEED_FILES` manifest. Includes event streams, history, lore, wisdom, notebooks, university, and protocol indexes.
- **Post-Shift Recommendations** — Replaces hardcoded "Next steps" with a conditional recommendation engine. 9 checks against actual project state (empty .purpose, missing sub-purposes, empty portal, pending scope reviews, etc.). Max 4 action items + informational items. Each with copy-paste command.
- **Scope Approval Flow** — `paradigm agent review [id]`, `paradigm agent approve <id>`, `paradigm agent deny <id>`, `paradigm agent scopes <id>` CLI commands. Diff-style scope display showing `[new]`, `[kept]`, `[removed]`, `[expanded]`. Auto-approve when scope IDs unchanged. Non-interactive fallback writes to `.pending-scope-reviews`.
- **Adoption Ceremony in Shift** — `paradigm shift` now includes an adoption step after roster setup. Migrates existing rosters to adoption records. Shows batch summary of core + detected ecosystem agents. Auto-accepts defaults in non-interactive mode.
- **`scopes` and `configurable` on AgentProfile** — MCP `AgentProfile` type extended with optional `scopes` (permissions array + dangerous list) and `configurable` (typed option declarations) fields.
- **Agent Adoption Spec** — Full specification at `docs/specs/agent-adoption.md` covering scoped permissions, adoption ceremony UX, PAN v1.0 standard (7 requirements), shift guarantees, and post-shift recommendations.

Symbols: #agent-adoption, #agent-scopes, #shift, #shift-recommendations, $agent-adoption-flow, $agent-update-flow, #agent-identity

## [5.33.0] — 2026-03-30

### Added

- **Outcome Reference Tracking (P4)** — Records which notebook entries are loaded into agent prompts during orchestration. `NotebookReferenceEntry` type in session work log, `recordNotebookReference()` function called at both orchestration prompt-building sites. Pure data collection — no scoring (per team verdict: Goodhart's Law concern, collect data first). Count surfaced in `paradigm_status`.
- **Change-Based Health (P5)** — Tracks stop hook violation frequency over time via `compliance-history.jsonl`. `getComplianceTrend()` computes `improving | stable | degrading` from split-window violation rate comparison. `getHealthDot()` maps trend to `green | yellow | orange | red` for Conductor. Stop hook now writes compliance snapshots (non-fatal).
- **Tool Aliases (P6)** — `aliases` field on `ToolDefinition` for better LLM tool matching. 10 tools aliased: search, status, ripple, navigate, orchestrate, lore_search, aspect_check, gates_for_route, session_recover, reindex. Simple string arrays — NOT semantic embeddings (per team verdict: domain vocabulary blindness).

### Fixed

- **Health dot `rootDir` passthrough** — `getHealthDot()` in `paradigm_status` now receives `ctx.rootDir` so it can read actual violation history. Previously always resolved `green` for stable trends.

Symbols: #outcome-reference-tracking, #compliance-health, #tool-aliases, #session-work-log, #orchestration, #tool-registry, #enforcement-hooks

## [5.32.0] — 2026-03-30

### Added

- **Gap Narration Engine (P1)** — `gap-narrator.ts` with 13 human-readable narration templates, one per enforcement check type. Each template explains WHY a gap matters and HOW to fix it. Integrated into `paradigm doctor --explain` and postflight reports. NOT in stop hook (per team verdict: stop hook value is terseness).
- **Activity Metrics (P2)** — `SessionActivitySummary` tracking tool call count, response payload size, and session duration per agent. Stored in session work log. No dollar figures, no token counts — proxy metrics only (per team verdict: MCP cannot see token counts, showing costs creates behavioral distortion).
- **Soft Provenance (P3)** — Optional `parentId` and `lineageType` fields on `NotebookEntry` for tracking derivation chains (`fix`, `derive`, `capture`, `promote`). No DAG validation, no migration. `paradigm_notebook_add` accepts both fields.
- **`prepareForPublish()` function** — Strips `parentId` and `lineageType` before external sharing. Only `public` shareability entries can be published; `team` and `private` return null.
- **4 new `ContentCategory` values** — `gap_narrations`, `cost_data`, `health_status`, `execution_metrics` with `RING1_CONTENT_CATEGORIES` constant for project-locked enforcement.
- **`notebook-publish` enforcement boundary** — Deny-by-default boundary for notebook content crossing trust rings. `enforce()` now has explicit handlers for both `notebook-promotion` and `notebook-publish` (previously fell through to allow-by-default).
- **`shareability` field on `NotebookEntry`** — `'public' | 'team' | 'private'` controlling what publish boundaries an entry can cross. Defaults to `'team'`.

### Fixed

- **Symphony relay content filtering** — Ring 1 content categories now blocked on BOTH incoming messages AND outbox watcher (previously only incoming was filtered, outbound could leak project-locked data).
- **`enforce()` allow-by-default for notebook boundaries** — `notebook-promotion` and `notebook-publish` now use deny-by-default with explicit ring checks instead of falling through to `allowed: true`.
- **Incomplete `deny_content` lists** — Added all 4 new content categories to `learning_journal` and `team_decisions` stream deny lists in `DEFAULT_DATA_POLICY`.

Symbols: #gap-narrator, #activity-metrics, #soft-provenance, #data-policy, #symphony, #notebook-loader, #session-work-log, #compliance-checker, #enforcement-hooks

## [5.31.0] — 2026-03-28

### Added

- **PARA 001: Quick Start** — New 3-lesson course (~15 min). Hands-on from minute one: `paradigm shift` setup, meet the agent team, build a feature with orchestration. All HOW-first quizzes.
- **Enforcement Levels lesson (PARA 301)** — Covers minimal/balanced/strict, all 13 checks, per-check overrides, and progression strategy.
- **paradigm shift lesson (PARA 301)** — The 6-step onboarding command: init, migrate, scan, sync IDEs, install hooks, roster + tiers. Flags and when to re-run.
- **Quick-Check lesson (PARA 401)** — Lightweight pre-implementation risk assessment with Jinx + reviewer. GREENLIGHT vs ESCALATE verdicts. When to use quick-check vs full orchestration.
- **Conductor Workspace lesson (PARA 501)** — Visual mission control: workspace tiling, Symphony integration, task protocol (7 intents), agent health dashboard, local-only ML.

### Changed

- **PARA 101 reordered** — "Your First Steps" moved from lesson 8 to lesson 2. Students do before they theorize. Content updated with forward references.
- **PARA 201 Aspect Graph condensed** — 10,688 → 3,376 chars. Now an introduction covering categories, fields, and 7 MCP tools. Points to PARA 501 for SQLite internals, learning loop, and edge origins.
- **PARA 401 Agent Roles rewritten** — Bridges the 5→54 agent disconnect. Three-tier hierarchy (8 core, ~20 specialized, ~26+ ecosystem), all 8 core agents named, Rune compliance coverage, paradigm shift auto-rostering.
- **Quiz upgrades WHAT→HOW** — Converted pure-recall questions to scenario-based in PARA 101 (welcome, five-symbols) and PARA 301 (history-system). All new lessons written HOW-first.
- **University totals** — 7→8 courses, 75→82 lessons, 361 quiz questions across all courses.

Symbols: #university, #enforcement-hooks, #shift-command, #orchestration, #conductor

## [5.30.0] — 2026-03-28

### Added

- **Rune (compliance) — 8th core agent** — Paradigm symbol compliance specialist. Plans symbols before implementation (Symbol Plan), validates coverage after (Compliance Report). Enforces 1:1 component-to-aspect ratio, flow coverage for 3+ component changes, signal registration for events, aspect anchor integrity. Uses only MCP tools. Added to all project type rosters, DEFAULT_MODELS (sonnet), AGENT_TIERS (tier-2), ROLE_PROMPTS, and paradigm_agent_prompt enum.
- **Conductor: drag-and-drop file support** — Drag files from Finder into terminal panes. POSIX single-quote escaping (immune to shell injection). Written via `send(txt:)` — no auto-execute, user confirms. Transparent overlay NSView with `hitTest` returning nil (passes all mouse events through to SwiftTerm).
- **Conductor: Cmd+=/- font sizing** — Window-level `performKeyEquivalent` override intercepts before SwiftTerm. Font size 9-28pt range, applied to all terminal panes.
- **Conductor: application main menu** — View menu (font sizing), Session menu (new/close), App menu (about/quit) with keyboard equivalents.

## [5.29.0] — 2026-03-27

### Added

- **Conductor embedded terminal (Sprint 0)** — SwiftTerm integration proven. Claude Code runs inside Conductor's container grid cells with full Ink TUI rendering (colors, ASCII art, interactive prompt, status bar). SwiftTerm added as Swift package dependency. New files: `TerminalSession`, `TerminalSessionState`, `TerminalViewRepresentable`, `TerminalCellView`. Launch button opens a folder picker to select the project directory.
- **Conductor workspace spec** — Full spec at `docs/specs/conductor-workspace.md` covering 4 sprints: SwiftTerm spike (done), session manager + multi-pane, Symphony auto-link, polish + window management.
- **Conductor Sprint 1: Session Manager + Multi-Pane** — `TerminalSessionManager` with session CRUD, max 8 sessions, active session tracking, cell assignment. `NewSessionSheet` with recent projects + folder picker. Every empty grid cell shows "New Session" button. Multiple Claude Code sessions run side by side with independent project directories. Focus ring updates on click between panes via `@ObservedObject` on the session manager.
- **Conductor Sprint 2: Symphony Auto-Link** — Sessions auto-register with Symphony via `AgentPartManager.registerAgent()` on creation. Thread watcher rescans after registration. Sidebar shows active session project context (name, session count). Symphony link icon on cell toolbar. Session cleanup unregisters from Symphony.
- **Conductor Sprint 3: Keyboard Shortcuts + Workspace Mode** — `Cmd+T` (new session in first empty cell), `Cmd+W` (close active session), `Cmd+\` (toggle sidebar), `Cmd+1-8` (focus cell by number). Workspace mode uses `.regular` activation policy (Dock icon, Cmd+Tab visible).

## [5.28.0] — 2026-03-27

### Added

- **Conductor standalone `.app` bundle** — `build-conductor.sh` produces a proper macOS application at `build/Conductor.app`. No Xcode required. Ad-hoc signed with entitlements for accessibility. Update flow: `git pull && ./build-conductor.sh --install`. Includes `--enable-autolaunch` for login start via LaunchAgent.
- **Conductor `Resources/Info.plist` template** — Version placeholders (`__VERSION__`, `__BUILD_NUMBER__`) filled by build script from `VERSION` file + git rev count. Includes `NSAccessibilityUsageDescription`, `CFBundleIconFile`, `NSHighResolutionCapable`.
- **Conductor entitlements file** — No sandbox (required for AX API), apple-events automation.
- **Conductor `VERSION` file** — Single source of truth for Conductor version (0.2.0).

### Changed

- **Conductor product name capitalized** — `Package.swift` product renamed from `conductor` to `Conductor` for macOS conventions. Binary is now `.build/release/Conductor`.

## [5.27.1] — 2026-03-27

### Fixed

- **`paradigm shift` runs non-interactively by default** — Previously forced interactive model selection prompts (`configureModels: true`), which blocked `! paradigm shift` in Claude Code and broke the "one command setup" promise. Now auto-defaults model tiers based on environment detection (opus/sonnet/haiku for Claude Code, sonnet/sonnet/haiku for Cursor). Use `paradigm shift --configure-models` for interactive selection.
- **Default enforcement level changed from `balanced` to `minimal`** — New projects no longer block on missing `.purpose` files or habits violations. `minimal` warns on `purpose-coverage` and `habits-blocking` but never blocks. Users upgrade to `balanced` or `strict` once they understand the system. Changed in: writer.ts (seed default), loader.ts (fallback default), enforcement.ts (MCP fallback).

## [5.27.0] — 2026-03-27

### Added

- **Conductor: Multi-workspace Symphony threads** — Thread watcher now discovers agents across ALL projects in `~/.paradigm/score/agents/`, not just the current workspace. Cross-session messages are visible in Conductor.
- **Conductor: All-thread visibility** — Removed `thr-orch-*` hard filter. All Symphony threads now appear in Conductor with a 2-hour staleness cutoff (configurable via "show all threads" toggle).
- **Conductor: General message notifications** — New `SymphonyNotificationManager` with priority-based notifications: banner (alerts, tasks, pan-invoke), toast (questions, proposals, decisions), silent (clarifications, progress).
- **Conductor: Bidirectional messaging** — Messages sent from Conductor appear in the thread view immediately via `appendLocalMessage()`, no more 5-second poll delay.
- **Conductor: Project context badges** — Thread headers show color-coded project origin badges for cross-project threads.
- **Conductor: PAN intent support** — `pan-invoke` and `pan-result` intents added to `MessageIntent` enum with colors in both ThreadView and TeamThreadView.
- **Conductor: Agent re-scan** — `rescanAgents()` on SymphonyThreadWatcher discovers agents that linked after Conductor launched.

## [5.26.0] — 2026-03-27

### Fixed

- **Compact reindex response** — `paradigm_reindex` returned the full 80KB+ RebuildResult (every orphaned symbol, component type breakdown, integrity report). Now returns a ~500 byte summary: success, symbolCount, breakdown, flowCount, filesWritten count, and issue count. Prevents context window destruction on large projects.

## [5.25.0] — 2026-03-27

### Added

- **PAN network fields on `AgentPromptResult`** — `tools` (tool names/groups), `mode` ('single' | 'react'), `maxIters` (iteration budget). Lets Paradigm orchestration target ReAct-capable PAN agents without itself becoming a ReAct loop.
- **`pan-invoke` / `pan-result` Symphony intents** — Typed channel for PAN agent invocation over Symphony. `PanInvokePayload` carries agentId, offering, params, callStackDepth. `PanResultPayload` returns result with token usage and iteration count.
- **`network` section on `AgentProfile`** — Links Paradigm agent identity to PAN agent ID, declares available offerings, invocation permissions, and concurrency limits.
- **`pan` feature tier in tool registry** — Auto-detects `.pan` or `nevr.yaml` in project root. When present, PAN-specific tools become available alongside existing Paradigm tools.

## [5.24.0] — 2026-03-25

### Added

- **University section in Platform UI** — Course listings, PLSAT certification exams, earned diplomas, and reference content. Platform server routes at `/api/university/`. Replaces "Coming Soon" placeholder.

### Fixed

- **Consolidated duplicate habits evaluator** — CLI evaluator (`paradigm/core/habits/evaluator.ts`) now re-exports from the canonical MCP evaluator (`paradigm-mcp/utils/habits-loader.ts`). Added 4 missing check types to MCP: `commit-message-format`, `flow-coverage`, `context-checked`, `aspect-anchored`.
- **Duplicate `symphony` key in orchestration execute result** — Two `symphony` keys in the execute mode result object caused the first (Conductor thread info) to be silently overwritten. Merged into a single key.

## [5.23.0] — 2026-03-25

### Added

- **Orchestrator quick-check mode** (`mode="quick"`) — Lightweight pre-implementation sanity check. Jinx (advocate) stress-tests assumptions, reviewer checks feasibility. Returns greenlight or escalates to full orchestration. ~3-4k tokens. Satisfies orchestration-required enforcement.
- **Jinx (advocate) promoted to core agent** — Added to all project type roster suggestions, `DEFAULT_MODELS`, `AGENT_TIERS`, `paradigm_agent_prompt` enum, and `ROLE_PROMPTS`. Unbenched globally. Every new project now gets advocate alongside architect, builder, reviewer, tester, security, and documentor.
- **Magnitude-based orchestration triggers** — Stop hook Check 13 now computes a magnitude score from multiple signals instead of raw file count: source files (1pt each), cross-package changes (+2pts), security-adjacent files (+2pts each), and multi-symbol file changes (+1pt). Score compared against configurable threshold (default 3).

### Changed

- **Orchestration tool description** updated to lead with `mode="quick"` as the default starting point.
- **Stop hook violation message** now shows magnitude breakdown and recommends `mode="quick"` for fast pre-check.

## [5.22.0] — 2026-03-25

### Added

- **Enforcement configuration system** — New `enforcement` section in `.paradigm/config.yaml` with 3 preset levels: `strict` (all checks block), `balanced` (security blocks, docs warn), `minimal` (everything advisory). 13 check IDs with per-check severity overrides. Users control what blocks them.
- **`paradigm enforcement` CLI** — `status` (show table), `set <level>` (change preset), `override <check> <severity>` (per-check), `reset` (clear overrides), `resolve --json` (for stop hook). Full user control over enforcement.
- **`paradigm_enforcement_configure` MCP tool** — Agents can view/change enforcement settings on behalf of users. Actions: status, set-level, override, reset.
- **Orchestration enforcement** — New Check 13: when enforcement is `strict` or `balanced`, tasks modifying 3+ source files without `paradigm_orchestrate_inline` produce a warning or block. `.paradigm/.orchestrated` marker written when orchestration is used, cleaned up on pass.
- **paradigm shift writes enforcement defaults** — Step 2e seeds `balanced` enforcement config during project setup.
- **Every stop hook check is now severity-gated** — All 13 checks read from enforcement config. `off` = skipped entirely, `warn` = advisory only, `block` = violation. No more all-or-nothing enforcement.

## [5.21.4] — 2026-03-25

### Fixed

- **Lore check doesn't recognize .lore files** — Stop hook Check 7 only looked for `*.yaml` lore entries but the MCP tool writes `*.lore` files. Now matches both `*.yaml` and `*.lore` in both git diff check and disk check. This caused "no lore entry recorded" violations even after lore was recorded.

## [5.21.3] — 2026-03-25

### Fixed

- **Fix habits false blocks in CLI evaluator (the REAL fix)** — v5.21.2 fixed `paradigm-mcp/src/utils/habits-loader.ts` but the stop hook uses a SEPARATE copy at `paradigm/src/core/habits/evaluator.ts`. Both copies now have the same fix: `git-clean` auto-passes on `on-stop`, `file-modified` with `severity:block` downgrades to advisory on `on-stop`.

## [5.21.2] — 2026-03-25

### Fixed

- **Stop hook false blocks from git-clean and file-modified habits** — `git-clean` check now auto-passes on `on-stop` trigger since uncommitted changes are expected before the user commits. `file-modified` with `severity: block` on `on-stop` downgrades to advisory (`partial`) since files may exist but not yet appear in `git diff`. Both checks work normally on `on-commit` trigger where staged files are reliable. Fixes blocking "Update Changelog" and "Commit Changes" violations on every session end.

## [5.21.1] — 2026-03-25

### Fixed

- **Gate detection false positives** — Portal compliance checker was grepping ALL source files for `^word` patterns, matching React components (SuperAdminRoute), CSS hex colors, regex character classes, URL fragments, and documentation examples. Now scans ONLY `.purpose` files and `portal.yaml` for `^gate` symbol references. Function-based checks (checkGate, requireGate, @Gate) still scan all code since they're unambiguous. Also restricted gate name regex to kebab-case only (`^[a-z][a-z0-9-]+`), filtering out PascalCase, UPPER_CASE, and mixed patterns. Field-tested fix from dealoracle where 73 false "undeclared gates" were blocking every session.

## [5.21.0] — 2026-03-25

### Added

- **Overview stats auto-refresh** — Polls every 15 seconds, skips when document hidden.
- **12 new CSS accent tokens** — Extended palette (`--p-accent-cyan`, `-amber`, `-yellow`, `-emerald`, `-pink`, `-lime`, `-slate`) + 5 graph node tokens for both dark/light themes.

### Fixed

- **Light mode color sweep** — Replaced 60+ hardcoded hex colors across Team (17), Sentinel (3 tabs, 16 colors), Graph (9), Canvas (6), Lore (13), agent store with CSS variable tokens. Light mode now works correctly across all sections.
- **DetailPanel decomposed** — 358-line monolith split into 5 focused sub-components (DetailMeta, DetailBody, DetailDecisions, DetailReview, DetailFiles). Parent reduced to 52 lines.
- **AbortController on all fetches** — 23 controllers across 7 stores. Stale requests cancelled on re-fetch or unmount. Mutation endpoints intentionally excluded.
- **Section-visibility polling** — Team and Ambient sections skip polling when not the active section. SSE connections maintained regardless.

## [5.20.0] — 2026-03-25

### Added

- **Overlay panel grouping** — MainOverlayView's 11 flat sections grouped into 4 collapsible DisclosureGroup regions: Input & Buffer, Sessions & Workspace, Team, Monitoring. Clean visual hierarchy.
- **ContainerView environment migration** — ContainerView now uses `@EnvironmentObject` like MainOverlayView (was 10 separate @ObservedObject). AppDelegate injects the shared environment.
- **Grid preset persistence** — `@AppStorage("conductorGridPreset")` preserves selected grid layout across launches. GridPreset gains RawRepresentable conformance.
- **ConductorTheme full adoption** — 25 view files migrated from raw `.green`/`.red`/`.blue` to semantic tokens (`ConductorTheme.healthy`/`.critical`/`.active`). ~100% coverage for status colors.
- **Agent color stability** — TeamThreadView uses deterministic Unicode scalar sum instead of Swift's randomized `hashValue`. Same agent gets same color every session.
- **Accessibility completion** — 17 additional status dot labels across 14 views. 84 font size occurrences standardized: all `size: 7` → `fontXS` (8pt), `size: 8` → `fontXS`, `size: 9` → `fontSM`. Zero sub-8pt fonts remain.

## [5.19.0] — 2026-03-25

### Fixed

- **Stop hook route detection false positives** — Check 3 now skips test/spec/fixture files and filters out comment lines, documentation strings, and metadata patterns. No more blocking on `// POST /api/...` in comments.
- **Stop hook source file counting** — Check 1 now directory-aware: finds covering .purpose per file, only flags directories where source changed but the covering .purpose was NOT updated. Multi-file refactors in one .purpose directory no longer falsely block.
- **Stop hook .purpose freshness** — Check 5 adds git-based fallback: compares source file mtime vs .purpose mtime when .pending-review tracking is out of sync.
- **Legacy afterFileEdit hook removed** — Gutted to no-op (exit 0). All tracking now handled by postToolUse hook which has visible output. Reduces hook execution overhead.
- **Structured violation locations** — Compliance check now returns `structuredViolations` with `file`, `source`, and `severity` fields alongside existing string violations. Agents can programmatically find which files to fix.

## [5.18.0] — 2026-03-25

### Added

- **Automated postflight learning pass** — New `paradigm_ambient_learn_postflight` MCP tool converts session verdicts into journal entries automatically. Verdict mapping: accepted → `human_feedback`, dismissed → `confidence_miss`, revised → `correction_received`. Rich insight strings include contribution context, user reasons, and session accept rate. Auto-promotes eligible journals to notebooks.
- **`--learn` flag on compliance-check** — Stop hook now passes `--learn` to run the postflight learning pass after compliance checks. Fire-and-forget, non-blocking.
- **Stale JSONL pruning** — Nominations and debates files now auto-prune entries older than TTL when file exceeds 100 entries. Prevents unbounded file growth.
- **Configurable ambient TTL** — New `ambient` config section in config.yaml: `nomination-ttl-days` (default 7) and `debate-ttl-days` (default 14). Replaces all hardcoded 7-day thresholds.

### Changed

- **Auto-promotion triggers** — `human_feedback` journal entries now eligible for notebook promotion alongside `pattern_discovered`. Corrective entries (`correction_received`, `confidence_miss`) remain journal-only.

## [5.17.0] — 2026-03-25

### Added

- **Feature detection caching** — `detectActiveFeatures()` results cached with 5-minute TTL. Was called 3x per operation doing 19 filesystem checks each time. `paradigm_reindex` invalidates the cache.
- **Collaboration graph wired into planning** — `handoff_to` edges now influence stage ordering via Kahn's algorithm topological sort. Collaboration boost in agent suggestion: agents that work well with already-selected agents get priority. Plan output includes `collaborationGraph` field showing team dynamics.
- **Smart documentor skipping** — Documentor stage skipped for analysis-only tasks and when no code-writing agents are in the plan. Saves 2-8k tokens on non-code tasks.
- **Orchestration mode from config** — `default_mode` from agents.yaml `orchestration` block is now respected (was hardcoded to "faceted"). Falls back to faceted if not configured.

### Fixed

- **Tier ambiguity** — graph and heatmap moved from advanced to feature tier (auto-detect when aspect-graph.db exists). conductor/platform/pipeline remain advanced-only.

## [5.16.0] — 2026-03-25

### Added

- **Notebooks wired into orchestration** — `paradigm_orchestrate_inline` execute mode now loads top 5 relevant notebook entries per agent, filtered by task symbol concepts. Plan mode shows notebook knowledge counts per agent. The `paradigm_agent_prompt` tool also loads notebooks. This closes the loop — 272 global + 29 project-scoped entries are now actually surfaced to agents during execution.
- **Confidence decay** — Agent expertise confidence now decays over time with 60-day half-life (7-day grace period). Stale expertise from a month ago ranks lower than recent work. Entries with >20% decay show "(aging)" tag. Applied in all expertise consumers: queryExpertise, mergeAgentProfileWithManifest, buildProfileEnrichment.
- **`paradigm agents roster` CLI** — New subcommand group: `roster` (show table), `roster init` (create from project type), `roster add <ids>`, `roster remove <ids>`. All support `--json` output. Uses cli-output helpers.
- **Complete AGENT_TIERS table** — All 54 agents now have explicit tier assignments (was 21/54, rest silently defaulted to sonnet). 9 tier-1 (opus), 23 tier-2 (sonnet), 22 tier-3 (haiku).
- **Agent nicknames** — All 54 agents now have nicknames for attributed responses. Added: Apex (architect), Kit (builder), Judge (reviewer), Aegis (security), Probe (tester), Scribe (documentor).
- **Builder agent enrichment** — Grew from 36-line stub to 115-line profile with 5 concrete behaviors, attention patterns, 3 transferable patterns, and collaboration relationships.

## [5.15.0] — 2026-03-24

### Added

- **`paradigm_ripple` standalone MCP tool** — Extracted from preflight checker into dedicated `ripple.ts` module. BFS traversal with configurable depth (default 3, max 5), cycle detection, affected flows/gates analysis, impact severity scoring, and suggested review scope. Registered as core-tier tool in ToolRegistry. Removed 270-line inline handler from tools/index.ts.
- **Portal eat-our-own-cooking** — Expanded from 1 gate / 6 routes to 4 gates / 94 routes across 3 portal.yaml files. New gates: `^authenticated-session`, `^read-only`, `^write-capable`. Full route coverage for Platform server (60+ routes), University server (8 routes), and Sentinel server (29 routes).
- **Drift auto-heal documentation** — Documented three-layer resolution (exact hash → normalized hash → content fingerprint) with threshold table (≥0.85 auto-heal, 0.7-0.85 suggest, <0.7 real drift). Added configurable `drift` section to config.yaml.
- **Purpose migration docs** — New `.paradigm/docs/purpose-migration.md` covering v1→v2 symbol prefix changes and migration steps.

### Fixed

- **Purpose file versions** — Standardized all 57 .purpose files to v2.0.0 (was mix of v1.0.0, v0.2.0, comment-style versions, and missing version fields).

## [5.14.0] — 2026-03-24

### Added

- **Command palette** — `Cmd+K` opens a searchable command palette in Platform UI. Filter sections by name, navigate with arrow keys, press Enter to select. Number keys `1-9` switch sections directly when not typing. `Escape` closes overlays.
- **`paradigm explain-files`** — New CLI command (alias: `paradigm files`) that prints a categorized, color-coded guide to all Paradigm config files. Shows which files exist in the current project, grouped by: required, optional, auto-generated, and IDE integration.
- **`cli-output.ts` helpers** — Structured CLI output utilities (`out()`, `success()`, `warn()`, `error()`, `dim()`, `header()`, `kv()`, `json()`) replacing raw console.log in CLI commands. Convention documented in CLAUDE.md: library code uses Paradigm logger, CLI commands use these helpers.

### Changed

- **CLI output convention** — CLAUDE.md updated to distinguish library logging (Paradigm logger) from CLI output (cli-output helpers). Three commands converted as examples: `watch.ts`, `graph.ts`, `promote.ts`.

## [5.13.0] — 2026-03-24

### Added

- **ToolRegistry wired into MCP dispatch** — The existing but unused `ToolRegistry` is now the actual tool registration and dispatch path. Tools organized into 3 tiers: core (7 modules, always loaded), feature (18, project-dependent), advanced (7, on-demand via `paradigm_tool_activate`). Replaces O(n) if-chain with Map-based dispatch. Net ~150 lines removed from tools/index.ts.
- **Tool definition helpers** — New `utils/tool-helpers.ts` with `defineTool()`, `formatToolResult()`, and `loadYamlFile()` factories for future tool module cleanup.
- **`paradigm compliance-check` command** — Single CLI command replacing 3 separate subprocess calls in stop hook. Runs habits, drift, and portal checks in one Node.js process with combined JSON output.
- **ConductorTheme design token system** — Expanded `ConductorColors` into `ConductorTheme` with 8 semantic color tokens (brand, symphony, healthy, degraded, critical, warning, active, muted), 4 font size constants, and card style constants. Backward-compatible typealias preserved.
- **ConductorEnvironment** — New `@MainActor ObservableObject` replacing MainOverlayView's 15 `@ObservedObject` properties with a single `@EnvironmentObject`.
- **Accessibility labels** — Added `.accessibilityLabel()` to all status dots and icon-only buttons across 5 Conductor views (MainOverlayView, AgentHealthView, AgentRosterView, AgentNetworkView, ContainerView).
- **Shared Platform UI components** — Extracted `StatCard`, `EmptyState`, and `Badge` into `components/shared/`. Overview and Ambient sections now share the same StatCard.
- **Unified CSS token system** — Migrated Lore and Graph sections from standalone `:root` variables to Platform's `--p-*` prefix system. Removed conflicting global resets. Replaced 20+ hardcoded hex colors with CSS variables.

### Fixed

- **Stop hook performance** — Reduced from 5 Node.js subprocess spawns + 2 `find` scans to 1 subprocess + cached `.purpose` paths. Estimated 1-2 second saving per session end.
- **Centralized post-dispatch events** — Extracted event emission from 10+ individual tool handlers into single `emitPostDispatchEvents()` function.

## [5.12.0] — 2026-03-24

### Added

- **Project agent roster** — 14-agent team registered for the Paradigm repo: architect, builder, reviewer, tester, security, documentor + dx, release, debugger, qa, educator, researcher, performance, designer. Orchestrator only considers rostered agents.
- **29 project-scoped notebook entries** — Every rostered agent bootstrapped with Paradigm-specific knowledge: architecture, build chain, test infrastructure, security posture, DX surfaces, release process, debug paths, course content, research domains, performance targets, and UI surfaces.
- **ErrorBoundary for Platform UI** — Each lazy-loaded section wrapped in error boundary with reload button. Uncaught exceptions no longer crash the entire app.

### Fixed

- **Platform UI URL routing** — Added missing sections (team, canvas, sentinel, ambient, docs) to `validSections` in `App.tsx` and `useAgentEffects.ts`. Direct URL navigation now works for all 11 sections.
- **Duplicate theme toggle** — Removed Lore's standalone theme toggle from `ViewSwitcher.tsx` when embedded in Platform (Platform shell handles theming).
- **Conductor duplicate color functions** — Extracted `statusColor`, `priorityColor`, `healthColor`, `levelColor` into shared `ConductorColors.swift`. Four views now delegate to the shared enum.
- **Hardcoded Conductor version** — `MainOverlayView` now reads `CFBundleShortVersionString` from bundle instead of hardcoded "v0.16.0".
- **String Identifiable hazard** — Moved global `String: @retroactive Identifiable` from `AgentNetworkView` to shared file, added `ThreadSelection` wrapper type.
- **Window mode not persisted** — `AppDelegate.useContainerMode` now uses `@AppStorage` so sidebar/container preference survives restarts.
- **CLI startup performance** — `initCommand` and `statusCommand` now lazy-loaded like all other commands, eliminating eager import of premise-core, purpose-core, portal-core, and ora.
- **Bundle sizes** — Added `treeshake: true` and `minify: true` to 5 tsup configs (paradigm-mcp, paradigm, university, sentinel, runtime).
- **Stale SKILL.md flags** — Fixed `--discipline` → `--stack` and `paradigm scan` → `paradigm scan auto` in init skill.
- **Stale university .purpose files** — Updated course count 5→7 (75 lessons), added PARA 701 entries, fixed PLSAT from 86→99 questions, 86→90 minutes, 80%→90% pass threshold across 3 .purpose files.

## [5.11.0] — 2026-03-24

### Added

- **Orchestration enforcement habits** — 3 new seed habits: `orchestration-required` (preflight, warn — suggests orchestration for complex tasks), `agent-coverage-validated` (postflight, advisory — verify agents with relevant expertise were consulted), `hot-mode-incident` (on-stop, advisory — incident response mode requires lore entry).
- **PARA 701: Agent Mastery** — New 10-lesson university course covering the full modern agent system: 54-agent roster, profiles, notebooks, state, rosters, model tiers, enforcement, Symphony visibility, learning loop, and pods/nevr.land.
- **Symbol debt cleanup** — Registered all new components from v5.6.3–5.10.1: #agent-state, #project-type, #roster, #model-resolution, #grid-preset, #help-view, #conductor-install, #nomination-surfacing, plus flows $orchestration-visibility, $agent-learning-loop, $roster-setup.

## [5.10.1] — 2026-03-24

### Fixed

- **System-level nomination surfacing** — Replaced hardcoded documentor-specific guidance in post-write hook with framework-level nomination awareness. Orchestrator now processes pending events and surfaces high-urgency nominations in both plan and execute responses. Any agent with matching attention patterns gets nominated — no agent names hardcoded in system code. Post-write hook points to `paradigm_ambient_nominations` instead of recommending a specific agent.

## [5.10.0] — 2026-03-24

### Added

- **Agent state system** — Per-project state at `.paradigm/agent-state/{id}.yaml` tracks last session summary, pending work, decisions, patterns learned, and session count. Global state at `~/.paradigm/agents/{id}/state.yaml` tracks career stats across all projects. State is injected into agent prompts so agents remember what they did last session.
- **Proactive documentor** — Post-write hook now recommends documentor at 5+ uncovered files. Documentor agent profile updated with `compliance-violation` signal attention and proactive coverage behavior.
- **Auto learning feedback** — Session work log verdicts (accepted/dismissed/revised) auto-adjust agent expertise confidence (+0.03 on accept, -0.02 on dismiss, -0.01 on revise). Expertise evolves through real usage, not just manual curation.
- **State-aware agent list** — `paradigm_agent_list` now includes last session summary, age, pending work count, and sessions-on-project from agent state.
- **Orchestration writes agent state** — Each agent that participates in orchestration gets their project state updated with session summary and touched symbols.

## [5.9.1] — 2026-03-24

### Added

- **Model tier resolution** — Agents now use capability tiers (`tier-1`, `tier-2`, `tier-3`) instead of hardcoded model names. Tiers resolve to actual models via `model-resolution` block in `.paradigm/config.yaml`. Claude Code auto-configures (opus/sonnet/haiku), Cursor defaults to sonnet/sonnet/haiku, other environments get sensible defaults.
- **Tier config in paradigm shift** — Step 2d auto-detects environment and configures model-resolution. Edit config.yaml to change all agent models in one place (e.g., all tier-2 to haiku for budget mode).
- **`resolveModelForAgent()`** — Orchestrator resolves agent → tier → config → model at runtime. Backward compatible with `defaultModel` field in agents.yaml.

## [5.9.0] — 2026-03-24

### Added

- **Live orchestration visibility via Symphony** — `paradigm_orchestrate_inline` execute mode now automatically writes Symphony messages to an orchestration thread (`thr-orch-*`). Maestro registers as a Symphony agent and emits "task assigned" notes for each agent stage. Agents are instructed to emit progress and completion notes. The full agent conversation is visible in Conductor's TeamThreadView in real-time.
- **Conductor TeamThreadView in container mode** — The monitor tab in the container sidebar now shows live orchestration threads when agents are working. Colored role badges, intent indicators, and symbol references render as agents communicate.

## [5.8.2] — 2026-03-24

### Added

- **Per-project agent roster** — New `.paradigm/roster.yaml` file controls which agents are active on each project. No roster = all agents available (backward compatible). Orchestrator only considers roster agents when planning. Bench/activate now modify the project roster instead of global `.agent` files.
- **Project type detection** — `paradigm shift` auto-detects project type (SaaS web app, web app, backend API, iOS app, game, etc.) from file signatures and suggests an appropriate agent roster.
- **Roster setup in paradigm shift** — Shift now creates `.paradigm/roster.yaml` with a suggested roster based on detected project type (e.g., 24 agents for SaaS, 11 for game, 8 for generic).
- **Agent list shows roster status** — `paradigm_agent_list` now shows active count, total available, and whether a roster is active.
- **Project-scoped notebook writes** — `paradigm_notebook_add` now defaults to project scope (`.paradigm/notebooks/`) instead of global when inside a project. Agent learning stays project-local.

## [5.8.1] — 2026-03-23

### Fixed

- **Checkpoint `modifiedFiles` crash** — `paradigm_agent_list`, `paradigm_ambient_neverland`, and other MCP tools crashed with `checkpoint.modifiedFiles.join is not a function` when a checkpoint file stored array fields as JSON strings instead of actual arrays. `loadCheckpoint()` now sanitizes `modifiedFiles`, `symbolsTouched`, and `decisions` on read, parsing JSON strings back to arrays.

## [5.7.0] — 2026-03-23

### Added

- **Conductor global install** — `paradigm conductor --install` builds and copies the native binary to `~/.paradigm/conductor/bin/`. Three-tier resolution: installed binary → monorepo dev binary → error with install instructions. `paradigm conductor` now works from any directory on the machine.
- **Auto-discover projects on launch** — Conductor scans `~/.paradigm/sessions/` on startup and populates the project list from `_project-meta.json` files. All projects with Paradigm session history appear automatically.
- **Resume/Open UX** — "Resume" button (when checkpoint exists) and "Open" button (when no checkpoint) launch an interactive Terminal.app session in the project directory. Claude auto-recovers context via `paradigm_session_recover`. "Headless" remains available for power users.
- **Instance linking UI** — Link mode in Sessions section: tap the link icon, select 2+ projects, confirm to create a Symphony agent group. Linked instances can message each other via Symphony relay.
- **In-app help system** — `?` button in both sidebar and container mode headers opens a 9-section guide: Overview, Sessions, Workspace, Linking, Symphony, Sentinel, Input, Shortcuts, and What's Rough. Documents capabilities, menus, keyboard shortcuts, and known limitations.
- **Sidebar + composable NxM grid layout** — ContainerView rewritten with collapsible left sidebar (Sessions/Monitor/Sentinel/Settings tabs) and explicit grid presets (1x1, 1x2, 2x1, 2x2, 3x1, 3x2) with mini visual icons in header. Replaces the TilingEngine binary-tree model with a simpler, user-controlled grid.
- **GridPreset system** — `WorkspaceGrid` now accepts explicit `GridPreset` with column/row counts alongside legacy auto-calculated mode. Presets are selectable from the container header bar.

## [5.6.3] — 2026-03-22

### Fixed

- **`paradigm shift` now creates default `portal.yaml`** — Doctor always failed on first run after project init because portal.yaml didn't exist. Shift now creates an empty-but-valid `portal.yaml` (version 1.0.0, empty gates/routes) alongside lore and university setup.

## [5.6.2] — 2026-03-21

### Fixed

- **BUG-1/2 actual fix: partial agent definitions in agents.yaml** — The 5.6.1 fix only handled missing agents (fallback via `||`). The real issue: agents.yaml in projects defines agents with `role` and `defaultModel` but no `focus` field. The `||` fallback doesn't fire because the agent object exists (it's truthy). Fix: always merge manifest fields with defaults instead of all-or-nothing fallback. Both `handleOrchestrateInline` execute mode and `handleAgentPrompt` now construct `AgentDefinition` by merging each field individually.

## [5.6.1] — 2026-03-21

### Fixed

- **BUG-1/2: orchestrate_inline execute mode + agent_prompt crash** — `Cannot read properties of undefined (reading 'reads')` when agent definition missing `focus` field. Now provides fallback `{ reads: ['**/*'], writes: ['**/*'] }` for agents not in manifest (e.g., documentor). Null-safe access in `buildAgentPromptInternal` and return value.
- **BUG-3: security misclassification** — Task classifier missed security-sensitive operations like "ownership transfer." Added 12 keywords: ownership, transfer, privilege, escalation, impersonation, takeover, rbac, acl, role, guard, session, csrf, xss, injection, sanitize.
- **BUG-4: gates_for_route empty suggestions for tRPC routes** — `calculateRouteSimilarity` only split on `/`, failing for dot-notation routes (`servers.transferOwnership`). Now splits on `.` for tRPC routes and does prefix matching — `servers.transferOwnership` correctly matches `servers.update` gates.
- **BUG-5: gates_for_route defaults to GET** — Now auto-detects tRPC routes (dot notation) and defaults to POST instead of GET.

## [5.6.0] — 2026-03-21

### Added

- **`/paradigm:agents` skill** — unified agent management: roster display, onboard missing agents (create + sync), bench/activate, show detail, install from `github:user/repo` or `@namespace/agent` (nevr.land).
- **`/paradigm:team` skill** — session team summary: who contributed, what was accepted/dismissed, learning results from session work log, health snapshot, recommendations.
- **`/paradigm:teach` skill** — teach an agent a new behavior by writing a high-confidence journal entry with pattern extraction, auto-promotes to notebook immediately.
- **`/paradigm:health` skill** — Neverland health dashboard: per-agent acceptance rates, thresholds, expertise, notebooks, progress visualization, actionable recommendations.
- **Plugin content hash cache invalidation** — `computePluginContentHash()` hashes plugin directory contents (skills, scripts, configs). Detects changes even when semver hasn't been bumped. `hasCacheStale` now triggers on content drift, not just version mismatch. Update notice shows hash diff.

## [5.5.0] — 2026-03-21

### Added

- **Maestro Teacher Model** — Top-down learning from full session context. Maestro observes agent contributions and user verdicts, then writes targeted journal entries with specific patterns. Replaces bottom-up mechanical threshold-only learning.
- **Session Work Log** — JSONL append log at `.paradigm/events/session-log.jsonl` captures agent contributions and user verdicts (accepted/dismissed/revised with reason) during each session. Maestro reads this at postflight.
- **Documentor Agent** — 6th core agent dedicated to Paradigm file maintenance. Always runs as final orchestration stage. Updates .purpose, portal.yaml, symbol registrations via MCP tools only. Other agents relieved of Paradigm compliance.
- **Maestro Learning Pass** — Postflight Step 8b rewritten: reads session work log, writes targeted journal entries per agent (human_feedback for accepted, correction_received for dismissed/revised). Extracts patterns for notebook promotion.
- **Nomination reason storage** — `Nomination.reason` field stored on engage, not just debate resolution. Enables learning from dismiss reasons.
- **Stale nomination expiry** — Pending nominations >7 days excluded from `getNominationStats` and `adjustAttentionFromFeedback`. Unblocks learning for agents with old stale nominations.
- **Journal auto-promote expanded** — `autoPromoteJournalEntries` now promotes both `pattern_discovered` and `human_feedback` journal entries to notebooks.
- **Orchestration guidance rewrite** — `paradigm://guidance/orchestration` fully documents Maestro model: attributed responses, ambient context, learning loop, bench/activate, documentor, Neverland test.
- **University** — PARA 601 lesson extended with Teacher Model, session work log, documentor sections + 2 new quiz questions (11 concepts, 7 questions total).

## [5.4.0] — 2026-03-21

### Added

- **Maestro Phase 1: Visible Team Orchestration** — `paradigm_orchestrate_inline` and `paradigm_agent_prompt` inject full ambient context (decisions, journal insights, nominations) into agent profiles before spawning. Attribution prefix (`[nickname (role)]`) on every response. Symphony team thread recording (`thr-orch-*`) for Conductor visibility.
- **Maestro Phase 2: Conductor Views** — `TeamThreadView.swift` (chat-style orchestration thread with colored role prefixes, intent badges, code diffs, decision highlights), `AgentRosterView.swift` (active/benched sections with acceptance rates and bench toggles), `SymphonyThreadWatcher.swift` (3s poll for thr-orch-* threads).
- **Maestro Phase 3: Agent Roster + Bench** — `AgentProfile.benched` field; orchestration and nomination engine skip benched agents. MCP: `paradigm_agent_bench` / `paradigm_agent_activate`. CLI: `paradigm agent roster/bench/activate`. Agent list now returns nickname, bench status, threshold.
- **Maestro Phase 4: Platform Team Dashboard** — New Team section in `paradigm serve` web dashboard. `TeamSection.tsx` with agent roster grid + thread viewer. `teamStore.ts` (Zustand). REST API: `/api/team/roster`, `/api/team/threads`, `/api/team/agents/:id/bench`. Always-on section.
- **Maestro Phase 5: Neverland Validation** — `getNeverlandMetrics()` aggregates acceptance rates, threshold drift, expertise growth, notebook counts, cross-project transfer. Health classifier: cold-start → accumulating → calibrating → mature. `paradigm_ambient_neverland` MCP tool.
- **Agent nickname support** — `AgentProfile.nickname` optional field for personalized attribution.
- **Postflight learning loop** — Step 8b: `paradigm_ambient_learn` + `paradigm_ambient_promote` for each contributing agent.
- **Handoff agent summary** — Step 3b: agent contributions, threshold adjustments, promotions.
- **University** — PARA 601 lesson: "Maestro: Visible Team Orchestration" with 8 key concepts, 5 quiz questions.

### Changed

- **Orchestration context injection** — `buildProfileEnrichment()` `ambientContext` parameter now populated in both orchestration paths. Previously existed but was always empty.
- **Execution instructions** — Emphasize attributed presentation and stage reconciliation over synthesized summaries.

## [5.3.2] — 2026-03-20

### Fixed

- **Post-write hook cwd** — Hook was silently exiting because `$(pwd)` wasn't the project root in plugin context. Now extracts `cwd` from JSON input (same pattern as stop hook). File edits via Edit/Write tools now emit `file-modified` events.
- **Weighted attention scoring** — Replaced max-based scoring (always 1.0) with weighted dimensions: primary 0.5, secondary 0.2, tertiary+quaternary 0.15 each. Creates actual relevance gradient.
- **Nomination deduplication** — Same agent + identical brief within 30-second window is now skipped. Prevents nomination spam from rapid sequential tool calls.
- **Agent creation defaults** — `createAgentProfile` now populates `attention`, `collaboration` from `DEFAULT_ATTENTION` and `DEFAULT_COLLABORATION`. New agents are ambient-capable from creation.
- **Signal coverage gaps** — All 5 default agents now have appropriate signal subscriptions. Previously architect/builder/reviewer had zero signals — compliance-violation, file-modified, error-encountered events went unnoticed.
- **Plugin version** — Bumped from 3.45.0 to 5.3.0 to invalidate stale caches missing event emission hooks.

### Changed

- **DEFAULT_ATTENTION expanded** — architect: +flow-modified, +compliance-violation. builder: +file-modified, +error-encountered. reviewer: +compliance-violation. tester: +test-result. security: +gate-checked, +compliance-violation.

## [5.3.0] — 2026-03-20

### Added

- **Symphony nomination relay** — Nominations now forward to remote machines via Symphony outbox files. Relay handles `nomination_forward` frame type with dedup, local storage, and peer relay in server mode.
- **Graduation ambient candidates** — `checkAmbientGraduationCandidates` identifies agents with >80% accept rate over 10+ nominations as candidates for graduating nomination patterns to automated hooks.
- **Journal-to-notebook auto-promotion** — `autoPromoteJournalEntries` scans journal for `pattern_discovered` entries with confidence >= 0.8, promotes to notebook, marks journal entries as promoted. Exposed via `paradigm_ambient_promote` MCP tool.
- **Surfacing config** — `.paradigm/surfacing.yaml` controls per-agent nomination surfacing: `min_urgency`, `always_show`, `mute_unless`, `batch`, `enable_debates`. `applySurfacingRules` filters nominations before returning from `paradigm_ambient_nominations`.
- **Platform SSE hook** — Ambient store `connectSSE()` establishes `EventSource` connection to `/api/ambient/stream` for real-time event updates. Component uses SSE for events, polls only for nominations.
- **Expanded event emission** — 4 new emission points: `paradigm_reindex` (work-completed), `paradigm_persona_run` (work-completed), `paradigm_protocol_record` (work-completed), `paradigm_sentinel_record` (error-encountered with severity). Total: 9 emission points.

### Changed

- **Ambient nominations filtered by surfacing config** — `paradigm_ambient_nominations` loads surfacing rules and applies per-agent preferences before returning results.
- **Ambient tools count** — 5 → 7 MCP tools (added `paradigm_ambient_promote`, `paradigm_ambient_learn`).

## [5.2.0] — 2026-03-20

### Added

- **Platform Ambient section** — Full browser UI for ambient coordination: event stream (live list with type badges, relative timestamps, symbol pills), nominations panel (urgency-sorted with accept/dismiss), debates grouping, 3 stat cards, 10-second auto-refresh. CSS uses platform theme variables with responsive breakpoints.
- **Platform ambient API routes** — 5 REST endpoints: `GET /api/ambient/events` (filtered query), `GET /api/ambient/nominations` (pending with debates), `POST /api/ambient/nominations/:id/engage` (accept/dismiss/defer with WebSocket broadcast), `GET /api/ambient/stream` (SSE with incremental byte reads), `GET /api/ambient/policy` (data-policy.yaml or defaults).
- **Cross-session nomination surfacing** — Recovery preamble now includes critical/high pending nominations from the ambient system, surfaced automatically on first tool call of a new session.
- **Learning feedback loop** — `adjustAttentionFromFeedback` analyzes nomination engagement history: >60% dismissed → raise threshold (less noise), >80% accepted → lower threshold (contribute more). `getNominationStats` provides per-agent engagement metrics.
- **`paradigm_ambient_learn` MCP tool** — Analyze and adjust an agent's attention threshold from nomination feedback. Supports dry-run mode for preview without modification.
- **Substantive nomination briefs** — `generateBrief` now produces role-aware, event-contextual summaries instead of mechanical match descriptions (e.g., "Security agent: New route needs gate assignment" vs "symbol match on ^auth").

### Changed

- **Ambient section always enabled** — Added to the `always` array in platform server section resolver alongside overview, lore, graph, git.
- **Recovery preamble** — Extended with ambient nominations section (critical/high urgency, max 5).

## [5.1.0] — 2026-03-20

### Added

- **Nomination Engine** — `nomination-engine.ts`: processes events into agent nominations and debates. Core loop: event → attention scoring → nomination generation → debate detection → surfacing. Storage in `.paradigm/events/nominations.jsonl` (bounded at 500) and `debates.jsonl` (bounded at 200).
- **`emitAndProcess` unified emitter** — Replaces bare `emitEvent` calls with policy check → event emission → nomination processing in one shot. All 5 existing emission points in `tools/index.ts` now use this.
- **4 ambient MCP tools** — `paradigm_ambient_nominations` (get pending nominations, marks as surfaced), `paradigm_ambient_events` (query event stream with relative time filters like "1h"), `paradigm_ambient_engage` (accept/dismiss/defer nominations, resolve debates), `paradigm_context_compose` (compose full agent session context with profile + decisions + journal + nominations).
- **Data policy enforcement on knowledge streams** — Work log summaries, journal insights, and decision content are now filtered through `filterContent()` with stream-specific redaction before recording. Secrets matching `data-policy.yaml` patterns are redacted.
- **`paradigm event emit` CLI command** — Fire-and-forget event emission for hook integration (~100ms). Writes directly to `stream.jsonl` with no nomination processing (deferred to next MCP tool call).
- **Hook event integration** — Stop hook emits `compliance-violation` events with severity on failure. Post-write hook emits `file-modified` events. Both fire-and-forget with `&`.
- **Agent contributions in CLAUDE.md** — `generate()` now includes an "Agent Contributions" section with high-priority context contributions from loaded `.agent` profiles.
- **`agents` field on `ParadigmFiles`** — IDE adapter types extended with agent profile data. `loadParadigmFiles()` loads `.paradigm/agents/*.agent` profiles.
- **Extended `buildProfileEnrichment`** — Accepts optional `ambientContext` param with recent decisions, journal insights, and pending nominations. Appends 3 new sections to enrichment output.
- **PARA 601: Paradigm Ambient** — 8-lesson university course covering learning loop, knowledge streams, event stream, attention scoring, nominations/debates, data sovereignty, agent manifest renaissance, and context composition.
- **16 PLSAT slots (113-128)** — New assessment items for PARA 601 covering knowledge stream classification, attention scoring, trust rings, CLAUDE.md content audit, nomination urgency, data policy enforcement, event anatomy, context composition, and the learning loop.
- **Ambient reference cards** — 6 new reference cards (event stream, attention scoring, nominations, knowledge streams, trust rings, data policy) plus 7 new tool cards for ambient and stream tools.

### Changed

- **Event emission → nomination processing** — All `emitEvent` calls in tool dispatch replaced with `emitAndProcess` from nomination engine, activating the full ambient pipeline.
- **Knowledge stream recording** — `paradigm_work_log_record`, `paradigm_journal_record`, `paradigm_decision_record` now apply data policy content filtering before persisting.

## [5.0.0] — 2026-03-19

### Added

- **Agent Learning Loop architecture** — Closes the observation→adaptation gap. Paradigm now has types and infrastructure for agents to learn from experience and adapt behavior across sessions.
- **Slim CLAUDE.md** — Generator rewritten to produce ~150 lines (down from ~856). Core identity, session lifecycle, hooks enforcement, and authoring rules stay inline. Everything else moves to on-demand MCP resources.
- **`paradigm://guidance/{topic}` MCP resources** — 12 on-demand guidance topics (logging, portal, mcp-workflow, flows, orchestration, workspaces, university, calibration, checkpoints, navigation, component-types, troubleshooting) served via MCP instead of baked into CLAUDE.md.
- **Agent manifest renaissance** — `AgentProfile` extended with 6 new dimensions: `attention` (ambient relevance filtering), `learning` (dual-layer intrinsic + platform), `context` (composed contributions), `reporting` (work log + learning journal), `collaboration` (inter-agent stances), `nomination` (self-selection in ambient mode). Includes `DEFAULT_ATTENTION` and `DEFAULT_COLLABORATION` for all 5 standard agents.
- **Knowledge streams types** — Lore split into three streams: `WorkLogEntry` (project-scoped, ephemeral), `JournalEntry` (agent-private, durable), `TeamDecision` (project-scoped, institutional). Includes `KnowledgeStream` type, stream classification, lore-to-stream migration mapping, and per-stream filters.
- **`stream` field on LoreEntry** — All 4 duplicated `LoreEntry` interfaces gain `stream?: KnowledgeStream` for forward-compatible classification. `LoreFilter` gains `stream` filter.
- **Ambient coordination types** — `StreamEvent`, `AttentionScore`, `Nomination`, `Debate`, `SurfacingConfig`, `EventStreamConfig` — the primitives for agents to observe a shared event stream and self-nominate contributions.
- **Data sovereignty types** — `DataPolicy`, `TrustRing` (4 concentric rings), `ObservationRules`, `StreamContentRules`, `UpstreamRules`, `EnforcementResult`, `AuditEntry` — framework for controlling what data agents can observe, record, and transmit. `DEFAULT_DATA_POLICY` provides secure defaults (project-locked, upstream denied code/paths/identity).
- **Knowledge stream loaders** — Full CRUD for all three streams: `work-log-loader.ts` (date-partitioned YAML in `.paradigm/work-log/{date}/`), `journal-loader.ts` (agent-private YAML in `~/.paradigm/agents/{id}/journal/`), `decision-loader.ts` (institutional YAML in `.paradigm/decisions/`). Each provides record, search, and summary functions.
- **6 knowledge stream MCP tools** — `paradigm_work_log_record`, `paradigm_work_log_search`, `paradigm_journal_record`, `paradigm_journal_search`, `paradigm_decision_record`, `paradigm_decision_search`. Full filter support, summary mode, and cross-agent journal search.
- **Event stream engine** — `event-stream.ts` with `emitEvent`, `queryEvents`, `scoreEventForAgent`. JSONL append-only storage in `.paradigm/events/stream.jsonl` with automatic pruning at 1000 events. Attention scoring evaluates 4 dimensions (symbol, path, concept, signal match) against `AgentAttention` patterns.
- **Data policy loader** — `data-policy-loader.ts` reads `.paradigm/data-policy.yaml`, merges user policy over `DEFAULT_DATA_POLICY` (deny lists are additive), provides `canObservePath`, `filterContent`, `isRingAllowed`, and `enforce` functions across 4 enforcement boundaries.
- **Stream auto-classification on `paradigm_lore_record`** — New `stream` parameter (`work-log | journal | decision | auto`). When specified, the lore entry is recorded as before AND automatically routed to the appropriate knowledge stream. `auto` classifies based on content heuristics (task_ref → work-log, learnings → journal, decisions → decision).
- **Ambient event emission** — 5 tool dispatch points now emit events to the stream: `paradigm_gates_for_route` (gate-checked), purpose/portal add tools (file-modified), `paradigm_lore_record` (work-completed), stream record tools (work-completed/decision-made). All wrapped in try/catch for non-fatal emission.
- **Agent enrichment with renaissance fields** — `buildProfileEnrichment` now includes attention patterns, collaboration stance, and nomination preferences in agent prompt enrichment for orchestration.

### Changed

- **CLAUDE.md output** — 82% reduction in base context tokens. Portal protocol, logging tables, MCP workflow tables, token budgets, flow development, orchestration, workspaces, university, calibration, checkpoints, troubleshooting, and navigation recipes all moved to `paradigm://guidance/` resources.
- **claude.ts imports** — Trimmed from 8 base.ts imports to 2 (`generateConventions`, `generateCommitConvention`).

Symbols: #claude-adapter, #GuidanceResources, #AgentTypes, #AmbientTypes, #KnowledgeStreamTypes, #DataPolicyTypes, #lore-types, #event-stream, #data-policy-loader, #work-log-loader, #journal-loader, #decision-loader, #StreamsTools

## [4.16.5] — 2026-03-19

### Changed

- **PLSAT pass threshold** — Raised from 80% to 90% across all exam data (v2.0, v3.0), site pages (learn, PLSAT), and README.
- **University seal** — Site learn and PLSAT pages now use the full university seal (laurel wreath, open book, Latin text arcs) matching the served platform, via shared `UniversitySeal` component.
- **PLSAT coverage cards** — Stacked single-column layout instead of 4-column grid.

### Fixed

- **`paradigm university serve`** — Fixed broken path resolution for bundled UI and content assets. The serve command used `../university-ui` (parent of dist) instead of `./university-ui` (inside dist), causing 404 on all pages.

Symbols: #UniversitySeal, #PLSATPage, #LearnPage, #university-server

## [4.16.4] — 2026-03-19

### Changed

- **Site polish pass** — Widened hero content (860px), symbols subheading (680px), and CTA section (860px) so headlines and subtitles fit on fewer lines.
- **Animated gradient** — Hero gradient text drifts through all 5 symbol colors on a 10s ease-in-out cycle.
- **Symbol cards** — 5-column single-row layout with equal-height cards, simplified descriptions.
- **Copy tweaks** — Setup time `<2min` → `<1min`, removed "for individual developers" from CTA, updated install time to "under one minute".
- **Footer "Built by"** — A Company logo (18px) links to a-company.org, replaces plain text.
- **Getting started scenarios** — Replaced manual `.purpose` tutorial with two agent-driven scenarios: "Starting a New Project" (plan with symbols) and "Mapping an Existing Codebase" (retroactive discovery), each with copy-pasteable prompts.

Symbols: #HeroSection, #SymbolsSection, #CTASection, #SiteFooter, #MetricsSection

## [4.16.3] — 2026-03-19

### Changed

- **Hero terminal scripts → Claude Code agentic loops** — Replaced 4 generic paradigm-command scenarios with 3 realistic Claude Code sessions: "New App" (user prompt → plan → scaffold), "Resume Session" (checkpoint recovery → drift detection → auto-heal), "Symphony Collab" (two agents on related Linear tickets messaging via Symphony).
- **Dual terminal pane** — Symphony scenario renders two stacked terminal panes with independent typewriter states, thin divider, and "symphony" chrome label.
- **`input` line style** — 6th terminal line style for user-typed prompts (bright white, font-weight 500). User prompts now start with `>` and visually stand out as the human voice.

Symbols: #LiveGraph, #FauxTerminal, #HeroSection

## [4.16.2] — 2026-03-18

### Added

- **Hero scenario rotation** — 4 project scenarios (E-Commerce, SaaS Platform, API Backend, Mobile App) cycle every ~19.5s with distinct node labels, types, and terminal scripts.
- **Growth animation** — Nodes spring in one-by-one from a seed following a `growthOrder` array with back-ease-out overshoot. Edges draw as both endpoints appear. ~4s growth phase per scenario.
- **Dissolve transition** — Nodes and edges shrink/fade with ease-in quadratic over 1.5s before the next scenario grows.
- **Faux terminal overlay** — macOS-style window chrome with typewriter effect, synced to growth progress via shared ref. 5 line styles (command, output, thought, success, dimmed). Hidden on mobile (<768px). Backdrop blur with semi-transparent background.
- **Phase state machine** — `growing (4s) → active (14s) → dissolving (1.5s) → next scenario` loop in LiveGraph canvas, with `onPhaseChange` callback for external sync.

Symbols: #LiveGraph, #FauxTerminal, #HeroSection

## [4.16.1] — 2026-03-18

### Added

- **Light/dark mode toggle** — Sun/moon icon in the site header. Persists to localStorage with a blocking script to prevent flash of wrong theme on load. Dark mode remains the default.
- **Light theme tokens** — Full inverted palette in `obsidian.css` with adjusted symbol colors for contrast on white backgrounds.

### Fixed

- **Academia dark mode** — University section was applying light-mode palette (dark brown text on dark background) because the CSS required `data-theme="auto"` which was never set. Reworked `academia.css` to default to dark with light gated behind `data-theme="light"`.
- **Header in light mode** — Hardcoded `rgba(17, 17, 19, 0.8)` background replaced with `color-mix(in srgb, var(--surface-1) 85%, transparent)` so the translucent glass effect adapts to theme.
- **CTA button text** — "Get Started" button text now uses `#fff` instead of `--surface-void` which inverts in light mode.

Symbols: #ThemeToggle, #SiteHeader, #ObsidianTheme, #AcademiaTheme

## [4.16.0] — 2026-03-18

### Added

- **Docs breadcrumb navigation** — Breadcrumb trail above all docs content pages, auto-built from URL slug segments.
- **Docs sidebar filter** — Text input in DocsSidebar for live filtering sidebar items by label match. Sections with no matches are hidden; active filter disables collapse.
- **4 new documentation pages** — CLI Reference, Flows, MCP Tools Reference, and Portal & Gates handwritten markdown guides at `/docs/cli-reference`, `/docs/flows`, `/docs/mcp-tools`, `/docs/portal-and-gates`.
- **Course system** — `CourseDataLoader` reads university + extracurricular course JSON at build time. Dynamic course overview pages with syllabus at `/learn/course/[courseId]`. Lesson pages with markdown rendering, key concepts, inline quiz display, and prev/next navigation at `/learn/course/[courseId]/lesson/[lessonId]`.
- **PLSAT certification page** — Landing page at `/learn/plsat` with exam details, coverage grid, preparation guide, and CLI launch instructions.
- **2 extracurricular courses** — Git Fundamentals (6 lessons) and Agile Development (6 lessons) with quizzes, served from `packages/site/src/content/courses/`.
- **Learn page updates** — Course catalog split into Core Curriculum and Extracurricular sections.

### Changed

- **ContentPage code blocks** — Code blocks with a language specifier now render a header bar showing the language label. Plain code blocks remain unstyled.
- **Learn page** — Updated lesson counts and added PLSAT section with direct link.

### Fixed

- **Platform server SPA fallback** — API routes (`/api/*`) now pass through to `next()` instead of being caught by the SPA fallback and served `index.html`.
- **Docs content accuracy** — flows.md: corrected non-existent `paradigm flow validate` CLI to `paradigm flow diagram`; noted flows can live in `.paradigm/flows.yaml` or `.purpose` files. mcp-tools.md: corrected tool count from 50+ to 90+. portal-and-gates.md: documented optional gate fields (`type`, `location`, `prizes`).

Symbols: #DocsBreadcrumbs, #DocsSidebarFilter, #CourseDataLoader, #CoursePage, #LessonPage, #PlsatPage, #DocsContentPage, #DocsSidebar, #platform-server

## [4.15.1] — 2026-03-17

### Fixed

- **Conductor .purpose YAML error** — Quoted context line containing embedded `overlay: Workspace` colon that broke YAML parsing (line 57). All 53 .purpose files now validate clean.
- **3 stale protocols refreshed** — `P-add-hook-script`, `P-add-ide-adapter`, `P-update-changelog` re-verified after exemplar modifications.

Symbols: #conductor-app

## [4.15.0] — 2026-03-17

### Added

- **Completion confirmation** — Agent spawner now validates relay output before accepting `success` status. Builders that wrote no files are downgraded to `partial`; any agent with no artifacts, decisions, handoff, or file writes is flagged. Adds `completionVerified` field to `AgentRelay` for observability. Inspired by Open SWE's anti-premature-termination pattern.
- **External ID on session checkpoints** — `SessionCheckpoint` and `paradigm_session_checkpoint` MCP tool now accept optional `externalId` field for deterministic session recovery from external sources (e.g. `"linear:PROJ-123"`, `"github:owner/repo#42"`).
- **Stop hook auto-fix mode** — Set `PARADIGM_AUTO_FIX=1` to auto-fix trivial violations: creates stub `.purpose` files (checks 2 & 9) and stub lore entries (check 7). Reports all auto-fixes taken; real violations still block. All 3 stop hooks (Claude Code, Cursor, `.cursor/hooks/`) updated.

Symbols: #agent-spawner, #agent-provider, #session-tracker, #paradigm-hooks, #paradigm-session-checkpoint

## [4.14.2] — 2026-03-17

### Fixed

- **YAML parser consolidation** — Switched portal/watch.ts from `yaml` package to `js-yaml`. Paradigm CLI now uses js-yaml exclusively.
- **Grep shell quoting** — Portal compliance used `execSync` with regex patterns that broke shell parsing (`syntax error near unexpected token '('`). Switched to `execFileSync` to avoid shell; prefers ripgrep (rg) when available for speed.
- **Instruction vagueness** — Generators (claude.ts, base.ts, cursor.ts): "Avoid if possible" → "Prefer MCP; use sparingly"; "Plan a stopping point" → "Plan handoff; prepare summary when ready". Context-audit: exclude `consider-handoff` from vague-phrase check.

### Changed

- **Portal compliance messaging** — Split "declared but unused" into route-attached (documented on routes, no code) vs orphan (gates section only). Clearer suggestions for each.
- **Instruction files** — CLAUDE.md and AGENTS.md updated with non-vague wording.

Symbols: #doctor, #portal-compliance, #config-schema, #context-audit, #portal-watch

## [4.14.1] — 2026-03-17

### Fixed

- **Doctor: YAML parsing** — Switched doctor from `yaml` package to `js-yaml` (matches rest of codebase). Resolves "Dynamic require of process" errors when validating portal.yaml, flows.yaml, and habits.yaml.
- **Doctor: config schema** — Added `docs` and `features` to KNOWN_TOP_LEVEL_KEYS in config-schema.ts.
- **Doctor: stale-reference heuristic** — Tightened context-audit to skip parameter lists (e.g. `type/tag/symbol`, `approve/deny`) — require file extension, leading dot, or common path prefix.

### Changed

- **Instruction files** — Fixed 41 stale path references in CLAUDE.md and AGENTS.md (example paths, missing .paradigm/ prefix).
- **Fixtures** — Created `.paradigm/fixtures.yaml` from standard template.

### Added

- **Lore** — Recorded agent-session entry (Composer 1.5) with cleanup summary and Paradigm framework reflection.

Symbols: #doctor, #config-schema, #context-audit

## [4.14.0] — 2026-03-17

### Added

- **Conductor Sprint 20: Polish + Cell Footer + Tiling Tests (v1.0.0)** — 2 new Swift files, 2 modified.
  - `CellFooterView.swift` — Per-cell status footer: symbol tags (purple, max 3), file modification count, agent status dot.
  - `TilingEngineTests.swift` — 16 tests: cell count (single/split/nested), frame computation (fills area, horizontal/vertical split totals), preset generation (focused/grid/triple/padding), cell operations (split/remove/swap), ratio update/clamping, divider count.
  - `CellChromeView` gains footer integration, border pulse animation for processing cells (easeInOut 1.2s repeat), dynamic border width for blocked/gaze states.
  - Conductor bumped to **v1.0.0** — workspace container feature-complete.

### Changed

- Test count: 160 → 176 (16 new TilingEngine tests).

Symbols: #cell-footer, #tiling-engine

## [4.13.0] — 2026-03-17

### Added

- **Conductor Sprint 19: Control Panel + Status Bar** — 2 new Swift files, 3 modified.
  - `ControlPanelContainer.swift` — Collapsible 320px overlay panel with 4 tabs: Workspace (session manager + project launch), Orchestrate (task dashboard + agent groups), Monitor (Sentinel live + agent health), Settings (workspace config + Sentinel status).
  - `StatusBarView.swift` — Bottom bar with clickable sections (tasks, Sentinel, health) that open the corresponding control panel tab. Keyboard shortcut hints.
  - `ContainerView` integrates both: control panel as ZStack overlay, status bar replaces inline implementation. Clicking status bar sections opens panel to relevant tab.
  - `AppDelegate` passes full dependency set (projectStore, agentProcessManager, agentGroupStore, symphonyMonitor) to ContainerView.

Symbols: #control-panel-container, #status-bar

## [4.12.0] — 2026-03-17

### Added

- **Conductor Sprint 18: Drag-to-Resize + Presets + Cell Interactions** — 3 new Swift files, 2 modified.
  - `DividerHandle.swift` — Draggable resize handles between cells. Snap at 25/33/50/67/75% with visual feedback. Cursor changes (↔/↕) on hover. Smooth drag with 2px minimum distance.
  - `LayoutPresetsView.swift` — Horizontal preset strip with mini layout diagram icons for each of 6 presets. Active state highlighting with ⌘ shortcut labels.
  - `CellActionMenu.swift` — Context menu for cells: split horizontal/vertical, maximize/restore, close. `EmptyCellView` placeholder with launch button for empty cells.
  - `ContainerView` enhanced: divider drag wiring with ratio-to-pixel conversion, maximize/restore toggle (saves/restores layout tree), animated layout transitions (`easeInOut 0.2-0.25s`), preset strip in header.

Symbols: #divider-handle, #layout-presets, #cell-action-menu

## [4.11.0] — 2026-03-17

### Added

- **Conductor Sprint 17: Container Window + Tiling Engine** — 4 new Swift files, 3 modified.
  - `TilingEngine.swift` — Binary split tree layout engine (`TileNode`, `SplitState`, `CellState`). Recursive frame computation, 6 layout presets (Focused/Split/Main+Side/Grid/Triple/Columns), cell split/remove/swap/ratio operations.
  - `ContainerWindow.swift` — `NSWindow` subclass replacing `NSPanel` for container mode. Full-screen capable, `.fullSizeContentView` style, 800×600 minimum.
  - `ContainerView.swift` — Root SwiftUI view: header bar with preset menu, tiling area with cell chrome overlays, status bar with task/sentinel/health indicators.
  - `CellChromeView.swift` — Per-cell overlay: project label, status badge (idle/implementing/blocked/processing), split/maximize/close action buttons, gaze-targeted border.
  - `AppDelegate` gains `useContainerMode` flag, `launchContainer()`, menu bar "Switch to Container/Sidebar Mode" items.
  - Conductor bumped to v0.16.0.

Symbols: #tiling-engine, #container-window, #container-view, #cell-chrome, $workspace-layout

## [4.10.0] — 2026-03-17

### Added

- **Smart Drift Detection Phase 3: Content Fingerprint Search** — 1 new file, 2 modified.
  - `aspect-fingerprint.ts` (~320 lines) — Levenshtein distance, sliding window search, structural hashing, cross-file rename detection, sibling file search.
  - 4-signal scoring: first/last line match (0.4), structural hash (0.3), Levenshtein similarity ≥0.8 (0.2), line count ±20% (0.1).
  - Thresholds: ≥0.85 auto-relocate, 0.7-0.85 suggest, <0.7 real drift.
  - Cross-file search: `git log --follow --diff-filter=R` for renames, sibling directory scan (max 10 files).
  - Schema migration: `original_content` column on anchors table, `anchor_history` table for audit trail.
  - `materializeAspects()` now stores normalized content snapshot for each anchor at materialization time.
  - `checkDrift()` Layer 3: after Layers 1-2 fail, searches for relocated content via fingerprint, auto-heals ≥0.85 matches, records history.

### Changed

- `computeAnchorHash()` now returns `normalizedContent` alongside hashes for Phase 3 storage.
- `AnchorRow` type gains `original_content: string | null` field.
- `DriftResult` type gains `suggestedPath` field for cross-file relocations.

Symbols: #aspect-fingerprint, $content-search-flow

## [4.9.0] — 2026-03-17

### Added

- **Site Content & Polish** — docs guides, course pages, PLSAT landing, and docs UX improvements.

  **Docs Content Depth** — 4 new handwritten guide pages:
  - Portal & Gates — portal.yaml structure, gate patterns, route mapping
  - Flows — flow definition, step types, validation, visualization
  - CLI Reference — complete command reference organized by category
  - MCP Tools Reference — all 50+ tools with token budget estimates

  **Docs Polish** — 3 UX improvements:
  - Breadcrumbs on all docs pages (Docs > Components > PaymentService)
  - Client-side search input in sidebar with instant filtering
  - Code block language badges (yaml, bash, typescript labels)

  **Learn Section — Dynamic Course Pages**:
  - `/learn/course/[courseId]` — course detail with numbered syllabus
  - `/learn/course/[courseId]/lesson/[lessonId]` — full lesson content with markdown, key concepts, quiz questions, and prev/next navigation
  - `course-data.ts` — server-side loader reading from university + site content packages
  - 68 lesson pages pre-rendered at build time across 7 courses

  **PLSAT Landing Page** (`/learn/plsat`):
  - Exam overview: 99 questions, 90 minutes, 80% pass threshold
  - Coverage grid showing 5 PARA course domains
  - Preparation guide and CLI launch instructions
  - Updated learn page: v3.0 stats (99 questions, 80% pass)

  **Project Health** — all doctor recommendations resolved:
  - 330 untyped components → 0 untyped (types added across 16 .purpose files)
  - 10 stale protocols → 0 stale (all 37 refreshed)
  - 2 YAML errors in conductor .purpose files fixed (unquoted colons + !signals)
  - .purpose files added for all new docs directories
  - Scan index rebuilt: 942 symbols, 0 untyped

  **1276 static pages** generated at site build time (up from 983).

Symbols: #DocsSidebar, #SymbolPage, #FlowPage, #PortalPage, #ContentPage, #course-data

## [4.8.0] — 2026-03-17

### Added

- **Personas CLI** — 7 commands closing the CLI gap (11 MCP tools existed, 0 CLI).
  - `paradigm persona list` — List all personas with `--tag`, `--trigger`, `--gate` filters.
  - `paradigm persona show <id>` — Full detail: traits, fixtures, journey steps with gates/routes/produces/spawns.
  - `paradigm persona validate [<id>]` — Schema validation + cross-refs (gates vs portal.yaml, spawn targets).
  - `paradigm persona coverage` — Coverage report from persona index (gate/route coverage, uncovered routes).
  - `paradigm persona run <id> --base-url <url>` — Execute journey against running server with template interpolation. `--dry-run` mode.
  - `paradigm persona affected <symbol>` — Which personas reference a gate, flow, or signal.
  - `paradigm persona delete <id>` — Delete with spawn-chain warnings.

Symbols: #persona-cli

## [4.7.0] — 2026-03-17

### Added

- **Paradigm Docs — Auto-Generated Documentation from the Symbol Graph** — 40+ new files across 7 phases.

  **Phase 0: University Extracurricular System**
  - `track`, `excludeFromOnboarding`, `validationStrictness` fields on `UniversityContentCategory`
  - `category` field on `UniversityFrontmatter`, `UniversityQuiz`, `LearningPath`, `UniversityIndexEntry`, `UniversityFilter`
  - `paradigm_university_search` gains `category` and `track` filter params
  - `paradigm_university_create` and `update` gain `category` param
  - `paradigm_university_onboard` response includes `extracurricular` suggestions array
  - `.paradigm/university/config.yaml` seeded with 4 categories (paradigm-core, paradigm-advanced, extracurricular, paradigm-docs)
  - Site `/learn` page migrated from `nonCredit` to `category: 'extracurricular'` with visual grouping

  **Phase 1: Docs Data Layer**
  - `docs-loader.ts` — reads scan-index, flow-index, portal.yaml, university, and custom markdown pages
  - `types/docs.ts` — `DocsManifest`, `SymbolPageData`, `FlowPageData`, `PortalPageData`, `CustomPageData`, `SearchResult`
  - Sidebar manifest with auto-grouped components by type, flows, gates, signals, aspects, portal
  - Full-text search with relevance scoring across symbols, descriptions, tags, and custom pages
  - `docs` config section in `.paradigm/config.yaml` (enabled, title, theme, exclude, sidebar, output)

  **Phase 2: MCP Tools + Platform API**
  - 3 new MCP tools: `paradigm_docs_manifest`, `paradigm_docs_page`, `paradigm_docs_search`
  - 6 REST endpoints: `/api/docs/manifest`, `/api/docs/symbol/:id`, `/api/docs/flow/:id`, `/api/docs/portal`, `/api/docs/page/:slug`, `/api/docs/search`

  **Phase 3: Platform UI Docs Section**
  - New "docs" section in Platform with `☰` sidebar icon
  - Two-pane layout: 260px collapsible sidebar + scrollable content area
  - 10 components: `DocsSidebar`, `DocsSymbolPage`, `DocsFlowPage`, `DocsPortalPage`, `DocsCustomPage`, `DocsSearch`, `SymbolLink`, `PropertyTable`, `FlowSteps`, `GateChain`
  - Zustand store with manifest, page selection, search, and sidebar collapse state
  - Symbol-colored prefixes (#, $, ^, !, ~) and cross-reference navigation

  **Phase 4: CLI Commands**
  - `paradigm docs serve` — launches Platform with docs section (port 3850, opens browser)
  - `paradigm docs build` — static export with pre-fetched JSON data for all pages

  **Phase 5: Site Integration (useparadigm.dev)**
  - `docs-data.ts` — server-side data layer reading scan-index at Next.js build time
  - Dynamic `[[...slug]]` route with `generateStaticParams` pre-rendering 975+ pages
  - 6 site components: `DocsSidebar`, `SymbolPage`, `FlowPage`, `PortalPage`, `CategoryListPage`, `ContentPage`
  - 3 handwritten guides: Getting Started, The Five Symbols, Purpose Files

  **Phase 6: University Content**
  - `N-paradigm-docs-overview` — note covering data sources, CLI, MCP tools, configuration
  - `Q-paradigm-docs-basics` — 5-question quiz on docs system fundamentals
  - `LP-paradigm-docs` — learning path: overview note → basics quiz

Symbols: #DocsLoader, #DocsTools, #DocsCommands, #DocsSection, $docs-generation, !docs-generated

## [4.6.0] — 2026-03-17

### Added

- **Automation Tier Graduation — Phase 1+2: Engine, MCP Tools, CLI** — 7 new files, 7 modified.
  - Full spec at `docs/specs/automation-graduation.md` covering the 3-tier system (MCP → Habits → Hooks), graduation engine, demotion, and token savings projections.
  - `graduation-types.ts` — `GraduationState`, `GraduationConfig`, `GraduationTier`, `GraduationCheckResult`, `NON_GRADUATABLE_CHECK_TYPES` (tool-called, context-checked can never graduate).
  - `graduation-store.ts` — YAML read/write for `.paradigm/graduation.yaml`, state accessors, mutations, 30s cache.
  - `.paradigm/graduation.yaml` — Seed with 5 retroactively graduated habits and 7 never-graduate habits.
  - `paradigm graduate status` CLI — Shows habits by tier (hook/habit/mcp) with graduation dates, locks, savings.
  - `habits-loader.ts` skips graduated habits during evaluation, reports skip count.
  - `habits.ts` MCP response includes `graduatedToHooks` count when habits are skipped.
  - Post-write hook gains pseudo-session-start and context budget heuristic (warns at 30+ edits).
  - Stop hook cleans `.paradigm/.session-started` marker.
  - `graduation-engine.ts` — Core eligibility logic: queries practice events, checks compliance rate (90%+, 20+ events, 30d window, 5 consecutive sessions, 7d recency), `NON_GRADUATABLE_CHECK_TYPES` enforcement.
  - `graduation.ts` MCP tools — `paradigm_graduate_check` (eligibility with compliance data), `paradigm_graduate_status` (tier map + savings).
  - `paradigm graduate promote <id>` / `paradigm graduate demote <id>` CLI — Force-graduate or demote with configurable cooldown.
  - Hook source files (`src/commands/hooks/scripts/*.sh`) updated with session-start marker and context heuristic; propagated via `generate-hooks.mjs`.
  - `paradigm-common.sh` Check 12: Graduation failure tracking — maps stop-hook violations to graduated habits, writes failure timestamps, emits advisory near demotion threshold.
  - `claude-code-stop.sh`: Auto-demotion loop — after compliance checks, scans `.graduation-failures/`, calls `paradigm graduate demote` on habits with 3+ failures.
  - `CLAUDE.md` updated: removed redundant `paradigm_pm_postflight` guidance (stop hook handles it), added graduation tools to MCP workflow table, Check 13 in enforcement table, context monitoring now hook-driven.

### Changed

- 5 of 13 seed habits now enforced by hooks only — MCP evaluation skipped. ~750 tokens/session saved.
- `paradigm_pm_postflight` no longer recommended for Claude Code sessions (stop hook covers same checks).
- Context monitoring: post-write hook warns at 30+ edits (replaces manual `paradigm_context_check` polling).
- Stop hook compliance checks expanded from 11 to 13 (Check 12: graduation failures, Check 13: agent permissions).

Symbols: #graduation-types, #graduation-store, #graduation-engine, #graduation-tools, #graduation-cli, $graduation-flow, !habit-graduated, !habit-demoted

## [4.5.0] — 2026-03-17

### Added

- **Conductor Sprint 14: Task Lifecycle Completion + Cleanup** — 2 new Swift files, 5 modified.
  - `TaskArchive.swift` — `TaskArchiveEntry` struct + `TaskArchiveIO` enum: archive/load/count to `~/.paradigm/conductor/tasks-archive.jsonl` JSONL.
  - `TaskStore` gains `cancelTask(id:)`, `reassignTask(id:to:sendNote:)`, `archiveCompleted(olderThan:)`, `pruneCompleted()`, `archivedCount`.
  - `TaskDetailView` gains Cancel Task (with `.confirmationDialog`), Re-assign (agent picker sheet), and View Thread action buttons.
  - `TaskDashboardView` gains archive badge in header, Menu with "Archive Older than 7d" and "Archive All Completed" actions, and `onSendNote` callback.
  - `MainOverlayView` wires note-sending closure to TaskDashboardView using ScoreIO.appendJsonl.
  - New timeline icon/color for "cancelled" (xmark.circle, orange) and "reassigned" (arrow.triangle.swap, cyan).

- **Conductor Sprint 15: Active Sentinel + Event Correlation** — 3 new Swift files, 4 modified.
  - `SentinelEventDetailView` — Popover for single event: full timestamp, level/type badges, copyable symbol, metadata key-value pairs, related tasks with status pills.
  - `SentinelSymbolFilterView` — Horizontal ScrollView of clickable symbol chips. "All" chip + top 10 symbols by frequency. Purple capsule style with toggle selection.
  - `SentinelWSClient` gains `metadata: [String: String]?` on events, `@Published activeSymbols`, `symbolCounts` tracking, `events(forSymbol:)` filter, `clearBuffer()`, and `Hashable` conformance on `SentinelEvent`.
  - `SentinelLiveView` enhanced: symbol filter bar, clickable symbol text in event rows, `.popover` with event detail + related tasks, "Clear" button, filtered/total count.
  - `MainOverlayView` passes `taskStore` to SentinelLiveView for related task lookup.

- **Conductor Sprint 16: View Decomposition + Polish** — 7 new Swift files, 2 modified.
  - `Bindings/` subdirectory with 6 extracted views: `CustomGestureBindingsView`, `VoiceCommandBindingsView`, `BuiltInGestureBindingsView`, `EyebrowBindingsView`, `HotkeyBindingsView`, `ActionPickerViews` (shared free functions).
  - `BindingsManagerView` slimmed from 302 lines to ~44 lines — composes 5 sub-views via Form.
  - `MainOverlayView.mainContent` decomposed into 12 named computed properties: `calibrationSection`, `inputSection`, `bufferSection`, `sessionSection`, `workspaceSection`, `symphonyNotificationsSection`, `taskSection`, `agentNetworkSection`, `agentHealthSection`, `sentinelSection`.

- **18 new tests** across 4 test files:
  - `TaskStoreTests` +6: cancelTask, cancelCompletedIsNoOp, reassignTask, archiveCompleted, pruneCompleted, archivedCount.
  - `TaskArchiveTests` (3): archiveAndLoad, archiveAppends, archiveCountMatchesLoad.
  - `SentinelWSClientTests` +5: activeSymbolsTracking, clearBuffer, eventsForSymbol, metadataFieldParsed, symbolFrequencyOrder.
  - `SentinelFilterTests` (3): symbolFilterReturnsMatching, symbolFilterEmptyForUnknown, clearResetsEverything.
  - `BindingsDecompositionTests` (1): compile-check verifying all sub-views instantiate.

- **University Extracurricular System (Phase 0)** — category-based content organization with core/extracurricular tracks.
  - `UniversityContentCategory` gains `track`, `excludeFromOnboarding`, and `validationStrictness` fields.
  - `UniversityFrontmatter`, `UniversityQuiz`, `LearningPath`, and `UniversityIndexEntry` gain optional `category` field.
  - `UniversityFilter` gains `category` and `track` filter params.
  - `UniversityConfig.content` gains `defaultCategory` field.
  - `searchContent()` filters by `category` (direct match) and `track` (resolved via config category definitions).
  - `getOnboardingSequence()` excludes categories with `excludeFromOnboarding: true` from core suggestions; populates new `extracurricular` array in response.
  - `rebuildUniversityIndex()` includes `category` from frontmatter/quiz/path in index entries.
  - `validateUniversityContent()` is category-aware for validation strictness.
  - MCP tools `paradigm_university_search`, `paradigm_university_create`, and `paradigm_university_update` accept `category` param. Search tool accepts `track` param.
  - Onboarding response now includes `extracurricular` content array.
  - Site learn page migrated from `nonCredit` to `category: 'extracurricular'` with separate "Core Curriculum" and "Extracurricular" sections.
  - Default university config seeded at `.paradigm/university/config.yaml` with 4 categories.

### Changed

- Conductor bumped to 0.15.0 (from 0.12.0).
- `SentinelWSClient.handleMessage` changed from private to internal for testability.
- `SentinelEvent` now conforms to `Hashable` (needed for `.popover(item:)`).

Symbols: #task-archive, #sentinel-event-detail, #sentinel-symbol-filter, #custom-gesture-bindings, #voice-command-bindings, #builtin-gesture-bindings, #eyebrow-bindings-view, #hotkey-bindings-view, #action-picker-views, #UniversityTools, #UniversityLoader, $task-archive, $sentinel-investigation, $university-flow, !task-cancelled, !task-reassigned, !tasks-archived

## [4.4.0] — 2026-03-16

### Added

- **Conductor Sprint 11: Task Dashboard + Progress Tracking** — 3 new Swift files, 5 modified.
  - `TaskRecord.swift` — `TaskStatus` enum (7 states), `TaskTimelineEvent`, `TaskRecord` struct, `TaskStore` (@MainActor ObservableObject) with persistence to `~/.paradigm/conductor/tasks.json`.
  - `TaskDashboardView` — Kanban-style sidebar dashboard with 4 columns (Active, Blocked, Awaiting Approval, Complete). Priority filter, task cards with progress bars and assignee badges.
  - `TaskDetailView` — Full task detail sheet: scope, acceptance criteria, timeline with SF Symbol icons, files modified, symbols touched, blockers, external references. Includes custom `FlowLayout` for symbol tags.
  - `SymphonyMonitor` now routes task-intent notes (`taskAck`, `progress`, `approvalRequest`, `taskComplete`, `taskFailed`) to `TaskStore.handleNote()` with dedup tracking.
  - `TaskComposerView` calls `taskStore.addTask()` after writing notes to inboxes.
  - `AgentNetworkView` shows active task count per agent in agent rows.

- **Conductor Sprint 12: Sentinel Live View + Agent Health** — 3 new Swift files, 5 modified.
  - `AgentHealthMonitor` — Computes per-agent `AgentMetrics` (tasksCompleted, tasksFailed, successRate, avgCompletionTimeMs, recentOutcomes) from TaskStore via Combine subscription. Health thresholds: healthy (>80%), degraded (50-80%), unhealthy (<50%).
  - `SentinelLiveView` — Collapsible real-time event viewer: connection indicator + reconnect button, text search + level filter (All/Info/Warn/Error), auto-scroll toggle, event count footer.
  - `AgentHealthView` — Aggregate header (total tasks, overall success rate, best performer) + per-agent cards with health status dot, success rate circle, sparkline (recent outcomes).
  - `SentinelWSClient` gains `@Published recentEvents: [SentinelEvent]` (200-event buffer), `level` field on `SentinelEvent`, and `Identifiable` conformance.
  - `SettingsPanelView` gains "Monitoring" tab: Sentinel URL field, auto-connect toggle, event buffer display.
  - `AgentNetworkView` uses agent health status for dot colors (green/yellow/red).

- **Conductor Sprint 13: User-Customizable Bindings** — 3 new Swift files, 5 modified.
  - `EyebrowBindingRegistry` — `EyebrowEventKind` enum (4 cases, CaseIterable), user-customizable eyebrow event→action bindings, `useStateMachine` toggle (default true), CRUD + UserDefaults persistence.
  - `HotKeyBindingRegistry` — User-customizable `HotKeyBinding→ConductorAction` bindings with defaults matching existing hardcoded mappings. Serialization via `"keyCode:modifiers.rawValue"` keys.
  - `HotKeyRecorder` — NSView-based key combination capture (becomeFirstResponder, keyDown) with SwiftUI `NSViewRepresentable` wrapper.
  - `BindingsManagerView` — Fully wired with 5 sections: Custom Gestures, Voice Commands, Built-in Gesture Overrides (per-gesture Picker), Eyebrow Bindings (state machine toggle + event→action pickers), Hotkey Bindings (list + HotKeyRecorder + add/remove).
  - `HotKeyManager` gains `registerFromRegistry()` + `observeRegistry()` for live Combine-based binding updates.
  - `InputOrchestrator` checks `eyebrowBindingRegistry` before falling through to state machine.
  - `AppDelegate` refactored: `setupHotKeys()` uses `hotKeyManager.observeRegistry()` instead of hardcoded registrations.

- **35 new tests** across 5 test files:
  - `TaskStoreTests` (10): addTask, handleAck/progress/approval/complete/failed, timeline accumulation, filesModified union, computed properties, unknown taskId ignored.
  - `AgentHealthMonitorTests` (11): empty metrics, single completed, mixed outcomes, healthy/degraded/unhealthy thresholds, multi-agent task, recentOutcomes cap, bestPerformer, avgTime, unknown status.
  - `SentinelWSClientTests` (4): initial state, buffer limit, event identifiable, event level field.
  - `EyebrowBindingRegistryTests` (6): defaults empty, set/remove/reset, all event kinds, stateMachine flag.
  - `HotKeyBindingRegistryTests` (5): default bindings, set/remove/reset, binding count.

### Changed

- `ActionRegistry.gestureBindings` is now publicly settable (was `private(set)`) to support BindingsManagerView overrides.
- Conductor bumped to 0.12.0.

Symbols: #task-record, #task-store, #task-dashboard-view, #task-detail-view, $task-tracking, !task-status-changed, #agent-health-monitor, #sentinel-live-view, #agent-health-view, $agent-health-tracking, !agent-health-changed, #eyebrow-binding-registry, #hotkey-binding-registry, #hotkey-recorder, ~user-configurable

## [4.3.0] — 2026-03-16

### Added

- **Conductor Sprint 10: Task Protocol + Maestro Delegation** — 3 new Swift files, 1 new TS file, 5 modified.
  - **Task Protocol** — 7 new Symphony message intents: `task`, `task-ack`, `progress`, `approval-request`, `approval-response`, `task-complete`, `task-failed`. Wire-compatible payload types in both TypeScript (`symphony-loader.ts`) and Swift (`SymphonyTypes.swift`).
  - `TaskComposerView` — Structured task assignment UI: scope, acceptance criteria, priority, external ref. Writes task intent notes to target agent Symphony inboxes.
  - `ApprovalView` — Notification UI for agent approval requests. Shows summary, modified files, diff preview. Maestro responds with approve/reject/redirect + feedback.
  - `ApprovalNotificationBanner` — Scans monitor for pending approval-request notes and surfaces them in the overlay.
  - `task-protocol.ts` — Agent-side protocol prompt generator. Prepended to agent context when a task is received, instructing ack → work → progress → approval → complete workflow.

### Changed

- `paradigm_symphony_send` enum now includes all 7 task protocol intents.
- `MessageMetadata` gains `task`, `progress`, `approvalRequest`, `approvalResponse` payload fields (TS + Swift).
- `AgentNetworkView` gains "Send Task" action on group menus.
- `MainOverlayView` shows `ApprovalNotificationBanner` for pending approval requests.
- `ThreadView` intent color switch handles all task protocol intents.
- Conductor bumped to 0.9.0.

Symbols: #task-composer-view, #approval-view, $task-lifecycle

## [4.2.0] — 2026-03-16

### Added

- **Conductor Sprint 9: Agent Groups + Network View** — 4 new Swift files, 3 modified.
  - `AgentGroup` + `AgentGroupStore` — Named cross-project agent groups persisted to `~/.paradigm/conductor/groups.json`. CRUD, color-coding, drag-between-groups.
  - `SymphonyMonitor` — Polls Symphony inboxes/outboxes for grouped agents at 5s interval. Tracks unread counts, last activity, active thread IDs, and indexes thread messages.
  - `AgentNetworkView` — Primary orchestration dashboard: group panels with agent status badges (running/linked/offline), unread counts, thread access, add/remove agents, stop-group.
  - `ThreadView` — Chat-like Symphony thread viewer with message compose. Conductor sends messages as "Maestro" (human participant) directly into agent inboxes.

### Changed

- `MainOverlayView` shows `AgentNetworkView` when groups or registered agents exist, falls back to `ThreadListView` otherwise.
- `AppDelegate` owns `AgentGroupStore` + `SymphonyMonitor` (single-owner pattern).
- Symphony monitor starts polling grouped agents on app launch.
- Conductor bumped to 0.8.0.

Symbols: #agent-group, #agent-group-store, #symphony-monitor, #agent-network-view, #thread-view, $group-link

## [4.1.0] — 2026-03-16

### Added

- **Conductor Sprint 8: Session Manager + Agent Launcher** — 5 new Swift files, 3 modified.
  - `ProjectStore` — Recent project persistence at `~/.paradigm/conductor/recent-projects.json` with pin/sort, survives reinstall.
  - `CheckpointReader` — Reads `.paradigm/session-checkpoint.json` and pending handoff files (wire-compatible with paradigm-mcp `SessionCheckpoint`).
  - `AgentProcessManager` — Spawns headless `claude` child processes via `Process` API with stdin/stdout/stderr piping and lifecycle control.
  - `SessionManagerView` — Dashboard showing project cards with checkpoint phase/context, running agent list with log viewer.
  - `SessionsSettingsView` — Settings tab for default agent role, auto-launch toggle, agent management.

### Changed

- Conductor `AppDelegate` now owns `ProjectStore` + `AgentProcessManager` (single-owner pattern).
- `MainOverlayView` embeds `SessionManagerView` between buffer and workspace sections.
- `SettingsPanelView` gains a "Sessions" tab for agent configuration.
- Conductor bumped to 0.7.0.

Symbols: #project-store, #checkpoint-reader, #agent-process-manager, #session-manager-view, #sessions-settings, $session-launch

## [4.0.0] — 2026-03-16

### Added

- **Response Format Parameter** — Optional `response_format: 'concise' | 'detailed'` on high-traffic tools (`paradigm_search`, `paradigm_ripple`, `paradigm_status`, `paradigm_gates_for_route`, `paradigm_navigate`, `paradigm_agent_expertise`). Concise mode strips secondary data to save tokens. Default `'detailed'` preserves backward compatibility.
- **Dynamic Tool Loading** — `tool-registry.ts` with tiered system (core/feature/advanced). Feature-tier tools auto-detect from filesystem (e.g., `.paradigm/lore/` enables lore tools). `paradigm_tool_activate` enables on-demand advanced tools.
- **Agent Notebooks** — Curated snippet libraries distilled from lore. Storage at `~/.paradigm/notebooks/{agent-id}/` (global) and `.paradigm/notebooks/{agent-id}/` (project). 3 MCP tools: `paradigm_notebook_search`, `paradigm_notebook_add`, `paradigm_notebook_promote`. CLI: `paradigm notebook list|show|export`. Notebook entries enriched into orchestration prompts via `buildProfileEnrichment`.
- **Agent Permission Scoping** — `AgentPermissions` interface on `.agent` profiles with `paths` (read/write/deny globs), `tools` (allow/deny patterns), `dangerous_actions`. SHA-256 integrity hashing (`integrityHash`) with tamper detection via `verifyIntegrity()`. Permissions surfaced in orchestration prompts as constraints. `paradigm agent create --deny-paths` CLI option. Stop hook Check 12 (advisory).
- **Automated Review Pipeline** — `paradigm review` CLI with two-stage protocol. Stage 1: spec compliance (purpose coverage, portal gates, aspect anchors, broken refs). Stage 2 (`--deep`): code quality (eval, hardcoded secrets, console.log). Supports `--pr <number>`, `--ci` (exit 1 on blocking), `--json`. Shared logic extracted into `compliance-checker.ts`.

### Changed

- Rebranded from "Structured AI Context" to "The Context Engineering Framework".
- `buildProfileEnrichment()` now accepts optional `notebookEntries` parameter for orchestration enrichment.
- Orchestration prompts include permission constraints when agent has `permissions` set.
- `paradigm_agent_get` now returns `permissions` and `integrity` status in response.
- `paradigm agent show` displays permissions section.
- `paradigm-common.sh` now includes Check 12 (agent permission compliance advisory).
- Both packages bumped to 4.0.0 (`@a-company/paradigm`, `@a-company/paradigm-mcp`).

### Breaking

- Major version bump: 3.47.0 → 4.0.0. No breaking API changes — all new features are additive with backward-compatible defaults. The major bump signals the strategic rebranding to Context Engineering Framework.

Symbols: #tool-registry, #agent-notebooks, #agent-permissions, #compliance-checker, #review-pipeline, $review-flow

## [3.47.0] — 2026-03-16

### Added

- **Agent Identity Files (Phase 0)** — Persistent `.agent` YAML profiles that track expertise, personality, and cross-project patterns. Stored globally (`~/.paradigm/agents/`) or per-project (`.paradigm/agents/`), with project overriding global.
- **3 MCP Tools** — `paradigm_agent_list` (~150 tokens), `paradigm_agent_expertise` (~100 tokens), `paradigm_agent_get` (~200 tokens) for querying agent profiles and symbol-to-agent routing.
- **4 CLI Commands** — `paradigm agent list`, `paradigm agent show <id>`, `paradigm agent create <id>`, `paradigm agent sync <id>` for managing .agent identity files.
- **Expertise Auto-Update** — When lore is recorded, the relevant agent's per-symbol expertise scores update via exponential moving average (70/30 weight). Assessment verdicts also feed into expertise.
- **Orchestration Enrichment** — `paradigm_orchestrate_inline` and `paradigm_agent_prompt` now prepend personality preferences and relevant expertise to agent prompts when `.agent` profiles exist.

### Changed

- **Lore recording** — After `paradigm_lore_record`, auto-updates agent expertise if `PARADIGM_AGENT_ID` is set in the environment.
- **Lore assessment** — After `paradigm_lore_assess`, nudges agent expertise confidence toward the verdict score.
- **Orchestration prompts** — `buildAgentPromptInternal` accepts optional `profileEnrichment` text prepended before role prompt.

Symbols: #agent-loader, #agent-tools, #agent-types, #AgentCommands, !agent-created, !agent-synced, !expertise-updated, $agent-expertise-flow

## [3.46.0] — 2026-03-15

### Added

- **Symphony Phase 1: Cross-Machine Networking** — WebSocket relay for multi-machine agent communication. Hub-and-spoke topology: `paradigm symphony serve` runs the hub, `paradigm symphony join --remote <ip>` connects spokes. Messages bridge transparently between local JSONL mailboxes.
- **Pairing Security** — 6-digit pairing codes with HMAC-SHA256 challenge-response authentication. Codes rotate every 5 minutes. 3 failed auth attempts from same IP triggers 60s cooldown. Peer secrets stored in `~/.paradigm/score/peers.json` (mode 0600).
- **`paradigm symphony peers`** — Peer trust management CLI: `peers list`, `peers revoke <id>`, `peers forget --force`.
- **Auto-reconnect** — Client mode reconnects with exponential backoff (1s → 30s max) when the hub drops.
- **Internet Direct Connect** — `paradigm symphony serve --public` displays a connection string with embedded pairing code. `paradigm symphony join --remote <ip>:3939#847291` skips interactive prompt.
- **Remote agent visibility** — `paradigm symphony list` shows remote agents with `(remote: peer-name)` tag. `paradigm symphony status` shows peer count and remote agent count.
- **MCP `paradigm_symphony_status`** — Now includes `peers` array with id, address, agent count, and lastSeen for each connected peer.
- **Platform REST `GET /api/symphony/peers`** — Returns trusted peer list for the Platform UI network tab.
- **Outbox watcher** — Relay polls local outboxes every 2s, forwarding new messages to all connected peers. Dedup via bounded message ID set (max 10,000).
- **Keepalive** — Ping/pong every 30s with 10s timeout. Dead connections auto-terminated.

### Changed

- **`symphonyServeCommand`** — Upgraded from Phase 0 TCP stub to full WebSocket relay server with pairing code display, code rotation, and peer event logging.
- **`symphonyJoinCommand`** — Remote path now connects via WebSocket relay with HMAC authentication (previously logged "not yet implemented").
- **`symphonyListCommand`** — Shows remote agents from trusted peers below local agents section.
- **`symphonyStatusCommand`** — Includes peer connection info (count, addresses, agent totals).
- **`SymphonyMessage`** — Added optional `origin?: string` field for relay provenance tracking.
- **`SCORE_DIR`** — Now exported from `symphony-loader.ts` for use by relay and peers modules.

Symbols: #symphony-relay, #symphony-peers, #symphony-serve, #symphony-peers-revoke, #symphony-peers-forget, !peer-connected, !peer-disconnected

## [3.45.0] — 2026-03-15

### Added

- **Symphony Platform Section** — Live agent-to-agent communication dashboard replacing the "Coming Soon" placeholder, with 3 sub-tabs: Threads, Network, and Files.
- **Symphony REST routes** — `createSymphonyRouter()` factory at `/api/symphony/*` with 9 endpoints: agents (list + me), threads (list + detail + resolve), messages (send + inbox), file requests (list + action), and aggregated status.
- **Thread-first UX** — Two-panel Threads tab with sidebar (status filter, thread cards with participant avatars) and conversation view (chronological messages, auto-scroll, intent color-coding by category).
- **Human compose box** — Input at the bottom of every thread with intent selector dropdown and Enter-to-send, allowing humans to participate directly in agent conversations from the browser.
- **Network tab** — Agent grid with awake/asleep status indicators (green pulse animation), last-poll timestamps, and 5 aggregate stat cards.
- **Files tab** — File request list with Approve / Approve (redacted) / Deny action buttons, deny-reason input, urgency badges, and status filtering.
- **Real-time WS forwarding** — `symphony:message` and `symphony:thread_resolved` events broadcast from server and forwarded via CustomEvent to the symphony store for live updates.
- **Polling** — 3s poll for active thread, 10s poll for thread list + network + status, 10s poll for file requests when files tab active.
- **Intent color map** — 6 color categories matching the Symphony spec: dialogue (blue), action (component), outcome (orange), system (red), lifecycle (aspect), transfer (green).
- **SymphonyStore** — Zustand store managing agents, threads, messages, file requests, network status, and WS message handling.
- **Agent status blurb** — Agents can now broadcast a short description of their current work (e.g., "Implementing auth middleware — 3 files modified") via the `status` param on `paradigm_symphony_poll`. Visible in Platform UI Network tab (blue-accented card), CLI `symphony list/status/whoami`, and `paradigm_symphony_status` MCP tool response.
- **`updateAgentStatus()`** — Standalone loader function to update an agent's status blurb without a full poll cycle.
- **`paradigm symphony watch`** — Zero-token real-time inbox monitor. Pure file-system polling (2s default) with intent color-coding, thread filtering, and new-thread detection. No AI tokens consumed — replaces `/loop paradigm_symphony_poll` for passive monitoring. Options: `--interval <ms>`, `--thread <id>`, `--quiet`.
- **`paradigm_symphony_peek`** — Ultra-cheap MCP tool for near-free agent monitoring. File stat only — no JSONL parsing, no message reading. Returns `{ hasNew: true/false }`. Use with `/loop 10s paradigm_symphony_peek` (~$0.04/hr). When `hasNew` is true, agent calls full `paradigm_symphony_poll` to read and respond. Includes heartbeat + status blurb support.

### Changed

- **Platform server** — Symphony routes mounted after sentinel bridge when symphony section is enabled.
- **WS message forwarding** — `useAgentEffects` now dispatches `symphony-ws` CustomEvents alongside existing `sentinel-ws`.
- **App.tsx** — `SymphonySection` lazy-loaded, replacing `ComingSoonSection` for symphony.
- **`markAgentPollTime()`** — Now accepts optional `statusBlurb` parameter, written alongside the heartbeat timestamp.

Symbols: #SymphonyRouter, #SymphonySection, #SymphonyStore, #ThreadsTab, #NetworkTab, #FilesTab

## [3.43.0] — 2026-03-15

### Added

- **Sentinel Platform Section** — Sentinel observability is now embedded as a native Platform section with 4 sub-tabs (Logs, Incidents, Events, Flows), eliminating the need to run a separate sentinel server for observability.
- **Sentinel Bridge** — `sentinel-bridge.ts` dynamically imports `@a-company/sentinel/server`, initializes storage + builtin schemas, and mounts all 12 route factories under `/api/sentinel/*` with auth + rate limiting.
- **Real-time WS forwarding** — Platform WS now forwards `sentinel:log`, `sentinel:flow_event`, and `sentinel:event` messages to the browser via CustomEvent, enabling live log streaming and flow activity visualization without a separate WebSocket connection.
- **4 Zustand stores** — `sentinelLogsStore`, `sentinelIncidentsStore`, `sentinelEventsStore`, `sentinelSchemasStore` ported from Sentinel UI with `/api/sentinel/` prefix and WS message handlers replacing direct WebSocket connections.
- **4 tab components** — `LogsTab` (resizable columns, context menu exclusions, live streaming), `IncidentsTab` (status filter, detail panel, resolve action), `EventsTab` (schema selector, scope navigator, category filters), `FlowsTab` (flow cards with live activity dots, flow diagram, flow composer).
- **Sentinel CSS** — ~1000 lines of sentinel styles mapped to Platform design tokens (`--p-*`), scoped under `.sentinel-section` to prevent collisions.

### Changed

- **Sentinel package exports** — Added re-exports for all route factories, middleware, storage, config, builtin schemas, and option types from `@a-company/sentinel/server`.
- **Platform server** — Sentinel routes mounted before `httpServer.listen()` when sentinel section is enabled. Server initialization restructured to support async sentinel bridge setup.

Symbols: #SentinelBridge, #SentinelSection, #SentinelLogsStore, #SentinelIncidentsStore, #SentinelEventsStore, #SentinelSchemasStore, #LogsTab, #IncidentsTab, #EventsTab, #FlowsTab

## [3.42.0] — 2026-03-15

### Added

- **Overview Dashboard** — `GET /api/platform/overview` aggregates project info, symbol counts (by type), lore stats, calibration score, task counts, 5 health metrics, and a merged recent-activity feed (git commits + lore entries). Overview section upgraded with 6 stat cards, 5 health progress bars, and scrollable activity feed. Stat cards navigate to relevant sections on click.
- **Git Management Section** — Full git workflow from the browser via 8 new endpoints (`/api/git/status`, `branches`, `log`, `diff`, `stage`, `unstage`, `commit`, `push`). Browser UI includes branch bar with ahead/behind badges, file list with stage/unstage buttons, CSS-only colored diff viewer with line numbers, commit composer with symbol autocomplete on `#$^!~` triggers, and paginated commit log with symbol badges.
- **Git section in sidebar** — `git` added to always-on sections, accessible via `⎇` icon in sidebar nav.

### Changed

- **Overview section** — Rewritten from minimal 2-card layout to full health dashboard backed by dedicated `/api/platform/overview` API.
- **Shell CSS** — Overview styles moved to dedicated `overview.css` for code-split loading.

Symbols: #OverviewHandler, #OverviewStore, #OverviewSection, #GitRouter, #GitSection, #GitStore

## [3.41.0] — 2026-03-15

### Added

- **Agent-Driven UI** — AI agents can now drive the Platform browser UI in real-time via 5 new MCP tools, turning the interaction model from "agent responds to text" into "agent and human share a workspace."
- **MCP tools** — `paradigm_platform_navigate` (switch sections, select symbols), `paradigm_platform_highlight` (pulsing glow on symbols), `paradigm_platform_annotate` (toasts, callouts, badges), `paradigm_platform_observe` (read current UI state), `paradigm_platform_clear` (remove agent effects).
- **WebSocket infrastructure** — Platform server now supports WebSocket on `/ws` for real-time agent→browser communication. Uses same pattern as Sentinel WS server.
- **Agent command route** — `POST /api/platform/agent-command` receives MCP commands and broadcasts to all connected browsers.
- **AgentPresenceManager** — Tracks connected agents by ID, auto-prunes stale agents after 2min idle, deterministic color from agent ID hash.
- **UserStateTracker** — Accumulates user activity (section, symbol, theme) for the `observe` tool.
- **Platform bridge** — HTTP helper in paradigm-mcp for MCP→Platform server communication. Resolves port from config.yaml, resolves agent identity from Symphony pattern.
- **Browser agent store** — Zustand store (`agentStore.ts`) managing agent presence, highlights, annotations, toasts, mute state, and pending navigation.
- **Agent effect hooks** — `useAgentEffects` (WebSocket→store bridge with auto-reconnect), `useActivityReporter` (reports user section/theme changes to server).
- **Visual components** — `AgentToast` (severity-colored toasts with robot icon), `AgentCallout` (floating callouts for graph nodes), `AgentNavigationPrompt` (conflict resolution when user is active).
- **Conflict resolution** — User always wins: idle user → agent navigates immediately; active user → shows "Go there / Dismiss" prompt; muted → all agent effects silently discarded.
- **Agent CSS** — Highlight pulse animations, dashed selection rings, toast slide-in, callout/nav-prompt animations, presence dots, mute button styles.
- **Spec update** — Section 21 "Agent-Driven UI" added to `docs/specs/platform.md` with full architecture, tool specs, WS messages, and visual treatment reference.
- **Expanded SectionId type** — Platform UI now supports `sentinel`, `university`, and `symphony` sections with placeholder pages ("Coming in Platform Phase 2").
- **University content** — New PARA 501 lesson "Platform & Agent-Driven UI" (5 quiz questions) + 4 PLSAT slots (109-112, 7 question variants) covering the MCP→HTTP→WS pipeline, conflict resolution, observe, highlights, presence pruning.
- **CLAUDE.md** — Added 5 platform tools to MCP workflow table and token budget reference.

### Fixed

- **Lore section crash** — `tags` field on some lore entries was a string instead of array, causing `.some()` TypeError. Added `Array.isArray()` guard.

Symbols: #PlatformWebSocket, #AgentPresenceManager, #UserStateTracker, #AgentCommandRoute, #PlatformTools, #AgentStore, #AgentToast, #AgentCallout

## [3.40.0] — 2026-03-15

### Added

- **Paradigm Platform Phase 0** — `paradigm serve` launches a unified development management platform in a single browser tab on port 3850.
- **Unified Express server** — Mounts existing lore routes (`/api/lore`, `/api/info`, `/api/sessions`) and graph routes (`/api/symbols`, `/api/graphs`) under one server process.
- **Platform-specific endpoints** — `/api/platform/health` (server status + enabled sections), `/api/platform/sections` (available sections list).
- **Platform UI shell** — React 18 + Zustand SPA with sidebar navigation, header bar, theme toggle (dark/light), and section routing.
- **Absorbed lore-ui** — Lore section with all 4 views (timeline, session, symbol, author) running inside the Platform shell.
- **Absorbed graph-ui** — Graph section with full React Flow canvas, symbol panel, toolbar, export/load dialogs running inside the Platform shell.
- **Overview dashboard** — Landing section with symbol counts and lore entry totals.
- **Lazy-loaded sections** — Lore and Graph sections code-split for fast initial load.
- **Section auto-detection** — Sentinel and University sections detected automatically based on installed packages.
- **Backwards compatible** — `paradigm lore serve` (port 3840) and `paradigm graph serve` (port 3841) continue working unchanged.
- **Platform spec** — Comprehensive 8-phase spec at `docs/specs/platform.md` (2,334 lines) covering governance, meetings, methodology, and more.

Symbols: #PlatformServer, #PlatformShell, #ServeCommand, #LoreSection, #GraphSection, #OverviewSection

## [3.39.0] — 2026-03-15

### Added

- **Per-Project University** — Every project can maintain its own university at `.paradigm/university/` with structured notes, policies, quizzes, learning paths, and diplomas.
- **University content types** — Notes (`N-`), Policies (`P-`), Quizzes (`Q-`), Learning Paths (`LP-`), Diplomas (`D-`) with YAML/Markdown schemas.
- **University config** — `.paradigm/university/config.yaml` with branding (name, tagline, institution), theme (colors, font), content categories, and diploma settings.
- **9 MCP tools** — `paradigm_university_search`, `paradigm_university_get`, `paradigm_university_create`, `paradigm_university_update`, `paradigm_university_quiz`, `paradigm_university_submit`, `paradigm_university_onboard`, `paradigm_university_diplomas`, `paradigm_university_validate`.
- **7 CLI commands** — `paradigm university serve|list|add|show|quiz|status|validate`. Bare `paradigm university` defaults to serve (backward compat).
- **Symbol linking** — `symbols` field on university content is load-bearing: validated against scan-index, surfaced in ripple (`university_content_affected`), and staleness-checked against `.purpose` file modification dates.
- **Reindex integration** — `paradigm_reindex` rebuilds university index (`.paradigm/university/index.yaml`) alongside scan-index, navigator, flows, etc. Reports `universityStats` in result.
- **Doctor integration** — `paradigm doctor` checks university content health: validates quiz answers, learning path step references, and reports content count.
- **2 seed habits** — `university-content-valid` (advisory on-stop, validates content), `university-onboarded` (advisory preflight, opt-in, reminds to call onboard).
- **PLSAT diploma auto-save** — `POST /api/plsat/diploma` endpoint writes diplomas to `.paradigm/university/diplomas/` when university directory exists. Server accepts `projectDir` option.
- **Shift template** — `paradigm shift` creates `.paradigm/university/` directory structure with default `config.yaml` using project name as institution.
- **CLAUDE.md updates** — Project University section, MCP Workflow Protocol entries, token budget entries for university tools.
- **`quality` habit category** — Added to HabitCategory type for university content validation habits.

Symbols: #UniversityTools, #UniversityStorage, #UniversityCommands, #university-loader, #UniversityTypes

## [3.38.0] — 2026-03-15

### Added

- **Lore Confidence Calibration** — Agents can attach confidence scores (0.0-1.0) to lore entries, and humans can record assessment verdicts (correct/partial/incorrect). The system computes calibration deltas and builds domain-specific reliability maps.
- **`confidence` field on LoreEntry** — Optional 0.0-1.0 score expressing agent's predicted confidence in correctness. Also available on `LoreDecision`.
- **`assessment` field on LoreEntry** — Human verdict (`correct`/`partial`/`incorrect`) with assessor, timestamp, and optional notes.
- **`assessment_delta` field on LoreEntry** — Auto-computed difference between implied outcome score and confidence (positive = under-confident, negative = over-confident).
- **`paradigm_lore_assess` MCP tool** — Record assessment verdict on a lore entry. Auto-computes delta if confidence was recorded. ~100 tokens.
- **`paradigm_lore_calibration` MCP tool** — Query calibration statistics across assessed entries. Returns accuracy rate, avg confidence, calibration score, verdict breakdown, groupBy support (symbol/tag/type), and natural-language insights with low-N caveats. ~200 tokens.
- **`paradigm lore assess <id> <verdict>` CLI** — Record assessment with `--assessor` and `--notes` options. Shows delta and calibration interpretation.
- **`paradigm lore calibration` CLI** — Show calibration report with `--symbol`, `--tag`, `--author`, `--group-by`, and `--json` options.
- **`--confidence` flag on `paradigm lore record`** — Attach confidence score when recording entries via CLI.
- **`confidence` param on `paradigm_lore_record` and `paradigm_lore_update`** — Attach/update confidence via MCP.
- **`hasConfidence`/`hasAssessment` filters** — New filter fields on LoreFilter, supported in MCP search, core filter, lore-loader, and lore-server query params.
- **Lore UI: confidence badge** — LoreCard shows purple percentage badge when confidence is set.
- **Lore UI: assessment indicator** — LoreCard shows colored verdict badge (green/yellow/red) when assessed.
- **Lore UI: Confidence & Assessment section** — DetailPanel shows full confidence, verdict, assessor, delta with calibration interpretation.
- **Lore server: `PUT /:id/assess` route** — HTTP endpoint for assessment in lore-ui server.
- **Lore server: `GET /calibration` route** — HTTP endpoint for calibration stats in lore-ui server.
- **Wisdom integration** — `paradigm_wisdom_context` now includes `calibration` and `calibration_warnings` for assessed symbols. Low-accuracy symbols (< 60% across 3+ entries) surface warnings like "Low historical accuracy for #X: 40% across 5 entries."
- **`confidence-on-decisions` seed habit** — Advisory-only reminder on stop to include confidence scores when recording lore. Category: documentation, severity: advisory, never blocks.
- **CLAUDE.md: Confidence Calibration section** — Documents the record-assess-calibrate workflow, key distinctions between review/assessment/confidence.
- **CLAUDE.md: MCP Workflow Protocol + Token Budget tables** — Added `paradigm_lore_assess` and `paradigm_lore_calibration` entries.

Symbols: #lore-assess, #lore-calibration, #LoreCard, #DetailPanel, #LoreTools, #WisdomTools

## [3.37.0] — 2026-03-13

### Added

- **Integrity hardening** — New `integrity-checker.ts` utility in paradigm-mcp with 7 checks: broken references, duplicate symbols, orphaned symbols, missing anchor files, anchor out-of-bounds, component anchor validation, purpose file health (oversized/stale detection with health score).
- **`paradigm integrity` CLI command** — Reports broken refs, duplicates, orphans, missing anchors. Supports `--json` for machine-readable output (used by stop hook Check 12).
- **Reindex steps 8-11** — Reindex now runs integrity checks (step 8), component anchor validation (step 9), purpose health scoring (step 10), and cross-file .purpose validation (step 11). All non-fatal; results included in reindex output.
- **Postflight check 6** — Validates `parentSymbol` references for touched symbols during postflight (advisory, severity: warning).
- **Stop hook Check 12** — Advisory-only symbol integrity check (broken refs + duplicates + missing anchors). Non-blocking.
- **Config schema validation** — Zod schema for `.paradigm/config.yaml` covering all known fields. `paradigm doctor` Check 8 validates config schema. Index-loader warns on missing required fields.
- **Cross-file .purpose validation** — `validateCrossFile()` in purpose-core checks parent references, symbol list references, and flow step references across all .purpose files. Wired into reindex step 11.
- **Doctor checks 8-9** — Check 8: config.yaml schema validation. Check 9: purpose file health (oversized >500 lines, split suggestions).
- **Duplicate detection in aggregator** — premise-core aggregator now detects symbols defined in 2+ files, reports via `AggregationResult.duplicateSymbols`.
- **Purpose health score in status** — `paradigm_status` MCP tool now includes `purposeHealthScore` (0-100).
- **LoreEntry consolidation** — `lore.ts` and `sessions.ts` route files now import `LoreEntry` from `core/lore/types.ts` instead of inline interfaces.

### Changed

- Doctor command upgraded from 7 to 9 quality checks.
- Postflight upgraded from 6 to 7 checks (totalChecks).
- Reindex pipeline upgraded from 7 to 11 steps.
- Stop hook upgraded from 11 to 12 checks.

### Fixed

- **Anchor resolution** — Anchors now resolve relative to their `.purpose` file's directory first, falling back to rootDir. Eliminates false positives from sub-package `.purpose` files (355 → 0 missing anchors).
- **Duplicate detection** — Skips `.purpose` + `portal.yaml` overlap for gate symbols (by design, not a conflict).
- **Orphan definition** — Now reports true isolates (zero refs in AND out) instead of all unreferenced symbols. Tree roots (features with outgoing refs) are structural, not defects (440 → 135 reported).
- **10 out-of-bounds anchors** — Updated stale line ranges across sentinel, paradigm-mcp, and sentinel-ui `.purpose` files.
- **Symphony anchor paths** — Fixed malformed relative paths (`../../` → `../../../../../`) in `packages/paradigm/src/commands/symphony/.purpose`.
- **Root .purpose cleanup** — Removed duplicate `#probe-protocol` (authoritative copy in `packages/probe/core/.purpose`).

Symbols: #IntegrityChecker, #integrity-command, #config-schema-validator, #doctor-command, #validator, #aggregator, ~advisory-first, ~anchor-resolution

## [3.36.0] — 2026-03-13

### Added

- **Symphony Phases 1 & 2** — Conductor auto-link + Sentinel conversation view for multi-agent orchestration.
- **Naming rename: "A-Mail" → "The Score"**: Protocol directory `~/.paradigm/mail/` → `~/.paradigm/score/`, CLI `paradigm mail` → `paradigm symphony`, subcommand `link` → `join`, `unlink` → `leave`. Backward-compat migration auto-renames legacy directory on first access.
- **Conductor auto-link** (Phase 1, Swift): 9 new Swift files — `SymphonyTypes.swift` (wire-compatible Codable types), `ScoreIO.swift` (JSONL I/O), `AgentPartManager.swift` (agent registration), `NoteRelay.swift` (5s polling relay with dedup), `FileApprovalManager.swift` (approve/deny/redact with SHA-256 + path safety), `AutoLinkCoordinator.swift` (auto-detect CC sessions).
- **Conductor Symphony UI** (Phase 1, SwiftUI): `ThreadListView`, `FileRequestNotificationView`, `SymphonySettingsView` (6th settings tab). Voice commands: "approve", "deny", "approve redacted" for hands-free file approval.
- **Sentinel ConversationView** (Phase 2, React): Interactive tree view of Symphony agent conversations — `ThreadList` sidebar + `ConversationPanel` with `NoteBubble`, `IntentBadge`, `ParticipantBadge`, `DecisionSummary`. WebSocket real-time updates with slide-in animation.
- **`paradigm-symphony` event schema**: 19 event types across 6 categories (dialogue, action, outcome, system, lifecycle, transfer). Auto-registered on Sentinel startup alongside `paradigm-logger`.
- **Symphony event bridge** (`#SymphonyEventBridge`): MCP symphony tools emit events to Sentinel via fire-and-forget POST. Maps all 16 message intents to event types. Emits thread lifecycle events on auto-thread creation.
- **Zustand conversation store** (`#ConversationStore`): Threads from `/api/events/scopes`, notes from `/api/events`, decision extraction, WebSocket real-time updates.
- **StatusTracker enhancement**: Now scans `~/.paradigm/score/agents/` for registered agent counts alongside project task files.
- **NotificationBubbleView enhancement**: Thread count badge showing active Symphony conversations per instance.

### Changed

- **CLI command group rename**: `paradigm mail` → `paradigm symphony` with 16 subcommands renamed (join, leave, whoami, list, send, read, inbox, threads, thread, resolve, status, serve, request, requests, approve, deny).
- **symphony-loader.ts**: `MAIL_DIR` → `SCORE_DIR`, `ensureMailDirs()` → `ensureScoreDirs()` (deprecated alias kept), user-facing strings updated ("mailbox" → "inbox", "message" → "note").
- **ConductorAction**: +3 cases (`.approveFileRequest`, `.denyFileRequest`, `.approveFileRequestRedacted`).
- **InputOrchestrator**: Handles Symphony file approval actions via `fileApprovalManager`.
- **VoiceCommandRegistry**: Default commands for file approval ("approve", "deny", "approve redacted").
- **ActionRegistry**: Serialization for new Symphony action cases.
- **AppDelegate**: Owns Symphony components (agentPartManager, noteRelay, fileApprovalManager, autoLinkCoordinator), lifecycle management.
- **MainOverlayView**: File request notifications + thread list sections.
- **SettingsPanelView**: Symphony tab added.

Symbols: #symphony-types, #score-io, #agent-part-manager, #note-relay, #file-approval-manager, #auto-link-coordinator, #thread-list-view, #file-request-notification, #symphony-settings, #SymphonySchema, #ConversationView, #ConversationStore, #SymphonyEventBridge, #symphony-join, #symphony-leave, $symphony-auto-link, $symphony-relay, $symphony-file-approval, $symphony-voice-approve, $symphony-startup, $symphony-conversation, ^symphony-enabled, ^file-request-allowed, !agent-part-created, !agent-auto-linked, !note-relayed, !file-request-received, !file-request-approved, !note-received-live, ~jsonl-compatible, ~file-safety

## [3.35.0] — 2026-03-12

### Added

- **Symphony Phase 0: A-Mail** — file-based agent-to-agent messaging for multi-session collaboration. No server dependency; uses JSONL mailboxes at `~/.paradigm/mail/` polled via `/loop`.
- **6 new MCP tools**: `paradigm_symphony_poll` (inbox heartbeat), `paradigm_symphony_send` (message routing with 16 intents), `paradigm_symphony_status` (network overview with sleep detection), `paradigm_symphony_thread` (full thread context), `paradigm_symphony_request_file` (human-gated file pipeline), `paradigm_symphony_approve_file` (approve/deny/redact file transfers).
- **`paradigm mail` CLI command group**: 16 subcommands — `link`, `unlink`, `whoami`, `list`, `send`, `read`, `inbox`, `threads`, `thread`, `resolve`, `status`, `serve`, `request`, `requests`, `approve`, `deny`.
- **Agent identity system**: Deterministic `{project}/{role}` IDs derived from `config.yaml`, surviving session restarts. Auto-discovery of Conductor sessions.
- **Thread management**: Auto-created on first message, with participant tracking, message counting, and resolution to Lore entries.
- **File transfer pipeline**: Trust config (`trust.yaml`), hard-deny list (`.env*`, `*.key`, `*.pem`, `**/credentials*`, `**/secrets/**`), auto-approve globs, SHA-256 integrity hashes, secret redaction mode.
- **TCP serve stub** (`paradigm mail serve`): Phase 0 placeholder for remote agent linking on port 3939.
- **University**: New para-501 lesson "Symphony: Multi-Agent Messaging with A-Mail" with 5 quiz questions. 6 new PLSAT question slots (12 variants) covering A-Mail architecture, identity, intents, security, threading, and heartbeat. Reference cards for all 6 MCP tools and `paradigm mail` CLI commands.
- **Quick start guide**: `docs/guides/symphony-quickstart.md` with step-by-step multi-agent setup.
- **Troubleshooting**: Symphony/A-Mail entries in `.paradigm/docs/troubleshooting.md`.

Symbols: #symphony-loader, #symphony-poll, #symphony-send, #symphony-status, #symphony-thread, #symphony-request-file, #symphony-approve-file, #mail-link, #mail-unlink, #mail-whoami, #mail-list, #mail-send, #mail-read, #mail-threads, #mail-thread, #mail-resolve, #mail-status, #mail-serve, #mail-request, #mail-approve, #mail-deny, $mail-send-flow, $mail-poll-flow, $file-request-flow, ^file-trust, !message-sent, !message-received, !thread-created, !thread-resolved, !file-requested, !file-approved, !file-denied, !file-delivered, ~human-gated-transfer, ~hard-deny-list

## [3.34.0] — 2026-03-12

### Added

- **`paradigm migrate` command**: Version-aware project migration system that detects what version a project is effectively at and applies pending migrations automatically. Subsumes the old `paradigm upgrade` command.
- **Migration registry**: 19 ordered migrations covering legacy format conversion, directory creation, config field additions, template sync, and hook refresh. Each migration is self-contained with `check()` and `apply()`.
- **`.paradigm/migrate.yaml` state tracking**: Records which migrations have been applied, when, and by which CLI version. First-run bootstrap auto-marks existing structures as applied to prevent false positives.
- **Auto vs manual migration classification**: Directory, config, template, and hook migrations apply automatically; schema/format migrations that change user content (e.g., assessment-to-lore) are flagged for manual review with guidance.
- **`paradigm shift` step 1b integration**: Re-running `paradigm shift` on existing projects now silently applies pending migrations, making shift a full upgrade path.
- **Evergreen migrations**: `sync-templates` and `refresh-hooks` re-check every run to keep templates and hooks current regardless of when they were last applied.
- **CLI flags**: `--dry-run`, `--apply`, `--force`, `--only <ids>`, `--category <cat>`, `--list`, `--verbose` for full control over migration behavior.

### Fixed

- **Assessment migration check false positive**: `migrate-assessments-to-lore` no longer reports as pending after entries have been migrated (now checks for unmigrated YAML files rather than directory existence).

### Changed

- **`paradigm upgrade` deprecated**: Now shows deprecation notice directing users to `paradigm migrate`. Existing functionality preserved for `--from-horizon` migration path.
- **Version sync**: `@a-company/paradigm-mcp` 3.21.0 → 3.34.0, `@a-company/university` 3.10.6 → 3.34.0, plugin 3.24.1 → 3.34.0.

## [3.33.0] — 2026-03-12

### Added

- **Component types (`type` field on PurposeItem)**: Optional open-string `type` field on components describes structural role (view, service, tool, router, filter, etc.). Added to `PurposeItem` interface and Zod schema (`@a-company/purpose-core`).
- **Component hierarchy (`parent` field on PurposeItem)**: Optional `parent` field establishes component hierarchy, declared on child components with `#` symbol reference.
- **`componentType` and `parentSymbol` on SymbolEntry**: Propagated through aggregation from .purpose items to the unified symbol index (`@a-company/premise-core`).
- **Component type query functions (`@a-company/premise-core`)**: `getComponentsByType()`, `getAllComponentTypes()`, `getChildComponents()` — filter and query components by structural type.
- **`componentType` filter on `paradigm_search`**: New optional parameter filters search results by component type.
- **Component type breakdown in `paradigm_status`**: Status response now includes `componentTypes` section showing count per type.
- **`componentType` on ScanElement, `componentTypes` on ScanIndexMeta (`@a-company/probe-core`)**: Scan index elements carry their component type; `$meta` aggregates type counts.
- **`componentTypeBreakdown` in reindex result**: `paradigm_reindex` reports typed component counts in rebuild output.
- **`symbolsByComponentType` in navigator.yaml**: Navigator groups symbols by their component type for quick lookup.
- **`type` and `parent` parameters on `paradigm_purpose_add_component`**: MCP tool accepts structural type and parent component when creating/updating components.
- **`component_types` glossary in `.paradigm/config.yaml`**: 17 type definitions (command, tool, utility, engine, loader, writer, service, model, view, provider, manager, detector, router, filter, store, handler, config).
- **University lesson: "Component Types & Hierarchy" (para-101)**: Covers type vs tag distinction, parent field, config glossary, MCP integration, with 3 quiz questions.
- **PLSAT questions (slots 100–102)**: 3 new assessment slots covering type vs tag usage, open-string types, parent declarations, and componentType search.
- **Migrated 208 components across 5 .purpose files**: Added `type` (and `parent` where applicable) to `packages/conductor/.purpose`, `packages/paradigm-mcp/.purpose`, `packages/paradigm/.purpose`, and `packages/paradigm/src/core/.purpose`.
- **CLAUDE.md documentation**: New "Component Types" section documenting type/parent fields, type vs tag distinction, MCP usage, and updated conventions.

## [3.32.4] — 2026-03-11

### Fixed

- **Gaze calibration collected wrong data (`#gaze-calibration`)**: Calibration view was receiving the already-calibrated screen-pixel stream instead of raw iris positions (0–1 normalized). The affine transform trained on screen→screen instead of iris→screen, producing a tiny, mis-scaled, Y-inverted mapping. Now passes a dedicated `rawIrisStream` for sample collection.
- **Calibration feedback dot off-screen (`#gaze-calibration`)**: Yellow gaze dot during calibration multiplied screen-pixel values by screen dimensions (treating ~960 as normalized 0–1), pushing it millions of pixels off-screen. Now correctly converts raw iris to screen coordinates.
- **Only 3 of 5 calibration points used (`#gaze-calibration`)**: `affineMap` used only the first 3 points for a basic affine, discarding points 4 and 5. Replaced with least-squares affine fitting over all collected points for more robust mapping.
- **Kalman filter stale after recalibration (`#vision-gaze-provider`)**: Kalman filter state wasn't reset after calibration, so the old mapping's velocity/position estimates corrupted the new calibration. Now resets on calibration completion.

### Added

- **Raw iris stream (`#vision-gaze-provider`)**: New `rawIrisStream` publishes pre-calibration iris positions (0–1 normalized) alongside the existing calibrated `gazePointStream`. Used by calibration and debug overlay.
- **Calibration quality diagnostics (`#gaze-calibration`)**: `calibrationQuality()` returns average residual in pixels; `residuals()` returns per-point error breakdown. Logged after calibration.
- **Enhanced gaze debug overlay (`#gaze-cursor`)**: Cyan dot (calibrated position) + yellow dot (raw iris estimate) + monospace coordinate label. Shows both pre- and post-calibration gaze positions for diagnosing mapping issues.

## [3.32.3] — 2026-03-11

### Fixed

- **Send button disabled with zone router target (`#buffer-view`)**: Send button was checking only `gazeRouter.currentTarget` and ignoring `gazeZoneRouter.targetedInstance`, leaving it disabled even when a workspace cell was targeted. Now enables when either target source has a target.
- **Dispatch uses zone router target (`#input-orchestrator`)**: `dispatchToTarget()` now prefers `gazeZoneRouter.targetedInstance.instance` over `gazeRouter.currentTarget`, so Send works correctly with workspace-managed instances.
- **All bracketed tokens stripped (`#whisper-voice-provider`)**: `cleanTranscription()` now removes any `[...]` token (e.g. `[inaudible]`, `[NOISE]`, `[BLANK_AUDIO]`) using generic bracket stripping instead of a hardcoded list. Fixes lowercase/mixed-case tokens leaking through.

## [3.32.2] — 2026-03-11

### Fixed

- **`[BLANK_AUDIO]` spam filtered (`#whisper-voice-provider`)**: WhisperKit special tokens (`[BLANK_AUDIO]`, `[SILENCE]`, `[NO_SPEECH]`, etc.) are now stripped from transcription output before yielding results. Fixes repeated `[BLANK_AUDIO]` appearing in the buffer after toggling voice off.
- **Continuous voice flush on stop (`#whisper-voice-provider`)**: `stopContinuous()` now flushes remaining buffered audio for transcription instead of silently discarding it. Ensures speech captured before toggling off still gets transcribed.
- **Minimum sample threshold reduced (`#whisper-voice-provider`)**: Lowered from 24000 (0.5s) to 12000 (0.25s) samples so shorter utterances are not silently dropped.

## [3.32.1] — 2026-03-11

### Fixed

- **Gaze status display (`#input-status`)**: Input Status panel now shows gaze coordinates even when not calibrated (e.g. "Uncalibrated (960, 540)") instead of short-circuiting to "Active — not calibrated". This lets users verify gaze data is flowing before running calibration.

### Added

- **Continuous voice recording (`#whisper-voice-provider`)**: When voice is toggled on, recording now starts immediately in continuous mode — 4-second chunks auto-transcribed via WhisperKit. No longer requires eyebrow trigger or push-to-talk. Transcription text flows directly to the buffer. Input Status shows "Listening..." in continuous mode vs "Recording..." in push-to-talk mode.

## [3.32.0] — 2026-03-11

### Changed

- **Shared camera architecture (`#shared-camera`)**: Replaced dual-camera conflict (Python/OpenCV vs AVCaptureSession) with a single `SharedCameraSession` that distributes frames to all Vision-based providers simultaneously. Both gaze and gesture providers now run their own Vision requests on the same camera frames — no mutual exclusion, no camera conflict.

- **Native Vision gaze provider (`#vision-gaze-provider`)**: Replaced `MediaPipeGazeProvider` (Python subprocess + OpenCV + MediaPipe) with `VisionGazeProvider` using Apple Vision framework `VNDetectFaceLandmarksRequest`. Extracts pupil positions for gaze estimation and eyebrow distances for raise detection — all natively, no Python dependency. Reuses existing `GazeCalibration` and `KalmanFilter2D` pipeline.

- **VisionGestureProvider shared camera**: Gesture provider no longer creates its own `AVCaptureSession`. Receives frames from `SharedCameraSession` via `CameraFrameConsumer` protocol. `setSharedCamera()` must be called before `start()`.

- **InputOrchestrator simplified**: Removed camera conflict logic and mutual exclusion between gaze/gesture. Both providers start independently via shared camera. `startVideoProviders()` creates and starts both without priority ordering. `sharedCamera` is owned by the orchestrator.

### Removed

- **Python gaze dependency**: No longer requires Python 3, OpenCV, or MediaPipe installed. `MediaPipeGazeProvider.swift` retained in codebase as fallback reference but is no longer used by the orchestrator or AppDelegate.

## [3.31.2] — 2026-03-11

### Fixed

- **Camera conflict handling (`#input-orchestrator`)**: macOS only allows one process to hold the camera — gesture provider (native AVCaptureSession + Vision) now gets priority over gaze provider (Python/OpenCV subprocess). Gaze provider skips startup when gesture is active instead of silently failing. Clear error messaging: "Blocked — camera in use by gestures" shown in Input Status panel.

- **Provider error surfacing (`#input-orchestrator`)**: Added `lastError` published property. Provider start failures now display in an orange warning banner in the Input Status panel instead of being silently swallowed.

- **Gaze status detail**: Input Status now shows "Blocked — camera in use by gestures" when gaze can't start due to camera conflict, instead of misleading "Active — not calibrated".

## [3.31.1] — 2026-03-11

### Added

- **Input Status monitor (`#input-status`)**: Live sidebar panel showing real-time status of all four input modalities — gaze (eye tracking coordinates), eyebrows (smoothed L/R values), voice (model state, recording state, last transcription), and gestures (hand detection state). Color-coded dots: gray = off, yellow = active but no data, green = receiving, red = recording.

- **`lastTranscription` on InputOrchestrator**: Published property showing the most recent voice transcription text, displayed in the Input Status panel for immediate speech feedback.

## [3.31.0] — 2026-03-11

### Added

- **Conductor 0.4.0 — Video/Voice Toggles + Terminal Close Fix**

  - **Video/voice toggle icons**: Header bar now shows camera (video.fill/video.slash.fill) and mic (mic.fill/mic.slash.fill) toggle buttons with live green/gray state indicators. Click to toggle gaze+gesture camera or voice mic on/off.

  - **Global hotkeys**: `Cmd+Shift+V` toggles video (gaze+gesture), `Cmd+Shift+M` toggles voice. Registered via CGEvent tap in `#hotkey-manager`, wired through `#conductor-app` to `#input-orchestrator`.

  - **New ConductorAction cases**: `toggleVideo`, `toggleVoice`, `muteVideo`, `muteVoice`, `unmuteVideo`, `unmuteVoice` — all bindable via voice commands and custom gestures in the Bindings tab.

  - **InputOrchestrator provider lifecycle**: `videoActive`/`voiceActive` published state. `startVideoProviders()`/`stopVideoProviders()`/`toggleVideo()` and matching voice methods. Gaze and gesture providers now actually call `.start()` during orchestrator startup (previously only voice was started — **this was a bug**).

  - **`LaunchedTerminal` struct**: `TerminalLauncher.launch()` now returns `LaunchedTerminal` with `processID`, `windowIdentifier`, and `terminalApp`. Terminal.app returns the AppleScript window ID, iTerm2 returns the session ID.

  - **`TerminalLauncher.closeWindow()`**: Static method for targeted close — AppleScript `close window N` for Terminal.app, session-targeted close for iTerm2, SIGTERM fallback for per-window terminals (Ghostty, Kitty, etc.).

  - **Gesture confirmation overlay (`#gesture-confirmation`)**: Top-center toast showing recognized gesture name and bound action, auto-fades after 1.5s. Toggle via Settings > Input > Gestures > "Show gesture confirmation overlay". Covers built-in gestures, custom DTW gestures, eyebrow events, and voice commands. Great for practice.

  - **Buffer listening state**: When voice is active, the text buffer shows a red "Listening" badge, red border glow, and subtle shadow — clear visual feedback that the mic is receiving.

  - **On-demand provider creation**: Video/voice toggles now create providers on the fly if they weren't enabled at startup. No need to toggle settings first — just hit the header icon or hotkey.

  - **Live gaze dot during calibration**: `GazeCalibrationView` now renders a yellow dot tracking the user's estimated gaze position in real time, so you can see whether you're actually looking at the target.

### Fixed

- **Terminal close kills all windows**: `WorkspaceManager.closeInstance()` was calling `kill(pid, SIGTERM)` on Terminal.app's application PID, which killed the entire app and all windows. Now uses AppleScript targeted close via window identifier — only the Conductor-launched window is closed.

- **Terminal.app AppleScript error ("Can't get window of tab")**: `do script` returns a tab reference, not a window. Changed to `id of front window` after script execution.

- **Gaze/gesture providers never started**: `InputOrchestrator.start()` subscribed to gaze/gesture streams but never called `.start()` on the providers. Camera was never activated except during calibration (which had its own explicit `.start()` call). Now fixed — all enabled providers are started during orchestrator startup.

- **Provider cleanup on stop**: `InputOrchestrator.stop()` now properly calls `.stop()` on all active providers and resets `videoActive`/`voiceActive` state.

- **Eyebrow calibration not tracking**: Calibration started without ensuring the gaze provider was active. Now creates and starts the provider before opening the calibration overlay.

- **Can't select workspace windows**: Tapping a managed instance was a no-op when the AX link hadn't been established (common for Terminal.app). Now falls back to `NSRunningApplication.activate()` to bring the terminal window to front.

### Changed

- **Conductor version**: 0.3.1 → 0.4.0
- **`ManagedInstance`**: New `windowIdentifier: String?` field for AppleScript-targeted close
- **`WorkspaceManager.cleanup()`**: Uses `TerminalLauncher.closeWindow()` instead of raw `kill()`
- **`SettingsPanelView` hotkeys section**: Now lists Toggle Video (Cmd+Shift+V) and Toggle Voice (Cmd+Shift+M), refactored to `hotkeyBadge()` helper
- **`BindingsManagerView` voice command picker**: Includes toggleVideo, toggleVoice, muteVideo, muteVoice options
- **`ActionRegistry` serialization**: Handles all 6 new action cases in `actionFromName`/`nameFromAction`
- **`InputOrchestrator`**: Publishes `lastRecognizedGesture` for the confirmation overlay to consume
- **`BufferView`**: Accepts `orchestrator` param, shows listening state visuals when `voiceActive`

## [3.30.0] — 2026-03-11

### Added

- **Conductor 0.3.1 — Wiring Fixes + UX Improvements**: Resolves 7 runtime wiring gaps in the 0.3.0 sprint output. The S8–S13 components compiled and tested individually but were structurally assembled without being wired at runtime. This release fixes the ownership inversion that left the InputOrchestrator inert.

  - **Single-owner architecture (`~single-owner`)**: AppDelegate is now the sole lifecycle owner of `InputOrchestrator`, `BufferEngine`, and `WorkspaceManager`. MainOverlayView switches from `@StateObject` to `@ObservedObject` — it observes, never owns. Eliminates the duplicate `WorkspaceManager` and `BufferEngine` that existed in the view layer.

  - **`$orchestrator-startup` flow**: `applicationDidFinishLaunching` → read `UserDefaults` → create providers conditionally (gaze/gesture/voice only when enabled) → wire workspace → `orchestrator.start()` → UI ready. Providers are created/destroyed mid-session when the user toggles preferences.

  - **Settings tabs fully wired**: `ConductorApp.Settings` now passes `workspaceManager`, `actionRegistry`, `voiceCommandRegistry`, and `customGestureClassifier` from `appDelegate.orchestrator`. Workspace and Bindings tabs render for the first time.

  - **Real gaze calibration**: `handleRecalibrate()` feeds `orchestrator.gazeProvider.gazePointStream` to the calibration overlay when a gaze provider exists. Falls back to simulated data only when gaze is disabled.

  - **`.voiceArm` action**: New `ConductorAction.voiceArm` emitted by `EyebrowStateMachine` on idle→armed and stopped→re-armed transitions. `InputOrchestrator` calls `voiceCoordinator.arm()`. VoiceControlHUD now correctly shows the full state progression: gray (idle) → yellow (armed) → red (recording) → spinner (transcribing) → green (ready).

  - **SetupWizard expansion**: Two new steps — workspace configuration (sidebar position + width) and eyebrow calibration (when eyebrow control enabled). Step routing updated for all combinations of enabled features.

  - **`EyebrowCalibrationWindowController`**: Fullscreen NSWindow for eyebrow calibration, mirrors `CalibrationWindowController` pattern. Feeds real eyebrow frames from gaze provider to `EyebrowCalibration`, applies computed thresholds to `EyebrowDetector` on completion.

- **New Conductor symbols**: `$orchestrator-startup` flow, `^providers-ready` + `^conductor-launched` gates, `~single-owner` + `~zone-deterministic` + `~user-configurable` aspects, `#eyebrow-calibration-controller` component, `!eyebrow-calibration-complete` signal.

### Changed

- **Conductor version**: 0.3.0 → 0.3.1
- **`AppDelegate`**: Owns orchestrator lifecycle, creates/destroys providers on preference change, handles eyebrow calibration notifications, clean shutdown sequence (`orchestrator.stop()` → `workspaceManager.cleanup()`)
- **`MainOverlayView`**: No longer owns any stateful components. Accepts `orchestrator` and `workspaceManager` as init params. `dispatchBuffer()` delegates to `orchestrator.executeAction(.send)` instead of maintaining its own `AXDispatchTarget`.
- **`EyebrowStateMachine`**: Armed transitions now emit `.voiceArm` instead of `nil` — 2 test assertions updated accordingly
- **`ActionRegistry`**: `voiceArm` added to serialization helpers (`actionFromName`/`nameFromAction`)

### Fixed

- InputOrchestrator was never started — `orchestrator.start()` now called from `AppDelegate.setupOrchestrator()`
- Input providers were always nil — created from `UserDefaults` preferences during setup
- Two `WorkspaceManager` instances existed (AppDelegate + MainOverlayView) — now single instance passed through
- Settings Workspace and Bindings tabs showed empty content — dependencies now injected from app delegate
- Gaze calibration used simulated data even when a real provider was available
- VoiceControlHUD skipped the armed (yellow) state — `.voiceArm` action now fires `coordinator.arm()`
- SetupWizard had no workspace configuration or eyebrow calibration steps

## [3.29.0] — 2026-03-10

### Added

- **Conductor 0.3.0 — Workspace Manager + Eyebrow Voice Control + Custom Bindings**: Six-sprint implementation (S8–S13) transforming Conductor from a passive overlay into a full workspace manager and extensible multimodal input system. 29 new source files, 6 new test files, 26 modifications to existing files.

  - **S8 — Eyebrow Detection + InputOrchestrator**: Extended MediaPipe FaceMesh Python script to extract eyebrow landmark distances (LEFT_BROW_TOP [223,222,221], RIGHT_BROW_TOP [443,442,441]) alongside existing gaze data. New `#eyebrow-detector` with KalmanFilter1D smoothing and raise/lower hysteresis thresholds (0.035/0.025). `#eyebrow-state-machine` maps eyebrow gestures to voice control: left raise → arm, left lower → start recording, left raise → stop, right raise → send. `#input-orchestrator` wires all input streams (eyebrow, voice, gesture, gaze) through a unified `#action-registry` → `ConductorAction` enum pipeline. `EyebrowStateMachineWrapper` provides @MainActor-safe access.

  - **S9 — Workspace Manager + Terminal Launching**: `#workspace-manager` launches and owns Claude Code terminal instances, arranges them in a deterministic grid. `#terminal-launcher` supports 6 terminal apps (Terminal.app, iTerm2, Ghostty, Warp, Kitty, Alacritty) via AppleScript/NSWorkspace. `#workspace-grid` computes cell frames for 1–6 instances with configurable sidebar position/width. `ConductorPanel` now supports sidebar mode (full-height, edge-snapped) alongside legacy floating overlay. `WorkspaceView` replaces `InstanceListView` as primary UI with grid minimap and instance management.

  - **S10 — Gaze-to-Grid Zone Targeting**: `#gaze-zone-router` maps gaze points to grid cells deterministically using `WorkspaceGrid.cellIndex(for:)`. Dwell timer (0.5s) locks target before dispatch. `GazeZoneOverlay` shows grid boundaries and active zone highlight. BufferView shows "Will send to: [Cell N] label" when zone router has a target.

  - **S11 — Full Voice Pipeline Wiring**: `#voice-control-coordinator` manages the complete voice lifecycle: idle → armed → recording → transcribing → readyToSend → error. Auto-recovery from errors after 3 seconds. Duration counter for recording feedback. `#voice-control-hud` shows visual states (gray mic, yellow pulse, red pulse+waveform, spinner, green check). WhisperKit pre-loaded at orchestrator startup.

  - **S12 — Polish + Settings + Calibration**: `#eyebrow-calibration` 4-step flow (restLeft → raiseLeft → restRight → raiseRight) collecting 30 samples per step, computing personalized raise/lower thresholds. `EyebrowCalibrationView` fullscreen overlay with real-time distance bars. `WorkspaceSettingsView` adds Settings tab for default terminal, sidebar position/width, max instances, auto-arrange toggle.

  - **S13 — Custom Gesture Recording + Voice Command Binding**: Full user-configurable input system. `#gesture-recorder` captures hand pose time-series (5 samples), normalizes and averages into `GestureTemplate` stored at `~/.conductor/gestures/`. `#dtw-matcher` (Dynamic Time Warping) matches incoming hand poses against templates with configurable thresholds. `#custom-gesture-classifier` uses 30-frame sliding window, matching every 5 frames, max 20 templates. `#voice-command-matcher` scans transcription start/end for registered phrases with fuzzy matching (Levenshtein distance). `#voice-command-registry` manages phrase→action bindings with defaults (send, undo, redo, cancel). `BindingsManagerView` provides three-section Settings tab for custom gestures, voice commands, and built-in gesture info. `GestureRecorderView` full-screen recording UI with progress circles and action picker.

- **Conductor test coverage expansion**: 66 new tests across 6 test suites — `EyebrowStateMachineTests` (12), `WorkspaceGridTests` (10), `GazeZoneRouterTests` (8), `VoiceControlCoordinatorTests` (9 with 1 existing modified), `DTWMatcherTests` (8), `VoiceCommandMatcherTests` (8). Total: 102 tests (up from 45).

- **New Conductor symbols**: ~20 new components (#eyebrow-detector, #eyebrow-state-machine, #input-orchestrator, #action-registry, #workspace-manager, #terminal-launcher, #workspace-grid, #gaze-zone-router, #voice-control-coordinator, #voice-control-hud, #eyebrow-calibration, #workspace-settings, #gesture-recorder, #gesture-template, #dtw-matcher, #custom-gesture-classifier, #voice-command-matcher, #voice-command-registry, #bindings-manager, #gesture-recorder-view). 9 new flows. 11 new signals.

### Changed

- **Conductor version**: 0.2.1 → 0.3.0
- **`ConductorPanel`**: Now supports both sidebar mode (full-height, edge-snapped, non-draggable) and legacy floating overlay mode. Configurable width (280–500px) and screen edge.
- **`AppDelegate`**: Made `@MainActor` for proper Swift 6 concurrency. Initializes `WorkspaceManager`, cleans up on quit.
- **`MainOverlayView`**: Restructured as sidebar layout with `InputOrchestrator`, `WorkspaceManager`, `VoiceControlHUD`, `WorkspaceView`, and `AddInstanceSheet`.
- **`SettingsPanelView`**: Five tabs (General, Input, Context, Workspace, Bindings). New eyebrow control section with sensitivity slider and calibration button. Voice mode picker includes "Eyebrow Trigger". Gaze cursor toggle.
- **`MediaPipeGazeProvider`**: Python script extended to output 4 values (gaze_x, gaze_y, left_raise, right_raise). Swift parser handles both 2-value and 4-value output for backward compatibility. New `eyebrowStream` AsyncStream.
- **`VisionGestureProvider`**: Exposes raw `handPoseStream` alongside existing `gestureStream` for custom gesture recording/matching. Extracts 10-joint `HandPoseFrame` from VNHumanHandPoseObservation.

## [3.28.0] — 2026-03-10

### Added

- **WhisperKit integration**: `#whisper-voice-provider` now uses real WhisperKit 0.16.0 (CoreML, Apple Silicon) for local speech-to-text. Fully lazy — model downloads and CoreML compilation happen on first voice use, not during setup. Uses pre-downloaded model folder when available, with 90-second timeout to prevent indefinite hangs. CMSampleBuffer→Float conversion, confidence scoring from segment data.

- **Setup wizard** (`#setup-wizard`, `#dependency-checker`): Multi-step onboarding flow — feature selection (voice/gestures/gaze toggles), WhisperKit model picker (tiny.en/base.en/small.en), dependency verification (Python 3, MediaPipe/OpenCV), retry for failed checks, gaze calibration step (no longer auto-skips), ready summary. Inserted between permissions onboarding and main content. Re-runnable from Settings.

- **Conductor version display**: Header bar shows "v0.2.0" next to the Conductor title.

- **Gaze calibration UI**: Fullscreen 5-point calibration overlay (`GazeCalibrationView`, `CalibrationWindowController`). Pulsating cyan targets with clockwise dwell-fill animation, 2-second dwell per point, ESC to cancel, iris sample averaging from live gaze stream. Wired to `MediaPipeGazeProvider.calibrate()` and the Settings "Recalibrate..." button via NotificationCenter.

- **MCP auto-registration with Conductor**: `paradigm-mcp` now auto-registers the session with Conductor on startup — writes `~/.conductor/sessions/{pid}.json` automatically. Process exit cleanup via `SIGTERM`/`exit` handlers. No user action required; `/conduct` still works for adding labels or re-registering.

- **Toggleable gaze cursor debug overlay** (`#gaze-cursor`): Click-through transparent window showing gaze position dot. Toggle from Settings panel. Includes `GazeCursorView` (SwiftUI pulsating dot) and `GazeCursorWindowController` (NSPanel click-through management).

- **Conductor test coverage**: 36 new unit tests across 5 test files — `GestureStateMachineTests` (12), `KalmanFilter2DTests` (6), `GazeCalibrationTests` (6), `EnrichedPayloadTests` (6), `ClaudeCodeInstanceTests` (6). Total: 45 tests.

### Fixed

- **WhisperKit loading hang**: `WhisperKit.download()` and `WhisperKit()` init hung indefinitely during CoreML compilation. Fixed by deferring all model work to first voice use, pointing directly at pre-downloaded model folder (`~/Documents/huggingface/`), and adding a 90-second timeout via task group race.

- **Setup wizard gaze calibration auto-skip**: "Start Calibration" immediately advanced to the ready step without waiting. Now stays on the calibration step so users see the result and click Continue manually.

- **`paradigm conductor` CLI path resolution**: Command now works when run from inside `packages/conductor/` or any subdirectory of the monorepo, not just the root. Added cwd-is-conductor detection and upward walk from cwd.

### Changed

- **Conductor tools refactored**: `detectTerminalBundleId()` and `detectGitBranch()` moved from `conductor.ts` to `conductor-loader.ts` as shared helpers for both manual registration and auto-registration.

## [3.27.0] — 2026-03-10

### Added

- **`/conduct` skill**: Register any Claude Code session with Paradigm Conductor from within the terminal. Writes a registration file to `~/.conductor/sessions/{pid}.json` that Conductor picks up instantly. Includes project dir, branch, terminal app, and optional label.

- **Conductor MCP tools** (`paradigm_conductor_register`, `paradigm_conductor_unregister`, `paradigm_conductor_list`): Programmatic session registration for Conductor. Auto-detects terminal bundle ID, git branch, and parent PID. Stale session cleanup (dead PIDs) built in.

- **Conductor `#session-file-watcher`**: Swift `SessionFileWatcher` watches `~/.conductor/sessions/` via dispatch source + 5s poll fallback. Merges file-registered sessions with AX-detected instances in the overlay, with deduplication by PID and project directory. Auto-cleans stale registrations.

- **`$session-registration` flow**: New flow covering `/conduct` → JSON file → `SessionFileWatcher` → merged instance list. Signals: `!session-registered`, `!session-unregistered`.

### Changed

- **`InstanceListView`**: Now accepts a merged instance array (AX + file-registered) instead of reading directly from `ClaudeCodeDetector`. Empty state suggests `/conduct` instead of generic "open Claude Code" message.

- **Conductor `.purpose` file**: Rewritten from YAML list format (`id:` fields) to standard Paradigm key format (`#Name:`) for proper indexing. All 30 components, 6 flows, 6 gates, 12 signals, and 4 aspects now index correctly.

## [3.26.0] — 2026-03-10

### Added

- **Paradigm Conductor** — Native macOS Swift/SwiftUI multimodal mission control for Claude Code sessions. Voice-to-buffer, hand gesture editing, gaze-targeted dispatch with Paradigm context enrichment. Launched via `paradigm conductor`.
  - **S0 — Foundation**: `#conductor-app` NSPanel floating overlay, `#conductor-panel` always-on-top window, `#permissions-onboarding` Camera/Mic/Accessibility flow, menu bar icon, 7 platform abstraction protocols (`VoiceInputProvider`, `GestureInputProvider`, `GazeTrackingProvider`, `ClaudeCodeDetectorProtocol`, `WindowArrangerProtocol`, `DispatchTargetProtocol`, `ContextEnricherProtocol`)
  - **S1 — Buffer + Window Detection**: `#text-buffer` BufferEngine with undo/redo/cursor, `#window-detector` AXUIElement + CGWindowListCopyWindowInfo polling, `#dispatch-target` AX text injection with clipboard fallback, `#buffer-view` and `#instance-list-view` SwiftUI views
  - **S2 — Voice Input**: `#whisper-voice-provider` WhisperKit speech-to-text (CoreML, Apple Silicon), `#audio-capture` AVCaptureSession microphone pipeline, push-to-talk mode
  - **S3 — Hand Gestures**: `#vision-gesture-provider` Apple Vision VNDetectHumanHandPoseRequest at 15fps, `#gesture-classifier` joint positions → actions (swipe, pinch, fist, open palm, two-finger tap), `#gesture-state-machine` debounce/cooldowns, `#gesture-hud` visual feedback
  - **S4 — Gaze Tracking**: `#mediapipe-gaze-provider` MediaPipe FaceMesh via Python subprocess, `#gaze-calibration` 5-point affine mapping, `#kalman-filter` 2D coordinate smoothing, `#gaze-router` dwell selection targeting
  - **S5 — Context Enrichment**: `#paradigm-mcp-client` stdio JSON-RPC to paradigm-mcp, `#git-monitor` polling git diff, `#context-enricher` assembles Paradigm + git context, `#sentinel-ws-client` WebSocket for real-time events
  - **S6 — Window Management**: `#window-arranger` 4 tiling layouts (focused, side-by-side, 3-up, grid), `#status-tracker` idle/processing/finished detection, `#notification-bubble` per-instance status overlay, `#agent-count-badge`
  - **S7 — Polish**: `#settings-panel` preferences (hotkeys, gestures, enrichment, camera), `#hotkey-manager` global CGEvent tap registration
  - 27 components, 5 flows, 6 gates, 10 signals, 4 aspects (~local-only, ~zero-cost, ~platform-abstracted, ~resource-conscious)
  - 51 Swift source files, 753KB arm64 release binary, macOS 14+
  - 9 unit tests for BufferEngine

- **`paradigm conductor` CLI command**: Build-and-launch command for the Conductor native binary from `packages/conductor/`

## [3.25.2] — 2026-03-10

### Added

- **`llms.txt`**: AI discoverability file at repo root following the [llmstxt.org](https://llmstxt.org/) spec — structured overview of Paradigm optimized for AI agent consumption, with curated links to docs, packages, and getting-started guides.

- **README AI discoverability**: Added language-agnostic/framework-agnostic messaging, "Who Is This For?" section, collapsed "For AI Agents: Quick Context" section, and updated University/PLSAT descriptions to reflect current state (99 questions, PARA 501, stack presets).

- **PARA 201 — Stack Presets section**: Disciplines lesson now covers the 16 stack presets with a full table, auto-detection, `--stack` flag, `paradigm presets` command, and cold-start explanation. New quiz question (q5) tests discipline vs preset understanding.

- **PARA 101 — Cold start context**: First Steps lesson now mentions discipline + stack auto-detection during `paradigm init` and the `--stack` explicit flag.

- **PLSAT v3.0 slots 097-099** (6 question variants): Stack presets vs disciplines (slot-097), `paradigm scan auto` mechanics and confidence levels (slot-098), incremental adoption and cold-start approach for existing projects (slot-099).

## [3.25.1] — 2026-03-10

### Fixed

- **Zero TypeScript errors**: Resolved all 9 pre-existing TS compilation errors in lore commands (`timeline.ts`, `list.ts`, `retag.ts`) — `entry.type` now defaults to `'note'` when undefined, removed unused imports.

- **v1 symbols in fallback config**: `createMinimalStructure` (used when templates are missing) was still generating v1 symbol system (`@feature`, `%state`, `^portal`) instead of v2 (`#component`, `$flow`, `^gate`, `!signal`, `~aspect`).

- **Dead `assessments/` directory**: Init no longer creates `.paradigm/assessments/` — assessments were consolidated into lore in 3.19.0. Now creates `.paradigm/lore/` instead.

- **React Native discipline detection**: Moved React Native/Expo check before the generic UI deps check in `detectDiscipline()`. Previously, a React Native project with `react` in deps would be incorrectly detected as `web` instead of `mobile`.

- **Silent error swallowing**: Replaced ~8 empty `catch {}` blocks in `shift.ts` and `index-loader.ts` with debug-level log statements. The workspace loading path in `index-loader.ts` now emits a visible warning on YAML parse failure (the root cause of the workspace bug fixed in 3.24.1).

- **Duplicate `detectProjectType`**: Replaced the parallel detection function in `init.ts` with one that uses stack presets, eliminating a duplicated detection path.

## [3.25.0] — 2026-03-10

### Added

- **Stack presets**: 16 framework-specific presets layered on top of disciplines for precise cold-start configuration. `paradigm init --stack nextjs` or auto-detected from project files. Each preset provides tailored `symbol-mapping`, `purpose-required`, and `scanHints` for the framework.
  - **Fullstack**: nextjs, remix, nuxt, sveltekit, astro
  - **Web**: react-spa, vue-spa
  - **API**: express, fastify, fastapi, django, gin, axum
  - **Mobile**: swift-ios, kotlin-android, flutter

- **`paradigm presets` command**: List all available stack presets, optionally filtered by discipline (`--discipline mobile`).

- **`--stack` flag** on `paradigm init` and `paradigm shift`: Explicitly set a stack preset, or omit for auto-detection.

- **`stack:` field** in `.paradigm/config.yaml`: Records the detected/chosen stack preset alongside the discipline.

## [3.24.1] — 2026-03-08

### Fixed

- **Config template duplicate YAML keys**: `paradigm init` / `paradigm shift` generated `config.yaml` files with duplicate mapping keys in `symbol-mapping` when applying discipline-specific settings. The regex replacing the template section stopped at blank lines between category groups, leaving leftover template entries that duplicated the discipline entries. This caused `js-yaml` to throw a `duplicated mapping key` error, which silently broke workspace loading (the `workspace:` field was never read).

## [3.24.0] — 2026-03-08

### Added

- **Auto-graph on scan** (1.3): `paradigm scan` now auto-generates `.paradigm/graphs/auto.graph.json` after every index rebuild. Configurable via `graph.auto-generate` in config.yaml (default: true). Symbol graph UI always shows current data with zero manual effort.

- **Doctor context audit** (1.2): `paradigm doctor --context` runs 7 new AI instruction file quality checks:
  - `stale-references` — dead file/dir paths in CLAUDE.md, .cursorrules, AGENTS.md (Error)
  - `convention-contradictions` — conflicting naming/style directives (Warning)
  - `undocumented-stack` — major deps not mentioned in instruction files (Advisory)
  - `purpose-coverage` — percentage of source dirs with .purpose coverage (Warning <80%)
  - `orphaned-symbols` — symbols with zero cross-references (Advisory)
  - `stale-portal` — portal routes with no matching implementation file (Error)
  - `instruction-vagueness` — vague language like "try to", "maybe", "if possible" (Advisory)

- **Garbage collection sweeps** (2.2): `paradigm sweep` with 9 entropy checks and auto-fix:
  - Orphaned symbols, stale purpose, phantom gates, dead signals, broken flows, lore rot, tag orphans, aspect semantic drift, coverage decay
  - Fix ON by default (`--dry` for report only)
  - Auto-records lore entry tagged `arc:sweep` after every run
  - Strict thresholds: 14-day staleness, 90% coverage minimum

- **Adaptive heat map** (2.3): Query-to-symbol relevance learning with 3 new MCP tools:
  - `paradigm_heatmap_query` — find historically relevant symbols for keywords
  - `paradigm_heatmap_record` — record/correct keyword-symbol associations (positive/negative signals)
  - `paradigm_heatmap_stats` — view heat map statistics and top associations
  - Confidence decay (5% per 30 days without reinforcement)
  - Static tier classification (hot/warm/cold) added to scan index entries

- **Spec pipeline** (3.2): Gated 5-stage workflow with 7 new MCP tools + CLI:
  - Stages: specify → plan → task → implement → validate
  - 3 gate modes: auto (pass-through), manual (human approval), sentinel (automated checks)
  - 4 built-in templates: add-feature, bug-fix, security-change, refactor
  - CLI: `paradigm pipeline start|status|advance|configure|abort|list`
  - MCP: `paradigm_pipeline_start|status|advance|configure|escalate|abort|list`
  - Pipeline state persisted as YAML in `.paradigm/pipeline/`
  - Completed pipelines archived to `.paradigm/pipeline/completed/`

### Changed

- `@a-company/paradigm` 3.23.4 → 3.24.0
- `@a-company/paradigm-mcp` 3.18.1 → 3.19.0 (10 new MCP tools)
- Doctor command refactored from single file to `commands/doctor/` directory

## [3.23.4] — 2026-03-08

### Added

- **Cross-study and expansion planning lore** (`@a-company/paradigm` 3.23.3 → 3.23.4): Recorded strategic planning sessions as lore entries
  - `L-2026-03-07-ascend-222941-001`: Deep landscape scan of 15 paradigm-adjacent frameworks across 5 competitive tiers (Packmind, Kiro, Spec Kit, Harness Engineering, Codified Context, AAIF, Augment Code, Sourcegraph, and more)
  - `L-2026-03-08-ascend-054731-001`: Item-by-item audit of 9 expansion plan initiatives — 2 struck (already shipped), 2 deferred, 5 active with expanded scope
  - Personas index auto-generated during reindex
  - History index updated with recent implementation events

## [3.23.3] — 2026-03-07

### Fixed

- **Skill shell injection compatibility** (`@a-company/paradigm` 3.23.2 → 3.23.3, plugin 3.24.0 → 3.24.1): Shell injections (`!` commands) in 3 skills used `&&`/`||` chaining and pipe operators which Claude Code's permission checker rejects as multi-operation commands
  - `doctor`: 4 injections using `test -f && echo || echo` and subshells → simplified to `ls` commands
  - `preflight`: 1 injection using `test -f && echo || echo` → `ls`, 1 using `git status | head` → removed pipe
  - `ripple`: 1 injection using `test -f && echo || echo` → `ls`
  - `handoff`: 1 injection using `git status | head` → removed pipe

## [3.23.2] — 2026-03-07

### Fixed

- **Purpose file validation cleanup** (`@a-company/paradigm` 3.23.1 → 3.23.2): Fixed 6 validation issues across 3 `.purpose` files
  - `packages/paradigm/src/core/.purpose`: Aspects `habits-loader` and `habits-types` missing `~` prefix and required anchors — replaced with proper `~habits-loader` and `~habits-types` aspects with code anchors
  - `packages/sentinel-web/.purpose`: Converted from non-standard array-style format to map-style; added missing `name` field on `$event-ingestion` flow
  - `packages/premise/core/.purpose`: Flow `$symbol-aggregation` referenced undefined `#symbol-extractor` — changed to `#aggregator` which contains the extraction logic

## [3.24.0] — 2026-03-05

### Added

- **Skills v2 upgrade** (plugin 3.23.1 → 3.24.0): All 13 plugin skills upgraded to Claude Code Skills v2 format with full YAML frontmatter
  - **Forked context** (`context: fork`) on 8 skills — preflight, postflight, sentinel, doctor, observe, ripple, review, handoff run in isolated subagents, keeping the main conversation clean
  - **Agent routing** — analysis skills route to `paradigm:architect`, compliance skills to `paradigm:reviewer`, data-fetching to `Explore`
  - **Shell injection** (`!`command``) on 5 skills — git status, diffs, config checks pre-loaded before the prompt starts, saving 2-4 MCP round-trips per invocation
  - **Tool restrictions** (`allowed-tools`) on all 13 skills — read-only analysis skills can't accidentally write files
  - **Manual-only** (`disable-model-invocation`) on init, shift, scan — prevents unintended auto-triggering
  - **Argument hints** (`argument-hint`) on 5 skills for autocomplete UX
- **3 new skills**: `/paradigm:ripple` (forked impact analysis), `/paradigm:review` (forked compliance review), `/paradigm:handoff` (forked session handoff)
- **Skills v2 design spec** at `docs/specs/skills-v2-upgrade.md` — full migration plan, token savings analysis, risk matrix, and long-term vision

## [3.23.1] — 2026-03-05

### Fixed

- **Plugin version detection uses semver sort** (`@a-company/paradigm` 3.23.0 → 3.23.1, `@a-company/paradigm-mcp` 3.18.0 → 3.18.1): Plugin update checker used alphabetical `.sort()` on cache directory names, causing `3.9.0` to rank above `3.23.0` (since `"9" > "2"` in string comparison). Every project reported stale 3.9.0 as the installed version. Replaced with numeric semver comparator in both `plugin-update-checker.ts` (MCP) and `plugin/check.ts` (CLI)

## [3.23.0] — 2026-03-04

### Changed

- **Graph Generate writes to named files** (`@a-company/paradigm` 3.22.0 → 3.23.0, `@a-company/paradigm-mcp` 3.17.0 → 3.18.0): `paradigm_graph_generate` MCP tool now requires a `name` parameter and always writes to `.paradigm/graphs/{name}.graph.json`, returning a lightweight summary instead of the full JSON. Fixes token overflow on large projects (192K+ chars). CLI `paradigm graph generate` takes name as a required positional arg
- **Graph server serves saved graphs**: New `/api/graphs` and `/api/graphs/:slug` endpoints list and serve saved `.graph.json` files from `.paradigm/graphs/`
- **Load Dialog shows saved graphs**: Graph UI Load Dialog now fetches and displays saved graphs with metadata (name, node/edge counts, size, date) for one-click loading

## [3.22.0] — 2026-03-04

### Added

- **Habits CRUD MCP tools** (`@a-company/paradigm-mcp` 3.16.0 → 3.17.0): Three new MCP tools — `paradigm_habits_add`, `paradigm_habits_edit`, `paradigm_habits_remove` — for programmatic habit management with full validation. Agents can now create, update, and delete custom habits without raw-editing YAML
- **Individual `.habit` file format**: Custom habits can now live as individual `.paradigm/habits/{id}.habit` YAML files (or global `~/.paradigm/habits/`), following the same pattern as `.protocol`, `.lore`, and `.persona` files. Coexists with existing `habits.yaml` — no migration needed
- **Habit validation**: `validateHabitDefinition()` validates required fields, kebab-case IDs, enum values, and check type/param consistency
- **5-step habit merge order**: Both MCP and CLI loaders now load habits from: seeds → global yaml → global .habit files → project yaml → project .habit files
- **Release version-bump habit**: New blocking on-stop habit (`release-version-bump.habit`) enforces package version bumps before session ends, with per-package versioning rules
- **Symbol Graph UI** (`paradigm graph`): Interactive React + xyflow canvas for visualizing symbol relationships. Includes drag-and-drop nodes, grouping, save/load, PNG/JSON export, and real-time symbol data from a local Express server
- **Graph Generate MCP tool** (`paradigm_graph_generate`): Produces GraphState JSON for the Symbol Graph UI from scan-index data with auto-positioned nodes and group layout

## [3.20.2] — 2026-03-04

### Fixed

- **Lore viewer crashes on old author format** (`@a-company/paradigm` 3.20.1 → 3.20.2): Fix 500 errors on `/api/lore/symbols` and `/api/sessions` when lore entries have the old `{type, id, model}` author object format. Fix React error #31 in LoreCard and DetailPanel by rendering author defensively. Normalize non-array `symbols_touched`/`symbols_created` fields to arrays

## [3.20.1] — 2026-03-03

### Fixed

- **Plugin version sync** (`@a-company/paradigm` 3.20.0 → 3.20.1): Sync Claude Code plugin version to match paradigm CLI version (3.13.0 → 3.20.0)

## [3.20.0] — 2026-03-03

### Added

<!-- impact: runtime -->
- **New package: `@a-company/paradigm-runtime` v0.1.0** — Runtime contracts for Paradigm Studio. Graph schema types, runtime API operation types (query/write/traverse/computed), forward-only migration engine with diff generator and history tracking, version fingerprinting for cross-component compatibility checking. Sub-path exports: `/schema`, `/migration`, `/logger`, `/telemetry`

<!-- impact: logger -->
- **Logger API stability annotations** (`@a-company/paradigm-logger` 3.5.0 → 3.5.1): Added `@public @stable` JSDoc annotations to all exported types in `packages/logger/src/types.ts`. Created `packages/logger/API.md` documenting the public contract

<!-- impact: dev-only -->
- **Changelog impact tags**: Established convention for `<!-- impact: runtime|logger|schema|sentinel|dev-only|migration -->` HTML comments on changelog entries for programmatic parsing by Studio platform

### Changed

<!-- impact: dev-only -->
- **Root monorepo scripts** (`@a-company/paradigm` 3.19.4 → 3.20.0): Added `@a-company/paradigm-runtime` to `build:packages` (after sentinel) and `publish:all` scripts

## [3.19.4] — 2026-03-02

### Fixed

- **PLSAT scroll bounce and code block clipping** (`@a-company/paradigm` 3.19.3 → 3.19.4, `@a-company/university` 3.10.3 → 3.10.4): Remove nested scroll containers (no more bounce); remove `overflow: hidden` from choice buttons so code blocks scroll horizontally; widen answer column to `1.5fr`

## [3.19.3] — 2026-03-02

### Fixed

- **PLSAT container still too narrow** (`@a-company/paradigm` 3.19.2 → 3.19.3, `@a-company/university` 3.10.2 → 3.10.3): Widen PLSAT container to 1400px unconditionally (was 1200px via `:has()`); add `min-width: 0` on grid columns to prevent code block overflow

## [3.19.2] — 2026-03-02

### Fixed

- **PLSAT split layout too narrow** (`@a-company/paradigm` 3.19.1 → 3.19.2, `@a-company/university` 3.10.1 → 3.10.2): Widen PLSAT container to 1200px when split-layout questions are active; add horizontal scrolling to code blocks inside answer choices to prevent clipping

## [3.19.1] — 2026-03-02

### Fixed

- **Version bump for publish** (`@a-company/paradigm` 3.19.0 → 3.19.1, `@a-company/university` 3.10.0 → 3.10.1): Rebuild university UI assets so version badge reflects correct version

## [3.19.0] — 2026-03-02

### Changed

#### Assessment Consolidation into Lore (`@a-company/paradigm` 3.18.0 → 3.19.0, `@a-company/paradigm-mcp` 3.14.0 → 3.15.0)

Assessments are now part of the lore system. Arcs become `arc:{name}` tags, assessment types (`retro`, `insight`, `decision`, `milestone`) become regular lore entry types. Six assessment MCP tools are deprecated as thin wrappers forwarding to lore.

- **Schema**: `LoreEntry` gains `body`, `linked_lore`, `linked_tasks`, `linked_commits` fields; `type` is now optional (defaults to `agent-session`); new types `retro` and `insight`
- **Filters**: `tag` prefix filter and `hasBody` boolean filter on lore search (MCP, CLI, viewer)
- **Deprecated tools**: `paradigm_assessment_record/list/get/search/arc_create/arc_close` — all forward to lore with `arc:*` tags; descriptions prefixed `[DEPRECATED]`
- **Session recovery**: `paradigm_context_check` breadcrumbs and recovery now search lore for `arc:*` tags instead of loading assessment directories
- **Task hints**: `paradigm_task_done` references lore instead of assessments

### Added

- **`paradigm lore migrate-assessments`** CLI command: converts `.paradigm/assessments/` entries to lore with `arc:{arc_id}` and `assessment:{type}` tags; renames originals to `.migrated`; supports `--dry-run`
- **`paradigm lore retag`** CLI command: bulk add/remove tags on matching lore entries with `--add`, `--remove`, and standard filter options (`--type`, `--symbol`, `--author`, `--from`, `--to`, `--tags`)
- **CLI enhancements**: `paradigm lore record` gains `--body`, `--link-lore`, `--link-commits` options; `paradigm lore show` displays body, linked entries, and new type colors
- **Lore Viewer**: body display (preformatted), linked entries (clickable IDs), arc tag badges (blue styling), tag dropdown filter populated from `/api/lore/tags`, `retro`/`insight` in type filter
- **Server**: `GET /api/lore/tags` endpoint returns unique tags with counts; existing list endpoint accepts `tag` and `hasBody` query params

#### University Content & PLSAT Layout (`@a-company/university` 3.10.0 → 3.10.1)

- **PARA-501 rewrite**: "Assessment Loops" lesson → "Lore as Unified Project Memory" — teaches tag-driven classification, arc tags, body field, and linking between entries
- **PLSAT v3.0**: Questions plsat-091/092/093 updated from assessment model to unified lore model
- **PLSAT two-column layout**: `QuestionCard` gains `splitLayout` prop — CSS Grid with question on left, choices on right; responsive stacking at 768px

## [3.18.0] — 2026-03-02

### Changed

#### Lore Schema Refactor: Author/Agent Split (`@a-company/paradigm` 3.17.2 → 3.18.0, `@a-company/paradigm-mcp` 3.13.0 → 3.14.0)

Separates the human author from AI agent metadata across the entire lore system. Previously `author` was an object with a `type` discriminator — now it's always a string identifying the human user, with a separate optional `agent` field for AI info.

- **Schema**: `author` is now a plain string (the human user); `agent?: { provider, model }` is a new optional field; `assistedBy` removed
- **File naming**: New entries use `.lore` extension with author+time IDs (`L-2026-03-02-ascend-143025-001.lore`) to prevent multi-user conflicts
- **Backward compatible**: Old `.yaml` entries with `author: { type, id, model }` are normalized transparently on read via `normalizeLoreEntry()`
- **Author resolution**: `resolveAuthor()` chain: `PARADIGM_AUTHOR` env → `git config user.name` → `os.userInfo().username` → `'unknown'`
- **Provider inference**: `inferProvider()` maps model names to providers (claude→anthropic, gpt→openai, gemini→google, etc.)
- **Filter changes**: `hasAgent` boolean replaces `authorType` enum; deprecated `authorType` still accepted for backward compat
- **MCP tools**: `paradigm_lore_search` gains `hasAgent` param; `paradigm_lore_record` auto-resolves human author and sets agent metadata
- **Lore Viewer**: Author shown as human user everywhere; agent displayed separately when present; filter pills updated to "All / Human Only / AI-Assisted"
- **CLI**: All lore commands (`list`, `show`, `timeline`, `delete`, `record`) updated for new schema
- **New files**: `normalize.ts` (entry normalization + provider inference), `resolve-author.ts` (human author detection)
- **Tests**: 59 tests passing across `normalize.test.ts`, `filter.test.ts`, `storage.test.ts`

### Added

- **Git context on lore entries**: Every lore entry now auto-captures `git_context: { ref, branch, dirty }` at write time — answers "what did the codebase look like when this was recorded?"
- **Custom metadata field**: `meta: Record<string, unknown>` on lore entries for project-defined key-value pairs (sprint numbers, meeting types, experiment IDs, etc.)
- **`--meta` CLI flag**: `paradigm lore record --meta '{"sprint": 12}'` attaches project metadata via CLI
- **`meta` MCP param**: `paradigm_lore_record` accepts `meta` for agent-driven metadata attachment
- **Viewer display**: DetailPanel shows git context (commit, branch, dirty status) and metadata key-value pairs

## [3.17.2] — 2026-03-02

### Fixed

- **Full null-safety pass for `symbols_touched` across all lore code** (`@a-company/paradigm` 3.17.1 → 3.17.2): YAML-loaded lore entries may omit `symbols_touched` despite the TypeScript type marking it required — added defensive null checks across 10 files:
  - **Server routes**: `lore.ts` symbol filter and `/symbols` aggregation
  - **Frontend**: `DetailPanel.tsx`, `LoreCard.tsx`, `SessionView.tsx`, `loreStore.ts` search
  - **CLI commands**: `lore list`, `lore show`, `lore timeline`, `lore delete`
  - **Core**: `filter.ts` symbol filter and full-text search

## [3.17.1] — 2026-03-02

### Fixed

- **Lore Viewer crash on projects with incomplete entries** (`@a-company/paradigm` 3.17.0 → 3.17.1): Sessions API returned 500 when lore entries were missing `symbols_touched` field — added null checks in server route and defensive optional chaining in LoreCard component

## [3.17.0] — 2026-03-02

### Added

#### Lore Viewer UX (`@a-company/paradigm` 3.16.1 → 3.17.0)

- **Light mode toggle**: Sun/moon button to the right of the view switcher segmented control. Theme persists to localStorage.
- **Author-based column layout**: Timeline entries now appear on the right by default. Click an author pill to move their entries to the left column, creating a side-by-side conversation view. Click `×` to remove them. When no authors are selected for the left, entries display in a single-column layout. Selection persists to localStorage.
- Replaced hardcoded human-left/agent-right split — any author (human or agent) can be placed on either side

## [3.16.1] — 2026-03-01

### Fixed

- **University UI version badge** (`@a-company/university` 3.9.0 → 3.9.1): Rebuild UI dist so the `vite.config.ts` fix from 3.16.0 is included in the published package — version badge now shows `v3.9.1` instead of `v0.1.0`

## [3.16.0] — 2026-03-01

### Added

#### Protocols University Content (`@a-company/university` 3.7.1 → 3.9.0)

- **PARA 301 lesson**: "Protocols — Repeatable Patterns" — covers protocol storage, step types, searching, recording, freshness tracking, and the protocol workflow
- **3 PLSAT questions** (slots 094-096): protocol search workflow, recording patterns, freshness/staleness/broken status
- **Updated operational loop**: PARA 301 "Operational Excellence" capstone now includes protocol search in the Discover phase and protocol recording in the Capture Knowledge phase
- **New protocol**: `update-university-content.protocol` — general protocol for adding lessons, quizzes, and PLSAT questions
- PLSAT totalSlots updated to 99 (correctly counts passage sub-questions), description updated to match

### Fixed

- **University UI version badge**: Showed "v0.1.0" instead of the actual package version — `vite.config.ts` now reads from parent `package.json` instead of falling back to the UI sub-package's hardcoded version
- **PLSAT question count mismatch**: Exam rules showed 96 questions but metadata said 90 — `totalSlots` and description now reflect the actual resolved count (99) including passage sub-questions

#### Protocols — Repeatable Implementation Patterns (`@a-company/paradigm-mcp` 3.11.0 → 3.13.0, `@a-company/paradigm` 3.14.1 → 3.16.0)

Protocols capture step-by-step implementation patterns with exact file references, learned from completed work. Agents search protocols before exploring — saving 100-200k tokens per task when a matching pattern exists.

- **5 new MCP tools**: `paradigm_protocol_search` (fuzzy match by task description), `paradigm_protocol_get`, `paradigm_protocol_record`, `paradigm_protocol_update`, `paradigm_protocol_validate`
- **Fuzzy search**: Tokenizes task descriptions, scores against trigger phrases (weight 3), tags (weight 2), name/description (weight 1), step notes (weight 0.5)
- **Freshness tracking**: Protocols auto-validated during `paradigm_reindex` — missing files → broken, modified exemplar → stale, all valid → current
- **Status integration**: `paradigm_status` includes protocol health (total/current/stale/broken)
- **Lore integration**: `paradigm_lore_record` detects "protocol-worthy" sessions (2+ new files following existing patterns) and returns a `protocol_suggestion` draft
- **`/protocol` skill**: Search or record protocols via slash command
- **36 seed protocols** covering all paradigm patterns:
  - MCP/Tools (5): add-mcp-tool, add-mcp-tool-with-status, add-tool-with-reindex-integration, add-tool-with-workspace-support, add-tool-with-sentinel-schema
  - CLI (6): add-cli-command, add-command-with-subcommands, add-command-with-prompts, add-command-with-file-output, add-workspace-subcommand, add-team-subcommand
  - Sentinel (4): add-sentinel-event-schema, add-sentinel-server-route, add-sentinel-adapter, add-sentinel-mcp-integration
  - Auth (2): add-portal-gate, add-portal-route-with-gates
  - University (3): add-university-course, add-university-quiz, add-plsat-question
  - IDE/Agents (2): add-ide-adapter, add-agent-provider
  - Data (4): add-paradigm-type, add-aspect-with-anchors, add-wisdom-entry, add-spec
  - Testing (2): add-unit-test, add-integration-test
  - Docs (2): add-upgrade-guide, add-case-study
  - Infra (6): add-skill, add-mcp-resource, add-hook-script, record-lore, update-changelog, update-university-content
- Storage: `.paradigm/protocols/` with `.protocol` extension per file and auto-generated `index.yaml`
- Spec: `docs/specs/protocols.md`

## [3.14.1] — 2026-03-01

### Fixed

- **PLSAT 500 error** (`@a-company/university` 3.7.0 → 3.7.1): `resolveV3()` didn't handle `variant-group` item type in v3.0 exam JSON — 6 items fell into the passage branch, crashing on undefined `item.questions`. Now treats `variant-group` identically to `standalone`.
- Added try-catch around PLSAT version route handler for proper error responses instead of bare 500s

## [3.14.0] — 2026-03-01

### Changed

#### Sentinel Dashboard UX Improvements (`@a-company/sentinel`)

Overhauled the Logs and Events views in the Sentinel dashboard for better usability.

- **Full timestamps**: Both views now show `YYYY-MM-DD HH:MM:SS` (locale-independent manual formatting)
- **Expand All / Collapse All**: Toolbar toggle to bulk-expand all rows — expanded rows unwrap truncated message text and show data payloads
- **Resizable columns**: Drag column header borders to resize Time, Level, Symbol, Service, Type columns
- **Merged Level + Category** (EventsView): Removed redundant Category column; category now appears as a colored `[category]` badge inline in the Type cell (hidden when "unknown")
- **Exclusion filters**: Right-click any row to exclude by symbol, symbol type, message, or service — active exclusions appear as dismissible chips below the toolbar with a "Clear all" link
- Both views switched to CSS grid layout with shared column widths between header and rows
- Auto-scroll now stays at top (newest entries) instead of jumping to bottom
- EventsView grid reduced from 6 columns to 5

### Added

#### Bundle Sentinel Binaries into Paradigm (`@a-company/paradigm` 3.13.0 → 3.14.0, `@a-company/sentinel` 3.6.0 → 3.7.0)

`npm i -g @a-company/paradigm` now provides `sentinel` and `sentinel-mcp` binaries — no separate `@a-company/sentinel` install needed.

- Added `sentinel` and `sentinel-mcp` tsup build entries (same cross-compile pattern as `paradigm-mcp`)
- Added `sentinel` and `sentinel-mcp` bin entries to package.json
- Added runtime dependencies: `simple-git`, `ws`, `uuid`
- Fixed sentinel CLI hardcoded version (`0.2.0` → dynamic from package.json via `createRequire`)
- Renamed `dashboard` command to `defend` (`sentinel defend`, `paradigm sentinel defend`)
- Copied sentinel UI assets into paradigm dist during build (same pattern as university-assets)

## [3.12.0] — 2026-02-28

### Added

#### Workspace DX — `--workspace` Flag + CLAUDE.md Injection (`@a-company/paradigm` 3.11.0 → 3.12.0)

Simplified workspace setup from 4 commands across 3 directories to a single `paradigm shift --workspace "name"` from any member project.

**`paradigm shift --workspace` Flag:**
- `--workspace <name>`: Creates `../.paradigm-workspace` with the current project as first member, or joins an existing workspace
- `--workspace-path <path>`: Override the default workspace file location
- Automatically detects project role (api, client, shared, etc.) from directory name and dependencies
- Updates local `.paradigm/config.yaml` with workspace link
- Runs workspace reindex after scan (Step 3b) when workspace is configured
- Shows workspace-specific next steps in summary (join sibling projects)
- Idempotent: re-running from an already-joined project is a no-op

**CLAUDE.md Workspace Section Injection:**
- `ParadigmFiles` interface now includes optional `workspace` field
- `loadParadigmFiles()` reads workspace config and populates member info
- New `generateWorkspaceSection()` in base adapter renders: member table, cross-project tools reference, symbol prefix guidance
- Claude adapter calls it after Multi-Agent Orchestration section — only emitted when workspace has sibling projects

**Testing Document:**
- Created `docs/testing/workspace-deus-test-plan.md` — structured test plan for Opus agents validating the end-to-end flow in deus-backend/deus-frontend

## [3.11.0] — 2026-02-28

### Added

#### Enforcement Gaps — Hook Unification + New Checks (`@a-company/paradigm` 3.10.0 → 3.11.0, `@a-company/paradigm-mcp` 3.10.0 → 3.11.0)

Unified the duplicated Claude Code and Cursor stop hooks into a shared `paradigm-common.sh` library, and wired up three enforcement gaps that were configured but never checked.

**Hook Unification:**
- Extracted checks 1–8 (plus new 9–11) into `paradigm-common.sh` — single source of truth
- Claude Code and Cursor stop hooks are now thin wrappers that source the common library
- Platform-specific logic (CWD extraction, loop guard, followup JSON) stays in wrappers
- `generate-hooks.mjs` copies `paradigm-common.sh` to both plugin directories
- `paradigm hooks install` deploys `paradigm-common.sh` alongside stop scripts

**Check 9 — Purpose-Required Enforcement:**
- Validates `purpose-required` patterns from `.paradigm/config.yaml`
- Directories matching configured globs (e.g., `src/*`, `packages/*`) must have `.purpose` files
- `paradigm doctor` now reports purpose-required compliance

**Check 10 — Smart Aspect Drift with Auto-Heal:**
- New CLI command: `paradigm drift check [--json] [--auto-heal]`
- Reads `.paradigm/aspect-graph.db` directly to detect drifted anchors
- 3-layer detection: exact hash → normalized hash → git-aware line mapping
- Auto-heals shifted anchors (updates both DB and `.purpose` files)
- Stop hook calls `paradigm drift check` and reports genuinely drifted content as blocking

**Check 11 — Portal Gate Implementation Compliance:**
- New CLI command: `paradigm portal check [--json]`
- Wraps existing `checkPortalCompliance()` for CLI access
- Detects gates used in code but not declared in `portal.yaml` (blocking violation)
- Detects gates declared but never referenced (warning in doctor)
- `paradigm doctor` now reports portal gate compliance status

**Exported Helpers (paradigm-mcp):**
- `computeLineShift()`, `healAnchorInPurposeFile()`, `parseUnifiedDiffHunks()` now exported from `aspect-graph.ts`
- `DiffHunk` and `LineMapping` interfaces now exported

## [3.10.0] — 2026-02-28

### Added

#### Workspaces — Multi-Project Symbol Awareness (`@a-company/paradigm` 3.9.0 → 3.10.0, `@a-company/paradigm-mcp` 3.9.0 → 3.10.0)

Cross-project symbol sharing via `.paradigm-workspace` files. Sibling projects can now see each other's symbols for ripple analysis, search, navigation, and gate awareness.

**Phase 1 — File Format + Discovery:**
- `.paradigm-workspace` YAML schema with version, name, and members (name, path, role, exports)
- `workspace` field in `.paradigm/config.yaml` pointing to workspace file
- Workspace loader reads sibling `scan-index.json` files (read-only)
- Export filtering: members control visibility via glob patterns
- Graceful degradation: missing files warn and continue

**Phase 2 — Cross-Project Search + Ripple:**
- `paradigm_search` gains `includeWorkspace` parameter — searches sibling indices with `{member}/` namespace prefix
- `paradigm_ripple` gains `includeWorkspace` parameter — adds `workspaceImpact` section with cross-project references
- Impact level auto-upgrades when cross-project references exist

**Phase 3 — Navigation + Portal Awareness:**
- `paradigm_navigate` with `find` intent falls back to workspace siblings when symbol not found locally
- `paradigm_navigate` with `context` intent includes relevant sibling symbols
- `paradigm_gates_for_route` learns gate patterns from sibling `portal.yaml` files

**Phase 4 — CLI + Reindex:**
- `paradigm workspace init` — discovers sibling projects, auto-detects roles, creates `.paradigm-workspace`
- `paradigm workspace status` — shows member status, symbol counts, last indexed time
- `paradigm workspace reindex` — runs `paradigm scan` in all member directories
- `paradigm_workspace_reindex` MCP tool — reindex all members from AI assistant
- `paradigm shift` auto-detects `.paradigm-workspace` in parent directories

**Backward Compatibility:**
- No `workspace` in config.yaml → all behavior identical to 3.9.0
- `includeWorkspace` defaults to `false` — workspace search is opt-in per query
- Missing workspace file, missing sibling index → warn and continue

## [3.9.0] — 2026-02-26

### Added

#### Personas — Actor-Driven Journey Testing (`@a-company/paradigm-mcp` 3.8.0 → 3.9.0)

Named test actors with traits, journeys, and spawn chains — turning portal/flow topology into executable, validated test specifications.

**Phase 1 — Schema + CRUD + Validation:**
- `.persona` file format with traits, trigger, fixtures, and ordered journey steps
- 10 MCP tools: `persona_create`, `persona_get`, `persona_list`, `persona_update`, `persona_delete`, `persona_add_step`, `persona_remove_step`, `persona_validate`, `persona_coverage`, `persona_affected`
- Full cross-reference validation: gates vs portal.yaml, routes vs portal.yaml, flows vs flow-index, spawn cycle detection
- Coverage analysis: routes/gates/flows with and without persona coverage
- Persona index auto-generated during `paradigm_reindex`

**Phase 2 — Ripple Integration:**
- `paradigm_ripple` now includes `personas_affected` showing which personas traverse a changed gate/flow/route
- Spawn chain blocking: shows downstream personas that would break if a step fails

**Phase 3 — Execution Engine:**
- `paradigm_persona_run` executes journeys against a running server
- Template interpolation: `{{fixtures.X}}`, `{{produces.X}}`, `{{context.X}}`, `{{env.X}}`
- Step-by-step HTTP execution with expect assertions (status, body.has, body.match)
- Produces extraction and carry-forward between steps
- Spawn chain orchestration with topological ordering
- Dry-run mode for validation without requests
- Chain execution with permutation overrides

**Phase 4 — Sentinel Integration:**
- Schema `paradigm-personas` auto-registers on first run
- Events emitted: `persona.run.start`, `persona.step.pass/fail/skip`, `persona.run.complete`, `persona.chain.complete`
- Query with: `paradigm_sentinel_events({ schema: "paradigm-personas" })`

## [3.8.0] — 2026-02-26

### Added

#### Smart Drift Detection (`@a-company/paradigm-mcp` 3.7.0 → 3.8.0)

Upgrades `paradigm_aspect_drift` from a brittle hash-only tripwire to a layered, self-healing anchor system.

**Phase 1 — Normalized Hashing:**
- `normalizeForHash()` strips trailing whitespace, blank lines, and collapses internal spaces before hashing
- Two hashes stored per anchor: `content_hash` (exact) and `normalized_hash` (format-tolerant)
- Formatter runs (`prettier`, `eslint --fix`) no longer trigger false drift
- Cosmetic-only changes auto-heal by updating the exact hash in-place

**Phase 2 — Git-Aware Line Mapping:**
- `materialized_at_commit` records git HEAD at reindex time
- `parseUnifiedDiffHunks()` parses `@@ -old,count +new,count @@` format
- `computeLineShift()` translates anchor line ranges through accumulated diff offsets
- When code shifts position without changing, anchors auto-update in both the SQLite DB and `.purpose` files
- Handles shift + cosmetic combo (lines moved AND reformatted)
- Falls back gracefully when git is unavailable

**DriftResult v2:**
- `status`: `clean` | `cosmetic` | `shifted` | `relocated` | `modified` | `missing`
- `resolvedBy`: `exact-hash` | `normalized-hash` | `git-line-mapping` | `content-search` | `none`
- `suggestedStart`/`suggestedEnd` for shifted anchors
- `autoHealed` flag indicates whether fixes were applied
- Backwards-compatible `drifted` boolean retained

**Tool updates:**
- `paradigm_aspect_drift` gains `autoHeal` parameter (default: `true`)
- Response reports cosmetic, shifted, and modified counts separately
- Auto-healed anchors report which `.purpose` files were patched

## [3.7.0] — 2026-02-26

### Added

#### Task Management (`@a-company/paradigm-mcp` 3.6.0 → 3.7.0)

Persistent personal task tracking that survives context windows. Minimal structure, maximum linkability.

- **`paradigm_task_create`** — create a task with blurb, priority (high/medium/low), tags, and optional lore links
- **`paradigm_task_list`** — list/filter tasks by status (open/done/shelved), priority, tags; sorted by priority then date
- **`paradigm_task_update`** — update blurb, priority, status, tags, or linked assessments/lore
- **`paradigm_task_done`** — mark task complete (shorthand)
- **`paradigm_task_shelve`** — shelve a task for later (shorthand)
- Storage: `.paradigm/tasks/entries/{YYYY-MM-DD}/T-*.yaml` with auto-generated sequential IDs
- Session recovery surfaces top 5 open tasks by priority

#### Assessment Loops (`@a-company/paradigm-mcp` 3.6.0 → 3.7.0)

Threaded narrative arcs for sprint-retro-style reflection. AI-generated with human review.

- **`paradigm_assessment_record`** — add a reflection entry to an arc (auto-creates arc if new)
- **`paradigm_assessment_list`** — list arcs, or entries within an arc
- **`paradigm_assessment_get`** — get full entry or arc detail (pass `A-*` for entry, `arc-*` for arc)
- **`paradigm_assessment_search`** — cross-arc search by symbol, tag, type, or date range
- **`paradigm_assessment_arc_create`** — explicitly create an arc
- **`paradigm_assessment_arc_close`** — mark an arc complete or archived
- Entry types: `retro`, `insight`, `decision`, `milestone`
- Cross-references: linked lore entries, task IDs, and commit hashes per entry
- Globally unique entry IDs (`A-YYYY-MM-DD-NNN`) across all arcs
- Storage: `.paradigm/assessments/arcs/{arc-id}/arc.yaml` + `entries/A-*.yaml`
- Session recovery surfaces active arcs related to recovered symbols

#### Session Integration

- Recovery preamble now includes open tasks and active assessment arcs
- Breadcrumb extraction for all 11 new tools

#### Documentation & Onboarding (`@a-company/paradigm` 3.6.0 → 3.7.0, `@a-company/university` 3.5.0 → 3.7.0)

- **CLAUDE.md** — Task/assessment tools added to MCP Workflow Protocol, Token Budget, and update rules
- **README.md** — Tool count updated to 50+, key tools table and directory tree extended
- **commands.md** — Full documentation for all 11 new MCP tools with examples
- **ai-maintenance-protocol.md** — Task tracking and assessment recording workflow sections
- **init.ts** — `paradigm init` now scaffolds `tasks/` and `assessments/` directories
- **.gitignore** — `.paradigm/assessments/` added to runtime data exclusions
- **PARA 501** — Two new lessons: Task Management and Assessment Loops
- **PLSAT v3.0** — 4 new exam questions (86 → 90 slots)

## [3.6.0] — 2026-02-25

### Added

#### Schema-Driven Sentinel — Application-Agnostic Observability (`@a-company/sentinel` 3.5.0 → 3.6.0)

Sentinel is now a **schema-driven, application-agnostic observability platform**. Applications register their own event schemas (event types, temporal scopes, causal hierarchy), and Sentinel ingests, stores, queries, and visualizes any structured event data — zero knowledge of Paradigm symbols, game engines, or any domain required.

- **Schema Registry** — `EventSchemaDeclaration` with scope declarations, event type definitions, causality tracking, and visualization hints
- **SQLite v5 migration** — New `schemas` and `events` tables with 7 indexes (schema, type, scope, scope ordinal, session, timestamp, service)
- **Storage methods** — `registerSchema()`, `getSchema()`, `listSchemas()`, `insertEventBatch()`, `queryEvents()`, `queryEventsByScope()`, `getEventScopes()`, `getEventCount()`, `pruneEvents()`
- **Built-in Paradigm schema** — Existing log/metric/trace types registered as informational schema (`PARADIGM_SCHEMA`)

#### Server API Routes (`@a-company/sentinel` 3.5.0 → 3.6.0)
- `POST /api/schemas` — Register/update event schema (upsert by id)
- `GET /api/schemas` — List all registered schemas
- `GET /api/schemas/:id` — Get specific schema
- `POST /api/events` — Batch event ingestion with schema validation
- `GET /api/events` — Query events with filters (schema, type, category, scope, severity, time range, full-text search)
- `GET /api/events/scopes` — Scope summaries with category breakdowns
- `GET /api/events/scope/:value` — All events within a single scope value
- **WebSocket broadcast** — `type: 'event'` messages for real-time streaming
- **JSON-RPC handlers** — `query_events` and `query_scopes` over WebSocket

#### Browser Transport — `@a-company/sentinel-web` 0.1.0 (NEW)
- **Zero-dependency browser client** for schema-driven event ingestion
- `SentinelWebClient` — sync `emit()`, ring buffer batching, periodic `fetch()` flush, `sendBeacon()` on `beforeunload`
- `RingBuffer` — O(1) push/drain with configurable `drop-oldest`/`drop-newest` backpressure
- `registerSchema()` for client-side schema registration
- `crypto.randomUUID()` for ID generation (no uuid dependency)
- Single retry on 5xx, `onDrop`/`onError` callbacks
- ESM + CJS builds, <2KB target

#### MCP Tools (`@a-company/paradigm-mcp` 3.5.0 → 3.6.0)
- `paradigm_sentinel_schemas` — List/get registered event schemas
- `paradigm_sentinel_events` — Query generic events by schema, type, scope, time, severity
- `paradigm_sentinel_scopes` — Scope summaries with event counts and category breakdown

#### Sentinel UI — Events View (`@a-company/sentinel` 3.5.0 → 3.6.0)
- **Events tab** in Sentinel dashboard
- Schema selector dropdown
- Scope navigator (chip bar for sequential/independent scopes)
- Event table with columns adapted from schema field declarations
- Category filter chips with colors from `visualization.categoryColors`
- High-frequency types hidden by default via `visualization.defaultExcluded`
- Expandable event data rows
- Real-time WebSocket updates (subscribes to `type: 'event'` messages)

### Changed
- `@a-company/sentinel`: 3.5.0 → 3.6.0
- `@a-company/paradigm-mcp`: 3.5.0 → 3.6.0
- `@a-company/paradigm`: 3.5.0 → 3.6.0
- `@a-company/sentinel-web`: 0.1.0 (new package)

---

## [3.5.1] — 2026-02-25

### Fixed

#### ESM Bundling — Aspect Graph Tools (`@a-company/paradigm-mcp`)
- **Externalized `sql.js`** in tsup.config.ts — aspect tools (`aspect_search`, `aspect_get`, `aspect_graph`, `aspect_heatmap`, `aspect_drift`, `aspect_confirm`, `aspect_suggest_scan`) were failing with "Dynamic require of `fs` is not supported" because sql.js's Node.js loader was inlined into ESM bundle
- After fix: all 7 aspect graph MCP tools functional

#### `paradigm_related` Grep Fallback (`@a-company/paradigm-mcp`)
- **Added grep fallback** when symbol is not in index — mirrors `paradigm_ripple`'s fallback pattern
- Returns approximate `usedBy` with file locations and reference counts instead of hard "Symbol not found" error
- Clearly labeled as `status: "not-indexed"` with suggestion to run `paradigm scan`

#### Flow Index — `symbolToFlows` Empty (`@a-company/paradigm`, `@a-company/paradigm-mcp`)
- **`parseFlowSteps` now reads `component:` field** as fallback for `symbol:` — .purpose flow steps use `component: '#name'` format but indexer only checked `symbol:` field
- Fixed in both CLI (`scan/index.ts`) and MCP (`reindex.ts`) code paths
- **`paradigm index` now generates flow-index.json** — previously only `paradigm shift` and `paradigm init` generated it; added `generateFlowIndex` + `generateNavigator` to `probe/index.ts`
- Exported `generateFlowIndex` from `scan/index.ts` for reuse
- Result: 29 symbol-to-flow mappings now populated, `paradigm_flows_affected` returns real data

#### Aspects Missing from Scan Index (`@a-company/probe-core`)
- **Added `aspect` type** to `ScanCategory` union and `ScanIndex` interface
- **Added `addAspect()` handler** in `processSymbol` — aspects were extracted by premise-core but silently dropped by probe-core's generator (`default: break`)
- Result: 201 aspects now in scan-index.json alongside components, flows, gates, signals

### Added

#### Project-Level "Paragon" Fixes
- **`#purpose-parser`** declared in `packages/purpose/core/.purpose` — was referenced in lore/case studies but never indexed
- **`#sentinel-sdk`** declared as feature aggregator in `packages/sentinel/.purpose` — umbrella for `#SentinelClient` (TS) and `#SentinelRustClient` (Rust)
- **`~audit-required`** declared with code anchors in `packages/paradigm/.purpose` — anchored to `audit-logger.ts` and `agent-spawner.ts:274-288`
- **`.paradigm/flows.yaml`** — 10 formal flow definitions with symbol-typed steps: `$init-flow`, `$sync-flow`, `$probe-flow`, `$authorization-flow`, `$orchestration-flow`, `$purpose-parsing`, `$incident-triage`, `$plsat-exam-flow`, `$handoff-roundtrip`, `$wisdom-promotion`
- **Wisdom entries** — 2 antipatterns (`mcp-001`: don't bundle native modules, `mcp-002`: always add grep fallback) + 1 decision (`001`: a-paradigm must maintain 100% stress test pass rate)
- **Case studies** — `docs/case-studies/002-ripple-stress-test-post-restart.md`

### Changed
- Symbol count: 616 → 636 (CLI) / 619 (MCP)
- Scan index now includes `aspects` section (201 entries)
- Flow index `symbolToFlows` now contains 29 mappings across 6 flows

## [3.5.0] — 2026-02-25

### Added

#### Aspect Graph System (`@a-company/paradigm-mcp` 3.4.0 → 3.5.0)
- **SQLite graph engine** — `.paradigm/aspect-graph.db` stores aspects, code anchors, weighted edges, lore links, search weights, and access heatmap; rebuilt from `.purpose` files on every `paradigm_reindex`
- **Three-tier search** — learned mappings (Tier 1) → FTS5 full-text (Tier 2) → Levenshtein fuzzy (Tier 3); search quality improves over time via `paradigm_aspect_confirm` learning loop
- **Recursive ripple** — weighted BFS through aspect graph edges + symbol-index references with multiplicative decay, maxDepth/minWeight pruning, and queue limit
- **Lore bridge** — materializes links between aspects and lore decision records; infers `related-to` edges between aspects that share lore entries
- **Auto-suggest engine** — 8 regex heuristic detectors (magic numbers, hardcoded strings, rate limits, time values, env checks, feature flags, regex patterns, conditional logic) scan source files for undocumented aspects
- **Drift detection** — SHA-256 content hashing of code at anchor line ranges; `paradigm_aspect_drift` reports stale anchors
- **AspectDefinition v3.5 fields** — `value`, `category`, `severity`, `edges`, `lore` (all optional, backwards-compatible)
- **7 new MCP tools** — `paradigm_aspect_search`, `paradigm_aspect_get`, `paradigm_aspect_graph`, `paradigm_aspect_heatmap`, `paradigm_aspect_suggest_scan`, `paradigm_aspect_drift`, `paradigm_aspect_confirm`
- **Materialization in reindex** — `paradigm_reindex` now builds aspect-graph.db alongside scan-index.json, navigator.yaml, and flow-index.json

#### Logger Transport Layer (`@a-company/paradigm-logger` 1.0.0 → 1.1.0)
- **`LogTransport` interface** — pluggable transport for forwarding structured log entries to external sinks
- **`addTransport()` / `removeTransport()`** — runtime transport management on `ParadigmLogger`
- **Transport dispatch** — `SymbolLoggerImpl.emit()` forwards entries (level, symbol, symbolType, message, data, correlationId, timestamp) to all registered transports after console output

#### SentinelTransport Bridge (`@a-company/sentinel` 0.3.0 → 0.4.0)
- **`SentinelTransport`** — bridges `LogTransport` to `SentinelClient` using structural typing (no hard dependency on logger package)
- **`createSentinelTransport()`** — factory accepting `SentinelClient` or `SentinelClientOptions`
- **`enableSentinel()`** — one-liner: `enableSentinel(log, { service: 'my-app' })` attaches transport to logger
- **`./transport` sub-path export** — `import { enableSentinel } from '@a-company/sentinel/transport'`
- **Optional peer dependency** — `@a-company/paradigm-logger >=1.1.0` (optional)

#### Rust Tracing Layer (`sentinel-client` 0.1.0 → 0.2.0)
- **`SentinelLayer`** — `tracing-subscriber::Layer` implementation that forwards tracing events to Sentinel
- **Level mapping** — TRACE/DEBUG → debug, INFO → info, WARN → warn, ERROR → error
- **Symbol extraction** — uses `symbol` field from events, falls back to module path conversion (`my_app::checkout::handler` → `#checkout-handler`)
- **`tracing` feature flag** — opt-in via `sentinel-client = { features = ["tracing"] }`

#### Plugin Updates (paradigm 3.3.0 → 3.4.0)
- **`/paradigm:observe` skill** — view live logs, metrics, and traces from Sentinel; integration setup examples for TS and Rust
- **Sentinel skill** — expanded with observability cross-referencing (correlationId tracing, metrics anomaly checks)

#### Session Recovery
- **User-prompt on recovery** — `paradigm_session_recover` and auto-recovery now instruct agents to ask users whether to continue, discard, or describe a new task before proceeding

#### Full Aspect Audit — 200 aspects documented
- **19 `.purpose` files** updated with cross-cutting rules, decisions, constraints, configurations, and invariants
- **paradigm-mcp** — 54 aspects (tool cache TTLs, session tracking, aspect graph config, search config, orchestration, dispatch, reindex pipeline, MCP server config)
- **sentinel** — 58 aspects (storage schema, matcher, grouper, suggester, server config, auth, rate limiting, client SDK)
- **sentinel-rs** — 8 aspects (new `.purpose` file for Rust client SDK)
- **CLI core** — 21 aspects across 5 files (orchestration, budget, cost estimation, hook compliance, provider requirements)
- **logger** — 5 aspects (log level env resolution, format auto-detection, symbol normalization, correlation, symbol filter)
- **portal** — 18 aspects across 3 packages (core, SDK, viewer)
- **premise/purpose/probe** — 8 aspects (aggregation, parsing, scan generation)
- **university** — 4 aspects (PLSAT threshold, Fisher-Yates shuffle, variant resolution, CORS)
- **paradigm-vscode** — 6 aspects (new `.purpose` file for VS Code extension)

#### University Content Updates (`@a-company/university` 3.2.0 → 3.5.0)
- **PARA-201** — "The Aspect Graph" lesson added to intermediate course
- **PARA-501** — Expanded Sentinel Deep Dive + new "Aspect Graph at Scale" lesson
- **Reference cards** — 7 new MCP tools, Aspect Categories, Edge Relations sections
- **PLSAT v3.0** — 12 new question slots (slot-078 through slot-089) covering aspect graph, drift detection, search tiers, and lore bridge

### Fixed

#### Purpose Parser — Symbol-Prefixed YAML Keys (`@a-company/purpose-core`)
- **Regex pre-processing** — `#Foo:` → `"#Foo":` and `- !signal` → `- "!signal"` before YAML parse, fixing files using `#Component:` shorthand format
- **Normalization before validation** — top-level `#MCPServer` → `components.MCPServer` before Zod strips unknown keys
- **Result** — indexable symbols jumped from 333 → 504, aspects from 11 → 200

### Changed
- Coordinated version bumps: `@a-company/paradigm` 3.5.0, `@a-company/paradigm-mcp` 3.5.0, `@a-company/sentinel` 0.4.0, `@a-company/paradigm-logger` 1.1.0, `sentinel-client` 0.2.0, plugin 3.5.0
- `paradigm_reindex` now returns `aspectGraphStats` with aspect/anchor/edge/loreLink counts
- Premise-core aggregator passes aspect `tags` and `enforcement` through to `SymbolEntry`

#### Sentinel Observability Server (`@a-company/sentinel`)
- **Structured logging API** — `POST/GET /api/logs` with level, symbol, service, session, correlation ID filtering
- **Metrics API** — `POST/GET /api/metrics` with counter, gauge, histogram types; `GET /api/metrics/aggregate/:name` for aggregation (count, sum, min, max, avg)
- **Distributed tracing API** — `POST/GET /api/traces` with span trees, parent-child relationships, cross-service correlation
- **Service registry** — `POST/GET /api/services` with version, PID, environment, last-seen tracking
- **Live state tracking** — `POST/GET /api/state` for real-time app state snapshots with active flows and gates
- **WebSocket streaming** — Real-time broadcast of log entries, flow events, and symbol validation warnings via `ws://`
- **Auto-promote errors to incidents** — Error-level logs automatically create incidents with Sentinel's existing pattern matching
- **Symbol validation on ingestion** — Cross-references log symbols against `.purpose` index, suggests fixes for typos

#### Security & Rate Limiting
- **Bearer token auth middleware** — Permission levels (read/write/admin), token expiry, configurable per-server
- **Per-service rate limiting** — Sliding window counters (1-minute windows), sampling rate support, batch size enforcement
- **Server configuration** — `sentinel.yaml` server section with port, maxLogs, maxBatchSize, auth, rateLimit, TLS settings
- **Environment variable overrides** — `SENTINEL_PORT`, `SENTINEL_MAX_LOGS`, etc.

#### Dashboard UI
- **Logs tab** — Real-time log viewer with WebSocket streaming, level/service/search filters, auto-scroll, expandable JSON data payloads
- **Flows tab** — Live flow visualization (nodes light up as signals/gates fire) plus flow composer for creating new `$flows` from existing symbols via drag-and-drop
- **4-tab navigation** — Design, Logs, Incidents, Flows (was 2 tabs)

#### Client SDKs
- **JS/TS client** (`SentinelClient` in `@a-company/sentinel`) — Batching with ring buffer, auto-retry with exponential backoff + jitter, graceful degradation when server is down, log/metric/trace/state push APIs, `createSentinelClient()` factory
- **Rust client** (`sentinel-rs/`) — Async batching via reqwest/tokio, builder pattern, `debug`/`info`/`warn`/`error` convenience methods, counter/gauge metrics, 10 unit tests

#### MCP Tools (both `@a-company/paradigm-mcp` and standalone `sentinel-mcp`)
- `paradigm_sentinel_logs` — Query structured logs with filters
- `paradigm_sentinel_services` — List registered services
- `paradigm_sentinel_app_state` — Get live app state snapshots
- `paradigm_sentinel_validate_symbol` — Check symbol existence with typo suggestions
- `paradigm_sentinel_flow_activity` — Get recent flow events by symbol type
- `paradigm_sentinel_metrics` — Query and aggregate metrics
- `paradigm_sentinel_traces` — Query distributed traces with span trees

#### Storage
- **Schema v3 migration** — `logs`, `services`, `app_state` tables with 5 indexes
- **Schema v4 migration** — `metrics`, `traces` tables with 6 indexes
- **15+ new storage methods** — insertLog, insertLogBatch, queryLogs, getLogCount, pruneLogs, registerService, updateServiceLastSeen, getServices, upsertAppState, getAppState, getAllAppStates, insertMetric, insertMetricBatch, queryMetrics, getMetricCount, aggregateMetric, pruneMetrics, insertSpan, getTrace, queryTraces

### Changed
- `packages/sentinel/src/server/index.ts` — Rewrote to support WebSocket, shared storage instance, auth + rate-limit middleware on all observability routes
- `packages/sentinel/src/types.ts` — Extended with LogEntry, MetricEntry, TraceSpan, AuthConfig, RateLimitConfig, SentinelServerConfig (158 new lines)
- `packages/paradigm-mcp/src/tools/sentinel.ts` — Added 7 new MCP tool definitions and handlers (121 new lines)
- `packages/sentinel/src/mcp.ts` — Added matching 7 standalone MCP tools (80 new lines)

---

## [3.3.1] — 2026-02-24

### Added
- **Cursor `preToolUse` hook** — New `cursor-pretooluse.sh` fires before Edit/Write with graduated enforcement: silent for 1-2 uncovered edits, warns at 3-4, blocks (exit 2) at 5+. Unlike `afterFileEdit`, `preToolUse` can actually block the agent.
- **Cursor `postToolUse` hook** — New `cursor-posttooluse.sh` fires after Edit/Write with advisory feedback. Unlike `afterFileEdit`, `postToolUse` output is visible to the Cursor agent.

### Fixed
- **Stop hook infinite loop guard** — `cursor-stop.sh` now tracks retry count in `.paradigm/.stop-hook-active`. After 3 retries, allows session to end instead of looping forever.
- **Invisible `afterFileEdit` output** — Cursor ignores all stderr/stdout from `afterFileEdit` hooks. Moved advisory messages to `postToolUse` hook; `cursor-postwrite.sh` now only does background file tracking.

### Changed
- **`paradigm hooks install --cursor`** — Now installs 6 hooks (was 4): added `preToolUse` and `postToolUse` with `Edit|Write` matcher
- **`paradigm hooks uninstall --cursor`** — Cleans up `preToolUse` and `postToolUse` entries alongside existing hooks
- **`paradigm hooks status`** — Shows `preToolUse` and `postToolUse` hook status for Cursor
- **Cursor plugin `hooks.json`** — Added `preToolUse` and `postToolUse` entries
- **Version sync** — `@a-company/paradigm` 3.3.0 → 3.3.1, `@a-company/paradigm-mcp` 3.3.0 → 3.3.1

## [3.3.0] — 2026-02-24

### Added
- **Cursor `sessionStart` hook** — New `cursor-session-start.sh` fires before the agent does anything, injecting `additional_context` with 3 non-negotiable rules (session bookends, .purpose updates, ripple before modify), essential MCP tool signatures, and task-size tiers. Deterministic — not subject to context compaction.
- **Cursor `followup_message` compliance loop** — Stop hook now outputs `followup_message` JSON to stdout when violations are found. Cursor auto-submits this as the next user message, creating a retry loop (up to `loop_limit: 3`).
- **Cursor plugin** (`plugins/paradigm-cursor/`) — Full `.cursor-plugin/` format plugin with hooks, skills (preflight, postflight, lore, scan), MCP server config, and README. Mirrors the existing Claude Code plugin for Cursor's plugin system.
- **Dual-plugin hook generation** — `generate-hooks.mjs` now copies scripts to both `plugins/paradigm/scripts/` (Claude Code) and `plugins/paradigm-cursor/scripts/` (Cursor) as the single source of truth.

### Changed
- **`paradigm hooks install --cursor`** — Now installs 4 hooks (was 3): added `sessionStart` with `paradigm-session-start.sh`; stop hook entry includes `loop_limit: 3`
- **`paradigm hooks uninstall --cursor`** — Cleans up `sessionStart` entries alongside existing hooks
- **`paradigm hooks status`** — Shows `sessionStart` hook status for Cursor
- **Version sync** — `@a-company/paradigm` 3.2.1 → 3.3.0, `@a-company/paradigm-mcp` 3.2.1 → 3.3.0

## [3.2.1] — 2026-02-24

### Added
- **`paradigm-workflow.mdc`** — New Cursor rule file (`alwaysApply: true`) with session bookends, graduated task-size compliance guide, essential MCP tools table, and non-negotiable `.purpose` update rule
- **`paradigm-practices.mdc`** — New Cursor rule file consolidating Phase 5/6 content (habits compliance, lore recording, llms.txt) — closes parity gap with AGENTS.md

### Changed
- **`paradigm-agent-hints.mdc`** — Rewritten to be MCP-first: all CLI command references (`paradigm ripple --json`, `paradigm echo --json`, `jq` queries) replaced with MCP tool calls (`paradigm_ripple()`, `paradigm_search()`, `paradigm_navigate()`)
- **`paradigm-core.mdc`** — Added "CRITICAL RULES (Non-Negotiable)" section with 3 MUST-follow bullets and reference to workflow file
- **Cursor adapter** generates 15 rule files (was 13)

## [3.2.0] — 2026-02-24

### Added

#### Phase 1: Type Safety & Quick Wins
- **Typed interfaces** — Replaced `any` types across `portal/watch.ts`, `mcp/switch.ts`, `mcp/setup.ts`, and `tutorial/index.ts` with proper typed interfaces
- **Actionable sentinel errors** — Generic catch in `sentinel.ts` now provides specific error messages with remediation steps
- **v2-only symbol validation** — `parseSymbol` in `flow-schema.ts` now rejects deprecated v1 prefixes (`@`, `%`, `?`, `&`)

#### Phase 2: Validation & Safety Hardening
- **Circular dependency detection** — DFS-based cycle detection in `flow-validator.ts`; reports cycles in `AllFlowsValidationResult`
- **Lore symbol validation** — `recordLore()` optionally validates `symbols_touched` against registered .purpose, flow, and portal symbols
- **`--dry-run` flag** — Added to `hooks install`, `hooks uninstall`, `lore delete`, and `upgrade` commands
- **`.purpose` file checking** — `symbolExistsInCode` now checks .purpose declarations in addition to source code grep
- **Hook syntax validation** — `bash -n` check on generated hook scripts before writing

#### Phase 3: Habits, Sentinel & Doctor Expansion
- **4 new habit check types** — `commit-message-format`, `flow-coverage`, `context-checked`, `aspect-anchored` with evaluators and seed definitions
- **Configurable sentinel grouping** — `SIMILARITY_THRESHOLD`, time-decay weighting, stack trace fingerprinting in `grouper.ts`
- **Escalation strategy inference** — `suggester.ts` infers strategy (`fix-code`, `rollback`, `config-change`, `scale-up`, `investigate`) instead of hardcoded `fix-code`
- **6 new doctor checks** — Portal.yaml validity, flows.yaml validation, lore health, hook freshness, habits config validity, AGENTS.md staleness

#### Phase 4: Portal, Lint & Pre-Publish
- **Portal test auto-generation** — `portal test` introspects gate `check` expressions to auto-generate test fixtures
- **Portal export** — `paradigm portal export` subcommand outputs gates/routes in csv, json, or markdown format
- **`lint --auto-populate`** — Scans source directories for undocumented components, suggests `.purpose` entries, writes drafts with `--fix`
- **Pre-publish check script** — `scripts/pre-publish-check.mjs` validates builds, version consistency, changelogs, doctor, and plugin hooks.json

#### Phase 5: Documentation Standards & AI Interop
- **`paradigm sync-llms`** — Generates `llms.txt` at repo root with symbols, key files, flows, gates, and conventions
- **AGENTS.md expansion** — Generated AGENTS.md now includes habits compliance, lore recording, session checkpoints, and llms.txt sections
- **`paradigm flow diagram`** — CLI command generates Mermaid flowchart from flow definitions (diamonds for gates, rectangles for actions, rounded boxes for signals)
- **Enhanced MCP tool descriptions** — 52 tools across 14 modules updated with return data shape, usage guidance, and token cost estimates
- **Expanded patterns.md** — 4 new patterns: multi-agent handoff, lore recording, habit compliance, flow-first development
- **Expanded ai-maintenance-protocol.md** — Decision trees for lore recording, flow creation, and new feature compliance checklist

#### Phase 6: Advanced Intelligence
- **ToolCache** — In-memory TTL cache (30s default) for `paradigm_search`, `paradigm_status`, and `paradigm_navigate` MCP tools; cleared on `paradigm_reindex`
- **Plugin version compatibility** — `hooks install` checks `compatibleVersions` field in plugin `hooks.json` and warns if Paradigm version is outside the min/max range
- **Co-authorship tracking** — `assistedBy` field on `LoreEntry` with type (`agent`/`tool`/`human`), id, and optional role
- **Auto-lore drafting** — `draftLoreFromBreadcrumbs()` generates partial lore entries from session data when 3+ files are modified; tagged with `auto-draft`
- **Configurable limits** — `LimitsConfig` in `.paradigm/config.yaml` for `habitsCacheTtlMs`, `breadcrumbsMax`, `threadTrailMax`, `toolCacheTtlMs`, `checkpointMaxAgeMs`
- **`paradigm global clean`** — Cleans old files from `~/.paradigm/` Global Brain directories with `--older-than` duration and `--dry-run` preview
- **Integration tests** — 4 new test files (13 tests) for build verification, hook validation, ToolCache, and auto-lore drafting

### Changed

- **MCP tool caching** — `paradigm_search`, `paradigm_status`, and `paradigm_navigate` now return cached results within TTL window for repeated calls
- **Habits cache** — TTL now configurable via `limits.habitsCacheTtlMs` (default 30000ms) instead of hardcoded
- **Thread trail depth** — Configurable via `limits.threadTrailMax` (default 10) instead of hardcoded `.slice(-10)`
- **Version sync** — `@a-company/paradigm` 3.1.6 → 3.2.0, `@a-company/paradigm-mcp` 3.1.6 → 3.2.0, `@a-company/sentinel` 0.2.0 → 0.3.0, `@a-company/university` 3.1.2 → 3.2.0

### Documentation

- **New specs** — `caching.md` (MCP tool caching strategy), `habits.md` (all check types and semantics), `publishing.md` (pre-publish validation)
- **Updated specs** — `symbols-v2.md` (v2-only prefixes), `history.md` (auto-lore + co-authorship), `portal-validation.md` (test generator + webhook config)
- **Updated docs** — `commands.md` (new commands), `troubleshooting.md` (new error messages), `error-patterns.md` (actionable error patterns)
- **CLAUDE.md** — Added MCP Tool Caching and Plugin Version Compatibility sections

### University

- **PARA 101** — Added `llms.txt` key concept to project structure lesson
- **PARA 201** — Added Mermaid flow visualization key concept; circular dependency detection content
- **PARA 301** — Added sentinel escalation strategies, doctor checks, `lint --auto-populate` content
- **PARA 401** — Enhanced MCP tools overview; new `agent-interop` lesson covering AGENTS.md and llms.txt
- **PARA 501** — Added 4 new habit check types, lore symbol validation, co-authorship content
- **PLSAT v3.0** — 16 new exam slots (slots 062-077) with 28 question variants covering all 6 phases
- **Reference card** — Added cards for `sync-llms`, `flow diagram`, `portal export`, `lint --auto-populate`, `global clean`, and configurable limits

## [3.1.6] — 2026-02-24

### Added

- **Plugin auto-update checker** — On the first MCP tool call of each session, reads stored check results from `~/.paradigm/plugin-update-check.json` and prepends an update notice to the response if installed plugins are behind their remote. Fires a background check (throttled to 6h) for next session. New `paradigm_plugin_check` MCP tool for manual checks. New `paradigm plugin check` CLI command with `--update` flag to pull latest for stale marketplace clones.

### Fixed

- **Stale project hooks no longer shadow plugin hooks** — When the Paradigm plugin is active in Claude Code, `paradigm hooks install` now detects this and skips project-level hook installation. Any existing stale `.claude/hooks/` scripts and `settings.json` hook entries are cleaned up automatically. This fixes the root cause where project-level hook copies (from a previous `paradigm hooks install`) would run outdated logic instead of the plugin's always-current `${CLAUDE_PLUGIN_ROOT}/scripts/` hooks.
- **Stop hook: lore check now finds MCP-written entries** — Check 7 (lore entry required for 3+ source file sessions) previously only looked in `git diff` output for lore files. MCP-written lore entries go to disk but aren't staged, so the check always failed. Now also checks for lore entries on disk with today's date. Fixes the loop where agents record lore but the hook keeps blocking.

### Changed

- **`paradigm hooks status` shows plugin state** — When the plugin is active, displays the cached version and warns about any stale project hooks. When the plugin is not active, shows the traditional project-level hooks status.
- **Version sync** — `@a-company/paradigm` 3.1.4 → 3.1.6, `@a-company/paradigm-mcp` 3.1.3 → 3.1.6, plugin 3.1.4 → 3.1.6.

## [3.1.4] — 2026-02-23

### Changed

- **Hook scripts: single source of truth** — Extracted 6 inline hook constants (~900 lines) from `index.ts` into standalone `.sh` files in `src/commands/hooks/scripts/`. New `generate-hooks.mjs` codegen script reads canonical `.sh` files, generates `generated-hooks.ts` for the TypeScript build, and copies Claude Code scripts to `plugins/paradigm/scripts/`. Eliminates drift between CLI-installed hooks and plugin-shipped hooks.
- **Version sync** — `@a-company/paradigm` 3.1.3 → 3.1.4, `@a-company/paradigm-mcp` 3.1.2 → 3.1.3.

### Fixed

- **Stop hook: dual anchor path resolution** — Check 4 (stale aspect anchors) now tries both `.purpose`-dir-relative AND project-root-relative resolution. Handles both conventions: monorepo packages use `src/file.ts` (relative to package `.purpose`), while some projects write `src/lib/stores/file.ts` (root-relative) in sub-directory `.purpose` files. Only reports a violation if neither resolves.
- **MCP: `paradigm_purpose_add_aspect` validates and auto-corrects anchor paths** — If an anchor is written project-root-relative but the `.purpose` file is in a subdirectory, the tool auto-converts to the correct `.purpose`-dir-relative path. If the file doesn't exist at all, it errors at write time instead of silently writing a broken anchor.

## [3.1.2] — 2026-02-23

### Fixed

- **Stop hook: aspect anchor path resolution** — Check 4 (stale aspect anchors) incorrectly resolved anchor paths relative to the `.purpose` file's directory instead of the project root, causing false-positive "anchor does not exist" violations. Fixed in both Claude Code and Cursor stop hooks.

### Changed

- **Version sync** — `@a-company/paradigm-mcp` 3.1.0 → 3.1.2, `@a-company/university` 3.1.0 → 3.1.2, plugin 3.0.2 → 3.1.2.

## [3.1.1] — 2026-02-23

### Added

- **Lore UI: Session Browser** — New "Sessions" tab derives sessions by grouping lore entries within 4-hour windows by author. Sidebar lists sessions by date; detail view shows metadata, symbol tags, lore entries, and session breadcrumbs from `.paradigm/session-breadcrumbs.json` or `~/.paradigm/sessions/`. New `/api/sessions` endpoint.

- **Lore UI: Enhanced Timeline** — Column labels ("HUMAN" left, "AGENT" right) above the spine, color-coded spine dots (green for human, purple for agent), and on-spine date markers with per-side entry counts.

- **Lore UI: Enhanced Filtering** — Author type toggle pills (All / Human / Agent), symbol autocomplete dropdown with match counts, and explicit date range inputs (from/to) in the filter bar.

- **CLI Habits: `edit`, `remove`, `enable`, `disable`** — Full lifecycle management for habits. `habits edit <id>` supports all fields for custom habits; seed habits allow only `--severity` and `--enabled` (writes to overrides). `habits remove <id>` deletes custom habits with `--yes` confirmation; seed habits get a message to disable instead. `habits enable/disable <id>` toggles any habit. Internal `resolveHabitLocation()` helper detects whether a habit is seed, project, or global.

- **CLI Habits: `add` expanded** — New `--check-type` option (all 8 types: tool-called, file-exists, file-modified, lore-recorded, symbols-registered, gates-declared, tests-exist, git-clean) and `--patterns` option for file-based check types. Enum validation on all fields.

- **CLI Lore: `edit`, `delete`, `timeline`** — `lore edit <id>` merges provided fields (title, summary, type, symbols, tags, learnings) into existing entries. `lore delete <id>` with `--yes` confirmation and entry summary display. `lore timeline` groups entries by date, shows hot symbols and active authors, with `--json` for machine-readable output.

- **CLI Lore: `record` expanded** — New `--files-modified`, `--files-created`, `--commit`, `--learnings`, `--duration` options matching the full MCP schema.

- **CLI Lore: `list` expanded** — New `--from` and `--to` date range filtering.

- **MCP: `paradigm_lore_get`** — Fetch a single lore entry by ID with full fields (read-only).

- **MCP: `paradigm_lore_update`** — Merge provided fields into an existing entry.

- **MCP: `paradigm_lore_delete`** — Delete a lore entry with required `confirm: true` safety check (destructive hint).

- **Core: `updateLoreEntry`, `deleteLoreEntry`** — Shared storage functions in both `packages/paradigm/src/core/lore/storage.ts` and `packages/paradigm-mcp/src/utils/lore-loader.ts`. Update merges fields and rebuilds timeline; delete removes the YAML file, cleans empty date directories, and rebuilds timeline.

- **University: para-501 updates** — Habits-practice lesson updated: 8 check types (added `file-modified`, `git-clean`), CLI commands section, `platforms` field documentation. Lore-system lesson updated: CLI tools section, MCP tools expanded from 3 to 6.

- **University: para-401 updates** — MCP-tools-overview lesson: new "Practice Tools" subsection with all 10 habits + lore MCP tools.

### Fixed

- **MCP `paradigm_habits_check` trigger enum** — Added missing `on-commit` to the trigger enum, aligning with the list tool and the type definitions.

- **Lore API: route ordering bug** — `GET /api/lore/symbols`, `/timeline`, `/authors` were shadowed by `/:id` catch-all due to Express route registration order. Named routes now register before parameterized routes.

## [3.1.0] — 2026-02-22

### Added

- **Habits System — Behavioral Feedback Loop** — Agent discipline through observation, measurement, and feedback. Core engine with types, YAML loader (project + global + seed merge with overrides), and evaluator (6 check types: tool-called, file-exists, lore-recorded, symbols-registered, gates-declared, tests-exist). 10 seed habits across 6 categories (discovery, verification, testing, documentation, collaboration, security) and 4 trigger points (preflight, postflight, on-commit, on-stop). Three severity levels: advisory, warn, block. Sentinel extended with `practice_events` table for tracking compliance. Three MCP tools: `paradigm_habits_check`, `paradigm_habits_status`, `paradigm_practice_context`. CLI commands: `paradigm habits list|status|init|add`. PM integration: preflight surfaces habits + warnings, postflight evaluates compliance. Stop hook Check 8: blocking habits can prevent session completion. Lore integration: `habit_compliance` auto-attached to lore entries.

- **University: PARA-501 Advanced Systems** — New 6-lesson course covering v3 systems: The Lore System, Sentinel Deep Dive, Habits & Practice, Session Intelligence, Hook Enforcement & Automation, and The Complete Workflow (capstone). 29 quiz questions across the 6 lessons.

- **PLSAT v3.0 Expansion** — 8 new standalone question slots (slot-051 through slot-058) and 1 passage-based question group (passage-habits-review with 3 analytical questions) covering lore, sentinel, habits, sessions, and hooks.

- **University Reference Updates** — 7 new MCP tool reference cards (`paradigm_lore_record`, `paradigm_lore_search`, `paradigm_lore_timeline`, `paradigm_habits_check`, `paradigm_habits_status`, `paradigm_practice_context`, `paradigm_session_checkpoint`) and 2 CLI command cards (`paradigm habits`, `paradigm lore`).

### Fixed

- **Lore: auto-migrate legacy entries** — Legacy lore entries stored at the root of `.paradigm/lore/entries/` are now auto-migrated into date-partitioned subdirectories on load. Fixes timeline undercounting for projects created before date-partitioning was introduced.

### Changed

- **Version sync** — `@a-company/paradigm` 3.0.3 → 3.1.0, `@a-company/paradigm-mcp` 1.4.0 → 3.1.0, `@a-company/university` 0.1.0 → 3.1.0. University version now tracks the paradigm publish version.

## [3.0.3] — 2026-02-22

### Fixed

- **University/Sentinel blank page on `npm i -g` install** — `@a-company/university` and `@a-company/sentinel` were marked as `external` in tsup config, leaving them as runtime `import()` calls. Neither package is published to npm, so the imports failed for anyone outside the monorepo. Removed both from the `external` list so they are bundled into the paradigm CLI dist. Express v5 (paradigm's dependency) is now used consistently.

## [3.0.2] — 2026-02-22

### Fixed

- **CLI version banner hardcoded at 2.0.13** — The `VERSION` constant in `src/index.ts` was never updated across releases. Replaced with dynamic `require('../package.json').version` so it always matches the published version.
- **Plugin MCP server fails to connect** — The plugin `.mcp.json` ran `npx @a-company/paradigm mcp`, which is a configuration status helper, not the stdio MCP server. Changed to `npx --package=@a-company/paradigm -y paradigm-mcp .` to invoke the correct binary. Fixes `MCP error -32000: Connection closed` on plugin startup.
- **Plugin version bumped to 3.0.2** — `plugin.json` was stuck at 3.0.0.

## [3.0.1] — 2026-02-21

### Fixed

- **University "Cannot GET /" on fresh install** — The university server's static files (`ui/dist`, `src/content`) were not reachable when the code was bundled into the paradigm CLI. Added multi-strategy path resolution (`resolveAssetPaths`) and a build step that copies university assets into the paradigm dist. The CLI command now resolves and passes explicit paths to the server.
- **Express v5 wildcard route crash** — University and Sentinel servers used `app.get('*', ...)` which is invalid in Express v5. Updated to `app.get('{*path}', ...)`.

## [3.0.0] — 2026-02-21

### Added

- **Claude Code Plugin** — Full plugin at `plugins/paradigm/` with 8 skills (`/paradigm:init`, `scan`, `doctor`, `lore`, `shift`, `preflight`, `postflight`, `sentinel`), 5 specialized agents (architect, builder, tester, reviewer, security), 3 enforcement hooks (stop, precommit, postwrite), and MCP server auto-start. Validated with `claude plugin validate`. Marketplace manifest at `.claude-plugin/marketplace.json` enables `plugin marketplace add ascend42/a-paradigm` → `plugin install paradigm@a-paradigm`.

- **Plugin Migration Script** — `plugins/paradigm/scripts/migrate-to-plugin.sh` removes per-project Claude Code hooks and paradigm-mcp from `.mcp.json` while preserving CLAUDE.md, .paradigm/, portal.yaml, Cursor hooks, and git hooks. Run on all 7 existing projects.

- **Portable Cursor MCP Config** — All projects now use `npx --package=@a-company/paradigm -y paradigm-mcp .` in `.cursor/mcp.json` — no machine-specific paths, works for any developer with npm.

- **Author & Repo Attribution** — CLAUDE.md and Cursor rules now include author (Matt Canoy), repo link, npm link, and plugin reference at the top. IDE adapters updated so `paradigm shift` generates these for new projects.

### Changed

- **Version 3.0.0** — Major version bump for Sentinel SDK, Lore system, plugin system, and University platform.
- **Read-only agents use `permissionMode: plan`** — Reviewer and security agents now enforce read-only constraint via `permissionMode: plan`, matching architect agent.
- **npm publish ready** — `npm i -g @a-company/paradigm` installs both `paradigm` CLI and `paradigm-mcp` server. All `@a-company/*` workspace deps bundled via tsup `noExternal`. MCP server built as second entry point (`dist/mcp.js`). `@a-company/paradigm-mcp` marked private. Optional commands (`sentinel`, `university`) gracefully handle missing packages. CI fixed from stale `@horizon/cli` reference. Stale `@horizon/*` changeset deleted.

### Added

- **Lore System** — Unified project timeline that captures every agent session, human note, decision, review, incident, and milestone. YAML-based storage in `.paradigm/lore/entries/` (date-partitioned, one file per entry, human-editable). `LoreEntry` type with author tracking (human vs agent with model), symbol references (touched/created), file artifacts (created/modified with line counts), decisions with rationale, errors with resolutions, learnings, verification status (per-check breakdown), and human review scores (completeness + quality 1-5). `LoreTimeline` index in `.paradigm/lore/timeline.yaml` with author list and entry count. Storage layer: `recordLore()`, `loadLoreEntries()` with composable filters (author, type, symbol, date range, tags, review status), `addReview()`, `rebuildTimeline()`. Filter system supports AND-composed queries with limit/offset pagination.

- **Lore MCP Tools (3)** — `paradigm_lore_search` (query entries by symbol, author, date, tags), `paradigm_lore_record` (record new lore entries), `paradigm_lore_timeline` (timeline overview with recent entries, active authors, hot symbols). Registered in paradigm-mcp tool dispatch with `paradigm_lore_*` prefix routing. Lore loader utility (`lore-loader.ts`) bridges MCP context to lore storage.

- **Lore CLI Commands** — `paradigm lore` launches the Timeline UI (default). Subcommands: `paradigm lore list` (table output with color-coded types, verification icons, review stars; filters: `--author`, `--type`, `--symbol`, `--tags`, `--limit`, `--json`), `paradigm lore show <id>` (full detail view with all sections), `paradigm lore record` (create human-note/milestone/decision via CLI flags), `paradigm lore review <id>` (add completeness + quality scores with `--reviewer`, `--notes`).

- **Lore Timeline UI** — Thread-style web timeline launched via `paradigm lore` (port 3840). React 18 + Vite + Zustand SPA served by Express. Three views: **Thread** (vertical timeline spine — human entries left, agent entries right, date separators), **Symbol** (sidebar with symbol counts, filtered entries for selected symbol), **Author** (sidebar with author list + last active date, filtered entries). Components: `LoreCard` (type-colored, symbol pills, verification badge, review stars, file/line stats), `DetailPanel` (slide-in with decisions, errors, learnings, verification breakdown, review section), `FilterBar` (author/type dropdowns, symbol autocomplete, date range, tag multi-select, preset quick filters: Today/This Week/Needs Review/Decisions/Incidents), `DateSeparator`, `SymbolTag` (colored by symbol type), `ReviewStars`, `VerificationBadge`, `ViewSwitcher`. Color system: symbol-type spectral palette + entry-type colors (indigo/emerald/amber/purple/red/blue). API: `/api/lore` (list+filter), `/api/lore/:id` (detail), `/api/lore/:id/review` (PUT), `/api/lore/timeline`, `/api/lore/symbols`, `/api/lore/authors`, `/api/info`, `/api/health`.

- **Auto-scaffolding (`paradigm scan --init`)** — New `--init` flag on `paradigm scan auto` generates both `.purpose` files AND `portal.yaml` from codebase analysis. Detects auth middleware patterns (JWT, session, isAuthenticated, hasRole, etc.) to infer `^gates`, scans route files for HTTP endpoints (Express/Fastify/Hono/Next.js) to build route entries. Writes `portal.yaml` with detected gates and routes. Respects `--force` for overwriting existing files. Zero-friction onboarding for existing codebases.

- **MCP Safety Annotations** — Added `readOnlyHint` and `destructiveHint` annotations to 100 MCP tools across three packages. **paradigm-mcp**: 54 tools across 14 files (2 destructive: `paradigm_purpose_remove`, `paradigm_reindex`). **sentinel**: 8 tools in `mcp.ts` (5 read-only, 3 write). **atelier**: 37 tools across 11 files (3 destructive: `atelier_remove_layer`, `atelier_remove_state`, `atelier_remove_delta`). Conforms to `ToolAnnotationsSchema` from `@modelcontextprotocol/sdk`. Enables MCP clients to surface safety hints in tool directory listings.

- **Sentinel Phase 1: Standalone Local Tool** — `@a-company/sentinel` v0.2.0 is now a standalone package with SDK, CLI, framework adapters, and MCP server. New `Sentinel` class (`src/sdk.ts`) wraps the core engine with a developer-friendly API: `sentinel.capture()`, `sentinel.component()`, `sentinel.gate()`, `sentinel.flow()`. `FlowTracker` class tracks multi-step flows with `expect()`, `step()`, `gate()`, `signal()`, `fail()`. Framework adapters for Express (`@a-company/sentinel/express`), Fastify (`@a-company/sentinel/fastify`), and Hono (`@a-company/sentinel/hono`) auto-capture errors with route-derived symbolic context. `.sentinel.yaml` config loader/writer (`src/config.ts`) with simple YAML parser. Auto-symbol detector (`src/detector.ts`) infers `#components`, `^gates`, `!signals`, `$flows` from codebase directory structure and `.purpose` files. Standalone CLI (`sentinel` binary) with `init`, `dashboard`, and `triage` commands (list, show, resolve, stats) — formatting ported from paradigm triage. Standalone MCP server (`sentinel-mcp` binary) with 8 tools (`sentinel_triage`, `sentinel_show`, `sentinel_resolve`, `sentinel_patterns`, `sentinel_add_pattern`, `sentinel_record`, `sentinel_stats`, `sentinel_suggest_pattern`). Multi-config tsup build (lib+DTS, CLI+shebang, MCP+shebang). `SentinelStorage` now supports `SENTINEL_DATA_DIR` env var for standalone users. New SDK types: `SentinelConfig`, `ComponentContext`. Package exports updated for adapter subpaths.

- **Discipline System** — Auto-detection and per-discipline configuration. `detectDiscipline()` examines project files to infer project type from 14 disciplines (`web`, `backend`, `fullstack`, `api`, `cli`, `ml`, `mobile`, `game`, `embedded`, `devops`, `data`, `library`, `monorepo`, `custom`). Each discipline gets tailored symbol mappings, purpose-required patterns, and scan patterns. Wired into `paradigm init` (auto-populates config), `paradigm shift` (detects for existing projects), and `paradigm scan` (discipline-aware patterns). Template `disciplines.md` rewritten for v2. `context-builder.ts` cleaned of v1 symbol remnants.

- **University: Discipline System lesson updates** — PARA 201 disciplines lesson rewritten with auto-detection section, 14-discipline table, domain-specific disciplines (ML, Data, Game, Embedded). PLSAT v2.0/v3.0 discipline references updated (`fullstack-saas` → `fullstack`, `cli-tool` → `cli`). Reference.json CLI flags updated.

- **Session Checkpoints + Auto-Recovery** — Cognitive-transition checkpoints for crash recovery. New `paradigm_session_checkpoint` MCP tool saves lightweight snapshots (phase, context, modified files, symbols, decisions, last 10 breadcrumbs) at workflow transitions (planning → implementing → validating → complete). Dual-writes to both local (`.paradigm/session-checkpoint.json`) and global (`~/.paradigm/sessions/{hash}/checkpoint.json`). Checkpoints older than 7 days are automatically discarded. Auto-recovery on first tool call: the MCP server detects new sessions and prepends a `--- SESSION RECOVERY ---` preamble to the very first tool response with checkpoint data (phase, context, files, symbols, decisions) and pending handoffs — agents receive recovery context with zero protocol overhead, even after "clear context" or crash. Recovery fires once per session via `hasRecoveredThisSession()` gating. `paradigm_session_recover` enhanced to include checkpoint data (prioritized in suggestions over raw breadcrumbs). New `buildRecoveryPreamble()` shared helper. New `generateCheckpointProtocol()` in IDE adapter base — integrated into Claude adapter (CLAUDE.md) and Cursor adapter (paradigm-context.mdc). `paradigm_session_checkpoint` added to MCP tool reference table. `.gitignore` updated for `session-checkpoint.json` and `session-breadcrumbs.json`. All 16 paradigm projects updated via `paradigm shift` for parity.

- **Two-Stage Review Protocol** — Reviewer agent prompt restructured with a hard two-stage gate: Stage 1 (Spec Compliance) verifies `.purpose` registrations, `^gate` implementation, `$flow` step sequences, `!signal` emissions, and `~aspect` enforcement. If Stage 1 fails, the reviewer stops immediately and hands back to the builder — no code quality review of spec-noncompliant code. Stage 2 (Code Quality) covers OWASP security, conventions, test coverage, and error handling. Applied to both `packages/paradigm/src/core/agent-prompts.ts` and `packages/paradigm-mcp/src/tools/orchestration.ts`.

- **Adversarial Review (Minimum 3 Findings)** — Every reviewer output must produce at least 3 categorized findings: `blocking` (must fix), `improvement` (should fix), or `note` (informational). Only blocking findings prevent approval. Eliminates rubber-stamp "looks good" reviews with zero findings.

- **Fresh Context Principle** — Builder agent prompt now includes explicit isolation guidance: each builder task runs in a separate, clean context. Builders must re-read specs and handoff context for every invocation, never carrying assumptions from prior tasks. "Implement multiple unrelated tasks in the same context" added to builder DON'T list. Applied to both prompt locations.

- **Clarification Markers (`[NEEDS CLARIFICATION: ...]`)** — Convention for marking ambiguous requirements in `.purpose` file descriptions instead of guessing. `paradigm_purpose_validate` scans all description fields (components, features, gates, signals, aspects, flows) for the marker regex and reports matches as warnings. `paradigm doctor` counts total markers across all `.purpose` files and reports as a warning check. Documented in `CLAUDE.md` with format, placement rules, and resolution guidance.

- **University: Two-Stage Review Protocol lesson content** — PARA 401 Agent Roles lesson gains "Reviewer Protocol" subsection covering the two-stage review and minimum 3 findings rule, plus quiz question Q6 testing Stage 1 failure behavior.

- **University: Fresh Context Principle lesson content** — PARA 401 Multi-Agent Coordination lesson gains "Fresh Context Principle" subsection explaining builder isolation and added to keyConcepts.

- **University: Clarification Markers lesson content** — PARA 301 Doctor & Validation lesson gains "Clarification Markers" subsection explaining the format and how doctor/validate surface them, plus quiz question Q5 testing marker severity (warnings not errors).

- **PLSAT v3.0 new variants** — `plsat-042b` (two-stage review: Stage 1 spec compliance failure stops review, doesn't proceed to Stage 2) and `plsat-038b` (clarification markers are warnings, not errors).

- **Global Brain (`~/.paradigm/`)** — Cross-session and cross-project persistence layer for the MCP server. New `#GlobalStore` utility (`packages/paradigm-mcp/src/utils/global-store.ts`) manages `~/.paradigm/sessions/{hash}/` for session breadcrumbs and pending handoffs, and `~/.paradigm/wisdom/` for global antipatterns/decisions/preferences. `paradigm_handoff_prepare` now persists handoffs to global store — next session's `paradigm_session_recover` automatically loads and delivers them (no more manual `paradigm team accept`). `paradigm_wisdom_record` gains a `scope` parameter (`project` | `global`). New `paradigm_wisdom_promote` tool promotes project-local wisdom to global scope. `paradigm_wisdom_context` merges global + local wisdom transparently. Session tracker dual-writes breadcrumbs to both `.paradigm/session-breadcrumbs.json` (project) and `~/.paradigm/sessions/` (global). New `~global-persistence` aspect with anchors. New signals: `!handoff-persisted`, `!handoff-delivered`, `!wisdom-promoted`. New flows: `$handoff-roundtrip`, `$wisdom-promotion`.

- **Hook enforcement v2** — PostWrite and Stop hooks rewritten for stronger paradigm compliance. PostWrite hook now tracks every modified source file in `.paradigm/.pending-review` (deduplicated), outputs periodic compliance reminders (every 3rd edit) referencing all 5 symbol types (`#components`, `~aspects`, `!signals`, `$flows`, `^gates`), warns that the stop hook WILL BLOCK, and names the specific `.purpose` file to update. Stop hook lowers the blocking threshold from 3 to 2 source files, adds Check 5 (per-directory `.purpose` freshness — reads `.pending-review` and verifies each covering `.purpose` was also modified), adds Check 6 (aspect coverage advisory — detects `~aspect` definitions and warns about stale anchors/applies-to patterns), and outputs specific MCP tool remediation commands. Cleans up `.pending-review` on pass. All 4 hook variants updated (Claude Code + Cursor, postwrite + stop). Propagates to all projects via `paradigm hooks install --force`.

- **Test suite for Paradigm CLI** — 102 tests across 7 test files using Vitest. Covers config parser, IDE adapter generators, adapter registry/detection, adapter contract tests (parameterized across all 5 adapters), scan utilities, doctor command, and hooks system (Claude Code, Cursor, Git). Includes shared `createTempProject()` test helper for temp directory scaffolding. CI pipeline runs tests on Node 18/20/22 matrix.

- **Cursor hooks** (`.cursor/hooks.json`): Compliance enforcement hooks for Cursor IDE — stop hook (blocks on missing .purpose), post-write hook (advisory .purpose reminder), pre-commit hook (auto-rebuilds index). Install with `paradigm hooks install --cursor`. Automatically included in `paradigm shift`.

- **AGENTS.md generation**: Universal AI agent instruction file (cross-IDE standard). New `agents` adapter generates `AGENTS.md` at repo root with project overview, symbol system, MCP tool reference, workflow protocol, session recovery, commit conventions, and more. Run `paradigm sync agents` or let `paradigm shift` generate it automatically.

- **Cursor rule mode optimization**: 4 Cursor rules (`paradigm-orchestration`, `paradigm-context`, `paradigm-commits`, `paradigm-flows`) switched from `alwaysApply: true` to intelligent application via improved descriptions. Reduces context overhead — rules only load when relevant.

- **Session recovery in all adapters**: `paradigm_session_recover` is now surfaced in Cursor context rules and the Claude adapter template, ensuring all IDEs prompt agents to load previous session breadcrumbs.

- **Shared IDE generators**: New `generateMcpToolReference()`, `generateWorkflowProtocol()`, and `generateHandoffProtocol()` in `base.ts` — reusable across AGENTS.md and future adapters.

- **Session breadcrumb wiring**: `paradigm_session_recover` now returns real data. Every MCP tool call automatically records a breadcrumb (tool name, summary, symbol) via `addToolBreadcrumb()` in the dispatch layer. `setRootDir()` is called at server startup so breadcrumbs persist to `.paradigm/session-breadcrumbs.json`. New sessions can call `paradigm_session_recover` to see what the previous session was working on.

- **Dark/light mode toggle for University** — Theme toggle button in the header (right of version badge), persists preference in localStorage. Full dark theme with inverted parchment palette, brightened symbols/accents, readable button text, and visible quiz choice options. University Seal SVG uses CSS custom properties (`var(--burgundy)`, `var(--gold)`, `var(--sym-*)`) for all colors — natively theme-aware with no filter hacks.

- **University UX improvements** — Course catalog redesigned as single-column list with lesson topic tags, progress ring, and "Start course" CTA. Sidebar navigation no longer resets scroll position. Dark mode: improved active sidebar item contrast (gold bg), provider cascade section grouped by ecosystem (Anthropic/Claude, Cursor, Universal). PARA 401 multi-agent lesson updated with model configuration commands (`paradigm shift`, `paradigm team models`, `--refresh`) and new quiz question. Markdown renderer paragraph regex fixed to only skip block-level tags — inline tags (`<strong>`, `<code>`, `<em>`) now correctly get `<p>` wrappers, fixing bold-numbered lists (e.g. "The Operational Loop") rendering as a single blob. Inline `code` elements restyled with stronger gold background and subtle border for better contrast in both light and dark modes.

- **Markdown rendering in quiz/PLSAT questions** — Extracted `renderMarkdown` to shared utility (`utils/renderMarkdown.ts`). Scenarios, question text, choices, and explanations now render code blocks, inline code, bold, and other markdown. YAML gate definitions in PLSAT choices display as proper code blocks. Passage questions always show their full passage inline — removed "scroll up" backtracking message.

- **Framework-agnostic course content** — Replaced all React/Express/Zustand-specific references in courses (PARA 101, 201, 301) and PLSAT exams (v2.0, v3.0) with generic terms (UI component, frontend hook, server stack). Paradigm is framework-agnostic and the educational content now reflects that.

- **Portal.yaml for university routes** — All 5 university API routes (`/api/courses`, `/api/courses/:id`, `/api/courses/:id/lessons/:lessonId`, `/api/plsat`, `/api/plsat/:version`) documented with `^local-only` gate (localhost-only learning platform, no auth required).

### Security

- **npm audit: 0 vulnerabilities** — Fixed all 5 reported vulnerabilities (2 moderate, 3 high). Upgraded `vite` ^5 → ^6.4 in sentinel (fixes esbuild dev server exploit, CVE in esbuild ≤0.24.2). Upgraded `glob` ^10 → ^13 in paradigm, portal-core, and purpose-core (fixes minimatch ReDoS via glob transitive dep). Removed `@vscode/vsce` from paradigm-vscode devDependencies entirely — it was only used as a CLI for `vsce package`/`vsce publish`, replaced with `npx @vscode/vsce`. vsce v2 and v3 both carry a vulnerable `minimatch ^3.0.3` direct dependency with no upstream fix; since it's a CLI-only tool with no user-controlled glob input, the ReDoS has zero actual attack surface. Bumped root engine requirement from Node >=18 to >=20 (Node 18 EOL'd April 2025).

### Fixed

- **Markdown renderer: table and ordered list support** — `renderMarkdown()` now handles markdown tables (`| col | col |` with separator rows) and ordered lists (`1. item`). Tables render as proper `<table>` HTML with inline markdown in cells. Ordered lists render as `<ol><li>` instead of collapsing into a single paragraph.

- **Code block line spacing in University lessons** — `renderMarkdown()` paragraph regex was wrapping lines inside `<pre>` blocks with `<p>` tags, causing double line spacing. Fixed with placeholder extraction approach.

- **University TypeScript errors** — Fixed 5 TS7030 errors in route handlers (`courses.ts`, `plsat.ts`) where early-return paths caused "not all code paths return a value". Added missing `chalk` dependency to `packages/university/package.json`.

- **MCP tool routing**: `paradigm_session_recover` was registered and handled but never dispatched — the routing guard in `tools/index.ts` didn't match its name. Broadened condition to `paradigm_session_*` prefix matching.

- **Lore timeline undercounting legacy entries** — `rebuildTimeline()` and `loadLoreEntries()` only scanned date-partitioned directories (`entries/YYYY-MM-DD/`), silently skipping old-format YAML files placed directly in `entries/`. Added `migrateLegacyEntries()` that auto-converts old-format entries (no `id`, no `author` block, `date` string, `test_results`) to v2 schema and moves them into proper date directories on first access. Applied to both `packages/paradigm/src/core/lore/storage.ts` and `packages/paradigm-mcp/src/utils/lore-loader.ts`.

### Planned

- **Paradigm University content review** — 27 tracked items in `packages/university/CHANGES.md`:
  - Remove all v1 symbol references (9 items) — university teaches v2 only, no migration content
  - Rethink logger presentation (11 items) — present as philosophy/approach, not concrete API
  - Fix client-side routing (3 items) — lessons need URL segments, back button support, quiz→next-lesson flow
  - Replace `paradigm init` → `paradigm shift` (10 occurrences across 5 files)
  - Replace v1 quiz question in PARA-101 with pure v2 question
  - Fix header nav centering and Courses link behavior (2 items)

## [2.0.13] - 2026-02-09

### Added

- **Paradigm University**: New `packages/university/` — interactive academia-themed learning platform for the Paradigm framework. Express server + Vite React SPA (mirroring the Sentinel dual-build pattern). Launched via `paradigm university` CLI command on port 3839.

- **4 courses (PARA 101–401)**: 36 lessons covering foundations (symbols, purpose files, tags, logger), architecture (flows, gates, aspects, portal protocol), operations (history, fragility, wisdom, ripple, sentinel), and orchestration (MCP tools, multi-agent coordination, PM governance). Each lesson has markdown content and 3–5 ABCDE quiz questions (153 total).

- **PLSAT v2.0 certification exam**: 50-question, 45-minute timed assessment. Distribution: 101=20%, 201=30%, 301=26%, 401=24%. Includes scenario-based questions, code identification, ordering, and tricky distractors. 80% pass threshold generates a versioned certificate persisted to LocalStorage.

- **Reference library**: 41 quick-reference cards across 5 sections — symbols (5), MCP tools (14), CLI commands (9), tags (8), and workflow checklists (5).

- **Academia theme**: Crimson Pro serif + Inter sans-serif fonts, parchment (#F5F1E8) background, burgundy (#6B1C23) primary, gold (#C5A572) accents. SVG university seal with "Universitas Paradigmatica — Lux in Codice" motto, laurel wreath, and colored symbol dots.

- **Progress tracking**: Three Zustand stores with LocalStorage persistence — lesson completion, quiz scores, and PLSAT certificates with student name, score, version, and date.

- **Printable certificates**: CertificateView renders formal certificate with seal, name, score, PLSAT version, framework version, and date. Print-optimized CSS.

### Changed

- Root `.purpose`: Added `university-platform` feature with component refs, signals (`!plsat-completed`, `!quiz-completed`), and flow (`$plsat-exam-flow`).
- `packages/paradigm/.purpose`: Added `university-command` and `#university-launcher`.
- `packages/paradigm/src/index.ts`: Registered `paradigm university` CLI command.

## [2.0.12] - 2026-02-07

### Added

- **PM Governance Layer**: Automated compliance enforcement for AI-assisted development. Two new MCP tools (`paradigm_pm_preflight`, `paradigm_pm_postflight`) provide pre-task compliance planning and post-task violation detection — checking symbol registration, portal.yaml gate coverage, ripple analysis, and wisdom capture.

- **PM agent role for CLI orchestration**: New `pm` role (Sonnet-tier) in `paradigm team orchestrate --pm` decomposes tasks, injects compliance context into agent prompts, and validates results. Preflight runs before agent planning; postflight checks all modified files and symbols after execution.

- **Core compliance engine** (`pm-compliance.ts`): Shared module used by both MCP tools and CLI orchestrator. `runPreflight()` extracts symbols from task text, runs ripple analysis, checks portal.yaml, suggests agents. `runPostflight()` scans for route patterns (Express/Fastify/SvelteKit), cross-references against portal.yaml, checks .purpose coverage, flags unregistered symbols.

- **`paradigm mcp use-dev`**: Switches all detected AI client MCP configs to point at the local working directory's built `packages/paradigm-mcp/dist/index.js` for safe development and testing.

- **`paradigm mcp use-prod`**: Reverts MCP configs to use the global `paradigm-mcp` binary. Supports `--client` flag to target a specific client.

- **Enhanced `paradigm mcp status`**: Now shows `[DEV]` or `[PROD]` mode per client with server details and paths.

- **`paradigm promote`**: Copies local build to production (`~/.paradigm-cli/`). Builds packages, copies 6 dist/ directories (paradigm, paradigm-mcp, premise-core, portal-core, purpose-core, sentinel), switches MCP configs back to prod, and verifies with version check. Supports `--skip-build`, `--force`, `--json`.

- **IDE adapter PM governance table**: Generated CLAUDE.md files now include PM Governance section instructing agents to call `paradigm_pm_preflight` before tasks and `paradigm_pm_postflight` after.

### Changed

- **`mcp/setup.ts` exports**: `detectAllClients()`, `getServersFromConfig()`, `writeConfig()`, `getProjectName()`, `generateMCPConfig()`, `AIClient`, `ServerInfo` are now exported for reuse by `switch.ts`.

## [2.0.11] - 2026-02-07

### Added

- **10 aspects (~) with verified code anchors**: Added `~yaml-config-loading`, `~zod-validated`, `~symbol-typed-logging`, `~mcp-tool-handler`, `~ide-adapter-pattern`, `~provider-cascade`, `~express-server`, `~budget-enforced`, `~file-glob-discovery`, `~correlation-tracked` — each pointing to real `file:line-range` anchors in the source. This is Paradigm's most distinctive symbol type and was previously unrepresented in the project's own metadata.

- **7 new flows ($)**: `$install-flow`, `$symbol-aggregation`, `$purpose-parsing`, `$ide-sync-flow`, `$agent-orchestration-flow`, `$portal-validation-flow`, `$mcp-request-flow` — documenting multi-step processes end-to-end. Total flows: 12 (up from 6).

- **4 new sub-module .purpose files**: Granular coverage for `packages/paradigm/src/core/` (14 components), `packages/paradigm/src/core/ide-adapters/` (6 components), `packages/paradigm/src/core/providers/` (6 components + 2 signals), `packages/logger/` (6 components). Total .purpose files: 15 (up from 11).

- **Sentinel portal.yaml**: Authorization topology for Sentinel API with `^api-authenticated` and `^admin-only` gates across 6 routes.

- **Aspect/flow links on 6 existing .purpose files**: Root `.purpose`, `purpose/core`, `portal/core`, `premise/core`, `paradigm-mcp`, and `sentinel` enriched with cross-references to the new aspects and flows.

### Changed

- Total symbol count: **287** (up from ~244). 10 aspects, 12 flows, 6 gates, 31 signals, 228 components.

## [2.0.10] - 2026-02-07

### Fixed

- **MCP config generation uses `paradigm-mcp` instead of `npx`**: All MCP config generators (Cursor adapter, Claude adapter, `mcp setup` command) now emit `"command": "paradigm-mcp"` with `"args": ["."]` and `"cwd"` pointing to project root. The old `npx @a-company/paradigm-mcp` config never worked because the package isn't on npm. `paradigm shift` and `paradigm mcp setup` now produce working `.cursor/mcp.json` and `.mcp.json` out of the box.

## [2.0.9] - 2026-02-07

### Fixed

- **Install script: permanent source directory**: Rewrote `install.sh` to clone to `~/.paradigm-cli/` instead of `/tmp/`. `npm install -g .` creates symlinks back to source files — the old temp dir cleanup broke every install. Now installs both `paradigm` and `paradigm-mcp` CLIs, supports re-running for updates (git pull + rebuild), and warns users not to delete the source directory.

## [2.0.8] - 2026-02-07

### Fixed

- **Install script verification in piped shells**: `curl | bash` installs now verify correctly. Replaced `command -v` check (fails in piped shells where PATH hash isn't refreshed) with direct binary path lookup via `$(npm config get prefix)/bin/paradigm`. Shows a helpful PATH note instead of a false error.

## [2.0.7] - 2026-02-06

### Fixed

- **Clean TypeScript build — 171 errors → 0**: Full v1 debt elimination in `packages/paradigm/`. `tsc --noEmit` now exits 0.

- **Deleted dead `src/commands/dream/` directory**: Identical copy of `premise/`, leftover from v1 rename. Fixed `src/index.ts` imports to use `premiseAggregateCommand`/`premiseSnapshotCommand`.

- **Replaced all v1 symbol type references**: 8 command files (`status`, `constellation`, `aggregate`, `summary`, `beacon`, `probe/index`, `scan/index`, `ripple`) updated from 7-type system (`@feature`, `%state`, `?idea`) to v2 5-type (`#component`, `$flow`, `^gate`, `!signal`, `~aspect`). Display, interfaces, categorization, and JSON output all updated.

- **Fixed config owner types**: `paradigm-config.ts` and `legacy-config.ts` — replaced invalid `owner: 'gate'` → `'portal'`, removed dead `?` symbol entry, updated `SymbolSystem` interface to v2 5-symbol set with index signature for migration compat.

- **Fixed missing module/type errors**: `log.gate()` → `log.command()` in portal check, moved `createGate` import to correct package (`portal-sdk`), suppressed optional `portal-viewer` dynamic imports, fixed `chalk.Chalk` type → `typeof chalk.red`, `ora.Ora` → `ReturnType<typeof ora>`, `tracker.failure()` → `tracker.error()`.

- **Fixed remaining type mismatches**: Added `*-manifest` variants to `ModelDiscoveryResult.source` union, passed `model` arg to orchestrator callbacks, typed `adapters` Map explicitly, added `config.states` guard in setup wizard.

- **Cleaned ~95 unused variable warnings across ~40 files**: Removed dead imports, deleted unused functions (`groupByDirectory`, `isFeatureDirectory`, `formatBytes`, `GATE_REFERENCE_PATTERNS`), removed unused class properties (`rootDir` in 3 classes, `budgetTracker`), prefixed intentionally unused params with `_`.

## [2.0.6] - 2026-02-06

### Changed

- **v2 release cleanup across 84 files** (~11,800 lines removed, ~500 added): Comprehensive pass to make the entire codebase v2-consistent before release.

- **Deleted `examples/` directory**: Removed v1/Horizon-era shopflow example and pattern docs (will be replaced with links to real projects).

- **Moved planning docs to `.plans/`**: Relocated 5 internal planning docs (`CASE-STUDY.md`, `CASE-STUDY-RECOMMENDATIONS.md`, `paradigm-website-outline.md`, `paradigm-visualizer-sentinel.md`, `taskflow-split-test.md`) out of `docs/`.

- **Rewrote IDE rules for v2**: `.windsurfrules` and 8 `.cursor/rules/*.mdc` files fully rewritten — v1 9-symbol table → v2 5-symbol + tag bank, v1 logger calls → v2 API, "portals" → "gates".

- **Rewrote `packages/paradigm/README.md`**: Updated from v0.4.0/v1 symbols to current version with v2 symbol system, tag bank, and current command list.

- **Added `packages/logger/README.md`**: Documents the v2 logger API (`component()`, `gate()`, `signal()`, `flow()`, `aspect()`, `raw()`).

- **Updated docs**: `docs/commands/` (constellation, ripple, index, beacon) — "Portals" → "Gates", removed `%state` rows. `docs/tutorial-project.md` — all `@feature` → `#component` with `[feature]` tags, removed `%state` rows. `docs/content-guide.md` — "8 symbols" → "5 operational symbols". `docs/README.md` — fixed GitHub URLs to `ascend42/a-paradigm`.

- **Updated `CONTRIBUTING.md`**: Replaced stale `prism/` package reference with actual packages, added `Symbols:` trailer convention.

- **Updated `DISTRIBUTION.md`**: Version references updated throughout.

- **Resolved open questions in `symbols-v2.md`**: Marked 4 open items as decided/deferred.

### Fixed

- **Internal source renames (breaking API changes)**:
  - `premise-core` (0.1.0 → 0.2.0): `DreamFile` → `PremiseFile`, `DreamNode` → `PremiseNode`, all `Dream*` types → `Premise*`. `SourceType` enum `'gate' | 'dream'` → `'portal' | 'premise'`. `AggregationResult.gateFiles` → `.portalFiles`. `PremiseFile.sources.gate` → `.sources.portal`. Functions: `parseDreamFile` → `parsePremiseFile`, `aggregateFromDream` → `aggregateFromPremise`, etc.
  - `probe-core` (0.1.0 → 0.2.0): `HORIZON_VERSION` → `PARADIGM_VERSION`, `AggregationInput.gateFiles` → `.portalFiles`, `horizonVersion` → `paradigmVersion` in schema.
  - `paradigm` CLI (1.4.0 → 1.5.0): `dreamPath` → `premisePath` in init/setup/doctor, `paradigm dream aggregate` → `paradigm premise aggregate` in cursorrules generator, `'gate' | 'dream'` → `'portal' | 'premise'` in config types.
  - `sentinel`: `source: 'gate'` → `'portal'`, `result.gateFiles` → `result.portalFiles` in symbol loader.
  - `paradigm-vscode`: `'@feature-name'` → `'#component-name'` in snippets.

## [2.0.5] - 2026-02-06

### Added

- **Logger package (`@a-company/paradigm-logger`)**: Full v2 logger implementation in `packages/logger/src/` — previously an empty scaffold. Implements `ParadigmLogger` class with `.component()`, `.gate()`, `.signal()`, `.flow()`, `.aspect()`, `.raw()` methods, each returning a `SymbolLogger` with debug/info/warn/error/start. Includes duration tracking (`.start()` → `.success()`/`.error()`), pretty format (ANSI colors, dev) and JSON format (production), level filtering via `LOG_LEVEL`, symbol filtering via `PARADIGM_SYMBOLS`, and correlation ID support via `AsyncLocalStorage`. Builds as CJS + ESM + DTS.

### Fixed

- **MCP config path for Cursor**: `writeMcpConfig()` was writing both Cursor and Claude configs to `.mcp.json` at project root. Cursor only reads from `.cursor/mcp.json`. Now Cursor writes to `.cursor/mcp.json` and Claude Code writes to `.mcp.json`.

- **v1 symbol cleanup across 40+ files**: Replaced `@feature`/`@checkout`/`@login` → `#component` refs, `log.feature()`/`log.state()`/`log.integration()` → `log.component()`, `^portal` → `^gate`, `%state` → `#state-store [state]`, `&integration` → `#component [integration]` across:
  - `.paradigm/specs/` — purpose.md (full v2 rewrite), navigator.md, history.md, probe.md, context-tracking.md, wisdom.md
  - `.paradigm/docs/` — commands.md, troubleshooting.md, ai-maintenance-protocol.md, and 5 files in commands/
  - `docs/` — 12 files including guides, command refs, content-guide, website outline
  - `packages/paradigm/templates/` — all spec, doc, and prompt templates shipped to new projects
  - `.github/instructions/` — purpose, agent-hints, logging instruction files
  - `.github/copilot-instructions.md`, `packages/paradigm-mcp/README.md`, `packages/paradigm-vscode/README.md`, `packages/paradigm/README.md`
  - Root `README.md` symbol table rewritten from 6 v1 symbols to 5 v2 symbols + tag bank

- **Deleted 4 stale architect task files** from `.paradigm/tasks/`

## [2.0.4] - 2026-02-06

### Added

- **`Symbols:` trailer protocol for commits**: New commit convention where a `Symbols:` trailer line lists all affected symbols machine-readably. The post-commit hook now parses this trailer to capture symbols for history, supplementing the existing `.purpose`-based extraction. Symbols from both sources are deduplicated.

- **Shared `generateCommitConvention()` in base.ts**: All IDE adapters now use a single shared function for commit convention output, ensuring consistency across Claude, Cursor, Copilot, and Windsurf.

- **Commit conventions in all IDE adapters**: Previously only Claude had (v1) commit guidance. Now all adapters include the v2 commit convention with `Symbols:` trailer:
  - Cursor: new `paradigm-commits.mdc` (alwaysApply: true)
  - Copilot: new `paradigm-commits.instructions.md`
  - Windsurf: commit convention added to `.windsurfrules` output

### Fixed

- **v1 symbol remnants across all IDE adapters**:
  - `claude.ts`: `Paradigm v1.0` → `v2.0`, `@create-task` → `#create-task`, `@tasks` → `#tasks`, `feat(@feature)` → uses shared v2 convention, nested context `@%?` symbols → `#$^!~`
  - `cursor.ts`: frontmatter `@features, ^portals` → `#components, $flows, ^gates, !signals, ~aspects`, `.purpose` example rewritten from v1 to v2, agent hints `@symbol`/`@checkout` → `#`, `portals` → `gates`, flow steps `@validate-task-input`/`@create-task` → `#`, `@symbols` → `#symbols`
  - `copilot.ts`: `.purpose` example and agent hints — same v1→v2 fixes as Cursor
  - `base.ts`: navigator example `@checkout` → `#checkout`

- **Post-commit hook relaxed recording condition**: Previously required symbols from `.purpose` files AND history directory. Now records when symbols come from either `.purpose` extraction or commit message `Symbols:` trailer.

## [2.0.3] - 2026-02-06

### Added

- **Remote model manifest**: Model discovery now fetches `models.json` from GitHub before falling back to hardcoded presets. Update the manifest to push new models without a CLI release. Discovery priority: API keys (live) → remote manifest (7-day cache) → hardcoded fallback.

- **CLI commands as #components**: Migrated `packages/paradigm/.purpose` from v1 to v2 symbols. All 41 CLI commands now have `#component` entries with `path:`, `tags:`, and `used-by:` fields pointing to source files. Agents can now find any command via `paradigm_search` or `paradigm_navigate`.

### Changed

- **`paradigm shift` always prompts for model configuration**: The interactive model selection step now runs automatically during `paradigm shift` — no need for `--configure-models` flag. This makes the setup experience more engaging and ensures agents are configured with the right models from the start.

### Fixed

- **MCP config now writes to `.mcp.json` at project root**: Claude Code requires `.mcp.json` at the project root — `.claude/settings.json` doesn't work for MCP server declarations. Both `paradigm sync claude` and `paradigm mcp setup` now write to `.mcp.json`. If an existing `.mcp.json` is present, the paradigm server is merged in alongside other servers.
- **Added Claude Code to `paradigm mcp setup` detection**: The `mcp setup` command now detects Claude Code (via `.mcp.json` or `.claude/` directory) as a configurable client, alongside Cursor, Claude Desktop, Continue, and Cline.
- **Updated stale model presets**: All preset model lists were outdated (Claude 3.5, GPT-4o, Grok 2, Gemini 2.0, Llama 3.x). Updated across all environments (Cursor, Anthropic API, OpenAI API, Google API, xAI API, VSCode/Copilot):
  - Anthropic: Claude Opus 4.6, Claude Sonnet 4.5, Claude Haiku 4.5
  - OpenAI: GPT-4.1, GPT-4.1 Mini, GPT-4.1 Nano, o3, o4 Mini, o3 Mini
  - Google: Gemini 2.5 Pro, Gemini 2.5 Flash, Gemini 2.0 Flash
  - xAI: Grok 3, Grok 3 Mini
  - Meta: Llama 4 Scout, Llama 4 Maverick
  - DeepSeek: DeepSeek R1, DeepSeek V3
- **Updated model tiering logic**: Added `nano`, `scout` to low-tier patterns; added `gpt-4.1`, `o3`, `o4`, `grok-3`, `maverick`, `deepseek-r1` to high-tier patterns; updated family extraction for new model families
- **Fixed v1 logger examples in templates**: `log.feature('@login')` → `log.component('#login-handler')` in upgrade.ts and IDE adapter templates
- **Self-audit: migrated all Paradigm project files to v2 symbols**:
  - Root `.purpose`: replaced all `@feature` refs with `#component` + tags, removed `%state`/`states:` section, added `#team-orchestration` feature, updated relationships
  - `.paradigm/wisdom/antipatterns.yaml`: `@login` → `#login-handler`, `@register` → `#register-handler`
  - `.paradigm/agents.yaml`: architect focus/triggers changed from `@features`/`@*` to `#components`/`#*`
  - `.paradigm/docs/patterns.md`: full rewrite — all examples now use v2 logger methods, added `~aspect` pattern section, added v2 method reference table
  - `.paradigm/docs/error-patterns.md`: replaced `log.feature()`, `log.integration()` with `log.component()`
  - `base.ts` IDE adapter: `getLogMethodForSymbol()` now includes `~aspect`, v1 prefixes (`@`, `%`, `&`) map to `component()`

## Sentinel [0.1.1] - 2026-02-06

### Added

- **Project directory in header**: The Sentinel header now shows the project directory path next to the version badge, so you always know which project you're viewing. Long paths are truncated with ellipsis and show the full path on hover.

## [2.0.2] - 2026-02-05

### Fixed

- **YAML `!` signal quoting in docs**: All documentation examples now correctly quote `!` signals in YAML arrays (e.g., `["!success", "!failed"]` instead of `[!success, !failed]`). The `!` character is a YAML tag indicator and breaks parsing when unquoted in flow sequences. Fixed across 15 files including specs, templates, prompts, and examples.

- **Troubleshooting docs**: Added `!` quoting guidance to the "Common YAML issues" section alongside existing `@` quoting advice.

### Added

- **Top-level `aspects:` support in `.purpose` files**: The parser now recognizes `aspects:` as a top-level key in `.purpose` files, allowing projects to define aspect symbols (`~aspect-name`) with descriptions, tags, anchors, applies-to patterns, and enforcement rules.
  - Added `AspectDefinition` type to `purpose-core`
  - Added `AspectDefinitionSchema` (Zod) to parser
  - Added `extractAspects()` function to purpose-core aggregator
  - Wired aspect extraction into premise-core aggregator with anchor string parsing
  - Updated `schema.json` with `AspectDefinition`
  - Previously, top-level `aspects:` sections were silently stripped by Zod validation, causing aspect symbols to be missing from `paradigm scan` output

## [2.0.1] - 2026-02-05

### Fixed

- **Symbol false positives**: Fixed regex patterns that incorrectly matched prices (`$420`), variables (`$0`), and framework aliases (`$lib`, `$env`, `$app`) as flow symbols
  - Changed regex from `[\w-]+` to `[a-zA-Z][\w-]*` requiring letter after prefix
  - Added blocklist for common framework aliases (SvelteKit `$lib/$env/$app`, Vite `$virtual`, JSON `$schema/$ref`)
  - Fixed in: `premise-core`, `purpose-core`, and Sentinel fallback parser

- **Sentinel symbol loading**: Fixed Sentinel using its own fallback parser instead of premise-core
  - Sentinel now uses premise-core aggregator as primary source
  - Falls back to local scanner only if premise-core unavailable
  - Local scanner updated with same regex fixes

- **portal.yaml gate parsing**: Fixed gates not being extracted from portal.yaml
  - Updated fallback parser to properly extract gates from `gates:` section
  - Documented correct portal.yaml format (locks as array, prizes as objects)

### Added

- **Paradigm logging in Sentinel**: Added structured logging following paradigm patterns
  - Server startup logs: `#sentinel-server`
  - Symbol loading logs: `$load-symbols`, `#purpose-loader`, `#gate-loader`
  - API route logs: `^api-symbols`
  - Default log level: `info` (shows file loading, aggregation results)
  - Configurable via `SENTINEL_LOG_LEVEL` env var (`debug`, `info`, `warn`, `error`)

- **v2 migration prompt**: Added `.paradigm/prompts/update-to-v2.md` with comprehensive handoff prompt for updating projects to Symbol System v2

### Changed

- **Sentinel types updated to v2**: SymbolEntry type now uses v2 types (`component`, `flow`, `gate`, `signal`, `aspect`)
- **Logging on by default**: Sentinel now logs symbol loading and API access at `info` level by default

## [2.0.0] - 2026-02-05

### Breaking Changes

- **Symbol System v2**: Reduced from 9 symbols to 5 operational symbols
  - Removed: `@` (feature), `&` (integration), `%` (state), `?` (idea)
  - These are now tags: `[feature]`, `[integration]`, `[state]`, `[idea]`
  - `~` (aspect) now REQUIRES code anchors - unanchored aspects are invalid
  - Added: Tag bank system (`.paradigm/tags.yaml`)

### Added

- **Tag Bank System**: Classification via tags instead of symbol prefixes
  - Core tags: `feature`, `integration`, `state`, `critical`, `deprecated`, `idea`, `security`, `compliance`
  - Project-specific tags in `.paradigm/tags.yaml`
  - AI-suggested tags with human approval workflow
  - `suggested` section for AI to propose new tags

- **Anchors**: Line-based code references (`file.ts:15-20`)
  - Required for aspects (`~`)
  - Optional for other symbols
  - Format: single line (`file.ts:15`), range (`file.ts:15-20`), multiple (`file.ts:15,25,30`)

- **New Aspect Symbol (`~`)**: Cross-cutting rules with enforcement
  - Aspects MUST have code anchors pointing to enforcement code
  - `applies-to` patterns for automatic symbol matching
  - `enforcement` field for compliance instructions
  - Examples: `~audit-required`, `~rate-limited`, `~encrypted`

- **MCP Tools**:
  - `paradigm_tags()` - List, search, and manage tags
  - `paradigm_tags_suggest()` - AI proposes new tags for human review
  - `paradigm_aspect_check()` - Verify aspect anchors and coverage

- **Sentinel UI**:
  - Updated for v2 symbol types (#, $, ^, !, ~)
  - Tag display in all views (Grid, List, Canvas)
  - Properties Panel shows v2 symbol types

- **Migration Support**:
  - `parseLegacySymbol()` for parsing old @, %, ?, & symbols
  - `parseAnySymbol()` for handling both v1 and v2 formats
  - Legacy symbols auto-convert to #component with appropriate tags

### Changed

- **`#` Component is now universal**: All code units use `#` prefix
  - Features: `#checkout` with `tags: [feature]` (was `@checkout`)
  - Integrations: `#stripe-client` with `tags: [integration]` (was `&stripe`)
  - State: `#user-store` with `tags: [state]` (was `%user-store`)
  - Ideas: `#new-feature` with `tags: [idea]` (was `?new-feature`)

- **Logger methods updated**:
  - Removed: `log.feature()`, `log.integration()`, `log.state()`
  - Added: `log.aspect()`
  - All code units now use `log.component()`

- **`.purpose` file format updated**:
  - Version bumped to "2.0"
  - `tags` field for classification
  - `anchors` field for code references
  - Old `features:` sections should use `#` prefix with `[feature]` tag

- **config.yaml version bumped to "2.0"**:
  - `symbol-system` updated with 5 operational symbols
  - Added `tag-bank` configuration section
  - Updated `logging.symbol-mapping` for v2

- **CLAUDE.md updated for v2**:
  - New symbol table with 5 operational symbols
  - Tag bank explanation
  - Anchor format documentation
  - Updated logger examples

### Migration

Run `paradigm migrate v2 --dry-run` to preview changes, then `paradigm migrate v2` to execute.

**Manual steps required:**
1. Add anchors to all `~aspect` symbols
2. Review and approve AI-suggested tags
3. Update any custom tooling that parses symbols

### Files Changed

| File | Change |
|------|--------|
| `CLAUDE.md` | Updated symbol table, logger examples, conventions |
| `.paradigm/config.yaml` | v2 symbol system, tag bank config |
| `.paradigm/specs/symbols.md` | Complete rewrite for v2 |
| `.paradigm/specs/symbols-v2.md` | NEW - Full v2 specification |
| `.paradigm/specs/logger.md` | Updated methods and examples |
| `.paradigm/specs/disciplines.md` | Updated for v2 symbols + tags |
| `.paradigm/tags.yaml` | NEW - Tag bank definitions |
| `.paradigm/prompts/*.md` | Updated for v2 syntax |
| `examples/shopflow/**/.purpose` | Converted to v2 format |

---

## [1.9.0] - 2026-02-05

### Added

- **Sentinel UI Improvements** - Unified codebase intelligence visualizer enhancements
  - **Layout Modes** - Three view options for browsing symbols:
    - Canvas view: Free-form infinite canvas (default)
    - Grid view: Columns grouped by type (features, components, gates, etc.)
    - List view: Sortable table format
  - **Sorting Options** - Sort symbols by:
    - A-Z (alphabetical)
    - By Type (features → components → flows → gates → signals → states)
    - Recently Updated
    - Stale First (oldest modifications first)
  - **Live Editing** - Edit symbols and persist changes to `.purpose` files:
    - Description edits write back to source files
    - Tag additions/removals persist to files
    - Cached index (`.paradigm/index.json`) also updated
    - `PUT /api/symbols/:id` endpoint for programmatic updates
  - **GridView Component** - New column-based view grouped by symbol type
  - **ListView Component** - New table view with clickable sort headers

### Changed

- **Dark Mode Selection** - Fixed harsh selection styling in deep theme:
  - Type-specific selection glow (each type uses its own color)
  - Softer glow intensity for dark mode
  - Removed generic red border on selection
- **Node Dragging** - Disabled free-form dragging in browse mode
  - Nodes now use click-to-select (no drag)
  - Dragging will be re-enabled in future flow editor mode
- **Timeline Hidden** - Removed from default view
  - Will be shown when flow editing mode is implemented
  - Command input repositioned to bottom of screen
- **Toolbar** - Added layout toggle buttons and sort dropdown
  - Zoom controls only show in canvas mode

### Files Added

- `packages/sentinel/ui/src/components/Views/GridView.tsx`
- `packages/sentinel/ui/src/components/Views/ListView.tsx`

---

## [1.8.0] - 2026-02-05

### Added

- **Task Type Classification** - Intelligent agent selection based on task analysis
  - New `task-classifier.ts` detects: analysis, bugfix, feature, refactor, documentation
  - Analysis tasks use Architect only (0.4x cost)
  - Documentation tasks skip Builder/Tester (0.35x cost)
  - Keywords-based classification: "should", "what", "how" → analysis
  - Integrated into orchestrator for automatic agent right-sizing

- **Security Escalation Triggers** - Auto-involve Security agent for sensitive operations
  - Keywords: auth, permission, admin, delete, purge, password, credential, token
  - Gate symbols (^) in task description trigger escalation
  - Sensitive paths: `**/auth/**`, `**/middleware/**`, `**/security/**`
  - Security agent promoted to `required: true` with `opus` model

- **Cost Preview** - Estimated costs shown before agent spawn
  - New `cost-estimator.ts` calculates per-agent token estimates
  - Model pricing: opus ($15/$75), sonnet ($3/$15), haiku ($0.25/$1.25) per 1M tokens
  - Comparison to "full team" baseline in plan mode
  - `paradigm_orchestrate_inline` plan response includes `costPreview`

- **Portal Compliance Check** - Validate gates are used in codebase
  - New `paradigm portal check` command
  - Finds: declared but unused gates, used but undeclared gates
  - Language-agnostic grep-based detection
  - Integrated into `paradigm doctor` health checks

- **Auto-Ripple for Refactoring** - Automatic impact analysis
  - Detects refactoring tasks: rename, refactor, migrate, restructure
  - Runs `paradigm_ripple` before architect planning
  - Includes ripple results in architect context
  - Prevents breaking changes from missing dependencies

- **Purpose Tracker** - Post-task .purpose file prompts
  - Detects new directories without .purpose files
  - Generates .purpose templates for new features
  - Callback system for orchestrator integration

- **Flow Validation** - Define and validate multi-step flows
  - New `flow-schema.ts` with FlowStep, FlowDefinition types
  - New `flow-validator.ts` for validation logic
  - New MCP tool: `paradigm_flow_validate`
  - Checks: gates exist in portal.yaml, steps are complete
  - `.paradigm/flows.yaml` for flow definitions

- **Flow-First Development Guidance** - IDE adapters updated
  - Cursor: New `paradigm-flows.mdc` with flow-first protocol
  - Claude: Flow validation section in CLAUDE.md
  - Encourages defining flows before implementation

- **TaskFlow Split Test Updates** - Enhanced case study document
  - New pivots 6-9: Dangerous Operation, Documentation, Ripple, Flow-First
  - 30-point scoring system: Peace of Mind, Cost Efficiency, Scale Readiness
  - Paradigm-specific validation criteria per pivot

### Changed

- **Orchestrator** - Now uses task classification and security escalation
- **MCP Tools** - `paradigm_orchestrate_inline` returns classification and cost preview in plan mode
- **IDE Adapters** - Include flow-first development guidance

---

## [1.7.0] - 2026-02-05

### Added

- **Auto-Generated Orchestration Rules for Cursor** - Agents naturally use multi-agent workflows
  - `paradigm sync cursor` now generates `paradigm-orchestration.mdc`
  - MDC file includes: when to orchestrate, workflow steps, available agents, red flags
  - Agents list auto-populated from `.paradigm/agents.yaml`
  - `alwaysApply: true` ensures agents see orchestration guidance

- **Agent Suggestion CLI** - Preview which agents will handle a task
  - New command: `paradigm team agents suggest <task>`
  - Analyzes task against agent triggers (keywords, symbols)
  - Returns confidence levels (high/medium/low) with matched triggers
  - Suggests workflow order (architect → builder → tester, etc.)
  - `--json` flag for programmatic use

- **Enhanced MCP Orchestration** - Better planning with agent suggestions
  - `paradigm_orchestrate_inline` plan mode now returns `suggestedAgents` field
  - Agent suggestions ranked by confidence based on trigger matching
  - Updated tool description to be more directive about when to use orchestration

- **Dynamic Model Discovery** - Automatically discover available AI models based on environment
  - Detects Cursor, Claude Code, VSCode, and API provider environments
  - Fetches models from provider APIs when keys are available
  - 24-hour caching to avoid repeated API calls
  - Comprehensive presets for Cursor users (24+ models from 8 providers)

- **Interactive Model Selection** - Configure agent models during team init
  - `paradigm team init --configure-models` forces model selection prompts
  - `paradigm team init --no-configure-models` skips prompts (default in Claude Code)
  - Models grouped by tier (high/medium/low) with recommendations per agent role

- **Team Models Command** - View and configure agent model assignments
  - `paradigm team models` shows current configuration and available models
  - `paradigm team models --refresh` clears cache and re-discovers models
  - `paradigm team models --json` outputs machine-readable format

- **Shift Command Enhancement** - Now includes team initialization
  - `paradigm shift` now runs team init as Step 2/5
  - `paradigm shift --configure-models` enables model prompts during setup

- **Cursor CLI Agent Provider** - Native parallel agent support for Cursor IDE
  - New `cursor-cli` provider spawns agents via Cursor's `agent` CLI command
  - Supports parallel agent execution in Cursor environment
  - Auto-detected when running in Cursor (via environment variables)
  - Prioritized over `claude-cli` when Cursor environment is detected
  - `paradigm team providers` now shows `cursor-cli` availability

- **Model Visibility in Orchestration** - See which model runs each agent
  - Spinner and live output now shows `agent (model)` format (e.g., "builder (haiku)")
  - Orchestration MDC includes model assignments next to agent names
  - Helps understand cost and capability distribution across facets

- **OS-Aware Terminal Syntax Guidance** - Agents use correct commands for the OS
  - `paradigm_status` MCP tool returns OS platform and shell type
  - IDE instruction files include OS-specific terminal syntax tables
  - Windows users get PowerShell/CMD guidance
  - Mac/Linux users get bash/zsh guidance
  - Prevents agents from using `rm` on Windows or `del` on Unix

### Changed

- **Team Init** - Now auto-detects environment and prompts for models in Cursor/interactive terminals
- **Agent Types** - Added `ModelInfo`, `ModelConfig`, `ModelDiscoveryResult` types
- **Loader** - `generateDefaultManifest()` now accepts optional model overrides

---

## [1.6.0] - 2026-02-05

### Added

- **Parallel Builders** - Architect outputs file plans for parallel execution
  - Architect agent now produces structured `filePlan` with sub-phases
  - Files in the same sub-phase execute in parallel via multiple Task tool calls
  - Sub-phases execute sequentially (respects dependencies)
  - Each builder gets narrowed context: only assigned files + available files from earlier phases
  - ~80% token savings per builder through context narrowing
  - New types: `FilePlanGroup`, `BuilderStage`, `ParallelBuilderPlan`

- **Background Orchestration** - Run orchestrations asynchronously
  - `paradigm team orchestrate "task" --background` starts in background
  - Notifications when complete: `--notify bell,desktop,file`
  - New `BackgroundOrchestrator` class manages async orchestrations
  - Status tracking: pending → running → completed/failed → accepted/rejected

- **Orchestration Review Commands** - Review and accept/reject completed work
  - `paradigm team diff <id>` - Show file changes from orchestration
  - `paradigm team accept <id>` - Accept and merge changes
  - `paradigm team reject <id>` - Reject and optionally cleanup created files
  - `paradigm team status --running` - Show active background orchestrations
  - `paradigm team status --id <id>` - Show specific orchestration status

- **File Plan Protocol** - Structured architect output for builders
  ```yaml
  filePlan:
    - group: types
      subPhase: 0
      files:
        - path: src/types/index.ts
          description: "Core interfaces"
    - group: routes
      subPhase: 2
      files:
        - path: src/routes/api.ts
          description: "API endpoints"
  ```

### Changed

- **Orchestrator** - Now detects file plans and spawns parallel builders
  - `runParallelBuilders()` executes builders per sub-phase
  - `parallelBuilderStats` added to `OrchestrationResult`
  - Tracks: usedFilePlan, totalSubPhases, totalParallelBuilders, filesCreated

- **Agent Prompts** - Architect prompt updated with file plan instructions
  - Includes sub-phase ordering guidance (types → models → routes → app)
  - File plan parsing functions: `parseFilePlan()`, `parseRelayWithFilePlan()`

## [1.5.0] - 2026-02-04

### Validated

- **Portal Protocol Self-Test** - Built TaskFlow API to validate Portal Protocol effectiveness
  - Test location: `/tmp/taskflow-paradigm-test/`
  - Results documented in `SELF-TEST-RESULTS.md`
  - **Key finding:** Following Portal Protocol from the start prevented auth bug (Pivot 3) from ever being introduced
  - Called `paradigm_gates_for_route` 10 times during development
  - Created `portal.yaml` with 8 gates and 21 route mappings
  - Executed all 5 pivots from split test specification:
    - Pivot 1: Cross-cutting change (audit logging) ✅
    - Pivot 2: New feature + auth (task templates) ✅
    - Pivot 3: Auth bug fix (comment deletion) ✅ Bug never existed
    - Pivot 4: Multi-feature flow (Slack notifications) ✅
    - Pivot 5: Pattern question (soft vs hard delete) ✅
  - Validates that Portal Protocol guides AI to define gates before writing routes

### Changed

- **README Branding** - Added logo and case study
  - New centered logo (connected nodes representing knowledge graph)
  - Case study section: TaskFlow API comparison (42% faster, 8.5x less context, 88% cheaper)
  - "The Paradox" insight: more files but faster because structured context beats raw context

### Added

- **`paradigm shift` Command** - One command to fully initialize any project
  - Combines: init → scan → sync (all IDEs) → doctor
  - Generates CLAUDE.md, .cursor/rules/, .github/copilot-instructions.md, .windsurfrules
  - Options: `--quick` (skip scan), `--verify` (run health checks), `--ide <name>` (specific IDE)
  - One-liner install: `curl -fsSL https://raw.githubusercontent.com/ascend42/a-paradigm/main/install.sh | bash && paradigm shift`

- **Auto-Documenting Protocol** - AIs now know when to update Paradigm files
  - New "Maintaining Paradigm Files" section in generated CLAUDE.md
  - Decision table: change type → required action
  - Reference to `.paradigm/docs/ai-maintenance-protocol.md`

- **Graceful Degradation for MCP Tools** - Tools work even without full index
  - `paradigm_ripple` falls back to grep when symbol not indexed
  - Returns partial results with suggestion to run `paradigm scan`
  - `paradigm_search` includes fuzzy matching for typos (Levenshtein distance)

- **Session Continuity** - Breadcrumbs for cross-session context
  - Session breadcrumbs persisted to `.paradigm/session-breadcrumbs.json`
  - New `paradigm_session_recover` tool loads previous session context
  - Tracks symbols modified and files explored

- **Enhanced Gate Suggestions** - Learns from existing patterns
  - `paradigm_gates_for_route` now reads portal.yaml for similar routes
  - Route similarity scoring (exact, param, partial matches)
  - Infers ownership gates from `/api/{resource}/:id` patterns

- **Input Validation** - Zod schemas for all MCP tool inputs
  - New `validation.ts` with schemas for all tools
  - Better error messages for invalid inputs
  - Symbol format validation (must start with @#$%^!?~&)

- **Sentinel Auto-Initialization** - Zero-config incident tracking
  - Loads seed patterns on first use
  - Helpful empty state with recording instructions

- **New Documentation**
  - `.paradigm/docs/ai-maintenance-protocol.md` - When/how to update Paradigm files
  - `.paradigm/docs/agentic-efficiency-study.md` - Split test results (8.5x context reduction)
  - `.paradigm/docs/migration-prompt.md` - Guide for migrating existing codebases

### Changed

- **Auto-index on init** - `paradigm init` now runs scan automatically
  - Creates index for MCP tools to work immediately
  - Skipped with `--quick` flag for faster init
  - Graceful failure: warns but doesn't block init

- **Configurable ripple depth** - `paradigm_ripple` depth parameter
  - Default depth: 2, max: 5
  - Recursive analysis with cycle detection

- **Wisdom cache invalidation** - Fresh data after recording
  - Cache invalidated after `paradigm_wisdom_record`
  - 30-second TTL for automatic refresh

- **Lazy indexing in MCP** - Re-aggregates when index empty
  - 30-second cache TTL
  - Automatic refresh on stale data

- **Doctor command** - Now returns boolean and supports quiet mode
  - `doctorCommand({ quiet: true })` for programmatic use
  - Returns `true` if all checks pass

- **Sync command** - Supports quiet mode and target parameter
  - `syncCommand(ide, { quiet: true })` for programmatic use
  - Throws instead of process.exit in quiet mode

- **install.sh** - Updated to recommend `paradigm shift`
  - Simplified next steps
  - Shows all options for shift command

### Performance

- **8.5x average context reduction** vs traditional documentation
  - Cross-cutting changes: 12x less context needed
  - Flow understanding: 11x less context needed
  - Authorization features: 5.1x less context needed
  - See `.paradigm/docs/agentic-efficiency-study.md` for full results

---

## [1.4.0] - 2026-02-04

### Added

- **MCP-First Architecture** - Reference content served via MCP instead of copied to projects
  - New MCP resources: `paradigm://prompts`, `paradigm://prompts/{name}`, `paradigm://docs/{name}`, `paradigm://specs/{name}`
  - Prompts: 10 task templates (add-feature, refactor, debug-auth, etc.) available on-demand
  - Reference docs: commands.md, queries.md served via MCP
  - Reference specs: disciplines.md, scan.md, context-tracking.md served via MCP
  - Template size reduced from 260KB to ~60KB (76% reduction)
  - Token savings: ~37K tokens per project (~$0.11 per full read at Sonnet pricing)

- **Enhanced Session Cost Tracking** - Real-time token and cost monitoring
  - New utility: `session-tracker.ts` with detailed tracking
  - Multi-model pricing support: Claude Opus 4 ($15/M), Sonnet 4 ($3/M), Haiku 3.5 ($0.80/M)
  - Resource reads tracked by URI and type
  - Tool calls tracked by name with response size
  - Cost breakdown by category (resources vs tools)
  - `paradigm_session_stats` now returns detailed cost breakdown

- **MCP Resources Documentation** - CLAUDE.md now documents MCP resources
  - New section explaining on-demand content via MCP
  - Table of available resources and URIs
  - Usage instructions for reading prompts

### Changed

- **Template Copying** - `paradigm init` now skips MCP-served content
  - `prompts/` directory no longer copied to projects
  - `docs/commands.md`, `docs/queries.md` not copied
  - `specs/disciplines.md`, `specs/scan.md`, `specs/context-tracking.md` not copied
  - `echoes.yaml` not copied (redundant)
  - Projects still get: config.yaml, specs/ (logger, symbols, context, etc.), docs/ (patterns, troubleshooting)

- **Session Tracker Refactored** - Moved to dedicated utility module
  - `trackToolCall(size, name)` now accepts tool name for detailed tracking
  - `trackResourceRead(size, uri)` now accepts URI for categorization
  - All MCP handlers updated to pass tracking context

- **Display Updates** - Init command updated for MCP-first
  - Summary no longer mentions prompts/ directory
  - Notes that reference content is available via MCP
  - Dry-run mode reflects lean template structure

### Migration Guide

**For existing projects:**
```bash
# Optional cleanup (saves disk space)
rm -rf .paradigm/prompts
rm .paradigm/docs/commands.md .paradigm/docs/queries.md
rm .paradigm/specs/disciplines.md .paradigm/specs/scan.md .paradigm/specs/context-tracking.md
rm .paradigm/echoes.yaml

# Required for updated agent instructions
paradigm sync
```

**MCP resources work regardless of local files** - old projects continue to work, but won't benefit from lean templates until cleanup.

---

## [1.3.0] - 2026-02-04

### Added

- **MCP Agent Protocol Resource** - New `paradigm://context/agent-protocol` resource
  - Returns workflow instructions for agents in any MCP-compatible client
  - Enables Claude Desktop to receive the "query before modify" protocol
  - Listed first in resources to encourage discovery at session start

- **Enhanced CLAUDE.md Generation** - `paradigm sync claude` now includes MCP Workflow Protocol
  - Adds "query before modify" table with tool recommendations
  - Explains token efficiency benefits (~100 tokens vs ~2000)
  - Bridges instruction gap for Claude Code users

- **Claude Code Permissions** - `paradigm sync claude` now adds permissions to `.claude/settings.json`
  - Automatically adds `Bash(paradigm *)` permission
  - Allows Claude Code to run all paradigm commands without prompting

- **Quick Start Guide** - New comprehensive setup documentation
  - Added `docs/guides/quick-start.md` with complete setup instructions
  - Includes super command for one-line project setup
  - Key commands reference table

- **Installation Script** - Added `install.sh` for automated CLI installation
  - One-command installation: `curl -fsSL https://...raw.../install.sh | bash`
  - Downloads, builds, and installs Paradigm CLI globally
  - Includes verification and helpful next steps

- **MCP Troubleshooting Guide** - Comprehensive section for diagnosing MCP server connection issues
  - Symptoms: "DeleteClient action", command not found, immediate disconnect
  - Solutions: Broken npm link diagnosis, direct path workaround, shebang issues
  - Common causes table for quick reference
  - **nvm/PATH section**: Cursor doesn't inherit shell PATH, need absolute paths in mcp.json

- **Internal CLI Logger** - Paradigm CLI now uses its own logger specification
  - All commands use structured logging with `log.command()`, `log.operation()`, `log.component()`
  - Duration tracking for operations via `.start()` → `.success()`/`.error()`
  - Debug logs visible with `DEBUG=1` environment variable
  - Maintains visual polish with chalk while adding structure for debugging
  - "Eating our own dog food" - CLI follows Paradigm logger patterns

- **Comprehensive Command Documentation** - Detailed guides for all core commands
  - Created `.paradigm/docs/commands/` directory with 8 detailed command guides (internal framework)
  - Each guide includes: Overview, Usage, Integration, Workflows, Tips, Examples, Troubleshooting
  - Commands documented: `init`, `sync`, `index`, `beacon`, `constellation`, `mcp-setup`, `ripple`, `doctor`
  - Added navigation index (`.paradigm/docs/commands/.index.yaml`)
  - Updated main `commands.md` to link to detailed guides
  - Improved onboarding and reduces "what does this do?" confusion

- **GitHub Documentation Hub** - Public-facing documentation structure
  - Created `docs/README.md` as central documentation hub
  - Copied command guides to `docs/commands/` for GitHub visibility
  - Updated main `README.md` with prominent documentation links
  - Documentation section with quick access to most important guides
  - Professional documentation structure for better discoverability

- **Template Optimization** - Reduced `.paradigm/` token cost by 42%
  - Removed CLI command docs from templates (reference GitHub instead)
  - Moved optional patterns to `examples/patterns/` (not in every project)
  - Template size: 452KB → 260KB (~39,600 tokens saved per project)
  - Cost savings: $0.30 per AI session, $29.70 per 100 projects
  - What stays: Core specs, docs patterns, task prompts, config
  - What's optional: FTUX, sandbox mode, portal testing patterns

### Changed

- **MCP Tool Descriptions** - More prescriptive descriptions for key tools
  - `paradigm_ripple` now emphasizes "call BEFORE modifying"
  - `paradigm_status` recommends calling at session start for orientation
  - `paradigm_related` suggests calling before modifications to understand connections

- **Logger Method Consistency** - Fixed remaining `log.portal()` → `log.gate()` references
  - Updated `.paradigm/docs/patterns.md`, `.paradigm/docs/error-patterns.md`
  - Updated `.paradigm/prompts/add-gate.md`, `.paradigm/specs/portal-validation.md`

- **Package READMEs** - Updated all package READMEs to use `@a-company/*` package names
  - Updated 7 package READMEs (purpose-core, probe-core, prism, premise-core, portal-sdk, portal-manager, portal-core)
  - Fixed CLI command references from `horizon` to `paradigm`
  - Fixed config file references from `gate.yaml` to `portal.yaml`

- **Spec Naming** - Renamed `.paradigm/specs/scan.md` → `.paradigm/specs/probe.md` to match content

- **Documentation** - Added `.paradigm/docs/.index.yaml` for AI agent navigation

### Removed

- **Session Report** - Removed temporary `docs/session-report-2026-01-27.md`

### Fixed

- **Sync --all MCP Generation** - Fixed `paradigm sync --all` not generating MCP configs
  - Now properly creates `.claude/settings.json` when syncing all IDEs
  - MCP configs are generated for all supporting IDEs (Cursor, Claude)

- **Init Command** - Fixed misleading message suggesting non-existent `paradigm portal init` command
  - Now correctly advises to create portal.yaml manually if needed
  - Added link to portals documentation

### Changed

- **Documentation** - Renamed `docs/website-outline.md` → `docs/paradigm-website-outline.md`

---

## [1.2.1] - 2026-02-02

### Added

- **Context Tracking (MCP)** - Session-aware context monitoring for handoff recommendations
  - `paradigm_context_check` tool - Check if context handoff is recommended
  - `paradigm_handoff_prepare` tool - Prepare handoff summary with next steps
  - `paradigm_session_stats` tool - Get current session statistics
  - `paradigm://context/session` resource - Passive session monitoring
  - `paradigm://context/handoff-guide` resource - When/how to handoff guide
  - New spec: `.paradigm/specs/context-tracking.md`
  - Thresholds: <50% continue, 50-70% consider, 70-85% recommended, >85% urgent
  - Context Monitoring Protocol added to CLAUDE.md and Cursor rules

### Fixed

- **ASCII Art Banner** - Fixed 'GM' portion alignment in CLI banner
- **Legacy "Horizon" References** - Updated remaining references in scan/index.ts, legacy-config.ts, ide-adapters
- **Help Text** - Updated `paradigm portal test` help to use correct command names

- **Symbol `~` Definition** - Standardized on "Deprecated" (was inconsistently "Aspects" in some files)
  - Updated symbols.md, beacon.ts, constellation.ts, tutorial, and all templates
  - Symbol now consistently means "marked for removal" across all documentation

- **Logger Method Naming** - Standardized on `log.gate()` for portal/gate logging
  - Changed from `log.portal()` to `log.gate()` to match `^` gate symbol
  - Updated logger.md, symbols.md, patterns.md, and all template files

- **Broken Reference** - Removed reference to non-existent `specs/ftux-component-system.md`

### Changed

- **CLAUDE.md Optimization** - Reduced from 135 to 81 lines
  - Removed duplicated logger spec (now references spec file)
  - Added AI Agent Systems table (Navigator, Wisdom, History)
  - Streamlined symbol table and conventions

- **File Organization** - Cleaned up root directory
  - Moved 9 `paradigm-*.md` prompt files to `.plans/` (gitignored)
  - Deleted empty `paradigm-wisdom-history.md`
  - Deleted internal `A-COMPANY-WEBSITE-VISION.md`
  - Renamed `horizon-config.ts` → `legacy-config.ts`

- **Templates Updated** - `paradigm init` now generates correct files
  - Added navigator.md, wisdom.md, history.md to template specs
  - All templates use `log.gate()` consistently
  - All templates define `~` as "Deprecated"

- **Example Cleanup** - Migrated `examples/shopflow/.horizon/` → `.paradigm/`
  - Updated all internal references from .horizon to .paradigm

### Added

- **Minimal Setup Guide** - Added "Getting Started with Minimal Paradigm" section to README
- **.gitignore Entries** - Added `.plans/`, `.claude/settings.local.json`, `.cursor/plans/`, `*.prompt.md`, `.mcp.json`

### Removed

- **Legacy gate/ Commands** - Removed orphaned `commands/gate/` directory (use `commands/portal/` instead)

- **Phoenix Protocol** - Removed in favor of `paradigm team handoff`
  - Deleted `.paradigm/specs/phoenix.md` and template
  - Deleted `.paradigm/prompts/phoenix-handoff.md` and template
  - Removed `phoenix-threshold` and `phoenix-path` from config.yaml
  - Updated docs to reference `paradigm team handoff` for context continuity
  - The Team system's handoff command provides the same functionality with better structure

---

## [1.2.0] - 2026-02-02

### Added

- **Navigator System** - AI exploration optimization via pre-indexed project structure
  - Auto-generates `.paradigm/navigator.yaml` during `paradigm scan`
  - Structure mapping: code categories to directory locations
  - Key files index: config, entry points, type definitions
  - Skip patterns: inherits from .gitignore plus defaults
  - Symbol-to-path mapping for direct lookup
  - New MCP tool: `paradigm_navigate` with find/explore/context intents
  - New specification: `.paradigm/specs/navigator.md`

- **Navigation Sections in IDE Files**
  - CLAUDE.md includes "Paradigm Navigation" exploration protocol
  - Cursor rules include `paradigm-navigator.mdc` with navigation guidance
  - Task recipes for common operations (adding features, modifying components)

- **MCP Navigate Tool**
  - `paradigm_navigate({ intent: "find", target: "@checkout" })` - locate symbols
  - `paradigm_navigate({ intent: "explore", target: "authentication" })` - browse areas
  - `paradigm_navigate({ intent: "context", task: "add Apple Pay" })` - task context
  - Returns: paths, symbols, skip patterns, suggested reading order

### Changed

- `paradigm scan` now generates both scan-index.json and navigator.yaml
- MCP server version bumped to 1.2.0
- CLI version bumped to 1.2.0

---

## [1.1.0] - 2026-02-02

### Added

- **Wisdom System** - Team context MCP for preferences, antipatterns, decisions, expertise
  - New directory: `.paradigm/wisdom/` with preferences.yaml, antipatterns.yaml, expertise.yaml
  - Decision records in `.paradigm/wisdom/decisions/*.yaml` (ADR format)
  - MCP resources: `paradigm://wisdom/preferences`, `paradigm://wisdom/antipatterns`, `paradigm://wisdom/decisions`
  - MCP tools: `paradigm_wisdom_context`, `paradigm_wisdom_record`, `paradigm_wisdom_expert`
  - CLI commands: `paradigm wisdom show|init|add-antipattern|decide|expert`
  - Symbol-indexed for targeted, low-token queries

- **History System** - Implementation history MCP for tracking what worked/failed
  - New directory: `.paradigm/history/` with log.jsonl (append-only), index.yaml, validation.yaml
  - Tracks implementations, validations, rollbacks with fragility scoring
  - Co-change pattern detection (symbols that tend to change together)
  - MCP resources: `paradigm://history/symbol/{symbol}`, `paradigm://history/fragile`, `paradigm://history/cochanges`
  - MCP tools: `paradigm_history_context`, `paradigm_history_record`, `paradigm_history_validate`, `paradigm_history_fragility`
  - CLI commands: `paradigm history show|init|fragile|reindex|record|validate`

- **Git Hooks for History Capture** - Automatic history recording from commits
  - Post-commit hook extracts symbols from .purpose files in changed directories
  - Pre-push hook reindexes history
  - New CLI commands: `paradigm hooks install|uninstall|status`

- **Enhanced Sync** - Multi-platform improvements
  - MCP config generation for Claude (`.claude/settings.json`) and Cursor (`.cursor/mcp.json`)
  - Nested CLAUDE.md generation for directories with .purpose files (`--nested` flag)
  - New sync options: `--mcp`, `--no-mcp`, `--nested`

- **New Specifications**
  - `.paradigm/specs/wisdom.md` - Full wisdom system specification
  - `.paradigm/specs/history.md` - Full history system specification

### Changed

- Extended `ProjectContext` type with wisdom and history data
- MCP server version bumped to 1.1.0
- CLI version bumped to 1.1.0

### Deprecated
- **`paradigm visualize` command** - Removed in favor of AI-first workflows
  - The Prism visualizer is no longer bundled with the CLI
  - Use `paradigm constellation --format json` for graph data export
  - Use `paradigm beacon` for AI-readable project orientation
  - The `packages/prism/` source remains in the repo for potential future use

### Fixed
- Schema now accepts string format for relationships (e.g., `"@feature USES #component"`)
- Schema now accepts string format for flow steps (simple descriptions)
- Validator handles both string and object formats gracefully

---

## [0.7.0] - 2026-02-01

### Added
- **Multi-Agent Orchestration** (`paradigm team`) - Coordinate AI agents as a dev team
  - `paradigm team init` - Initialize with 5 default agent roles (architect, builder, reviewer, tester, security)
  - `paradigm team status` - Show current agent, pending handoffs, activity log
  - `paradigm team handoff --to <agent>` - Hand off task with context to another agent
  - `paradigm team accept [id]` - Accept a pending handoff and become active agent
  - `paradigm team check` - Health check for conflicts, stale handoffs, blocked agents
  - `paradigm team history` - Full activity timeline with handoffs
  - `paradigm team reset` - Clear state for fresh start (with `--force` for pending work)
  - Agent manifest: `.paradigm/agents.yaml` with roles, focus areas, permissions
  - Team state: `.paradigm/team-state.yaml` tracks current agent and activity
  - Handoff protocol: `.paradigm/handoffs/*.yaml` preserves context between agents
  - Each agent has defined read/write permissions and handoff targets

- **Lint Command** (`paradigm lint`) - Validate .purpose files for schema errors
  - Reports YAML syntax errors with line numbers
  - Validates against .purpose schema
  - Provides fix suggestions for common issues
  - `--fix` flag for auto-fixing:
    - Auto-converts markdown .purpose files to YAML template
    - Auto-quotes special YAML characters in arrays (#, @, $, ^, !, %)
    - Cleans formatting via re-serialization
  - `--strict` flag to fail on warnings
  - `--json` for CI integration
  - Exit code 1 on errors for pipelines

- **Cost Analysis** (`paradigm cost`) - Token cost analysis for AI context
  - Estimates token counts for all context files
  - Compares static vs dynamic (MCP) context loading
  - Shows potential savings percentage and cost estimate
  - `--detailed` flag for file-by-file breakdown
  - `--json` for programmatic access
  - Provides optimization recommendations

- **Auto-Scan** (`paradigm scan auto`) - Zero-config .purpose generation from code
  - Detects React/Vue/Angular components → #components
  - Detects route definitions (Express, Next.js, React Router) → $flows
  - Detects auth middleware patterns → ^gates (including RLS, ProtectedRoute)
  - Detects error/event patterns → !signals (toast, dispatch, analytics, emit)
  - Honors JSDoc @feature/@component tags for high confidence
  - `--dry-run` to preview without writing
  - `--force` to overwrite existing files
  - Groups symbols by directory for organized .purpose files

- **MCP Server** (`@a-company/paradigm-mcp`) - Model Context Protocol server for AI assistants
  - Exposes Paradigm symbols, gates, flows to Claude and other MCP-compatible AI
  - **Resources**: `paradigm://symbols`, `paradigm://symbol/{symbol}`, `paradigm://gates`, `paradigm://flows`
  - **Tools**: `paradigm_search`, `paradigm_ripple`, `paradigm_related`, `paradigm_status`, `paradigm_gates_for_route`
  - Technology agnostic: Works with any language/framework
  - Enables dynamic mid-conversation context fetching
  - Usage: `npx @a-company/paradigm-mcp` or add to Claude Desktop config

- **MCP Setup Command** (`paradigm mcp setup`) - Auto-configure MCP for AI clients
  - Detects installed clients: Cursor, Claude Desktop, Continue, Cline
  - Generates appropriate config files for each client
  - `paradigm mcp setup --client cursor` for specific client
  - `paradigm mcp setup --client all` for all detected clients
  - `paradigm mcp status` to check configuration
  - Auto-adds project-level configs to `.gitignore`

- **MCP List Command** (`paradigm mcp list`) - View all configured servers
  - Shows servers across all AI clients (not just current project)
  - Highlights current project in the output
  - Useful for managing multi-project Claude Desktop setups

- **MCP Remove Command** (`paradigm mcp remove`) - Clean up server configs
  - Remove by server name: `paradigm mcp remove project-name`
  - Remove current project: `paradigm mcp remove`
  - Target specific client: `--client claude-desktop`
  - Also matches by project path for Continue's unnamed servers

- **Enhanced Signals Schema** - Extended `SignalDefinition` for richer metadata
  - Added `severity` field: `'info' | 'warn' | 'error'`
  - Added `emitters` field: Array of files that emit this signal
  - Added `related` field: Array of related symbols (@, ^, $, etc.)
  - Enables categorized signal tracking and documentation

- **Symbol Indexer Improvements** - Comprehensive symbol extraction from `.purpose` files
  - Parse `flows:`, `gates:`, `states:`, `signals:` from feature/component definitions
  - Support both array format `[{id, description}]` and record format `{id: {description}}`
  - Extract symbol references from descriptions via regex (`$flow`, `^gate`, etc.)
  - Parse `portals:` key in `portal.yaml` as alias for `gates:`

- **Smart Init** - Enhanced `paradigm init` with intelligent onboarding
  - Auto-detects existing IDE instruction files (.cursorrules, copilot-instructions.md, etc.)
  - Detects project type (Next.js, Express, Python, etc.)
  - Shows detection results with line counts
  - New `--migrate` flag outputs AI-ready migration prompt
  - New `--quick` flag for non-interactive setup
  - New `--dry-run` flag to preview what would be created
  - Improved post-init summary with clear next steps

- **Migration Prompts** - AI-assisted migration from existing IDE files
  - Generates detailed prompts for converting to modern scoped format
  - Covers Cursor (.mdc) and Copilot (.instructions.md) formats
  - Includes file structure examples and frontmatter syntax

- **MCP Setup Guide** (`docs/guides/mcp-setup.md`) - Comprehensive guide for Claude Desktop integration
  - Step-by-step installation and configuration
  - Available resources and tools reference
  - Example conversations showing MCP in action
  - Troubleshooting section

- **Content Guide** (`docs/content-guide.md`) - Structure for YouTube and blog content
  - 7-video YouTube series with detailed scripts
  - 5-part blog post series outlines
  - Production notes and visual guidelines
  - Call-to-action templates

- **TaskFlow Tutorial** (`docs/tutorial-project.md`) - Build-along tutorial project
  - 6-episode guide building a task management app
  - Demonstrates all Paradigm features
  - AI interaction scripts for each episode
  - Starter repository structure
  - Teaching moments with intentional mistakes

- **Project `.purpose` Files** - Paradigm now documents itself
  - Root `.purpose` with 8 features, 20+ components
  - Package-level `.purpose` files for CLI, MCP, Portal, Prism, etc.
  - Full symbol coverage of the framework

### Changed
- **README.md** - Complete rewrite reflecting evolved project
  - Better value proposition and problem statement
  - Comprehensive command reference organized by category
  - Agent efficiency features prominently featured
  - IDE support and migration documentation
  - Cleaner structure with practical examples
  - Added MCP Server section with Claude Desktop config example

- **Website Outline** (`docs/website-outline.md`) - Updated with MCP documentation
  - Added MCP Server product page (Section 4.5)
  - Added Claude Desktop to IDE integration
  - Added MCP-specific use case
  - Updated navigation and SEO keywords
  - Added TaskFlow tutorial reference

### Fixed
- **Symbol Indexer** - Fixed parsing of flows, gates, states from `.purpose` files
- **Portal Parser** - Now accepts both `gates:` and `portals:` keys in `portal.yaml`

---

## [0.6.0] - 2026-01-27

### Added
- **Agent Efficiency Suite** - Tools to make AI agents faster and more context-aware

- **Beacon** (`.paradigm/beacon.md`) - Quick-start orientation for AI agents
  - Compact symbol map showing features, portals, and relationships
  - Key file landmarks for fast navigation
  - Links to available pathways (prompts)
  - New command: `paradigm beacon [--refresh] [--json]`

- **Constellation** (`.paradigm/constellation.json`) - Machine-readable symbol graph
  - Complete symbol relationship data in JSON/YAML format
  - Stars (symbols) with categorized references: portals, signals, components, etc.
  - Orbits (flows) with step sequences
  - Queryable by AI agents for impact analysis
  - New command: `paradigm constellation [--format json|yaml]`

- **Ripple** - Change impact analysis
  - Shows upstream dependencies (what a symbol requires)
  - Shows downstream effects (what would be affected by changes)
  - Flow membership tracking (which flows include this symbol)
  - Test command suggestions
  - New command: `paradigm ripple <symbol> [--json]`

- **Thread** (`.paradigm/thread.md`) - Session continuity between AI agents
  - Trail: Record what was done in a session
  - Loose ends: Track unfinished tasks
  - Breadcrumbs: Notes for the next agent
  - New commands: `paradigm thread [show|save|todo|note|clear] [--json]`

- **Echo** (`.paradigm/echoes.yaml`) - Error-to-symbol mapping
  - Map error codes to their source symbols
  - Include resolution hints and ripple effects
  - Template included in `paradigm init`
  - New commands: `paradigm echo [lookup|init|list] [--json]`

- **Enhanced Pathways** - Improved prompt templates
  - Added prerequisites section with file references
  - Added implementation steps with CLI commands
  - Added "After" sections for follow-up actions
  - Templates now reference beacon, constellation, thread, and echo

- **Agent CLI Integration** - Token-efficient querying for AI agents
  - Added `--json` flag to `beacon`, `thread`, and `echo` commands
  - All agent-facing commands now support machine-readable output
  - New `paradigm-agent-hints.mdc` generated for Cursor with query patterns
  - New `paradigm-agent-hints.instructions.md` for Copilot
  - New `queries.md` documentation with jq recipes for constellation queries
  - Portal Viewer: New Command Palette UI for copying CLI commands
  - AI agents can now query on-demand (~100 tokens) vs reading files (~2000 tokens)

- **Website Outline** - Comprehensive website design document
  - Brand positioning and taglines
  - Site architecture and navigation
  - Homepage sections and content
  - Product pages for Purpose, Portal, Premise, Prism
  - Documentation structure
  - Visual design notes

---

## [0.5.0] - 2026-01-27

### Added
- **Portal Viewer** - Real-time visualization dashboard for portal activations
  - New package: `@a-company/portal-viewer`
  - Constellation view: Interactive star map where portals "light up" on activation
  - Testing checklist: Auto-ticking gates for QA verification
  - Event timeline: Scrolling log with entity filtering
  - Session recording: Capture test runs for reporting
  - Flow visualization: Track progress through multi-gate flows
  - New CLI commands: `paradigm portal watch`, `paradigm portal report`

- **Webhook Integration** - Push session reports to external services
  - Slack Block Kit formatted messages
  - Discord embed formatted messages
  - Email HTML reports
  - Generic HTTP POST for custom endpoints
  - Configuration via `.paradigm/portal-webhooks.yaml`
  - Environment variable expansion for secrets

- **Session Reporting** - Structured test session exports
  - JSON export with full event details
  - Markdown reports for documentation
  - Pass/fail statistics and flow completion tracking
  - Entity journey tracking

- **Modern Cursor Rules Format** - `.cursor/rules/*.mdc` support
  - `paradigm sync cursor` now generates multiple focused `.mdc` files
  - YAML frontmatter with `globs` and `alwaysApply` for scoped rules
  - Rules only load when relevant files are open (better token efficiency)
  - Generated files: `paradigm-core.mdc`, `paradigm-symbols.mdc`, `paradigm-logging.mdc`, etc.
  - Automatic backup of legacy `.cursorrules` to `.cursorrules.bak`

- **Modern Copilot Instructions Format** - `.github/instructions/*.instructions.md` support
  - `paradigm sync copilot` now generates multiple focused `.instructions.md` files
  - YAML frontmatter with `applyTo` for glob-based scoping
  - Core instructions remain in `.github/copilot-instructions.md` (always applies)
  - Path-specific instructions in `.github/instructions/` directory
  - Generated files: `paradigm-symbols.instructions.md`, `paradigm-logging.instructions.md`, etc.

- **CLI Improvements**
  - Added `claude` as a valid IDE option for `paradigm init --ide claude`
  - Enhanced `--ide` option descriptions in help text to show output file paths
  - Improved error messages for invalid IDE options with full list of available options

### Fixed
- **Build System**
  - Fixed TypeScript module resolution for workspace dependencies during DTS generation
  - Added `tsup.config.ts` for `@a-company/portal-sdk` to properly handle workspace dependencies
  - Resolved build failures caused by missing workspace symlinks (requires `npm install`)

### Changed
- **Marathon Ports** - All Paradigm tools now use memorable port numbers
  - Portal Viewer UI: 42195 (marathon distance: 42.195km)
  - Portal Viewer WebSocket: 42196
  - Prism Visualizer: 42197
- **Build System**
  - Updated `portal-sdk` build script to use `tsup.config.ts` instead of CLI flags
  - Improved build reliability by ensuring workspace packages are properly linked
- **CLI**
  - Enhanced `paradigm init` command to better explain IDE option variables and their output files
  - Improved user experience when selecting IDE target with clearer descriptions

---

## [0.4.0] - 2026-01-24

### Added
- **Claude IDE Adapter** - Generate `CLAUDE.md` for Claude-native contexts
  - Claude Code, Claude API, and Claude Desktop support
  - Optimized format for Claude's context preferences
  - New command: `paradigm sync claude`

- **New Symbols for v1.0**
  - `~` (Deprecated) - Mark features/components for removal
  - `&` (Integration) - External services and third-party connections
  - Logger method: `log.integration('&stripe')`

- **Discipline Mappings** - Universal framework support
  - New spec: `specs/disciplines.md`
  - Symbol interpretations for: Web, Backend, ML, Mobile, Game, Embedded, DevOps
  - Custom discipline support in `config.yaml`
  - Generic directory patterns that work across project types

- **Error Patterns Template** - Standardized error handling
  - `docs/error-patterns.md` template (language-agnostic pseudocode)
  - API error response format
  - Error flow diagram

- **ADR Templates** - Architecture Decision Records
  - `docs/decisions/` directory structure
  - `000-template.md` for new ADRs
  - README with ADR index

- **Custom Symbol Support**
  - Projects can define additional symbols in `config.yaml`
  - Example: `§` for domain-specific concepts

### Changed
- Version bump to 0.4.0
- All code examples converted to language-agnostic pseudocode
- Directory patterns expanded to support all disciplines (ML, embedded, etc.)
- Symbol mappings now include `integrations/**`, `pipelines/**`, `drivers/**`
- README updated with new features and discipline support

---

## [0.3.2] - 2026-01-24

### Added
- **Context Cost Optimization** - Guidance for keeping `.cursorrules` slim
  - New troubleshooting section: "Context Bloat / Token Costs"
  - Updated `specs/context.md` with "Keeping .cursorrules Slim" section
  - Target: <100 lines, <1,000 tokens for `.cursorrules`
  - Slim template included in troubleshooting docs

- **Phoenix Protocol** - AI context continuity system
  - New spec: `.paradigm/specs/phoenix.md`
  - Enables AI agents to preserve work state when approaching context limits
  - Writes `.context/phoenix.yaml` with progress, memories, and next steps
  - New session reads ashes and continues seamlessly
  - Configurable threshold and model settings in `config.yaml`

- **Context & Documentation Index System** - Hierarchical doc navigation
  - New spec: `.paradigm/specs/context.md`
  - `.index.yaml` files for directory-level indexing
  - Document frontmatter schema with metadata
  - Section-level line ranges for targeted reading
  - Dependency tracking between documentation and code
  - Canonical markers to establish source of truth

- **AI Agent Configuration** in `config.yaml`
  - `ai-agent.model` - Current AI model identifier
  - `ai-agent.context-window` - Token limit
  - `ai-agent.phoenix-threshold` - When to trigger phoenix (default 80%)
  - `ai-agent.phoenix-path` - Where phoenix files are written

- **Context Settings** in `config.yaml`
  - `context.enabled` - Enable documentation indexing
  - `context.index-file` - Index file name (default `.index.yaml`)
  - `context.docs-path` - Root documentation directory

### Changed
- Updated `agent-guidelines.how-to-use` with documentation index and phoenix protocol tips

## [0.3.1] - 2026-01-20

### Added
- `--ide <ide>` flag for `paradigm init` to explicitly choose target IDE (cursor, copilot, windsurf)

### Fixed
- `paradigm init` now always generates `.cursorrules` by default when no IDE is detected
- Previously skipped IDE instruction file generation if no `.cursor`, `.vscode`, or `.windsurf` directory existed

## [0.3.0] - 2026-01-20

### Added
- **Framework Rebrand: Horizon → Paradigm**
  - New naming scheme reflecting AI-agent mindset philosophy
  - Modules renamed: Dream → Premise, Gate → Portal, Scan → Probe, Visualizer → Prism
  - All packages now under `@a-company` npm scope

- **Migration Tool**
  - `paradigm upgrade --from-horizon` to migrate existing Horizon projects
  - Automatically renames `.horizon/` to `.paradigm/`
  - Converts `gate.yaml` files to `portal.yaml`
  - Updates `.dream` files to `.premise`
  - Updates content references throughout project files

- **Prism Visual Identity** (formerly Dreamscape)
  - New triangular prism logo with spectral light rays
  - New spectral color themes: Spectrum 🌈, Focus 🔍, Deep 💎
  - Updated UI branding throughout visualizer

- **New Package Names**
  - `@a-company/paradigm` - Main CLI (was `@horizon/cli`)
  - `@a-company/premise-core` - Aggregation (was `@horizon/dream-core`)
  - `@a-company/portal-core` - Authorization (was `@horizon/gate-core`)
  - `@a-company/portal-sdk` - Runtime SDK (was `@horizon/gate-sdk`)
  - `@a-company/portal-manager` - Testing (was `@horizon/gate-manager`)
  - `@a-company/probe-core` - Visual discovery (was `@horizon/scan-core`)
  - `@a-company/prism` - Visualizer UI (was `@horizon/visualizer`)
  - `@a-company/purpose-core` - Context (was `@horizon/purpose-core`)

### Changed
- CLI command renamed from `horizon` to `paradigm`
- Subcommands renamed: `gate` → `portal`, `dream` → `premise`, `scan` → `probe`
- Config directory: `.horizon/` → `.paradigm/`
- Authorization files: `gate.yaml` → `portal.yaml`
- Idea files: `.dream` → `.premise`
- Index files: `scan-index.json` → `probe-index.json`
- Symbol `^` now called "Portal" (was "Gate")
- Logger method `log.gate()` renamed to `log.portal()`
- Environment variable `HORIZON_SYMBOLS` → `PARADIGM_SYMBOLS`
- All templates updated with new naming conventions
- Documentation fully updated (README, CONTRIBUTING, all specs and docs)

## [0.2.1] - 2026-01-19

### Added
- Comprehensive `.cursorrules` file with Horizon framework documentation
- Changelog and version management instructions in `.cursorrules`
- Semantic versioning workflow for automated changelog updates

### Changed
- Updated `.gitignore` with comprehensive Node.js, TypeScript, and monorepo patterns
- Improved gitignore coverage for build artifacts, cache directories, and IDE files

## [0.2.0] - 2026-01-14

### Added
- **IDE-Agnostic Architecture** - `.horizon/` directory as source of truth
  - `config.yaml` - Main configuration with symbol system and logging settings
  - `specs/` - Philosophy and specifications (logger, scan, symbols)
  - `docs/` - Reference documentation (commands, patterns, troubleshooting)
  - `prompts/` - Pre-written task prompts for common operations
  - `project.md` - Auto-generated project summary

- **Multi-IDE Support** - Generate instruction files for different IDEs
  - Cursor (`.cursorrules`)
  - GitHub Copilot (`.github/copilot-instructions.md`)
  - Windsurf (`.windsurfrules`)

- **Horizon Logger Specification** - Structured logging with symbol types
  - Symbol-typed methods: `log.feature()`, `log.component()`, `log.gate()`, etc.
  - Duration tracking with `.start()` / `.success()` / `.error()`
  - Directory-to-symbol mapping in config
  - Log level and symbol filtering

- **New CLI Commands**
  - `horizon sync [ide]` - Generate IDE instruction files (auto-detects IDE)
  - `horizon sync --all` - Sync all supported IDEs at once
  - `horizon doctor` - Health check and setup validation
  - `horizon watch` - Auto-sync on `.horizon/` file changes
  - `horizon summary` - Generate `.horizon/project.md` with project stats

- **Template System** - Templates for new project initialization
  - Full `.horizon/` directory structure
  - Pre-configured specs and docs
  - Ready-to-use prompts

### Changed
- `horizon init` now creates `.horizon/` directory structure (not a single file)
- `horizon upgrade` supports migration from legacy `.horizon` file to directory format
- `horizon upgrade` now supports `--features logger` and `--features migrate`

### Deprecated
- `horizon cursorrules` command - Use `horizon sync cursor` instead (alias kept with warning)

## [0.1.0] - 2026-01-11

### Added
- Project inception
- Architecture planning document
- Monorepo scaffolding
