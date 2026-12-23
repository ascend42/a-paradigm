/**
 * @a-company/premise-core
 *
 * Premise aggregation, symbol index, and canvas state management
 */

// Types
export type {
  SymbolType,
  SourceType,
  Position,
  SymbolEntry,
  SymbolSource,
  PremiseSourceConfig,
  PremiseNode,
  PremiseConnection,
  PremiseGroup,
  Viewport,
  PremiseLayout,
  PremiseSnapshot,
  PremiseFile,
  AggregationResult,
  AggregationError,
  SymbolIndex,
  // Testable Flow types
  FlowStep,
  FlowValidation,
  TestableFlow,
  FlowIndex,
} from './types.js';

export { SYMBOL_PREFIXES, PREFIX_TO_TYPE } from './types.js';

// Parser
export {
  parsePremiseFile,
  parsePremiseContent,
  createEmptyPremiseFile,
  serializePremiseFile,
  getDefaultPremiseContent,
  addPremiseNode,
  updateNodePosition,
  addConnection,
  createSnapshot,
} from './parser.js';

// Aggregator
export {
  aggregateFromPremise,
  aggregateFromDirectory,
  findPurposeParseFailures,
} from './aggregator.js';
export type { AggregateOptions } from './aggregator.js';

// Live index — #live-index (incremental, cached live SymbolIndex)
export { getLiveIndex, invalidateLiveIndex, liveIndexRootCount, LIVE_INDEX_MAX_ROOTS } from './live-index.js';
export type { LiveIndex, LiveIndexCallStats } from './live-index.js';

// Import edges — #import-edges (edges derived from TS/JS imports; never part of the SymbolIndex)
export {
  IMPORT_EDGE_EXTENSIONS,
  IMPORT_EDGES_FILE,
  IMPORT_EDGE_MAX_FILE_BYTES,
  OWNER_PATH_KEYS,
  extractSpecifiers,
  createImportResolver,
  scanImportEdges,
  readImportEdgeFile,
  writeImportEdgeFile,
  refreshImportEdges,
  normalizeDeclaredPath,
  declaredPathCandidates,
  declaredPathsOf,
  buildFileOwnership,
  buildImportGraph,
  isOwnerEdge,
  isImportEdgeFile,
} from './import-edges.js';
export type {
  ImportEdgeFile,
  ImportEdgeFileEntry,
  ImportEdgeScan,
  ImportResolver,
  ResolvedSpecifier,
  FileOwnership,
  ImportGraph,
} from './import-edges.js';

// Symbol Index
export {
  createSymbolIndex,
  buildSymbolIndex,
  addSymbolEntry,
  resolveSymbol,
  sourcesOf,
  getSymbol,
  getSymbolById,
  getSymbolsByType,
  getSymbolsBySource,
  searchSymbols,
  getReferencesTo,
  getReferencesFrom,
  getSymbolsByTag,
  getAllTags,
  getSymbolCounts,
  collapseRepeatedPrefix,
  getUndeclaredCount,
  splitDeclared,
  isDeclared,
  getAllSymbols,
  parseSymbol,
  createSymbolString,
  isValidSymbol,
  getAutocompleteSuggestions,
  getComponentsByType,
  getAllComponentTypes,
  getChildComponents,
  parseAnchor,
  parseAnchorString,
  parseSectionAnchor,
  resolveSectionAnchorLines,
} from './symbol-index.js';

// Symbol integrity — duplicate declarations + dangling references (Phase 1)
export { findDuplicateDeclarations, findDanglingReferences, findIsolatedSymbols } from './integrity.js';
export type { DuplicateDeclaration, DanglingReference, IsolatedSymbol } from './integrity.js';

// Shared frontmatter parser — #frontmatter-parser (D8, 7.12.0)
export {
  parseFrontmatter,
  FrontmatterError,
  FRONTMATTER_RE,
  FRONTMATTER_MISSING_MESSAGE,
  FRONTMATTER_NOT_MAPPING_MESSAGE,
} from './frontmatter.js';
export type { FrontmatterMode, FrontmatterResult } from './frontmatter.js';

// Anchor path resolution
export {
  resolveAnchorPath,
  detectAnchorBaseMismatch,
} from './anchor-path.js';
export type {
  AnchorBase,
  ResolveAnchorPathResult,
  AnchorBaseMismatch,
} from './anchor-path.js';

// Aspect-anchor existence check
export { checkAspectAnchors } from './aspect-anchors.js';
export type { AspectAnchorIssue } from './aspect-anchors.js';

// Aspect + anchor core types (consumed by paradigm-mcp / paradigm CLI)
export type {
  CodeAnchor,
  AspectRelation,
  AspectSeverity,
  AspectCategory,
} from './types.js';

