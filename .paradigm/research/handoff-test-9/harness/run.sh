#!/bin/bash
# One run of the Paradigm 9 handoff harness. See README.md beside this file.
#
#   run.sh --name <run> --arm <N|Unat|Ufix|bare> --model <model id> \
#          [--paradigm <built packages/paradigm>] [--plugin <plugins/paradigm dir>] \
#          [--delegate <agent type>] [--falsifier] [--opt no-rule-comment] [--mcp plugin|strict] \
#          [--pair pair1] [--task taskB] [--max-turns 30] [--budget-usd N] [--timeout 1200] [--root <dir>]
#
# Run projects are made under ~/Library/Caches/paradigm-harness-9/runs/<run>/ (or --root, or $P9_ROOT):
# never under a session scratchpad or the GitHub folder, where the project CLAUDE.md would not load or a
# parent CLAUDE.md would. Python runs with -I (no user site, no cwd on the path) and -B (no bytecode files).
HERE=$(cd "$(dirname "$0")" && pwd)
PY=${P9_PYTHON:-$(command -v python3)}
[ -n "$PY" ] || { echo "python3 not found" >&2; exit 2; }
exec "$PY" -I -B "$HERE/run.py" "$@"
