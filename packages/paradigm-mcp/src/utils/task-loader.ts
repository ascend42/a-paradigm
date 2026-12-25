/**
 * Task Loader — Task CRUD for .paradigm/tasks/
 *
 * Storage layout:
 *   .paradigm/tasks/
 *     index.yaml
 *     entries/
 *       2026-02-26/
 *         T-2026-02-26-001.yaml
 *
 * v7 "Spine" (sub-phases 0–1): the Task schema is extended into a claimant-owned
 * DAG. All new fields are OPTIONAL — old YAML loads unchanged. The status machine
 * is enforced by `assertTransition`; `normalizeTask` lazily heals the legacy
 * `session_link` field into `external_ref` on load (files heal on next write).
 *
 * NOTE: the §2 learning wiring (settlement, settledAt write-logic, calibration)
 * is intentionally NOT implemented here. `settledAt` exists as a field only.
 */

import { isSafeId } from './safe-id.js';
import * as fs from 'fs';
import * as path from 'path';
import * as yaml from 'js-yaml';
import { log } from './mcp-logger.js';
import { stampProvenance } from './provenance.js';
import { safeMkdirAt, writeStateFile } from './safe-write.js';

const TASKS_ROOT = '.paradigm/tasks';
const ENTRIES_DIR = 'entries';
const INDEX_FILE = 'index.yaml';

// ── Types ─────────────────────────────────────────────────

/** Who owns a task. archetype: role id ("builder"); human: git user/email; peer: Symphony agentId. */
export type ClaimantKind = 'archetype' | 'human' | 'peer';
export interface Claimant {
  kind: ClaimantKind;
  ref: string;
}

/**
 * Known provider/anchor kinds. Retained as a NAMED string-literal helper only —
 * `external_ref.provider` is a free `string` (Phase 2a, TD-2026-06-13-768) so
 * the schema is provider-agnostic-READY. 'github' is the only kind with a
 * registered SyncProvider; the rest remain valid inert anchors with no provider.
 */
export type ExternalRefKind = 'github' | 'session' | 'symphony' | 'orchestration' | 'url';

/**
 * External anchor for a task (Phase 2a: generalized from the closed
 * `{ kind, ref }` to a provider-agnostic shape). `provider` is a free string:
 * a registered SyncProvider id ('github') OR an inert anchor kind
 * ('session'/'symphony'/'orchestration'/'url') with no provider. `url` and
 * `syncedAt` are populated by a provider `push`/link; absent for local anchors.
 */
export interface ExternalRef {
  provider: string;
  ref: string;
  url?: string;
  syncedAt?: string;
}

/**
 * v7.0 LEANER SCOPE: 4 states only. `claimed`/`blocked` are fast-follow
 * (justified only by Symphony peer-claims, which don't exist yet).
 */
export type TaskStatus = 'open' | 'in-progress' | 'done' | 'shelved';

export interface Task {
  id: string; // immutable
  blurb: string;
  priority: 'high' | 'medium' | 'low';
  status: TaskStatus;
  tags: string[];
  created: string; // immutable

  // ── DAG (v7 Spine) ──
  claimant?: Claimant;
  parentTaskId?: string;
  dependsOn?: string[];
  stage?: number;

  /**
   * Classification family (feature|bugfix|refactor|design|…) derived from the
   * blurb. NOT persisted to the YAML store — attached at read time by the web
   * route so the calibration grid (archetype×taskType) can map a cell back to
   * the board. The column key for this task's learned estimate.
   */
  taskType?: string;

  // ── Lifecycle stamps ──
  started_at?: string; // stamped on entering 'in-progress'
  completed?: string;
  shelved?: string;
  /** Loid's idempotency stamp (learning settled). Written by §2 settlement. */
  settledAt?: string;
  /**
   * §2 reaper crash markers. `crashed` is an internal settle-state, NOT a
   * TaskStatus value (v7.0 statuses stay `open|in-progress|done|shelved`). The
   * reaper stamps these alongside a real terminal `status:'shelved'` so the node
   * is terminal-in-index AND identifiable as a crash. `isTerminal`/`settledAs`
   * read `crashed_at` to distinguish a reaped crash from a deliberate shelve.
   */
  crashed_at?: string;
  crash_reason?: string;
  /** §2 orphan marker: parentTaskId set but parent failed to load; child self-settled. */
  orphaned?: boolean;

