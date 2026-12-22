/**
 * Claude Agent Provider
 *
 * Implements AgentProvider for Claude via:
 * 1. Claude Agent SDK (when available)
 * 2. Anthropic API (fallback)
 *
 * Supports:
 * - Streaming responses
 * - Tool use (claude-tools.ts: paths confined to the working directory,
 *   run_command behind ^command-execution-consent, every command logged)
 * - MCP server integration
 * - Budget tracking
 */

import {
  AgentProvider,
  AgentModel,
  AgentMessage,
  SpawnOptions,
  TokenUsage,
  MODEL_PRICING, AGENT_MODELS, ModelPrice,
} from '../agent-provider.js';
import { AgentDefinition } from '../../commands/team/types.js';
import { TIER_MODEL_IDS } from '../../../../paradigm-mcp/src/utils/model-pricing.js';
import * as path from 'path';
import { CommandGate, CommandGateDeps, userConfigPath, userHomeDir } from './command-consent.js';
import { ToolContext, commandLogPathFor, executeTool, toolDefinitions } from './claude-tools.js';
import * as fs from 'fs';

// ============================================================================
// Types
// ============================================================================

interface AnthropicMessage {
  role: 'user' | 'assistant';
  content: string | ContentBlock[];
}

interface ContentBlock {
  type: 'text' | 'tool_use' | 'tool_result';
  text?: string;
  id?: string;
  name?: string;
  input?: Record<string, unknown>;
  tool_use_id?: string;
  content?: string;
}

interface AnthropicResponse {
  id: string;
  type: 'message';
  role: 'assistant';
  content: ContentBlock[];
  model: string;
  stop_reason: 'end_turn' | 'tool_use' | 'max_tokens' | 'stop_sequence';
  usage: {
    input_tokens: number;
    output_tokens: number;
  };
}

interface StreamEvent {
  type: string;
  index?: number;
  delta?: {
    type: string;
    text?: string;
    partial_json?: string;
  };
  content_block?: ContentBlock;
  message?: AnthropicResponse;
  usage?: {
    input_tokens: number;
    output_tokens: number;
  };
}

// ============================================================================
// Model Mapping
// ============================================================================

/** API id by tier: #model-pricing (paradigm-mcp utils/model-pricing.ts), the one table. */
const MODEL_IDS: Readonly<Record<AgentModel, string>> = TIER_MODEL_IDS;

// ============================================================================
// Run root check
// ============================================================================

/**
 * A run's working directory may not be the filesystem root, the user's home,
 * or any folder above home: the tools' confinement would then cover ~/.ssh,
 * shell rc files and ~/.paradigm. Returns a reason, or null when fine.
 */
export function unsafeRunRoot(workingDirectory: string, home: string): string | null {
  let root: string;
  let realHome: string;
  try {
    root = fs.realpathSync.native(workingDirectory);
  } catch {
    return `Working directory ${workingDirectory} does not exist.`;
  }
  try {
    realHome = fs.realpathSync.native(home);
  } catch {
    realHome = path.resolve(home);
  }
  if (path.parse(root).root === root) {
    return `Refusing to run an agent with the filesystem root (${root}) as its working directory.`;
  }
  const rel = path.relative(root, realHome);
  if (rel === '' || !(rel === '..' || rel.startsWith(`..${path.sep}`) || path.isAbsolute(rel))) {
    return `Refusing to run an agent with your home folder, or a folder above it (${root}), as its working directory. Run it from a project folder.`;
  }
  return null;
}

/**
 * Absolute paths write_file never touches: ~/.paradigm, ~/.claude, the command
 * log, and the consent config's real location (it may be a symlink elsewhere).
 */
export function deniedWritesFor(home: string, commandLogPath: string, configPath?: string): string[] {
  const denied = [path.join(home, '.paradigm'), path.join(home, '.claude'), commandLogPath];
  try {
    denied.push(fs.realpathSync.native(configPath ?? userConfigPath(home)));
  } catch {
    // No config yet.
  }
  return denied;
}

// ============================================================================
// Claude Provider
// ============================================================================

export class ClaudeAgentProvider implements AgentProvider {
  readonly name = 'claude';

  private apiKey: string | null = null;
  private baseUrl = 'https://api.anthropic.com/v1';

  /** @param consentDeps test seam for ^command-execution-consent (config path, prompt, TTY). */
  constructor(private readonly consentDeps: CommandGateDeps = {}) {
    this.apiKey = process.env.ANTHROPIC_API_KEY || null;
  }

  listModels(): AgentModel[] {
    return [...AGENT_MODELS];
  }

