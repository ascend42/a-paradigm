/**
 * Test helpers for running the shell hooks the way Claude Code does on each OS.
 *
 * Claude Code runs plugin hooks with bash; on Windows that is Git Bash. Tests that drive the hook scripts
 * spawn BASH (or SH) from here, put only SYS_PATH (plus their own stub dirs) on PATH, and embed paths into
 * scripts with shellPath(). On Windows, PARADIGM_TEST_BASH overrides the Git Bash location.
 */

import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { STATE_LOOKUP_NAME, canonicalStatePath, legacySessionName, sessionFileByLegacyName, stateLookupContent, stateLookupFile } from '../../paradigm-mcp/src/utils/session-state.js';
import { machineHomeByPath } from '../../paradigm-mcp/src/utils/learning-stores.js';

export const WIN = process.platform === 'win32';

/** Git Bash on Windows (what Claude Code uses for hooks), bash elsewhere. */
export const BASH = WIN ? process.env.PARADIGM_TEST_BASH || 'C:\\Program Files\\Git\\bin\\bash.exe' : 'bash';

/** The hooks' `#!/bin/sh`: Git Bash on Windows (it runs them in sh mode by shebang), sh elsewhere. */
export const SH = WIN ? BASH : 'sh';

const GIT_ROOT = WIN ? path.dirname(path.dirname(BASH)) : '';
const SYSTEM_ROOT = WIN ? process.env.SystemRoot || 'C:\\Windows' : '';

/**
 * The system tools a hook needs (grep, sed, awk, git, cat...) and nothing Paradigm-related: no node, npx or
 * paradigm. POSIX: /usr/bin and /bin. Windows: Git's usr\bin and cmd (git.exe) plus System32.
 */
export const SYS_PATH: string[] = WIN
  ? [path.join(GIT_ROOT, 'usr', 'bin'), path.join(GIT_ROOT, 'cmd'), path.join(SYSTEM_ROOT, 'System32'), SYSTEM_ROOT]
  : ['/usr/bin', '/bin'];

/** Environment a Windows child needs to start at all (cmd.exe, node and Git Bash read these). Empty elsewhere. */
export function baseEnv(): Record<string, string> {
  // Every hook child gets the sandboxed learning home explicitly (never the real one): the hooks believe a
  // learn-path answer only under it (`_pm_learn_ok`), and a stub's state dir (stubStateDir) is made there.
  const out: Record<string, string> = process.env.PARADIGM_LEARNING_HOME ? { PARADIGM_LEARNING_HOME: shellPath(process.env.PARADIGM_LEARNING_HOME) } : {};
  if (!WIN) return out;
  for (const k of ['SystemRoot', 'windir', 'ComSpec', 'PATHEXT', 'SystemDrive', 'ProgramData', 'ProgramFiles']) {
    const v = process.env[k];
    if (v) out[k] = v;
  }
  return out;
}

/** A PATH value from directories, with the platform's delimiter. */
export const pathValue = (dirs: string[]): string => dirs.join(path.delimiter);

/** A path to embed in a shell script: forward slashes on Windows (Git Bash reads C:/x), unchanged elsewhere. */
export const shellPath = (p: string): string => (WIN ? p.replace(/\\/g, '/') : p);

/** The real, long path (no 8.3 names such as RUNNER~1 on Windows runners). */
export const realPath = (p: string): string => fs.realpathSync.native(p);

/** A fresh temp dir by its real, long path. */
export const tempDir = (prefix: string): string => realPath(fs.mkdtempSync(path.join(os.tmpdir(), prefix)));

/**
 * A directory holding only `node`, so PATH gains nothing else. POSIX: a symlink to this node. Windows: a
 * Git Bash wrapper script (symlinks need a privilege there).
 */
export function nodeOnlyDir(cleanups: Array<() => void>): string {
  const d = tempDir('paradigm-node-');
  cleanups.push(() => fs.rmSync(d, { recursive: true, force: true }));
  if (WIN) {
    fs.writeFileSync(path.join(d, 'node'), `#!/bin/sh\nexec "${shellPath(process.execPath)}" "$@"\n`, { mode: 0o755 });
  } else {
    fs.symlinkSync(process.execPath, path.join(d, 'node'));
  }
  return d;
}

