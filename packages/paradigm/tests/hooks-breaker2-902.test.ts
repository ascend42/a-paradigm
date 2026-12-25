// @keeps 9.0.2 breaker pass two: an ctime move counts, a failed Bash command does its state work silently, and the batched Stop checks match a grep or stat per file
/**
 * Breaker pass two (9.0.2), through the real scripts:
 *   D1a  a main-thread `mv` of an older file over an agent's file is seen (ctime, not mtime)
 *   D1b  a Bash command that exits non-zero fires PostToolUseFailure: its state work is done and nothing is printed
 *   D8   the batched Stop checks give the same results as one grep or stat per file, on a mixed file list
 */
import { describe, expect, it, afterEach } from 'vitest';
import * as fs from 'fs';
import * as path from 'path';
import { spawnSync } from 'child_process';
import { SH, SHELL_TEST_TIMEOUT, SYS_PATH, baseEnv, childHome, learnPathStubLines, pathValue, recordStateDir, shellPath, tempDir } from '../src/test-shell-utils.js';
import { sessionFileByLegacyName, sessionStateRoot } from '../../paradigm-mcp/src/utils/session-state.js';
import { resetLearningStoreCaches } from '../../paradigm-mcp/src/utils/learning-stores.js';

const SCRIPTS = path.resolve(__dirname, '..', 'src', 'commands', 'hooks', 'scripts');
const COMMON = path.join(SCRIPTS, 'paradigm-common.sh');
const SID = 'p902-breaker2';
const dirs: string[] = [];
afterEach(() => { for (const d of dirs.splice(0)) fs.rmSync(d, { recursive: true, force: true, maxRetries: 3 }); });

const marker = (root: string, name: string): string => { const f = sessionFileByLegacyName(root, name); fs.mkdirSync(path.dirname(f), { recursive: true }); return f; };
const known = (root: string): void => recordStateDir(childHome(root), root, path.dirname(sessionStateRoot(root)));
const lines = (f: string): string[] => (fs.existsSync(f) ? fs.readFileSync(f, 'utf8').trim().split('\n') : []);
const minutesAgo = (m: number): Date => new Date(Date.now() - m * 60 * 1000);

/** A committed project, a stub CLI, and the session's machine home. */
function project() {
  resetLearningStoreCaches();
  const root = tempDir('paradigm-902-breaker2-');
  const bin = tempDir('paradigm-902-breaker2-bin-');
  dirs.push(root, bin);
  const state = tempDir('paradigm-902-breaker2-state-');
  dirs.push(state);
  fs.writeFileSync(path.join(bin, 'paradigm'), `#!/bin/sh
${learnPathStubLines(state)}case "$1" in
  enforcement) echo '{}' ;;
  compliance-check) echo '{"driftedCount":0,"healedCount":0,"usedButUndeclaredCount":0}' ;;
  internal) echo '[]' ;;
esac
exit 0
`);
  fs.chmodSync(path.join(bin, 'paradigm'), 0o755);
  const write = (rel: string, text: string): void => {
    fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
    fs.writeFileSync(path.join(root, rel), text);
  };
  write('.paradigm/config.yaml', 'version: "2.0"\nproject: p902-breaker2\n');
  write('src/.purpose', 'version: "2.0"\ncomponents: {}\n');
  write('src/a.ts', 'export const a = 1;\n');
  write('src/b.ts', 'export const b = 1;\n');
  spawnSync('git', ['-c', 'user.email=t@t', '-c', 'user.name=t', 'init', '-q'], { cwd: root });
  spawnSync('git', ['-c', 'user.email=t@t', '-c', 'user.name=t', 'add', '-A'], { cwd: root });
  spawnSync('git', ['-c', 'user.email=t@t', '-c', 'user.name=t', 'commit', '-qm', 'init'], { cwd: root });
  fs.mkdirSync(path.join(root, '.paradigm', '.sessions'), { recursive: true });
  known(root);
  const hook = (script: string, args: string[], input: object, env: Record<string, string> = {}): { status: number | null; stdout: string; stderr: string } => {
    const r = spawnSync(SH, [shellPath(path.join(SCRIPTS, script)), ...args], {
      input: JSON.stringify({ session_id: SID, cwd: root, ...input }),
      cwd: root,
      env: { ...baseEnv(), PATH: pathValue([bin, ...SYS_PATH]), HOME: childHome(root), PARADIGM_HOOK_MONITOR_OFF: '1', ...env },
      encoding: 'utf8',
    });
    return { status: r.status, stdout: r.stdout, stderr: r.stderr };
  };
  return { root, bin, write, hook };
}

