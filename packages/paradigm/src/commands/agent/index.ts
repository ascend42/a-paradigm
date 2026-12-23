/**
 * paradigm agent - Agent identity management commands
 *
 * Commands:
 *   paradigm agent list    — List all agent profiles
 *   paradigm agent show    — Show full agent profile
 *   paradigm agent create  — Create a new .agent file
 */

import * as fs from 'fs';
import * as path from 'path';
import * as os from 'os';
import chalk from 'chalk';
import * as yaml from 'js-yaml';
import { log } from '../../utils/logger.js';
import type { AgentListOptions, AgentShowOptions, AgentCreateOptions } from './types.js';
// Relative, not a package import: agent-view.ts imports only agent-definition.ts (see doctor/legacy-names-audit.ts for the same pattern).
import { agentView, agentViewLines, agentTierLine, AGENT_MIGRATE_STEP, type AgentView } from '../../../../paradigm-mcp/src/utils/agent-view.js';
import { safeMkdirAt, writeStateFile } from '../../../../paradigm-mcp/src/utils/safe-write.js';

// ============================================================================
// Types (duplicated from paradigm-mcp to avoid cross-package import)
// ============================================================================

interface AgentPermissions {
  paths?: { read?: string[]; write?: string[]; deny?: string[] };
  tools?: { allow?: string[]; deny?: string[] };
  dangerous_actions?: string[];
}

interface PartnerRef {
  id: string;
  relation?: string;
  share_notebooks?: 'off' | 'read' | 'read-write';
}

interface AgentProfile {
  id: string;
  role: string;
  description: string;
  version: string;
  personality: { style: string; risk: string; verbosity: string };
  expertise: Array<{ symbol: string; confidence: number; sessions: number; lastTouch: string }>;
  transferable: Array<{ id: string; description: string; learnedIn: string; appliedIn: string[]; successRate: number }>;
  contexts: Record<string, { focus: string[]; defaultModel?: string; lastActive?: string; sessionsInProject?: number }>;
  created: string;
  updated: string;
  permissions?: AgentPermissions;
  integrityHash?: string;
  partners?: PartnerRef[];
  /** The home marker `paradigm migrate --home` writes. Honoured only when the project has no roster. */
  benched?: boolean;
}

const GLOBAL_AGENTS_DIR = path.join(os.homedir(), '.paradigm', 'agents');
const PROJECT_AGENTS_DIR = '.paradigm/agents';
const AGENT_EXT = '.agent';
const ROSTER_FILE = '.paradigm/roster.yaml';

// ── Roster helpers (per-project active list) ──

function loadRoster(rootDir: string): string[] | null {
  const rosterPath = path.join(rootDir, ROSTER_FILE);
  if (!fs.existsSync(rosterPath)) return null;
  try {
    const data = yaml.load(fs.readFileSync(rosterPath, 'utf8')) as { active?: string[] };
    return data?.active ?? null;
  } catch { return null; }
}

function saveRoster(rootDir: string, active: string[]): void {
  const rosterPath = path.join(rootDir, ROSTER_FILE);
  const dir = path.dirname(rosterPath);
  if (!fs.existsSync(dir)) safeMkdirAt(dir, { root: rootDir });
  const data = { version: '1.0', active: active.sort() };
  writeStateFile(rosterPath, yaml.dump(data, { lineWidth: -1, noRefs: true }), { root: rootDir });
}

/**
 * The ids a project with no roster.yaml dispatches: every profile (project
 * over home) that is not `benched: true`. A first roster is written from
 * these, so benching or activating one agent never rosters the home's benched
 * agents with it. Mirrors listUnbenchedAgentIds in paradigm-mcp's agent-loader.
 */
export function listUnbenchedAgentIds(rootDir: string, homeAgentsDir: string = GLOBAL_AGENTS_DIR): string[] {
  const benchedById = new Map<string, boolean>();
  for (const dir of [homeAgentsDir, path.join(rootDir, PROJECT_AGENTS_DIR)]) {
    let files: string[] = [];
    try { files = fs.readdirSync(dir).filter(f => f.endsWith(AGENT_EXT)); } catch { continue; }
    for (const file of files) {
      try {
        const p = yaml.load(fs.readFileSync(path.join(dir, file), 'utf-8')) as AgentProfile | null;
        if (p && typeof p === 'object' && typeof p.id === 'string' && p.id) benchedById.set(p.id, p.benched === true);
      } catch { /* a profile that does not read is not dispatched */ }
    }
  }
  return [...benchedById.entries()].filter(([, benched]) => !benched).map(([id]) => id);
}

