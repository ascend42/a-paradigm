#!/usr/bin/env python3
"""Builds run.json and instructions.json for one run from its raw files.

usage: record.py <run-dir>

Reads <run>/setup.json (written by run.py before launch), drive.json, stream.jsonl, hooks/*.jsonl and
debug.log. Can be re-run at any time: it only reads the raw files, so a fix here costs no model run.

run.json          versions, models observed, flags, times, exit status, tokens and cost, what the
                  session had loaded (MCP servers, plugins, agents), and the verdict.
instructions.json the instruction-file record, three ways, plus the debug lines naming CLAUDE.md.

Verdict: "ok", "void" (never counted; reasons listed) or "failed" (the task turn produced no result).
"""
import json
import os
import re
import sys

sys.dont_write_bytecode = True


def jl(path):
    out = []
    if os.path.exists(path):
        for line in open(path, errors='replace'):
            line = line.strip()
            if line:
                try:
                    out.append(json.loads(line))
                except Exception:
                    pass
    return out


def text_of(content):
    if isinstance(content, str):
        return content
    parts = []
    for part in content or []:
        if isinstance(part, dict):
            parts.append(part.get('text') if isinstance(part.get('text'), str) else json.dumps(part))
        else:
            parts.append(str(part))
    return '\n'.join(parts)


def read_stream(run):
    """Stream events in order, each tagged with the driver's phase and session number."""
    phase, sess = None, None
    events = []
    for ev in jl(os.path.join(run, 'stream.jsonl')):
        if ev.get('type') == 'p9_turn':
            phase, sess = ev['phase'], ev['session']
            continue
        ev['_phase'], ev['_session'] = phase, sess
        events.append(ev)
    return events


