/**
 * Reindex MCP Tool - Rebuilds scan-index.json, navigator.yaml, and flow-index.json
 *
 * Reuses aggregation from premise-core and scan generation from probe-core,
 * then ports navigator and flow-index generation inline (no CLI deps).
 */

import * as fs from 'fs';
import * as path from 'path';
import * as yaml from 'js-yaml';
import { aggregateFromDirectory, buildSymbolIndex, findPurposeParseFailures, invalidateLiveIndex, type AggregationResult } from '@a-company/premise-core';
import { buildFlowIndex } from '../utils/flow-index-build.js';
import { generateScanIndex, serializeScanIndex } from '@a-company/probe-core';
import { refreshContextSafely, resetFreshnessDebounce, type ProjectContext, type ReloadContextFn } from '../utils/index-loader.js';
import { trackToolCall } from './context.js';
import { toolCache } from '../utils/tool-cache.js';
import { invalidateFeatureCache } from '../utils/tool-registry.js';
import { openAspectGraph, materializeAspects, closeAspectGraph } from '../utils/aspect-graph.js';
import { materializeLoreLinks, inferLoreEdges } from '../utils/aspect-lore-bridge.js';
import { rebuildPersonaIndex } from '../utils/personas-loader.js';
import { rebuildProtocolIndex } from '../utils/protocol-loader.js';
import { rebuildSyllabusIndex } from '../utils/syllabus-loader.js';
import { rebuildScenarioIndex } from '../utils/scenario-loader.js';
import { rebuildUniversityIndex } from '../utils/university-loader.js';
import {
  ConsistencyTracker,
  type ConsistencyReport,
} from '../utils/consistency-tracker.js';
import { isStrictMode } from '../utils/strict-mode.js';
import { log } from '../utils/mcp-logger.js';
import { rebuildImportEdges } from '../utils/import-edges-store.js';
import { rebuildWorkMap } from '../utils/work-map-store.js';
import type { MapStats } from '@a-company/premise-core';
import { briefIndexDir, compileBriefIndex, removeLegacyBriefDir, type BriefIndexBuild } from '../utils/brief-index.js';
import { sweepStaleTemps } from '../utils/safe-write.js';
import { atomicWrite, safeMkdir, safeRemoveFile, unsafeReason } from '../utils/safe-write.js';
import { compileNoteIndex, type NoteIndexBuild } from '../utils/note-index.js';
import { runUpkeepPass } from '../utils/upkeep.js';
import {
  checkIntegrity,
  checkComponentAnchors,
  checkPurposeHealth,
  type IntegrityReport,
  type PurposeHealthReport,
} from '../utils/integrity-checker.js';
import { parsePurposeFile, validateCrossFile, type PurposeFile, readProjectText } from '@a-company/purpose-core';
import { MIGRATE_STATUS_CACHE } from '../utils/migrate-state.js';

/**
 * Remove the SessionStart status cache (`.paradigm/.migrate-status`) after a
 * reindex. The hook measures again when the file is missing, so the pending
 * count shown at the next session start is never left from before the
 * reindex. Removed through #safe-write: a symbolic link at `.paradigm` or at the
 * file is left alone. Non-fatal.
 */
export function clearMigrateStatusCache(rootDir: string): void {
  try {
    safeRemoveFile(path.resolve(rootDir), `.paradigm/${MIGRATE_STATUS_CACHE}`);
  } catch (e) {
    log.component('#reindex').warn('The migrate status cache could not be removed', { error: (e as Error)?.message ?? String(e) });
  }
}

// ============================================================================
// Navigator constants (ported from packages/paradigm/src/commands/scan/navigator.ts)
// ============================================================================

const SYMBOL_CATEGORIES: Record<string, { category: string; prefix: string }> = {
  '@': { category: 'features', prefix: '@' },
  '#': { category: 'components', prefix: '#' },
  '^': { category: 'gates', prefix: '^' },
  '$': { category: 'flows', prefix: '$' },
  '&': { category: 'integrations', prefix: '&' },
  '!': { category: 'signals', prefix: '!' },
  '%': { category: 'state', prefix: '%' },
};

const DIRECTORY_PATTERNS: Record<string, string[]> = {
  features: ['src/features/', 'features/', 'app/', 'src/app/', 'src/modules/', 'modules/'],
  components: ['src/components/', 'components/', 'src/lib/', 'lib/', 'src/ui/', 'ui/'],
  gates: ['middleware/', 'src/middleware/', 'auth/', 'src/auth/', 'guards/', 'src/guards/'],
  flows: ['flows/', 'src/flows/', 'workflows/', 'src/workflows/', 'sagas/', 'src/sagas/'],
  integrations: ['integrations/', 'src/integrations/', 'external/', 'src/external/', 'vendors/'],
  signals: ['events/', 'src/events/', 'handlers/', 'src/handlers/'],
  state: ['stores/', 'src/stores/', 'state/', 'src/state/', 'reducers/', 'src/reducers/'],
};

const KEY_FILE_PATTERNS: Record<string, string[]> = {
  config: ['.paradigm/config.yaml', 'package.json', 'tsconfig.json', '.env.example'],
  entry: ['src/index.ts', 'src/index.tsx', 'src/main.ts', 'src/main.tsx', 'index.ts', 'main.ts', 'src/app.ts', 'src/app.tsx'],
  types: ['src/types/', 'types/', 'src/types.ts', 'types.ts'],
};

