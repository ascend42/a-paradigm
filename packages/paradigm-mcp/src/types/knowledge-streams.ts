/**
 * Knowledge Streams Types — Work Log, Learning Journal, Team Decisions
 *
 * Lore entries are split into three distinct streams with different audiences,
 * lifecycles, and storage locations:
 *
 * 1. Work Log — "What got done" (project-scoped, ephemeral)
 *    Storage: .paradigm/work-log/{date}/
 *
 * 2. Learning Journal — "What I learned" (agent-private, durable)
 *    Storage: ~/.paradigm/agents/{id}/journal/
 *
 * 3. Team Decisions — "What we decided" (project-scoped, institutional)
 *    Storage: .paradigm/decisions/
 */

import type { LessonEvidence } from './notebooks.js';

// ────────────────────────────────────────────────────────
// Stream 1: Work Log
// ────────────────────────────────────────────────────────

/**
 * Where a learning record lives (scoped learning, TD-2026-10-28-820). Named
 * `home`, not `scope`: notebook `scope` already means content class.
 * - 'repo'    — committed under <root>/.paradigm, shared with the team
 * - 'user'    — ~/.paradigm (per repo under projects/<repoId>), follows the person
 * - 'machine' — local to this machine, never synced or committed
 * Precedence: entry home > config `learning.default_home.<artifact>` > registry default.
 */
export type LearningHome = 'repo' | 'user' | 'machine';

/**
 * How a record's home was set (scoped learning S3): `explicit` when the human
 * chose or confirmed it, `inferred` otherwise (from wording or transferable).
 */
export type HomeSource = 'explicit' | 'inferred';

export type WorkOutcome = 'pass' | 'fail' | 'partial' | 'blocked';

export interface WorkLogEntry {
  /** Unique ID (e.g., "WL-security-001") */
  id: string;
  /** Agent that did the work */
  agent: string;
  /** ISO 8601 timestamp */
  timestamp: string;
  /** Link to ticket/issue (e.g., "ENG-142") */
  task_ref?: string;
  /** What was done */
  summary: string;
  /** Files that were modified */
  files_modified?: string[];
  /** Paradigm symbols touched */
  symbols_touched?: string[];
  /** How it went */
  outcome: WorkOutcome;
  /** What's left to do */
  next_steps?: string[];
  /** What's blocking progress */
  blockers?: string[];
  /** How long it took */
  duration_minutes?: number;
  /** Git commit hash */
  commit?: string;
  /** Lines added/removed */
  lines_added?: number;
  lines_removed?: number;
  /** Linked lore entry ID (backward compat) */
  linked_lore?: string;
  /** Where this record lives. Absent on legacy rows (registry default applies). */
  home?: LearningHome;
}

// ────────────────────────────────────────────────────────
// Stream 2: Learning Journal
// ────────────────────────────────────────────────────────

export type JournalTrigger =
  | 'correction_received'
  | 'confidence_miss'
  | 'pattern_discovered'
  | 'debate_loss'
  | 'failure_analysis'
  | 'human_feedback'
  | 'self_reflection';

export interface LearningPattern {
  /** Pattern identifier (e.g., "gate-ordering-jwt") */
  id: string;
  /** When this pattern applies */
  applies_when: string;
  /** The correct approach */
  correct_approach: string;
}

/**
 * External-provenance envelope for a journal entry.
 *
 * Mirrors the trust/source literals of `NotebookProvenance` (types/notebooks.ts).
 * Used by the Expeditions / `/paradigm:forage` flow to stage foraged web
 * candidates as study-hall journal entries at the floor trust tier
 * (source: 'external', trust: 'external'). Optional and additive — entries
 * recorded without it serialize exactly as before.
 */
export interface JournalProvenance {
  /** Source type (e.g., 'external' for a foraged web candidate). */
  source?: string;
  /** Trust tier — 'external' is the un-promoted, context-excluded floor. */
  trust?: 'certified' | 'provisional' | 'external';
  /** Source refs this entry was distilled from (e.g., foraged URLs). */
  sourceSet?: string[];
  /** #paradigm-provenance: written after outside text (PARADIGM_PROVENANCE=outside-text). Absent reads as false. */
  tainted?: boolean;
  tainted_by?: string;
  tainted_at?: string;
}

