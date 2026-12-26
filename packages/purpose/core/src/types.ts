/**
 * Core types for Purpose - the context management tool
 */

// ============================================
// Purpose File Types
// ============================================

/**
 * A relationship between two symbols
 */
export interface Relationship {
  from: string;
  to: string;
  type: string;
  description?: string;
}

/**
 * A step in a flow
 */
export interface FlowStep {
  component: string;
  action: string;
  description?: string;
}

/**
 * A flow representing a sequence of steps (array format)
 */
export interface FlowWithSteps {
  name: string;
  description?: string;
  steps: FlowStep[];
  /** Concrete cases of this flow. Unchecked by the schema: read with readSituations. */
  situations?: Situation[];
  /** How this flow is triggered, `<kind>:<id>` each. Unchecked by the schema: read with readWaysIn. */
  ways_in?: string[];
}

// ============================================
// Mediums, situations, ways in (Paradigm 9.0, spec B)
// ============================================

/**
 * Where an outcome exists. A closed list: `program` (running behaviour),
 * `record` (stored data), `file` (a file or media produced or received),
 * `rendered` (a UI position or state), `message` (a history line, log line,
 * notification), `document` (prose a person reads), `access` (an allow or
 * refuse decision).
 */
export const MEDIUMS = Object.freeze(['program', 'record', 'file', 'rendered', 'message', 'document', 'access'] as const);
export type Medium = (typeof MEDIUMS)[number];

/**
 * Where an expected result came from. `confirmed`: a person's own words,
 * quoted in `ref`. `real-case`: `ref` names a real record, task or incident.
 * `assumed`: whoever wrote the situation supposed it. Absent reads `assumed`.
 */
export const EXPECTATION_SOURCES = Object.freeze(['confirmed', 'real-case', 'assumed'] as const);
export type ExpectationSource = (typeof EXPECTATION_SOURCES)[number];

/** What must be true in one medium when the work is done. */
export interface SituationExpectation {
  medium: Medium;
  /** At most SITUATION_TEXT_MAX characters. */
  text: string;
}

/** A concrete case in plain words, its expected result, and where that expectation came from. */
export interface Situation {
  /** kebab-case, unique within its symbol. Referenced as `$flow/id` or `#component/id`. */
  id: string;
  /** The case in plain words. At most SITUATION_TEXT_MAX characters. */
  when: string;
  /** 1 to SITUATION_EXPECT_MAX expectations. */
  expect: SituationExpectation[];
  source: ExpectationSource;
  /** Who or what the expectation rests on. Required for `confirmed` and `real-case`. */
  ref?: string;
}

export const SITUATION_TEXT_MAX = 240;
export const SITUATION_EXPECT_MAX = 4;
export const SITUATION_ID_MAX = 64;
export const SITUATION_REF_MAX = 240;

/** The kinds of way in. One string each, `<kind>:<id>`. */
export const WAY_IN_KINDS = Object.freeze(['cli', 'mcp', 'http', 'hook', 'ui', 'file', 'job'] as const);
export type WayInKind = (typeof WAY_IN_KINDS)[number];
export const WAY_IN_MAX = 200;

/**
 * A flow defined as a record (flexible format)
 */
export interface FlowDefinition {
  description?: string;
  gates?: string[];
  signals?: string[];
  components?: string[];
  steps?: FlowStep[];
  /** Concrete cases of this flow. Unchecked by the schema: read with readSituations. */
  situations?: Situation[];
  /** How this flow is triggered, `<kind>:<id>` each. Unchecked by the schema: read with readWaysIn. */
  ways_in?: string[];
}

/**
 * A gate defined in a purpose file
 */
export interface GateDefinition {
  description?: string;
  requires?: string[];
  keys?: string[];
  signals?: string[];
}

/**
 * A state defined in a purpose file
 */
export interface StateDefinition {
  description?: string;
  default?: unknown;
  type?: string;
}

/**
 * An aspect defined in a purpose file (cross-cutting concern with required code anchors)
 */
export interface AspectDefinition {
  /** Human-readable description */
  description?: string;
  /** Classification tags */
  tags?: string[];
  /** Code anchors - REQUIRED for aspects (file paths to enforcement code) */
  anchors?: string[];
  /** Glob patterns for symbols this aspect applies to */
  'applies-to'?: string[];
  /** Description of how this aspect should be enforced */
  enforcement?: string;
  // v3.5 fields (all optional, backwards-compatible)
  /** Concrete value for configuration aspects (e.g., "24 * 60 * 60 * 1000") */
  value?: string;
  /** Aspect category */
  category?: 'rule' | 'decision' | 'constraint' | 'configuration' | 'invariant';
  /** Severity level */
  severity?: 'low' | 'medium' | 'high' | 'critical';
  /** Explicit graph edges to other symbols */
  edges?: Array<{ symbol: string; relation: 'enforced-by' | 'depends-on' | 'contradicts' | 'supersedes' | 'related-to' }>;
  /** Linked lore entry IDs */
  lore?: string[];
}

/**
 * A signal defined in a purpose file
 */
export interface SignalDefinition {
  description?: string;
  /** Category for grouping: auth | billing | lead | conversion | sdk | integration | system */
  category?: string;
  /** Severity level: info | warn | error (default: info) */
  severity?: 'info' | 'warn' | 'error';
  /** Files that emit this signal */
  emitters?: string[];
  /** Related symbols (@features, ^gates, $flows, etc.) */
  related?: string[];
  /** Expected payload shape */
  data?: Record<string, unknown>;
}

/**
 * A reference to an external resource
 */
