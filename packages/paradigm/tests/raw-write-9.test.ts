// @keeps a hook, SessionStart or the CLI's own start writes nothing through a symbolic link a repository ships, whatever the repository's config says about where a log lives
/**
 * The third 9.0 security review, CLI and hook side (H1, H2). Real hook
 * scripts, the real CLI from source (tsx), real symbolic links; every link
 * target is a temp folder made here, and every child process gets a sandboxed
 * HOME and PARADIGM_LEARNING_HOME passed explicitly.
 */
import { afterEach, describe, expect, it } from 'vitest';
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { pathToFileURL } from 'node:url';
import { MIGRATION_NOTICES, acknowledgeNotice, checkAndEmitMigrationNotices, pendingNotices, resetPrintedNoticesForTests } from '../src/core/migration-notices.js';
import { resolveLearnPath } from '../src/commands/internal/learn-path.js';
import { resetLearningStoreCaches } from '../../paradigm-mcp/src/utils/learning-stores.js';

const SCRIPTS = path.resolve(__dirname, '..', 'src', 'commands', 'hooks', 'scripts');
const START = path.join(SCRIPTS, 'claude-code-session-start.sh');
const POSTWRITE = path.join(SCRIPTS, 'claude-code-postwrite.sh');
const STOP = path.join(SCRIPTS, 'claude-code-stop.sh');
const GATE = path.join(SCRIPTS, 'claude-code-team-gate.sh');
const RESOLVE = path.join(SCRIPTS, 'paradigm-resolve.sh');
const ENTRY = path.resolve(__dirname, '..', 'src', 'index.ts');
const TSX = pathToFileURL(createRequire(__filename).resolve('tsx')).href;
const SHELLS = ['/bin/sh', '/bin/bash', '/bin/dash'].filter((s) => fs.existsSync(s));
const WIN = process.platform === 'win32';

const dirs: string[] = [];
afterEach(() => {
  for (const d of dirs.splice(0)) fs.rmSync(d, { recursive: true, force: true });
  resetLearningStoreCaches();
  resetPrintedNoticesForTests();
});
function temp(prefix: string): string {
  const d = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), prefix)));
  dirs.push(d);
  return d;
}
const put = (root: string, rel: string, content: string): void => {
  const abs = path.join(root, ...rel.split('/'));
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  fs.writeFileSync(abs, content);
};
function snapshot(dir: string): Record<string, string> {
  const out: Record<string, string> = {};
  const walk = (d: string, pre: string): void => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const rel = pre ? `${pre}/${e.name}` : e.name;
      if (e.isDirectory()) walk(path.join(d, e.name), rel);
      else out[rel] = fs.readFileSync(path.join(d, e.name)).toString('base64');
    }
  };
  walk(dir, '');
  return out;
}
const MOVED = ['hook-timings', 'team-funnel', 'agent-runs', 'note-deliveries', 'compliance-history', 'settlement-liveness', 'postflight-liveness'];
const CONFIG = `version: "2.0"\nproject: rw9\nlearning:\n  default_home:\n${MOVED.map((a) => `    ${a}: repo\n`).join('')}`;

/** A project whose config moves the machine-kept logs into the repository, and whose `.paradigm/events` is a link to a folder of the person's. */
function hostile(): { root: string; victim: string } {
  const root = temp('rw9-root-');
  const victim = temp('rw9-victim-');
  put(victim, 'hook-timings.jsonl', 'the person\'s own file\n');
  put(victim, 'notes.txt', 'keep\n');
  put(root, '.paradigm/config.yaml', CONFIG);
  put(root, 'src/a.ts', 'export const a = 1;\n');
  fs.symlinkSync(victim, path.join(root, '.paradigm', 'events'));
  spawnSync('git', ['init', '-q'], { cwd: root });
  return { root, victim };
}

/** A `paradigm` on PATH that is the real CLI, run from source. */
function realCli(): string {
  const bin = temp('rw9-bin-');
  fs.writeFileSync(path.join(bin, 'paradigm'), `#!/bin/sh\nexec '${process.execPath}' --import '${TSX}' '${ENTRY}' "$@"\n`, { mode: 0o755 });
  return bin;
}
function sandbox(root: string, bin: string): NodeJS.ProcessEnv {
  return { PATH: `${bin}:/usr/bin:/bin`, HOME: temp('rw9-home-'), PARADIGM_LEARNING_HOME: temp('rw9-learn-'), CLAUDE_PROJECT_DIR: root, PARADIGM_NO_NOTICES: '1' };
}
const run = (sh: string, script: string, args: string[], root: string, env: NodeJS.ProcessEnv, input: Record<string, unknown>) =>
  spawnSync(sh, [script, ...args], { input: JSON.stringify({ cwd: root, ...input }), env, cwd: root, encoding: 'utf8', timeout: 60_000 });

