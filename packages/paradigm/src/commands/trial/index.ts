/**
 * paradigm trial note "<text>"
 * paradigm trial report [--out <file>] [--stdout] [--json]
 *
 * The field trial's hand-back (#trial-command, spec Q2 and Q3). A person runs
 * a branch build of Paradigm in one of their own projects, then brings back
 * ONE Markdown file. Both commands read and write for THIS project only.
 *
 *   note    appends one finding in the person's words to this project's
 *           machine home (`<machine home>/trial-findings.jsonl`): outside
 *           the repository, never committed.
 *   report  collects, from records Paradigm already keeps for this project:
 *           the last refactor run (the damage before and after, the migrate
 *           result and its second run), the migrate status, hook timings,
 *           receipt counts, the flags agents raised, and the findings; and
 *           writes one Markdown file. Reads only, apart from that one file.
 *
 * What the report never holds: a file's contents, a note's or a lore entry's
 * text, a session id, or an absolute path under the home folder. Paths are
 * repository-relative; the project is named by its folder name only; every
 * line is passed through `scrubHome` and the file is not written if a home
 * path is still in it.
 */
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { machineHomeFor, machineStateDir, safeHomeDir } from '../../../../paradigm-mcp/src/utils/learning-stores.js';
import { readMigrateStatus } from '../../../../paradigm-mcp/src/utils/migrate-state.js';
import { receiptLiveness, relayLine, relaySummary } from '../../../../paradigm-mcp/src/utils/relay.js';
import { CLI_VERSION } from '../migrate/detector.js';
import { boundedPath } from '../migrate/safe-fs.js';
import { archivedRuns, damageChange, readRun, REFACTOR_DIR, writeRefactorFile, type RefactorRun } from '../refactor/run.js';
import { dim, error as fail, json as jsonOut, out, success } from '../../utils/cli-output.js';

export const TRIAL_FINDINGS_FILE = 'trial-findings.jsonl';
export const TRIAL_NOTE_MAX = 600;
export const TRIAL_REPORT = `${REFACTOR_DIR}/trial-report.md`;

export interface TrialOptions {
  root?: string;
  out?: string;
  stdout?: boolean;
  json?: boolean;
}

interface Finding {
  timestamp: string;
  cliVersion: string;
  text: string;
}

function findingsFile(root: string): string {
  return path.join(machineHomeFor(root), TRIAL_FINDINGS_FILE);
}

/** One line of a person's words: control and invisible characters out, spaces closed up, capped. */
export function cleanNote(text: unknown): string {
  return String(text ?? '')
    .replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2060-\u206f\ufeff]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, TRIAL_NOTE_MAX);
}

function readFindings(root: string): Finding[] {
  try {
    return fs.readFileSync(findingsFile(root), 'utf8').split('\n').filter((l) => l.trim()).map((l) => {
      try { return JSON.parse(l) as Finding; } catch { return null; }
    }).filter((f): f is Finding => !!f && typeof f.text === 'string' && typeof f.timestamp === 'string');
  } catch {
    return [];
  }
}

export async function trialNoteCommand(words: string[] = [], options: TrialOptions = {}): Promise<void> {
  const root = path.resolve(options.root ?? process.cwd());
  const text = cleanNote(words.join(' '));
  if (!text) {
    fail('Say what you found: paradigm trial note "<one or two sentences>". Nothing was written.');
    process.exitCode = 1;
    return;
  }
  if (!fs.existsSync(path.join(root, '.paradigm'))) {
    fail('No .paradigm/ folder here: run this in the project the trial is in. Nothing was written.');
    process.exitCode = 1;
    return;
  }
  const file = findingsFile(root);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const row: Finding = { timestamp: new Date().toISOString(), cliVersion: CLI_VERSION, text };
  fs.appendFileSync(file, `${JSON.stringify(row)}\n`, { encoding: 'utf8', mode: 0o600 });
  if (options.json) return jsonOut({ written: true, findings: readFindings(root).length });
  success(`Noted (${readFindings(root).length} for this project). It is kept outside the repository; \`paradigm trial report\` includes it.`);
}

/** This machine's own folders, longest first: the home, the learning home and the machine state folder, as given and as realpath. */
export function homePaths(): string[] {
  const found = new Set<string>();
  const add = (p: string | undefined): void => {
    if (!p || !path.isAbsolute(p) || p.length < 4) return;
    found.add(p);
    try { found.add(fs.realpathSync.native(p)); } catch { /* not there */ }
  };
  try { add(safeHomeDir()); } catch { /* none */ }
  add(os.homedir());
  add(process.env.PARADIGM_LEARNING_HOME);
  try { add(machineStateDir()); } catch { /* none */ }
  return [...found].sort((a, b) => b.length - a.length);
}

/** Replace every home path in `text` with `~`. */
export function scrubHome(text: string, homes: readonly string[] = homePaths()): string {
  let outText = text;
  for (const h of homes) outText = outText.split(h).join('~').split(h.replace(/\\/g, '/')).join('~');
  return outText;
}

