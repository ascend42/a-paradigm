/**
 * Aggregator for combining multiple .purpose files
 */

import * as fs from 'fs';
import * as path from 'path';
// glob/raw, never 'glob': the package root is a prebuilt bundle with its own frozen minimatch npm audit can't see (#audit-shipped)
import { glob } from 'glob/raw';
import type {
  AggregatedPurpose,
  PurposeFile,
  PurposeItem,
  PurposeItemArray,
  AspectDefinition,
  GateDefinition,
  StateDefinition,
  SignalDefinition,
  FlowDefinition,
  FlowWithSteps,
} from './types.js';

/**
 * Helper to normalize features/components to entries regardless of format
 */
function normalizeItemsToEntries(
  items: Record<string, PurposeItem> | PurposeItemArray[] | undefined
): Array<[string, PurposeItem]> {
  if (!items) return [];
  
  if (Array.isArray(items)) {
    // Array format: [{ id, description, ... }]
    return items.map((item) => [item.id, item]);
  } else {
    // Record format: { id: { description, ... } }
    return Object.entries(items);
  }
}
import { parsePurposeFile, describePurposeParseFailure, type PurposeParseFailure } from './parser.js';
import { filterGitIgnored } from './coverage.js';

/**
 * Parsed purpose file with its path
 */
export interface ParsedPurposeFile {
  filePath: string;
  data: PurposeFile;
}

/**
 * Normalize top-level symbol-prefixed keys into standard dict format.
 * Converts #Component: → components.Component, $flow: → flows.flow, etc.
 * This allows .purpose files using the #Component: shorthand to be indexed.
 */
export function normalizeSymbolKeys(data: PurposeFile): PurposeFile {
  const prefixMap: Record<string, string> = {
    '#': 'components',
    '$': 'flows',
    '^': 'gates',
    '!': 'signals',
    '~': 'aspects',
  };

  for (const key of Object.keys(data)) {
    const prefix = key[0];
    const target = prefixMap[prefix];
    if (!target || key.length < 2) continue;

    const id = key.slice(1); // strip prefix
    const value = (data as Record<string, unknown>)[key];
    if (typeof value !== 'object' || value === null) continue;

    // Initialize target dict if needed
    const dict = ((data as Record<string, unknown>)[target] as Record<string, unknown>) || {};
    if (!(target in data)) {
      (data as Record<string, unknown>)[target] = dict;
    }
    // Don't overwrite existing entries
    if (!(id in dict)) {
      dict[id] = value;
    }
    // Remove the top-level prefixed key
    delete (data as Record<string, unknown>)[key];
  }

  return data;
}

/**
 * Aggregate multiple purpose files into a single context
 */
export function aggregatePurposes(parsedFiles: ParsedPurposeFile[]): AggregatedPurpose {
  const basePurpose: AggregatedPurpose = {
    description: '',
    context: [],
    rules: {},
    features: {},
    components: {},
    referencedItems: {},
    ruleConflicts: [],
  };

  if (!parsedFiles || parsedFiles.length === 0) {
    return basePurpose;
  }

  // Aggregate from parent to child (files are expected to be sorted by depth)
  parsedFiles.forEach(({ data }) => {
    // Merge context arrays (union, no duplicates)
    const existingContext = new Set(basePurpose.context);
    for (const ctx of data.context || []) {
      if (!existingContext.has(ctx)) {
        basePurpose.context.push(ctx);
        existingContext.add(ctx);
      }
    }

    // Deep merge rules, tracking conflicts
    if (data.rules) {
      for (const [key, value] of Object.entries(data.rules)) {
        if (basePurpose.rules[key] !== undefined && basePurpose.rules[key] !== value) {
          basePurpose.ruleConflicts.push(
            `Conflict on rule "${key}": existing value "${basePurpose.rules[key]}" overwritten with "${value}"`
          );
        }
        basePurpose.rules[key] = value;
      }
    }

    // Merge features and components (normalize to record format)
    const featureEntries = normalizeItemsToEntries(data.features);
    for (const [id, item] of featureEntries) {
      basePurpose.features[id] = item;
    }
    
    const componentEntries = normalizeItemsToEntries(data.components);
    for (const [id, item] of componentEntries) {
      basePurpose.components[id] = item;
    }
  });

  // The last file in the list is the most specific one
  const lastFile = parsedFiles[parsedFiles.length - 1];
  basePurpose.description = lastFile.data.description || basePurpose.description;
  basePurpose.apiSpec = lastFile.data.apiSpec || basePurpose.apiSpec;

  return basePurpose;
}

