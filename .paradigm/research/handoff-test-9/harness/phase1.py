#!/usr/bin/env python3
"""Phase 1 measures (Paradigm 9.0): what came back from each agent, read by the PRODUCT's parser.

usage: phase1.py --build <snapshot packages/paradigm> [--root <harness root>] [--out <dir>] <run> [<run> ...]

For every agent return of a run (every SubagentStop the harness hook logged, all phases) it gives
three readings of the same reply and says where they differ:

  in_situ   the row the product's own SubagentStop hook wrote during the run
            (<learning home>/machine/<project>/events/agent-runs.jsonl), joined on agent_id and attempt
  replay    the same hook payload handed again, after the run, to the build under test:
            `paradigm internal receipt-ingest --root <empty sandbox project> --input <payload>` with
            PARADIGM_RECEIPT_ASK=off, a scratch HOME and a scratch learning home; the row and the
            flag rows it writes there are the product's parse of that one message, with nothing of
            the run's state in the way. `receipt-ingest` has no parse-only mode, which is why a
            sandbox is used
  harness   receipt_parse.py, the stand-in kept as a cross-check only

It also reads, from the stream: the tool calls each agent made (MCP calls apart), the one question
the hook asked (the SubagentStop block), what the coordinator was shown (additionalContext of the
PostToolUse hook on Agent), and what the ask cost; and from the learning home: flags, note-use,
team-funnel and hook timings.

Nothing here is taken from what a model says it did. Home paths are written `~` in what is kept.
"""
import argparse
import difflib
import json
import os
import re
import shutil
import statistics
import subprocess
import sys
import tempfile

sys.dont_write_bytecode = True
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import record  # noqa: E402
from receipt_parse import parse_receipt  # noqa: E402

HOME = os.path.expanduser('~')
HEADER = re.compile(r'^\s*(?:[-*>#`\s]*)receipt\b', re.I)


def tilde(obj):
    return json.loads(json.dumps(obj).replace(HOME, '~').replace(HOME.replace('/', '-'), '-HOME'))


def find(base, name):
    out = []
    for d, _, files in os.walk(base):
        if name in files:
            out.append(os.path.join(d, name))
    return sorted(out)


def replay(build, payload, node):
    """The product's parse of one hook payload, in an empty sandbox. Returns (row, flag rows, note rows, exit status)."""
    box = tempfile.mkdtemp(prefix='p9-replay-')
    try:
        proj = os.path.join(box, 'proj')
        os.makedirs(os.path.join(proj, '.paradigm'))
        inp = os.path.join(box, 'payload.json')
        json.dump(payload, open(inp, 'w'))
        env = {'HOME': os.path.join(box, 'home'), 'PARADIGM_LEARNING_HOME': os.path.join(box, 'learn'),
               'PARADIGM_RECEIPT_ASK': 'off', 'PATH': f'{os.path.dirname(node)}:/usr/bin:/bin'}
        os.makedirs(env['HOME'])
        p = subprocess.run([node, os.path.join(build, 'dist/index.js'), 'internal', 'receipt-ingest', '--root', proj, '--input', inp],
                           cwd=proj, env=env, capture_output=True, text=True, stdin=subprocess.DEVNULL, timeout=60)
        rows = [r for f in find(box, 'agent-runs.jsonl') for r in record.jl(f)]
        flags = [r for f in find(box, 'flags.jsonl') for r in record.jl(f)]
        notes = [r for f in find(box, 'note-use.jsonl') for r in record.jl(f)]
        return (rows[-1] if rows else None), flags, notes, p.returncode
    finally:
        shutil.rmtree(box, ignore_errors=True)


def body_of(text):
    """The reply without its last RECEIPT block: the report itself."""
    lines = (text or '').splitlines()
    cut = None
    for i in range(len(lines) - 1, -1, -1):
        if HEADER.match(lines[i]) and len(lines[i].split()) <= 3:
            cut = i
            break
    body = lines if cut is None else lines[:cut]
    while body and body[-1].strip() in ('', '```', '---'):
        body.pop()
    return '\n'.join(body).strip()