const DEFAULT_SKIP_PATTERNS = {
  always: [
    'node_modules/', 'dist/', 'build/', '.git/', '.next/', '.nuxt/', '.cache/', '*.lock', '*.log',
  ],
  unless_testing: [
    '**/*.test.ts', '**/*.test.tsx', '**/*.spec.ts', '**/*.spec.tsx', '__tests__/', 'test/', 'tests/',
  ],
  unless_docs: ['docs/', '*.md', 'README*', 'CHANGELOG*'],
};

// ============================================================================
// Tool Definition
// ============================================================================

export function getReindexToolsList() {
  return [
    {
      name: 'paradigm_reindex',
      description:
        'Rebuild scan-index.json, navigator.yaml, and flow-index.json from .purpose files. Call after modifying paradigm files or at the end of a work session to ensure static index files are fresh. Returns counts of indexed symbols, files processed, and any errors. ~150 tokens.',
      inputSchema: {
        type: 'object',
        properties: {},
      },
      annotations: {
        readOnlyHint: false,
        destructiveHint: true,
      },
      aliases: ['rebuild', 'refresh', 'rescan', 'regenerate index', 'update index'],
    },
  ];
}

/**
 * The compact summary of a rebuild: what `paradigm_reindex` returns and what
 * the CLI `paradigm reindex --json` prints. The full RebuildResult is 80KB+
 * and destroys context windows.
 */
export function summarizeRebuild(result: RebuildResult): Record<string, unknown> {
  // Undeclared references are warnings: reported as danglingCount, not issues.
  const brokenRefs = result.integrityReport?.brokenReferences ?? [];
  const danglingCount = brokenRefs.filter((b) => b.refType === 'undeclared').length;
  const parseFailures = result.purposeParseFailures ?? [];
  const issues = (brokenRefs.length - danglingCount)
    + parseFailures.length
    + (result.integrityReport?.duplicateSymbols?.length || 0)
    + (result.componentAnchorIssues || 0)
    + (result.crossFileIssues || 0);

  const summary: Record<string, unknown> = {
    success: true,
    symbolCount: result.symbolCount,
    breakdown: result.breakdown,
    flowCount: result.flowCount,
    filesWritten: result.filesWritten.length,
    // a step that failed is named here, in the MCP and CLI summaries alike (R4)
    ...(result.failedSteps?.length ? { failedSteps: result.failedSteps } : {}),
    ...(result.aspectGraphStats ? { aspects: result.aspectGraphStats.aspects, loreLinks: result.aspectGraphStats.loreLinks, baselinesRecorded: result.aspectGraphStats.baselinesRecorded } : {}),
    ...(result.protocolHealth ? { protocols: result.protocolHealth.total, staleProtocols: result.protocolHealth.stale } : {}),
    ...(result.syllabusHealth ? {
      syllabi: result.syllabusHealth.total,
      syllabiNeedingRatification: result.syllabusHealth.stale + result.syllabusHealth.broken + result.syllabusHealth.expired,
    } : {}),
    ...(result.scenarioHealth ? { scenarios: result.scenarioHealth.total } : {}),
    ...(result.importEdgeStats ? {
      importEdges: {
        files: result.importEdgeStats.files,
        resolved: result.importEdgeStats.resolved,
        unresolved: result.importEdgeStats.unresolved,
        ms: result.importEdgeStats.ms,
      },
    } : {}),
    ...(result.workMapStats ? {
      workMap: {
        files: result.workMapStats.files,
        ownedByComponent: result.workMapStats.owners.explicit + result.workMapStats.owners.derivedName,
        waysIn: result.workMapStats.waysIn.derived,
        obligations: result.workMapStats.obligations.total,
        tagged: result.workMapStats.obligations.verifies + result.workMapStats.obligations.preserves,
        invalidTags: result.workMapStats.tags.invalid,
        ms: result.workMapStats.ms,
      },
    } : {}),
    ...(result.noteIndexStats ? {
      noteIndex: {
        compiled: result.noteIndexStats.compiled,
        untriggered: result.noteIndexStats.untriggered,
        dropped: result.noteIndexStats.dropped,
        files: result.noteIndexStats.fileEntries,
        ms: result.noteIndexStats.ms,
      },
    } : {}),
    ...(result.briefIndexStats ? {
      briefIndex: {
        entries: result.briefIndexStats.entries,
        full: result.briefIndexStats.full,
        written: result.briefIndexStats.written,
        ms: result.briefIndexStats.ms,
        // Nothing was written or removed, and the hooks deliver no briefs: say why.
        ...(result.briefIndexStats.refused ? { refused: `brief index refused: ${result.briefIndexStats.refused}` } : {}),
      },
    } : {}),
    ...(issues > 0 ? { issues } : {}),
    ...(parseFailures.length > 0 ? { purposeParseFailures: parseFailures } : {}),
    ...(danglingCount > 0 ? { danglingCount } : {}),
  };

  // v5.38.0: consistency report — transformation CLASSES only, never content.
  if (result.consistency) {
    summary.consistency = result.consistency;
  }

  return summary;
}

/**
 * Each issue summarizeRebuild counts, as one sentence that starts with its file or symbol: files that do not parse first.
 * The loop checker names the first ones (its `reason`); paths may be absolute.
 */
