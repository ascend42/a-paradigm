/**
 * Agent Notebook MCP Tools
 *
 * Tools:
 *   paradigm_notebook_search  — search by concept, tag, symbol
 *   paradigm_notebook_add     — create a new entry
 *
 * 9.0: `paradigm_notebook_promote` (a lore entry copied into a notebook with
 * no validation and no ruling) is removed. A note is written by
 * `paradigm_notebook_add`, or by the gated class promotion.
 */

import type { ProjectContext } from '../utils/index-loader.js';
import { labelProvenance } from '../utils/provenance.js';
import { sanitizeForPrompt } from '../utils/agent-loader.js';
import {
  loadExternalNotebookEntries,
  rankedNotebookEntries,
} from '../utils/notebook-loader.js';
import { NOT_HANDED_OVER, NoteWriteError, validateTrigger, writeNote } from '../utils/note-triggers.js';
import { proposeNoteStanding } from '../utils/upkeep.js';
import { log } from '../utils/mcp-logger.js';
import { listProjectFiles } from '../utils/project-files.js';
import type { NotebookEntry } from '../types/notebooks.js';

/** The longest `context` an `include_external` result carries. */
const EXTERNAL_CONTEXT_MAX_CHARS = 200;

/**
 * Get list of notebook tools
 */
export function getNotebookToolsList() {
  return [
    {
      name: 'paradigm_notebook_search',
      description:
        'Search agent notebook entries by concept, tag, or keyword. Results are ranked by provenance (founder, earned, seeded); external study-hall candidates are left out unless include_external is true. ~150 tokens.',
      inputSchema: {
        type: 'object',
        properties: {
          agentId: {
            type: 'string',
            description: 'Agent ID to search notebooks for (e.g., "architect", "builder")',
          },
          query: {
            type: 'string',
            description: 'Search query — matches concepts, tags, context, and snippet content',
          },
          concepts: {
            type: 'array',
            items: { type: 'string' },
            description: 'Filter by concept tags (e.g., ["auth", "middleware"])',
          },
          tags: {
            type: 'array',
            items: { type: 'string' },
            description: 'Filter by classification tags',
          },
          response_format: {
            type: 'string',
            enum: ['concise', 'detailed'],
            description: 'Response detail level (default: "detailed")',
          },
          include_external: {
            type: 'boolean',
            description: 'Also list external (un-promoted study-hall) entries, apart from the results and labelled. They are not vetted knowledge. Default: false',
          },
        },
        required: ['agentId'],
      },
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
      },
    },
    {
      name: 'paradigm_notebook_add',
      description:
        'Add a note to an agent\'s notebook. Give it a trigger to have it handed to that agent at the right moment: a file glob, a symbol, a medium or a work situation. Every trigger item is checked against this repository; the answer says what each matched, and a trigger that matches nothing is refused and nothing is written. Without a trigger the note is only found by search. ~150 tokens.',
      inputSchema: {
        type: 'object',
        properties: {
          agentId: {
            type: 'string',
            description: 'Agent ID to add notebook entry for',
          },
          context: {
            type: 'string',
            description: 'When the note applies, in one line the agent can judge (120 characters or less when the note has a trigger). Not the trigger: the trigger is matched by the machine, this line is read by the agent.',
          },
          trigger: {
            type: 'array',
            items: { type: 'string' },
            description: 'When to hand the note over, any of: "file:<glob from the repo root>" (e.g. file:packages/api/src/**/*.ts), "symbol:<#component or $flow>", "medium:<program|record|file|rendered|message|document|access>", "situation:<release|dependency-change|schema-change|new-way-in|test-prune|migration, or a recorded case $flow/case-id>". file and symbol notes arrive with the first read of a matching file; medium and situation notes when the agent starts.',
          },
          snippet: {
            type: 'string',
            description: 'The reusable code/knowledge snippet',
          },
          concepts: {
            type: 'array',
            items: { type: 'string' },
            description: 'Concept tags for retrieval (e.g., ["auth", "jwt", "middleware"])',
          },
          tags: {
            type: 'array',
            items: { type: 'string' },
            description: 'Classification tags',
          },
          confidence: {
            type: 'number',
            description: 'Confidence score 0.0-1.0 (default: 0.7)',
          },
          scope: {
            type: 'string',
            enum: ['global', 'project'],
            description: 'Where to store: global travels across projects (default: "global")',
          },
          parentId: {
            type: 'string',
            description: 'Optional: ID of the parent notebook entry this was derived from (soft provenance, no validation)',
          },
          lineageType: {
            type: 'string',
            enum: ['fix', 'derive', 'capture', 'promote'],
            description: 'Optional: relationship to parent — fix (corrects parent), derive (modified from parent), capture (new observation), promote (promoted from lower confidence)',
          },
        },
        required: ['agentId', 'context', 'snippet', 'concepts'],
      },
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
      },
    },
  ];
}