export interface Reference {
  target: string;
  type: string;
  path: string;
}

/**
 * An item (feature or component) defined in a purpose file
 */
export interface PurposeItem {
  /** Human-readable description */
  description: string;
  /** Component type — open string per project vocabulary (e.g., "view", "service", "model") */
  type?: string;
  /** Parent component reference (e.g., "#payment-page") */
  parent?: string;
  /** Code anchors (file:line format, same as aspects) */
  anchors?: string[];
  /** Classification tags */
  tags?: string[];
  /** API endpoints associated with this item */
  endpoints?: string[];
  /** Test files associated with this item */
  tests?: string[];
  /** Legacy rules (use aspects instead) */
  rules?: Record<string, unknown>;
  /** Aspect references (~aspect-name) */
  aspects?: string[];
  /** Flow references ($flow-name) */
  flows?: string[];
  /** Gate references (^gate-name) */
  gates?: string[];
  /** Signal references (!signal-name) */
  signals?: string[];
  /** State references (%state.name) */
  states?: string[];
  /** Component references (#component-name) */
  components?: string[];
  /**
   * What the code will not tell you and that crosses files; one sentence each.
   * The schema does not check this key, so a loaded file may hold another
   * shape: read it with readTrapsAndChecks, never directly.
   */
  traps?: string[];
  /**
   * Existing test files or commands that prove a change whole. Unchecked by
   * the schema like `traps`: read it with readTrapsAndChecks.
   */
  checks?: string[];
  /** Concrete cases of this component. Unchecked by the schema: read with readSituations. */
  situations?: Situation[];
  /** Ways in that derivation cannot see, `<kind>:<id>` each. Read with readWaysIn. */
  ways_in?: string[];
}

/**
 * An item defined in array format (alternative to record format)
 */
export interface PurposeItemArray extends PurposeItem {
  /** Unique identifier for this item */
  id: string;
}

/**
 * The structure of a .purpose file
 */
export interface PurposeFile {
  /** Schema version */
  version?: string;
  /** Human-readable description of this scope */
  description?: string;
  /** Path to OpenAPI/Swagger spec */
  apiSpec?: string;
  /** Contextual notes for AI agents */
  context?: string[];
  /** Rules that apply to this scope */
  rules?: Record<string, unknown>;
  /** Features defined in this scope (record or array format) */
  features?: Record<string, PurposeItem> | PurposeItemArray[];
  /** Components defined in this scope (record or array format) */
  components?: Record<string, PurposeItem> | PurposeItemArray[];
  /** Gates (authorization points) defined in this scope */
  gates?: Record<string, GateDefinition>;
  /** States defined in this scope */
  states?: Record<string, StateDefinition>;
  /** Signals defined in this scope */
  signals?: Record<string, SignalDefinition>;
  /** Aspects (cross-cutting concerns) defined in this scope */
  aspects?: Record<string, AspectDefinition>;
  /** Relationships between symbols */
  relationships?: Relationship[];
  /** Flows defined in this scope (array format with steps) */
  flows?: FlowWithSteps[] | Record<string, FlowDefinition>;
  /** External references */
  references?: Reference[];
}

/**
 * Aggregated purpose from multiple files
 */
export interface AggregatedPurpose {
  /** Combined description (most specific takes precedence) */
  description: string;
  /** Path to API spec (most specific takes precedence) */
  apiSpec?: string;
  /** Combined context from all files */
  context: string[];
  /** Merged rules */
  rules: Record<string, unknown>;
  /** All features across files */
  features: Record<string, PurposeItem>;
  /** All components across files */
  components: Record<string, PurposeItem>;
  /** Referenced items resolved from other files */
  referencedItems: Record<string, PurposeItem>;
  /** Warnings about rule conflicts */
  ruleConflicts: string[];
}

// ============================================
// Parse Result Types
// ============================================

export interface ParseError {
  message: string;
  path?: string;
  line?: number;
  type: 'yaml' | 'schema' | 'file';
  /** A form of older files that every reader copes with: said as a note, and no reason to fail the file. */
  olderForm?: true;
}

/** Something the parser accepted and corrected; never makes a file invalid. */
export interface ParseWarning {
  message: string;
  path?: string;
  /**
   * `redundant-prefix`: a key repeats its section's symbol prefix (`flows: { $x: … }`).
   * `wrong-section-prefix`: a key carries another section's prefix (`flows: { ^x: … }`).
   */
  type: 'redundant-prefix' | 'wrong-section-prefix';
}

export interface ParseResult {
  data: PurposeFile | null;
  errors: string[];
  detailedErrors: ParseError[];
  /** Corrections the parser made while reading the file. */
  warnings?: ParseWarning[];
  rawContent?: string;
  isYamlValid: boolean;
}

// ============================================
// Validation Types
// ============================================

export interface ValidationIssue {
  type: 'error' | 'warning';
  message: string;
  path?: string;
  line?: number;
}

export interface ValidationResult {
  valid: boolean;
  issues: ValidationIssue[];
}

// ============================================
// Graph Types (for visualization)
// ============================================

export interface GraphNode {
  id: string;
  label: string;
  type: 'purpose-file' | 'component' | 'feature' | 'flow';
  filePath?: string;
  data?: unknown;
  level?: number;
}

export interface GraphEdge {
  id: string;
  from: string;
  to: string;
  label?: string;
  type: 'hierarchical' | 'relationship' | 'flow' | 'reference';
  arrows?: string;
}

export interface GraphData {
  nodes: GraphNode[];
  edges: GraphEdge[];
}