/**
 * Directories whose .purpose files are never symbol sources, at ANY depth.
 *
 * Compare PRUNE_DIRS in the CLI's core/project-files.ts (this package cannot
 * import it). PRUNE_DIRS holds what NO check reads: node_modules, .git,
 * .warpline, .build, .loom. Those five are here too. The rest of this list is
 * intentionally only here: build and tool output (dist, build, coverage, .next,
 * .turbo, .venv, .cache, Pods, DerivedData) and agent checkouts (.worktrees)
 * can hold real project files that other checks must still see, but a .purpose
 * in them is a copy, and duplicates are resolved last-write-wins, so leaving
 * them in made the winning definition depend on build artefacts.
 */
export const PURPOSE_IGNORE_DIR_NAMES: readonly string[] = Object.freeze([
  'node_modules',
  'dist',
  '.git',
  '.worktrees',
  '.warpline',
  '.loom',
  'build',
  '.build',
  'coverage',
  '.next',
  '.turbo',
  '.venv',
  '.cache',
  'Pods',
  'DerivedData',
]);

/**
 * Root-relative directories whose .purpose files are never symbol sources:
 * Claude Code state (agent worktrees are full copies of the repository) and
 * Paradigm's own records. `.paradigm/agents/.purpose` and `.github/**` stay
 * visible; lore, events, history, work logs and research notes are records
 * with thousands of files, not code, and are not walked.
 */
export const PURPOSE_IGNORE_ROOT_DIRS: readonly string[] = Object.freeze([
  '.claude',
  '.paradigm/lore',
  '.paradigm/events',
  '.paradigm/history',
  '.paradigm/work-log',
  '.paradigm/research',
]);

/**
 * Default ignore globs for .purpose discovery (relative to the search root),
 * derived from the two lists above. glob runs with `dot: true`, so a .purpose
 * under a dot-directory the project tracks is a symbol source like any other;
 * these entries are what keeps tool state, records and copies out.
 */
export const DEFAULT_PURPOSE_IGNORE: readonly string[] = Object.freeze([
  ...PURPOSE_IGNORE_DIR_NAMES.map((name) => `**/${name}/**`),
  ...PURPOSE_IGNORE_ROOT_DIRS.map((dir) => `${dir}/**`),
]);

/**
 * The same policy as DEFAULT_PURPOSE_IGNORE for a root-relative, forward-slash
 * path, for callers that hold a file list instead of running the glob (the
 * CLI's shared project file list). True when the path is not a symbol source.
 */
export function isPurposePathIgnored(relPath: string): boolean {
  for (const dir of PURPOSE_IGNORE_ROOT_DIRS) {
    if (relPath.startsWith(`${dir}/`)) return true;
  }
  const segments = relPath.split('/');
  for (let i = 0; i < segments.length - 1; i++) {
    if (PURPOSE_IGNORE_DIR_NAMES.includes(segments[i])) return true;
  }
  return false;
}

/**
 * Extra globs used by findPurposeFiles({ respectGitignore: true }) when git
 * cannot answer (not a work tree, git missing): release output such as
 * packages/gnomon/release/Gnomon.app carries copies of .purpose files.
 */
export const NON_GIT_RELEASE_IGNORE: readonly string[] = Object.freeze(['**/release/**']);

export interface FindPurposeFilesOptions {
  /**
   * Drop .purpose files git ignores (`git check-ignore`), so build and release
   * output is never read as a symbol source. Outside a git work tree falls back
   * to NON_GIT_RELEASE_IGNORE. Default false (discovery order and set are
   * load-bearing for the premise index; callers opt in).
   */
  respectGitignore?: boolean;
}

/** The real path of a folder, or the path as given when it cannot be resolved. */
function realFolderOr(dir: string): string {
  try {
    return fs.realpathSync(dir);
  } catch {
    return dir;
  }
}

