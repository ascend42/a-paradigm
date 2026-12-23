/**
 * paradigm migrate — the git side of a migration (#migrate-git).
 *
 * Read-only questions (is this a repository, is it dirty, which branch, what
 * is the default branch) and the three writes a migration may make: create the
 * `paradigm/migrate-<version>` branch, go back to the original branch when the
 * migration changed nothing, and (only with --commit) one commit of the files
 * the migration changed. There is NO push here, and none may be added: a
 * migration never pushes.
 */
import { execFileSync } from 'child_process';

function git(cwd: string, args: string[]): string {
  // trimEnd only: the first column of `status --porcelain` is a space for an unstaged change.
  return execFileSync('git', ['--no-optional-locks', ...args], { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trimEnd();
}

function tryGit(cwd: string, args: string[]): string | null {
  try { return git(cwd, args); } catch { return null; }
}

export interface GitState {
  /** False outside a git work tree: every other field is then empty. */
  repo: boolean;
  /** Current branch; null when HEAD is detached. */
  branch: string | null;
  head: string | null;
  /** Tracked files with uncommitted changes (staged or not). Untracked files do not count. */
  dirty: boolean;
  /** True when every one of those changes is under a `.paradigm/` folder (event logs, lore): still dirty, and worth saying. */
  dirtyOnlyParadigm: boolean;
  defaultBranch: string | null;
}

export function gitState(root: string): GitState {
  if (tryGit(root, ['rev-parse', '--is-inside-work-tree']) !== 'true') {
    return { repo: false, branch: null, head: null, dirty: false, dirtyOnlyParadigm: false, defaultBranch: null };
  }
  const branch = tryGit(root, ['symbolic-ref', '--quiet', '--short', 'HEAD']);
  const head = tryGit(root, ['rev-parse', '--verify', '--quiet', 'HEAD']);
  const status = tryGit(root, ['status', '--porcelain', '--untracked-files=no']);
  let defaultBranch: string | null = null;
  const remoteHead = tryGit(root, ['symbolic-ref', '--quiet', '--short', 'refs/remotes/origin/HEAD']);
  if (remoteHead) defaultBranch = remoteHead.replace(/^origin\//, '');
  else {
    for (const name of ['main', 'master']) {
      if (tryGit(root, ['show-ref', '--verify', '--quiet', `refs/heads/${name}`]) !== null) { defaultBranch = name; break; }
    }
  }
  const dirty = status === null ? true : status.length > 0;
  const paths = (status ?? '').split('\n').filter(Boolean).map((l) => l.slice(3).replace(/^"|"$/g, ''));
  const dirtyOnlyParadigm = dirty && paths.length > 0 && paths.every((p) => p.split(' -> ').every((x) => x.startsWith('.paradigm/') || x.includes('/.paradigm/')));
  return { repo: true, branch: branch || null, head: head || null, dirty, dirtyOnlyParadigm, defaultBranch };
}

/** The work tree as git sees it (tracked and untracked changes), to tell whether a migration changed anything. */
export function porcelain(root: string): string {
  // The status cache is this command's own scratch file (gitignored once sync has written the managed block).
  return (tryGit(root, ['status', '--porcelain']) ?? '').split('\n').filter((l) => !l.endsWith('.paradigm/.migrate-status')).join('\n');
}

export function migrateBranchName(version: string): string {
  return `paradigm/migrate-${version}`;
}

/**
 * Create `name` from the current HEAD and switch to it. Returns an error text
 * instead of throwing: `exists` when the branch is already there (from an
 * earlier run not yet merged), so the caller skips the project and the user's
 * earlier branch is never rewound or reused.
 */
export function createBranch(root: string, name: string): { ok: true } | { ok: false; reason: string } {
  if (tryGit(root, ['show-ref', '--verify', '--quiet', `refs/heads/${name}`]) !== null) {
    return { ok: false, reason: `branch ${name} already exists (merge or delete it, or pass --no-branch)` };
  }
  try {
    git(root, ['checkout', '--quiet', '-b', name]);
    return { ok: true };
  } catch (err) {
    return { ok: false, reason: `could not create branch ${name}: ${firstLine(err)}` };
  }
}

/** Go back to where the run started and remove the branch it made (it holds nothing: the migration changed no file). */
export function restoreBranch(root: string, original: GitState, created: string): void {
  const target = original.branch ?? original.head;
  if (!target) return;
  try {
    git(root, ['checkout', '--quiet', target]);
    git(root, ['branch', '--quiet', '-d', created]);
  } catch {
    /* left on the migrate branch: the summary says which branch the project is on */
  }
}

/**
 * One commit of exactly `files` (paths relative to `root`; a removed file is
 * staged as a removal). Files git ignores are skipped. Runs the repository's
 * own commit hooks. Returns the new commit, `null` when there was nothing to
 * commit, or an error text. Never pushes.
 */
export function commitFiles(root: string, files: string[], message: string): { commit: string | null } | { error: string } {
  for (const file of files) tryGit(root, ['add', '-A', '--', file]);
  const staged = tryGit(root, ['diff', '--cached', '--name-only']);
  if (!staged) return { commit: null };
  try {
    git(root, ['commit', '--quiet', '-m', message]);
    return { commit: tryGit(root, ['rev-parse', '--short', 'HEAD']) };
  } catch (err) {
    return { error: firstLine(err) };
  }
}

function firstLine(err: unknown): string {
  const e = err as { stderr?: string | Buffer; message?: string };
  const text = (e.stderr ? String(e.stderr) : e.message ?? String(err)).trim();
  return text.split('\n')[0] ?? 'git failed';
}

/** The commit message for a migration, in the repository convention. */
export function commitMessage(version: string, steps: string[]): string {
  return [
    `chore(#paradigm-migrate): migrate to ${version}`,
    '',
    ...(steps.length > 0 ? steps.map((s) => `- ${s}`) : ['- Recorded the CLI version in .paradigm/migrate.yaml']),
    '',
    'Symbols: #paradigm-migrate',
  ].join('\n');
}
