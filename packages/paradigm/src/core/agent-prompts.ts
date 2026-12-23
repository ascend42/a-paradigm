/**
 * Agent Prompts
 *
 * Role-specific prompt templates for inline orchestration.
 * These prompts enable Claude to "adopt" different agent personas
 * within the same session for multi-agent tasks.
 */

import { AgentDefinition } from '../commands/team/types.js';
import { AgentModel } from './agent-provider.js';
// Relative-path import into bundled paradigm-mcp source (same pattern as core/task-bridge.ts).
import { roleBodyFor, roleDefinitionFor, SHIPPED_ROLE_IDS } from '../../../paradigm-mcp/src/utils/shipped-agents.js';
import { tierFloorOf } from '../../../paradigm-mcp/src/utils/roster.js';

// ============================================================================
// Types
// ============================================================================

export interface AgentPromptOptions {
  /** The agent definition from agents.yaml */
  agent: AgentDefinition;
  /** The specific task for this agent */
  task: string;
  /** Symbols referenced in the task (e.g., @payment, #stripe) */
  symbols: string[];
  /** Context passed from previous agent's handoff */
  handoffContext?: string;
  /** Previous agent that handed off (for context) */
  previousAgent?: string;
  /** Model being used (affects verbosity expectations) */
  model?: AgentModel;
  /** Include output format instructions */
  includeOutputFormat?: boolean;
}

export interface AgentPrompt {
  /** The full prompt text to give Claude */
  prompt: string;
  /** Suggested model for this agent */
  suggestedModel: AgentModel;
  /** Description for Task tool */
  taskDescription: string;
  /** Agent subtype for Task tool */
  subagentType: string;
}

export interface FileAssignment {
  path: string;
  description: string;
}

export interface FilePlanGroup {
  group: string;
  subPhase: number;
  files: FileAssignment[];
}

export interface RelayOutput {
  status: 'success' | 'partial' | 'failed' | 'blocked';
  summary: string;
  artifacts: string[];
  decisions: string[];
  handoffContext?: string;
  handoffTo?: string;
  /** File plan for parallel builder execution (from architect) */
  filePlan?: FilePlanGroup[];
}

// ============================================================================
// Role bodies
// ============================================================================

// A role's wording lives in one place (Paradigm 9.0, #agent-definition): the
// .agent templates plus the shared body source, rendered by #shipped-agents.
// The five prompt constants and the ROLE_PROMPTS table that used to be copied
// here are gone; `roleBodyFor` gives the same text as plugins/paradigm/agents/<id>.md.

/**
 * The model a launch of a role starts at: `tier.floor` of its 9.0 definition
 * (#shipped-agents), the one place a role's tier is written. No table here.
 */
function floorModel(agentName: string): AgentModel | undefined {
  return tierFloorOf(roleDefinitionFor(agentName)) ?? undefined;
}

// ============================================================================
// Output Format Instructions
// ============================================================================

const OUTPUT_FORMAT_INSTRUCTIONS = `
## Output Format

When you complete your task, end with a structured summary block:

\`\`\`yaml
# Agent Relay
status: success | partial | failed | blocked
summary: |
  Brief summary of what was accomplished
artifacts:
  - path/to/file1.ts  # created or modified
  - path/to/file2.ts
decisions:
  - Key decision 1
  - Key decision 2
handoff_to: builder | reviewer | tester | architect | security  # optional
handoff_context: |
  Context the next agent needs to know
\`\`\`

This structured output helps the orchestrator track progress and pass context.`;

