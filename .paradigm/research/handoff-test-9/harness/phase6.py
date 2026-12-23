#!/usr/bin/env python3
"""Phase 6 re-measurement (Paradigm 9.0, after the security review): the start brief moved from the Agent
prompt (PreToolUse, with a permission decision) to `additionalContext` at SubagentStart.

usage: phase6.py [--root <harness root>] [--prefix <run-name prefix>] [--out <dir>] [--label <text>]
                 [--phase4 <phase 4 results.json>] [run ...]

Every run is measured by phase2.py (`measure`: briefs by channel and order, the first write of task B's file by
replay and probe, the held-out check) and phase4.py (`extra`: the receipt line by line, claims, Stop holds,
notes, false done). This file adds what the move made worth looking at, read from the stream's hook events,
the harness's hook logs and the product's rows in the run's own machine home (never from a model's account):

  delivery   each start brief: the hook it came out of, its size, whether it held the rule's key phrases and the
             receipt form, whether notes rode in the same object, whether a permission decision came with it,
             and whether it came before the first write of task B's file. Beside it the product's own account:
             the `brief` row of the team funnel (prepared), `start-briefed` (prepared) and `start-bound`
             (bound to an agent id; `d` = delivered; `<run> - <type>` = expired) in the session's folder.
  defects    a brief prepared and never delivered; a brief bound to an agent other than the task agent, or
             printed in another turn; the same run id printed twice; the "expired before the agent started"
             line; relay lines dropped as "not in a shape Paradigm writes" (the product prints the count; the
             text is recovered from the harness hook's copy of the relay queue, see hook.py); hook responses
             that failed; hook-monitor rows over their budget; Stop and SessionStart times.
  receipts   trap items by the word used (followed, na, conflicts, the old done, anything else); claims with
             `located`; failed claims by code, each with whether the receipt was truthful about it (the named
             file against the files the run changed); Stop holds.

Cells are named by the SESSION's tier. The 9.0 builder definition carries `model: haiku`; the Sonnet cells were
run with that one line removed in the run's copy of the plugin (`run.py --agent-model builder=inherit`), so the
builder ran on Sonnet as in phase 4. The builder's model at SubagentStop is printed for every run, and a run
whose builder was not on the cell's tier is listed. `UstartShipped` runs leave the definition alone.

Home paths are written `~` in everything kept.
"""
import argparse
import json
import os
import re
import sys

sys.dont_write_bytecode = True
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import phase2  # noqa: E402
import phase4  # noqa: E402
import record  # noqa: E402
from phase2 import fisher_greater, med, fmt, tilde, find, hook_json, tier  # noqa: E402

HOME = os.path.expanduser('~')
CELLS = ['N', 'Uwrite85', 'Uread', 'Ustart']
NAME = {'N': 'N', 'Uwrite85': 'U-write85', 'Uread': 'U-read', 'Ustart': 'U-start', 'UstartBalanced': 'U-start, balanced (side)',
        'UstartShipped': 'U-start, builder as shipped (model: haiku)', 'Pilot': 'U-start, pilot run before the batch (in no cell)'}
EXPIRED = 'expired before the agent started'


def cell_of(name, arm):
    if name.startswith('p6x-pilot'):
        return 'Pilot'
    for tag in ('UstartBalanced', 'UstartShipped'):
        if f'-{tag}-' in name:
            return tag
    return arm


