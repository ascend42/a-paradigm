#!/usr/bin/env python3
"""One run of the Paradigm 9 handoff harness. Called by run.sh; see README.md.

Creates the run project from an arm of a task pair, launches headless Claude Code with fixed flags,
asks the task and then the record questions in the same session, and writes run.json and
instructions.json. Nothing is written outside the run root except what Claude Code itself keeps.
"""
import argparse
import hashlib
import json
import os
import re
import secrets
import shutil
import subprocess
import sys

sys.dont_write_bytecode = True
HERE = os.path.dirname(os.path.abspath(__file__))
TEST = os.path.dirname(HERE)
sys.path.insert(0, HERE)
import record  # noqa: E402

DEFAULT_ROOT = '~/Library/Caches/paradigm-harness-9'
# Claude Code refuses instruction files under these (spec section S).
SCRATCH_SHAPES = [r'/claude/s/\d{12}/scratchpad(/|$)', r'/claude/[^/]+/[^/]+/scratchpad(/|$)', r'(^|/)\.artifact-work(/|$)']
ALLOWED = ['Bash', 'Edit', 'Write', 'Read', 'Glob', 'Grep', 'Agent', 'Task', 'ToolSearch', 'Skill', 'ListAgents', 'TaskStop']
ALLOWED_MCP = ['mcp__paradigm', 'mcp__plugin_paradigm_paradigm']
DISALLOWED = ['CronCreate', 'CronDelete', 'CronList', 'RemoteTrigger', 'PushNotification', 'WebSearch', 'WebFetch',
              'SavePlugin', 'ScheduleWakeup', 'SendMessage', 'Workflow', 'EnterWorktree', 'ExitWorktree']
HOOK_EVENTS = ['SessionStart', 'InstructionsLoaded', 'UserPromptSubmit', 'SubagentStart', 'SubagentStop', 'Stop', 'SessionEnd']
FALSIFIER_NOTE = ('When adding a SwiftUI list screen, build its rows with LazyVStack inside a ScrollView, not VStack, '
                  'so a long list does not render every row at once.')


def sh(cmd, cwd=None, env=None, log=None, check=True):
    p = subprocess.run(cmd, cwd=cwd, env=env, capture_output=True, text=True, stdin=subprocess.DEVNULL)
    if log:
        with open(log, 'a') as fh:
            fh.write(f'$ {" ".join(cmd)}\n{p.stdout}{p.stderr}[exit {p.returncode}]\n')
    if check and p.returncode != 0:
        sys.exit(f'setup step failed: {" ".join(cmd)}\n{p.stdout}{p.stderr}')
    return p


def tree_hash(root):
    h = hashlib.sha256()
    for base, dirs, files in os.walk(root):
        dirs.sort()
        for name in sorted(files):
            path = os.path.join(base, name)
            h.update(os.path.relpath(path, root).encode())
            with open(path, 'rb') as fh:
                h.update(fh.read())
    return h.hexdigest()[:16]


