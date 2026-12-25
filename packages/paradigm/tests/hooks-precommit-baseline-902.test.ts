// @keeps 9.0.2: the bash baseline is saved at the first shell command whatever the ledger push decides; the push itself prints nothing here
/**
 * The bash baseline (9.0.2). claude-code-precommit.sh saves an agent's baseline at its first
 * PreToolUse(Bash), whether or not the ledger push is on, and whatever the push budget says. The
 * claims check relies on it: a run with no baseline shows a clean tree after it committed.
 *
 * Four states used to leave without a baseline: PARADIGM_LEDGER_PUSH=off, PARADIGM_LEDGER_PUSH_MAX=0,
 * the quick path with the agent's push already spent, and the push budget spent on the full path.
 */
import { afterEach, describe, expect, it } from 'vitest';
import * as fs from 'fs';
import * as path from 'path';
import { spawnSync } from 'child_process';
import { SH, SHELL_TEST_TIMEOUT, SYS_PATH, baseEnv, childHome, learnPathStubLines, pathValue, recordStateDir, shellPath, tempDir } from '../src/test-shell-utils.js';
import { sessionFileByLegacyName, sessionStateRoot } from '../../paradigm-mcp/src/utils/session-state.js';
import { ingestReceipt } from '../../paradigm-mcp/src/utils/receipt.js';
import { resetLearningStoreCaches } from '../../paradigm-mcp/src/utils/learning-stores.js';
import { claimsFailedFile, readFailedClaims } from '../../paradigm-mcp/src/utils/receipt-claims.js';

const SCRIPTS = path.resolve(__dirname, '..', 'src', 'commands', 'hooks', 'scripts');
const SID = 'p902-base';
const AGENT = 'ag-base';
const dirs: string[] = [];
afterEach(() => { for (const d of dirs.splice(0)) fs.rmSync(d, { recursive: true, force: true, maxRetries: 3 }); });

interface Out { status: number | null; stdout: string; stderr: string }
const marker = (root: string, name: string): string => { const f = sessionFileByLegacyName(root, name); fs.mkdirSync(path.dirname(f), { recursive: true }); return f; };
const known = (root: string): void => recordStateDir(childHome(root), root, path.dirname(sessionStateRoot(root)));
const gitIn = (cwd: string, ...args: string[]) => spawnSync('git', ['-c', 'user.email=t@t', '-c', 'user.name=t', ...args], { cwd, encoding: 'utf8' });
function write(root: string, rel: string, content: string): void {
  const abs = path.join(root, ...rel.split('/'));
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  fs.writeFileSync(abs, content);
}

function stub(): string {
  const bin = tempDir('paradigm-902-base-bin-');
  const state = tempDir('paradigm-902-base-state-');
  dirs.push(bin, state);
  fs.writeFileSync(path.join(bin, 'paradigm'), `#!/bin/sh
${learnPathStubLines(state)}case "$1" in
  enforcement) echo '{}' ;;
  compliance-check) echo '{"driftedCount":0,"healedCount":0,"usedButUndeclaredCount":0}' ;;
  internal) echo '[]' ;;
esac
exit 0
`);
  fs.chmodSync(path.join(bin, 'paradigm'), 0o755);
  return bin;
}

function run(script: string, root: string, input: object, bin: string, env: Record<string, string> = {}, pretty = false): Out {
  const body = { cwd: root, ...input };
  const r = spawnSync(SH, [shellPath(path.join(SCRIPTS, script))], {
    input: pretty ? JSON.stringify(body, null, 2) : JSON.stringify(body),
    cwd: root,
    env: { ...baseEnv(), PATH: pathValue([bin, ...SYS_PATH]), HOME: childHome(root), PARADIGM_HOOK_MONITOR_OFF: '1', ...env },
    encoding: 'utf8',
  });
  return { status: r.status, stdout: r.stdout, stderr: r.stderr };
}

/** A repository with a committed, covered source file, and the project's config and index. */
function repo(): string {
  resetLearningStoreCaches();
  const root = tempDir('paradigm-902-base-');
  dirs.push(root);
  write(root, '.paradigm/config.yaml', 'version: "2.0"\nproject: p902-base\n');
  write(root, '.paradigm/.sessions/.keep', '');
  write(root, 'src/log/.purpose', 'version: "2.0"\ncomponents:\n  event-log:\n    description: The run log.\n    path: record.ts\n');
  write(root, 'src/log/record.ts', 'export const recordRun = () => 1;\n');
  gitIn(root, 'init', '-q');
  gitIn(root, 'add', '-A');
  gitIn(root, 'commit', '-qm', 'init');
  known(root);
  return root;
}

/** The Bash call an agent makes; the compact form takes the quick path, the pretty form the full one. */
const bashCall = (agent: string, command: string): Record<string, unknown> => ({
  session_id: SID, hook_event_name: 'PreToolUse', tool_name: 'Bash', agent_id: agent, tool_input: { command },
});

const baselineFile = (root: string): string => marker(root, `${SID}.${AGENT}.bash-baseline`);

