/**
 * #refactor-run: the record of one `paradigm refactor` run, the damage
 * numbers it compares, and the work orders the deep depth hands out
 * (Paradigm 9.0, spec R3 to R5).
 *
 *   .paradigm/refactor/run.json     the run: stage, scope, depth, when it
 *                                   started, the first statement ever taken
 *                                   here, and what each stage did
 *   .paradigm/refactor/report.md    the report a person reads
 *   .paradigm/refactor/report.json  the same as data
 *
 * The folder ignores itself in git (a `.gitignore` holding `*`): the report
 * lists a project's weaknesses and is never committed. A closed run is also
 * copied to the user home, per repository (#learning-stores `refactor-runs`),
 * which is where `paradigm trial report` reads it.
 *
 * The CLI calls no model. At depth `deep` it computes WORK ORDERS (which
 * agent role takes which items, with the files and obligation keys) and the
 * session's coordinator launches them; `continue` counts the receipts those
 * agents returned (#receipt-ingest, `agent-runs`) and moves the run on.
 *
 * Everything here is deterministic given its inputs; only readRun, writeRun
 * and archiveRun touch the disk.
 */
import { randomBytes } from 'crypto';
import * as fs from 'fs';
import * as path from 'path';
import type { Assessment } from '../../../../paradigm-mcp/src/utils/assessment.js';
import { formatAssessment } from '../../../../paradigm-mcp/src/utils/assessment.js';
import { pathFor } from '../../../../paradigm-mcp/src/utils/learning-stores.js';
import type { LoreHome } from '../../../../paradigm-mcp/src/utils/lore-home.js';
import type { StoredWorklistItem } from '../migrate/types.js';
import { atomicWrite, boundedPath, selfIgnore } from '../migrate/safe-fs.js';
import { safeMkdirAt, writeStateFile } from '../../../../paradigm-mcp/src/utils/safe-write.js';

export const REFACTOR_DIR = '.paradigm/refactor';
export const RUN_FILE = `${REFACTOR_DIR}/run.json`;
export const REPORT_MD = `${REFACTOR_DIR}/report.md`;
export const REPORT_JSON = `${REFACTOR_DIR}/report.json`;

export type RefactorStage = 'migrate' | 'assess' | 'team' | 'work' | 'close' | 'closed';
export const STAGES: readonly RefactorStage[] = ['migrate', 'assess', 'team', 'work', 'close', 'closed'];

/** Bounds of the deep depth (spec R2). No launch is repeated in a run. */
export const TEAM_LAUNCH_MAX = 5;
export const TEAM_ITEMS_MAX = 7;
export const WORK_LAUNCH_MAX = 4;
export const WORK_ITEMS_MAX = 30;

export interface OrderItem {
  id: string;
  kind: string;
  target: string;
  file?: string;
  why: string;
}

/** One agent launch the coordinator is asked to make. */
export interface WorkOrder {
  /** `team-1`, `work-2`: stable within a run. */
  id: string;
  stage: 'team' | 'work';
  /** The roster role (`tester`). */
  role: string;
  /** The agent type to launch (`paradigm:tester`). */
  agent: string;
  /**
   * The order's own id, `ro-` and 8 random hex characters, printed in the prompt line for the agent to
   * write back as `order <id>` in its receipt. `continue` credits an order only to a receipt that
   * carries it (review I3): never to any receipt of the right role returned in the meantime.
   */
  token: string;
  /** One line to start the agent with; the launch hook attaches the brief. */
  prompt: string;
  items: OrderItem[];
  /** Files the items name, sorted. */
  files: string[];
  /** Obligation keys with no tagged check that these items bear on (`#cart:round-trip`). */
  obligations: string[];
}

export interface StageMigrate {
  at: string;
  applied: number;
  steps: Array<{ id: string; status: string; message: string }>;
  filesChanged: string[];
  backups: string[];
  errors: number;
  /** A second run straight after: what it would still change. Both 0 is the idempotence proof. */
  second: { pending: number; filesWouldChange: number };
}