  supportsParallel(): boolean {
    return true;
  }

  supportsMcp(): boolean {
    return true;
  }

  getTokenCost(model: AgentModel): ModelPrice {
    return MODEL_PRICING[model];
  }

  async isAvailable(): Promise<boolean> {
    return !!this.apiKey;
  }

  /**
   * Spawn an agent and return streaming messages
   */
  async *spawn(
    agent: AgentDefinition,
    options: SpawnOptions
  ): AsyncIterable<AgentMessage> {
    if (!this.apiKey) {
      yield {
        type: 'error',
        content: 'ANTHROPIC_API_KEY not set',
        timestamp: new Date().toISOString(),
      };
      return;
    }

    const model = options.model || 'sonnet';
    const modelId = MODEL_IDS[model];

    // Build system prompt
    const systemPrompt = this.buildSystemPrompt(agent, options);

    // Tools: paths confined to the working directory; run_command behind
    // ^command-execution-consent. One gate per run so the answer to the
    // consent question applies to the rest of the run.
    const workingDirectory = options.workingDirectory || process.cwd();
    const home = this.consentDeps.homeDir ?? userHomeDir();
    const rootProblem = unsafeRunRoot(workingDirectory, home);
    if (rootProblem) {
      yield { type: 'error', content: rootProblem, timestamp: new Date().toISOString() };
      return;
    }
    const gate = new CommandGate(options.commandPolicy, { ...this.consentDeps, workingDirectory });
    const commandLogPath = commandLogPathFor(workingDirectory, home);
    const toolCtx: ToolContext = {
      workingDirectory,
      gate,
      // Snapshot: a setting flipped to true mid-run must not enable it.
      commandsOffered: gate.isOffered(),
      commandLogPath,
      agent: agent.name,
      timeout: options.timeout,
      mcpServerPath: options.mcpServerPath,
      deniedWrites: deniedWritesFor(home, commandLogPath, this.consentDeps.configPath),
      reviewWrites: new Set<string>(),
    };

    // Track conversation
    const messages: AnthropicMessage[] = [
      { role: 'user', content: options.task },
    ];

    // Token tracking
    let totalUsage: TokenUsage = { input: 0, output: 0, total: 0 };

    // Conversation loop
    let continueLoop = true;
    let loopCount = 0;
    const maxLoops = 50; // Safety limit

    while (continueLoop && loopCount < maxLoops) {
      loopCount++;

      try {
        // Make streaming API call
        const response = await this.streamRequest(modelId, systemPrompt, messages, options, toolCtx);

        // Process stream
        let assistantContent: ContentBlock[] = [];
        let currentToolUse: { id: string; name: string; input: string } | null = null;

        for await (const event of response) {
          if (event.type === 'content_block_start' && event.content_block) {
            if (event.content_block.type === 'tool_use') {
              currentToolUse = {
                id: event.content_block.id || '',
                name: event.content_block.name || '',
                input: '',
              };
            }
          } else if (event.type === 'content_block_delta' && event.delta) {
            if (event.delta.type === 'text_delta' && event.delta.text) {
              yield {
                type: 'text',
                content: event.delta.text,
                timestamp: new Date().toISOString(),
              };
            } else if (event.delta.type === 'input_json_delta' && currentToolUse) {
              currentToolUse.input += event.delta.partial_json || '';
            }
          } else if (event.type === 'content_block_stop') {
            if (currentToolUse) {
              // Tool use complete
              const toolInput = JSON.parse(currentToolUse.input || '{}');
              assistantContent.push({
                type: 'tool_use',
                id: currentToolUse.id,
                name: currentToolUse.name,
                input: toolInput,
              });

              yield {
                type: 'tool_use',
                content: `Using tool: ${currentToolUse.name}`,
                toolName: currentToolUse.name,
                toolInput: toolInput,
                timestamp: new Date().toISOString(),
              };

              currentToolUse = null;
            }
          } else if (event.type === 'message_delta' && event.usage) {
            totalUsage.input += event.usage.input_tokens || 0;
            totalUsage.output += event.usage.output_tokens || 0;
            totalUsage.total = totalUsage.input + totalUsage.output;
          } else if (event.type === 'message_stop') {
            // Check if we need to continue for tool results
            const hasToolUse = assistantContent.some((c) => c.type === 'tool_use');

            if (hasToolUse) {
              // Add assistant message with tool uses
              messages.push({
                role: 'assistant',
                content: assistantContent,
              });

              // Execute tools and add results
              const toolResults = await this.executeTools(assistantContent, toolCtx);
              messages.push({
                role: 'user',
                content: toolResults,
              });

              // Yield tool results
              for (const result of toolResults) {
                if (result.type === 'tool_result') {
                  yield {
                    type: 'tool_result',
                    content: typeof result.content === 'string' ? result.content : JSON.stringify(result.content),
                    toolName: result.tool_use_id,
                    toolResult: result.content,
                    timestamp: new Date().toISOString(),
                  };
                }
              }

              // Continue loop for next response
              assistantContent = [];
            } else {
              // No tool use, conversation complete
              continueLoop = false;
            }
          }
        }

        // Budget check
        if (options.budget?.maxTokens && totalUsage.total > options.budget.maxTokens) {
          yield {
            type: 'error',
            content: `Token budget exceeded: ${totalUsage.total} > ${options.budget.maxTokens}`,
            usage: totalUsage,
            timestamp: new Date().toISOString(),
          };
          continueLoop = false;
        }
      } catch (error) {
        yield {
          type: 'error',
          content: error instanceof Error ? error.message : String(error),
          timestamp: new Date().toISOString(),
        };
        continueLoop = false;
      }
    }

    // Final message. Allowed-but-sensitive writes (#write-guard) are listed
    // for the user to review.
    const reviewWrites = [...(toolCtx.reviewWrites ?? [])];
    yield {
      type: 'done',
      content: reviewWrites.length > 0
        ? `Agent completed. Review these writes: ${reviewWrites.join(', ')}`
        : 'Agent completed',
      ...(reviewWrites.length > 0 ? { reviewWrites } : {}),
      usage: totalUsage,
      timestamp: new Date().toISOString(),
    };
  }

