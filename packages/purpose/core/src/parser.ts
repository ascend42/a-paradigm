/**
 * YAML parser for Purpose files
 */

import * as fs from 'fs';
import * as yaml from 'js-yaml';
import { z } from 'zod';
import type { PurposeFile, ParseResult, ParseError, ParseWarning } from './types.js';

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
const FlowWithStepsSchema = z.object({
  name: z.string(),
  description: z.string().optional(),
  steps: z.array(FlowStepSchema),
});

// Record format: { flow-name: { description, gates, signals } }
const FlowDefinitionSchema = z.object({
  description: z.string().optional(),
  gates: z.array(z.string()).optional(),
  signals: z.array(z.string()).optional(),
  components: z.array(z.string()).optional(),
  steps: z.array(FlowStepSchema).optional(),
});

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
export function parsePurposeFile(filePath: string): { data: PurposeFile | null; errors: string[] } {
  const result = parsePurposeFileDetailed(filePath);
  return { data: result.data, errors: result.errors };
}

/**
 * Parse a .purpose file with detailed error information
 */
export function parsePurposeFileDetailed(filePath: string): ParseResult {
  const errors: string[] = [];
  const detailedErrors: ParseError[] = [];
  let rawContent: string | undefined;

  // Read file
  try {
    rawContent = fs.readFileSync(filePath, 'utf8');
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
    for (const issue of parseResult.error.issues) {
      const path = issue.path.join('.');
      const message = issue.message;
      errors.push(`Schema error at ${path || '/'}: ${message}`);
      detailedErrors.push({
        message,
        path: path || '/',
        type: 'schema',
      });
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
