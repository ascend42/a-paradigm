/**
 * Agent Identity MCP Tools — query and manage persistent agent profiles
 *
 * Tools:
 * - paradigm_agent_list: the roster's agents, each as its 9.0 view (#agent-view)
 * - paradigm_agent_get: one agent's 9.0 view, permissions and integrity
 * (paradigm_agent_expertise was removed in 9.0: nothing scores an agent per symbol.)
 */

import type { ProjectContext } from '../utils/index-loader.js';
import {
  loadAllAgentProfiles,
  resolveAgent,
  agentProfileFile,
  verifyIntegrity,
  loadProjectRoster,
  saveProjectRoster,
  listUnbenchedAgentIds,
} from '../utils/agent-loader.js';
import { loadAllAgentStates } from '../utils/agent-state.js';
import { agentView } from '../utils/agent-view.js';

/**
 * Get list of agent identity tools with safety annotations
 */
export function getAgentToolsList() {
  return [
    {
      name: 'paradigm_agent_list',
      description:
        'List the agents on this project\'s roster. For each: purpose, judges, observe, writes, tier and model, roster or bench, and where its .agent file lives. An 8.x profile is listed with shape "8.x" and `paradigm migrate` as the next step. ~150 tokens.',
      inputSchema: {
        type: 'object',
        properties: {
          scope: {
            type: 'string',
            enum: ['all', 'global', 'project'],
            description: 'Filter by scope (default: all)',
          },
        },
      },
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
      },
    },
    {
      name: 'paradigm_agent_get',
      description:
        'Get one agent\'s 9.0 definition: purpose, judges, observe, writes, tier and model, tools, roster or bench, where its .agent file lives, permissions and integrity. An 8.x profile returns shape "8.x" and `paradigm migrate` as the next step. ~200 tokens.',
      inputSchema: {
        type: 'object',
        properties: {
          id: {
            type: 'string',
            description: 'Agent ID or nickname (e.g., "architect", "Apex", "Jinx")',
          },
        },
        required: ['id'],
      },
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
      },
    },
    {
      name: 'paradigm_agent_bench',
      description:
        'Bench an agent: take it off this project\'s roster, so orchestration does not dispatch it. ~50 tokens.',
      inputSchema: {
        type: 'object',
        properties: {
          id: {
            type: 'string',
            description: 'Agent ID to bench (e.g., "architect")',
          },
        },
        required: ['id'],
      },
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
      },
    },
    {
      name: 'paradigm_agent_activate',
      description:
        'Activate a benched agent: put it back on this project\'s roster. ~50 tokens.',
      inputSchema: {
        type: 'object',
        properties: {
          id: {
            type: 'string',
            description: 'Agent ID to activate (e.g., "architect")',
          },
        },
        required: ['id'],
      },
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
      },
    },
  ];
}

/**
 * Handle agent identity tool calls
 */