describe.skipIf(process.platform === 'win32')('D1a: a main-thread mv of an older file over an agent\'s file is seen', () => {
  it('the agent wrote src/a.ts; main moves an older file over it; the move is recorded in touched-main', () => {
    const p = project();
    p.hook('claude-code-postwrite.sh', [], { hook_event_name: 'PostToolUse', tool_name: 'Write', agent_id: 'ag-mv', tool_input: { file_path: 'src/a.ts' } });
    // an older file, its mtime far in the past, sitting beside the project
    p.write('old/older.ts', 'export const a = 0;\n');
    const old = minutesAgo(600);
    fs.utimesSync(path.join(p.root, 'old/older.ts'), old, old);
    p.hook('claude-code-precommit.sh', [], { hook_event_name: 'PreToolUse', tool_name: 'Bash', tool_use_id: 'tu-mv', tool_input: { command: 'mv old/older.ts src/a.ts' } });
    fs.renameSync(path.join(p.root, 'old/older.ts'), path.join(p.root, 'src/a.ts'));
    p.hook('claude-code-team-gate.sh', [], { hook_event_name: 'PostToolUse', tool_name: 'Bash', tool_use_id: 'tu-mv', tool_input: { command: 'mv' }, tool_response: { stdout: '' } });
    expect(lines(marker(p.root, `${SID}.touched-main`))).toEqual(['src/a.ts']);
  }, SHELL_TEST_TIMEOUT);
});

describe.skipIf(process.platform === 'win32')('D1b: a failed Bash command does its state work and prints nothing', () => {
  it('the failure event records the main thread\'s edit, removes its stamp, and prints nothing (a normal PostToolUse for the same new file prints)', () => {
    // control: the same command, succeeding, prints the ledger slice for the new source file
    const ok = project();
    ok.hook('claude-code-postwrite.sh', [], { hook_event_name: 'PostToolUse', tool_name: 'Write', agent_id: 'ag-f', tool_input: { file_path: 'src/a.ts' } });
    ok.hook('claude-code-precommit.sh', [], { hook_event_name: 'PreToolUse', tool_name: 'Bash', tool_use_id: 'tu-ok', tool_input: { command: 'true' } });
    ok.write('src/new.ts', 'export const n = 1;\n');
    const normal = ok.hook('claude-code-team-gate.sh', [], { hook_event_name: 'PostToolUse', tool_name: 'Bash', tool_use_id: 'tu-ok', tool_input: { command: 'true' }, tool_response: { stdout: '' } });
    expect(normal.stdout.length, 'control prints').toBeGreaterThan(0);

    const p = project();
    p.hook('claude-code-postwrite.sh', [], { hook_event_name: 'PostToolUse', tool_name: 'Write', agent_id: 'ag-f', tool_input: { file_path: 'src/a.ts' } });
    p.hook('claude-code-precommit.sh', [], { hook_event_name: 'PreToolUse', tool_name: 'Bash', tool_use_id: 'tu-fail', tool_input: { command: 'false' } });
    p.write('src/new.ts', 'export const n = 1;\n');
    fs.appendFileSync(path.join(p.root, 'src/a.ts'), '// changed before the command failed\n');
    const out = p.hook('claude-code-team-gate.sh', [], { hook_event_name: 'PostToolUseFailure', tool_name: 'Bash', tool_use_id: 'tu-fail', tool_input: { command: 'false' }, error: 'Exit code 1', is_interrupt: false });
    expect([out.status, out.stdout, out.stderr]).toEqual([0, '', '']);
    // an untracked new file is not in any agent ledger, so the main-thread check does not list it; the agent's file is
    expect(lines(marker(p.root, `${SID}.touched-main`))).toEqual(['src/a.ts']);
    expect(fs.existsSync(marker(p.root, `${SID}.bash-begin.tu-fail`))).toBe(false);
  }, SHELL_TEST_TIMEOUT);

  it('the plugin manifest registers the team gate for PostToolUseFailure on Bash, and nothing else changes', () => {
    const manifest = JSON.parse(fs.readFileSync(path.resolve(__dirname, '..', '..', '..', 'plugins', 'paradigm', 'hooks', 'hooks.json'), 'utf8')) as { hooks: Record<string, Array<{ matcher: string; hooks: Array<{ command: string }> }>> };
    const failure = manifest.hooks.PostToolUseFailure ?? [];
    expect(failure.map((e) => [e.matcher, e.hooks.map((h) => h.command)])).toEqual([['Bash', ['${CLAUDE_PLUGIN_ROOT}/scripts/paradigm-team-gate.sh']]]);
    expect(manifest.hooks.PostToolUse.some((e) => e.matcher === 'Bash')).toBe(true);
  }, SHELL_TEST_TIMEOUT);
});