export function rebuildProblems(result: RebuildResult): string[] {
  return [
    ...(result.purposeParseFailures ?? []).map((f) => `${f.file}: ${f.message}`),
    ...(result.integrityReport?.brokenReferences ?? []).filter((b) => b.refType !== 'undeclared').map((b) => `${b.from} in ${b.file}: names ${b.to}, which is not defined`),
    ...(result.integrityReport?.duplicateSymbols ?? []).map((d) => `${d.symbol}: is defined more than once (${d.files.join(', ')})`),
    ...(result.componentAnchorProblems ?? []),
    ...(result.crossFileProblems ?? []),
  ];
}

// ============================================================================
// Tool Handler
// ============================================================================

export async function handleReindexTool(
  name: string,
  _args: Record<string, unknown>,
  ctx: ProjectContext,
  reloadContext: ReloadContextFn,
  options: RebuildOptions = {},
): Promise<{ handled: boolean; text: string; failedSteps?: Array<{ step: string; error: string }>; problems?: string[] }> {
  if (name !== 'paradigm_reindex') {
    return { handled: false, text: '' };
  }

  try {
    // Force a full re-parse FIRST, then rebuild static files ONCE from that
    // fresh context (previously this rebuilt from the stale ctx and the
    // reload kicked off a second background rebuild).
    invalidateLiveIndex(ctx.rootDir);
    resetFreshnessDebounce(ctx.rootDir);
    // A reload/refresh failure must not fail the reindex: fall back to the
    // context we already have and rebuild the static files from it.
    let fresh: ProjectContext;
    try {
      fresh = (await reloadContext({ rebuildStatic: false })) ?? await refreshContextSafely(ctx);
    } catch (e) {
      log.component('#reindex').warn('Context reload failed; reindexing from the existing context', {
        error: (e as Error)?.message ?? String(e),
      });
      fresh = ctx;
    }
    const result = await rebuildStaticFiles(fresh.rootDir, fresh, options);
    clearMigrateStatusCache(fresh.rootDir);
    toolCache.clear();
    invalidateFeatureCache();

    const summary = summarizeRebuild(result);

    const text = JSON.stringify(summary, null, 2);
    trackToolCall(text.length, name);
    return { handled: true, text, failedSteps: result.failedSteps ?? [], problems: rebuildProblems(result) };
  } catch (err) {
    const text = JSON.stringify({ error: (err as Error).message }, null, 2);
    trackToolCall(text.length, name);
    return { handled: true, text };
  }
}

// ============================================================================
// Shared Rebuild Logic (used by both reindex tool and auto-reindex)
// ============================================================================

export interface RebuildResult {
  action: 'reindex';
  filesWritten: string[];
  symbolCount: number;
  breakdown: Record<string, number>;
  flowCount: number;
  /** Personas indexed into .paradigm/personas/index.yaml */
  personaCount?: number;
  /** #import-edges scan written to .paradigm/import-edges.json; `reread` is the files read this run. */
  importEdgeStats?: { files: number; imports: number; resolved: number; unresolved: number; external: number; ms: number; reread: number };
  /** #work-map: ownership, ways in and the check map, written to .paradigm/map.json. */
  workMapStats?: MapStats;
  /** #brief-index: the compiled briefs the Read hook looks up, written to .paradigm/.brief/. */
  briefIndexStats?: BriefIndexBuild;
  /** #note-index: the compiled trigger index of the roster agents' notes, written to the machine home. */
  noteIndexStats?: NoteIndexBuild;
  aspectGraphStats?: {
    aspects: number;
    anchors: number;
    edges: number;
    loreLinks: number;
    /** The baselines this rebuild newly recorded: the anchors, and the aspects they belong to (none when recordBaselines is off). */
    baselinesRecorded?: { count: number; aspects: string[] };
  };
  protocolHealth?: {
    total: number;
    current: number;
    stale: number;
    broken: number;
  };
  /** The Classroom (TD-2026-06-19-007): syllabus gate-zero health rollup. */
  syllabusHealth?: {
    total: number;
    current: number;
    stale: number;
    broken: number;
    expired: number;
  };
  /** The Classroom: scenario-bank rollup. */
  scenarioHealth?: {
    total: number;
    active: number;
    retired: number;
  };
  componentTypeBreakdown?: Record<string, number>;
  universityStats?: { totalContent: number; diplomaCount: number };
  integrityReport?: IntegrityReport;
  /** .purpose files that did not parse; each is logged and counted as an issue. */
  purposeParseFailures?: Array<{ file: string; message: string }>;
  componentAnchorIssues?: number;
  /** What componentAnchorIssues counts, a sentence each. */
  componentAnchorProblems?: string[];
  purposeHealth?: PurposeHealthReport;
  crossFileIssues?: number;
  /** What crossFileIssues counts, a sentence each. */
  crossFileProblems?: string[];
  /**
   * v5.38.0: round-trip consistency report — transformation classes only,
   * never gate names / route paths / file contents. See ConsistencyTracker
   * security guardrails.
   */
  consistency?: ConsistencyReport;
  /** Steps that failed (an error was caught): summarizeRebuild names them (the MCP and CLI summaries), and the loop checker exits 2 on any. */
  failedSteps?: Array<{ step: string; error: string }>;
}

/** What a rebuild may write beyond the project. The default is the person's machine home (the hooks read it). */
export interface RebuildOptions {
  /** false: the rebuild writes only inside the project (a loop check does this; the note index and upkeep state stay put). */
  machineHome?: boolean;
  /** false: a new anchor is written with no baseline (a loop check does this: an edit nobody accepted is never recorded). */
  recordBaselines?: boolean;
}

