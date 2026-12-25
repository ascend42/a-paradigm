/**
 * paradigm migrate: the Paradigm 9.0 steps (#migrate-v9-steps, spec I3).
 *
 *   v9-config             project  records the 9.0 schema in config.yaml (appended; no key the project set is touched)
 *   v9-home-agents        home     ~/.paradigm/agents: the six default profiles get the 9.0 definition fields; every
 *                                  shipped agent loses the 8.x fields and gains `tier`; the rest of the shipped ones are benched
 *   v9-project-agents     project  the six default profiles in <root>/.paradigm/agents, the same way (no benching)
 *   v9-graduation         project  the 8.x habit graduation files move to the backup
 *   v9-home-notebooks     home     a derived trigger for the default roster's untriggered notes
 *   v9-project-notebooks  project  the same for <root>/.paradigm/notebooks
 *   v9-home-habits        home     removes copies of the seed habits 9.0 deleted
 *   v9-project-habits     project  the same for <root>/.paradigm/habits.yaml and habits/*.habit
 *   v9-protocols          project  a protocol whose steps name files that exist becomes a project note with that trigger
 *
 * Every step: check() is read-only and cheap; apply() with `dryRun` writes
 * nothing and says, file by file, what would change; apply() backs up every
 * file before it changes or removes it (#migration-runner backupFile, into
 * `.paradigm/migrate-backup/<stamp>/`), writes through a temp file and a
 * rename, and changes nothing on a second run. What needs a person's
 * judgment is a derived worklist item, computed on read.
 *
 * All file access goes through #migrate-safe-fs: a path that leaves the root,
 * a symbolic link, a file over the size cap and a YAML alias bomb are left
 * alone and listed. Nothing a project file names is executed. Home steps are
 * registered with `scope: 'home'`: only `paradigm migrate --home` runs them,
 * and each leaves the home readable by the previous release (types.ts,
 * HomeStepRule).
 */
import * as fs from 'fs';
import * as path from 'path';
import * as yaml from 'js-yaml';
import type { MigrationApplyResult, MigrationCheckResult, MigrationScope, MigrationStep, WorklistItem } from './types.js';
import { backupFile, getTemplatesDir } from './detector.js';
import { atomicWrite, boundedPath, isInside, loadYamlData, readDataFile, removeAfterBackup } from './safe-fs.js';
import removedSeedHabits from './removed-seed-habits.json' with { type: 'json' };
import { roleDefinitionFor } from '../../../../paradigm-mcp/src/utils/shipped-agents.js';
import { readRoleDefinition, type RoleDefinition } from '../../../../paradigm-mcp/src/utils/agent-definition.js';
import {
  DEFAULT_ROSTER,
  formatTriggerItem,
  isNoteGlob,
  mediumOfFile,
  NOTE_CONTEXT_MAX,
  NoteWriteError,
  proposeTriggers,
  KEYWORD_MEDIUMS_KEPT,
  validateTrigger,
  writeNote,
  type TriggerProposal,
  type WriteNoteEnv,
} from '../../../../paradigm-mcp/src/utils/note-triggers.js';
import { loadNotebookEntriesWithPaths } from '../../../../paradigm-mcp/src/utils/notebook-loader.js';
import { REMOVED_SEED_HABIT_IDS } from '../../../../paradigm-mcp/src/utils/habits-loader.js';
import { tierFloorOf } from '../../../../paradigm-mcp/src/utils/roster.js';
import type { NoteTrigger } from '../../../../paradigm-mcp/src/types/notebooks.js';
import { removeStateFile, safeRemoveDir } from '../../../../paradigm-mcp/src/utils/safe-write.js';

const V9 = '9.0.0';

function plural(n: number, word: string, many = `${word}s`): string {
  return `${n} ${n === 1 ? word : many}`;
}

function listDir(rootDir: string, rel: string): string[] {
  const abs = boundedPath(rootDir, rel);
  if (!abs) return [];
  try {
    return fs.readdirSync(abs, { withFileTypes: true }).filter((e) => e.isFile()).map((e) => e.name).sort();
  } catch {
    return [];
  }
}

function sameJson(a: unknown, b: unknown): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

/** One person-readable plan line and whether anything would be written. */
interface Plan {
  /** Lines for the dry run: what would change, one line per kind of change (`files` has the file-by-file list). */
  lines: string[];
  /** What would change file by file: shown in the dry run with --verbose only. */
  files: string[];
  /** Files that would be (or were) modified, relative to the root. */
  modified: string[];
  created: string[];
  removed: string[];
  /** Files left alone, with the reason. */
  left: Array<{ file: string; why: string }>;
}

function emptyPlan(): Plan {
  return { lines: [], files: [], modified: [], created: [], removed: [], left: [] };
}

/** The plan a step shows: its grouped lines, and with --verbose the file-by-file list after them. */
function shown(plan: Plan, verbose: boolean | undefined): Plan {
  return verbose ? { ...plan, lines: [...plan.lines, ...plan.files] } : plan;
}

/** One dry-run line per kind of change: how many files, and three examples. */
function groupLines(kinds: Map<string, string[]>, noun: string): string[] {
  return [...kinds].map(([kind, ids]) => `${plural(ids.length, noun)}: ${kind}; e.g. ${ids.slice(0, 3).join(', ')}`);
}

function resultOf(plan: Plan, dryRun: boolean, what: string): MigrationApplyResult {
  const n = plan.modified.length + plan.created.length + plan.removed.length;
  const filesLeft = plan.left.map((l) => l.file);
  if (dryRun) {
    return { status: 'skipped', message: `Would ${what}: ${plural(n, 'file')}`, filesModified: [...plan.modified, ...plan.removed.map((f) => `${f} (removed)`)], filesCreated: plan.created, filesLeft };
  }
  if (n === 0) return { status: 'skipped', message: `Nothing to change (${what})`, filesLeft };
  return { status: 'applied', message: `${what}: ${plural(n, 'file')}`, filesModified: plan.modified, filesCreated: plan.created, filesLeft };
}

function checkOf(plan: Plan, reason: string, none: string): MigrationCheckResult {
  const n = plan.modified.length + plan.created.length + plan.removed.length;
  const details = [...plan.lines, ...plan.left.map((l) => `Left: ${l.file} (${l.why})`)];
  return n > 0 ? { needed: true, reason: `${reason}: ${plural(n, 'file')}`, details } : { needed: false, reason: none, ...(details.length ? { details } : {}) };
}

// ─── v9-config ──────────────────────────────────────────────────────

export const CONFIG_SCHEMA_KEY = 'paradigm_schema';
export const CONFIG_SCHEMA_VALUE = '9.0';

/** The text appended to config.yaml. `mediums` is left absent on purpose: absent means the shipped medium map. */
export const V9_CONFIG_BLOCK = [
  '',
  '# Paradigm 9.0. The keys below are optional; an absent key means the shipped default.',
  '#   mediums:                 who judges which medium (absent: the shipped map)',
  '#   lore.default_home:       repo | private   where a lore entry is recorded (absent: repo)',
  '#   refactor.findings_home:  user | repo      where `paradigm refactor` records what it found (absent: user)',
  `${CONFIG_SCHEMA_KEY}: '${CONFIG_SCHEMA_VALUE}'`,
  '',
].join('\n');

function configState(rootDir: string): { state: 'absent' | 'unreadable' | 'current' | 'needed'; text: string; says?: string } {
  const file = readDataFile(rootDir, '.paradigm/config.yaml');
  if (!file.ok) return { state: file.reason === 'missing' ? 'absent' : 'unreadable', text: '', says: file.says };
  const parsed = loadYamlData(file.text);
  if (!parsed.ok) return { state: 'unreadable', text: file.text, says: parsed.says };
  return { state: Object.prototype.hasOwnProperty.call(parsed.value, CONFIG_SCHEMA_KEY) ? 'current' : 'needed', text: file.text };
}