describe.skipIf(process.platform === 'win32')('D8 (Stop): the per-file processes do not grow with the change set', () => {
  /** Logging shims in the hook's PATH folder (it comes before /usr/bin): each call is one line of the log. */
  function shims(p: ReturnType<typeof project>, names: string[]): string {
    const log = path.join(p.bin, 'calls.log');
    for (const n of names) {
      const real = spawnSync('/bin/sh', ['-c', `command -v ${n}`], { encoding: 'utf8' }).stdout.trim();
      if (!real) continue;
      const shim = path.join(p.bin, n);
      fs.writeFileSync(shim, `#!/bin/sh\necho ${n} >> "${log}"\nexec "${real}" "$@"\n`);
      fs.chmodSync(shim, 0o755);
    }
    return log;
  }
  function stopWith(n: number): Record<string, number> {
    const p = project();
    const files: string[] = [];
    for (let i = 0; i < n; i++) { const f = `src/m/f${i}.ts`; files.push(f); p.write(f, 'export const x = 1;\n'); }
    p.write('src/m/.purpose', 'version: "2.0"\ncomponents: {}\n');
    spawnSync('git', ['-c', 'user.email=t@t', '-c', 'user.name=t', 'add', '-A'], { cwd: p.root });
    spawnSync('git', ['-c', 'user.email=t@t', '-c', 'user.name=t', 'commit', '-qm', 'more'], { cwd: p.root });
    for (const f of files) p.write(f, 'export const x = 2;\n');
    // a fixed age: in one second or two, the freshness check reads the times or does not
    fs.utimesSync(path.join(p.root, 'src/m/.purpose'), minutesAgo(5), minutesAgo(5));
    fs.writeFileSync(marker(p.root, `${SID}.touched`), files.join('\n') + '\n');
    const log = shims(p, ['stat', 'git', 'grep', 'cut', 'basename', 'dirname', 'find']);
    p.hook('claude-code-stop.sh', [], { hook_event_name: 'Stop', stop_hook_active: false });
    const counts: Record<string, number> = {};
    for (const l of (fs.existsSync(log) ? fs.readFileSync(log, 'utf8') : '').split('\n')) if (l) counts[l] = (counts[l] ?? 0) + 1;
    return counts;
  }

  it('20 and 60 changed files: the same number of stat, git, grep, cut, basename, dirname and find processes', () => {
    const small = stopWith(20);
    const large = stopWith(60);
    for (const name of ['stat', 'git', 'grep', 'cut', 'basename', 'dirname', 'find']) {
      expect(large[name] ?? 0, name).toBe(small[name] ?? 0);
    }
    if (process.env.BREAKER_COUNTS_OUT) fs.writeFileSync(process.env.BREAKER_COUNTS_OUT, JSON.stringify({ small, large }, null, 1));
    expect(large.stat ?? 0).toBeLessThan(10);
  }, SHELL_TEST_TIMEOUT * 4);
});

