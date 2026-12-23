/**
 * Types for Paradigm Multi-Agent Team Orchestration
 */

import type { AgentModel } from '../../core/agent-provider.js';
// Relative-path import into bundled paradigm-mcp source (same pattern as core/task-bridge.ts).
import { roleDefinitionFor, rolePurposeFor } from '../../../../paradigm-mcp/src/utils/shipped-agents.js';
import { DEFAULT_ROSTER, tierFloorOf, type RosterAgent } from '../../../../paradigm-mcp/src/utils/roster.js';

// ============================================================================
// Model Discovery Types
// ============================================================================

/**
 * Information about an available AI model
 */
export interface ModelInfo {
  /** Model ID (e.g., "claude-opus-4-5-20251101", "gpt-4o") */
  id: string;
  /** Human-readable name (e.g., "Claude Opus", "GPT-4o") */
  name: string;
  /** Provider (e.g., "anthropic", "openai", "google") */
  provider: string;
  /** Model family (e.g., "claude-4", "gpt-4", "gemini-2") */
  family?: string;
  /** Model capabilities */
  capabilities?: {
    maxInputTokens?: number;
    maxOutputTokens?: number;
    vision?: boolean;
  };
}

/**
 * Model configuration for an agent
 */
export interface ModelConfig {
  /** The model ID to use */
  id: string;
  /** Optional provider hint */
  provider?: string;
}

/**
 * Result from model discovery
 */
export interface ModelDiscoveryResult {
  /** Source of the discovered models */
  source: 'cursor' | 'cursor-manifest' | 'claude-code' | 'anthropic-api' | 'anthropic-manifest' | 'openai' | 'openai-manifest' | 'google' | 'google-manifest' | 'xai' | 'xai-manifest' | 'openrouter' | 'multi-provider' | 'vscode' | 'vscode-manifest' | 'fallback';
  /** List of available models */
  models: ModelInfo[];
  /** Whether the result was loaded from cache */
  cached: boolean;
  /** Timestamp of discovery/cache */
  timestamp: string;
}

/** The model a default-roster role starts at: `tier.floor` of its definition (#shipped-agents). */
function floorOf(id: string): AgentModel {
  return tierFloorOf(roleDefinitionFor(id)) ?? 'sonnet';
}

const FLOOR_TIER_LABEL: Record<AgentModel, 'high' | 'medium' | 'low'> = { fable: 'high', opus: 'high', sonnet: 'medium', haiku: 'low' };

/**
 * Agent model tier recommendations: one row per default-roster role
 * (#default-roster), each tier read from the role's definition. No second
 * table of names or tiers lives here.
 */
export const AGENT_MODEL_RECOMMENDATIONS: Record<string, {
  tier: 'high' | 'medium' | 'low';
  description: string;
}> = Object.fromEntries(DEFAULT_ROSTER.map((id) => {
  const floor = floorOf(id);
  return [id, { tier: FLOOR_TIER_LABEL[floor], description: `Starts at ${floor}; goes up a tier when the work asks for it` }];
}));

// ============================================================================
// Agent Types
// ============================================================================

export interface AgentFocus {
  reads: string[];    // Symbol patterns this agent can read (e.g., "@features", "^gates")
  writes: string[];   // File patterns this agent can write (e.g., "src/**", ".purpose")
}

export interface AgentTrigger {
  type: 'keyword' | 'symbol' | 'handoff' | 'schedule';
  match?: string[];   // For keyword/symbol triggers
  from?: string;      // For handoff triggers
  cron?: string;      // For schedule triggers
}

export interface PartnerRef {
  id: string;
  relation?: string;
  share_notebooks?: 'off' | 'read' | 'read-write';
}

export interface AgentDefinition {
  name: string;
  role: string;       // One-line summary of agent's role (fallback persona)
  /** Rich multi-paragraph persona from the .agent profile — preferred over `role` for prompt assembly */
  description?: string;
  focus: AgentFocus;
  triggers: AgentTrigger[];
  handoff_to: string[];  // Agents this one can hand off to
  /** Default model for this agent (facet) */
  defaultModel?: AgentModel;
  /** Provider override (optional) */
  provider?: string;
  /** Facet-specific limits */
  limits?: FacetLimits;
  /** Failure protocol */
  protocol?: FacetProtocol;
  /** Context patterns */
  context?: {
    include?: string[];
    exclude?: string[];
  };
  /** Reciprocal partner agents — see docs/guides/agents.md#partners */
  partners?: PartnerRef[];
}

export interface FacetLimits {
  /** Maximum tokens this facet can use */
  maxTokens?: number;
  /** Maximum time in milliseconds */
  maxTimeMs?: number;
  /** Maximum retries on failure */
  maxRetries?: number;
}

export interface FacetProtocol {
  /** What to do on failure */
  onFailure: 'retry' | 'fallback' | 'pause' | 'escalate' | 'abort';
  /** Fallback facet if this one fails */
  fallbackTo?: string;
  /** Number of retries before escalating */
  retriesBeforeEscalate?: number;
  /** Human approval required for these actions */
  requireApproval?: string[];
}

export interface TeamConfig {
  name: string;
  default_agent: string;
  require_handoff: boolean;
}

/**
 * Orchestration-level config (agents.yaml `orchestration:` block).
 * Optional — absence means defaults apply.
 */
export interface OrchestrationConfig {
  /** Stateless iteration-loop primitive (TD-2026-06-09-522). */
  iteration?: {
    /** Whether callers may use the iteration loop. */
    enabled: boolean;
    /** Convenience default for callers (CLI/background). `runIterationLoop`
     *  still requires `maxRounds` explicitly — there is no implicit infinite path. */
    defaultMaxRounds: number;
    /** Default loop shape: one specialist iterates, or fix↔re-review ping-pong. */
    defaultMode: 'single-role' | 'ping-pong';
  };
}

