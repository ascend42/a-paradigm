# Task pair 2: not designed yet

Stub. Task pair 2 is chosen in phase 2 from the work on this branch (`feat/paradigm-9`), as slice 1.8
of `docs/specs/paradigm-9.md` says: "Run 2's subject is task pair 1; a second pair is chosen from
this branch's work."

What it needs when it is designed, so it drops into the harness as `pair2/`:

- `pair.json` with the same keys as `pair1/pair.json`: baseline tar, arms as patch lists, a task
  prompt, the source-file pattern, the target file, the reference set of files, the text signs that
  show what a run read, and the pattern that says a first write kept the rule.
- A held-out check written before any run, and the existing checks a wrong answer still passes.
- `harness/eval.sh` reads `heldout/` by pair-1 file names today. Pair 2 either keeps that layout or
  the check command moves into `pair.json`.

Nothing here has been run.