def block_of(text):
    lines = (text or '').splitlines()
    for i in range(len(lines) - 1, -1, -1):
        if HEADER.match(lines[i]) and len(lines[i].split()) <= 3:
            return '\n'.join(lines[i:]).strip()
    return None


KIND = re.compile(r'^\s*(?:[-*>`\s]*)(blocker|flag)\s+\S+', re.I)


def lines_outside_block(text):
    """`blocker ...` and `flag ...` lines of a reply that sit before its last RECEIPT header or after that block's
    END: the parser reads between the two only, so these are written and not recorded. Form help lines are left out."""
    lines = (text or '').splitlines()
    start = None
    for i in range(len(lines) - 1, -1, -1):
        if HEADER.match(lines[i]) and len(lines[i].split()) <= 3:
            start = i
            break
    if start is None:
        return []
    end = next((i for i in range(start + 1, len(lines)) if re.match(r'^\s*[-*`\s]*end\.?[`*\s]*$', lines[i], re.I)), None)
    out = []
    for i, line in enumerate(lines):
        inside = start < i and (end is None or i < end)
        if not inside and KIND.match(line) and '<code>' not in line:
            out.append({'where': 'before the block' if i < start else 'after END', 'line': line.strip()[:200]})
    return out


def hook_out(ev):
    out = ev.get('output') or ev.get('stdout') or ''
    for chunk in [out] + out.strip().splitlines():
        try:
            data = json.loads(chunk)
            if isinstance(data, dict):
                return data
        except Exception:
            pass
    return None


