/**
 * paradigm refactor [scope] [depth] [--json] [--base <ref>]
 *
 * The whole-project pass over a project's Paradigm layer (9.0, spec R). In
 * this version only `quick` runs: the mechanical assessment (#assessment),
 * printed as a short report, or as data with `--json`. It reads only
 * (#command-policy): the map is read from `.paradigm/map.json` or built in
 * memory, nothing is written in the project or the home, no model is called
 * and no migrate step runs.
 *
 * The default depth and `deep` print what they will do and exit non-zero.
 * `home`, `status`, `continue` and `close` are refused the same way. The
 * words are #refactor-vocabulary's.
 *
 * Symbol: #refactor-command
 */

import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { execFileSync } from 'child_process';
import {
  buildAssessment,
  formatAssessment,
  REFACTOR_DEFINITION,
  type AssessmentGiven,
  type AssessmentHookRow,
  type AssessmentScope,
} from '../../../../paradigm-mcp/src/utils/assessment.js';
import { dim, error as fail, json as jsonOut, out } from '../../utils/cli-output.js';
import { DEPTH_WORDS, parseRefactorWords, vocabularyHelp, type RefactorDepth, type RefactorFlags } from './vocabulary.js';

export interface RefactorCommandOptions extends RefactorFlags {
  json?: boolean;
  /** The git ref the branch's changed files are taken against (default `main`). */
  base?: string;
  root?: string;
}

const REF_RE = /^[A-Za-z0-9][A-Za-z0-9._/-]{0,99}$/;

/**
 * The files this branch changed against `base`, tracked and untracked.
 * Read-only: git is told not to take its optional locks and not to refresh
 * the index for `diff`, so `.git/index` is not rewritten. Without the
 * refresh `git diff` also names a file whose stat data is stale and whose
 * bytes are the same, so each named file's bytes are hashed and held against
 * the base's blob; only real differences are returned.
 */
export function changedAgainst(rootDir: string, base: string): NonNullable<AssessmentGiven['changed']> {
  if (!REF_RE.test(base) || base.includes('..')) return { base: base.slice(0, 40), error: 'the base is not a plain ref name' };
  const run = (cwd: string, args: string[], input?: string): string =>
    execFileSync('git', args, {
      cwd,
      encoding: 'utf8',
      timeout: 10_000,
      stdio: [input === undefined ? 'ignore' : 'pipe', 'pipe', 'ignore'],
      env: { ...process.env, GIT_OPTIONAL_LOCKS: '0' },
      maxBuffer: 64 * 1024 * 1024,
      ...(input === undefined ? {} : { input }),
    });
  try {
    run(rootDir, ['rev-parse', '--verify', '--quiet', `${base}^{commit}`]);
  } catch {
    return { base, error: `git has no ref \`${base}\` here (or this is not a git repository)` };
  }
  try {
    const top = fs.realpathSync(run(rootDir, ['rev-parse', '--show-toplevel']).trim());
    const prefix = path.relative(top, fs.realpathSync(rootDir)).split(path.sep).join('/');
    const named = run(top, ['-c', 'diff.autoRefreshIndex=false', 'diff', '--name-only', '-z', base, '--']).split('\0').filter(Boolean);

    // The base's blob for each named path, and the hash of the bytes now on disk.
    const baseSha = new Map<string, string>();
    for (let at = 0; at < named.length; at += 200) {
      for (const row of run(top, ['ls-tree', '-r', '-z', base, '--', ...named.slice(at, at + 200)]).split('\0')) {
        const tab = row.indexOf('\t');
        if (tab > 0) baseSha.set(row.slice(tab + 1), row.slice(0, tab).split(' ')[2] ?? '');
      }
    }
    const onDisk = named.filter((f) => {
      if (f.includes('\n')) return false;
      try { return fs.lstatSync(path.join(top, f)).isFile(); } catch { return false; }
    });
    const nowSha = new Map<string, string>();
    if (onDisk.length > 0) {
      const hashes = run(top, ['hash-object', '--stdin-paths'], `${onDisk.join('\n')}\n`).split('\n');
      onDisk.forEach((f, i) => nowSha.set(f, hashes[i] ?? ''));
    }
    const changed = named.filter((f) => !nowSha.get(f) || nowSha.get(f) !== baseSha.get(f));
    const untracked = run(top, ['ls-files', '--others', '--exclude-standard', '--full-name', '-z']).split('\0').filter(Boolean);

    const files = new Set<string>();
    for (const f of [...changed, ...untracked]) {
      if (!prefix) files.add(f);
      else if (f.startsWith(`${prefix}/`)) files.add(f.slice(prefix.length + 1));
    }
    return { base, files: [...files].sort() };
  } catch (e) {
    return { base, error: `git could not list the changed files (${(e as Error).message.split('\n')[0].slice(0, 120)})` };
  }
}