  /**
   * Cid-owned blocking reason (v7 §3 captain board `advance`). v7.0 has no
   * `blocked` status, so a blocked node is recorded as `blocked_on` (the reason)
   * with its live `status` left untouched. Written ONLY by Cid; cleared when the
   * block resolves. Not a status — purely a present-tense annotation Cid owns.
   */
  blocked_on?: string;

  // ── References ──
  external_ref?: ExternalRef; // renamed from orphan session_link
  related_lore?: string[];
  /** @deprecated alias-shimmed to external_ref on load */
  session_link?: string;
  /** @deprecated alias for related_lore — still consumed at tasks.ts:53,135 */
  related_assessments?: string[];
}

/** `'active'` is a meta-status meaning open ∪ in-progress (shelved/done excluded). */
export type TaskFilterStatus = 'open' | 'in-progress' | 'done' | 'shelved' | 'active' | 'all';

export interface TaskFilter {
  status?: TaskFilterStatus;
  priority?: 'high' | 'medium' | 'low';
  tag?: string;
  limit?: number;
  /**
   * Filter to tasks owned by a claimant (the data prerequisite for the agent
   * claimant-inbox and human swim-lanes — the Task carries `claimant`, but the
   * filter could not key on it). Matches by `ref`; if `kind` is also given it
   * narrows further (refs can collide across kinds — e.g. a human and an
   * archetype both reffed "forge"). Exact-match, no normalization.
   */
  claimant?: { kind?: ClaimantKind; ref: string };
}

export interface TaskIndex {
  version: string;
  total: number;
  open: number;
  in_progress: number;
  done: number;
  shelved: number;
  /** Task-ids with no parentTaskId (DAG roots). */
  roots: string[];
  last_updated: string;
}

// ── Normalization (read-side lazy-healing shim) ───────────

/**
 * Heal legacy YAML on load (mutates and returns the same object; files heal
 * lazily — the rewritten value persists on the next `updateTask`):
 *
 *   1. `session_link` → `external_ref` (orphan-field rename, v7 Spine).
 *   2. `external_ref.kind` → `external_ref.provider` (Phase 2a generalization,
 *      TD-2026-06-13-768). 1:1 value carry-over ('github'→'github', etc.);
 *      `kind` is deleted. Old YAML loads unchanged and heals on next write.
 */
export function normalizeTask(raw: Task): Task {
  if (raw && raw.session_link && !raw.external_ref) {
    const ref = raw.session_link;
    const lower = ref.toLowerCase();
    let provider: string;
    if (lower.includes('github')) provider = 'github';
    else if (lower.includes('session')) provider = 'session';
    else provider = 'url';
    raw.external_ref = { provider, ref };
    delete raw.session_link;
  }
  // Phase 2a: heal the closed `kind` discriminator into the agnostic `provider`.
  const ext = raw?.external_ref as (ExternalRef & { kind?: string }) | undefined;
  if (ext && ext.kind !== undefined && ext.provider === undefined) {
    ext.provider = ext.kind;
    delete ext.kind;
  }
  return raw;
}

// ── ID generation ─────────────────────────────────────────

export function generateTaskId(rootDir: string, dateStr: string): string {
  const datePath = path.join(rootDir, TASKS_ROOT, ENTRIES_DIR, dateStr);

  if (!fs.existsSync(datePath)) {
    return `T-${dateStr}-001`;
  }

  const existing = fs.readdirSync(datePath)
    .filter(f => f.startsWith('T-') && f.endsWith('.yaml'))
    .map(f => {
      const match = f.match(/T-\d{4}-\d{2}-\d{2}-(\d+)\.yaml/);
      return match ? parseInt(match[1], 10) : 0;
    });

  const next = existing.length > 0 ? Math.max(...existing) + 1 : 1;
  return `T-${dateStr}-${String(next).padStart(3, '0')}`;
}