// Graph-slice projector — #graph-slice-projector
export {
  loadLiveGraph,
  buildLiveGraph,
  projectGraphSlice,
  graphSliceFromRoot,
  sliceToMermaid,
} from './graph-slice.js';
export type {
  GraphSlice,
  GraphSliceNode,
  GraphSliceEdge,
  GraphSliceFreshness,
  ProjectGraphSliceOptions,
  LiveGraph,
  SliceNodeKind,
  SliceEdgeKind,
  SliceMode,
} from './graph-slice.js';

// Spill-and-handle — #spill (generic large-output primitive)
export {
  spillLargeOutput,
  retrieveSpilled,
  spillDirFor,
  DEFAULT_SPILL_THRESHOLD,
  DEFAULT_SPILL_PREVIEW,
} from './spill.js';
export type {
  SpillOptions,
  SpillResult,
  RetrieveOptions,
  RetrieveResult,
} from './spill.js';

// Native memory scan — #native-memory-scan (Memory Steward A0: parse + graph-validity)
export {
  scanNativeMemory,
  resolveMemorySlug,
  resolveMemoryDir,
  extractSymbolMentions,
  extractFileMentions,
} from './memory-scan.js';
export type {
  ParsedMemoryEntry,
  MemoryEntryKind,
  MemoryEntryType,
  MemoryGraphValidity,
  GraphValidityVerdict,
} from './memory-scan.js';

// Classroom metrics — #classroom-metrics (the canonical repeat-failure-rate)
export {
  readClassroomCertifications,
  readFieldFailures,
  computeRepeatFailureRate,
  meetsSurvivalFloor,
  isEvidencedSurvival,
  K_MIN_EXERCISE,
  MIN_ADVERSARIAL_PROBES,
  SURVIVAL_WINDOW_DAYS,
  certEvidenceState,
  NO_EXERCISE_WRITER_NOTICE,
} from './classroom-metrics.js';
export type {
  ClassroomCertRow,
  FieldFailureRow,
  AgentRepeatFailure,
  RepeatFailureRate,
  RepeatFailureRateOptions,
  ExerciseIntensity,
  CertEvidenceState,
} from './classroom-metrics.js';

// Check tags — #check-tags (the one tag a check carries; Paradigm 9.0)
export {
  parseCheckTags,
  scanCheckTags,
  validateCheckTags,
  obligationKey,
  CHECK_TAG_COMMENT_LEADERS,
  CHECK_TAG_MAX_FILE_BYTES,
  CHECK_TAG_LINE_MAX,
  CHECK_TAG_INVALID_PER_FILE,
  KEEPS_MIN_CHARS,
  KEEPS_MAX_CHARS,
  ROUND_TRIP_SEEN,
} from './check-tags.js';
export type {
  CheckTagIssue,
  InvalidCheckTag,
  CoverTag,
  ParsedCheckTags,
  CheckTagScan,
  TagTarget,
  CheckFileEntry,
  ValidatedCheckTags,
} from './check-tags.js';

// Ways in — #ways-in (routes, bin, commands, tools, hooks; Paradigm 9.0)
export {
  scanWaysIn,
  extractCommandNames,
  extractToolNames,
  routesToWaysIn,
  hooksToWaysIn,
  extractGateCalls,
  WAYS_IN_MAX_FILE_BYTES,
  WAYS_IN_LINE_MAX,
} from './ways-in.js';
export type { DerivedWayIn, WaysInScan, ScanWaysInOptions, GateCall } from './ways-in.js';

// Work map — #work-map (.paradigm/map.json; Paradigm 9.0)
export {
  MAP_FILE,
  MAP_SOURCE_EXTENSIONS,
  MAP_FLOW_DERIVED_CAP,
  MAP_INVALID_TAG_CAP,
  MAP_WORKLIST_CAP,
  RESERVED_OBLIGATION_NAMES,
  buildWorkMap,
  deriveOwnership,
  symbolObligations,
  tagTargetOf,
  kebabName,
  kebabFileName,
  isMapSourceFile,
  isInstalledHookScript,
  isMapFile,
  readMapFile,
  writeMapFile,
} from './work-map.js';
export {
  derivePruneCandidates,
  scanTestSignals,
  readTestSignal,
  isAllSkipped,
  symbolOfObligationKey,
  PRUNE_SIGNALS,
  MAP_PRUNE_CAP,
  TEST_SIGNAL_MAX_FILE_BYTES,
  TEST_SIGNAL_LINE_MAX,
} from './prune-candidates.js';
export type {
  PruneCandidate,
  PruneReason,
  PruneResult,
  PruneHeld,
  PruneInput,
  TestFileSignal,
  TestSignalScan,
} from './prune-candidates.js';
export { parseCheckCommand, CHECK_COMMAND_MAX, CHECK_COMMAND_WORDS } from './check-commands.js';
export type { ParsedCheckCommand, CheckCommandScript } from './check-commands.js';
export type {
  MapFile,
  MapOwner,
  MapWaysIn,
  MapStats,
  WorklistItem,
  FileOwnerHow,
  ComponentOwnership,
  CheckRole,
  ObligationSpec,
  DerivedOwnership,
  BuildWorkMapInput,
  WorkMapBuild,
} from './work-map.js';