/** Hook state as `paradigm doctor` derives it: installed or not, entries that predate the current channels, and the last timings. */
export async function hookStateRows(rootDir: string): Promise<AssessmentHookRow[]> {
  const rows: AssessmentHookRow[] = [];
  const installed = fs.existsSync(path.join(rootDir, '.claude', 'hooks.json'))
    ? 'installed in this project (.claude/hooks.json)'
    : fs.existsSync(path.join(rootDir, 'plugins', 'paradigm', 'hooks.json'))
      ? 'the plugin in this repository provides them'
      : 'not installed in this project (a plugin may provide them)';
  rows.push({ name: 'Claude Code hooks', status: installed.startsWith('not') ? 'missing' : 'ok', message: installed });
  try {
    const { claudeHookMigrationState } = await import('../hooks/index.js');
    const stale = claudeHookMigrationState(rootDir) as unknown as Record<string, boolean>;
    const flags = Object.keys(stale).filter((k) => stale[k] === true).sort();
    if (flags.length > 0) rows.push({ name: 'Claude Code hooks (project entries)', status: 'warn', message: `${flags.length} out of date: ${flags.join(', ')} (\`paradigm doctor\` words each)` });
  } catch {
    // advisory
  }
  try {
    const { hookRingDir, hookTimingChecks, readHookRing, summarizeHookRing } = await import('../doctor/hook-health.js');
    const ring = path.join(hookRingDir(rootDir), 'hook-timings.jsonl');
    const stats = summarizeHookRing(readHookRing(ring), Date.now());
    if (stats.length === 0) rows.push({ name: 'Hook timings', status: 'info', message: 'not run: no hook timing record on this machine for this project' });
    else {
      const checks = hookTimingChecks(stats, ring, os.homedir());
      const warned = checks.filter((c) => c.status !== 'ok');
      const killed = stats.reduce((n, s) => n + s.killed, 0);
      rows.push({ name: 'Hook timings', status: warned.length > 0 ? 'warn' : 'ok', message: `${stats.length} hooks recorded, ${stats.reduce((n, s) => n + s.runs, 0)} runs, ${killed} killed at a timeout, ${warned.length} over their budget or killed` });
    }
  } catch {
    // advisory
  }
  return rows;
}

function notBuilt(depth: RefactorDepth, label: string): void {
  out(REFACTOR_DEFINITION);
  out('');
  fail(`paradigm refactor ${label}${depth === 'deep' ? ' deep' : ''} does not run in this version. Nothing was written.`);
  out(`It will: ${DEPTH_WORDS.find((w) => w.word === depth)?.meaning ?? ''}.`);
  dim(`Today: paradigm refactor ${label} quick   (the assessment, read-only)`);
  process.exitCode = 1;
}

export async function refactorCommand(words: string[] = [], options: RefactorCommandOptions = {}): Promise<void> {
  const root = path.resolve(options.root ?? process.cwd());
  const parsed = parseRefactorWords(words, options, root);
  if (!parsed.ok) {
    fail(parsed.error);
    for (const line of vocabularyHelp()) dim(line);
    process.exitCode = 1;
    return;
  }
  if ('other' in parsed) {
    fail(`paradigm refactor ${parsed.other} does not run in this version: it arrives with the default depth. Nothing was written.`);
    dim('Today: paradigm refactor quick   (the assessment, read-only)');
    process.exitCode = 1;
    return;
  }
  const asked = parsed.scope;
  const label = asked.kind === 'path' ? asked.path : asked.kind === 'symbol' ? asked.symbol : asked.kind;
  if (asked.kind === 'home') {
    out(REFACTOR_DEFINITION);
    fail('paradigm refactor home does not run in this version: the user home is never read by a project assessment. Nothing was written.');
    process.exitCode = 1;
    return;
  }
  if (parsed.depth !== 'quick') return notBuilt(parsed.depth, label);

  const scope: AssessmentScope = asked.kind === 'path' || asked.kind === 'symbol' ? asked : { kind: asked.kind };
  const given: AssessmentGiven = {};
  if (scope.kind === 'project' || scope.kind === 'tests') {
    given.hooks = { rows: await hookStateRows(root) };
    given.changed = changedAgainst(root, options.base ?? 'main');
  }
  let assessment;
  try {
    assessment = await buildAssessment(root, scope, given);
  } catch (e) {
    fail(`${(e as Error).message} Nothing was written.`);
    process.exitCode = 1;
    return;
  }
  if (options.json) {
    jsonOut(assessment);
    return;
  }
  for (const line of formatAssessment(assessment)) out(line);
}