/**
 * Find all .purpose files in a directory tree, sorted by depth. The walk starts at the real folder of the root, because
 * glob does not descend from a root that is a symbolic link; the paths returned are under the root as it was given. A
 * folder inside the tree that is a link is not walked.
 */
export async function findPurposeFiles(rootDir: string, options: FindPurposeFilesOptions = {}): Promise<string[]> {
  const absoluteRoot = path.resolve(rootDir);
  const realRoot = realFolderOr(absoluteRoot);
  const walk = async (ignore: string[]): Promise<string[]> => {
    const found = await glob('**/.purpose', { cwd: realRoot, absolute: true, dot: true, ignore });
    return realRoot === absoluteRoot ? found : found.map((f) => path.join(absoluteRoot, path.relative(realRoot, f)));
  };

  let files = await walk([...DEFAULT_PURPOSE_IGNORE]);

  if (options.respectGitignore) {
    const ignored = filterGitIgnored(absoluteRoot, files);
    if (ignored) {
      files = files.filter((f) => !ignored.has(path.resolve(f)));
    } else {
      const fallback = await walk([...DEFAULT_PURPOSE_IGNORE, ...NON_GIT_RELEASE_IGNORE]);
      const keep = new Set(fallback.map((f) => path.resolve(f)));
      files = files.filter((f) => keep.has(path.resolve(f)));
    }
  }

  // Sort by depth (shallowest first for proper aggregation), then break ties by
  // the REPO-RELATIVE path with a stable string compare.
  //
  // Depth alone is NOT a total order: files at the same depth fall back to
  // glob/filesystem order, which varies across machines and across temp-worktree
  // checkouts of the same commit. That nondeterminism flips which DUPLICATE
  // symbol wins last-write-wins in the extract* helpers, and (because the Loom
  // Oracle's essence is Merkle-by-target) cascades into phantom semantic deltas
  // — i.e. diff(absorb(HEAD), absorb(HEAD)) != 0. Sorting on the repo-relative
  // path (the absoluteRoot prefix is stripped so two different temp-dir prefixes
  // sort identically) makes duplicate-symbol resolution + all downstream Merkle
  // essences deterministic. See Loom Oracle / scan-index nondeterminism
  // (paradigm task T-2026-06-13-011).
  return files.sort((a, b) => {
    const depthA = a.split(path.sep).length;
    const depthB = b.split(path.sep).length;
    if (depthA !== depthB) return depthA - depthB;
    const relA = path.relative(absoluteRoot, a);
    const relB = path.relative(absoluteRoot, b);
    return relA < relB ? -1 : relA > relB ? 1 : 0;
  });
}

/**
 * Find and parse all .purpose files up to and including a target path
 */
export async function collectPurposeChain(targetPath: string): Promise<ParsedPurposeFile[]> {
  const absoluteTarget = path.resolve(targetPath);
  const targetDir = fs.statSync(absoluteTarget).isDirectory()
    ? absoluteTarget
    : path.dirname(absoluteTarget);

  const chain: ParsedPurposeFile[] = [];
  let currentDir = targetDir;
  const root = path.parse(currentDir).root;

  // Walk up the directory tree
  while (currentDir !== root) {
    const purposePath = path.join(currentDir, '.purpose');
    if (fs.existsSync(purposePath)) {
      const { data, errors } = parsePurposeFile(purposePath);
      if (data && errors.length === 0) {
        chain.unshift({ filePath: purposePath, data });
      } else if (!data) {
        // Never a silent skip (T-2026-12-14-001).
        console.warn(`Purpose file did not parse, left out of the chain: ${describePurposeParseFailure({ filePath: purposePath, errors })}`);
      }
    }
    currentDir = path.dirname(currentDir);
  }

  return chain;
}

/**
 * Aggregate all purpose files for a given path
 */
export async function aggregateForPath(targetPath: string): Promise<AggregatedPurpose> {
  const chain = await collectPurposeChain(targetPath);
  return aggregatePurposes(chain);
}

/**
 * Get all parsed purpose files from a root directory
 */