/**
 * The roster after `paradigm agent activate <id>`, or null when the roster
 * already lists it. A roster entry is what brings back an agent whose home
 * profile says `benched: true`. With no roster, the first one is what the
 * project dispatches now (every unbenched profile) plus this agent.
 */
export function rosterAfterActivate(rootDir: string, id: string, homeAgentsDir: string = GLOBAL_AGENTS_DIR): string[] | null {
  const current = loadRoster(rootDir);
  if (current) return current.includes(id) ? null : [...current, id];
  return [...new Set([...listUnbenchedAgentIds(rootDir, homeAgentsDir), id])];
}

// ============================================================================
// paradigm agent list
// ============================================================================

export async function agentListCommand(options: AgentListOptions = {}) {
  const cwd = process.cwd();
  const tracker = log.command('agent-list').start('Listing agent profiles', { cwd });

  const profiles: AgentProfile[] = [];

  // Load global
  if (!options.project && fs.existsSync(GLOBAL_AGENTS_DIR)) {
    try {
      const files = fs.readdirSync(GLOBAL_AGENTS_DIR).filter(f => f.endsWith(AGENT_EXT));
      for (const file of files) {
        try {
          const content = fs.readFileSync(path.join(GLOBAL_AGENTS_DIR, file), 'utf-8');
          const p = yaml.load(content) as AgentProfile;
          if (p?.id) profiles.push(p);
        } catch { /* skip */ }
      }
    } catch { /* skip */ }
  }

  // Load project
  const projectDir = path.join(cwd, PROJECT_AGENTS_DIR);
  if (!options.global && fs.existsSync(projectDir)) {
    try {
      const files = fs.readdirSync(projectDir).filter(f => f.endsWith(AGENT_EXT));
      for (const file of files) {
        try {
          const content = fs.readFileSync(path.join(projectDir, file), 'utf-8');
          const p = yaml.load(content) as AgentProfile;
          if (p?.id) {
            // Override global with same id
            const idx = profiles.findIndex(e => e.id === p.id);
            if (idx >= 0) profiles[idx] = p;
            else profiles.push(p);
          }
        } catch { /* skip */ }
      }
    } catch { /* skip */ }
  }

  if (options.json) {
    console.log(JSON.stringify({ count: profiles.length, agents: profiles.map(p => viewOf(cwd, p)) }, null, 2));
    tracker.success(`Found ${profiles.length} agents`);
    return;
  }

  console.log(chalk.blue('\n┌─────────────────────────────────────────────────┐'));
  console.log(chalk.blue('│') + chalk.white.bold('  paradigm agent list                              ') + chalk.blue('│'));
  console.log(chalk.blue('│') + chalk.gray('  Installed agent definitions                     ') + chalk.blue('│'));
  console.log(chalk.blue('└─────────────────────────────────────────────────┘\n'));

  if (profiles.length === 0) {
    console.log(chalk.yellow('  No .agent profiles found.'));
    console.log(chalk.gray('  Create one: paradigm agent create <id> --global\n'));
    tracker.success('No agents found');
    return;
  }

  const installedIds = new Set(profiles.map(p => p.id));
  let anyMissing = false;

  let anyUnmigrated = false;

  for (const p of profiles) {
    const v = viewOf(cwd, p);
    const nickname = v.nickname ? chalk.gray(` (${v.nickname})`) : '';
    console.log(`  ${chalk.white.bold(p.id)}${nickname} — ${chalk.gray(v.role || 'no role given')}`);
    if (v.shape === '9.0') {
      console.log(`    ${v.purpose}`);
      console.log(`    Judges: ${(v.judges || []).join(', ') || 'nothing listed'} | Writes: ${v.writes} | Tier: ${agentTierLine(v)}`);
    } else if (v.shape === '8.x') {
      anyUnmigrated = true;
      console.log(`    ${chalk.yellow('8.x profile, not yet migrated')}`);
    } else {
      console.log(chalk.gray(`    No 9.0 definition${v.tier ? ` | Tier: ${agentTierLine(v)}` : ''}`));
    }
    console.log(`    ${v.standing === 'roster' ? 'On the roster' : 'On the bench'} | ${v.file}`);
    if (p.partners && p.partners.length > 0) {
      const rendered = p.partners.map(part => {
        if (!installedIds.has(part.id)) {
          anyMissing = true;
          return `${part.id}${chalk.yellow('*')}`;
        }
        return part.id;
      });
      console.log(`    Partners: ${rendered.join(', ')}`);
    }
    console.log('');
  }

  if (anyUnmigrated) {
    console.log(chalk.yellow(`  ${AGENT_MIGRATE_STEP}`));
    console.log('');
  }

  if (anyMissing) {
    console.log(chalk.dim('  * not installed — bundled agents: paradigm agent sync-global; your own: paradigm agent create <id>'));
    console.log('');
  }

  tracker.success(`Listed ${profiles.length} agents`);
}

