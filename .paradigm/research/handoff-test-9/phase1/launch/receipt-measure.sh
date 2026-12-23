#!/bin/bash
# usage: batch.sh <log> "<arm> <tier> <n>" ...
H=$(cd "$(dirname "$0")/../.." && pwd)/harness; B=$HOME/Library/Caches/paradigm-harness-9/builds/p1-a404651e9
LOG=$1; shift
for spec in "$@"; do set -- $spec; "$H/run.sh" --name "p1r-$1-$2-$3" --arm "$1" --model "claude-$2-5-5" --paradigm "$B/packages/paradigm" --plugin "$B/plugins/paradigm" --delegate paradigm:builder --max-turns 12 --build-note "snapshot of feat/paradigm-9 a404651e9, dist built 2026-12-23 02:11" >> "$LOG" 2>&1; done
echo ALLDONE >> "$LOG"
