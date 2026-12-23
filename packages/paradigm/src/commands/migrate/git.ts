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
import { GENERATED_STATE, SESSION_MARKERS } from '../../core/session-markers-gitignore.js';
import { gitEnv, gitReadArgs } from '../../../../paradigm-mcp/src/utils/safe-git.js';

/**
 * Files Paradigm's own hooks and MCP server write into a repository during a
 * session (paths relative to a `.paradigm/` folder). A tracked change to one of
 * these is not the user's work in progress: it is a log that moved. Built from
 * what the writers actually touch:
 *   - events/            every event log (stream.jsonl, session-log, the
 *                        classroom and promotion instruments, hook timings)
 *   - work-log/          the session work log
 *   - session-breadcrumbs.json, session-breadcrumbs.prev.json,
 *     session-checkpoint.json   the MCP session tracker
 *   - sentinel/          the practice-event store the Stop check appends to
 *   - aspect-graph.db    rewritten by aspect lookups
 *   - SESSION_MARKERS and GENERATED_STATE (session-markers-gitignore.ts): hook
 *     markers and rebuilt indexes; ignored in a synced project, but still
 *     tracked in one that has not been synced since they were added.
 * Not here, on purpose: lore entries, tasks, decisions, notebooks, agent state,
 * config and anything outside `.paradigm/`. Those are records a person commits.
 */
const SESSION_WRITTEN_PREFIXES = ['events/', 'work-log/', 'sentinel/'];
const SESSION_WRITTEN_FILES = ['session-breadcrumbs.json', 'session-breadcrumbs.prev.json', 'session-checkpoint.json', 'aspect-graph.db'];

function globToRegExp(glob: string): RegExp {
  return new RegExp(`^${glob.split('*').map((part) => part.replace(/[.+?^${}()|[\]\\]/g, '\\$&')).join('[^/]*')}$`);
}
const LISTED = [...SESSION_MARKERS, ...GENERATED_STATE];
const LISTED_DIRS = LISTED.filter((m) => m.endsWith('/'));
const LISTED_FILES = LISTED.filter((m) => !m.endsWith('/')).map(globToRegExp);

/** Whether a repository-relative path is one Paradigm's hooks or MCP server write during a session. */
export function isSessionWritten(file: string): boolean {
  const f = file.replace(/\\/g, '/');
  const at = f.startsWith('.paradigm/') ? 0 : f.lastIndexOf('/.paradigm/') + 1;
  if (at === 0 && !f.startsWith('.paradigm/')) return false;
  const rel = f.slice(at + '.paradigm/'.length);
  if (!rel) return false;
  if (SESSION_WRITTEN_PREFIXES.some((p) => rel.startsWith(p)) || LISTED_DIRS.some((p) => rel.startsWith(p))) return true;
  return SESSION_WRITTEN_FILES.includes(rel) || LISTED_FILES.some((re) => re.test(rel));
}

/**
 * A READ-ONLY git call (rev-parse, symbolic-ref, status, show-ref, diff
 * --cached): #safe-git's flags, so a repository's own config cannot name a
 * program for git to run (core.fsmonitor), a hooks folder or a pager.
 */
function git(cwd: string, args: string[]): string {
  // trimEnd only: the first column of `status --porcelain` is a space for an unstaged change.
  return execFileSync('git', gitReadArgs(['--no-optional-locks', ...args]), { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], env: gitEnv() }).trimEnd();
}

function tryGit(cwd: string, args: string[]): string | null {
  try { return git(cwd, args); } catch { return null; }
}

/**
 * A git call that WRITES for the person (checkout -b, branch -d, add,
 * commit). It does NOT turn hooks off: a pre-commit or commit-msg hook the
 * person installed must still run on a commit Paradigm makes for them, the
 * same as if they had typed it. Only the environment is set (no pager, and
 * core.fsmonitor=false through hardenGitEnv at the start of the CLI).
 */
function gitWrite(cwd: string, args: string[]): string {
  return execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, GIT_PAGER: 'cat' } }).trimEnd();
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
  /**
   * True when every one of those changes is a file Paradigm's hooks or MCP
   * server write during a session (isSessionWritten). Such a project is treated
   * as clean: it is migrated, and these files are neither touched nor committed.
   */
  dirtyOnlySessionLogs: boolean;
  /** The changed session-written files (repository-relative), whatever else is dirty. */
  sessionLogPaths: string[];
  defaultBranch: string | null;
}

export function gitState(root: string): GitState {
  if (tryGit(root, ['rev-parse', '--is-inside-work-tree']) !== 'true') {
    return { repo: false, branch: null, head: null, dirty: false, dirtyOnlyParadigm: false, dirtyOnlySessionLogs: false, sessionLogPaths: [], defaultBranch: null };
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
  const each = paths.flatMap((p) => p.split(' -> '));
  const sessionLogPaths = each.filter(isSessionWritten);
  const dirtyOnlySessionLogs = dirty && each.length > 0 && sessionLogPaths.length === each.length;
  return { repo: true, branch: branch || null, head: head || null, dirty, dirtyOnlyParadigm, dirtyOnlySessionLogs, sessionLogPaths, defaultBranch };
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
    gitWrite(root, ['checkout', '--quiet', '-b', name, '--']);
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
    gitWrite(root, ['checkout', '--quiet', target, '--']);
    gitWrite(root, ['branch', '--quiet', '-d', '--', created]);
  } catch {
    /* left on the migrate branch: the summary says which branch the project is on */
  }
}

/**
 * One commit of exactly `files` (paths relative to `root`; a removed file is
 * staged as a removal), by path, so nothing else in the index goes with it.
 * Files git ignores are skipped. Runs the repository's
 * own commit hooks. Returns the new commit, `null` when there was nothing to
 * commit, or an error text. Never pushes.
 */
export function commitFiles(root: string, files: string[], message: string): { commit: string | null } | { error: string } {
  if (files.length === 0) return { commit: null };
  for (const file of files) { try { gitWrite(root, ['add', '-A', '--', file]); } catch { /* not there, or ignored: it is then not staged and not committed */ } }
  // Only these paths: whatever else sits in the index (a session log someone
  // staged, the user's own staged work) is not swept into the migration commit.
  const staged = (tryGit(root, ['diff', '--cached', '--name-only', '--', ...files]) ?? '').split('\n').filter(Boolean);
  if (staged.length === 0) return { commit: null };
  try {
    gitWrite(root, ['commit', '--quiet', '-m', message, '--', ...staged]);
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
