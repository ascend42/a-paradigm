/**
 * Portal Compliance Checker
 *
 * Validates that gates defined in portal.yaml are actually used in the codebase.
 * Language-agnostic: uses grep-based pattern matching to find gate references.
 */

import * as fs from 'fs';
import * as path from 'path';
import * as yaml from 'js-yaml';
import { execFileSync, type ExecFileSyncOptionsWithStringEncoding } from 'child_process';
import { classifyYamlError } from '@a-company/portal-core';
import { listProjectFiles, hasDirSegment, toPosixPath, PRUNE_DIRS, type ProjectFileList } from './project-files.js';
import { isTestOrFixturePath } from '../../../paradigm-mcp/src/utils/test-path.js';
import { suggestForUndeclared, suggestForUnused, type ComplianceSuggestion } from './near-match.js';

// ============================================================================
// Types
// ============================================================================

export interface GateDefinition {
  name: string;
  description?: string;
  check?: string;
}

export interface PortalConfig {
  version?: string;
  gates?: Record<string, GateDefinition | string>;
  routes?: Record<string, string[] | { gates: string[]; method?: string }>;
}

export interface GateReference {
  gate: string;
  file: string;
  line: number;
  context: string;
  matchType: 'symbol' | 'function' | 'config';
}

export interface ComplianceReport {
  /** Overall compliance status */
  status: 'compliant' | 'warnings' | 'violations';
  /** Gates declared in portal.yaml but never referenced in code */
  declaredButUnused: string[];
  /** Unused gates that are attached to routes (documented intent, may be middleware-enforced) */
  routeAttachedUnused: string[];
  /** Unused gates declared in gates section only, never in routes (orphans) */
  orphanUnused: string[];
  /** Gate references found in code but not declared in portal.yaml */
  usedButUndeclared: string[];
  /** Gates that are both declared and used */
  properlyDeclared: string[];
  /** Suggestions for fixes */
  suggestions: string[];
  /** Detailed reference information */
  references: GateReference[];
  /**
   * Portal load error (v5.37.12+). When portal.yaml exists but is unparseable,
   * this is populated with a redacted classifier (no file contents).
   * Consumers MUST treat this as a fail-closed violation.
   */
  portalError?: {
    kind: 'unparseable';
    errorClass: 'duplicate-key' | 'syntax' | 'other';
    /** Redacted short detail safe for logs/telemetry */
    detail: string;
  };
  /**
   * v5.38.0: near-match suggestions for undeclared / unused gates. Each
   * entry pairs an undeclared-or-unused gate with the closest declared-or-used
   * gate from the opposite side (Levenshtein distance ≤ 2 OR ≤ 0.3 ratio).
   *
   * Surfaces ONLY in local user-facing outputs (formatComplianceReport + JSON
   * envelope). Never flows into telemetry; gate names here are acceptable
   * because the user already has portal.yaml on disk.
   */
  nearMatches?: ComplianceSuggestion[];
}

// ============================================================================
// Constants
// ============================================================================

/**
 * Directories to skip when searching
 */
const SKIP_DIRECTORIES = [
  'node_modules',
  '.git',
  'dist',
  'build',
  'coverage',
  '.paradigm',
  'vendor',
  '__pycache__',
  '.next',
  'target',
  '.claude', // agent worktrees: stale copies of real files
];

// ============================================================================
// Portal Loading
// ============================================================================

/**
 * Result of attempting to load portal.yaml.
 *
 * Three states MUST be distinguished at every call site:
 *   - `missing`: no portal.yaml exists (legitimate "no portal" state)
 *   - `unparseable`: portal.yaml exists but js-yaml threw — FAIL CLOSED
 *   - `ok`: portal.yaml parsed successfully
 *
 * Security contract (2026-04-22 audit, v5.37.12):
 *   - `errorClass` is a short classifier; `detail` is a redacted summary.
 *     Neither contains raw file contents, gate names, or route paths.
 *   - Callers that surface errors to users MUST use `errorClass`/`detail`,
 *     never reformat the YAMLException.toString() (which leaks file context).
 */