const fmt = (n: number): string => n.toLocaleString('en-US');
const TOKEN = /^[A-Za-z0-9#$^!~@._:/-]{1,120}$/;

function damageTable(before: Record<string, number>, after: Record<string, number>): string[] {
  const lines = ['| line | before | after |', '|---|---:|---:|'];
  for (const key of Object.keys(after)) lines.push(`| ${key} | ${key in before ? fmt(before[key]) : '-'} | ${fmt(after[key])} |`);
  return lines;
}

/** The report as Markdown lines. Pure given what it reads; reads only. */
export async function buildTrialReport(root: string): Promise<{ lines: string[]; data: Record<string, unknown> }> {
  const lines: string[] = [];
  const data: Record<string, unknown> = {};
  const project = path.basename(root).replace(/[^A-Za-z0-9._-]/g, '-').slice(0, 60) || 'project';
  lines.push(`# Paradigm trial report: ${project}`);
  lines.push('');
  lines.push(`Generated ${new Date().toISOString().slice(0, 10)} with Paradigm ${CLI_VERSION}. This project only. It holds counts, step ids, repository-relative paths and your own notes: no file contents, no note or lore text, no session ids, no path under your home folder.`);
  lines.push('');

  // ── The refactor run ──
  const run: RefactorRun | null = readRun(root) ?? archivedRuns(root).slice(-1)[0] ?? null;
  lines.push('## The refactor run');
  lines.push('');
  if (!run) {
    lines.push('No `paradigm refactor` run is recorded for this project.');
  } else {
    const after = run.stages.close?.damage ?? run.stages.assess?.damage ?? null;
    lines.push(`Run ${run.id}: scope ${run.scope.label}, depth ${run.depth}, stage reached: ${run.stage}${run.git.branch ? `, branch ${run.git.branch}` : ''}.`);
    lines.push('');
    const m = run.stages.migrate;
    if (m) {
      lines.push('### Migrate');
      lines.push('');
      lines.push(`${fmt(m.applied)} steps applied, ${fmt(m.filesChanged.length)} files changed, ${fmt(m.errors)} failed. A second run straight after would change ${fmt(m.second.filesWouldChange)} files (${fmt(m.second.pending)} steps pending): ${m.second.pending === 0 && m.second.filesWouldChange === 0 ? 'nothing, as it should' : 'NOT idempotent, send this back'}.`);
      lines.push('');
      lines.push('| step | result |', '|---|---|');
      for (const s of m.steps.filter((x) => TOKEN.test(x.id))) lines.push(`| ${s.id} | ${/^[a-z-]{1,20}$/.test(s.status) ? s.status : '?'} |`);
      lines.push('');
      const files = m.filesChanged.filter((f) => !path.isAbsolute(f)).slice(0, 40);
      if (files.length > 0) lines.push(`Files changed (${fmt(m.filesChanged.length)}; first ${files.length}): ${files.map((f) => `\`${f}\``).join(', ')}`, '');
    }
    lines.push('### The damage, before and after');
    lines.push('');
    if (after) lines.push(...damageTable(run.before.damage, after));
    else lines.push('The run stopped before its assessment.');
    lines.push('');
    if (after) {
      const change = damageChange(run.first.damage, after);
      lines.push(`Against the first statement (${run.first.at.slice(0, 10)}): ${change.length ? '' : 'no counted line changed.'}`);
      if (change.length) lines.push('', '```', ...change, '```');
      lines.push('');
    }
    for (const [name, stage] of [['Team', run.stages.team], ['Work', run.stages.work]] as const) {
      if (!stage) continue;
      lines.push(`${name} stage: ${fmt(stage.orders.length)} launches handed out (${stage.orders.map((o) => o.role).join(', ')}), ${fmt(Object.keys(stage.received).length)} receipts parsed, ${fmt(stage.judgments)} item lines${stage.movedOnWithout?.length ? `; moved on without ${stage.movedOnWithout.join(', ')}` : ''}.`);
    }
    if (run.stages.close) lines.push(`Closed ${run.stages.close.at.slice(0, 10)}; worklist left: ${fmt(run.stages.close.worklist)}; lore entry: ${run.stages.close.lore ? (run.stages.close.lore.home === 'private' ? 'private' : 'in the repository') : 'none'}.`);
    data.run = { id: run.id, stage: run.stage, depth: run.depth, scope: run.scope.label, before: run.before.damage, after };
  }
  lines.push('');

  // ── Migrate status ──
  lines.push('## Migrate status');
  lines.push('');
  try {
    const status = await readMigrateStatus(root, CLI_VERSION);
    lines.push(`Last migrated with ${status.migratedWith ?? 'never'}; steps pending for ${CLI_VERSION}: ${status.pending === null ? 'not measured' : fmt(status.pending)}${status.pendingSteps.length ? ` (${status.pendingSteps.join(', ')})` : ''}.`);
    const kinds = Object.entries(status.worklist.byKind).filter(([k]) => TOKEN.test(k)).map(([k, n]) => `${k} ${fmt(n)}`).join(', ');
    lines.push(`Worklist: ${fmt(status.worklist.total)} items${kinds ? ` (${kinds})` : ''}.`);
    data.migrate = { migratedWith: status.migratedWith, pending: status.pending, worklist: status.worklist };
  } catch {
    lines.push('Could not be read.');
  }
  lines.push('');

  // ── Hook timings ──
  lines.push('## Hook timings');
  lines.push('');
  try {
    const { hookRingDir, readHookRing, summarizeHookRing } = await import('../doctor/hook-health.js');
    const stats = summarizeHookRing(readHookRing(path.join(hookRingDir(root), 'hook-timings.jsonl')), Date.now());
    if (stats.length === 0) lines.push('Not run: no hook timing record for this project on this machine.');
    else {
      lines.push('| hook | runs | p50 ms | p95 ms | budget ms | over budget | killed at timeout |', '|---|---:|---:|---:|---:|---:|---:|');
      for (const s of stats) lines.push(`| ${TOKEN.test(s.hook) ? s.hook : '?'} | ${fmt(s.runs)} | ${fmt(Math.round(s.p50))} | ${fmt(Math.round(s.p95))} | ${fmt(s.budgetMs)} | ${fmt(s.overBudget)} | ${fmt(s.killed)} |`);
      data.hooks = stats.map((s) => ({ hook: s.hook, runs: s.runs, p50: Math.round(s.p50), p95: Math.round(s.p95), budgetMs: s.budgetMs, overBudget: s.overBudget, killed: s.killed }));
    }
  } catch {
    lines.push('Could not be read.');
  }
  lines.push('');

  // ── Receipts and flags ──
  lines.push('## Receipts');
  lines.push('');
  const live = receiptLiveness(root);
  lines.push(`In ${live.windowDays} days: ${fmt(live.returns)} agent returns, ${fmt(live.parsed)} receipts parsed, ${fmt(live.none)} with no receipt, ${fmt(live.unread)} the hook could not read, ${fmt(live.asked)} asked the one question, ${fmt(live.withBlocker)} with a blocker.`);
  const tiers = Object.entries(live.byTier).map(([t, v]) => `${t} ${fmt(v.parsed)} of ${fmt(v.returns)}`).join(', ');
  if (tiers) lines.push(`Parsed, by model tier: ${tiers}.`);
  data.receipts = live;
  lines.push('');
  lines.push('## Flags agents raised (the relay)');
  lines.push('');
  const relay = relaySummary(root);
  lines.push(`${fmt(relay.total)} flag lines in ${relay.windowDays} days, ${fmt(relay.keys.length)} distinct, ${fmt(relay.blockers7d)} blockers in the last 7 days, ${fmt(relay.thresholdKeys)} seen often enough to act on.`);
  for (const k of relay.keys.slice(0, 15)) lines.push(`- ${relayLine(k)}`);
  data.relay = { total: relay.total, keys: relay.keys.length, blockers7d: relay.blockers7d, thresholdKeys: relay.thresholdKeys, top: relay.keys.slice(0, 15).map((k) => ({ code: k.code, target: k.target, count: k.count })) };
  lines.push('');

  // ── Findings ──
  lines.push('## Findings in your words');
  lines.push('');
  const findings = readFindings(root);
  if (findings.length === 0) lines.push('None yet. Add one: `paradigm trial note "<what helped, what was missing, what got in the way>"`');
  for (const f of findings) lines.push(`- ${f.timestamp.slice(0, 10)} (${TOKEN.test(f.cliVersion) ? f.cliVersion : '?'}): ${cleanNote(f.text)}`);
  data.findings = findings.length;
  lines.push('');
  return { lines, data };
}

export async function trialReportCommand(options: TrialOptions = {}): Promise<void> {
  const root = path.resolve(options.root ?? process.cwd());
  if (!fs.existsSync(path.join(root, '.paradigm'))) {
    fail('No .paradigm/ folder here: run this in the project the trial is in. Nothing was written.');
    process.exitCode = 1;
    return;
  }
  const homes = homePaths();
  const { lines, data } = await buildTrialReport(root);
  const text = `${scrubHome(lines.join('\n'), homes)}\n`;
  // The report is brought back to another machine: a home path still in it means the scrub missed a spelling.
  if (homes.some((h) => text.includes(h))) {
    fail('The report still held a path under your home folder, so it was not written. Please report this.');
    process.exitCode = 1;
    return;
  }
  if (options.json) return jsonOut(JSON.parse(scrubHome(JSON.stringify(data), homes)));
  if (options.stdout) {
    out(text);
    return;
  }
  let shown: string;
  if (options.out) {
    const target = path.resolve(options.out);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, text, 'utf8');
    shown = target;
  } else {
    if (!boundedPath(root, TRIAL_REPORT)) {
      fail('.paradigm/refactor resolves outside this project. Nothing was written; use --out <file>.');
      process.exitCode = 1;
      return;
    }
    writeRefactorFile(root, TRIAL_REPORT, text);
    shown = TRIAL_REPORT;
  }
  success(`Trial report written: ${shown}`);
  dim('  One Markdown file, for this project only. It is in a folder that ignores itself in git; bring the file back as it is.');
}
