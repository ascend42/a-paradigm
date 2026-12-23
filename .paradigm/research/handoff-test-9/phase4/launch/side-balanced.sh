#!/bin/bash
# usage: side-balanced.sh <log> "<tier> <n>" ...
# A side observation, not a cell: pair 2, arm Ustart, with `paradigm enforcement set balanced` in the run project
# (every cell of the measurement is at `none`, where the Stop hook holds nothing). One lane.
P4=$(cd "$(dirname "$0")/.." && pwd); H=$P4/../harness; B=$HOME/Library/Caches/paradigm-harness-9/builds/p4-4d26f60a9
LOG=$1; shift
for spec in "$@"; do set -- $spec
  NAME="p4e-UstartBalanced-$1-$2"
  [ -e "$HOME/Library/Caches/paradigm-harness-9/runs/$NAME" ] && { echo "skip $NAME (exists)" >> "$LOG"; continue; }
  "$H/run.sh" --name "$NAME" --pair pair2 --arm Ustart --model "claude-$1-5-5" --paradigm "$B/packages/paradigm" --plugin "$B/plugins/paradigm" \
    --delegate paradigm:builder --max-turns 12 --enforcement balanced \
    --build-note "snapshot of feat/paradigm-9 4d26f60a9 (dist built 2026-12-23 05:05, same tree as the commit: no source changes in git status)" >> "$LOG" 2>&1
done
echo ALLDONE >> "$LOG"