/**
 * A folder for a stub's learning-store files (pass it to learnPathStubLines): `<learning home>/machine/<random>/events`,
 * the one shape `_pm_learn_ok` accepts for a machine-kept log, under the sandboxed PARADIGM_LEARNING_HOME that
 * baseEnv() hands every child. A stub that answered a path anywhere else would not be believed (9.0, H1).
 */
export function stubStateDir(prefix = 'stub-'): string {
  const base = process.env.PARADIGM_LEARNING_HOME;
  if (!base) throw new Error('stubStateDir needs the sandboxed PARADIGM_LEARNING_HOME (vitest.setup.ts)');
  fs.mkdirSync(path.join(base, 'machine'), { recursive: true });
  // As written, not by real path: the hooks compare the answer with $PARADIGM_LEARNING_HOME as it is spelled.
  const dir = path.join(fs.mkdtempSync(path.join(base, 'machine', prefix)), 'events');
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

/**
 * Shell lines a `paradigm` stub starts with to answer `paradigm internal learn-path <artifact> --root <root>`
 * (scoped learning S2) the way the real CLI does in a git repository: overrides in the repo home, every other
 * store as `<stateDir>/<artifact>.jsonl` (pass the test's machine-home events dir). Any other call falls through.
 */
export const learnPathStubLines = (stateDir: string): string =>
  'if [ "$1" = internal ] && [ "$2" = learn-path ]; then\n' +
  `  case "$3" in overrides) printf '%s/.paradigm/events/overrides.jsonl\\n' "$5" ;; *) printf '%s/%s.jsonl\\n' '${shellPath(stateDir)}' "$3" ;; esac\n` +
  '  exit 0\n' +
  'fi\n' +
  // `internal state-dir`: the machine-home folder of the session state that judges agents (#session-state)
  'if [ "$1" = internal ] && [ "$2" = state-dir ]; then\n' +
  `  printf '%s/sessions\\n' '${shellPath(stateDir)}'\n` +
  '  exit 0\n' +
  'fi\n';

/** A session's judging-state file as the stub above places it: `<stateDir>/sessions/<session>/<name>`. Creates the folder. */
export function stubStateFile(stateDir: string, session: string, name: string): string {
  const dir = path.join(stateDir, 'sessions', session);
  fs.mkdirSync(dir, { recursive: true });
  return path.join(dir, name);
}

/** A temp dir holding a `paradigm` stub that answers only `internal learn-path` (see learnPathStubLines). */
export function learnPathStubBin(stateDir: string): string {
  const d = tempDir('paradigm-learn-stub-');
  fs.writeFileSync(path.join(d, 'paradigm'), `#!/bin/sh\n${learnPathStubLines(stateDir)}exit 0\n`, { mode: 0o755 });
  return d;
}

/** Per-test timeout: process start-up through cmd.exe / Git Bash is slow on Windows runners. */
export const SHELL_TEST_TIMEOUT = WIN ? 180_000 : 30_000;

/** An MSYS-style path for colon-separated shell lists (CDPATH): /c/Users/x on Windows, unchanged elsewhere. */
export const msysPath = (p: string): string =>
  WIN ? p.replace(/^([A-Za-z]):[\\/]/, (_m, d: string) => `/${d.toLowerCase()}/`).replace(/\\/g, '/') : p;

const childHomes = new Set<string>();
process.on('exit', () => {
  for (const d of childHomes) {
    try { fs.rmSync(d, { recursive: true, force: true }); } catch { /* best effort */ }
  }
});

/**
 * A HOME for a hook child process: an empty folder beside the project, never
 * the project itself. A hook treats a folder equal to $HOME as "not a project"
 * (~/.paradigm is the machine home, #project-root), so a test that set HOME to
 * its project root would have every hook pass it by. One home per project,
 * removed when the test process exits.
 *
 * The home comes with the lookup file SessionStart would have written
 * (recordStateDir), pointing at the machine home this test process resolves
 * for the project (machineHomeByPath under the sandboxed
 * PARADIGM_LEARNING_HOME): the hooks and the in-process CLI code then agree on
 * where state lives, as they do on a real machine, and a hook needs no CLI to
 * find it. Without a machine home a hook delivers nothing and holds nothing;
 * a test of THAT passes a plain temp folder as HOME instead.
 */
export function childHome(projectRoot: string): string {
  const dir = `${projectRoot.replace(/[\\/]+$/, '')}-home`;
  const fresh = !fs.existsSync(dir);
  fs.mkdirSync(dir, { recursive: true });
  childHomes.add(dir);
  diagnosed.set(projectRoot, dir);
  if (fresh && fs.existsSync(projectRoot)) {
    try {
      const state = childState(projectRoot);
      recordStateDir(dir, projectRoot, state);
    } catch {
      // no machine home in this test process: the hook then has none either
    }
  }
  return dir;
}

// --- What a failed hook test prints (the next CI run is then diagnostic) ---

const diagnosed = new Map<string, string>();

/** Forget the projects seen so far: call at the start of each test. */
export function resetHookStateDiagnostics(): void {
  diagnosed.clear();
}

/**
 * For every project a test gave a childHome since the last reset: the root as
 * the test names it and in its canonical form, the lookup file this process
 * wrote and the `root` line it holds, EVERY lookup file found under the
 * child's home and the learning home with the lines a hook wrote there (so a
 * root the hook knew in another form shows up beside the one the test
 * expected), and what the machine home this process resolves holds. Read
 * only; never throws. Print it when a test fails (hookStateDiagnosticsOnFailure).
 */
export function hookStateDiagnostics(): string {
  const out: string[] = [];
  const head = (f: string): string => {
    try { return fs.readFileSync(f, 'utf8').split('\n').slice(0, 4).map((l) => `        | ${l}`).join('\n'); } catch (e) { return `        (unreadable: ${(e as Error).message})`; }
  };
  const lookups = (base: string): string[] => {
    const found: string[] = [];
    const walk = (dir: string, depth: number): void => {
      if (found.length >= 400 || depth > 24) return;
      let names: string[] = [];
      try { names = fs.readdirSync(dir); } catch { return; }
      for (const n of names) {
        const f = path.join(dir, n);
        if (n === STATE_LOOKUP_NAME) { found.push(f); continue; }
        try { if (fs.lstatSync(f).isDirectory()) walk(f, depth + 1); } catch { /* gone */ }
      }
    };
    walk(path.join(base, 'state-at'), 0);
    return found;
  };
  for (const [root, home] of diagnosed) {
    try {
      out.push(`[hook state] project root as the test names it: ${root}`);
      let real = '(no real path)';
      try { real = fs.realpathSync.native(root); } catch { /* removed already */ }
      out.push(`    real path (native): ${real}`);
      out.push(`    canonical root (canonicalStatePath, the form a hook must arrive at): ${canonicalStatePath(shellPath(root))}`);
      out.push(`    child HOME: ${home}`);
      out.push(`    PARADIGM_LEARNING_HOME in this process: ${process.env.PARADIGM_LEARNING_HOME ?? '(unset)'}; as handed to the child: ${baseEnv().PARADIGM_LEARNING_HOME ?? '(unset)'}`);
      const bases = [path.join(home, '.paradigm'), ...(process.env.PARADIGM_LEARNING_HOME ? [process.env.PARADIGM_LEARNING_HOME] : [])];
      for (const base of bases) {
        const expected = stateLookupFile(base, shellPath(root));
        out.push(`    lookup file this process expects under ${base}:`);
        out.push(`      ${expected ?? '(the root cannot be keyed)'} ${expected && fs.existsSync(expected) ? 'EXISTS' : 'MISSING'}`);
        // every lookup file filed under this project's folder name, in whatever form of the root a hook filed it
        const name = path.basename(root).toLowerCase();
        const all = lookups(base).filter((f) => path.basename(path.dirname(f)).toLowerCase().startsWith(name));
        out.push(`    lookup files for a folder of this name under ${path.join(base, 'state-at')}: ${all.length}`);
        for (const f of all) out.push(`      ${f}\n${head(f)}`);
      }
      let machine = '(no machine home)';
      try { machine = childState(root); } catch { /* none */ }
      out.push(`    machine home this process resolves: ${machine}`);
      const sessions = path.join(machine, 'sessions');
      let listed = 0;
      try {
        for (const sid of fs.readdirSync(sessions).slice(0, 20)) {
          let files: string[] | null = null;
          try { files = fs.readdirSync(path.join(sessions, sid)); } catch { /* a file */ }
          out.push(`      sessions/${sid}${files ? `/ {${files.slice(0, 30).join(', ')}}` : ''}`);
          listed++;
        }
      } catch { /* none */ }
      if (listed === 0) out.push('      (no sessions folder, or it is empty)');
      try { out.push(`      hooks/ {${fs.readdirSync(path.join(machine, 'hooks')).slice(0, 30).join(', ')}}`); } catch { /* none */ }
    } catch (e) {
      out.push(`    (diagnostics failed: ${(e as Error).message})`);
    }
  }
  return out.length ? `${out.join('\n')}\n` : '';
}

/**
 * An `afterEach` body: when the test failed, write hookStateDiagnostics() to
 * stderr. Register it AFTER the file's cleanup `afterEach` (vitest runs the
 * later one first, so the folders are still there), and call
 * resetHookStateDiagnostics() in a `beforeEach`.
 */
export function hookStateDiagnosticsOnFailure(ctx: { task: { name: string; result?: { state?: string } } }): void {
  if (ctx.task.result?.state !== 'fail') return;
  const text = hookStateDiagnostics();
  if (text) process.stderr.write(`\n[hook state] after the failed test "${ctx.task.name}":\n${text}`);
}

/** The machine home childHome records for a project: where this test process itself resolves it. */
export function childState(projectRoot: string): string {
  return machineHomeByPath(projectRoot);
}

/** A file that used to be `.paradigm/.sessions/<legacyName>`, where a hook run with childHome(projectRoot) keeps it now. Creates its folder. */
export function childSessionFile(projectRoot: string, legacyName: string): string {
  const file = sessionFileByLegacyName(projectRoot, legacyName);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  return file;
}

/**
 * Record, as the SessionStart hook does, where the state of `root` lives: the
 * lookup file `<home>/.paradigm/state-at<root>/.paradigm-state` (or under
 * `learningHome` when the hook runs with PARADIGM_LEARNING_HOME), in the one
 * derivation of #session-state (stateLookupFile). After this a hook finds
 * `<stateDir>/sessions` (and `<stateDir>/brief`, `<stateDir>/hooks`) with
 * builtins and asks no CLI. The file is keyed by, and its `root` line holds,
 * the root's canonical form (canonicalStatePath): on Windows `C:/x` is filed
 * and recorded as `/c/x`, which is what a hook under Git Bash arrives at
 * whether it took the root from its cwd (`/c/x`) or from CLAUDE_PROJECT_DIR.
 */
export function recordStateDir(home: string, root: string, stateDir: string, learningHome?: string): void {
  // A hook reads the lookup under $PARADIGM_LEARNING_HOME when its environment has one, else under $HOME/.paradigm:
  // recorded under both unless the caller names the one base.
  const bases = learningHome ? [learningHome] : [path.join(home, '.paradigm'), ...(process.env.PARADIGM_LEARNING_HOME ? [process.env.PARADIGM_LEARNING_HOME] : [])];
  const real = shellPath(fs.realpathSync(root));
  // under the root as given and as the filesystem names it (/var and /private/var on macOS): a hook may know either
  const forms = new Set([shellPath(root), real]);
  for (const base of bases) {
    for (const form of forms) {
      const at = stateLookupFile(base, form);
      if (!at) continue;
      fs.mkdirSync(path.dirname(at), { recursive: true });
      fs.writeFileSync(at, stateLookupContent(form, path.join(stateDir, 'sessions'), real));
    }
  }
}

/**
 * A file that used to be `.paradigm/.sessions/<legacyName>`, where the stub CLI
 * of learnPathStubLines places it: `<session>.<rest>` is `<stateDir>/sessions/<session>/<rest>`,
 * a name with no session is `<stateDir>/hooks/<name>`. Creates the folder.
 */
export function stubLegacyFile(stateDir: string, legacyName: string): string {
  const { session, rest, moved } = legacySessionName(legacyName);
  const file = moved ? path.join(stateDir, 'sessions', session, rest) : path.join(stateDir, 'hooks', legacyName.replace(/^\./, ''));
  fs.mkdirSync(path.dirname(file), { recursive: true });
  return file;
}
