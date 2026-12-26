/**
 * #migrate-state — the records `paradigm migrate` keeps, readable from both
 * the CLI and the MCP server (paradigm-mcp must not import the CLI, so the
 * readers live here and the CLI imports them).
 *
 *   <root>/.paradigm/migrate.yaml      committed: the CLI version the root was
 *                                      last migrated with, the applied step
 *                                      ids, template install hashes, and the
 *                                      worklist items steps emitted.
 *   <root>/.paradigm/.migrate-status   gitignored cache: how many steps the
 *                                      installed CLI has pending here. Line 1
 *                                      is `<cli version> <pending> <migrated
 *                                      with> <path of the CLI's package.json>`
 *                                      (read by the SessionStart hook with
 *                                      shell builtins); each later line is one
 *                                      pending step id.
 *
 * `<root>` is a project root, or the user's home folder for home-scope steps.
 * Everything here is read-only except writeMigrateStatusCache.
 */
import * as fs from 'fs';
import * as path from 'path';
import * as yaml from 'js-yaml';
import { aggregateFromDirectory } from '@a-company/premise-core';
import { ledgerReport } from './ledger-report.js';
import { computeWorkMap } from './work-map-store.js';
import { atomicWrite } from './safe-write.js';
import { readProjectText } from '@a-company/purpose-core';

export interface MigrateWorklistItem {
  id: string;
  kind: string;
  target: string;
  why: string;
  role?: string;
  file?: string;
  step: string;
  derived?: boolean;
}

export interface MigrateStateFile {
  version: string;
  cliVersion: string;
  lastMigrated: string;
  /** Set when init or shift created the project with this version: it started current (#migrate-created). */
  created?: { cliVersion: string; at: string };
  applied: { id: string; appliedAt: string; cliVersion: string; notNeeded?: boolean }[];
  templates?: Record<string, string>;
  worklist?: MigrateWorklistItem[];
}

export const MIGRATE_STATE_FILE = 'migrate.yaml';
export const MIGRATE_STATUS_CACHE = '.migrate-status';

/** Load `<root>/.paradigm/migrate.yaml`; null when absent or unreadable. */
/** A migrate.yaml larger than this was not written by Paradigm: it is not read. */
export const MIGRATE_STATE_MAX = 2 * 1024 * 1024;

/**
 * Why `<root>/.paradigm/migrate.yaml` is there and cannot be used, or null
 * when it is absent (a first run) or reads as a mapping. A run must tell the
 * two apart (Judge N3): a state file that cannot be read is not "never
 * migrated", and treating it so would run every step again and then replace
 * the file. Refused: a symbolic link, something that is not a regular file,
 * a file over MIGRATE_STATE_MAX, one that cannot be read, and one that does
 * not parse as a YAML mapping.
 */
export function migrationStateProblem(rootDir: string): string | null {
  const p = path.join(rootDir, '.paradigm', MIGRATE_STATE_FILE);
  let st: fs.Stats;
  try {
    st = fs.lstatSync(p);
  } catch (err) {
    return (err as NodeJS.ErrnoException).code === 'ENOENT' || (err as NodeJS.ErrnoException).code === 'ENOTDIR'
      ? null
      : '.paradigm/migrate.yaml cannot be read, so what was already migrated is unknown: nothing was run';
  }
  if (st.isSymbolicLink()) return '.paradigm/migrate.yaml is a symbolic link: it is not read or written through, and nothing was run';
  if (!st.isFile()) return '.paradigm/migrate.yaml is not a regular file: nothing was run';
  if (st.size > MIGRATE_STATE_MAX) return `.paradigm/migrate.yaml is ${Math.round(st.size / 1024)} KB, over the ${MIGRATE_STATE_MAX / 1024} KB a migration reads: nothing was run`;
  let value: unknown;
  try {
    value = yaml.load(readProjectText(p, rootDir, { maxBytes: MIGRATE_STATE_MAX }));
  } catch {
    return '.paradigm/migrate.yaml cannot be read as YAML, so what was already migrated is unknown: nothing was run. Repair the file or restore it from git';
  }
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return '.paradigm/migrate.yaml is not a YAML mapping, so what was already migrated is unknown: nothing was run. Repair the file or restore it from git';
  }
  return null;
}