// ============================================================================
// paradigm agent show
// ============================================================================

export async function agentShowCommand(id: string, options: AgentShowOptions = {}) {
  const cwd = process.cwd();
  const tracker = log.command('agent-show').start(`Showing agent ${id}`, { cwd });

  const profile = loadProfile(cwd, id);

  if (!profile) {
    if (options.json) {
      console.log(JSON.stringify({ error: `Agent "${id}" not found` }));
    } else {
      console.log(chalk.red(`\n  Agent "${id}" not found.`));
      console.log(chalk.gray(`  Create: paradigm agent create ${id} --global\n`));
    }
    tracker.error(`Agent ${id} not found`);
    return;
  }

  if (options.json) {
    console.log(JSON.stringify({ ...viewOf(cwd, profile), ...(profile.partners ? { partners: profile.partners } : {}), ...(profile.permissions ? { permissions: profile.permissions } : {}) }, null, 2));
    tracker.success(`Showed agent ${id}`);
    return;
  }

  console.log(chalk.blue('\n┌─────────────────────────────────────────────────┐'));
  console.log(chalk.blue('│') + chalk.white.bold(`  Agent: ${id}`.padEnd(50)) + chalk.blue('│'));
  console.log(chalk.blue('└─────────────────────────────────────────────────┘\n'));

  const view = viewOf(cwd, profile);
  for (const line of agentViewLines(view)) {
    const at = line.indexOf(':');
    const label = line.slice(0, at + 1);
    const rest = line.slice(at + 1);
    console.log(`  ${chalk.white.bold(label)}${label === 'Shape:' ? chalk.yellow(rest) : rest}`);
  }
  console.log('');

  // Partners — Full B (a) v6.0.3
  if (profile.partners && profile.partners.length > 0) {
    const allProfiles = loadAllProfiles(cwd);
    const installed = new Set(allProfiles.map(p => p.id));
    console.log(`  ${chalk.white.bold('Partners')} (${profile.partners.length})`);
    for (const part of profile.partners) {
      if (!installed.has(part.id)) {
        console.log(`    ${part.id}  ${chalk.yellow('(not installed)')} ${chalk.dim('— paradigm agent sync-global (bundled) or paradigm agent create ' + part.id)}`);
        continue;
      }
      const partnerProfile = allProfiles.find(a => a.id === part.id);
      const reciprocal = partnerProfile?.partners?.some(p => p.id === profile.id) ?? false;
      if (reciprocal) {
        console.log(`    ${part.id}  ${chalk.green('✓ reciprocal')}${part.relation ? chalk.dim(`  — ${part.relation}`) : ''}`);
      } else {
        console.log(`    ${part.id}  ${chalk.yellow('⚠ pending')} ${chalk.dim(`(${part.id} does not list ${profile.id})`)}`);
      }
    }
    console.log('');
  }

  // Permissions
  const perms = profile.permissions;
  if (perms) {
    console.log(`  ${chalk.white.bold('Permissions')}`);
    if (perms.paths?.read?.length) console.log(`    Read: ${perms.paths.read.join(', ')}`);
    if (perms.paths?.write?.length) console.log(`    Write: ${perms.paths.write.join(', ')}`);
    if (perms.paths?.deny?.length) console.log(`    Deny: ${chalk.red(perms.paths.deny.join(', '))}`);
    if (perms.tools?.allow?.length) console.log(`    Tools allow: ${perms.tools.allow.join(', ')}`);
    if (perms.tools?.deny?.length) console.log(`    Tools deny: ${chalk.red(perms.tools.deny.join(', '))}`);
    if (perms.dangerous_actions?.length) console.log(`    Requires approval: ${perms.dangerous_actions.join(', ')}`);
    console.log('');
  }

  tracker.success(`Showed agent ${id}`);
}