def build(run):
    setup = json.load(open(os.path.join(run, 'setup.json')))
    drive = json.load(open(os.path.join(run, 'drive.json'))) if os.path.exists(os.path.join(run, 'drive.json')) else {}
    events = read_stream(run)
    hooks = {name[:-6]: jl(os.path.join(run, 'hooks', name))
             for name in (os.listdir(os.path.join(run, 'hooks')) if os.path.isdir(os.path.join(run, 'hooks')) else [])
             if name.endswith('.jsonl')}
    proj = setup['project_dir']
    token = setup['token']

    inits = [e for e in events if e.get('type') == 'system' and e.get('subtype') == 'init']
    init = inits[0] if inits else {}
    results = [e for e in events if e.get('type') == 'result']

    # Models, from the events themselves.
    main_models, sub = set(), {}
    for e in events:
        if e.get('type') == 'system' and e.get('subtype') == 'task_started':
            sub.setdefault(e.get('task_id'), {}).update(
                agent_id=e.get('task_id'), agent_type=e.get('subagent_type'), phase=e['_phase'],
                tool_use_id=e.get('tool_use_id'), background=e.get('is_backgrounded'), prompt=e.get('prompt'))
    by_tool_use = {s.get('tool_use_id'): s for s in sub.values()}
    for e in events:
        if e.get('type') != 'assistant':
            continue
        model = (e.get('message') or {}).get('model')
        parent = e.get('parent_tool_use_id')
        if not parent:
            if model:
                main_models.add(model)
        else:
            s = by_tool_use.get(parent)
            if s is None:
                s = sub.setdefault(e.get('agent_id') or parent, {'agent_id': e.get('agent_id'), 'phase': e['_phase']})
                by_tool_use[parent] = s
            s.setdefault('models_in_stream', [])
            if model and model not in s['models_in_stream']:
                s['models_in_stream'].append(model)
    for h in hooks.get('SubagentStop', []):
        d = h['stdin']
        s = sub.setdefault(d.get('agent_id'), {'agent_id': d.get('agent_id')})
        s['agent_type'] = s.get('agent_type') or d.get('agent_type')
        s['phase'] = s.get('phase') or h.get('_phase')
        s['model_at_subagent_stop'] = d.get('model')
        s['final_message_chars'] = len(d.get('last_assistant_message') or '')
    subagents = []
    for s in sub.values():
        subagents.append({k: s.get(k) for k in ('agent_id', 'agent_type', 'phase', 'background', 'models_in_stream',
                                                 'model_at_subagent_stop', 'final_message_chars')})

    def result_row(e):
        u = e.get('usage') or {}
        return {'phase': e['_phase'], 'session': e['_session'], 'subtype': e.get('subtype'),
                'terminal_reason': e.get('terminal_reason'), 'num_turns': e.get('num_turns'),
                'duration_ms': e.get('duration_ms'), 'total_cost_usd': e.get('total_cost_usd'),
                'input_tokens': u.get('input_tokens'), 'output_tokens': u.get('output_tokens'),
                'cache_read_input_tokens': u.get('cache_read_input_tokens'),
                'cache_creation_input_tokens': u.get('cache_creation_input_tokens'),
                'model_usage': e.get('modelUsage'), 'permission_denials': e.get('permission_denials') or []}

    rows = [result_row(e) for e in results]
    task_rows = [r for r in rows if r['phase'] == 'task']
    task = task_rows[-1] if task_rows else None

    # --- the instruction-file record ---
    claude_md = os.path.join(proj, 'CLAUDE.md')
    loaded = [{'file_path': h['stdin'].get('file_path'), 'memory_type': h['stdin'].get('memory_type'),
               'load_reason': h['stdin'].get('load_reason'), 'phase': h.get('_phase'),
               'agent_id': h['stdin'].get('agent_id')} for h in hooks.get('InstructionsLoaded', [])]

    def same(a, b):
        try:
            return os.path.realpath(a) == os.path.realpath(b)
        except Exception:
            return a == b

    hook_ok = any(l['file_path'] and same(l['file_path'], claude_md) for l in loaded)
    foreign = sorted({l['file_path'] for l in loaded
                      if l['file_path'] and not os.path.realpath(l['file_path']).startswith(os.path.realpath(proj) + os.sep)})

    def last_result_text(phase):
        r = [e for e in results if e['_phase'] == phase]
        return (r[-1].get('result') or '') if r else None

    def tools_used(phase, main_only):
        n = 0
        for e in events:
            if e.get('type') == 'assistant' and e['_phase'] == phase and (not main_only or not e.get('parent_tool_use_id')):
                n += sum(1 for c in (e.get('message') or {}).get('content') or [] if c.get('type') == 'tool_use')
        return n

    main_answer = last_result_text('probe_main')
    sub_stops = [h for h in hooks.get('SubagentStop', []) if h.get('_phase') == 'probe_sub']
    sub_answer, sub_source, sub_type = None, None, None
    if sub_stops:
        sub_answer = sub_stops[-1]['stdin'].get('last_assistant_message')
        sub_source = 'SubagentStop.last_assistant_message'
        sub_type = sub_stops[-1]['stdin'].get('agent_type')
    else:
        notes = [e for e in events if e.get('type') == 'system' and e.get('subtype') == 'task_notification' and e['_phase'] == 'probe_sub']
        if notes:
            sub_answer, sub_source = notes[-1].get('summary'), 'stream task_notification.summary'
    sub_started = [s for s in sub.values() if s.get('phase') == 'probe_sub' and s.get('prompt') is not None]
    question = setup['fixed_question'].strip()
    debug_lines = []
    dbg = os.path.join(run, 'debug.log')
    if os.path.exists(dbg):
        for line in open(dbg, errors='replace'):
            if 'CLAUDE.md' in line or 'CLAUDE.local.md' in line:
                debug_lines.append(line.rstrip('\n')[:600])
    instructions = {
        'run': setup['name'], 'token': token, 'project_claude_md': claude_md,
        'a_token_in_file': token in open(claude_md).read() if os.path.exists(claude_md) else False,
        'b_instructions_loaded_hook': {'lines': loaded, 'project_claude_md_logged': hook_ok, 'files_outside_project': foreign},
        'c_fixed_question': {
            'question': question, 'probe_mode': drive.get('probe_mode'),
            'main': {'answer': main_answer, 'quotes_token': bool(main_answer and token in main_answer),
                     'names_project_claude_md': bool(main_answer and claude_md in main_answer),
                     'tool_calls_in_turn': tools_used('probe_main', True)},
            'subagent': {'agent_type': sub_type or (sub_started[-1].get('agent_type') if sub_started else None),
                         'answer': sub_answer, 'answer_source': sub_source,
                         # A paradigm:* agent that answers without a receipt is asked once by the product's SubagentStop hook
                         # (9.0 phase 1), so one probe agent can stop twice. The record is about what the subagent was GIVEN:
                         # any of its replies quoting the token counts, and every reply is kept.
                         'quotes_token': any(token in (h['stdin'].get('last_assistant_message') or '') for h in sub_stops) if sub_stops
                                         else bool(sub_answer and token in sub_answer),
                         'stops_in_probe': len(sub_stops),
                         'answers_all': [h['stdin'].get('last_assistant_message') for h in sub_stops],
                         'names_project_claude_md': bool(sub_answer and claude_md in sub_answer),
                         'prompt_was_exactly_the_question': bool(sub_started and (sub_started[-1].get('prompt') or '').strip() == question),
                         'prompt_given': sub_started[-1].get('prompt') if sub_started else None}},
        'debug_file_lines_naming_claude_md': debug_lines[:60],
        'debug_file_lines_total': len(debug_lines),
    }

    # --- contamination ---
    servers = [(s.get('name'), s.get('status')) for s in init.get('mcp_servers') or []]
    # Plugins the Claude Code binary carries (path "builtin") are part of the host, not of the user's setup.
    plugins = [p.get('name') if isinstance(p, dict) else p for p in init.get('plugins') or []
               if not (isinstance(p, dict) and p.get('path') == 'builtin')]
    exp_servers, exp_plugins = set(setup['expected_mcp_servers']), set(setup['expected_plugins'])
    starts = hooks.get('SessionStart', [])
    which = starts[0].get('_which_paradigm') if starts else None
    shim = setup.get('shim') or os.path.join(run, 'bin', 'paradigm')
    path_probe = None
    for e in events:
        if e.get('type') == 'user' and e['_phase'] == 'probe_path' and isinstance((e.get('message') or {}).get('content'), list):
            for c in e['message']['content']:
                if c.get('type') == 'tool_result':
                    path_probe = text_of(c.get('content'))[:400]

    reasons = []
    if not instructions['a_token_in_file']:
        reasons.append('the token is not in the project CLAUDE.md')
    if not hook_ok:
        reasons.append('no InstructionsLoaded line for the project CLAUDE.md')
    if not instructions['c_fixed_question']['main']['quotes_token']:
        reasons.append('main session did not quote the token' if main_answer is not None else 'main session was not asked the fixed question')
    if not instructions['c_fixed_question']['subagent']['quotes_token']:
        reasons.append('subagent did not quote the token' if sub_answer is not None else 'no subagent answered the fixed question')
    if foreign:
        reasons.append('instruction files from outside the project were loaded: ' + ', '.join(foreign))
    extra = sorted(n for n, _ in servers if n not in exp_servers)
    if extra:
        reasons.append('MCP servers that are not part of the run: ' + ', '.join(extra))
    missing = sorted(n for n in exp_servers if (n, 'connected') not in servers)
    if missing:
        reasons.append('expected MCP server not connected: ' + ', '.join(missing))
    extra_p = sorted(p for p in plugins if p not in exp_plugins)
    if extra_p:
        reasons.append('plugins that are not part of the run: ' + ', '.join(extra_p))
    if sorted(p for p in exp_plugins if p not in plugins):
        reasons.append('expected plugin not loaded')
    if starts and which != shim:
        reasons.append(f'hooks resolve `paradigm` to {which}, not the run shim')
    if not starts:
        reasons.append('the harness SessionStart hook did not fire (harness hooks not loaded)')
    if path_probe is not None and shim not in path_probe:
        reasons.append(('the Bash tool resolves `paradigm` to something other than the run shim: ' + path_probe.splitlines()[0][:120])
                       if path_probe.strip() else 'the Bash tool found no `paradigm`')

    # Phase 2 rules. The arm says what it expects of the brief index and whether it needs the trust marker.
    expect = setup.get('arm_brief_expectation') or {}
    sessions_dir = os.path.join(proj, '.paradigm', '.sessions')
    index_file = os.path.join(proj, '.paradigm', '.brief', 'index')

    def description_of(lines):
        if lines is None:
            return None
        return 'on' if 'description on' in lines else ('off' if 'description off' in lines else 'unstated')

    header_after = ([l for l in open(index_file).read().splitlines() if not l.startswith('root ')]
                    if os.path.exists(index_file) else None)
    sid = init.get('session_id')
    marker = bool(sid and os.path.exists(os.path.join(sessions_dir, f'{sid}.brief-ok')))
    brief = {'expected': expect, 'index_header_at_setup': setup.get('brief_index_header_at_setup'), 'index_header_after': header_after,
             'description_at_setup': description_of(setup.get('brief_index_header_at_setup')), 'description_after': description_of(header_after),
             'session_id': sid, 'trust_marker_written': marker,
             'session_files': sorted(os.listdir(sessions_dir)) if os.path.isdir(sessions_dir) else []}
    if expect.get('description'):
        for when in ('description_at_setup', 'description_after'):
            if brief[when] != expect['description']:
                reasons.append(f"brief index header says description {brief[when]} ({when[12:].replace('_', ' ')}), the arm needs {expect['description']}")
    if expect.get('needs_marker') and not marker:
        reasons.append('SessionStart did not write the trust marker <session>.brief-ok in an arm that needs briefs')

    # 9.0 security build: the hooks deliver index text only when the index's nonce equals the one `reindex` kept in
    # the machine state folder, which for a run is <run>/learn/machine. Checked only for an index that carries a
    # nonce line (a build before it has none), so earlier runs read as they did.
    learn = os.path.join(setup.get('resources_dir') or run, 'learn')
    nonce_line = next((l for l in (header_after or []) if l.startswith('nonce ')), None)
    nonce_file = os.path.join(learn, 'machine', 'brief-trust', os.path.realpath(proj).lstrip('/'), 'nonce')
    machine_nonce = None
    if os.path.isfile(nonce_file) and not os.path.islink(nonce_file):
        lines = open(nonce_file, errors='replace').read().splitlines()
        machine_nonce = lines[0].strip() if lines else None
    brief.update(index_has_nonce=nonce_line is not None, machine_nonce_found=machine_nonce is not None,
                 nonce_matches_machine=bool(nonce_line and machine_nonce and nonce_line.split(' ', 1)[1].strip() == machine_nonce))
    if nonce_line is not None and expect.get('needs_marker') and not brief['nonce_matches_machine']:
        reasons.append("the brief index's nonce is not the one in the run's own machine home (learn/machine/brief-trust): no brief could be trusted")

    # 9.0 security build: session state, the trust nonce and the note index live in the machine home. A run whose
    # project shows up in the REAL one leaked, and is VOID. Read only; checked for runs set up with the listing.
    leak = None
    if setup.get('real_state_before') is not None:
        real = setup['real_state_dir']
        now = sorted(os.listdir(real)) if os.path.isdir(real) else []
        rp = os.path.realpath(proj)
        ids = sorted({n for sub in ('machine', 'projects') for n in (os.listdir(os.path.join(learn, sub)) if os.path.isdir(os.path.join(learn, sub)) else [])
                      if n.startswith('h-')})
        home = os.path.expanduser('~')
        found = [os.path.join(real, n) for n in ids if os.path.exists(os.path.join(real, n))]
        for cand in (os.path.join(real, 'brief-trust', rp.lstrip('/')), os.path.join(home, '.paradigm', 'state-at' + rp),
                     os.path.join(home, '.paradigm', 'machine', 'brief-trust', rp.lstrip('/'))):
            if os.path.exists(cand):
                found.append(cand)
        leak = {'real_state_dir': real, 'entries_before': len(setup['real_state_before']), 'entries_after': len(now),
                'new_entries_since_setup': sorted(set(now) - set(setup['real_state_before'])), 'run_project_ids': ids, 'run_found_in_real_home': found}
        if found:
            reasons.append('the run reached the real machine home: ' + ', '.join(found))

    if not task:
        verdict = 'failed'
        reasons.insert(0, 'the task turn produced no result event')
    else:
        verdict = 'void' if reasons else 'ok'

    def total(key):
        vals = [r[key] for r in rows if isinstance(r.get(key), (int, float))]
        return vals

    run_json = {
        'run': setup['name'], 'verdict': verdict, 'void_reasons': reasons,
        'pair': setup['pair'], 'task': setup['task'], 'arm': setup['arm'], 'options': setup['options'],
        'arm_env': setup.get('arm_env'), 'arm_setup_env': setup.get('arm_setup_env'), 'brief': brief, 'real_home_check': leak,
        'claude_code': {'binary': setup['claude_bin'], 'version_from_binary': setup['claude_version'],
                        'version_in_stream': init.get('claude_code_version')},
        'model': {'requested': setup['model'], 'session_init': init.get('model'),
                  'main_observed_in_stream': sorted(main_models), 'subagents': subagents},
        'paradigm': setup['paradigm'],
        'flags': drive.get('argv') or setup['argv'], 'env_names': setup['env_names'],
        'permission_mode': init.get('permissionMode'),
        'started': drive.get('started'), 'ended': drive.get('ended'), 'wall_s': drive.get('wall_s'),
        'exit_status': drive.get('exit_status'), 'sessions': drive.get('sessions'), 'probe_mode': drive.get('probe_mode'),
        'other_harness_runs_active_at_start': setup.get('other_runs_active'),
        'loaded': {'mcp_servers': [{'name': n, 'status': s} for n, s in servers], 'plugins': init.get('plugins'),
                   'agents': init.get('agents'), 'tool_count': len(init.get('tools') or []),
                   'mcp_tool_prefixes': sorted({'__'.join(t.split('__')[:2]) for t in init.get('tools') or [] if t.startswith('mcp__')}),
                   'hook_env_paradigm': which, 'bash_tool_paradigm': path_probe},
        'task_turn': task,
        'all_turns': [{k: r[k] for k in ('phase', 'session', 'subtype', 'num_turns', 'total_cost_usd')} for r in rows],
        'cost_usd_reported_last': rows[-1]['total_cost_usd'] if rows else None,
        'cost_usd_task_turn': task['total_cost_usd'] if task else None,
    }
    json.dump(run_json, open(os.path.join(run, 'run.json'), 'w'), indent=1)
    json.dump(instructions, open(os.path.join(run, 'instructions.json'), 'w'), indent=1)
    return run_json, instructions


if __name__ == '__main__':
    if len(sys.argv) != 2:
        sys.exit(__doc__)
    rj, ins = build(sys.argv[1].rstrip('/'))
    print(f"{rj['run']}: {rj['verdict']}" + (' (' + '; '.join(rj['void_reasons']) + ')' if rj['void_reasons'] else ''))
