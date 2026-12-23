#!/bin/bash
# usage: lanes.sh <tier>   One lane for one tier: every cell of the phase 6 plan, round-robin by run number.
P6=$(cd "$(dirname "$0")" && pwd); T=$1; L=$HOME/Library/Caches/paradigm-harness-9/p6-lane-$T.log
SPECS=()
for n in 1 2 3 4 5 6; do
  SPECS+=("p6b pair2 N $T $n" "p6b pair2 Uwrite85 $T $n" "p6b pair2 Uread $T $n" "p6b pair2 Ustart $T $n")
  [ $n -le 3 ] && SPECS+=("p6a pair1 Ustart $T $n notes")
  [ $n -le 2 ] && SPECS+=("p6e pair2 Ustart $T $n balanced")
done
[ "$T" = "sonnet" ] && SPECS+=("p6s pair2 Ustart sonnet 1 shipped" "p6s pair2 Ustart sonnet 2 shipped")
exec "$P6/batch.sh" "$L" "${SPECS[@]}"