export interface GetAllPurposeFilesOptions extends FindPurposeFilesOptions {
  /**
   * Receives every file that did not parse (T-2026-12-14-001). Without it the
   * failure is written to stderr: a file that fails to parse is never dropped
   * silently.
   */
  failures?: PurposeParseFailure[];
}

/**
 * Record a .purpose file that did not parse: into the caller's collector when
 * one is given, otherwise as a stderr warning. Shared by every bulk loader.
 */
export function reportPurposeParseFailure(failure: PurposeParseFailure, failures?: PurposeParseFailure[]): void {
  if (failures) failures.push(failure);
  else console.warn(`Purpose file did not parse: ${describePurposeParseFailure(failure)}`);
}

export async function getAllPurposeFiles(
  rootDir: string,
  options: GetAllPurposeFilesOptions = {},
): Promise<ParsedPurposeFile[]> {
  const { failures, ...findOptions } = options;
  const files = await findPurposeFiles(rootDir, findOptions);
  const parsed: ParsedPurposeFile[] = [];

  for (const filePath of files) {
    const { data, errors } = parsePurposeFile(filePath, rootDir);
    if (data) {
      parsed.push({ filePath, data });
      if (errors.length > 0) {
        console.warn(`Warnings parsing ${filePath}:`, errors);
      }
    } else {
      reportPurposeParseFailure({ filePath, errors }, failures);
    }
  }

  return parsed;
}

/**
 * Called by the extract* functions just before a later definition overwrites
 * an earlier one with the same id (last-wins). Lets callers surface
 * within-category duplicates that the Map would otherwise hide.
 */
export type ShadowCallback = (id: string, shadowedFilePath: string, winnerFilePath: string) => void;

/**
 * Extract all features from parsed purpose files
 */
export function extractFeatures(parsedFiles: ParsedPurposeFile[], onShadow?: ShadowCallback): Map<string, { item: PurposeItem; filePath: string }> {
  const features = new Map<string, { item: PurposeItem; filePath: string }>();

  for (const { filePath, data } of parsedFiles) {
    // Handle both array and record formats
    const entries = normalizeItemsToEntries(data.features);
    for (const [id, item] of entries) {
      const prior = features.get(id);
      if (prior && onShadow) onShadow(id, prior.filePath, filePath);
      features.set(id, { item, filePath });
    }
  }

  return features;
}

/**
 * Extract all components from parsed purpose files
 */
export function extractComponents(parsedFiles: ParsedPurposeFile[], onShadow?: ShadowCallback): Map<string, { item: PurposeItem; filePath: string }> {
  const components = new Map<string, { item: PurposeItem; filePath: string }>();

  for (const { filePath, data } of parsedFiles) {
    // Handle both array and record formats
    const entries = normalizeItemsToEntries(data.components);
    for (const [id, item] of entries) {
      const prior = components.get(id);
      if (prior && onShadow) onShadow(id, prior.filePath, filePath);
      components.set(id, { item, filePath });
    }
  }

  return components;
}

/**
 * Extract all gates from parsed purpose files
 */
export function extractGates(parsedFiles: ParsedPurposeFile[], onShadow?: ShadowCallback): Map<string, { item: GateDefinition; filePath: string }> {
  const gates = new Map<string, { item: GateDefinition; filePath: string }>();

  for (const { filePath, data } of parsedFiles) {
    if (data.gates) {
      for (const [id, item] of Object.entries(data.gates)) {
        const prior = gates.get(id);
        if (prior && onShadow) onShadow(id, prior.filePath, filePath);
        gates.set(id, { item, filePath });
      }
    }
  }

  return gates;
}

/**
 * Extract all states from parsed purpose files
 */
export function extractStates(parsedFiles: ParsedPurposeFile[], onShadow?: ShadowCallback): Map<string, { item: StateDefinition; filePath: string }> {
  const states = new Map<string, { item: StateDefinition; filePath: string }>();

  for (const { filePath, data } of parsedFiles) {
    if (data.states) {
      for (const [id, item] of Object.entries(data.states)) {
        const prior = states.get(id);
        if (prior && onShadow) onShadow(id, prior.filePath, filePath);
        states.set(id, { item, filePath });
      }
    }
  }

  return states;
}

/**
 * Normalized flow for extraction
 */
