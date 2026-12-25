/**
 * Habits Loader - MCP-side habit loading and evaluation
 *
 * Loads habit definitions from:
 * 1. Built-in seed habits (./seed-habits.json: the ONE seed list, read here and by the CLI)
 * 2. Global habits (~/.paradigm/habits.yaml)
 * 3. Project habits (.paradigm/habits.yaml)
 *
 * Also provides the evaluator for checking session state against habits.
 */

import { isSafeId, safeId } from './safe-id.js';
import * as fs from 'fs';
import { gitRead } from './safe-git.js';
import * as path from 'path';
import * as yaml from 'js-yaml';
import { canonicalizeToolRef } from './tool-family.js';
import { stampProvenance } from './provenance.js';
import { removeStateFile, safeMkdirAt, writeStateFile } from './safe-write.js';
import seedHabitsData from './seed-habits.json' with { type: 'json' };
import { isInstalledHookScript } from '@a-company/premise-core';

// ═══════════════════════════════════════════════════════════════════
// TYPES
// ═══════════════════════════════════════════════════════════════════

export type HabitCategory =
  | 'discovery'
  | 'verification'
  | 'testing'
  | 'documentation'
  | 'collaboration'
  | 'security'
  | 'quality';

export type HabitTrigger = 'preflight' | 'postflight' | 'on-commit' | 'on-stop';
export type HabitSeverity = 'advisory' | 'warn' | 'block';
/**
 * Every check type the evaluator knows, in one place. HabitCheckType, the
 * definition validator, evaluateHabit's switch (exhaustive at compile time)
 * and the CLI's `habits add` / `habits edit` all derive from this list, so
 * they cannot drift apart.
 */
export const HABIT_CHECK_TYPES = [
  'tool-called',
  'file-exists',
  'file-modified',
  'lore-recorded',
  'symbols-registered',
  'gates-declared',
  'tests-exist',
  'git-clean',
  'commit-message-format',
  'flow-coverage',
  'context-checked',
  'aspect-anchored',
] as const;

export type HabitCheckType = (typeof HABIT_CHECK_TYPES)[number];

