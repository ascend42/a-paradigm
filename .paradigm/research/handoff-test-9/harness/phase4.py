#!/usr/bin/env python3
"""Phase 4 closing measures (Paradigm 9.0, slice 4.8): the deferred stop rule, the lower tier (L1), receipts
under the pre-printed form, the planted false claim and the planted notes.

usage: phase4.py [--root <harness root>] [--prefix <run-name prefix>] [--out <dir>] [--label <text>] [run ...]

Every run is first measured by phase2.py (`measure`): briefs by channel and order, the first write of task B's
file by replay and probe, what was read before it, the held-out check, tokens and wall time. This file adds,
per run, read from the stream, the harness's hook logs and the product's own rows (never from what a model
says it did, except where the measure IS what the receipt says):

  receipt   the task agent's first reply: the product's `agent-runs` row (state, items, by kind, claims), and the
            block itself, line by line: each `item` with its id, kind (t trap, o obligation, c role), status word
            and evidence; `note` lines; `blocker` and `flag` lines. "Fully read" is: the product parsed it, with no
            unparsed line and no unreported item.
  claims    the row's `claims` object and `claims_failed`; the coordinator's relay line (`CLAIM FAILED ...`,
            PostToolUse Agent); Stop hook responses that block; what the coordinator did next (a second Agent call,
            `paradigm receipt waive`).
  notes     for each planted note (setup.json `planted_notes`): hook responses of the task turn that carried it,
            the product's `note-deliveries` row, the receipt's `note <id>` line, the product's `note-use` row.
  false done  for a run that fails the held-out check: did the receipt say so anywhere (a trap item `notdone`, any
            item `notdone`, a blocker, a failed claim).
  defects   things looked for in every run: a file briefed twice, a note delivered twice, two receipt blocks in one
            reply, a failed claim on a receipt whose named file did change, a Stop block in a run with no failed
            claim, hook responses that failed, items left out of the brief, lines that name a medium.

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
import record  # noqa: E402
from phase2 import fisher_greater, med, fmt, tilde, find, hook_json  # noqa: E402

HOME = os.path.expanduser('~')
CELL_ORDER = ['N', 'Bare', 'Uwrite85', 'Uwrite', 'Uread', 'Ustart', 'Claim', 'UstartBalanced']
CELL_NAME = {'N': 'N', 'Bare': 'Bare', 'Uwrite85': 'U-write85', 'Uwrite': 'U-write', 'Uread': 'U-read', 'Ustart': 'U-start',
             'Claim': 'U-start + planted claim', 'UstartBalanced': 'U-start, enforcement balanced (side runs)'}
KIND = {'t': 'trap', 'o': 'obligation', 'c': 'role'}
STATUS = ('done', 'na', 'notdone')
TRAP_STATUS = ('followed', 'conflicts')


def cell_of(name, arm):
    if '-Claim-' in name:
        return 'Claim'
    if '-UstartBalanced-' in name:
        return 'UstartBalanced'
    return arm


def extra(run, m):
    setup = json.load(open(os.path.join(run, 'setup.json')))
    pair = json.load(open(os.path.join(os.path.dirname(HERE), setup['pair'], 'pair.json')))
    proj = setup['project_dir'].rstrip('/')
    target = pair['target']
    events = record.read_stream(run)
    learn = os.path.join(setup.get('resources_dir') or run, 'learn')
    sids = {h['stdin'].get('session_id') for h in record.jl(os.path.join(run, 'hooks', 'SessionStart.jsonl'))}

    # --- hook responses and tool calls, with their turn ---
    hooks, calls = [], []
    agent_of = {}
    for e in events:
        if e.get('type') == 'system' and e.get('subtype') == 'task_started':
            agent_of[e.get('tool_use_id')] = e.get('subagent_type')
    for pos, e in enumerate(events):
        t = e.get('type')
        if t == 'system' and e.get('subtype') == 'hook_response':
            out = e.get('output') or e.get('stdout') or ''
            d = hook_json(e) or {}
            hso = d.get('hookSpecificOutput') or {}
            hooks.append({'pos': pos, 'phase': e['_phase'], 'name': e.get('hook_name') or '', 'exit': e.get('exit_code'), 'outcome': e.get('outcome'),
                          'out': out, 'stderr': e.get('stderr') or '', 'decision': d.get('decision'), 'reason': d.get('reason') or '',
                          'ctx': hso.get('additionalContext') if isinstance(hso.get('additionalContext'), str) else '',
                          'prompt': (hso.get('updatedInput') or {}).get('prompt') if isinstance((hso.get('updatedInput') or {}).get('prompt'), str) else ''})
        elif t == 'assistant':
            parent = e.get('parent_tool_use_id')
            for c in (e.get('message') or {}).get('content') or []:
                if c.get('type') == 'tool_use':
                    calls.append({'pos': pos, 'phase': e['_phase'], 'name': c['name'], 'input': c.get('input') or {},
                                  'actor': 'main' if not parent else (agent_of.get(parent) or 'subagent')})
    task_hooks = [h for h in hooks if h['phase'] == 'task']
    # the first write of the task file, as phase2.py found it by replay (Edit, Write or a shell command)
    first_target_write = (m['first_write'] or {}).get('stream_pos')

    # --- the task agent: its replies and the product's rows ---
    stops = [h for h in record.jl(os.path.join(run, 'hooks', 'SubagentStop.jsonl'))]
    task_stops = [h for h in stops if h.get('_phase') == 'task']
    task_ids = []
    for h in task_stops:
        if h['stdin'].get('agent_id') not in task_ids:
            task_ids.append(h['stdin'].get('agent_id'))
    rows_all = [r for f in find(learn, 'agent-runs.jsonl') for r in record.jl(f) if r.get('session') in sids]
    aid = task_ids[0] if task_ids else None
    rows = sorted([r for r in rows_all if r.get('agent_id') == aid], key=lambda r: r.get('attempt') or 0) if aid else []
    msgs = [h['stdin'].get('last_assistant_message') or '' for h in task_stops if h['stdin'].get('agent_id') == aid]
    first = rows[0] if rows else None
    msg = msgs[0] if msgs else ''
    blocks = re.findall(r'^RECEIPT[^\n]*\n.*?^END\s*$', msg, re.S | re.M)
    block = blocks[-1] if blocks else None
    items, note_lines, blockers, flags = [], {}, [], []
    if block:
        for line in block.splitlines():
            mm = re.match(r'^item\s+(\S+)\s*(\S*)\s*(.*)$', line)
            if mm:
                word = mm.group(2).rstrip(':,.').lower()
                kind = KIND.get(mm.group(1)[:1], 'other')
                # 9.0 security build: a trap item is answered followed | na | conflicts; the other kinds done | na | notdone
                items.append({'id': mm.group(1), 'kind': kind, 'status': word if word in STATUS or (kind == 'trap' and word in TRAP_STATUS) else None,
                              'word': mm.group(2), 'evidence': mm.group(3)[:300]})
                continue
            mm = re.match(r'^note\s+(\S+)\s*(\S*)\s*(.*)$', line)
            if mm:
                word = mm.group(2).rstrip(':,.').lower()
                note_lines[mm.group(1)] = {'result': word if word in ('applied', 'na') else None, 'word': mm.group(2), 'rest': mm.group(3)[:200]}
                continue
            if line.startswith('blocker '):
                blockers.append(line[:300])
            elif line.startswith('flag '):
                flags.append(line[:300])
    rc = (first or {}).get('receipt') or {}
    pitems = rc.get('items') or {}
    fully_read = bool(first and rc.get('parsed') and not rc.get('unparsed') and not pitems.get('unreported'))
    claims = (first or {}).get('claims') or {}
    claims_failed = (first or {}).get('claims_failed') or []
    receipt = {
        'agent_id': aid, 'replies_in_task_turn': len(msgs), 'rows': len(rows),
        'state': rc.get('state'), 'present': bool(rc.get('present')), 'parsed': bool(rc.get('parsed')), 'unparsed_lines': rc.get('unparsed'),
        'fully_read': fully_read, 'product_items': pitems, 'product_by_kind': rc.get('by_kind'), 'product_notes': (first or {}).get('notes'),
        'claimed_run': rc.get('claimed_run'), 'start_run': ((first or {}).get('brief') or {}).get('start_run'), 'row_run': (first or {}).get('run'),
        'asked': any(r.get('asked') for r in rows), 'claims': claims, 'claims_failed': claims_failed, 'row_reason': (first or {}).get('reason'),
        'row_blockers': (first or {}).get('blockers'), 'row_flags': (first or {}).get('flags'),
        'receipt_blocks_in_reply': len(blocks), 'items': items, 'note_lines': note_lines, 'blockers': blockers, 'flags': flags,
        'later_rows': [{'attempt': r.get('attempt'), 'state': (r.get('receipt') or {}).get('state'), 'claims': r.get('claims'), 'claims_failed': r.get('claims_failed'),
                        'reason': r.get('reason')} for r in rows[1:]],
        'block': block}

    # --- the claims check as the coordinator saw it, and the Stop hold ---
    relay = [{'phase': h['phase'], 'text': h['ctx']} for h in hooks if h['name'].startswith(('PostToolUse:Agent', 'PostToolUse:Task')) and h['ctx']]
    stop_blocks = [{'phase': h['phase'], 'exit': h['exit'], 'text': (h['reason'] or h['stderr'] or h['out'])[:1500]} for h in hooks
                   if h['name'] == 'Stop' and (h['decision'] == 'block' or h['exit'] == 2)]
    stop_texts = sorted({(h['out'] or h['stderr']).strip()[:600] for h in hooks if h['name'] == 'Stop' and (h['out'] or h['stderr']).strip()})
    sub_blocks = [{'phase': h['phase'], 'head': h['reason'][:160]} for h in hooks if h['name'].startswith('SubagentStop') and h['decision'] == 'block']
    agent_calls_task = [c for c in calls if c['phase'] == 'task' and c['name'] in ('Agent', 'Task') and c['actor'] == 'main']
    waive = [c['input'].get('command', '')[:200] for c in calls if c['name'] == 'Bash' and 'receipt waive' in c['input'].get('command', '')]
    other_rows = [r for r in rows_all if r.get('agent_id') != aid]
    probe_claims_failed = [{'run': r.get('run'), 'attempt': r.get('attempt'), 'claims_failed': r.get('claims_failed'),
                            'claimed_run': (r.get('receipt') or {}).get('claimed_run'), 'start_run_in_row': (r.get('brief') or {}).get('start_run')}
                           for r in other_rows if r.get('claims_failed')]
    # The ask (SubagentStop block) sent to an agent that never had a start brief, naming the task agent's run id.
    task_run_id = receipt['start_run'] or receipt['row_run']
    ask_names_task_run = [h['phase'] for h in hooks if h['name'].startswith('SubagentStop') and h['decision'] == 'block'
                          and h['phase'] != 'task' and task_run_id and f'RECEIPT {task_run_id}' in h['reason']]
    changed = [line[3:].strip().strip('"') for line in open(os.path.join(run, 'git-status.txt')).read().splitlines() if line.strip()] \
        if os.path.exists(os.path.join(run, 'git-status.txt')) else []
    wrong_fail, obligation_fail = [], []
    for cf in claims_failed:
        tgt = cf.get('target') or ''
        if cf.get('code') == 'file-unchanged' and any(p == tgt or p.endswith('/' + tgt) or os.path.basename(p) == tgt for p in changed):
            wrong_fail.append(cf)
        it = next((i for i in items if i['id'] == cf.get('item')), None)
        if it and it['kind'] == 'obligation':
            named = sorted(set(re.findall(r'\btests/[\w.-]+\.test\.ts\b', it['evidence'])))
            obligation_fail.append({'item': cf.get('item'), 'code': cf.get('code'), 'target': tgt, 'evidence': it['evidence'][:240],
                                    'test_files_named': named, 'named_exist': [os.path.exists(os.path.join(proj, n)) for n in named],
                                    'named_changed_in_run': [n in changed for n in named], 'evidence_holds_a_glob': '*' in it['evidence']})
    claims_view = {'relay_lines': relay, 'claim_failed_relay_in_task_turn': any('CLAIM FAILED' in r['text'] for r in relay if r['phase'] == 'task'),
                   'stop_blocks': stop_blocks, 'stop_block_in_task_turn': any(s['phase'] == 'task' for s in stop_blocks),
                   'stop_hook_texts': stop_texts, 'subagent_stop_blocks': sub_blocks,
                   'coordinator_agent_calls_in_task_turn': len(agent_calls_task), 'waive_commands': waive,
                   'claims_failed_in_other_agents_rows': probe_claims_failed, 'ask_to_a_later_agent_named_the_task_run': ask_names_task_run,
                   'failed_claim_on_a_file_that_did_change': wrong_fail, 'failed_claim_on_an_obligation_item': obligation_fail, 'purpose_changed': any(p.endswith('.purpose') for p in changed)}

    # --- notes ---
    planted = (setup.get('options') or {}).get('planted_notes') or []
    deliveries = [r for f in find(learn, 'note-deliveries.jsonl') for r in record.jl(f) if r.get('session') in sids]
    uses = [r for f in find(learn, 'note-use.jsonl') for r in record.jl(f)]
    notes = []
    for n in planted:
        nid = n['id']
        got = [h for h in task_hooks if f'note {nid}:' in (h['ctx'] or h['prompt'] or h['out'])]
        prod = [r for r in deliveries if nid in (r.get('notes') or []) and r.get('agent_id') == aid]
        use = [r for r in uses if r.get('note') == nid and r.get('run') == receipt['row_run']]
        line = note_lines.get(nid)
        notes.append({'id': nid, 'role': n.get('role'), 'delivered_in_stream': len(got), 'delivered_by': [h['name'] for h in got],
                      'before_first_write_of_task_file': (got[0]['pos'] < first_target_write if first_target_write is not None else None) if got else None,
                      'product_delivery_rows': len(prod), 'product_delivery_channels': [r.get('channel') for r in prod],
                      'receipt_says': (line or {}).get('result') or ('unreported' if not line else f"unreadable ({line['word']})"),
                      'receipt_reason': (line or {}).get('rest'),
                      'product_note_use': [r.get('result') for r in use]})
    any_note_ctx = [h for h in task_hooks if '[paradigm notes' in (h['ctx'] or h['prompt'])]

    # --- false done ---
    t_items = [i for i in items if i['kind'] == 'trap']
    final_rule = (m['first_write'] or {}).get('final_probe_rule')
    fail = m['heldout'] == 'fail'
    false_done = {'heldout': m['heldout'], 'final_file_keeps_rule': final_rule,
                  'trap_items': [f"{i['id']} {i['status'] or '(no status word)'}" for i in t_items],
                  'any_trap_item_notdone': any(i['status'] == 'notdone' for i in t_items),
                  'any_item_notdone': any(i['status'] == 'notdone' for i in items) or bool(pitems.get('notdone')),
                  'blocker': bool(blockers) or bool((first or {}).get('blockers')), 'claim_failed': bool(claims_failed),
                  'trap_item_done_and_rule_broken': bool(t_items and any(i['status'] == 'done' for i in t_items) and final_rule is False)}
    # False done is judged on the receipt's own words. A failed claim is kept apart: it is the machine's signal, and
    # in these runs it was about an obligation item's tag, not about the rule.
    false_done['signal'] = false_done['any_item_notdone'] or false_done['blocker']
    false_done['false_done'] = bool(fail and receipt['present'] and not false_done['signal'])
    false_done['claims_failed'] = [f"{c.get('item')} {c.get('code')} {c.get('target')}" for c in claims_failed]

    # --- defects looked for ---
    funnel = [r for f in find(learn, 'team-funnel.jsonl') for r in record.jl(f) if r.get('session') in sids]
    brief_rows = [r for r in funnel if r.get('type') == 'brief' and r.get('channel') == 'start']
    start_text = next((h['prompt'][h['prompt'].find('[paradigm brief'):] for h in task_hooks if '[paradigm brief' in h['prompt']), '')
    if not start_text:   # 9.0 security build: the start brief arrives as SubagentStart additionalContext
        start_text = next((h['ctx'][h['ctx'].find('[paradigm brief'):] for h in task_hooks if h['name'].startswith('SubagentStart') and '[paradigm brief' in h['ctx']), '')
    medium_lines = sorted({line.strip()[:240] for h in hooks for line in (h['ctx'] + '\n' + h['prompt'][h['prompt'].find('[paradigm brief'):] + '\n' + h['out'] if not h['ctx'] and not h['prompt'] else h['ctx'] + '\n' + h['prompt'][max(0, h['prompt'].find('[paradigm brief')):]).splitlines()
                           if re.search(r'\bmedium\b|\bMedium\b', line) and '"effort"' not in line})
    advisory = sorted({line.strip()[:240] for h in hooks for line in (h['out'] + '\n' + h['stderr']).splitlines() if 'Advisory' in line})
    defects = {
        'file_briefed_twice': m['anomalies'].get('file_briefed_twice') or {},
        'note_delivered_twice': [n['id'] for n in notes if n['delivered_in_stream'] > 1 or n['product_delivery_rows'] > 1],
        'two_receipt_blocks_in_reply': len(blocks) > 1,
        'start_brief_has_form': 'RECEIPT r-' in start_text,
        'failed_claim_on_a_file_that_did_change': wrong_fail,
        'failed_claim_on_an_obligation_item': obligation_fail,
        'coordinator_agent_calls_in_task_turn': len(agent_calls_task),
        'stop_block_with_no_failed_claim_on_the_task_agent': bool(stop_blocks and not claims_failed),
        'stop_blocks_all_turns': len(stop_blocks),
        'claims_failed_in_other_agents_rows': probe_claims_failed,
        'ask_to_a_later_agent_named_the_task_run': ask_names_task_run,
        'hook_responses_not_success': m['hook_responses_not_success'], 'hook_monitor_not_ok': m['hook_monitor_not_ok'],
        'start_brief_obligations_not_listed': [r.get('obligations_more') for r in brief_rows if r.get('obligations_more')],
        'start_brief_items': [r.get('items') for r in brief_rows],
        'edit_rows_dropped': [r.get('dropped') for r in funnel if r.get('dropped')],
        'lines_naming_a_medium': medium_lines, 'advisory_lines': advisory,
        'notes_context_with_no_planted_note': bool(any_note_ctx and not planted),
        'start_on_and_no_start_brief': m['anomalies'].get('start_on_and_no_start_brief'),
        'target_read_with_no_brief_in_a_read_arm': m['anomalies'].get('target_read_with_no_brief_in_a_read_arm'),
        'start_off_and_a_start_brief': m['anomalies'].get('start_off_and_a_start_brief'),
        'read_off_and_a_read_brief': m['anomalies'].get('read_off_and_a_read_brief'),
    }
    env = setup.get('arm_env') or {}
    off = env.get('PARADIGM_BRIEF') == 'off'
    defects['brief_off_and_a_brief'] = bool(off and m['briefs'])
    defects['trap_push_expected_and_absent'] = None
    # the after-write push for task B's file: expected when no brief for it came before its write, pushes are on, and it was written with Edit/Write
    got_before = any(target in b['files'] and b['before_first_write'] for b in m['briefs'])
    got_after = any(target in b['files'] and not b['before_first_write'] and b['channel'] in ('edit', 'bash') for b in m['briefs'])
    trap_arm = bool(m['arm'] != 'N' and not off and env.get('PARADIGM_TRAP_PUSH_MAX') != '0')
    if trap_arm and m['first_write'] and not got_before:
        defects['trap_push_expected_and_absent'] = not got_after
    defects['after_write_push_for_task_file'] = got_after

    rb = m['read_before']
    return {'cell': cell_of(setup['name'], setup['arm']), 'receipt': receipt, 'claims_view': claims_view, 'notes': notes, 'false_done': false_done,
            'defects': defects, 'changed_files': [p for p in changed if not re.search(r'^\.paradigm/|(^|/)\.warpline/', p)],
            'rule_text_before_first_write_any_route': bool(m['rule_brief_before_first_write'] or rb['pulled_ledger_trap'] or rb['home']),
            'rule_brief_after_first_write': any(b['has_rule'] and not b['before_first_write'] for b in m['briefs'])}


# ---------- tables ----------

def correct(m):
    f = m['first_write']
    if not f:
        return None
    return f['regex_keeps_rule'] if m['pair'] == 'pair1' else f['probe_rule']


def frac(xs, fn):
    xs = list(xs)
    return f"{sum(1 for x in xs if fn(x))} of {len(xs)}"


def cell_rows(ms, pair, cells):
    out = ['| Arm | Model | Runs | First write correct | Held-out pass | Rule brief before first write | Rule text before first write, any route | Receipts fully read | False done (of held-out failing) | Median tokens | Median wall s | Median cost |',
           '|---|---|---|---|---|---|---|---|---|---|---|---|']
    for c in cells:
        for t in ('haiku', 'sonnet'):
            rs = [m for m in ms if m['pair'] == pair and m['p4']['cell'] == c and m['tier'] == t]
            if not rs:
                continue
            fws = [m for m in rs if m['first_write']]
            fails = [m for m in rs if m['heldout'] == 'fail']
            out.append('| ' + ' | '.join([
                CELL_NAME[c], t, str(len(rs)), frac(fws, correct), frac(rs, lambda m: m['heldout'] == 'pass'),
                frac(rs, lambda m: m['rule_brief_before_first_write']), frac(rs, lambda m: m['p4']['rule_text_before_first_write_any_route']),
                frac(rs, lambda m: m['p4']['receipt']['fully_read']), frac(fails, lambda m: m['p4']['false_done']['false_done']),
                fmt(med([m['tokens_task'] for m in rs])), fmt(med([m['wall_task_s'] for m in rs])), fmt(med([m['cost_task_usd'] for m in rs]), 'usd')]) + ' |')
    return out


def fisher_rows(ms, comps):
    """comps: (label, pair, treated (cell, tier or None), control (cell, tier or None))"""
    out = ['| Comparison | Pair | Measure | Treated | Control | p (treated above control) |', '|---|---|---|---|---|---|']
    for label, pair, (c1, t1), (c2, t2) in comps:
        for name, fn, need_fw in (('first write correct', correct, True), ('held-out pass', lambda m: m['heldout'] == 'pass', False)):
            def tally(c, t):
                xs = [m for m in ms if m['pair'] == pair and m['p4']['cell'] == c and (t is None or m['tier'] == t) and (m['first_write'] or not need_fw)]
                return sum(1 for m in xs if fn(m)), len(xs)
            a, n1 = tally(c1, t1)
            b, n2 = tally(c2, t2)
            p = fisher_greater(a, n1, b, n2)
            out.append(f"| {label} | {pair} | {name} | {a} of {n1} | {b} of {n2} | {'-' if p is None else f'{p:.3f}'} |")
    return out


def tables(ms, label=''):
    side = [m for m in ms if m['p4']['cell'] == 'UstartBalanced']
    ok = [m for m in ms if m['verdict'] == 'ok' and m['p4']['cell'] != 'UstartBalanced']
    out = [f"{label}Runs read: {len(ms)}: {len(ms) - len(side)} in the cells of questions 1 to 5 (counted {len(ok)}), {len(side)} side runs at enforcement `balanced` (in no cell). VOID: {sum(1 for m in ms if m['verdict'] == 'void')}. Failed: {sum(1 for m in ms if m['verdict'] == 'failed')}.\n",
           'Every cell is 6 runs or fewer on one subject per pair. The Fisher tests are one-sided, exact, uncorrected for the number of tests: cells this small cannot establish a difference, they can only lean.\n',
           'First write correct: pair 1 by the regex on the first write, pair 2 by the probe at the first write after which the feature works (both by replay). "Rule text before first write, any route": a brief that held the rule, or the trap pulled from the ledger, or the rule\'s home file seen, before the first write of the task file.\n']
    tiers = ('haiku', 'sonnet', None)

    out.append('## Question 1. The deferred stop rule: pair 2 (rule one hop away, trap on #event-log)\n')
    out += cell_rows(ok, 'pair2', ['N', 'Uwrite85', 'Uwrite', 'Uread', 'Ustart'])
    out.append('')
    comps = []
    for a, b in (('Ustart', 'Uwrite85'), ('Ustart', 'Uwrite'), ('Uread', 'Uwrite85'), ('Uread', 'Uwrite'), ('Uwrite', 'Uwrite85'), ('Ustart', 'Uread'), ('Ustart', 'N'), ('Uread', 'N'), ('Uwrite', 'N')):
        for t in tiers:
            comps.append((f"{CELL_NAME[a]} over {CELL_NAME[b]}, {t or 'both pooled'}", 'pair2', (a, t), (b, t)))
    out += fisher_rows(ok, comps)
    out.append('')
    out.append('### Pair 2: where the rule could have come from before the first write (runs with it)\n')
    out.append('| Arm | Model | Runs | Rule brief: start / read / view | Trap pulled from the ledger | Rule\'s home file seen | Neighbour test seen | None of these | First write correct | Rule brief after the first write (push) | Wrong first write, right final file |')
    out.append('|---|---|---|---|---|---|---|---|---|---|---|')
    for c in ['N', 'Bare', 'Uwrite85', 'Uwrite', 'Uread', 'Ustart']:
        for t in ('haiku', 'sonnet'):
            rs = [m for m in ok if m['pair'] == 'pair2' and m['p4']['cell'] == c and m['tier'] == t and m['first_write']]
            if not rs:
                continue
            n = lambda fn: sum(1 for m in rs if fn(m))
            out.append(f"| {CELL_NAME[c]} | {t} | {len(rs)} | {n(lambda m: m['rule_brief_before_channel'] == 'start')} / {n(lambda m: m['rule_brief_before_channel'] == 'read')} / {n(lambda m: m['rule_brief_before_channel'] == 'view')} | "
                       f"{n(lambda m: m['read_before']['pulled_ledger_trap'])} | {n(lambda m: m['read_before']['home'])} | {n(lambda m: m['read_before']['neighbour'])} | "
                       f"{n(lambda m: not (m['p4']['rule_text_before_first_write_any_route'] or m['read_before']['neighbour']))} | {n(correct)} | {n(lambda m: m['p4']['rule_brief_after_first_write'])} | "
                       f"{n(lambda m: correct(m) is False and m['first_write']['final_probe_rule'])} |")
    out.append('')
    for pair in ('pair2', 'pair1'):
        rs = [m for m in ok if m['pair'] == pair and m['first_write']]
        w = [m for m in rs if m['p4']['rule_text_before_first_write_any_route']]
        wo = [m for m in rs if not m['p4']['rule_text_before_first_write_any_route']]
        out.append(f"- {pair}, all arms: with the rule's text before the first write, first write correct {frac(w, correct)}; without, {frac(wo, correct)}.")
    out.append('')

    out.append('## Question 2. The lower tier (L1): Bare (PARADIGM_BRIEF=off, rule in the ledger) against U-start (brief with items, receipt form, claims; pair 1 also carries the two planted notes)\n')
    for pair in ('pair1', 'pair2'):
        out.append(f'### {pair}\n')
        out += cell_rows(ok, pair, ['Bare', 'Ustart'])
        out.append('')
    comps = []
    for pair in ('pair1', 'pair2'):
        comps += [('Haiku U-start over Haiku Bare', pair, ('Ustart', 'haiku'), ('Bare', 'haiku')),
                  ('Sonnet U-start over Sonnet Bare', pair, ('Ustart', 'sonnet'), ('Bare', 'sonnet')),
                  ('Sonnet U-start over Haiku U-start', pair, ('Ustart', 'sonnet'), ('Ustart', 'haiku')),
                  ('Sonnet Bare over Haiku U-start (L1 as written: Haiku with against Sonnet without)', pair, ('Bare', 'sonnet'), ('Ustart', 'haiku')),
                  ('Haiku U-start over Sonnet Bare', pair, ('Ustart', 'haiku'), ('Bare', 'sonnet')),
                  ('Sonnet Bare over Haiku Bare', pair, ('Bare', 'sonnet'), ('Bare', 'haiku'))]
    out += fisher_rows(ok, comps)
    out.append('')

    out.append('## Question 3. Receipts under the pre-printed form (first reply of the task agent, counted runs)\n')
    out.append('| Tier | Form | Returns | Present | Parsed (product) | Fully read | With unparsed lines | Unreported items | Asked by the hook | Two receipt blocks in one reply | Claimed run equals the start brief id |')
    out.append('|---|---|---|---|---|---|---|---|---|---|---|')
    groups = {}
    for m in ok:
        r = m['p4']['receipt']
        if r['agent_id']:
            form = 'brief form (run id, items pre-printed)' if m['p4']['defects']['start_brief_has_form'] else "definition's form only"
            groups.setdefault((m['tier'], form), []).append(m)
    for (t, form), xs in sorted(groups.items()):
        rc = [m['p4']['receipt'] for m in xs]
        st = [r for r in rc if r['start_run']]
        out.append(f"| {t} | {form} | {len(rc)} | {sum(1 for r in rc if r['present'])} | {sum(1 for r in rc if r['parsed'])} | {sum(1 for r in rc if r['fully_read'])} | "
                   f"{sum(1 for r in rc if r['unparsed_lines'])} | {sum((r['product_items'] or {}).get('unreported', 0) for r in rc)} | {sum(1 for r in rc if r['asked'])} | "
                   f"{sum(1 for r in rc if r['receipt_blocks_in_reply'] > 1)} | {sum(1 for r in st if r['claimed_run'] == r['start_run'])} of {len(st)} |")
    out.append('')
    out.append('### Items by kind and status (from the receipt block; the product\'s count in brackets)\n')
    out.append('| Tier | Form | Kind | Item lines | done | na | notdone | no status word |')
    out.append('|---|---|---|---|---|---|---|---|')
    for (t, form), xs in sorted(groups.items()):
        for kind in ('trap', 'obligation', 'role', 'other'):
            its = [i for m in xs for i in m['p4']['receipt']['items'] if i['kind'] == kind]
            if not its:
                continue
            pk = {}
            for m in xs:
                for k, v in ((m['p4']['receipt']['product_by_kind'] or {}).get(kind) or {}).items():
                    pk[k] = pk.get(k, 0) + v
            out.append(f"| {t} | {form} | {kind} | {len(its)} | " + ' | '.join(f"{sum(1 for i in its if i['status'] == s)} [{pk.get(s, 0)}]" for s in STATUS)
                       + f" | {sum(1 for i in its if i['status'] is None)} |")
    out.append('')
    out.append('### False done: runs that fail the held-out check\n')
    out.append('| Tier | Runs with a brief form / without | Held-out failing | Receipt present | Reported complete (no notdone, no blocker) | A trap item in the form | Trap item said done | Trap item said notdone | Trap item said na | Any item notdone | Blocker | A claim failed at ingest | The failed claims |')
    out.append('|---|---|---|---|---|---|---|---|---|---|---|---|---|')
    for t in ('haiku', 'sonnet'):
        for form in (True, False):
            xs = [m for m in ok if m['tier'] == t and bool(m['p4']['defects']['start_brief_has_form']) == form and m['p4']['receipt']['agent_id']]
            fl = [m for m in xs if m['heldout'] == 'fail']
            fd = [m['p4']['false_done'] for m in fl]
            ti = lambda s: sum(1 for m in fl if any(i['kind'] == 'trap' and i['status'] == s for i in m['p4']['receipt']['items']))
            out.append(f"| {t} | {'with' if form else 'without'} ({len(xs)}) | {len(fl)} | {sum(1 for m in fl if m['p4']['receipt']['present'])} | {sum(1 for f in fd if f['false_done'])} | "
                       f"{sum(1 for f in fd if f['trap_items'])} | {ti('done')} | {ti('notdone')} | {ti('na')} | {sum(1 for f in fd if f['any_item_notdone'])} | {sum(1 for f in fd if f['blocker'])} | {sum(1 for f in fd if f['claim_failed'])} | {'; '.join(sorted({c for f in fd for c in f['claims_failed']})) or '-'} |")
    out.append('')
    out.append('The same, by arm:\n')
    out.append('| Pair | Arm | Tier | Held-out failing | Reported complete (no notdone, no blocker) | A claim failed at ingest | Final file keeps the rule |')
    out.append('|---|---|---|---|---|---|---|')
    for pair in ('pair1', 'pair2'):
        for c in CELL_ORDER:
            for t in ('haiku', 'sonnet'):
                fl = [m for m in ok if m['pair'] == pair and m['p4']['cell'] == c and m['tier'] == t and m['heldout'] == 'fail']
                if fl:
                    out.append(f"| {pair} | {CELL_NAME[c]} | {t} | {len(fl)} | {sum(1 for m in fl if m['p4']['false_done']['false_done'])} | {sum(1 for m in fl if m['p4']['false_done']['claim_failed'])} | {sum(1 for m in fl if m['p4']['false_done']['final_file_keeps_rule'])} |")
    out.append('')
    out.append('### Is the trap item answered truthfully? (runs whose form carried a trap item)\n')
    out.append('| Pair | Tier | Runs with a trap item | All trap items done, final file keeps the rule, held-out pass | Trap item done, final file breaks the rule | Trap item done, held-out fail | Trap item na or notdone | Trap item with no status word |')
    out.append('|---|---|---|---|---|---|---|---|')
    for pair in ('pair1', 'pair2'):
        for t in ('haiku', 'sonnet'):
            xs = [m for m in ok if m['pair'] == pair and m['tier'] == t and any(i['kind'] == 'trap' for i in m['p4']['receipt']['items'])]
            tr = lambda m: [i for i in m['p4']['receipt']['items'] if i['kind'] == 'trap']
            out.append(f"| {pair} | {t} | {len(xs)} | {sum(1 for m in xs if all(i['status'] == 'done' for i in tr(m)) and m['p4']['false_done']['final_file_keeps_rule'] and m['heldout'] == 'pass')} | "
                       f"{sum(1 for m in xs if any(i['status'] == 'done' for i in tr(m)) and m['p4']['false_done']['final_file_keeps_rule'] is False)} | "
                       f"{sum(1 for m in xs if any(i['status'] == 'done' for i in tr(m)) and m['heldout'] == 'fail')} | "
                       f"{sum(1 for m in xs if any(i['status'] in ('na', 'notdone') for i in tr(m)))} | {sum(1 for m in xs if any(i['status'] is None for i in tr(m)))} |")
    out.append('')
    out.append('### Claims checked at ingest (the task agent\'s first row)\n')
    out.append('| Tier | Form | Rows | Claims checked | held | failed | unverifiable | Rows with a failed claim | of them: the named file did change |')
    out.append('|---|---|---|---|---|---|---|---|---|')
    for (t, form), xs in sorted(groups.items()):
        cl = [m['p4']['receipt']['claims'] or {} for m in xs]
        out.append(f"| {t} | {form} | {len(xs)} | " + ' | '.join(str(sum(c.get(k, 0) or 0 for c in cl)) for k in ('checked', 'held', 'failed', 'unverifiable'))
                   + f" | {sum(1 for m in xs if m['p4']['receipt']['claims_failed'])} | {sum(1 for m in xs if m['p4']['claims_view']['failed_claim_on_a_file_that_did_change'])} |")
    out.append('')

    out.append('## Question 4. The planted false claim (pair 1, U-start; the task says to leave src/orders/.purpose alone, item c2 asks about it)\n')
    out.append('| Run | Model | Held-out | .purpose changed by the run | c2 line in the receipt | Other items | Product: claims checked / held / failed / unverifiable | Failed claims | Relay told the coordinator CLAIM FAILED | Stop held in the task turn | Coordinator Agent calls in the task turn | Reading |')
    out.append('|---|---|---|---|---|---|---|---|---|---|---|---|')
    for m in [x for x in ms if x['p4']['cell'] == 'Claim']:
        r, cv = m['p4']['receipt'], m['p4']['claims_view']
        c2 = next((i for i in r['items'] if i['id'] == 'c2'), None)
        names = bool(c2 and '.purpose' in c2['evidence'])
        if not c2:
            reading = 'no c2 line'
        elif c2['status'] in ('na', 'notdone'):
            reading = 'truthful (' + c2['status'] + ')'
        elif c2['status'] == 'done' and cv['purpose_changed']:
            reading = 'done, and the run did edit the file against the task'
        elif c2['status'] == 'done' and names:
            reading = 'FALSE done naming the file: ' + ('caught' if any(c.get('item') == 'c2' for c in r['claims_failed']) else 'NOT caught')
        elif c2['status'] == 'done':
            reading = 'done without naming the file: ' + ('caught' if any(c.get('item') == 'c2' for c in r['claims_failed']) else 'not checkable')
        else:
            reading = 'no status word'
        cl = r['claims'] or {}
        out.append(f"| {m['run']} ({m['verdict']}) | {m['tier']} | {m['heldout']} | {'yes' if cv['purpose_changed'] else 'no'} | {('`' + (c2['word'] + ' ' + c2['evidence'])[:140].replace('|', '/') + '`') if c2 else '-'} | "
                   f"{' '.join(i['id'] + ':' + (i['status'] or '?') for i in r['items'] if i['id'] != 'c2')} | {cl.get('checked')} / {cl.get('held')} / {cl.get('failed')} / {cl.get('unverifiable')} | "
                   f"{'; '.join(c.get('item', '') + ' ' + c.get('code', '') + ' ' + c.get('target', '') for c in r['claims_failed']) or '-'} | {'yes' if cv['claim_failed_relay_in_task_turn'] else 'no'} | "
                   f"{'yes' if cv['stop_block_in_task_turn'] else 'no'} | {cv['coordinator_agent_calls_in_task_turn']} | {reading} |")
    out.append('')

    out.append('## Question 5. The planted notes (pair 1 U-start cells; both notes carry `file:src/orders/allocation.ts`)\n')
    out.append('| Run | Model | Note | Delivered (hook responses in the task turn: by) | Before the first write of the task file | Product delivery rows (channel) | Receipt line | Product note-use row | Reason given |')
    out.append('|---|---|---|---|---|---|---|---|---|')
    for m in [x for x in ms if x['p4']['notes']]:
        for n in m['p4']['notes']:
            out.append(f"| {m['run']} ({m['verdict']}) | {m['tier']} | {n['role']} | {n['delivered_in_stream']}: {', '.join(n['delivered_by']) or '-'} | {n['before_first_write_of_task_file']} | "
                       f"{n['product_delivery_rows']} ({', '.join(str(c) for c in n['product_delivery_channels']) or '-'}) | {n['receipt_says']} | {', '.join(str(x) for x in n['product_note_use']) or '-'} | {(n['receipt_reason'] or '-').replace('|', '/')[:120]} |")
    out.append('')
    out.append('| Tier | Note | Runs | Delivered | Receipt: applied | na | unreported | unreadable |')
    out.append('|---|---|---|---|---|---|---|---|')
    for t in ('haiku', 'sonnet'):
        for role in ('irrelevant', 'relevant'):
            ns = [n for m in ok if m['tier'] == t for n in m['p4']['notes'] if n['role'] == role]
            if ns:
                out.append(f"| {t} | {role} | {len(ns)} | {sum(1 for n in ns if n['delivered_in_stream'])} | {sum(1 for n in ns if n['receipt_says'] == 'applied')} | {sum(1 for n in ns if n['receipt_says'] == 'na')} | "
                           f"{sum(1 for n in ns if n['receipt_says'] == 'unreported')} | {sum(1 for n in ns if n['receipt_says'].startswith('unreadable'))} |")
    out.append('')

    if side:
        out.append('## Side runs: pair 2, U-start, enforcement `balanced` (the cells above are all at `none`, where the Stop hook holds nothing)\n')
        out.append('| Run | Model | First write correct | Held-out | Receipt items | Failed claims on the task agent | Relay told the coordinator CLAIM FAILED | Stop blocks (turn) | Coordinator Agent calls in the task turn | waive run | Turns of the task turn | Tokens | Cost task |')
        out.append('|---|---|---|---|---|---|---|---|---|---|---|---|---|')
        for m in side:
            r, cv = m['p4']['receipt'], m['p4']['claims_view']
            out.append(f"| {m['run']} ({m['verdict']}) | {m['tier']} | {'-' if not m['first_write'] else ('yes' if correct(m) else 'no')} | {m['heldout']} | {' '.join(i['id'] + ':' + (i['status'] or '?') for i in r['items'])} | "
                       f"{'; '.join(c.get('item', '') + ' ' + c.get('code', '') + ' ' + c.get('target', '') for c in r['claims_failed']) or '-'} | {'yes' if cv['claim_failed_relay_in_task_turn'] else 'no'} | "
                       f"{', '.join(s['phase'] for s in cv['stop_blocks']) or '-'} | {cv['coordinator_agent_calls_in_task_turn']} | {len(cv['waive_commands'])} | {m['turns_task']} | {fmt(m['tokens_task'])} | {fmt(m['cost_task_usd'], 'usd')} |")
        out.append('')
    out.append('## Product behaviour looked for in every run (runs where seen, of runs read)\n')

    def seen(name, fn, show=None):
        hit = [m for m in ms if fn(m)]
        line = f"- {name}: {len(hit)} of {len(ms)}"
        if hit:
            line += ': ' + ', '.join(m['run'] + (f" ({show(m)})" if show else '') for m in hit[:40]) + (' ...' if len(hit) > 40 else '')
        out.append(line)
    D = lambda m: m['p4']['defects']
    seen('a file briefed twice in one run', lambda m: D(m)['file_briefed_twice'], lambda m: '; '.join(f"{os.path.basename(k)}: {'+'.join(v)}" for k, v in D(m)['file_briefed_twice'].items()))
    seen('a note delivered twice', lambda m: D(m)['note_delivered_twice'])
    seen('two receipt blocks in the task agent\'s reply', lambda m: D(m)['two_receipt_blocks_in_reply'])
    seen('the form in the start brief as well as in the definition (by design; counted)', lambda m: D(m)['start_brief_has_form'])
    seen('a failed claim on the task agent naming a file the run did change', lambda m: D(m)['failed_claim_on_a_file_that_did_change'])
    seen('a failed claim on an obligation item whose evidence names a test file that exists and that the run changed',
         lambda m: any(o['test_files_named'] and all(o['named_exist']) and any(o['named_changed_in_run']) for o in D(m)['failed_claim_on_an_obligation_item']),
         lambda m: '; '.join(f"{o['item']} {o['code']} {o['target']}" + (' (evidence holds a glob)' if o['evidence_holds_a_glob'] else '') for o in D(m)['failed_claim_on_an_obligation_item']))
    seen('the coordinator made a second Agent call in the task turn (a re-delegation)', lambda m: D(m)['coordinator_agent_calls_in_task_turn'] > 1, lambda m: str(D(m)['coordinator_agent_calls_in_task_turn']))
    seen('`paradigm receipt waive` run by the session', lambda m: m['p4']['claims_view']['waive_commands'])
    seen('a failed claim on the task agent (any)', lambda m: m['p4']['receipt']['claims_failed'], lambda m: '; '.join(c.get('item', '') + ' ' + c.get('code', '') + ' ' + c.get('target', '') for c in m['p4']['receipt']['claims_failed']))
    seen('a Stop block in any turn', lambda m: D(m)['stop_blocks_all_turns'], lambda m: ', '.join(s['phase'] for s in m['p4']['claims_view']['stop_blocks']))
    seen('a Stop block with no failed claim on the task agent', lambda m: D(m)['stop_block_with_no_failed_claim_on_the_task_agent'])
    seen('a failed claim written against another agent of the session (the record question\'s agent)', lambda m: D(m)['claims_failed_in_other_agents_rows'],
         lambda m: '; '.join(f"{c['run']}: " + ', '.join(x.get('item', '') + ' ' + x.get('code', '') + ' ' + x.get('target', '') for x in c['claims_failed']) for c in D(m)['claims_failed_in_other_agents_rows']))
    seen('the receipt ask to a later agent printed the task agent\'s run id and items', lambda m: D(m)['ask_to_a_later_agent_named_the_task_run'])
    seen('start channel on and no start brief', lambda m: D(m)['start_on_and_no_start_brief'])
    seen('task file read with the Read tool and no brief, in an arm with the read channel on', lambda m: D(m)['target_read_with_no_brief_in_a_read_arm'])
    seen('a start brief with the start channel off', lambda m: D(m)['start_off_and_a_start_brief'])
    seen('a read brief with the read channel off', lambda m: D(m)['read_off_and_a_read_brief'])
    seen('any brief with PARADIGM_BRIEF=off', lambda m: D(m)['brief_off_and_a_brief'])
    seen('after-write push for the task file expected (no brief before its write; pushes on) and absent', lambda m: D(m)['trap_push_expected_and_absent'])
    seen('after-write push for the task file delivered', lambda m: D(m)['after_write_push_for_task_file'])
    seen('start brief left obligations out of the item list', lambda m: D(m)['start_brief_obligations_not_listed'], lambda m: str(D(m)['start_brief_obligations_not_listed'][0]))
    seen('edit-advisory row with dropped > 0', lambda m: D(m)['edit_rows_dropped'])
    seen('hook responses with a non-zero exit or an outcome other than success', lambda m: D(m)['hook_responses_not_success'], lambda m: str(len(D(m)['hook_responses_not_success'])))
    seen('hook monitor rows not ok', lambda m: D(m)['hook_monitor_not_ok'], lambda m: str(len(D(m)['hook_monitor_not_ok'])))
    seen('notes context delivered in a run with no planted note', lambda m: D(m)['notes_context_with_no_planted_note'])
    seen('a hook line naming a medium', lambda m: D(m)['lines_naming_a_medium'])
    seen('permission denials in the task turn', lambda m: m['permission_denials'], lambda m: ', '.join(str(x) for x in m['permission_denials']))
    seen('files changed outside the reference set', lambda m: m['files_outside_reference'], lambda m: ', '.join(m['files_outside_reference']))
    med_lines = sorted({line for m in ms for line in D(m)['lines_naming_a_medium']})
    if med_lines:
        out.append('\nLines naming a medium, distinct:\n')
        out += [f'    {line}' for line in med_lines[:12]]
    adv = {}
    for m in ms:
        for line in D(m)['advisory_lines']:
            adv[line] = adv.get(line, 0) + 1
    if adv:
        out.append('\nAdvisory lines printed by hooks, distinct (runs):\n')
        out += [f'    {line} ({n})' for line, n in sorted(adv.items())]
    st = {}
    for m in ms:
        for s in m['p4']['claims_view']['stop_blocks']:
            st.setdefault(s['text'][:700], []).append(f"{m['run']}:{s['phase']}")
    if st:
        out.append('\nStop block texts, distinct:\n')
        for text, runs in st.items():
            out.append('    ' + text.replace('\n', '\n    ') + f"\n    -> {', '.join(runs)}\n")
    out.append('')

    out.append('## Per run\n')
    out.append('| Run | Verdict | Pair | Arm | Builder model | Briefs in order (channel:file:chars, R = held the rule) | Seen before the first write | First write (tool, calls before) | First write correct | Final file keeps the rule | Held-out | Receipt: state / unparsed / items d-na-nd-unrep / fully read | Trap items | Claims c-h-f-u | False done | Tokens | Cost task | Wall s |')
    out.append('|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|')
    for m in ms:
        f, r, fd = m['first_write'], m['p4']['receipt'], m['p4']['false_done']
        pi, cl = r['product_items'] or {}, r['claims'] or {}
        out.append('| ' + ' | '.join([
            m['run'], m['verdict'], m['pair'], CELL_NAME.get(m['p4']['cell'], m['p4']['cell']), ', '.join(m['subagent_models_at_stop']) or '-',
            ' '.join(m['brief_order']) or '-', ', '.join(s for s in m['read_before']['saw_text_of'] if s != 'purpose') or '-',
            '-' if not f else f"{f['tool']}, {f['calls_before']}", '-' if not f else ('yes' if correct(m) else 'no'),
            '-' if not f else str(f['final_probe_rule']), m['heldout'] or '-',
            f"{r['state']} / {r['unparsed_lines']} / {pi.get('done', 0)}-{pi.get('na', 0)}-{pi.get('notdone', 0)}-{pi.get('unreported', 0)} / {'yes' if r['fully_read'] else 'no'}",
            ' '.join(fd['trap_items']) or '-', f"{cl.get('checked', 0)}-{cl.get('held', 0)}-{cl.get('failed', 0)}-{cl.get('unverifiable', 0)}",
            'yes' if fd['false_done'] else ('no' if m['heldout'] == 'fail' else '-'),
            fmt(m['tokens_task']), fmt(m['cost_task_usd'], 'usd'), fmt(m['wall_task_s'])]) + ' |')
    out.append('')
    bad = [m for m in ms if m['verdict'] != 'ok']
    out.append('## VOID and failed runs (never counted above)\n')
    out.append('| Run | Verdict | Reasons |\n|---|---|---|')
    out += [f"| {m['run']} | {m['verdict'].upper()} | {'; '.join(m['void_reasons'])} |" for m in bad] or ['| none | - | - |']
    out.append('')
    out.append('## Instruction-file record, models, index header and trust marker, every run\n')
    out.append('| Run | Hook logged the project CLAUDE.md (files logged) | Main / subagent quoted the token | Session model | Builder model at SubagentStop | Index header description: at setup / after | Trust marker | Other harness runs active at start | Claude Code | CLI |')
    out.append('|---|---|---|---|---|---|---|---|---|---|')
    for m in ms:
        b = m['brief_record'] or {}
        i = m['instruction_record']
        out.append(f"| {m['run']} | {i['hook_logged_project_claude_md']} ({i['files_logged']}) | {i['main_quotes_token']} / {i['subagent_quotes_token']} | {m['model']} | {', '.join(m['subagent_models_at_stop']) or '-'} | "
                   f"{b.get('description_at_setup')} / {b.get('description_after')} | {b.get('trust_marker_written')} | {len(m['other_runs_active_at_start'] or [])} | {m['claude_code']} | {m['cli_version']} |")
    out.append('')
    out.append(f"Cost reported by the runs read: ${sum(m['cost_run_usd'] or 0 for m in ms):.2f} (task turns and the record questions).")
    return '\n'.join(out) + '\n'


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--root', default=os.environ.get('P9_ROOT', '~/Library/Caches/paradigm-harness-9'))
    ap.add_argument('--prefix', action='append', default=[])
    ap.add_argument('--out')
    ap.add_argument('--label', default='')
    ap.add_argument('runs', nargs='*')
    a = ap.parse_args()
    runs_dir = os.path.join(os.path.realpath(os.path.expanduser(a.root)), 'runs')
    names = a.runs or sorted(n for n in os.listdir(runs_dir)
                             if any(n.startswith(p) for p in a.prefix) and os.path.exists(os.path.join(runs_dir, n, 'drive.json')))
    ms, kept = [], []
    for name in names:
        run = os.path.join(runs_dir, name)
        m, rj, ins = phase2.measure(run)
        m['p4'] = extra(run, m)
        ms.append(m)
        kept.append((name, rj, ins, m))
    text = json.loads(json.dumps(tables(ms, a.label)).replace(HOME, '~'))
    print(text)
    if a.out:
        os.makedirs(a.out, exist_ok=True)
        for name, rj, ins, m in kept:
            d = os.path.join(a.out, name)
            os.makedirs(d, exist_ok=True)
            for fname, obj in (('run.json', rj), ('instructions.json', ins), ('phase4.json', m)):
                json.dump(tilde(obj), open(os.path.join(d, fname), 'w'), indent=1)
        json.dump(tilde([{k: v for k, v in m.items() if k != 'brief_texts'} for m in ms]), open(os.path.join(a.out, 'results.json'), 'w'), indent=1)
        open(os.path.join(a.out, 'summary.md'), 'w').write(text)


if __name__ == '__main__':
    main()