export interface StageHandout {
  at: string;
  orders: WorkOrder[];
  /** Order id → the run id of the receipt that answered it. */
  received: Record<string, string>;
  /** Item lines the receipts carried (done, na and notdone together). */
  judgments: number;
  /** Set when a person moved on without every receipt. */
  movedOnWithout?: string[];
}

export interface RefactorRun {
  version: 1;
  id: string;
  scope: { kind: string; value?: string; label: string };
  depth: 'default' | 'deep';
  stage: RefactorStage;
  started: string;
  updated: string;
  cliVersion: string;
  git: { repo: boolean; original: string | null; branch: string | null; created: boolean };
  /** Where `close` writes the one lore entry; chosen at start. */
  loreHome: LoreHome;
  /** The first statement ever taken in this project: `status` and `close` show the change against it. Carried from run to run. */
  first: { at: string; run: string; damage: Record<string, number> };
  /** This run, before its migrate stage. */
  before: { at: string; damage: Record<string, number> };
  stages: {
    migrate?: StageMigrate;
    assess?: { at: string; damage: Record<string, number>; worklist: { total: number; byKind: Record<string, number> } };
    team?: StageHandout;
    work?: StageHandout;
    close?: { at: string; damage: Record<string, number>; worklist: number; lore: { id: string; home: LoreHome } | null };
  };
  /** The item bound of the work stage (`--items`). */
  items: number;
  /** The run closed before this one. */
  previous?: { id: string; closed: string };
}

// ─── The damage, as numbers ─────────────────────────────────────────

/** Whether a smaller number is the better one. Only used to word a change; nothing is scored. */
const LOWER_IS_BETTER = new Set([
  'tests.untagged', 'tests.invalid-tags', 'tests.prune-candidates', 'ledger.own-no-file', 'ledger.descriptions-over-size', 'ledger.paths-missing',
  'ledger.purpose-unparsed', 'files.owned-by-none', 'flows.without-situation', 'situations.assumed', 'obligations.none-tagged',
  'ways-in.flows-none-recorded', 'ways-in.refusals-no-gate', 'checks-that-cannot-fire', 'worklist',
]);

export function lowerIsBetter(key: string): boolean {
  return LOWER_IS_BETTER.has(key);
}

/**
 * The assessment as a flat list of named counts: the gap between what the
 * project claims and what is held, in numbers that can be compared between
 * two statements. A section the scope does not report has no keys.
 */
export function damageNumbers(a: Assessment): Record<string, number> {
  const out: Record<string, number> = {};
  if (a.tags) {
    out['tests.files'] = a.tags.testFiles;
    out['tests.tagged'] = a.tags.taggedFiles;
    out['tests.untagged'] = a.tags.untaggedFiles;
    out['tests.invalid-tags'] = a.tags.invalid;
  }
  if (a.prune) out['tests.prune-candidates'] = a.prune.total;
  if (a.ownership) {
    const c = a.ownership.components;
    const f = a.ownership.files;
    out['ledger.components'] = c.total;
    out['ledger.own-a-file'] = c.explicit + c.derivedName;
    out['ledger.own-no-file'] = c.folder + c.none;
    out['files.source'] = f.total;
    out['files.owned-by-none'] = f.folder + f.noLedger;
  }
  if (a.ledger) {
    out['ledger.descriptions-over-size'] = a.ledger.descriptionsOver;
    out['ledger.paths-missing'] = a.ledger.pathsMissing;
    out['ledger.purpose-unparsed'] = a.ledger.unparsedPurposeFiles;
  }
  if (a.flows) {
    out['flows.total'] = a.flows.total;
    out['flows.with-situation'] = a.flows.withSituation;
    out['flows.without-situation'] = a.flows.total - a.flows.withSituation;
  }
  if (a.situations) {
    out['situations.confirmed'] = a.situations.confirmed;
    out['situations.real-case'] = a.situations.realCase;
    out['situations.assumed'] = a.situations.assumed;
  }
  if (a.obligations) {
    out['obligations.total'] = a.obligations.total;
    out['obligations.none-tagged'] = a.obligations.noneTagged;
    out['gates.total'] = a.obligations.gates.total;
    out['gates.both-cases-checked'] = a.obligations.gates.bothCases;
  }
  if (a.waysIn) {
    out['ways-in.derived'] = a.waysIn.derived;
    out['ways-in.flows-none-recorded'] = a.waysIn.flows.noneRecorded;
    out['ways-in.refusals-no-gate'] = a.waysIn.refusalsNoGate;
  }
  if (a.cannotFire) out['checks-that-cannot-fire'] = a.cannotFire.items.length;
  out.worklist = Object.values(a.worklist).reduce((sum, n) => sum + n, 0);
  return out;
}