// ── Status state-machine ──────────────────────────────────

/**
 * Transition table:
 *   open        → in-progress | done | shelved
 *   in-progress → done | open | shelved
 *   shelved     → open
 *   done        → open   (REOPEN — added for symmetric two-way GitHub sync)
 *
 * `done` is no longer strictly terminal: a `done → open` REOPEN is legal so a
 * GitHub issue reopened by a teammate can drive the local task back to open
 * (and so a mistakenly-completed task can be reopened). Reopening clears the
 * settlement/completion stamps (see `updateTask`) so the learning loop can
 * re-settle on the next completion. `done → in-progress`/`shelved` stay illegal
 * (reopen lands in `open`, then follows the normal machine).
 *
 * Returns true if the transition is legal. A no-op (from === to) is legal.
 */
export function assertTransition(from: TaskStatus, to: TaskStatus): boolean {
  if (from === to) return true;
  const allowed: Record<TaskStatus, TaskStatus[]> = {
    'open': ['in-progress', 'done', 'shelved'],
    'in-progress': ['done', 'open', 'shelved'],
    'shelved': ['open'],
    'done': ['open'],
  };
  return (allowed[from] ?? []).includes(to);
}

// ── Read operations ───────────────────────────────────────

const PRIORITY_ORDER: Record<string, number> = { high: 0, medium: 1, low: 2 };

const ACTIVE_STATUSES: TaskStatus[] = ['open', 'in-progress'];

function matchesStatus(task: Task, filterStatus: TaskFilterStatus): boolean {
  if (filterStatus === 'all') return true;
  if (filterStatus === 'active') return ACTIVE_STATUSES.includes(task.status);
  return task.status === filterStatus;
}

/**
 * Resolve a task's effective creation timestamp for recency sort. Guards against
 * a missing/malformed `created` by falling back to the date embedded in the
 * `T-YYYY-MM-DD-NNN` id, then to epoch 0.
 */
function createdTime(task: Task): number {
  const t = task.created ? new Date(task.created).getTime() : NaN;
  if (!Number.isNaN(t)) return t;
  const m = task.id?.match(/^T-(\d{4}-\d{2}-\d{2})-/);
  if (m) {
    const fromId = new Date(m[1]).getTime();
    if (!Number.isNaN(fromId)) return fromId;
  }
  return 0;
}

function applyFilter(tasks: Task[], filter: TaskFilter): Task[] {
  let result = tasks;

  if (filter.status && filter.status !== 'all') {
    result = result.filter(t => matchesStatus(t, filter.status!));
  }
  if (filter.priority) {
    result = result.filter(t => t.priority === filter.priority);
  }
  if (filter.tag) {
    result = result.filter(t => t.tags.includes(filter.tag!));
  }
  if (filter.claimant) {
    const { kind, ref } = filter.claimant;
    result = result.filter(t =>
      t.claimant != null &&
      t.claimant.ref === ref &&
      (kind === undefined || t.claimant.kind === kind),
    );
  }

  result.sort((a, b) => {
    const priDiff = (PRIORITY_ORDER[a.priority] ?? 1) - (PRIORITY_ORDER[b.priority] ?? 1);
    if (priDiff !== 0) return priDiff;
    return createdTime(b) - createdTime(a);
  });

  if (filter.limit) {
    result = result.slice(0, filter.limit);
  }

  return result;
}

