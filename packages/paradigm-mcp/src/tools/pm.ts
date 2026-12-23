/**
 * PM Governance MCP Tools
 *
 * Two tools for automated compliance enforcement:
 * - paradigm_pm_preflight: Run before starting a task
 * - paradigm_pm_postflight: Run after completing a task
 */

import * as fs from 'fs';
import { gitRead } from '../utils/safe-git.js';
import * as path from 'path';
import {
  searchSymbols,
  getReferencesTo,
  getSymbolsByType,
  checkAspectAnchors,
} from '@a-company/premise-core';
import type { ProjectContext } from '../utils/index-loader.js';
import { trackToolCall } from './context.js';
import {
  loadHabits,
  evaluateHabits,
  buildEvaluationContext,
  blockingEvaluations,
  makeGitLineProbe,
} from '../utils/habits-loader.js';
import { getComplianceRate } from '../utils/practice-store.js';
import { getSessionTracker } from '../utils/session-tracker.js';
import { narrateAllGaps, type CheckResult as GapCheckResult } from '../utils/gap-narrator.js';
import { extractDeclaredGateNames } from '../utils/compliance-checker.js';
import { portalRoutes } from '../utils/portal-routes.js';
import { removeStateFile, writeStateFile } from '../utils/safe-write.js';

// ============================================================================
// Constants
// ============================================================================