const fmt = (n: number): string => n.toLocaleString('en-US');

/** One line per number that differs between two statements; empty when none does. */
export function damageChange(from: Record<string, number>, to: Record<string, number>): string[] {
  const lines: string[] = [];
  for (const key of Object.keys(to)) {
    if (!(key in from) || from[key] === to[key]) continue;
    const d = to[key] - from[key];
    const better = lowerIsBetter(key) ? d < 0 : d > 0;
    lines.push(`${key.padEnd(30)} ${fmt(from[key])} -> ${fmt(to[key])}  (${d > 0 ? '+' : ''}${fmt(d)}${key === 'tests.files' || key === 'files.source' || key.endsWith('.total') || key === 'ledger.components' || key === 'ways-in.derived' ? '' : better ? ', smaller gap' : ', larger gap'})`);
  }
  return lines;
}

/** The DAMAGE rows of the assessment's own report (one wording, #assessment formatAssessment). */
export function damageRows(a: Assessment): string[] {
  const all = formatAssessment(a);
  const start = all.findIndex((l) => l.startsWith('DAMAGE'));
  if (start < 0) return [];
  const rows: string[] = [];
  for (const l of all.slice(start + 1)) {
    if (l === '') break;
    rows.push(l);
  }
  return rows;
}

// ─── Work orders ────────────────────────────────────────────────────

/** Worklist kinds an agent works under a brief, and the role that takes each (spec R3 d: builder for `.purpose` items, tester for tags). */
const WORK_ROLE_OF_KIND: Readonly<Record<string, string>> = Object.freeze({
  'flow-no-situation': 'builder',
  'file-no-owner': 'builder',
  'component-no-file': 'builder',
  'description-over-size': 'builder',
  'way-in-none-recorded': 'builder',
  'tag-invalid': 'tester',
  'check-no-tag': 'tester',
  'obligation-no-check': 'tester',
});

/** What each judging role is asked at the team stage (spec R3 c). */
const TEAM_QUESTION: Readonly<Record<string, string>> = Object.freeze({
  architect: 'Are the recorded situations the real ones, and which flows that exist in the code have no symbol?',
  security: 'Are the gates recorded the gates that matter, and which ways in reach data with no gate?',
  tester: 'Of the untagged checks listed, which discharge an obligation, which guard intricate logic (@keeps), and which do neither? Is "not run" hiding anything?',
  designer: 'Are rendered outcomes checked at all, and by observation or by code?',
  reviewer: 'Do the docs a newcomer reads first say what the code does?',
});

export interface OrderInputs {
  assessment: Assessment;
  worklist: readonly StoredWorklistItem[];
  /** The judging roles this project has something for (the architect is always asked). */
  rolesPresent: readonly string[];
  /** The item bound of the work stage. */
  items?: number;
}

function itemOf(w: StoredWorklistItem): OrderItem {
  return { id: w.id, kind: w.kind, target: w.target, ...(w.file ? { file: w.file } : {}), why: w.why.slice(0, 300) };
}