// ============================================================================
// paradigm agent create
// ============================================================================

export async function agentCreateCommand(id: string, options: AgentCreateOptions = {}) {
  const cwd = process.cwd();
  const scope = options.global ? 'global' : 'project';
  const tracker = log.command('agent-create').start(`Creating agent ${id} (${scope})`, { cwd });

  const dir = scope === 'global' ? GLOBAL_AGENTS_DIR : path.join(cwd, PROJECT_AGENTS_DIR);
  if (!fs.existsSync(dir)) {
    safeMkdirAt(dir, { root: cwd });
  }

  const filePath = path.join(dir, `${id}${AGENT_EXT}`);
  if (fs.existsSync(filePath)) {
    console.log(chalk.yellow(`\n  Agent "${id}" already exists at ${filePath}`));
    console.log(chalk.gray('  Use `paradigm agent show` to view.\n'));
    tracker.error('Agent already exists');
    return;
  }

  // The 9.0 shape (#agent-definition): a one-sentence `purpose` is what makes a file a definition, so a
  // new agent is not "8.x, not yet migrated" the moment it is made. The defaults are the most
  // restrictive ones (read-only, three read tools); the person edits the file to widen them.
  const title = `${id.charAt(0).toUpperCase() + id.slice(1)} agent`;
  const profile: Record<string, unknown> = {
    id,
    role: options.role || title,
    description: options.description || `Use for the work of the ${id} role. Edit this line to say when to launch it.`,
    version: '9.0.0',
    purpose: options.purpose || `You do the work a task hands the ${id} role and report what you did.`,
    observe: ['reading the files the task names'],
    writes: 'none',
    rules: [],
    tools: ['Read', 'Grep', 'Glob'],
    tier: { floor: 'sonnet' },
  };

  // Handle --deny-paths
  if (options.denyPaths) {
    const denyPatterns = options.denyPaths.split(',').map(p => p.trim());
    profile.permissions = {
      paths: { deny: denyPatterns },
    };
  }

  const content = yaml.dump(profile, { lineWidth: 120, noRefs: true, sortKeys: false });
  writeStateFile(filePath, content, { root: cwd });

  console.log(chalk.green(`\n  ✓ Created agent "${id}" at ${filePath}`));
  console.log('');

  tracker.success(`Created agent ${id}`);
}

// ============================================================================
// paradigm agent roster
// ============================================================================