describe.skipIf(process.platform === 'win32')('9.0.2: the bash baseline is saved at the first shell command, whatever the push decides', () => {
  const cases: Array<{ name: string; env: Record<string, string>; pretty: boolean; prepare?: (root: string) => void }> = [
    { name: 'PARADIGM_LEDGER_PUSH=off', env: { PARADIGM_LEDGER_PUSH: 'off' }, pretty: false },
    { name: 'PARADIGM_LEDGER_PUSH_MAX=0', env: { PARADIGM_LEDGER_PUSH_MAX: '0' }, pretty: false },
    {
      name: 'the quick path with this agent\'s push already spent',
      env: {}, pretty: false,
      prepare: (root) => fs.writeFileSync(marker(root, `${SID}.${AGENT}.ledger-pushed`), 'src/log/record.ts\n'),
    },
    {
      name: 'the push budget spent on the full path (spaced JSON)',
      env: {}, pretty: true,
      prepare: (root) => fs.writeFileSync(marker(root, `${SID}.${AGENT}.ledger-pushed`), 'src/log/record.ts\n'),
    },
  ];

  for (const c of cases) {
    it(`${c.name}: the first Bash call saves the baseline, a second call does not rewrite it, and no push message is printed`, () => {
      const root = repo();
      const bin = stub();
      c.prepare?.(root);
      // a dirty source file before the run: the baseline must list it
      write(root, 'src/log/record.ts', 'export const recordRun = () => 2;\n');
      const first = run('claude-code-precommit.sh', root, bashCall(AGENT, 'ls'), bin, c.env, c.pretty);
      expect([first.status, first.stdout, first.stderr]).toEqual([0, '', '']);
      expect(fs.existsSync(baselineFile(root))).toBe(true);
      const saved = fs.readFileSync(baselineFile(root), 'utf8');
      expect(saved).toContain('#head ');
      expect(saved).toContain('src/log/record.ts');

      // a sentinel shows a rewrite: the second call must leave the file as it is
      fs.appendFileSync(baselineFile(root), 'SENTINEL-902\n');
      const second = run('claude-code-precommit.sh', root, bashCall(AGENT, 'ls'), bin, c.env, c.pretty);
      expect([second.status, second.stdout, second.stderr]).toEqual([0, '', '']);
      expect(fs.readFileSync(baselineFile(root), 'utf8')).toBe(saved + 'SENTINEL-902\n');
    }, SHELL_TEST_TIMEOUT);
  }

  it('the push off still turns off every ledger message: the post-command push writes no ledger-pushed mark', () => {
    const root = repo();
    const bin = stub();
    write(root, 'src/log/record.ts', 'export const recordRun = () => 2;\n');
    run('claude-code-precommit.sh', root, bashCall(AGENT, 'ls'), bin, { PARADIGM_LEDGER_PUSH: 'off' });
    const post = run('claude-code-team-gate.sh', root, { ...bashCall(AGENT, 'echo x > src/new.ts'), hook_event_name: 'PostToolUse', tool_response: { stdout: '' } }, bin, { PARADIGM_LEDGER_PUSH: 'off' });
    expect(post.stdout).toBe('');
    expect(fs.existsSync(marker(root, `${SID}.${AGENT}.ledger-pushed`))).toBe(false);
  }, SHELL_TEST_TIMEOUT);

  it('end to end, push off: the agent commits a file through the shell and truthfully claims it; the claim is not failed', () => {
    const root = repo();
    const bin = stub();
    const RUN = 'r-0b0b0b0b';
    // the brief the start hook prepared for this builder, and its checklist (the same shape the claims suite writes)
    fs.writeFileSync(marker(root, `${SID}.start-briefed`), `${RUN} paradigm:builder 2400 src/log/record.ts\n`);
    fs.writeFileSync(marker(root, `${SID}.${RUN}.items`), JSON.stringify({
      run: RUN, agentType: 'paradigm:builder', files: ['src/log/record.ts'], checks: [],
      items: [{ id: 't1', kind: 'trap' }, { id: 'c1', kind: 'role', trace: 'diff' }],
    }));
    // the baseline, taken at the agent's first shell command with the push off
    run('claude-code-precommit.sh', root, bashCall(AGENT, 'git log -1'), bin, { PARADIGM_LEDGER_PUSH: 'off' });
    // the agent's own work: an edit, then a commit through the shell
    write(root, 'src/log/record.ts', 'export const recordRun = () => 3;\n');
    gitIn(root, 'add', 'src/log/record.ts');
    const commit = gitIn(root, 'commit', '-qm', 'feat(#event-log): record the run id');
    expect(commit.status, commit.stderr).toBe(0);
    expect(gitIn(root, 'status', '--porcelain').stdout.trim()).toBe(''); // the tree is clean: only the commit shows the change

    const r = ingestReceipt(root, {
      event: 'subagent-stop', sessionId: SID, agentId: AGENT, agentType: 'paradigm:builder', model: 'claude-haiku-5-5', stopHookActive: false, toolCalls: 4,
      text: `Done.\n\nRECEIPT ${RUN}\nitem t1 done every row goes through the one writer in src/log/record.ts\nitem c1 done committed src/log/record.ts in this run\nEND`,
    });
    expect(r.claims?.failed ?? 0, JSON.stringify(r.claims)).toBe(0);
    expect(r.credited, JSON.stringify(r)).toBe(true);
    expect(fs.existsSync(claimsFailedFile(root, SID))).toBe(false);
    expect(readFailedClaims(claimsFailedFile(root, SID))).toEqual([]);
  }, SHELL_TEST_TIMEOUT);
});
