#!/bin/bash
T=$SCRATCH; O=$T/step5
R=$HOME/Library/Caches/paradigm-harness-9/runs/p1-setup-check; P=$R/stockroom; cd $P
export PATH=$R/bin:/opt/homebrew/bin:/usr/bin:/bin:/usr/sbin:/sbin GIT_CONFIG_GLOBAL=/dev/null GIT_AUTHOR_NAME=h GIT_AUTHOR_EMAIL=h@h.invalid GIT_COMMITTER_NAME=h GIT_COMMITTER_EMAIL=h@h.invalid
git checkout -q . ; git clean -qfd -- src tests
paradigm enforcement set balanced > $O/enforcement-set.txt 2>&1; cat $O/enforcement-set.txt
paradigm enforcement resolve --json | tr -d '\n '; echo
git add -A; git commit -q --no-verify -m "harness: enforcement balanced"; git status --short
echo "##### S1 source only"
printf '\nexport function heldTotal(): number {\n  return 0;\n}\n' >> src/orders/allocation.ts
$T/stop.sh $R p1s5-b1 $O/stop-1-source-only
echo "##### S1b the same session again"
$T/stop.sh $R p1s5-b1 $O/stop-1b-same-session-again
echo "##### S2 plus a .purpose that does not cover it"
printf '\n# touched by the harness (step 5), not the covering file\n' >> src/catalog/.purpose
$T/stop.sh $R p1s5-b2 $O/stop-2-other-purpose
echo "##### S3 the covering .purpose changed"
git checkout -q src/catalog/.purpose
printf '\n# touched by the harness (step 5), the covering file\n' >> src/orders/.purpose
git status --short
$T/stop.sh $R p1s5-b3 $O/stop-3-covering-purpose
