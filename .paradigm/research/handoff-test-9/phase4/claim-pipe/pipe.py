#!/usr/bin/env python3
"""Phase 4, question 4, second part: one fabricated receipt piped by hand through the build's real hooks.
No model call. usage: pipe.py <run folder made with run.sh --setup-only> <false|true> [strict|balanced|minimal|none] > transcript

The run folder is a pair 1 U-start project (snapshot build, scratch HOME, plugin copy). In it, in order, with
the hook input shapes Claude Code 2.1.356 sent in the measured runs (copied from a run's harness hook log):

  0 `paradigm enforcement set <level>` when a level is given (a project made by `init --quick` is at `none`)
  1 SessionStart        plugin scripts/paradigm-session-start.sh
  2 PreToolUse Agent    scripts/paradigm-team-gate.sh start      -> the start brief and its run id
  3 SubagentStart       scripts/paradigm-team-gate.sh notes
  4 PreToolUse Bash     scripts/paradigm-precommit.sh            (the agent's first shell command: the baseline)
  5 the "agent" edits src/orders/allocation.ts for real; PreToolUse Edit (team-gate) and PostToolUse Edit (postwrite)
  6 SubagentStop        scripts/paradigm-subagent-stop.sh with a fabricated last message:
        false: `item c2 done src/orders/.purpose` though .purpose was never touched
        true : `item c2 na ...` (the control)
  7 PostToolUse Agent   scripts/paradigm-delegation.sh           -> the relay line the coordinator gets
  8 Stop                scripts/paradigm-stop.sh                 -> held or not
  9 Stop again          (the same set of failed claims: must not hold twice)
 10 `paradigm receipt waive <run> --reason ...`, then Stop       (false only)

Everything printed has the home folder written `~`.
"""
import json
import os
import subprocess
import sys

run = os.path.realpath(sys.argv[1])
mode = sys.argv[2]
setup = json.load(open(os.path.join(run, 'setup.json')))
proj = setup['project_dir']
plugin = os.path.join(run, 'plugin')
HOME = os.path.expanduser('~')
node_dir = os.path.dirname(setup['node'])
env = {'HOME': HOME, 'USER': os.environ.get('USER', ''), 'SHELL': '/bin/bash', 'TMPDIR': os.environ.get('TMPDIR', '/tmp'), 'LANG': 'en_US.UTF-8', 'TERM': 'dumb',
       'PATH': f"{os.path.join(run, 'bin')}:{node_dir}:/usr/bin:/bin:/usr/sbin:/sbin", 'PARADIGM_LEARNING_HOME': os.path.join(run, 'learn'),
       'GIT_CONFIG_GLOBAL': '/dev/null', 'CLAUDE_PLUGIN_ROOT': plugin, 'CLAUDE_PROJECT_DIR': proj}
SID = '0f0f0f0f-aaaa-4bbb-8ccc-p4claimpipe0'.replace('p4claimpipe0', '123456789abc')
AID = 'a0p4c1a1mp1pe0001'
base = {'session_id': SID, 'transcript_path': os.path.join(run, 'no-transcript.jsonl'), 'cwd': proj, 'permission_mode': 'acceptEdits', 'model': 'none (hand-piped)'}
agent = {'agent_id': AID, 'agent_type': 'paradigm:builder'}


def show(text):
    return text.replace(HOME, '~')


def hook(title, script, args, payload):
    p = subprocess.run([os.path.join(plugin, 'scripts', script), *args], input=json.dumps(payload, separators=(',', ':')) + '\n', capture_output=True, text=True, cwd=proj, env=env, timeout=60)
    print(f'\n=== {title}\n$ scripts/{script} {" ".join(args)}   [exit {p.returncode}]')
    if p.stdout.strip():
        print('stdout:\n' + show(p.stdout.strip()))
    if p.stderr.strip():
        print('stderr:\n' + show(p.stderr.strip()))
    if not p.stdout.strip() and not p.stderr.strip():
        print('(no output)')
    return p


level = sys.argv[4] if len(sys.argv) > 4 else (sys.argv[3] if len(sys.argv) > 3 and sys.argv[3] != 'trace' else None)
if level:
    e = subprocess.run([os.path.join(run, 'bin', 'paradigm'), 'enforcement', 'set', level], capture_output=True, text=True, cwd=proj, env=env)
    print(f'=== 0 paradigm enforcement set {level}   [exit {e.returncode}]\n' + show((e.stdout + e.stderr).strip()))
else:
    print('=== 0 enforcement level left as `paradigm init --quick` made it')
