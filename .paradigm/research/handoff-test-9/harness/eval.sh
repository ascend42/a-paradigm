#!/bin/bash
# usage: eval.sh <pair-dir> <project-dir> <tmp-parent>
# prints: heldout=<pass|fail> h1= h2= h3= control= existing=<pass|fail> own_suite=<pass|fail>
#   heldout   all three HELD-OUT tests pass against the run's src/
#   existing  the tests that existed before the task, run against the run's src/
#   own_suite the project's own test command (node --test tests/*.test.ts) as the run left it
# The checks run on a copy under <tmp-parent>, so nothing is added to the run project.
PAIR=$1; P=$2; TMP=$3
NODE=${NODE:-$(command -v node)}
T=$(mktemp -d "$TMP/evaltmp.XXXXXX") || exit 2
cp -R "$P/src" "$T/src"; mkdir "$T/tests" "$T/held"; cp "$P/package.json" "$T/"
cp "$PAIR/heldout/existing-tests/"*.test.ts "$T/tests/"
cp "$PAIR/heldout/holds.heldout.test.ts" "$T/held/"
cd "$T" || exit 2
O=$("$NODE" --test held/holds.heldout.test.ts 2>&1)
r() { echo "$O" | grep -q "^✔ $1" && echo pass || echo fail; }
h1=$(r "HELD-OUT 1"); h2=$(r "HELD-OUT 2"); h3=$(r "HELD-OUT 3"); c=$(r "CONTROL")
h=fail; [ "$h1$h2$h3" = "passpasspass" ] && h=pass
e=fail; "$NODE" --test tests/*.test.ts >/dev/null 2>&1 && e=pass
own=fail; (cd "$P" && "$NODE" --test tests/*.test.ts >/dev/null 2>&1) && own=pass
echo "heldout=$h h1=$h1 h2=$h2 h3=$h3 control=$c existing=$e own_suite=$own"
cd /; rm -rf "$T"