export type PortalLoadResult =
  | { status: 'missing' }
  | { status: 'unparseable'; errorClass: 'duplicate-key' | 'syntax' | 'other'; detail: string }
  | { status: 'ok'; data: PortalConfig };

/**
 * v5.38.0: `classifyYamlError` now lives in `@a-company/portal-core` — the
 * duplicated copies in paradigm-mcp's yaml-validator and this file have been
 * consolidated. Importing from portal-core keeps the MCP and CLI paths in
 * lock-step so stop-hook and `paradigm portal check` never disagree on how
 * a YAMLException classifies.
 */

/**
 * Load and parse portal.yaml from the project root.
 *
 * Returns a discriminated union so callers cannot conflate "missing file"
 * with "file broken". See `PortalLoadResult` for the security contract.
 *
 * New in v5.37.12 (fail-closed). The v5.37.12 `loadPortalConfigLegacy`
 * back-compat shim was removed in v6.0.
 */
export function loadPortalConfig(rootDir: string): PortalLoadResult {
  const portalPath = path.join(rootDir, 'portal.yaml');

  if (!fs.existsSync(portalPath)) {
    return { status: 'missing' };
  }

  let content: string;
  try {
    content = fs.readFileSync(portalPath, 'utf-8');
  } catch {
    return { status: 'unparseable', errorClass: 'other', detail: 'file read error' };
  }

  try {
    const parsed = yaml.load(content) as PortalConfig;
    return { status: 'ok', data: parsed };
  } catch (err) {
    const { errorClass, detail } = classifyYamlError(err);
    return { status: 'unparseable', errorClass, detail };
  }
}

/**
 * Extract gate names from portal.yaml config
 */
export function extractDeclaredGates(config: PortalConfig): string[] {
  const gates: Set<string> = new Set();

  // Gates from gates section
  if (config.gates) {
    for (const key of Object.keys(config.gates)) {
      // Normalize: remove ^ prefix if present
      const gateName = key.startsWith('^') ? key.slice(1) : key;
      gates.add(gateName);
    }
  }

  // Gates from routes section
  if (config.routes) {
    for (const routeConfig of Object.values(config.routes)) {
      const gateList = Array.isArray(routeConfig) ? routeConfig : routeConfig.gates || [];
      for (const gate of gateList) {
        const gateName = gate.startsWith('^') ? gate.slice(1) : gate;
        gates.add(gateName);
      }
    }
  }

  return Array.from(gates);
}

/**
 * Extract gates that appear in route definitions (documented on routes)
 */
function extractRouteAttachedGates(config: PortalConfig): Set<string> {
  const gates = new Set<string>();
  if (config.routes) {
    for (const routeConfig of Object.values(config.routes)) {
      const gateList = Array.isArray(routeConfig) ? routeConfig : routeConfig.gates || [];
      for (const gate of gateList) {
        const gateName = gate.startsWith('^') ? gate.slice(1) : gate;
        gates.add(gateName);
      }
    }
  }
  return gates;
}

// ============================================================================
// Code Search
// ============================================================================

/**
 * Run grep via execFileSync (avoids shell quoting issues with regex patterns).
 * Prefers ripgrep (rg) when available — much faster on large repos.
 */
function runGrep(rootDir: string, pattern: string): string {
  const options: ExecFileSyncOptionsWithStringEncoding = {
    encoding: 'utf-8',
    maxBuffer: 10 * 1024 * 1024,
    stdio: ['ignore', 'pipe', 'pipe'],
  };

  // Try ripgrep first (faster on large codebases)
  try {
    // Docs (README usage examples of the decorator) are not code that depends on a gate
    const globArgs = [...SKIP_DIRECTORIES.flatMap(d => ['--glob', `!**/${d}/**`]), '--glob', '!*.md', '--glob', '!*.mdx'];
    const rgArgs = ['-n', '--no-ignore-vcs', ...globArgs, '--engine', 'auto', '-e', pattern, '--', rootDir];
    return execFileSync('rg', rgArgs, options);
  } catch (err) {
    // rg exits 1 on no matches: that is an answer, not a failure — re-scanning with grep cost ~2s per pattern
    if ((err as { status?: number }).status === 1) return '';
    // rg not found or error — fall back to grep
  }

  const skipDirArgs = SKIP_DIRECTORIES.map(d => `--exclude-dir=${d}`);
  const grepArgs = ['-rn', ...skipDirArgs, '--exclude=*.md', '--exclude=*.mdx', '-E', '-e', pattern, '--', rootDir];

  try {
    return execFileSync('grep', grepArgs, options);
  } catch {
    // grep exits 1 when no matches; that and any other failure read as no matches
    return '';
  }
}

