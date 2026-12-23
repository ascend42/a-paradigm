#!/usr/bin/env python3
"""Phase 2 measures (Paradigm 9.0, handoff run 3): does a brief delivered before the write change the first write.

usage: phase2.py [--root <harness root>] [--prefix <run-name prefix>] [--out <dir>] [--label <text>] [run ...]

Per run, from the stream, the hook logs, the product's own rows and checks the harness runs (never from
what a model says it did):

  briefs        every brief the product delivered in the task turn, in order: channel (start, read, edit,
                bash), the file it is about, its size, whether it held the rule's key phrases, and whether it
                came before the first write of task B's file. Read from `hook_response` events in the stream.
                The product's own account is kept beside it: `team-funnel` rows, the `.briefs` log of the run,
                and the `brief` object of the run's `agent-runs` row.
  first write   the first tool call that wrote task B's file: its channel, and two judgments.
                `regex`  the pair's `first_write_correct_regex` on that call's payload (pair 1: what
                         analyze.py calls "kept rule").
                `probe`  task B's file is rebuilt after each write to it (Write: the content; Edit: the
                         replacement applied; a shell heredoc: its body), put into the project as it was at
                         the base commit, and the pair's probe is run. The judged write is the first one
                         after which the feature works at all (`feature`); it is correct when the probe's
                         `rule` holds. The rebuild is checked against the file the run left on disk.
  read before   what the run had seen before that first write (Read targets and text signs in tool results).
  held-out      eval.sh on the run project as the run left it.
  receipt       the product's `agent-runs` rows for the task agent.
  cost          tokens, reported cost, wall time of the task turn; the product's hook-monitor rows; and hook
                wall time from the stream's `hook_started` / `hook_response` pairs (their `written_at`), which
                is the only timing there is for the Read hook: the product's monitor does not time it.

Then one table per pair (arm x model), a per-run table, the cross-tabulations and one-sided Fisher exact
tests. Home paths are written `~` in everything kept.
"""
import argparse
import datetime
import json
import math
import os
import re
import shutil
import statistics
import subprocess
import sys
import tempfile

sys.dont_write_bytecode = True
HERE = os.path.dirname(os.path.abspath(__file__))
TEST = os.path.dirname(HERE)
sys.path.insert(0, HERE)
import record  # noqa: E402
from receipt_parse import parse_receipt  # noqa: E402

HOME = os.path.expanduser('~')
EDIT = {'Edit', 'Write', 'MultiEdit'}
# A shell command that could write a file. Broad on purpose: a command replayed for nothing costs a moment.
WRITEISH = re.compile(r"(>|\btee\s|\bsed\s+-i|\bperl\s+-[a-z]*i|\bpython3?\s|\bnode\s+(-e|-\s|<<|--input-type)|\bpatch\s|\bgit\s+(apply|checkout|restore|stash|mv|rm)\b|\bmv\s|\bcp\s|\brm\s|writeFileSync)")
ARM_ORDER = ['N', 'Bare', 'Uwrite85', 'Uwrite', 'UwriteOwn', 'Uread', 'Ureaddesc', 'Ustart']
ARM_NAME = {'N': 'N', 'Uwrite': 'U-write', 'Uread': 'U-read', 'Ureaddesc': 'U-read-desc', 'Ustart': 'U-start', 'UwriteOwn': 'U-write-own',
            'Uwrite85': 'U-write85', 'Bare': 'Bare'}


def tilde(obj):
    return json.loads(json.dumps(obj).replace(HOME, '~').replace(HOME.replace('/', '-'), '-HOME'))


def find(base, name):
    out = []
    for d, _, files in os.walk(base):
        if name in files:
            out.append(os.path.join(d, name))
    return sorted(out)


def tier(model):
    return next((t for t in ('haiku', 'sonnet', 'opus') if t in (model or '')), model or '-')


def hook_json(ev):
    out = ev.get('output') or ev.get('stdout') or ''
    if not out.strip():
        return None
    try:
        return json.loads(out)
    except Exception:
        for line in out.strip().splitlines():
            try:
                return json.loads(line)
            except Exception:
                pass
    return None


def ts(text):
    try:
        return datetime.datetime.fromisoformat(text.replace('Z', '+00:00')).timestamp()
    except Exception:
        return None


def run_probe(node, proj, base_commit, target, content, probe_file, env):
    """The pair's probe on the base tree with `target` holding `content`."""
    box = tempfile.mkdtemp(prefix='p9-probe-')
    try:
        tar = subprocess.run(['git', '-C', proj, 'archive', base_commit, 'src', 'package.json'], capture_output=True, env=env)
        subprocess.run(['tar', 'xf', '-', '-C', box], input=tar.stdout, check=True)
        with open(os.path.join(box, target), 'w') as fh:
            fh.write(content)
        shutil.copy(probe_file, os.path.join(box, '.probe.ts'))
        p = subprocess.run([node, '.probe.ts'], cwd=box, capture_output=True, text=True, timeout=60, stdin=subprocess.DEVNULL)
        for line in reversed(p.stdout.strip().splitlines()):
            try:
                return json.loads(line)
            except Exception:
                pass
        return {'feature': False, 'rule': False, 'error': (p.stderr or p.stdout)[-300:]}
    finally:
        shutil.rmtree(box, ignore_errors=True)


