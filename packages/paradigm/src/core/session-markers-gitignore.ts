/**
 * #session-markers-gitignore — keeps per-session hook state and generated
 * indexes out of git.
 *
 * The Claude Code / Cursor hooks drop marker files in `.paradigm/` (and the
 * Stop hook deletes them on a pass). Committed, they dirty the tree every
 * turn and leak one developer's session state to everyone. The generated
 * indexes and append-only event logs are rewritten on every rebuild or hook
 * run (most carry a generatedAt stamp), so committing them made every commit
 * carry a diff. `paradigm init` and `paradigm sync` call
 * `ensureSessionMarkersGitignore` so every project gets a managed block in
 * `.paradigm/.gitignore`. It is idempotent: the block is replaced in place and
 * any user lines outside it are kept. `paradigm sync` then calls
 * `untrackGeneratedState`, which removes already-committed generated files
 * from the git index (`git rm --cached`, the working copies stay); a second
 * run finds nothing left to untrack. `ensureHistoryGitattributes` adds the
 * managed `.paradigm/history/log.jsonl merge=union` block to the root
 * .gitattributes, so authored history rows from two branches merge without a
 * conflict (T-2026-11-06-001).
 */
import * as fs from 'fs';
import { gitRead, gitWrite } from '../../../paradigm-mcp/src/utils/safe-git.js';
import * as path from 'path';
import { safeMkdirAt, writeStateFile } from '../../../paradigm-mcp/src/utils/safe-write.js';

/** Hook-written session markers (paths relative to `.paradigm/`). */
export const SESSION_MARKERS: readonly string[] = Object.freeze([
  '.purpose-paths',
  '.orchestrated',
  '.pending-review',
  '.habits-blocking',
  '.habits-warned',
  '.session-started',
  '.solo-declared',
  '.stop-hook-active',
  '.stop-block-fingerprint',
  '.team-prompted',
  '.team-reminded',
  '.team-bypass-recorded',
  '.ledger-pushed',
  // left by the 8.x navigate reminder, removed in 9.0: nothing writes them now, a clone may still hold them
  '.nav-called',
  '.nav-reminded',
  '.cid-briefed',
  '.cid-session',
  // left by the 8.x habit graduation tracker, removed in 9.0
  '.graduation-failures/',
  '.memory-last-review',
  // per-session hook state: Write/Edit ledger, delegation credit, last blocked set, reminders
  '.sessions/',
  // hook self-monitoring (#hook-monitor): the timing ring + the once-per-session warning marker
  'events/hook-timings.jsonl',
  'events/stop-timing.jsonl',
  '.hook-health-warned',
  // #migrate-state: pending-step count per CLI version, read by the SessionStart hook
  '.migrate-status',
]);

/**
 * Generated state (paths relative to `.paradigm/`): rebuilt from sources by
 * `paradigm reindex`, the MCP server (paradigm_reindex, the live index) or the
 * hooks, plus the machine-churn event logs. Authored content and learning
 * records stay committed: config.yaml, decisions/, lore/entries/, specs/,
 * docs/ (including the hand-written docs .index.yaml files), roster, habits,
 * protocol and university sources, the learning event logs and
 * history/log.jsonl (tool-authored rows plus the frozen legacy hook rows).
 * Every `<dir>/index.yaml` listed here has a rebuild function and a `generated`
 * stamp: protocols (rebuildProtocolIndex), personas (rebuildPersonaIndex),
 * curriculum + scenarios (rebuildSyllabusIndex / rebuildScenarioIndex),
 * university (rebuildUniversityIndex), history (ensureHistoryIndex: log.jsonl
 * merged with rows derived from git, T-2026-11-06-001; this overrides #78's
 * "history/ stays committed"); lore/timeline.yaml is rebuilt from
 * lore/entries/ on every lore write (rebuildTimeline).
 */
