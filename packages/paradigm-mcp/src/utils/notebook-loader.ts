/**
 * Notebook Loader — CRUD for agent notebook entries
 *
 * Storage mirrors agent-loader pattern:
 *   ~/.paradigm/notebooks/{agent-id}/    (global, travels across projects)
 *   .paradigm/notebooks/{agent-id}/      (project-level)
 *
 * Each entry is a YAML file: nb-{concept}.yaml
 *
 * Scoped learning (TD-2026-10-28-820): the project dir is the 'repo' home and
 * the global dir the 'user' home. Loaders tag every entry with the home it was
 * read from; addNotebookEntry resolves the home (entry.home > scope arg) and
 * writes through the learning-stores resolver and its guard.
 */

import * as fs from 'fs';
import * as path from 'path';
import * as os from 'os';
import * as crypto from 'crypto';
import * as yaml from 'js-yaml';
import type { NotebookEntry, NotebookProvenance, NotebookScope } from '../types/notebooks.js';
import { assertHomePlacement, effectiveHome, hasRepoHome, isLearningHome, pathFor, type LearningHome } from './learning-stores.js';
import { stampProvenance } from './provenance.js';
import { DEFAULT_PRIOR, hasExternalOrigin, isExternalEntry, normalizeConcept, provenanceTier, rankNotebookEntries, TIER_FOUNDER } from './notebook-rank.js';
import { certEvidenceState } from '@a-company/premise-core';
import { readClassroomCertifications } from './field-failures.js';
import { getNotebookReferences, recordNotebookReference } from './session-work-log.js';
import { log } from './mcp-logger.js';

// Defined in notebook-rank.ts (a leaf module); re-exported so callers keep importing them from here.
export { DEFAULT_PRIOR, normalizeConcept };

// ────────────────────────────────────────────────────────
// Constants
// ────────────────────────────────────────────────────────

/**
 * The user-home notebook directory, resolved on every call. It must not be a
 * module constant: a test (or a staged host) that points HOME at a sandbox
 * after this module is imported would otherwise read and count the real
 * `~/.paradigm/notebooks`.
 */
function globalNotebooksDir(): string {
  return path.join(os.homedir(), '.paradigm', 'notebooks');
}
const PROJECT_NOTEBOOKS_DIR = '.paradigm/notebooks';
const NOTEBOOK_PREFIX = 'nb-';
const NOTEBOOK_EXT = '.yaml';

/** An agent id is joined into notebook paths, so it must be a plain slug (no separators, no dots). */
const AGENT_ID_RE = /^[a-z0-9][a-z0-9_-]*$/;
export function isSafeNotebookAgentId(agentId: unknown): agentId is string {
  return typeof agentId === 'string' && AGENT_ID_RE.test(agentId);
}

/** A notebook file is a regular file. A symlink could point a read, and a counter rewrite, at any YAML on disk. */
function isRegularFile(filePath: string): boolean {
  try {
    return fs.lstatSync(filePath).isFile();
  } catch {
    return false;
  }
}

// ────────────────────────────────────────────────────────
// Concept Normalization
// ────────────────────────────────────────────────────────

/**
 * Concepts that GROUP or LABEL an entry rather than NAME its topic — poor id-slug
 * sources. Any concept containing ':' (structured tags like `source:external`,
 * `tier:a`, `trust:provisional`) plus these bare grouping words are skipped when
 * choosing the id slug, so two distinct learnings filed under the same grouping
 * don't both derive `nb-{agent}-{grouping}`. They remain in `concepts` for
 * retrieval — only the slug source is affected. See T-2026-06-25-012.
 */
const NON_TOPICAL_CONCEPTS = new Set([
  'expedition', 'study-hall', 'challenger', 'external', 'provisional', 'certified', 'transferable',
]);

/** Lowercase → hyphenated slug, trimmed to 40 chars. */
function slugify(s: string): string {
  return (s || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40);
}

/**
 * Choose the concept that names the entry's TOPIC for the id slug: the first
 * normalized concept that is neither a structured tag (contains ':') nor a known
 * grouping word. Falls back to the first concept, then '' (caller uses context).
 */
export function pickSlugConcept(concepts: string[]): string {
  const normalized = (concepts || []).map(normalizeConcept).filter(Boolean);
  const topical = normalized.find(c => !c.includes(':') && !NON_TOPICAL_CONCEPTS.has(c));
  return topical || normalized[0] || '';
}

/**
 * Are an existing on-disk entry and an incoming one the SAME learning (→ overwrite,
 * honoring "latest measurement wins") or DISTINCT learnings that merely collided on
 * the concept slug (→ disambiguate, so neither is silently lost — T-2026-06-25-012)?
 *
 * Same iff they share a source lore id OR their snippets are byte-identical.
 * DISTINCT only when the source AND the content both differ — so re-promoting the
 * same concept (a new measurement, same or evolved wording from the same source,
 * or identical content from a different source) still updates ONE entry ("latest
 * measurement wins"), while two genuinely different claims sharing a slug split.
 */
