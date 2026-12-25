// @keeps guards the hook time budget: every plugin hook exits and closes its pipes promptly, and no hook backgrounds a command without detaching all three descriptors
/**
 * Hook timing regression (7.15.2): every Claude Code plugin hook must exit AND
 * close its stdout/stderr pipe promptly. Claude Code waits for EOF on the
 * hook's pipes, not for the script's exit, so a background child that inherits
 * them — or a slow foreground scan — turns into a stall up to the hook timeout
 * (the Stop hook's 30 s) on every turn.
 *
 * The Stop fixture is a git repo with 16 nested agent worktrees (each its own
 * repo full of .purpose files with anchors): the layout that made the old
 * `find`-based discovery + per-line-fork Check 4 take 30 s+.
 */
import { childHome, childSessionFile, childState } from '../src/test-shell-utils.js';
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { spawn, execFileSync } from 'child_process';
import { briefHookLine } from '../../paradigm-mcp/src/utils/brief-index.js';

const PLUGIN_SCRIPTS = path.resolve(__dirname, '..', '..', '..', 'plugins', 'paradigm', 'scripts');
const BUDGET_MS = Number(process.env.PARADIGM_HOOK_BUDGET_MS || 2000);
/**
 * The Read hook runs on every Read: the median of 15 runs must stay under
 * this. Measured on macOS: 5 ms with nothing to say, 7 ms delivering (spec
 * budgets 25 and 40 ms at p95; 150 and 200 on Windows). Starting node costs
 * about 66 ms and the CLI several hundred, so either would fail this.
 */
const READ_BUDGET_MS = Number(process.env.PARADIGM_READ_HOOK_BUDGET_MS || (process.platform === 'win32' ? 400 : 50));

let root: string;
let binDir: string;
const BRIEF = `[paradigm] Brief for packages/p0/src/a.ts (before you change it)\n${'Trap text. '.repeat(100)}`;

function git(cwd: string, ...args: string[]): void {
  execFileSync('git', ['-c', 'user.email=t@t', '-c', 'user.name=t', ...args], { cwd, stdio: 'ignore' });
}

function writePurposes(base: string, n: number): void {
  for (let i = 0; i < n; i++) {
    const dir = path.join(base, 'packages', `p${i}`);
    fs.mkdirSync(dir, { recursive: true });
    const anchors = Array.from({ length: 40 }, (_, k) => `      - src/missing-${k}.ts`).join('\n');
    fs.writeFileSync(path.join(dir, '.purpose'), `aspects:\n  a${i}:\n    anchors:\n${anchors}\n`);
  }
}

