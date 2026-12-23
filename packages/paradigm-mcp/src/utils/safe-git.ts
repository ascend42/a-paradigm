/**
 * #safe-git — git calls that never go through a shell.
 *
 * Anchor paths come from `.purpose` files and commit ids come from the aspect
 * graph, so both are repo content. Building a shell string from them lets a
 * file named `a$(cmd).ts` run `cmd`. Everything here uses execFileSync with an
 * argv array (no shell), puts `--` before paths, and refuses any commit id
 * that is not a plain hex object name.
 */

import { execFileSync, spawnSync } from 'child_process';
import { log } from './mcp-logger.js';

/** A full or abbreviated git object name: 7 to 64 lowercase hex characters. */
export const COMMIT_SHA_RE = /^[0-9a-f]{7,64}$/;

export function isCommitSha(ref: unknown): ref is string {
  return typeof ref === 'string' && COMMIT_SHA_RE.test(ref);
}

/**
 * The one set of rules for a git call Paradigm makes in a folder it was
 * pointed at. A repository's own `.git/config` is not Paradigm's to trust: it
 * can name a program for `core.fsmonitor` (run by `git status` and `git
 * ls-files`), a hooks folder, a pager.
 *
 *   - READ-ONLY calls (status, ls-files, diff, log, rev-parse, show-ref,
 *     check-ignore, ls-tree, hash-object): `gitReadArgs` puts `--no-pager -c
 *     core.fsmonitor=false -c core.hooksPath=/dev/null` first, and `gitEnv`
 *     sets GIT_OPTIONAL_LOCKS=0 and a pager that is `cat`.
 *   - Calls that WRITE on the person's behalf (`commitFiles` in the CLI's
 *     migrate/git.ts: add, commit, and the branch it makes) keep the person's
 *     hooks: a pre-commit hook they installed must still run on a commit
 *     Paradigm makes for them. Those calls use `gitEnv` only.
 *   - Paths and refs go after `--` (or the ref is checked to be a plain hex
 *     name or a plain ref name first), in every call.
 *   - `hardenGitEnv` is called once at the start of the CLI and of the MCP
 *     server: every git child either starts, whichever module spawns it, gets
 *     `core.fsmonitor=false`, no pager and no optional locks from the
 *     environment (GIT_CONFIG_COUNT, git 2.31 and later; an older git
 *     ignores it and the per-call flags above still apply where used).
 */
export const GIT_READ_CONFIG: readonly string[] = ['-c', 'core.fsmonitor=false', '-c', 'core.hooksPath=/dev/null'];

/** The argv of a read-only git call: no pager, GIT_READ_CONFIG, then `args`. */
export function gitReadArgs(args: readonly string[]): string[] {
  return ['--no-pager', ...GIT_READ_CONFIG, ...args];
}

/** The environment of any git call: the caller's, with optional locks off and `cat` as the pager. */
export function gitEnv(env: NodeJS.ProcessEnv = process.env): NodeJS.ProcessEnv {
  return { ...env, GIT_OPTIONAL_LOCKS: '0', GIT_PAGER: 'cat', PAGER: 'cat' };
}

/**
 * Set, in `env` (default: this process, so every child inherits it), what a
 * git child must run with wherever it is spawned from: no optional locks, no
 * pager, and `core.fsmonitor=false` through GIT_CONFIG_COUNT (added after any
 * entries already there). `core.hooksPath` is NOT set here: a commit made for
 * the person runs their hooks. Safe to call more than once.
 */
export function hardenGitEnv(env: NodeJS.ProcessEnv = process.env): void {
  env.GIT_OPTIONAL_LOCKS = '0';
  env.GIT_PAGER = 'cat';
  const n = Math.max(0, Number.parseInt(env.GIT_CONFIG_COUNT ?? '0', 10) || 0);
  for (let i = 0; i < n; i++) {
    if (env[`GIT_CONFIG_KEY_${i}`] === 'core.fsmonitor' && env[`GIT_CONFIG_VALUE_${i}`] === 'false') return;
  }
  env[`GIT_CONFIG_KEY_${n}`] = 'core.fsmonitor';
  env[`GIT_CONFIG_VALUE_${n}`] = 'false';
  env.GIT_CONFIG_COUNT = String(n + 1);
}

/**
 * Run a read-only git command with an argv array and no shell (gitReadArgs,
 * gitEnv). Throws on a non-zero exit. `--literal-pathspecs` comes before the
 * command so a path such as `:(glob)**` or `*.ts` from a .purpose file names
 * only that literal file.
 */
export function runGit(rootDir: string, args: readonly string[], timeout = 5000): string {
  return execFileSync('git', gitReadArgs(['--literal-pathspecs', ...args]), {
    cwd: rootDir,
    encoding: 'utf8',
    timeout,
    shell: false,
    stdio: ['ignore', 'pipe', 'pipe'],
    maxBuffer: 16 * 1024 * 1024,
    env: gitEnv(),
  });
}

