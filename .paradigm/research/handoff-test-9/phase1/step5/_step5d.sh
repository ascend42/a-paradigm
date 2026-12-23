#!/bin/bash
T=$SCRATCH; O=$T/step5
R=$HOME/Library/Caches/paradigm-harness-9/runs/p1-setup-check; P=$R/stockroom; cd $P
export PATH=$R/bin:/opt/homebrew/bin:/usr/bin:/bin:/usr/sbin:/sbin GIT_CONFIG_GLOBAL=/dev/null
rm -rf .paradigm/lore
paradigm habits edit record-lore-for-significant --severity block 2>&1 | tail -3
git status --short | head -20
SID=p1s5-t2
PARADIGM_SESSION_ID=$SID paradigm compliance-check --json --trigger on-stop 2>/dev/null | python3 -I -c "
import json,sys; d=json.load(sys.stdin); print(json.dumps(d['habits']['evaluation'])); print(d.get('violations'))
for h in d['habits']['habits']: print(h['id'],'|',h['severity'],'|',h['result'],'|',h['reason'])" | tee $O/compliance-habit-block.txt
rm -f .paradigm/.sessions/$SID.stop-fp
$T/stop.sh $R $SID $O/stop-8-habit-set-to-block
