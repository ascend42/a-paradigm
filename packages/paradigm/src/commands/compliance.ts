/**
 * paradigm compliance-check — Unified compliance checker for stop hooks
 *
 * Consolidates 3 separate Node.js subprocess calls into a single process:
 *   1. habits check (on-stop trigger with recording)
 *   2. drift check (aspect anchor drift detection with auto-heal)
 *   3. portal check (gate implementation compliance)
 *
 * Returns combined JSON result for shell hook consumption.
 */

import * as fs from 'fs';
import * as path from 'path';
import chalk from 'chalk';
import * as yaml from 'js-yaml';
import { out, header, kv } from '../utils/cli-output.js';
import { describeFileListSource } from '../core/project-files.js';
import {
  loadHabits,
  evaluateHabits,
  buildEvaluationContext,
  blockingEvaluations,
  readSessionFacts,
  type HabitTrigger,
} from '../core/habits/index.js';

// ════════════════════════════════════════════════════════════════════
// Types
// ════════════════════════════════════════════════════════════════════

interface HabitsResult {
  trigger: string;
  evaluation: {
    total: number;
    followed: number;
    skipped: number;
    partial: number;
    unknown: number;
    blockingViolations: number;
    blocksCompletion: boolean;
  };
  /** How the habit context was scoped, and each fact that could not be read. */
  session: { id: string | null; filesScope: 'session' | 'tree'; notKnown: string[] };
  habits: Array<{
    id: string;
    name: string;
    category: string;
    severity: string;
    result: string;
    reason: string;
    evidence?: unknown;
  }>;
  recorded: number;
}

interface DriftResult {
  driftedCount: number;
  healedCount: number;
  cleanCount: number;
  missingCount: number;
  details: Array<{
    aspectId: string;
    path: string;
    startLine: number;
    endLine: number;
    status: string;
    autoHealed?: boolean;
  }>;
  error?: string;
}

interface PortalResult {
  status: string;
  declaredButUnusedCount: number;
  usedButUndeclaredCount: number;
  properlyDeclaredCount: number;
  declaredButUnused: string[];
  usedButUndeclared: string[];
  properlyDeclared: string[];
  /**
   * v5.37.12: surfaced when portal.yaml exists but cannot be parsed. Contains
   * a redacted classifier only — never raw file contents. Stop hook reads
   * errorClass to emit a redacted "portal.yaml unparseable (duplicate-key)"
   * message instead of listing the synthetic sentinel as a gate name.
   */
  portalError?: {
    kind: 'unparseable';
    errorClass: 'duplicate-key' | 'syntax' | 'other';
    detail: string;
  };
  /**
   * v5.38.0: near-match suggestions for undeclared / unused gates. Safe for
   * local CLI output (user has portal.yaml on disk) but must not leak into
   * telemetry.
   */
  suggestions?: Array<{ gate: string; didYouMean: string; distance: number }>;
}

interface PostflightResult {
  sessionEntries: number;
  agentsProcessed: string[];
  journalsWritten: number;
  journalsByAgent: Record<string, number>;
  promoted: number;
  promotedByAgent: Record<string, number>;
  dryRun: boolean;
}

interface Violation {
  message: string;
  source: 'habits' | 'drift' | 'portal';
  file?: string;
  severity: 'blocking' | 'advisory';
}

interface ComplianceCheckResult {
  habits: HabitsResult | null;
  drift: DriftResult | null;
  portal: PortalResult | null;
  violations: string[];
  structuredViolations: Violation[];
  postflight?: PostflightResult | null;
  /** Present only with --timings. */
  timings?: ComplianceTimings;
}

/** One timed section. A dotted name ("habits.git-status") is part of its parent ("habits"). */
export interface SectionTiming {
  section: string;
  ms: number;
}

export interface ComplianceTimings {
  /**
   * Where the portal check's file list came from. 'walk' with a fallbackReason
   * means git was not used; absent when the portal check did not run.
   */
  fileList?: { source: 'git' | 'walk'; files: number; fallbackReason?: string };
  /** Process start to the command body: Node start-up, the CLI entry file and this module's imports. */
  startupMs: number;
  /** The command body, start to the point the result is ready to print. */
  commandMs: number;
  sections: SectionTiming[];
}

/**
 * Section timer for --timings. Top-level sections run one after another, so
 * commandMs minus their sum is time spent between them.
 */
