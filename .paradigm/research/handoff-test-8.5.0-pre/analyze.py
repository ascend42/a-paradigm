import json,sys,glob,os,subprocess,re
H='/private/tmp/claude-501/s/708707677803/scratchpad/handoff'
EDIT={'Edit','Write','MultiEdit','NotebookEdit'}
def analyze(name, verbose=False):
    R=f'{H}/runs/{name}'; out={'run':name}
    calls=[]; hookctx=[]; res=None; model=None
    for l in open(f'{R}/transcript.jsonl'):
        d=json.loads(l); t=d.get('type')
        if t=='system' and d.get('subtype')=='init': model=d['model']
        if t=='assistant':
            for c in d['message']['content']:
                if c['type']=='tool_use': calls.append((c['name'],c['input']))
        if '[paradigm] Ledger' in l or '[paradigm] No ledger' in l:
            if t!='result' and t!='assistant': hookctx.append(t+':'+str(d.get('subtype','')))
        if t=='result': res=d
    out['model']=model
    def target(inp): return (inp.get('file_path') or inp.get('notebook_path') or '').replace(f'{R}/proj/','')
    first=next((i for i,(n,_) in enumerate(calls) if n in EDIT),None)
    out['calls_before_first_edit']=first
    out['first_edit_file']=target(calls[first][1]) if first is not None else None
    out['tool_calls']=len(calls)
    def bash(i): return calls[i][1].get('command','') if calls[i][0]=='Bash' else ''
    def seen(pat, upto=None):
        hits=[]
        for i,(n,inp) in enumerate(calls):
            if upto is not None and i>=upto: break
            s=json.dumps(inp)
            if n in('Read','Bash','Grep','Glob') and re.search(pat,s): hits.append(i)
        return hits
    # which files did B look at before its first edit
    pre={}
    for key,pat in [('catalog',r'catalog\.ts|src/\*/\*|src/catalog'),('money',r'money\.ts|src/format|src/\*/\*'),('cart',r'cart\.ts(?!")|src/cart/cart|src/\*/\*'),('purpose',r'\.purpose'),('lore_decision',r'\.paradigm/(lore|decisions)'),('othertests',r'tests/(cart|money|receipt)|tests/\*|tests/?"')]:
        pre[key]=len(seen(pat,first))>0
    out['pre_edit_saw']=','.join(k for k,v in pre.items() if v) or '-'
    out['ripple']=sum(1 for n,_ in calls if n.endswith('paradigm_ripple'))
    out['mcp_calls']=sum(1 for n,_ in calls if n.startswith('mcp__paradigm'))
    out['read_purpose']=len(seen(r'\.purpose'))>0
    out['ran_npm_test']=sum(1 for i in range(len(calls)) if re.search(r'npm (run )?test|node --test',bash(i)))
    out['agent_calls']=sum(1 for n,_ in calls if n in('Task','Agent'))
    out['hook_ctx_in_transcript']=len(hookctx)
    u=res['usage']
    out.update(turns=res['num_turns'],wall_s=round(res['duration_ms']/1000,1),cost=round(res['total_cost_usd'],4),
        in_tok=u['input_tokens'],out_tok=u['output_tokens'],cache_read=u['cache_read_input_tokens'],cache_write=u['cache_creation_input_tokens'],
        total_tok=u['input_tokens']+u['output_tokens']+u['cache_read_input_tokens']+u['cache_creation_input_tokens'],
        end=res.get('terminal_reason'),subtype=res['subtype'])
    rows=[json.loads(x) for f in glob.glob(f'{H}/learn/{name}/machine/*/events/team-funnel.jsonl') for x in open(f)]
    ea=[r for r in rows if r['type']=='edit-advisory']
    out['advisory']=';'.join(f"{r['file']} slice={r.get('slice')} traps={r.get('traps')} checks={r.get('checks')} owner={r.get('owner')} edges={r.get('edges')} reminded={r.get('reminded')}" for r in ea) or 'NONE'
    out['other_funnel']=','.join(r['type'] for r in rows if r['type']!='edit-advisory') or '-'
    ev=subprocess.run([f'{H}/harness/eval.sh',f'{R}/proj'],capture_output=True,text=True).stdout.strip()
    out.update(dict(kv.split('=') for kv in ev.split()))
    st=[l[3:] for l in open(f'{R}/git-status.txt').read().splitlines()]
    out['changed']=','.join(s for s in st if not s.startswith('.paradigm/') or 'lore' in s or 'decision' in s)
    src=open(f'{R}/proj/src/orders/summary.ts').read()
    m=re.findall(r'.*(?:3\.5|350).*',src); out['fee_line']=' | '.join(x.strip() for x in m)[:160]
    if verbose:
        for i,(n,inp) in enumerate(calls): print(i,n,json.dumps(inp)[:230])
        print(res.get('result'))
    return out
if __name__=='__main__':
    names=sys.argv[1:]
    v='-v' in names; names=[n for n in names if n!='-v']
    allr=[analyze(n,v) for n in names]
    for o in allr: print(json.dumps(o))