export async function rebuildStaticFiles(
  rootDir: string,
  ctx?: ProjectContext,
  options: RebuildOptions = {},
): Promise<RebuildResult> {
  const filesWritten: string[] = [];
  const failedSteps: Array<{ step: string; error: string }> = [];
  const failure = (step: string, e: unknown): void => {
    failedSteps.push({ step, error: (e as Error)?.message ?? String(e) });
  };
  const tracker = new ConsistencyTracker();

  // 1. Aggregate symbols (reuse context if available, otherwise re-aggregate)
  let aggregation: AggregationResult;
  if (ctx) {
    aggregation = ctx.aggregation;
  } else {
    aggregation = await aggregateFromDirectory(rootDir);
  }

  const projectName = ctx?.projectName || path.basename(rootDir);

  // A .purpose that did not parse is reported, never skipped (T-2026-12-14-001).
  for (const err of aggregation.errors) {
    if (!(err.source === 'purpose' && err.kind === 'parse')) failure('aggregate', new Error(err.message));
  }
  const purposeParseFailures = findPurposeParseFailures(aggregation).map((f) => ({
    file: path.relative(rootDir, f.file) || f.file,
    message: f.message,
  }));
  for (const failure of purposeParseFailures) {
    log.component('#reindex').warn('.purpose file did not parse; its symbols are not indexed', failure);
  }

  // Ensure .paradigm directory exists
  // Every generated file below is written through #safe-write. A `.paradigm`
  // that is a symbolic link (or resolves outside this folder) came with the
  // repository: nothing is written through it.
  const paradigmProblem = unsafeReason(rootDir, '.paradigm');
  if (paradigmProblem) {
    log.component('#reindex').warn('Reindex refused: nothing was written', { why: paradigmProblem });
    throw new Error(`reindex refused: ${paradigmProblem}. Nothing was written.`);
  }
  safeMkdir(rootDir, '.paradigm');

  // v5.38.0: scan portal.yaml for transformation classes (non-content).
  auditPortalTransformations(rootDir, tracker);
  // Scan .purpose files for transformation classes.
  auditPurposeTransformations(rootDir, aggregation.purposeFiles, tracker);

  // 2. Generate and write scan-index.json
  const scanIndex = generateScanIndex(
    {
      symbols: aggregation.symbols,
      purposeFiles: aggregation.purposeFiles,
      portalFiles: aggregation.portalFiles,
    },
    { projectName },
  );
  atomicWrite(rootDir, '.paradigm/scan-index.json', serializeScanIndex(scanIndex));
  filesWritten.push('.paradigm/scan-index.json');

  // 3. Generate and write navigator.yaml
  const navigatorData = buildNavigatorData(rootDir, aggregation);
  atomicWrite(rootDir, '.paradigm/navigator.yaml', yaml.dump(navigatorData, { indent: 2, lineWidth: 120, noRefs: true, sortKeys: false }));
  filesWritten.push('.paradigm/navigator.yaml');

  // 4. Generate and write flow-index.json
  const flowIndex = buildFlowIndex(rootDir, aggregation.purposeFiles);
  let flowCount = 0;
  if (flowIndex && Object.keys(flowIndex.flows).length > 0) {
    atomicWrite(rootDir, '.paradigm/flow-index.json', JSON.stringify(flowIndex, null, 2));
    filesWritten.push('.paradigm/flow-index.json');
    flowCount = Object.keys(flowIndex.flows).length;
  }

  // 4b. Import edges (#import-edges): the TS/JS import scan the ledger slice
  //     derives edges from. Warm after the first run. Non-fatal.
  let importEdgeStats: RebuildResult['importEdgeStats'];
  let importEdgeFiles: string[] | undefined;
  try {
    const build = rebuildImportEdges(rootDir);
    importEdgeFiles = build.files;
    importEdgeStats = { ...build.data.stats, reread: build.reread };
    filesWritten.push('.paradigm/import-edges.json');
  } catch (e) {
    log.component('#reindex').warn('Import edge scan failed; derived edges are unavailable', {
      error: (e as Error)?.message ?? String(e),
    });
    failure('import-edges', e);
  }

  // 4b'. The work map (#work-map): who owns which file, the ways in, and the
  //      tags test files carry, held against the obligations each symbol has.
  //      Before the brief index, whose briefs read it. Non-fatal.
  let workMapStats: RebuildResult['workMapStats'];
  try {
    workMapStats = rebuildWorkMap({ rootDir, aggregation }, importEdgeFiles).stats;
    filesWritten.push('.paradigm/map.json');
  } catch (e) {
    log.component('#reindex').warn('The work map could not be built; obligations read as unknown', {
      error: (e as Error)?.message ?? String(e),
    });
    failure('work-map', e);
  }

  // 4c. The compiled brief index (#brief-index): every source file's brief,
  //     rendered once from the ledger and the scan above, for the Read hook
  //     (which starts no process and so cannot render one). Non-fatal.
  let briefIndexStats: RebuildResult['briefIndexStats'];
  if (options.machineHome !== false) try {
    briefIndexStats = compileBriefIndex(
      { rootDir, index: ctx?.index ?? buildSymbolIndex(aggregation), aggregation },
      importEdgeFiles ? { files: importEdgeFiles } : {},
    );
    if (!briefIndexStats.refused) filesWritten.push('(machine home) brief/index');
    // Temp files an interrupted write left behind (`<name>.<pid>.<8 hex>.tmp`), older than a day: in .paradigm and in the index.
    try {
      const swept = sweepStaleTemps(rootDir, '.paradigm') + sweepStaleTemps(briefIndexDir(rootDir), 'f');
      if (swept > 0) log.component('#reindex').info('Temp files of interrupted writes were removed', { count: swept });
    } catch { /* nothing to sweep */ }
    // Where the index was before it left the workspace: nothing reads it. A real folder inside the root is removed; a link is left and said.
    const legacy = removeLegacyBriefDir(rootDir);
    if (legacy === 'link-left') {
      briefIndexStats.legacy = 'link-left';
      log.component('#reindex').warn('.paradigm/.brief is a symbolic link: it was left where it is. Nothing reads it; remove it by hand');
    } else if (legacy === 'removed') briefIndexStats.legacy = 'removed';
  } catch (e) {
    log.component('#reindex').warn('The brief index could not be compiled; the Read hook stays silent', {
      error: (e as Error)?.message ?? String(e),
    });
  }

  // 4d. Notes (#note-index, #upkeep): the roster agents' triggered notes,
  //     compiled into the machine home for the Read and SubagentStart hooks
  //     (never into the repository: a user-home note is a person's own text),
  //     then the upkeep pass: the note-use log reduced to note-stats.json and
  //     the quiet list, and new proposals queued. No entry file is written.
  //     The order of earned notes reads the stats of the previous pass. Non-fatal.
  let noteIndexStats: RebuildResult['noteIndexStats'];
  if (options.machineHome !== false) {
    try {
      const noteCtx = { rootDir, index: ctx?.index ?? buildSymbolIndex(aggregation), aggregation };
      noteIndexStats = compileNoteIndex(noteCtx);
      runUpkeepPass(rootDir, { index: noteCtx.index });
    } catch (e) {
      log.component('#reindex').warn('The note index could not be compiled; the hooks deliver no notes', {
        error: (e as Error)?.message ?? String(e),
      });
    }
  }

  // 5. Build aspect-graph.db (SQLite graph of aspects, anchors, edges, lore)
  let aspectGraphStats: RebuildResult['aspectGraphStats'];
  try {
    const db = await openAspectGraph(rootDir);
    // The .purpose files that did not parse keep their aspect rows (N2); a new baseline is recorded only when asked (options).
    const baselines = materializeAspects(db, aggregation.symbols, rootDir, {
      brokenFiles: findPurposeParseFailures(aggregation).map((f) => f.file),
      recordBaselines: options.recordBaselines !== false,
    });
    const loreLinks = await materializeLoreLinks(db, rootDir);
    await inferLoreEdges(db, rootDir);

    // Query counts from the materialized tables
    const aspectCount = db.exec('SELECT COUNT(*) FROM aspects')[0]?.values[0]?.[0] as number ?? 0;
    const anchorCount = db.exec('SELECT COUNT(*) FROM anchors')[0]?.values[0]?.[0] as number ?? 0;
    const edgeCount = db.exec('SELECT COUNT(*) FROM edges')[0]?.values[0]?.[0] as number ?? 0;

    closeAspectGraph(db, rootDir);
    filesWritten.push('.paradigm/aspect-graph.db');
    aspectGraphStats = {
      aspects: aspectCount,
      anchors: anchorCount,
      edges: edgeCount,
      loreLinks,
      baselinesRecorded: baselines,
    };
  } catch (e) {
    // Non-fatal for the MCP reindex (it still writes the rest); the loop checker reports it as a failed step.
    failure('aspect-graph', e);
  }

  // 6. Rebuild persona index
  let personaCount = 0;
  try {
    const personaIndex = await rebuildPersonaIndex(rootDir);
    personaCount = Object.keys(personaIndex.personas).length;
    if (personaCount > 0) {
      filesWritten.push('.paradigm/personas/index.yaml');
    }
  } catch (e) {
    failure('personas', e);
  }

  // 7. Rebuild protocol index
  let protocolHealth: RebuildResult['protocolHealth'];
  try {
    const protocolIndex = await rebuildProtocolIndex(rootDir);
    if (protocolIndex.health.total > 0) {
      protocolHealth = protocolIndex.health;
      filesWritten.push('.paradigm/protocols/index.yaml');
    }
  } catch (e) {
    failure('protocols', e);
  }

  // 7b. The Classroom: rebuild syllabus + scenario indexes (gate-zero). Mirrors
  //     the protocol validation pass — validateSyllabus recomputes each status so
  //     a stale/broken/expired syllabus is detectable on the next study-hall run.
  let syllabusHealth: RebuildResult['syllabusHealth'];
  try {
    const syllabusIndex = await rebuildSyllabusIndex(rootDir);
    if (syllabusIndex.health.total > 0) {
      syllabusHealth = syllabusIndex.health;
      filesWritten.push('.paradigm/curriculum/index.yaml');
    }
  } catch (e) {
    failure('syllabus', e);
  }

  let scenarioHealth: RebuildResult['scenarioHealth'];
  try {
    const scenarioIndex = await rebuildScenarioIndex(rootDir);
    if (scenarioIndex.health.total > 0) {
      scenarioHealth = {
        total: scenarioIndex.health.total,
        active: scenarioIndex.health.active,
        retired: scenarioIndex.health.retired,
      };
      filesWritten.push('.paradigm/curriculum/scenarios/index.yaml');
    }
  } catch (e) {
    failure('scenarios', e);
  }

  // 8. Rebuild university index (non-fatal)
  let universityStats: RebuildResult['universityStats'];
  try {
    const uniDir = path.join(rootDir, '.paradigm', 'university');
    // university-core writes the index through the injected safe writer; checked here too, so the refusal is logged with its reason.
    const uniProblem = unsafeReason(rootDir, '.paradigm/university/index.yaml');
    if (uniProblem) {
      log.component('#reindex').warn('University index not rebuilt: nothing was written', { why: uniProblem });
    } else if (fs.existsSync(uniDir)) {
      const uniIndex = rebuildUniversityIndex(rootDir);
      if (uniIndex.totalContent > 0 || uniIndex.diplomaCount > 0) {
        universityStats = {
          totalContent: uniIndex.totalContent,
          diplomaCount: uniIndex.diplomaCount,
        };
        filesWritten.push('.paradigm/university/index.yaml');
      }
    }
  } catch (e) {
    failure('university', e);
  }

  // 9. Run integrity checks (non-fatal)
  let integrityReport: IntegrityReport | undefined;
  try {
    integrityReport = checkIntegrity(aggregation, rootDir);
  } catch (e) {
    failure('integrity', e); // non-fatal; reported as a failed step
  }

  // 9. Component anchor validation (non-fatal)
  let componentAnchorIssues: number | undefined;
  let componentAnchorProblems: string[] = [];
  try {
    const anchorReport = checkComponentAnchors(aggregation.symbols, rootDir);
    const issues = anchorReport.missing + anchorReport.outOfBounds;
    if (issues > 0) {
      componentAnchorIssues = issues;
      componentAnchorProblems = anchorReport.issues.filter((i) => i.status !== 'ok')
        .map((i) => `${i.symbol}: its anchor ${i.anchor} ${i.status === 'missing' ? 'names a file that is missing' : 'names lines the file does not have'}`);
    }
  } catch (e) {
    failure('component-anchors', e);
  }

  // 10. Purpose file health (non-fatal)
  let purposeHealth: PurposeHealthReport | undefined;
  try {
    purposeHealth = checkPurposeHealth(aggregation.purposeFiles, rootDir);
  } catch (e) {
    failure('purpose-health', e);
  }

  // 11. Cross-file .purpose validation (non-fatal)
  let crossFileIssues: number | undefined;
  let crossFileProblems: string[] = [];
  try {
    const parsedFiles: Array<{ filePath: string; data: PurposeFile }> = [];
    for (const filePath of aggregation.purposeFiles) {
      const result = parsePurposeFile(filePath, rootDir);
      if (result.data) {
        parsedFiles.push({ filePath, data: result.data });
      }
    }
    if (parsedFiles.length > 0) {
      const crossResult = validateCrossFile(parsedFiles);
      const warningCount = crossResult.issues.length;
      if (warningCount > 0) {
        crossFileIssues = warningCount;
        crossFileProblems = crossResult.issues.map((i) => i.message);
      }
    }
  } catch (e) {
    failure('cross-file', e);
  }

  // Build breakdown
  const breakdown: Record<string, number> = {};
  for (const sym of aggregation.symbols) {
    breakdown[sym.type] = (breakdown[sym.type] || 0) + 1;
  }

  // Build component type breakdown
  const componentTypeBreakdown: Record<string, number> = {};
  for (const sym of aggregation.symbols) {
    if (sym.type === 'component' && sym.componentType) {
      componentTypeBreakdown[sym.componentType] = (componentTypeBreakdown[sym.componentType] || 0) + 1;
    }
  }

  // v5.38.0: finalize consistency report + write manifest.
  const consistency = tracker.report();

  // Write the manifest even if empty — downstream consumers (stop hook,
  // paradigm doctor) rely on its presence as a signal that reindex ran.
  try {
    atomicWrite(rootDir, '.paradigm/manifest.consistency.json', JSON.stringify(consistency, null, 2));
    filesWritten.push('.paradigm/manifest.consistency.json');
  } catch {
    // Non-fatal; log only.
    log.component('#reindex').warn('failed to write consistency manifest', {
      stage: 'manifest-write',
    });
  }

  // Strict-mode gate: any lossy transformation fails the reindex.
  if (isStrictMode() && tracker.hasLossy()) {
    throw new Error(
      `reindex aborted: ${consistency.lossy_count} lossy transformation(s) ` +
      `detected under PARADIGM_STRICT=1. See .paradigm/manifest.consistency.json.`,
    );
  }

  return {
    action: 'reindex',
    filesWritten,
    symbolCount: aggregation.symbols.length,
    breakdown,
    flowCount,
    aspectGraphStats,
    personaCount,
    protocolHealth,
    ...(syllabusHealth ? { syllabusHealth } : {}),
    ...(scenarioHealth ? { scenarioHealth } : {}),
    consistency,
    ...(failedSteps.length > 0 ? { failedSteps } : {}),
    ...(Object.keys(componentTypeBreakdown).length > 0 ? { componentTypeBreakdown } : {}),
    ...(universityStats ? { universityStats } : {}),
    ...(integrityReport ? { integrityReport } : {}),
    ...(componentAnchorIssues !== undefined ? { componentAnchorIssues, componentAnchorProblems } : {}),
    ...(purposeHealth ? { purposeHealth } : {}),
    ...(crossFileIssues !== undefined ? { crossFileIssues, crossFileProblems } : {}),
    ...(purposeParseFailures.length > 0 ? { purposeParseFailures } : {}),
    ...(importEdgeStats ? { importEdgeStats } : {}),
    ...(workMapStats ? { workMapStats } : {}),
    ...(briefIndexStats ? { briefIndexStats } : {}),
    ...(noteIndexStats ? { noteIndexStats } : {}),
  };
}

