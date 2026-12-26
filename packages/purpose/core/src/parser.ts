/**
 * YAML parser for Purpose files
 */

import * as yaml from 'js-yaml';
import { z } from 'zod';
import { readProjectText } from './project-file.js';
import { yamlAliasesTooLarge } from './yaml-size.js';
import { describeNotText, describeSchemaIssues, type SchemaIssue } from './schema-problems.js';
import type { PurposeFile, ParseResult, ParseError, ParseWarning, ValidationResult, Situation, SituationExpectation, ExpectationSource, Medium, WayInKind } from './types.js';
import {
  MEDIUMS,
  EXPECTATION_SOURCES,
  WAY_IN_KINDS,
  SITUATION_TEXT_MAX,
  SITUATION_EXPECT_MAX,
  SITUATION_ID_MAX,
  SITUATION_REF_MAX,
  WAY_IN_MAX,
} from './types.js';

// ============================================
// Zod Schema for Validation
// ============================================

// Base schema for purpose items (features/components)
// Uses passthrough() to allow extra fields like tags, location, uses, used-by, etc.
const PurposeItemSchema = z.object({
  description: z.string(),
  // Component type and hierarchy (v4)
  type: z.string().optional(),
  parent: z.string().optional(),
  anchors: z.array(z.string()).optional(),
  tags: z.array(z.string()).optional(),
  // Standard fields
  endpoints: z.array(z.string()).optional(),
  tests: z.array(z.string()).optional(),
  rules: z.record(z.string(), z.unknown()).optional(),
  aspects: z.array(z.string()).optional(),
  // Symbol reference arrays
  flows: z.array(z.string()).optional(),
  gates: z.array(z.string()).optional(),
  signals: z.array(z.string()).optional(),
  states: z.array(z.string()).optional(),
  components: z.array(z.string()).optional(),
  // Extra fields preserved
  location: z.string().optional(),
  locations: z.array(z.string()).optional(),
  uses: z.array(z.string()).optional(),
  'used-by': z.array(z.string()).optional(),
  'used-for': z.array(z.string()).optional(),
  exports: z.array(z.string()).optional(),
  status: z.string().optional(),
  properties: z.record(z.string(), z.unknown()).optional(),
  handles: z.array(z.string()).optional(),
}).passthrough();

// Array format: [{ id, description, ... }]
const PurposeItemArraySchema = PurposeItemSchema.extend({
  id: z.string(),
});

// Signals defined in .purpose files — support both object and string shorthand
const SignalDefinitionObjectSchema = z.object({
  description: z.string().optional(),
  category: z.string().optional(),
  severity: z.enum(['info', 'warn', 'error']).optional(),
  emitters: z.array(z.string()).optional(),
  related: z.array(z.string()).optional(),
  data: z.record(z.string(), z.unknown()).optional(),
});
// Allow string shorthand: "signal-name: description string"
const SignalDefinitionSchema = z.union([
  SignalDefinitionObjectSchema,
  z.string().transform((desc) => ({ description: desc })),
]);

// Relationship can be an object or a string (shorthand like "@feature USES #component")
const RelationshipObjectSchema = z.object({
  from: z.string(),
  to: z.string(),
  type: z.string(),
  description: z.string().optional(),
});
const RelationshipSchema = z.union([RelationshipObjectSchema, z.string()]);

// Flow step can be an object or a string (simple description)
const FlowStepObjectSchema = z.object({
  component: z.string(),
  action: z.string(),
  description: z.string().optional(),
}).passthrough(); // a step may also name a gate or signal; keep those keys for the index
const FlowStepSchema = z.union([FlowStepObjectSchema, z.string()]);

// Array format: [{ name, steps }]
// passthrough: `situations` and `ways_in` (9.0) are kept as written and read by
// readSituations / readWaysIn, like `traps` and `checks` on a component.
const FlowWithStepsSchema = z.object({
  name: z.string(),
  description: z.string().optional(),
  steps: z.array(FlowStepSchema),
}).passthrough();

// Record format: { flow-name: { description, gates, signals } }
const FlowDefinitionSchema = z.object({
  description: z.string().optional(),
  gates: z.array(z.string()).optional(),
  signals: z.array(z.string()).optional(),
  components: z.array(z.string()).optional(),
  steps: z.array(FlowStepSchema).optional(),
}).passthrough();