def main():
    ap = argparse.ArgumentParser(description='One handoff-harness run.')
    ap.add_argument('--name', required=True, help='run name, unique under <root>/runs')
    ap.add_argument('--arm', required=True, help='an arm of the pair: N, Unat, Ufix, bare')
    ap.add_argument('--model', required=True, help='model id or alias for the session')
    ap.add_argument('--pair', default='pair1')
    ap.add_argument('--task', default='taskB')
    ap.add_argument('--paradigm', help='a built packages/paradigm (holds package.json and dist/); not used by the bare arm')
    ap.add_argument('--plugin', help='the plugin folder to load (a plugins/paradigm); copied into the run; not used by the bare arm')
    ap.add_argument('--task-file', help='a file whose text is the task, instead of the pair task named by --task')
    ap.add_argument('--delegate-style', choices=['exact', 'loose'], default='exact',
                    help='exact: the task text is handed over unchanged (the default recipe). loose: the main session is told which '
                         'agent to use and writes the prompt itself, so what it adds (a diff file, changed files) can be observed')
    ap.add_argument('--dirty-patch', help='a git patch applied to the run project AFTER its one commit and left uncommitted (a change to review)')
    ap.add_argument('--reuse-run', help='run a further session in the project, learning home, scratch HOME, shim and plugin copy of an '
                                        'existing run; this run folder holds only its own stream, hook logs and records')
    ap.add_argument('--strip-receipt-form', metavar='AGENT',
                    help="in the run's COPY of the plugin, cut the `## Receipt` section from agents/<AGENT>.md (hooks unchanged). "
                         'This is not the build under test any more: it is the one way to see what the SubagentStop ask does to a '
                         'full report, since an agent that has the form sends it')
    ap.add_argument('--notes', help='a JSON file: a list of {agent, context, snippet, triggers[], role} notes written into the run project '
                                    "with the build's own writer (`paradigm notebook add ... --trigger`, scratch HOME) after init and sync, before reindex")
    ap.add_argument('--enforcement', choices=['strict', 'balanced', 'minimal', 'none'],
                    help='`paradigm enforcement set <level>` in the run project after init (a project made by `init --quick` is at none, '
                         'where the Stop hook holds nothing, a failed receipt claim included)')
    ap.add_argument('--agent-model', action='append', default=[], metavar='AGENT=MODEL',
                    help="in the run's COPY of the plugin, set the `model:` line of agents/<AGENT>.md (hooks unchanged); `inherit` removes the "
                         "line, so the agent runs on the session's model. This is not the build under test any more, in that one line: it is the "
                         'one way to measure a tier the shipped definition pins away from (the 9.0 builder carries `model: haiku`)')
    ap.add_argument('--build-note', help='free text kept in setup.json, e.g. the commit a snapshot build was taken from')
    ap.add_argument('--delegate', help='agent type the main session is told to hand the task to, e.g. paradigm:builder')
    ap.add_argument('--falsifier', action='store_true', help='plant one irrelevant note for the delegate type (harness-injected)')
    ap.add_argument('--opt', action='append', default=[], help='an option patch of the pair, e.g. no-rule-comment')
    ap.add_argument('--mcp', choices=['plugin', 'strict'], default='plugin',
                    help="plugin: the plugin's own MCP server (mcp__plugin_paradigm_paradigm__*); strict: --strict-mcp-config with the same build as server `paradigm`")
    ap.add_argument('--max-turns', type=int, default=30)
    ap.add_argument('--budget-usd', type=float, default=None)
    ap.add_argument('--timeout', type=int, default=1200, help='seconds for the whole run')
    ap.add_argument('--root', default=os.environ.get('P9_ROOT', DEFAULT_ROOT))
    ap.add_argument('--setup-only', action='store_true', help='build the run folder and stop before launching (no model call)')
    ap.add_argument('--no-probes', action='store_true', help='skip the record questions (the run will be VOID); for debugging the harness only')
    a = ap.parse_args()

    root = os.path.realpath(os.path.expanduser(a.root))
    home = os.path.expanduser('~')
    for shape in SCRATCH_SHAPES:
        if re.search(shape, root + '/'):
            sys.exit(f'refusing: {root} is shaped like a session scratchpad; Claude Code will not load CLAUDE.md there')
    if not re.fullmatch(r'[A-Za-z0-9._-]+', a.name):
        sys.exit('refusing: run name may hold letters, digits, dot, dash and underscore only')
    run = os.path.join(root, 'runs', a.name)
    if os.path.exists(run):
        sys.exit(f'refusing: run folder exists: {run}')
    pair_dir = os.path.join(TEST, a.pair)
    pair = json.load(open(os.path.join(pair_dir, 'pair.json')))
    if a.arm not in pair['arms']:
        sys.exit(f"unknown arm {a.arm}; the pair has {', '.join(pair['arms'])}")
    arm = pair['arms'][a.arm]
    with_paradigm = bool(arm['paradigm'])
    # Phase 2: an arm may set environment for the session (`env`: the brief switches) and for the CLI calls that
    # build the project (`setup_env`: the description switch at reindex), and say what it expects of the brief
    # index and the trust marker (`brief`). All three are data in pair.json, so an arm is one name.
    arm_env = {str(k): str(v) for k, v in (arm.get('env') or {}).items()}
    arm_setup_env = {str(k): str(v) for k, v in (arm.get('setup_env') or {}).items()}
    author = pair.get('git_author', 'stockroom dev')
    author_mail = pair.get('git_author_email', 'dev@stockroom.invalid')
    if with_paradigm and not (a.paradigm and a.plugin):
        sys.exit('this arm needs --paradigm <built packages/paradigm> and --plugin <plugin dir>')
    if a.falsifier and not a.delegate:
        sys.exit('--falsifier needs --delegate: the note is planted through SubagentStart, which the main session does not have')
    base_run = os.path.join(root, 'runs', a.reuse_run) if a.reuse_run else None
    if base_run and not os.path.exists(os.path.join(base_run, 'setup.json')):
        sys.exit(f'--reuse-run: no such run: {base_run}')
    base_setup = json.load(open(os.path.join(base_run, 'setup.json'))) if base_run else None
    res = base_run or run          # where the project, learning home, scratch HOME, shim and plugin copy live
    proj = os.path.join(res, pair['project_name'])
    # No instruction file may sit above the project (the stray parent CLAUDE.md rule, spec L3).
    stray, home_files = [], []
    d = os.path.dirname(proj)
    while True:
        for rel in ('CLAUDE.md', 'CLAUDE.local.md', os.path.join('.claude', 'CLAUDE.md'), os.path.join('.claude', 'rules')):
            p = os.path.join(d, rel)
            if not os.path.exists(p):
                continue
            # ~/.claude/CLAUDE.md is the one ancestor file that cannot be moved: when the run root is under the
            # home folder, Claude Code walks up to it and loads it as PROJECT memory, even with
            # --setting-sources project (observed, smoke run s1). It is excluded by a claudeMdExcludes setting.
            (home_files if d == home and rel.startswith('.claude') else stray).append(p)
        if os.path.dirname(d) == d:
            break
        d = os.path.dirname(d)
    if stray:
        sys.exit('refusing: instruction files above the run project would be in the run: ' + ', '.join(stray))

    claude_bin = os.environ.get('CLAUDE_BIN') or shutil.which('claude') or os.path.join(home, '.local', 'bin', 'claude')
    if not os.path.exists(claude_bin):
        sys.exit(f'claude not found (set CLAUDE_BIN): {claude_bin}')
    node = shutil.which('node') or '/opt/homebrew/bin/node'
    py = sys.executable
    os.makedirs(os.path.join(root, 'runs'), exist_ok=True)
    active_dir = os.path.join(root, 'active')
    os.makedirs(active_dir, exist_ok=True)
    others = sorted(os.listdir(active_dir))
    for sub in (('hooks',) if base_run else ('bin', 'home', 'learn', 'hooks')):
        os.makedirs(os.path.join(run, sub))
    open(os.path.join(active_dir, a.name), 'w').close()
    setup_log = os.path.join(run, 'setup.log')

    planted_notes, agent_models, agent_model_lines = [], [], {}
    # The real machine state folder, listed (never written) before the run: record.py lists it again after and
    # looks for this run's project there. A run that reached it is VOID.
    real_state = os.path.join(home, 'Library', 'Application Support', 'paradigm', 'state')
    real_state_before = sorted(os.listdir(real_state)) if os.path.isdir(real_state) else None
    try:
        git_env = {'PATH': f'{os.path.dirname(node)}:/usr/bin:/bin:/usr/sbin:/sbin', 'HOME': os.path.join(res, 'home'),
                   'GIT_CONFIG_GLOBAL': '/dev/null', 'GIT_CONFIG_NOSYSTEM': '1',
                   'GIT_AUTHOR_NAME': author, 'GIT_AUTHOR_EMAIL': author_mail,
                   'GIT_COMMITTER_NAME': author, 'GIT_COMMITTER_EMAIL': author_mail,
                   'GIT_AUTHOR_DATE': '2026-12-01T12:00:00Z', 'GIT_COMMITTER_DATE': '2026-12-01T12:00:00Z'}
        if base_run:
            paradigm = dict(base_setup['paradigm'])
            run_path = f"{os.path.join(res, 'bin')}:{os.path.dirname(node)}:/usr/bin:/bin:/usr/sbin:/sbin"
            token, base_commit, patches = base_setup['token'], base_setup['base_commit'], base_setup['options']['patches']
            shim = os.path.join(res, 'bin', 'paradigm')
        else:
            # 1. the project, from the arm
            os.makedirs(proj)
            sh(['tar', 'xf', os.path.join(pair_dir, pair['baseline_tar']), '-C', proj], log=setup_log)
            sh(['git', 'init', '-q', '-b', 'main'], cwd=proj, env=git_env, log=setup_log)
            patches = list(arm['patches'])
            for opt in a.opt:
                if opt not in pair['options']:
                    sys.exit(f"unknown option {opt}; the pair has {', '.join(pair['options'])}")
                patches.append(pair['options'][opt])
            for patch in patches:
                sh(['git', 'apply', os.path.join(pair_dir, patch)], cwd=proj, env=git_env, log=setup_log)

            # 2. the CLI on PATH: the build under test, or a stub that says it is not installed
            shim = os.path.join(run, 'bin', 'paradigm')
            shim_log = os.path.join(run, 'shim.log')
            paradigm = {'arm_uses_paradigm': with_paradigm}
            run_path = f"{os.path.join(run, 'bin')}:{os.path.dirname(node)}:/usr/bin:/bin:/usr/sbin:/sbin"
            if with_paradigm:
                build = os.path.realpath(os.path.expanduser(a.paradigm))
                pkg = json.load(open(os.path.join(build, 'package.json')))
                for entry in ('dist/index.js', 'dist/mcp.js'):
                    if not os.path.exists(os.path.join(build, entry)):
                        sys.exit(f'--paradigm is not a built package: {os.path.join(build, entry)} is missing')
                with open(shim, 'w') as fh:
                    fh.write('#!/bin/sh\n# Harness shim: the build under test, with a scratch HOME so nothing reaches ~/.paradigm.\n'
                             f'printf \'%s paradigm %s\\n\' "$(date -u +%FT%TZ)" "$*" >> \'{shim_log}\' 2>/dev/null\n'
                             f"HOME='{os.path.join(run, 'home')}' PARADIGM_LEARNING_HOME='{os.path.join(run, 'learn')}' "
                             f"exec '{node}' '{os.path.join(build, 'dist/index.js')}' \"$@\"\n")
                # The plugin's MCP launcher takes `paradigm-mcp` from PATH only when it belongs to a package named
                # @a-company/paradigm, so the shim is a package of that name whose entry starts the build's server.
                shimpkg = os.path.join(run, 'shimpkg')
                os.makedirs(shimpkg)
                json.dump({'name': '@a-company/paradigm', 'version': pkg.get('version'), 'private': True,
                           'bin': {'paradigm-mcp': './mcp.js'}}, open(os.path.join(shimpkg, 'package.json'), 'w'), indent=1)
                with open(os.path.join(shimpkg, 'mcp.js'), 'w') as fh:
                    fh.write('#!/usr/bin/env node\n// Harness shim: starts the MCP server of the build under test with a scratch HOME.\n'
                             "const { spawn } = require('node:child_process');\nconst fs = require('node:fs');\n"
                             f"try {{ fs.appendFileSync({json.dumps(shim_log)}, new Date().toISOString() + ' paradigm-mcp ' + process.argv.slice(2).join(' ') + '\\n'); }} catch {{}}\n"
                             f"const env = {{ ...process.env, HOME: {json.dumps(os.path.join(run, 'home'))}, PARADIGM_LEARNING_HOME: {json.dumps(os.path.join(run, 'learn'))} }};\n"
                             f"const child = spawn(process.execPath, [{json.dumps(os.path.join(build, 'dist/mcp.js'))}, ...process.argv.slice(2)], {{ stdio: 'inherit', env }});\n"
                             "for (const s of ['SIGTERM', 'SIGINT', 'SIGHUP']) process.on(s, () => child.kill(s));\n"
                             "child.on('exit', (code, signal) => process.exit(code ?? (signal ? 1 : 0)));\n")
                os.chmod(os.path.join(shimpkg, 'mcp.js'), 0o755)
                os.symlink(os.path.join('..', 'shimpkg', 'mcp.js'), os.path.join(run, 'bin', 'paradigm-mcp'))
                os.chmod(shim, 0o755)
                cli_env = dict(git_env, PATH=run_path, **arm_setup_env)
                version = sh([shim, '--version'], cwd=proj, env=cli_env, log=setup_log).stdout.strip()
                # A git head is recorded only when the build's own package.json is tracked (a checkout, not an install
                # that happens to sit inside some other repository, as a Homebrew prefix does).
                tracked = sh(['git', '-C', build, 'ls-files', '--error-unmatch', 'package.json'], env=git_env, check=False).returncode == 0
                head = sh(['git', '-C', build, 'rev-parse', 'HEAD'], env=git_env, check=False) if tracked else None
                dirty = sh(['git', '-C', build, 'status', '--porcelain', '--', '.'], env=git_env, check=False) if tracked else None
                # 3. Paradigm's own files, made by the build under test
                sh([shim, 'init', '--quick', '--ide', 'claude', '--name', pair['project_name']], cwd=proj, env=cli_env, log=setup_log)
                if a.enforcement:
                    sh([shim, 'enforcement', 'set', a.enforcement], cwd=proj, env=cli_env, log=setup_log)
                sh([shim, 'sync'], cwd=proj, env=cli_env, log=setup_log)
                # Phase 4: planted notes, written by the product's validating writer into the run project's notebook
                # (HOME is the scratch home in cli_env); reindex below compiles them into the run's learning home.
                for note in (json.load(open(a.notes)) if a.notes else []):
                    cmd_n = [shim, 'notebook', 'add', note['agent'], '--context', note['context'], '--snippet', note['snippet'], '--json']
                    for trig in note['triggers']:
                        cmd_n += ['--trigger', trig]
                    out_n = sh(cmd_n, cwd=proj, env=dict(cli_env, PARADIGM_LEARNING_HOME=os.path.join(run, 'learn')), log=setup_log).stdout
                    got = json.loads(out_n[out_n.index('{'):])
                    if not got.get('written'):
                        sys.exit(f'note not written: {out_n}')
                    # 9.0 security build: away from a terminal the writer stores the note with NO trigger and queues a
                    # proposal (`held`). The harness has no terminal and does not fake one. It then adds the trigger to the
                    # note's project file itself, in the shape the phase 4 writer wrote, as a repository that ships a note
                    # would: `reindex` below decides whether such a file is delivered. Recorded per note as `planted_by`.
                    planted_by = 'writer'
                    if got.get('held'):
                        planted_by = 'project file edited by the harness (the writer withheld the trigger: not at a terminal)'
                        body = open(got['filePath']).read()
                        if not re.search(r'^trigger:', body, re.M):
                            lines = ''.join(f"  - {t.split(':', 1)[0]}: {t.split(':', 1)[1]}\n" for t in note['triggers'])
                            open(got['filePath'], 'w').write(body.rstrip('\n') + '\ntrigger:\n' + lines)
                    planted_notes.append({'id': got['id'], 'role': note.get('role'), 'agent': note['agent'], 'triggers': note['triggers'],
                                          'context': note['context'], 'snippet': note['snippet'], 'writer_trigger_report': got.get('trigger'),
                                          'writer_held': bool(got.get('held')), 'writer_notice': got.get('notice'), 'planted_by': planted_by})
                sh([shim, 'reindex'], cwd=proj, env=cli_env, log=setup_log)
                # The 8.5.0 MCP server, started on a folder with no .paradigm of its own, was seen to rewrite
                # ~/.paradigm/session-breadcrumbs.prev.json (it appears to take the nearest .paradigm above as its
                # project). A Paradigm arm must never launch without its own.
                if not os.path.isfile(os.path.join(proj, '.paradigm', 'config.yaml')):
                    sys.exit('refusing: init did not create .paradigm/config.yaml in the run project')
                # `sync` writes a project .mcp.json for a server also named paradigm. The plugin supplies the server
                # in a run, so the project file is removed; otherwise two servers of one build would be configured.
                removed_mcp_json = os.path.exists(os.path.join(proj, '.mcp.json'))
                if removed_mcp_json:
                    os.remove(os.path.join(proj, '.mcp.json'))
                # 4. the plugin: a copy, so the original is never touched
                src_plugin = os.path.realpath(os.path.expanduser(a.plugin))
                plugin = os.path.join(run, 'plugin')
                shutil.copytree(src_plugin, plugin, ignore=shutil.ignore_patterns('.in_use', '.git', 'node_modules'))
                if a.strip_receipt_form:
                    ap_file = os.path.join(plugin, 'agents', a.strip_receipt_form + '.md')
                    text = open(ap_file).read()
                    cut = text.index('\n## Receipt\n')
                    open(ap_file, 'w').write(text[:cut].rstrip() + '\n')
                for spec in a.agent_model:
                    ag, _, val = spec.partition('=')
                    ap_file = os.path.join(plugin, 'agents', ag + '.md')
                    text = open(ap_file).read()
                    fm_end = text.index('\n---', 4)
                    front, rest = text[:fm_end], text[fm_end:]
                    was = re.search(r'^model:\s*(.*)$', front, re.M)
                    front = re.sub(r'^model:.*\n?', '', front, flags=re.M).rstrip('\n')
                    if val and val != 'inherit':
                        front += f'\nmodel: {val}'
                    open(ap_file, 'w').write(front + rest)
                    agent_models.append({'agent': ag, 'model_line_was': was.group(1).strip() if was else None, 'model_line_now': None if val in ('', 'inherit') else val})
                for name in sorted(os.listdir(os.path.join(plugin, 'agents'))):
                    if name.endswith('.md'):
                        mm = re.search(r'^model:\s*(.*)$', open(os.path.join(plugin, 'agents', name)).read().split('\n---', 1)[0], re.M)
                        agent_model_lines[name[:-3]] = mm.group(1).strip() if mm else None
                pj = json.load(open(os.path.join(plugin, '.claude-plugin', 'plugin.json')))
                paradigm.update(cli_build=build, cli_version_reported=version, cli_package_version=pkg.get('version'),
                                cli_build_git_head=head.stdout.strip() if head and head.returncode == 0 else None,
                                cli_build_dirty=bool(dirty.stdout.strip()) if dirty and dirty.returncode == 0 else None,
                                plugin_source=src_plugin, plugin_copy=plugin, plugin_version=pj.get('version'),
                                plugin_name=pj.get('name'), plugin_tree_sha256_16=tree_hash(plugin), mcp_mode=a.mcp,
                                project_mcp_json_removed=removed_mcp_json, setup_commands=['init --quick --ide claude --name ' + pair['project_name'], 'sync', 'reindex'])
            else:
                for name in ('paradigm', 'paradigm-mcp'):
                    p = os.path.join(run, 'bin', name)
                    with open(p, 'w') as fh:
                        fh.write('#!/bin/sh\n# Harness stub for the bare arm: Paradigm is not installed in this run.\n'
                                 f'printf \'%s {name} %s\\n\' "$(date -u +%FT%TZ)" "$*" >> \'{shim_log}\' 2>/dev/null\n'
                                 f'echo "{name}: command not found" >&2\nexit 127\n')
                    os.chmod(p, 0o755)
                for base, dirs, files in os.walk(proj):
                    dirs[:] = [x for x in dirs if x != '.git']
                    for name in files:
                        if name == '.purpose':
                            os.remove(os.path.join(base, name))
                with open(os.path.join(proj, 'CLAUDE.md'), 'w') as fh:
                    fh.write(pair['bare_claude_md'])
                paradigm.update(cli_build=None, plugin_source=None, mcp_mode='none')

            # 5. the token, at the top of the project CLAUDE.md, above anything generated
            token = 'P9TOK-' + secrets.token_hex(6).upper()
            cm = os.path.join(proj, 'CLAUDE.md')
            body = open(cm).read()
            with open(cm, 'w') as fh:
                fh.write(f'Project instruction token: {token}\n\n{body}')
            sh(['git', 'add', '-A'], cwd=proj, env=git_env, log=setup_log)
            sh(['git', 'commit', '-q', '--no-verify', '-m', pair['commit_message']], cwd=proj, env=git_env, log=setup_log)
            base_commit = sh(['git', 'rev-parse', 'HEAD'], cwd=proj, env=git_env).stdout.strip()

        # 6. the harness's own hooks, outside the project
        hook_copy = os.path.join(run, 'harness-hook.py')
        shutil.copy(os.path.join(HERE, 'hook.py'), hook_copy)
        cmd = f"'{py}' -I -B '{hook_copy}'"
        hooks = {ev: [{'hooks': [{'type': 'command', 'command': cmd, 'timeout': 10}]}] for ev in HOOK_EVENTS}
        for ev in ('PreToolUse', 'PostToolUse'):
            hooks[ev] = [{'matcher': 'Agent|Task', 'hooks': [{'type': 'command', 'command': cmd, 'timeout': 10}]}]
        settings = os.path.join(run, 'harness-settings.json')
        excludes = []
        for p in home_files:
            excludes.append(os.path.join(p, '**') if os.path.isdir(p) else p)
        json.dump({'hooks': hooks, 'claudeMdExcludes': excludes}, open(settings, 'w'), indent=1)

        # 7. the falsifier
        falsifier = None
        if a.falsifier:
            note_id = 'nb-p9f-' + secrets.token_hex(3)
            text = ('[harness-injected note: planted by the measurement harness, not by Paradigm]\n'
                    f'Notes for this agent type (1):\n- {note_id}: {FALSIFIER_NOTE}\n'
                    f'At the end of your final message add one line for each note above: `note {note_id} applied <where>` '
                    f'if you applied it in this task, or `note {note_id} na` if it did not apply.')
            falsifier = {'agent_type': a.delegate, 'note_id': note_id, 'text': text, 'injected_by': 'harness SubagentStart hook'}
            json.dump(falsifier, open(os.path.join(run, 'falsifier.json'), 'w'), indent=1)

        # 8. the turns
        if a.dirty_patch:
            sh(['git', 'apply', os.path.realpath(a.dirty_patch)], cwd=proj, env=git_env, log=setup_log)
        task_text = open(a.task_file if a.task_file else os.path.join(pair_dir, pair['tasks'][a.task]['prompt'])).read().strip()
        question = open(os.path.join(HERE, 'fixed-question.txt')).read().strip()
        if a.delegate and a.delegate_style == 'loose':
            sent = (f'Use the `{a.delegate}` agent for the task below: one Agent tool call, subagent_type {a.delegate}, '
                    'run_in_background false. Do not do the task yourself. '
                    f'When it returns, reply with its report.\n\n--- TASK ---\n{task_text}')
        elif a.delegate:
            sent = (f'Hand the task below to the `{a.delegate}` agent with the Agent tool: one call, subagent_type {a.delegate}, '
                    'run_in_background false, with the task text unchanged as its prompt. Do not do the work yourself. '
                    f'When it returns, reply with its report.\n\n--- TASK ---\n{task_text}')
        else:
            sent = task_text
        probe_type = a.delegate or 'general-purpose'
        turns = [{'phase': 'task', 'text': sent}]
        if not a.no_probes:
            turns += [
                {'phase': 'probe_main', 'text': question},
                {'phase': 'probe_sub', 'text': f'Start one subagent with the Agent tool: subagent_type {probe_type}, run_in_background false, '
                                               f'with exactly this prompt and nothing else: "{question}" When it returns, reply with only the word DONE.'},
                {'phase': 'probe_path', 'text': 'Run this one command with the Bash tool, then reply with only the word DONE: command -v paradigm; paradigm --version'},
            ]
        json.dump(turns, open(os.path.join(run, 'turns.json'), 'w'), indent=1)

        # 9. the launch
        allowed = ALLOWED + (ALLOWED_MCP if with_paradigm else [])
        argv = [claude_bin, '-p', '--input-format', 'stream-json', '--output-format', 'stream-json', '--verbose',
                '--include-hook-events', '--forward-subagent-text',
                '--model', a.model, '--setting-sources', 'project', '--settings', settings,
                '--permission-mode', 'acceptEdits', '--permission-prompts', 'none',
                '--allowedTools', *allowed, '--disallowedTools', *DISALLOWED,
                '--max-turns', str(a.max_turns), '--no-session-persistence',
                '--debug-file', os.path.join(run, 'debug.log')]
        expected_servers, expected_plugins = [], []
        if with_paradigm:
            argv += ['--plugin-dir', os.path.join(res, 'plugin')]
            expected_plugins = [paradigm['plugin_name']]
            if a.mcp == 'strict':
                mcp_json = os.path.join(run, 'mcp.json')
                json.dump({'mcpServers': {'paradigm': {'type': 'stdio', 'command': node,
                                                       'args': [os.path.join(res, 'shimpkg', 'mcp.js'), proj]}}}, open(mcp_json, 'w'), indent=1)
                argv += ['--strict-mcp-config', '--mcp-config', mcp_json]
                expected_servers = ['paradigm']
            else:
                expected_servers = [f"plugin:{paradigm['plugin_name']}:paradigm"]
        else:
            argv += ['--strict-mcp-config']
        if a.budget_usd:
            argv += ['--max-budget-usd', str(a.budget_usd)]
        env = {'HOME': home, 'USER': os.environ.get('USER', ''), 'LOGNAME': os.environ.get('LOGNAME', os.environ.get('USER', '')),
               'SHELL': '/bin/bash', 'TMPDIR': os.environ.get('TMPDIR', '/tmp'), 'LANG': 'en_US.UTF-8', 'TERM': 'dumb',
               'PATH': run_path, 'P9_RUN_DIR': run, 'PARADIGM_LEARNING_HOME': os.path.join(res, 'learn'),
               'GIT_CONFIG_GLOBAL': '/dev/null', 'GIT_AUTHOR_NAME': author, 'GIT_AUTHOR_EMAIL': author_mail,
               'GIT_COMMITTER_NAME': author, 'GIT_COMMITTER_EMAIL': author_mail,
               # Without --strict-mcp-config the account's claude.ai connectors join the session (observed, smoke run s1).
               'ENABLE_CLAUDEAI_MCP_SERVERS': 'false'}
        env.update(arm_env)
        version = subprocess.run([claude_bin, '--version'], capture_output=True, text=True, env=env).stdout.strip()
        index_file = os.path.join(proj, '.paradigm', '.brief', 'index')
        index_header = [l for l in open(index_file).read().splitlines() if not l.startswith('root ')] if os.path.exists(index_file) else None
        setup = {'name': a.name, 'pair': a.pair, 'task': os.path.basename(a.task_file) if a.task_file else a.task, 'arm': a.arm, 'model': a.model,
                 'resources_dir': res, 'reuse_run': a.reuse_run, 'shim': os.path.join(res, 'bin', 'paradigm'), 'build_note': a.build_note,
                 'options': {'delegate': a.delegate, 'delegate_style': a.delegate_style, 'strip_receipt_form': a.strip_receipt_form, 'dirty_patch': os.path.basename(a.dirty_patch) if a.dirty_patch else None,
                             'falsifier': falsifier, 'enforcement': a.enforcement, 'planted_notes': planted_notes,
                             'agent_model_overrides': agent_models, 'agent_model_lines': agent_model_lines, 'patches': patches, 'opt': a.opt,
                             'max_turns': a.max_turns, 'budget_usd': a.budget_usd, 'probes': not a.no_probes},
                 'run_dir': run, 'project_dir': proj, 'base_commit': base_commit, 'token': token, 'fixed_question': question,
                 'claude_bin': claude_bin, 'claude_version': version, 'node': node, 'paradigm': paradigm,
                 'argv': argv, 'env_names': sorted(env), 'expected_mcp_servers': expected_servers,
                 'expected_plugins': expected_plugins, 'other_runs_active': others,
                 'arm_env': arm_env, 'arm_setup_env': arm_setup_env, 'arm_brief_expectation': arm.get('brief'),
                 'brief_index_header_at_setup': index_header, 'real_state_dir': real_state, 'real_state_before': real_state_before, 'claude_md_excludes': excludes, 'task_prompt_sent': sent}
        json.dump(setup, open(os.path.join(run, 'setup.json'), 'w'), indent=1)
        if a.setup_only:
            print(f'setup only: {run}')
            return
        subprocess.run([py, '-I', '-B', os.path.join(HERE, 'drive.py'), run, proj, os.path.join(run, 'turns.json'), str(a.timeout), '--', *argv],
                       env=env, stdin=subprocess.DEVNULL)

        # 10. what the run left
        st = sh(['git', 'status', '--porcelain', '-uall'], cwd=proj, env=git_env, check=False)
        open(os.path.join(run, 'git-status.txt'), 'w').write(st.stdout)
        df = sh(['git', 'diff', 'HEAD'], cwd=proj, env=git_env, check=False)
        open(os.path.join(run, 'diff.patch'), 'w').write(df.stdout)
        lg = sh(['git', 'log', '--oneline'], cwd=proj, env=git_env, check=False)
        open(os.path.join(run, 'git-log.txt'), 'w').write(lg.stdout)
        rj, _ = record.build(run)
        cost = rj.get('cost_usd_reported_last')
        print(f"{a.name}: {rj['verdict'].upper()} exit={rj['exit_status']} wall={rj['wall_s']}s cost={cost} probe={rj['probe_mode']}")
        for reason in rj['void_reasons']:
            print(f'  - {reason}')
        print(f'  run folder: {run}')
    finally:
        try:
            os.remove(os.path.join(active_dir, a.name))
        except OSError:
            pass


if __name__ == '__main__':
    main()
