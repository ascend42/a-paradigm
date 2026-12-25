/**
 * Learning Journal Loader — CRUD for the "what I learned" knowledge stream
 *
 * Storage: ~/.paradigm/agents/{agentId}/journal/LJ-{date}-{counter}.yaml
 * Audience: The agent itself. Its future self across sessions and projects.
 * Lifecycle: Durable — carries forward as long as the agent exists.
 */

import { isSafeId, safeId } from './safe-id.js';
import * as fs from 'fs';
import * as path from 'path';
import * as yaml from 'js-yaml';
import type { JournalEntry, JournalFilter, JournalTrigger } from '../types/knowledge-streams.js';
import { writeUniqueRecord } from './unique-record.js';
import { stampProvenance } from './provenance.js';
import { isExternalEntry } from './notebook-rank.js';

type JournalProvenanceInput = NonNullable<JournalEntry['provenance']>;

/**
 * Validate the provenance envelope a caller hands to `paradigm_journal record`.
 * The schema's enum is text only, so this is the check: `source` must be a
 * string, `trust` one of certified | provisional | external, `sourceSet` a list
 * of strings. Any spelling of external (`External`, `"external "`, a one-item
 * list) is stored as the exact string, so every reader sees the same mark.
 * Unknown keys are dropped. Returns an error for an envelope that cannot be read.
 */
export function normalizeJournalProvenance(
  raw: unknown,
): { provenance?: JournalProvenanceInput; error?: string } {
  if (raw === undefined || raw === null) return {};
  if (typeof raw !== 'object' || Array.isArray(raw)) return { error: 'provenance must be an object' };
  const r = raw as { source?: unknown; trust?: unknown; sourceSet?: unknown };
  const external = (v: unknown) => isExternalEntry({ provenance: { source: v } });
  const out: JournalProvenanceInput = {};
  if (r.source !== undefined && r.source !== null) {
    if (external(r.source)) out.source = 'external';
    else if (typeof r.source === 'string' && r.source.trim()) out.source = r.source.trim();
    else return { error: 'provenance.source must be a non-empty string' };
  }
  if (r.trust !== undefined && r.trust !== null) {
    const t = typeof r.trust === 'string' ? r.trust.trim().toLowerCase() : '';
    if (external(r.trust)) out.trust = 'external';
    else if (t === 'certified' || t === 'provisional') out.trust = t;
    else return { error: 'provenance.trust must be one of certified, provisional, external' };
  }
  if (r.sourceSet !== undefined && r.sourceSet !== null) {
    if (!Array.isArray(r.sourceSet) || r.sourceSet.some(s => typeof s !== 'string')) {
      return { error: 'provenance.sourceSet must be a list of strings' };
    }
    out.sourceSet = r.sourceSet as string[];
  }
  return Object.keys(out).length > 0 ? { provenance: out } : {};
}

/**
 * Confidence ceiling for an external (foraged) journal candidate, by the
 * source tier its tags declare: `tier:A` 0.6, `tier:B` 0.45, anything else
 * (tier C, or no tier tag) 0.3. Mixed tier tags take the lowest ceiling.
 * Source prestige sets the ceiling, never the trust tier.
 */
export function externalConfidenceCap(tags: unknown): number {
  const tiers = new Set(
    (Array.isArray(tags) ? tags : []).map(t => String(t).trim().toLowerCase()).filter(t => t.startsWith('tier:')),
  );
  if (tiers.size === 1 && tiers.has('tier:a')) return 0.6;
  if (tiers.size > 0 && [...tiers].every(t => t === 'tier:a' || t === 'tier:b')) return 0.45;
  return 0.3;
}

// ────────────────────────────────────────────────────────
// Helpers
// ────────────────────────────────────────────────────────

function getJournalDir(agentId: string): string {
  safeId(agentId, 'agent'); // the id joins the home path: one safe name, or it throws (#safe-id)
  const home = process.env.HOME || process.env.USERPROFILE || '';
  return path.join(home, '.paradigm', 'agents', agentId, 'journal');
}

/** `LJ-<date>-<hhmmss>-<suffix>`; the suffix is allocated by writeUniqueRecord. */
function journalIdFor(now: Date, suffix: string): string {
  const date = now.toISOString().slice(0, 10);
  const time = now.toISOString().slice(11, 19).replace(/:/g, '');
  return `LJ-${date}-${time}-${suffix}`;
}

// ────────────────────────────────────────────────────────
// Write Operations
// ────────────────────────────────────────────────────────

/** A journal agent id is joined into a path under the user home: a plain name, no separators, no `..`. */
const JOURNAL_AGENT_ID_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,79}$/;

const JOURNAL_TRIGGERS: readonly JournalTrigger[] = [
  'correction_received', 'confidence_miss', 'pattern_discovered', 'debate_loss',
  'failure_analysis', 'human_feedback', 'self_reflection',
];