const SYMBOL_PATTERN = /[@#$%^!?&~][a-zA-Z][a-zA-Z0-9_-]*/g;

const ROUTE_KEYWORDS = [
  'endpoint', 'route', 'api', 'handler',
  'get', 'post', 'put', 'patch', 'delete',
  'rest', 'crud', 'controller',
];

const ROUTE_FILE_PATTERNS = [
  // Express/Fastify
  /\.(get|post|put|patch|delete)\s*\(\s*['"`]([^'"`]+)['"`]/gi,
  // SvelteKit/Next.js export functions
  /export\s+(async\s+)?function\s+(GET|POST|PUT|PATCH|DELETE)/gi,
];

// ============================================================================
// Tool Definitions
// ============================================================================

export function getPmToolsList() {
  return [
    {
      name: 'paradigm_pm_preflight',
      description:
        'REQUIRED before implementing features. Call with mode="plan" to get the right agents and cost estimate. Skipping this for complex tasks leads to missed security reviews and wasted tokens.\n\nRuns pre-flight compliance checks: extracts affected symbols, runs ripple analysis, checks portal.yaml status, and suggests required agents. Returns affected symbols, ripple summary, gate recommendations, and suggested agents. ~300 tokens.',
      inputSchema: {
        type: 'object',
        properties: {
          task: {
            type: 'string',
            description: 'The task description to analyze for compliance requirements',
          },
        },
        required: ['task'],
      },
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
      },
    },
    {
      name: 'paradigm_pm_postflight',
      description:
        'Run after completing a task to check compliance. Verifies that new components, routes, and events are properly registered in .purpose files and portal.yaml. Flags unregistered symbols and uncaptured wisdom. Returns compliance checklist with pass/fail status for purpose files, portal.yaml, and wisdom capture. ~200 tokens.',
      inputSchema: {
        type: 'object',
        properties: {
          filesModified: {
            type: 'array',
            items: { type: 'string' },
            description: 'List of files modified during the task',
          },
          symbolsTouched: {
            type: 'array',
            items: { type: 'string' },
            description: 'List of symbols (e.g., ["#auth-handler", "^authenticated"]) touched during the task',
          },
        },
        required: ['filesModified', 'symbolsTouched'],
      },
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
      },
    },
  ];
}

// ============================================================================
// Tool Handler
// ============================================================================

export async function handlePmTool(
  name: string,
  args: Record<string, unknown>,
  ctx: ProjectContext
): Promise<{ text: string; handled: boolean }> {
  switch (name) {
    case 'paradigm_pm_preflight': {
      const { task } = args as { task: string };
      const result = await runPreflightCheck(task, ctx);
      const text = JSON.stringify(result, null, 2);
      trackToolCall(text.length, name);
      return { text, handled: true };
    }

    case 'paradigm_pm_postflight': {
      const { filesModified, symbolsTouched } = args as {
        filesModified: string[];
        symbolsTouched: string[];
      };
      const result = runPostflightCheck(filesModified, symbolsTouched, ctx);
      const text = JSON.stringify(result, null, 2);
      trackToolCall(text.length, name);
      return { text, handled: true };
    }

    default:
      return { text: '', handled: false };
  }
}

// ============================================================================
// Preflight Implementation
// ============================================================================

async function runPreflightCheck(task: string, ctx: ProjectContext) {
  const taskLower = task.toLowerCase();

  // 1. Extract symbols from task
  const symbolMatches = task.match(SYMBOL_PATTERN) || [];
  const uniqueSymbols = [...new Set(symbolMatches)];

  const affectedSymbols = uniqueSymbols.map(sym => {
    const results = searchSymbols(ctx.index, sym);
    const found = results.length > 0 ? results[0] : null;
    return {
      symbol: sym,
      exists: !!found,
      type: found?.type,
      description: found?.description,
    };
  });

  // 2. Ripple analysis for existing symbols
  const rippleAnalysis = affectedSymbols
    .filter(s => s.exists)
    .map(s => {
      const directDeps = getReferencesTo(ctx.index, s.symbol);
      const indirectSet = new Set<string>();
      for (const dep of directDeps) {
        const indirect = getReferencesTo(ctx.index, dep.symbol);
        for (const ind of indirect) {
          if (ind.symbol !== s.symbol && !directDeps.find(d => d.symbol === ind.symbol)) {
            indirectSet.add(ind.symbol);
          }
        }
      }

      const total = directDeps.length + indirectSet.size;
      let impact: 'low' | 'medium' | 'high' = 'low';
      if (total > 10) impact = 'high';
      else if (total > 3) impact = 'medium';

      return {
        symbol: s.symbol,
        directDependents: directDeps.length,
        indirectDependents: indirectSet.size,
        impact,
      };
    });

  // 3. Portal status
  const portalStatus = {
    exists: ctx.gateConfig !== null,
    gateCount: 0 as number,
    gates: [] as string[],
    routeCount: 0,
  };

  if (ctx.gateConfig) {
    // gates is Gate[] at runtime (ParsedGateConfig). Use the shape-aware
    // helper to avoid Scenario C (Object.keys-on-array auth-bypass).
    const gateNames = extractDeclaredGateNames(ctx.gateConfig);
    portalStatus.gateCount = gateNames.length;
    portalStatus.gates = gateNames.map(g => `^${g}`);
    // ParsedGateConfig drops routes; portalRoutes() is [] until T-2026-10-22-002.
    portalStatus.routeCount = portalRoutes(ctx.gateConfig).length;
  }

  // 4. Task adds routes?
  const taskAddsRoutes = ROUTE_KEYWORDS.some(k => taskLower.includes(k));

  // 5. Required checks
  const requiredChecks: string[] = [];
  if (affectedSymbols.some(s => s.exists)) {
    requiredChecks.push('ripple-analysis');
  }
  if (taskAddsRoutes) {
    requiredChecks.push('portal-compliance');
  }
  if (uniqueSymbols.some(s => s.startsWith('^'))) {
    requiredChecks.push('gate-validation');
  }
  if (uniqueSymbols.some(s => s.startsWith('!'))) {
    requiredChecks.push('signal-registration');
  }
  requiredChecks.push('purpose-coverage');

  // 6. Active habits — auto-evaluate preflight habits
  let habitsEvaluation: {
    total: number;
    followed: number;
    skipped: number;
    partial: number;
    unknown: number;
    results: Array<{ id: string; name: string; severity: string; result: string; reason: string }>;
  } | null = null;
  let recentCompliance: { rate: number; total: number } | null = null;

  try {
    const habits = loadHabits(ctx.rootDir);
    const tracker = getSessionTracker();
    const stats = tracker.getStats();
    const toolsCalled = [...new Set(stats.toolCalls.map((tc) => tc.toolName))];

    // Preflight: nothing is modified yet and no lore can exist for this task.
    const evalContext = buildEvaluationContext({
      toolsCalled,
      filesModified: [],
      symbolsTouched: uniqueSymbols,
      loreRecorded: false,
      hasPortalRoutes: portalStatus.exists && portalStatus.routeCount > 0,
      taskAddsRoutes,
      taskDescription: task,
    });

    const evalResult = evaluateHabits(habits, 'preflight', evalContext, undefined, ctx.rootDir);
    habitsEvaluation = {
      total: evalResult.summary.total,
      followed: evalResult.summary.followed,
      skipped: evalResult.summary.skipped,
      partial: evalResult.summary.partial,
      unknown: evalResult.summary.unknown,
      results: evalResult.evaluations.map((e) => ({
        id: e.habit.id,
        name: e.habit.name,
        severity: e.habit.severity,
        result: e.result,
        reason: e.reason,
      })),
    };

    const thirtyDaysAgo = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString();
    recentCompliance = await getComplianceRate(ctx.rootDir, { dateFrom: thirtyDaysAgo });
  } catch {
    // Habits are optional
  }

  return {
    task: task.slice(0, 100) + (task.length > 100 ? '...' : ''),
    affectedSymbols,
    rippleAnalysis,
    portalStatus,
    taskAddsRoutes,
    requiredChecks,
    recommendations: buildPreflightRecommendations(affectedSymbols, rippleAnalysis, portalStatus, taskAddsRoutes),
    habits: {
      evaluation: habitsEvaluation,
      recentCompliance: recentCompliance ? {
        rate: recentCompliance.rate,
        totalEvents: recentCompliance.total,
      } : null,
    },
  };
}

function buildPreflightRecommendations(
  symbols: Array<{ symbol: string; exists: boolean }>,
  ripple: Array<{ symbol: string; impact: string }>,
  portal: { exists: boolean; gateCount: number },
  addsRoutes: boolean
): string[] {
  const recs: string[] = [];

  const newSymbols = symbols.filter(s => !s.exists);
  if (newSymbols.length > 0) {
    recs.push(`New symbols detected: ${newSymbols.map(s => s.symbol).join(', ')}. Register in .purpose files after implementation.`);
  }

  const highImpact = ripple.filter(r => r.impact === 'high');
  if (highImpact.length > 0) {
    recs.push(`HIGH IMPACT: ${highImpact.map(r => r.symbol).join(', ')} — review all dependents before modifying.`);
  }

  if (addsRoutes && !portal.exists) {
    recs.push('Task adds routes but no portal.yaml exists. Create one with appropriate ^gates.');
  } else if (addsRoutes) {
    recs.push('Task adds routes. Update portal.yaml with gate entries after implementation.');
  }

  const gateSymbols = symbols.filter(s => s.symbol.startsWith('^') && !s.exists);
  if (gateSymbols.length > 0) {
    recs.push(`New gates referenced: ${gateSymbols.map(s => s.symbol).join(', ')}. Add to portal.yaml.`);
  }

  return recs;
}

// ============================================================================
// Postflight Implementation
// ============================================================================

interface PostflightViolation {
  type: 'missing-purpose' | 'missing-portal-gate' | 'unregistered-symbol' | 'uncaptured-wisdom' | 'stale-aspect' | 'broken-reference';
  severity: 'error' | 'warning';
  message: string;
  file?: string;
  suggestion: string;
}

export function runPostflightCheck(
  filesModified: string[],
  symbolsTouched: string[],
  ctx: ProjectContext
) {
  const violations: PostflightViolation[] = [];

  // 1. Check for new routes without portal.yaml entries
  // Empty until T-2026-10-22-002 (ParsedGateConfig drops routes).
  const declaredRoutes = portalRoutes(ctx.gateConfig).map((r) => r.route);

  for (const file of filesModified) {
    const absPath = path.isAbsolute(file) ? file : path.join(ctx.rootDir, file);
    if (!fs.existsSync(absPath)) continue;

    let content: string;
    try {
      content = fs.readFileSync(absPath, 'utf-8');
    } catch {
      continue;
    }

    for (const pattern of ROUTE_FILE_PATTERNS) {
      pattern.lastIndex = 0;
      let match: RegExpExecArray | null;
      while ((match = pattern.exec(content)) !== null) {
        const routePath = match[2] || match[0];
        if (routePath && routePath.startsWith('/')) {
          const isKnown = declaredRoutes.some(r => {
            const normalized = r.replace(/\s+(GET|POST|PUT|PATCH|DELETE)\s*$/, '').trim();
            return normalized === routePath;
          });

          if (!isKnown && ctx.gateConfig) {
            violations.push({
              type: 'missing-portal-gate',
              severity: 'warning',
              message: `Route "${routePath}" in ${path.relative(ctx.rootDir, absPath)} not in portal.yaml`,
              file: path.relative(ctx.rootDir, absPath),
              suggestion: 'Add route to portal.yaml with ^gates. Use paradigm_gates_for_route for suggestions.',
            });
          } else if (!ctx.gateConfig && routePath.startsWith('/api/')) {
            violations.push({
              type: 'missing-portal-gate',
              severity: 'warning',
              message: `API route "${routePath}" found but no portal.yaml exists`,
              file: path.relative(ctx.rootDir, absPath),
              suggestion: 'Create portal.yaml to declare gates for API routes.',
            });
          }
        }
      }
    }
  }

  // 2. Check purpose file coverage
  for (const symbol of symbolsTouched) {
    const results = searchSymbols(ctx.index, symbol);
    if (results.length === 0) {
      violations.push({
        type: 'unregistered-symbol',
        severity: 'error',
        message: `Symbol "${symbol}" is not registered in any .purpose file`,
        suggestion: "Add to nearest .purpose file using paradigm_purpose({op:'add_component'}) or paradigm_purpose({op:'add_signal'}).",
      });
    }
  }

  // 3. Check gate symbols against portal.yaml
  // ctx.gateConfig.gates is Gate[] at runtime (ParsedGateConfig from
  // index-loader.ts) — Object.keys on an Array would return ['0','1','2',…],
  // the Scenario C auth-bypass vector fixed in v5.37.12.
  const declaredGateNames = extractDeclaredGateNames(ctx.gateConfig);

  for (const symbol of symbolsTouched) {
    if (symbol.startsWith('^')) {
      const gateName = symbol.slice(1);
      if (!declaredGateNames.includes(gateName)) {
        violations.push({
          type: 'missing-portal-gate',
          severity: 'error',
          message: `Gate "${symbol}" referenced but not declared in portal.yaml`,
          suggestion: `Add ${symbol} to portal.yaml with description and check expression.`,
        });
      }
    }
  }

  // 4. Aspect coverage check
  // For every aspect in the index, check if touched symbols should be in applies-to
  // and if anchor files still exist.
  //
  // The anchor-existence half is delegated to the shared checkAspectAnchors
  // helper (premise-core) so pm_postflight, the compliance checker, and the CLI
  // review pipeline share ONE implementation — with correct path resolution
  // (absolute → project-root → purpose-dir) and per-aspect dedup baked in.
  for (const issue of checkAspectAnchors(ctx.index, symbolsTouched, ctx.rootDir)) {
    violations.push({
      type: 'stale-aspect',
      severity: 'warning',
      message: issue.kind === 'no-anchors'
        ? `Aspect "${issue.aspectSymbol}" has no code anchors`
        : `Aspect "${issue.aspectSymbol}" anchor "${issue.anchorRaw}" points to missing file`,
      suggestion: issue.kind === 'no-anchors'
        ? `Add anchors to ${issue.aspectSymbol} in .purpose file. Run paradigm_aspect (op: check) for details.`
        : `Update anchors for ${issue.aspectSymbol} in .purpose file.`,
    });
  }

  // The applies-to coverage half stays here (pm_postflight-only; NOT shared).
  const aspects = getSymbolsByType(ctx.index, 'aspect');
  for (const aspect of aspects) {
    const appliesTo = aspect.appliesTo || [];
    if (appliesTo.length === 0) continue;

    // Check if touched symbols should be in applies-to but aren't
    for (const symbol of symbolsTouched) {
      if (!symbol.startsWith('#')) continue; // aspects mostly apply to components

      // Check if any sibling components are in applies-to but this one isn't
      // We only flag if the aspect uses glob patterns that might match
      for (const pattern of appliesTo) {
        if (!pattern.includes('*')) continue;
        const regex = new RegExp('^' + pattern.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\\\*/g, '.*') + '$');
        if (regex.test(symbol)) {
          // This symbol matches the glob but may not have the aspect applied
          // This is an informational check — the aspect_check tool does deeper validation
          break;
        }
      }
    }
  }

  // 5. Wisdom capture hint
  if (filesModified.length >= 5 && symbolsTouched.length >= 3) {
    violations.push({
      type: 'uncaptured-wisdom',
      severity: 'warning',
      message: `Large change (${filesModified.length} files, ${symbolsTouched.length} symbols) — consider recording decisions`,
      suggestion: 'Use paradigm_wisdom (op: record) to capture architectural decisions or antipatterns.',
    });
  }

  // 6. Lightweight broken-reference check for touched symbols
  for (const symbol of symbolsTouched) {
    const results = searchSymbols(ctx.index, symbol);
    if (results.length === 0) continue;

    const sym = results[0];
    if (sym.parentSymbol) {
      const parentResults = searchSymbols(ctx.index, sym.parentSymbol);
      if (parentResults.length === 0) {
        violations.push({
          type: 'broken-reference',
          severity: 'warning',
          message: `Symbol "${symbol}" references parent "${sym.parentSymbol}" which does not exist`,
          suggestion: `Create the parent symbol or update the parent reference in the .purpose file.`,
        });
      }
    }
  }

  // Summary
  const errors = violations.filter(v => v.severity === 'error').length;
  const warnings = violations.filter(v => v.severity === 'warning').length;

  let status: 'pass' | 'violations' | 'warnings' = 'pass';
  if (errors > 0) status = 'violations';
  else if (warnings > 0) status = 'warnings';

  // 6. Habit evaluation (auto-evaluate instead of just reminding)
  let habitsEvaluation: {
    trigger: string;
    total: number;
    followed: number;
    skipped: number;
    partial: number;
    unknown: number;
    blockingViolations: number;
    results: Array<{ id: string; name: string; severity: string; result: string; reason: string }>;
  } | null = null;

  try {
    const habits = loadHabits(ctx.rootDir);
    const tracker = getSessionTracker();
    const stats = tracker.getStats();
    const toolsCalled = [...new Set(stats.toolCalls.map((tc) => tc.toolName))];
    // True when the lore tool ran in this server process; otherwise not known
    // (the CLI or another session may have recorded it), so left undefined.
    const loreRecorded = toolsCalled.includes('paradigm_lore_record') ? true : undefined;

    let gitClean: boolean | undefined;
    try {
      const gitStatus = gitRead(['status', '--porcelain'], {
        cwd: ctx.rootDir,
        encoding: 'utf8',
        timeout: 5000,
      });
      gitClean = gitStatus.trim() === '';
    } catch {
      // Git not available
    }

    const evalContext = buildEvaluationContext({
      toolsCalled,
      filesModified,
      symbolsTouched,
      loreRecorded,
      hasPortalRoutes: portalRoutes(ctx.gateConfig).length > 0, // T-2026-10-22-002
      // Postflight has no task description: whether routes were added is not
      // known here, so it is left out and gates-declared answers `unknown`.
      gitClean,
      aspectAnchorsValid: checkAspectAnchors(ctx.index, symbolsTouched, ctx.rootDir).length === 0,
      lineChanged: makeGitLineProbe(ctx.rootDir),
    });

    const evalResult = evaluateHabits(habits, 'postflight', evalContext, undefined, ctx.rootDir);
    habitsEvaluation = {
      trigger: 'postflight',
      total: evalResult.summary.total,
      followed: evalResult.summary.followed,
      skipped: evalResult.summary.skipped,
      partial: evalResult.summary.partial,
      unknown: evalResult.summary.unknown,
      blockingViolations: evalResult.summary.blockingViolations,
      results: evalResult.evaluations.map((e) => ({
        id: e.habit.id,
        name: e.habit.name,
        severity: e.habit.severity,
        result: e.result,
        reason: e.reason,
      })),
    };

    // Write .habits-blocking if blocking violations found
    const markerPath = path.join(ctx.rootDir, '.paradigm', '.habits-blocking');
    if (evalResult.blocksCompletion) {
      const blocking = blockingEvaluations(evalResult.evaluations)
        .map((e) => `${e.habit.name}: ${e.reason}`);
      writeStateFile(markerPath, blocking.join('\n'), { root: ctx.rootDir });
    } else if (fs.existsSync(markerPath)) {
      removeStateFile(markerPath, { root: ctx.rootDir });
    }
  } catch {
    // Habits are optional
  }

  // 7. Gap narrations — map violations to human-readable explanations
  const gapCheckResults: GapCheckResult[] = violations.map(v => {
    const typeMap: Record<string, GapCheckResult['type']> = {
      'missing-purpose': 'missing-purpose',
      'missing-portal-gate': 'missing-gate',
      'unregistered-symbol': 'missing-purpose',
      'uncaptured-wisdom': 'missing-description',
      'stale-aspect': 'aspect-drift',
      'broken-reference': 'broken-reference',
    };
    return {
      type: typeMap[v.type] ?? 'missing-description',
      target: v.file || v.message.slice(0, 80),
      severity: v.severity === 'error' ? 'blocking' : 'improvement',
    };
  });

  const narrationReport = gapCheckResults.length > 0
    ? narrateAllGaps(gapCheckResults)
    : null;

  return {
    status,
    violations,
    summary: {
      totalChecks: 7,
      passed: 7 - (errors > 0 ? 1 : 0) - (warnings > 0 ? 1 : 0),
      warnings,
      errors,
    },
    blocksCompletion: errors > 0,
    habitsEvaluation,
    ...(narrationReport ? { narrations: narrationReport } : {}),
  };
}