function isSameLearning(
  existing: Pick<NotebookEntry, 'provenance' | 'snippet'>,
  incoming: { provenance?: NotebookProvenance; snippet: string },
): boolean {
  const a = existing.provenance?.loreEntryId;
  const b = incoming.provenance?.loreEntryId;
  if (a && b && a === b) return true;
  return (existing.snippet || '').trim() === (incoming.snippet || '').trim();
}

/** Short stable discriminator for a colliding-but-distinct entry's id. */
function learningDiscriminator(entry: { provenance?: NotebookProvenance; snippet: string }): string {
  const seed = entry.provenance?.loreEntryId || entry.snippet || '';
  return crypto.createHash('sha1').update(seed).digest('hex').slice(0, 6);
}

// ────────────────────────────────────────────────────────
// Read Operations
// ────────────────────────────────────────────────────────

/**
 * Load all notebook entries for an agent (global + project, deduplicated by id).
 */
export function loadNotebookEntries(
  agentId: string,
  rootDir: string,
  filter?: { concepts?: string[]; tags?: string[] }
): NotebookEntry[] {
  const { entries } = loadEntriesWithPaths(agentId, rootDir);
  const result = applyEntryFilter(Array.from(entries.values()), filter);
  // A hand-written or foraged entry can lack the counter; a missing one sorts as 0, never NaN.
  const applied = (e: NotebookEntry): number =>
    typeof e.appliedCount === 'number' && Number.isFinite(e.appliedCount) ? e.appliedCount : 0;
  return result.sort((x, y) => applied(y) - applied(x));
}

/**
 * Every entry an agent has (user home, then project overriding the same id,
 * except a founder-tier user-home entry, which is kept), plus the file each
 * one was read from. Counter and revision writes go to that
 * file: an entry's filename need not match the `id` inside it.
 */
function loadEntriesWithPaths(
  agentId: string,
  rootDir: string,
): { entries: Map<string, NotebookEntry>; paths: Map<string, string> } {
  const entries = new Map<string, NotebookEntry>();
  const paths = new Map<string, string>();
  if (!isSafeNotebookAgentId(agentId)) {
    log.component('#notebook-loader').warn('refused an agent id that is not a plain slug', { agentId: String(agentId).slice(0, 80) });
    return { entries, paths };
  }

  // Load global entries first
  const globalDir = path.join(globalNotebooksDir(), agentId);
  loadEntriesFromDir(globalDir, entries, 'user', 'global', paths);

  // Load project entries: a project entry overrides a user-home entry of the
  // same id, so a project can specialise a generic note. One exception (Aegis,
  // T-2026-12-21-004 item 4): a FOUNDER-tier user-home entry is never replaced.
  // That tier is minted only by the founder editing a file in their own home;
  // anyone who can merge to the repository could otherwise swap the text of the
  // founder's own correction by reusing its id. The founder entry is kept, the
  // project entry is left out of the read, and one warning names the id.
  const projectDir = path.join(rootDir, PROJECT_NOTEBOOKS_DIR, agentId);
  // With no repo home (root is the home dir, or not a git repo) a project dir
  // is user data, and may BE the global dir (review F4).
  if (path.resolve(projectDir) !== path.resolve(globalDir)) {
    const projectEntries = new Map<string, NotebookEntry>();
    const projectPaths = new Map<string, string>();
    loadEntriesFromDir(projectDir, projectEntries, hasRepoHome(rootDir) ? 'repo' : 'user', 'project', projectPaths);
    for (const [id, entry] of projectEntries) {
      const userEntry = entries.get(id);
      // provenanceTier reads the entry's real readFrom ('global' here), so a
      // founder claim made by a project file is never founder tier.
      if (userEntry && provenanceTier(userEntry) === TIER_FOUNDER) {
        log.component('#notebook-loader').warn('project notebook entry has the id of a founder-tier user-home entry; the founder entry is kept', {
          agentId,
          id: String(id).slice(0, 120),
        });
        continue;
      }
      entries.set(id, entry);
      const file = projectPaths.get(id);
      if (file) paths.set(id, file);
    }
  }
  return { entries, paths };
}

/**
 * An agent's entries as the loader reads them, with the file each came from
 * (9.0: the note index compiles from this, and the validating writer finds
 * the file of an entry it revises). Read-only.
 */
export function loadNotebookEntriesWithPaths(
  agentId: string,
  rootDir: string,
): { entries: Map<string, NotebookEntry>; paths: Map<string, string> } {
  return loadEntriesWithPaths(agentId, rootDir);
}