export function loadMigrationState(rootDir: string): MigrateStateFile | null {
  const p = path.join(rootDir, '.paradigm', MIGRATE_STATE_FILE);
  try {
    const st = fs.lstatSync(p);
    // A link is never read as the state file; neither is a file too large to be one.
    if (!st.isFile() || st.size > MIGRATE_STATE_MAX) return null;
    const state = yaml.load(readProjectText(p, rootDir, { maxBytes: MIGRATE_STATE_MAX })) as MigrateStateFile | null;
    if (!state || typeof state !== 'object' || Array.isArray(state)) return null;
    if (!Array.isArray(state.applied)) state.applied = [];
    return state;
  } catch {
    return null;
  }
}

function cleanItem(raw: unknown): MigrateWorklistItem | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  if (typeof r.step !== 'string' || typeof r.kind !== 'string' || typeof r.target !== 'string') return null;
  return {
    step: r.step,
    kind: r.kind,
    id: typeof r.id === 'string' && r.id ? r.id : `${r.kind}:${r.target}`,
    target: r.target,
    why: typeof r.why === 'string' ? r.why : '',
    ...(typeof r.role === 'string' ? { role: r.role } : {}),
    ...(typeof r.file === 'string' ? { file: r.file } : {}),
  };
}

/** Sorted by kind, target, id, step: two runs over one tree give the same order. */
export function sortWorklist<T extends MigrateWorklistItem>(items: readonly T[]): T[] {
  const key = (i: MigrateWorklistItem) => `${i.kind}\u0000${i.target}\u0000${i.id}\u0000${i.step}`;
  return [...items].sort((a, b) => (key(a) < key(b) ? -1 : key(a) > key(b) ? 1 : 0));
}

/** The worklist items steps emitted, as stored (not filtered by stillNeeded: only the CLI has the steps). */
export function storedWorklist(state: MigrateStateFile | null): MigrateWorklistItem[] {
  const list = Array.isArray(state?.worklist) ? state.worklist : [];
  return sortWorklist(list.map(cleanItem).filter((i): i is MigrateWorklistItem => i !== null));
}

export function countByKind(items: readonly { kind: string }[]): Record<string, number> {
  const out: Record<string, number> = {};
  for (const i of items) out[i.kind] = (out[i.kind] ?? 0) + 1;
  return Object.fromEntries(Object.entries(out).sort(([a], [b]) => (a < b ? -1 : 1)));
}

export const DESCRIPTION_OVER_SIZE = 'description-over-size';

/**
 * Derived worklist items: components whose description is over the size the
 * ledger warns at (#ledger-report, 8.5). Computed, never stored.
 */
export async function descriptionOverSizeItems(rootDir: string): Promise<MigrateWorklistItem[]> {
  const report = await ledgerReport(rootDir);
  return report.descriptions.over.map((d) => {
    const target = d.symbol.startsWith('#') ? d.symbol : `#${d.symbol}`;
    return {
      step: DESCRIPTION_OVER_SIZE,
      derived: true,
      id: `${DESCRIPTION_OVER_SIZE}:${target}`,
      kind: DESCRIPTION_OVER_SIZE,
      target,
      why: `${d.chars} characters, over ${report.descriptions.threshold}. Cut it to what the next editor needs; move history to lore.`,
      file: d.purposeFile,
    };
  });
}

/** The step id the work map's derived worklist kinds are listed under. */
export const WORK_MAP_WORKLIST = 'work-map';

/**
 * Derived worklist items read from the work map (#work-map, 9.0):
 * `flow-no-situation`, `refusal-no-gate`, `tag-invalid`, `prune-candidate`
 * and `file-no-owner` (one per folder). The map is built in memory from the
 * tree as it is, so an item is gone as soon as its cause is; nothing is
 * written and `.paradigm/map.json` is not read. A prune candidate is a file
 * for a person to judge: nothing acts on it.
 */
export async function workMapWorklistItems(rootDir: string): Promise<MigrateWorklistItem[]> {
  const root = path.resolve(rootDir);
  const aggregation = await aggregateFromDirectory(root);
  const map = computeWorkMap({ rootDir: root, aggregation });
  return map.worklist.map((item) => ({ ...item, step: WORK_MAP_WORKLIST, derived: true }));
}

/** Every derived item this package can compute without the CLI's step registry. A source that fails contributes none. */
export async function derivedWorklistItems(rootDir: string): Promise<MigrateWorklistItem[]> {
  const out: MigrateWorklistItem[] = [];
  for (const derive of [descriptionOverSizeItems, workMapWorklistItems]) {
    try { out.push(...(await derive(rootDir))); } catch { /* no index to measure: none */ }
  }
  return out;
}

