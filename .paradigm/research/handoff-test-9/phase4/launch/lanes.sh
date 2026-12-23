#!/bin/bash
# usage: lanes.sh <tier>   One lane for one tier: every cell of the phase 4 plan, round-robin by run number.
P4=$(cd "$(dirname "$0")" && pwd); T=$1; L=$HOME/Library/Caches/paradigm-harness-9/p4-lane-$T.log
SPECS=()
for n in 1 2 3 4 5 6; do
  SPECS+=("p4b pair2 N $T $n" "p4b pair2 Uwrite $T $n" "p4b pair2 Uread $T $n" "p4b pair2 Ustart $T $n" "p4b pair2 Bare $T $n")
  [ $n -le 4 ] && SPECS+=("p4b pair2 Uwrite85 $T $n")
  SPECS+=("p4a pair1 Bare $T $n" "p4a pair1 Ustart $T $n notes")
  [ $n -le 3 ] && SPECS+=("p4c pair1 Ustart $T $n claim")
done
exec "$P4/batch.sh" "$L" "${SPECS[@]}"