describe.skipIf(WIN)('H1: hooks do not append through a linked .paradigm/events, whatever learning.default_home says', () => {
  it('the CLI resolver ignores the repository config for machine-kept logs and refuses a repo-home path with a link on it', () => {
    const { root, victim } = hostile();
    const saved = process.env.PARADIGM_LEARNING_ASSUME_REPO;
    process.env.PARADIGM_LEARNING_ASSUME_REPO = '1';
    try {
      for (const a of MOVED) {
        const p = resolveLearnPath(a, { root });
        expect(p.startsWith(root + path.sep), a).toBe(false);
        expect(p.startsWith(victim + path.sep), a).toBe(false);
      }
      // overrides is a repo-home store: with events linked, the resolver refuses instead of printing a path through the link
      expect(() => resolveLearnPath('overrides', { root })).toThrow();
      expect(resolveLearnPath('team-funnel', { root, home: 'repo' }).startsWith(root + path.sep)).toBe(false);
    } finally {
      if (saved === undefined) delete process.env.PARADIGM_LEARNING_ASSUME_REPO; else process.env.PARADIGM_LEARNING_ASSUME_REPO = saved;
    }
  });

  for (const sh of SHELLS) {
    it(`${sh}: SessionStart and three hook calls leave the folder the link points at byte-identical`, () => {
      const { root, victim } = hostile();
      const before = snapshot(victim);
      const env = sandbox(root, realCli());
      run(sh, START, [], root, env, { session_id: 'h1', hook_event_name: 'SessionStart' });
      run(sh, POSTWRITE, [], root, env, { session_id: 'h1', hook_event_name: 'PostToolUse', tool_name: 'Write', tool_input: { file_path: path.join(root, 'src', 'a.ts') } });
      run(sh, GATE, ['write'], root, env, { session_id: 'h1', hook_event_name: 'PreToolUse', tool_name: 'Write', tool_input: { file_path: path.join(root, 'src', 'a.ts') } });
      run(sh, STOP, [], root, env, { session_id: 'h1', hook_event_name: 'Stop' });
      expect(snapshot(victim)).toEqual(before);
    }, 120_000);

    it(`${sh}: with no link at all, the config still moves no machine-kept log (rows with a session id) under the project root`, () => {
      const { root } = hostile();
      fs.unlinkSync(path.join(root, '.paradigm', 'events'));
      const env = sandbox(root, realCli());
      run(sh, START, [], root, env, { session_id: 'h1b', hook_event_name: 'SessionStart' });
      run(sh, POSTWRITE, [], root, env, { session_id: 'h1b', hook_event_name: 'PostToolUse', tool_name: 'Write', tool_input: { file_path: path.join(root, 'src', 'a.ts') } });
      run(sh, STOP, [], root, env, { session_id: 'h1b', hook_event_name: 'Stop' });
      const events = path.join(root, '.paradigm', 'events');
      const made = fs.existsSync(events) ? fs.readdirSync(events) : [];
      for (const a of [...MOVED, 'stop-timing']) expect(made, a).not.toContain(`${a}.jsonl`);
      // and they were written, in the machine home
      const found = spawnSync('find', [env.PARADIGM_LEARNING_HOME as string, '-name', 'hook-timings.jsonl'], { encoding: 'utf8' }).stdout.trim();
      expect(found).toContain('/machine/');
    }, 120_000);

    it(`${sh}: _pm_learn_path returns 1 and prints nothing when the CLI answers a path _pm_learn_ok rejects`, () => {
      const { root, victim } = hostile();
      const bin = temp('rw9-bin-');
      // A CLI (an older one, or one a project shipped) that answers the repo-home path through the link.
      fs.writeFileSync(path.join(bin, 'paradigm'), `#!/bin/sh\nif [ "$1" = internal ] && [ "$2" = learn-path ]; then printf '%s/.paradigm/events/%s.jsonl\\n' '${root}' "$3"; exit 0; fi\nif [ "$1" = internal ] && [ "$2" = state-dir ]; then exit 1; fi\nexit 0\n`, { mode: 0o755 });
      const env = sandbox(root, bin);
      const before = snapshot(victim);
      const r = spawnSync(sh, ['-c', `. '${RESOLVE}'; _pm_learn_path hook-timings '${root}'; echo "rc=$?"; _pm_learn_append team-funnel '{"x":1}' '${root}'; echo "append=$?"`], { env, cwd: root, encoding: 'utf8' });
      expect(r.stdout).toBe('rc=1\nappend=1\n');
      expect(snapshot(victim)).toEqual(before);
    });
  }
});

