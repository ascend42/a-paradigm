#!/bin/bash
# usage: batch.sh <log> <prefix> <pair> "<arm> <tier> <n>" ...
# One lane: the runs named are made one after another. Two lanes (one per tier) were run side by side.
H=$(cd "$(dirname "$0")/../.." && pwd)/harness; B=$HOME/Library/Caches/paradigm-harness-9/builds/p2-d57e67bd2
LOG=$1; PRE=$2; PAIR=$3; shift 3
for spec in "$@"; do set -- $spec
  [ -e "$HOME/Library/Caches/paradigm-harness-9/runs/$PRE-$1-$2-$3" ] && { echo "skip $PRE-$1-$2-$3 (exists)" >> "$LOG"; continue; }
  "$H/run.sh" --name "$PRE-$1-$2-$3" --pair "$PAIR" --arm "$1" --model "claude-$2-5-5" --paradigm "$B/packages/paradigm" --plugin "$B/plugins/paradigm" --delegate paradigm:builder --max-turns 12 --build-note "snapshot of feat/paradigm-9 d57e67bd2, dist built 2026-12-23 03:17" >> "$LOG" 2>&1
done
echo ALLDONE >> "$LOG"