// Gates defined in .purpose files
const GateDefinitionSchema = z.object({
  description: z.string().optional(),
  requires: z.array(z.string()).optional(),
  keys: z.array(z.string()).optional(),
  signals: z.array(z.string()).optional(),
});

// States defined in .purpose files
const StateDefinitionSchema = z.object({
  description: z.string().optional(),
  default: z.unknown().optional(),
  type: z.string().optional(),
});

// Aspects defined in .purpose files (cross-cutting concerns with code anchors)
const AspectDefinitionSchema = z.object({
  description: z.string().optional(),
  tags: z.array(z.string()).optional(),
  anchors: z.array(z.string()).optional(),
  'applies-to': z.array(z.string()).optional(),
  enforcement: z.string().optional(),
});

const ReferenceSchema = z.object({
  target: z.string(),
  type: z.string(),
  path: z.string(),
});

const PurposeFileSchema = z.object({
  version: z.string().optional(),
  description: z.string().optional(),
  apiSpec: z.string().optional(),
  context: z.array(z.string()).optional(),
  rules: z.record(z.string(), z.unknown()).optional(),
  // Support both array format [{ id, description }] and record format { id: { description } }
  features: z.union([
    z.array(PurposeItemArraySchema),
    z.record(z.string(), PurposeItemSchema),
  ]).optional(),
  components: z.union([
    z.array(PurposeItemArraySchema),
    z.record(z.string(), PurposeItemSchema),
  ]).optional(),
  gates: z.record(z.string(), GateDefinitionSchema).optional(),
  states: z.record(z.string(), StateDefinitionSchema).optional(),
  signals: z.record(z.string(), SignalDefinitionSchema).optional(),
  aspects: z.record(z.string(), AspectDefinitionSchema).optional(),
  relationships: z.array(RelationshipSchema).optional(),
  // Support both array format and record format for flows
  flows: z.union([
    z.array(FlowWithStepsSchema),
    z.record(z.string(), FlowDefinitionSchema),
  ]).optional(),
  references: z.array(ReferenceSchema).optional(),
});

// ============================================
// Symbol key normalization (#purpose-key-normalizer)
// ============================================

/** Top-level section of a .purpose file for each symbol prefix. */
const SECTION_FOR_PREFIX: Record<string, string> = {
  '#': 'components', '$': 'flows', '^': 'gates', '!': 'signals', '~': 'aspects',
};
/** The prefix each section's keys take in the index. `features` are components. */
const PREFIX_FOR_SECTION: Record<string, string> = {
  components: '#', features: '#', flows: '$', gates: '^', signals: '!', aspects: '~',
};

/**
 * Normalize symbol keys in freshly loaded YAML, in place.
 *
 * 1. A prefixed top-level key moves into its section: `"#MCPServer": {...}`
 *    becomes `components: { MCPServer: {...} }`.
 * 2. A key inside a section that repeats the section's prefix loses it:
 *    `flows: { $checkout: … }` is the flow `checkout`, indexed as `$checkout`.
 *    Left alone, the index adds the prefix again and files it as `$$checkout`,
 *    so every reference to `$checkout` reads as undeclared. Array-format entries
 *    (`id:` for components and features, `name:` for flows) are treated the same.
 *
 * 3. A key carrying another section's prefix (`^gate` under flows) is left as
 *    written and reported: it is probably in the wrong section.
 *
 * Returns one warning per finding; the file is still valid.
 */
