/**
 * Ripple MCP Tool: impact analysis for a Paradigm symbol.
 *
 * The answer is the ledger slice (utils/ledger-slice.ts: recorded edges,
 * edges derived from imports, importers, traps and checks) plus what only
 * this tool adds: affected flows ($) and gates (^), personas, university
 * content and workspace impact. It carries no description unless asked
 * (includeDescription), and it never reads a missing edge as evidence: with
 * no edges recorded or derived, impact is "unknown".
 *
 * Registered as a core-tier tool (always available).
 */

import type { ProjectContext } from '../utils/index-loader.js';
import { getSymbolsByType } from '@a-company/premise-core';
import {
  buildLedgerSlice,
  formatLedgerJson,
  ledgerImpact,
  LEDGER_DEFAULT_DEPTH,
  type LedgerImpact,
  type LedgerSliceOptions,
} from '../utils/ledger-slice.js';
import { gnomonStaged } from '../utils/gnomon-staged.js';
import { grepForReferences } from './fallback-grep.js';
import { loadFlowIndex, getFlowImpactSummary } from '../utils/flow-loader.js';
import { getAffectedPersonas } from '../utils/personas-loader.js';
import { getAffectedUniversityContent } from '../utils/university-loader.js';
import { rippleWorkspace } from '../utils/workspace-loader.js';
import { trackToolCall } from './context.js';
import type { ToolDefinition } from '../utils/tool-registry.js';

// ────────────────────────────────────────────────────────
// Tool Definition
// ────────────────────────────────────────────────────────

export function getRippleToolsList(): ToolDefinition[] {
  return [
    {
      name: 'paradigm_ripple',
      description:
        // tools/list cuts a description at ANCHOR_DESC_MAX (400): keep this under it.
        'IMPORTANT: Call BEFORE modifying any symbol. Returns its dependents (recorded in .purpose files and derived from TS/JS imports), importing files, traps and checks. impact "unknown" means no edge was recorded or derived, which is not evidence that nothing depends on it. Lists are capped; summary has full counts. Changes no source; may save the generated import scan (.paradigm/import-edges.json).',
      inputSchema: {
        type: 'object',
        properties: {
          symbol: {
            type: 'string',
            description: 'Symbol to analyze (e.g., "#checkout", "$payment-flow", "^authenticated")',
          },
          depth: {
            type: 'number',
            description: `How many hops to traverse (default: ${LEDGER_DEFAULT_DEPTH}, max: 5)`,
          },
          includeDescription: {
            type: 'boolean',
            description: "Also return the symbol's own description (default: false). Descriptions can be long.",
          },
          includeWorkspace: {
            type: 'boolean',
            description:
              'Also check sibling workspace projects for cross-project impact (default: false). Requires workspace configured in config.yaml.',
          },
          response_format: {
            type: 'string',
            enum: ['concise', 'detailed'],
            description:
              'Response detail level. "concise" returns minimal fields to save tokens (default: "detailed")',
          },
        },
        required: ['symbol'],
      },
      annotations: { readOnlyHint: true, destructiveHint: false },
      aliases: ['dependencies', 'impact', 'blast radius', 'what would break', 'dependents', 'affects'],
    },
  ];
}

// ────────────────────────────────────────────────────────
// Handler
// ────────────────────────────────────────────────────────