/** Size limits on what a journal entry stores (it is read back into prompts and promoted to notebooks). */
export const JOURNAL_LIMITS = { insight: 4000, field: 2000, short: 200, tags: 24, tag: 80 } as const;

function clamp01(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) ? Math.min(1, Math.max(0, value)) : undefined;
}

function capped(value: unknown, max: number): string | undefined {
  return typeof value === 'string' && value.trim() ? value.slice(0, max) : undefined;
}

/**
 * Validate and clamp a journal entry. The writer does this itself, so every
 * caller (the MCP tool, lore routing, the postflight pass, provisional intake)
 * gets the same guarantees, not only the tool handler:
 *   - the agent id is a plain name (it names a folder under the user home);
 *   - the trigger is a known one and the insight is non-empty text, capped;
 *   - confidences are finite and inside [0, 1], or dropped;
 *   - the provenance envelope is normalized, and an external (foraged) entry's
 *     confidence_after is held to its source-tier ceiling;
 *   - tags and pattern fields are strings, capped in size and number.
 * Throws on an entry that cannot be stored safely (bad agent id, unknown
 * trigger, no insight, unreadable provenance).
 */
export function normalizeJournalEntryInput(
  agentId: unknown,
  entry: Omit<JournalEntry, 'id' | 'timestamp' | 'agent'>,
): Omit<JournalEntry, 'id' | 'timestamp' | 'agent'> {
  if (typeof agentId !== 'string' || !JOURNAL_AGENT_ID_RE.test(agentId) || agentId.includes('..')) {
    throw new Error('journal: the agent id must be a plain name (letters, digits, dot, dash, underscore)');
  }
  const raw = (entry ?? {}) as Record<string, unknown>;
  if (!JOURNAL_TRIGGERS.includes(raw.trigger as JournalTrigger)) {
    throw new Error(`journal: unknown trigger (one of ${JOURNAL_TRIGGERS.join(', ')})`);
  }
  const insight = capped(raw.insight, JOURNAL_LIMITS.insight);
  if (!insight) throw new Error('journal: insight must be non-empty text');

  const envelope = normalizeJournalProvenance(raw.provenance);
  if (envelope.error) throw new Error(`journal: ${envelope.error}`);

  const tags = Array.isArray(raw.tags)
    ? raw.tags.filter((t): t is string => typeof t === 'string' && t.trim() !== '').map(t => t.slice(0, JOURNAL_LIMITS.tag)).slice(0, JOURNAL_LIMITS.tags)
    : undefined;

  const before = clamp01(raw.confidence_before);
  let after = clamp01(raw.confidence_after);
  if (isExternalEntry({ provenance: envelope.provenance })) {
    const cap = externalConfidenceCap(tags);
    after = after === undefined ? cap : Math.min(after, cap);
  }

  const p = raw.pattern as Record<string, unknown> | undefined;
  const patternId = p && typeof p === 'object' ? capped(p.id, JOURNAL_LIMITS.short) : undefined;
  const appliesWhen = p && typeof p === 'object' ? capped(p.applies_when, JOURNAL_LIMITS.field) : undefined;
  const correctApproach = p && typeof p === 'object' ? capped(p.correct_approach, JOURNAL_LIMITS.field) : undefined;
  const pattern = patternId && appliesWhen && correctApproach
    ? { id: patternId, applies_when: appliesWhen, correct_approach: correctApproach }
    : undefined;

  // Everything else the entry carries (home, home_source, evidence, ...) is
  // kept as given; the fields below replace their raw values.
  const { trigger: _t, insight: _i, confidence_before: _b, confidence_after: _a, pattern: _p, tags: _g, provenance: _v,
    project: _pr, transferable: _tr, linked_work_log: _l, cue: _c, ...rest } = raw;
  const linked = capped(raw.linked_work_log, JOURNAL_LIMITS.short);
  const cue = capped(raw.cue, JOURNAL_LIMITS.field);
  return {
    ...(rest as Partial<JournalEntry>),
    trigger: raw.trigger as JournalTrigger,
    insight,
    project: capped(raw.project, JOURNAL_LIMITS.short) ?? 'unknown',
    transferable: raw.transferable === true,
    ...(before !== undefined ? { confidence_before: before } : {}),
    ...(after !== undefined ? { confidence_after: after } : {}),
    ...(pattern ? { pattern } : {}),
    ...(linked ? { linked_work_log: linked } : {}),
    ...(tags ? { tags } : {}),
    ...(cue ? { cue } : {}),
    ...(envelope.provenance ? { provenance: envelope.provenance } : {}),
  };
}