export const GENERATED_STATE: readonly string[] = Object.freeze([
  'scan-index.json',
  'flow-index.json',
  // #import-edges: the TS/JS import scan, rebuilt by reindex and on the first ledger slice
  'import-edges.json',
  'import-edges.json.*.tmp',
  // #work-map: ownership, ways in and the check map, rebuilt by reindex
  'map.json',
  'map.json.*.tmp',
  'navigator.yaml',
  'manifest.consistency.json',
  // the aspect index: a binary database rebuilt by reindex and rewritten by aspect lookups
  'aspect-graph.db',
  // the MCP server's record of tool calls in this session: per machine, per session, never history
  // (review B2: it is also the one repository file a tool argument could reach)
  'session-breadcrumbs.json',
  'session-breadcrumbs.prev.json',
  // Machine-churn event logs only: per-machine hook, liveness and gate
  // telemetry. team-funnel.jsonl is machine-only too (founder ruling, Loid:
  // "an instrument lives with what it measures"); Loid calibrates each
  // machine's invocation rate from its own funnel (scoped learning S2: new
  // rows go to the machine home; these legacy copies stay ignored). Legacy
  // repo LEARNING logs (verdicts, debates, nominations, promotion-decisions,
  // provisional-mined, estimate-actuals) are frozen, still tracked and still
  // read; new rows go to the user home. They are NOT ignored here. Repo-home
  // records (overrides, classroom-certifications, notebook-refs), session-log,
  // stream.jsonl + its .last-processed cursor and history/log.jsonl stay
  // committed; history/index.yaml is generated (listed below).
  'events/team-funnel.jsonl',
  'events/compliance-history.jsonl',
  'events/postflight-liveness.jsonl',
  'events/settlement-liveness.jsonl',
  'events/hook-timings.jsonl.tmp.*',
  'lore/timeline.yaml',
  'protocols/index.yaml',
  'personas/index.yaml',
  'curriculum/index.yaml',
  'curriculum/scenarios/index.yaml',
  'university/index.yaml',
  'history/index.yaml',
]);

/**
 * Copies made on this machine before a file is rewritten. Ignored, but never
 * untracked: a backup cannot be rebuilt, so one a project did commit stays in git.
 */
export const LOCAL_BACKUPS: readonly string[] = Object.freeze(['backups/']);

const BEGIN = '# >>> paradigm session markers (managed by paradigm init/sync) >>>';
const END = '# <<< paradigm session markers <<<';

export function sessionMarkersBlock(): string {
  return [
    BEGIN,
    ...SESSION_MARKERS.map((m) => `/${m}`),
    '# generated state: rebuilt by `paradigm reindex` / the MCP server, never committed.',
    '# machine telemetry below now goes to the machine home; legacy repo learning logs',
    '# (verdicts, nominations, ...) are frozen, still read, and not listed: new rows go to the user home',
    ...GENERATED_STATE.map((m) => `/${m}`),
    '# copies made before Paradigm rewrites a file',
    ...LOCAL_BACKUPS.map((m) => `/${m}`),
    END,
  ].join('\n');
}

/**
 * Write or refresh the managed block in `<paradigmDir>/.gitignore`.
 * Returns true when the file changed.
 */
export function ensureSessionMarkersGitignore(paradigmDir: string, opts: { dryRun?: boolean } = {}): boolean {
  const file = path.join(paradigmDir, '.gitignore');
  const before = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '';
  const block = sessionMarkersBlock();
  let after: string;
  const b = before.indexOf(BEGIN);
  const e = before.indexOf(END);
  if (b !== -1 && e > b) {
    after = before.slice(0, b) + block + before.slice(e + END.length);
  } else {
    after = (before && !before.endsWith('\n') ? before + '\n' : before) + (before ? '\n' : '') + block + '\n';
  }
  if (after === before) return false;
  if (opts.dryRun) return true;
  safeMkdirAt(paradigmDir, { root: path.dirname(path.resolve(paradigmDir)) });
  writeStateFile(file, after, { root: path.dirname(path.resolve(paradigmDir)) });
  return true;
}

function matchesAny(patterns: readonly string[], rel: string): boolean {
  for (const pattern of patterns) {
    if (pattern.endsWith('/')) {
      if (rel.startsWith(pattern)) return true;
    } else if (pattern.includes('*')) {
      const [dir, ext] = pattern.split('*');
      if (rel.startsWith(dir) && rel.endsWith(ext) && !rel.slice(dir.length).includes('/')) return true;
    } else if (rel === pattern) {
      return true;
    }
  }
  return false;
}