export interface ExtractedFlow {
  id: string;
  description?: string;
  gates?: string[];
  signals?: string[];
  components?: string[];
  steps?: Array<{ component: string; action: string; description?: string }>;
  /** As written in the file; read with readSituations. */
  situations?: unknown;
  /** As written in the file; read with readWaysIn. */
  ways_in?: unknown;
}

/** `situations` and `ways_in` of a flow as written, left out when absent. */
function flowCases(flow: unknown): { situations?: unknown; ways_in?: unknown } {
  const rec = flow as Record<string, unknown>;
  return {
    ...(rec.situations !== undefined ? { situations: rec.situations } : {}),
    ...(rec.ways_in !== undefined ? { ways_in: rec.ways_in } : {}),
  };
}

/** One flow of the project. `written` is its definition as the file has it (null when nothing is under its key). */
export interface FlowSource {
  item: ExtractedFlow;
  filePath: string;
  written: Record<string, unknown> | null;
}

/**
 * Extract all flows from parsed purpose files: the one reader of `flows:` (the symbol index and the flow index both use it).
 * Handles both array format [{name, steps}] and record format {flow-name: {description, gates}}. A file with schema errors
 * still gives its data, so a flow with nothing under it is kept with no steps, and a list entry with no name is left out.
 */
export function extractFlows(parsedFiles: ParsedPurposeFile[], onShadow?: ShadowCallback): Map<string, FlowSource> {
  const flows = new Map<string, FlowSource>();

  for (const { filePath, data } of parsedFiles) {
    if (data.flows) {
      if (Array.isArray(data.flows)) {
        // Array format: [{ name, steps, description }]
        for (const flow of data.flows as FlowWithSteps[]) {
          if (!flow || typeof flow !== 'object' || typeof flow.name !== 'string' || !flow.name) continue;
          const prior = flows.get(flow.name);
          if (prior && onShadow) onShadow(flow.name, prior.filePath, filePath);
          flows.set(flow.name, {
            item: {
              id: flow.name,
              description: flow.description,
              steps: flow.steps,
              ...flowCases(flow),
            },
            filePath,
            written: flow as unknown as Record<string, unknown>,
          });
        }
      } else {
        // Record format: { flow-name: { description, gates, signals } }
        for (const [id, flowDef] of Object.entries(data.flows as Record<string, FlowDefinition | null>)) {
          const prior = flows.get(id);
          if (prior && onShadow) onShadow(id, prior.filePath, filePath);
          flows.set(id, {
            item: {
              id,
              description: flowDef?.description,
              gates: flowDef?.gates,
              signals: flowDef?.signals,
              components: flowDef?.components,
              steps: flowDef?.steps,
              ...flowCases(flowDef ?? {}),
            },
            filePath,
            written: flowDef && typeof flowDef === 'object' ? (flowDef as unknown as Record<string, unknown>) : null,
          });
        }
      }
    }
  }

  return flows;
}

/**
 * Extract all signals from parsed purpose files
 */
export function extractSignals(parsedFiles: ParsedPurposeFile[], onShadow?: ShadowCallback): Map<string, { item: SignalDefinition; filePath: string }> {
  const signals = new Map<string, { item: SignalDefinition; filePath: string }>();

  for (const { filePath, data } of parsedFiles) {
    if (data.signals) {
      for (const [id, item] of Object.entries(data.signals)) {
        const prior = signals.get(id);
        if (prior && onShadow) onShadow(id, prior.filePath, filePath);
        signals.set(id, { item, filePath });
      }
    }
  }

  return signals;
}

/**
 * Extract all aspects from parsed purpose files
 */
export function extractAspects(parsedFiles: ParsedPurposeFile[], onShadow?: ShadowCallback): Map<string, { item: AspectDefinition; filePath: string }> {
  const aspects = new Map<string, { item: AspectDefinition; filePath: string }>();

  for (const { filePath, data } of parsedFiles) {
    if (data.aspects) {
      for (const [id, item] of Object.entries(data.aspects)) {
        const prior = aspects.get(id);
        if (prior && onShadow) onShadow(id, prior.filePath, filePath);
        aspects.set(id, { item, filePath });
      }
    }
  }

  return aspects;
}