export async function loadTasks(rootDir: string, filter?: TaskFilter): Promise<Task[]> {
  const entriesPath = path.join(rootDir, TASKS_ROOT, ENTRIES_DIR);
  if (!fs.existsSync(entriesPath)) return [];

  const effectiveFilter: TaskFilter = { status: 'open', limit: 20, ...filter };
  const tasks: Task[] = [];

  const dateDirs = fs.readdirSync(entriesPath)
    .filter(d => /^\d{4}-\d{2}-\d{2}$/.test(d))
    .sort()
    .reverse();

  for (const dateDir of dateDirs) {
    const dirPath = path.join(entriesPath, dateDir);
    const files = fs.readdirSync(dirPath).filter(f => f.endsWith('.yaml')).sort();

    for (const file of files) {
      try {
        const content = fs.readFileSync(path.join(dirPath, file), 'utf8');
        const task = normalizeTask(yaml.load(content) as Task);
        tasks.push(task);
      } catch {
        // Skip malformed files
      }
    }
  }

  return applyFilter(tasks, effectiveFilter);
}

/**
 * The claimant's inbox: every task owned by a claimant, priority-ranked. The
 * convenience over `loadTasks({ claimant })` is inbox-appropriate defaults —
 * `active` (open ∪ in-progress, excluding done/shelved) and a generous limit,
 * versus loadTasks' top-20 `open`-only. The data spine for both the agent
 * claimant-inbox and the human swim-lanes (renaissance step 1).
 */
export async function tasksForClaimant(
  rootDir: string,
  claimant: { kind?: ClaimantKind; ref: string },
  opts?: { status?: TaskFilterStatus; limit?: number },
): Promise<Task[]> {
  return loadTasks(rootDir, {
    claimant,
    status: opts?.status ?? 'active',
    limit: opts?.limit ?? 200,
  });
}

/**
 * True when a task id may be joined into a file path: letters, digits, `-`
 * and `_` only (no separator, no dot, so no `..`). Any other id is only
 * compared against stored ids.
 */
export function isPathSafeTaskId(id: string): boolean {
  return isSafeId(id);
}

export async function loadTask(rootDir: string, taskId: string): Promise<Task | null> {
  // The direct lookup joins the id into a file path: only for a path-safe id.
  const dateMatch = isPathSafeTaskId(taskId) ? taskId.match(/^T-(\d{4}-\d{2}-\d{2})-/) : null;
  if (dateMatch) {
    const filePath = path.join(rootDir, TASKS_ROOT, ENTRIES_DIR, dateMatch[1], `${taskId}.yaml`);
    if (fs.existsSync(filePath)) {
      try {
        return normalizeTask(yaml.load(fs.readFileSync(filePath, 'utf8')) as Task);
      } catch {
        return null;
      }
    }
  }

  // Fallback scan
  const tasks = await loadTasks(rootDir, { status: 'all', limit: 9999 });
  return tasks.find(t => t.id === taskId) || null;
}

// ── DAG integrity (Cid-owned, advise-only) ────────────────

/**
 * A structural defect in the task graph. `assertTransition` validates STATUS but
 * nothing validates the GRAPH — a cyclic/dangling subtree never settles and the
 * learning loop never closes on it. Cid surfaces these at board-assemble as
 * advise-only warnings (TD-2026-06-14-467); they never auto-edit or hard-block.
 */
export interface DagViolation {
  kind: 'self-parent' | 'dangling-parent' | 'dangling-dependency' | 'cycle';
  taskId: string;
  /** The offending reference (parent id, dep id) or the cycle path, for the message. */
  detail: string;
}

/**
 * Validate the task DAG for structural defects: self-parent, dangling
 * parentTaskId / dependsOn (a ref pointing at a task that doesn't exist in the
 * set), and cycles (following parentTaskId AND dependsOn edges). Pure read —
 * returns the violation list, never mutates. Cycle detection is an iterative DFS
 * with a recursion stack; each distinct cycle is reported once against its
 * entry node.
 */
