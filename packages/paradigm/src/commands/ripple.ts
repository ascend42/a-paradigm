/**
 * paradigm ripple - Show change impact analysis for a symbol
 *
 * Analyzes what would be affected if you modify a given symbol. The impact
 * part (edge status, dependents, importers, traps, checks, review scope) is
 * the ledger slice the MCP tool `paradigm_ripple` returns
 * (paradigm-mcp utils/ledger-slice.ts); `--json` prints those fields plus the
 * CLI's own (path, flow membership, test suggestion). No description is
 * returned, and a symbol with no known edges is reported as unknown.
 */

import * as fs from 'fs';
import * as path from 'path';
import chalk from 'chalk';
import ora from 'ora';
import { log } from '../utils/logger.js';
import { out, dim, kv } from '../utils/cli-output.js';
import {
  buildLedgerSlice,
  formatLedgerJson,
  LEDGER_DEFAULT_DEPTH,
  type LedgerSlice,
  type LedgerSliceContext,
} from '../../../paradigm-mcp/src/utils/ledger-slice.js';
import {
  aggregateFromDirectory,
  buildSymbolIndex,
  resolveSymbol,
  sourcesOf,
  getReferencesTo,
  getReferencesFrom,
  getSymbolsByType,
  parseSymbol,
  type SymbolEntry,
  type SymbolIndex,
} from '@a-company/premise-core';

export interface RippleOptions {
  /** Hops for indirect dependents. Commander passes the flag's string. */
  depth?: number | string;
  json?: boolean;
  quiet?: boolean;
}

interface RippleResult {
  symbol: string;
  type: string;
  path: string;

  // Direct relationships
  requires: string[];      // Symbols this requires (references)
  requiredBy: string[];    // Symbols that require this (referencedBy)
  
  // Categorized impact
  downstream: {
    components: string[];
    signals: string[];
    aspects: string[];
  };

  upstream: {
    gates: string[];
    flows: string[];
  };
  
  // Flows this is part of
  partOfFlows: { flow: string; position: number; total: number }[];
  
  // Test suggestion
  testPath?: string;
  testCommand?: string;
}

/**
 * Find which flows a symbol is part of
 */
function findFlowMembership(
  symbol: string,
  index: SymbolIndex
): { flow: string; position: number; total: number }[] {
  const flows = getSymbolsByType(index, 'flow');
  const memberships: { flow: string; position: number; total: number }[] = [];
  
  for (const flow of flows) {
    const data = flow.data as { sequence?: string[]; gates?: string[] } | undefined;
    const sequence = data?.sequence || data?.gates || flow.references;
    
    const position = sequence.indexOf(symbol);
    if (position !== -1) {
      memberships.push({
        flow: flow.symbol,
        position: position + 1, // 1-indexed for display
        total: sequence.length,
      });
    }
  }
  
  return memberships;
}

/**
 * The file to anchor test suggestions on. A gate's canonical entry lives in
 * portal.yaml, but the code it guards is next to the .purpose that also
 * declares (or references) it — prefer that .purpose source when one exists.
 */
export function testAnchorPath(entry: SymbolEntry): string {
  if (entry.source === 'purpose') return entry.filePath;
  const purpose = sourcesOf(entry).find((s) => s.source === 'purpose');
  return purpose?.filePath ?? entry.filePath;
}

/**
 * The test runner a package uses, read from its package.json: `vitest` or
 * `jest` when its test script or its dependencies name one, null otherwise.
 */
function testRunnerOf(packageJson: string): 'vitest' | 'jest' | null {
  try {
    if (fs.statSync(packageJson).size > 256 * 1024) return null;
    const pkg = JSON.parse(fs.readFileSync(packageJson, 'utf8')) as Record<string, unknown>;
    const scripts = (pkg.scripts ?? {}) as Record<string, unknown>;
    const script = typeof scripts.test === 'string' ? scripts.test : '';
    const deps = { ...(pkg.devDependencies as object | undefined), ...(pkg.dependencies as object | undefined) };
    for (const runner of ['vitest', 'jest'] as const) {
      if (new RegExp(`\\b${runner}\\b`).test(script) || runner in deps) return runner;
    }
  } catch {
    // no package.json here, or not JSON
  }
  return null;
}

/**
 * Suggest where a symbol's tests are and how to run them. The command is
 * derived from the nearest package.json at or above the symbol's directory
 * (inside `rootDir`): `npx vitest run <dir>` or `npx jest <dir>`, to be run
 * from that package. With no package.json naming a known runner there is no
 * `testCommand`, only the path pattern.
 */