/**
 * Handle notebook tool calls
 */
export async function handleNotebookTool(
  name: string,
  args: Record<string, unknown>,
  ctx: ProjectContext
): Promise<{ text: string; handled: boolean }> {
  switch (name) {
    case 'paradigm_notebook_search': {
      const agentId = args.agentId as string;
      const query = args.query as string | undefined;
      const concepts = args.concepts as string[] | undefined;
      const tags = args.tags as string[] | undefined;
      const responseFormat = args.response_format as string | undefined;

      const concise = responseFormat === 'concise';
      // External dropped, ranked by provenance tier. A lookup: nothing is written.
      const entries = rankedNotebookEntries(agentId, ctx.rootDir, { query, concepts, tags });

      // External entries only on an explicit request, apart from the results and labelled.
      const externalField = args.include_external === true
        ? {
          external: loadExternalNotebookEntries(agentId, ctx.rootDir).map(e => labelProvenance({
            id: e.id,
            // Unvetted text from outside the project: marker lines removed, one short excerpt.
            context: sanitizeForPrompt(String(e.context ?? '').slice(0, 2000), { maxLength: EXTERNAL_CONTEXT_MAX_CHARS }),
            concepts: e.concepts,
            trust: 'external',
            note: 'Un-promoted study-hall candidate. Not vetted; never placed in agent prompts.',
          }, e)),
        }
        : {};

      if (concise) {
        return {
          handled: true,
          text: JSON.stringify({
            agentId,
            count: entries.length,
            entries: entries.map(e => labelProvenance({
              id: e.id,
              context: e.context,
              concepts: e.concepts,
            }, e)),
            ...externalField,
          }, null, 2),
        };
      }

      return {
        handled: true,
        text: JSON.stringify({
          agentId,
          count: entries.length,
          entries: entries.map(e => labelProvenance({
            id: e.id,
            context: e.context,
            snippet: String(e.snippet ?? '').length > 500 ? String(e.snippet).slice(0, 500) + '...' : String(e.snippet ?? ''),
            concepts: e.concepts,
            tags: e.tags,
            provenance: e.provenance,
          }, e)),
          ...externalField,
        }, null, 2),
      };
    }

    case 'paradigm_notebook_add': {
      const agentId = args.agentId as string;
      const context = args.context as string;
      const snippet = args.snippet as string;
      const concepts = (args.concepts as string[]) || [];
      const tags = (args.tags as string[]) || [];
      const confidence = (args.confidence as number) ?? 0.7;
      const scope = (args.scope as 'global' | 'project') || (ctx.rootDir ? 'project' : 'global');
      const parentId = args.parentId as string | undefined;
      const lineageType = args.lineageType as NotebookEntry['lineageType'] | undefined;

      const publishableArg = args.publishable as boolean | undefined;
      const scopeArg = args.scope as NotebookEntry['scope'] | undefined;

      // WHO MAY GIVE A NOTE STANDING (review H6). A note in the user home is delivered in every
      // project, and a note with a trigger is handed to agents by the hooks. Through this tool
      // the caller is a model, and the text may have come from anywhere, so neither is granted
      // here: a note asked for with `scope: global` or with ANY trigger is stored UNTRIGGERED in
      // the PROJECT home (found by search, never pushed) and one proposal is queued for a person
      // to rule on at a terminal (`paradigm upkeep`). The trigger is still checked, so a
      // proposal never carries one that matches nothing. Only a person at a terminal
      // (`paradigm notebook add`, `paradigm teach`, `paradigm upkeep`) writes a triggered or
      // user-home note directly.
      const askedTrigger = args.trigger !== undefined && args.trigger !== null && !(Array.isArray(args.trigger) && args.trigger.length === 0);
      const askedGlobal = scope === 'global';
      const held = askedTrigger || askedGlobal;
      const env = { rootDir: ctx.rootDir, index: ctx.index, files: askedTrigger ? listProjectFiles(ctx.rootDir).files : [] };
      let proposedTrigger: string[] = [];
      let triggerLines: string[] = [];
      if (askedTrigger) {
        const report = validateTrigger(args.trigger, { ...env, userHome: askedGlobal });
        triggerLines = report.report.map((r) => `${r.ok ? 'ok     ' : 'refused'} ${r.kind}:${r.value}  ${r.says}`);
        if (!report.ok) {
          return {
            handled: true,
            text: JSON.stringify({ action: 'notebook_add', written: false, error: 'the note was not written', trigger: triggerLines }, null, 2),
          };
        }
        proposedTrigger = report.report.map((r) => `${r.kind}:${r.value}`);
      }

      // The one writer (#note-triggers). Through this tool: never a trigger, never the user home.
      let result: ReturnType<typeof writeNote>;
      try {
        result = writeNote({
          agentId,
          context,
          snippet,
          provenance: { source: 'manual', createdBy: agentId },
          confidence,
          concepts,
          tags,
          scope: 'project',
          // `scope` doubles as the home argument (global | project); only a publish scope is stored as one.
          ...(scopeArg === 'generalizable' || scopeArg === 'project-specific' || scopeArg === 'platform-specific' ? { publishScope: scopeArg } : {}),
          ...(publishableArg !== undefined ? { publishable: publishableArg } : {}),
          ...(parentId ? { parentId } : {}),
          ...(lineageType ? { lineageType } : {}),
        }, env);
      } catch (err) {
        if (!(err instanceof NoteWriteError)) throw err;
        return {
          handled: true,
          text: JSON.stringify({ action: 'notebook_add', written: false, error: err.message, trigger: err.lines }, null, 2),
        };
      }

      let proposal: string | null = null;
      if (held) {
        try {
          proposal = proposeNoteStanding(ctx.rootDir, {
            agent: agentId, note: result.entry.id, scope: askedGlobal ? 'global' : 'project', trigger: proposedTrigger,
          }).id;
        } catch (err) {
          log.component('#notebooks').warn('Could not queue the proposal for a new note', { error: (err as Error).message });
        }
      }
      const asked = [askedGlobal ? 'the user home (every project)' : null, askedTrigger ? 'a trigger (delivery to agents)' : null].filter(Boolean).join(' and ');

      return {
        handled: true,
        text: JSON.stringify({
          action: 'notebook_add',
          id: result.entry.id,
          agentId,
          scope: 'project',
          filePath: result.filePath,
          concepts: result.entry.concepts,
          // result.lines ends with NOT_HANDED_OVER for an agent off the default roster; the held path keeps that line too.
          trigger: held ? [...triggerLines, 'untriggered: the note is found by search and is never pushed.', ...result.lines.filter((l) => l === NOT_HANDED_OVER)] : result.lines,
          ...(held ? {
            held: true,
            asked: { scope: askedGlobal ? 'global' : 'project', trigger: proposedTrigger },
            notice: `You asked for ${asked}. A tool call cannot grant that: the note was stored in this project with NO trigger, so it is found by search and is not delivered to any agent. ` +
              (proposal
                ? `Proposal ${proposal} is queued. A person accepts or dismisses it at a terminal: paradigm upkeep`
                : 'The proposal could not be queued. A person can add the trigger at a terminal: paradigm upkeep, or paradigm notebook add'),
            ...(proposal ? { proposal } : {}),
          } : {}),
          ...(parentId ? { parentId } : {}),
          ...(lineageType ? { lineageType } : {}),
        }, null, 2),
      };
    }

    default:
      return { handled: false, text: '' };
  }
}