function obligationsFor(a: Assessment, files: readonly string[], targets: readonly string[]): string[] {
  const out = new Set<string>();
  const fileSet = new Set(files);
  for (const s of a.untagged?.symbols ?? []) {
    if (targets.includes(s.symbol) || s.files.some((f) => fileSet.has(f))) for (const key of s.noneTagged) out.add(key);
  }
  for (const key of a.obligations?.noneTaggedKeys ?? []) {
    if (targets.some((t) => key.startsWith(`${t}:`))) out.add(key);
  }
  return [...out].sort().slice(0, 20);
}

/** An order id as this module mints it and receipt ingest reads it. */
export const ORDER_TOKEN = /^ro-[0-9a-f]{8}$/;
/** The sentence that ends every order's prompt line. */
export const orderEchoRule = (token: string): string => `Put this line in your receipt, as it is: order ${token}`;

function order(stage: 'team' | 'work', n: number, role: string, prompt: string, items: OrderItem[], a: Assessment): WorkOrder {
  const files = [...new Set(items.map((i) => i.file).filter((f): f is string => typeof f === 'string'))].sort();
  const token = `ro-${randomBytes(4).toString('hex')}`;
  return {
    id: `${stage}-${n}`, stage, role, agent: `paradigm:${role}`, token,
    prompt: `${prompt} ${orderEchoRule(token)}`,
    items, files, obligations: obligationsFor(a, files, items.map((i) => i.target)),
  };
}

/**
 * The team stage: at most TEAM_LAUNCH_MAX launches, one per judging role the
 * project has something for, the architect first; at most TEAM_ITEMS_MAX
 * items each, taken from the worklist items and assessment gaps that name the
 * role. Each agent is asked the question only a person or a model can judge.
 */
export function teamOrders(input: OrderInputs): WorkOrder[] {
  const roles = ['architect', ...['security', 'tester', 'designer', 'reviewer'].filter((r) => input.rolesPresent.includes(r))].slice(0, TEAM_LAUNCH_MAX);
  const a = input.assessment;
  return roles.map((role, i) => {
    const items: OrderItem[] = [];
    for (const w of input.worklist) {
      if (items.length >= TEAM_ITEMS_MAX) break;
      if (w.role === role || (role === 'tester' && w.kind === 'prune-candidate')) items.push(itemOf(w));
    }
    for (const g of a.gaps) {
      if (items.length >= TEAM_ITEMS_MAX) break;
      if (g.role === role) items.push({ id: `gap:${g.id}`, kind: 'gap', target: g.first ?? g.id, why: g.line });
    }
    const prompt = `paradigm refactor, team assessment (${role}). ${TEAM_QUESTION[role]} Judge each of the ${items.length} item${items.length === 1 ? '' : 's'} in your brief: one \`item\` line per judgment and a \`flag\` line per finding in your receipt. Change no file.`;
    return order('team', i + 1, role, prompt, items, a);
  });
}

/**
 * The work stage: at most WORK_LAUNCH_MAX launches and `items` worklist items
 * in total (WORK_ITEMS_MAX unless lowered). Only kinds an agent can work
 * under a brief are handed out; everything else stays on the worklist for a
 * person. Items are batched by role, then by file, so one agent works one
 * area. Returns the orders and what was left for a person, by kind.
 */
