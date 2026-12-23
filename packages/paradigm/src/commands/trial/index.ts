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
import { machineHomeFor, machineStateDir, readLearningRows, safeHomeDir } from '../../../../paradigm-mcp/src/utils/learning-stores.js';
import { readQuietIds } from '../../../../paradigm-mcp/src/utils/note-index.js';
import { CLAIM_FAIL_CODES } from '../../../../paradigm-mcp/src/utils/receipt-claims.js';
import { readMigrateStatus } from '../../../../paradigm-mcp/src/utils/migrate-state.js';
import { receiptLiveness, relayLine, relaySummary } from '../../../../paradigm-mcp/src/utils/relay.js';
import { CLI_VERSION } from '../migrate/detector.js';
import { boundedPath } from '../migrate/safe-fs.js';
import { archivedRuns, damageChange, readRun, REFACTOR_DIR, writeRefactorFile, type RefactorRun } from '../refactor/run.js';
import { dim, error as fail, json as jsonOut, out, success } from '../../utils/cli-output.js';
import { appendStateFile, safeMkdirAt, writeStateFile } from '../../../../paradigm-mcp/src/utils/safe-write.js';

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

/** A run.json field as it may be printed in the report: the value when it has the expected shape, else `?`. */
export function shown(value: unknown, shape: RegExp): string {
  return typeof value === 'string' && shape.test(value) ? value : '?';
}
/** The date of an ISO timestamp, or `?`. */
export function shownDate(value: unknown): string {
  return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}/.test(value) ? value.slice(0, 10) : '?';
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
  safeMkdirAt(path.dirname(file), { root: root });
  const row: Finding = { timestamp: new Date().toISOString(), cliVersion: CLI_VERSION, text };
  appendStateFile(file, `${JSON.stringify(row)}\n`, { root: root, mode: 0o600 });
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

// ── Counts for the field trial (9.0, Loid I11) ──
//
// What the trial is meant to measure, as numbers only: how notes were
// delivered and answered, what the claims check found, how many delegations
// were inside the loop, and how receipts came back by model tier. Every key is
// taken from a closed list (anything else is counted under `other`), so no
// text, id or path from a row can reach the report.

const count = (into: Record<string, number>, key: string, by = 1): void => { into[key] = (into[key] ?? 0) + by; };
const oneOf = (v: unknown, allowed: readonly string[]): string => (typeof v === 'string' && allowed.includes(v) ? v : 'other');
const num = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? Math.floor(v) : 0);
const ROSTER_TYPES = ['builder', 'tester', 'reviewer', 'security', 'designer', 'architect'] as const;
/** `paradigm:builder` and `builder` are both `builder`; any agent off the six is `other` (its name is not printed). */
const agentKind = (v: unknown): string => oneOf(typeof v === 'string' ? v.replace(/^paradigm:/, '') : '', ROSTER_TYPES);

export interface TrialCounts {
  notes: {
    /** Delivery rows and the notes they carried, by channel (start, read). */
    deliveries: Record<string, { rows: number; notes: number }>;
    /** note-use rows by result (applied, na, unreported). */
    byResult: Record<string, number>;
    /** The same rows by the kind of trigger that fired, then by result. */
    byTrigger: Record<string, Record<string, number>>;
    /** unreported / all note-use rows, 0 to 1 with three decimals; null with no rows. */
    unreportedShare: number | null;
    /** Notes that are quiet now. */
    quiet: number;
  };
  claims: { checked: number; held: number; located: number; failed: number; unverifiable: number; failedByCode: Record<string, number> };
  /** Agent returns by agent type, split by whether Paradigm owns the definition. */
  owned: Record<string, { owned: number; notOwned: number }>;
  /** Agent returns by model tier, then by receipt state. */
  receiptsByTier: Record<string, Record<string, number>>;
}