export async function handleRippleTool(
  name: string,
  args: Record<string, unknown>,
  ctx: ProjectContext,
  /**
   * `buildEdges` for callers that must write nothing (`paradigm loop` passes
   * `'memory'`). Default: the server saves a missing import scan, as its
   * background static rebuild saves the other generated index files, except
   * when it runs staged for a Gnomon local session, where a tool call never
   * writes generated files.
   */
  opts: Pick<LedgerSliceOptions, 'buildEdges'> = {},
): Promise<{ handled: boolean; text: string }> {
  if (name !== 'paradigm_ripple') {
    return { handled: false, text: '' };
  }

  const {
    symbol,
    depth = LEDGER_DEFAULT_DEPTH,
    includeWorkspace = false,
    includeDescription = false,
    response_format: responseFormat,
  } = args as {
    symbol: string;
    depth?: number;
    includeWorkspace?: boolean;
    includeDescription?: boolean;
    response_format?: 'concise' | 'detailed';
  };

  const built = buildLedgerSlice(
    ctx,
    { symbol },
    {
      depth,
      includeDescription: includeDescription === true,
      buildEdges: opts.buildEdges ?? (gnomonStaged() ? 'memory' : true),
    },
  );

  // ── Ambiguous bare/case-folded name: make the caller pick ────────
  if (!built.ok && built.reason === 'ambiguous') {
    const text = JSON.stringify({ error: 'Ambiguous symbol', symbol, candidates: built.candidates }, null, 2);
    trackToolCall(text.length, name);
    return { handled: true, text };
  }

  // ── Fallback: grep when symbol is not indexed ────────
  if (!built.ok) {
    const text = buildGrepFallback(ctx.rootDir, symbol);
    trackToolCall(text.length, name);
    return { handled: true, text };
  }

  // Everything below keys on the canonical symbol string, so "Foo" / "foo"
  // inputs traverse the same graph as "#foo".
  const slice = built.slice;
  const canonical = slice.symbol;
  let impact: LedgerImpact = slice.impact;
  const directSymbols = slice.analysis.directlyAffected.map((d) => d.symbol);

  // ── Affected flows ($) ──────────────────────────────
  const flowIndex = await loadFlowIndex(ctx.rootDir);
  let flowImpact: {
    totalFlows: number;
    affectedFlows: Array<{
      flowId: string;
      impactLevel: string;
      reason: string;
    }>;
    validationSuggestion?: string;
  } | null = null;

  if (flowIndex) {
    const flowSummary = getFlowImpactSummary(flowIndex, canonical);
    if (flowSummary.totalFlows > 0) {
      // The slice's own rule, asked again with what the flow index knows: a
      // flow through the symbol makes it at least medium, heavy flow use lifts
      // it one level. "unknown" stays unknown: a flow naming the symbol does
      // not say what imports it.
      impact = ledgerImpact({
        ...built.impactBasis,
        flowsOrGates: true,
        heavyFlows: flowSummary.impactLevel === 'high',
      });

      flowImpact = {
        totalFlows: flowSummary.totalFlows,
        affectedFlows: flowSummary.affectedFlows.map((f) => ({
          flowId: f.flowId,
          impactLevel: f.downstreamSteps.length > 2 ? 'high' : 'medium',
          reason: `Symbol is in step ${f.stepAffected.position}, affects ${f.downstreamSteps.length} downstream steps`,
        })),
        validationSuggestion:
          flowSummary.validationCommands.length > 0
            ? `Run: ${flowSummary.validationCommands[0]}`
            : undefined,
      };
    }
  }

  // ── Affected gates (^) ──────────────────────────────
  const allAffectedSymbols = new Set<string>([canonical, ...directSymbols, ...slice.analysis.indirectlyAffected]);

  const affectedGates: Array<{ gate: string }> = [];
  try {
    for (const gs of getSymbolsByType(ctx.index, 'gate')) {
      if (allAffectedSymbols.has(gs.symbol)) affectedGates.push({ gate: gs.symbol });
    }
  } catch {
    // Gate check is non-fatal
  }

  // ── Build response ──────────────────────────────────
  // The ledger slice (utils/ledger-slice.ts) is the answer; flows, gates,
  // personas, university content and workspace impact are added to it here.
  const { reviewScope: sliceScope, ...rest } = slice;
  const response: Record<string, unknown> = { ...rest, impact };

  if (flowImpact) {
    response.affectedFlows = flowImpact;
  }

  if (affectedGates.length > 0) {
    response.affectedGates = affectedGates;
  }

  // ── Affected personas (non-fatal) ───────────────────
  try {
    const personasAffected = await getAffectedPersonas(ctx.rootDir, canonical);
    if (personasAffected.length > 0) {
      response.personas_affected = personasAffected;
      if (personasAffected.length > 2 && impact === 'low') {
        impact = 'medium';
      }
    }
  } catch {
    // Persona check is non-fatal
  }

  // ── Affected university content (non-fatal) ─────────
  try {
    const universityAffected = getAffectedUniversityContent(ctx.rootDir, canonical);
    if (universityAffected.length > 0) {
      response.university_content_affected = universityAffected.map((c) => ({
        id: c.id,
        title: c.title,
        type: c.type,
        stale: c.stale,
      }));
    }
  } catch {
    // University content check is non-fatal
  }

  // ── Cross-project workspace impact ──────────────────
  if (includeWorkspace && ctx.workspace) {
    const wsRipple = rippleWorkspace(ctx.workspace, canonical);
    if (wsRipple.length > 0) {
      response.workspaceImpact = {
        siblings: wsRipple.map((r) => ({
          project: r.project,
          references: r.references.map((ref) => ({
            symbol: ref.symbol,
            type: ref.type,
          })),
        })),
      };
      const totalWsRefs = wsRipple.reduce((sum, r) => sum + r.references.length, 0);
      if (totalWsRefs > 0 && impact === 'low') {
        impact = 'medium';
      }
      if (totalWsRefs > 5) {
        impact = 'high';
      }
    }
  }

  // Built last, so the test advice matches the impact the answer reports.
  response.impact = impact;
  response.reviewScope = buildReviewScope(sliceScope, impact, affectedGates.length, flowImpact?.totalFlows ?? 0);

  // ── Format output ───────────────────────────────────
  const output =
    responseFormat === 'concise'
      ? {
          symbol: response.symbol,
          edgeStatus: response.edgeStatus,
          impact: response.impact,
          summary: response.summary,
        }
      : response;

  const text = formatLedgerJson(output);
  trackToolCall(text.length, name);
  return { handled: true, text };
}

