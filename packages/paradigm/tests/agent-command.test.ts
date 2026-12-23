// @covers #internal-commands:entry behind cli:agent
/**
 * `paradigm agent` subcommands (src/commands/agent/index.ts) against a temp
 * project and an isolated HOME: list, show, create, sync, roster, bench and
 * activate. Asserts printed output and the .agent / roster.yaml files written.
 *
 * GLOBAL_AGENTS_DIR is resolved from os.homedir() at import time, so HOME is
 * pointed at a temp dir BEFORE the module is imported.
 */
import { describe, it, expect, beforeEach, afterEach, afterAll, vi } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import * as yaml from 'js-yaml';

const realHome = process.env.HOME;
const home = fs.mkdtempSync(path.join(os.tmpdir(), 'paradigm-agent-home-'));
process.env.HOME = home;
const globalDir = path.join(home, '.paradigm', 'agents');

const {
  agentListCommand,
  agentShowCommand,
  agentCreateCommand,
  agentRosterCommand,
  agentBenchCommand,
  agentActivateCommand,
} = await import('../src/commands/agent/index.js');

let root: string;
let cwdSpy: ReturnType<typeof vi.spyOn>;
let logSpy: ReturnType<typeof vi.spyOn>;

const out = () => logSpy.mock.calls.map(c => c.join(' ')).join('\n');
// The command logger also prints a status line; take the last JSON payload.
const lastJson = () => {
  const calls = logSpy.mock.calls.map(c => String(c[0]));
  return JSON.parse(calls.reverse().find(c => c.trimStart().startsWith('{'))!);
};
const projectAgent = (id: string) => path.join(root, '.paradigm', 'agents', `${id}.agent`);
const readAgent = (p: string) => yaml.load(fs.readFileSync(p, 'utf8')) as any;
const roster = () => (yaml.load(fs.readFileSync(path.join(root, '.paradigm', 'roster.yaml'), 'utf8')) as any).active;

function writeGlobal(id: string, extra: Record<string, unknown> = {}) {
  fs.mkdirSync(globalDir, { recursive: true });
  fs.writeFileSync(path.join(globalDir, `${id}.agent`), yaml.dump({
    id, role: `${id} role`, description: `${id} desc`, version: '1.0.0',
    personality: { style: 'rapid', risk: 'balanced', verbosity: 'concise' },
    expertise: [], transferable: [], contexts: {}, created: 'c', updated: 'u', ...extra,
  }));
}

/** The 9.0 fields of a definition (a one-sentence `purpose` makes a profile one). */
const DEFINITION = {
  purpose: 'You design the structure of a change.',
  judges: ['document', 'file'],
  observe: ['reading the plan', 'reading the files it names'],
  writes: 'paradigm-files',
  tier: { floor: 'sonnet' },
  model: 'sonnet',
};

function writeLore(day: string, file: string, data: object) {
  const dir = path.join(root, '.paradigm', 'lore', 'entries', day);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, file), yaml.dump(data));
}

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'paradigm-agent-cmd-'));
  fs.rmSync(path.join(home, '.paradigm'), { recursive: true, force: true });
  cwdSpy = vi.spyOn(process, 'cwd').mockReturnValue(root);
  logSpy = vi.spyOn(console, 'log').mockImplementation(() => {});
});

afterEach(() => {
  cwdSpy.mockRestore();
  logSpy.mockRestore();
  fs.rmSync(root, { recursive: true, force: true });
});

afterAll(() => {
  process.env.HOME = realHome;
  fs.rmSync(home, { recursive: true, force: true });
});