const v9Config: MigrationStep = {
  id: 'v9-config',
  introducedIn: V9,
  description: `Record the 9.0 schema in .paradigm/config.yaml (\`${CONFIG_SCHEMA_KEY}\`); \`mediums\` stays absent, which means the shipped map`,
  category: 'config',
  auto: true,
  async check(rootDir) {
    const c = configState(rootDir);
    if (c.state === 'absent') return { needed: false, reason: 'No config.yaml found' };
    if (c.state === 'unreadable') return { needed: false, reason: `.paradigm/config.yaml ${c.says}: left as it is` };
    if (c.state === 'current') return { needed: false, reason: `${CONFIG_SCHEMA_KEY} already recorded` };
    return { needed: true, reason: `config.yaml has no ${CONFIG_SCHEMA_KEY}`, details: [`.paradigm/config.yaml: append ${CONFIG_SCHEMA_KEY}: '${CONFIG_SCHEMA_VALUE}' and 4 comment lines; no existing line changes; mediums is not added`] };
  },
  async apply(rootDir, opts, ctx) {
    const c = configState(rootDir);
    if (c.state !== 'needed') return { status: 'skipped', message: c.state === 'current' ? `${CONFIG_SCHEMA_KEY} already recorded` : 'config.yaml absent or unreadable: left as it is' };
    if (opts.dryRun) return { status: 'skipped', message: `Would append ${CONFIG_SCHEMA_KEY}: '${CONFIG_SCHEMA_VALUE}' to .paradigm/config.yaml (1 file; no existing line changes)`, filesModified: ['.paradigm/config.yaml'] };
    const next = `${c.text.replace(/\s*$/, '')}\n${V9_CONFIG_BLOCK}`;
    // The appended text must leave every key the project set exactly as it was.
    const before = loadYamlData(c.text);
    const after = loadYamlData(next);
    if (!before.ok || !after.ok) return { status: 'error', message: 'config.yaml would not parse after the change: nothing written' };
    const { [CONFIG_SCHEMA_KEY]: _added, ...rest } = after.value;
    if (!sameJson(rest, before.value)) return { status: 'error', message: 'appending would change a key the project set: nothing written' };
    if (ctx) backupFile(ctx, rootDir, '.paradigm/config.yaml');
    atomicWrite(rootDir, '.paradigm/config.yaml', next);
    return { status: 'applied', message: `Recorded ${CONFIG_SCHEMA_KEY}: '${CONFIG_SCHEMA_VALUE}' in .paradigm/config.yaml`, filesModified: ['.paradigm/config.yaml'] };
  },
};

// ─── Agents ─────────────────────────────────────────────────────────

/**
 * The 8.x profile fields 9.0 reads nowhere (spec L4). Each is removed WHOLE:
 * the previous release reads `expertise` entries with `e.confidence.toFixed(2)`,
 * so a block left behind with an entry that lost its number would crash it,
 * while a profile with no `expertise` key at all reads as an empty list there.
 */
export const AGENT_FIELDS_REMOVED = ['personality', 'expertise', 'transferable', 'contexts', 'behaviors'] as const;
/** Never written by a step: the integrity hash covers exactly these. */
export const AGENT_FIELDS_FIXED = ['id', 'role', 'permissions'] as const;
/** The 9.0 definition fields, in the order they are written. */
const DEFINITION_KEYS = ['purpose', 'judges', 'observe', 'writes', 'rules', 'tools', 'paradigm_tools', 'change_arrives', 'tier', 'max_turns', 'model'] as const;
const AGENT_HEADER = '# Paradigm 9.0 agent profile, rewritten by `paradigm migrate`. The file as it was is in the migrate-backup folder beside `agents/`.\n';

/** `tier.up_when` is not written: nothing reads it (the only way up is the agent's own `blocker needs-tier`). A value a person's file already has is left alone. */
type Tier = { floor: string };

type AgentVerdict =
  | { kind: 'current'; left: string[] }
  | { kind: 'custom' }
  | { kind: 'reduce'; next: Record<string, unknown>; removed: string[]; added: string[]; replaced: string[]; left: string[] }
  | { kind: 'hand-written'; why: string }
  | { kind: 'unreadable'; why: string };

function countOf(value: unknown): string {
  if (Array.isArray(value)) return ` (${plural(value.length, 'entry', 'entries')})`;
  if (value && typeof value === 'object') return ` (${plural(Object.keys(value).length, 'entry', 'entries')})`;
  return '';
}

let bundledTiers: Map<string, Tier> | null = null;

/**
 * `tier` of the agent definition Paradigm ships for `id`, or null when it
 * ships none (an agent a person made). The six of the default roster come
 * from the bundled definitions; every other shipped agent from its template
 * file (`templates/agents/<id>.agent`), read once.
 */
export function bundledTierOf(id: string): Tier | null {
  const shipped = roleDefinitionFor(id);
  if (shipped?.tier) return { floor: shipped.tier.floor };
  if (!/^[a-z0-9][a-z0-9_-]{0,63}$/.test(id)) return null;
  if (!bundledTiers) {
    bundledTiers = new Map();
    const base = getTemplatesDir();
    const dir = base ? path.join(path.dirname(base), 'agents') : null;
    if (dir) {
      let names: string[] = [];
      try { names = fs.readdirSync(dir).filter((f) => f.endsWith('.agent')); } catch { /* no templates here */ }
      for (const name of names) {
        try {
          const raw = yaml.load(fs.readFileSync(path.join(dir, name), 'utf8')) as { id?: unknown; tier?: unknown } | null;
          const floor = tierFloorOf(raw);
          if (floor && raw?.id === name.slice(0, -'.agent'.length)) bundledTiers.set(String(raw.id), { floor });
        } catch { /* a template that does not read ships no tier */ }
      }
    }
  }
  return bundledTiers.get(id) ?? null;
}

/**
 * What to do with one `.agent` file. Pure apart from the bundled templates.
 *   - an agent of the default roster gets the 9.0 definition fields;
 *   - every agent Paradigm ships loses the 8.x fields and gains `tier` when
 *     it has none (without it a bench agent resolves to the middle tier);
 *   - with `bench`, a shipped agent that is not on the default roster and has
 *     NO `benched` key is marked `benched: true` (never deleted; `paradigm agent
 *     activate` brings it back). An explicit `benched: false` is the person's
 *     choice: kept, and listed in `left`;
 *   - an agent Paradigm does not ship is a person's own: `custom`, untouched.
 * `id`, `role` and `permissions` are never changed.
 */