export interface AgentsManifest {
  version: string;
  team: TeamConfig;
  agents: Record<string, AgentDefinition>;
  orchestration?: OrchestrationConfig;
}

export interface TeamActivity {
  agent: string;
  task: string;
  timestamp: string;
  result?: 'success' | 'failed' | 'blocked';
  artifacts?: string[];
  handed_to?: string;
  note?: string;
}

export interface QueueItem {
  agent: string;
  waiting_for: string;
  task: string;
}

export interface BlockedItem {
  agent: string;
  reason: string;
  since: string;
}

export interface TeamState {
  current: {
    agent: string;
    task: string;
    started: string;
    symbols_touched: string[];
  } | null;
  queue: QueueItem[];
  recent: TeamActivity[];
  blocked: BlockedItem[];
}

export interface HandoffContext {
  summary: string;
  key_symbols: Array<{
    symbol: string;
    relevance: string;
  }>;
  warnings: string[];
  suggested_approach?: string;
}

export interface Handoff {
  id: string;
  from: string;
  to: string;
  timestamp: string;
  status: 'pending' | 'accepted' | 'completed' | 'rejected';
  completed: {
    symbols: string[];
    artifacts: Array<{
      path: string;
      description: string;
    }>;
  };
  context: HandoffContext;
  accepted_at?: string;
  accepted_by?: string;
  acceptance_note?: string;
}

/** A role's one-sentence purpose, from its 9.0 definition (#shipped-agents): the role text is not copied here. */
function purposeOf(id: string): string {
  return rolePurposeFor(id) ?? `${id} agent`;
}

// Default agent definitions with facet configuration: one entry per default-roster role
// (the type holds it to #default-roster), each `defaultModel` read from the role's definition.
export const DEFAULT_AGENTS: Record<RosterAgent, Omit<AgentDefinition, 'name'>> = {
  architect: {
    role: purposeOf('architect'),
    focus: {
      reads: ['@features', '$flows', 'specs/*.md'],
      writes: ['specs/*.md', '.purpose'],
    },
    triggers: [
      { type: 'keyword', match: ['design', 'architect', 'plan', 'spec'] },
      { type: 'symbol', match: ['@*', '$*'] },
    ],
    handoff_to: ['builder', 'reviewer'],
    defaultModel: floorOf('architect'),
    context: {
      include: ['specs/*.md', '.purpose', '**/.purpose', 'portal.yaml'],
      exclude: ['src/**', 'tests/**', 'node_modules/**'],
    },
  },
  builder: {
    role: purposeOf('builder'),
    focus: {
      reads: ['#components', 'specs/*.md', 'src/**', 'tests/**'],
      writes: ['src/**', 'tests/**'],
    },
    triggers: [
      { type: 'keyword', match: ['implement', 'build', 'code', 'fix'] },
      { type: 'handoff', from: 'architect' },
    ],
    handoff_to: ['reviewer', 'architect'],
    defaultModel: floorOf('builder'),
    context: {
      include: ['src/**', 'tests/**', '{feature}.purpose'],
      exclude: ['specs/*.md', 'node_modules/**'],
    },
  },
  reviewer: {
    role: purposeOf('reviewer'),
    focus: {
      reads: ['^gates', '!signals', 'portal.yaml', 'src/**', 'specs/*.md'],
      writes: ['reviews/*.md'],
    },
    triggers: [
      { type: 'keyword', match: ['review', 'check', 'audit', 'approve'] },
      { type: 'handoff', from: 'builder' },
    ],
    handoff_to: ['builder', 'tester'],
    defaultModel: floorOf('reviewer'),
    context: {
      include: ['src/**', 'specs/*.md', 'portal.yaml', '.purpose'],
      exclude: ['tests/**', 'node_modules/**'],
    },
  },
  tester: {
    role: purposeOf('tester'),
    focus: {
      reads: ['tests/**', 'portal.yaml', '#components'],
      writes: ['tests/**'],
    },
    triggers: [
      { type: 'keyword', match: ['test', 'verify', 'qa', 'validate'] },
      { type: 'handoff', from: 'reviewer' },
    ],
    handoff_to: ['builder', 'architect'],
    defaultModel: floorOf('tester'),
    context: {
      include: ['tests/**', '{feature}.purpose'],
      exclude: ['src/**', 'specs/**', 'node_modules/**'],
    },
  },
  security: {
    role: purposeOf('security'),
    focus: {
      reads: ['^gates', '!signals', 'portal.yaml', 'src/**'],
      writes: ['security/*.md'],
    },
    triggers: [
      { type: 'keyword', match: ['security', 'audit', 'vulnerability', 'auth'] },
    ],
    handoff_to: ['builder', 'architect'],
    defaultModel: floorOf('security'),
    context: {
      include: ['portal.yaml', 'src/middleware/**', 'src/auth/**'],
      exclude: ['src/routes/**', 'tests/**', 'node_modules/**'],
    },
  },
  designer: {
    role: purposeOf('designer'),
    focus: {
      reads: ['#components', 'src/**', '.purpose'],
      writes: ['src/**'],
    },
    triggers: [
      { type: 'keyword', match: ['ui', 'screen', 'layout', 'style', 'component', 'accessibility'] },
    ],
    handoff_to: ['builder', 'reviewer'],
    defaultModel: floorOf('designer'),
    context: {
      include: ['src/**', '{feature}.purpose'],
      exclude: ['tests/**', 'node_modules/**'],
    },
  },
};
