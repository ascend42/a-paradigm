/**
 * Learning Journal Loader — CRUD for the "what I learned" knowledge stream
 *
 * Storage: ~/.paradigm/agents/{agentId}/journal/LJ-{date}-{counter}.yaml
 * Audience: The agent itself. Its future self across sessions and projects.
 * Lifecycle: Durable — carries forward as long as the agent exists.
 */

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

export function recordJournalEntry(
  agentId: string,
  entry: Omit<JournalEntry, 'id' | 'timestamp' | 'agent'>
): JournalEntry {
  const now = new Date();
  // Never overwrite: two entries recorded in the same second used to collide
  // about once in 999 and the second replaced the first.
  let full!: JournalEntry;
  writeUniqueRecord(
    getJournalDir(agentId),
    (suffix) => journalIdFor(now, suffix),
    (id) => {
      full = stampProvenance({ id, agent: agentId, timestamp: now.toISOString(), ...entry }, 'journal');
      return yaml.dump(full, { lineWidth: 120, noRefs: true });
    },
  );

  return full;
}

// ────────────────────────────────────────────────────────
// Read Operations
// ────────────────────────────────────────────────────────

export function loadJournalEntries(agentId: string, filter?: JournalFilter): JournalEntry[] {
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