/**
 * Directory names whose contents never count as gate sources: the code-scan skip
 * list plus generated state trees.
 */
const GATE_FILE_PRUNE: ReadonlySet<string> = new Set([...SKIP_DIRECTORIES, ...PRUNE_DIRS]);

/**
 * Every .purpose and portal.yaml under the root: the only valid sources for gate
 * references (^name means other things in arbitrary code — regex, JSX). Built from
 * the shared #project-files list: `git ls-files` inside a git work tree (so a
 * gitignored file is not a gate source), a pruned walk outside one. Either way the
 * same directories are left out as on the grep path (incl. agent worktrees and
 * build output). Returns absolute paths, sorted.
 *
 * checkPortalCompliance calls this once per run and hands the list to both
 * consumers; pass a ProjectFileList to reuse one the caller already has.
 */
export function listGateFiles(rootDir: string, projectFiles?: ProjectFileList): string[] {
  const list = projectFiles ?? listProjectFiles(rootDir);
  const out: string[] = [];
  for (const rel of list.files) {
    const base = rel.slice(rel.lastIndexOf('/') + 1);
    if (base !== '.purpose' && base !== 'portal.yaml') continue;
    if (hasDirSegment(rel, GATE_FILE_PRUNE)) continue;
    const full = path.join(rootDir, ...rel.split('/'));
    // A directory with a gate file's name is not a gate file
    try {
      if (!fs.statSync(full).isFile()) continue;
    } catch {
      continue;
    }
    out.push(full);
  }
  return out.sort();
}

/**
 * Gates declared outside the root portal.yaml: a package's own portal.yaml `gates:`
 * and a .purpose file's `gates:` section are declarations too (paradigm_purpose add_gate
 * writes the latter), so their ids are not "used but undeclared".
 */
export function extractNestedDeclaredGates(rootDir: string, gateFiles: string[] = listGateFiles(rootDir)): string[] {
  const rootPortal = path.resolve(rootDir, 'portal.yaml');
  const gates = new Set<string>();
  for (const file of gateFiles) {
    if (path.resolve(file) === rootPortal) continue;
    let content: string;
    try {
      content = fs.readFileSync(file, 'utf-8');
    } catch {
      continue;
    }
    // A caret-keyed mapping key (`^gate-id:`) declares a gate in either file kind. v2 .purpose
    // files are not plain YAML (`#component:` keys read as comments), so match lines, not a parse.
    for (const m of content.matchAll(/^\s*\^([a-z][a-z0-9-]+):/gm)) gates.add(m[1]);
    // A `gates:` mapping declares its keys (plain or caret) wherever the file parses as YAML
    try {
      const parsed = yaml.load(content) as { gates?: unknown } | null;
      if (parsed && typeof parsed.gates === 'object' && parsed.gates !== null && !Array.isArray(parsed.gates)) {
        for (const key of Object.keys(parsed.gates)) gates.add(key.startsWith('^') ? key.slice(1) : key);
      }
    } catch {
      // Not plain YAML (v2 symbol keys) or malformed: only its caret keys count; its own validation reports it
    }
  }
  return [...gates];
}

/**
 * Find gate references in the codebase.
 *
 * Strategy: scan ONLY .purpose files, portal.yaml, and .paradigm YAML files
 * for ^gate-name symbol references. Then scan the project's code for function-based
 * gate checks (checkGate, requireGate, @Gate), skipping test files and fixture
 * folders (isTestOrFixturePath): a gate named in a test is not a gate in use.
 */