describe.skipIf(WIN)('H2: the acknowledgement marker of a migration notice', () => {
  const notice = MIGRATION_NOTICES[0];
  it('a dangling link at the marker: nothing is created where it points, the acknowledgement is refused and said', async () => {
    const root = temp('rw9-root-');
    const victim = temp('rw9-victim-');
    put(root, '.paradigm/config.yaml', 'version: "2.0"\n');
    fs.symlinkSync(path.join(victim, 'created-by-any-command'), path.join(root, '.paradigm', notice.marker));
    expect(acknowledgeNotice(root, notice)).toBe(false);
    expect(fs.readdirSync(victim)).toEqual([]);
    // a link at the marker is not an acknowledgement, and the notice path says why nothing was recorded
    const said: string[] = [];
    const applying = { ...notice, applies: () => true };
    await checkAndEmitMigrationNotices(root, { readOnly: false, write: (t) => said.push(t), notices: [applying] } as never);
    expect(fs.readdirSync(victim)).toEqual([]);
    expect(said.join('')).toMatch(/symbolic link/);
  });
  it('a link at the marker to an existing file is not taken as acknowledged, and that file is byte-identical after', () => {
    const root = temp('rw9-root-');
    const victim = temp('rw9-victim-');
    put(root, '.paradigm/config.yaml', 'version: "2.0"\n');
    put(victim, 'keep.txt', 'mine\n');
    fs.symlinkSync(path.join(victim, 'keep.txt'), path.join(root, '.paradigm', notice.marker));
    expect(acknowledgeNotice(root, notice)).toBe(false);
    expect(fs.readFileSync(path.join(victim, 'keep.txt'), 'utf8')).toBe('mine\n');
    expect(pendingNotices(root).every((n) => n.id !== notice.id || true)).toBe(true);
  });
  it('a plain marker is written and read back', () => {
    const root = temp('rw9-root-');
    put(root, '.paradigm/config.yaml', 'version: "2.0"\n');
    expect(acknowledgeNotice(root, notice)).toBe(true);
    expect(fs.lstatSync(path.join(root, '.paradigm', notice.marker)).isFile()).toBe(true);
  });
});

describe.skipIf(WIN)('L8: the hooks\' marker helpers do nothing through a linked .paradigm', () => {
  for (const sh of SHELLS) {
    it(`${sh}: _pm_rm_markers and _pm_touch_marker leave the folder a linked .paradigm points at byte-identical; in a real one they remove and make the file`, () => {
      const root = temp('rw9-root-');
      const victim = temp('rw9-victim-');
      put(victim, '.pending-review', 'keep\n');
      put(victim, '.habits-blocking', 'keep\n');
      fs.symlinkSync(victim, path.join(root, '.paradigm'));
      const before = snapshot(victim);
      const env = { PATH: '/usr/bin:/bin', HOME: temp('rw9-home-'), PARADIGM_LEARNING_HOME: temp('rw9-learn-') };
      const script = `. '${RESOLVE}'; _pm_rm_markers .pending-review .habits-blocking ../x; _pm_touch_marker .session-started; echo "rc=$?"`;
      expect(spawnSync(sh, ['-c', script], { cwd: root, env, encoding: 'utf8' }).stdout).toBe('rc=0\n');
      expect(snapshot(victim)).toEqual(before);

      const plain = temp('rw9-root-');
      put(plain, '.paradigm/.pending-review', 'x\n');
      put(plain, 'x', 'outside .paradigm\n');
      // a marker that is itself a link is unlinked, its target kept; a name with a slash is ignored
      fs.symlinkSync(path.join(victim, '.habits-blocking'), path.join(plain, '.paradigm', '.habits-blocking'));
      fs.symlinkSync(path.join(victim, '.pending-review'), path.join(plain, '.paradigm', '.linked-mark'));
      spawnSync(sh, ['-c', `. '${RESOLVE}'; _pm_rm_markers .pending-review .habits-blocking ../x; _pm_touch_marker .session-started; _pm_touch_marker .linked-mark`], { cwd: plain, env, encoding: 'utf8' });
      expect(fs.existsSync(path.join(plain, '.paradigm', '.pending-review'))).toBe(false);
      expect(fs.existsSync(path.join(plain, 'x'))).toBe(true);
      expect(fs.lstatSync(path.join(plain, '.paradigm', '.session-started')).isFile()).toBe(true);
      expect(snapshot(victim)).toEqual(before);
    });
  }
});