export interface JournalEntry {
  /** Unique ID (e.g., "LJ-2026-03-20-001") */
  id: string;
  /** Agent who learned this */
  agent: string;
  /** ISO 8601 timestamp */
  timestamp: string;
  /** What triggered this learning moment */
  trigger: JournalTrigger;
  /** The insight itself */
  insight: string;
  /** Confidence before the learning event */
  confidence_before?: number;
  /** Confidence after adjustment */
  confidence_after?: number;
  /** Extracted pattern (if any) */
  pattern?: LearningPattern;
  /** Work log entry that prompted this learning */
  linked_work_log?: string;
  /** Project where this happened */
  project: string;
  /** Whether this applies to other projects */
  transferable: boolean;
  /** Tags for categorization */
  tags?: string[];
  /** Whether this has been promoted to a notebook entry */
  promoted_to_notebook?: string;
  /** Optional checkable cue: the shape of situation the lesson applies to (carried to the notebook). */
  cue?: string;
  /** Optional ledger-backed evidence (carried to the notebook; checked, with a warning, at gated promotion). */
  evidence?: LessonEvidence[];
  /**
   * External-provenance envelope. Present only for entries staged with
   * provenance (e.g., foraged web candidates via `/paradigm:forage`).
   * Omitted entirely for ordinary learning-journal entries.
   */
  provenance?: JournalProvenance;
  /**
   * The scope this learning belongs to, i.e. where its promotion lands. The
   * journal FILE always lives in the user home (~/.paradigm/agents); this field
   * is carried to the notebook and the promotion-decision row. Absent: derived
   * from `transferable` (false → 'repo', true → 'user'); see promotionHomeOf.
   */
  home?: LearningHome;  /** S3: whether the human chose/confirmed `home` (explicit) or it was inferred. Carried to the notebook entry. */
  home_source?: HomeSource;
}

// ────────────────────────────────────────────────────────
// Stream 3: Team Decisions
// ────────────────────────────────────────────────────────

export type DecisionStatus = 'active' | 'superseded' | 'deprecated' | 'proposed' | 'rejected';

export type ParticipantStance = 'proposed' | 'supported' | 'dissented' | 'abstained' | 'neutral';

export interface DecisionParticipant {
  /** Participant identifier (e.g., "human/matt", "a-paradigm/security") */
  id: string;
  /** Role in the decision */
  role: 'human' | 'agent';
  /** Their stance on the decision */
  stance: ParticipantStance;
}

export interface DecisionAlternative {
  /** The alternative option */
  option: string;
  /** Why it was not chosen */
  rejected_because: string;
}

export interface TeamDecision {
  /** Unique ID (e.g., "TD-2026-03-20-001") */
  id: string;
  /** Decision title */
  title: string;
  /** ISO 8601 timestamp */
  timestamp: string;
  /** Who participated in the decision */
  participants: DecisionParticipant[];
  /** The decision itself */
  decision: string;
  /** Why this was chosen */
  rationale: string;
  /** What else was considered */
  alternatives_considered?: DecisionAlternative[];
  /** Paradigm symbols affected */
  symbols_affected?: string[];
  /** Current lifecycle status */
  status: DecisionStatus;
  /** ID of the decision that supersedes this one */
  superseded_by?: string;
  /** Tags for categorization */
  tags?: string[];
  /** Linked lore entry ID (backward compat) */
  linked_lore?: string;

  // ── v6.0 additions (all optional) ─────────────────────
  // Absorbed from the legacy wisdom-decision ADR schema so the
  // TD-* store can be the single canonical decision location.

  /** ADR-style context (situation/forces motivating the decision) */
  context?: string;
  /** ADR-style consequences of the decision */
  consequences?: {
    positive?: string[];
    negative?: string[];
    mitigations?: string[];
  };
  /** ADR-style date field (alongside timestamp) */
  date?: string;
  /** Provenance flag for entries ported from the legacy stores */
  migrated_from?: 'wisdom-decision' | 'lore-decision';
  /**
   * Inverse of `superseded_by` — enables bidirectional graph traversal of
   * the decision chain without a separate index. D2 Loid addendum.
   */
  supersedes?: string[];
  /** Where this decision lives. Absent on legacy rows (registry default 'repo'). */
  home?: LearningHome;
}