/**
 * `git diff <fromCommit>..HEAD --unified=0 -- <filePath>`, with external diff
 * drivers and textconv off. Returns null when the commit id is refused or git
 * fails (not a repo, file not tracked, unknown commit).
 */
export function gitDiffSinceCommit(rootDir: string, fromCommit: string, filePath: string): string | null {
  if (!isCommitSha(fromCommit)) {
    log.component('#safe-git').warn('Refused a non-hex commit id for git diff', { fromCommit: String(fromCommit).slice(0, 80) });
    return null;
  }
  try {
    return runGit(rootDir, ['diff', '--no-ext-diff', '--no-textconv', `${fromCommit}..HEAD`, '--unified=0', '--', filePath]);
  } catch {
    return null;
  }
}

/**
 * `git log --follow --diff-filter=R --name-status --format= -- <filePath>`.
 * Returns the raw output, or null when git fails.
 */
export function gitRenameLog(rootDir: string, filePath: string): string | null {
  try {
    return runGit(rootDir, ['log', '--no-ext-diff', '--no-textconv', '--follow', '--diff-filter=R', '--name-status', '--format=', '--', filePath]);
  } catch {
    return null;
  }
}

/** Options a git call may pass on to the child process (argv only, never a shell). */
export interface GitCallOptions {
  cwd?: string;
  timeout?: number;
  maxBuffer?: number;
  input?: string | Buffer;
  encoding?: BufferEncoding;
  env?: NodeJS.ProcessEnv;
  stdio?: import('child_process').StdioOptions;
  shell?: false;
  windowsHide?: boolean;
  /**
   * Leave `core.hooksPath` as the repository has it. Only for the one question
   * that asks git where its hooks are (`rev-parse --git-path hooks`): with the
   * override the answer would be /dev/null. `core.fsmonitor` stays off.
   */
  keepHooksPath?: boolean;
}

function readArgv(args: readonly string[], opts: GitCallOptions): string[] {
  // `rev-parse --git-path hooks` asks where the repository's hooks are: answered as the repository has it, wherever it is asked.
  const asksHooksPath = args.includes('--git-path') && args.includes('hooks');
  return opts.keepHooksPath || asksHooksPath ? ['--no-pager', '-c', 'core.fsmonitor=false', ...args] : gitReadArgs(args);
}

function childOptions(opts: GitCallOptions): Omit<GitCallOptions, 'keepHooksPath' | 'encoding'> {
  const { keepHooksPath: _keep, encoding: _enc, env, ...rest } = opts;
  return { ...rest, shell: false, env: gitEnv(env) };
}

/**
 * THE read-only git call (fourth check, N5): `git` with an argv array, no
 * shell, `gitReadArgs` first (no pager, `core.fsmonitor=false`,
 * `core.hooksPath=/dev/null`) and `gitEnv`. Returns stdout as text; throws on
 * a non-zero exit, as execFileSync does. Every status, ls-files, diff, log,
 * rev-parse, config and check-ignore the CLI and the MCP server make goes
 * through this (git-spawn-lint.test.ts fails on a direct call elsewhere).
 */
export function gitRead(args: readonly string[], opts: GitCallOptions = {}): string {
  return execFileSync('git', readArgv(args, opts), { stdio: ['ignore', 'pipe', 'ignore'], ...childOptions(opts), encoding: 'utf8' });
}

/** gitRead, with stdout as bytes (object contents). */
export function gitReadBuffer(args: readonly string[], opts: GitCallOptions = {}): Buffer {
  return execFileSync('git', readArgv(args, opts), { stdio: ['ignore', 'pipe', 'ignore'], ...childOptions(opts) }) as Buffer;
}

/** gitRead for a caller that wants the exit status instead of a throw: the spawnSync result, stdout and stderr as text. */
export function gitSpawnRead(args: readonly string[], opts: GitCallOptions = {}): import('child_process').SpawnSyncReturns<string> {
  return spawnSync('git', readArgv(args, opts), { ...childOptions(opts), encoding: 'utf8' });
}

/**
 * A git call that changes the index or the repository on the person's behalf
 * (`rm --cached` of generated state). It keeps the person's hooks, as
 * `commitFiles` in the CLI's migrate/git.ts does, so `core.hooksPath` is not
 * overridden; `gitEnv` applies, and `core.fsmonitor=false` is passed.
 */
export function gitWrite(args: readonly string[], opts: GitCallOptions = {}): string {
  return execFileSync('git', ['--no-pager', '-c', 'core.fsmonitor=false', ...args], { stdio: ['ignore', 'pipe', 'pipe'], ...childOptions(opts), encoding: 'utf8' });
}