// ============================================================================
// v5.38.0: Consistency audit helpers (transformation classes only)
// ============================================================================

/**
 * Scan portal.yaml for lenient-parse transformations: prefix-stripped gate
 * keys, array-shaped gates/routes (auto-coerced to object on write), and
 * duplicate mapping keys (which js-yaml silently resolves by keeping the last).
 *
 * SECURITY: records classifier strings only. No gate names, no route paths,
 * no file content. The tracker's `surface` is always `'portal.yaml'`.
 */
function auditPortalTransformations(
  rootDir: string,
  tracker: ConsistencyTracker,
): void {
  const portalPath = path.join(rootDir, 'portal.yaml');
  if (!fs.existsSync(portalPath)) return;

  let content: string;
  try {
    content = readProjectText(portalPath, rootDir);
  } catch {
    return;
  }

  // Duplicate-key detection: use js-yaml's default (strict) mode — it throws
  // on duplicate mapping keys. If it throws with that reason, record it.
  try {
    yaml.load(content);
  } catch (err) {
    const reason = (err as yaml.YAMLException)?.reason?.toLowerCase() || '';
    if (reason.includes('duplicate')) {
      tracker.record('duplicate-key-detected', 'portal.yaml');
    }
    // Unparseable portal handled by portal-compliance elsewhere; we don't
    // escalate here because the tracker is advisory at reindex time.
    return;
  }

  // Re-parse under FAILSAFE_SCHEMA to walk the document with raw keys intact.
  let parsed: unknown;
  try {
    parsed = yaml.load(content, { schema: yaml.FAILSAFE_SCHEMA });
  } catch {
    return;
  }

  if (!parsed || typeof parsed !== 'object') return;
  const obj = parsed as Record<string, unknown>;

  // prefix-stripped: count gate keys that start with `^`
  const gates = obj.gates;
  if (gates && typeof gates === 'object' && !Array.isArray(gates)) {
    let prefixCount = 0;
    for (const key of Object.keys(gates)) {
      if (key.startsWith('^')) prefixCount++;
    }
    if (prefixCount > 0) {
      tracker.record('prefix-stripped', 'portal.yaml', prefixCount);
    }
  } else if (Array.isArray(gates) && gates.length > 0) {
    // array-coerced: v2 scaffold wrote `gates: []` — the writer coerces to
    // `gates: {}` on the next mutation.
    tracker.record('array-coerced', 'portal.yaml');
  }

  // array-coerced for routes
  const routes = obj.routes;
  if (Array.isArray(routes) && routes.length > 0) {
    tracker.record('array-coerced', 'portal.yaml');
  }

  // default-applied: portal.yaml missing version but present
  if (!obj.version) {
    tracker.record('default-applied', 'portal.yaml');
  }
}