/** Read the machine-home rows of this project and count them. Reads only; never throws. */
export function trialCounts(root: string): TrialCounts {
  const rows = <T extends object>(artifact: Parameters<typeof readLearningRows>[0]): T[] => {
    try { return readLearningRows<T>(artifact, root); } catch { return []; }
  };
  const out: TrialCounts = {
    notes: { deliveries: {}, byResult: {}, byTrigger: {}, unreportedShare: null, quiet: 0 },
    claims: { checked: 0, held: 0, located: 0, failed: 0, unverifiable: 0, failedByCode: {} },
    owned: {},
    receiptsByTier: {},
  };
  for (const d of rows<Record<string, unknown>>('note-deliveries')) {
    const channel = oneOf(d.channel, ['start', 'read']);
    const slot = (out.notes.deliveries[channel] ??= { rows: 0, notes: 0 });
    slot.rows++;
    slot.notes += Array.isArray(d.notes) ? d.notes.length : 0;
  }
  let uses = 0;
  for (const u of rows<Record<string, unknown>>('note-use')) {
    const result = oneOf(u.result, ['applied', 'na', 'unreported']);
    const trigger = oneOf(u.trigger, ['file', 'symbol', 'situation', 'medium']);
    uses++;
    count(out.notes.byResult, result);
    count((out.notes.byTrigger[trigger] ??= {}), result);
  }
  if (uses > 0) out.notes.unreportedShare = Math.round(((out.notes.byResult.unreported ?? 0) / uses) * 1000) / 1000;
  try { out.notes.quiet = readQuietIds(root).size; } catch { /* none */ }
  for (const r of rows<Record<string, unknown>>('agent-runs')) {
    const kind = agentKind(r.agent_type);
    const slot = (out.owned[kind] ??= { owned: 0, notOwned: 0 });
    if (r.owned === true) slot.owned++; else slot.notOwned++;
    const receipt = (r.receipt ?? {}) as Record<string, unknown>;
    const tier = oneOf(r.tier, ['haiku', 'sonnet', 'opus']);
    count((out.receiptsByTier[tier] ??= {}), oneOf(receipt.state, ['parsed', 'incomplete', 'unparsed', 'none', 'unread']));
    const c = (r.claims ?? {}) as Record<string, unknown>;
    for (const k of ['checked', 'held', 'located', 'failed', 'unverifiable'] as const) out.claims[k] += num(c[k]);
    for (const f of Array.isArray(r.claims_failed) ? r.claims_failed.slice(0, 50) : []) {
      count(out.claims.failedByCode, oneOf((f as Record<string, unknown> | null)?.code, CLAIM_FAIL_CODES));
    }
  }
  return out;
}