export function validateTaskDag(tasks: Task[]): DagViolation[] {
  const violations: DagViolation[] = [];
  const byId = new Map<string, Task>();
  for (const t of tasks) if (t.id) byId.set(t.id, t);

  // ── Self-parent + dangling refs ──
  for (const t of tasks) {
    if (!t.id) continue;
    if (t.parentTaskId === t.id) {
      violations.push({ kind: 'self-parent', taskId: t.id, detail: t.id });
    } else if (t.parentTaskId && !byId.has(t.parentTaskId)) {
      violations.push({ kind: 'dangling-parent', taskId: t.id, detail: t.parentTaskId });
    }
    for (const dep of t.dependsOn ?? []) {
      if (dep === t.id) {
        violations.push({ kind: 'self-parent', taskId: t.id, detail: `dependsOn:${dep}` });
      } else if (!byId.has(dep)) {
        violations.push({ kind: 'dangling-dependency', taskId: t.id, detail: dep });
      }
    }
  }

  // ── Cycle detection over parentTaskId ∪ dependsOn edges (DFS, color marks) ──
  const WHITE = 0, GRAY = 1, BLACK = 2;
  const color = new Map<string, number>();
  for (const id of byId.keys()) color.set(id, WHITE);

  const edgesOf = (t: Task): string[] => {
    const out: string[] = [];
    if (t.parentTaskId && t.parentTaskId !== t.id && byId.has(t.parentTaskId)) out.push(t.parentTaskId);
    for (const dep of t.dependsOn ?? []) if (dep !== t.id && byId.has(dep)) out.push(dep);
    return out;
  };

  const reported = new Set<string>();
  for (const startId of byId.keys()) {
    if (color.get(startId) !== WHITE) continue;
    // Iterative DFS carrying the active path so a back-edge yields the cycle.
    const stack: Array<{ id: string; path: string[] }> = [{ id: startId, path: [startId] }];
    const onStack = new Set<string>();
    while (stack.length) {
      const top = stack[stack.length - 1];
      if (color.get(top.id) === WHITE) {
        color.set(top.id, GRAY);
        onStack.add(top.id);
      }
      let descended = false;
      for (const next of edgesOf(byId.get(top.id)!)) {
        if (color.get(next) === GRAY) {
          // Back-edge → cycle. Report once per cycle (keyed by its sorted members).
          const cycleStart = top.path.indexOf(next);
          const cyclePath = cycleStart >= 0 ? top.path.slice(cycleStart).concat(next) : [top.id, next];
          const key = [...cyclePath].sort().join('|');
          if (!reported.has(key)) {
            reported.add(key);
            violations.push({ kind: 'cycle', taskId: next, detail: cyclePath.join(' → ') });
          }
        } else if (color.get(next) === WHITE) {
          stack.push({ id: next, path: [...top.path, next] });
          descended = true;
          break;
        }
      }
      if (!descended) {
        color.set(top.id, BLACK);
        onStack.delete(top.id);
        stack.pop();
      }
    }
  }

  return violations;
}

// ── Write operations ──────────────────────────────────────

export async function createTask(
  rootDir: string,
  task: {
    blurb: string;
    priority?: string;
    tags?: string[];
    session_link?: string;
    related_lore?: string[];
    claimant?: Claimant;
    parentTaskId?: string;
    dependsOn?: string[];
    stage?: number;
    external_ref?: ExternalRef;
  },
): Promise<string> {
  const now = new Date();
  const dateStr = now.toISOString().slice(0, 10);
  const datePath = path.join(rootDir, TASKS_ROOT, ENTRIES_DIR, dateStr);
  safeMkdirAt(datePath, { root: rootDir });

  const id = generateTaskId(rootDir, dateStr);

  const entry: Task = {
    id,
    blurb: task.blurb,
    priority: (task.priority as Task['priority']) || 'medium',
    status: 'open',
    tags: task.tags || [],
    created: now.toISOString(),
    related_lore: task.related_lore,
    claimant: task.claimant,
    parentTaskId: task.parentTaskId,
    dependsOn: task.dependsOn,
    stage: task.stage,
    external_ref: task.external_ref,
    session_link: task.session_link,
  };

  // Heal a legacy session_link into external_ref at creation time too.
  normalizeTask(entry);
  stampProvenance(entry, 'task');

  writeStateFile(path.join(datePath, `${id}.yaml`), yaml.dump(pruneUndefined(entry), { lineWidth: -1, noRefs: true }), { root: rootDir });
  await rebuildTaskIndex(rootDir);
  return id;
}

