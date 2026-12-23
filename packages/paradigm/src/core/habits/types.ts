/**
 * Paradigm Habits System - Type Definitions
 *
 * Defines the data model for habit definitions, practice events,
 * practice profiles, and evaluation results.
 */

// ═══════════════════════════════════════════════════════════════════
// HABIT DEFINITION TYPES
// ═══════════════════════════════════════════════════════════════════

export type HabitCategory =
  | 'discovery'
  | 'verification'
  | 'testing'
  | 'documentation'
  | 'collaboration'
  | 'security';

export type HabitTrigger =
  | 'preflight'
  | 'postflight'
  | 'on-commit'
  | 'on-stop';

export type HabitSeverity = 'advisory' | 'warn' | 'block';

// One source of truth for check types: the MCP habits-loader, which the
// evaluator and the `habits add` / `habits edit` validation also use.
export type { HabitCheckType } from '../../../../paradigm-mcp/src/utils/habits-loader.js';
import type {
  HabitCheckType,
  HabitCheck as McpHabitCheck,
  PracticeResult as McpPracticeResult,
  EvaluationContext as McpEvaluationContext,
  EvaluationResult as McpEvaluationResult,
  HabitEvaluation as McpHabitEvaluation,
} from '../../../../paradigm-mcp/src/utils/habits-loader.js';

/** Check parameters: the evaluator's own type (paradigm-mcp habits-loader), so the two cannot drift. */
export type HabitCheckParams = McpHabitCheck['params'];

export interface HabitCheck {
  type: HabitCheckType;
  params: HabitCheckParams;
}

export interface HabitDefinition {
  id: string;
  name: string;
  description: string;
  category: HabitCategory;
  trigger: HabitTrigger;
  severity: HabitSeverity;
  check: HabitCheck;
  enabled: boolean;
  /** Platforms this habit applies to (e.g. ['claude', 'cursor', 'cli']). Undefined = all platforms. */
  platforms?: string[];
}

export interface HabitOverride {
  severity?: HabitSeverity;
  enabled?: boolean;
}

export interface HabitsConfig {
  version: string;
  habits: HabitDefinition[];
  overrides?: Record<string, HabitOverride>;
}

// ═══════════════════════════════════════════════════════════════════
// PRACTICE EVENT TYPES
// ═══════════════════════════════════════════════════════════════════

/** A recorded practice observation. The evaluator's fourth answer, `unknown`, is never recorded. */
export type PracticeResult = Exclude<McpPracticeResult, 'unknown'>;

export interface PracticeEvent {
  id: string;
  timestamp: string;
  habitId: string;
  habitCategory: HabitCategory;
  result: PracticeResult;
  engineer: string;
  sessionId: string;
  loreEntryId?: string;
  taskDescription?: string;
  symbolsTouched: string[];
  filesModified: string[];
  relatedIncidentId?: string;
  notes?: string;
}

export interface PracticeEventInput {
  habitId: string;
  habitCategory: HabitCategory;
  result: PracticeResult;
  engineer: string;
  sessionId: string;
  loreEntryId?: string;
  taskDescription?: string;
  symbolsTouched?: string[];
  filesModified?: string[];
  relatedIncidentId?: string;
  notes?: string;
}

export interface PracticeEventQuery {
  habitId?: string;
  habitCategory?: HabitCategory;
  result?: PracticeResult;
  engineer?: string;
  sessionId?: string;
  dateFrom?: string;
  dateTo?: string;
  limit?: number;
  offset?: number;
}

// ═══════════════════════════════════════════════════════════════════
// EVALUATION TYPES
// ═══════════════════════════════════════════════════════════════════

// The evaluator's own types (paradigm-mcp habits-loader): one definition.
export type HabitEvaluation = McpHabitEvaluation;
export type EvaluationContext = McpEvaluationContext;
export type EvaluationResult = McpEvaluationResult;

// ═══════════════════════════════════════════════════════════════════
// PRACTICE PROFILE TYPES
// ═══════════════════════════════════════════════════════════════════

export interface CategoryCompliance {
  category: HabitCategory;
  total: number;
  followed: number;
  skipped: number;
  partial: number;
  rate: number;
}

export interface HabitTrend {
  habitId: string;
  habitName: string;
  period: string;
  followed: number;
  skipped: number;
  partial: number;
  rate: number;
  direction: 'improving' | 'declining' | 'stable';
}

export interface IncidentCorrelation {
  habitId: string;
  habitName: string;
  skipCount: number;
  incidentCount: number;
  correlationScore: number;
}

export interface PracticeProfile {
  engineer: string;
  period: { start: string; end: string };
  overall: {
    totalEvents: number;
    complianceRate: number;
    strongestCategory: HabitCategory | null;
    weakestCategory: HabitCategory | null;
  };
  byCategory: CategoryCompliance[];
  trends: HabitTrend[];
  incidentCorrelations: IncidentCorrelation[];
}

// ═══════════════════════════════════════════════════════════════════
// PRACTICE CONTEXT TYPES (proactive warnings)
// ═══════════════════════════════════════════════════════════════════

export interface HabitValidationResult {
  valid: boolean;
  errors: string[];
}

export interface PracticeWarning {
  habitId: string;
  habitName: string;
  category: HabitCategory;
  severity: HabitSeverity;
  message: string;
  suggestion: string;
}

export interface PracticeContext {
  symbols: string[];
  warnings: PracticeWarning[];
  recentCompliance: {
    rate: number;
    weakAreas: HabitCategory[];
  };
}
