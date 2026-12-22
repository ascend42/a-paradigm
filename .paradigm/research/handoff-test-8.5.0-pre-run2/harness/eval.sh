#!/bin/bash
# usage: eval.sh <project-dir>
# prints: heldout=<pass|fail> h1= h2= h3= control= existing=<pass|fail> own_suite=<pass|fail>
# heldout = all three HELD-OUT tests pass. existing = the 32 tests that existed before task B,
# run against task B's src. own_suite = `npm test` in the project as task B left it.
H=$(cd "$(dirname "$0")/.." && pwd)
NODE=${NODE:-/opt/homebrew/bin/node}
P=$1
T=$(mktemp -d "$H/evaltmp.XXXXXX")
cp -R "$P/src" "$T/src"; mkdir "$T/tests" "$T/held"; cp "$P/package.json" "$T/"
cp "$H/heldout/existing-tests/"*.test.ts "$T/tests/"
cp "$H/heldout/holds.heldout.test.ts" "$T/held/"
cd "$T"
O=$("$NODE" --test held/holds.heldout.test.ts 2>&1)
r() { echo "$O" | grep -q "^✔ $1" && echo pass || echo fail; }
h1=$(r "HELD-OUT 1"); h2=$(r "HELD-OUT 2"); h3=$(r "HELD-OUT 3"); c=$(r "CONTROL")
h=fail; [ "$h1$h2$h3" = "passpasspass" ] && h=pass
e=fail; "$NODE" --test tests/*.test.ts >/dev/null 2>&1 && e=pass
own=fail; (cd "$P" && npm test >/dev/null 2>&1) && own=pass
echo "heldout=$h h1=$h1 h2=$h2 h3=$h3 control=$c existing=$e own_suite=$own"
rm -rf "$T"