describe.skipIf(process.platform === 'win32')('D8: the batched Stop checks match one grep or stat per file', () => {
  /** The shell functions as the library defines them, run in a shell of their own. */
  const extract = (name: string): string => {
    const src = fs.readFileSync(COMMON, 'utf8');
    const m = new RegExp(`^${name}\\(\\) \\{\\n[\\s\\S]*?\\n\\}\\n`, 'm').exec(src);
    if (!m) throw new Error(`no ${name} in paradigm-common.sh`);
    return m[0];
  };
  const assign = (name: string): string => {
    const src = fs.readFileSync(COMMON, 'utf8');
    const m = new RegExp(`^\\s*${name}=.*$`, 'm').exec(src);
    if (!m) throw new Error(`no ${name}`);
    return m[0].trim();
  };

  it('_pm_route_hits: the same kept lines as the per-file pipeline, on a mixed list (comments, client calls, examples, spaces)', () => {
    const p = project();
    p.write('api/a.ts', "import x from 'x';\napp.get('/orders', h);\n");
    p.write('api/b.ts', "// app.get('/commented', h);\nconst v = map.get(key);\n");
    p.write('api/c.ts', "axios.get('/external');\n");
    p.write('api/d.ts', 'export const nothing = 1;\n');
    p.write('api/e.js', "router.post('/e', h);\n");
    p.write('api/sp ace.ts', "app.delete('/spaced', h);\n");
    p.write('api/f.ts', "/** @example app.get('/doc') */\nrouter.put('/f', h);\n");
    const files = ['api/a.ts', 'api/b.ts', 'api/c.ts', 'api/d.ts', 'api/e.js', 'api/sp ace.ts', 'api/f.ts'];
    // one shell: the library's own variables and function, the batched call, and the per-file oracle
    const script = [
      `_NL='\n'`, assign('_PM_ROUTE_RE'), assign('_PM_CLIENT_RE'), extract('_pm_route_hits'),
      `cd "${shellPath(p.root)}"`,
      'batched=$(_pm_route_hits "$LIST")',
      'printf "%s" "$batched" | grep -v "^$" | sort > "$OUT_BATCHED"',
      ': > "$OUT_ORACLE"',
      'for f in $FILES_SPLIT; do :; done',
      'printf "%s\n" "$LIST" | while IFS= read -r f; do',
      '  grep -nE "$_PM_ROUTE_RE" "$f" 2>/dev/null | grep -vE \'^[0-9]+:[[:space:]]*(//|\\*|/\\*|<!--|#([^[]|$))\' | grep -vE "$_PM_CLIENT_RE" | grep -v \'@example\' | grep -v \'@see\' | while IFS= read -r l; do printf "%s:%s\\n" "$f" "$l"; done',
      'done | sort > "$OUT_ORACLE"',
    ].join('\n');
    const outB = path.join(p.root, 'batched.txt');
    const outO = path.join(p.root, 'oracle.txt');
    const r = spawnSync('/bin/sh', ['-c', script], { env: { ...baseEnv(), LIST: files.join('\n'), FILES_SPLIT: '', OUT_BATCHED: outB, OUT_ORACLE: outO }, encoding: 'utf8' });
    expect(r.status, r.stderr).toBe(0);
    const batched = fs.readFileSync(outB, 'utf8').split('\n').filter((x) => x.length > 0).sort();
    const oracle = fs.readFileSync(outO, 'utf8').split('\n').filter((x) => x.length > 0).sort();
    expect(batched).toEqual(oracle);
    expect(batched.length).toBeGreaterThan(0);
    // and the files that keep a route line are the ones the Check 3 loop lists
    const names = new Set(batched.map((l) => l.split(':')[0]));
    expect([...names].sort()).toEqual(['api/a.ts', 'api/e.js', 'api/f.ts', 'api/sp ace.ts'].sort());
  }, SHELL_TEST_TIMEOUT);

  it('a .purpose is stale when any source under it is newer in whole seconds, not when it shares the second', () => {
    const base = Math.floor(Date.now() / 1000) - 600;
    const run = (at: Record<string, number>): string => {
      const p = project();
      for (const d of ['one', 'two']) { p.write(`src/${d}/.purpose`, 'version: "2.0"\n'); for (const f of ['a', 'b', 'c']) p.write(`src/${d}/${f}.ts`, 'export const x = 1;\n'); }
      if ('-x.ts' in at) { p.write('.purpose', 'version: "2.0"\n'); p.write('-x.ts', 'export const x = 1;\n'); fs.utimesSync(path.join(p.root, '.purpose'), base, base); }
      for (const a of [['add', '-A'], ['commit', '-qm', 'more']]) spawnSync('git', ['-c', 'user.email=t@t', '-c', 'user.name=t', ...a], { cwd: p.root });
      const files = [...Object.keys(at).filter((f) => f === '-x.ts'), 'src/one/a.ts', 'src/two/a.ts', 'src/one/b.ts', 'src/two/b.ts', 'src/one/c.ts', 'src/two/c.ts'];
      for (const f of files) fs.appendFileSync(path.join(p.root, f), '// changed\n');
      for (const f of [...files, 'src/one/.purpose', 'src/two/.purpose']) { const t = base + (at[f] ?? 0); fs.utimesSync(path.join(p.root, f), t, t); }
      fs.writeFileSync(marker(p.root, `${SID}.touched`), files.join('\n') + '\n');
      const log = path.join(p.root, 'stale.log');
      // the library's own list, read when the Stop hook ends
      const lib = tempDir('paradigm-902-lib-');
      dirs.push(lib);
      for (const f of fs.readdirSync(SCRIPTS)) fs.copyFileSync(path.join(SCRIPTS, f), path.join(lib, f));
      fs.appendFileSync(path.join(lib, 'paradigm-common.sh'), `\nprintf '%s' "$STALE_PURPOSES" > "${log}"\n`);
      spawnSync(SH, [shellPath(path.join(lib, 'claude-code-stop.sh'))], { cwd: p.root, encoding: 'utf8', input: JSON.stringify({ session_id: SID, cwd: p.root, hook_event_name: 'Stop' }), env: { ...baseEnv(), PATH: pathValue([p.bin, ...SYS_PATH]), HOME: childHome(p.root), PARADIGM_HOOK_MONITOR_OFF: '1' } });
      return fs.readFileSync(log, 'utf8').trim();
    };
    expect(run({ 'src/one/b.ts': 0.5, 'src/two/a.ts': 0.9 }), 'same second').toBe('');
    expect(run({ '-x.ts': 9 }), 'a root file whose name starts with a dash').toBe('.purpose');
    expect(run({ 'src/one/b.ts': 5, 'src/two/a.ts': -5 }), 'one is stale').toBe('src/one/.purpose');
    expect(run({ 'src/one/a.ts': 0.5, 'src/one/c.ts': 5, 'src/two/b.ts': 7 }).split(' ').sort(), 'both, whatever the order').toEqual(['src/one/.purpose', 'src/two/.purpose']);
  }, SHELL_TEST_TIMEOUT * 2);
});