/** True when `rel` (relative to `.paradigm/`, forward slashes) is generated state. */
export function isGeneratedState(rel: string): boolean {
  return matchesAny(GENERATED_STATE, rel);
}

/** True when `rel` (relative to `.paradigm/`) is in the managed block: a session marker or generated state. */
export function isManagedIgnore(rel: string): boolean {
  return matchesAny(SESSION_MARKERS, rel) || matchesAny(GENERATED_STATE, rel);
}

/**
 * Untrack session markers and generated state already committed in
 * `<rootDir>/.paradigm/` and in any nested `.paradigm/` folder below it
 * (packages/x/.paradigm/events/hook-timings.jsonl): `git rm --cached` on
 * every tracked file `isManagedIgnore` matches, after writing the managed
 * block into each nested folder's .gitignore too. The files stay on disk.
 * Safe to run any number of times: once untracked (and ignored) nothing
 * matches. No shell is involved (git runs through execFileSync). Returns the
 * untracked paths, relative to rootDir; [] outside a git repository.
 */
export function untrackGeneratedState(rootDir: string, opts: { dryRun?: boolean } = {}): string[] {
  let tracked: string;
  try {
    tracked = gitRead(['-c', 'core.quotePath=false', 'ls-files', '-z', '--', '.paradigm', ':(glob)**/.paradigm/**'], {
      cwd: rootDir,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    });
  } catch {
    return [];
  }
  const files: string[] = [];
  const nested = new Set<string>();
  for (const f of tracked.split('\0')) {
    if (!f) continue;
    let at: number;
    if (f.startsWith('.paradigm/')) at = 0;
    else {
      const i = f.indexOf('/.paradigm/');
      if (i < 0) continue;
      at = i + 1;
    }
    const rel = f.slice(at + '.paradigm/'.length);
    if (!isManagedIgnore(rel)) continue;
    files.push(f);
    if (at > 0) nested.add(f.slice(0, at - 1));
  }
  for (const dir of nested) ensureSessionMarkersGitignore(path.join(rootDir, dir, '.paradigm'), opts);
  if (opts.dryRun) return files;
  for (let i = 0; i < files.length; i += 200) {
    gitWrite(['rm', '--cached', '--quiet', '--', ...files.slice(i, i + 200)], {
      cwd: rootDir,
      stdio: 'ignore',
    });
  }
  return files;
}

const ATTR_BEGIN = '# >>> paradigm history (managed by paradigm init/sync) >>>';
const ATTR_END = '# <<< paradigm history <<<';

export function historyGitattributesBlock(): string {
  return [
    ATTR_BEGIN,
    '# Authored history rows (paradigm history record/validate) from two branches',
    '# merge line-wise; commit history itself is derived from git, never written here.',
    '.paradigm/history/log.jsonl merge=union',
    ATTR_END,
  ].join('\n');
}

/**
 * Write or refresh the managed history block in `<rootDir>/.gitattributes`
 * (`.paradigm/history/log.jsonl merge=union`). Idempotent: the block is
 * replaced in place and lines outside it are kept. Returns true when the file
 * changed.
 */
export function ensureHistoryGitattributes(rootDir: string, opts: { dryRun?: boolean } = {}): boolean {
  const file = path.join(rootDir, '.gitattributes');
  const before = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '';
  const block = historyGitattributesBlock();
  let after: string;
  const b = before.indexOf(ATTR_BEGIN);
  const e = before.indexOf(ATTR_END);
  if (b !== -1 && e > b) {
    after = before.slice(0, b) + block + before.slice(e + ATTR_END.length);
  } else {
    after = (before && !before.endsWith('\n') ? before + '\n' : before) + (before ? '\n' : '') + block + '\n';
  }
  if (after === before) return false;
  if (opts.dryRun) return true;
  writeStateFile(file, after, { root: rootDir });
  return true;
}

/** True when `<rootDir>/.gitattributes` carries the managed history block. */
export function hasHistoryGitattributes(rootDir: string): boolean {
  try {
    const text = fs.readFileSync(path.join(rootDir, '.gitattributes'), 'utf8');
    return text.includes(ATTR_BEGIN) && text.includes('.paradigm/history/log.jsonl merge=union');
  } catch {
    return false;
  }
}