describe('agent create', () => {
  it('writes a project .agent in the 9.0 shape: a definition from the start, with no 8.x field', async () => {
    await agentCreateCommand('tester');
    const p = readAgent(projectAgent('tester'));
    expect(Object.keys(p)).toEqual(['id', 'role', 'description', 'version', 'purpose', 'observe', 'writes', 'rules', 'tools', 'tier']);
    expect(p).toMatchObject({
      id: 'tester', role: 'Tester agent', version: '9.0.0', writes: 'none', rules: [],
      tools: ['Read', 'Grep', 'Glob'], tier: { floor: 'sonnet' },
    });
    expect(p.purpose).toMatch(/^You /);
    expect(p.permissions).toBeUndefined();
    expect(out()).toContain('Created agent "tester"');
    // it is not "8.x, not yet migrated" the moment it is made
    logSpy.mockClear();
    await agentShowCommand('tester', { json: true });
    expect(lastJson()).toMatchObject({ id: 'tester', shape: '9.0', writes: 'none' });
    expect(lastJson()).not.toHaveProperty('next_step');
  });

  it('--global writes under HOME, with --role, --description and --deny-paths', async () => {
    await agentCreateCommand('custom', { global: true, role: 'Custom role', description: 'Mine', denyPaths: 'secrets/**, .env' });
    const p = readAgent(path.join(globalDir, 'custom.agent'));
    expect(p.role).toBe('Custom role');
    expect(p.description).toBe('Mine');
    expect(p.personality).toBeUndefined();
    expect(p.permissions).toEqual({ paths: { deny: ['secrets/**', '.env'] } });
    expect(fs.existsSync(projectAgent('custom'))).toBe(false);
  });

  it('refuses to overwrite an existing agent', async () => {
    await agentCreateCommand('builder', { role: 'First' });
    await agentCreateCommand('builder', { role: 'Second' });
    expect(out()).toContain('already exists');
    expect(readAgent(projectAgent('builder')).role).toBe('First');
  });
});