export function workOrders(input: OrderInputs): { orders: WorkOrder[]; left: Record<string, number> } {
  const bound = Math.max(0, Math.min(WORK_ITEMS_MAX, input.items ?? WORK_ITEMS_MAX));
  const byRole: Record<string, StoredWorklistItem[]> = { builder: [], tester: [] };
  const left: Record<string, number> = {};
  for (const w of input.worklist) {
    const role = WORK_ROLE_OF_KIND[w.kind];
    if (role) byRole[role].push(w);
    else left[w.kind] = (left[w.kind] ?? 0) + 1;
  }
  const sorted = (list: StoredWorklistItem[]): StoredWorklistItem[] => [...list].sort((x, y) => (`${x.file ?? ''}\u0000${x.id}` < `${y.file ?? ''}\u0000${y.id}` ? -1 : 1));
  const roles = (['builder', 'tester'] as const).filter((r) => byRole[r].length > 0);
  const orders: WorkOrder[] = [];
  if (roles.length === 0 || bound === 0) {
    for (const r of ['builder', 'tester']) for (const w of byRole[r]) left[w.kind] = (left[w.kind] ?? 0) + 1;
    return { orders, left };
  }
  // Launches per role: both roles present means two each; one role means up to four.
  const launchesPerRole = Math.floor(WORK_LAUNCH_MAX / roles.length);
  const perRoleBound = Math.floor(bound / roles.length);
  let n = 0;
  for (const role of roles) {
    const take = sorted(byRole[role]).slice(0, perRoleBound + (roles.length === 1 ? 0 : role === roles[0] ? bound % roles.length : 0));
    for (const w of byRole[role]) if (!take.includes(w)) left[w.kind] = (left[w.kind] ?? 0) + 1;
    const launches = Math.min(launchesPerRole, Math.max(1, Math.ceil(take.length / 8)));
    const size = Math.ceil(take.length / launches);
    for (let i = 0; i < launches && i * size < take.length; i++) {
      const batch = take.slice(i * size, (i + 1) * size).map(itemOf);
      const what = role === 'builder' ? 'Fix each `.purpose` item (a path, an owner, a situation with its source, a reason); rewrite no description wholesale and change no source behaviour.' : 'Add or correct the `@covers` / `@keeps` comment line for each item; delete no test and change no assertion.';
      orders.push(order('work', ++n, role, `paradigm refactor, working the list (${role}). ${what} ${batch.length} item${batch.length === 1 ? '' : 's'} in your brief; answer each in your receipt.`, batch, input.assessment));
    }
  }
  return { orders, left };
}

// ─── Receipts ───────────────────────────────────────────────────────

export interface ReceiptSeen {
  run: string;
  role: string;
  timestamp: string;
  /** Item lines it carried. */
  items: number;
  /** The order id the receipt echoed (`order ro-…`), when it carried one. */
  order?: string;
}

/**
 * Match the parsed receipts returned since a stage was handed out to its
 * orders: each order takes the earliest unused receipt that ECHOES ITS ID
 * (`order ro-…`) from an agent of its role. A receipt of the right role that
 * does not carry the id is another agent's work and answers nothing (review
 * I3: any builder receipt returned after the hand-out used to count). An order
 * with no id (a run record written before 9.0's review) is never answered.
 * Pure. Returns the orders answered and the ones still waiting.
 */
export function matchReceipts(handout: StageHandout, receipts: readonly ReceiptSeen[]): { received: Record<string, string>; judgments: number; waiting: WorkOrder[] } {
  const received: Record<string, string> = { ...handout.received };
  const used = new Set(Object.values(received));
  let judgments = handout.judgments;
  const pool = receipts.filter((r) => r.timestamp >= handout.at).sort((x, y) => (x.timestamp < y.timestamp ? -1 : 1));
  for (const o of handout.orders) {
    if (received[o.id]) continue;
    const hit = ORDER_TOKEN.test(o.token ?? '') ? pool.find((r) => r.order === o.token && r.role === o.role && !used.has(r.run)) : undefined;
    if (!hit) continue;
    received[o.id] = hit.run;
    used.add(hit.run);
    judgments += hit.items;
  }
  return { received, judgments, waiting: handout.orders.filter((o) => !received[o.id]) };
}

// ─── The run record on disk ─────────────────────────────────────────

function readJson(file: string): unknown {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return null; }
}