/** Run a hook the way Claude Code does; resolve when BOTH pipes hit EOF. */
function runHook(script: string, input: object, extraEnv: Record<string, string> = {}, args: string[] = []): Promise<{ ms: number; code: number | null; stderr: string; stdout: string }> {
  return new Promise((resolve) => {
    const start = performance.now();
    const ch = spawn('/bin/sh', [path.join(PLUGIN_SCRIPTS, script), ...args], {
      cwd: root,
      env: { PATH: `${binDir}:/usr/bin:/bin`, HOME: childHome(root), ...extraEnv },
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    let stderr = '';
    let stdout = '';
    let code: number | null = null;
    let open = 2;
    let exited = false;
    const done = (): void => {
      if (open === 0 && exited) resolve({ ms: performance.now() - start, code, stderr, stdout });
    };
    ch.stdout.on('data', (d) => (stdout += d));
    ch.stderr.on('data', (d) => (stderr += d));
    ch.stdout.on('close', () => { open--; done(); });
    ch.stderr.on('close', () => { open--; done(); });
    ch.on('exit', (c) => { code = c; exited = true; done(); });
    ch.stdin.end(JSON.stringify({ session_id: 't', cwd: root, ...input }));
  });
}

beforeAll(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'paradigm-hook-timing-'));
  binDir = fs.mkdtempSync(path.join(os.tmpdir(), 'paradigm-hook-timing-bin-'));
  fs.mkdirSync(path.join(root, '.paradigm', 'events'), { recursive: true });
  fs.writeFileSync(path.join(root, '.paradigm', 'events', 'verdicts.jsonl'), '{"verdict":"accepted","agent":"x"}\n');
  writePurposes(root, 20);
  fs.mkdirSync(path.join(root, 'packages', 'p0', 'src'), { recursive: true });
  fs.writeFileSync(path.join(root, 'packages', 'p0', 'src', 'a.ts'), 'export const a = 1;\n');
  git(root, 'init', '-q');
  git(root, 'add', '-A');
  git(root, 'commit', '-qm', 'init');
  for (let w = 0; w < 16; w++) {
    const wt = path.join(root, '.claude', 'worktrees', `agent-${w}`);
    writePurposes(wt, 20);
    git(wt, 'init', '-q');
  }
  fs.appendFileSync(path.join(root, 'packages', 'p0', 'src', 'a.ts'), '// edit\n');
  // session 't' edited a.ts through Write/Edit (the touched-files ledger the Stop hook judges)
  childHome(root);
  fs.writeFileSync(childSessionFile(root, 't.touched'), 'packages/p0/src/a.ts\n');
  // A compiled brief index with one entry (the stored shape; #brief-index builds it at reindex), an hour
  // old, and the SessionStart hook's trust marker for the read-timing session.
  const briefDir = path.join(childState(root), 'brief');
  fs.mkdirSync(path.join(briefDir, 'f', 'packages', 'p0', 'src'), { recursive: true });
  fs.writeFileSync(path.join(briefDir, 'f', 'packages', 'p0', 'src', 'a.ts.b'), `brief-entry 1 kind=full chars=${BRIEF.length}\n${briefHookLine(BRIEF)}\n`);
  fs.writeFileSync(path.join(briefDir, 'index'), `paradigm-brief-index 1\nroot ${fs.realpathSync(root)}\n`);
  const hourAgo = new Date(Date.now() - 3_600_000);
  fs.utimesSync(path.join(briefDir, 'index'), hourAgo, hourAgo);
  childSessionFile(root, 'rd-timing.started');
  fs.writeFileSync(path.join(root, 'packages', 'p0', 'src', 'quiet.ts'), 'export const q = 1;\n');
  const older = new Date(Date.now() - 7_200_000);
  fs.utimesSync(path.join(root, 'packages', 'p0', 'src', 'quiet.ts'), older, older);
  // Stub CLI: fast checks, but every "fire-and-forget" verb sleeps 10 s. If any
  // hook backgrounds one without detaching it, the pipe stays open and the
  // EOF-based timing below blows the budget.
  fs.writeFileSync(
    path.join(binDir, 'paradigm'),
    `#!/bin/sh
case "$1 $2" in
  "ambient postflight"|"event emit") sleep 10; exit 0 ;;
esac
case "$1 $2" in
  "internal ledger-slice")
    echo "$*" >> "$0.ledger-slice-calls"
    case " $* " in *" --channel bash "*) E=PostToolUse ;; *) E=PreToolUse ;; esac
    echo '{"hookSpecificOutput":{"hookEventName":"'"$E"'","additionalContext":"[paradigm] Ledger for packages/p0/src/a.ts"}}'
    echo 'ledger-slice-meta slice=full edges=derived owner=folder traps=0 checks=0 dropped=0 chars=44'
    exit 0 ;;
esac
case "$1" in
  compliance-check) echo '{"driftedCount":0,"healedCount":0,"usedButUndeclaredCount":0}' ;;
  internal) echo '[]' ;;
esac
exit 0
`,
  );
  fs.chmodSync(path.join(binDir, 'paradigm'), 0o755);
});

afterAll(() => {
  fs.rmSync(root, { recursive: true, force: true });
  fs.rmSync(binDir, { recursive: true, force: true });
});