describe('agent list', () => {
  it('reports when there are no profiles', async () => {
    await agentListCommand({ json: true });
    expect(lastJson()).toEqual({ count: 0, agents: [] });
    await agentListCommand();
    expect(out()).toContain('No .agent profiles found');
  });

  it('merges global and project profiles, project overriding global', async () => {
    writeGlobal('architect');
    writeGlobal('builder');
    await agentCreateCommand('builder', { role: 'Project builder' });
    await agentListCommand({ json: true });
    const res = lastJson();
    expect(res.count).toBe(2);
    expect(res.agents.find((a: any) => a.id === 'builder').role).toBe('Project builder');

    await agentListCommand({ json: true, global: true });
    expect(lastJson().agents.find((a: any) => a.id === 'builder').role).toBe('builder role');

    await agentListCommand({ json: true, project: true });
    expect(lastJson().agents.map((a: any) => a.id)).toEqual(['builder']);
  });

  it('plain output shows what a 9.0 definition holds, and marks partners that are not installed', async () => {
    writeGlobal('architect', {
      ...DEFINITION,
      expertise: [{ symbol: '#a', confidence: 0.9, sessions: 2, lastTouch: 't' }],
      partners: [{ id: 'builder' }, { id: 'ghost' }],
    });
    fs.mkdirSync(path.join(root, '.paradigm'), { recursive: true });
    fs.writeFileSync(path.join(root, '.paradigm', 'roster.yaml'), yaml.dump({ version: '1.0', active: ['builder'] }));
    writeGlobal('builder', { ...DEFINITION, model: undefined });
    await agentListCommand();
    const text = out();
    expect(text).toContain('You design the structure of a change.');
    expect(text).toContain('Judges: document, file | Writes: paradigm-files | Tier: sonnet floor, runs on sonnet');
    expect(text).toContain("Tier: sonnet floor, inherits the session's model");
    expect(text).toContain('On the bench | ~/.paradigm/agents/architect.agent');
    expect(text).toContain('On the roster | ~/.paradigm/agents/builder.agent');
    expect(text).toMatch(/Partners: builder, ghost/);
    expect(text).toContain('not installed');
    // the 8.x fields are gone from the display
    expect(text).not.toMatch(/Style:|Risk:|Verbosity:|Top expertise|#a \(90%\)|Projects:/);
    expect(text).not.toContain('not yet migrated');
  });

  it('an 8.x profile still lists, labelled as not yet migrated with paradigm migrate as the next step', async () => {
    writeGlobal('architect', { expertise: [{ symbol: '#a', confidence: 0.9, sessions: 2, lastTouch: 't' }] });
    // a hand-broken profile: wrong shapes everywhere a field is read
    writeGlobal('odd', { role: 7, personality: 'x', expertise: 'none', judges: 'program', tier: 'high', partners: null });
    await agentListCommand();
    const text = out();
    expect(text).toContain('8.x profile, not yet migrated');
    expect(text).toContain('Run `paradigm migrate`');
    expect(text).not.toMatch(/Style:|Top expertise/);

    logSpy.mockClear();
    await agentListCommand({ json: true });
    const arch = lastJson().agents.find((a: any) => a.id === 'architect');
    expect(arch).toMatchObject({ shape: '8.x', standing: 'roster', scope: 'global', file: '~/.paradigm/agents/architect.agent' });
    expect(arch.next_step).toContain('paradigm migrate');
    expect(arch).not.toHaveProperty('personality');
    expect(arch).not.toHaveProperty('topExpertise');
  });
});

describe('agent list, a bundled bench profile', () => {
  it('a profile with no purpose and no 8.x field is not called unmigrated', async () => {
    fs.mkdirSync(globalDir, { recursive: true });
    fs.writeFileSync(path.join(globalDir, 'advocate.agent'), yaml.dump({ id: 'advocate', nickname: 'Jinx', role: 'Advocate', description: 'Argues.', version: '1.0.0', tier: { floor: 'opus' }, benched: true }));
    await agentListCommand();
    const text = out();
    expect(text).toContain("No 9.0 definition | Tier: opus floor, inherits the session's model");
    expect(text).toContain('On the bench | ~/.paradigm/agents/advocate.agent');
    expect(text).not.toContain('not yet migrated');
    expect(text).not.toContain('paradigm migrate');
    logSpy.mockClear();
    await agentShowCommand('advocate');
    expect(out()).toContain('Shape: a profile with no 9.0 definition');
    expect(out()).toContain('Standing: bench');
  });
});

describe('agent show', () => {
  it('reports a missing agent', async () => {
    await agentShowCommand('nobody', { json: true });
    expect(lastJson()).toEqual({ error: 'Agent "nobody" not found' });
    await agentShowCommand('nobody');
    expect(out()).toContain('Agent "nobody" not found');
  });

  it('prints a 9.0 definition: purpose, judges, observe, writes, tier, standing, file, partners, permissions', async () => {
    writeGlobal('reviewer', { partners: [{ id: 'architect' }] });
    writeGlobal('architect', {
      ...DEFINITION,
      partners: [{ id: 'reviewer', relation: 'pairs' }, { id: 'builder' }, { id: 'ghost' }],
      expertise: Array.from({ length: 22 }, (_, i) => ({ symbol: `#s${i}`, confidence: i / 100, sessions: i, lastTouch: '2026-01-01T00:00:00Z' })),
      transferable: [{ id: 'tp1', description: 'Pattern one', learnedIn: 'p1', appliedIn: ['p2'], successRate: 0.75 }],
      contexts: { myproj: { focus: ['#x'], defaultModel: 'opus', lastActive: '2026-02-02T00:00:00Z', sessionsInProject: 3 } },
      permissions: { paths: { read: ['src'], write: ['tests'], deny: ['.env'] }, tools: { allow: ['Read'], deny: ['Bash'] }, dangerous_actions: ['push'] },
    });
    writeGlobal('builder');

    await agentShowCommand('architect', { json: true });
    expect(lastJson()).toMatchObject({
      id: 'architect', shape: '9.0', purpose: 'You design the structure of a change.',
      judges: ['document', 'file'], observe: ['reading the plan', 'reading the files it names'], writes: 'paradigm-files',
      tier: { floor: 'sonnet' }, model: 'sonnet', standing: 'roster',
      file: '~/.paradigm/agents/architect.agent', scope: 'global',
    });
    expect(lastJson()).not.toHaveProperty('expertise');
    expect(lastJson()).not.toHaveProperty('personality');

    logSpy.mockClear();
    await agentShowCommand('architect');
    const text = out();
    expect(text).toContain('Purpose: You design the structure of a change.');
    expect(text).toContain('Judges: document, file');
    expect(text).toContain('Observes by: reading the plan; reading the files it names');
    expect(text).toContain('Writes: paradigm-files');
    expect(text).toContain('Tier: sonnet floor, runs on sonnet');
    expect(text).not.toContain('Receipt checked by');
    expect(text).toContain('Standing: roster');
    expect(text).toContain('File: ~/.paradigm/agents/architect.agent (global)');
    expect(text).toMatch(/reviewer .*reciprocal/);
    expect(text).toMatch(/builder .*pending/);
    expect(text).toMatch(/ghost .*not installed/);
    expect(text).toContain('Deny:');
    expect(text).toContain('Requires approval: push');
    expect(text).not.toMatch(/Expertise|Personality|Style:|tp1|myproj|Transferable|Project Contexts/);
  });

  it('an 8.x profile shows without crashing, labelled, with paradigm migrate as the next step', async () => {
    fs.mkdirSync(path.dirname(projectAgent('builder')), { recursive: true });
    fs.writeFileSync(projectAgent('builder'), yaml.dump({ id: 'builder', role: 'Builder agent', description: 'Builds.', version: '1.0.0', personality: { style: 'rapid', risk: 'balanced', verbosity: 'concise' }, expertise: [], transferable: [], contexts: {} }));
    logSpy.mockClear();
    await agentShowCommand('builder');
    const text = out();
    expect(text).toContain('Shape: 8.x profile. Not yet migrated to 9.0. Run `paradigm migrate`');
    expect(text).toContain('File: .paradigm/agents/builder.agent (project)');
    expect(text).not.toMatch(/No expertise recorded|Personality|Style:/);
  });
});

describe('agent roster, bench and activate', () => {
  beforeEach(() => {
    writeGlobal('architect', { nickname: 'Arky', attention: { threshold: 0.4 }, expertise: [{ symbol: '#z', confidence: 0.6, sessions: 1, lastTouch: 't' }] });
    writeGlobal('builder');
    writeGlobal('tester');
  });

  it('without a roster every agent is active', async () => {
    await agentRosterCommand({ json: true });
    const res = lastJson();
    expect(res.active.map((a: any) => a.id).sort()).toEqual(['architect', 'builder', 'tester']);
    expect(res.benched).toEqual([]);
    const arch = res.active.find((a: any) => a.id === 'architect');
    expect(arch).toMatchObject({ nickname: 'Arky', shape: '8.x', benched: false });
    expect(arch.next_step).toContain('paradigm migrate');
    expect(arch).not.toHaveProperty('expertiseCount');
  });

  it('bench with no roster writes one with every global agent except the benched one', async () => {
    await agentBenchCommand('builder');
    expect(roster()).toEqual(['architect', 'tester']);
    await agentRosterCommand({ json: true });
    expect(lastJson().benched.map((a: any) => a.id)).toEqual(['builder']);

    logSpy.mockClear();
    await agentRosterCommand();
    expect(out()).toContain('Benched');
    expect(out()).toContain('(Arky)');
    expect(out()).toContain('8.x profile, not yet migrated: paradigm migrate');
    expect(out()).not.toMatch(/thr:|symbols/);
  });

  it('activate adds back to the roster once, and creates a roster when none exists', async () => {
    await agentBenchCommand('builder');
    await agentActivateCommand('builder');
    await agentActivateCommand('builder');
    expect(roster()).toEqual(['architect', 'builder', 'tester']);

    fs.rmSync(path.join(root, '.paradigm', 'roster.yaml'));
    await agentCreateCommand('local');
    await agentActivateCommand('local');
    expect(roster()).toEqual(['architect', 'builder', 'local', 'tester']);
  });

  it('a home profile marked benched is brought back by activate, and a first roster never takes the other benched agents with it', async () => {
    writeGlobal('advocate', { benched: true });
    writeGlobal('debugger', { benched: true });
    await agentRosterCommand({ json: true });
    expect(lastJson().benched.map((a: any) => a.id).sort()).toEqual(['advocate', 'debugger']);
    expect(lastJson().active.map((a: any) => a.id).sort()).toEqual(['architect', 'builder', 'tester']);

    await agentActivateCommand('advocate');
    expect(roster()).toEqual(['advocate', 'architect', 'builder', 'tester']);
    logSpy.mockClear();
    await agentRosterCommand({ json: true });
    expect(lastJson().active.map((a: any) => a.id)).toContain('advocate');
    expect(lastJson().benched.map((a: any) => a.id)).toEqual(['debugger']);

    fs.rmSync(path.join(root, '.paradigm', 'roster.yaml'));
    await agentBenchCommand('tester');
    expect(roster()).toEqual(['architect', 'builder']);
  });

  it('bench and activate refuse an unknown agent and write no roster', async () => {
    await agentBenchCommand('ghost');
    await agentActivateCommand('ghost');
    expect(out().match(/Agent "ghost" not found/g)).toHaveLength(2);
    expect(fs.existsSync(path.join(root, '.paradigm', 'roster.yaml'))).toBe(false);
  });

  it('plain roster output with no agents says so', async () => {
    fs.rmSync(globalDir, { recursive: true, force: true });
    await agentRosterCommand();
    expect(out()).toContain('No agents found');
  });
});