export interface MigrateStatusCache {
  cliVersion: string;
  pending: number;
  /** The version in migrate.yaml when the cache was written; `never` on a first run. */
  migratedWith: string;
  /** The package.json of the CLI that wrote it: the hook compares its version to cliVersion. */
  cliPackageJson: string;
  pendingSteps: string[];
}

export function migrateStatusCachePath(rootDir: string): string {
  return path.join(rootDir, '.paradigm', MIGRATE_STATUS_CACHE);
}

const SAFE_VERSION = /^[0-9A-Za-z.+-]{1,40}$/;

export function readMigrateStatusCache(rootDir: string): MigrateStatusCache | null {
  let text: string;
  try { text = fs.readFileSync(migrateStatusCachePath(rootDir), 'utf8'); } catch { return null; }
  const [first, ...rest] = text.split('\n');
  const m = /^(\S+) (\d+) (\S+) (.+)$/.exec(first ?? '');
  if (!m || !SAFE_VERSION.test(m[1]) || !SAFE_VERSION.test(m[3])) return null;
  return {
    cliVersion: m[1],
    pending: Number.parseInt(m[2], 10),
    migratedWith: m[3],
    cliPackageJson: m[4],
    pendingSteps: rest.map((l) => l.trim()).filter((l) => /^[a-z0-9][a-z0-9.-]*$/i.test(l)),
  };
}

/** Write the cache (a gitignored session-marker file). Never throws. */
export function writeMigrateStatusCache(rootDir: string, cache: MigrateStatusCache): void {
  try {
    if (!fs.existsSync(path.join(rootDir, '.paradigm'))) return;
    const head = `${cache.cliVersion} ${cache.pending} ${cache.migratedWith || 'never'} ${cache.cliPackageJson}`;
    // Started detached at SessionStart in whatever folder was opened: #safe-write refuses a symbolic link at `.paradigm` or at the file.
    atomicWrite(rootDir, `.paradigm/${MIGRATE_STATUS_CACHE}`, `${[head, ...cache.pendingSteps].join('\n')}\n`);
  } catch {
    /* a cache: the hook asks again next session */
  }
}

/** The one line the SessionStart hook and doctor show (at most 160 characters). */
export function behindLine(cliVersion: string, migratedWith: string | null, pending: number): string {
  const last = migratedWith ? `was last migrated with ${migratedWith}` : 'has never been migrated';
  return `Paradigm ${cliVersion} is installed; this project ${last} (${pending} step${pending === 1 ? '' : 's'} pending). Run: paradigm migrate --dry-run`.slice(0, 160);
}

export interface MigrateStatus {
  root: string;
  /** The version of the code answering (the MCP server's package). */
  version: string;
  migratedWith: string | null;
  lastMigrated: string | null;
  /** Pending step count for `version`; null when no run of this version has measured it yet. */
  pending: number | null;
  pendingSteps: string[];
  /** Why `pending` is null, with the command that measures it. */
  pendingNote?: string;
  worklist: { total: number; byKind: Record<string, number>; stored: number; derived: number };
  line?: string;
}

/**
 * Read-only status for one project, from the records alone: no step runs, no
 * process starts, nothing is written. The pending count is what the installed
 * CLI last measured (the cache); the stored worklist is as recorded, plus the
 * derived items this package can compute.
 */
export async function readMigrateStatus(rootDir: string, version: string): Promise<MigrateStatus> {
  const state = loadMigrationState(rootDir);
  const cache = readMigrateStatusCache(rootDir);
  const stored = storedWorklist(state);
  const derived = await derivedWorklistItems(rootDir);
  const fresh = cache !== null && cache.cliVersion === version;
  const pending = fresh ? cache.pending : null;
  return {
    root: rootDir,
    version,
    migratedWith: state?.cliVersion ?? null,
    lastMigrated: state?.lastMigrated ?? null,
    pending,
    pendingSteps: fresh ? cache.pendingSteps : [],
    ...(fresh ? {} : { pendingNote: `Not measured for ${version} yet. Run \`paradigm migrate --dry-run\` to list pending steps (it writes nothing).` }),
    worklist: { total: stored.length + derived.length, byKind: countByKind([...stored, ...derived]), stored: stored.length, derived: derived.length },
    ...(pending ? { line: behindLine(version, state?.cliVersion ?? null, pending) } : {}),
  };
}