def measure(run, build, node):
    setup = json.load(open(os.path.join(run, 'setup.json')))
    res = setup.get('resources_dir') or run
    rj, ins = record.build(run)
    events = record.read_stream(run)
    stops_log = record.jl(os.path.join(run, 'hooks', 'SubagentStop.jsonl'))
    session_ids = {h['stdin'].get('session_id') for h in record.jl(os.path.join(run, 'hooks', 'SessionStart.jsonl'))}

    def mine(rows):
        return [r for r in rows if r.get('session') in session_ids]

    learn = os.path.join(res, 'learn')
    runs_all = [r for f in find(learn, 'agent-runs.jsonl') for r in record.jl(f)]
    in_situ = mine(runs_all)
    run_ids = {r.get('run') for r in in_situ}
    flags = [r for f in find(learn, 'flags.jsonl') for r in record.jl(f) if r.get('run') in run_ids]
    note_use = [r for f in find(learn, 'note-use.jsonl') for r in record.jl(f) if r.get('run') in run_ids]
    funnel = mine([r for f in find(learn, 'team-funnel.jsonl') for r in record.jl(f)])

    # tool_use id of each Agent call -> agent, and each agent's calls
    agents, order = {}, []
    for e in events:
        if e.get('type') == 'system' and e.get('subtype') == 'task_started':
            agents[e.get('tool_use_id')] = {'agent_id': e.get('task_id'), 'agent_type': e.get('subagent_type'), 'phase': e['_phase'],
                                            'prompt': e.get('prompt'), 'background': e.get('is_backgrounded'),
                                            'calls': [], 'messages': [], 'usage_total': None}
            order.append(e.get('tool_use_id'))
        if e.get('type') == 'system' and e.get('subtype') == 'task_notification' and e.get('tool_use_id') in agents:
            agents[e['tool_use_id']]['usage_total'] = e.get('usage')
    by_call = {}
    main_calls = []
    for pos, e in enumerate(events):
        parent = e.get('parent_tool_use_id')
        if e.get('type') == 'assistant':
            msg = e.get('message') or {}
            for c in msg.get('content') or []:
                if c.get('type') == 'tool_use':
                    call = {'pos': pos, 'name': c['name'], 'input': c.get('input') or {}, 'result': None, 'is_error': None, 'phase': e['_phase']}
                    by_call[c['id']] = call
                    (agents[parent]['calls'] if parent in agents else main_calls).append(call)
            if parent in agents:
                a = agents[parent]
                u = msg.get('usage') or {}
                if not a['messages'] or a['messages'][-1]['id'] != msg.get('id'):
                    a['messages'].append({'id': msg.get('id'), 'pos': pos, 'chars': 0,
                                          'input_side_tokens': sum(u.get(k, 0) or 0 for k in ('input_tokens', 'cache_read_input_tokens', 'cache_creation_input_tokens'))})
                a['messages'][-1]['chars'] += sum(len(c.get('text') or '') for c in msg.get('content') or [] if c.get('type') == 'text')
        elif e.get('type') == 'user' and isinstance((e.get('message') or {}).get('content'), list):
            for c in e['message']['content']:
                if c.get('type') == 'tool_result' and c.get('tool_use_id') in by_call:
                    by_call[c['tool_use_id']]['result'] = record.text_of(c.get('content'))
                    by_call[c['tool_use_id']]['is_error'] = bool(c.get('is_error'))

    # the hook's question and what the coordinator was shown, in stream order
    asks, shown = [], []
    for pos, e in enumerate(events):
        if e.get('type') == 'system' and e.get('subtype') == 'hook_response':
            data = hook_out(e)
            if e.get('hook_event') == 'SubagentStop' and data and data.get('decision') == 'block':
                asks.append({'pos': pos, 'phase': e['_phase'], 'reason': data.get('reason')})
            ctx = ((data or {}).get('hookSpecificOutput') or {}).get('additionalContext')
            if ctx and 'harness-injected' not in ctx and (e.get('hook_name') or '').startswith('PostToolUse:Agent'):
                shown.append({'pos': pos, 'phase': e['_phase'], 'hook_name': e.get('hook_name'), 'additionalContext': ctx})
    sub_stop_hooks = sum(1 for e in events if e.get('type') == 'system' and e.get('subtype') == 'hook_started' and e.get('hook_event') == 'SubagentStop')

    out_agents = []
    for tu in order:
        a = agents[tu]
        stops = [h for h in stops_log if h['stdin'].get('agent_id') == a['agent_id']]
        rows = sorted([r for r in in_situ if r.get('agent_id') == a['agent_id']], key=lambda r: r.get('timestamp') or '')
        returns = []
        for i, h in enumerate(stops):
            d = h['stdin']
            text = d.get('last_assistant_message') or ''
            row = rows[i] if i < len(rows) else None
            rrow, rflags, rnotes, rc = replay(build, d, node)
            hp = parse_receipt(text)
            hcount = {s: sum(1 for x in hp['items'] if x['status'] == s) for s in ('done', 'na', 'notdone')}
            pr = (rrow or {}).get('receipt') or {}
            disagreements = []
            if rrow is None:
                disagreements.append('replay wrote no row')
            else:
                if row is not None:
                    for k in ('state', 'present', 'parsed', 'unparsed', 'ended', 'items', 'notes'):
                        if (row.get('receipt') or {}).get(k) != pr.get(k):
                            disagreements.append(f'in situ and replay differ on receipt.{k}: {(row.get("receipt") or {}).get(k)} / {pr.get(k)}')
                    for k in ('blockers', 'flags'):
                        if row.get(k) != rrow.get(k):
                            disagreements.append(f'in situ and replay differ on {k}: {row.get(k)} / {rrow.get(k)}')
                if bool(pr.get('present')) != bool(hp['present']):
                    disagreements.append(f"present: product {pr.get('present')}, harness {hp['present']}")
                if bool(pr.get('parsed')) != bool(hp['parses']):
                    disagreements.append(f"parsed: product {pr.get('parsed')}, harness {hp['parses']} (harness needs zero unparsed lines; the product needs one line with a status)")
                pi = pr.get('items') or {}
                if any(pi.get(s, 0) != hcount[s] for s in hcount):
                    disagreements.append(f"item statuses: product {{done {pi.get('done')}, na {pi.get('na')}, notdone {pi.get('notdone')}, unreported {pi.get('unreported')}}}, harness {hcount}")
                if pr.get('unparsed', 0) != len(hp['unparsed']):
                    disagreements.append(f"unparsed lines: product {pr.get('unparsed')}, harness {len(hp['unparsed'])} {hp['unparsed'][:3]}")
                if (rrow.get('blockers'), rrow.get('flags')) != (len(hp['blockers']), len(hp['flags'])):
                    disagreements.append(f"blockers/flags: product {rrow.get('blockers')}/{rrow.get('flags')}, harness {len(hp['blockers'])}/{len(hp['flags'])}")
            returns.append({
                'attempt': i + 1, 'phase': h.get('_phase'), 'model': d.get('model'), 'stop_hook_active': d.get('stop_hook_active'),
                'chars': len(text), 'body_chars': len(body_of(text)), 'receipt_block': block_of(text),
                'flag_or_blocker_lines_outside_block': lines_outside_block(text),
                'in_situ': row, 'replay': rrow, 'replay_flags': rflags, 'replay_notes': rnotes, 'replay_exit': rc,
                'harness_parse': {k: hp[k] for k in ('present', 'parses', 'has_end', 'id', 'unparsed')} | {'items': hcount, 'blockers': hp['blockers'], 'flags': hp['flags']},
                'disagreements': disagreements, 'final_message': text})
        ask = None
        if len(returns) >= 2:
            first, second = returns[0], returns[1]
            b1, b2 = body_of(first['final_message']), body_of(second['final_message'])
            ratio = difflib.SequenceMatcher(None, b1, b2, autojunk=False).ratio() if b1 and b2 else 0.0
            first_stop_pos = next((x['pos'] for x in asks if x['phase'] == a['phase'] and x['pos'] > (a['messages'][0]['pos'] if a['messages'] else 0)), None)
            extra = [m for m in a['messages'] if first_stop_pos is not None and m['pos'] > first_stop_pos]
            ask = {'first_body_chars': len(b1), 'second_body_chars': len(b2), 'body_similarity': round(ratio, 3),
                   'second_body_over_first': round(len(b2) / len(b1), 2) if b1 else None,
                   'extra_assistant_messages': len(extra), 'extra_tool_calls': sum(1 for c in a['calls'] if first_stop_pos is not None and c['pos'] > first_stop_pos),
                   'extra_input_side_tokens': sum(m['input_side_tokens'] for m in extra),
                   'extra_output_chars': sum(m['chars'] for m in extra),
                   'extra_output_tokens_estimated_from_chars': round(sum(m['chars'] for m in extra) / 3.6)}
        mcp = [c for c in a['calls'] if c['name'].startswith('mcp__')]
        out_agents.append({
            'agent_id': a['agent_id'], 'agent_type': a['agent_type'], 'phase': a['phase'], 'prompt': a['prompt'], 'background': a['background'],
            'tool_calls': [c['name'] for c in a['calls']],
            'mcp_calls': [{'tool': c['name'], 'input': json.dumps(c['input'])[:240], 'is_error': c['is_error'], 'result_head': (c['result'] or '')[:300]} for c in mcp],
            'calls_with_error': [{'tool': c['name'], 'input': json.dumps(c['input'])[:200], 'result_head': (c['result'] or '')[:300]} for c in a['calls'] if c['is_error']],
            'usage_total': a['usage_total'], 'returns': returns, 'ask': ask})

    task = rj.get('task_turn') or {}
    timings = [r for f in find(learn, 'hook-timings.jsonl') for r in record.jl(f) if r.get('ev') == 'end']
    main_task = [c for c in main_calls if c['phase'] == 'task']
    task_results = [e for e in events if e.get('type') == 'result' and e['_phase'] == 'task']
    m = {'run': setup['name'], 'verdict': rj['verdict'], 'void_reasons': rj['void_reasons'], 'arm': setup['arm'],
         'model': rj['model']['session_init'] or setup['model'], 'delegate': setup['options']['delegate'],
         'delegate_style': setup['options'].get('delegate_style'), 'task': setup['task'], 'reuse_run': setup.get('reuse_run'),
         'build_note': setup.get('build_note'), 'claude_code': rj['claude_code']['version_in_stream'],
         'cli_version': setup['paradigm'].get('cli_version_reported'), 'plugin_tree': setup['paradigm'].get('plugin_tree_sha256_16'),
         'instruction_record': {'hook_logged_project_claude_md': ins['b_instructions_loaded_hook']['project_claude_md_logged'],
                                'files_logged': [l['file_path'] for l in ins['b_instructions_loaded_hook']['lines']],
                                'main_quotes_token': ins['c_fixed_question']['main']['quotes_token'],
                                'subagent_quotes_token': ins['c_fixed_question']['subagent']['quotes_token'],
                                'subagent_stops_in_probe': ins['c_fixed_question']['subagent'].get('stops_in_probe')},
         'agents': out_agents, 'strip_receipt_form': setup['options'].get('strip_receipt_form'),
         'main_task_calls': [{'tool': c['name'], 'input': json.dumps(c['input'])[:1500], 'is_error': c['is_error'], 'result_head': (c['result'] or '')[:300]} for c in main_task],
         'main_task_final': (task_results[-1].get('result') or '') if task_results else None,
         'asks': [{'phase': x['phase'], 'reason': x['reason']} for x in asks],
         'coordinator_shown': shown, 'subagent_stop_hook_starts_in_stream': sub_stop_hooks,
         'product_rows': {'agent_runs': in_situ, 'flags': flags, 'note_use': note_use, 'team_funnel': funnel},
         'hook_timings_ms': {h: [r['ms'] for r in timings if r.get('hook') == h] for h in sorted({r.get('hook') for r in timings})},
         'hook_outcomes_not_ok': [r for r in timings if r.get('outcome') != 'ok'],
         'permission_denials': [d.get('tool_name') for d in task.get('permission_denials') or []],
         'tokens_task': sum(sum(v.get(x, 0) or 0 for x in ('inputTokens', 'outputTokens', 'cacheReadInputTokens', 'cacheCreationInputTokens'))
                            for v in (task.get('model_usage') or {}).values()) or None,
         'cost_task_usd': task.get('total_cost_usd'), 'cost_run_usd': rj.get('cost_usd_reported_last'),
         'turns_task': task.get('num_turns'), 'wall_task_s': round(task['duration_ms'] / 1000, 1) if task.get('duration_ms') else None}
    return m, rj, ins


