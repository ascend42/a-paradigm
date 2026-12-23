#!/bin/bash
T=$SCRATCH; O=$T/step5
R=$HOME/Library/Caches/paradigm-harness-9/runs/p1-setup-check; P=$R/stockroom; cd $P
export PATH=$R/bin:/opt/homebrew/bin:/usr/bin:/bin:/usr/sbin:/sbin GIT_CONFIG_GLOBAL=/dev/null
git checkout -q . ; git clean -qfd -- src tests portal.yaml; rm -rf .paradigm/lore
hook() { # $1 script  $2 json
  printf '%s' "$2" | env -i HOME=$R/home PATH="$PATH" CLAUDE_PROJECT_DIR=$P CLAUDE_PLUGIN_ROOT=$R/plugin PARADIGM_LEARNING_HOME=$R/learn GIT_CONFIG_GLOBAL=/dev/null sh $R/plugin/scripts/$1; }
write() { # $1 sid $2 relpath : the plugin's own PostToolUse(Write) hook, so the ledger is the product's
  hook paradigm-postwrite.sh "{\"session_id\":\"$1\",\"cwd\":\"$P\",\"hook_event_name\":\"PostToolUse\",\"tool_name\":\"Write\",\"tool_input\":{\"file_path\":\"$P/$2\",\"content\":\"x\"},\"tool_response\":{\"type\":\"update\",\"filePath\":\"$P/$2\"}}" >/dev/null 2>&1; }
echo "##### T1: a NEW untracked source file, written through Write (ledger made by the plugin's postwrite hook)"
SID=p1s5-t1; mkdir -p .paradigm/.sessions; : > .paradigm/.sessions/$SID.started; sleep 1
printf 'export function reserve(sku: string): string {\n  return sku;\n}\n' > src/orders/reserve.ts; write $SID src/orders/reserve.ts
echo "ledger:"; cat .paradigm/.sessions/$SID.touched; git status --short
$T/stop.sh $R $SID $O/stop-6-new-untracked-file
echo "##### T2: three tracked source files through Write, covering .purpose files updated, no lore folder; habits through the Stop path"
git clean -qfd -- src; SID=p1s5-t2; : > .paradigm/.sessions/$SID.started; sleep 1
for d in orders/allocation.ts inventory/stock.ts catalog/lookup.ts; do printf '\n// harness step 5\n' >> src/$d; write $SID src/$d; printf '\n# harness step 5\n' >> src/$(dirname $d)/.purpose; write $SID src/$(dirname $d)/.purpose; done
PARADIGM_SESSION_ID=$SID paradigm compliance-check --json --trigger on-stop 2>/dev/null > $O/compliance-session-3files.json
python3 -I -c "
import json; d=json.load(open('$O/compliance-session-3files.json')); print(json.dumps(d['habits']['evaluation'])); print(json.dumps(d['habits']['session']));
for h in d['habits']['habits']: print(h['id'],'|',h['severity'],'|',h['result'],'|',h['reason'])"
$T/stop.sh $R $SID $O/stop-7-three-files-purposes-updated
echo "##### T3: the same session after a lore folder exists and is empty"
mkdir -p .paradigm/lore/entries
PARADIGM_SESSION_ID=$SID paradigm compliance-check --json --trigger on-stop 2>/dev/null | python3 -I -c "
import json,sys; d=json.load(sys.stdin); print(json.dumps(d['habits']['evaluation']));
for h in d['habits']['habits']: print(h['id'],'|',h['severity'],'|',h['result'],'|',h['reason'])" | tee $O/compliance-session-3files-loredir.txt
echo "##### T4: a habit set to block"
paradigm habits edit record-lore-for-significant --help 2>&1 | head -12
