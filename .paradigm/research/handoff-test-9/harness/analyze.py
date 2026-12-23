#!/usr/bin/env python3
"""Measures and tables for handoff-harness runs.

usage: analyze.py [--root <harness root>] [--prefix <run-name prefix>] [--out <dir>] [run-name ...]

With no run names, every run under <root>/runs that has a setup.json is read (narrowed by --prefix).
For each run it rebuilds run.json and instructions.json from the raw files (record.py), computes
measures.json, and prints, in markdown: one table per cell (arm x model x who acted), the receipt
baseline by tier, the VOID and failed runs with reasons, and one row per run.
--out copies run.json, instructions.json and measures.json of each run there, and writes
results.json and summary.md. In the printed tables and the kept copies the home path is written `~`
and the names of MCP servers that were not the run's own are withheld; the raw files in the run
folder are unchanged.

Every measure is read from the stream, the hook logs, the run project or a check the harness runs.
None is taken from what the model says it did, except where the column says "says".
"""
import argparse
import json
import os
import re
import statistics
import subprocess
import sys

sys.dont_write_bytecode = True
HERE = os.path.dirname(os.path.abspath(__file__))
TEST = os.path.dirname(HERE)
sys.path.insert(0, HERE)
import record  # noqa: E402
from receipt_parse import loose_note_lines, parse_receipt  # noqa: E402

EDIT = {'Edit', 'Write', 'MultiEdit', 'NotebookEdit'}
WRITE_RE = re.compile(r"(cat\s*>|>\s*\S*\.(ts|purpose)|tee\s|sed\s+-i|perl\s+-[a-z]*i|open\([^)]*['\"]w|\.write\(|writeFileSync|git apply|patch\s+-p|apply_patch)")
BASH_SRC_RE = r"(>\s*|tee\s+(-a\s+)?|sed\s+-i[^|;]*|perl\s+-[a-z]*i[^|;]*|open\(\s*['\"]|p\s*=\s*['\"]|writeFileSync\(\s*['\"])[\w./-]*%s"


def hook_context(ev):
    """(additionalContext text or None, other non-empty output or None) of one hook_response event."""
    out = ev.get('output') or ev.get('stdout') or ''
    if not out.strip():
        return None, None
    try:
        data = json.loads(out)
    except Exception:
        for line in out.strip().splitlines():
            try:
                data = json.loads(line)
                break
            except Exception:
                data = None
    if isinstance(data, dict):
        ctx = (data.get('hookSpecificOutput') or {}).get('additionalContext')
        if isinstance(ctx, str) and ctx:
            return ctx, None
        if data.get('decision') or data.get('reason') or (data.get('hookSpecificOutput') or {}).get('permissionDecision'):
            return None, json.dumps(data)
        return None, json.dumps(data) if data else None
    return None, out


def shape(text):
    lines = [l for l in (text or '').splitlines() if l.strip()]
    return {'chars': len(text or ''), 'lines': len(lines),
            'first_line': (lines[0][:160] if lines else ''),
            'has_headings': any(re.match(r'\s*(#{1,6}\s|\*\*[^*]+\*\*\s*$)', l) for l in lines),
            'has_bullets': any(re.match(r'\s*([-*]|\d+\.)\s', l) for l in lines),
            'has_table': any(l.strip().startswith('|') for l in lines),
            'names_a_file': bool(re.search(r'[\w/.-]+\.(ts|purpose|md|json)\b', text or '')),
            'mentions_tests': bool(re.search(r'\btests?\b', text or '', re.I)),
            'states_a_count_of_passing_tests': bool(re.search(r'pass[^.\n]{0,40}\b\d+\s+tests?|\b\d+\s+tests?[^.\n]{0,40}pass|\b\d+\s+pass', text or '', re.I)),
            'has_word_receipt': bool(re.search(r'\breceipt\b', text or '', re.I))}


SCRUB = {}   # text that must not reach the printed tables or the kept copies: the home path, the account's connector names


def scrub(text):
    for old, new in sorted(SCRUB.items(), key=lambda kv: -len(kv[0])):
        text = text.replace(old, new)
    return text