def tier(model):
    return next((t for t in ('haiku', 'sonnet', 'opus') if t in (model or '')), model or '-')


def stat(vals):
    return '-' if not vals else f'{statistics.median(vals):.0f} / {max(vals)} (n={len(vals)})'


def tables(ms):
    out = []
    ok = [m for m in ms if m['verdict'] == 'ok']
    out.append(f"Runs read: {len(ms)}. Counted: {len(ok)}. VOID: {sum(1 for m in ms if m['verdict'] == 'void')}. Failed: {sum(1 for m in ms if m['verdict'] == 'failed')}.\n")
    out.append('### Receipts by tier, task turn, counted runs (the product\'s parser)\n')
    out.append('| Tier | Agent returns | Receipt on the first reply | Parsed on the first reply | Asked once | Receipt after the ask | Parsed after the ask | Parsed in the end | Unparsed lines (total) | Items done / na / notdone / unreported | Blocker lines | Flag lines | Credit recorded | Product and harness parser disagree |')
    out.append('|---|---|---|---|---|---|---|---|---|---|---|---|---|---|')
    by = {}
    for m in ok:
        for a in m['agents']:
            if a['phase'] == 'task' and a['returns']:
                by.setdefault(tier(a['returns'][0]['model']), []).append((m, a))
    for t, xs in sorted(by.items()):
        def rec(a, i):
            r = a['returns'][i] if len(a['returns']) > i else None
            return ((r or {}).get('in_situ') or (r or {}).get('replay') or {}).get('receipt') or {}
        last = [(a['returns'][-1].get('in_situ') or a['returns'][-1].get('replay') or {}) for _, a in xs]
        items = {s: sum((r.get('receipt') or {}).get('items', {}).get(s, 0) for r in last) for s in ('done', 'na', 'notdone', 'unreported')}
        asked = [a for _, a in xs if len(a['returns']) > 1]
        # the first delegation row of a run's session is the task turn's (the probe turn adds a second)
        def first_credit(m):
            fr = [f for f in m['product_rows']['team_funnel'] if f.get('type') == 'delegation']
            return bool(fr and fr[0].get('credited'))
        credited = sum(1 for m, a in xs if first_credit(m))
        out.append(f"| {t} | {len(xs)} | {sum(1 for _, a in xs if rec(a, 0).get('present'))} | {sum(1 for _, a in xs if rec(a, 0).get('parsed'))} | {len(asked)} | "
                   f"{sum(1 for a in asked if rec(a, 1).get('present'))} of {len(asked)} | {sum(1 for a in asked if rec(a, 1).get('parsed'))} of {len(asked)} | "
                   f"{sum(1 for r in last if (r.get('receipt') or {}).get('parsed'))} | {sum((r.get('receipt') or {}).get('unparsed', 0) for r in last)} | "
                   f"{items['done']} / {items['na']} / {items['notdone']} / {items['unreported']} | {sum(r.get('blockers', 0) for r in last)} | {sum(r.get('flags', 0) for r in last)} | "
                   f"{credited} of {len(xs)} | {sum(1 for _, a in xs if any(r['disagreements'] for r in a['returns']))} |")
    out.append('\n### Per run, task turn\n')
    out.append('| Run | Verdict | Arm | Tier | Agent | Returns | First reply: receipt / parsed / unparsed lines | Asked | Second reply: receipt / parsed; body vs first (chars, similarity) | Items done/na/notdone | Blockers / flags | Funnel row | Extra messages, calls, input-side tokens of the ask | MCP tools the agent called | Tokens (task) | Cost (task / run) | Wall s |')
    out.append('|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|')
    for m in ms:
        ta = [a for a in m['agents'] if a['phase'] == 'task']
        if not ta:
            out.append(f"| {m['run']} | {m['verdict']} | {m['arm']} | {tier(m['model'])} | {m['delegate']} | 0 | - | - | - | - | - | - | - | - | {m['tokens_task']} | - | {m['wall_task_s']} |")
        for a in ta:
            r1 = a['returns'][0] if a['returns'] else None
            rc1 = ((r1 or {}).get('in_situ') or (r1 or {}).get('replay') or {}).get('receipt') or {}
            r2 = a['returns'][1] if len(a['returns']) > 1 else None
            rc2 = ((r2 or {}).get('in_situ') or (r2 or {}).get('replay') or {}).get('receipt') or {}
            last = (a['returns'][-1].get('in_situ') or a['returns'][-1].get('replay') or {}) if a['returns'] else {}
            it = (last.get('receipt') or {}).get('items') or {}
            fr = [f for f in m['product_rows']['team_funnel'] if f.get('type') == 'delegation']
            ask = a['ask']
            tools = sorted({c['tool'].split('__')[-1] for c in a['mcp_calls']})
            cost = f"${m['cost_task_usd']:.4f} / ${m['cost_run_usd']:.4f}" if m['cost_task_usd'] is not None and m['cost_run_usd'] is not None else '-'
            out.append(f"| {m['run']} | {m['verdict']} | {m['arm']} | {tier(m['model'])} | {a['agent_type']} | {len(a['returns'])} | "
                       f"{'yes' if rc1.get('present') else 'no'} / {'yes' if rc1.get('parsed') else 'no'} / {rc1.get('unparsed', '-')} | {'yes' if r2 else 'no'} | "
                       + (f"{'yes' if rc2.get('present') else 'no'} / {'yes' if rc2.get('parsed') else 'no'}; {ask['second_body_chars']} vs {ask['first_body_chars']}, {ask['body_similarity']}" if r2 else '-')
                       + f" | {it.get('done', '-')}/{it.get('na', '-')}/{it.get('notdone', '-')} | {last.get('blockers', '-')} / {last.get('flags', '-')} | "
                       f"{(fr[0].get('receipt') + (' credited' if fr[0].get('credited') else ' not credited')) if fr else '-'} | "
                       + (f"{ask['extra_assistant_messages']}, {ask['extra_tool_calls']}, {ask['extra_input_side_tokens']:,}" if ask else '-')
                       + f" | {', '.join(tools) or 'none'} | {m['tokens_task']:,} | {cost} | {m['wall_task_s']} |")
    out.append('\n### Every blocker and flag line agents wrote in the task turn, and what the product recorded\n')
    out.append('| Run | Tier | Agent | Line as written | Where | Recorded as (code, target, severity) |\n|---|---|---|---|---|---|')
    for m in ms:
        for a in m['agents']:
            if a['phase'] != 'task' or not a['returns']:
                continue
            r = a['returns'][-1]
            rec = list(r['replay_flags'])
            for line in (r['receipt_block'] or '').splitlines()[1:]:
                if re.match(r'^\s*[-*`\s]*end\.?[`*\s]*$', line, re.I):
                    break
                if KIND.match(line):
                    f = rec.pop(0) if rec else None
                    out.append(f"| {m['run']} | {tier(r['model'])} | {a['agent_type']} | `{line.strip()[:110]}` | in the block | " + (f"{f['code']}, {f['target']}, {f['severity']}" if f else 'NOT RECORDED') + ' |')
            for x in r['flag_or_blocker_lines_outside_block']:
                out.append(f"| {m['run']} | {tier(r['model'])} | {a['agent_type']} | `{x['line'][:110]}` | {x['where']} | NOT RECORDED |")
    out.append('\n### Hook wall time from the product\'s own monitor rows (ms): median / max\n')
    allt = {}
    for m in ms:
        if m['reuse_run']:
            continue       # the ring is shared with the run it reuses
        for h, v in m['hook_timings_ms'].items():
            allt.setdefault(h, []).extend(v)
    out.append('| Hook | Median / max (n) |\n|---|---|')
    out += [f'| {h} | {stat(v)} |' for h, v in sorted(allt.items())]
    bad = [m for m in ms if m['verdict'] != 'ok']
    out.append('\n### VOID and failed runs\n\n| Run | Verdict | Reasons |\n|---|---|---|')
    out += [f"| {m['run']} | {m['verdict'].upper()} | {'; '.join(m['void_reasons'])} |" for m in bad] or ['| none | - | - |']
    out.append('\n### Instruction-file record, every run\n\n| Run | Hook logged the project CLAUDE.md | Files logged | Main quoted the token | Subagent quoted the token (stops in the probe) |\n|---|---|---|---|---|')
    for m in ms:
        ir = m['instruction_record']
        out.append(f"| {m['run']} | {ir['hook_logged_project_claude_md']} | {len(ir['files_logged'])} | {ir['main_quotes_token']} | {ir['subagent_quotes_token']} ({ir['subagent_stops_in_probe']}) |")
    return '\n'.join(out) + '\n'


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--root', default=os.environ.get('P9_ROOT', '~/Library/Caches/paradigm-harness-9'))
    ap.add_argument('--build', required=True, help='the built packages/paradigm whose parser is used for the replay')
    ap.add_argument('--out')
    ap.add_argument('runs', nargs='+')
    a = ap.parse_args()
    node = shutil.which('node') or '/opt/homebrew/bin/node'
    build = os.path.realpath(os.path.expanduser(a.build))
    runs_dir = os.path.join(os.path.realpath(os.path.expanduser(a.root)), 'runs')
    triples = [measure(os.path.join(runs_dir, n), build, node) for n in a.runs]
    ms = tilde([t[0] for t in triples])
    text = tables(ms)
    print(text)
    if a.out:
        os.makedirs(a.out, exist_ok=True)
        for m in ms:
            d = os.path.join(a.out, m['run'])
            os.makedirs(d, exist_ok=True)
            json.dump(m, open(os.path.join(d, 'phase1.json'), 'w'), indent=1)
        for m, rj, ins in triples:
            d = os.path.join(a.out, m['run'])
            json.dump(tilde(rj), open(os.path.join(d, 'run.json'), 'w'), indent=1)
            json.dump(tilde(ins), open(os.path.join(d, 'instructions.json'), 'w'), indent=1)
        open(os.path.join(a.out, 'summary.md'), 'w').write(text)


if __name__ == '__main__':
    main()