export class SectionTimer {
  readonly sections: SectionTiming[] = [];
  fileList?: ComplianceTimings['fileList'];
  fileListText?: string;

  record(section: string, ms: number): void {
    this.sections.push({ section, ms: Math.round(ms * 10) / 10 });
  }

  async time<T>(section: string, fn: () => T | Promise<T>): Promise<T> {
    const start = performance.now();
    try {
      return await fn();
    } finally {
      this.record(section, performance.now() - start);
    }
  }

  timeSync<T>(section: string, fn: () => T): T {
    const start = performance.now();
    try {
      return fn();
    } finally {
      this.record(section, performance.now() - start);
    }
  }
}

// ════════════════════════════════════════════════════════════════════
// Helpers
// ════════════════════════════════════════════════════════════════════

/**
 * Extract a file path from a violation message string, if one is present.
 * Matches common patterns like `/path/to/file.ts`, `src/foo/bar.js`, etc.
 */
function extractFilePath(message: string): string | undefined {
  // Match relative or absolute paths with file extensions
  const match = message.match(/(?:^|\s)((?:\/|\.\/|[a-zA-Z0-9_-]+\/)[^\s,;:'"]+\.[a-zA-Z]{1,10})\b/);
  return match?.[1];
}

// ════════════════════════════════════════════════════════════════════
// Habits check (inline — no subprocess)
// ════════════════════════════════════════════════════════════════════

async function runHabitsCheck(
  rootDir: string,
  trigger: HabitTrigger,
  timer: SectionTimer,
): Promise<HabitsResult | null> {
  try {
    const habits = timer.timeSync('habits.load', () => loadHabits(rootDir));

    // What the session left on disk (ledger, breadcrumbs, lore entries): the
    // Stop hook exports PARADIGM_SESSION_ID. A fact that cannot be read stays
    // undefined and the habits that need it answer `unknown`.
    const facts = timer.timeSync('habits.session-facts', () => readSessionFacts(rootDir));
    const filesModified = facts.filesModified;

    // Check portal.yaml for routes
    const portalPath = path.join(rootDir, 'portal.yaml');
    let hasPortalRoutes = false;
    if (fs.existsSync(portalPath)) {
      try {
        const portalContent = fs.readFileSync(portalPath, 'utf8');
        const portal = yaml.load(portalContent) as Record<string, unknown>;
        hasPortalRoutes = portal?.routes != null && Object.keys(portal.routes as object).length > 0;
      } catch {
        // Ignore parse errors
      }
    }

    // Not fed on this path, so not passed: symbolsTouched (deriving it needs
    // the index, too slow for the Stop budget), taskAddsRoutes (no task here),
    // commitMessage, hasFlowCoverage, aspectAnchorsValid.
    const evalContext = buildEvaluationContext({
      toolsCalled: facts.toolsCalled,
      toolsCalledComplete: facts.toolsCalledComplete,
      filesModified,
      loreRecorded: facts.loreRecorded,
      hasPortalRoutes,
      gitClean: facts.gitClean,
      lineChanged: facts.lineChanged,
    });

    const evaluation = timer.timeSync('habits.evaluate', () => evaluateHabits(habits, trigger, evalContext));

    // Record practice events (best-effort)
    let recordedCount = 0;
    const recordStart = performance.now();
    if (evaluation.evaluations.length > 0) {
      try {
        const sentinelDir = path.join(rootDir, '.paradigm', 'sentinel');
        if (fs.existsSync(sentinelDir)) {
          const { SentinelStorage } = await import('@a-company/sentinel');
          const storage = new SentinelStorage(sentinelDir);

          for (const e of evaluation.evaluations) {
            if (e.result === 'unknown') continue; // not an observation of practice
            storage.recordPracticeEvent({
              habitId: e.habit.id,
              habitCategory: e.habit.category,
              result: e.result,
              engineer: 'agent',
              sessionId: `cli-${Date.now().toString(36)}`,
              symbolsTouched: [],
              filesModified,
              notes: e.reason,
            });
            recordedCount++;
          }
        }
      } catch {
        // Recording is best-effort
      }
    }
    timer.record('habits.sentinel-record', performance.now() - recordStart);

    // Write/clear .habits-blocking marker
    const markerPath = path.join(rootDir, '.paradigm', '.habits-blocking');
    try {
      if (trigger === 'on-stop' && evaluation.blocksCompletion) {
        const blocking = blockingEvaluations(evaluation.evaluations)
          .map((e) => `${e.habit.name}: ${e.reason}`);
        fs.writeFileSync(markerPath, blocking.join('\n'), 'utf8');
      } else if (trigger === 'on-stop') {
        if (fs.existsSync(markerPath)) fs.unlinkSync(markerPath);
      }
    } catch {
      // Marker file is best-effort
    }

    // Write/clear .habits-warned: the `warn` habits this Stop found missed.
    // Until 9.0 a warn result went only into the JSON and the practice events,
    // which no hook reads, so `warn` reached nobody. The Stop hook now prints
    // these lines in its advisory (paradigm-common.sh, after Check 8).
    const warnedPath = path.join(rootDir, '.paradigm', '.habits-warned');
    try {
      const warned = trigger === 'on-stop'
        ? evaluation.evaluations
          .filter((e) => e.habit.severity === 'warn' && (e.result === 'skipped' || e.result === 'partial'))
          .map((e) => `${e.habit.name}: ${e.reason}`.replace(/\s+/g, ' ').slice(0, 240))
        : [];
      if (warned.length > 0) fs.writeFileSync(warnedPath, warned.join('\n'), 'utf8');
      else if (trigger === 'on-stop' && fs.existsSync(warnedPath)) fs.unlinkSync(warnedPath);
    } catch {
      // Marker file is best-effort
    }

    return {
      trigger,
      evaluation: {
        total: evaluation.summary.total,
        followed: evaluation.summary.followed,
        skipped: evaluation.summary.skipped,
        partial: evaluation.summary.partial,
        unknown: evaluation.summary.unknown,
        blockingViolations: evaluation.summary.blockingViolations,
        blocksCompletion: evaluation.blocksCompletion,
      },
      session: { id: facts.sessionId ?? null, filesScope: facts.filesScope, notKnown: facts.notKnown },
      habits: evaluation.evaluations.map((e) => ({
        id: e.habit.id,
        name: e.habit.name,
        category: e.habit.category,
        severity: e.habit.severity,
        result: e.result,
        reason: e.reason,
        evidence: e.evidence,
      })),
      recorded: recordedCount,
    };
  } catch {
    return null;
  }
}

// ════════════════════════════════════════════════════════════════════
// Drift check (inline — no subprocess)
// ════════════════════════════════════════════════════════════════════

async function runDriftCheck(
  rootDir: string,
  autoHeal: boolean,
): Promise<DriftResult | null> {
  const dbPath = path.join(rootDir, '.paradigm', 'aspect-graph.db');

  if (!fs.existsSync(dbPath)) {
    return { driftedCount: 0, healedCount: 0, cleanCount: 0, missingCount: 0, details: [] };
  }

  try {
    // Import and run the drift check command in-process, capturing its JSON output
    const { driftCheckCommand } = await import('./drift.js');
    let capturedJson = '';
    const origLog = console.log;
    console.log = (msg: string) => { capturedJson = msg; };
    try {
      await driftCheckCommand({ json: true, autoHeal });
    } finally {
      console.log = origLog;
    }
    if (capturedJson) {
      return JSON.parse(capturedJson) as DriftResult;
    }
    return null;
  } catch {
    return null;
  }
}

// ════════════════════════════════════════════════════════════════════
// Portal check (inline — no subprocess)
// ════════════════════════════════════════════════════════════════════

async function runPortalCheck(rootDir: string, timer: SectionTimer): Promise<PortalResult | null> {
  if (!fs.existsSync(path.join(rootDir, 'portal.yaml'))) {
    return null;
  }

  try {
    const { checkPortalCompliance } = await import('../core/portal-compliance.js');
    const report = await checkPortalCompliance(rootDir, {
      onTiming: (section, ms) => timer.record(`portal.${section}`, ms),
      onFileList: (list) => {
        timer.fileList = { source: list.source, files: list.files.length, ...(list.fallbackReason ? { fallbackReason: list.fallbackReason } : {}) };
        timer.fileListText = describeFileListSource(list);
      },
    });

    return {
      status: report.status,
      declaredButUnusedCount: report.declaredButUnused.length,
      usedButUndeclaredCount: report.usedButUndeclared.length,
      properlyDeclaredCount: report.properlyDeclared.length,
      declaredButUnused: report.declaredButUnused,
      usedButUndeclared: report.usedButUndeclared,
      properlyDeclared: report.properlyDeclared,
      portalError: report.portalError,
      // v5.38.0: propagate near-match suggestions (redacted-safe for local CLI).
      ...(report.nearMatches && report.nearMatches.length > 0
        ? {
            suggestions: report.nearMatches.map(m => ({
              gate: m.gate,
              didYouMean: m.didYouMean,
              distance: m.distance,
            })),
          }
        : {}),
    };
  } catch {
    return null;
  }
}

// ════════════════════════════════════════════════════════════════════
// Postflight learning pass (inline — no subprocess)
// ════════════════════════════════════════════════════════════════════

async function runPostflightLearn(rootDir: string): Promise<PostflightResult | null> {
  try {
    const { runPostflightLearning } = await import('../../../paradigm-mcp/src/tools/ambient.js');
    const result = await runPostflightLearning(rootDir);
    return result as PostflightResult;
  } catch {
    return null;
  }
}

// ════════════════════════════════════════════════════════════════════
// Combined compliance check command
// ════════════════════════════════════════════════════════════════════

export async function complianceCheckCommand(options: {
  json?: boolean;
  autoHeal?: boolean;
  trigger?: string;
  learn?: boolean;
  timings?: boolean;
}): Promise<void> {
  // performance.now() counts from process start, so this is the start-up cost
  const startupMs = performance.now();
  const timer = new SectionTimer();
  const rootDir = process.cwd();
  const trigger = (options.trigger || 'on-stop') as HabitTrigger;
  const autoHeal = options.autoHeal !== false;
  const violations: string[] = [];
  const structuredViolations: Violation[] = [];

  // Run all three checks sequentially in the same process
  const habitsResult = await timer.time('habits', () => runHabitsCheck(rootDir, trigger, timer));
  const driftResult = await timer.time('drift', () => runDriftCheck(rootDir, autoHeal));
  const portalResult = await timer.time('portal', () => runPortalCheck(rootDir, timer));

  // Collect violations from habits
  if (habitsResult?.evaluation.blocksCompletion) {
    const blocking = habitsResult.habits
      .filter((h) => h.result === 'skipped' && h.severity === 'block');
    for (const h of blocking) {
      const msg = `Blocking habit not satisfied: ${h.name} — ${h.reason}`;
      violations.push(msg);
      structuredViolations.push({
        message: msg,
        source: 'habits',
        file: extractFilePath(h.reason),
        severity: 'blocking',
      });
    }
  }

  // Collect violations from drift
  if (driftResult && driftResult.driftedCount > 0) {
    const msg = `${driftResult.driftedCount} aspect anchor(s) have drifted (content genuinely changed). Run paradigm_aspect (op: check) to review.`;
    violations.push(msg);
    // Add per-file violations for each drifted anchor
    for (const d of driftResult.details.filter((dd) => dd.status === 'drifted')) {
      structuredViolations.push({
        message: `Aspect ~${d.aspectId} drifted at lines ${d.startLine}-${d.endLine}`,
        source: 'drift',
        file: d.path,
        severity: 'advisory',
      });
    }
    if (structuredViolations.filter((v) => v.source === 'drift').length === 0) {
      structuredViolations.push({
        message: msg,
        source: 'drift',
        severity: 'advisory',
      });
    }
  }

  // Collect violations from portal
  // v5.37.12: handle the portal-unparseable sentinel separately so we emit a
  // redacted classifier-only message, never the sentinel or raw file contents.
  if (portalResult && portalResult.portalError?.kind === 'unparseable') {
    const cls = portalResult.portalError.errorClass;
    const msg = `portal.yaml unparseable: ${cls} — run 'paradigm doctor' for details`;
    violations.push(msg);
    structuredViolations.push({
      message: msg,
      source: 'portal',
      file: 'portal.yaml',
      severity: 'blocking',
    });
  } else if (portalResult && portalResult.usedButUndeclaredCount > 0) {
    // Filter the sentinel defensively in case portalError was not propagated.
    const realGates = portalResult.usedButUndeclared.filter(g => g !== '__portal_unparseable__');
    if (realGates.length > 0) {
      const msg = `${realGates.length} gate(s) used in code but not declared in portal.yaml: ${realGates.join(', ')}`;
      violations.push(msg);
      for (const gate of realGates) {
        structuredViolations.push({
          message: `Gate ^${gate} used in code but not declared in portal.yaml`,
          source: 'portal',
          file: 'portal.yaml',
          severity: 'blocking',
        });
      }
    }
  }

  // Run postflight learning pass (non-blocking, after compliance checks)
  let postflightResult: PostflightResult | null = null;
  if (options.learn) {
    postflightResult = await timer.time('learn', () => runPostflightLearn(rootDir));
  }

  const timings: ComplianceTimings | undefined = options.timings
    ? {
        startupMs: Math.round(startupMs * 10) / 10,
        commandMs: Math.round((performance.now() - startupMs) * 10) / 10,
        sections: timer.sections,
        ...(timer.fileList ? { fileList: timer.fileList } : {}),
      }
    : undefined;

  const result: ComplianceCheckResult = {
    habits: habitsResult,
    drift: driftResult,
    portal: portalResult,
    violations,
    structuredViolations,
    postflight: options.learn ? postflightResult : undefined,
    // Only with --timings: the default JSON the Stop hooks parse is unchanged
    ...(timings ? { timings } : {}),
  };

  if (options.json) {
    console.log(JSON.stringify(result));
  } else {
    // Human-readable output
    console.log(chalk.magenta('\n  Paradigm Compliance Check\n'));

    if (habitsResult) {
      const { evaluation } = habitsResult;
      const statusColor = evaluation.blocksCompletion ? chalk.red : chalk.green;
      console.log(chalk.white('  Habits:'));
      console.log(`    ${statusColor(`${evaluation.followed} followed, ${evaluation.skipped} skipped, ${evaluation.partial} partial`)}`);
      if (evaluation.blockingViolations > 0) {
        console.log(chalk.red(`    ${evaluation.blockingViolations} blocking violation(s)`));
      }
      console.log();
    }

    if (driftResult) {
      console.log(chalk.white('  Drift:'));
      if (driftResult.healedCount > 0) {
        console.log(chalk.green(`    Auto-healed: ${driftResult.healedCount} shifted anchor(s)`));
      }
      if (driftResult.cleanCount > 0) {
        console.log(chalk.green(`    Clean: ${driftResult.cleanCount} anchor(s)`));
      }
      if (driftResult.driftedCount > 0) {
        console.log(chalk.red(`    Drifted: ${driftResult.driftedCount} anchor(s)`));
      }
      if (driftResult.missingCount > 0) {
        console.log(chalk.yellow(`    Missing: ${driftResult.missingCount} anchor file(s)`));
      }
      console.log();
    }

    if (portalResult) {
      console.log(chalk.white('  Portal:'));
      const statusColor = portalResult.status === 'compliant' ? chalk.green
        : portalResult.status === 'warnings' ? chalk.yellow
          : chalk.red;
      console.log(`    Status: ${statusColor(portalResult.status)}`);
      if (portalResult.usedButUndeclaredCount > 0) {
        console.log(chalk.red(`    ${portalResult.usedButUndeclaredCount} undeclared gate(s)`));
      }
      console.log();
    }

    if (postflightResult) {
      console.log(chalk.white('  Postflight Learning:'));
      if (postflightResult.journalsWritten > 0) {
        console.log(chalk.green(`    Journals written: ${postflightResult.journalsWritten}`));
        for (const [agent, count] of Object.entries(postflightResult.journalsByAgent)) {
          if (count > 0) console.log(chalk.gray(`      ${agent}: ${count} entries`));
        }
      } else {
        console.log(chalk.gray('    No verdicts to learn from'));
      }
      if (postflightResult.promoted > 0) {
        console.log(chalk.green(`    Promoted to notebooks: ${postflightResult.promoted}`));
      }
      console.log();
    }

    if (violations.length > 0) {
      console.log(chalk.red(`  ${violations.length} violation(s):`));
      for (const v of violations) {
        console.log(chalk.red(`    - ${v}`));
      }
    } else {
      console.log(chalk.green('  All checks passed.'));
    }

    console.log();

    if (timings) {
      header('Timings');
      kv('start-up', `${timings.startupMs.toFixed(0)} ms`);
      for (const t of timings.sections) {
        kv(t.section.includes('.') ? `  ${t.section}` : t.section, `${t.ms.toFixed(0)} ms`);
      }
      kv('command', `${timings.commandMs.toFixed(0)} ms`);
      if (timer.fileListText) kv('file list', timer.fileListText);
      out('');
    }
  }

  // Exit code 1 if violations
  if (violations.length > 0) {
    process.exitCode = 1;
  }
}