const ARCHITECT_FILE_PLAN_INSTRUCTIONS = `
## File Plan Format (REQUIRED for Architect)

As an architect, you MUST include a filePlan in your relay output when handing off to builders.
This enables parallel builder execution with proper dependency ordering:

\`\`\`yaml
# Agent Relay
status: success
summary: |
  Designed the feature architecture
filePlan:
  # Sub-phase 0: Types/Interfaces (no dependencies)
  - group: types
    subPhase: 0
    files:
      - path: src/types/todo.ts
        description: "Todo interface and enums"
      - path: src/types/api.ts
        description: "API request/response types"

  # Sub-phase 1: Core logic (depends on types)
  - group: models
    subPhase: 1
    files:
      - path: src/models/todo.ts
        description: "Todo CRUD operations"
      - path: src/db/schema.ts
        description: "Database schema"

  # Sub-phase 2: Routes (depends on models)
  - group: routes
    subPhase: 2
    files:
      - path: src/routes/todos.ts
        description: "Todo API endpoints"
      - path: src/middleware/validation.ts
        description: "Input validation"

handoff_to: builder
handoff_context: |
  Implementation spec and file plan ready
\`\`\`

**Key rules:**
- Files in the same subPhase can be built in PARALLEL (multiple builders)
- SubPhases execute SEQUENTIALLY (0 → 1 → 2)
- Group by logical component (types, models, routes, tests)
- Each file needs path and description
- Consider import dependencies when assigning subPhase`;

// ============================================================================
// Prompt Builder
// ============================================================================

/**
 * Build a complete agent prompt for inline orchestration
 */
export function buildAgentPrompt(options: AgentPromptOptions): AgentPrompt {
  const {
    agent,
    task,
    symbols,
    handoffContext,
    previousAgent,
    model,
    includeOutputFormat = true,
  } = options;

  const parts: string[] = [];

  // Role-specific prompt. Precedence:
  // 1. The role's 9.0 definition body (#shipped-agents) — the default roster of six
  // 2. Multi-paragraph persona from the .agent profile (agent.description) — every other agent
  // 3. One-line role summary from agents.yaml (agent.role) — fallback
  // 4. The builder's body — last resort
  const definitionBody = roleBodyFor(agent.name);
  const rolePrompt = definitionBody || agent.description || agent.role || roleBodyFor('builder') || `${agent.name} agent`;
  parts.push(rolePrompt);
  parts.push('');

  // Task section
  parts.push('---');
  parts.push('');
  parts.push('## Your Task');
  parts.push('');
  parts.push(task);
  parts.push('');

  // Symbols in scope
  if (symbols.length > 0) {
    parts.push('## Symbols in Scope');
    parts.push('');
    for (const symbol of symbols) {
      const type = getSymbolType(symbol);
      parts.push(`- \`${symbol}\` (${type})`);
    }
    parts.push('');
  }

  // Handoff context from previous agent
  if (handoffContext) {
    parts.push('## Context from Previous Agent');
    if (previousAgent) {
      parts.push(`*Handed off from ${previousAgent}:*`);
    }
    parts.push('');
    parts.push(handoffContext);
    parts.push('');
  }

  // Focus areas from agent definition
  if (agent.focus) {
    parts.push('## Focus Areas');
    parts.push('');
    if (agent.focus.reads && agent.focus.reads.length > 0) {
      parts.push(`**Read from:** ${agent.focus.reads.join(', ')}`);
    }
    if (agent.focus.writes && agent.focus.writes.length > 0) {
      parts.push(`**Write to:** ${agent.focus.writes.join(', ')}`);
    }
    parts.push('');
  }

  // Output format instructions
  if (includeOutputFormat) {
    // A definition body ends with the receipt form and says nothing follows END, so for those
    // roles the summary block goes before the form instead of at the end of the reply.
    parts.push(definitionBody
      ? OUTPUT_FORMAT_INSTRUCTIONS.replace(
          'end with a structured summary block:',
          'give a structured summary block, then the receipt form from your instructions as the last thing in your reply:',
        )
      : OUTPUT_FORMAT_INSTRUCTIONS);

    // Add file plan instructions for architects
    if (agent.name === 'architect') {
      parts.push(ARCHITECT_FILE_PLAN_INSTRUCTIONS);
    }
  }

  // Build the full prompt
  const prompt = parts.join('\n');

  // Determine suggested model
  const suggestedModel = model || floorModel(agent.name) || 'sonnet';

  // Build task description for Task tool
  const taskDescription = `${agent.name}: ${task.slice(0, 50)}${task.length > 50 ? '...' : ''}`;

  // Determine subagent type (maps to Task tool's subagent_type)
  const subagentType = agent.name === 'builder' ? 'general-purpose' : 'general-purpose';

  return {
    prompt,
    suggestedModel,
    taskDescription,
    subagentType,
  };
}

