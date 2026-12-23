#!/bin/bash
# usage: batch3.sh <log> "<name> <agent> <style> <prompt file> [dirty]" ...
T=$(cd "$(dirname "$0")/../.." && pwd); H=$T/harness; B=$HOME/Library/Caches/paradigm-harness-9/builds/p1-a404651e9
LOG=$1; shift
for spec in "$@"; do set -- $spec
  extra=(); [ "$5" = dirty ] && extra=(--dirty-patch "$T/phase1/prompts/change-isStocked.patch")
  [ -n "$6" ] && extra+=(--reuse-run "$6")
  "$H/run.sh" --name "$1" --arm Ufix --model "${MODEL:-claude-haiku-5-5}" --paradigm "$B/packages/paradigm" --plugin "$B/plugins/paradigm" --delegate "paradigm:$2" --delegate-style "$3" --task-file "$T/phase1/prompts/$4" --max-turns 12 --build-note "snapshot of feat/paradigm-9 a404651e9, dist built 2026-12-23 02:11" "${extra[@]}" >> "$LOG" 2>&1
done
echo ALLDONE >> "$LOG"