/** The counts as Markdown lines: numbers and fixed words only. */
export function trialCountLines(c: TrialCounts): string[] {
  const lines: string[] = [];
  const pairs = (o: Record<string, number>, order: readonly string[]): string =>
    [...order, 'other'].filter((k) => (o[k] ?? 0) > 0).map((k) => `${k} ${fmt(o[k])}`).join(', ') || 'none';
  lines.push('## Notes');
  lines.push('');
  const channels = ['start', 'read', 'other'].filter((ch) => c.notes.deliveries[ch]);
  lines.push(channels.length
    ? `Deliveries, by channel: ${channels.map((ch) => `${ch} ${fmt(c.notes.deliveries[ch].rows)} (${fmt(c.notes.deliveries[ch].notes)} notes)`).join(', ')}.`
    : 'No note was delivered.');
  const RESULTS = ['applied', 'na', 'unreported'] as const;
  lines.push(`Answers in receipts: ${pairs(c.notes.byResult, RESULTS)}.${c.notes.unreportedShare === null ? '' : ` Unreported share: ${Math.round(c.notes.unreportedShare * 100)}%.`}`);
  const kinds = ['file', 'symbol', 'situation', 'medium', 'other'].filter((k) => c.notes.byTrigger[k]);
  if (kinds.length > 0) {
    lines.push('', '| trigger kind | applied | na | unreported |', '|---|---:|---:|---:|');
    for (const k of kinds) lines.push(`| ${k} | ${fmt(c.notes.byTrigger[k].applied ?? 0)} | ${fmt(c.notes.byTrigger[k].na ?? 0)} | ${fmt(c.notes.byTrigger[k].unreported ?? 0)} |`);
    lines.push('');
  }
  lines.push(`Quiet now: ${fmt(c.notes.quiet)}.`);
  lines.push('');
  lines.push('## Receipt claims');
  lines.push('');
  lines.push(`Checked ${fmt(c.claims.checked)}: held ${fmt(c.claims.held)}, located ${fmt(c.claims.located)}, failed ${fmt(c.claims.failed)}. Unverifiable: ${fmt(c.claims.unverifiable)}.`);
  lines.push(`Failed, by code: ${pairs(c.claims.failedByCode, CLAIM_FAIL_CODES)}.`);
  lines.push('');
  lines.push('## Delegations inside the loop');
  lines.push('');
  const types = [...ROSTER_TYPES, 'other'].filter((t) => c.owned[t]);
  if (types.length === 0) lines.push('No agent return is recorded.');
  else {
    lines.push('| agent type | owned by Paradigm | not owned |', '|---|---:|---:|');
    for (const t of types) lines.push(`| ${t} | ${fmt(c.owned[t].owned)} | ${fmt(c.owned[t].notOwned)} |`);
  }
  lines.push('');
  lines.push('## Receipts, by model tier and state');
  lines.push('');
  const tiers = ['haiku', 'sonnet', 'opus', 'other'].filter((t) => c.receiptsByTier[t]);
  if (tiers.length === 0) lines.push('No agent return is recorded.');
  else {
    const STATES = ['parsed', 'incomplete', 'unparsed', 'none', 'unread', 'other'] as const;
    lines.push(`| tier | ${STATES.join(' | ')} |`, `|---|${STATES.map(() => '---:').join('|')}|`);
    for (const t of tiers) lines.push(`| ${t} | ${STATES.map((st) => fmt(c.receiptsByTier[t][st] ?? 0)).join(' | ')} |`);
  }
  lines.push('');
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
    // run.json is a file in the project folder: every field printed here is held to a shape first (review L8).
    lines.push(`Run ${shown(run.id, /^[A-Za-z0-9_.-]{1,60}$/)}: scope ${shown(run.scope?.label, /^[A-Za-z0-9 _.\/#$:@-]{1,120}$/)}, depth ${shown(run.depth, /^(?:quick|deep)$/)}, stage reached: ${shown(run.stage, /^[a-z-]{1,20}$/)}${run.git?.branch ? `, branch ${shown(run.git.branch, /^[A-Za-z0-9._\/-]{1,120}$/)}` : ''}.`);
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
      lines.push(`Against the first statement (${shownDate(run.first?.at)}): ${change.length ? '' : 'no counted line changed.'}`);
      if (change.length) lines.push('', '```', ...change, '```');
      lines.push('');
    }
    for (const [name, stage] of [['Team', run.stages.team], ['Work', run.stages.work]] as const) {
      if (!stage) continue;
      const orders = Array.isArray(stage.orders) ? stage.orders : [];
      const without = (Array.isArray(stage.movedOnWithout) ? stage.movedOnWithout : []).map((w) => shown(w, /^[a-z]+-\d{1,3}$/));
      lines.push(`${name} stage: ${fmt(orders.length)} launches handed out (${orders.map((o) => shown(o?.role, /^[a-z][a-z0-9-]{0,39}$/)).join(', ')}), ${fmt(Object.keys(stage.received ?? {}).length)} receipts parsed, ${fmt(Number(stage.judgments) || 0)} item lines${without.length ? `; moved on without ${without.join(', ')}` : ''}.`);
    }
    if (run.stages.close) lines.push(`Closed ${shownDate(run.stages.close.at)}; worklist left: ${fmt(Number(run.stages.close.worklist) || 0)}; lore entry: ${run.stages.close.lore ? (run.stages.close.lore.home === 'private' ? 'private' : 'in the repository') : 'none'}.`);
    data.run = { id: shown(run.id, /^[A-Za-z0-9_.-]{1,60}$/), stage: shown(run.stage, /^[a-z-]{1,20}$/), depth: shown(run.depth, /^(?:quick|deep)$/), scope: shown(run.scope?.label, /^[A-Za-z0-9 _.\/#$:@-]{1,120}$/), before: run.before.damage, after };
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
  // Counts only (see trialCounts): no text field of any row, no id, no path.
  const counts = trialCounts(root);
  lines.push(...trialCountLines(counts));
  data.counts = counts;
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
    // A file the person named with --out: its own folder is the base.
    safeMkdirAt(path.dirname(target), { root: path.dirname(target) });
    writeStateFile(target, text, { root: path.dirname(target) });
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