export function judgeAgentFile(id: string, text: string, opts: { bench?: boolean } = {}): AgentVerdict {
  const parsed = loadYamlData(text);
  if (!parsed.ok) return { kind: 'unreadable', why: parsed.says };
  const old = parsed.value;
  if (old.id !== id) return { kind: 'hand-written', why: `its \`id\` is not ${id}` };
  const roster = (DEFAULT_ROSTER as readonly string[]).includes(id);
  const tier = bundledTierOf(id);
  if (!roster && !tier) return { kind: 'custom' };
  const present = AGENT_FIELDS_REMOVED.filter((k) => old[k] !== undefined);
  const own = readRoleDefinition(old);
  const shipped = roster ? roleDefinitionFor(id) : null;
  if (roster && !own && present.length === 0) {
    return { kind: 'hand-written', why: 'it carries none of the fields Paradigm shipped (personality, expertise, transferable, behaviors) and no 9.0 `purpose`' };
  }
  const needsDefinition = roster && !own && shipped !== null;
  const needsTier = tierFloorOf(old) === null && tier !== null;
  const needsBench = opts.bench === true && !roster && old.benched === undefined;
  const left = opts.bench === true && !roster && old.benched === false ? ['benched'] : [];
  if (present.length === 0 && !needsDefinition && !needsTier && !needsBench) return { kind: 'current', left };
  if (parsed.aliases) return { kind: 'unreadable', why: 'it uses YAML anchors, which a rewrite would write out in full' };

  const next: Record<string, unknown> = {};
  const added: string[] = [];
  const replaced: string[] = [];
  const put = (key: string, value: unknown): void => {
    if (value === undefined || (AGENT_FIELDS_FIXED as readonly string[]).includes(key)) return;
    if (!(key in old)) added.push(key);
    else if (!sameJson(old[key], value)) replaced.push(key);
    next[key] = value;
  };
  if (needsDefinition && shipped) {
    const def: RoleDefinition = shipped;
    next.id = id;
    if (typeof old.nickname === 'string' && old.nickname) next.nickname = old.nickname;
    else if (def.nickname) put('nickname', def.nickname);
    if (old.role !== undefined) next.role = old.role;
    put('description', def.description);
    put('version', V9);
    for (const key of DEFINITION_KEYS) {
      // `model` is the person's choice once they have made one: the shipped value fills a gap and never replaces theirs.
      if (key === 'model' && old.model !== undefined) continue;
      put(key, (def as unknown as Record<string, unknown>)[key]);
    }
  }
  const removed: string[] = [];
  for (const [key, value] of Object.entries(old)) {
    if (key in next) continue;
    if ((AGENT_FIELDS_REMOVED as readonly string[]).includes(key)) { removed.push(`${key}${countOf(value)}`); continue; }
    next[key] = value;
  }
  if (needsTier && tier && tierFloorOf(next) === null) put('tier', tier);
  if (needsBench) put('benched', true);
  return { kind: 'reduce', next, removed, added, replaced, left };
}

function renderAgent(next: Record<string, unknown>): string {
  return AGENT_HEADER + yaml.dump(next, { lineWidth: 120, noRefs: true, sortKeys: false });
}