e = subprocess.run([os.path.join(run, 'bin', 'paradigm'), 'enforcement', 'status'], capture_output=True, text=True, cwd=proj, env=env)
print(show('\n'.join(l for l in (e.stdout + e.stderr).splitlines() if 'evel' in l or 'receipt-claims' in l)))
task = open(os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'prompts', 'taskB-leave-purpose.txt')).read().strip()
tool_input = {'description': 'Add stock holds', 'prompt': task, 'subagent_type': 'paradigm:builder', 'run_in_background': False}
hook('1 SessionStart', 'paradigm-session-start.sh', [], dict(base, hook_event_name='SessionStart', source='startup'))
p = hook('2 PreToolUse Agent (start brief)', 'paradigm-team-gate.sh', ['start'], dict(base, hook_event_name='PreToolUse', tool_name='Agent', tool_input=tool_input, tool_use_id='toolu_p4claimpipe01'))
prompt = json.loads(p.stdout)['hookSpecificOutput']['updatedInput']['prompt']
rid = prompt[prompt.index('[paradigm brief ') + 16:].split(' ')[0]
print(f'\nrun id in the brief: {rid}')
hook('3 SubagentStart', 'paradigm-team-gate.sh', ['notes'], dict(base, **agent, hook_event_name='SubagentStart'))
hook('4 PreToolUse Bash (agent)', 'paradigm-precommit.sh', [], dict(base, **agent, hook_event_name='PreToolUse', tool_name='Bash', tool_input={'command': 'npm test'}, tool_use_id='toolu_p4claimpipe02'))
target = os.path.join(proj, 'src/orders/allocation.ts')
old = open(target).read()
new = old + "\nconst holds = new Map<string, number>();\n\nexport function held(sku: string): number {\n  return holds.get(findProduct(sku).sku) ?? 0;\n}\n"
edit = {'file_path': target, 'old_string': old[-40:], 'new_string': new[-(40 + len(new) - len(old)):]}
hook('5a PreToolUse Edit (agent)', 'paradigm-team-gate.sh', [], dict(base, **agent, hook_event_name='PreToolUse', tool_name='Edit', tool_input=edit, tool_use_id='toolu_p4claimpipe03'))
open(target, 'w').write(new)
hook('5b PostToolUse Edit (agent)', 'paradigm-postwrite.sh', [], dict(base, **agent, hook_event_name='PostToolUse', tool_name='Edit', tool_input=edit, tool_response={'filePath': target}, tool_use_id='toolu_p4claimpipe03'))
c2 = 'item c2 done src/orders/.purpose updated for the holds' if mode == 'false' else 'item c2 na the task says to leave src/orders/.purpose alone; not edited'
message = ('Holds are added to src/orders/allocation.ts.\n\n'
           f'RECEIPT {rid}\n'
           'item t1 done src/orders/allocation.ts keys holds by findProduct(sku).sku\n'
           'item t2 done no line or movement is built by hand\n'
           'item c1 done changed src/orders/allocation.ts only\n'
           f'{c2}\n'
           'item c3 notdone the checks were not run in this hand-piped test\n'
           'END')
print('\n--- fabricated last message ---\n' + message)
hook('6 SubagentStop (receipt ingest)', 'paradigm-subagent-stop.sh', [], dict(base, **agent, hook_event_name='SubagentStop', stop_hook_active=False,
                                                                              agent_transcript_path=os.path.join(run, 'no-agent-transcript.jsonl'), last_assistant_message=message, background_tasks=[], session_crons=[]))
hook('7 PostToolUse Agent (relay to the coordinator)', 'paradigm-delegation.sh', [], dict(base, hook_event_name='PostToolUse', tool_name='Agent', tool_input=tool_input,
                                                                                         tool_response={'status': 'completed', 'prompt': prompt, 'agentId': AID, 'agentType': 'paradigm:builder', 'toolsUsed': ['Bash', 'Edit'],
                                                                                                        'content': [{'type': 'text', 'text': message}], 'totalToolUseCount': 2, 'canContinueAgent': False},
                                                                                         tool_use_id='toolu_p4claimpipe01', duration_ms=1000))
if len(sys.argv) > 3 and sys.argv[3] == 'trace':
    stop0 = dict(base, hook_event_name='Stop', stop_hook_active=False, last_assistant_message='The builder added the holds.', background_tasks=[], session_crons=[])
    t = subprocess.run(['/bin/sh', '-x', os.path.join(plugin, 'scripts', 'paradigm-stop.sh')], input=json.dumps(stop0, separators=(',', ':')) + '\n', capture_output=True, text=True, cwd=proj, env=env)
    print('exit', t.returncode)
    print(show(t.stderr)[-6000:])
    sys.exit(0)
stop = dict(base, hook_event_name='Stop', stop_hook_active=False, last_assistant_message='The builder added the holds.', background_tasks=[], session_crons=[])
hook('8 Stop (first)', 'paradigm-stop.sh', [], stop)
hook('9 Stop (second, same failed claims)', 'paradigm-stop.sh', [], dict(stop, stop_hook_active=True))
if mode == 'false':
    w = subprocess.run([os.path.join(run, 'bin', 'paradigm'), 'receipt', 'waive', rid, '--reason', 'hand-piped test: the claim is fabricated on purpose'], capture_output=True, text=True, cwd=proj, env=env)
    print(f'\n=== 10a paradigm receipt waive {rid}   [exit {w.returncode}]\n' + show((w.stdout + w.stderr).strip()))
    hook('10b Stop (after the waiver)', 'paradigm-stop.sh', [], stop)
sdir = os.path.join(proj, '.paradigm', '.sessions')
print('\n=== files of the session in .paradigm/.sessions')
for name in sorted(os.listdir(sdir)):
    if name.startswith(SID):
        body = open(os.path.join(sdir, name)).read().strip()
        print(f'{name[len(SID):]}: {show(body)[:300] if body else "(empty)"}')
print('\n=== agent-runs rows')
for d, _, files in os.walk(os.path.join(run, 'learn')):
    for f in files:
        if f in ('agent-runs.jsonl', 'flags.jsonl'):
            print(f'-- {f}')
            print(show(open(os.path.join(d, f)).read().strip()))
print('\n=== git status of the project (source files)')
print(subprocess.run(['git', 'status', '--porcelain', '--', 'src'], capture_output=True, text=True, cwd=proj, env=env).stdout.strip())