/**
 * Build prompts for multiple agents in a stage (for parallel execution)
 */
export function buildStagePrompts(
  agents: Array<{
    agent: AgentDefinition;
    task: string;
    dependsOn: string[];
  }>,
  symbols: string[],
  handoffContexts: Map<string, string>
): AgentPrompt[] {
  return agents.map(({ agent, task, dependsOn }) => {
    // Build handoff context from dependencies
    let handoffContext: string | undefined;
    let previousAgent: string | undefined;

    if (dependsOn.length > 0) {
      const contexts = dependsOn
        .map(dep => handoffContexts.get(dep))
        .filter(Boolean);
      if (contexts.length > 0) {
        handoffContext = contexts.join('\n\n---\n\n');
        previousAgent = dependsOn[dependsOn.length - 1];
      }
    }

    return buildAgentPrompt({
      agent,
      task,
      symbols,
      handoffContext,
      previousAgent,
    });
  });
}

/**
 * Parse relay output from agent response
 */
export function parseRelayOutput(response: string): RelayOutput | null {
  // Look for the YAML relay block
  const yamlMatch = response.match(/```yaml\s*\n# Agent Relay\n([\s\S]*?)```/);
  if (!yamlMatch) {
    // Try to extract basic info from response
    const success = !response.toLowerCase().includes('failed') &&
                    !response.toLowerCase().includes('error');
    return {
      status: success ? 'success' : 'partial',
      summary: response.slice(0, 200),
      artifacts: [],
      decisions: [],
    };
  }

  try {
    // Simple YAML parsing for the relay block
    const yamlContent = yamlMatch[1];
    const lines = yamlContent.split('\n');
    const result: RelayOutput = {
      status: 'success',
      summary: '',
      artifacts: [],
      decisions: [],
    };

    let currentKey = '';
    let inMultiline = false;

    for (const line of lines) {
      if (line.startsWith('status:')) {
        result.status = line.split(':')[1].trim() as RelayOutput['status'];
      } else if (line.startsWith('summary:')) {
        const value = line.split(':').slice(1).join(':').trim();
        if (value === '|') {
          currentKey = 'summary';
          inMultiline = true;
        } else {
          result.summary = value;
        }
      } else if (line.startsWith('artifacts:')) {
        currentKey = 'artifacts';
      } else if (line.startsWith('decisions:')) {
        currentKey = 'decisions';
      } else if (line.startsWith('handoff_to:')) {
        result.handoffTo = line.split(':')[1].trim();
      } else if (line.startsWith('handoff_context:')) {
        const value = line.split(':').slice(1).join(':').trim();
        if (value === '|') {
          currentKey = 'handoff_context';
          inMultiline = true;
        } else {
          result.handoffContext = value;
        }
      } else if (line.trim().startsWith('- ')) {
        const value = line.trim().substring(2).split('#')[0].trim();
        if (currentKey === 'artifacts') {
          result.artifacts.push(value);
        } else if (currentKey === 'decisions') {
          result.decisions.push(value);
        }
      } else if (inMultiline && line.startsWith('  ')) {
        if (currentKey === 'summary') {
          result.summary += (result.summary ? '\n' : '') + line.trim();
        } else if (currentKey === 'handoff_context') {
          result.handoffContext = (result.handoffContext || '') +
            (result.handoffContext ? '\n' : '') + line.trim();
        }
      } else {
        inMultiline = false;
      }
    }

    return result;
  } catch {
    return null;
  }
}

// ============================================================================
// Helper Functions
// ============================================================================

