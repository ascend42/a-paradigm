/**
 * @a-company/purpose-core
 *
 * Purpose file parsing, validation, and aggregation
 */

// Types
export type {
  PurposeFile,
  PurposeItem,
  PurposeItemArray,
  AggregatedPurpose,
  Relationship,
  FlowWithSteps,
  FlowDefinition,
  FlowStep,
  GateDefinition,
  StateDefinition,
  SignalDefinition,
  AspectDefinition,
  Reference,
  ParseResult,
  ParseError,
  ParseWarning,
  ValidationResult,
  ValidationIssue,
  GraphNode,
  GraphEdge,
  GraphData,
} from './types.js';

// Parser
export {
  parsePurposeFile,
  parsePurposeFileDetailed,
  parsePurposeContent,
  quoteBareSymbolItems,
  describePurposeParseFailure,
  normalizeSymbolKeys,
  serializePurposeFile,
  getDefaultPurposeContent,
  readTrapsAndChecks,
} from './parser.js';
export type { PurposeParseFailure, TrapsAndChecks, IgnoredTrapOrCheck } from './parser.js';

// Aggregator
export type { ParsedPurposeFile, ExtractedFlow, ExtractedSymbolRef, ShadowCallback, FindPurposeFilesOptions, GetAllPurposeFilesOptions } from './aggregator.js';
export {
  aggregatePurposes,
  findPurposeFiles,
  collectPurposeChain,
  aggregateForPath,
  getAllPurposeFiles,
  reportPurposeParseFailure,
  DEFAULT_PURPOSE_IGNORE,
  PURPOSE_IGNORE_DIR_NAMES,
  PURPOSE_IGNORE_ROOT_DIRS,
  isPurposePathIgnored,
  NON_GIT_RELEASE_IGNORE,
  extractFeatures,
  extractComponents,
  extractGates,
  extractStates,
  extractFlows,
  extractSignals,
  extractAspects,
  extractSymbolReferences,
  proseSymbolId,
} from './aggregator.js';

// Parse cache (#purpose-parse-cache)
export {
  PurposeParseCache,
  parsePurposeFilesCached,
  getAllPurposeFilesCached,
  isRecentMtime,
  RECENT_MTIME_WINDOW_MS,
} from './parse-cache.js';
export type {
  PurposeParseCacheEntry,
  PurposeParseCacheStats,
  CachedParseResult,
} from './parse-cache.js';

// Coverage (#purpose-coverage)
export type { PurposeCoverage } from './coverage.js';
export {
  resolvePurposeCoverage,
  purposeDocumentsDir,
  isPlaceholderPurposeContent,
  filterGitIgnored,
  PURPOSE_PLACEHOLDER_MARKERS,
  MIN_PURPOSE_CONTENT_CHARS,
  PATH_KEYS as PURPOSE_PATH_KEYS,
} from './coverage.js';

// Validator
export {
  validatePurposeFile,
  validateCrossFile,
  formatValidationResult,
} from './validator.js';