/** The run record, or null when there is none or it does not read as one. Read-only. */
export function readRun(rootDir: string): RefactorRun | null {
  const abs = boundedPath(rootDir, RUN_FILE);
  if (!abs) return null;
  try {
    if (!fs.lstatSync(abs).isFile()) return null;
  } catch {
    return null;
  }
  const raw = readJson(abs) as Partial<RefactorRun> | null;
  if (!raw || raw.version !== 1 || typeof raw.id !== 'string' || !STAGES.includes(raw.stage as RefactorStage) || !raw.scope || !raw.first || !raw.stages) return null;
  return raw as RefactorRun;
}

/** Write a file in the refactor folder, which ignores itself in git. Bounded to the root; never through a link. */
export function writeRefactorFile(rootDir: string, rel: string, text: string): void {
  const dir = boundedPath(rootDir, REFACTOR_DIR);
  if (!dir) throw new Error(`${REFACTOR_DIR} resolves outside this project`);
  selfIgnore(dir, rootDir);
  atomicWrite(rootDir, rel, text);
}

export function writeRun(rootDir: string, run: RefactorRun): void {
  run.updated = new Date().toISOString();
  writeRefactorFile(rootDir, RUN_FILE, `${JSON.stringify(run, null, 2)}\n`);
}

/**
 * Copy a closed run to the user home, per repository: `<user home>/projects/
 * <repo id>/refactor/<run id>.json`. Returns the path, or null when the home
 * cannot be resolved (the run record in the project is then the only trace).
 */
export function archiveRun(rootDir: string, run: RefactorRun): string | null {
  try {
    const dir = pathFor('refactor-runs', 'user', rootDir);
    if (!/^[A-Za-z0-9_-]{1,80}$/.test(run.id)) return null;
    safeMkdirAt(dir, { root: rootDir });
    const file = path.join(dir, `${run.id}.json`);
    writeStateFile(file, `${JSON.stringify(run, null, 2)}\n`, { root: rootDir, mode: 0o600 });
    return file;
  } catch {
    return null;
  }
}

/** The closed runs kept in the user home for this repository, oldest first. Read-only. */
export function archivedRuns(rootDir: string): RefactorRun[] {
  try {
    const dir = pathFor('refactor-runs', 'user', rootDir);
    return fs.readdirSync(dir).filter((f) => f.endsWith('.json')).sort()
      .map((f) => readJson(path.join(dir, f)) as RefactorRun | null)
      .filter((r): r is RefactorRun => !!r && r.version === 1 && typeof r.id === 'string');
  } catch {
    return [];
  }
}

/**
 * A run's id: its start time, to the millisecond. An id in `taken` (the current run and the archived ones) is never
 * used again, because the archive has one file per id: the next free millisecond is taken, so ids keep their order.
 */
export function newRunId(now: Date, taken: readonly string[]): string {
  const used = new Set(taken);
  for (let ms = now.getTime(); ; ms++) {
    const id = `r-${new Date(ms).toISOString().replace(/[-:.]/g, '')}`;
    if (!used.has(id)) return id;
  }
}

export function refactorBranchName(now: Date): string {
  return `paradigm/refactor-${now.toISOString().slice(0, 10).replace(/-/g, '')}`;
}

// ─── The statement ──────────────────────────────────────────────────

export interface StatementInput {
  run: RefactorRun;
  assessment: Assessment;
  worklistTotal: number;
  /** What a person or their session does next, one line each. */
  next: string[];
}

/**
 * "What was done and what the damage was", in the fixed form (spec R4):
 * a header, DONE, DAMAGE (claimed | held), the change against the first
 * statement, the top items, the worklist, and what to do next.
 */
