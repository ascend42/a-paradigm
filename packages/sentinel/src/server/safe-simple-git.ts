/**
 * simple-git for Sentinel's server, with the rules of #safe-git
 * (packages/paradigm-mcp/src/utils/safe-git.ts, the source of truth: Sentinel
 * cannot import it, so the list is inlined here and
 * paradigm-mcp/src/utils/git-spawn-lint.test.ts holds the two equal).
 *
 * Sentinel reads git history in the folder it was pointed at, whose
 * `.git/config` belongs to the repository: it can name a program for
 * `core.fsmonitor`, a hooks folder, a pager. Every call here is read-only
 * (log, ls-tree), so both overrides apply. This is the only file of the
 * package that imports simple-git.
 */
import { simpleGit, type SimpleGit } from 'simple-git';

export type { SimpleGit, LogResult } from 'simple-git';

/** GIT_READ_CONFIG of safe-git.ts in the `key=value` form simple-git takes (each becomes `-c key=value`). */
export const SAFE_SIMPLE_GIT_CONFIG: readonly string[] = ['core.fsmonitor=false', 'core.hooksPath=/dev/null'];

/**
 * simple-git for read-only calls in `dir`: no fsmonitor program, no hooks folder. simple-git 4 refuses these two
 * overrides unless the caller says it means them (its guard stops a caller passing a PROGRAM there); here they are
 * set to the values that turn them off, by this file alone.
 */
export function safeSimpleGit(dir: string): SimpleGit {
  return simpleGit(dir, { config: [...SAFE_SIMPLE_GIT_CONFIG], unsafe: { allowUnsafeFsMonitor: true, allowUnsafeHooksPath: true } });
}