/**
 * Extracted symbol reference from feature/component data (v2)
 *
 * v2 changes:
 * - 'state' is no longer a symbol type - states are now #components with [state] tag
 * - 'flow', 'gate', 'signal', 'component', 'aspect' are the valid reference types
 */
export interface ExtractedSymbolRef {
  symbol: string;
  type: 'flow' | 'gate' | 'signal' | 'component' | 'aspect';
  sourceSymbol: string;
  filePath: string;
}

/**
 * Extract symbol references ($, ^, !, #, ~) from feature/component data (v2)
 * This captures references like flows: [$checkout-flow], gates: [^authenticated]
 *
 * v2 changes:
 * - Features are now #components with tags, not @features
 * - States are now #components with [state] tag, not %states
 */
export function extractSymbolReferences(parsedFiles: ParsedPurposeFile[]): ExtractedSymbolRef[] {
  const refs: ExtractedSymbolRef[] = [];
  const seen = new Set<string>();

  for (const { filePath, data } of parsedFiles) {
    // Process features (v2: these are components with [feature] tag)
    const featureEntries = normalizeItemsToEntries(data.features);
    for (const [id, item] of featureEntries) {
      // v2: use # prefix instead of @ for features
      extractRefsFromItem(`#${id}`, item, filePath, refs, seen);
    }

    // Process components
    const componentEntries = normalizeItemsToEntries(data.components);
    for (const [id, item] of componentEntries) {
      extractRefsFromItem(`#${id}`, item, filePath, refs, seen);
    }
  }

  return refs;
}

/**
 * Extract symbol references from a single item
 */
function extractRefsFromItem(
  sourceSymbol: string,
  item: PurposeItem,
  filePath: string,
  refs: ExtractedSymbolRef[],
  seen: Set<string>
): void {
  // Extract from explicit arrays
  if (item.flows) {
    for (const flow of item.flows) {
      const symbol = flow.startsWith('$') ? flow : `$${flow}`;
      if (!seen.has(symbol)) {
        seen.add(symbol);
        refs.push({ symbol, type: 'flow', sourceSymbol, filePath });
      }
    }
  }

  if (item.gates) {
    for (const gate of item.gates) {
      const symbol = gate.startsWith('^') ? gate : `^${gate}`;
      if (!seen.has(symbol)) {
        seen.add(symbol);
        refs.push({ symbol, type: 'gate', sourceSymbol, filePath });
      }
    }
  }

  if (item.signals) {
    for (const signal of item.signals) {
      const symbol = signal.startsWith('!') ? signal : `!${signal}`;
      if (!seen.has(symbol)) {
        seen.add(symbol);
        refs.push({ symbol, type: 'signal', sourceSymbol, filePath });
      }
    }
  }

  // v2: states are now #components with [state] tag
  if (item.states) {
    for (const state of item.states) {
      // Convert legacy %state to #component
      const symbol = state.startsWith('#') ? state :
                     state.startsWith('%') ? `#${state.slice(1)}` : `#${state}`;
      if (!seen.has(symbol)) {
        seen.add(symbol);
        refs.push({ symbol, type: 'component', sourceSymbol, filePath });
      }
    }
  }

  if (item.components) {
    for (const comp of item.components) {
      const symbol = comp.startsWith('#') ? comp : `#${comp}`;
      if (!seen.has(symbol)) {
        seen.add(symbol);
        refs.push({ symbol, type: 'component', sourceSymbol, filePath });
      }
    }
  }

  if (item.aspects) {
    for (const aspect of item.aspects) {
      const symbol = aspect.startsWith('~') ? aspect : `~${aspect}`;
      if (!seen.has(symbol)) {
        seen.add(symbol);
        refs.push({ symbol, type: 'aspect', sourceSymbol, filePath });
      }
    }
  }

  // Also extract from description using regex
  if (item.description) {
    const descRefs = extractSymbolsFromText(item.description);
    for (const { symbol, type } of descRefs) {
      if (!seen.has(symbol)) {
        seen.add(symbol);
        refs.push({ symbol, type, sourceSymbol, filePath });
      }
    }
  }
}