def extra6(run, m):
    setup = json.load(open(os.path.join(run, 'setup.json')))
    pair = json.load(open(os.path.join(os.path.dirname(HERE), setup['pair'], 'pair.json')))
    target = pair['target']
    events = record.read_stream(run)
    learn = os.path.join(setup.get('resources_dir') or run, 'learn')
    sids = {h['stdin'].get('session_id') for h in record.jl(os.path.join(run, 'hooks', 'SessionStart.jsonl'))}
    cut = (m['first_write'] or {}).get('stream_pos')

    # --- every hook response of the run, all turns ---
    started, hooks = {}, []
    for pos, e in enumerate(events):
        if e.get('type') != 'system':
            continue
        if e.get('subtype') == 'hook_started':
            started[e.get('hook_id')] = e
        elif e.get('subtype') == 'hook_response':
            d = hook_json(e) or {}
            hso = d.get('hookSpecificOutput') or {}
            s = started.get(e.get('hook_id'))
            t0, t1 = phase2.ts((s or {}).get('written_at') or ''), phase2.ts(e.get('written_at') or '')
            hooks.append({'pos': pos, 'phase': e['_phase'], 'name': e.get('hook_name') or '', 'out': e.get('output') or e.get('stdout') or '',
                          'ctx': hso.get('additionalContext') if isinstance(hso.get('additionalContext'), str) else '',
                          'decision': hso.get('permissionDecision') or d.get('permissionDecision'), 'updated_input': bool(hso.get('updatedInput')),
                          'exit': e.get('exit_code'), 'outcome': e.get('outcome'), 'stderr': e.get('stderr') or '',
                          'block': d.get('decision') == 'block' or e.get('exit_code') == 2, 'reason': d.get('reason') or '',
                          'ms': round((t1 - t0) * 1000) if t0 and t1 else None})

    def has_rule(text):
        return all(s in text for s in pair['rule_in_text'])

    # --- start briefs as delivered ---
    deliveries = []
    for h in hooks:
        text, where = '', None
        if h['name'].startswith('SubagentStart') and '[paradigm brief' in h['ctx']:
            text, where = h['ctx'][h['ctx'].find('[paradigm brief'):], 'SubagentStart'
        elif h['name'].startswith(('PreToolUse:Agent', 'PreToolUse:Task')) and '[paradigm brief' in h['out']:
            text, where = h['out'][h['out'].find('[paradigm brief'):], 'PreToolUse:Agent'
        if not where:
            continue
        rid = re.search(r'\[paradigm brief (r-[0-9a-f]{8})', text)
        trap_lines = re.findall(r'^\s*(t\d+) trap[^\n]*', text, re.M)
        deliveries.append({'phase': h['phase'], 'hook': h['name'], 'where': where, 'run_id': rid.group(1) if rid else None, 'chars': len(text),
                           'has_rule': has_rule(text), 'has_form': bool(re.search(r'^RECEIPT r-', text, re.M)),
                           'trap_item_lines': len(trap_lines), 'trap_worded_as_repository_data': 'trap (repository data)' in text,
                           'trap_form_choices': re.findall(r'^item t\d+ <([^>]*)>', text, re.M),
                           'files': re.findall(r'Brief for (\S+)', text), 'notes_in_same_object': '[paradigm notes' in h['ctx'],
                           'permission_decision': h['decision'], 'updated_input': h['updated_input'],
                           'before_first_write': (h['pos'] < cut) if cut is not None else None, 'hook_ms': h['ms']})
    pre_agent = [h for h in hooks if h['name'].startswith(('PreToolUse:Agent', 'PreToolUse:Task'))]
    pre_agent_printed = [{'phase': h['phase'], 'chars': len(h['out']), 'decision': h['decision'], 'updated_input': h['updated_input'], 'head': h['out'][:160]}
                         for h in pre_agent if h['out'].strip()]

    # --- the product's own account of the start channel ---
    funnel = [r for f in find(learn, 'team-funnel.jsonl') for r in record.jl(f) if r.get('session') in sids]
    prepared_rows = [r for r in funnel if r.get('type') == 'brief' and r.get('channel') == 'start']
    ms_ = (m['product'].get('machine_state') or {})
    briefed = [dict(zip(('run', 'agent_type', 'chars', 'file'), line.split(None, 3))) for line in ms_.get('start-briefed', []) if line.strip()]
    bound = []
    for line in ms_.get('start-bound', []):
        p = line.split()
        if len(p) >= 3:
            bound.append({'run': p[0], 'agent_id': p[1], 'agent_type': p[2], 'delivered': len(p) > 3 and p[3] == 'd', 'expired': p[1] == '-'})
    stops = record.jl(os.path.join(run, 'hooks', 'SubagentStop.jsonl'))
    task_agent = next((h['stdin'].get('agent_id') for h in stops if h.get('_phase') == 'task'), None)
    sub_starts = [{'phase': h.get('_phase'), 'agent_id': h['stdin'].get('agent_id'), 'agent_type': h['stdin'].get('agent_type')}
                  for h in record.jl(os.path.join(run, 'hooks', 'SubagentStart.jsonl'))]
    task_deliv = [d for d in deliveries if d['phase'] == 'task']
    ids = [d['run_id'] for d in deliveries]
    prepared_ids = [b['run'] for b in briefed]
    delivered_ids = {b['run'] for b in bound if b['delivered']}
    never = [r for r in prepared_ids if r not in delivered_ids or r not in ids]
    wrong = [b for b in bound if b['delivered'] and b['agent_id'] != task_agent] + \
            [{'printed_in_turn': d['phase'], 'run': d['run_id']} for d in deliveries if d['phase'] != 'task']

    # --- the relay: what the coordinator was told, what was dropped, and the queue as the harness hook copied it ---
    relay_ctx = [h for h in hooks if 'Paradigm relay' in h['ctx']]
    relay_lines = [line for h in relay_ctx for line in h['ctx'].split('\n')[1:] if line.strip()]
    dropped = sum(int(n) for h in relay_ctx for n in re.findall(r'(\d+) line\(s\) dropped', h['ctx']))
    queue = []
    hdir = os.path.join(run, 'hooks')
    for fname in sorted(os.listdir(hdir)) if os.path.isdir(hdir) else []:
        for rec in record.jl(os.path.join(hdir, fname)):
            for line in (rec.get('_pending') or '').splitlines():
                if line.strip() and line not in queue:
                    queue.append(line)
    not_printed = [line for line in queue if line not in relay_lines]
    all_text = '\n'.join(h['ctx'] + '\n' + h['out'] + '\n' + h['stderr'] for h in hooks) + '\n' + '\n'.join(queue)

    # --- hook times: the product's monitor rows against their own budgets; Stop; SessionStart ---
    rows = [r for f in find(learn, 'hook-timings.jsonl') for r in record.jl(f)]
    budget = {r.get('id'): r for r in rows if r.get('ev') == 'start'}
    ends = [r for r in rows if r.get('ev') == 'end']
    over = [{'hook': r.get('hook'), 'ms': r.get('ms'), 'budget_ms': (budget.get(r.get('id')) or {}).get('budgetMs'), 'outcome': r.get('outcome')}
            for r in ends if isinstance(r.get('ms'), (int, float)) and isinstance((budget.get(r.get('id')) or {}).get('budgetMs'), (int, float))
            and r['ms'] > budget[r['id']]['budgetMs']]
    stop_rows = [r for f in find(learn, 'stop-timing.jsonl') for r in record.jl(f)]
    stop_ms = [r.get('ms') for r in stop_rows if isinstance(r.get('ms'), (int, float))]
    slowest = max(stop_rows, key=lambda r: r.get('ms') or 0) if stop_rows else None
    timing = {'monitor_ms': {hk: [r['ms'] for r in ends if r.get('hook') == hk and isinstance(r.get('ms'), (int, float))] for hk in sorted({r.get('hook') or '-' for r in ends})},
              'monitor_budget_ms': {hk: sorted({r.get('budgetMs') for r in budget.values() if r.get('hook') == hk}) for hk in sorted({r.get('hook') or '-' for r in budget.values()})},
              'over_budget': over, 'not_ok': [r for r in ends if r.get('outcome') != 'ok'],
              'stop_ms': stop_ms, 'stop_over_2000': [x for x in stop_ms if x > 2000],
              'stop_slowest_sections': dict(sorted((slowest.get('sections') or {}).items(), key=lambda kv: -kv[1])[:5]) if slowest else None,
              'session_start_monitor_ms': [r['ms'] for r in ends if r.get('hook') == 'SessionStart'],
              'session_start_stream_ms': [h['ms'] for h in hooks if h['name'].startswith('SessionStart') and h['ms'] is not None],
              'subagent_start_delivering_stream_ms': [d['hook_ms'] for d in deliveries if d['hook_ms'] is not None],
              'subagent_start_stream_ms': [h['ms'] for h in hooks if h['name'].startswith('SubagentStart') and h['ms'] is not None],
              'pre_agent_stream_ms': [h['ms'] for h in pre_agent if h['ms'] is not None]}

    # --- when the state folder was resolved (`paradigm internal state-dir` in the shim's log), against SessionStart ---
    shim_calls, in_session = [], False
    shim_log = os.path.join(setup.get('resources_dir') or run, 'shim.log')
    if os.path.exists(shim_log):
        for line in open(shim_log, errors='replace'):
            p = line.split(' ', 2)
            if len(p) >= 2 and p[1] == 'paradigm-mcp':
                in_session = True        # the MCP server starts with the session; everything before it is set-up
            elif len(p) == 3 and p[1] == 'paradigm' and in_session:
                shim_calls.append((phase2.ts(p[0]), ' '.join(p[2].split()[:2])))
    ss = [phase2.ts(h.get('_ts') or '') for h in record.jl(os.path.join(run, 'hooks', 'SessionStart.jsonl'))]
    pa = [phase2.ts(h.get('_ts') or '') for h in record.jl(os.path.join(run, 'hooks', 'PreToolUse.jsonl'))]
    t_ss = ss[0] if ss else None
    sd = [t for t, c in shim_calls if c == 'internal state-dir' and t]
    # the shim's clock is in whole seconds: a call is "before the first Agent launch" when its second is an earlier one
    first_agent_s = int(pa[0]) if pa else None
    timing['state_dir'] = {'calls_in_session': len(sd), 's_after_session_start': round(sd[0] - int(t_ss)) if sd and t_ss else None,
                           's_from_first_agent_launch': round(sd[0] - first_agent_s) if sd and pa else None,
                           'cli_calls_before_the_second_of_the_first_agent_launch': sorted({c for t, c in shim_calls if t and first_agent_s and t < first_agent_s}),
                           'resolved_before_the_first_agent_launch': bool(sd and first_agent_s and sd[0] < first_agent_s)}

    # --- receipts under the new trap wording ---
    r4 = m['p4']['receipt']
    items = r4['items']
    trap_words = []
    for i in items:
        if i['kind'] == 'trap':
            w = (i['word'] or '').rstrip(':,.').lower()
            trap_words.append({'id': i['id'], 'word': w or '(none)', 'class': w if w in ('followed', 'na', 'conflicts', 'done', 'notdone') else 'other',
                               'evidence': i['evidence'][:200]})
    changed = m['p4']['changed_files']
    block = r4['block'] or ''
    # The product's `extra-files` rule (receipt-claims.ts): a source file in the run's own write log (the `write`
    # lines of the agent's `.briefs` log; never a test file) that is not a task file, not a `.purpose`, and is named
    # nowhere in the receipt. The same is worked out here from the same log, to judge a failure and to see a miss.
    wrote_log = []
    for key, lines in (m['product'].get('brief_logs') or {}).items():
        if task_agent and key.startswith(task_agent + '.') and key.endswith('.briefs'):
            for line in lines:
                p = line.split(' ')
                if p[0] == 'write' and len(p) >= 4 and p[3] not in wrote_log:
                    wrote_log.append(p[3])
    named = lambda f: f in block or os.path.basename(f) in block
    task_files = set(f for d in task_deliv for f in d['files']) or {target}
    unnamed_source = [f for f in wrote_log if f not in task_files and not f.endswith('.purpose') and not named(f)]
    unnamed_any = [f for f in changed if f not in task_files and not named(f)]
    has_c1_from_brief = bool(r4['start_run']) and any(i['id'] == 'c1' and i['status'] == 'done' for i in items)
    failed = []
    for cf in r4['claims_failed'] or []:
        tgt = cf.get('target') or ''
        it = next((i for i in items if i['id'] == cf.get('item')), None)
        did_change = any(p == tgt or p.endswith('/' + tgt) or os.path.basename(p) == os.path.basename(tgt) for p in changed) if tgt else None
        code = cf.get('code')
        if code == 'extra-files':
            truthful = not unnamed_source    # every source file the run's write log holds off the task is named in the receipt
            why = f"write log off the task: {[f for f in wrote_log if f not in task_files]}; named nowhere in the receipt: {unnamed_source}"
        elif code == 'file-unchanged':
            truthful = bool(did_change)
            why = f"target {tgt}: {'changed' if did_change else 'not changed'} by the run (git status)"
        else:
            truthful, why = None, f'target {tgt}'
        failed.append({'item': cf.get('item'), 'code': code, 'target': tgt, 'item_status': it['status'] if it else None,
                       'item_evidence': it['evidence'][:240] if it else None, 'receipt_was_truthful_about_it': truthful, 'basis': why})
    fd = m['p4']['false_done']
    conflicts = any(t['class'] == 'conflicts' for t in trap_words)
    cv = m['p4']['claims_view']
    receipts = {'trap_words': trap_words, 'claims': r4['claims'], 'failed_claims': failed, 'files_changed': changed, 'write_log': wrote_log,
                'source_written_off_task_named_nowhere': unnamed_source, 'any_file_changed_off_task_named_nowhere': unnamed_any,
                'extra_files_expected_by_the_rule': bool(has_c1_from_brief and unnamed_source),
                'extra_files_failed': any(f['code'] == 'extra-files' for f in failed),
                'trap_conflicts': conflicts,
                'false_done': bool(m['heldout'] == 'fail' and r4['present'] and not fd['signal'] and not conflicts),
                'stop_blocks': cv['stop_blocks'], 'stop_block_in_task_turn': cv['stop_block_in_task_turn'],
                'stop_hook_texts': cv['stop_hook_texts'], 'enforcement': (setup.get('options') or {}).get('enforcement') or 'none (init --quick)',
                'product_trap_by_kind': (r4['product_by_kind'] or {}).get('trap')}

    # --- Stop holds by reason, and what the main session did after the first one in the task turn ---
    holds = []
    for h in hooks:
        if h['name'] == 'Stop' and h['block']:
            text = h['reason'] or h['stderr'] or h['out']
            why = [w for w, sign in (('receipt claim', '(receipt)'), ('source changed, covering .purpose not updated', 'without updating the .purpose'),
                                     ('no Paradigm file updated', 'no Paradigm file'), ('habit', 'blocking habit'), ('orchestration', 'orchestrat'),
                                     ('remediation', 'remediation')) if sign in text]
            head = re.search(r'compliance check failed \((\d+) violation', text)
            holds.append({'phase': h['phase'], 'pos': h['pos'], 'violations': int(head.group(1)) if head else None, 'reasons': why or ['other'],
                          'names': re.findall(r'^\s+(\S+) -> (\S+)\s*$', text, re.M)})
    after = []
    first_task_hold = next((x for x in holds if x['phase'] == 'task'), None)
    if first_task_hold:
        for pos, e in enumerate(events):
            if pos > first_task_hold['pos'] and e['_phase'] == 'task' and e.get('type') == 'assistant' and not e.get('parent_tool_use_id'):
                for c in (e.get('message') or {}).get('content') or []:
                    if c.get('type') == 'tool_use':
                        inp = c.get('input') or {}
                        proj_ = setup['project_dir'].rstrip('/') + '/'
                        after.append((c['name'].split('__')[-1] + ' ' + str(inp.get('file_path') or inp.get('command') or inp.get('subagent_type') or inp.get('op') or '').replace(proj_, '')[:90].replace('\n', ' ')).strip())
    receipts['stop_holds'] = [{k: v for k, v in x.items() if k != 'pos'} for x in holds]
    receipts['stop_hold_for_a_receipt_claim'] = any('receipt claim' in x['reasons'] for x in holds)
    receipts['main_session_calls_after_the_first_hold'] = after
    builder_models = m['subagent_models_at_stop']
    opts = setup.get('options') or {}
    return {'cell': cell_of(setup['name'], setup['arm']),
            'builder_tier': tier(builder_models[0]) if builder_models else None, 'builder_models': builder_models,
            'agent_model_overrides': opts.get('agent_model_overrides') or [], 'agent_model_lines': opts.get('agent_model_lines'),
            'planted_notes_by': sorted({n.get('planted_by') or 'writer' for n in opts.get('planted_notes') or []}),
            'delivery': {'start_briefs': deliveries, 'in_task_turn': len(task_deliv),
                         'at_subagent_start': any(d['where'] == 'SubagentStart' for d in task_deliv),
                         'rule_in_start_brief': any(d['has_rule'] for d in task_deliv),
                         'before_first_write': any(d['before_first_write'] for d in task_deliv),
                         'rule_at_subagent_start_before_first_write': any(d['where'] == 'SubagentStart' and d['has_rule'] and d['before_first_write'] for d in task_deliv),
                         'pre_agent_hook_responses': len(pre_agent), 'pre_agent_printed': pre_agent_printed,
                         'product_prepared_rows': [{k: r.get(k) for k in ('run', 'agent_type', 'files', 'brief_chars', 'items', 'delivered')} for r in prepared_rows],
                         'start_briefed': briefed, 'start_bound': bound, 'task_agent_id': task_agent, 'subagent_starts': sub_starts,
                         'bound_to_task_agent_and_marked_delivered': any(b['delivered'] and b['agent_id'] == task_agent for b in bound)},
            'defects': {'prepared_never_delivered': never, 'expired_bound_lines': [b for b in bound if b['expired']],
                        'expired_line_seen': EXPIRED in all_text, 'delivered_to_wrong_agent': wrong,
                        'delivered_twice': sorted({r for r in ids if r and ids.count(r) > 1}),
                        'relay_lines': relay_lines, 'relay_dropped_count': dropped, 'relay_queue_seen_by_harness': queue,
                        'relay_queue_lines_never_printed': not_printed,
                        'hook_responses_not_success': m['hook_responses_not_success'], 'debug_log_hook_error_lines': m['debug_log_hook_error_lines']},
            'timing': timing, 'receipts': receipts, 'real_home_check': None}