describe('plugin hooks close their pipes within budget', () => {
  it('Stop: blocks (missing anchors) and closes the pipe fast, ignoring nested worktrees', async () => {
    const r = await runHook('paradigm-stop.sh', { hook_event_name: 'Stop', stop_hook_active: false });
    expect(r.code).toBe(2); // blocking contract intact
    expect(r.stderr).toContain("Aspect anchor 'src/missing-0.ts' in ./packages/p0/.purpose does not exist");
    expect(r.stderr).not.toContain('.claude/worktrees');
    expect(r.ms).toBeLessThan(BUDGET_MS);
  }, 60_000);

  const cases: Array<[string, string, object]> = [
    ['SessionStart', 'paradigm-session-start.sh', { hook_event_name: 'SessionStart', source: 'startup' }],
    ['PreToolUse Bash', 'paradigm-precommit.sh', { hook_event_name: 'PreToolUse', tool_name: 'Bash', tool_input: { command: 'ls' } }],
    // a first source edit inside the project: the gate calls `paradigm internal ledger-slice` (asserted below)
    ['PreToolUse Write', 'paradigm-team-gate.sh', { hook_event_name: 'PreToolUse', tool_name: 'Write', tool_input: { file_path: 'packages/p0/src/a.ts' } }],
    ['PostToolUse Write', 'paradigm-postwrite.sh', { hook_event_name: 'PostToolUse', tool_name: 'Write' }],
    // the shell channel of the ledger push, in order: the baseline before a session's first command, ...
    ['PreToolUse Bash (baseline)', 'paradigm-precommit.sh', { hook_event_name: 'PreToolUse', tool_name: 'Bash', session_id: 'sh-timing', tool_input: { command: 'ls' } }],
    // ... a command that wrote nothing (one `git status` over 20 .purpose packages and 16 nested worktrees), ...
    ['PostToolUse Bash (nothing new)', 'paradigm-team-gate.sh', { hook_event_name: 'PostToolUse', tool_name: 'Bash', session_id: 'sh-timing', tool_input: { command: 'ls' }, tool_response: {} }],
    // ... one that wrote packages/p0/src/shell.ts (written by the test below): status plus the CLI call, ...
    ['PostToolUse Bash (push)', 'paradigm-team-gate.sh', { hook_event_name: 'PostToolUse', tool_name: 'Bash', session_id: 'sh-timing', tool_input: { command: 'cat > x' }, tool_response: {} }],
    // ... and every call after the push: one file test
    ['PostToolUse Bash (push spent)', 'paradigm-team-gate.sh', { hook_event_name: 'PostToolUse', tool_name: 'Bash', session_id: 'sh-timing', tool_input: { command: 'ls' }, tool_response: {} }],
    ['PostToolUse Skill', 'paradigm-skill-used.sh', { hook_event_name: 'PostToolUse', tool_name: 'Skill', tool_input: { skill: 'pdg-x' } }],
    ['PostToolUse Agent', 'paradigm-delegation.sh', { hook_event_name: 'PostToolUse', tool_name: 'Agent', tool_input: { subagent_type: 'paradigm:architect' }, tool_response: 'ok' }],
    // the receipt hook: a team agent's stop goes to the CLI (the stub answers at once), any other agent leaves before it
    ['SubagentStop', 'paradigm-subagent-stop.sh', { hook_event_name: 'SubagentStop', agent_id: 'a1', agent_type: 'paradigm:builder', model: 'claude-haiku-5-5', stop_hook_active: false, last_assistant_message: 'done' }],
    ['SubagentStop (not a team agent)', 'paradigm-subagent-stop.sh', { hook_event_name: 'SubagentStop', agent_id: 'a2', agent_type: 'Explore', stop_hook_active: false, last_assistant_message: 'done' }],
    ['PreToolUse SubagentHandback', 'paradigm-subagent-stop.sh', { hook_event_name: 'PreToolUse', tool_name: 'SubagentHandback', agent_id: 'a1', agent_type: 'paradigm:builder', tool_input: { message: 'report' } }],
    // the start channel: the CLI is asked for a start brief (the stub answers nothing) and the hook leaves
    ['PreToolUse Agent (start brief)', 'paradigm-team-gate.sh', { hook_event_name: 'PreToolUse', tool_name: 'Agent', session_id: 'rd-timing', tool_input: { prompt: 'Change packages/p0/src/a.ts', subagent_type: 'paradigm:builder' }, tool_use_id: 'toolu_t1' }],
  ];
  for (const [label, script, input] of cases) {
    it(`${label}: exits and closes the pipe within budget`, async () => {
      if (label === 'PostToolUse Bash (push)') fs.writeFileSync(path.join(root, 'packages', 'p0', 'src', 'shell.ts'), 'export const s = 1;\n');
      const r = await runHook(script, input);
      expect(r.code).not.toBeNull();
      expect(r.ms).toBeLessThan(BUDGET_MS);
    }, 30_000);
  }

  it('PreToolUse Read: the paths with nothing to say, and a delivery, each stay inside the Read budget (median of 15)', async () => {
    const read = (file: string, extra: object = {}) =>
      runHook('paradigm-team-gate.sh', { hook_event_name: 'PreToolUse', tool_name: 'Read', session_id: 'rd-timing', tool_input: { file_path: path.join(root, file) }, ...extra }, { CLAUDE_PROJECT_DIR: root }, ['read']);
    const median = async (go: (i: number) => ReturnType<typeof read>, says: boolean): Promise<number> => {
      await go(-1); // the first run of a kind pays for a cold file cache
      const ms: number[] = [];
      for (let i = 0; i < 15; i++) {
        const r = await go(i);
        expect(r.code).toBe(0);
        expect(r.stdout !== '').toBe(says);
        ms.push(r.ms);
      }
      return ms.sort((a, b) => a - b)[7];
    };
    // scanned and nothing to say; not a source file; already delivered to this run
    expect(await median(() => read('packages/p0/src/quiet.ts'), false)).toBeLessThan(READ_BUDGET_MS);
    expect(await median(() => read('README.md'), false)).toBeLessThan(READ_BUDGET_MS);
    await read('packages/p0/src/a.ts', { agent_id: 'spent', agent_type: 'paradigm:builder' });
    expect(await median(() => read('packages/p0/src/a.ts', { agent_id: 'spent', agent_type: 'paradigm:builder' }), false)).toBeLessThan(READ_BUDGET_MS);
    // a delivery: each run is another subagent's first read of the file
    expect(await median((i) => read('packages/p0/src/a.ts', { agent_id: `ag${i + 2}`, agent_type: 'paradigm:builder' }), true)).toBeLessThan(READ_BUDGET_MS);
  }, 60_000);

  it('the team gate asked the CLI for the ledger slice inside that budget', () => {
    const calls = fs.readFileSync(path.join(binDir, 'paradigm.ledger-slice-calls'), 'utf8');
    expect(calls).toContain('internal ledger-slice');
    expect(calls).toContain('--file=packages/p0/src/a.ts');
  });

  it('the shell channel asked for the slice of the file the command wrote, once', () => {
    const calls = fs.readFileSync(path.join(binDir, 'paradigm.ledger-slice-calls'), 'utf8').trim().split('\n').filter((l) => l.includes('--channel bash'));
    expect(calls).toHaveLength(1);
    expect(calls[0]).toContain('--file=packages/p0/src/shell.ts');
    expect(fs.readFileSync(childSessionFile(root, 'sh-timing.ledger-pushed'), 'utf8')).toBe('packages/p0/src/shell.ts\n');
  });

  it('no plugin hook backgrounds a command without detaching all three fds', () => {
    for (const f of fs.readdirSync(PLUGIN_SCRIPTS).filter((x) => x.endsWith('.sh'))) {
      const lines = fs.readFileSync(path.join(PLUGIN_SCRIPTS, f), 'utf8').split('\n');
      for (const line of lines) {
        const code = line.replace(/^\s*#.*$/, '');
        if (/[^&]&\s*$/.test(code)) {
          // stdin from /dev/null, and stdout to /dev/null or to a file the hook reads back (never the hook's own pipe)
          // Either order of the two redirections detaches stderr: `2>/dev/null` after the file (the old form) or
          // before it (9.0.2, D7: a failed open of the file is then silent too).
          const detached = /<\s*\/dev\/null\s*>\s*(\/dev\/null\s+2>&1|"\$[A-Z_]+"\s+2>\s*\/dev\/null)\s*&\s*$/.test(code)
            || /<\s*\/dev\/null\s+2>\s*\/dev\/null\s*>\s*"\$[A-Z_]+"\s*&\s*$/.test(code);
          expect(detached, `${f}: ${line.trim()}`).toBe(true);
        }
      }
    }
  });
});