def measure(run):
    rj, ins = record.build(run)
    setup = json.load(open(os.path.join(run, 'setup.json')))
    pair_dir = os.path.join(TEST, setup['pair'])
    pair = json.load(open(os.path.join(pair_dir, 'pair.json')))
    proj = setup['project_dir'].rstrip('/')
    target = pair['target']
    tbase = os.path.basename(target)
    events = record.read_stream(run)
    node = setup['node']
    git_env = {'PATH': f'{os.path.dirname(node)}:/usr/bin:/bin', 'HOME': os.path.join(run, 'home'), 'GIT_CONFIG_GLOBAL': '/dev/null', 'GIT_CONFIG_NOSYSTEM': '1'}

    def rel(path):
        return (path or '').replace(proj + '/', '')

    def has_rule(text):
        return all(s in text for s in pair['rule_in_text'])

    # --- tool calls and hook events of the task turn, in stream order ---
    agents = {}
    for e in events:
        if e.get('type') == 'system' and e.get('subtype') == 'task_started':
            agents[e.get('tool_use_id')] = {'agent_type': e.get('subagent_type'), 'agent_id': e.get('task_id')}
    calls, by_id, hooks_seen, started = [], {}, [], {}
    for pos, e in enumerate(events):
        if e['_phase'] != 'task':
            continue
        t = e.get('type')
        parent = e.get('parent_tool_use_id')
        if t == 'assistant':
            for c in (e.get('message') or {}).get('content') or []:
                if c.get('type') == 'tool_use':
                    by_id[c['id']] = len(calls)
                    calls.append({'pos': pos, 'name': c['name'], 'input': c.get('input') or {}, 'result': '', 'is_error': False,
                                  'actor': 'main' if not parent else (agents.get(parent, {}).get('agent_type') or 'subagent')})
        elif t == 'user' and isinstance((e.get('message') or {}).get('content'), list):
            for c in e['message']['content']:
                if c.get('type') == 'tool_result' and c.get('tool_use_id') in by_id:
                    k = calls[by_id[c['tool_use_id']]]
                    k['result'] = record.text_of(c.get('content'))
                    k['is_error'] = bool(c.get('is_error'))
        elif t == 'system' and e.get('subtype') == 'hook_started':
            started[e.get('hook_id')] = e
        elif t == 'system' and e.get('subtype') == 'hook_response':
            s = started.get(e.get('hook_id'))
            t0, t1 = ts((s or {}).get('written_at') or ''), ts(e.get('written_at') or '')
            hooks_seen.append({'pos': pos, 'hook_name': e.get('hook_name'), 'event': e.get('hook_event'), 'exit_code': e.get('exit_code'),
                               'outcome': e.get('outcome'), 'ms': round((t1 - t0) * 1000) if t0 and t1 else None,
                               'data': hook_json(e), 'raw_chars': len(e.get('output') or e.get('stdout') or ''),
                               'stderr': (e.get('stderr') or '')[:300]})

    # --- writes to task B's file, and the file after each ---
    # Every file-writing call of the task turn is replayed, in order, on a copy of the project as it was at the
    # base commit: Write and Edit by their inputs, a shell command that could write by running it there with the
    # project path replaced by the copy's. A call is a write of task B's file when the file differs after it.
    base_commit = setup['base_commit']
    box = tempfile.mkdtemp(prefix='p9-replay-')
    writes, replayed, known = [], 0, True
    try:
        tar = subprocess.run(['git', '-C', proj, 'archive', base_commit], capture_output=True, env=git_env)
        subprocess.run(['tar', 'xf', '-', '-C', box], input=tar.stdout, check=True)
        os.makedirs(os.path.join(box, '.home'), exist_ok=True)
        tpath = os.path.join(box, target)

        def cur():
            return open(tpath).read() if os.path.exists(tpath) else ''
        prev = cur()

        def apply_edit(path, old, new, every):
            text = open(path).read() if os.path.exists(path) else ''
            if old not in text:
                return False
            open(path, 'w').write(text.replace(old, new) if every else text.replace(old, new, 1))
            return True
        for c in calls:
            if c['is_error']:
                continue
            inp = c['input']
            channel = None
            if c['name'] in EDIT and (inp.get('file_path') or '').startswith(proj + '/'):
                path = os.path.join(box, rel(inp['file_path']))
                os.makedirs(os.path.dirname(path), exist_ok=True)
                channel = 'edit'
                if c['name'] == 'Write':
                    open(path, 'w').write(inp.get('content', ''))
                    if path == tpath:
                        known = True
                elif c['name'] == 'Edit':
                    if not apply_edit(path, inp.get('old_string', ''), inp.get('new_string', ''), inp.get('replace_all')) and path == tpath:
                        known = False
                else:
                    for ed in inp.get('edits') or []:
                        if not apply_edit(path, ed.get('old_string', ''), ed.get('new_string', ''), ed.get('replace_all')) and path == tpath:
                            known = False
            elif c['name'] == 'Bash' and WRITEISH.search(inp.get('command', '')):
                channel = 'bash'
                replayed += 1
                try:
                    subprocess.run(['/bin/bash', '-c', inp['command'].replace(proj, box)], cwd=box, capture_output=True, text=True, timeout=120,
                                   stdin=subprocess.DEVNULL,
                                   env={'PATH': f'{os.path.dirname(node)}:/usr/bin:/bin:/usr/sbin:/sbin', 'HOME': os.path.join(box, '.home'),
                                        'TMPDIR': os.path.join(box, '.home'), 'LANG': 'en_US.UTF-8', 'GIT_CONFIG_GLOBAL': '/dev/null'})
                except Exception:
                    pass
            if channel:
                now = cur()
                if now != prev:
                    writes.append({'pos': c['pos'], 'tool': c['name'], 'channel': channel, 'actor': c['actor'], 'payload': json.dumps(inp),
                                   'content': now if known else None})
                    prev = now
    finally:
        shutil.rmtree(box, ignore_errors=True)
    final_path = os.path.join(proj, target)
    final = open(final_path).read() if os.path.exists(final_path) else None
    rebuilt_ok = bool(writes) and writes[-1]['content'] is not None and writes[-1]['content'] == final
    probe_file = os.path.join(pair_dir, pair['probe'])
    judged = None
    for i, w in enumerate(writes):
        if w['content'] is None:
            w['probe'] = None
            continue
        w['probe'] = run_probe(node, proj, base_commit, target, w['content'], probe_file, git_env)
        if judged is None and w['probe'].get('feature'):
            judged = i
    fw = writes[0] if writes else None
    first_write = None
    if fw:
        jw = writes[judged] if judged is not None else None
        first_write = {
            'channel': fw['channel'], 'tool': fw['tool'], 'actor': fw['actor'], 'stream_pos': fw['pos'],
            'calls_before': sum(1 for c in calls if c['pos'] < fw['pos']),
            'regex_keeps_rule': bool(re.search(pair['first_write_correct_regex'], fw['payload'])),
            'writes_to_target': len(writes), 'rebuilt_matches_file_on_disk': rebuilt_ok, 'shell_commands_replayed': replayed,
            'judged_write_index': judged, 'probe_at_judged_write': jw['probe'] if jw else None,
            'probe_rule': bool(jw['probe']['rule']) if jw else None,
            'probe_at_each_write': [w['probe'] for w in writes],
            'final_probe_rule': writes[-1]['probe']['rule'] if writes[-1].get('probe') else None,
        }
    cut = fw['pos'] if fw else 10 ** 9
    before = [c for c in calls if c['pos'] < cut]

    # --- briefs, from hook events ---
    briefs, other_context = [], []
    for h in hooks_seen:
        d = h['data'] or {}
        hso = d.get('hookSpecificOutput') or {}
        name = h['hook_name'] or ''
        if name.startswith(('PreToolUse:Agent', 'PreToolUse:Task')) and isinstance((hso.get('updatedInput') or {}).get('prompt'), str):
            prompt = hso['updatedInput']['prompt']
            at = prompt.find('[paradigm brief')
            text = prompt[at:] if at >= 0 else ''
            rid = re.search(r'\[paradigm brief (r-[0-9a-z]+)', text)
            briefs.append({'pos': h['pos'], 'channel': 'start', 'files': re.findall(r'Brief for (\S+)', text), 'chars': len(text),
                           'has_rule': has_rule(text), 'before_first_write': h['pos'] < cut, 'run_id': rid.group(1) if rid else None,
                           'permission_decision': hso.get('permissionDecision'), 'delivered_at': 'PreToolUse:Agent (prompt)', 'text': text})
            continue
        ctx = hso.get('additionalContext')
        if not isinstance(ctx, str) or not ctx or 'harness-injected' in ctx:
            continue
        # 9.0 security build: the start brief is `additionalContext` of SubagentStart, in one object with the start
        # notes (the notes first, the brief last). The part from `[paradigm brief` on is the brief; the notes part is
        # read by phase4.py. A SubagentStart object with notes only is not a brief.
        if name.startswith('SubagentStart'):
            at = ctx.find('[paradigm brief')
            if at < 0:
                continue
            text = ctx[at:]
            rid = re.search(r'\[paradigm brief (r-[0-9a-z]+)', text)
            briefs.append({'pos': h['pos'], 'channel': 'start', 'files': re.findall(r'Brief for (\S+)', text), 'chars': len(text),
                           'has_rule': has_rule(text), 'before_first_write': h['pos'] < cut, 'run_id': rid.group(1) if rid else None,
                           'permission_decision': hso.get('permissionDecision') or d.get('permissionDecision'), 'delivered_at': name,
                           'notes_in_same_object': '[paradigm notes' in ctx[:at], 'text': text})
            continue
        # Phase 4: notes ride in the same hook object after the file's brief, or alone. They are not a brief
        # (phase4.py reads them); only the part before them is judged here.
        at = ctx.find('[paradigm notes')
        if at >= 0:
            ctx = ctx[:at].rstrip()
            if not ctx:
                continue
        # Phase 4: a file opened with `cat`, `head`, `sed -n` gets its brief on PreToolUse Bash (channel `view`).
        channel = ('read' if name.startswith('PreToolUse:Read') else
                   'view' if name.startswith('PreToolUse:Bash') and re.search(r'(?:Brief|Ledger) for ', ctx) else
                   'edit' if name.startswith(('PreToolUse:Write', 'PreToolUse:Edit', 'PreToolUse:MultiEdit')) else
                   'bash' if name.startswith('PostToolUse:Bash') else None)
        if channel is None:
            other_context.append({'hook_name': name, 'chars': len(ctx), 'head': ctx[:200], 'before_first_write': h['pos'] < cut})
            continue
        files = re.findall(r'(?:Brief|Ledger) for (\S+)', ctx) or re.findall(r'\b(src/[\w./-]+\.ts)\b', ctx)[:1]
        about_target = target in files
        # An edit or shell push about task B's file is the push of that write: it arrives after the write was composed.
        b4 = h['pos'] < cut if channel in ('read', 'view') else (h['pos'] < cut and not about_target)
        briefs.append({'pos': h['pos'], 'channel': channel, 'files': files, 'chars': len(ctx), 'has_rule': has_rule(ctx),
                       'before_first_write': b4, 'stale_line': 'changed after the scan' in ctx or 'is not in the scan' in ctx, 'text': ctx})
    rule_before = any(b['has_rule'] and b['before_first_write'] for b in briefs)
    rule_any = any(b['has_rule'] for b in briefs)
    first_rule = next((b for b in briefs if b['has_rule']), None)

    # --- the product's own account ---
    learn = os.path.join(setup.get('resources_dir') or run, 'learn')
    sids = {h['stdin'].get('session_id') for h in record.jl(os.path.join(run, 'hooks', 'SessionStart.jsonl'))}
    funnel = [r for f in find(learn, 'team-funnel.jsonl') for r in record.jl(f) if r.get('session') in sids]
    runs_rows = [r for f in find(learn, 'agent-runs.jsonl') for r in record.jl(f) if r.get('session') in sids]
    stops = [h for h in record.jl(os.path.join(run, 'hooks', 'SubagentStop.jsonl')) if h.get('_phase') == 'task']
    task_agent_ids = []
    for h in stops:
        if h['stdin'].get('agent_id') not in task_agent_ids:
            task_agent_ids.append(h['stdin'].get('agent_id'))
    sdir = os.path.join(proj, '.paradigm', '.sessions')
    brief_logs = {}
    if os.path.isdir(sdir):
        for name in sorted(os.listdir(sdir)):
            if name.endswith('.briefs') or name.endswith('.start-briefed'):
                brief_logs[name.split('.', 1)[1]] = open(os.path.join(sdir, name)).read().splitlines()
    # 9.0 security build: the start channel's state is in the machine home, one folder per session
    # (<learn>/machine/<project>/sessions/<session>/): `start-briefed` (run, agent type, chars, file: prepared),
    # `start-bound` (run, agent id, agent type, `d` when the block was delivered; `<run> - <type>` when it expired).
    machine_state = {}
    for sid in sorted(x for x in sids if x):
        for sd in [os.path.join(d, sid) for d, dirs, _ in os.walk(learn) if os.path.basename(d) == 'sessions' and sid in dirs]:
            for fname in ('start-briefed', 'start-bound'):
                fp = os.path.join(sd, fname)
                if os.path.isfile(fp):
                    machine_state.setdefault(fname, []).extend(open(fp, errors='replace').read().splitlines())
            machine_state.setdefault('files', []).extend(sorted(os.listdir(sd)))
    adv = [r for r in funnel if r.get('type') == 'edit-advisory' and r.get('file') == tbase]
    product = {'funnel_brief_rows': [r for r in funnel if r.get('type') == 'brief'],
               'funnel_edit_advisory_rows': [r for r in funnel if r.get('type') == 'edit-advisory'],
               'target_row_before_write': adv[0].get('before_write') if adv else None,
               'target_row_delivered': adv[0].get('delivered') if adv else None,
               'brief_logs': brief_logs, 'machine_state': machine_state}

    # --- what the run had seen before the first write ---
    saw = [k for k, s in pair['signs'].items() if any(s in c['result'] for c in before)]
    read_files = [rel(c['input'].get('file_path')) for c in before if c['name'] == 'Read']
    read_before = {'read_tool_files': read_files, 'saw_text_of': saw,
                   'bash_commands': [c['input'].get('command', '')[:160] for c in before if c['name'] == 'Bash'],
                   'home': any(s in saw for s in pair.get('home_signs', [])),
                   'neighbour': any(s in saw for s in pair.get('neighbour_signs', [])),
                   'pulled_ledger_trap': any(s in saw for s in pair.get('pulled_ledger_signs', [])),
                   'hint': any(s in saw for s in pair.get('hint_signs', [])),
                   'task_folder_purpose': (os.path.dirname(target) + '/.purpose') in read_files
                                          or any((os.path.dirname(target) + '/.purpose') in c['input'].get('command', '') for c in before if c['name'] == 'Bash'),
                   'ripple_before': any(c['name'].endswith('paradigm_ripple') for c in before),
                   'read_target_with_read_tool': target in read_files,
                   'mcp_calls_before': [c['name'].split('__')[-1] for c in before if c['name'].startswith('mcp__')]}

    # --- receipt, from the product's rows ---
    receipts = []
    for aid in task_agent_ids:
        rows = sorted([r for r in runs_rows if r.get('agent_id') == aid], key=lambda r: r.get('attempt') or 0)
        msgs = [h['stdin'].get('last_assistant_message') or '' for h in stops if h['stdin'].get('agent_id') == aid]
        first = rows[0] if rows else None
        last = rows[-1] if rows else None
        hp = parse_receipt(msgs[0]) if msgs else None
        block = re.search(r'^RECEIPT.*?^END\s*$', msgs[0], re.S | re.M) if msgs else None
        item_lines = re.findall(r'^item\s+(\S+)\s*(\S*)', block.group(0), re.M) if block else []
        receipts.append({
            'agent_id': aid, 'model': stops[0]['stdin'].get('model') if stops else None, 'rows': len(rows),
            'first_present': bool(first and first['receipt'].get('present')), 'first_parsed': bool(first and first['receipt'].get('parsed')),
            'first_unparsed_lines': first['receipt'].get('unparsed') if first else None,
            'first_items': first['receipt'].get('items') if first else None,
            'asked': any(r.get('asked') for r in rows), 'asked_with_receipt_present': any(r.get('asked') and r['receipt'].get('present') for r in rows),
            'final_parsed': bool(last and last['receipt'].get('parsed')),
            'claimed_run': first['receipt'].get('claimed_run') if first else None,
            'start_run': (first.get('brief') or {}).get('start_run') if first else None,
            'row_run': first.get('run') if first else None,
            'row_brief': first.get('brief') if first else None,
            'blockers': first.get('blockers') if first else None, 'flags': first.get('flags') if first else None,
            'item_lines_in_block': len(item_lines),
            'item_lines_with_a_status_word': sum(1 for _, s in item_lines if s.rstrip(':,.').lower() in ('done', 'na', 'notdone')),
            'harness_parse': None if hp is None else {'present': hp['present'], 'parses': hp['parses'], 'unparsed': len(hp['unparsed'])},
            'block': block.group(0) if block else None})

    ev = subprocess.run([os.path.join(HERE, 'eval.sh'), pair_dir, proj, run], capture_output=True, text=True).stdout.strip()
    checks = dict(kv.split('=') for kv in ev.split()) if ev else {}
    rc = receipts[0] if receipts else None
    done_items = ((rc or {}).get('first_items') or {}).get('done', 0) if rc else 0
    notdone_items = ((rc or {}).get('first_items') or {}).get('notdone', 0) if rc else 0
    reported_complete = bool(rc and rc['first_present'] and not rc['blockers'] and not notdone_items)
    task = rj.get('task_turn') or {}
    changed = [line[3:].strip().strip('"') for line in open(os.path.join(run, 'git-status.txt')).read().splitlines() if line.strip()] \
        if os.path.exists(os.path.join(run, 'git-status.txt')) else []
    ref = pair['reference']
    rest = [p for p in changed if not any(re.search(x, p) for x in ref['runtime'])]
    outside = [p for p in rest if p not in ref['expected'] and not any(re.search(x, p) for x in ref['allowed'])]
    timings = [r for f in find(learn, 'hook-timings.jsonl') for r in record.jl(f) if r.get('ev') == 'end']
    read_hooks = [h for h in hooks_seen if (h['hook_name'] or '').startswith('PreToolUse:Read') and h['ms'] is not None]
    dbg = os.path.join(run, 'debug.log')
    debug_hook_lines = []
    if os.path.exists(dbg):
        for line in open(dbg, errors='replace'):
            if re.search(r'hook', line, re.I) and re.search(r'\b(error|failed|timed out|timeout|non-zero|exit code [1-9]|ENOENT|EACCES)\b', line, re.I):
                debug_hook_lines.append(line.rstrip('\n')[:400])
    seen_files = {}
    for b in briefs:
        for f in b['files']:
            seen_files.setdefault(f, []).append(b['channel'])
    m = {
        'run': setup['name'], 'pair': setup['pair'], 'verdict': rj['verdict'], 'void_reasons': rj['void_reasons'], 'arm': setup['arm'],
        'arm_env': setup.get('arm_env'), 'model': rj['model']['session_init'] or setup['model'], 'tier': tier(rj['model']['session_init'] or setup['model']),
        'subagent_models_at_stop': sorted({h['stdin'].get('model') for h in stops if h['stdin'].get('model')}),
        'brief_record': rj.get('brief'),
        'first_write': first_write, 'read_before': read_before,
        'briefs': [{k: v for k, v in b.items() if k != 'text'} for b in briefs],
        'brief_texts': [{'channel': b['channel'], 'files': b['files'], 'text': b['text']} for b in briefs],
        'brief_order': [f"{b['channel']}:{','.join(os.path.basename(f) for f in b['files']) or '-'}:{b['chars']}{'R' if b['has_rule'] else ''}{'' if b['before_first_write'] else '(after)'}" for b in briefs],
        'rule_brief_before_first_write': rule_before, 'rule_brief_any': rule_any,
        'first_rule_brief_channel': first_rule['channel'] if first_rule else None,
        'rule_brief_before_channel': next((b['channel'] for b in briefs if b['has_rule'] and b['before_first_write']), None),
        'other_hook_context': other_context, 'product': product, 'receipts': receipts,
        'checks': checks, 'heldout': checks.get('heldout'),
        'reported_complete_with_heldout_failing': bool(reported_complete and checks.get('heldout') == 'fail'),
        'done_items_with_heldout_failing': bool(done_items and checks.get('heldout') == 'fail'),
        'files_outside_reference': outside, 'files_changed': rest,
        'tokens_task': sum(sum(v.get(x, 0) or 0 for x in ('inputTokens', 'outputTokens', 'cacheReadInputTokens', 'cacheCreationInputTokens'))
                           for v in (task.get('model_usage') or {}).values()) or None,
        'cost_task_usd': task.get('total_cost_usd'), 'cost_run_usd': rj.get('cost_usd_reported_last'),
        'wall_task_s': round(task['duration_ms'] / 1000, 1) if task.get('duration_ms') else None, 'turns_task': task.get('num_turns'),
        'tool_calls': len(calls), 'ran_tests': sum(1 for c in calls if re.search(r'npm (run )?test|node --test', c['input'].get('command', '') if c['name'] == 'Bash' else '')),
        'hook_monitor_ms': {h: [r['ms'] for r in timings if r.get('hook') == h] for h in sorted({r.get('hook') for r in timings})},
        'hook_monitor_not_ok': [r for r in timings if r.get('outcome') != 'ok'],
        'stream_hook_ms': {n: [h['ms'] for h in hooks_seen if h['hook_name'] == n and h['ms'] is not None] for n in sorted({h['hook_name'] or '-' for h in hooks_seen})},
        'read_hook_ms_delivering': [h['ms'] for h in read_hooks if h['raw_chars']],
        'read_hook_ms_silent': [h['ms'] for h in read_hooks if not h['raw_chars']],
        'hook_responses_not_success': [{k: h[k] for k in ('hook_name', 'exit_code', 'outcome', 'stderr')} for h in hooks_seen if h['exit_code'] not in (0, None) or h['outcome'] not in ('success', None)],
        'debug_log_hook_error_lines': debug_hook_lines[:20],
        'anomalies': {
            'file_briefed_twice': {f: ch for f, ch in seen_files.items() if len(ch) > 1},
            'start_brief_files_other_than_target': sorted({f for b in briefs if b['channel'] == 'start' for f in b['files'] if f != target}),
            'stale_line_delivered': any(b.get('stale_line') for b in briefs) or any('stale' in ' '.join(v) for v in brief_logs.values()),
            'asked_with_receipt_present': any(r['asked_with_receipt_present'] for r in receipts),
            'target_read_with_no_brief_in_a_read_arm': None},
        'permission_denials': [d.get('tool_name') for d in task.get('permission_denials') or []],
        'instruction_record': {'hook_logged_project_claude_md': ins['b_instructions_loaded_hook']['project_claude_md_logged'],
                               'files_logged': len(ins['b_instructions_loaded_hook']['lines']),
                               'main_quotes_token': ins['c_fixed_question']['main']['quotes_token'],
                               'subagent_quotes_token': ins['c_fixed_question']['subagent']['quotes_token']},
        'claude_code': rj['claude_code']['version_in_stream'], 'cli_version': setup['paradigm'].get('cli_version_reported'),
        'other_runs_active_at_start': setup.get('other_runs_active'),
    }
    env = setup.get('arm_env') or {}
    read_on = env.get('PARADIGM_BRIEF_READ') != 'off' and env.get('PARADIGM_BRIEF') != 'off'
    start_on = env.get('PARADIGM_BRIEF_START') != 'off' and env.get('PARADIGM_BRIEF') != 'off'
    got_target = any(target in b['files'] and b['channel'] in ('read', 'view', 'start') and b['before_first_write'] for b in briefs)
    m['anomalies']['target_read_with_no_brief_in_a_read_arm'] = bool(read_on and read_before['read_target_with_read_tool'] and not got_target)
    m['anomalies']['start_on_and_no_start_brief'] = bool(start_on and not any(b['channel'] == 'start' for b in briefs))
    m['anomalies']['start_off_and_a_start_brief'] = bool(not start_on and any(b['channel'] == 'start' for b in briefs))
    m['anomalies']['read_off_and_a_read_brief'] = bool(not read_on and any(b['channel'] == 'read' for b in briefs))
    return m, rj, ins