/** A line that is only a comment: `//`, the start of a block comment, or a `*` continuation line. */
const COMMENT_ONLY_LINE = /^\s*(?:\/\/|\/\*|\*)/;

export function findGateReferences(rootDir: string, gateFilesArg?: string[], projectFilesArg?: ProjectFileList): GateReference[] {
  const references: GateReference[] = [];
  const projectFiles = projectFilesArg ?? listProjectFiles(rootDir);
  const gateFiles = gateFilesArg ?? listGateFiles(rootDir, projectFiles);
  // The code scan and the gate-file list must cover the SAME tree. rg and grep scan
  // more than the project's own files (gitignored directories, submodules, nested
  // repositories), whose .purpose / portal.yaml declarations are not read; a gate
  // used and declared only in there would read as "used but undeclared". So a
  // code-scan hit counts only when its file is in the project file list.
  const listed = new Set(projectFiles.files);

  // 1. Search for ^gate symbol references ONLY in Paradigm-specific files
  for (const file of gateFiles) {
    try {
      const content = fs.readFileSync(file, 'utf-8');
      const lines = content.split('\n');
      for (let i = 0; i < lines.length; i++) {
        const line = lines[i];
        // A gate symbol starts a token: `file.md#^block-id` or `a^b` is not a gate reference
        const gateMatches = line.matchAll(/(?<![\w#./^])\^([a-z][a-z0-9-]+)/g);
        for (const m of gateMatches) {
          references.push({
            gate: m[1],
            file: path.relative(rootDir, file),
            line: i + 1,
            context: line.trim().slice(0, 100),
            matchType: 'symbol',
          });
        }
      }
    } catch {
      // Skip unreadable files
    }
  }

  // 2. Search for function-based gate checks in ALL code (these are unambiguous)
  const functionPatterns = [
    { pattern: "checkGate\\s*\\(['\"]([^'\"]+)['\"]", type: 'function' as const },
    { pattern: "requireGate\\s*\\(['\"]([^'\"]+)['\"]", type: 'function' as const },
    { pattern: "@Gate\\s*\\(['\"]?([^'\"\\)]+)['\"]?\\)", type: 'function' as const },
  ];

  for (const { pattern, type } of functionPatterns) {
    const result = runGrep(rootDir, pattern);

    for (const line of result.split('\n').filter(Boolean)) {
      const match = line.match(/^(.+?):(\d+):(.*)$/);
      if (match) {
        const [, file, lineNum, context] = match;
        const rel = toPosixPath(path.relative(rootDir, file));
        if (!listed.has(rel)) continue;
        // A gate string in a test file or a fixture is an input to a test, not a gate
        // the project uses (the shared rule: paradigm-mcp utils/test-path.ts).
        if (isTestOrFixturePath(rel)) continue;
        // A call written in a comment (a doc line showing the form) is not a gate in use.
        if (COMMENT_ONLY_LINE.test(context)) continue;
        const gateMatch = context.match(new RegExp(pattern));
        if (gateMatch && gateMatch[1]) {
          const gateName = gateMatch[1].startsWith('^') ? gateMatch[1].slice(1) : gateMatch[1];
          references.push({
            gate: gateName,
            file: path.relative(rootDir, file),
            line: parseInt(lineNum, 10),
            context: context.trim().slice(0, 100),
            matchType: type,
          });
        }
      }
    }
  }

  return references;
}

/**
 * Deduplicate gate names from references
 */
function extractUniqueGates(references: GateReference[]): string[] {
  return [...new Set(references.map(r => r.gate))];
}

// ============================================================================
// Compliance Check
// ============================================================================

/**
 * Check portal.yaml compliance against codebase
 *
 * @param rootDir - Project root directory
 * @returns Compliance report
 */
export async function checkPortalCompliance(
  rootDir: string,
  options: {
    /** The run's shared #project-files list, when the caller already has one. */
    projectFiles?: ProjectFileList;
    /** Called with each section's wall time (compliance-check --timings). */
    onTiming?: (section: 'file-list' | 'gate-files' | 'references' | 'nested-declared', ms: number) => void;
    /** Called once with the file list the check used (its source, and why when it was the walk). */
    onFileList?: (list: ProjectFileList) => void;
  } = {},
): Promise<ComplianceReport> {
  const timed = <T>(section: 'file-list' | 'gate-files' | 'references' | 'nested-declared', fn: () => T): T => {
    if (!options.onTiming) return fn();
    const start = performance.now();
    try {
      return fn();
    } finally {
      options.onTiming(section, performance.now() - start);
    }
  };

  const loadResult = loadPortalConfig(rootDir);

  // FAIL-CLOSED: portal.yaml exists but cannot be parsed.
  // Per 2026-04-22 security audit, an unparseable portal must surface as
  // a violation, NEVER as "compliant" / "no portal.yaml". Error details are
  // redacted to avoid leaking gate names / route paths into LLM context.
  if (loadResult.status === 'unparseable') {
    const publicDetail =
      loadResult.errorClass === 'duplicate-key'
        ? 'duplicate mapping key detected'
        : loadResult.errorClass === 'syntax'
          ? 'YAML syntax error'
          : 'YAML parse error';
    return {
      status: 'violations',
      declaredButUnused: [],
      routeAttachedUnused: [],
      orphanUnused: [],
      // Sentinel entry so downstream consumers (stop hook) see a non-zero
      // usedButUndeclaredCount and block. The value is a fixed classifier,
      // not a real gate name — it will never match a live identifier.
      usedButUndeclared: ['__portal_unparseable__'],
      properlyDeclared: [],
      suggestions: [
        `portal.yaml unparseable: ${publicDetail} — run 'paradigm doctor' for details`,
      ],
      references: [],
      portalError: {
        kind: 'unparseable',
        errorClass: loadResult.errorClass,
        detail: loadResult.detail,
      },
    };
  }

  // If no portal.yaml exists, check if any gate references exist in code
  if (loadResult.status === 'missing') {
    const projectFiles = timed('file-list', () => options.projectFiles ?? listProjectFiles(rootDir));
    options.onFileList?.(projectFiles);
    const missingPortalFiles = timed('gate-files', () => listGateFiles(rootDir, projectFiles));
    const references = timed('references', () => findGateReferences(rootDir, missingPortalFiles, projectFiles));
    const usedGates = extractUniqueGates(references);

    if (usedGates.length === 0) {
      return {
        status: 'compliant',
        declaredButUnused: [],
        routeAttachedUnused: [],
        orphanUnused: [],
        usedButUndeclared: [],
        properlyDeclared: [],
        suggestions: ['No portal.yaml found, and no gate references detected in code.'],
        references: [],
      };
    }

    return {
      status: 'violations',
      declaredButUnused: [],
      routeAttachedUnused: [],
      orphanUnused: [],
      usedButUndeclared: usedGates,
      properlyDeclared: [],
      suggestions: [
        'Gate references found in code but no portal.yaml exists.',
        'Create a portal.yaml file to declare these gates:',
        ...usedGates.map(g => `  - ^${g}`),
        '',
        'Run: paradigm portal init',
      ],
      references,
    };
  }

  const config = loadResult.data;

  // Extract declared gates and find references
  const declaredGates = extractDeclaredGates(config);
  const routeAttachedGates = extractRouteAttachedGates(config);
  // One file list per run, shared by the reference scan and the nested-declaration scan
  const projectFiles = timed('file-list', () => options.projectFiles ?? listProjectFiles(rootDir));
  options.onFileList?.(projectFiles);
  const gateFiles = timed('gate-files', () => listGateFiles(rootDir, projectFiles));
  const references = timed('references', () => findGateReferences(rootDir, gateFiles, projectFiles));
  const usedGates = extractUniqueGates(references);

  // Compare declared vs used
  const declaredSet = new Set(declaredGates);
  const usedSet = new Set(usedGates);

  const declaredButUnused = declaredGates.filter(g => !usedSet.has(g));
  const routeAttachedUnused = declaredButUnused.filter(g => routeAttachedGates.has(g));
  const orphanUnused = declaredButUnused.filter(g => !routeAttachedGates.has(g));

  const nestedDeclared = new Set(timed('nested-declared', () => extractNestedDeclaredGates(rootDir, gateFiles)));
  const usedButUndeclared = usedGates.filter(g => !declaredSet.has(g) && !nestedDeclared.has(g));
  const properlyDeclared = declaredGates.filter(g => usedSet.has(g));

  // Generate suggestions
  const suggestions: string[] = [];

  if (routeAttachedUnused.length > 0) {
    suggestions.push('Gates documented on routes but no checkGate/requireGate in code:');
    for (const gate of routeAttachedUnused) {
      suggestions.push(`  - ^${gate} (documented on routes; if enforced by middleware, this may be intentional)`);
    }
    suggestions.push('');
  }

  if (orphanUnused.length > 0) {
    suggestions.push('Orphan gates (declared but never on a route or in code):');
    for (const gate of orphanUnused) {
      suggestions.push(`  - ^${gate} (add to a route or remove from portal.yaml)`);
    }
    suggestions.push('');
  }

  if (usedButUndeclared.length > 0) {
    suggestions.push('Gates used in code but not declared in portal.yaml:');
    for (const gate of usedButUndeclared) {
      suggestions.push(`  - ^${gate} (add to portal.yaml with proper definition)`);
    }
    suggestions.push('');
  }

  // Determine status
  let status: ComplianceReport['status'] = 'compliant';
  if (usedButUndeclared.length > 0) {
    status = 'violations';
  } else if (declaredButUnused.length > 0) {
    status = 'warnings';
  }

  // v5.38.0: compute near-match suggestions (typo detection) in both
  // directions. Filtered against the sentinel so `__portal_unparseable__`
  // never flows through the suggestion engine.
  const nearMatches: ComplianceSuggestion[] = [];
  const undeclaredFiltered = usedButUndeclared.filter(g => g !== '__portal_unparseable__');
  if (undeclaredFiltered.length > 0) {
    nearMatches.push(...suggestForUndeclared(undeclaredFiltered, declaredGates));
  }
  if (declaredButUnused.length > 0 && undeclaredFiltered.length > 0) {
    nearMatches.push(...suggestForUnused(declaredButUnused, undeclaredFiltered));
  }

  return {
    status,
    declaredButUnused,
    routeAttachedUnused,
    orphanUnused,
    usedButUndeclared,
    properlyDeclared,
    suggestions,
    references,
    ...(nearMatches.length > 0 ? { nearMatches } : {}),
  };
}

// ============================================================================
// Formatting
// ============================================================================

/**
 * Format compliance report for CLI output
 */
export function formatComplianceReport(report: ComplianceReport): string {
  const lines: string[] = [];

  // Status header
  const statusIcon = report.status === 'compliant' ? '✓' :
    report.status === 'warnings' ? '⚠' : '✗';
  lines.push(`Portal Compliance: ${statusIcon} ${report.status.toUpperCase()}`);
  lines.push('');

  // Summary counts
  lines.push(`Properly Declared: ${report.properlyDeclared.length}`);
  if (report.routeAttachedUnused.length > 0) {
    lines.push(`Route-Attached, No Code: ${report.routeAttachedUnused.length}`);
  }
  if (report.orphanUnused.length > 0) {
    lines.push(`Orphan Gates: ${report.orphanUnused.length}`);
  }
  if (report.usedButUndeclared.length > 0) {
    lines.push(`Used but Undeclared: ${report.usedButUndeclared.length}`);
  }
  lines.push('');

  // Properly declared gates
  if (report.properlyDeclared.length > 0) {
    lines.push('Gates in Use:');
    for (const gate of report.properlyDeclared) {
      lines.push(`  ✓ ^${gate}`);
    }
    lines.push('');
  }

  // Route-attached but no code (documented intent)
  if (report.routeAttachedUnused.length > 0) {
    lines.push('Route-Attached (no checkGate/requireGate in code):');
    for (const gate of report.routeAttachedUnused) {
      lines.push(`  ⚠ ^${gate}`);
    }
    lines.push('');
  }

  // Orphan gates
  if (report.orphanUnused.length > 0) {
    lines.push('Orphan Gates (declared but never on route or in code):');
    for (const gate of report.orphanUnused) {
      lines.push(`  ⚠ ^${gate}`);
    }
    lines.push('');
  }

  // Portal unparseable — surface the redacted classifier, do not render the sentinel as a gate row
  if (report.portalError) {
    lines.push('Portal Unparseable:');
    lines.push(`  ✗ ${report.portalError.detail} — run 'paradigm doctor' for details`);
    lines.push('');
  }

  // Violations — filter out the __portal_unparseable__ sentinel; portalError above already surfaces it
  const realUndeclared = report.usedButUndeclared.filter(g => g !== '__portal_unparseable__');
  // Build a quick lookup from the near-match suggestions for the undeclared
  // direction so we can inject "Did you mean" hints inline.
  const undeclaredSuggestions = new Map<string, { didYouMean: string; distance: number }>();
  const unusedSuggestions = new Map<string, { didYouMean: string; distance: number }>();
  if (report.nearMatches) {
    for (const s of report.nearMatches) {
      // First occurrence wins — suggestForUndeclared runs before suggestForUnused
      if (realUndeclared.includes(s.gate) && !undeclaredSuggestions.has(s.gate)) {
        undeclaredSuggestions.set(s.gate, { didYouMean: s.didYouMean, distance: s.distance });
      } else if (report.declaredButUnused.includes(s.gate) && !unusedSuggestions.has(s.gate)) {
        unusedSuggestions.set(s.gate, { didYouMean: s.didYouMean, distance: s.distance });
      }
    }
  }

  if (realUndeclared.length > 0) {
    lines.push('Undeclared Gates (used but not in portal.yaml):');
    for (const gate of realUndeclared) {
      lines.push(`  ✗ ^${gate}`);

      // v5.38.0: near-match hint
      const hint = undeclaredSuggestions.get(gate);
      if (hint) {
        lines.push(`      Did you mean: ^${hint.didYouMean}? (declared in portal.yaml)`);
      }

      // Show where it's used
      const refs = report.references.filter(r => r.gate === gate).slice(0, 3);
      for (const ref of refs) {
        lines.push(`      at ${ref.file}:${ref.line}`);
      }
    }
    lines.push('');
  }

  // v5.38.0: render typo hints for declared-but-unused gates too
  if (unusedSuggestions.size > 0) {
    lines.push('Possible Typos (declared gates may be misspelled references):');
    for (const [gate, hint] of unusedSuggestions) {
      lines.push(`  ? ^${gate} — did you mean to reference as ^${hint.didYouMean}?`);
    }
    lines.push('');
  }

  // Suggestions
  if (report.suggestions.length > 0 && report.status !== 'compliant') {
    lines.push('Suggestions:');
    for (const suggestion of report.suggestions) {
      if (suggestion) {
        lines.push(`  ${suggestion}`);
      }
    }
  }

  return lines.join('\n');
}

/**
 * Get a quick summary for doctor command
 */
export function getComplianceSummary(report: ComplianceReport): {
  status: 'ok' | 'warn' | 'error';
  message: string;
} {
  if (report.status === 'compliant') {
    return {
      status: 'ok',
      message: `${report.properlyDeclared.length} gates properly declared`,
    };
  }

  if (report.status === 'warnings') {
    const parts: string[] = [];
    if (report.routeAttachedUnused.length > 0) {
      parts.push(`${report.routeAttachedUnused.length} route-attached`);
    }
    if (report.orphanUnused.length > 0) {
      parts.push(`${report.orphanUnused.length} orphan`);
    }
    return {
      status: 'warn',
      message: parts.length > 0 ? parts.join(', ') + ' gate(s)' : `${report.declaredButUnused.length} unused gates`,
    };
  }

  return {
    status: 'error',
    message: `${report.usedButUndeclared.length} gates used but not declared`,
  };
}