function applyEntryFilter(
  entries: NotebookEntry[],
  filter?: { concepts?: string[]; tags?: string[] },
): NotebookEntry[] {
  let result = entries;
  if (filter?.concepts && filter.concepts.length > 0) {
    // Normalize on BOTH sides so structured concepts (`symbol:payment-form`,
    // `#payment-form`) match bare query slugs (`payment-form`). See T-001.
    const conceptSet = new Set(filter.concepts.map(c => normalizeConcept(String(c))));
    result = result.filter(e =>
      listOf(e.concepts).some(c => conceptSet.has(normalizeConcept(c)))
    );
  }

  if (filter?.tags && filter.tags.length > 0) {
    const tagSet = new Set(filter.tags.map(t => String(t).toLowerCase()));
    result = result.filter(e =>
      listOf(e.tags).some(t => tagSet.has(t.toLowerCase()))
    );
  }
  return result;
}

/** A hand-written entry can hold anything: read a list field as strings, never throw. */
function listOf(value: unknown): string[] {
  return Array.isArray(value) ? value.map(v => String(v)) : [];
}

function matchesQuery(e: NotebookEntry, query: string): boolean {
  const q = String(query).toLowerCase();
  return String(e.context ?? '').toLowerCase().includes(q) ||
    String(e.snippet ?? '').toLowerCase().includes(q) ||
    listOf(e.concepts).some(c => c.toLowerCase().includes(q)) ||
    listOf(e.tags).some(t => t.toLowerCase().includes(q));
}

function loadEntriesFromDir(
  dir: string,
  entries: Map<string, NotebookEntry>,
  home: LearningHome,
  readFrom: 'project' | 'global',
  paths?: Map<string, string>,
): void {
  if (!fs.existsSync(dir)) return;

  try {
    const files = fs.readdirSync(dir).filter(f =>
      f.startsWith(NOTEBOOK_PREFIX) && f.endsWith(NOTEBOOK_EXT)
    );

    for (const file of files) {
      try {
        const filePath = path.join(dir, file);
        if (!isRegularFile(filePath)) continue;
        const content = fs.readFileSync(filePath, 'utf-8');
        const entry = yaml.load(content) as NotebookEntry;
        if (entry?.id) {
          // The physical home wins over a stale field: the file is where it is.
          // readFrom is always set here, so a file cannot claim another directory.
          entries.set(entry.id, { ...entry, home, readFrom });
          paths?.set(entry.id, filePath);
        }
      } catch { /* skip invalid */ }
    }
  } catch { /* dir read error */ }
}

/**
 * Derive the prior confidence the notebook already holds for a set of concepts.
 *
 * This is the read side of the promotion belief loop: before promoting a journal
 * entry, we want to know what the notebook currently believes about the same
 * concepts. Concepts are normalized the same way promotion derives them, so a
 * structured tag (`symbol:payment-form`) and a bare slug (`payment-form`) match.
 *
 * Returns the MAX confidence across matching entries (the strongest existing
 * belief), or {@link DEFAULT_PRIOR} when no entry matches. The `found` flag
 * distinguishes "no prior on record" from a real entry that happens to sit at
 * the default value — useful for the promotion-decision instrument.
 *
 * NOTE: This is an INSTRUMENT, not a gate. It only measures; it does not decide
 * which entries promote.
 */
export function notebookPrior(
  agentId: string,
  concepts: string[],
  rootDir: string
): { value: number; found: boolean } {
  const normalized = Array.from(
    new Set((concepts || []).map(normalizeConcept).filter(Boolean))
  );
  if (normalized.length === 0) {
    return { value: DEFAULT_PRIOR, found: false };
  }

  const matches = loadNotebookEntries(agentId, rootDir, { concepts: normalized });
  if (matches.length === 0) {
    return { value: DEFAULT_PRIOR, found: false };
  }

  const value = Math.max(
    ...matches.map(m => (typeof m.confidence === 'number' ? m.confidence : DEFAULT_PRIOR))
  );
  return { value, found: true };
}

/**
 * Search notebook entries by query string across context, snippet, and concepts.
 */
export function searchNotebooks(
  agentId: string,
  query: string,
  rootDir: string
): NotebookEntry[] {
  return loadNotebookEntries(agentId, rootDir).filter(e => matchesQuery(e, query));
}

// ────────────────────────────────────────────────────────
// Delivery (8.5.0): the one path from the notebook to an agent
// ────────────────────────────────────────────────────────

export interface DeliverNotebookOptions {
  /** Task concepts: filter to entries matching any of them, and rank by how many match. */
  concepts?: string[];
  /** Tag filter (tool path). */
  tags?: string[];
  /** Free-text filter (tool path). When given it replaces the concept and tag filters, as `searchNotebooks` does. */
  query?: string;
  /** Keep the top N after ranking. Omitted: all. */
  limit?: number;
  /**
   * - 'orchestration': the snippets are placed in an agent prompt. Requires `orchestrationId`.
   * - 'tool': the entries are returned from `paradigm_notebook`. A lookup; nothing is written.
   * - 'prompt': the snippets go into the prompt `paradigm_agent` op `prompt` returns. That op is
   *   classed read-only, so nothing is written: no receipt row, no entry file. Receipt ingest
   *   records delivery and use when the agent's reply comes back.
   */
  via: 'orchestration' | 'tool' | 'prompt';
  /** The attribution join key. Counting happens only under one. */
  orchestrationId?: string;
  /**
   * Whether a fresh delivery also rewrites each entry's file (`appliedCount`,
   * `lastAppliedAt`, `updated`). Default true. With false the receipt row is
   * still written and no entry file is touched.
   */
  count?: boolean;
}