/**
 * Scan .purpose files for transformation classes. Currently detects
 * duplicate-key (js-yaml throws), array-coerced (sections like `components: []`),
 * and prefix-stripped on ids (e.g. a gate key written as `^name`).
 *
 * SECURITY: records classifier strings + surface='purpose.yaml' only. The
 * `surface` classifier is identical across all purpose files — we do NOT
 * include the file path, aggregating counts instead.
 */
function auditPurposeTransformations(
  rootDir: string,
  purposeFiles: string[],
  tracker: ConsistencyTracker,
): void {
  for (const filePath of purposeFiles) {
    let content: string;
    try {
      content = readProjectText(filePath, rootDir);
    } catch {
      continue;
    }

    try {
      yaml.load(content);
    } catch (err) {
      const reason = (err as yaml.YAMLException)?.reason?.toLowerCase() || '';
      if (reason.includes('duplicate')) {
        tracker.record('duplicate-key-detected', 'purpose.yaml');
      }
      continue;
    }

    let parsed: unknown;
    try {
      parsed = yaml.load(content, { schema: yaml.FAILSAFE_SCHEMA });
    } catch {
      continue;
    }
    if (!parsed || typeof parsed !== 'object') continue;
    const obj = parsed as Record<string, unknown>;

    // array-coerced: any top-level section that is an array (should be record)
    const arrayCoercedSections = ['components', 'features', 'gates', 'signals', 'aspects', 'states'];
    let arrayCoercedCount = 0;
    for (const sec of arrayCoercedSections) {
      if (Array.isArray(obj[sec])) arrayCoercedCount++;
    }
    if (arrayCoercedCount > 0) {
      tracker.record('array-coerced', 'purpose.yaml', arrayCoercedCount);
    }

    // prefix-stripped: gate / signal / aspect keys with leading symbols
    const scanSection = (section: unknown, prefix: string): number => {
      if (!section || typeof section !== 'object' || Array.isArray(section)) return 0;
      let n = 0;
      for (const key of Object.keys(section as Record<string, unknown>)) {
        if (key.startsWith(prefix)) n++;
      }
      return n;
    };
    const totalPrefix =
      scanSection(obj.gates, '^') +
      scanSection(obj.signals, '!') +
      scanSection(obj.aspects, '~') +
      scanSection(obj.components, '#') +
      scanSection(obj.features, '#');
    if (totalPrefix > 0) {
      tracker.record('prefix-stripped', 'purpose.yaml', totalPrefix);
    }
  }
}

