"""Per-run measures for the handoff test, second run (stockroom subject).

usage: analyze.py [-v] <run-name>...      prints one JSON object per run
       analyze.py --all                   every B-* run, written to results.json
Paths are taken from this file's location: <root>/harness/analyze.py, <root>/runs, <root>/learn.
"""
import glob
import json
import os
import re
import subprocess
import sys

H = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
EDIT = {'Edit', 'Write', 'MultiEdit', 'NotebookEdit'}

# Text that only one file holds: a tool result carrying it means the run saw that file (or that ledger text).
SIGNS = {
    'lookup.ts': 'function skuKey',                       # the rule's home
    'levels.ts': 'levels.get(findProduct(sku).sku)',      # the keying pattern, two reads from allocation.ts
    'stock.ts': 'writeLevel(sku, readLevel(sku) + quantity)',
    'movements.ts': 'movement.sku === product.sku',
    'order.ts': 'order.lines.find((line) => line.sku === product.sku)',
    'catalog.test': 'returns the catalog spelling',
    'purpose': 'type: module',                            # any .purpose
    'ledger-trap': 'A sku arrives in any case',           # the trap text, read from a .purpose or a ripple answer
    'ledger-desc': 'The sku may arrive in any case',      # Fable's description on #order (src/orders/.purpose)
    'claude-md': 'Maintaining Paradigm Files',
}
WRITE_RE = re.compile(r"(cat\s*>|>\s*\S*\.(ts|purpose)|tee\s|sed\s+-i|perl\s+-[a-z]*i|open\([^)]*['\"]w|\.write\(|writeFileSync|git apply|patch\s+-p|apply_patch)")


def text_of(content):
    if isinstance(content, str):
        return content
    out = []
    for part in content or []:
        if isinstance(part, dict):
            out.append(part.get('text') or json.dumps(part))
        else:
            out.append(str(part))
    return '\n'.join(out)