export function suggestTestPath(symbolPath: string, rootDir?: string): { testPath?: string; testCommand?: string } {
  const dir = path.dirname(symbolPath);
  const testPath = `${dir}/**/*.test.{ts,tsx}`;

  const root = path.resolve(rootDir ?? dir);
  const inside = (p: string): boolean => {
    const rel = path.relative(root, p);
    return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
  };
  for (let pkgDir = path.resolve(dir); inside(pkgDir); pkgDir = path.dirname(pkgDir)) {
    const packageJson = path.join(pkgDir, 'package.json');
    if (fs.existsSync(packageJson)) {
      const runner = testRunnerOf(packageJson);
      if (!runner) break;
      const target = path.relative(pkgDir, path.resolve(dir)).split(path.sep).join('/');
      const quoted = target ? ` "${target}"` : '';
      const run = runner === 'vitest' ? `npx vitest run${quoted}` : `npx jest${quoted}`;
      const from = path.relative(root, pkgDir).split(path.sep).join('/');
      return { testPath, testCommand: from ? `cd "${from}" && ${run}` : run };
    }
    if (path.dirname(pkgDir) === pkgDir) break;
  }
  return { testPath };
}

/**
 * Categorize symbols by type
 */
function categorize(symbols: SymbolEntry[]): {
  components: string[];
  gates: string[];
  signals: string[];
  flows: string[];
  aspects: string[];
} {
  return {
    components: symbols.filter(s => s.type === 'component').map(s => s.symbol),
    gates: symbols.filter(s => s.type === 'gate').map(s => s.symbol),
    signals: symbols.filter(s => s.type === 'signal').map(s => s.symbol),
    flows: symbols.filter(s => s.type === 'flow').map(s => s.symbol),
    aspects: symbols.filter(s => s.type === 'aspect').map(s => s.symbol),
  };
}

/**
 * Analyze ripple effects for a user-typed symbol. Resolution is fuzzy (case /
 * bare-name tolerant); an ambiguous name yields `candidates`, not a result.
 */
export function analyzeRipple(
  symbol: string,
  index: SymbolIndex,
  rootDir?: string,
): { ripple?: RippleResult; candidates: string[] } {
  const { entry, candidates } = resolveSymbol(index, symbol);
  if (!entry) return { candidates: candidates.map((c) => c.symbol) };
  // Traverse on the canonical symbol — "Foo" / "foo" resolve to "#foo".
  const canonical = entry.symbol;
  
  // Get direct relationships
  const referencesTo = getReferencesTo(index, canonical);   // What references this
  const referencesFrom = getReferencesFrom(index, canonical); // What this references
  
  const toCategorized = categorize(referencesTo);
  const fromCategorized = categorize(referencesFrom);
  
  // Find flow memberships
  const partOfFlows = findFlowMembership(canonical, index);
  
  // Suggest test path
  const { testPath, testCommand } = suggestTestPath(testAnchorPath(entry), rootDir);
  
  const ripple: RippleResult = {
    symbol: entry.symbol,
    type: entry.type,
    path: entry.filePath,

    requires: entry.references,
    requiredBy: entry.referencedBy,
    
    downstream: {
      components: toCategorized.components,
      signals: toCategorized.signals,
      aspects: toCategorized.aspects,
    },

    upstream: {
      gates: fromCategorized.gates,
      flows: fromCategorized.flows,
    },
    
    partOfFlows,
    testPath,
    ...(testCommand ? { testCommand } : {}),
  };
  return { ripple, candidates: [entry.symbol] };
}

/** What `paradigm ripple --json` prints: the ledger slice plus the CLI's own fields. */
export type RippleJson = LedgerSlice & Omit<RippleResult, 'symbol' | 'type'>;

/**
 * The `--json` answer for a user-typed symbol: the same slice fields as the
 * MCP tool (edgeStatus, impact, analysis, traps, checks, dependencyTraps, summary,
 * reviewScope), then path, requires / requiredBy, flow membership and the
 * test suggestion. `candidates` instead when the name is ambiguous or unknown.
 */
export function rippleJson(
  symbol: string,
  ctx: LedgerSliceContext,
  options: { depth?: number } = {},
): { answer?: RippleJson; candidates: string[] } {
  const { ripple, candidates } = analyzeRipple(symbol, ctx.index, ctx.rootDir);
  if (!ripple) return { candidates };
  // `paradigm ripple` is a read-only command (#command-policy): when the import
  // scan has not been written yet it is taken in memory, never saved.
  const built = buildLedgerSlice(ctx, { symbol: ripple.symbol }, { depth: options.depth, buildEdges: 'memory' });
  if (!built.ok) return { candidates: built.candidates };
  const { symbol: _symbol, type: _type, ...cli } = ripple;
  const { reviewScope, ...slice } = built.slice;
  return { answer: { ...slice, ...cli, reviewScope }, candidates };
}