// Common framework aliases that look like symbols but aren't
// SvelteKit: $lib, $env, $app, $service-worker
// Vite: $virtual
// Other: $schema (JSON schema), $ref (JSON reference)
const SYMBOL_BLOCKLIST = new Set([
  '$lib', '$env', '$app', '$service-worker',
  '$virtual', '$schema', '$ref', '$id', '$type',
]);

/** Kebab-case id: lowercase words of letters and digits joined by single hyphens. */
const KEBAB_ID_RE = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/;
/** A CSS hex colour body (3, 4, 6 or 8 hex digits). */
const HEX_COLOUR_RE = /^(?:[0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/i;
/** Hex-shaped words that are colours even without a digit: `fff`, `cccccc`, `aabbcc`. */
const HEX_REPEAT_RE = /^(?:([a-f])\1{2,3}|(?:([a-f])\2){3,4})$/i;
/** Placeholders documentation uses for a colour value. */
const COLOUR_PLACEHOLDERS = new Set(['rgb', 'rgba', 'rrggbb', 'rrggbbaa']);

/**
 * Decide whether a prefixed token found in PROSE names a Paradigm symbol.
 *
 * Prose is full of things that only look like symbols: environment variables
 * (`$HOME`, `$CLAUDE_PROJECT_DIR`), DOM ids and member paths (`#session.active`),
 * CSS colours (`#1a2b3c`, `#fff`, `#rrggbb`), and a real symbol followed by the
 * full stop that ends its sentence (`^peer-paired.`). Returns the id to use (with
 * sentence punctuation trimmed) or null when the token is not a symbol.
 *
 * Only prose goes through this. A structured reference (`gates: [^x]`) is kept
 * as written, whatever its shape, so a reference to a symbol nobody declared is
 * still reported.
 */
export function proseSymbolId(prefix: string, rawId: string): string | null {
  // "…guarded by ^peer-paired." ends a sentence; the dot is not part of the id.
  const id = rawId.replace(/[._-]+$/, '');
  if (!id) return null;
  // Environment variables and constants: HOME, XDG_RUNTIME_DIR, N.
  if (/^[A-Z][A-Z0-9_]*$/.test(id)) return null;
  // Symbol ids are kebab-case; a dotted path, a snake_case or a camelCase name
  // in prose is some other kind of identifier.
  if (!KEBAB_ID_RE.test(id)) return null;
  if (prefix === '#') {
    if (COLOUR_PLACEHOLDERS.has(id)) return null;
    if (HEX_COLOUR_RE.test(id) && (/[0-9]/.test(id) || HEX_REPEAT_RE.test(id))) return null;
  }
  return id;
}

/**
 * Extract symbol references from text using regex (v2)
 *
 * v2 symbols: # $ ^ ! ~
 * Legacy % is converted to # for backward compatibility
 */
function extractSymbolsFromText(text: string): Array<{ symbol: string; type: ExtractedSymbolRef['type'] }> {
  const results: Array<{ symbol: string; type: ExtractedSymbolRef['type'] }> = [];

  // Match v2 symbols: #component, $flow, ^gate, !signal, ~aspect
  // Also match legacy %state for backward compatibility (converts to #component)
  const pattern = /([$^!#~%])([a-zA-Z][a-zA-Z0-9._-]*)/g;
  let match;

  while ((match = pattern.exec(text)) !== null) {
    const prefix = match[1];
    const id = proseSymbolId(prefix === '%' ? '#' : prefix, match[2]);
    if (id === null) continue;

    let symbol: string;
    let type: ExtractedSymbolRef['type'];

    switch (prefix) {
      case '#': type = 'component'; symbol = `#${id}`; break;
      case '$': type = 'flow'; symbol = `$${id}`; break;
      case '^': type = 'gate'; symbol = `^${id}`; break;
      case '!': type = 'signal'; symbol = `!${id}`; break;
      case '~': type = 'aspect'; symbol = `~${id}`; break;
      // Legacy: %state → #component
      case '%': type = 'component'; symbol = `#${id}`; break;
      default: continue;
    }

    // Skip common framework aliases
    if (SYMBOL_BLOCKLIST.has(symbol)) continue;

    results.push({ symbol, type });
  }

  return results;
}