export async function handleAgentTool(
  name: string,
  args: Record<string, unknown>,
  ctx: ProjectContext
): Promise<{ text: string; handled: boolean }> {
  switch (name) {
    case 'paradigm_agent_list': {
      const profiles = loadAllAgentProfiles(ctx.rootDir);
      const roster = loadProjectRoster(ctx.rootDir);

      if (profiles.length === 0) {
        return {
          handled: true,
          text: JSON.stringify({
            count: 0,
            agents: [],
            note: 'No .agent profiles found. Create one with `paradigm agent create <id> --global` or via paradigm_agent_create.',
          }, null, 2),
        };
      }

      const activeProfiles = roster ? profiles.filter(p => roster.includes(p.id)) : profiles;
      const inactiveCount = roster ? profiles.length - activeProfiles.length : 0;

      // Load agent states for project context
      const allStates = loadAllAgentStates(ctx.rootDir);
      const stateMap = new Map(allStates.map(s => [s.id, s]));

      return {
        handled: true,
        text: JSON.stringify({
          count: activeProfiles.length,
          totalAvailable: profiles.length,
          ...(roster ? { rosterActive: true, inactiveCount } : { rosterActive: false }),
          agents: activeProfiles.map(p => {
            const state = stateMap.get(p.id);
            return {
              ...agentView(p, { roster, ...agentProfileFile(ctx.rootDir, p.id) }),
              ...(state ? {
                lastSession: state.lastSession?.summary?.slice(0, 100),
                lastSessionAge: state.lastSession?.date,
                pendingWork: state.pendingWork?.length || 0,
                sessionsOnProject: state.sessionsOnProject || 0,
              } : {}),
            };
          }),
        }, null, 2),
      };
    }

    case 'paradigm_agent_get': {
      const id = args.id as string;
      const profile = resolveAgent(ctx.rootDir, id);

      if (!profile) {
        // Check if it's a partial nickname match
        const allProfiles = loadAllAgentProfiles(ctx.rootDir);
        const lower = id.toLowerCase();
        const fuzzy = allProfiles.filter(p =>
          p.nickname?.toLowerCase().includes(lower) || p.id.includes(lower)
        );
        return {
          handled: true,
          text: JSON.stringify({
            error: `Agent "${id}" not found by ID or nickname`,
            ...(fuzzy.length > 0 ? {
              didYouMean: fuzzy.map(p => ({ id: p.id, nickname: p.nickname })),
            } : {
              suggestion: `Create with \`paradigm agent create ${id} --global\``,
            }),
          }, null, 2),
        };
      }

      const integrityStatus = verifyIntegrity(profile);

      return {
        handled: true,
        text: JSON.stringify({
          ...agentView(profile, { roster: loadProjectRoster(ctx.rootDir), ...agentProfileFile(ctx.rootDir, profile.id) }),
          ...(profile.permissions ? { permissions: profile.permissions } : {}),
          integrity: integrityStatus,
        }, null, 2),
      };
    }

    case 'paradigm_agent_bench': {
      const benchInput = args.id as string;
      const benchProfile = resolveAgent(ctx.rootDir, benchInput);
      if (!benchProfile) {
        return {
          handled: true,
          text: JSON.stringify({ error: `Agent "${benchInput}" not found` }, null, 2),
        };
      }

      // Use the canonical agent ID (not the nickname)
      const benchId = benchProfile.id;

      // Remove from project roster (roster-scoped, not global)
      let currentRoster = loadProjectRoster(ctx.rootDir);
      if (currentRoster) {
        currentRoster = currentRoster.filter(id => id !== benchId);
      } else {
        // No roster yet: create one with every agent the project dispatches now (benched home profiles are not among them) MINUS this one
        currentRoster = listUnbenchedAgentIds(ctx.rootDir).filter(id => id !== benchId);
      }
      saveProjectRoster(ctx.rootDir, currentRoster);

      return {
        handled: true,
        text: JSON.stringify({
          id: benchId,
          ...(benchProfile.nickname ? { nickname: benchProfile.nickname } : {}),
          removedFromRoster: true,
          rosterCount: currentRoster.length,
          note: `${benchProfile.nickname || benchId} (${benchId}) removed from this project's roster. Still available globally.`,
        }, null, 2),
      };
    }

    case 'paradigm_agent_activate': {
      const activateInput = args.id as string;
      const activateProfile = resolveAgent(ctx.rootDir, activateInput);
      if (!activateProfile) {
        return {
          handled: true,
          text: JSON.stringify({ error: `Agent "${activateInput}" not found` }, null, 2),
        };
      }

      // Use the canonical agent ID (not the nickname)
      const activateId = activateProfile.id;

      // Add to project roster
      let activateRoster = loadProjectRoster(ctx.rootDir);
      if (activateRoster) {
        if (!activateRoster.includes(activateId)) {
          activateRoster.push(activateId);
          saveProjectRoster(ctx.rootDir, activateRoster);
        }
      } else if (activateProfile.benched === true) {
        // No roster and a profile marked `benched: true` (the home migration's marker): the roster entry is what
        // brings it back, so write a first roster of what the project dispatches now plus this one.
        activateRoster = [...new Set([...listUnbenchedAgentIds(ctx.rootDir), activateId])];
        saveProjectRoster(ctx.rootDir, activateRoster);
      }
      // No roster and not benched: every unbenched agent is active already, nothing to write.

      return {
        handled: true,
        text: JSON.stringify({
          id: activateId,
          ...(activateProfile.nickname ? { nickname: activateProfile.nickname } : {}),
          addedToRoster: true,
          rosterCount: activateRoster?.length ?? 'all (no roster)',
          note: `${activateProfile.nickname || activateId} (${activateId}) is active on this project's roster.`,
        }, null, 2),
      };
    }

    default:
      return { handled: false, text: '' };
  }
}