/**
 * Get symbol type from prefix
 */
function getSymbolType(symbol: string): string {
  const prefix = symbol.charAt(0);
  const types: Record<string, string> = {
    '@': 'feature',
    '#': 'component',
    '$': 'flow',
    '%': 'state',
    '^': 'gate',
    '!': 'signal',
    '?': 'idea',
    '&': 'integration',
    '~': 'deprecated',
  };
  return types[prefix] || 'unknown';
}

/**
 * Get the default model for an agent
 */
export function getDefaultModel(agentName: string): AgentModel {
  return floorModel(agentName) || 'sonnet';
}

/**
 * Get role prompt for an agent (used for reference)
 */
export function getRolePrompt(agentName: string): string | undefined {
  return roleBodyFor(agentName) ?? undefined;
}

/**
 * List available agent roles
 */
export function listAgentRoles(): string[] {
  return [...SHIPPED_ROLE_IDS];
}

/**
 * Parse file plan from YAML content
 * Handles the filePlan structure from architect relay output
 */
export function parseFilePlan(yamlContent: string): FilePlanGroup[] | undefined {
  const filePlan: FilePlanGroup[] = [];

  // Look for filePlan section
  const filePlanMatch = yamlContent.match(/filePlan:\s*\n([\s\S]*?)(?=\n[a-z_]+:|$)/);
  if (!filePlanMatch) {
    return undefined;
  }

  const filePlanContent = filePlanMatch[1];
  const lines = filePlanContent.split('\n');

  let currentGroup: FilePlanGroup | null = null;
  let inFiles = false;
  let currentFile: Partial<FileAssignment> = {};

  for (const line of lines) {
    const trimmed = line.trim();

    // Skip comments and empty lines
    if (!trimmed || trimmed.startsWith('#')) continue;

    // New group starts with "- group:"
    if (trimmed.startsWith('- group:')) {
      if (currentGroup) {
        filePlan.push(currentGroup);
      }
      currentGroup = {
        group: trimmed.split(':')[1].trim(),
        subPhase: 0,
        files: [],
      };
      inFiles = false;
      continue;
    }

    if (!currentGroup) continue;

    // Parse subPhase
    if (trimmed.startsWith('subPhase:')) {
      currentGroup.subPhase = parseInt(trimmed.split(':')[1].trim(), 10) || 0;
      continue;
    }

    // Start of files array
    if (trimmed === 'files:') {
      inFiles = true;
      continue;
    }

    if (inFiles) {
      // New file entry starts with "- path:"
      if (trimmed.startsWith('- path:')) {
        if (currentFile.path) {
          currentGroup.files.push({
            path: currentFile.path,
            description: currentFile.description || '',
          });
        }
        currentFile = {
          path: trimmed.split(':').slice(1).join(':').trim().replace(/^["']|["']$/g, ''),
        };
        continue;
      }

      // Description for current file
      if (trimmed.startsWith('description:')) {
        currentFile.description = trimmed.split(':').slice(1).join(':').trim().replace(/^["']|["']$/g, '');
        continue;
      }
    }
  }

  // Don't forget the last file and group
  if (currentFile.path && currentGroup) {
    currentGroup.files.push({
      path: currentFile.path,
      description: currentFile.description || '',
    });
  }
  if (currentGroup) {
    filePlan.push(currentGroup);
  }

  return filePlan.length > 0 ? filePlan : undefined;
}

/**
 * Parse relay output with file plan support
 */
export function parseRelayWithFilePlan(response: string): RelayOutput | null {
  const result = parseRelayOutput(response);
  if (!result) return null;

  // Try to parse file plan from the YAML content
  const yamlMatch = response.match(/```yaml\s*\n# Agent Relay\n([\s\S]*?)```/);
  if (yamlMatch) {
    const filePlan = parseFilePlan(yamlMatch[1]);
    if (filePlan) {
      result.filePlan = filePlan;
    }
  }

  return result;
}
