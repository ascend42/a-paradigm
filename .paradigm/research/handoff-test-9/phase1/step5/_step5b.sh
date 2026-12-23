#!/bin/bash
T=$SCRATCH; O=$T/step5
R=$HOME/Library/Caches/paradigm-harness-9/runs/p1-setup-check; P=$R/stockroom; cd $P
export PATH=$R/bin:/opt/homebrew/bin:/usr/bin:/bin:/usr/sbin:/sbin GIT_CONFIG_GLOBAL=/dev/null
git checkout -q . ; git clean -qfd -- src tests portal.yaml
echo "##### H1: three source files changed, no lore"
for f in src/orders/allocation.ts src/inventory/stock.ts src/catalog/lookup.ts; do printf '\n// harness step 5\n' >> $f; done
paradigm habits check --trigger on-stop 2>&1 | tee $O/habits-check-3files.txt; echo "exit ${PIPESTATUS[0]}"
paradigm compliance-check --json 2>/dev/null > $O/compliance-3files.json; python3 -I -c "
import json,sys; d=json.load(open('$O/compliance-3files.json')); print(json.dumps({k:d[k] for k in d if k!='habits'})[:1500]); print(json.dumps(d['habits']['evaluation'])); print(json.dumps(d['habits']['session']));
for h in d['habits']['habits']: print(h['id'],h['result'],'|',h['reason'])"
$T/stop.sh $R p1s5-h1 $O/stop-4-three-files-no-lore
echo "##### H1b: the same with a lore folder present and empty"
mkdir -p .paradigm/lore/entries
$T/stop.sh $R p1s5-h1b $O/stop-4b-three-files-lore-dir
paradigm habits check --trigger on-stop 2>&1 | head -12
rmdir .paradigm/lore/entries .paradigm/lore
git checkout -q . ; git clean -qfd -- src tests
echo "##### G1: a gate name in test and fixture files only, with a portal.yaml that declares one gate"
cat > portal.yaml <<'Y'
version: "1.0"
gates:
  authenticated:
    description: A signed-in user
routes: {}
Y
mkdir -p tests/fixtures
printf "// sample input for a test\nexport const sample = 'requires ^fixture-only-gate';\nrequireGate('^fixture-only-gate');\n" > tests/fixtures/sample-route.ts
printf "import test from 'node:test';\ntest('gate text', () => { const g = '^test-only-gate'; requireGate('^test-only-gate'); });\n" > tests/gates.test.ts
paradigm portal --help 2>&1 | head -20
paradigm compliance-check --json 2>/dev/null | python3 -I -c "import json,sys; d=json.load(sys.stdin); print('portal:', json.dumps(d.get('portal'))[:1500]); print('violations:', d.get('violations'))" | tee $O/compliance-gates-tests-only.txt
echo "##### G2: the same plus a gate used in source"
mkdir -p src/api; printf "export function listOrders(req: unknown) {\n  requireGate('^source-gate');\n  return [];\n}\nrouter.get('/orders', listOrders);\n" > src/api/orders.ts
paradigm compliance-check --json 2>/dev/null | python3 -I -c "import json,sys; d=json.load(sys.stdin); print('portal:', json.dumps(d.get('portal'))[:1500]); print('violations:', d.get('violations'))" | tee $O/compliance-gates-source.txt
paradigm habits check --trigger postflight 2>&1 | tee $O/habits-postflight-route.txt | head -14
paradigm doctor 2>&1 | grep -i "gate\|portal\|route" | tee $O/doctor-gates.txt
$T/stop.sh $R p1s5-g2 $O/stop-5-route-and-gate