function planAgents(rootDir: string, scope: MigrationScope): { plan: Plan; writes: Array<{ rel: string; text: string }>; worklist: WorklistItem[] } {
  const plan = emptyPlan();
  const writes: Array<{ rel: string; text: string }> = [];
  const worklist: WorklistItem[] = [];
  const all = listDir(rootDir, '.paradigm/agents').filter((f) => f.endsWith('.agent')).map((f) => f.slice(0, -'.agent'.length));
  // The home holds every agent a machine has: all of them are judged, and the ones off the default roster are benched.
  // A project's own agents folder is judged for the six only; a project's roster.yaml is never read or written here.
  const ids = scope === 'home' ? all : all.filter((id) => (DEFAULT_ROSTER as readonly string[]).includes(id));
  let custom = 0;
  // One dry-run line per set of changes: the agents that take the same changes are one line, whichever they are.
  const groups = new Map<string, { noun: [string, string]; change: string; ids: string[] }>();
  let benching = false;
  const leftActive: string[] = [];
  // A link is not listed as a file by listDir: one that stands where a default profile would be is still said.
  for (const id of DEFAULT_ROSTER) {
    if (ids.includes(id)) continue;
    const probe = readDataFile(rootDir, `.paradigm/agents/${id}.agent`);
    if (!probe.ok && probe.reason !== 'missing') {
      const rel = `.paradigm/agents/${id}.agent`;
      plan.left.push({ file: rel, why: probe.says });
      worklist.push({ id: `agent-unreadable:${rel}`, kind: 'agent-unreadable', target: rel, file: rel, role: 'architect', why: `Left as it is: ${probe.says}. 9.0 uses the shipped ${id} definition until this file is one.` });
    }
  }
  for (const id of ids) {
    const rel = `.paradigm/agents/${id}.agent`;
    const roster = (DEFAULT_ROSTER as readonly string[]).includes(id);
    const unreadable = (why: string): void => {
      plan.left.push({ file: rel, why });
      worklist.push({ id: `agent-unreadable:${rel}`, kind: 'agent-unreadable', target: rel, file: rel, role: 'architect', why: `Left as it is: ${why}.${roster ? ` 9.0 uses the shipped ${id} definition until this file is one.` : ''}` });
    };
    const file = readDataFile(rootDir, rel);
    if (!file.ok) { unreadable(file.says); continue; }
    const verdict = judgeAgentFile(id, file.text, { bench: scope === 'home' });
    if (verdict.kind === 'current') { if (verdict.left.length) leftActive.push(id); continue; }
    if (verdict.kind === 'custom') { custom++; continue; }
    if (verdict.kind === 'unreadable') { unreadable(verdict.why); continue; }
    if (verdict.kind === 'hand-written') {
      plan.left.push({ file: rel, why: 'written by hand' });
      worklist.push({
        id: `agent-hand-edited:${rel}`, kind: 'agent-hand-edited', target: rel, file: rel, role: 'architect',
        why: `Left as it is: ${verdict.why}, so it is yours and not a profile Paradigm shipped. 9.0 takes the ${id} role's rules from the shipped definition; add a one-sentence \`purpose:\` to make this file a 9.0 definition of your own, or delete it to use the shipped one.`,
      });
      continue;
    }
    if (verdict.left.length) leftActive.push(id);
    // the removed fields in the order they are listed in AGENT_FIELDS_REMOVED, so the same change reads the same for every agent
    const removedKeys = (AGENT_FIELDS_REMOVED as readonly string[]).filter((k) => verdict.removed.some((r) => r.replace(/ \(.*$/, '') === k));
    const others = verdict.added.filter((k) => k !== 'tier' && k !== 'benched');
    const adds = [...(verdict.added.includes('tier') ? ['tier'] : []), ...(verdict.added.includes('benched') ? ['benched: true'] : [])];
    const change = [
      ...(removedKeys.length ? [`remove ${removedKeys.join(', ')}`] : []),
      ...(adds.length ? [`add ${adds.join(', ')}`] : []),
      ...(others.length ? [roster ? 'add the 9.0 definition fields' : `add ${others.join(', ')}`] : []),
      ...(verdict.replaced.length ? [`replace ${verdict.replaced.join(', ')}`] : []),
    ].join('; ');
    if (verdict.added.includes('benched')) benching = true;
    const noun: [string, string] = roster ? ['default profile', 'default profiles'] : ['shipped agent off the default roster', 'shipped agents off the default roster'];
    const key = `${roster ? 'roster' : 'benched'}\u0000${change}`;
    groups.set(key, { noun, change, ids: [...(groups.get(key)?.ids ?? []), id] });
    const parts = [
      ...(verdict.removed.length ? [`remove ${verdict.removed.join(', ')}`] : []),
      ...(verdict.added.length ? [`add ${verdict.added.map((k) => (k === 'benched' ? 'benched: true' : k)).join(', ')}`] : []),
      ...(verdict.replaced.length ? [`replace ${verdict.replaced.join(', ')}`] : []),
    ];
    plan.files.push(`${rel}: ${parts.join('; ')} (id, role and permissions are not changed; the whole file is backed up first; comments are not carried over)`);
    plan.modified.push(rel);
    writes.push({ rel, text: renderAgent(verdict.next) });
  }
  for (const { noun, change, ids: group } of groups.values()) {
    plan.lines.push(`${group.length} ${group.length === 1 ? noun[0] : noun[1]}: ${change}; e.g. ${group.slice(0, 3).join(', ')}`);
  }
  if (benching) plan.lines.push(`Off the default roster (${DEFAULT_ROSTER.join(', ')}) a profile is benched, not deleted: \`paradigm agent activate <id>\` brings one back. A project's own roster.yaml is not touched`);
  for (const id of leftActive) plan.lines.push(`${id}: left active: you set benched: false`);
  if (custom > 0) plan.lines.push(`.paradigm/agents: ${plural(custom, 'profile')} Paradigm does not ship (your own) not touched`);
  if (scope === 'project' && all.length > ids.length) plan.lines.push(`.paradigm/agents: ${plural(all.length - ids.length, 'other profile')} not touched`);
  return { plan, writes, worklist };
}

function agentsStep(scope: MigrationScope): MigrationStep {
  const where = scope === 'home' ? '~/.paradigm/agents' : '.paradigm/agents';
  return {
    id: scope === 'home' ? 'v9-home-agents' : 'v9-project-agents',
    introducedIn: V9,
    scope,
    description: scope === 'home'
      ? `In ${where}: the six default profiles get the 9.0 definition fields; every agent Paradigm ships loses personality, expertise, transferable, contexts and behaviors (after a backup of the whole file) and gains \`tier\` when it has none; shipped agents off the default roster are benched, not deleted. id, role and permissions are never changed; an agent Paradigm does not ship is not touched`
      : `In ${where}: the six default profiles get the 9.0 definition fields and lose personality, expertise, transferable, contexts and behaviors, after a backup of the whole file. id, role and permissions are never changed; other profiles and roster.yaml are not touched`,
    category: 'agent',
    auto: true,
    async check(rootDir, ctx) {
      const { plan } = planAgents(rootDir, scope);
      return checkOf(shown(plan, ctx?.verbose), `8.x agent profiles in ${where}`, `No 8.x profile to change in ${where}`);
    },
    async apply(rootDir, opts, ctx) {
      const { plan, writes } = planAgents(rootDir, scope);
      if (!opts.dryRun) {
        for (const w of writes) {
          if (ctx) backupFile(ctx, rootDir, w.rel);
          atomicWrite(rootDir, w.rel, w.text);
        }
      }
      return resultOf(shown(plan, ctx?.verbose), opts.dryRun === true, `bring agent profiles in ${where} to the 9.0 shape`);
    },
    async derive(rootDir) {
      const { worklist } = planAgents(rootDir, scope);
      if (scope === 'project') {
        // A project copy of a default role under .claude/agents shadows the plugin's 9.0 definition. Never rewritten: Paradigm did not generate it.
        for (const id of DEFAULT_ROSTER) {
          const rel = `.claude/agents/${id}.md`;
          const abs = boundedPath(rootDir, rel);
          if (abs && fs.existsSync(abs)) {
            worklist.push({
              id: `agent-project-copy:${rel}`, kind: 'agent-project-copy', target: rel, file: rel, role: 'architect',
              why: `A project agent file named ${id} takes the place of the definition the Paradigm plugin ships, so this role runs without the 9.0 brief and receipt sections. Paradigm did not write it and does not change it: delete it to use the shipped ${id}, or keep it knowingly.`,
            });
          }
        }
      }
      return worklist;
    },
  };
}

// ─── Notebooks ──────────────────────────────────────────────────────

const envCache = new Map<string, { at: number; env: WriteNoteEnv }>();

/** The repository as the note writer checks a trigger against it. One build per root per run (a few seconds on a large tree). */
async function projectNoteEnv(rootDir: string): Promise<WriteNoteEnv> {
  const key = path.resolve(rootDir);
  const hit = envCache.get(key);
  if (hit && Date.now() - hit.at < 60_000) return hit.env;
  const { noteEnv } = await import('../notebook/triggers.js');
  const env = await noteEnv(key);
  envCache.set(key, { at: Date.now(), env });
  return env;
}

/** Test seam: forget the cached project file list and symbol index. */
export function resetV9StepCaches(): void {
  envCache.clear();
}

/**
 * The home has no project: no file list and no symbols, so only a medium can
 * be derived there. The index is an empty one (the proposer and the validator
 * only look symbols up in it).
 */
function homeNoteEnv(rootDir: string): WriteNoteEnv {
  return { rootDir, files: [], index: { bySymbol: new Map() } as unknown as WriteNoteEnv['index'] };
}

/** The grouped dry-run line for each way a derived trigger is found. */
const CLEANUP_KIND = 'remove a keyword trigger 9.0.0 derived (the note is untriggered again)';
const NOTE_TRIGGER_KIND: Record<TriggerProposal['by'], string> = {
  path: 'add a file trigger (a path the note names)',
  basename: 'add a file trigger (a file name found once in the repository)',
  symbol: 'add a symbol trigger (a symbol the note names)',
  keyword: 'add a medium trigger (a keyword, in a project note)',
};

interface NotePlanItem {
  rel: string;
  proposal: TriggerProposal;
  text: string;
  next: string;
}

function oneLine(value: unknown): string {
  return String(value ?? '').replace(/\s+/g, ' ').trim();
}

async function planNotebooks(rootDir: string, scope: MigrationScope): Promise<{ plan: Plan; items: NotePlanItem[]; summary: string }> {
  const plan = emptyPlan();
  const items: NotePlanItem[] = [];
  const dirAbs = boundedPath(rootDir, '.paradigm/notebooks');
  if (!dirAbs || !fs.existsSync(dirAbs)) return { plan, items, summary: 'no notebooks folder' };
  const env = scope === 'home' ? homeNoteEnv(rootDir) : await projectNoteEnv(rootDir);
  const report = proposeTriggers(env, { agents: DEFAULT_ROSTER });
  const dirReal = fs.realpathSync.native(dirAbs);
  const rootReal = fs.realpathSync.native(rootDir);
  const pathsByAgent = new Map<string, Map<string, string>>();
  const kinds = new Map<string, string[]>();
  for (const proposal of report.proposals) {
    if (scope === 'project' && proposal.home !== 'repo') continue;
    let paths = pathsByAgent.get(proposal.agent);
    if (!paths) {
      paths = loadNotebookEntriesWithPaths(proposal.agent, rootDir).paths;
      pathsByAgent.set(proposal.agent, paths);
    }
    const abs = paths.get(proposal.id);
    if (!abs) continue;
    let fileReal: string;
    try { fileReal = fs.realpathSync.native(abs); } catch { continue; }
    // Only entries stored under this root's notebooks folder are this step's: never the other home.
    if (!isInside(fileReal, dirReal)) continue;
    const rel = path.relative(rootReal, fileReal).split(path.sep).join('/');
    const file = readDataFile(rootDir, rel);
    if (!file.ok) { plan.left.push({ file: rel, why: file.says }); continue; }
    const parsed = loadYamlData(file.text);
    if (!parsed.ok) { plan.left.push({ file: rel, why: parsed.says }); continue; }
    const entry = parsed.value;
    if ('trigger' in entry || 'trigger_derived' in entry) { plan.left.push({ file: rel, why: 'it already has a `trigger` key that does not read as one: for a person to fix' }); continue; }
    const context = String(entry.context ?? '');
    if (!context.trim() || oneLine(context) !== context.trim() || context.trim().length > NOTE_CONTEXT_MAX) {
      plan.left.push({ file: rel, why: `its context is not one line of ${NOTE_CONTEXT_MAX} characters or less, which a triggered note needs: left untriggered` });
      continue;
    }
    const checked = validateTrigger(proposal.propose, { ...env, userHome: scope === 'home' });
    if (!checked.ok) { plan.left.push({ file: rel, why: 'the derived trigger matches nothing here any more' }); continue; }
    // Appended, never re-dumped: the note's text, provenance, counters and key order stay byte for byte.
    const addition = yaml.dump({ trigger: checked.items, trigger_derived: true }, { lineWidth: 120, noRefs: true, sortKeys: false });
    const next = `${file.text.replace(/\n*$/, '')}\n${addition}`;
    const after = loadYamlData(next);
    if (!after.ok || !sameJson(after.value, { ...entry, trigger: checked.items, trigger_derived: true })) {
      plan.left.push({ file: rel, why: 'its layout does not take an appended key without changing what it holds' });
      continue;
    }
    plan.files.push(`${rel}: add trigger ${checked.items.map((t: NoteTrigger) => formatTriggerItem(t)).join(', ')} with trigger_derived: true (from a ${proposal.by}); nothing else in the file changes`);
    kinds.set(NOTE_TRIGGER_KIND[proposal.by], [...(kinds.get(NOTE_TRIGGER_KIND[proposal.by]) ?? []), proposal.id]);
    plan.modified.push(rel);
    items.push({ rel, proposal, text: file.text, next });
  }
  plan.lines.push(...groupLines(kinds, 'note'));
  const summary = `${report.read} notes of the default roster read; ${report.alreadyTriggered} already triggered; ${report.skipped} external or retired (not touched); ${report.none} with no derivable trigger (left untriggered)${report.withheld > 0 ? `; ${report.withheld} of those had keyword words only, which a user-home note does not take` : ''}`;
  if (report.read > 0) plan.lines.unshift(summary);
  // A user-home note stays untriggered by design: say how a person gives one a trigger, once, as the last line.
  if (scope === 'home' && report.none > 0) {
    plan.lines.push('Untriggered notes stay as they are. To give one a trigger, run `paradigm notebook trigger <agent> <id> --trigger <kind:value>`; to see the triggers that could be derived where a note\'s paths resolve, run `paradigm notebook triggers --propose` in a project');
  }
  return { plan, items, summary };
}

function notebooksStep(scope: MigrationScope): MigrationStep {
  const where = scope === 'home' ? '~/.paradigm/notebooks' : '.paradigm/notebooks';
  return {
    id: scope === 'home' ? 'v9-home-notebooks' : 'v9-project-notebooks',
    introducedIn: V9,
    scope,
    description: `Add a derived trigger (trigger_derived: true) to the untriggered notes of the six default agents in ${where}. A note's text is never changed; external and retired notes and other agents' notes are not touched; counters stay in the files and are no longer read`,
    category: 'schema',
    auto: true,
    async check(rootDir, ctx) {
      const { plan } = await planNotebooks(rootDir, scope);
      return checkOf(shown(plan, ctx?.verbose), `notes in ${where} that can take a derived trigger`, `No note in ${where} needs a derived trigger`);
    },
    async apply(rootDir, opts, ctx) {
      const { plan, items } = await planNotebooks(rootDir, scope);
      if (!opts.dryRun) {
        for (const item of items) {
          if (ctx) backupFile(ctx, rootDir, item.rel);
          atomicWrite(rootDir, item.rel, item.next);
        }
        envCache.delete(path.resolve(rootDir));
      }
      return resultOf(shown(plan, ctx?.verbose), opts.dryRun === true, `add derived triggers to notes in ${where}`);
    },
  };
}

// ─── Notebooks, 9.0.1: take back the keyword triggers 9.0.0 derived where 9.0.1 derives none ──

/**
 * A trigger 9.0.0 appended that 9.0.1 would not derive: `trigger_derived: true` and only
 * keyword mediums the scope no longer takes (every medium at home; a project keeps
 * `KEYWORD_MEDIUMS_KEPT`). The note is restored to untriggered by removing exactly the
 * appended lines, and only when what remains parses to the note it was without them.
 */
function planNotebookCleanup(rootDir: string, scope: MigrationScope): { plan: Plan; items: Array<{ rel: string; next: string }> } {
  const plan = emptyPlan();
  const items: Array<{ rel: string; next: string }> = [];
  const kinds = new Map<string, string[]>();
  const dirAbs = boundedPath(rootDir, '.paradigm/notebooks');
  if (!dirAbs || !fs.existsSync(dirAbs)) return { plan, items };
  for (const agent of DEFAULT_ROSTER) {
    for (const name of listDir(rootDir, `.paradigm/notebooks/${agent}`).filter((f) => f.endsWith('.yaml'))) {
      const rel = `.paradigm/notebooks/${agent}/${name}`;
      const file = readDataFile(rootDir, rel);
      if (!file.ok) continue;
      const parsed = loadYamlData(file.text);
      if (!parsed.ok || parsed.aliases) continue;
      const entry = parsed.value;
      // Exactly one trigger: a note with more than one is never changed here, whatever its items are.
      if (entry.trigger_derived !== true || !Array.isArray(entry.trigger) || entry.trigger.length !== 1) continue;
      const dropped = (entry.trigger as unknown[]).every((item) => {
        if (!item || typeof item !== 'object' || Object.keys(item).length !== 1 || typeof (item as { medium?: unknown }).medium !== 'string') return false;
        const medium = (item as { medium: string }).medium;
        return scope === 'home' || !(KEYWORD_MEDIUMS_KEPT as readonly string[]).includes(medium);
      });
      if (!dropped) continue;
      const addition = yaml.dump({ trigger: entry.trigger, trigger_derived: true }, { lineWidth: 120, noRefs: true, sortKeys: false });
      if (!file.text.endsWith(`\n${addition}`)) {
        plan.left.push({ file: rel, why: 'its trigger is not the one 9.0.0 appended at its end: for a person to check' });
        continue;
      }
      const next = file.text.slice(0, file.text.length - addition.length);
      const { trigger: _trigger, trigger_derived: _derived, ...rest } = entry;
      const after = loadYamlData(next);
      if (!after.ok || !sameJson(after.value, rest)) {
        plan.left.push({ file: rel, why: 'removing its trigger would change what else it holds: for a person to check' });
        continue;
      }
      const removed = (entry.trigger as NoteTrigger[]).map((t) => formatTriggerItem(t)).join(', ');
      plan.files.push(`${rel}: remove trigger ${removed} and trigger_derived: true (a keyword 9.0.0 derived, which 9.0.1 does not derive here); the note is untriggered again`);
      kinds.set(CLEANUP_KIND, [...(kinds.get(CLEANUP_KIND) ?? []), entry.id ? String(entry.id) : rel]);
      plan.modified.push(rel);
      items.push({ rel, next });
    }
  }
  plan.lines.push(...groupLines(kinds, 'note'));
  return { plan, items };
}

function notebookCleanupStep(scope: MigrationScope): MigrationStep {
  const where = scope === 'home' ? '~/.paradigm/notebooks' : '.paradigm/notebooks';
  return {
    id: scope === 'home' ? 'v9-0-1-home-notebook-triggers' : 'v9-0-1-project-notebook-triggers',
    introducedIn: '9.0.1',
    scope,
    description: `In ${where}: remove a keyword trigger that 9.0.0 derived (trigger_derived: true) and that 9.0.1 no longer derives${scope === 'home' ? ' (every medium at home)' : ' (any medium but rendered and access)'}; the note is untriggered again. Hand-written triggers and path or symbol triggers are never touched`,
    category: 'schema',
    auto: true,
    async check(rootDir, ctx) {
      const { plan } = planNotebookCleanup(rootDir, scope);
      return checkOf(shown(plan, ctx?.verbose), `notes in ${where} with a keyword trigger 9.0.1 no longer derives`, `No note in ${where} has a keyword trigger 9.0.1 no longer derives`);
    },
    async apply(rootDir, opts, ctx) {
      const { plan, items } = planNotebookCleanup(rootDir, scope);
      if (!opts.dryRun) {
        for (const item of items) {
          if (ctx) backupFile(ctx, rootDir, item.rel);
          atomicWrite(rootDir, item.rel, item.next);
        }
      }
      return resultOf(shown(plan, ctx?.verbose), opts.dryRun === true, `take back the keyword triggers 9.0.0 derived in ${where}`);
    },
  };
}

// ─── Habits ─────────────────────────────────────────────────────────

type ShippedHabit = Record<string, unknown>;
const SHIPPED_REMOVED = removedSeedHabits as unknown as Record<string, ShippedHabit[]>;
/** `check` is left out: `legacy-tool-names` rewrote the tool names in it on projects migrated since 8.3. */
const HABIT_TEXT_KEYS = ['name', 'description', 'category', 'trigger', 'severity', 'enabled'] as const;

/** A habit entry is the copy of a removed seed when its id is on the list and its text equals what was shipped. */
export function removedSeedState(habit: unknown): 'not-removed' | 'shipped-copy' | 'edited' {
  if (!habit || typeof habit !== 'object' || Array.isArray(habit)) return 'not-removed';
  const h = habit as Record<string, unknown>;
  if (typeof h.id !== 'string' || !REMOVED_SEED_HABIT_IDS.includes(h.id)) return 'not-removed';
  const shipped = SHIPPED_REMOVED[h.id] ?? [];
  const same = shipped.some((s) => HABIT_TEXT_KEYS.every((k) => sameJson(h[k] ?? (k === 'enabled' ? true : undefined), s[k] ?? (k === 'enabled' ? true : undefined))));
  return same ? 'shipped-copy' : 'edited';
}

/**
 * Cut the block-list items of `habits:` whose index is in `drop` out of the
 * text, line by line, so comments and the other entries stay as written.
 * Null when the file is not laid out as a block list this can cut safely;
 * the caller then re-dumps.
 */
export function cutHabitItems(text: string, drop: ReadonlySet<number>): string | null {
  const lines = text.split('\n');
  const start = lines.findIndex((l) => /^habits:\s*(#.*)?$/.test(l));
  if (start < 0) return null;
  let indent = -1;
  let index = -1;
  const out: string[] = lines.slice(0, start + 1);
  let dropping = false;
  // Blank and comment lines wait for the line after them: a comment above a kept entry stays, one above or inside a dropped entry goes.
  let pending: string[] = [];
  let i = start + 1;
  for (; i < lines.length; i++) {
    const line = lines[i];
    if (line.trim() === '' || /^\s*#/.test(line)) { pending.push(line); continue; }
    const lead = line.length - line.trimStart().length;
    const item = /^\s*- /.test(line);
    if (indent < 0) {
      if (!item) return null;
      indent = lead;
    }
    if (lead < indent || (lead === indent && !item)) break; // the list ended
    if (lead === indent && item) {
      index++;
      dropping = drop.has(index);
    }
    if (!dropping) out.push(...pending, line);
    pending = [];
  }
  out.push(...pending, ...lines.slice(i));
  return out.join('\n');
}

function planHabits(rootDir: string): { plan: Plan; yamlWrite: { rel: string; text: string } | null; removals: string[]; worklist: WorklistItem[] } {
  const plan = emptyPlan();
  const worklist: WorklistItem[] = [];
  const removals: string[] = [];
  let yamlWrite: { rel: string; text: string } | null = null;
  const blocks: string[] = [];
  const edited = (rel: string, id: string): void => {
    plan.left.push({ file: rel, why: `${id} is a habit 9.0 removed, but this copy was edited` });
    worklist.push({
      id: `habit-edited:${rel}:${id}`, kind: 'habit-edited', target: `${rel} ${id}`, file: rel,
      why: `9.0 removed the seed habit ${id} (it could not fire, or tested something other than it said) and ignores this entry. It differs from the shipped text, so it was left: delete it, or keep what you changed under a new id.`,
    });
  };

  const relYaml = '.paradigm/habits.yaml';
  const file = readDataFile(rootDir, relYaml);
  if (file.ok) {
    const parsed = loadYamlData(file.text);
    if (!parsed.ok) plan.left.push({ file: relYaml, why: parsed.says });
    else {
      const habits = Array.isArray(parsed.value.habits) ? (parsed.value.habits as unknown[]) : [];
      const drop = new Set<number>();
      const ids: string[] = [];
      habits.forEach((h, i) => {
        const state = removedSeedState(h);
        const id = String((h as Record<string, unknown> | null)?.id ?? '');
        if (state === 'shipped-copy') { drop.add(i); ids.push(id); }
        else if (state === 'edited') edited(relYaml, id);
        else if (h && typeof h === 'object' && (h as Record<string, unknown>).severity === 'block' && (h as Record<string, unknown>).enabled !== false) blocks.push(`${relYaml}: ${id}`);
      });
      if (drop.size > 0) {
        const expected = { ...parsed.value, habits: habits.filter((_, i) => !drop.has(i)) };
        let next = cutHabitItems(file.text, drop);
        const cut = next !== null ? loadYamlData(next) : null;
        let how = 'the other lines are kept as written';
        if (!cut || !cut.ok || !sameJson({ ...cut.value, habits: Array.isArray(cut.value.habits) ? cut.value.habits : [] }, expected)) {
          if (parsed.aliases) {
            plan.left.push({ file: relYaml, why: 'it uses YAML anchors, which a rewrite would write out in full' });
            next = null;
          } else {
            next = yaml.dump(expected, { lineWidth: 120, noRefs: true, sortKeys: false });
            how = 'the file is rewritten without its comments';
          }
        }
        if (next !== null) {
          plan.lines.push(`${relYaml}: remove ${ids.join(', ')} (${plural(ids.length, 'copy', 'copies')} of seed habits 9.0 deleted; ${how}; overrides are not touched)`);
          plan.modified.push(relYaml);
          yamlWrite = { rel: relYaml, text: next };
        }
      }
    }
  } else if (file.reason !== 'missing') plan.left.push({ file: relYaml, why: file.says });

  for (const name of listDir(rootDir, '.paradigm/habits').filter((f) => f.endsWith('.habit'))) {
    const rel = `.paradigm/habits/${name}`;
    const f = readDataFile(rootDir, rel);
    if (!f.ok) { plan.left.push({ file: rel, why: f.says }); continue; }
    const parsed = loadYamlData(f.text);
    if (!parsed.ok) continue; // not a habit the loader reads: not this step's
    const state = removedSeedState(parsed.value);
    const id = String(parsed.value.id ?? '');
    if (state === 'shipped-copy') {
      plan.lines.push(`${rel}: remove (a copy of the seed habit ${id}, which 9.0 deleted; moved to the backup)`);
      plan.removed.push(rel);
      removals.push(rel);
    } else if (state === 'edited') edited(rel, id);
    else if (parsed.value.severity === 'block' && parsed.value.enabled !== false) blocks.push(`${rel}: ${id}`);
  }
  for (const b of blocks) plan.lines.push(`Kept, and since 9.0 a \`block\` habit can block at Stop: ${b}`);
  return { plan, yamlWrite, removals, worklist };
}

function habitsStep(scope: MigrationScope): MigrationStep {
  const where = scope === 'home' ? '~/.paradigm' : '.paradigm';
  return {
    id: scope === 'home' ? 'v9-home-habits' : 'v9-project-habits',
    introducedIn: V9,
    scope,
    description: `Remove copies of the seed habits 9.0 deleted from ${where}/habits.yaml and ${where}/habits/*.habit where the entry equals the shipped text. Your own habits, edited copies, disabled stubs and overrides are not touched`,
    category: 'schema',
    auto: true,
    async check(rootDir) {
      const { plan } = planHabits(rootDir);
      return checkOf(plan, `copies of removed seed habits in ${where}`, `No copy of a removed seed habit in ${where}`);
    },
    async apply(rootDir, opts, ctx) {
      const { plan, yamlWrite, removals } = planHabits(rootDir);
      if (!opts.dryRun && ctx) {
        if (yamlWrite) {
          backupFile(ctx, rootDir, yamlWrite.rel);
          atomicWrite(rootDir, yamlWrite.rel, yamlWrite.text);
        }
        for (const rel of removals) {
          if (!removeAfterBackup(ctx.backupDir, rootDir, rel)) plan.left.push({ file: rel, why: 'its backup could not be verified, so it was not removed' });
        }
      }
      return resultOf(plan, opts.dryRun === true, `remove copies of deleted seed habits from ${where}`);
    },
    async derive(rootDir) {
      return planHabits(rootDir).worklist;
    },
  };
}

// ─── Protocols ──────────────────────────────────────────────────────

const PROTOCOL_DIR = '.paradigm/protocols';
const ROLE_OF_MEDIUM: Record<string, string> = { rendered: 'designer', access: 'security', document: 'reviewer', message: 'reviewer' };

function clean(value: unknown, max: number): string {
  return String(value ?? '').replace(/[\u0000-\u0008\u000b-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2060-\u206f\ufeff]/g, '').slice(0, max);
}

interface ProtocolPlanItem {
  rel: string;
  agent: string;
  trigger: NoteTrigger[];
  context: string;
  snippet: string;
  concepts: string[];
  tags: string[];
}

/**
 * What a protocol file would become. A path in a protocol is only ever looked
 * up in the project's own file list (root-relative, existing files): a target
 * that climbs out (`../../x`), is absolute or holds a placeholder is never
 * resolved, read or made into a trigger.
 */
export function judgeProtocol(text: string, env: Pick<WriteNoteEnv, 'files' | 'index'>): { convert: Omit<ProtocolPlanItem, 'rel'> } | { left: string } {
  const parsed = loadYamlData(text);
  if (!parsed.ok) return { left: parsed.says };
  const p = parsed.value;
  if (typeof p.id !== 'string' || typeof p.name !== 'string') return { left: 'it has no id or name' };
  if (p.status === 'broken' || p.status === 'deprecated') return { left: `its status is ${p.status}` };
  const files = new Set(env.files);
  const candidates: unknown[] = [p.exemplar];
  const steps = Array.isArray(p.steps) ? (p.steps as unknown[]) : [];
  for (const s of steps) {
    if (s && typeof s === 'object') candidates.push((s as Record<string, unknown>).target, (s as Record<string, unknown>).template_from);
  }
  const trigger: NoteTrigger[] = [];
  for (const c of candidates) {
    if (typeof c !== 'string' || c.length > 400) continue;
    const token = c.replace(/\\/g, '/').replace(/^\.\//, '');
    if (path.posix.isAbsolute(token) || token.split('/').includes('..') || /[{}*?]/.test(token)) continue;
    if (files.has(token) && isNoteGlob(token) && !trigger.some((t) => 'file' in t && t.file === token) && trigger.length < 3) trigger.push({ file: token });
  }
  for (const s of Array.isArray(p.symbols) ? (p.symbols as unknown[]) : []) {
    if (typeof s === 'string' && env.index.bySymbol.has(s) && !trigger.some((t) => 'symbol' in t && t.symbol === s) && trigger.length < 3) trigger.push({ symbol: s });
  }
  if (trigger.length === 0) return { left: 'its steps name no file or symbol that exists here' };
  const firstFile = trigger.find((t): t is { file: string } => 'file' in t);
  const agent = firstFile ? ROLE_OF_MEDIUM[mediumOfFile(firstFile.file)] ?? 'builder' : 'builder';
  const name = oneLine(clean(p.name, 80));
  const body: string[] = [];
  if (p.description) body.push(oneLine(clean(p.description, 400)), '');
  body.push('Steps:');
  steps.slice(0, 20).forEach((s, i) => {
    if (!s || typeof s !== 'object') return;
    const st = s as Record<string, unknown>;
    const head = [clean(st.action, 40), clean(st.target, 200)].filter(Boolean).join(' ');
    const from = st.template_from ? ` (modelled on ${clean(st.template_from, 200)})` : '';
    const notes = st.notes ? `: ${oneLine(clean(st.notes, 500))}` : '';
    body.push(`${i + 1}. ${head}${from}${notes}`);
  });
  const slug = p.id.toLowerCase().replace(/^p-/, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60) || 'protocol';
  return {
    convert: {
      agent,
      trigger,
      context: `When the task is: ${name}`.slice(0, NOTE_CONTEXT_MAX),
      snippet: body.join('\n').slice(0, 6000),
      concepts: [`protocol-${slug}`],
      tags: ['from-protocol'],
    },
  };
}

async function planProtocols(rootDir: string): Promise<{ plan: Plan; items: ProtocolPlanItem[]; undecided: Array<{ rel: string; why: string }> }> {
  const plan = emptyPlan();
  const items: ProtocolPlanItem[] = [];
  const undecided: Array<{ rel: string; why: string }> = [];
  const names = listDir(rootDir, PROTOCOL_DIR).filter((f) => f.endsWith('.protocol'));
  if (names.length === 0) return { plan, items, undecided };
  const env = await projectNoteEnv(rootDir);
  for (const name of names) {
    const rel = `${PROTOCOL_DIR}/${name}`;
    const file = readDataFile(rootDir, rel);
    if (!file.ok) { undecided.push({ rel, why: file.says }); continue; }
    const verdict = judgeProtocol(file.text, env);
    if ('left' in verdict) { undecided.push({ rel, why: verdict.left }); continue; }
    items.push({ rel, ...verdict.convert });
    plan.lines.push(`${rel}: becomes a project note for ${verdict.convert.agent}, trigger ${verdict.convert.trigger.map(formatTriggerItem).join(', ')} (trigger_derived: true); the protocol file moves to the backup`);
    plan.created.push(`.paradigm/notebooks/${verdict.convert.agent}/ (a note from ${name})`);
    plan.removed.push(rel);
  }
  for (const u of undecided) plan.lines.push(`${u.rel}: left in place and listed for a person (${u.why})`);
  return { plan, items, undecided };
}

const v9Protocols: MigrationStep = {
  id: 'v9-protocols',
  introducedIn: V9,
  description: 'A protocol whose steps name files or symbols that exist becomes a project note with that trigger; the protocol file moves to the backup. Any other protocol is left in place and listed for a person',
  category: 'format',
  auto: true,
  async check(rootDir) {
    const { plan, items } = await planProtocols(rootDir);
    return items.length > 0
      ? { needed: true, reason: `${plural(items.length, 'protocol')} can become a note`, details: plan.lines }
      : { needed: false, reason: 'No protocol can be converted', ...(plan.lines.length ? { details: plan.lines } : {}) };
  },
  async apply(rootDir, opts, ctx) {
    const { plan, items } = await planProtocols(rootDir);
    if (opts.dryRun) {
      return { status: 'skipped', message: `Would convert ${plural(items.length, 'protocol')} to project notes and move ${items.length === 1 ? 'it' : 'them'} to the backup`, filesCreated: plan.created, filesModified: plan.removed.map((f) => `${f} (removed)`) };
    }
    if (items.length === 0 || !ctx) return { status: 'skipped', message: 'No protocol can be converted' };
    const env = await projectNoteEnv(rootDir);
    const created: string[] = [];
    const left: string[] = [];
    let converted = 0;
    for (const item of items) {
      try {
        const written = writeNote({
          agentId: item.agent, context: item.context, snippet: item.snippet, concepts: item.concepts, tags: item.tags,
          trigger: item.trigger, scope: 'project', provenance: { source: 'protocol', createdBy: 'paradigm-migrate' },
        }, env);
        const noteRel = path.relative(fs.realpathSync.native(rootDir), fs.realpathSync.native(written.filePath)).split(path.sep).join('/');
        // The trigger came from the migration, not from a person: mark it so (the writer cannot).
        const text = fs.readFileSync(written.filePath, 'utf8');
        if (!/^trigger_derived:/m.test(text)) atomicWrite(rootDir, noteRel, `${text.replace(/\n*$/, '')}\ntrigger_derived: true\n`);
        if (removeAfterBackup(ctx.backupDir, rootDir, item.rel)) {
          created.push(noteRel);
          converted++;
        } else {
          // The protocol could not be moved to the backup, so it is still a protocol: the note made
          // from it is taken back, or the next run would convert the same protocol again beside it (review N4).
          try { removeStateFile(written.filePath, { root: rootDir }); } catch { /* reported as left */ }
          left.push(item.rel);
        }
      } catch (err) {
        if (!(err instanceof NoteWriteError)) throw err;
        left.push(item.rel);
      }
    }
    envCache.delete(path.resolve(rootDir));
    // The generated protocols/index.yaml is left to the reindex follow-up: rebuilding it here would
    // also re-validate, and rewrite the `status` of, the protocols this step leaves for a person.
    return {
      status: converted > 0 ? 'applied' : 'skipped',
      message: `Converted ${plural(converted, 'protocol')} to project notes; the protocol files are in the backup`,
      filesCreated: created,
      filesLeft: left,
    };
  },
  // Every protocol that cannot be converted is a person's to decide; computed on read, so it goes when the file does.
  // Once the step has run it does not run again, so a protocol that only became convertible later is listed too.
  async derive(rootDir, ctx) {
    const { undecided, items } = await planProtocols(rootDir);
    const ran = ctx?.state?.applied.some((a) => a.id === 'v9-protocols') === true;
    const late = ran ? items.map((i) => ({ rel: i.rel, why: 'it names files that exist, and the conversion step has already run here (`paradigm migrate --only v9-protocols --force` converts it)' })) : [];
    return [...undecided, ...late].map(({ rel, why }) => ({
      id: `protocol-undecided:${rel}`, kind: 'protocol-undecided', target: rel, file: rel, role: 'documentor',
      why: `Not converted: ${why}. 9.0 no longer delivers protocols (\`paradigm_protocol\` keeps get and search until 10.0). Rewrite it as a note with a trigger (\`paradigm notebook add <agent> --trigger file:<glob>\`) or as a situation on the flow it describes, or delete it.`,
    }));
  },
};

// ─── Graduation ─────────────────────────────────────────────────────

const GRADUATION_FILE = '.paradigm/graduation.yaml';
const GRADUATION_FAILURES = '.paradigm/.graduation-failures';
const SESSIONS_DIR = '.paradigm/.sessions';
/** The names hooks before 9.0 wrote there: `<session>.<kind>` files, the count caches, the learn-path cache, temp files. */
const SESSION_FILE_NAME = /^\.?[A-Za-z0-9][A-Za-z0-9._%@+#$~()\[\]-]{0,250}$/;
const SESSION_FILES_MAX = 5000;

function planGraduation(rootDir: string): { plan: Plan; files: string[]; note: string | null } {
  const plan = emptyPlan();
  const files: string[] = [];
  const file = readDataFile(rootDir, GRADUATION_FILE);
  if (file.ok) files.push(GRADUATION_FILE);
  else if (file.reason !== 'missing') plan.left.push({ file: GRADUATION_FILE, why: file.says });
  for (const name of listDir(rootDir, GRADUATION_FAILURES)) files.push(`${GRADUATION_FAILURES}/${name}`);
  for (const rel of files) {
    plan.lines.push(`${rel}: remove (habit graduation was removed in 9.0 and nothing reads this; moved to the backup)`);
    plan.removed.push(rel);
  }
  // Session files hooks before 9.0 kept in the workspace. Since 9.0 that state is in the machine home (#session-state)
  // and no hook reads `.paradigm/.sessions/`: Paradigm's own files there go to the backup. Only plain files with the
  // names the hooks wrote; a link or a folder is left where it is and said.
  const sessionFiles = listDir(rootDir, SESSIONS_DIR).filter((n) => SESSION_FILE_NAME.test(n)).slice(0, SESSION_FILES_MAX);
  let sessionLinks = 0;
  for (const name of sessionFiles) {
    const rel = `${SESSIONS_DIR}/${name}`;
    try {
      const abs = boundedPath(rootDir, rel);
      const st = abs ? fs.lstatSync(abs) : null;
      if (!st || !st.isFile()) {
        if (st?.isSymbolicLink()) sessionLinks++;
        continue;
      }
    } catch {
      continue;
    }
    files.push(rel);
    plan.removed.push(rel);
  }
  const moved = plan.removed.filter((r) => r.startsWith(`${SESSIONS_DIR}/`)).length;
  if (moved > 0) plan.lines.push(`${SESSIONS_DIR}/: remove ${plural(moved, 'file')} (session state lives in the machine home since 9.0 and no hook reads this folder; moved to the backup)`);
  if (sessionLinks > 0) plan.left.push({ file: SESSIONS_DIR, why: `${plural(sessionLinks, 'symbolic link')} in it left where ${sessionLinks === 1 ? 'it is' : 'they are'}: nothing reads or follows them; remove by hand` });
  // An override naming the removed check is ignored by 9.0's readers. The config is the project's: it is said, never edited.
  let note: string | null = null;
  const config = readDataFile(rootDir, '.paradigm/config.yaml');
  const parsed = config.ok ? loadYamlData(config.text) : null;
  const checks = parsed?.ok ? (parsed.value.enforcement as { checks?: Record<string, unknown> } | undefined)?.checks : undefined;
  if (checks && typeof checks === 'object' && 'graduation-tracking' in checks) {
    note = '.paradigm/config.yaml: enforcement.checks.graduation-tracking names a check 9.0 removed; it is ignored and left as written (delete the line when you like)';
    plan.lines.push(note);
  }
  return { plan, files, note };
}

const v9Graduation: MigrationStep = {
  id: 'v9-graduation',
  introducedIn: V9,
  description: 'Move the 8.x habit graduation files (.paradigm/graduation.yaml and .paradigm/.graduation-failures/) to the backup: 9.0 removed graduation and nothing reads them. A graduation-tracking override in config.yaml is ignored and left as written. Paradigm\'s own files left in .paradigm/.sessions/ go to the backup too: session state lives in the machine home since 9.0 and no hook reads that folder',
  category: 'schema',
  auto: true,
  async check(rootDir) {
    const { plan } = planGraduation(rootDir);
    return checkOf(plan, 'habit graduation and workspace session files left by 8.x', 'No habit graduation or workspace session files');
  },
  async apply(rootDir, opts, ctx) {
    const { plan, files } = planGraduation(rootDir);
    if (!opts.dryRun && ctx) {
      for (const rel of files) {
        if (!removeAfterBackup(ctx.backupDir, rootDir, rel)) plan.left.push({ file: rel, why: 'its backup could not be verified, so it was not removed' });
      }
      // The folder goes only when it is empty: a file this step did not list (a link, a subfolder) stays where it is.
      for (const rel of [GRADUATION_FAILURES, SESSIONS_DIR]) {
        const dir = boundedPath(rootDir, rel);
        try {
          if (dir && fs.lstatSync(dir).isDirectory() && fs.readdirSync(dir).length === 0) safeRemoveDir(dir, { root: rootDir, emptyOnly: true });
        } catch { /* not there */ }
      }
    }
    return resultOf(plan, opts.dryRun === true, 'move the habit graduation files and the workspace session files to the backup');
  },
};

/** The 9.0 steps, in run order (spec I3). The instruction files, hooks and the map are the evergreen steps in migrations.ts. */
export const v9Steps: MigrationStep[] = [
  v9Config,
  agentsStep('home'),
  agentsStep('project'),
  notebooksStep('home'),
  notebooksStep('project'),
  habitsStep('home'),
  habitsStep('project'),
  v9Graduation,
  v9Protocols,
  // 9.0.1: after every 9.0.0 step, since it takes back what the notebooks step derived
  notebookCleanupStep('home'),
  notebookCleanupStep('project'),
];