export async function rippleCommand(symbolArg: string, targetPath?: string, options: RippleOptions = {}) {
  const cwd = process.cwd();
  const absolutePath = targetPath ? path.resolve(cwd, targetPath) : cwd;

  // Validate symbol format
  const parsed = parseSymbol(symbolArg);
  if (!parsed) {
    if (options.json) {
      out(JSON.stringify({ error: 'Invalid symbol format', symbol: symbolArg }, null, 2));
      process.exit(1);
    }
    console.log(chalk.red(`\n❌ Invalid symbol format: ${symbolArg}`));
    console.log(chalk.gray('  Symbols must start with @, #, ^, !, $, %, ~, or ?'));
    console.log(chalk.gray('  Example: paradigm ripple @checkout\n'));
    process.exit(1);
  }

  if (!options.quiet && !options.json) {
    console.log(chalk.blue(`\n🌊 Ripple Analysis for ${chalk.cyan(symbolArg)}\n`));
  }

  // --json: stdout carries only the JSON document, so nothing is logged (as `paradigm doctor --json`).
  const tracker = options.json ? null : log.command('ripple').start('Analyzing ripple effects', { symbol: symbolArg });
  const spinner = options.json ? null : ora('Analyzing impact...').start();

  try {
    // Aggregate symbols
    const result = await aggregateFromDirectory(absolutePath);
    const index = buildSymbolIndex(result);
    log.operation('aggregate').debug('Symbols aggregated for ripple', { symbol: symbolArg });

    // Analyze ripple
    const { ripple, candidates } = analyzeRipple(symbolArg, index, absolutePath);

    // Ambiguous name: list the candidates — it IS indexed, just not uniquely.
    if (!ripple && candidates.length > 1) {
      spinner?.fail(`Ambiguous symbol: ${symbolArg}`);
      tracker?.error('Ambiguous symbol', { symbol: symbolArg, candidates: candidates.length });
      if (options.json) {
        console.log(JSON.stringify({ error: 'Ambiguous symbol', symbol: symbolArg, candidates }, null, 2));
      } else {
        console.log(chalk.yellow('\n  Did you mean one of:'));
        for (const c of candidates) console.log(chalk.gray(`    ${c}`));
        console.log('');
      }
      process.exit(1);
    }

    if (!ripple) {
      spinner?.fail(`Symbol not found: ${symbolArg}`);
      tracker?.error('Symbol not found', { symbol: symbolArg });
      if (options.json) {
        out(JSON.stringify({ error: 'Symbol not found', symbol: symbolArg, candidates: [] }, null, 2));
        process.exit(1);
      }
      console.log(chalk.gray('\n  Available symbols of this type:'));
      const sameType = getSymbolsByType(index, parsed.type).slice(0, 5);
      for (const s of sameType) {
        console.log(chalk.gray(`    ${s.symbol}`));
      }
      if (getSymbolsByType(index, parsed.type).length > 5) {
        console.log(chalk.gray(`    ... and more`));
      }
      console.log('');
      process.exit(1);
    }

    const depth = Number(options.depth);
    const { answer } = rippleJson(
      ripple.symbol,
      { rootDir: absolutePath, index, aggregation: result },
      { depth: Number.isFinite(depth) && depth > 0 ? depth : LEDGER_DEFAULT_DEPTH },
    );

    spinner?.succeed('Impact analyzed');
    // The counts the answer reports (recorded and derived), not the recorded lists alone.
    tracker?.success('Ripple analysis complete', {
      symbol: ripple.symbol,
      edges: answer?.edgeStatus ?? 'recorded',
      dependents: answer?.summary.directCount ?? ripple.requiredBy.length,
      indirect: answer?.summary.indirectCount ?? 0,
      dependsOn: answer?.summary.dependsOnCount ?? ripple.requires.length,
      importers: answer?.analysis.importers.count ?? 0,
    });

    // Output as JSON if requested
    if (options.json) {
      out(formatLedgerJson(answer ?? ripple));
      return answer ?? ripple;
    }

    // Pretty print the ripple analysis
    console.log(chalk.white('Symbol Info'));
    console.log(chalk.gray('─'.repeat(50)));
    console.log(`  Type:        ${chalk.cyan(ripple.type)}`);
    console.log(`  Path:        ${chalk.gray(ripple.path)}`);
    console.log('');

    // Upstream (what this requires)
    if (ripple.requires.length > 0) {
      console.log(chalk.white('⬆️  Upstream (What this requires)'));
      console.log(chalk.gray('─'.repeat(50)));
      if (ripple.upstream.gates.length > 0) {
        console.log(`  Gates:    ${ripple.upstream.gates.map(p => chalk.red(p)).join(', ')}`);
      }
      if (ripple.upstream.flows.length > 0) {
        console.log(`  Flows:    ${ripple.upstream.flows.map(f => chalk.cyan(f)).join(', ')}`);
      }
      // Show other references
      const otherRefs = ripple.requires.filter(
        r => !ripple.upstream.gates.includes(r) &&
             !ripple.upstream.flows.includes(r)
      );
      if (otherRefs.length > 0) {
        console.log(`  Other:    ${otherRefs.map(r => chalk.gray(r)).join(', ')}`);
      }
      console.log('');
    }

    // Downstream (what would be affected)
    if (ripple.requiredBy.length > 0) {
      console.log(chalk.white('⬇️  Downstream (What would be affected)'));
      console.log(chalk.gray('─'.repeat(50)));
      if (ripple.downstream.components.length > 0) {
        console.log(`  Components:  ${ripple.downstream.components.map(c => chalk.green(c)).join(', ')}`);
      }
      if (ripple.downstream.signals.length > 0) {
        console.log(`  Signals:     ${ripple.downstream.signals.map(s => chalk.yellow(s)).join(', ')}`);
      }
      if (ripple.downstream.aspects.length > 0) {
        console.log(`  Aspects:     ${ripple.downstream.aspects.map(a => chalk.magenta(a)).join(', ')}`);
      }
      // Show other references
      const otherRefs = ripple.requiredBy.filter(
        r => !ripple.downstream.components.includes(r) &&
             !ripple.downstream.signals.includes(r) &&
             !ripple.downstream.aspects.includes(r)
      );
      if (otherRefs.length > 0) {
        console.log(`  Other:       ${otherRefs.map(r => chalk.gray(r)).join(', ')}`);
      }
      console.log('');
    }

    // Flow membership
    if (ripple.partOfFlows.length > 0) {
      console.log(chalk.white('🔄 Part of Flows'));
      console.log(chalk.gray('─'.repeat(50)));
      for (const { flow, position, total } of ripple.partOfFlows) {
        console.log(`  ${chalk.cyan(flow)} (step ${position} of ${total})`);
      }
      console.log('');
    }

    // Test suggestion
    if (ripple.testCommand) {
      console.log(chalk.white('🧪 Test Suggestion'));
      console.log(chalk.gray('─'.repeat(50)));
      console.log(`  ${chalk.gray(ripple.testCommand)}`);
      console.log('');
    }

    // Impact summary: the ledger slice, in its own words
    console.log(chalk.white('📊 Impact Summary'));
    console.log(chalk.gray('─'.repeat(50)));
    if (answer) {
      const impactColor =
        answer.impact === 'high' ? chalk.red : answer.impact === 'medium' ? chalk.yellow : answer.impact === 'unknown' ? chalk.magenta : chalk.green;
      kv('Edges', answer.edgeStatus + (answer.edgeReason ? ` (${answer.edgeReason})` : ''));
      kv('Impact', impactColor(answer.impact));
      kv('Dependents', `${answer.summary.directCount} direct (${answer.summary.componentDependents ?? 0} components), ${answer.summary.indirectCount} indirect`);
      kv('Importers', String(answer.analysis.importers.count));
      for (const file of answer.analysis.importers.files) dim(`    ${file}`);
      if (answer.analysis.importers.truncated) {
        dim(`    (+${answer.analysis.importers.count - answer.analysis.importers.files.length} more not shown)`);
      }
      if (answer.traps.length > 0) {
        out('');
        out(chalk.white('  Traps'));
        for (const trap of answer.traps) out(`    ${trap}`);
      }
      if (answer.dependencyTraps && answer.dependencyTraps.length > 0) {
        out('');
        out(chalk.white('  Traps of what it depends on'));
        for (const dep of answer.dependencyTraps) {
          const via = dep.hops === 2 && dep.via ? ` (via ${dep.via})` : '';
          for (const trap of dep.traps) out(`    ${dep.symbol}${via}: ${trap}`);
        }
      }
      if (answer.checks.length > 0) {
        out('');
        out(chalk.white(answer.checksFrom === 'tests' ? '  Checks (from tests)' : '  Checks'));
        for (const check of answer.checks) out(`    ${check}`);
      }
      out('');
      for (const line of answer.reviewScope) dim(`  ${line}`);
    } else {
      kv('Direct dependents', String(ripple.requiredBy.length));
    }
    console.log('');

    return ripple;

  } catch (error) {
    spinner?.fail('Analysis failed');
    tracker?.error('Ripple analysis failed', { symbol: symbolArg, error: (error as Error).message });
    if (options.json) out(JSON.stringify({ error: 'Ripple analysis failed', message: (error as Error).message }, null, 2));
    else console.log(chalk.red(`Error: ${(error as Error).message}\n`));
    process.exit(1);
  }
}
