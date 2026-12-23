/**
 * Config Schema — Zod validation for .paradigm/config.yaml
 *
 * Validates known fields and warns on unrecognized keys.
 * Uses .passthrough() at top level so unknown fields don't error.
 */

import { z } from 'zod';
import * as yaml from 'js-yaml';

// ============================================================================
// Schema Definition
// ============================================================================

// `auto` is a real value: the template ships it, detectDiscipline() can return
// it, and scan/auto.ts and discipline.ts fall back to the generic mapping for it.
const disciplineEnum = z.enum([
  'auto', 'web', 'backend', 'fullstack', 'api', 'cli', 'ml',
  'mobile', 'game', 'embedded', 'devops', 'data',
  'library', 'monorepo', 'custom',
]);

const agentProviderEnum = z.enum([
  'auto', 'claude', 'claude-code', 'cursor-cli', 'claude-cli', 'manual',
]);

const symbolDefinitionSchema = z.object({
  name: z.string(),
  description: z.string(),
  examples: z.array(z.string()).optional(),
}).passthrough();

const tagBankSchema = z.object({
  file: z.string().optional(),
  'core-tags': z.array(z.string()).optional(),
  'allow-suggestions': z.boolean().optional(),
}).passthrough();

const agentGuidelinesSchema = z.object({
  overview: z.string().optional(),
  'how-to-use': z.array(z.string()).optional(),
  'update-rules': z.array(z.string()).optional(),
}).passthrough();

const loggingSchema = z.object({
  enforce: z.boolean().optional(),
  'default-level': z.enum(['debug', 'info', 'warn', 'error']).optional(),
  'symbol-mapping': z.record(z.string(), z.string()).optional(),
}).passthrough();

const purposeRequiredEntry = z.object({
  pattern: z.string(),
  depth: z.number().optional(),
});

const limitsSchema = z.object({
  toolCacheTtlMs: z.number().optional(),
}).passthrough();

const aiAgentSchema = z.object({
  model: z.string().optional(),
  'context-window': z.number().optional(),
}).passthrough();

const contextSchema = z.object({
  enabled: z.boolean().optional(),
  'index-file': z.string().optional(),
  'docs-path': z.string().optional(),
  // #always-on-budget cap (chars) for Paradigm-generated always-on text per
  // surface. Default 12000 — a starting estimate to calibrate.
  'always-on-max-chars': z.number().positive().optional(),
  // Symbol tier thresholds, read by commands/scan/index.ts classifyTiers.
  tiers: z.object({
    'hot-threshold': z.number().optional(),
    'warm-threshold': z.number().optional(),
  }).passthrough().optional(),
}).passthrough();

const probeSchema = z.object({
  enabled: z.boolean().optional(),
  'auto-include': z.boolean().optional(),
}).passthrough();

// v6.0 (D7): metrics — local snapshots opt-in seed + remote consent state.
// Mirrors `MetricsConfig` in `core/paradigm-config.ts`. Still accepted for
// existing configs; 7.11.0 removed the University metrics snapshot writer.
const metricsSchema = z.object({
  remote_consent: z.enum(['pending', 'granted', 'declined']).optional(),
  local_snapshots_enabled: z.boolean().optional(),
}).passthrough();

// T-2026-11-04-002: the Classroom re-probe step. `ask` (default): the class
// skill lists pending certs with a scenario count and rough token cost and runs
// only on the human's yes. `off`: the step is skipped. Nothing re-probes on its own.
const classroomSchema = z.object({
  reprobe: z.enum(['ask', 'off']).optional(),
}).passthrough();

// T-2026-11-12-001: optional external tools. `integrations.warpline.guidance`:
// `auto` (default) adds the Warpline block to generated instruction files when
// the project has `.warpline/` or `.warpignore`; `off` never adds it.
const integrationsSchema = z.object({
  warpline: z.object({
    guidance: z.enum(['auto', 'off']).optional(),
  }).passthrough().optional(),
}).passthrough();

// Aspect anchor drift thresholds, read by the MCP paradigm_aspect op `drift`
// (paradigm-mcp tools/aspect-graph.ts). The CLI `paradigm drift` does not read them.
const driftSchema = z.object({
  'suggest-threshold': z.number().optional(),
  'auto-heal-threshold': z.number().optional(),
}).passthrough();

// Ambient nomination/debate pruning. 8.x keys: nominations and debates were removed in 9.0, so
// nothing reads these. Still accepted so an 8.x config validates.
const ambientSchema = z.object({
  'nomination-ttl-days': z.number().optional(),
  'debate-ttl-days': z.number().optional(),
}).passthrough();

// MCP tool listing (7.13), read by paradigm-mcp utils/tool-registry.ts readMcpToolsConfig.
const mcpSchema = z.object({
  tools: z.object({
    enable: z.array(z.string()).optional(),
    // 8.x: relisted the per-op tool names 9.0 removed. Still accepted so an 8.x config validates; read by nothing.
    legacy_listing: z.boolean().optional(),
  }).passthrough().optional(),
}).passthrough();

// Rune promotion state, written and read by paradigm-mcp utils/rune-promotion.ts.
const runeSchema = z.object({
  promotion: z.object({
    state: z.string().optional(),
    snoozed_until: z.unknown().optional(), // a date string; js-yaml may parse an unquoted one as a Date
    snooze_count: z.number().optional(),
    opted_in_level: z.string().nullable().optional(),
  }).passthrough().optional(),
}).passthrough();