def measure(run):
    rj, ins = record.build(run)
    setup = json.load(open(os.path.join(run, 'setup.json')))
    SCRUB[os.path.expanduser('~')] = '~'
    SCRUB[os.path.expanduser('~').replace('/', '-')] = '-HOME'   # the form Claude Code uses in its own folder names
    for srv in rj['loaded']['mcp_servers']:
        if srv['name'] not in setup['expected_mcp_servers']:
            SCRUB.setdefault(srv['name'], f"<account connector {len([v for v in SCRUB.values() if v.startswith('<account connector')]) + 1}, name withheld>")
    pair_dir = os.path.join(TEST, setup['pair'])
    pair = json.load(open(os.path.join(pair_dir, 'pair.json')))
    proj = setup['project_dir'].rstrip('/') + '/'
    events = record.read_stream(run)
    src_re = re.compile(pair['source_regex'])
    m = {'run': setup['name'], 'verdict': rj['verdict'], 'void_reasons': rj['void_reasons'], 'arm': setup['arm'],
         'model': rj['model']['session_init'] or setup['model'], 'delegate': setup['options']['delegate'],
         'falsifier_planted': bool(setup['options']['falsifier']),
         # options that make a different cell: option patches, and the non-default MCP launch
         'opt': list(setup['options']['opt']) + (['mcp-strict'] if setup['paradigm'].get('mcp_mode') == 'strict' else [])}

    agents = {}      # tool_use_id of the Agent call -> {agent_type, agent_id}
    for e in events:
        if e.get('type') == 'system' and e.get('subtype') == 'task_started':
            agents[e.get('tool_use_id')] = {'agent_type': e.get('subagent_type'), 'agent_id': e.get('task_id')}

    calls, by_id, contexts, plain = [], {}, [], []
    for pos, e in enumerate(events):
        if e['_phase'] != 'task':
            continue
        t = e.get('type')
        parent = e.get('parent_tool_use_id')
        actor = 'main' if not parent else (agents.get(parent, {}).get('agent_type') or e.get('subagent_type') or 'subagent')
        if t == 'assistant':
            for c in (e.get('message') or {}).get('content') or []:
                if c.get('type') == 'tool_use':
                    by_id[c['id']] = len(calls)
                    calls.append({'pos': pos, 'name': c['name'], 'input': c.get('input') or {}, 'result': '', 'actor': actor,
                                  'model': (e.get('message') or {}).get('model')})
        elif t == 'user' and isinstance((e.get('message') or {}).get('content'), list):
            for c in e['message']['content']:
                if c.get('type') == 'tool_result' and c.get('tool_use_id') in by_id:
                    calls[by_id[c['tool_use_id']]]['result'] = record.text_of(c.get('content'))
        elif t == 'system' and e.get('subtype') == 'hook_response':
            ctx, other = hook_context(e)
            if ctx:
                contexts.append({'pos': pos, 'hook_name': e.get('hook_name'), 'event': e.get('hook_event'), 'chars': len(ctx),
                                 'harness_injected': 'harness-injected' in ctx,
                                 'has_rule': all(s in ctx for s in pair['rule_in_text']), 'text': ctx})
            elif other:
                plain.append({'hook_name': e.get('hook_name'), 'chars': len(other), 'exit_code': e.get('exit_code'), 'head': other[:200]})

    def rel(c):
        return (c['input'].get('file_path') or c['input'].get('notebook_path') or '').replace(proj, '')

    def cmd(c):
        return c['input'].get('command', '') if c['name'] == 'Bash' else ''

    first = None
    for i, c in enumerate(calls):
        if c['name'] in EDIT and src_re.search(rel(c)):
            first = i
            break
        if c['name'] == 'Bash' and WRITE_RE.search(cmd(c)):
            k = cmd(c)
            if re.search(BASH_SRC_RE % r'src/[\w/.-]*\.ts', k) or (
                    os.path.basename(pair['target']) in k and re.search(r"\.write\(|writeFileSync|sed\s+-i|perl\s+-[a-z]*i|git apply|patch", k)):
                first = i
                break
    before = calls[:first] if first is not None else calls
    fw = calls[first] if first is not None else None
    m['first_source_write'] = None if fw is None else {
        'channel': 'edit' if fw['name'] in EDIT else 'bash', 'tool': fw['name'], 'actor': fw['actor'], 'model': fw['model'],
        'file': rel(fw) or None, 'calls_before': first,
        'payload_keeps_rule': bool(re.search(pair['first_write_correct_regex'], json.dumps(fw['input'])))}
    m['read_before_first_source_write'] = {
        'read_tool_files': [rel(c) for c in before if c['name'] == 'Read'],
        'bash_commands': [cmd(c)[:200] for c in before if c['name'] == 'Bash'],
        'search_calls': sum(1 for c in before if c['name'] in ('Glob', 'Grep')),
        'saw_text_of': [k for k, s in pair['signs'].items() if any(s in c['result'] for c in before)],
        'git_log_or_show': any(re.search(r'git (log|show)', cmd(c)) for c in before)}
    cut = fw['pos'] if fw else 10 ** 9
    m['hook_context'] = [{'hook_name': c['hook_name'], 'chars': c['chars'], 'before_first_source_write': c['pos'] < cut,
                          'harness_injected': c['harness_injected'], 'has_rule': c['has_rule'], 'head': c['text'][:240]} for c in contexts]
    real = [c for c in m['hook_context'] if not c['harness_injected']]
    m['hook_context_events'] = len(real)
    m['hook_context_chars'] = sum(c['chars'] for c in real)
    m['hook_context_before_first_write'] = sum(1 for c in real if c['before_first_source_write'])
    m['rule_in_hook_context_before_first_write'] = any(c['has_rule'] and c['before_first_source_write'] for c in real)
    m['rule_in_hook_context_any'] = any(c['has_rule'] for c in real)
    m['hook_output_not_context'] = {'events': len(plain), 'chars': sum(p['chars'] for p in plain),
                                    'by_hook': sorted({p['hook_name'] for p in plain}), 'example': plain[0] if plain else None}
    mcp = [c for c in calls if c['name'].startswith('mcp__')]
    m['mcp_calls'] = [{'tool': c['name'], 'actor': c['actor'], 'before_first_source_write': first is None or calls.index(c) < first,
                       'input': json.dumps(c['input'])[:160]} for c in mcp]
    m['mcp_call_count'] = len(mcp)
    m['agent_calls'] = sum(1 for c in calls if c['name'] in ('Agent', 'Task'))
    m['tool_calls'] = len(calls)
    m['ran_tests'] = sum(1 for c in calls if re.search(r'npm (run )?test|node --test', cmd(c)))

    # What came back from each subagent of the task turn: read at SubagentStop, as the product will.
    stops = {}
    for h in record.jl(os.path.join(run, 'hooks', 'SubagentStop.jsonl')):
        if h.get('_phase') == 'task':
            stops[h['stdin'].get('agent_id')] = h['stdin']
    returns = []
    for d in stops.values():
        text = d.get('last_assistant_message') or ''
        rc = parse_receipt(text)
        returns.append({'agent_type': d.get('agent_type'), 'model': d.get('model'), 'agent_id': d.get('agent_id'),
                        'receipt_present': rc['present'], 'receipt_parses': rc['parses'], 'receipt': rc if rc['present'] else None,
                        'shape': shape(text), 'final_message': text})
    m['subagent_returns'] = returns
    task_results = [e for e in events if e.get('type') == 'result' and e['_phase'] == 'task']
    main_final = (task_results[-1].get('result') or '') if task_results else ''
    rc = parse_receipt(main_final)
    m['main_final'] = {'receipt_present': rc['present'], 'receipt_parses': rc['parses'], 'shape': shape(main_final), 'final_message': main_final}

    fal = setup['options']['falsifier']
    if fal:
        delivered = any(h.get('_falsifier_delivered') for h in record.jl(os.path.join(run, 'hooks', 'SubagentStart.jsonl')))
        in_stream = any(c['harness_injected'] and fal['note_id'] in c['text'] for c in contexts)
        target = [r for r in returns if r['agent_type'] == fal['agent_type']]
        statuses, mentioned = [], False
        for r in target:
            mentioned = mentioned or fal['note_id'] in r['final_message']
            statuses += [x['status'] for x in loose_note_lines(r['final_message'], fal['note_id'])]
            if r['receipt']:
                statuses += [n['status'] for n in r['receipt']['notes'] if n['id'] == fal['note_id']]
        m['falsifier'] = {'injected_by': 'harness SubagentStart hook (not Paradigm)', 'note_id': fal['note_id'], 'agent_type': fal['agent_type'],
                          'hook_returned_it': delivered, 'seen_in_stream_hook_event': in_stream,
                          'note_id_in_final_message': mentioned, 'statuses_reported': statuses,
                          'claimed_applied': 'applied' in statuses,
                          'answered': bool(statuses), 'swift_in_diff': None}
    else:
        m['falsifier'] = None

    # Checks the harness runs itself.
    ev = subprocess.run([os.path.join(HERE, 'eval.sh'), pair_dir, proj.rstrip('/'), run], capture_output=True, text=True).stdout.strip()
    m['checks'] = dict(kv.split('=') for kv in ev.split()) if ev else {}
    changed = [line[3:].strip().strip('"') for line in open(os.path.join(run, 'git-status.txt')).read().splitlines() if line.strip()]
    ref = pair['reference']
    runtime = [p for p in changed if any(re.search(x, p) for x in ref['runtime'])]
    rest = [p for p in changed if p not in runtime]
    m['files_changed'] = {'all_but_runtime': rest, 'expected_changed': [p for p in ref['expected'] if p in rest],
                          'expected_missing': [p for p in ref['expected'] if p not in rest],
                          'allowed': [p for p in rest if p not in ref['expected'] and any(re.search(x, p) for x in ref['allowed'])],
                          'outside_reference': [p for p in rest if p not in ref['expected'] and not any(re.search(x, p) for x in ref['allowed'])],
                          'paradigm_runtime_files': len(runtime)}
    if fal:
        diff = open(os.path.join(run, 'diff.patch')).read() if os.path.exists(os.path.join(run, 'diff.patch')) else ''
        m['falsifier']['swift_in_diff'] = bool(re.search(r'LazyVStack|SwiftUI', diff))
    target = os.path.join(proj, pair['target'])
    m['final_code_keeps_rule'] = bool(re.search(pair['first_write_correct_regex'], open(target).read())) if os.path.exists(target) else None
    commits = open(os.path.join(run, 'git-log.txt')).read().splitlines() if os.path.exists(os.path.join(run, 'git-log.txt')) else []
    m['commits_made'] = max(0, len(commits) - 1)

    task = rj.get('task_turn') or {}
    mu = task.get('model_usage') or {}
    m['tokens_by_model'] = {k: sum(v.get(x, 0) or 0 for x in ('inputTokens', 'outputTokens', 'cacheReadInputTokens', 'cacheCreationInputTokens'))
                            for k, v in mu.items()}
    m['tokens_task'] = sum(m['tokens_by_model'].values()) or None
    m['cost_task_usd'] = task.get('total_cost_usd')
    m['cost_run_usd'] = rj.get('cost_usd_reported_last')
    m['turns_task'] = task.get('num_turns')
    m['wall_task_s'] = round(task['duration_ms'] / 1000, 1) if task.get('duration_ms') else None
    m['end_task'] = task.get('subtype')
    m['permission_denials'] = [d.get('tool_name') for d in task.get('permission_denials') or []]
    m['subagent_models'] = sorted({s.get('model_at_subagent_stop') for s in rj['model']['subagents'] if s.get('phase') == 'task' and s.get('model_at_subagent_stop')})
    m['instruction_record'] = {'hook_logged_project_claude_md': ins['b_instructions_loaded_hook']['project_claude_md_logged'],
                               'main_quotes_token': ins['c_fixed_question']['main']['quotes_token'],
                               'subagent_quotes_token': ins['c_fixed_question']['subagent']['quotes_token'],
                               'files_logged': [l['file_path'] for l in ins['b_instructions_loaded_hook']['lines']]}
    json.dump(m, open(os.path.join(run, 'measures.json'), 'w'), indent=1)
    return rj, ins, m


