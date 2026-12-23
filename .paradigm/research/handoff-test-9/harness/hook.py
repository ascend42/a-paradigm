#!/usr/bin/env python3
"""Harness hook for Paradigm 9 handoff runs. It is NOT part of Paradigm.

Wired through `--settings <run>/harness-settings.json`, so nothing of it sits in the run project.
For every event it appends the hook's stdin to <run>/hooks/<Event>.jsonl, with the phase the driver
is in (task, probe_main, probe_sub, probe_path).

The one event where it speaks is SubagentStart, and only when the run has a falsifier
(<run>/falsifier.json), only in the task phase, and only for the agent type named there: it returns
the planted note as additionalContext. The text says it is harness-injected.

It never blocks, and exits 0 whatever happens.
"""
import datetime
import json
import os
import shutil
import sys


def main():
    run = os.environ.get('P9_RUN_DIR')
    if not run or not os.path.isdir(run):
        return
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