// Orchestration budget, read by core/budget-tracker.ts (team spawn).
const orchestrationSchema = z.object({
  budget: z.object({
    max_tokens: z.number().optional(),
    max_cost_usd: z.number().optional(),
    warn_at_percent: z.number().optional(),
  }).passthrough().optional(),
  agent_limits: z.record(z.string(), z.object({
    maxTokens: z.number().optional(),
    maxCostUsd: z.number().optional(),
  }).passthrough()).optional(),
}).passthrough();

// Scan index settings, read by commands/scan/index.ts (init, shift, workspace).
// `scan` is the legacy name of `probe`; its visualTagMappings/screens are still read.
const scanSchema = z.object({
  visualTagMappings: z.record(z.string(), z.array(z.string())).optional(),
  screens: z.record(z.string(), z.unknown()).optional(),
}).passthrough();

const graphSchema = z.object({
  'auto-generate': z.boolean().optional(),
}).passthrough();

export const paradigmConfigSchema = z.object({
  version: z.string(),
  project: z.string(),
  discipline: disciplineEnum.optional(),
  'agent-provider': agentProviderEnum.optional(),
  'agent-guidelines': agentGuidelinesSchema.optional(),
  'symbol-system': z.record(z.string(), symbolDefinitionSchema).optional(),
  'tag-bank': tagBankSchema.optional(),
  component_types: z.record(z.string(), z.string()).optional(),
  logging: loggingSchema.optional(),
  'purpose-required': z.array(purposeRequiredEntry).optional(),
  conventions: z.array(z.string()).optional(),
  workspace: z.string().optional(),
  limits: limitsSchema.optional(),
  'ai-agent': aiAgentSchema.optional(),
  context: contextSchema.optional(),
  probe: probeSchema.optional(),
  metrics: metricsSchema.optional(),
  classroom: classroomSchema.optional(),
  integrations: integrationsSchema.optional(),
  states: z.record(z.string(), z.unknown()).optional(),
  'custom-symbols': z.record(z.string(), symbolDefinitionSchema).optional(),
  drift: driftSchema.optional(),
  ambient: ambientSchema.optional(),
  mcp: mcpSchema.optional(),
  rune: runeSchema.optional(),
  orchestration: orchestrationSchema.optional(),
  scan: scanSchema.optional(),
  graph: graphSchema.optional(),
}).passthrough(); // Allow unknown top-level keys (warn, don't error)

// ============================================================================
// Known top-level keys (for warning on unrecognized)
// ============================================================================

const KNOWN_TOP_LEVEL_KEYS = new Set([
  'version', 'project', 'discipline', 'agent-provider',
  'agent-guidelines', 'symbol-system', 'tag-bank',
  'component_types', 'logging', 'purpose-required',
  'conventions', 'workspace', 'limits', 'ai-agent',
  'context', 'probe', 'metrics', 'classroom', 'states', 'custom-symbols',
  'docs', 'enforcement', 'model-resolution', 'integrations',
  // scoped learning (TD-2026-10-28-820): written by init's setLearningVisibility, read by
  // paradigm-mcp learning-commit-guard and learning-stores
  'learning',
  // task sync (sync.provider, sync.github.repo): read by commands/task
  'sync',
  // read by paradigm-mcp: drift (aspect-graph drift op); ambient is read by nothing since 9.0;
  // mcp (tool-registry), rune (rune-promotion, which also writes it)
  'drift', 'ambient', 'mcp', 'rune',
  // read by core/budget-tracker.ts
  'orchestration',
  // read by commands/scan/index.ts (`scan` is the legacy name of `probe`)
  'scan', 'graph',
  // 9.0: paradigm_schema is written by the v9-config migration step; mediums is read by
  // paradigm-mcp medium-map; lore.default_home by lore-home; refactor.findings_home by `paradigm refactor`
  'paradigm_schema', 'mediums', 'lore', 'refactor',
]);

// ============================================================================
// Validation
// ============================================================================

export interface ConfigValidationResult {
  valid: boolean;
  warnings: string[];
  errors: string[];
}

/**
 * Validate config.yaml content.
 * Returns warnings for unknown keys and errors for schema violations.
 */
export function validateConfig(content: string): ConfigValidationResult {
  const warnings: string[] = [];
  const errors: string[] = [];

  let parsed: unknown;
  try {
    parsed = yaml.load(content);
  } catch (e) {
    return {
      valid: false,
      warnings: [],
      errors: [`YAML parse error: ${(e as Error).message}`],
    };
  }

  if (!parsed || typeof parsed !== 'object') {
    return {
      valid: false,
      warnings: [],
      errors: ['Config must be a YAML object'],
    };
  }

  // Check for unrecognized top-level keys
  for (const key of Object.keys(parsed as Record<string, unknown>)) {
    if (!KNOWN_TOP_LEVEL_KEYS.has(key)) {
      warnings.push(`Unrecognized config key: "${key}"`);
    }
  }

  // Validate with Zod schema
  const result = paradigmConfigSchema.safeParse(parsed);

  if (!result.success) {
    for (const issue of result.error.issues) {
      const path = issue.path.join('.');
      errors.push(`${path}: ${issue.message}`);
    }
  }

  return {
    valid: errors.length === 0,
    warnings,
    errors,
  };
}
