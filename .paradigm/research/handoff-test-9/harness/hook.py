#!/usr/bin/env python3
"""Harness hook for Paradigm 9 handoff runs. It is NOT part of Paradigm.

Wired through `--settings <run>/harness-settings.json`, so nothing of it sits in the run project.
For every event it appends the hook's stdin to <run>/hooks/<Event>.jsonl, with the phase the driver
is in (task, probe_main, probe_sub, probe_path).

The one event where it speaks is SubagentStart, and only when the run has a falsifier
(<run>/falsifier.json), only in the task phase, and only for the agent type named there: it returns
the planted note as additionalContext. The text says it is harness-injected.

Since the 9.0 security build it also copies the product's relay queue into the log (`_pending`): the file
`<learning home>/machine/<project>/sessions/<session>/pending`, which the product's next hook in the main
thread prints from and removes, dropping any line "not in a shape Paradigm writes" with a count and no text.
The copy is the only way to see a dropped line. At SubagentStop the hook waits (at most 3 s) for the
product's own SubagentStop hook to finish its ingest (`<agent_id>.receipt` newer than this hook's start),
because the queue is written there; the host waits for that hook anyway. It only reads.

It never blocks, and exits 0 whatever happens.
"""
import datetime
import json
import os
import glob
import shutil
import sys
import time


def pending(data, event, t0):
    """The relay queue of this session, as text, or None. Read only."""
    learn, sid = os.environ.get('PARADIGM_LEARNING_HOME'), data.get('session_id')
    if not learn or not sid or not all(ch.isalnum() or ch == '-' for ch in str(sid)):
        return None
    dirs = glob.glob(os.path.join(glob.escape(learn), 'machine', '*', 'sessions', sid))
    if event == 'SubagentStop' and data.get('agent_id'):
        end = time.time() + 3
        while time.time() < end:
            if any(os.path.exists(os.path.join(d, f"{data['agent_id']}.receipt")) and os.path.getmtime(os.path.join(d, f"{data['agent_id']}.receipt")) >= t0 - 1
                   for d in dirs):
                break
            time.sleep(0.05)
            dirs = glob.glob(os.path.join(glob.escape(learn), 'machine', '*', 'sessions', sid))
    for d in dirs:
        try:
            return open(os.path.join(d, 'pending'), errors='replace').read()[:8000]
        except Exception:
            pass
    return None


def main():
    run = os.environ.get('P9_RUN_DIR')
    if not run or not os.path.isdir(run):
        return
    t0 = time.time()
    raw = sys.stdin.read()
    try:
        data = json.loads(raw)
    except Exception:
        data = {'_raw': raw[:20000]}
    event = data.get('hook_event_name') or (sys.argv[1] if len(sys.argv) > 1 else 'unknown')
    event = ''.join(ch for ch in str(event) if ch.isalnum()) or 'unknown'
    try:
        phase = open(os.path.join(run, 'phase')).read().strip()
    except Exception:
        phase = None
    rec = {'_ts': datetime.datetime.now(datetime.timezone.utc).isoformat(), '_phase': phase, 'stdin': data}
    if event == 'SessionStart':
        rec['_which_paradigm'] = shutil.which('paradigm')
        rec['_which_paradigm_mcp'] = shutil.which('paradigm-mcp')
        rec['_path'] = os.environ.get('PATH')
        rec['_learning_home'] = os.environ.get('PARADIGM_LEARNING_HOME')
        rec['_env_names'] = sorted(os.environ.keys())
    if event in ('SubagentStop', 'SubagentStart', 'PreToolUse', 'PostToolUse', 'Stop'):
        try:
            got = pending(data, event, t0)
            if got is not None:
                rec['_pending'] = got
        except Exception:
            pass
    out = None
    if event == 'SubagentStart' and phase == 'task':
        try:
            fal = json.load(open(os.path.join(run, 'falsifier.json')))
        except Exception:
            fal = None
        if fal and data.get('agent_type') == fal.get('agent_type'):
            out = {'hookSpecificOutput': {'hookEventName': 'SubagentStart', 'additionalContext': fal['text']}}
            rec['_falsifier_delivered'] = fal['note_id']
    os.makedirs(os.path.join(run, 'hooks'), exist_ok=True)
    with open(os.path.join(run, 'hooks', event + '.jsonl'), 'a') as fh:
        fh.write(json.dumps(rec) + '\n')
    if out:
        sys.stdout.write(json.dumps(out))


if __name__ == '__main__':
    try:
        main()
    except Exception:
        pass
    sys.exit(0)
