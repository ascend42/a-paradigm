#!/usr/bin/env python3
"""Wall time of the build's Read hook, outside Claude Code.

usage: read-hook-timing.py <snapshot build dir> <a finished run folder of an arm with the rule> [n]

Copies the run's project to a temporary folder, rebuilds the brief index there with the snapshot CLI (scratch
HOME and learning home), and runs `plugins/paradigm/scripts/paradigm-team-gate.sh read` n times per case with
the one-line input Claude Code sends. Time is from just before the process starts to its exit, so it holds
the cost of starting bash. Prints median, p95 and max per case, and the same for `/bin/bash -c :` as the floor.
"""
import json, math, os, shutil, statistics, subprocess, sys, tempfile, time, uuid

build, run = os.path.realpath(sys.argv[1]), os.path.realpath(sys.argv[2])
n = int(sys.argv[3]) if len(sys.argv) > 3 else 200
setup = json.load(open(os.path.join(run, 'setup.json')))
pair = json.load(open(os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..', setup['pair'], 'pair.json')))
box = tempfile.mkdtemp(prefix='p9-readhook-')
try:
    proj = os.path.join(box, 'proj')
    shutil.copytree(setup['project_dir'], proj, symlinks=True)
    shutil.rmtree(os.path.join(proj, '.paradigm', '.sessions'), ignore_errors=True)
    os.makedirs(os.path.join(proj, '.paradigm', '.sessions'))
    node = setup['node']
    env = {'PATH': f'{os.path.dirname(node)}:/usr/bin:/bin:/usr/sbin:/sbin', 'HOME': os.path.join(box, 'home'),
           'PARADIGM_LEARNING_HOME': os.path.join(box, 'learn'), 'GIT_CONFIG_GLOBAL': '/dev/null'}
    os.makedirs(env['HOME'])
    subprocess.run([node, os.path.join(build, 'packages/paradigm/dist/index.js'), 'reindex'], cwd=proj, env=env, capture_output=True, check=True)
    hook = [os.path.join(build, 'plugins/paradigm/scripts/paradigm-team-gate.sh'), 'read']
    target = os.path.join(proj, pair['target'])

    def payload(sid, path, agent=True):
        d = {'session_id': sid, 'transcript_path': '/dev/null', 'cwd': proj, 'permission_mode': 'acceptEdits'}
        if agent:
            d.update(agent_id='a' + uuid.uuid4().hex[:16], agent_type='paradigm:builder')
        d.update(hook_event_name='PreToolUse', tool_name='Read', tool_input={'file_path': path}, tool_use_id='toolu_x')
        return json.dumps(d, separators=(',', ':')) + '\n'

    def marker(sid):
        open(os.path.join(proj, '.paradigm', '.sessions', sid + '.brief-ok'), 'w').close()

    def timed(argv, text):
        t = time.perf_counter()
        p = subprocess.run(argv, input=text, capture_output=True, text=True, env=env, cwd=proj)
        return (time.perf_counter() - t) * 1000, p.stdout

    def stat(v):
        v = sorted(v)
        return f'median {statistics.median(v):.1f} ms, p95 {v[min(len(v) - 1, math.ceil(0.95 * len(v)) - 1)]:.1f} ms, max {v[-1]:.1f} ms (n={len(v)})'

    out = {}
    v, chars = [], 0
    for _ in range(n):                      # a brief is delivered: new session each time
        sid = str(uuid.uuid4()); marker(sid)
        ms, o = timed(hook, payload(sid, target)); v.append(ms); chars = max(chars, len(o))
        assert 'additionalContext' in o, o[:200]
    out[f'hit: brief delivered ({chars} characters of hook output)'] = v
    sid = str(uuid.uuid4()); marker(sid)
    fixed = payload(sid, target, agent=False); timed(hook, fixed)
    v = []
    for _ in range(n):                      # spent: this file was already delivered in the session
        ms, o = timed(hook, fixed); v.append(ms); assert not o.strip()
    out['no hit: the file was already delivered in this session'] = v
    v = []
    for _ in range(n):                      # a test file
        ms, o = timed(hook, payload(sid, os.path.join(proj, 'tests', 'x.test.ts'), agent=False)); v.append(ms); assert not o.strip()
    out['no hit: a test file'] = v
    v = []
    for _ in range(n):                      # a file type the hook leaves at once
        ms, o = timed(hook, payload(sid, os.path.join(proj, 'package.json'), agent=False)); v.append(ms); assert not o.strip()
    out['no hit: a .json file'] = v
    v = []
    for _ in range(n):                      # no trust marker
        ms, o = timed(hook, payload(str(uuid.uuid4()), target)); v.append(ms); assert not o.strip()
    out['no hit: session with no trust marker'] = v
    v = []
    for _ in range(n):
        ms, _o = timed(['/bin/bash', '-c', ':'], ''); v.append(ms)
    out['floor: /bin/bash -c : (process start only)'] = v
    for k, v in out.items():
        print(f'{k}: {stat(v)}')
finally:
    shutil.rmtree(box, ignore_errors=True)