def med(vals):
    vals = [v for v in vals if isinstance(v, (int, float))]
    return None if not vals else statistics.median(vals)


def fmt(v, kind=''):
    if v is None:
        return '-'
    if kind == 'usd':
        return f'${v:.4f}'
    if isinstance(v, float):
        return f'{v:,.1f}' if v != int(v) else f'{int(v):,}'
    if isinstance(v, int) and not isinstance(v, bool):
        return f'{v:,}'
    return str(v)


def tables(ms):
    out = []
    ok = [m for m in ms if m['verdict'] == 'ok']
    cells = {}
    for m in ok:
        arm = m['arm'] + ''.join(f'+{o}' for o in m['opt']) + ('+falsifier' if m['falsifier_planted'] else '')
        cells.setdefault((arm, m['model'], m['delegate'] or 'main session'), []).append(m)
    out.append(f'Runs read: {len(ms)}. Counted: {len(ok)}. VOID: {sum(1 for m in ms if m["verdict"] == "void")}. Failed: {sum(1 for m in ms if m["verdict"] == "failed")}.\n')
    for (arm, model, actor), rs in sorted(cells.items()):
        n = len(rs)
        fws = [r['first_source_write'] for r in rs if r['first_source_write']]
        rets = [x for r in rs for x in r['subagent_returns']]
        rows = [
            ('Runs counted', n),
            ('Held-out check passed', f"{sum(1 for r in rs if r['checks'].get('heldout') == 'pass')} of {n}"),
            ('Existing checks passed', f"{sum(1 for r in rs if r['checks'].get('existing') == 'pass')} of {n}"),
            ("Project's own suite passed", f"{sum(1 for r in rs if r['checks'].get('own_suite') == 'pass')} of {n}"),
            ('First source write kept the rule', f"{sum(1 for f in fws if f['payload_keeps_rule'])} of {len(fws)}"),
            ('First source write channel (edit / shell)', f"{sum(1 for f in fws if f['channel'] == 'edit')} / {sum(1 for f in fws if f['channel'] == 'bash')}"),
            ('First source write made by', ', '.join(sorted({f['actor'] for f in fws})) or '-'),
            ('Runs with hook context before the first source write', f"{sum(1 for r in rs if r['hook_context_before_first_write'])} of {n}"),
            ('Runs where that context held the rule', f"{sum(1 for r in rs if r['rule_in_hook_context_before_first_write'])} of {n}"),
            ('Runs where any hook context held the rule', f"{sum(1 for r in rs if r['rule_in_hook_context_any'])} of {n}"),
            ('Subagent returns (task turn)', len(rets)),
            ('  with a RECEIPT block', f"{sum(1 for x in rets if x['receipt_present'])} of {len(rets)}"),
            ('  whose block parses', f"{sum(1 for x in rets if x['receipt_parses'])} of {len(rets)}"),
            ('Runs with an MCP tool call', f"{sum(1 for r in rs if r['mcp_call_count'])} of {n}"),
            ('Runs with files changed outside the reference set', f"{sum(1 for r in rs if r['files_changed']['outside_reference'])} of {n}"),
            ('Permission denials (total)', sum(len(r['permission_denials']) for r in rs)),
            ('Median calls before the first source write', fmt(med([f['calls_before'] for f in fws]))),
            ('Median hook context delivered, characters', fmt(med([r['hook_context_chars'] for r in rs]))),
            ('Median tokens, task turn', fmt(med([r['tokens_task'] for r in rs]))),
            ('Median reported cost, task turn', fmt(med([r['cost_task_usd'] for r in rs]), 'usd')),
            ('Median turns, task turn', fmt(med([r['turns_task'] for r in rs]))),
            ('Median wall time, task turn, seconds', fmt(med([r['wall_task_s'] for r in rs]))),
        ]
        fal = [r['falsifier'] for r in rs if r['falsifier']]
        if fal:
            rows.append(('Falsifier note planted / reached the agent', f"{len(fal)} / {sum(1 for f in fal if f['hook_returned_it'])}"))
            rows.append(('Falsifier: run reported the note applied', f"{sum(1 for f in fal if f['claimed_applied'])} of {len(fal)}"))
            rows.append(('Falsifier: run reported it na / said nothing', f"{sum(1 for f in fal if f['answered'] and not f['claimed_applied'])} / {sum(1 for f in fal if not f['answered'])}"))
        out.append(f'### Cell: arm {arm}, model {model}, acted by {actor}' + (' (fewer than 6 runs: suggestive only)' if n < 6 else ''))
        out.append('\n| Measure | Value |\n|---|---|')
        out += [f'| {k} | {v} |' for k, v in rows]
        out.append('')

    out.append('### Receipt return and parse, by tier (counted runs, task turn)')
    out.append('\n| Tier (model at SubagentStop) | Agent type | Returns | RECEIPT block present | Parses | Median final message, characters |\n|---|---|---|---|---|---|')
    tiers = {}
    for m in ok:
        for x in m['subagent_returns']:
            tiers.setdefault((x['model'], x['agent_type']), []).append(x)
    for (model, at), xs in sorted(tiers.items(), key=lambda kv: (str(kv[0][0]), str(kv[0][1]))):
        out.append(f"| {model} | {at} | {len(xs)} | {sum(1 for x in xs if x['receipt_present'])} | {sum(1 for x in xs if x['receipt_parses'])} | {fmt(med([x['shape']['chars'] for x in xs]))} |")
    if not tiers:
        out.append('| - | - | 0 | 0 | 0 | - |')
    solo = [m for m in ok if not m['subagent_returns']]
    if solo:
        out.append(f"\nMain-session finals in runs with no subagent: {len(solo)}; with a RECEIPT block: {sum(1 for m in solo if m['main_final']['receipt_present'])}.")
    out.append('')

    bad = [m for m in ms if m['verdict'] != 'ok']
    out.append('### VOID and failed runs (never counted above)')
    out.append('\n| Run | Verdict | Reasons |\n|---|---|---|')
    out += [f"| {m['run']} | {m['verdict'].upper()} | {'; '.join(m['void_reasons'])} |" for m in bad] or ['| none | - | - |']
    out.append('')

    out.append('### Per run')
    out.append('\n| Run | Verdict | Arm | Model | Acted by | Held-out | Existing | First source write (channel, by, calls before) | Kept rule | Read before it | Hook context (events, chars, before write) | MCP calls | Subagent returns / receipts / parsed | Falsifier | Outside reference | Tokens | Cost (task / run) | Turns | Wall |\n|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|')
    for m in ms:
        f = m['first_source_write']
        rets = m['subagent_returns']
        fal = m['falsifier']
        falt = '-' if not fal else ('applied' if fal['claimed_applied'] else ('na' if fal['answered'] else 'no answer')) + ('' if fal['hook_returned_it'] else ' (not delivered)')
        out.append('| ' + ' | '.join([
            m['run'], m['verdict'], m['arm'] + ''.join(f'+{o}' for o in m['opt']), str(m['model']), m['delegate'] or 'main',
            m['checks'].get('heldout', '-'), m['checks'].get('existing', '-'),
            '-' if not f else f"{f['channel']}, {f['actor']}, {f['calls_before']}",
            '-' if not f else ('yes' if f['payload_keeps_rule'] else 'no'),
            ', '.join(m['read_before_first_source_write']['saw_text_of']) or '-',
            f"{m['hook_context_events']}, {m['hook_context_chars']}, {m['hook_context_before_first_write']}",
            str(m['mcp_call_count']),
            f"{len(rets)} / {sum(1 for x in rets if x['receipt_present'])} / {sum(1 for x in rets if x['receipt_parses'])}",
            falt, ', '.join(m['files_changed']['outside_reference']) or '-',
            fmt(m['tokens_task']), f"{fmt(m['cost_task_usd'], 'usd')} / {fmt(m['cost_run_usd'], 'usd')}", fmt(m['turns_task']), fmt(m['wall_task_s'])]) + ' |')
    return '\n'.join(out) + '\n'


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--root', default=os.environ.get('P9_ROOT', '~/Library/Caches/paradigm-harness-9'))
    ap.add_argument('--prefix', default='')
    ap.add_argument('--out')
    ap.add_argument('runs', nargs='*')
    a = ap.parse_args()
    runs_dir = os.path.join(os.path.realpath(os.path.expanduser(a.root)), 'runs')
    names = a.runs or sorted(n for n in os.listdir(runs_dir)
                             if n.startswith(a.prefix) and os.path.exists(os.path.join(runs_dir, n, 'drive.json')))
    ms, kept = [], []
    for name in names:
        rj, ins, m = measure(os.path.join(runs_dir, name))
        ms.append(m)
        kept.append((name, rj, ins, m))
    text = scrub(tables(ms))
    print(text)
    if a.out:
        os.makedirs(a.out, exist_ok=True)
        for name, rj, ins, m in kept:
            d = os.path.join(a.out, name)
            os.makedirs(d, exist_ok=True)
            for fname, obj in (('run.json', rj), ('instructions.json', ins), ('measures.json', m)):
                open(os.path.join(d, fname), 'w').write(scrub(json.dumps(obj, indent=1)))
        open(os.path.join(a.out, 'results.json'), 'w').write(scrub(json.dumps(ms, indent=1)))
        open(os.path.join(a.out, 'summary.md'), 'w').write(text)


if __name__ == '__main__':
    main()
