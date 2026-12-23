#!/usr/bin/env python3
"""Drives one headless Claude Code session through several user turns, in one process.

usage: drive.py <run-dir> <project-dir> <turns.json> <timeout-seconds> -- <claude argv...>

turns.json is a list of {"phase": "task" | "probe_main" | "probe_sub" | "probe_path", "text": "..."}.
The claude argv must carry `-p --input-format stream-json --output-format stream-json --verbose`.

For each turn the driver writes the phase to <run>/phase (the harness hook reads it), writes a marker
line {"type":"p9_turn",...} into <run>/stream.jsonl, sends the user message, and copies the session's
output to stream.jsonl until the turn's `result` event. A `result` that arrives while a subagent the
turn started is still running is not the end of the turn: a background subagent's reply comes as a
further turn with its own `result`.

If the process ends before every turn was answered (for example the turn limit ended it), the turns
that are left are asked in a SECOND session with the same argv. That is recorded in <run>/drive.json
as probe_mode "second-session"; otherwise it is "same-session".

Everything here is observation: nothing is sent to the model except the turn texts.
"""
import datetime
import json
import os
import subprocess
import sys
import threading
import time


def now():
    return datetime.datetime.now(datetime.timezone.utc).isoformat()


def session(argv, proj, env, turns, run, stream, errfh, deadline, number):
    """Runs the given turns in one process. Returns (answered phases, exit status, killed)."""
    proc = subprocess.Popen(argv, cwd=proj, env=env, stdin=subprocess.PIPE, stdout=subprocess.PIPE,
                            stderr=errfh, text=True, bufsize=1)
    killed = {'v': False}

    def watchdog():
        while proc.poll() is None:
            if time.time() > deadline:
                killed['v'] = True
                proc.kill()
                return
            time.sleep(1)

    threading.Thread(target=watchdog, daemon=True).start()
    answered = []
    alive = True
    for turn in turns:
        if not alive:
            break
        with open(os.path.join(run, 'phase'), 'w') as fh:
            fh.write(turn['phase'])
        stream.write(json.dumps({'type': 'p9_turn', 'phase': turn['phase'], 'session': number, 'sent_at': now()}) + '\n')
        stream.flush()
        msg = {'type': 'user', 'message': {'role': 'user', 'content': [{'type': 'text', 'text': turn['text']}]},
               'parent_tool_use_id': None, 'session_id': ''}
        try:
            proc.stdin.write(json.dumps(msg) + '\n')
            proc.stdin.flush()
        except (BrokenPipeError, OSError):
            alive = False
            break
        open_tasks = set()
        got_result = False
        while True:
            line = proc.stdout.readline()
            if not line:
                alive = False
                break
            stream.write(line if line.endswith('\n') else line + '\n')
            stream.flush()
            try:
                ev = json.loads(line)
            except Exception:
                continue
            if ev.get('type') == 'system' and ev.get('subtype') == 'task_started':
                open_tasks.add(ev.get('task_id'))
            elif ev.get('type') == 'system' and ev.get('subtype') == 'task_notification':
                open_tasks.discard(ev.get('task_id'))
            elif ev.get('type') == 'result':
                got_result = True
                if not open_tasks:
                    break
        if got_result:
            answered.append(turn['phase'])
    try:
        proc.stdin.close()
    except Exception:
        pass
    for line in proc.stdout:
        stream.write(line if line.endswith('\n') else line + '\n')
    try:
        code = proc.wait(timeout=60)
    except subprocess.TimeoutExpired:
        killed['v'] = True
        proc.kill()
        code = proc.wait()
    return answered, code, killed['v']


def main():
    cut = sys.argv.index('--')
    run, proj, turns_file, timeout = sys.argv[1:cut]
    argv = sys.argv[cut + 1:]
    turns = json.load(open(turns_file))
    env = dict(os.environ)
    started = now()
    t0 = time.time()
    deadline = t0 + float(timeout)
    record = {'argv': argv, 'cwd': proj, 'started': started, 'sessions': []}
    with open(os.path.join(run, 'stream.jsonl'), 'a') as stream, open(os.path.join(run, 'stderr.txt'), 'a') as errfh:
        answered, code, killed = session(argv, proj, env, turns, run, stream, errfh, deadline, 1)
        record['sessions'].append({'number': 1, 'phases_sent': [t['phase'] for t in turns], 'phases_answered': answered,
                                   'exit_status': code, 'killed_by_timeout': killed})
        left = [t for t in turns if t['phase'] not in answered and t['phase'] != 'task']
        record['probe_mode'] = 'same-session'
        if left and not killed:
            record['probe_mode'] = 'second-session'
            a2, c2, k2 = session(argv, proj, env, left, run, stream, errfh, deadline, 2)
            record['sessions'].append({'number': 2, 'phases_sent': [t['phase'] for t in left], 'phases_answered': a2,
                                       'exit_status': c2, 'killed_by_timeout': k2})
    try:
        os.remove(os.path.join(run, 'phase'))
    except OSError:
        pass
    record['ended'] = now()
    record['wall_s'] = round(time.time() - t0, 1)
    record['exit_status'] = record['sessions'][0]['exit_status']
    json.dump(record, open(os.path.join(run, 'drive.json'), 'w'), indent=1)
    sys.exit(0)


if __name__ == '__main__':
    main()