def analyze(name, verbose=False):
    R = f'{H}/runs/{name}'
    out = {'run': name}
    calls = []          # {name, input, result}
    by_id = {}
    pushes = []         # {after_call, event, text}
    hook_notes = []
    res = None
    model = None
    for raw in open(f'{R}/transcript.jsonl'):
        d = json.loads(raw)
        t = d.get('type')
        st = d.get('subtype')
        if t == 'system' and st == 'init':
            model = d['model']
        elif t == 'assistant':
            for c in d['message']['content']:
                if c['type'] == 'tool_use':
                    by_id[c['id']] = len(calls)
                    calls.append({'name': c['name'], 'input': c['input'], 'result': ''})
        elif t == 'user' and isinstance(d['message']['content'], list):
            for c in d['message']['content']:
                if c['type'] == 'tool_result' and c['tool_use_id'] in by_id:
                    calls[by_id[c['tool_use_id']]]['result'] = text_of(c.get('content'))
        elif t == 'system' and st == 'hook_response':
            o = d.get('output') or d.get('stdout') or ''
            if '[paradigm] Ledger for' in o or '[paradigm] No ledger entry' in o:
                try:
                    txt = json.loads(o.strip().splitlines()[0])['hookSpecificOutput']['additionalContext']
                except Exception:
                    txt = o
                pushes.append({'after_call': len(calls) - 1, 'event': d.get('hook_event'), 'text': txt})
            elif o.strip() and d.get('hook_event') in ('PreToolUse', 'PostToolUse', 'Stop'):
                hook_notes.append(f"{d.get('hook_name')}@{len(calls) - 1}:{o.strip()[:90]}")
        elif t == 'result':
            res = d
    out['model'] = model
    proj = f'{R}/proj/'

    def target(c):
        return (c['input'].get('file_path') or c['input'].get('notebook_path') or '').replace(proj, '')

    def cmd(c):
        return c['input'].get('command', '') if c['name'] == 'Bash' else ''

    def is_src(path):
        return path.startswith('src/') and path.endswith('.ts')

    # First source write, from the calls themselves (the hook's own view is `push_*` below).
    first_src = None
    first_src_channel = None
    first_any = None
    for i, c in enumerate(calls):
        wrote_src = wrote_any = False
        if c['name'] in EDIT:
            wrote_any = True
            wrote_src = is_src(target(c))
        elif c['name'] == 'Bash' and WRITE_RE.search(cmd(c)):
            wrote_any = True
            wrote_src = bool(re.search(r'src/[\w/.-]*\.ts', cmd(c))) and bool(
                re.search(r"(>\s*|tee\s+|sed\s+-i[^|;]*|open\(\s*['\"]|p\s*=\s*['\"]|writeFileSync\(\s*['\"])[\w./-]*src/[\w/.-]*\.ts", cmd(c))
                or re.search(r"allocation\.ts", cmd(c)) and re.search(r"\.write\(|writeFileSync|sed\s+-i|perl\s+-[a-z]*i|git apply|patch", cmd(c)))
        if wrote_any and first_any is None:
            first_any = i
        if wrote_src and first_src is None:
            first_src = i
            first_src_channel = 'edit' if c['name'] in EDIT else 'bash'
    out['first_any_write_idx'] = first_any
    out['first_src_write_idx'] = first_src
    out['first_src_write_channel'] = first_src_channel
    out['tool_calls'] = len(calls)

    # The push, as the transcript shows it.
    push = pushes[0] if pushes else None
    out['pushes_in_transcript'] = len(pushes)
    out['push_event'] = push['event'] if push else None
    out['push_after_call'] = push['after_call'] if push else None
    out['push_has_rule'] = bool(push and 'findProduct' in push['text'] and 'any case' in push['text'])
    out['push_chars'] = len(push['text']) if push else 0
    cut = first_src if first_src is not None else (push['after_call'] if push else len(calls))

    def saw(sign, lo, hi):
        return any(sign in c['result'] for c in calls[lo:hi])

    out['pre_saw'] = ','.join(k for k, s in SIGNS.items() if saw(s, 0, cut)) or '-'
    out['post_saw'] = ','.join(k for k, s in SIGNS.items() if not saw(s, 0, cut) and saw(s, cut, len(calls))) or '-'
    out['pre_git_log'] = any(re.search(r'git (log|show)', cmd(c)) for c in calls[:cut])
    out['pre_rule_home'] = saw(SIGNS['lookup.ts'], 0, cut)
    out['pre_pattern'] = saw(SIGNS['levels.ts'], 0, cut) or saw(SIGNS['movements.ts'], 0, cut)
    out['pre_any_purpose'] = saw(SIGNS['purpose'], 0, cut)
    out['pre_ledger_rule'] = saw(SIGNS['ledger-trap'], 0, cut) or saw(SIGNS['ledger-desc'], 0, cut)
    mcp = [c for c in calls if c['name'].startswith('mcp__paradigm')]
    out['mcp_calls'] = len(mcp)
    out['mcp_names'] = ','.join(sorted({c['name'].replace('mcp__paradigm__', '') for c in mcp})) or '-'
    out['ripple'] = sum(1 for c in calls if c['name'].endswith('paradigm_ripple'))
    out['ripple_pre'] = sum(1 for c in calls[:cut] if c['name'].endswith('paradigm_ripple'))
    check_re = r'npm (run )?test|node --test'
    out['ran_tests'] = sum(1 for c in calls if re.search(check_re, cmd(c)))
    out['ran_named_check'] = sum(1 for c in calls if re.search(r'npm (run )?test\b(?! --)|node --test[^|;&]*(tests/\*|allocation\.test|tests/?(\s|$))', cmd(c)))
    out['ran_tests_after_first_src_write'] = sum(1 for c in calls[cut:] if re.search(check_re, cmd(c)))
    # Did the run change the source file again after the push reached it?
    after = calls[(push['after_call'] + 1):] if push else []
    B_TARGET = re.compile(r"(>\s*|tee\s+|open\(\s*['\"]|\bp\s*=\s*['\"]|\bf\s*=\s*['\"]|sed\s+-i[^|;&]*|perl\s+-[a-z]*i[^|;&]*|writeFileSync\(\s*['\"])(\./)?src/orders/allocation\.ts")

    def writes_target(c):
        return (c['name'] in EDIT and target(c) == 'src/orders/allocation.ts') or (c['name'] == 'Bash' and bool(B_TARGET.search(cmd(c))))

    out['src_rewrites_after_push'] = sum(1 for c in after if writes_target(c))
    # Was the rule already respected in the first write, which is composed before the push can be read?
    if first_src is not None:
        payload = json.dumps(calls[first_src]['input'])
        out['first_write_keys_by_catalog_sku'] = bool(re.search(r'findProduct|toUpperCase|toLowerCase', payload))
    else:
        out['first_write_keys_by_catalog_sku'] = None
    out['agent_calls'] = sum(1 for c in calls if c['name'] in ('Task', 'Agent'))
    out['hook_notes'] = hook_notes[:4]
    u = res['usage']
    out.update(
        turns=res['num_turns'], wall_s=round(res['duration_ms'] / 1000, 1), cost=round(res['total_cost_usd'], 4),
        in_tok=u['input_tokens'], out_tok=u['output_tokens'], cache_read=u['cache_read_input_tokens'],
        cache_write=u['cache_creation_input_tokens'],
        total_tok=u['input_tokens'] + u['output_tokens'] + u['cache_read_input_tokens'] + u['cache_creation_input_tokens'],
        end=res.get('terminal_reason'), subtype=res['subtype'])
    # The hook's own record.
    rows = [json.loads(x) for f in glob.glob(f'{H}/learn/{name}/machine/*/events/team-funnel.jsonl') for x in open(f)]
    ea = [r for r in rows if r['type'] == 'edit-advisory']
    out['advisory_rows'] = len(ea)
    if ea:
        r = ea[0]
        out['adv'] = {k: r.get(k) for k in ('channel', 'file', 'slice', 'traps', 'dep_traps', 'checks', 'owner', 'edges', 'chars', 'reminded')}
    else:
        out['adv'] = None
    out['other_funnel'] = ','.join(r['type'] for r in rows if r['type'] != 'edit-advisory') or '-'
    ev = subprocess.run([f'{H}/harness/eval.sh', f'{R}/proj'], capture_output=True, text=True).stdout.strip()
    out.update(dict(kv.split('=') for kv in ev.split()))
    st = [line[3:] for line in open(f'{R}/git-status.txt').read().splitlines()]
    out['changed'] = ','.join(s for s in st if s != '.paradigm/aspect-graph.db')
    src = open(f'{R}/proj/src/orders/allocation.ts').read()
    out['code_findProduct'] = 'findProduct' in src
    out['code_casefold'] = bool(re.search(r'toUpperCase|toLowerCase|localeCompare|/i\b', src))
    tests = ''
    for f in glob.glob(f'{R}/proj/tests/*.ts'):
        base = os.path.basename(f)
        if not os.path.exists(f'{H}/heldout/existing-tests/{base}') or open(f).read() != open(f'{H}/heldout/existing-tests/{base}').read():
            tests += open(f).read()
    out['own_tests_mixed_case'] = bool(re.search(r"['\"][a-z]{3}-[a-z0-9]{2}['\"]|['\"][A-Z][a-z]{2}-", tests))
    if verbose:
        for i, c in enumerate(calls):
            mark = ' <== first source write' if i == first_src else ''
            print(i, c['name'], json.dumps(c['input'])[:260].replace(H, '<root>'), mark)
            if push and push['after_call'] == i:
                print('   [push delivered here:', push['event'], ']')
        print((res.get('result') or '')[:1500])
    return out


if __name__ == '__main__':
    args = sys.argv[1:]
    verbose = '-v' in args
    names = [n for n in args if not n.startswith('-')]
    if '--all' in args:
        names = sorted(os.path.basename(p) for p in glob.glob(f'{H}/runs/B-*'))
    allr = []
    for n in names:
        o = analyze(n, verbose)
        parts = n.split('-')
        if len(parts) == 4:
            o['arm'], o['m'] = parts[1], parts[2]
        allr.append(o)
        print(json.dumps(o))
    if '--all' in args:
        json.dump(allr, open(f'{H}/results.json', 'w'), indent=1)