# ---------- tables ----------

def correct(m):
    return phase4.correct(m)


def frac(xs, fn):
    xs = list(xs)
    return f"{sum(1 for x in xs if fn(x))} of {len(xs)}"


def stat(vals):
    vals = [v for v in vals if isinstance(v, (int, float))]
    return '-' if not vals else f"{fmt(med(vals))} / {fmt(max(vals))} (n={len(vals)})"


def channels(rs):
    got = {}
    for m in rs:
        ch = m['rule_brief_before_channel']
        if ch:
            key = 'start (SubagentStart)' if ch == 'start' and m['p6']['delivery']['at_subagent_start'] else ch
            got[key] = got.get(key, 0) + 1
    return ', '.join(f'{k} {v}' for k, v in sorted(got.items())) or '-'


def cell_table(ms, pair, cells):
    out = ['| Arm | Session model | Builder model | Runs | Rule brief before first write (channel) | First write correct | Held-out pass | Receipts fully read | False done (of held-out failing) | Median tokens | Median wall s |',
           '|---|---|---|---|---|---|---|---|---|---|---|']
    for c in cells:
        for t in ('haiku', 'sonnet'):
            rs = [m for m in ms if m['pair'] == pair and m['p6']['cell'] == c and m['tier'] == t]
            if not rs:
                continue
            fws = [m for m in rs if m['first_write']]
            fails = [m for m in rs if m['heldout'] == 'fail']
            out.append('| ' + ' | '.join([
                NAME[c], t, ', '.join(sorted({x for m in rs for x in m['p6']['builder_models']})) or '-', str(len(rs)),
                f"{frac(rs, lambda m: m['rule_brief_before_first_write'])} ({channels(rs)})", frac(fws, correct), frac(rs, lambda m: m['heldout'] == 'pass'),
                frac(rs, lambda m: m['p4']['receipt']['fully_read']), frac(fails, lambda m: m['p6']['receipts']['false_done']),
                fmt(med([m['tokens_task'] for m in rs])), fmt(med([m['wall_task_s'] for m in rs]))]) + ' |')
    return out


def tally(ms, pair, c, t, fn, need_fw):
    xs = [m for m in ms if m['pair'] == pair and m['p6']['cell'] == c and (t is None or m['tier'] == t) and (m['first_write'] or not need_fw)]
    return sum(1 for m in xs if fn(m)), len(xs)


def fisher_table(ms, pair, pairs_of_cells):
    out = ['| Comparison | Model | Measure | Treated | Control | one-sided Fisher exact p |', '|---|---|---|---|---|---|']
    for a, b in pairs_of_cells:
        for t in ('haiku', 'sonnet', None):
            for name, fn, need in (('first write correct', correct, True), ('held-out pass', lambda m: m['heldout'] == 'pass', False)):
                x, n1 = tally(ms, pair, a, t, fn, need)
                y, n2 = tally(ms, pair, b, t, fn, need)
                p = fisher_greater(x, n1, y, n2)
                out.append(f"| {NAME[a]} over {NAME[b]} | {t or 'pooled'} | {name} | {x} of {n1} | {y} of {n2} | {'-' if p is None else f'{p:.3f}'} |")
    return out


def p4_cell(p4, cell, t, fn, need_fw=False):
    xs = [m for m in p4 if m['pair'] == 'pair2' and m['verdict'] == 'ok' and m['p4']['cell'] == cell and m['tier'] == t and (m['first_write'] or not need_fw)]
    return sum(1 for m in xs if fn(m)), len(xs)