/**
 * Load an agent's notebook entries, drop external ones, rank them
 * (`rankNotebookEntries`), keep `limit`, and record the delivery.
 *
 * What is recorded:
 * - via 'orchestration' with an `orchestrationId`: a receipt row in notebook-refs
 *   carrying the id, and `appliedCount` + `lastAppliedAt` on each entry's file.
 *   Once per entry per orchestrationId: a second delivery of the same entry to
 *   the same agent under the same id writes nothing.
 * - the same with `count: false`: the receipt row only. No entry file is opened
 *   for writing, so the caller stays read-only in effect on notebook entries.
 * - via 'tool' or 'prompt': nothing. A notebook search and `paradigm_agent` op
 *   `prompt` are read-only: no receipt row and no entry file write, so both
 *   stay lookups that need no approval.
 * - via 'orchestration' without an `orchestrationId`: nothing.
 *
 * Recording is best-effort and never throws; the entries are returned either way.
 */
export function deliverNotebookEntries(
  agentId: string,
  rootDir: string,
  opts: DeliverNotebookOptions,
): NotebookEntry[] {
  const { entries, paths } = loadEntriesWithPaths(agentId, rootDir);
  const all = Array.from(entries.values());
  const filtered = opts.query
    ? all.filter(e => matchesQuery(e, opts.query!))
    : applyEntryFilter(all, { concepts: opts.concepts, tags: opts.tags });
  const internal = filtered.filter(e => !isExternalEntry(e));
  const delivered = rankNotebookEntries(internal, {
    limit: opts.limit,
    concepts: opts.concepts,
    // Read the certification ledger only when a foraged-origin entry is in play.
    survivedIds: internal.some(hasExternalOrigin) ? survivedEntryIds(agentId, rootDir) : undefined,
  });
  if (delivered.length === 0) return delivered;

  if (opts.via !== 'orchestration') return delivered;

  try {
    if (!opts.orchestrationId) {
      log.component('#notebook-loader').warn('notebook delivery without an orchestrationId is not counted', { agentId });
      return delivered;
    }
    const already = new Set<string>();
    for (const ref of getNotebookReferences(rootDir)) {
      if (ref.orchestrationId !== opts.orchestrationId || ref.agentId !== agentId) continue;
      for (const id of ref.notebookEntryIds ?? []) already.add(id);
    }
    const fresh = delivered.filter(e => !already.has(e.id));
    if (fresh.length > 0) {
      recordNotebookReference(rootDir, agentId, fresh.map(e => ({ id: e.id, home: e.home })), opts.orchestrationId);
      if (opts.count !== false) {
        for (const e of fresh) {
          const filePath = paths.get(e.id);
          if (filePath) markApplied(filePath);
        }
      }
    }
  } catch (err) {
    log.component('#notebook-loader').warn('failed to record notebook delivery', { agentId, error: String(err) });
  }
  return delivered;
}

/**
 * Ids of an agent's entries whose certification reads `survived` (evidenced,
 * by `certEvidenceState`) and was never overturned. Empty on any read error,
 * which keeps a foraged-origin entry in the seeded tier.
 */
function survivedEntryIds(agentId: string, rootDir: string): Set<string> {
  const survived = new Set<string>();
  const overturned = new Set<string>();
  try {
    const now = Date.now();
    for (const cert of readClassroomCertifications(rootDir)) {
      if (cert.agent !== agentId || typeof cert.entryId !== 'string') continue;
      const state = certEvidenceState(cert, { now });
      if (state === 'survived') survived.add(cert.entryId);
      else if (state === 'overturned') overturned.add(cert.entryId);
    }
  } catch {
    return new Set();
  }
  for (const id of overturned) survived.delete(id);
  return survived;
}

/** External (un-promoted study-hall) entries an agent holds. Never delivered; listed only on an explicit request. */
export function loadExternalNotebookEntries(agentId: string, rootDir: string): NotebookEntry[] {
  return Array.from(loadEntriesWithPaths(agentId, rootDir).entries.values())
    .filter(isExternalEntry)
    .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
}

// ────────────────────────────────────────────────────────
// Scope Auto-Classification
// ────────────────────────────────────────────────────────

/**
 * Auto-classify a notebook entry's publish scope based on content signals.
 *
 * Rules (in priority order):
 * - platform-specific: mentions Paradigm/nevr.land internals (MCP tools, .paradigm paths,
 *   lore/aspect/gate/portal terminology, symphony, ambient, PAN)
 * - project-specific: contains absolute file paths or Paradigm symbol IDs (#x, $x, ^x, !x, ~x)
 * - generalizable: everything else
 *
 * This is a suggestion — the owner reviews it with `paradigm notebook show <id>` and
 * overrides it by editing the entry's scope field.
 */