export async function updateTask(rootDir: string, taskId: string, partial: Partial<Task>): Promise<boolean> {
  const task = await loadTask(rootDir, taskId);
  if (!task) return false;

  const dateStr = task.created.slice(0, 10);
  if (!isPathSafeTaskId(taskId) || !/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return false;
  if (!isSafeId(taskId)) return false;
  const taskPath = path.join(rootDir, TASKS_ROOT, ENTRIES_DIR, dateStr, `${taskId}.yaml`);
  if (!fs.existsSync(taskPath)) return false;

  const { id: _id, created: _created, ...safePartial } = partial;

  // Enforce the status state-machine on a status change. An illegal transition
  // returns the same failure shape as not-found (false), it does not throw.
  if (safePartial.status !== undefined && safePartial.status !== task.status) {
    if (!assertTransition(task.status, safePartial.status)) {
      log.component('#task-loader').warn('Illegal task status transition rejected', {
        taskId, from: task.status, to: safePartial.status,
      });
      return false;
    }
    // Stamp started_at when entering in-progress for the first time.
    if (safePartial.status === 'in-progress' && !task.started_at && safePartial.started_at === undefined) {
      safePartial.started_at = new Date().toISOString();
    }
    // REOPEN (done → open): a re-opened task is active again, so clear the
    // terminal/settlement stamps it carried — `completed`, the learning
    // `settledAt`, and any reaper crash markers — so the learning loop can
    // re-settle cleanly the next time it completes. (Symmetric two-way sync.)
    if (task.status === 'done' && safePartial.status === 'open') {
      safePartial.completed = undefined;
      safePartial.settledAt = undefined;
      safePartial.crashed_at = undefined;
      safePartial.crash_reason = undefined;
    }
  }

  const updated: Task = { ...task, ...safePartial };

  writeStateFile(taskPath, yaml.dump(pruneUndefined(updated), { lineWidth: -1, noRefs: true }), { root: rootDir });
  await rebuildTaskIndex(rootDir);

  // §2: settlement trigger. When a task reaches terminal AND has a parent, check
  // whether the parent's whole sibling-set is now terminal and, if so, settle it
  // (a work log entry and `settledAt`; no learning stage since 9.0).
  // Gated INSIDE updateTask (the real chokepoint) so completeTask, shelveTask, and
  // direct status sets all trigger without drifting. Best-effort: a settlement
  // failure must NEVER break this write — log and continue.
  //
  // Lazy/dynamic import breaks the task-settlement ⇄ task-loader cycle at
  // module-eval time.
  //
  // T-2026-06-13-004: the trigger is now decoupled from the parentTaskId gate.
  // A parented task settles through its parent DAG (settleParentIfComplete); a
  // STANDALONE/root task — the common case that previously fired NOTHING — runs
  // its own leaf-level learning pass (settleLeafTask). The two are mutually
  // exclusive (parented vs parentless) so a single completion never double-fires
  // the chain.
  if (isTerminalStatus(updated.status)) {
    try {
      if (updated.parentTaskId) {
        const { settleParentIfComplete } = await import('./task-settlement.js');
        await settleParentIfComplete(rootDir, updated.parentTaskId, updated.id);
      } else {
        const { settleLeafTask } = await import('./task-settlement.js');
        await settleLeafTask(rootDir, updated);
      }
    } catch (err) {
      log.component('#task-loader').warn('Settlement after updateTask failed (non-fatal)', {
        taskId, parentTaskId: updated.parentTaskId,
        error: err instanceof Error ? err.message : String(err),
      });
    }
  }

  // T-008 (Cid present-tense, TD-2026-06-14-467): blocked_on AUTO-CLEAR. When
  // THIS task goes terminal, any task that was blocked AND depends on it may now
  // be unblocked — clear blocked_on on a dependent once ALL of its dependsOn are
  // terminal. Conservative: only clears when there's a real structural dep edge
  // to the just-finished task (a blocked_on set for a non-dependency reason is
  // left for a human/Cid to clear). Gated on the terminal transition so it can't
  // recurse (clearing a dependent leaves its status non-terminal). Best-effort.
  if (isTerminalStatus(updated.status)) {
    try {
      const peers = await loadTasks(rootDir, { status: 'all', limit: 9999 });
      const byId = new Map(peers.map(p => [p.id, p]));
      for (const dep of peers) {
        if (!dep.blocked_on) continue;
        if (!dep.dependsOn?.includes(updated.id)) continue;
        const allDepsTerminal = (dep.dependsOn ?? []).every(d => {
          const t = byId.get(d);
          return t != null && isTerminalStatus(t.status);
        });
        if (allDepsTerminal) {
          await updateTask(rootDir, dep.id, { blocked_on: undefined });
          log.component('#task-loader').info('Auto-cleared blocked_on (all deps terminal)', {
            taskId: dep.id, resolvedBy: updated.id,
          });
        }
      }
    } catch (err) {
      log.component('#task-loader').warn('blocked_on auto-clear failed (non-fatal)', {
        taskId, error: err instanceof Error ? err.message : String(err),
      });
    }
  }

  return true;
}

/**
 * §2 terminal predicate for the loader hook gate. v7.0 terminal statuses are
 * `done`/`shelved` (a reaper crash is recorded as `shelved` + `crashed_at`).
 * Kept here as a local mirror so the loader does not statically import
 * task-settlement (which would re-introduce the import cycle).
 */
function isTerminalStatus(status: TaskStatus): boolean {
  return status === 'done' || status === 'shelved';
}

export async function completeTask(rootDir: string, taskId: string): Promise<boolean> {
  return updateTask(rootDir, taskId, { status: 'done', completed: new Date().toISOString() });
}

export async function shelveTask(rootDir: string, taskId: string): Promise<boolean> {
  return updateTask(rootDir, taskId, { status: 'shelved', shelved: new Date().toISOString() });
}

// ── Index ─────────────────────────────────────────────────

export async function rebuildTaskIndex(rootDir: string): Promise<TaskIndex> {
  const entriesPath = path.join(rootDir, TASKS_ROOT, ENTRIES_DIR);
  const tasksRootPath = path.join(rootDir, TASKS_ROOT);

  let total = 0, open = 0, inProgress = 0, done = 0, shelved = 0;
  const roots: string[] = [];

  if (fs.existsSync(entriesPath)) {
    const dateDirs = fs.readdirSync(entriesPath).filter(d => /^\d{4}-\d{2}-\d{2}$/.test(d));
    for (const dateDir of dateDirs) {
      const dirPath = path.join(entriesPath, dateDir);
      const files = fs.readdirSync(dirPath).filter(f => f.endsWith('.yaml'));
      for (const file of files) {
        try {
          const task = normalizeTask(yaml.load(fs.readFileSync(path.join(dirPath, file), 'utf8')) as Task);
          total++;
          if (task.status === 'open') open++;
          else if (task.status === 'in-progress') inProgress++;
          else if (task.status === 'done') done++;
          else if (task.status === 'shelved') shelved++;
          if (!task.parentTaskId && task.id) roots.push(task.id);
        } catch {
          // Skip malformed
        }
      }
    }
  }

  const index: TaskIndex = {
    version: '1.1',
    total,
    open,
    in_progress: inProgress,
    done,
    shelved,
    roots,
    last_updated: new Date().toISOString(),
  };
  safeMkdirAt(tasksRootPath, { root: rootDir });
  writeStateFile(path.join(tasksRootPath, INDEX_FILE), yaml.dump(index, { lineWidth: -1, noRefs: true }), { root: rootDir });
  return index;
}

// ── Helpers ───────────────────────────────────────────────

/** Strip undefined-valued keys so emitted YAML stays clean (old behavior parity). */
function pruneUndefined<T extends object>(obj: T): Partial<T> {
  const out: Partial<T> = {};
  for (const key of Object.keys(obj) as Array<keyof T>) {
    if (obj[key] !== undefined) out[key] = obj[key];
  }
  return out;
}