export function recordJournalEntry(
  agentId: string,
  entry: Omit<JournalEntry, 'id' | 'timestamp' | 'agent'>
): JournalEntry {
  const clean = normalizeJournalEntryInput(agentId, entry);
  const now = new Date();
  // Never overwrite: two entries recorded in the same second used to collide
  // about once in 999 and the second replaced the first.
  let full!: JournalEntry;
  writeUniqueRecord(
    getJournalDir(agentId),
    (suffix) => journalIdFor(now, suffix),
    (id) => {
      full = stampProvenance({ id, agent: agentId, timestamp: now.toISOString(), ...clean }, 'journal');
      return yaml.dump(full, { lineWidth: 120, noRefs: true });
    },
  );

  return full;
}

// ────────────────────────────────────────────────────────
// Read Operations
// ────────────────────────────────────────────────────────

export function loadJournalEntries(agentId: string, filter?: JournalFilter): JournalEntry[] {
  if (!isSafeId(agentId)) return [];
  const dir = getJournalDir(agentId);
  if (!fs.existsSync(dir)) return [];

  const entries: JournalEntry[] = [];
  const files = fs.readdirSync(dir).filter(f => f.endsWith('.yaml'));

  for (const file of files) {
    try {
      const content = fs.readFileSync(path.join(dir, file), 'utf8');
      const entry = yaml.load(content) as JournalEntry;
      if (entry && entry.id) {
        entries.push(entry);
      }
    } catch {
      // Skip malformed files
    }
  }

  // Apply filters
  let filtered = entries;

  if (filter?.trigger) {
    filtered = filtered.filter(e => e.trigger === filter.trigger);
  }
  if (filter?.project) {
    filtered = filtered.filter(e => e.project === filter.project);
  }
  if (filter?.transferable !== undefined) {
    filtered = filtered.filter(e => e.transferable === filter.transferable);
  }
  if (filter?.tag) {
    filtered = filtered.filter(e => e.tags?.some(t => t.startsWith(filter.tag!)));
  }
  if (filter?.dateFrom) {
    filtered = filtered.filter(e => e.timestamp >= filter.dateFrom!);
  }
  if (filter?.dateTo) {
    filtered = filtered.filter(e => e.timestamp <= filter.dateTo!);
  }

  // Sort newest first
  filtered.sort((a, b) => b.timestamp.localeCompare(a.timestamp));

  if (filter?.limit) {
    filtered = filtered.slice(0, filter.limit);
  }

  return filtered;
}

export function loadJournalEntry(agentId: string, id: string): JournalEntry | null {
  if (!isSafeId(agentId) || !isSafeId(id)) return null;
  const dir = getJournalDir(agentId);
  const filePath = path.join(dir, `${id}.yaml`);

  if (!fs.existsSync(filePath)) return null;

  const content = fs.readFileSync(filePath, 'utf8');
  return yaml.load(content) as JournalEntry;
}

/**
 * Load journal entries across ALL agents (for cross-agent learning analysis)
 */
export function loadAllJournalEntries(filter?: JournalFilter): JournalEntry[] {
  const home = process.env.HOME || process.env.USERPROFILE || '';
  const agentsDir = path.join(home, '.paradigm', 'agents');

  if (!fs.existsSync(agentsDir)) return [];

  const entries: JournalEntry[] = [];
  const agents = fs.readdirSync(agentsDir, { withFileTypes: true })
    .filter(d => d.isDirectory());

  for (const agentDir of agents) {
    if (filter?.agent && agentDir.name !== filter.agent) continue;
    const agentEntries = loadJournalEntries(agentDir.name, filter);
    entries.push(...agentEntries);
  }

  // Re-sort combined results
  entries.sort((a, b) => b.timestamp.localeCompare(a.timestamp));

  if (filter?.limit) {
    return entries.slice(0, filter.limit);
  }

  return entries;
}

// ────────────────────────────────────────────────────────
// Analysis
// ────────────────────────────────────────────────────────

export function getJournalStats(agentId: string): {
  total: number;
  byTrigger: Record<string, number>;
  byProject: Record<string, number>;
  transferableCount: number;
  recentInsights: Array<{ id: string; trigger: JournalTrigger; insight: string; timestamp: string }>;
} {
  const entries = loadJournalEntries(agentId);

  const byTrigger: Record<string, number> = {};
  const byProject: Record<string, number> = {};
  let transferableCount = 0;

  for (const e of entries) {
    byTrigger[e.trigger] = (byTrigger[e.trigger] || 0) + 1;
    byProject[e.project] = (byProject[e.project] || 0) + 1;
    if (e.transferable) transferableCount++;
  }

  return {
    total: entries.length,
    byTrigger,
    byProject,
    transferableCount,
    recentInsights: entries.slice(0, 5).map(e => ({
      id: e.id,
      trigger: e.trigger,
      insight: e.insight.slice(0, 200),
      timestamp: e.timestamp,
    })),
  };
}
