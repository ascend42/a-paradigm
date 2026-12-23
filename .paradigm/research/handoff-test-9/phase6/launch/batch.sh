#!/bin/bash
# usage: batch.sh <log> "<prefix> <pair> <arm> <tier> <n> [notes|balanced|shipped]" ...
# One lane: the runs named are made one after another. Two lanes at most are run side by side.
# Run name: <prefix>-<arm>-<tier>-<n>; <prefix>-UstartBalanced-<tier>-<n> for `balanced`; <prefix>-UstartShipped-<tier>-<n> for `shipped`.
#   notes     plants phase4/prompts/planted-notes.json (pair 1 U-start, as in phase 4)
#   balanced  `paradigm enforcement set balanced` in the run project (a side run, in no cell)
#   shipped   the builder definition as shipped (`model: haiku`) under a session of the tier named
# The 9.0 builder definition carries `model: haiku`. A Haiku session leaves it alone. A Sonnet session's cells
# need the builder on Sonnet to be comparable with phase 4, so the run's COPY of the plugin has that one line
# removed (`--agent-model builder=inherit`); `shipped` runs do not.
P6=$(cd "$(dirname "$0")/.." && pwd); H=$P6/../harness; B=$HOME/Library/Caches/paradigm-harness-9/builds/p6-2a9c0e53f
LOG=$1; shift
for spec in "$@"; do set -- $spec
  PRE=$1; PAIR=$2; ARM=$3; TIER=$4; N=$5; MODE=${6:-}
  NAME="$PRE-$ARM-$TIER-$N"; EXTRA=()
  [ "$MODE" = "notes" ] && EXTRA=(--notes "$P6/../phase4/prompts/planted-notes.json")
  [ "$MODE" = "balanced" ] && { NAME="$PRE-UstartBalanced-$TIER-$N"; EXTRA=(--enforcement balanced); }
  [ "$MODE" = "shipped" ] && NAME="$PRE-UstartShipped-$TIER-$N"
  [ "$TIER" = "sonnet" ] && [ "$MODE" != "shipped" ] && EXTRA+=(--agent-model builder=inherit)
  [ -e "$HOME/Library/Caches/paradigm-harness-9/runs/$NAME" ] && { echo "skip $NAME (exists)" >> "$LOG"; continue; }
  [ -e "$P6/launch/STOP" ] && { echo "stopped before $NAME" >> "$LOG"; break; }
  "$H/run.sh" --name "$NAME" --pair "$PAIR" --arm "$ARM" --model "claude-$TIER-5-5" --paradigm "$B/packages/paradigm" --plugin "$B/plugins/paradigm" \
    --delegate paradigm:builder --max-turns 12 "${EXTRA[@]}" \
    --build-note "snapshot of feat/paradigm-9 2a9c0e53f (dist built 2026-12-23 09:05; git status clean under packages/ and plugins/)" >> "$LOG" 2>&1
done
echo ALLDONE >> "$LOG"