// ============================================================================
// Navigator Generation (ported from packages/paradigm/src/commands/scan/navigator.ts)
// ============================================================================

interface SymbolInfo {
  id: string;
  /** Full symbol with prefix (e.g. "#checkout") */
  symbol: string;
  type: string;
  filePath?: string;
  data?: unknown;
}

function buildNavigatorData(
  rootDir: string,
  aggregation: { symbols: SymbolInfo[]; purposeFiles: string[] },
): Record<string, unknown> {
  // Group symbols by component type
  const symbolsByComponentType: Record<string, string[]> = {};
  for (const sym of aggregation.symbols) {
    if (sym.type === 'component' && (sym as { componentType?: string }).componentType) {
      const ct = (sym as { componentType?: string }).componentType!;
      if (!symbolsByComponentType[ct]) symbolsByComponentType[ct] = [];
      symbolsByComponentType[ct].push(sym.symbol);
    }
  }

  return {
    version: '1.0',
    generated: new Date().toISOString(),
    structure: buildStructure(rootDir),
    key_files: buildKeyFiles(rootDir),
    skip_patterns: buildSkipPatterns(rootDir),
    symbols: buildSymbolMap(aggregation.symbols, aggregation.purposeFiles, rootDir),
    ...(Object.keys(symbolsByComponentType).length > 0 ? { symbolsByComponentType } : {}),
  };
}