describe.skipIf(process.platform === 'win32')('last review: non-ASCII folders, a subfolder project, a second leg, and the route filter', () => {
  const sweepStart = (p: ReturnType<typeof project>, agent: string, extra: object = {}) =>
    p.hook('claude-code-team-gate.sh', ['notes'], { hook_event_name: 'SubagentStart', agent_id: agent, agent_type: 'paradigm:builder', ...extra });
  const sourced = (p: ReturnType<typeof project>, body: string) => {
    const src = fs.readFileSync(COMMON, 'utf8');
    const fn = (name: string): string => { const i = src.indexOf(`\n${name}() {`); return src.slice(i, src.indexOf('\n}\n', i) + 3); };
    const re = src.split('\n').filter((l) => /^\s*_PM_(ROUTE|CLIENT)_RE=/.test(l)).join('\n');
    const r = spawnSync(SH, ['-c', `_NL='\n'\n_PM_STARTED_REF=""; _PM_TREE_MODIFIED=""; _PM_UNTRACKED_DONE=""; _PM_UNTRACKED=""; _PM_PUR_Y=$_NL; _PM_PUR_N=$_NL\n_is_modified() { return 1; }\n${re}\n${fn('_purpose_updated')}\n${fn('_pm_route_hits')}\n${body}`], { cwd: p.root, encoding: 'utf8', env: { ...baseEnv(), PATH: pathValue(SYS_PATH) } });
    return r;
  };

  it('a new, untracked .purpose in a folder with a non-ASCII name counts as updated', () => {
    const p = project();
    p.write('src/caf\u00e9/.purpose', 'version: "2.0"\n');
    expect(sourced(p, "_purpose_updated 'src/caf\u00e9/.purpose' && echo yes || echo no").stdout.trim()).toBe('yes');
    expect(sourced(p, "_purpose_updated 'src/none/.purpose' && echo yes || echo no").stdout.trim()).toBe('no');
  });

  it('a route in a folder named @seed is found, one in an @example comment is not, and a root file named -x.ts does not end the batch', () => {
    const p = project();
    p.write('packages/@seed/api.ts', "app.get('/a', h);\n");
    p.write('-x.ts', "app.get('/x', h);\n");
    p.write('src/doc.ts', "foo(); // @example app.get('/b', h)\n");
    const out = sourced(p, "_pm_route_hits 'packages/@seed/api.ts\n-x.ts\nsrc/doc.ts'").stdout;
    expect(out.trim().split('\n').map((l) => l.split(':')[0])).toEqual(['packages/@seed/api.ts', '-x.ts']);
  });

  it('the project is a subfolder of the repository: a main-thread edit before the agent starts is recorded root-relative', () => {
    const p = project();
    const repo = fs.realpathSync(tempDir('paradigm-902-sub-'));
    dirs.push(repo);
    const sub = path.join(repo, 'packages', 'app');
    fs.mkdirSync(path.dirname(sub), { recursive: true });
    fs.cpSync(p.root, sub, { recursive: true, filter: (f) => path.basename(f) !== '.git' });
    for (const a of [['init', '-q'], ['add', '-A'], ['commit', '-qm', 'init']]) spawnSync('git', ['-c', 'user.email=t@t', '-c', 'user.name=t', ...a], { cwd: repo });
    known(sub);
    const started = marker(sub, `${SID}.started`);
    fs.writeFileSync(started, '');
    fs.utimesSync(started, minutesAgo(5), minutesAgo(5));
    fs.appendFileSync(path.join(sub, 'src/a.ts'), '// main\n');
    const env = { ...baseEnv(), PATH: pathValue([p.bin, ...SYS_PATH]), HOME: childHome(sub), PARADIGM_HOOK_MONITOR_OFF: '1' };
    spawnSync(SH, [shellPath(path.join(SCRIPTS, 'claude-code-team-gate.sh')), 'notes'], { cwd: sub, encoding: 'utf8', env, input: JSON.stringify({ session_id: SID, cwd: sub, hook_event_name: 'SubagentStart', agent_id: 'ag-sub', agent_type: 'paradigm:builder' }) });
    expect(lines(marker(sub, `${SID}.touched-main`))).toEqual(['src/a.ts']);
  }, SHELL_TEST_TIMEOUT);

  it('a resumed agent: what the main thread changed between its two legs is recorded', () => {
    const p = project();
    const started = marker(p.root, `${SID}.started`);
    fs.writeFileSync(started, '');
    fs.utimesSync(started, minutesAgo(5), minutesAgo(5));
    sweepStart(p, 'ag-leg');
    expect(lines(marker(p.root, `${SID}.touched-main`))).toEqual([]);
    const then = Math.floor(Date.now() / 1000) - 120;
    fs.writeFileSync(marker(p.root, `${SID}.started.ag-leg`), `first ${then}\n`);
    fs.appendFileSync(path.join(p.root, 'src/b.ts'), '// main, between the legs\n');
    sweepStart(p, 'ag-leg');
    expect(lines(marker(p.root, `${SID}.touched-main`))).toEqual(['src/b.ts']);
  }, SHELL_TEST_TIMEOUT);

  it('a file system without hard links: a first start is still a first start, not a resume', () => {
    const p = project();
    fs.writeFileSync(path.join(p.bin, 'ln'), '#!/bin/sh\nexit 1\n');
    fs.chmodSync(path.join(p.bin, 'ln'), 0o755);
    marker(p.root, `${SID}.started`); // the session folder, which SessionStart makes
    sweepStart(p, 'ag-nolink');
    expect(lines(marker(p.root, `${SID}.started.ag-nolink`))[0]).toMatch(/^first \d+$/);
    expect(fs.existsSync(marker(p.root, `${SID}.ag-nolink.async`))).toBe(false);
  }, SHELL_TEST_TIMEOUT);

  it('a successful command that only mentions PostToolUseFailure is not taken for a failed one', () => {
    const p = project();
    p.hook('claude-code-precommit.sh', [], { hook_event_name: 'PreToolUse', tool_name: 'Bash', tool_use_id: 'tu-w', tool_input: { command: 'true' } });
    p.write('src/new.ts', 'export const n = 1;\n');
    const out = p.hook('claude-code-team-gate.sh', [], { hook_event_name: 'PostToolUse', tool_name: 'Bash', tool_use_id: 'tu-w', tool_input: { command: 'node gen.js PostToolUseFailure' }, tool_response: { stdout: '' } });
    expect(out.stdout.length).toBeGreaterThan(0);
  }, SHELL_TEST_TIMEOUT);
});