// ────────────────────────────────────────────────────────
// Helpers
// ────────────────────────────────────────────────────────

function buildGrepFallback(rootDir: string, symbol: string): string {
  const references = grepForReferences(rootDir, symbol, { maxResults: 20 });

  if (references.length === 0) {
    return JSON.stringify(
      {
        error: 'Symbol not found in index',
        symbol,
        fallback: 'searched',
        referencesFound: 0,
        suggestion:
          'Call paradigm_reindex to rebuild the index, or check that .purpose files contain this symbol',
      },
      null,
      2,
    );
  }

  const filesAffected = [...new Set(references.map((r) => r.filePath))];
  const contextBreakdown: Record<string, number> = {};
  for (const ref of references) {
    contextBreakdown[ref.context] = (contextBreakdown[ref.context] || 0) + 1;
  }

  let estimatedImpact: 'low' | 'medium' | 'high' = 'low';
  if (filesAffected.length > 10 || references.length > 20) {
    estimatedImpact = 'high';
  } else if (filesAffected.length > 3 || references.length > 5) {
    estimatedImpact = 'medium';
  }

  return JSON.stringify(
    {
      symbol,
      status: 'not-indexed',
      fallback: 'grep-search',
      estimatedImpact,
      analysis: {
        filesAffected: filesAffected.slice(0, 10),
        totalFilesAffected: filesAffected.length,
        totalReferences: references.length,
        contextBreakdown,
        sampleReferences: references.slice(0, 5).map((r) => ({
          file: r.filePath,
          line: r.line,
          preview: r.content.slice(0, 100),
        })),
      },
      note: 'This is a fallback grep search. For accurate dependency analysis, call paradigm_reindex to index your project.',
      suggestion: 'Call paradigm_reindex to enable full ripple analysis with dependency tracking',
    },
    null,
    2,
  );
}

/**
 * The slice's own lines (dependents, importer counts, the "unknown" notice)
 * plus what this tool adds: gates, flows and the test advice for the impact.
 */
function buildReviewScope(sliceScope: readonly string[], impact: LedgerImpact, gateCount: number, flowCount: number): string[] {
  const scope = [...sliceScope];

  if (gateCount > 0) {
    scope.push(`Verify ${gateCount} affected gate(s) still enforce correct auth/access`);
  }

  if (flowCount > 0) {
    scope.push(`Validate ${flowCount} affected flow(s) end-to-end`);
  }

  if (impact === 'high') {
    scope.push('Consider running full test suite before merging');
  } else if (impact === 'medium') {
    scope.push('Run targeted tests for affected components');
  }

  return scope;
}