export function classifyNotebookScope(entry: {
  context: string;
  snippet: string;
  concepts: string[];
  tags: string[];
}): NotebookScope {
  const text = [entry.context, entry.snippet, ...entry.concepts, ...entry.tags]
    .join(' ')
    .toLowerCase();

  const platformTerms = [
    'paradigm', 'mcp_', 'mcp tool', '.paradigm/', 'lore entry', 'lore record',
    'aspect', '^gate', 'portal.yaml', '.purpose', 'sentinel', 'symphony',
    'ambient nomination', 'paradigm_', ' pan ', 'agent notebook', 'concept anchor',
    'symbol system', 'work log', 'knowledge stream', 'nevr.land', 'neverland',
  ];
  if (platformTerms.some(t => text.includes(t))) return 'platform-specific';

  // Paradigm symbol IDs (#x-y, $x-y, ^x-y, !x-y, ~x-y) or absolute paths
  if (/[#$^!~][a-z][a-z0-9-]{2,}/.test(text) || /\/[a-z0-9_-]{2,}\/[a-z0-9_-]/.test(text)) {
    return 'project-specific';
  }

  return 'generalizable';
}

// ────────────────────────────────────────────────────────
// Conflict report (scoped learning S4)
// ────────────────────────────────────────────────────────

export interface LearningConflict {
  agent: string;
  /** The concept key both entries are filed under (pickSlugConcept, the key notebook ids derive from). */
  concept: string;
  repo: { id: string; snippet: string; home_source?: string };
  user: { id: string; snippet: string; home_source?: string };
}

/**
 * Repo and user notebook entries that conflict, for Loid (S4): the same agent
 * and the same concept key (the topical concept a notebook id is derived from),
 * different ids, and different guidance (snippets differ). The same id in both
 * homes is not a conflict: the repo row wins on read. Report only; never
 * resolves, rewrites or deletes. Never throws.
 */
export function findLearningConflicts(rootDir: string): LearningConflict[] {
  const repoBase = path.join(rootDir, PROJECT_NOTEBOOKS_DIR);
  if (!hasRepoHome(rootDir) || path.resolve(repoBase) === path.resolve(globalNotebooksDir())) return [];
  const agentsIn = (dir: string): string[] => {
    try {
      return fs.readdirSync(dir, { withFileTypes: true }).filter(e => e.isDirectory()).map(e => e.name);
    } catch {
      return [];
    }
  };
  const keyOf = (e: NotebookEntry): string =>
    pickSlugConcept(e.concepts || []) || normalizeConcept((e.context || '').split(' ').slice(0, 4).join(' '));
  const out: LearningConflict[] = [];
  const userAgents = new Set(agentsIn(globalNotebooksDir()));
  for (const agent of agentsIn(repoBase).filter(a => userAgents.has(a)).sort()) {
    const repo = new Map<string, NotebookEntry>();
    const user = new Map<string, NotebookEntry>();
    loadEntriesFromDir(path.join(repoBase, agent), repo, 'repo', 'project');
    loadEntriesFromDir(path.join(globalNotebooksDir(), agent), user, 'user', 'global');
    const userByKey = new Map<string, NotebookEntry[]>();
    for (const u of user.values()) {
      const k = keyOf(u);
      if (k) (userByKey.get(k) ?? userByKey.set(k, []).get(k)!).push(u);
    }
    for (const r of repo.values()) {
      const k = keyOf(r);
      for (const u of userByKey.get(k) ?? []) {
        if (u.id === r.id || (u.snippet || '').trim() === (r.snippet || '').trim()) continue;
        out.push({
          agent,
          concept: k,
          repo: { id: r.id, snippet: r.snippet, ...(r.home_source ? { home_source: r.home_source } : {}) },
          user: { id: u.id, snippet: u.snippet, ...(u.home_source ? { home_source: u.home_source } : {}) },
        });
      }
    }
  }
  return out;
}

// ────────────────────────────────────────────────────────
// Write Operations
// ────────────────────────────────────────────────────────

/**
 * Add a new notebook entry.
 */
export function addNotebookEntry(
  agentId: string,
  entry: Omit<NotebookEntry, 'id' | 'created' | 'updated' | 'appliedCount'>,
  scope: 'global' | 'project',
  rootDir?: string
): { entry: NotebookEntry; filePath: string } {
  if (!isSafeNotebookAgentId(agentId)) {
    throw new Error(`Invalid agent id "${String(agentId).slice(0, 80)}": use lowercase letters, digits, "-" and "_"`);
  }
  const now = new Date().toISOString();

  // Generate stable deterministic ID: nb-{agentId}-{slug}
  // Slug derived from the TOPICAL concept (skipping grouping/structured tags) —
  // no timestamps, no random suffixes. Stable IDs let entries merge by id
  // across republishes. See pickSlugConcept / T-2026-06-25-012.
  const conceptSlug =
    slugify(pickSlugConcept(entry.concepts) || entry.context.split(' ').slice(0, 4).join(' ')) || 'entry';
  const agentSlug = slugify(agentId);
  const baseId = `nb-${agentSlug}-${conceptSlug}`;

  // Precedence: the entry's own home > the scope argument (global → user, project → repo).
  // A root with no repo home (the home dir itself, or not a git repo) writes to user (review F4).
  const root = rootDir || process.cwd();
  const home: LearningHome = effectiveHome(
    isLearningHome(entry.home) ? entry.home : scope === 'global' ? 'user' : 'repo',
    root,
  );
  let dir: string;
  if (home === 'user') {
    dir = path.join(globalNotebooksDir(), agentId);
    if (rootDir && hasRepoHome(rootDir)) assertHomePlacement('user', dir, rootDir);
  } else {
    dir = path.join(pathFor('notebooks', home, root), agentId);
  }

  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }

  // Collision guard (T-2026-06-25-012): the base id is concept-derived, so two
  // DISTINCT learnings sharing a slug would silently overwrite one another (a whole
  // class of foraged claims tagged identically e.g. [expedition, typescript,…]).
  // If the base id is already held by a DIFFERENT learning, append a stable
  // content discriminator so neither is lost. Re-promoting the SAME learning keeps
  // the base id (no churn → merge-by-id stays stable; "latest measurement wins").
  let id = baseId;
  const basePath = path.join(dir, `${baseId}${NOTEBOOK_EXT}`);
  if (fs.existsSync(basePath)) {
    try {
      const existing = yaml.load(fs.readFileSync(basePath, 'utf-8')) as NotebookEntry | undefined;
      if (existing && !isSameLearning(existing, entry)) {
        id = `${baseId}-${learningDiscriminator(entry)}`;
      }
    } catch { /* unreadable existing entry — fall through and overwrite the base id */ }
  }

  // Auto-classify scope if not explicitly set
  const resolvedScope: NotebookScope = entry.scope ?? classifyNotebookScope({
    context: entry.context,
    snippet: entry.snippet,
    concepts: entry.concepts,
    tags: entry.tags,
  });

  // Normalize concepts on store so retrieval (which also normalizes) can match.
  // Drops empties and de-dupes while preserving order. See T-001.
  const normalizedConcepts = Array.from(
    new Set((entry.concepts || []).map(normalizeConcept).filter(Boolean))
  );

  // readFrom is a loader tag, never stored (a caller may pass a loaded entry back in).
  // The three counters are not written since 9.0: the record of use is the
  // note-use log (#note-use). A loaded entry passed back in loses them here.
  const {
    readFrom: _readFrom, appliedCount: _applied, lastAppliedAt: _lastApplied, appliedAndBrokeCount: _broke, ...storable
  } = entry as typeof entry & { readFrom?: unknown; appliedCount?: unknown };
  const fullEntry: NotebookEntry = {
    ...storable,
    concepts: normalizedConcepts,
    id,
    scope: resolvedScope,
    home,
    publishable: entry.publishable ?? true,
    // Persist confidence explicitly. The NotebookEntry type requires a number,
    // but callers (e.g. autoPromoteJournalEntries before the open-loop fix) could
    // omit it, leaving the stored entry's confidence silently absent → any future
    // prior read would be garbage. Default to 0.5 (DEFAULT_PRIOR) when a caller
    // gives us nothing to anchor on. No ratchet: latest measurement wins.
    confidence: entry.confidence ?? 0.5,
    created: now,
    updated: now,
  };

  stampProvenance(fullEntry, 'notebook');
  const fileName = `${id}${NOTEBOOK_EXT}`;
  const filePath = path.join(dir, fileName);

  const content = yaml.dump(fullEntry, {
    lineWidth: 120,
    noRefs: true,
    sortKeys: false,
  });

  fs.writeFileSync(filePath, content, 'utf-8');

  return { entry: fullEntry, filePath };
}