export function normalizeSymbolKeys(data: unknown): ParseWarning[] {
  const warnings: ParseWarning[] = [];
  if (typeof data !== 'object' || data === null || Array.isArray(data)) return warnings;
  const obj = data as Record<string, unknown>;

  for (const key of Object.keys(obj)) {
    const target = SECTION_FOR_PREFIX[key[0]];
    if (!target || key.length < 2) continue;
    const id = key.slice(1);
    const value = obj[key];
    if (typeof value !== 'object' || value === null) continue;
    const dict = (obj[target] as Record<string, unknown>) || {};
    if (!(target in obj)) obj[target] = dict;
    if (!(id in dict)) dict[id] = value;
    delete obj[key];
  }

  for (const [section, prefix] of Object.entries(PREFIX_FOR_SECTION)) {
    const block = obj[section];
    if (typeof block !== 'object' || block === null) continue;
    const strip = (raw: string): string => {
      let i = 0;
      while (raw[i] === prefix) i++;
      return raw.slice(i);
    };
    const warn = (raw: string, id: string, extra = ''): void => {
      warnings.push({
        type: 'redundant-prefix',
        path: `${section}.${raw}`,
        message: `"${raw}" under ${section}: repeats the section's "${prefix}" prefix; read as "${id}" (symbol ${prefix}${id}). Write the key as "${id}".${extra}`,
      });
    };

    if (Array.isArray(block)) {
      const field = section === 'flows' ? 'name' : 'id';
      for (const entry of block) {
        if (typeof entry !== 'object' || entry === null) continue;
        const rec = entry as Record<string, unknown>;
        const raw = rec[field];
        if (typeof raw !== 'string' || raw[0] !== prefix) continue;
        const id = strip(raw);
        if (!id) continue;
        rec[field] = id;
        warn(raw, id);
      }
      continue;
    }

    const dict = block as Record<string, unknown>;
    // Rebuilt in written order, so a serialized file does not shuffle its keys.
    const rebuilt: Record<string, unknown> = {};
    let changed = false;
    for (const raw of Object.keys(dict)) {
      const id = raw[0] === prefix ? strip(raw) : '';
      if (!id) {
        // A key carrying ANOTHER kind's prefix (`^gate` under flows) is almost
        // certainly in the wrong section. It is left as written and reported.
        const other = raw.length > 1 && raw[0] !== prefix ? SECTION_FOR_PREFIX[raw[0]] : undefined;
        if (other) {
          warnings.push({
            type: 'wrong-section-prefix',
            path: `${section}.${raw}`,
            message: `"${raw}" under ${section}: carries the "${raw[0]}" prefix of ${other}. It is read as written, an entry of ${section} (symbol ${prefix}${raw}). Move it to ${other}:, or remove the prefix.`,
          });
        }
        rebuilt[raw] = dict[raw];
        continue;
      }
      changed = true;
      if (id in dict || id in rebuilt) {
        // The same symbol is written twice in one section; the plain key wins.
        warn(raw, id, ` "${id}" is also defined in this section, so this entry is ignored.`);
        continue;
      }
      rebuilt[id] = dict[raw];
      warn(raw, id);
    }
    if (changed) obj[section] = rebuilt;
  }

  return warnings;
}

// ============================================
// Parser Functions
// ============================================

/**
 * Parse a .purpose file with basic error reporting
 */
export function parsePurposeFile(filePath: string, rootDir: string | null = null): { data: PurposeFile | null; errors: string[] } {
  const result = parsePurposeFileDetailed(filePath, rootDir);
  return { data: result.data, errors: result.errors };
}

/**
 * Parse a .purpose file with detailed error information. It is read through #project-file: with `rootDir` it must really be
 * inside that project; without one (a file a person named) every other rule still holds.
 */
export function parsePurposeFileDetailed(filePath: string, rootDir: string | null = null): ParseResult {
  const errors: string[] = [];
  const detailedErrors: ParseError[] = [];
  let rawContent: string | undefined;

  // Read file
  try {
    rawContent = readProjectText(filePath, rootDir);
  } catch (e: unknown) {
    const error = `Cannot read file: ${(e as Error).message}`;
    errors.push(error);
    detailedErrors.push({ message: error, type: 'file' });
    return { data: null, errors, detailedErrors, rawContent: undefined, isYamlValid: false };
  }

  return parseRawPurposeFileContent(rawContent);
}

// ============================================
// The one .purpose parse rule (T-2026-12-14-001)
// ============================================
//
// A .purpose file is strict YAML plus ONE documented piece of sugar: a
// column-0 key that carries a symbol prefix (`#checkout:`, `!order-placed:`,
// `^authenticated:`, `$checkout-flow:`, `~audited:`) is quoted before the YAML
// load, then normalizeSymbolKeys moves it into its section. The University
// notes and docs/aspect-ripple-audit-guide.md teach that form, and a column-0
// key can never sit inside a block scalar, so quoting it is unambiguous.
//
// The old parser also quoted a bare `- !signal` / `- #component` list item.
// That form is not documented, and strict YAML reads it differently (`!` is a
// tag, `#` starts a comment, so `- #x` is a null item), so every other YAML
// tool disagreed with us about the file. It is now a parse error with a
// quoting hint; `paradigm lint --fix` quotes it (quoteBareSymbolItems).