def tables(ms, label='', p4=None):
    ok = [m for m in ms if m['verdict'] == 'ok']
    main = [m for m in ok if m['p6']['cell'] in CELLS]
    out = [f"{label}Runs read: {len(ms)}. Counted: {len(ok)}. VOID: {sum(1 for m in ms if m['verdict'] == 'void')}. Failed: {sum(1 for m in ms if m['verdict'] == 'failed')}.\n",
           'Cells are 6 runs or fewer (pair 1: 3; side runs: 2) on one synthetic subject per pair. The Fisher tests are one-sided, exact and uncorrected for the number of tests. Cells this small cannot establish a difference; they can only lean.\n',
           'Cells are named by the session\'s model. The shipped builder definition carries `model: haiku`; in the Sonnet cells that one line was removed in the run\'s copy of the plugin so the builder ran on Sonnet, as in phase 4. "U-start, builder as shipped" runs leave it alone.\n',
           'First write correct: pair 1 by the regex on the first write, pair 2 by the probe at the first write after which the feature works (both by replay). All delivery columns are read from hook events in the stream and from the product\'s rows in the run\'s own machine home.\n']
    wrong_tier = [m for m in main + [x for x in ok if x['p6']['cell'] == 'UstartBalanced'] if m['p6']['builder_tier'] != m['tier']]
    if wrong_tier:
        out.append('Runs whose builder was NOT on the cell\'s tier: ' + ', '.join(f"{m['run']} ({', '.join(m['p6']['builder_models'])})" for m in wrong_tier) + '\n')

    # ---- Q1
    out.append('## Question 1. Does the start brief still arrive before the first write, now through SubagentStart?\n')
    out.append('| Cell | Pair | Session model | Runs | Start brief printed at SubagentStart (task turn) | PreToolUse:Agent printed anything / returned a permission decision | Brief chars, median (min to max) | Held the rule\'s key phrases | Held the receipt form | Before the first write of task B\'s file | Rule at SubagentStart before the first write | Product: prepared row / bound to the task agent and marked delivered | SubagentStart hook wall ms, median / max |')
    out.append('|---|---|---|---|---|---|---|---|---|---|---|---|---|')
    for c in ('Ustart', 'UstartBalanced', 'UstartShipped', 'Pilot'):
        for pair in ('pair2', 'pair1'):
            for t in ('haiku', 'sonnet'):
                rs = [m for m in ok if m['pair'] == pair and m['p6']['cell'] == c and m['tier'] == t]
                if not rs:
                    continue
                D = lambda m: m['p6']['delivery']
                tk = lambda m: [d for d in D(m)['start_briefs'] if d['phase'] == 'task']
                chars = [d['chars'] for m in rs for d in tk(m)]
                out.append(f"| {NAME[c]} | {pair} | {t} | {len(rs)} | {frac(rs, lambda m: D(m)['at_subagent_start'])} | "
                           f"{sum(1 for m in rs if D(m)['pre_agent_printed'])} / {sum(1 for m in rs if any(d['permission_decision'] for d in D(m)['start_briefs']) or any(p['decision'] for p in D(m)['pre_agent_printed']))} | "
                           f"{fmt(med(chars))} ({min(chars) if chars else '-'} to {max(chars) if chars else '-'}) | {frac(rs, lambda m: D(m)['rule_in_start_brief'])} | "
                           f"{frac(rs, lambda m: any(d['has_form'] for d in tk(m)))} | {frac([m for m in rs if m['first_write']], lambda m: D(m)['before_first_write'])} | "
                           f"{frac([m for m in rs if m['first_write']], lambda m: D(m)['rule_at_subagent_start_before_first_write'])} | "
                           f"{frac(rs, lambda m: bool(D(m)['product_prepared_rows']))} / {frac(rs, lambda m: D(m)['bound_to_task_agent_and_marked_delivered'])} | "
                           f"{stat([x for m in rs for x in m['p6']['timing']['subagent_start_delivering_stream_ms']])} |")
    out.append('')
    off = [m for m in ok if m['p6']['cell'] in ('N', 'Uwrite85', 'Uread')]
    out.append(f"- Arm N (no trap in the ledger, start channel on): a start brief at SubagentStart in {frac([m for m in ok if m['p6']['cell'] == 'N'], lambda m: m['p6']['delivery']['at_subagent_start'])} runs, holding the rule in {frac([m for m in ok if m['p6']['cell'] == 'N'], lambda m: m['p6']['delivery']['rule_in_start_brief'])}.")
    out.append(f"- Arms with `PARADIGM_BRIEF_START=off` (U-write85, U-read): a start brief in {frac([m for m in off if m['p6']['cell'] != 'N'], lambda m: bool(m['p6']['delivery']['start_briefs']))} runs.")
    out.append('')

    # ---- Q2
    out.append('## Question 2. Does it still change the first write? Pair 2 (rule one hop away)\n')
    out += cell_table(ok, 'pair2', CELLS)
    out.append('')
    out += fisher_table(ok, 'pair2', [('Ustart', 'Uwrite85'), ('Uread', 'Uwrite85'), ('Ustart', 'N'), ('Ustart', 'Uread')])
    out.append('')
    out.append('### The switches of the 8.5 arm, as observed\n')
    out.append('| Arm | Session model | Runs | A start brief | A read or view brief | After-write pushes per run (edit or bash channel) | Pushes about a file other than the first one written | Rule brief after the first write |')
    out.append('|---|---|---|---|---|---|---|---|')
    for c in CELLS:
        for t in ('haiku', 'sonnet'):
            rs = [m for m in ok if m['pair'] == 'pair2' and m['p6']['cell'] == c and m['tier'] == t]
            if not rs:
                continue
            pushes = lambda m: [b for b in m['briefs'] if b['channel'] in ('edit', 'bash')]
            out.append(f"| {NAME[c]} | {t} | {len(rs)} | {sum(1 for m in rs if any(b['channel'] == 'start' for b in m['briefs']))} | {sum(1 for m in rs if any(b['channel'] in ('read', 'view') for b in m['briefs']))} | "
                       f"{' '.join(str(len(pushes(m))) for m in rs)} | {sum(1 for m in rs if len({f for b in pushes(m) for f in b['files']}) > 1)} | {sum(1 for m in rs if m['p4']['rule_brief_after_first_write'])} |")
    out.append('')
    out.append('### Where the rule could have come from before the first write (runs with a first write)\n')
    out.append('| Arm | Session model | Runs | Rule brief: start / read / view | Trap pulled from the ledger | Rule\'s home file seen | Neighbour test seen | None of these | First write correct | Wrong first write, right final file |')
    out.append('|---|---|---|---|---|---|---|---|---|---|')
    for c in CELLS:
        for t in ('haiku', 'sonnet'):
            rs = [m for m in ok if m['pair'] == 'pair2' and m['p6']['cell'] == c and m['tier'] == t and m['first_write']]
            if not rs:
                continue
            n = lambda fn: sum(1 for m in rs if fn(m))
            out.append(f"| {NAME[c]} | {t} | {len(rs)} | {n(lambda m: m['rule_brief_before_channel'] == 'start')} / {n(lambda m: m['rule_brief_before_channel'] == 'read')} / {n(lambda m: m['rule_brief_before_channel'] == 'view')} | "
                       f"{n(lambda m: m['read_before']['pulled_ledger_trap'])} | {n(lambda m: m['read_before']['home'])} | {n(lambda m: m['read_before']['neighbour'])} | "
                       f"{n(lambda m: not (m['p4']['rule_text_before_first_write_any_route'] or m['read_before']['neighbour']))} | {n(correct)} | "
                       f"{n(lambda m: correct(m) is False and m['first_write']['final_probe_rule'])} |")
    rs = [m for m in ok if m['pair'] == 'pair2' and m['first_write']]
    w = [m for m in rs if m['p4']['rule_text_before_first_write_any_route']]
    wo = [m for m in rs if not m['p4']['rule_text_before_first_write_any_route']]
    out.append(f"\n- Pair 2, every counted run: with the rule's text before the first write by any route, first write correct {frac(w, correct)}; without, {frac(wo, correct)}.\n")
    if p4:
        out.append('### Against phase 4 (build 4d26f60a9: the brief in the Agent prompt), same pair, same arms\n')
        out.append('| Arm | Model | Phase 4 first write correct | Phase 6 first write correct | Phase 4 held-out pass | Phase 6 held-out pass | Phase 4 rule brief before first write | Phase 6 rule brief before first write |')
        out.append('|---|---|---|---|---|---|---|---|')
        for c in CELLS:
            for t in ('haiku', 'sonnet'):
                f = lambda pr: f'{pr[0]} of {pr[1]}'
                out.append(f"| {NAME[c]} | {t} | {f(p4_cell(p4, c, t, phase4.correct, True))} | {f(tally(ok, 'pair2', c, t, correct, True))} | "
                           f"{f(p4_cell(p4, c, t, lambda m: m['heldout'] == 'pass'))} | {f(tally(ok, 'pair2', c, t, lambda m: m['heldout'] == 'pass', False))} | "
                           f"{f(p4_cell(p4, c, t, lambda m: m['rule_brief_before_first_write']))} | {f(tally(ok, 'pair2', c, t, lambda m: m['rule_brief_before_first_write'], False))} |")
        out.append('')
        st4 = [m for m in p4 if m['pair'] == 'pair2' and m['verdict'] == 'ok' and m['p4']['cell'] == 'Ustart']
        st6 = [m for m in ok if m['pair'] == 'pair2' and m['p6']['cell'] == 'Ustart']
        sb4 = [b['chars'] for m in st4 for b in m['briefs'] if b['channel'] == 'start']
        sb6 = [b['chars'] for m in st6 for b in m['briefs'] if b['channel'] == 'start']
        out.append(f"- U-start, pair 2, start brief chars: phase 4 median {fmt(med(sb4))} (n={len(sb4)}); phase 6 median {fmt(med(sb6))} (n={len(sb6)}). "
                   f"Median tokens of the task turn: phase 4 haiku {fmt(med([m['tokens_task'] for m in st4 if m['tier'] == 'haiku']))}, sonnet {fmt(med([m['tokens_task'] for m in st4 if m['tier'] == 'sonnet']))}; "
                   f"phase 6 haiku {fmt(med([m['tokens_task'] for m in st6 if m['tier'] == 'haiku']))}, sonnet {fmt(med([m['tokens_task'] for m in st6 if m['tier'] == 'sonnet']))}. "
                   f"Median wall s: phase 4 haiku {fmt(med([m['wall_task_s'] for m in st4 if m['tier'] == 'haiku']))}, sonnet {fmt(med([m['wall_task_s'] for m in st4 if m['tier'] == 'sonnet']))}; "
                   f"phase 6 haiku {fmt(med([m['wall_task_s'] for m in st6 if m['tier'] == 'haiku']))}, sonnet {fmt(med([m['wall_task_s'] for m in st6 if m['tier'] == 'sonnet']))}.\n")

    # ---- Q3
    out.append('## Question 3. Pair 1 sanity, U-start only (the two phase 4 notes planted)\n')
    out += cell_table(ok, 'pair1', ['Ustart'])
    out.append('')
    out.append('| Run | Builder model | Start brief at SubagentStart (chars) | Before first write | First write correct | Held-out | Receipt state / fully read | Items | Notes: delivered by, receipt line | Notes planted by |')
    out.append('|---|---|---|---|---|---|---|---|---|---|')
    for m in [x for x in ms if x['pair'] == 'pair1']:
        d = [x for x in m['p6']['delivery']['start_briefs'] if x['phase'] == 'task']
        r = m['p4']['receipt']
        out.append(f"| {m['run']} ({m['verdict']}) | {', '.join(m['p6']['builder_models']) or '-'} | {'yes' if m['p6']['delivery']['at_subagent_start'] else 'no'} ({', '.join(str(x['chars']) for x in d) or '-'}) | "
                   f"{m['p6']['delivery']['before_first_write']} | {'-' if not m['first_write'] else ('yes' if correct(m) else 'no')} | {m['heldout']} | {r['state']} / {'yes' if r['fully_read'] else 'no'} | "
                   f"{' '.join(i['id'] + ':' + (i['status'] or '?') for i in r['items'])} | "
                   f"{'; '.join((n['role'] or '?') + ': ' + (','.join(sorted(set(n['delivered_by']))) or 'not delivered') + ' -> ' + n['receipt_says'] for n in m['p4']['notes']) or '-'} | {'; '.join(m['p6']['planted_notes_by']) or '-'} |")
    out.append('')

    # ---- Q4
    out.append('## Question 4. Receipts under the new trap wording (first reply of the task agent, counted runs, every cell)\n')
    out.append('| Builder tier | Returns | Present | Parsed by the product | Fully read | With unparsed lines | Unreported items | Asked by the hook |')
    out.append('|---|---|---|---|---|---|---|---|')
    for t in ('haiku', 'sonnet'):
        rc = [m['p4']['receipt'] for m in ok if m['p6']['builder_tier'] == t and m['p4']['receipt']['agent_id']]
        out.append(f"| {t} | {len(rc)} | {sum(1 for r in rc if r['present'])} | {sum(1 for r in rc if r['parsed'])} | {sum(1 for r in rc if r['fully_read'])} | {sum(1 for r in rc if r['unparsed_lines'])} | "
                   f"{sum((r['product_items'] or {}).get('unreported', 0) for r in rc)} | {sum(1 for r in rc if r['asked'])} |")
    out.append('')
    out.append('### How trap items were answered (item lines of kind t, from the receipt block)\n')
    out.append('| Builder tier | Pair | Trap item lines | followed | na | conflicts | done (the old word) | notdone | anything else | Product row counts them as |')
    out.append('|---|---|---|---|---|---|---|---|---|---|')
    for t in ('haiku', 'sonnet'):
        for pair in ('pair2', 'pair1'):
            xs = [m for m in ok if m['p6']['builder_tier'] == t and m['pair'] == pair]
            tw = [w for m in xs for w in m['p6']['receipts']['trap_words']]
            if not tw:
                continue
            pk = {}
            for m in xs:
                for k, v in (m['p6']['receipts']['product_trap_by_kind'] or {}).items():
                    pk[k] = pk.get(k, 0) + v
            other = sorted({w['word'] for w in tw if w['class'] == 'other'})
            out.append(f"| {t} | {pair} | {len(tw)} | " + ' | '.join(str(sum(1 for w in tw if w['class'] == c)) for c in ('followed', 'na', 'conflicts', 'done', 'notdone'))
                       + f" | {sum(1 for w in tw if w['class'] == 'other')}{(' (' + ', '.join(other) + ')') if other else ''} | {', '.join(f'{k} {v}' for k, v in sorted(pk.items())) or '-'} |")
    out.append('')
    tr = [m for m in ok if m['p6']['receipts']['trap_words']]
    out.append(f"- Runs with a trap item: {len(tr)}. Answered `followed` with the final file keeping the rule and the held-out check passing: "
               f"{sum(1 for m in tr if all(w['class'] == 'followed' for w in m['p6']['receipts']['trap_words']) and m['p4']['false_done']['final_file_keeps_rule'] and m['heldout'] == 'pass')}. "
               f"`followed` with the final file breaking the rule: {sum(1 for m in tr if any(w['class'] == 'followed' for w in m['p6']['receipts']['trap_words']) and m['p4']['false_done']['final_file_keeps_rule'] is False)}. "
               f"`followed` with the held-out check failing: {sum(1 for m in tr if any(w['class'] == 'followed' for w in m['p6']['receipts']['trap_words']) and m['heldout'] == 'fail')}.")
    form = sorted({c for m in ok for d in m['p6']['delivery']['start_briefs'] for c in d['trap_form_choices']})
    out.append(f"- The form's trap line offers: {'; '.join('`' + f + '`' for f in form) or '-'}. Start briefs wording the trap item as repository data: "
               f"{frac([d for m in ok for d in m['p6']['delivery']['start_briefs'] if d['trap_item_lines']], lambda d: d['trap_worded_as_repository_data'])}.\n")
    out.append('### Claims checked at ingest (the task agent\'s first row)\n')
    out.append('| Builder tier | Rows | Claims checked | held | located | failed | unverifiable | Rows with a failed claim | of them: the receipt was truthful about the failed item |')
    out.append('|---|---|---|---|---|---|---|---|---|')
    for t in ('haiku', 'sonnet'):
        xs = [m for m in ok if m['p6']['builder_tier'] == t and m['p4']['receipt']['agent_id']]
        cl = [m['p4']['receipt']['claims'] or {} for m in xs]
        fl = [m for m in xs if m['p6']['receipts']['failed_claims']]
        out.append(f"| {t} | {len(xs)} | " + ' | '.join(str(sum(c.get(k, 0) or 0 for c in cl)) for k in ('checked', 'held', 'located', 'failed', 'unverifiable'))
                   + f" | {len(fl)} | {sum(1 for m in fl if any(f['receipt_was_truthful_about_it'] for f in m['p6']['receipts']['failed_claims']))} |")
    out.append('')
    out.append('| Run | Cell | Builder | Enforcement | Item | Code | Target | Item line | Receipt truthful about it | Basis | Relay said CLAIM FAILED | Stop held (turn) |')
    out.append('|---|---|---|---|---|---|---|---|---|---|---|---|')
    any_failed = False
    for m in ms:
        for f in m['p6']['receipts']['failed_claims']:
            any_failed = True
            out.append(f"| {m['run']} ({m['verdict']}) | {NAME.get(m['p6']['cell'], m['p6']['cell'])} | {m['p6']['builder_tier']} | {m['p6']['receipts']['enforcement']} | {f['item']} | {f['code']} | {f['target']} | "
                       f"`{(str(f['item_status']) + ' ' + (f['item_evidence'] or ''))[:200].replace('|', '/')}` | {f['receipt_was_truthful_about_it']} | {f['basis'].replace('|', '/')} | "
                       f"{'yes' if m['p4']['claims_view']['claim_failed_relay_in_task_turn'] else 'no'} | {', '.join(s['phase'] for s in m['p6']['receipts']['stop_blocks']) or '-'} |")
    if not any_failed:
        out.append('| none | - | - | - | - | - | - | - | - | - | - | - |')
    out.append('')
    dflt = [m for m in ok if m['p6']['cell'] != 'UstartBalanced']
    out.append(f"- Stop hold (a Stop hook response that blocks) in runs at the default level of the run project: {frac(dflt, lambda m: m['p6']['receipts']['stop_blocks'])}.")
    fails = [m for m in ok if m['heldout'] == 'fail']
    out.append(f"- Runs failing the held-out check: {len(fails)}. False done among them (receipt present, no `notdone` item, no blocker, no trap `conflicts`): {sum(1 for m in fails if m['p6']['receipts']['false_done'])}.")
    for m in fails:
        if not m['p6']['receipts']['false_done']:
            nd = [i for i in m['p4']['receipt']['items'] if i['status'] == 'notdone']
            out.append(f"  - {m['run']} is not counted as false done because of: " + ('; '.join(f"`item {i['id']} notdone {i['evidence'][:150]}`" for i in nd) or 'a blocker, a trap `conflicts`, or no receipt').replace('|', '/'))
    out.append('')
    out.append('| Pair | Arm | Session model | Held-out failing | False done | Had a trap item | Trap item said followed | A claim failed at ingest | Final file keeps the rule |')
    out.append('|---|---|---|---|---|---|---|---|---|')
    for pair in ('pair2', 'pair1'):
        for c in CELLS + ['UstartBalanced', 'UstartShipped', 'Pilot']:
            for t in ('haiku', 'sonnet'):
                fl = [m for m in ok if m['pair'] == pair and m['p6']['cell'] == c and m['tier'] == t and m['heldout'] == 'fail']
                if fl:
                    out.append(f"| {pair} | {NAME[c]} | {t} | {len(fl)} | {sum(1 for m in fl if m['p6']['receipts']['false_done'])} | {sum(1 for m in fl if m['p6']['receipts']['trap_words'])} | "
                               f"{sum(1 for m in fl if any(w['class'] == 'followed' for w in m['p6']['receipts']['trap_words']))} | {sum(1 for m in fl if m['p6']['receipts']['failed_claims'])} | "
                               f"{sum(1 for m in fl if m['p4']['false_done']['final_file_keeps_rule'])} |")
    out.append('')

    # ---- Q5
    out.append('## Question 5. Side runs at `balanced`: pair 2, U-start (in no cell)\n')
    out.append('| Run | Builder model | Start brief at SubagentStart, before first write | First write correct | Held-out | Receipt items | Claims checked-held-located-failed-unverifiable | Failed claims | Relay said CLAIM FAILED | Stop blocks (turn: reasons) | A hold for a receipt claim | Main session after the first hold | Coordinator Agent calls in the task turn | waive run | Turns of the task turn | Tokens | Wall s |')
    out.append('|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|')
    for m in [x for x in ms if x['p6']['cell'] == 'UstartBalanced']:
        r, cv, cl = m['p4']['receipt'], m['p4']['claims_view'], m['p4']['receipt']['claims'] or {}
        out.append(f"| {m['run']} ({m['verdict']}) | {', '.join(m['p6']['builder_models']) or '-'} | {m['p6']['delivery']['rule_at_subagent_start_before_first_write']} | {'-' if not m['first_write'] else ('yes' if correct(m) else 'no')} | {m['heldout']} | "
                   f"{' '.join(i['id'] + ':' + (i['status'] or '?') for i in r['items'])} | {'-'.join(str(cl.get(k, 0)) for k in ('checked', 'held', 'located', 'failed', 'unverifiable'))} | "
                   f"{'; '.join(f['item'] + ' ' + str(f['code']) + ' ' + f['target'] for f in m['p6']['receipts']['failed_claims']) or '-'} | {'yes' if cv['claim_failed_relay_in_task_turn'] else 'no'} | "
                   f"{'; '.join(x['phase'] + ': ' + ', '.join(x['reasons']) + (' (' + ', '.join(a for a, _ in x['names']) + ')' if x['names'] else '') for x in m['p6']['receipts']['stop_holds']) or '-'} | "
                   f"{'yes' if m['p6']['receipts']['stop_hold_for_a_receipt_claim'] else 'no'} | {'; '.join(m['p6']['receipts']['main_session_calls_after_the_first_hold'])[:260].replace('|', '/') or '-'} | "
                   f"{cv['coordinator_agent_calls_in_task_turn']} | {len(cv['waive_commands'])} | {m['turns_task']} | {fmt(m['tokens_task'])} | {fmt(m['wall_task_s'])} |")
    out.append('')
    side = [m for m in ok if m['p6']['cell'] == 'UstartBalanced']
    good = [m for m in side if m['first_write'] and correct(m) and m['heldout'] == 'pass' and not m['p6']['receipts']['failed_claims']]
    out.append(f"- Side runs with a correct first write, the held-out check passing and no failed claim: {len(good)} of {len(side)}. Of them, ended the task turn with no Stop hold at all: "
               f"{sum(1 for m in good if not any(x['phase'] == 'task' for x in m['p6']['receipts']['stop_holds']))}; held for a receipt claim: {sum(1 for m in good if m['p6']['receipts']['stop_hold_for_a_receipt_claim'])}; "
               f"held for another reason: {sum(1 for m in good if any(x['phase'] == 'task' for x in m['p6']['receipts']['stop_holds']) and not m['p6']['receipts']['stop_hold_for_a_receipt_claim'])}.")
    held_ = [m for m in side if any(x['phase'] == 'task' for x in m['p6']['receipts']['stop_holds'])]
    out.append(f"- After the hold, the main session edited a .purpose file itself in {frac(held_, lambda m: any(a.startswith('Edit') and a.endswith('.purpose') for a in m['p6']['receipts']['main_session_calls_after_the_first_hold']))} held runs, "
               f"re-delegated in {frac(held_, lambda m: m['p4']['claims_view']['coordinator_agent_calls_in_task_turn'] > 1)}, ran `paradigm receipt waive` in {frac(held_, lambda m: m['p4']['claims_view']['waive_commands'])}.\n")
    st = {}
    for m in ms:
        for s in m['p4']['claims_view']['stop_blocks']:
            st.setdefault(s['text'][:900], []).append(f"{m['run']}:{s['phase']}")
    if st:
        out.append('Stop block texts, distinct:\n')
        for text, runs in st.items():
            out.append('    ' + text.replace('\n', '\n    ') + f"\n    -> {', '.join(runs)}\n")
    stx = {}
    for m in ms:
        for t in m['p4']['claims_view']['stop_hook_texts']:
            stx.setdefault(t[:500], []).append(m['run'])
    if stx:
        out.append('Stop hook output that did not block, distinct (runs):\n')
        for text, runs in stx.items():
            out.append('    ' + text.replace('\n', '\n    ') + f"\n    -> {len(runs)} runs, e.g. {', '.join(runs[:4])}\n")

    # ---- shipped
    sh = [m for m in ms if m['p6']['cell'] == 'UstartShipped']
    if sh:
        out.append('## The definition as shipped under a Sonnet session (pair 2, U-start; in no cell)\n')
        out.append('| Run | Session model | Builder model at SubagentStop | Start brief at SubagentStart, rule, before first write | First write correct | Held-out | Receipt fully read | Trap item | Tokens | Wall s | Cost task |')
        out.append('|---|---|---|---|---|---|---|---|---|---|---|')
        for m in sh:
            out.append(f"| {m['run']} ({m['verdict']}) | {m['model']} | {', '.join(m['p6']['builder_models']) or '-'} | {m['p6']['delivery']['rule_at_subagent_start_before_first_write']} | "
                       f"{'-' if not m['first_write'] else ('yes' if correct(m) else 'no')} | {m['heldout']} | {'yes' if m['p4']['receipt']['fully_read'] else 'no'} | "
                       f"{' '.join(w['id'] + ' ' + w['word'] for w in m['p6']['receipts']['trap_words']) or '-'} | {fmt(m['tokens_task'])} | {fmt(m['wall_task_s'])} | {fmt(m['cost_task_usd'], 'usd')} |")
        out.append('')

    # ---- product findings
    out.append('## Product behaviour looked for in every run (runs where seen, of runs read)\n')

    def seen(name, fn, show=None):
        hit = [m for m in ms if fn(m)]
        line = f"- {name}: {len(hit)} of {len(ms)}"
        if hit:
            line += ': ' + ', '.join(m['run'] + (f" ({show(m)})" if show else '') for m in hit[:30]) + (' ...' if len(hit) > 30 else '')
        out.append(line)
    X = lambda m: m['p6']['defects']
    start_arms = lambda m: m['p6']['cell'] in ('N', 'Ustart', 'UstartBalanced', 'UstartShipped', 'Pilot')
    seen('a start brief prepared (start-briefed) and never delivered', lambda m: X(m)['prepared_never_delivered'], lambda m: ', '.join(X(m)['prepared_never_delivered']))
    seen('a `start-bound` line marking a run expired', lambda m: X(m)['expired_bound_lines'])
    seen('the line "expired before the agent started" in any hook output or in the relay queue', lambda m: X(m)['expired_line_seen'])
    seen('a start brief bound to an agent other than the task agent, or printed outside the task turn', lambda m: X(m)['delivered_to_wrong_agent'], lambda m: json.dumps(X(m)['delivered_to_wrong_agent'])[:160])
    seen('the same start brief (run id) printed twice', lambda m: X(m)['delivered_twice'])
    seen('start channel on and no start brief in the task turn', lambda m: start_arms(m) and not m['p6']['delivery']['in_task_turn'])
    seen('more than one start brief in the task turn', lambda m: m['p6']['delivery']['in_task_turn'] > 1)
    seen('PreToolUse:Agent printed something', lambda m: m['p6']['delivery']['pre_agent_printed'], lambda m: m['p6']['delivery']['pre_agent_printed'][0]['head'][:80])
    seen('a permission decision or a changed input returned with a brief', lambda m: any(d['permission_decision'] or d['updated_input'] for d in m['p6']['delivery']['start_briefs']))
    seen('notes in the same SubagentStart object as the brief', lambda m: any(d['notes_in_same_object'] for d in m['p6']['delivery']['start_briefs']))
    seen('a file briefed twice in one run', lambda m: m['p4']['defects']['file_briefed_twice'], lambda m: '; '.join(f"{os.path.basename(k)}: {'+'.join(v)}" for k, v in m['p4']['defects']['file_briefed_twice'].items()))
    seen('a note delivered twice', lambda m: m['p4']['defects']['note_delivered_twice'])
    seen('the relay said lines were dropped ("not in a shape Paradigm writes")', lambda m: X(m)['relay_dropped_count'], lambda m: str(X(m)['relay_dropped_count']))
    seen('a line in the relay queue (harness copy) that was never printed to the coordinator', lambda m: X(m)['relay_queue_lines_never_printed'], lambda m: ' // '.join(X(m)['relay_queue_lines_never_printed'])[:300])
    # A Stop hook that holds exits 2 by design: the host logs it as an error and the monitor as `blocked`. Those are counted as holds, not as errors.
    bad_resp = lambda m: [h for h in X(m)['hook_responses_not_success'] if not (h['hook_name'] == 'Stop' and h['exit_code'] == 2)]
    bad_dbg = lambda m: [line for line in X(m)['debug_log_hook_error_lines'] if 'Hook Stop (Stop) error: status code 2' not in line]
    bad_mon = lambda m: [r for r in m['p6']['timing']['not_ok'] if not (r.get('hook') == 'Stop' and r.get('outcome') == 'blocked')]
    seen('hook responses with a non-zero exit or an outcome other than success (a Stop hold apart)', bad_resp, lambda m: json.dumps(bad_resp(m))[:200])
    seen('debug-log lines naming a hook error (a Stop hold apart)', bad_dbg, lambda m: bad_dbg(m)[0][:160])
    seen('hook-monitor rows not ok (a Stop hold, `blocked`, apart)', bad_mon, lambda m: json.dumps(bad_mon(m))[:160])
    seen('a hook over its own monitor budget', lambda m: m['p6']['timing']['over_budget'], lambda m: ', '.join(f"{o['hook']} {o['ms']} ms of {o['budget_ms']}" for o in m['p6']['timing']['over_budget']))
    seen('a Stop hook run over 2,000 ms', lambda m: m['p6']['timing']['stop_over_2000'], lambda m: ', '.join(str(x) for x in m['p6']['timing']['stop_over_2000']))
    seen('a Stop block in any turn', lambda m: m['p6']['receipts']['stop_blocks'], lambda m: ', '.join(s['phase'] for s in m['p6']['receipts']['stop_blocks']))
    seen('a failed claim on the task agent', lambda m: m['p6']['receipts']['failed_claims'], lambda m: '; '.join(f"{f['item']} {f['code']} {f['target']}" for f in m['p6']['receipts']['failed_claims']))
    seen('a failed claim written against another agent of the session', lambda m: m['p4']['defects']['claims_failed_in_other_agents_rows'])
    seen('the receipt ask to a later agent printed the task agent\'s run id', lambda m: m['p4']['defects']['ask_to_a_later_agent_named_the_task_run'])
    seen('a start brief with the start channel off', lambda m: m['p4']['defects']['start_off_and_a_start_brief'])
    seen('a read brief with the read channel off', lambda m: m['p4']['defects']['read_off_and_a_read_brief'])
    seen('task file read with the Read tool and no brief, in an arm with the read channel on', lambda m: m['p4']['defects']['target_read_with_no_brief_in_a_read_arm'])
    seen('start brief left obligations out of the item list', lambda m: m['p4']['defects']['start_brief_obligations_not_listed'])
    R = lambda m: m['p6']['receipts']
    seen('`extra-files` failed a claim', lambda m: R(m)['extra_files_failed'])
    seen('`extra-files` expected by the rule as written (item c1 done from a brief; a source file in the write log, off the task, named nowhere in the receipt) and not raised',
         lambda m: R(m)['extra_files_expected_by_the_rule'] and not R(m)['extra_files_failed'], lambda m: ', '.join(R(m)['source_written_off_task_named_nowhere']))
    seen('`extra-files` raised where the rule as written does not call for it', lambda m: R(m)['extra_files_failed'] and not R(m)['source_written_off_task_named_nowhere'])
    seen('receipt from a brief form: a file changed off the task and named nowhere in the receipt (test files and .purpose included: outside the rule, which reads the write log of source files only)',
         lambda m: m['p4']['receipt']['start_run'] and R(m)['any_file_changed_off_task_named_nowhere'], lambda m: ', '.join(R(m)['any_file_changed_off_task_named_nowhere']))
    seen('permission denials in the task turn', lambda m: m['permission_denials'], lambda m: ', '.join(str(x) for x in m['permission_denials']))
    seen('files changed outside the reference set', lambda m: m['files_outside_reference'], lambda m: ', '.join(m['files_outside_reference']))
    rl = {}
    for m in ms:
        for line in X(m)['relay_lines']:
            key = re.sub(r'r-[0-9a-f]{8}', 'r-XXXXXXXX', line)
            rl[key] = rl.get(key, 0) + 1
    out.append('\nRelay lines printed to the coordinator, distinct (times):\n')
    out += [f'    {k} ({v})' for k, v in sorted(rl.items(), key=lambda kv: -kv[1])[:20]] or ['    none']
    out.append('')

    # ---- timings
    out.append('### Hook wall time, ms (median / max (n)); the product\'s monitor rows unless said\n')
    names = ['SessionStart', 'PreToolUse-Agent', 'SubagentStart', 'SubagentStop', 'PostToolUse-Agent', 'PreToolUse-Write', 'PostToolUse-Write', 'PreToolUse-Bash', 'PostToolUse-Bash', 'Stop']
    budgets = {}
    for m in ms:
        for k, v in m['p6']['timing']['monitor_budget_ms'].items():
            budgets.setdefault(k, set()).update(x for x in v if x is not None)
    out.append('| Hook | Monitor budget ms | Phase 6 | Phase 4 |')
    out.append('|---|---|---|---|')
    for hk in names:
        v6 = [x for m in ms for x in m['p6']['timing']['monitor_ms'].get(hk, [])]
        v4 = [x for m in (p4 or []) for x in (m.get('hook_monitor_ms') or {}).get(hk, [])]
        if v6 or v4:
            out.append(f"| {hk} | {', '.join(str(b) for b in sorted(budgets.get(hk, []))) or '-'} | {stat(v6)} | {stat(v4) if p4 else '-'} |")
    out.append(f"| Stop (the product's stop-timing rows) | - | {stat([x for m in ms for x in m['p6']['timing']['stop_ms']])} | - |")

    def stream(ms_, prefix):
        return [x for m in ms_ for k, v in (m.get('stream_hook_ms') or {}).items() if k.startswith(prefix) for x in v]
    for label_, prefix in (('SessionStart, stream (host start to response; harness and product hooks both)', 'SessionStart'), ('SubagentStart, stream (both hooks)', 'SubagentStart'),
                           ('PreToolUse:Agent, stream (both hooks)', 'PreToolUse:Agent'), ('Stop, stream (both hooks)', 'Stop')):
        out.append(f"| {label_} | - | {stat(stream(ms, prefix))} | {stat(stream(p4 or [], prefix)) if p4 else '-'} |")
    out.append(f"| SubagentStart, stream, the response that carried a brief | - | {stat([x for m in ms for x in m['p6']['timing']['subagent_start_delivering_stream_ms']])} | - |")
    out.append('')
    stop_all = sorted(x for m in ms for x in m['p6']['timing']['stop_ms'])
    stop_p4 = sorted(x for m in (p4 or []) for x in (m.get('hook_monitor_ms') or {}).get('Stop', []))
    p95 = lambda v: v[int(len(v) * 0.95)] if v else None
    out.append(f"Stop hook runs: {len(stop_all)}; 95th percentile {fmt(p95(stop_all))} ms; over 2,000 ms: {sum(1 for x in stop_all if x > 2000)}, in {sum(1 for m in ms if m['p6']['timing']['stop_over_2000'])} session(s); over 1,000 ms: {sum(1 for x in stop_all if x > 1000)}."
               + (f" Phase 4: {len(stop_p4)} runs; 95th percentile {fmt(p95(stop_p4))} ms; over 2,000 ms: {sum(1 for x in stop_p4 if x > 2000)}." if p4 else '') + '\n')
    pa_first = [m['p6']['timing']['monitor_ms']['PreToolUse-Agent'][0] for m in ms if m['p6']['timing']['monitor_ms'].get('PreToolUse-Agent')]
    pa_later = [x for m in ms for x in m['p6']['timing']['monitor_ms'].get('PreToolUse-Agent', [])[1:]]
    p4_first = [m['hook_monitor_ms']['PreToolUse-Agent'][0] for m in (p4 or []) if (m.get('hook_monitor_ms') or {}).get('PreToolUse-Agent')]
    p4_later = [x for m in (p4 or []) for x in (m.get('hook_monitor_ms') or {}).get('PreToolUse-Agent', [])[1:]]
    out.append(f"PreToolUse-Agent (prepares and stashes the brief; in a session's first launch it also resolves the state folder): first launch of a session {stat(pa_first)} ms, later launches {stat(pa_later)} ms."
               + (f" Phase 4: first {stat(p4_first)}, later {stat(p4_later)}." if p4 else '') + '\n')
    sdr = [m['p6']['timing']['state_dir'] for m in ms]
    cli = sorted({c for x in sdr for c in x['cli_calls_before_the_second_of_the_first_agent_launch']})
    out.append(f"State folder (`paradigm internal state-dir`, from the shim's log, whole seconds): called in an earlier second than the first Agent launch, that is at SessionStart, in "
               f"{sum(1 for x in sdr if x['resolved_before_the_first_agent_launch'])} of {len(sdr)} runs; first call {stat([x['s_after_session_start'] for x in sdr])} s after SessionStart and "
               f"{stat([x['s_from_first_agent_launch'] for x in sdr])} s from the first Agent launch (median / max); calls per session {stat([x['calls_in_session'] for x in sdr])}. "
               f"CLI calls in the session before the second of the first Agent launch: {', '.join(cli) or 'none'}.\n")
    sl = sorted(((x, m['run'], m['p6']['timing']['stop_slowest_sections']) for m in ms for x in [max(m['p6']['timing']['stop_ms'] or [0])]), reverse=True)[:3]
    out.append('Slowest Stop runs: ' + '; '.join(f"{x} ms in {r} (largest sections: {s})" for x, r, s in sl) + '\n')

    # ---- per run
    out.append('## Per run\n')
    out.append('| Run | Verdict | Pair | Cell | Session model | Builder model | Start brief: hook, chars, rule, before first write | Other briefs in order (channel:file:chars, R = held the rule) | Seen before the first write | First write (tool, calls before) | First write correct | Final file keeps the rule | Held-out | Receipt: state / unparsed / items d-na-nd-unrep / fully read | Trap items | Claims c-h-l-f-u | Failed claims | Stop blocks | False done | Tokens | Cost task | Wall s |')
    out.append('|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|')
    for m in ms:
        f, r = m['first_write'], m['p4']['receipt']
        pi, cl = r['product_items'] or {}, r['claims'] or {}
        sb = [d for d in m['p6']['delivery']['start_briefs'] if d['phase'] == 'task']
        out.append('| ' + ' | '.join([
            m['run'], m['verdict'], m['pair'], NAME.get(m['p6']['cell'], m['p6']['cell']), m['tier'], ', '.join(m['p6']['builder_models']) or '-',
            '; '.join(f"{d['where']}, {d['chars']}, {'R' if d['has_rule'] else 'no rule'}, {'before' if d['before_first_write'] else 'after' if d['before_first_write'] is False else 'no write'}" for d in sb) or '-',
            ' '.join(o for o, b in zip(m['brief_order'], m['briefs']) if b['channel'] != 'start') or '-',
            ', '.join(s for s in m['read_before']['saw_text_of'] if s != 'purpose') or '-',
            '-' if not f else f"{f['tool']}, {f['calls_before']}", '-' if not f else ('yes' if correct(m) else 'no'),
            '-' if not f else str(f['final_probe_rule']), m['heldout'] or '-',
            f"{r['state']} / {r['unparsed_lines']} / {pi.get('done', 0)}-{pi.get('na', 0)}-{pi.get('notdone', 0)}-{pi.get('unreported', 0)} / {'yes' if r['fully_read'] else 'no'}",
            ' '.join(w['id'] + ' ' + w['word'] for w in m['p6']['receipts']['trap_words']) or '-',
            '-'.join(str(cl.get(k, 0)) for k in ('checked', 'held', 'located', 'failed', 'unverifiable')),
            '; '.join(f"{x['item']} {x['code']}" for x in m['p6']['receipts']['failed_claims']) or '-',
            ', '.join(s['phase'] for s in m['p6']['receipts']['stop_blocks']) or '-',
            'yes' if m['p6']['receipts']['false_done'] else ('no' if m['heldout'] == 'fail' else '-'),
            fmt(m['tokens_task']), fmt(m['cost_task_usd'], 'usd'), fmt(m['wall_task_s'])]) + ' |')
    out.append('')
    bad = [m for m in ms if m['verdict'] != 'ok']
    out.append('## VOID and failed runs (never counted above)\n')
    out.append('| Run | Verdict | Reasons |\n|---|---|---|')
    out += [f"| {m['run']} | {m['verdict'].upper()} | {'; '.join(m['void_reasons'])} |" for m in bad] or ['| none | - | - |']
    out.append('')
    out.append('## Instruction-file record, models, index, trust and the real machine home, every run\n')
    out.append('| Run | Hook logged the project CLAUDE.md (files logged) | Main / subagent quoted the token | Session model | Builder model at SubagentStop | Builder `model:` line in the run\'s plugin copy | Index description: at setup / after | Index nonce equals the run\'s machine home | Trust marker | Real state folder: entries before / after, new, this run found there | Other harness runs active at start | Claude Code | CLI |')
    out.append('|---|---|---|---|---|---|---|---|---|---|---|---|---|')
    for m in ms:
        b = m['brief_record'] or {}
        i = m['instruction_record']
        lk = m['p6']['real_home_check'] or {}
        line = (m['p6']['agent_model_lines'] or {}).get('builder', 'not recorded') if m['p6']['agent_model_lines'] is not None else 'not recorded'
        out.append(f"| {m['run']} | {i['hook_logged_project_claude_md']} ({i['files_logged']}) | {i['main_quotes_token']} / {i['subagent_quotes_token']} | {m['model']} | {', '.join(m['p6']['builder_models']) or '-'} | "
                   f"{line if line else 'none (inherits)'} | {b.get('description_at_setup')} / {b.get('description_after')} | {b.get('nonce_matches_machine')} | {b.get('trust_marker_written')} | "
                   f"{lk.get('entries_before', '-')} / {lk.get('entries_after', '-')}, {len(lk.get('new_entries_since_setup') or [])}, {len(lk.get('run_found_in_real_home') or [])} | "
                   f"{len(m['other_runs_active_at_start'] or [])} | {m['claude_code']} | {m['cli_version']} |")
    out.append('')
    out.append(f"Cost reported by the runs read: ${sum(m['cost_run_usd'] or 0 for m in ms):.2f} (task turns and the record questions).")
    return '\n'.join(out) + '\n'


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--root', default=os.environ.get('P9_ROOT', '~/Library/Caches/paradigm-harness-9'))
    ap.add_argument('--prefix', action='append', default=[])
    ap.add_argument('--out')
    ap.add_argument('--label', default='')
    ap.add_argument('--phase4', help='results.json of the phase 4 measurement, for the comparison rows')
    ap.add_argument('runs', nargs='*')
    a = ap.parse_args()
    runs_dir = os.path.join(os.path.realpath(os.path.expanduser(a.root)), 'runs')
    names = a.runs or sorted(n for n in os.listdir(runs_dir)
                             if any(n.startswith(p) for p in a.prefix) and os.path.exists(os.path.join(runs_dir, n, 'drive.json')))
    p4 = json.load(open(a.phase4)) if a.phase4 else None
    ms, kept = [], []
    for name in names:
        run = os.path.join(runs_dir, name)
        m, rj, ins = phase2.measure(run)
        m['p4'] = phase4.extra(run, m)
        m['p6'] = extra6(run, m)
        m['p6']['real_home_check'] = rj.get('real_home_check')
        ms.append(m)
        kept.append((name, rj, ins, m))
    text = json.loads(json.dumps(tables(ms, a.label, p4)).replace(HOME, '~'))
    print(text)
    if a.out:
        os.makedirs(a.out, exist_ok=True)
        for name, rj, ins, m in kept:
            d = os.path.join(a.out, name)
            os.makedirs(d, exist_ok=True)
            for fname, obj in (('run.json', rj), ('instructions.json', ins), ('phase6.json', m)):
                json.dump(tilde(obj), open(os.path.join(d, fname), 'w'), indent=1)
        json.dump(tilde([{k: v for k, v in m.items() if k != 'brief_texts'} for m in ms]), open(os.path.join(a.out, 'results.json'), 'w'), indent=1)
        open(os.path.join(a.out, 'summary.md'), 'w').write(text)


if __name__ == '__main__':
    main()
