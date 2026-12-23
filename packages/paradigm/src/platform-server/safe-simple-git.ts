/**
 * simple-git for the platform server, with the rules of #safe-git
 * (packages/paradigm-mcp/src/utils/safe-git.ts, the source of truth).
 *
 * The platform server runs git in the folder it was pointed at, whose
 * `.git/config` belongs to the repository: it can name a program for
 * `core.fsmonitor` (run by `git status` and `git diff`), a hooks folder, a
 * pager. simple-git starts git itself, so the per-call flags of gitReadArgs
 * do not reach it; its `config` option does (each entry becomes `-c
 * key=value` before the command).
 *
 *   safeSimpleGit       read-only calls (status, log, diff, branch, show):
 *                       core.fsmonitor=false and core.hooksPath=/dev/null.
 *   safeSimpleGitWrite  the calls a person makes through the UI (add, reset,
 *                       commit, push): core.fsmonitor=false only. Their own
 *                       hooks must still run on a commit they asked for, as
 *                       gitWrite keeps them.
 *
 * This is the only file of the CLI that imports simple-git
 * (git-spawn-lint.test.ts holds that, and holds the list below equal to
 * GIT_READ_CONFIG).
 */
import { simpleGit, type SimpleGit } from 'simple-git';

export type { SimpleGit } from 'simple-git';

/** GIT_READ_CONFIG of safe-git.ts in the `key=value` form simple-git takes. */
export const SAFE_SIMPLE_GIT_CONFIG: readonly string[] = ['core.fsmonitor=false', 'core.hooksPath=/dev/null'];

/**
 * simple-git 4 refuses a `core.fsmonitor` or `core.hooksPath` override unless the caller says it means it
 * (`unsafe.allowUnsafeFsMonitor`, `unsafe.allowUnsafeHooksPath`): its guard exists to stop a caller passing a
 * PROGRAM there. Here the two are set to the values that turn them off, by this file alone; no request value is
 * ever passed as a `-c` argument. The environment is inherited (the CLI's hardenGitEnv has set no optional locks
 * and `cat` as the pager); output is read through pipes, so git starts no pager.
 */

/** simple-git for read-only calls in `dir`: no fsmonitor program, no hooks folder. */
export function safeSimpleGit(dir: string): SimpleGit {
  return simpleGit(dir, { config: [...SAFE_SIMPLE_GIT_CONFIG], unsafe: { allowUnsafeFsMonitor: true, allowUnsafeHooksPath: true } });
}

/** simple-git for a write the person asked for in `dir`: no fsmonitor program, their hooks kept. */
export function safeSimpleGitWrite(dir: string): SimpleGit {
  return simpleGit(dir, { config: ['core.fsmonitor=false'], unsafe: { allowUnsafeFsMonitor: true } });
}