  // ==========================================================================
  // Private Methods
  // ==========================================================================

  private buildSystemPrompt(agent: AgentDefinition, options: SpawnOptions): string {
    const parts: string[] = [];

    // Role-specific context
    parts.push(options.context.systemPrompt);

    // Agent role
    parts.push(`\n## Your Role: ${agent.name.toUpperCase()}\n`);
    parts.push(agent.role);

    // Focus areas
    if (agent.focus) {
      parts.push('\n### Focus Areas\n');
      if (agent.focus.reads.length > 0) {
        parts.push(`**Read**: ${agent.focus.reads.join(', ')}`);
      }
      if (agent.focus.writes.length > 0) {
        parts.push(`**Write**: ${agent.focus.writes.join(', ')}`);
      }
    }

    // Handoff context
    if (options.context.handoffContext) {
      parts.push('\n### Context from Previous Agent\n');
      parts.push(options.context.handoffContext);
    }

    // Symbols in scope
    if (options.context.symbols.length > 0) {
      parts.push('\n### Symbols in Scope\n');
      parts.push(options.context.symbols.join(', '));
    }

    return parts.join('\n');
  }

  private async *streamRequest(
    model: string,
    system: string,
    messages: AnthropicMessage[],
    options: SpawnOptions,
    toolCtx: ToolContext
  ): AsyncIterable<StreamEvent> {
    const response = await fetch(`${this.baseUrl}/messages`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': this.apiKey!,
        'anthropic-version': '2023-06-01',
      },
      body: JSON.stringify({
        model,
        max_tokens: options.budget?.maxTokens || 4096,
        system,
        messages,
        stream: true,
        // Rebuilt every request: a "no" to the consent question removes
        // run_command from the next turn.
        tools: toolDefinitions(toolCtx),
      }),
    });

    if (!response.ok) {
      const error = await response.text();
      throw new Error(`API error: ${response.status} - ${error}`);
    }

    if (!response.body) {
      throw new Error('No response body');
    }

    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';

    while (true) {
      const { done, value } = await reader.read();
      if (done) break;

      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split('\n');
      buffer = lines.pop() || '';

      for (const line of lines) {
        if (line.startsWith('data: ')) {
          const data = line.slice(6).trim();
          if (data && data !== '[DONE]') {
            try {
              yield JSON.parse(data) as StreamEvent;
            } catch {
              // Ignore parse errors
            }
          }
        }
      }
    }
  }

  private async executeTools(
    content: ContentBlock[],
    toolCtx: ToolContext
  ): Promise<ContentBlock[]> {
    const results: ContentBlock[] = [];

    for (const block of content) {
      if (block.type === 'tool_use' && block.id && block.name) {
        let result: string;

        try {
          result = await executeTool(block.name, block.input || {}, toolCtx);
        } catch (error) {
          result = `Error: ${error instanceof Error ? error.message : String(error)}`;
        }

        results.push({
          type: 'tool_result',
          tool_use_id: block.id,
          content: result,
        });
      }
    }

    return results;
  }
}