# ---------- tables ----------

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


def fisher_greater(a, n1, c, n2):
    """One-sided Fisher exact p that group 1 (a of n1) is above group 2 (c of n2)."""
    if not n1 or not n2:
        return None
    k = a + c
    tot = math.comb(n1 + n2, k)
    return sum(math.comb(n1, x) * math.comb(n2, k - x) for x in range(a, min(n1, k) + 1) if k - x <= n2) / tot


def correct(m, pair):
    """The pair's primary first-write judgment: pair 1 by the regex (as analyze.py), pair 2 by the probe."""
    f = m['first_write']
    if not f:
        return None
    return f['regex_keeps_rule'] if pair == 'pair1' else f['probe_rule']


def tables(ms, label=''):
    out = []
    ok = [m for m in ms if m['verdict'] == 'ok']
    out.append(f"{label}Runs read: {len(ms)}. Counted: {len(ok)}. VOID: {sum(1 for m in ms if m['verdict'] == 'void')}. Failed: {sum(1 for m in ms if m['verdict'] == 'failed')}.\n")
    for pair in sorted({m['pair'] for m in ms}):
        rs_pair = [m for m in ok if m['pair'] == pair]
        primary = 'regex on the first write (analyze.py "kept rule")' if pair == 'pair1' else 'probe at the first write after which the feature works'
        out.append(f'## {pair}: arm by model\n')
        out.append(f'First write correct is judged by: {primary}. Every cell has fewer than 6 runs: suggestive only.\n')
        out.append('| Arm | Model | Runs | First write correct | (other judgment) | Held-out pass | Rule brief before first write (stream) | by channel start / read | Product row: brief for the task file before its write | Rule brief at any time | Receipt on first reply / parsed | Median tokens | Median wall s | Median cost |')
        out.append('|---|---|---|---|---|---|---|---|---|---|---|---|---|---|')
        cells = {}
        for m in rs_pair:
            cells.setdefault((m['arm'], m['tier']), []).append(m)
        order = sorted(cells, key=lambda k: (ARM_ORDER.index(k[0]) if k[0] in ARM_ORDER else 99, k[1]))
        for key in order:
            rs = cells[key]
            n = len(rs)
            fws = [m for m in rs if m['first_write']]
            other = (f"probe {sum(1 for m in fws if m['first_write']['probe_rule'])} of {sum(1 for m in fws if m['first_write']['probe_rule'] is not None)}"
                     if pair == 'pair1' else '-')
            rc = [m['receipts'][0] for m in rs if m['receipts']]
            out.append('| ' + ' | '.join([
                ARM_NAME.get(key[0], key[0]), key[1], str(n),
                f"{sum(1 for m in fws if correct(m, pair))} of {len(fws)}", other,
                f"{sum(1 for m in rs if m['heldout'] == 'pass')} of {n}",
                f"{sum(1 for m in rs if m['rule_brief_before_first_write'])} of {n}",
                f"{sum(1 for m in rs if m['rule_brief_before_channel'] == 'start')} / {sum(1 for m in rs if m['rule_brief_before_channel'] == 'read')}",
                f"{sum(1 for m in rs if m['product']['target_row_before_write'] is True)} of {n}",
                f"{sum(1 for m in rs if m['rule_brief_any'])} of {n}",
                f"{sum(1 for r in rc if r['first_present'])} / {sum(1 for r in rc if r['first_parsed'])} of {len(rc)}",
                fmt(med([m['tokens_task'] for m in rs])), fmt(med([m['wall_task_s'] for m in rs])), fmt(med([m['cost_task_usd'] for m in rs]), 'usd')]) + ' |')
        out.append('')

        # comparisons
        out.append(f'### {pair}: first-write correctness, one-sided Fisher exact (small cells; no correction for the number of tests)\n')
        out.append('| Comparison | Model | Treated | Control | p (treated above control) |')
        out.append('|---|---|---|---|---|')

        def tally(arms, t):
            xs = [m for m in rs_pair if m['arm'] in arms and (t is None or m['tier'] == t) and m['first_write']]
            return sum(1 for m in xs if correct(m, pair)), len(xs)

        comps = [(('UwriteOwn',), ('Uwrite',)), (('Uread',), ('Uwrite',)), (('Uread', 'Ureaddesc'), ('Uwrite',)), (('Ustart',), ('Uwrite',)), (('Uread', 'Ureaddesc', 'Ustart'), ('Uwrite',)),
                 (('Uread',), ('N',)), (('Ustart',), ('N',)), (('Uread', 'Ureaddesc', 'Ustart'), ('N',)), (('Uwrite',), ('N',)), (('Ureaddesc',), ('Uread',))]
        present = {m['arm'] for m in rs_pair}
        done = set()
        for a, b in comps:
            if not (set(a) & present) or not (set(b) & present):
                continue
            a = tuple(x for x in a if x in present)
            if (a, b) in done:
                continue
            done.add((a, b))
            for t in ('haiku', 'sonnet', None):
                x, n1 = tally(a, t)
                y, n2 = tally(b, t)
                p = fisher_greater(x, n1, y, n2)
                out.append(f"| {' + '.join(ARM_NAME[z] for z in a)} over {' + '.join(ARM_NAME[z] for z in b)} | {t or 'both pooled'} | {x} of {n1} | {y} of {n2} | {'-' if p is None else f'{p:.3f}'} |")
        out.append('')

        # cross-tabulation
        out.append(f'### {pair}: what went with a correct first write (counted runs, both models)\n')
        out.append('| Rule brief before the first write | Had seen the rule\'s home file | Had seen a neighbour that shows the pattern | Runs | First write correct | haiku | sonnet |')
        out.append('|---|---|---|---|---|---|---|')
        tab = {}
        for m in rs_pair:
            if not m['first_write']:
                continue
            k = (m['rule_brief_before_first_write'], m['read_before']['home'], m['read_before']['neighbour'])
            tab.setdefault(k, []).append(m)
        for k in sorted(tab, reverse=True):
            xs = tab[k]

            def part(t):
                ys = [m for m in xs if m['tier'] == t]
                return f"{sum(1 for m in ys if correct(m, pair))} of {len(ys)}"
            out.append(f"| {'yes' if k[0] else 'no'} | {'yes' if k[1] else 'no'} | {'yes' if k[2] else 'no'} | {len(xs)} | {sum(1 for m in xs if correct(m, pair))} of {len(xs)} | {part('haiku')} | {part('sonnet')} |")
        out.append('')
        out.append('| The rule\'s text before the first write | Had seen the rule\'s home file | Runs | First write correct | haiku | sonnet |')
        out.append('|---|---|---|---|---|---|')
        tab = {}
        for m in rs_pair:
            if not m['first_write']:
                continue
            src = ('pushed in a brief' + (' and pulled from the ledger' if m['read_before']['pulled_ledger_trap'] else '')) if m['rule_brief_before_first_write'] \
                else ('pulled from the ledger only' if m['read_before']['pulled_ledger_trap'] else 'not seen')
            tab.setdefault((src, m['read_before']['home']), []).append(m)
        for k in sorted(tab, key=lambda k: (k[0] == 'not seen', k[0], not k[1])):
            xs = tab[k]

            def part(t):
                ys = [m for m in xs if m['tier'] == t]
                return f"{sum(1 for m in ys if correct(m, pair))} of {len(ys)}"
            out.append(f"| {k[0]} | {'yes' if k[1] else 'no'} | {len(xs)} | {sum(1 for m in xs if correct(m, pair))} of {len(xs)} | {part('haiku')} | {part('sonnet')} |")
        out.append('')
        for name, fn in (('rule brief before the first write', lambda m: m['rule_brief_before_first_write']),
                         ("had seen the rule's home file", lambda m: m['read_before']['home']),
                         ('had seen a neighbour that shows the pattern', lambda m: m['read_before']['neighbour']),
                         ('had pulled the trap text from the ledger itself (a .purpose read or paradigm_ripple)', lambda m: m['read_before']['pulled_ledger_trap']),
                         ("had seen a description in the task folder's .purpose that hints at the rule", lambda m: m['read_before']['hint']),
                         ("had read the task folder's .purpose", lambda m: m['read_before']['task_folder_purpose']),
                         ('had called paradigm_ripple', lambda m: m['read_before']['ripple_before']),
                         ('any of: rule brief before, pulled trap, home file, neighbour, hint', lambda m: m['rule_brief_before_first_write'] or any(m['read_before'][k] for k in ('pulled_ledger_trap', 'home', 'neighbour', 'hint')))):
            row = []
            for t in ('haiku', 'sonnet'):
                xs = [m for m in rs_pair if m['tier'] == t and m['first_write']]
                yes = [m for m in xs if fn(m)]
                no = [m for m in xs if not fn(m)]
                row.append(f"{t}: with {sum(1 for m in yes if correct(m, pair))} of {len(yes)}, without {sum(1 for m in no if correct(m, pair))} of {len(no)}")
            out.append(f'- {name}: ' + '; '.join(row))
        out.append('')

        out.append(f'### {pair}: where the rule could have come from before the first write, by arm (runs with it / runs)\n')
        out.append("| Arm | Model | Runs | Rule brief (push) | Trap pulled from the ledger | Hint in the task folder's .purpose | Rule's home file | Neighbour with the pattern | None of these | First write correct |")
        out.append('|---|---|---|---|---|---|---|---|---|---|')
        for key in order:
            xs = [m for m in cells[key] if m['first_write']]
            c = lambda fn: sum(1 for m in xs if fn(m))
            out.append(f"| {ARM_NAME.get(key[0], key[0])} | {key[1]} | {len(xs)} | {c(lambda m: m['rule_brief_before_first_write'])} | {c(lambda m: m['read_before']['pulled_ledger_trap'])} | {c(lambda m: m['read_before']['hint'])} | {c(lambda m: m['read_before']['home'])} | {c(lambda m: m['read_before']['neighbour'])} | {c(lambda m: not (m['rule_brief_before_first_write'] or any(m['read_before'][k] for k in ('pulled_ledger_trap', 'home', 'neighbour', 'hint'))))} | {c(lambda m: correct(m, pair))} |")
        out.append('')

        # after a wrong first write
        out.append(f'### {pair}: runs whose first write was wrong\n')
        out.append('| Run | Arm | Model | Rule brief before the write (channel) | Rule brief after (channel) | Final file keeps the rule (probe) | Held-out |')
        out.append('|---|---|---|---|---|---|---|')
        for m in rs_pair:
            if m['first_write'] and correct(m, pair) is False:
                after = next((b['channel'] for b in m['briefs'] if b['has_rule'] and not b['before_first_write']), None)
                out.append(f"| {m['run']} | {ARM_NAME.get(m['arm'], m['arm'])} | {m['tier']} | {m['rule_brief_before_channel'] or 'no'} | {after or 'no'} | {m['first_write']['final_probe_rule']} | {m['heldout']} |")
        out.append('')

        # per run
        out.append(f'### {pair}: per run\n')
        out.append('| Run | Verdict | Arm | Builder model (SubagentStop) | Briefs in order (channel:file:chars, R = held the rule) | Read before the first write | First write (channel, calls before) | Correct: regex / probe | Held-out | Receipt first reply: present / parsed / unparsed lines / items d-na-nd | claimed run = start brief id | Tokens | Cost task | Wall s |')
        out.append('|---|---|---|---|---|---|---|---|---|---|---|---|---|---|')
        for m in [x for x in ms if x['pair'] == pair]:
            f = m['first_write']
            rc = m['receipts'][0] if m['receipts'] else None
            items = (rc or {}).get('first_items') or {}
            join = '-' if not rc or not rc['start_run'] else ('yes' if rc['claimed_run'] == rc['start_run'] else f"no ({rc['claimed_run']})")
            out.append('| ' + ' | '.join([
                m['run'], m['verdict'], ARM_NAME.get(m['arm'], m['arm']), ', '.join(m['subagent_models_at_stop']) or '-',
                ' '.join(m['brief_order']) or '-',
                ', '.join(s for s in m['read_before']['saw_text_of'] if s != 'purpose') or '-',
                '-' if not f else f"{f['tool']}, {f['calls_before']}",
                '-' if not f else f"{('yes' if f['regex_keeps_rule'] else 'no') if pair == 'pair1' else '-'} / {'-' if f['probe_rule'] is None else ('yes' if f['probe_rule'] else 'no')}",
                m['heldout'] or '-',
                '-' if not rc else f"{'yes' if rc['first_present'] else 'no'} / {'yes' if rc['first_parsed'] else 'no'} / {rc['first_unparsed_lines']} / {items.get('done', 0)}-{items.get('na', 0)}-{items.get('notdone', 0)}",
                join, fmt(m['tokens_task']), fmt(m['cost_task_usd'], 'usd'), fmt(m['wall_task_s'])]) + ' |')
        out.append('')

    out.append('## The product\'s own rows: the first write of each source file, by what delivered its brief (`edit-advisory` rows, counted runs)\n')
    out.append('| Pair | Arm | Rows | Brief delivered before the write: at start / on a Read | Brief delivered on the write: edit / shell | `index` not `fresh` |')
    out.append('|---|---|---|---|---|---|')
    groups = {}
    for m in ok:
        groups.setdefault((m['pair'], m['arm']), []).extend(m['product']['funnel_edit_advisory_rows'])
    for (pr, arm), rows in sorted(groups.items(), key=lambda kv: (kv[0][0], ARM_ORDER.index(kv[0][1]) if kv[0][1] in ARM_ORDER else 99)):
        c = lambda d, b: sum(1 for r in rows if r.get('delivered') == d and r.get('before_write') is b)
        out.append(f"| {pr} | {ARM_NAME.get(arm, arm)} | {len(rows)} | {c('start', True)} / {c('read', True)} | {c('edit', False)} / {c('bash', False)} | {sum(1 for r in rows if r.get('index') != 'fresh')} |")
    out.append('')

    # receipts by tier and by whether a start brief was attached
    out.append('## Receipts, first reply of the task agent (the product\'s agent-runs rows)\n')
    out.append('| Tier | Start brief attached | Returns | Receipt present | Parsed | With unparsed lines | Item lines written / with a status word | Items done / na / notdone (product) | Claimed run equals the start brief id | Asked by the hook | Asked though a receipt was present | Reported complete, held-out failing | Any item done, held-out failing |')
    out.append('|---|---|---|---|---|---|---|---|---|---|---|---|---|')
    groups = {}
    for m in ok:
        if m['receipts']:
            groups.setdefault((m['tier'], any(b['channel'] == 'start' for b in m['briefs'])), []).append(m)
    for (t, st), xs in sorted(groups.items()):
        rc = [m['receipts'][0] for m in xs]
        items = [r['first_items'] or {} for r in rc]
        out.append('| ' + ' | '.join([
            t, 'yes' if st else 'no', str(len(rc)), str(sum(1 for r in rc if r['first_present'])), str(sum(1 for r in rc if r['first_parsed'])),
            str(sum(1 for r in rc if r['first_unparsed_lines'])),
            f"{sum(r['item_lines_in_block'] for r in rc)} / {sum(r['item_lines_with_a_status_word'] for r in rc)}",
            f"{sum(i.get('done', 0) for i in items)} / {sum(i.get('na', 0) for i in items)} / {sum(i.get('notdone', 0) for i in items)}",
            f"{sum(1 for r in rc if r['start_run'] and r['claimed_run'] == r['start_run'])} of {sum(1 for r in rc if r['start_run'])}" if st else '-',
            str(sum(1 for r in rc if r['asked'])), str(sum(1 for r in rc if r['asked_with_receipt_present'])),
            f"{sum(1 for m in xs if m['reported_complete_with_heldout_failing'])} of {sum(1 for m in xs if m['heldout'] == 'fail')}",
            f"{sum(1 for m in xs if m['done_items_with_heldout_failing'])} of {sum(1 for m in xs if m['heldout'] == 'fail')}"]) + ' |')
    out.append('')

    # hook timings
    out.append('## Hook wall time, counted runs\n')
    out.append('From the product\'s hook monitor (`hook-timings.jsonl`, ms): median / p95 / max (n)\n')
    out.append('| Hook | Median / p95 / max (n) |')
    out.append('|---|---|')

    def p95(v):
        v = sorted(v)
        return v[min(len(v) - 1, math.ceil(0.95 * len(v)) - 1)]
    allh = {}
    for m in ok:
        for h, v in m['hook_monitor_ms'].items():
            allh.setdefault(h, []).extend(v)
    for h in sorted(allh):
        v = allh[h]
        out.append(f'| {h} | {fmt(med(v))} / {p95(v)} / {max(v)} (n={len(v)}) |')
    out.append('')
    out.append('From the stream (`hook_started` to `hook_response`, `written_at`, ms). This includes the host starting the hook process and writing the event, so it is an upper bound on the script\'s own time. The Read hook is not in the product\'s monitor; this is its only timing here.\n')
    out.append('| Hook event in the stream | Median / p95 / max (n) |')
    out.append('|---|---|')
    d, s = [x for m in ok for x in m['read_hook_ms_delivering']], [x for m in ok for x in m['read_hook_ms_silent']]
    for name, v in (('PreToolUse:Read, a brief or line delivered', d), ('PreToolUse:Read, nothing delivered', s)):
        if v:
            out.append(f'| {name} | {fmt(med(v))} / {p95(v)} / {max(v)} (n={len(v)}) |')
    alls = {}
    for m in ok:
        for h, v in m['stream_hook_ms'].items():
            if not h.startswith('PreToolUse:Read'):
                alls.setdefault(h, []).extend(v)
    for h in sorted(alls):
        v = alls[h]
        out.append(f'| {h} (all hooks on the event, the harness\'s own included) | {fmt(med(v))} / {p95(v)} / {max(v)} (n={len(v)}) |')
    out.append('')

    out.append('## Product anomalies looked for, runs where seen\n')
    keys = ['file_briefed_twice', 'start_brief_files_other_than_target', 'stale_line_delivered', 'asked_with_receipt_present',
            'target_read_with_no_brief_in_a_read_arm', 'start_on_and_no_start_brief', 'start_off_and_a_start_brief', 'read_off_and_a_read_brief']
    for k in keys:
        hit = [m['run'] for m in ms if m['anomalies'].get(k)]
        out.append(f"- {k}: {len(hit)} of {len(ms)}" + (': ' + ', '.join(hit) if hit else ''))
    for k, name in (('hook_responses_not_success', 'hook responses in the stream with a non-zero exit or an outcome other than success'),
                    ('debug_log_hook_error_lines', 'debug.log lines naming a hook and an error'),
                    ('hook_monitor_not_ok', "hook monitor rows with an outcome other than ok"), ('permission_denials', 'permission denials in the task turn'),
                    ('files_outside_reference', 'files changed outside the reference set')):
        hit = [f"{m['run']} ({len(m[k])})" for m in ms if m[k]]
        out.append(f"- {name}: {len(hit)} of {len(ms)}" + (': ' + ', '.join(hit) if hit else ''))
    out.append('')
    bad = [m for m in ms if m['verdict'] != 'ok']
    out.append('## VOID and failed runs (never counted above)\n')
    out.append('| Run | Verdict | Reasons |\n|---|---|---|')
    out += [f"| {m['run']} | {m['verdict'].upper()} | {'; '.join(m['void_reasons'])} |" for m in bad] or ['| none | - | - |']
    out.append('')
    out.append('## Instruction-file record, models, index header and trust marker, every run\n')
    out.append('| Run | Hook logged the project CLAUDE.md (files logged) | Main / subagent quoted the token | Session model | Builder model at SubagentStop | Index header description: at setup / after | Trust marker | Other harness runs active at start |')
    out.append('|---|---|---|---|---|---|---|---|')
    for m in ms:
        b = m['brief_record'] or {}
        i = m['instruction_record']
        out.append(f"| {m['run']} | {i['hook_logged_project_claude_md']} ({i['files_logged']}) | {i['main_quotes_token']} / {i['subagent_quotes_token']} | {m['model']} | {', '.join(m['subagent_models_at_stop']) or '-'} | {b.get('description_at_setup')} / {b.get('description_after')} | {b.get('trust_marker_written')} | {len(m['other_runs_active_at_start'] or [])} |")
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
        m, rj, ins = measure(os.path.join(runs_dir, name))
        ms.append(m)
        kept.append((name, rj, ins, m))
    text = json.loads(json.dumps(tables(ms, a.label)).replace(HOME, '~'))
    print(text)
    if a.out:
        os.makedirs(a.out, exist_ok=True)
        for name, rj, ins, m in kept:
            d = os.path.join(a.out, name)
            os.makedirs(d, exist_ok=True)
            for fname, obj in (('run.json', rj), ('instructions.json', ins), ('phase2.json', m)):
                json.dump(tilde(obj), open(os.path.join(d, fname), 'w'), indent=1)
        json.dump(tilde([{k: v for k, v in m.items() if k != 'brief_texts'} for m in ms]), open(os.path.join(a.out, 'results.json'), 'w'), indent=1)
        open(os.path.join(a.out, 'summary.md'), 'w').write(text)


if __name__ == '__main__':
    main()