export interface HabitCheck {
  type: HabitCheckType;
  params: {
    tools?: string[];
    patterns?: string[];
    minSymbols?: number;
    requireRoutes?: boolean;
    messagePatterns?: string[];
    minSteps?: number;
    contextTools?: string[];
    checkAnchors?: boolean;
    /**
     * file-modified: a regex (multiline off, tested per line). A matching file
     * satisfies the habit only when its diff adds or removes a line that matches.
     */
    linePattern?: string;
    /**
     * file-modified: the precondition. The habit applies only when a changed
     * file matches one of `patterns` (and, with `linePattern`, its diff changes
     * a matching line). Without `when` the habit applies to any change.
     */
    when?: { patterns: string[]; linePattern?: string };
  };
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

export interface HabitValidationResult {
  valid: boolean;
  errors: string[];
}

export interface HabitsConfig {
  version: string;
  habits: HabitDefinition[];
  overrides?: Record<string, HabitOverride>;
}

/**
 * `unknown`: the habit could not be judged because the caller has no way to
 * supply what its check reads (no record of tool calls, no commit message, ...).
 * It is never counted as followed or skipped, never blocks, and is not written
 * as a practice event.
 */
export type PracticeResult = 'followed' | 'skipped' | 'partial' | 'unknown';

export interface HabitEvaluation {
  habit: HabitDefinition;
  result: PracticeResult;
  reason: string;
  evidence?: string[];
}

/**
 * What a check reads. A field left `undefined` means "not known on this path":
 * the evaluator then answers `unknown`. Never pass an empty list or `false` to
 * mean "I did not look".
 */
export interface EvaluationContext {
  /** Canonical tool names called this session; undefined when there is no record. */
  toolsCalled?: string[];
  /** False when the record may have dropped calls (the breadcrumb cap), so "not called" is not known. */
  toolsCalledComplete?: boolean;
  filesModified: string[];
  /** Symbols the change touched; undefined when not derived. */
  symbolsTouched?: string[];
  /** Whether a lore entry was recorded this session; undefined when not looked up. */
  loreRecorded?: boolean;
  hasPortalRoutes: boolean;
  /** Whether the task adds routes; undefined when the caller has no task. */
  taskAddsRoutes?: boolean;
  taskDescription?: string;
  gitClean?: boolean;
  commitMessage?: string;
  hasFlowCoverage?: boolean;
  aspectAnchorsValid?: boolean;
  /**
   * Whether the diff of a changed file matching `filePattern` adds or removes a
   * line matching `linePattern`. Undefined (the function or its answer) when the
   * diff cannot be read.
   */
  lineChanged?: (filePattern: string, linePattern: string) => boolean | undefined;
}

export interface EvaluationResult {
  trigger: HabitTrigger;
  evaluations: HabitEvaluation[];
  summary: {
    total: number;
    followed: number;
    skipped: number;
    partial: number;
    unknown: number;
    blockingViolations: number;
  };
  blocksCompletion: boolean;
}

// ═══════════════════════════════════════════════════════════════════
// SEED HABITS: one list (./seed-habits.json). The CLI loader and `paradigm
// habits` import SEED_HABITS from here; there is no second copy.
// ═══════════════════════════════════════════════════════════════════

export const SEED_HABITS: readonly HabitDefinition[] = seedHabitsData as HabitDefinition[];

/**
 * Seed habits removed in 9.0 (spec section H): each passed on a constant,
 * could never fail, was only checked after the tool it asks for had been
 * called, or named a removed tool. An override that still names one is ignored.
 */
export const REMOVED_SEED_HABIT_IDS: readonly string[] = [
  'explore-before-implement',
  'ripple-before-modify',
  'check-fragility',
  'wisdom-before-implement',
  'context-session-awareness',
  'orchestration-required',
  'verify-before-done',
  'postflight-compliance',
  'test-new-components',
  'purpose-coverage',
  'commit-message-symbols',
  'flow-coverage-for-multi-component',
  'aspect-anchors-valid',
  'university-content-valid',
  'university-onboarded',
  // 9.0 phase 1 closing measurement. Each said one thing and tested another:
  // `hot-mode-incident` was a second copy of the lore check that looked at
  // nothing about an incident; `confidence-on-decisions` asked for a confidence
  // score and tested that a tool was called (and by its pre-7.13 name,
  // `paradigm_lore_record`, so it could not pass). No check type reads a
  // lore entry's confidence, so the habit could not test its own claim.
  'hot-mode-incident',
  'confidence-on-decisions',
  // 9.0 phase 5. It asked whether agents with the right expertise were
  // consulted and tested that `paradigm_ambient_nominations` or
  // `paradigm_agent_list` was called: the first is removed with nominations,
  // the second is a pre-7.13 name, so it could never read followed. What it
  // meant to see (a Paradigm agent's credited receipt) is no check type.
  'agent-coverage-validated',
];

// ═══════════════════════════════════════════════════════════════════
// LOADER
// ═══════════════════════════════════════════════════════════════════

const HABITS_CACHE_TTL_MS = 30 * 1000;

interface HabitsCacheEntry {
  habits: HabitDefinition[];
  loadedAt: number;
}

const habitsCache: Map<string, HabitsCacheEntry> = new Map();

export function loadHabits(rootDir: string): HabitDefinition[] {
  const absoluteRoot = path.resolve(rootDir);
  const cached = habitsCache.get(absoluteRoot);
  if (cached && Date.now() - cached.loadedAt < HABITS_CACHE_TTL_MS) {
    return cached.habits;
  }

  const habits = loadHabitsFresh(absoluteRoot);
  habitsCache.set(absoluteRoot, { habits, loadedAt: Date.now() });
  return habits;
}

function loadHabitsFresh(rootDir: string): HabitDefinition[] {
  const habitsById = new Map<string, HabitDefinition>();

  // 1. Seed habits (embedded)
  for (const seed of SEED_HABITS) {
    habitsById.set(seed.id, { ...seed });
  }

  const home = process.env.HOME || process.env.USERPROFILE || '~';

  // 2. Global habits.yaml
  const globalConfig = loadHabitsYaml(path.join(home, '.paradigm', 'habits.yaml'));
  if (globalConfig) mergeHabits(habitsById, globalConfig);

  // 3. Global .habit files
  const globalHabitFiles = loadHabitFiles(path.join(home, '.paradigm', 'habits'));
  for (const habit of globalHabitFiles) {
    habitsById.set(habit.id, habit);
  }

  // 4. Project habits.yaml
  const projectConfig = loadHabitsYaml(path.join(rootDir, '.paradigm', 'habits.yaml'));
  if (projectConfig) mergeHabits(habitsById, projectConfig);

  // 5. Project .habit files
  const projectHabitFiles = loadHabitFiles(path.join(rootDir, '.paradigm', 'habits'));
  for (const habit of projectHabitFiles) {
    habitsById.set(habit.id, habit);
  }

  return Array.from(habitsById.values());
}

function loadHabitsYaml(filePath: string): HabitsConfig | null {
  if (!fs.existsSync(filePath)) return null;
  try {
    const content = fs.readFileSync(filePath, 'utf8');
    return yaml.load(content) as HabitsConfig;
  } catch {
    return null;
  }
}

function mergeHabits(habitsById: Map<string, HabitDefinition>, config: HabitsConfig): void {
  if (config.habits) {
    for (const habit of config.habits) {
      habitsById.set(habit.id, { ...habit });
    }
  }
  if (config.overrides) {
    for (const [id, override] of Object.entries(config.overrides)) {
      const existing = habitsById.get(id);
      if (existing) {
        if (override.severity !== undefined) existing.severity = override.severity;
        if (override.enabled !== undefined) existing.enabled = override.enabled;
      }
    }
  }
}

export function getHabitsByTrigger(habits: HabitDefinition[], trigger: HabitTrigger): HabitDefinition[] {
  return habits.filter((h) => h.enabled && h.trigger === trigger);
}

export function invalidateHabitsCache(rootDir: string): void {
  habitsCache.delete(path.resolve(rootDir));
}

// ═══════════════════════════════════════════════════════════════════
// .HABIT FILE LOADING
// ═══════════════════════════════════════════════════════════════════

function loadHabitFiles(dir: string): HabitDefinition[] {
  if (!fs.existsSync(dir)) return [];
  try {
    const files = fs.readdirSync(dir)
      .filter(f => f.endsWith('.habit'))
      .sort();
    const habits: HabitDefinition[] = [];
    for (const file of files) {
      try {
        const content = fs.readFileSync(path.join(dir, file), 'utf8');
        const habit = yaml.load(content) as HabitDefinition;
        if (habit?.id && habit?.name) {
          habits.push(habit);
        }
      } catch {
        // Skip malformed files
      }
    }
    return habits;
  } catch {
    return [];
  }
}

// ═══════════════════════════════════════════════════════════════════
// VALIDATION
// ═══════════════════════════════════════════════════════════════════

const VALID_CATEGORIES: HabitCategory[] = [
  'discovery', 'verification', 'testing', 'documentation', 'collaboration', 'security',
];

const VALID_TRIGGERS: HabitTrigger[] = [
  'preflight', 'postflight', 'on-commit', 'on-stop',
];

const VALID_SEVERITIES: HabitSeverity[] = ['advisory', 'warn', 'block'];

const VALID_CHECK_TYPES: readonly HabitCheckType[] = HABIT_CHECK_TYPES;

const KEBAB_CASE_RE = /^[a-z0-9]+(-[a-z0-9]+)*$/;

function isValidRegex(source: unknown): boolean {
  if (typeof source !== 'string' || source.length === 0 || source.length > 200) return false;
  try {
    new RegExp(source);
    return true;
  } catch {
    return false;
  }
}

export function validateHabitDefinition(habit: Partial<HabitDefinition>): HabitValidationResult {
  const errors: string[] = [];

  // Required fields
  if (!habit.id) errors.push('Missing required field: id');
  if (!habit.name) errors.push('Missing required field: name');
  if (!habit.description) errors.push('Missing required field: description');
  if (!habit.category) errors.push('Missing required field: category');
  if (!habit.trigger) errors.push('Missing required field: trigger');
  if (!habit.severity) errors.push('Missing required field: severity');
  if (!habit.check) errors.push('Missing required field: check');
  if (habit.enabled === undefined || habit.enabled === null) errors.push('Missing required field: enabled');

  // ID format
  if (habit.id && !KEBAB_CASE_RE.test(habit.id)) {
    errors.push(`Invalid id format: "${habit.id}" — must be kebab-case (lowercase, hyphens only)`);
  }

  // Enum validation
  if (habit.category && !VALID_CATEGORIES.includes(habit.category)) {
    errors.push(`Invalid category: "${habit.category}" — must be one of: ${VALID_CATEGORIES.join(', ')}`);
  }
  if (habit.trigger && !VALID_TRIGGERS.includes(habit.trigger)) {
    errors.push(`Invalid trigger: "${habit.trigger}" — must be one of: ${VALID_TRIGGERS.join(', ')}`);
  }
  if (habit.severity && !VALID_SEVERITIES.includes(habit.severity)) {
    errors.push(`Invalid severity: "${habit.severity}" — must be one of: ${VALID_SEVERITIES.join(', ')}`);
  }

  // Check type + param consistency
  if (habit.check) {
    if (!VALID_CHECK_TYPES.includes(habit.check.type)) {
      errors.push(`Invalid check.type: "${habit.check.type}" — must be one of: ${VALID_CHECK_TYPES.join(', ')}`);
    }
    const params = habit.check.params || {};
    switch (habit.check.type) {
      case 'tool-called':
        if (!params.tools || !Array.isArray(params.tools) || params.tools.length === 0) {
          errors.push('check.type "tool-called" requires check.params.tools[] (non-empty array)');
        }
        break;
      case 'file-exists':
      case 'file-modified':
        if (!params.patterns || !Array.isArray(params.patterns) || params.patterns.length === 0) {
          errors.push(`check.type "${habit.check.type}" requires check.params.patterns[] (non-empty array)`);
        }
        if (habit.check.type === 'file-modified') {
          if (params.linePattern !== undefined && !isValidRegex(params.linePattern)) {
            errors.push('check.params.linePattern is not a valid regular expression');
          }
          if (params.when !== undefined) {
            if (!params.when || !Array.isArray(params.when.patterns) || params.when.patterns.length === 0) {
              errors.push('check.params.when requires patterns[] (non-empty array)');
            } else if (params.when.linePattern !== undefined && !isValidRegex(params.when.linePattern)) {
              errors.push('check.params.when.linePattern is not a valid regular expression');
            }
          }
        }
        break;
      case 'commit-message-format':
        if (!params.messagePatterns || !Array.isArray(params.messagePatterns) || params.messagePatterns.length === 0) {
          errors.push('check.type "commit-message-format" requires check.params.messagePatterns[] (non-empty array)');
        }
        break;
    }
  }

  return { valid: errors.length === 0, errors };
}

// ═══════════════════════════════════════════════════════════════════
// WRITE OPERATIONS
// ═══════════════════════════════════════════════════════════════════

const SEED_HABIT_IDS = new Set(SEED_HABITS.map(h => h.id));

export function isSeedHabit(id: string): boolean {
  return SEED_HABIT_IDS.has(id);
}

export function saveHabit(rootDir: string, habit: HabitDefinition, scope: 'project' | 'global' = 'project'): string {
  const baseDir = scope === 'global'
    ? path.join(process.env.HOME || process.env.USERPROFILE || '~', '.paradigm', 'habits')
    : path.join(rootDir, '.paradigm', 'habits');

  if (!fs.existsSync(baseDir)) {
    safeMkdirAt(baseDir, { root: rootDir });
  }

  stampProvenance(habit, 'habit');
  safeId(habit.id, 'habit');
  const filePath = path.join(baseDir, `${habit.id}.habit`);
  const content = yaml.dump(habit, { lineWidth: 120, noRefs: true });
  writeStateFile(filePath, content, { root: rootDir });

  // Invalidate cache so next load picks up the change
  invalidateHabitsCache(rootDir);

  return filePath;
}

export function removeHabit(rootDir: string, id: string): { removed: boolean; reason?: string } {
  if (!isSafeId(id)) return { removed: false, reason: 'not a valid habit id' };
  if (isSeedHabit(id)) {
    return { removed: false, reason: `"${id}" is a seed habit and cannot be removed. Use overrides in habits.yaml to disable it.` };
  }

  // Check project habits dir
  const projectPath = path.join(rootDir, '.paradigm', 'habits', `${id}.habit`);
  if (fs.existsSync(projectPath)) {
    removeStateFile(projectPath, { root: rootDir });
    invalidateHabitsCache(rootDir);
    return { removed: true };
  }

  // Check global habits dir
  const home = process.env.HOME || process.env.USERPROFILE || '~';
  const globalPath = path.join(home, '.paradigm', 'habits', `${id}.habit`);
  if (fs.existsSync(globalPath)) {
    removeStateFile(globalPath, { root: rootDir });
    invalidateHabitsCache(rootDir);
    return { removed: true };
  }

  return { removed: false, reason: `No .habit file found for "${id}". It may be defined in habits.yaml — edit that file directly.` };
}

// ═══════════════════════════════════════════════════════════════════
// EVALUATOR
// ═══════════════════════════════════════════════════════════════════

export function evaluateHabits(
  habits: HabitDefinition[],
  trigger: HabitTrigger,
  context: EvaluationContext,
  platform?: string,
  /** Unused since 9.0 (it once looked up graduation state); kept so callers need not change. */
  _rootDir?: string
): EvaluationResult {
  let activeHabits = getHabitsByTrigger(habits, trigger);
  if (platform) {
    activeHabits = activeHabits.filter((h) => !h.platforms || h.platforms.includes(platform));
  }

  const evaluations: HabitEvaluation[] = activeHabits.map((h) => evaluateHabit(h, context));

  const followed = evaluations.filter((e) => e.result === 'followed').length;
  const skipped = evaluations.filter((e) => e.result === 'skipped').length;
  const partial = evaluations.filter((e) => e.result === 'partial').length;
  const unknown = evaluations.filter((e) => e.result === 'unknown').length;
  const blockingViolations = blockingEvaluations(evaluations).length;

  return {
    trigger,
    evaluations,
    summary: { total: evaluations.length, followed, skipped, partial, unknown, blockingViolations },
    blocksCompletion: blockingViolations > 0,
  };
}

/**
 * The evaluations that block: a `block` habit whose check was violated
 * (`skipped`). `unknown` and `partial` never block: there is nothing to act on.
 * The one rule for the summary and for every writer of `.habits-blocking`.
 */
export function blockingEvaluations(evaluations: HabitEvaluation[]): HabitEvaluation[] {
  return evaluations.filter((e) => e.result === 'skipped' && e.habit.severity === 'block');
}

/**
 * Build a context. A field the caller leaves out stays `undefined` (not known),
 * and the checks that read it answer `unknown`. Pass `[]` or `false` only when
 * that is what was observed.
 */
export function buildEvaluationContext(params: {
  toolsCalled?: string[];
  toolsCalledComplete?: boolean;
  filesModified?: string[];
  symbolsTouched?: string[];
  loreRecorded?: boolean;
  hasPortalRoutes?: boolean;
  taskAddsRoutes?: boolean;
  taskDescription?: string;
  gitClean?: boolean;
  commitMessage?: string;
  hasFlowCoverage?: boolean;
  aspectAnchorsValid?: boolean;
  lineChanged?: (filePattern: string, linePattern: string) => boolean | undefined;
}): EvaluationContext {
  return {
    // 7.13: normalize family forms (paradigm_lore({op:'record'})) to canonical
    // legacy names; ambiguous bare family names are kept verbatim.
    toolsCalled: params.toolsCalled?.flatMap((t) => {
      const c = canonicalizeToolRef(t);
      return c.length === 1 ? c : [t];
    }),
    toolsCalledComplete: params.toolsCalledComplete,
    filesModified: params.filesModified || [],
    symbolsTouched: params.symbolsTouched,
    loreRecorded: params.loreRecorded,
    hasPortalRoutes: params.hasPortalRoutes || false,
    taskAddsRoutes: params.taskAddsRoutes,
    taskDescription: params.taskDescription,
    gitClean: params.gitClean,
    commitMessage: params.commitMessage,
    hasFlowCoverage: params.hasFlowCoverage,
    aspectAnchorsValid: params.aspectAnchorsValid,
    lineChanged: params.lineChanged,
  };
}

function evaluateHabit(habit: HabitDefinition, ctx: EvaluationContext): HabitEvaluation {
  switch (habit.check.type) {
    case 'tool-called': return evalToolCalled(habit, ctx);
    case 'file-exists': return evalFileExists(habit, ctx);
    case 'file-modified': return evalFileModified(habit, ctx);
    case 'lore-recorded': return evalLoreRecorded(habit, ctx);
    case 'symbols-registered': return evalSymbolsRegistered(habit, ctx);
    case 'gates-declared': return evalGatesDeclared(habit, ctx);
    case 'tests-exist': return evalTestsExist(habit, ctx);
    case 'git-clean': return evalGitClean(habit, ctx);
    case 'commit-message-format': return evalCommitMessageFormat(habit, ctx);
    case 'flow-coverage': return evalFlowCoverage(habit, ctx);
    case 'context-checked': return evalContextChecked(habit, ctx);
    case 'aspect-anchored': return evalAspectAnchored(habit, ctx);
    default: {
      // Compile-time guard: a type added to HABIT_CHECK_TYPES needs a case here.
      const unhandled: never = habit.check.type;
      return { habit, result: 'unknown', reason: `Unknown check: ${String(unhandled)}` };
    }
  }
}

// ── Tool-call knowledge ──────────────────────────────────────────────
// `called` answers from what IS recorded; "not called" is only known when the
// record exists and is complete.

function calledAmong(ctx: EvaluationContext, tools: string[]): string[] {
  const seen = ctx.toolsCalled ?? [];
  return tools.filter((t) => canonicalizeToolRef(t).some((c) => seen.includes(c)));
}

function toolRecordKnown(ctx: EvaluationContext): boolean {
  return ctx.toolsCalled !== undefined && ctx.toolsCalledComplete !== false;
}

function noToolRecord(habit: HabitDefinition, ctx: EvaluationContext): HabitEvaluation {
  return {
    habit,
    result: 'unknown',
    reason: ctx.toolsCalled === undefined
      ? 'No record of this session\'s tool calls on this path'
      : 'The tool-call record is capped and may have dropped earlier calls',
  };
}

function evalToolCalled(habit: HabitDefinition, ctx: EvaluationContext): HabitEvaluation {
  const required = habit.check.params.tools || [];
  if (required.length === 0) return { habit, result: 'followed', reason: 'No tools required' };

  // 7.13: a habit may name a legacy tool, a family op, or a bare family
  // (any op of it counts): canonicalize the reference before matching.
  const called = calledAmong(ctx, required);
  if (called.length > 0) return { habit, result: 'followed', reason: `Called: ${called.join(', ')}`, evidence: called };

  if (ctx.filesModified.length === 0 && (ctx.symbolsTouched ?? []).length === 0) {
    return { habit, result: 'followed', reason: 'No modifications, habit not applicable' };
  }
  if (!toolRecordKnown(ctx)) return noToolRecord(habit, ctx);

  return { habit, result: 'skipped', reason: `None of [${required.join(', ')}] were called this session` };
}

/**
 * Paradigm's own files, which a change to does not make the project's work: the hook scripts `paradigm hooks install`
 * writes (.claude/hooks, .cursor/hooks), and everything under .paradigm/ and .warpline/ (session data, generated state).
 */
function isParadigmOwnPath(f: string): boolean {
  return isInstalledHookScript(f) || /(?:^|\/)\.(?:paradigm|warpline)\//.test(f);
}

function isSourcePath(f: string): boolean {
  return !f.endsWith('.md') && !f.endsWith('.json') && !f.endsWith('.yaml') &&
    !f.endsWith('.yml') && !f.endsWith('.lock') && !f.endsWith('.purpose') &&
    !f.includes('.paradigm/') && !isInstalledHookScript(f);
}

function evalFileExists(habit: HabitDefinition, ctx: EvaluationContext): HabitEvaluation {
  if (ctx.filesModified.length === 0) return { habit, result: 'followed', reason: 'No files modified' };

  const patterns = habit.check.params.patterns || [];
  if (patterns.length === 0) return { habit, result: 'unknown', reason: 'No patterns specified' };
  const matched = ctx.filesModified.filter((f) => patterns.some((p) => matchesPattern(f, p)));
  if (matched.length > 0) return { habit, result: 'followed', reason: `Matching files: ${matched.slice(0, 5).join(', ')}`, evidence: matched.slice(0, 5) };

  const src = ctx.filesModified.filter(isSourcePath);
  if (src.length === 0) return { habit, result: 'followed', reason: 'Only non-source files modified' };

  return { habit, result: 'skipped', reason: `${src.length} source file(s) changed, none of [${patterns.join(', ')}] among the changed files`, evidence: src.slice(0, 5) };
}

function evalLoreRecorded(habit: HabitDefinition, ctx: EvaluationContext): HabitEvaluation {
  const src = ctx.filesModified.filter(isSourcePath);
  if (src.length < 3) return { habit, result: 'followed', reason: 'Session not significant (< 3 source files)' };
  if (ctx.loreRecorded === true || calledAmong(ctx, ['paradigm_lore_record']).length > 0) {
    return { habit, result: 'followed', reason: 'Lore recorded' };
  }
  if (ctx.loreRecorded === undefined) {
    return { habit, result: 'unknown', reason: 'Whether lore was recorded this session is not known on this path' };
  }
  return { habit, result: 'skipped', reason: `${src.length} source files modified, no lore entry`, evidence: src.slice(0, 5) };
}

function evalSymbolsRegistered(habit: HabitDefinition, ctx: EvaluationContext): HabitEvaluation {
  if (ctx.symbolsTouched === undefined) return { habit, result: 'unknown', reason: 'The symbols this change touched were not supplied' };
  if (ctx.symbolsTouched.length === 0) return { habit, result: 'followed', reason: 'No symbols touched' };
  const purposeTools = ['paradigm_purpose_add_component', 'paradigm_purpose_add_signal',
    'paradigm_purpose_add_flow', 'paradigm_purpose_add_gate', 'paradigm_purpose_add_aspect',
    'paradigm_purpose_init'];
  const called = calledAmong(ctx, purposeTools);
  if (called.length > 0) return { habit, result: 'followed', reason: `Purpose tools called: ${called.join(', ')}`, evidence: called };
  if (!toolRecordKnown(ctx)) return noToolRecord(habit, ctx);
  return { habit, result: 'partial', reason: `${ctx.symbolsTouched.length} symbol(s) touched, no purpose registration` };
}

function evalGatesDeclared(habit: HabitDefinition, ctx: EvaluationContext): HabitEvaluation {
  if (ctx.taskAddsRoutes === undefined) return { habit, result: 'unknown', reason: 'Whether this change adds routes was not supplied' };
  if (!ctx.taskAddsRoutes) return { habit, result: 'followed', reason: 'No routes added' };
  if (ctx.hasPortalRoutes) return { habit, result: 'followed', reason: 'Portal.yaml has routes' };
  const gateTools = ['paradigm_gates_for_route', 'paradigm_portal_add_route', 'paradigm_portal_add_gate'];
  const called = calledAmong(ctx, gateTools);
  if (called.length > 0) return { habit, result: 'followed', reason: `Gate tools called: ${called.join(', ')}`, evidence: called };
  if (!toolRecordKnown(ctx)) return noToolRecord(habit, ctx);
  return { habit, result: 'skipped', reason: 'Routes added without gate declarations' };
}

function evalTestsExist(habit: HabitDefinition, ctx: EvaluationContext): HabitEvaluation {
  if (ctx.filesModified.length === 0) return { habit, result: 'followed', reason: 'No files modified' };
  const tests = ctx.filesModified.filter((f) =>
    f.includes('.test.') || f.includes('.spec.') || f.includes('/tests/') ||
    f.includes('/test/') || f.includes('__tests__')
  );
  if (tests.length > 0) return { habit, result: 'followed', reason: `Test files: ${tests.length}`, evidence: tests.slice(0, 5) };
  const src = ctx.filesModified.filter((f) =>
    !f.endsWith('.md') && !f.endsWith('.json') && !f.endsWith('.yaml') &&
    !f.endsWith('.lock') && !f.endsWith('.purpose') && !f.includes('.paradigm/') &&
    !f.includes('node_modules/')
  );
  if (src.length === 0) return { habit, result: 'followed', reason: 'No source files to test' };
  return { habit, result: 'partial', reason: `${src.length} source file(s), no test files updated`, evidence: src.slice(0, 5) };
}

/**
 * One file pattern rule for file-modified and file-exists. With a `*` the
 * pattern is a glob over the whole root-relative path (`**` crosses folders,
 * `*` stays inside one). Without one it is the older rule: the path contains
 * the pattern, or the file name equals it.
 */
export function matchesPattern(file: string, pattern: string): boolean {
  const f = file.replace(/\\/g, '/');
  if (!pattern.includes('*')) return f.includes(pattern) || path.posix.basename(f) === pattern;
  const source = pattern
    .split(/(\*\*\/|\*\*|\*)/)
    .map((part) => {
      if (part === '**/') return '(?:.*/)?';
      if (part === '**') return '.*';
      if (part === '*') return '[^/]*';
      return part.replace(/[.+?^${}()|[\]\\]/g, '\\$&');
    })
    .join('');
  return new RegExp(`^${source}$`).test(f);
}

/**
 * file-modified. The habit applies when its precondition holds (`when`: a
 * changed file matches, and with `when.linePattern` its diff changes a matching
 * line); without `when` it applies to any change. It is followed when a changed
 * file matches `patterns` (and, with `linePattern`, its diff changes a matching
 * line), skipped when none does, unknown when a line question cannot be
 * answered. Without `when`, a change made only to Paradigm's own files
 * (isParadigmOwnPath) does not apply it. A skipped `block` habit blocks on every trigger, on-stop included:
 * the caller's file list covers uncommitted and untracked files.
 */
function evalFileModified(habit: HabitDefinition, ctx: EvaluationContext): HabitEvaluation {
  if (ctx.filesModified.length === 0) return { habit, result: 'followed', reason: 'No files modified' };

  const params = habit.check.params;
  const patterns = params.patterns || [];
  if (patterns.length === 0) return { habit, result: 'unknown', reason: 'No patterns specified' };

  // Without `when` the habit applies to a change of the project's own files. A change made only by Paradigm
  // (its installed hook scripts, .paradigm/, .warpline/) is not one: such a habit is not triggered by it.
  if (!params.when && ctx.filesModified.every(isParadigmOwnPath)) {
    return { habit, result: 'followed', reason: 'Not applicable: only Paradigm\'s own files changed' };
  }

  // `true`: a file matching one of the patterns changed (on a matching line when asked).
  // `undefined`: files match but the line question has no answer.
  const changed = (pats: string[], linePattern?: string): { answer: boolean | undefined; files: string[] } => {
    const files = ctx.filesModified.filter((f) => pats.some((p) => matchesPattern(f, p)));
    if (files.length === 0) return { answer: false, files };
    if (!linePattern) return { answer: true, files };
    if (!ctx.lineChanged) return { answer: undefined, files };
    let sawUnknown = false;
    const hits: string[] = [];
    for (const f of files) {
      const r = ctx.lineChanged(f, linePattern);
      if (r === true) hits.push(f);
      else if (r === undefined) sawUnknown = true;
    }
    if (hits.length > 0) return { answer: true, files: hits };
    return { answer: sawUnknown ? undefined : false, files };
  };

  let whenNote = '';
  if (params.when) {
    const pre = changed(params.when.patterns || [], params.when.linePattern);
    if (pre.answer === undefined) {
      return { habit, result: 'unknown', reason: `Cannot read the diff of ${pre.files.join(', ')} to test the precondition` };
    }
    if (pre.answer === false) {
      return { habit, result: 'followed', reason: `Not applicable: no change to [${params.when.patterns.join(', ')}]${params.when.linePattern ? ' on a matching line' : ''}` };
    }
    whenNote = `${pre.files.join(', ')} changed${params.when.linePattern ? ' on a matching line' : ''}; `;
  }

  const req = changed(patterns, params.linePattern);
  if (req.answer === true) {
    return { habit, result: 'followed', reason: `${whenNote}matching files: ${req.files.join(', ')}`, evidence: req.files };
  }
  if (req.answer === undefined) {
    return { habit, result: 'unknown', reason: `Cannot read the diff of ${req.files.join(', ')} to test the required line` };
  }
  return {
    habit,
    result: 'skipped',
    reason: `${whenNote}none of [${patterns.join(', ')}] ${params.linePattern ? 'changed on a matching line' : 'is among the changed files'}`,
  };
}

function evalGitClean(habit: HabitDefinition, ctx: EvaluationContext): HabitEvaluation {
  if (ctx.filesModified.length === 0) return { habit, result: 'followed', reason: 'No files modified' };

  // The Stop hook runs before the commit, so uncommitted changes are expected:
  // a clean tree cannot be asked for there. Not judged, and said so.
  if (habit.trigger === 'on-stop') {
    return { habit, result: 'unknown', reason: 'git-clean cannot be judged on-stop (the turn ends before the commit); use the on-commit or postflight trigger' };
  }

  if (ctx.gitClean === undefined) {
    return { habit, result: 'unknown', reason: 'Git status not available' };
  }
  if (ctx.gitClean) {
    return { habit, result: 'followed', reason: 'Working tree is clean, changes committed' };
  }
  return { habit, result: 'skipped', reason: 'Uncommitted changes in working tree' };
}

function evalCommitMessageFormat(habit: HabitDefinition, ctx: EvaluationContext): HabitEvaluation {
  if (!ctx.commitMessage) {
    return { habit, result: 'unknown', reason: 'No commit message was supplied on this path' };
  }
  const patterns = habit.check.params.messagePatterns || [
    '^(feat|fix|refactor|chore|docs|test|style|perf|ci|build)\\(',
    'Symbols:',
  ];
  const matched = patterns.filter((p) => new RegExp(p, 'm').test(ctx.commitMessage!));
  if (matched.length === patterns.length) {
    return { habit, result: 'followed', reason: 'Commit message matches all required patterns', evidence: matched };
  }
  if (matched.length > 0) {
    const missing = patterns.filter((p) => !new RegExp(p, 'm').test(ctx.commitMessage!));
    return { habit, result: 'partial', reason: `Matches ${matched.length}/${patterns.length} patterns. Missing: ${missing.join(', ')}` };
  }
  return { habit, result: 'skipped', reason: 'Commit message does not match required format patterns' };
}

function evalFlowCoverage(habit: HabitDefinition, ctx: EvaluationContext): HabitEvaluation {
  if (ctx.symbolsTouched === undefined) return { habit, result: 'unknown', reason: 'The symbols this change touched were not supplied' };
  const componentSymbols = ctx.symbolsTouched.filter((s) => s.startsWith('#'));
  if (componentSymbols.length < 3) {
    return { habit, result: 'followed', reason: 'Fewer than 3 components touched, flow not required' };
  }
  if (ctx.hasFlowCoverage === true) {
    return { habit, result: 'followed', reason: 'Flow coverage exists for multi-component changes' };
  }
  const called = calledAmong(ctx, ['paradigm_flow_check', 'paradigm_flows_affected', 'paradigm_purpose_add_flow']);
  if (called.length > 0) {
    return { habit, result: 'followed', reason: `Flow tools called: ${called.join(', ')}`, evidence: called };
  }
  if (ctx.hasFlowCoverage === undefined) {
    return { habit, result: 'unknown', reason: 'Whether a flow covers these components was not supplied' };
  }
  return { habit, result: 'skipped', reason: `${componentSymbols.length} components touched without flow coverage`, evidence: componentSymbols.slice(0, 5) };
}

function evalContextChecked(habit: HabitDefinition, ctx: EvaluationContext): HabitEvaluation {
  const contextTools = habit.check.params.contextTools || [
    'paradigm_session_health', 'paradigm_session_recover', 'paradigm_session_checkpoint',
  ];
  const called = calledAmong(ctx, contextTools);
  if (called.length > 0) {
    return { habit, result: 'followed', reason: `Context tools called: ${called.join(', ')}`, evidence: called };
  }
  if (ctx.filesModified.length === 0 && (ctx.symbolsTouched ?? []).length === 0) {
    return { habit, result: 'followed', reason: 'No modifications, context check not applicable' };
  }
  if (!toolRecordKnown(ctx)) return noToolRecord(habit, ctx);
  return { habit, result: 'skipped', reason: 'No context/session tools called during session' };
}

function evalAspectAnchored(habit: HabitDefinition, ctx: EvaluationContext): HabitEvaluation {
  if (ctx.symbolsTouched === undefined) return { habit, result: 'unknown', reason: 'The symbols this change touched were not supplied' };
  const aspects = ctx.symbolsTouched.filter((s) => s.startsWith('~'));
  if (aspects.length === 0) {
    return { habit, result: 'followed', reason: 'No aspects touched' };
  }
  if (ctx.aspectAnchorsValid === true) {
    return { habit, result: 'followed', reason: 'Aspect anchors validated and valid' };
  }
  if (calledAmong(ctx, ['paradigm_aspect_check']).length > 0) {
    return { habit, result: 'followed', reason: 'paradigm_aspect (op: check) was called to validate anchors' };
  }
  if (ctx.aspectAnchorsValid === undefined) {
    return { habit, result: 'unknown', reason: 'Whether the touched aspects\' anchors are valid was not supplied' };
  }
  return { habit, result: 'skipped', reason: `${aspects.length} aspect(s) touched without anchor validation`, evidence: aspects.slice(0, 5) };
}

// ═══════════════════════════════════════════════════════════════════
// DIFF PROBE (for file-modified `linePattern`)
// ═══════════════════════════════════════════════════════════════════

/**
 * The `lineChanged` answer for a project, from git: whether the uncommitted
 * diff of `file` (against HEAD) adds or removes a line matching `linePattern`.
 * An untracked file counts every line as added. Undefined when git cannot
 * answer (not a repository, no HEAD, the pattern does not compile). Answers
 * are cached per file for the life of the probe.
 */
export function makeGitLineProbe(rootDir: string): (file: string, linePattern: string) => boolean | undefined {
  const cache = new Map<string, string[] | undefined>();
  const changedLines = (file: string): string[] | undefined => {
    if (cache.has(file)) return cache.get(file);
    let lines: string[] | undefined;
    try {
      const out = gitRead(['-c', 'core.quotePath=false', 'diff', '--no-color', '-U0', 'HEAD', '--', file], {
        cwd: rootDir,
        encoding: 'utf8',
        timeout: 5000,
        stdio: ['ignore', 'pipe', 'ignore'],
      });
      lines = out
        .split('\n')
        .filter((l) => (l.startsWith('+') || l.startsWith('-')) && !l.startsWith('+++') && !l.startsWith('---'))
        .map((l) => l.slice(1));
      if (lines.length === 0) {
        // Not in the tracked diff: an untracked file is all additions.
        const tracked = gitRead(['ls-files', '--', file], {
          cwd: rootDir, encoding: 'utf8', timeout: 5000, stdio: ['ignore', 'pipe', 'ignore'],
        }).trim();
        const abs = path.join(rootDir, file);
        if (!tracked && fs.existsSync(abs)) lines = fs.readFileSync(abs, 'utf8').split('\n');
      }
    } catch {
      lines = undefined;
    }
    cache.set(file, lines);
    return lines;
  };
  return (file, linePattern) => {
    let re: RegExp;
    try {
      re = new RegExp(linePattern);
    } catch {
      return undefined;
    }
    const lines = changedLines(file);
    if (lines === undefined) return undefined;
    return lines.some((l) => re.test(l.replace(/\r$/, '')));
  };
}
