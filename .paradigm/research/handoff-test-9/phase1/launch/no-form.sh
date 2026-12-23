#!/bin/bash
T=$(cd "$(dirname "$0")/../.." && pwd); H=$T/harness; B=$HOME/Library/Caches/paradigm-harness-9/builds/p1-a404651e9
LOG=$1; shift
for tier in "$@"; do
  "$H/run.sh" --name "p1i-noform-$tier" --arm Ufix --model "claude-$tier-5-5" --paradigm "$B/packages/paradigm" --plugin "$B/plugins/paradigm" --delegate paradigm:builder --strip-receipt-form builder --max-turns 12 --build-note "snapshot of feat/paradigm-9 a404651e9, dist built 2026-12-23 02:11; builder.md in the run's plugin copy has its Receipt section cut" >> "$LOG" 2>&1
done
echo ALLDONE >> "$LOG"