export function statementLines(input: StatementInput): string[] {
  const { run, assessment: a } = input;
  const lines: string[] = [];
  const where = run.git.branch ? `branch ${run.git.branch}` : run.git.repo ? 'no branch (nothing tracked changed)' : 'not a git repository';
  lines.push(`paradigm refactor ${run.scope.label} (${run.depth})  ${run.started.slice(0, 10)}  ${where}`);
  lines.push('Refactors the Paradigm layer only. Source behaviour is not changed.');
  lines.push('');
  lines.push('DONE');
  const m = run.stages.migrate;
  if (m) {
    const second = m.second.pending === 0 && m.second.filesWouldChange === 0 ? 'a second run would change nothing' : `a second run would still change ${fmt(m.second.filesWouldChange)} file${m.second.filesWouldChange === 1 ? '' : 's'} (${fmt(m.second.pending)} step${m.second.pending === 1 ? '' : 's'} pending)`;
    lines.push(`migrate     ${fmt(m.applied)} step${m.applied === 1 ? '' : 's'} applied, ${fmt(m.filesChanged.length)} file${m.filesChanged.length === 1 ? '' : 's'} changed${m.backups.length ? `, backup ${m.backups.join(', ')}/` : ', no backup needed'}${m.errors ? `, ${fmt(m.errors)} step${m.errors === 1 ? '' : 's'} failed` : ''}; ${second}`);
  }
  const counted = [
    a.ownership ? `${fmt(a.ownership.components.total)} components` : '',
    a.tags ? `${fmt(a.tags.testFiles)} test files` : '',
    a.ownership ? `${fmt(a.ownership.files.total)} source files` : '',
  ].filter(Boolean);
  lines.push(`assessed    ${counted.length ? counted.join(', ') : `scope ${run.scope.label}`}`);
  const t = run.stages.team;
  if (t) lines.push(`team        ${fmt(t.orders.length)} agent${t.orders.length === 1 ? '' : 's'} handed out, ${fmt(Object.keys(t.received).length)} receipt${Object.keys(t.received).length === 1 ? '' : 's'} parsed, ${fmt(t.judgments)} judgment${t.judgments === 1 ? '' : 's'}`);
  const w = run.stages.work;
  if (w) {
    const items = w.orders.reduce((n, o) => n + o.items.length, 0);
    lines.push(`worked      ${fmt(w.orders.length)} launch${w.orders.length === 1 ? '' : 'es'} handed out with ${fmt(items)} item${items === 1 ? '' : 's'}, ${fmt(Object.keys(w.received).length)} receipt${Object.keys(w.received).length === 1 ? '' : 's'} parsed`);
  }
  lines.push('');
  lines.push('DAMAGE  (claimed | held)');
  const rows = damageRows(a);
  lines.push(...(rows.length ? rows : [`nothing in scope \`${run.scope.label}\` is counted by this version`]));
  lines.push('');
  const now = damageNumbers(a);
  const firstRun = run.first.run === run.id;
  lines.push(`CHANGE  (${firstRun ? 'this run, before its migrate stage' : `the first statement, ${run.first.at.slice(0, 10)}`} -> now)`);
  const change = damageChange(run.first.damage, now);
  lines.push(...(change.length ? change : ['no counted line changed']));
  lines.push('');
  lines.push('TOP ITEMS');
  if (a.gaps.length === 0) lines.push('none counted');
  a.gaps.slice(0, 3).forEach((g, i) => lines.push(`${i + 1}. ${g.line}${g.first ? `; start with ${g.first}` : ''} (${g.role})`));
  lines.push('');
  const startTotal = run.before.damage.worklist ?? 0;
  const delta = (now.worklist ?? 0) - startTotal;
  lines.push(`WORKLIST  ${fmt(input.worklistTotal)} item${input.worklistTotal === 1 ? '' : 's'} (the map's derived items: ${delta === 0 ? 'unchanged' : `${delta > 0 ? '+' : ''}${fmt(delta)}`} since this run began). See: paradigm migrate --worklist`);
  lines.push(`SINCE LAST RUN  ${run.previous ? `${run.previous.id} closed ${run.previous.closed.slice(0, 10)}` : 'first run'}`);
  if (input.next.length > 0) {
    lines.push('');
    lines.push('NEXT');
    for (const n of input.next) lines.push(`- ${n}`);
  }
  return lines;
}