/**
 * Promote a lore entry into a notebook entry.
 */
export async function promoteFromLore(
  agentId: string,
  loreEntryId: string,
  rootDir: string,
  scope: 'global' | 'project' = 'global'
): Promise<{ entry: NotebookEntry; filePath: string } | null> {
  // Dynamic import to avoid circular deps
  const { loadLoreEntry } = await import('./lore-loader.js');

  const loreEntry = await loadLoreEntry(rootDir, loreEntryId);
  if (!loreEntry) return null;

  // Extract concepts from symbols and tags
  const concepts: string[] = [];
  if (loreEntry.symbols_touched) {
    for (const sym of loreEntry.symbols_touched) {
      // Strip prefix and convert to concept
      const clean = sym.replace(/^[#$^!~]/, '').toLowerCase();
      concepts.push(clean);
    }
  }

  // Build snippet from summary + body
  let snippet = loreEntry.summary || '';
  if (loreEntry.body) {
    snippet += '\n\n' + loreEntry.body;
  }

  const provenance: NotebookProvenance = {
    source: 'lore',
    loreEntryId,
    originProject: path.basename(rootDir),
    createdBy: agentId,
  };

  return addNotebookEntry(
    agentId,
    {
      context: loreEntry.title || `Promoted from ${loreEntryId}`,
      snippet,
      provenance,
      confidence: loreEntry.confidence ?? 0.7,
      concepts,
      tags: loreEntry.tags || [],
    },
    scope,
    rootDir
  );
}

/** Rewrite one entry file with `appliedCount` + 1 and a fresh `lastAppliedAt`. */
function markApplied(filePath: string): boolean {
  try {
    const entry = yaml.load(fs.readFileSync(filePath, 'utf-8')) as NotebookEntry;
    if (!entry) return false;
    entry.appliedCount = (entry.appliedCount || 0) + 1;
    // The Classroom: stamp the application receipt timestamp so the decay
    // pass can tell a recently-used entry from a silent one.
    entry.lastAppliedAt = new Date().toISOString();
    entry.updated = entry.lastAppliedAt;
    fs.writeFileSync(filePath, yaml.dump(entry, {
      lineWidth: 120,
      noRefs: true,
      sortKeys: false,
    }), 'utf-8');
    return true;
  } catch {
    return false;
  }
}

/**
 * Increment the applied count for a notebook entry. The entry is found by the
 * `id` inside its file, the way the loader reads it, so an entry whose
 * filename differs from its id is counted too (T-2026-12-21-003). Production
 * delivery counts through {@link deliverNotebookEntries}, which adds the
 * once-per-orchestration rule; this is the unconditional primitive.
 */
export function incrementApplied(
  agentId: string,
  entryId: string,
  rootDir: string
): boolean {
  const filePath = loadEntriesWithPaths(agentId, rootDir).paths.get(entryId);
  return filePath ? markApplied(filePath) : false;
}

/**
 * The Classroom (TD-2026-06-19-007) — the fail side of the learning loop.
 *
 * Records that an entry, after being applied, BROKE in the field: bumps
 * `appliedAndBrokeCount` and revises `confidence` DOWN. Uses the SAME latest-wins
 * entry-update path `incrementApplied` uses — there is NO ratchet and no second
 * store of truth; the YAML file is rewritten in place.
 *
 * MVP penalty is a FLAT decrement, clamped at ≥ 0. The principled form is
 * severity-weighted / Bayesian on the applied↔broke ratio (decision §4) — this is
 * the seam: replace `MVP_PENALTY` with `f(failure.severity, appliedCount, appliedAndBrokeCount)`.
 *
 * REFINEMENT CAPTURE ("X except Y") — Phase 2 (TD-2026-06-19-007):
 * On an attributed break this records a STRUCTURED exception, not a prose rewrite.
 *   - `refinement.base` ("the X") is seeded ONCE from the entry's snippet/context.
 *   - an exception `{when, then, sourceFailureId}` is appended where:
 *       when = the break CONTEXT (the field-failure detail — what actually broke),
 *       then = the corrective. The scenario bank's `expected` is only a
 *              `{must: survive|reject}` flag and carries NO corrective prose, so
 *              the `then` is a clear STUB. The PROSE rewrite of the corrective is
 *              authored at the gated `/paradigm:class review` `refine` verdict
 *              (the skill, where an LLM + the human gate live) — the reducer is
 *              mechanical only and runs NO model. That division is intentional
 *              per the spec ("refine rewrites X except Y" is a gated arm).
 *   - DEDUPE: an exception is appended at most ONCE per `sourceFailureId`,
 *     mirroring the reducer's one-revision-per-(entryId, orchestrationId) guard.
 *     This is defense-in-depth: even if the reducer's durable guard is bypassed,
 *     the exception list never accrues a duplicate for the same break.
 *
 * The entry is located by the `id` inside its file (the loader's key), not by filename.
 *
 * @returns true if an entry was found and revised, false otherwise.
 */
const MVP_PENALTY = 0.15;

/** Sentinel `then` corrective — the prose is authored at the gated class review. */
const REFINE_THEN_STUB = 'needs authoring in gated class review (/paradigm:class refine)';

export function reviseDown(
  agentName: string,
  entryId: string,
  failure: { failureId: string; signal: string; detail: string; severity?: string },
  rootDir: string
): boolean {
  // The file the loader read this id from; its name need not be `${entryId}.yaml` (T-2026-12-21-003).
  const loadedFrom = loadEntriesWithPaths(agentName, rootDir).paths.get(entryId);

  for (const filePath of loadedFrom ? [loadedFrom] : []) {
    try {
      const content = fs.readFileSync(filePath, 'utf-8');
      const entry = yaml.load(content) as NotebookEntry;
      if (!entry) continue;

      // Fail-side mirror of appliedCount.
      entry.appliedAndBrokeCount = (entry.appliedAndBrokeCount || 0) + 1;

      // Latest-wins confidence revision (no ratchet). FLAT for the MVP; the
      // severity-weighted/Bayesian form plugs in here (decision §4).
      const current = typeof entry.confidence === 'number' ? entry.confidence : DEFAULT_PRIOR;
      entry.confidence = Math.max(0, current - MVP_PENALTY);

      // REFINEMENT CAPTURE ("base EXCEPT when→then"). The reducer captures the
      // structural exception MECHANICALLY (no model); the corrective PROSE is
      // authored at the gated /paradigm:class refine verdict — hence the stub.
      const now = new Date().toISOString();
      // base ("the X") is the entry's original claim — set ONCE, never rewritten here.
      const base = entry.refinement?.base ?? (entry.context || entry.snippet || '').slice(0, 200);
      const exceptions = entry.refinement?.exceptions ?? [];
      // DEDUPE: skip if this exact break already produced an exception (mirrors
      // the reducer's one-revision-per-(entryId, orchestrationId) guard).
      const alreadyCaptured = exceptions.some(ex => ex.sourceFailureId === failure.failureId);
      if (!alreadyCaptured) {
        exceptions.push({
          // when = the break CONTEXT (what actually broke), not the bare signal.
          when: (failure.detail || failure.signal).slice(0, 200),
          // then = corrective; authored later at the gated review (no prose here).
          then: REFINE_THEN_STUB,
          sourceFailureId: failure.failureId,
        });
      }
      entry.refinement = { base, exceptions, revisedAt: now };
      entry.lineageType = 'refine';
      entry.updated = now;

      fs.writeFileSync(filePath, yaml.dump(entry, {
        lineWidth: 120,
        noRefs: true,
        sortKeys: false,
      }), 'utf-8');
      return true;
    } catch { /* skip */ }
  }

  return false;
}

/**
 * A located notebook entry plus where on disk it lives — the unit the decay pass
 * iterates. `scope` records which store the file was read from so a writer can
 * round-trip it in place.
 */
export interface LocatedNotebookEntry {
  entry: NotebookEntry;
  agentId: string;
  filePath: string;
  scope: 'project' | 'global';
}

/**
 * The Classroom decay pass (TD-2026-06-19-007): enumerate EVERY notebook entry
 * across every agent, in both project and global scope. Best-effort — an
 * unreadable dir or file is skipped, never thrown. Project and global entries
 * with the same id are BOTH returned (the decay pass mutates files in place, so
 * it must see each physical file; this differs from {@link loadNotebookEntries}
 * which dedupes by id for context loading).
 */
export function listAllAgentNotebookEntries(rootDir: string): LocatedNotebookEntry[] {
  const located: LocatedNotebookEntry[] = [];

  const scan = (base: string, scope: 'project' | 'global') => {
    if (!fs.existsSync(base)) return;
    let agentDirs: string[];
    try {
      agentDirs = fs.readdirSync(base, { withFileTypes: true })
        .filter(d => d.isDirectory())
        .map(d => d.name);
    } catch { return; }

    for (const agentId of agentDirs) {
      const dir = path.join(base, agentId);
      let files: string[];
      try {
        files = fs.readdirSync(dir).filter(
          f => f.startsWith(NOTEBOOK_PREFIX) && f.endsWith(NOTEBOOK_EXT),
        );
      } catch { continue; }

      for (const file of files) {
        const filePath = path.join(dir, file);
        if (!isRegularFile(filePath)) continue;
        try {
          const entry = yaml.load(fs.readFileSync(filePath, 'utf-8')) as NotebookEntry;
          if (entry?.id) located.push({ entry, agentId, filePath, scope });
        } catch { /* skip invalid */ }
      }
    }
  };

  scan(globalNotebooksDir(), 'global');
  scan(path.join(rootDir, PROJECT_NOTEBOOKS_DIR), 'project');
  return located;
}

/**
 * The Classroom decay pass (TD-2026-06-19-007) — UNUSED-ENTRY DECAY. "Silence is
 * signal": an entry that has not been applied in a long time, and was barely
 * applied to begin with, gently loses a little confidence. CONSERVATIVE by
 * design — never deletes, decrements by a small clamped amount, and writes
 * through the SAME latest-wins YAML path `incrementApplied`/`reviseDown` use.
 *
 * @param located the file to decay (from {@link listAllAgentNotebookEntries}).
 * @param decrement how much confidence to shed (clamped at ≥ 0).
 * @returns true if the file was written (confidence actually changed), else false.
 */
export function decayUnusedEntry(
  located: LocatedNotebookEntry,
  decrement: number,
): boolean {
  const { entry, filePath } = located;
  const current = typeof entry.confidence === 'number' ? entry.confidence : DEFAULT_PRIOR;
  const next = Math.max(0, current - decrement);
  if (next === current) return false; // already at floor — nothing to write

  try {
    entry.confidence = next;
    entry.updated = new Date().toISOString();
    fs.writeFileSync(filePath, yaml.dump(entry, {
      lineWidth: 120,
      noRefs: true,
      sortKeys: false,
    }), 'utf-8');
    return true;
  } catch {
    return false;
  }
}