// ────────────────────────────────────────────────────────
// Stream Classification
// ────────────────────────────────────────────────────────

export type KnowledgeStream = 'work-log' | 'journal' | 'decision' | 'auto';

export interface StreamClassification {
  /** Determined stream */
  stream: Exclude<KnowledgeStream, 'auto'>;
  /** Confidence in the classification */
  confidence: number;
  /** Reason for classification */
  reason: string;
}

// ────────────────────────────────────────────────────────
// Lore Migration Mapping
// ────────────────────────────────────────────────────────

/**
 * Maps existing lore types to their target knowledge streams.
 *
 * Some lore types split into multiple streams:
 * - agent-session → Work Log (what I did) + Learning Journal (what I learned)
 * - incident → Work Log (what happened) + Learning Journal (what we learned) + Team Decision (prevention)
 */
export const LORE_TYPE_TO_STREAM: Record<string, KnowledgeStream[]> = {
  'agent-session': ['work-log', 'journal'],
  'decision': ['decision'],
  'insight': ['journal', 'decision'],
  'milestone': ['decision'],
  'review': ['work-log', 'journal'],
  'incident': ['work-log', 'journal', 'decision'],
  'retro': ['journal', 'decision'],
  'human-note': ['decision'],
};

// ────────────────────────────────────────────────────────
// Stream Filters
// ────────────────────────────────────────────────────────

export interface WorkLogFilter {
  agent?: string;
  outcome?: WorkOutcome;
  task_ref?: string;
  symbol?: string;
  dateFrom?: string;
  dateTo?: string;
  limit?: number;
}

export interface JournalFilter {
  agent?: string;
  trigger?: JournalTrigger;
  project?: string;
  transferable?: boolean;
  tag?: string;
  dateFrom?: string;
  dateTo?: string;
  limit?: number;
}

export interface DecisionFilter {
  status?: DecisionStatus;
  participant?: string;
  symbol?: string;
  tag?: string;
  dateFrom?: string;
  dateTo?: string;
  limit?: number;
}

// ────────────────────────────────────────────────────────
// Promotion instrument (promotion-decisions.jsonl)
// ────────────────────────────────────────────────────────

/**
 * Which promotion gate produced a promotion-decisions.jsonl row.
 * - 'absolute-0.8'     — legacy rows (pre-7.12.0): confidence_after >= 0.8
 * - 'belief-delta-v1'  — 7.12.0+: belief-delta gate with configurable bands
 */
export type PromotionGate = 'absolute-0.8' | 'belief-delta-v1';

/** Why the belief-delta gate decided the way it did. */
export type PromotionReason =
  | 'delta'
  | 'novel'
  | 'hold-silence'
  | 'below-delta'
  | 'below-floor'
  | 'no-after'
  | 'regressed'
  | 'human';

/**
 * One row of .paradigm/events/promotion-decisions.jsonl — an append-only
 * falsifiability instrument (never consolidated with other stores).
 */
export interface PromotionDecision {
  ts: string;
  agent: string;
  concepts: string[];
  before: number;
  /** null when the journal entry carried no confidence_after (7.12.0+; legacy rows used `?? 0`). */
  after: number | null;
  /** null when `after` is null. */
  delta: number | null;
  promoted: boolean;
  priorFound: boolean;
  gate: PromotionGate;
  /** The delta-gate floor in effect when recorded. */
  floor?: number;
  /** belief-delta-v1 only: which rule decided. */
  reason?: PromotionReason;
  /** belief-delta-v1 only: shadow verdict of the retired absolute >= 0.8 gate. */
  absoluteWouldPromote?: boolean;
  /**
   * Calibration population tag: the home of the journal this row measures
   * (same home as the promotion it decides). Legacy rows lack it; readers apply
   * the registry default. Rates are computed per home, never pooled silently.
   */
  home?: LearningHome;
}