/** Column-0 symbol-prefixed key: the documented sugar. */
const TOP_LEVEL_SYMBOL_KEY_RE = /^([#~!$^][\w-]+):/gm;
/** A list item that is only a bare `!signal` or `#component` (undocumented, rejected). */
const BARE_SYMBOL_ITEM_RE = /^(\s*-\s+)([!#][\w-]+)[ \t]*$/;

/**
 * Quote every bare `- !signal` / `- #component` list item. The repair
 * `paradigm lint --fix` applies for the rejected legacy form; meaning is the
 * one the old tolerant parser gave those lines.
 */
export function quoteBareSymbolItems(content: string): string {
  return content
    .split('\n')
    .map((line) => line.replace(BARE_SYMBOL_ITEM_RE, '$1"$2"'))
    .join('\n');
}

/**
 * Parse the raw text of a .purpose file: THE shared parse every reader uses
 * (validate, lint, integrity, reindex, doctor, the MCP purpose tools, the
 * premise aggregator and the parse cache). Steps: reject bare symbol list
 * items, quote column-0 symbol keys, strict js-yaml load, symbol-key
 * normalization, Zod validation. `isYamlValid: false` with `data: null` means
 * the file did not parse; callers must report that, never skip it silently.
 */
export function parseRawPurposeFileContent(rawContent: string): ParseResult {
  const errors: string[] = [];
  const detailedErrors: ParseError[] = [];

  // Reject the undocumented bare-item form, every occurrence, with its line.
  const lines = rawContent.split('\n');
  for (let i = 0; i < lines.length; i++) {
    const m = BARE_SYMBOL_ITEM_RE.exec(lines[i]);
    if (!m) continue;
    const message =
      `Unquoted symbol list item "- ${m[2]}": strict YAML reads "${m[2][0]}" as ` +
      `${m[2][0] === '!' ? 'a tag' : 'a comment'}. Quote it: - "${m[2]}" (or run paradigm lint --fix)`;
    errors.push(`YAML syntax error: ${message} (line ${i + 1})`);
    detailedErrors.push({ message, line: i + 1, type: 'yaml' });
  }
  if (detailedErrors.length > 0) {
    return { data: null, errors, detailedErrors, rawContent, isYamlValid: false };
  }

  const processedContent = rawContent.replace(TOP_LEVEL_SYMBOL_KEY_RE, '"$1":');

  // Parse YAML
  let data: unknown = null;
  try {
    data = yaml.load(processedContent);
  } catch (e: unknown) {
    const yamlError = e as yaml.YAMLException;
    const line = yamlError.mark?.line !== undefined ? yamlError.mark.line + 1 : undefined;
    const message = `YAML syntax error: ${yamlError.reason || (e as Error).message}`;
    errors.push(`${message}${line ? ` (line ${line})` : ''}`);
    detailedErrors.push({
      message,
      line,
      type: 'yaml',
    });
    return { data: null, errors, detailedErrors, rawContent, isYamlValid: false };
  }

  // A few lines of aliases can stand for more values than the schema or the index can walk (#yaml-size)
  if (yamlAliasesTooLarge(data, processedContent)) {
    const message = 'the file is too large once its aliases (*name) are written out, or nested too deep: write the values out, or alias less';
    errors.push(`YAML syntax error: ${message}`);
    detailedErrors.push({ message, type: 'yaml' });
    return { data: null, errors, detailedErrors, rawContent, isYamlValid: false };
  }

  // Handle empty files
  if (data === null || data === undefined) {
    return {
      data: {},
      errors: [],
      detailedErrors: [],
      rawContent,
      isYamlValid: true,
    };
  }

  // Normalize symbol keys: a prefixed top-level key moves into its section, and
  // a key that repeats its section's prefix loses it (with a warning).
  const warnings = normalizeSymbolKeys(data);

  // Validate against schema
  const parseResult = PurposeFileSchema.safeParse(data);

  if (!parseResult.success) {
    for (const problem of describeSchemaIssues(data, parseResult.error.issues as SchemaIssue[])) {
      errors.push(`Schema error: ${problem.message}`);
      detailedErrors.push(problem);
    }
    // Return data even with schema errors - allows raw editing
    return { data: data as PurposeFile, errors, detailedErrors, warnings, rawContent, isYamlValid: true };
  }

  return { data: parseResult.data as PurposeFile, errors: [], detailedErrors: [], warnings, rawContent, isYamlValid: true };
}

/**
 * Parse purpose file content from a string. Same pipeline as a file read
 * (parseRawPurposeFileContent).
 */
export function parsePurposeContent(content: string): ParseResult {
  return parseRawPurposeFileContent(content);
}

/**
 * A .purpose file that did not parse (YAML error, rejected form, unreadable).
 * Bulk loaders hand these to their caller instead of dropping the file.
 */
export interface PurposeParseFailure {
  filePath: string;
  errors: string[];
}

/** One-line description of a parse failure, for logs and reports. */
export function describePurposeParseFailure(failure: PurposeParseFailure): string {
  return `${failure.filePath}: ${failure.errors[0] ?? 'did not parse'}`;
}

/**
 * Serialize a PurposeFile back to YAML
 */
export function serializePurposeFile(data: PurposeFile): string {
  return yaml.dump(data, {
    indent: 2,
    lineWidth: -1,
    noRefs: true,
    sortKeys: false,
  });
}

/**
 * Get default .purpose file content for initialization
 */
export function getDefaultPurposeContent(): string {
  const defaultFile: PurposeFile = {
    version: '1.0.0',
    description: 'Project purpose and context',
    context: [
      'Add contextual notes for AI agents here',
    ],
    features: {},
    components: {},
  };

  return serializePurposeFile(defaultFile);
}

// ============================================
// Tolerant reader for traps / checks
// ============================================

/** A `traps` or `checks` value the reader could not use. */
export interface IgnoredTrapOrCheck {
  field: 'traps' | 'checks';
  /** Position in the list, when the unusable value was a list member. */
  index?: number;
  value: unknown;
}

export interface TrapsAndChecks {
  traps: string[];
  checks: string[];
  /** Present but unusable values, for the caller to report. Empty when all was read. */
  ignored: IgnoredTrapOrCheck[];
}

/**
 * Read an item's `traps` and `checks`. The schema leaves both keys unchecked
 * (PurposeItemSchema is passthrough) so that a project already using either
 * key in another shape still loads; this is the one place the shape is read.
 * A string is a one-item list. A list keeps its non-blank string members.
 * A missing or null key is empty. Anything else is skipped and returned in
 * `ignored`. Never throws.
 */
export function readTrapsAndChecks(item: unknown): TrapsAndChecks {
  const out: TrapsAndChecks = { traps: [], checks: [], ignored: [] };
  if (!item || typeof item !== 'object' || Array.isArray(item)) return out;
  for (const field of ['traps', 'checks'] as const) {
    const raw = (item as Record<string, unknown>)[field];
    if (raw === undefined || raw === null) continue;
    if (typeof raw === 'string') {
      if (raw.trim()) out[field].push(raw.trim());
      else out.ignored.push({ field, value: raw });
      continue;
    }
    if (!Array.isArray(raw)) {
      out.ignored.push({ field, value: raw });
      continue;
    }
    raw.forEach((member, index) => {
      if (typeof member === 'string' && member.trim()) out[field].push(member.trim());
      else out.ignored.push({ field, index, value: member });
    });
  }
  return out;
}

/**
 * Whether a problem with the shape of a .purpose file fails the file. Paradigm 9 reports each one as a warning, since 9.0.2
 * accepted such files; the next major version sets this to true.
 */
export const SCHEMA_PROBLEMS_FAIL: boolean = false;
/** What a shape warning adds to its message while SCHEMA_PROBLEMS_FAIL is false. */
export const SCHEMA_WARNING_NOTE = 'This is a warning in Paradigm 9 and becomes an error in the next major version.';

/**
 * What is wrong with the shape of a loaded .purpose file: the schema's problems, and the `traps` and `checks` that are no
 * text (their readers skip those, so a rule someone wrote would reach nobody). A form of older files (ParseError.olderForm)
 * is left out.
 */
export function validatePurposeSchema(data: PurposeFile): ParseError[] {
  const parsed = PurposeFileSchema.safeParse(data);
  const problems = parsed.success ? [] : describeSchemaIssues(data, parsed.error.issues as SchemaIssue[]);
  for (const section of ['components', 'features'] as const) {
    const entries: unknown = data[section];
    if (typeof entries !== 'object' || entries === null) continue;
    for (const [key, item] of Object.entries(entries)) {
      for (const { field, index } of readTrapsAndChecks(item).ignored) {
        problems.push(describeNotText(data, [section, key, field, ...(index !== undefined ? [index] : [])]));
      }
    }
  }
  return problems.filter((p) => !p.olderForm);
}

/**
 * The answer of the validate commands (CLI, MCP and the loop checker) for one file: its shape, and what `later` finds in it.
 * While shape problems are warnings they do not change the answer of `later`. A shape `later` cannot read at all fails, as
 * it did before. Once they fail a file, only they are reported: `later` reads fields that may not be what it expects.
 */
export function validateWithSchema(data: PurposeFile, later: () => ValidationResult, fail = SCHEMA_PROBLEMS_FAIL): ValidationResult {
  const problems = validatePurposeSchema(data);
  if (problems.length === 0) return later();
  const failed: ValidationResult = { valid: false, issues: problems.map(({ message, path }) => ({ type: 'error', message, path })) };
  if (fail) return failed;
  try {
    const { valid, issues } = later();
    return { valid, issues: [...issues, ...problems.map(({ message, path }) => ({ type: 'warning' as const, message: `${message} ${SCHEMA_WARNING_NOTE}`, path }))] };
  } catch {
    return failed;
  }
}

// ============================================
// Tolerant readers for situations / ways_in (Paradigm 9.0)
// ============================================

/** Why a `situations` value, or part of one, was not read as written. */
export type SituationIssue =
  /** `situations` is not a list. */
  | 'not-a-list'
  /** A member is not a mapping. */
  | 'not-a-mapping'
  /** `id` is missing, not kebab-case, or longer than SITUATION_ID_MAX. */
  | 'bad-id'
  /** The same id appears earlier in the list; the first one stands. */
  | 'duplicate-id'
  /** `when` is missing, blank or longer than SITUATION_TEXT_MAX. */
  | 'bad-when'
  /** `expect` is not a list of 1 to SITUATION_EXPECT_MAX `{ medium, text }` entries with a known medium. */
  | 'bad-expect'
  /** `source` is not one of EXPECTATION_SOURCES. The situation is read as `assumed`. */
  | 'unknown-source'
  /** `source` is `confirmed` or `real-case` and there is no `ref`. The situation is read as `assumed`. */
  | 'source-without-ref'
  /** `ref` is not a string, or longer than SITUATION_REF_MAX. It is dropped, and a source that needs it reads `assumed`. */
  | 'bad-ref';

export interface IgnoredSituationValue {
  issue: SituationIssue;
  /** Position in the list, when the value was a list member. */
  index?: number;
  /** The member's id, when it had a usable one. */
  id?: string;
  /**
   * `dropped`: the situation is not in the result. `downgraded`: it is, read
   * as `assumed` (and without its `ref` when that was the unusable part).
   */
  effect: 'dropped' | 'downgraded';
}

export interface SituationsRead {
  situations: Situation[];
  /** What was skipped or read down, for the caller to report. Empty when all was read as written. */
  ignored: IgnoredSituationValue[];
}

const KEBAB_ID_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
/** C0 and C1 controls, DEL, and the format characters a reader cannot see (zero-width, bidi, BOM). */
const UNSEEN_RE = /[\u0000-\u001f\u007f-\u009f\u00ad\u200b-\u200f\u2028-\u202e\u2060-\u2064\u2066-\u206f\ufeff]/;

function plainText(value: unknown, max: number): string | null {
  if (typeof value !== 'string') return null;
  // A block scalar's line breaks are spacing, not content.
  const text = value.replace(/[ \t\r\n]+/g, ' ').trim();
  return text.length > 0 && text.length <= max && !UNSEEN_RE.test(text) ? text : null;
}

/**
 * Read an item's `situations` (a flow or a component). The schema leaves the
 * key unchecked, so this is the one place its shape is read. A missing or null
 * key is empty. A member that cannot be used is dropped; a member whose
 * `source` cannot be believed (unknown word, or `confirmed` / `real-case` with
 * no `ref`) is kept as `assumed`. Both are returned in `ignored`. Never throws.
 */
export function readSituations(item: unknown): SituationsRead {
  const out: SituationsRead = { situations: [], ignored: [] };
  if (!item || typeof item !== 'object' || Array.isArray(item)) return out;
  const raw = (item as Record<string, unknown>).situations;
  if (raw === undefined || raw === null) return out;
  if (!Array.isArray(raw)) {
    out.ignored.push({ issue: 'not-a-list', effect: 'dropped' });
    return out;
  }
  const seen = new Set<string>();
  raw.forEach((member, index) => {
    if (!member || typeof member !== 'object' || Array.isArray(member)) {
      out.ignored.push({ issue: 'not-a-mapping', index, effect: 'dropped' });
      return;
    }
    const m = member as Record<string, unknown>;
    const id = typeof m.id === 'string' && m.id.length <= SITUATION_ID_MAX && KEBAB_ID_RE.test(m.id) ? m.id : null;
    if (!id) {
      out.ignored.push({ issue: 'bad-id', index, effect: 'dropped' });
      return;
    }
    if (seen.has(id)) {
      out.ignored.push({ issue: 'duplicate-id', index, id, effect: 'dropped' });
      return;
    }
    const when = plainText(m.when, SITUATION_TEXT_MAX);
    if (!when) {
      out.ignored.push({ issue: 'bad-when', index, id, effect: 'dropped' });
      return;
    }
    const expect: SituationExpectation[] = [];
    let expectOk = Array.isArray(m.expect) && m.expect.length >= 1 && m.expect.length <= SITUATION_EXPECT_MAX;
    if (expectOk) {
      for (const e of m.expect as unknown[]) {
        const rec = e && typeof e === 'object' && !Array.isArray(e) ? (e as Record<string, unknown>) : null;
        const text = rec ? plainText(rec.text, SITUATION_TEXT_MAX) : null;
        const medium = rec && typeof rec.medium === 'string' && (MEDIUMS as readonly string[]).includes(rec.medium) ? (rec.medium as Medium) : null;
        if (!text || !medium) {
          expectOk = false;
          break;
        }
        expect.push({ medium, text });
      }
    }
    if (!expectOk) {
      out.ignored.push({ issue: 'bad-expect', index, id, effect: 'dropped' });
      return;
    }
    seen.add(id);

    let ref: string | undefined;
    if (m.ref !== undefined && m.ref !== null) {
      const text = plainText(m.ref, SITUATION_REF_MAX);
      if (text) ref = text;
      else out.ignored.push({ issue: 'bad-ref', index, id, effect: 'downgraded' });
    }
    let source: ExpectationSource = 'assumed';
    if (m.source !== undefined && m.source !== null) {
      if (typeof m.source === 'string' && (EXPECTATION_SOURCES as readonly string[]).includes(m.source)) {
        source = m.source as ExpectationSource;
      } else {
        out.ignored.push({ issue: 'unknown-source', index, id, effect: 'downgraded' });
      }
    }
    if (source !== 'assumed' && !ref) {
      // The word alone proves nothing: a believed source names what it rests on.
      out.ignored.push({ issue: 'source-without-ref', index, id, effect: 'downgraded' });
      source = 'assumed';
    }
    out.situations.push({ id, when, expect, source, ...(ref ? { ref } : {}) });
  });
  return out;
}

/** True when a check tagged to this situation verifies: its expectation rests on a person's words or a real case. */
export function isBelievedSource(source: ExpectationSource): boolean {
  return source === 'confirmed' || source === 'real-case';
}

export interface IgnoredWayIn {
  /** `not-a-list`: the key is neither a string nor a list. `bad-entry`: not `<kind>:<id>` with a known kind and a plain id. `duplicate`: written twice. */
  issue: 'not-a-list' | 'bad-entry' | 'duplicate';
  index?: number;
}

export interface WaysInRead {
  waysIn: string[];
  ignored: IgnoredWayIn[];
}

/** `<kind>:<id>` split, or null when it is not a way in (unknown kind, blank or over-long id, a character a reader cannot see). */
export function parseWayIn(value: unknown): { kind: WayInKind; id: string; text: string } | null {
  if (typeof value !== 'string') return null;
  const text = value.trim().replace(/[ \t]+/g, ' ');
  if (text.length === 0 || text.length > WAY_IN_MAX || UNSEEN_RE.test(text)) return null;
  const colon = text.indexOf(':');
  if (colon <= 0) return null;
  const kind = text.slice(0, colon);
  const id = text.slice(colon + 1).trim();
  if (!(WAY_IN_KINDS as readonly string[]).includes(kind) || id.length === 0) return null;
  return { kind: kind as WayInKind, id, text: `${kind}:${id}` };
}

/**
 * Read an item's `ways_in`: the ways in recorded by hand for what derivation
 * cannot see. A string is a one-item list; a missing or null key is empty.
 * An entry that is not `<kind>:<id>` is skipped and returned in `ignored`.
 * Never throws.
 */
export function readWaysIn(item: unknown): WaysInRead {
  const out: WaysInRead = { waysIn: [], ignored: [] };
  if (!item || typeof item !== 'object' || Array.isArray(item)) return out;
  const raw = (item as Record<string, unknown>).ways_in;
  if (raw === undefined || raw === null) return out;
  const list = typeof raw === 'string' ? [raw] : raw;
  if (!Array.isArray(list)) {
    out.ignored.push({ issue: 'not-a-list' });
    return out;
  }
  list.forEach((member, index) => {
    const parsed = parseWayIn(member);
    if (!parsed) out.ignored.push({ issue: 'bad-entry', index });
    else if (out.waysIn.includes(parsed.text)) out.ignored.push({ issue: 'duplicate', index });
    else out.waysIn.push(parsed.text);
  });
  return out;
}

const SITUATION_ISSUE_TEXT: Readonly<Record<SituationIssue, string>> = Object.freeze({
  'not-a-list': 'situations must be a list',
  'not-a-mapping': 'must be a mapping with id, when, expect',
  'bad-id': `id must be kebab-case, at most ${SITUATION_ID_MAX} characters`,
  'duplicate-id': 'id is used by an earlier situation',
  'bad-when': `when must be 1 to ${SITUATION_TEXT_MAX} visible characters`,
  'bad-expect': `expect must be a list of 1 to ${SITUATION_EXPECT_MAX} { medium, text } entries; medium is one of ${MEDIUMS.join(', ')}; text is 1 to ${SITUATION_TEXT_MAX} visible characters`,
  'unknown-source': `source must be one of ${EXPECTATION_SOURCES.join(', ')}`,
  'source-without-ref': 'source confirmed or real-case needs ref: the person\'s words quoted, or the record, task or incident it came from',
  'bad-ref': `ref must be 1 to ${SITUATION_REF_MAX} visible characters`,
});

/** One line per ignored value, for a report or a refusal. */
export function describeSituationIssue(ignored: IgnoredSituationValue): string {
  const where = ignored.index !== undefined ? `situations[${ignored.index}]${ignored.id ? ` (${ignored.id})` : ''}` : 'situations';
  return `${where}: ${SITUATION_ISSUE_TEXT[ignored.issue]}`;
}

/**
 * The writer's rule: what a reader would skip or read down, a writer refuses.
 * Returns the situations and ways in to store, or the reasons nothing may be
 * written. A `confirmed` or `real-case` source with no `ref` is refused, so a
 * believed expectation cannot be made by typing the word.
 */
export function checkSituationsForWrite(input: { situations?: unknown; ways_in?: unknown }):
  | { ok: true; situations: Situation[]; waysIn: string[] }
  | { ok: false; errors: string[] } {
  const s = readSituations({ situations: input.situations });
  const w = readWaysIn({ ways_in: input.ways_in });
  const errors = [
    ...s.ignored.map(describeSituationIssue),
    ...w.ignored.map((i) => `ways_in${i.index !== undefined ? `[${i.index}]` : ''}: ${i.issue === 'duplicate' ? 'written twice' : `must be <kind>:<id>, kind one of ${WAY_IN_KINDS.join(', ')}, at most ${WAY_IN_MAX} characters`}`),
  ];
  return errors.length > 0 ? { ok: false, errors } : { ok: true, situations: s.situations, waysIn: w.waysIn };
}