function buildStructure(rootDir: string): Record<string, { paths: string[]; symbol: string }> {
  const structure: Record<string, { paths: string[]; symbol: string }> = {};

  for (const [category, patterns] of Object.entries(DIRECTORY_PATTERNS)) {
    const existingPaths = patterns.filter((p) => fs.existsSync(path.join(rootDir, p)));
    if (existingPaths.length > 0) {
      const symbolInfo = Object.values(SYMBOL_CATEGORIES).find((s) => s.category === category);
      structure[category] = { paths: existingPaths, symbol: symbolInfo?.prefix || '@' };
    }
  }

  return structure;
}

function buildKeyFiles(rootDir: string): Record<string, string[]> {
  const keyFiles: Record<string, string[]> = {};

  for (const [category, patterns] of Object.entries(KEY_FILE_PATTERNS)) {
    const existingPaths = patterns.filter((p) => fs.existsSync(path.join(rootDir, p)));
    if (existingPaths.length > 0) {
      keyFiles[category] = existingPaths;
    }
  }

  if (!keyFiles.config) keyFiles.config = [];
  if (!keyFiles.entry) keyFiles.entry = [];
  if (!keyFiles.types) keyFiles.types = [];

  return keyFiles;
}

function buildSkipPatterns(rootDir: string): {
  always: string[];
  unless_testing: string[];
  unless_docs: string[];
} {
  const patterns = {
    always: [...DEFAULT_SKIP_PATTERNS.always],
    unless_testing: [...DEFAULT_SKIP_PATTERNS.unless_testing],
    unless_docs: [...DEFAULT_SKIP_PATTERNS.unless_docs],
  };

  const gitignorePath = path.join(rootDir, '.gitignore');
  if (fs.existsSync(gitignorePath)) {
    try {
      const content = readProjectText(gitignorePath, rootDir);
      const gitignorePatterns = content
        .split('\n')
        .map((line) => line.trim())
        .filter((line) => line && !line.startsWith('#'))
        .filter(
          (line) =>
            line.endsWith('/') ||
            line.includes('*') ||
            ['node_modules', 'dist', 'build', '.cache'].some((p) => line.includes(p)),
        )
        .slice(0, 20);

      for (const pattern of gitignorePatterns) {
        if (!patterns.always.includes(pattern)) {
          patterns.always.push(pattern);
        }
      }
    } catch {
      // Ignore errors reading .gitignore
    }
  }

  return patterns;
}

function getSymbolPrefix(type: string): string {
  switch (type) {
    case 'feature': return '@';
    case 'component': return '#';
    case 'gate': return '^';
    case 'flow': return '$';
    case 'integration': return '&';
    case 'signal': return '!';
    case 'state': return '%';
    case 'idea': return '?';
    case 'deprecated': return '~';
    case 'aspect': return '~';
    default: return '@';
  }
}

function buildSymbolMap(
  symbols: SymbolInfo[],
  purposeFiles: string[],
  _rootDir: string,
): Record<string, string> {
  const symbolMap: Record<string, string> = {};

  for (const symbol of symbols) {
    const prefix = getSymbolPrefix(symbol.type);
    const symbolId = `${prefix}${symbol.id}`;

    if (symbol.filePath) {
      symbolMap[symbolId] = symbol.filePath;
    } else {
      const matchingPurpose = purposeFiles.find((pf) => {
        const dir = path.dirname(pf);
        return dir.toLowerCase().includes(symbol.id.toLowerCase());
      });
      if (matchingPurpose) {
        symbolMap[symbolId] = path.dirname(matchingPurpose) + '/';
      }
    }
  }

  return symbolMap;
}