export async function agentRosterCommand(options: { json?: boolean } = {}) {
  const cwd = process.cwd();
  const tracker = log.command('agent-roster').start('Agent roster', { cwd });

  const profiles: AgentProfile[] = [];

  // Load global
  if (fs.existsSync(GLOBAL_AGENTS_DIR)) {
    for (const file of fs.readdirSync(GLOBAL_AGENTS_DIR).filter(f => f.endsWith(AGENT_EXT))) {
      try {
        const p = yaml.load(fs.readFileSync(path.join(GLOBAL_AGENTS_DIR, file), 'utf-8')) as AgentProfile;
        if (p?.id) profiles.push(p);
      } catch { /* skip */ }
    }
  }

  // Load project (overrides)
  const projectDir = path.join(cwd, PROJECT_AGENTS_DIR);
  if (fs.existsSync(projectDir)) {
    for (const file of fs.readdirSync(projectDir).filter(f => f.endsWith(AGENT_EXT))) {
      try {
        const p = yaml.load(fs.readFileSync(path.join(projectDir, file), 'utf-8')) as AgentProfile;
        if (p?.id) {
          const idx = profiles.findIndex(e => e.id === p.id);
          if (idx >= 0) profiles[idx] = p;
          else profiles.push(p);
        }
      } catch { /* skip */ }
    }
  }

  // The project roster decides active vs benched; with no roster, a profile's own `benched: true` does
  // (the marker `paradigm migrate --home` writes). Same rule as resolveDispatchableAgents.
  const roster = loadRoster(cwd);
  const active = roster ? profiles.filter(p => roster.includes(p.id)) : profiles.filter(p => p.benched !== true);
  const benched = roster ? profiles.filter(p => !roster.includes(p.id)) : profiles.filter(p => p.benched === true);

  if (options.json) {
    console.log(JSON.stringify({
      active: active.map(p => rosterSummarize(p, false)),
      benched: benched.map(p => rosterSummarize(p, true)),
    }, null, 2));
    tracker.success(`${active.length} active, ${benched.length} benched`);
    return;
  }

  console.log(chalk.blue('\n┌─────────────────────────────────────────────────┐'));
  console.log(chalk.blue('│') + chalk.white.bold('  Agent Roster                                    ') + chalk.blue('│'));
  console.log(chalk.blue('└─────────────────────────────────────────────────┘\n'));

  if (active.length > 0) {
    console.log(chalk.green.bold('  Active'));
    for (const p of active) {
      printRosterRow(p);
    }
  }

  if (benched.length > 0) {
    console.log(chalk.gray.bold('\n  Benched'));
    for (const p of benched) {
      printRosterRow(p, true);
    }
  }

  if (profiles.length === 0) {
    console.log(chalk.yellow('  No agents found.\n'));
  } else {
    console.log('');
  }

  tracker.success(`${active.length} active, ${benched.length} benched`);
}

function printRosterRow(p: AgentProfile, dimmed = false) {
  const color = dimmed ? chalk.gray : chalk.white;
  const v = viewOf(process.cwd(), p);
  const nickname = v.nickname ? ` (${v.nickname})` : '';
  console.log(`    ${color.bold(p.id)}${chalk.gray(nickname)} — ${chalk.gray(v.role || 'no role given')}`);
  console.log(`      ${v.shape === '9.0' ? `Judges: ${(v.judges || []).join(', ') || 'nothing listed'} | Writes: ${v.writes} | Tier: ${agentTierLine(v)}` : v.shape === '8.x' ? chalk.yellow('8.x profile, not yet migrated: paradigm migrate') : chalk.gray(`No 9.0 definition${v.tier ? ` | Tier: ${agentTierLine(v)}` : ''}`)}`);
}

function rosterSummarize(p: AgentProfile, isBenched = false) {
  const v = viewOf(process.cwd(), p);
  return {
    id: p.id,
    role: p.role,
    nickname: v.nickname,
    benched: isBenched,
    shape: v.shape,
    ...(v.shape === '9.0' ? { judges: v.judges, writes: v.writes, tier: v.tier, model: v.model } : v.next_step ? { next_step: v.next_step } : {}),
  };
}

// ============================================================================
// paradigm agent bench / activate
// ============================================================================

export async function agentBenchCommand(id: string) {
  const cwd = process.cwd();
  const tracker = log.command('agent-bench').start(`Benching agent ${id}`, { cwd });

  const profile = loadProfile(cwd, id);
  if (!profile) {
    console.log(chalk.red(`\n  Agent "${id}" not found.\n`));
    tracker.error('Not found');
    return;
  }

  // Remove from project roster (per-project, not global)
  let currentRoster = loadRoster(cwd);
  if (currentRoster) {
    currentRoster = currentRoster.filter(agentId => agentId !== profile.id);
  } else {
    // No roster yet: create one with every agent the project dispatches now (benched home profiles are not among them) MINUS this one
    currentRoster = listUnbenchedAgentIds(cwd).filter(agentId => agentId !== profile.id);
  }
  saveRoster(cwd, currentRoster);

  console.log(chalk.yellow(`\n  Agent "${profile.id}" removed from this project's roster.`));
  console.log(chalk.gray('  Orchestration does not dispatch it in this project. Its profile stays where it is.\n'));
  tracker.success(`Benched ${profile.id} (roster: ${currentRoster.length} active)`);
}

