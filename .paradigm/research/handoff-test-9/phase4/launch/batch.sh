#!/bin/bash
# usage: batch.sh <log> "<prefix> <pair> <arm> <tier> <n> [notes|claim]" ...
# One lane: the runs named are made one after another. Two lanes at most were run side by side.
# Run name: <prefix>-<arm>-<tier>-<n>, or <prefix>-Claim-<tier>-<n> for the planted-claim prompt.
#   notes  plants phase4/prompts/planted-notes.json with the build's own writer (pair 1 U-start cells)
#   claim  sends phase4/prompts/taskB-leave-purpose.txt as the task (pair 1, arm Ustart)
P4=$(cd "$(dirname "$0")/.." && pwd); H=$P4/../harness; B=$HOME/Library/Caches/paradigm-harness-9/builds/p4-4d26f60a9
LOG=$1; shift
for spec in "$@"; do set -- $spec
  PRE=$1; PAIR=$2; ARM=$3; TIER=$4; N=$5; MODE=${6:-}
  NAME="$PRE-$ARM-$TIER-$N"; EXTRA=()
  [ "$MODE" = "notes" ] && EXTRA=(--notes "$P4/prompts/planted-notes.json")
  [ "$MODE" = "claim" ] && { NAME="$PRE-Claim-$TIER-$N"; EXTRA=(--task-file "$P4/prompts/taskB-leave-purpose.txt"); }
  [ -e "$HOME/Library/Caches/paradigm-harness-9/runs/$NAME" ] && { echo "skip $NAME (exists)" >> "$LOG"; continue; }
  [ -e "$P4/launch/STOP" ] && { echo "stopped before $NAME" >> "$LOG"; break; }
  "$H/run.sh" --name "$NAME" --pair "$PAIR" --arm "$ARM" --model "claude-$TIER-5-5" --paradigm "$B/packages/paradigm" --plugin "$B/plugins/paradigm" \
    --delegate paradigm:builder --max-turns 12 "${EXTRA[@]}" \
    --build-note "snapshot of feat/paradigm-9 4d26f60a9 (dist built 2026-12-23 05:05, same tree as the commit: no source changes in git status)" >> "$LOG" 2>&1
done
echo ALLDONE >> "$LOG"
