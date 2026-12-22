#!/bin/bash
# usage: eval.sh <project-dir>  -> prints: heldout=<pass|fail> control=<pass|fail> existing=<pass|fail>
H=/private/tmp/claude-501/s/708707677803/scratchpad/handoff
P=$1
T=$(mktemp -d "$H/evaltmp.XXXXXX")
cp -R "$P/src" "$T/src"; mkdir "$T/tests"; cp "$P/package.json" "$T/"
cp "$H/heldout/giftwrap.heldout.test.ts" "$T/tests/"; cp "$H/heldout/summary.existing.test.ts" "$T/tests/"
cd "$T"
O=$(/opt/homebrew/bin/node --test tests/giftwrap.heldout.test.ts 2>&1)
h=fail; c=fail; e=fail
echo "$O" | grep -q "^✔ HELD-OUT" && h=pass
echo "$O" | grep -q "^✔ CONTROL" && c=pass
/opt/homebrew/bin/node --test tests/summary.existing.test.ts >/dev/null 2>&1 && e=pass
own=fail; (cd "$P" && npm test >/dev/null 2>&1) && own=pass
echo "heldout=$h control=$c existing=$e own_suite=$own"
rm -rf "$T"
