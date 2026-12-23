/**
 * Ambient MCP tools: the event stream and composed agent context.
 *
 * Tools:
 * - paradigm_ambient_events: query the event stream
 * - paradigm_context_compose: compose an agent's profile and recent decisions
 *
 * Paradigm 9.0 (spec F6) removed the rest of this family with the 8.x learning
 * machinery: nominations and debates (`nominations`, `engage`), attention
 * tuning (`learn`), the health metrics (`health`), automatic promotion
 * (`promote`) and the postflight learning pass (`learn_postflight`). A note
 * reaches an agent through its trigger (#note-index), its use is recorded by
 * receipt ingest (#note-use), and a journal entry becomes a note only under a
 * person's ruling (#gated-promotion). Existing nominations, debates and
 * verdict files are left where they are; nothing here reads them.
 */

import type { ProjectContext } from '../utils/index-loader.js';
import { queryEvents } from '../utils/event-stream.js';
import { buildProfileEnrichment, loadAgentProfile, sanitizeForPrompt } from '../utils/agent-loader.js';
import { loadDecisions } from '../utils/decision-loader.js';
import type { EventType, EventSource } from '../types/ambient.js';
import { provenancePromptTag } from '../utils/provenance.js';

export function getAmbientToolsList() {
  return [
    {
      name: 'paradigm_ambient_events',
      description: 'Query the ambient event stream — recent tool calls, file edits, gate checks, and other project activity. Filters by type, source, symbol, agent, time window. ~200 tokens.',
      inputSchema: {
        type: 'object' as const,
        properties: {
          type: { type: 'string', description: 'Event type filter (e.g., "file-modified", "gate-checked", "decision-made")' },
          source: { type: 'string', description: 'Event source filter (e.g., "mcp-tool-call", "post-write-hook")' },
          symbol: { type: 'string', description: 'Filter events referencing this symbol' },
          agent: { type: 'string', description: 'Filter events from this agent' },
          since: { type: 'string', description: 'Relative time filter (e.g., "1h", "30m", "2d") or ISO timestamp' },
          limit: { type: 'number', description: 'Max events to return (default: 50)' },
        },
      },
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
      },
    },
    {
      name: 'paradigm_context_compose',
      description: 'Compose agent session context: profile enrichment + recent team decisions. Returns a markdown context block for prompt injection. Notes are not part of it: a note reaches an agent through its trigger. ~300 tokens.',
      inputSchema: {
        type: 'object' as const,
        properties: {
          agent: { type: 'string', description: 'Agent ID to compose context for' },
          symbols: { type: 'array', items: { type: 'string' }, description: 'Relevant symbols for expertise filtering' },
          include_decisions: { type: 'boolean', description: 'Include recent team decisions (default: true)' },
          max_decisions: { type: 'number', description: 'Max decisions to include (default: 5)' },
        },
        required: ['agent'],
      },
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
      },
    },
  ];
}

/**
 * Parse a relative time string like "1h", "30m", "2d" into an ISO timestamp.
 */
function parseRelativeTime(since: string): string {
  const now = Date.now();
  const match = since.match(/^(\d+)(m|h|d)$/);
  if (match) {
    const value = parseInt(match[1], 10);
    const unit = match[2];
    const ms = unit === 'm' ? value * 60000 : unit === 'h' ? value * 3600000 : value * 86400000;
    return new Date(now - ms).toISOString();
  }
  // Assume it's already an ISO timestamp
  return since;
}

export async function handleAmbientTool(
  name: string,
  args: Record<string, unknown>,
  ctx: ProjectContext
): Promise<{ text: string; handled: boolean }> {
  const json = (data: unknown) => JSON.stringify(data, null, 2);

  switch (name) {
    case 'paradigm_ambient_events': {
      const since = args.since ? parseRelativeTime(args.since as string) : undefined;
      const limit = (args.limit as number) || 50;

      const events = queryEvents(ctx.rootDir, {
        type: args.type as EventType | undefined,
        source: args.source as EventSource | undefined,
        symbol: args.symbol as string | undefined,
        agent: args.agent as string | undefined,
        since,
        limit,
      });

      return {
        text: json({
          count: events.length,
          events: events.map(e => ({
            id: e.id,
            type: e.type,
            source: e.source,
            timestamp: e.timestamp,
            path: e.path,
            symbols: e.symbols,
            context: e.context,
            agent: e.agent,
            tool: e.tool,
            severity: e.severity,
          })),
        }),
        handled: true,
      };
    }

    case 'paradigm_context_compose': {
      const agentId = args.agent as string;
      const symbols = (args.symbols as string[]) || [];
      const includeDecisions = args.include_decisions !== false;
      const maxDecisions = (args.max_decisions as number) || 5;

      const profile = loadAgentProfile(ctx.rootDir, agentId);
      if (!profile) {
        return {
          text: json({ error: `Agent profile not found: ${agentId}` }),
          handled: true,
        };
      }

      const parts: string[] = [];

      // 1. Profile enrichment
      const enrichment = buildProfileEnrichment(profile, symbols);
      if (enrichment.trim()) {
        parts.push(enrichment);
      }

      // 2. Recent team decisions
      if (includeDecisions) {
        const decisions = loadDecisions(ctx.rootDir, {
          status: 'active',
          limit: maxDecisions,
        });
        if (decisions.length > 0) {
          parts.push('## Recent Team Decisions');
          for (const d of decisions) {
            parts.push(`- ${provenancePromptTag(d)}**${sanitizeForPrompt(String(d.title ?? ''), { maxLength: 200 })}**: ${sanitizeForPrompt(String(d.decision ?? ''), { maxLength: 150 })}`);
          }
          parts.push('');
        }
      }

      return {
        text: json({
          agent: agentId,
          context: parts.join('\n'),
          sections_included: {
            profile: true,
            decisions: includeDecisions,
          },
        }),
        handled: true,
      };
    }

    default:
      return { text: `Unknown ambient tool: ${name}`, handled: false };
  }
}