export async function agentActivateCommand(id: string) {
  const cwd = process.cwd();
  const tracker = log.command('agent-activate').start(`Activating agent ${id}`, { cwd });

  const profile = loadProfile(cwd, id);
  if (!profile) {
    console.log(chalk.red(`\n  Agent "${id}" not found.\n`));
    tracker.error('Not found');
    return;
  }

  // Add to project roster (per-project, not global). The roster entry wins over `benched: true` in the profile.
  const nextRoster = rosterAfterActivate(cwd, profile.id);
  if (nextRoster) saveRoster(cwd, nextRoster);

  if (nextRoster) {
    console.log(chalk.green(`\n  ▶ Agent "${profile.id}" added to this project's roster.`));
  } else {
    console.log(chalk.green(`\n  ▶ Agent "${profile.id}" is already active in this project.`));
  }
  console.log(chalk.gray('  Orchestration can dispatch it in this project. The roster is per project.\n'));
  tracker.success(`Activated ${profile.id}${nextRoster ? ` (roster: ${nextRoster.length} active)` : ''}`);
}

// ============================================================================
// Helpers
// ============================================================================

function loadProfile(rootDir: string, id: string): AgentProfile | null {
  const projectPath = path.join(rootDir, PROJECT_AGENTS_DIR, `${id}${AGENT_EXT}`);
  if (fs.existsSync(projectPath)) {
    try {
      return yaml.load(fs.readFileSync(projectPath, 'utf-8')) as AgentProfile;
    } catch { /* fall through */ }
  }

  const globalPath = path.join(GLOBAL_AGENTS_DIR, `${id}${AGENT_EXT}`);
  if (fs.existsSync(globalPath)) {
    try {
      return yaml.load(fs.readFileSync(globalPath, 'utf-8')) as AgentProfile;
    } catch { /* fall through */ }
  }

  return null;
}

function loadAllProfiles(rootDir: string): AgentProfile[] {
  const profiles: AgentProfile[] = [];
  const seen = new Set<string>();

  if (fs.existsSync(GLOBAL_AGENTS_DIR)) {
    try {
      for (const file of fs.readdirSync(GLOBAL_AGENTS_DIR).filter(f => f.endsWith(AGENT_EXT))) {
        try {
          const p = yaml.load(fs.readFileSync(path.join(GLOBAL_AGENTS_DIR, file), 'utf-8')) as AgentProfile;
          if (p?.id && !seen.has(p.id)) { profiles.push(p); seen.add(p.id); }
        } catch { /* skip */ }
      }
    } catch { /* skip */ }
  }

  const projectDir = path.join(rootDir, PROJECT_AGENTS_DIR);
  if (fs.existsSync(projectDir)) {
    try {
      for (const file of fs.readdirSync(projectDir).filter(f => f.endsWith(AGENT_EXT))) {
        try {
          const p = yaml.load(fs.readFileSync(path.join(projectDir, file), 'utf-8')) as AgentProfile;
          if (p?.id) {
            const idx = profiles.findIndex(e => e.id === p.id);
            if (idx >= 0) profiles[idx] = p;
            else { profiles.push(p); seen.add(p.id); }
          }
        } catch { /* skip */ }
      }
    } catch { /* skip */ }
  }

  return profiles;
}

/** Where a profile's file lives, as printed: the project file when there is one, else the user-home file. */
function fileOf(rootDir: string, id: string): { file: string; scope: 'project' | 'global' | 'project over global' } {
  const inProject = fs.existsSync(path.join(rootDir, PROJECT_AGENTS_DIR, `${id}${AGENT_EXT}`));
  const inGlobal = fs.existsSync(path.join(GLOBAL_AGENTS_DIR, `${id}${AGENT_EXT}`));
  if (inProject) return { file: `${PROJECT_AGENTS_DIR}/${id}${AGENT_EXT}`, scope: inGlobal ? 'project over global' : 'project' };
  return { file: `~/.paradigm/agents/${id}${AGENT_EXT}`, scope: 'global' };
}

/** The 9.0 view of a profile (#agent-view): an 8.x profile comes back labelled, never throws. */
function viewOf(rootDir: string, p: AgentProfile): AgentView {
  return agentView(p, { roster: loadRoster(rootDir), ...fileOf(rootDir, p.id) }) ?? { id: String(p.id), shape: '8.x', standing: 'roster', next_step: AGENT_MIGRATE_STEP };
}
