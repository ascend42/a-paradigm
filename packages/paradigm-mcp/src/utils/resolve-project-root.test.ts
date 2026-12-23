// @keeps guards root resolution: an unexpanded ${workspaceFolder} or the home folder must never become the project root, and nothing is written there
/**
 * resolveProjectRoot with a portable MCP config (no absolute cwd): Cursor names the root with
 * PARADIGM_PROJECT_DIR=${workspaceFolder}. A client that leaves the placeholder unexpanded must not make it a path.
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { resolveProjectRoot } from './global-store.js';

describe('resolveProjectRoot: portable MCP configs', () => {
  let root: string;
  let sub: string;
  const saved = { cwd: process.cwd(), p: process.env.PARADIGM_PROJECT_DIR, c: process.env.CLAUDE_PROJECT_DIR };
  beforeEach(() => {
    root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'resolve-root-')));
    fs.mkdirSync(path.join(root, '.paradigm'));
    sub = path.join(root, 'packages', 'a');
    fs.mkdirSync(sub, { recursive: true });
    delete process.env.PARADIGM_PROJECT_DIR;
    delete process.env.CLAUDE_PROJECT_DIR;
  });
  afterEach(() => {
    process.chdir(saved.cwd);
    if (saved.p === undefined) delete process.env.PARADIGM_PROJECT_DIR; else process.env.PARADIGM_PROJECT_DIR = saved.p;
    if (saved.c === undefined) delete process.env.CLAUDE_PROJECT_DIR; else process.env.CLAUDE_PROJECT_DIR = saved.c;
    fs.rmSync(root, { recursive: true, force: true });
  });

  it('"." with no cwd in the config: walks up from where the client started it', () => {
    process.chdir(sub);
    expect(resolveProjectRoot('.')).toBe(root);
  });

  it('PARADIGM_PROJECT_DIR expanded by the client (Cursor ${workspaceFolder}) wins over a wrong spawn cwd', () => {
    process.chdir(os.tmpdir());
    process.env.PARADIGM_PROJECT_DIR = root;
    expect(resolveProjectRoot('.')).toBe(root);
  });

  it('an unexpanded ${workspaceFolder} is ignored: never returned as a path, the walk-up still finds the project', () => {
    process.chdir(sub);
    process.env.PARADIGM_PROJECT_DIR = '${workspaceFolder}';
    expect(resolveProjectRoot('.')).toBe(root);
    expect(resolveProjectRoot('${workspaceFolder}')).toBe(root);
  });

  it('outside any project, the literal placeholder is never invented as the root (falls back to the cwd)', () => {
    const outside = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'no-project-')));
    try {
      process.chdir(outside);
      process.env.PARADIGM_PROJECT_DIR = '${workspaceFolder}';
      const got = resolveProjectRoot('.');
      expect(got).not.toContain('${');
      expect(got).toBe(outside);
    } finally {
      process.chdir(saved.cwd);
      fs.rmSync(outside, { recursive: true, force: true });
    }
  });
});

// #project-root: the user's home is never a project, although ~/.paradigm
// exists. The walk-up used to stop at the home: a server started in an empty
// folder below it rotated ~/.paradigm/session-breadcrumbs.json over
// session-breadcrumbs.prev.json and wrote session files there.
describe('the home folder is never a project root', () => {
  const saved = { cwd: process.cwd(), home: process.env.HOME, up: process.env.USERPROFILE, p: process.env.PARADIGM_PROJECT_DIR, c: process.env.CLAUDE_PROJECT_DIR };
  let fakeHome: string;
  let empty: string;

  const tree = (dir: string): Record<string, string> => {
    const out: Record<string, string> = {};
    const walk = (d: string) => {
      for (const e of fs.readdirSync(d, { withFileTypes: true })) {
        const full = path.join(d, e.name);
        if (e.isDirectory()) { out[path.relative(dir, full) + '/'] = ''; walk(full); }
        else out[path.relative(dir, full)] = `${fs.statSync(full).mtimeMs}:${fs.readFileSync(full).toString('base64')}`;
      }
    };
    walk(dir);
    return out;
  };

  beforeEach(() => {
    fakeHome = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'fake-home-')));
    // A home as a real machine has it: the machine folder, and the stray
    // project-style files an earlier run of this bug left at its top.
    fs.mkdirSync(path.join(fakeHome, '.paradigm', 'agents'), { recursive: true });
    fs.writeFileSync(path.join(fakeHome, '.paradigm', 'session-breadcrumbs.json'), JSON.stringify({ sessionId: 'old', breadcrumbs: [] }));
    fs.writeFileSync(path.join(fakeHome, '.paradigm', 'session-breadcrumbs.prev.json'), JSON.stringify({ sessionId: 'older', breadcrumbs: [] }));
    empty = path.join(fakeHome, 'scratch', 'empty');
    fs.mkdirSync(empty, { recursive: true });
    process.env.HOME = fakeHome;
    process.env.USERPROFILE = fakeHome;
    delete process.env.PARADIGM_PROJECT_DIR;
    delete process.env.CLAUDE_PROJECT_DIR;
  });
  afterEach(() => {
    process.chdir(saved.cwd);
    for (const [k, v] of [['HOME', saved.home], ['USERPROFILE', saved.up], ['PARADIGM_PROJECT_DIR', saved.p], ['CLAUDE_PROJECT_DIR', saved.c]] as const) {
      if (v === undefined) delete process.env[k]; else process.env[k] = v;
    }
    fs.rmSync(fakeHome, { recursive: true, force: true });
  });

  it('the rule: home, an ancestor of home, ~/.paradigm and folders inside it are not projects', async () => {
    const { isProjectRoot, isUserHomeDir, findProjectRoot } = await import('./project-root.js');
    expect(os.homedir()).toBe(fakeHome);
    expect(isProjectRoot(fakeHome)).toBe(false);
    expect(isUserHomeDir(path.dirname(fakeHome))).toBe(true);
    expect(isUserHomeDir(path.join(fakeHome, '.paradigm'))).toBe(true);
    expect(isUserHomeDir(path.join(fakeHome, '.paradigm', 'agents'))).toBe(true);
    expect(isUserHomeDir(empty)).toBe(false);
    expect(findProjectRoot(empty)).toBeNull();
    // a real project below the home is still found
    const proj = path.join(fakeHome, 'code', 'app');
    fs.mkdirSync(path.join(proj, '.paradigm'), { recursive: true });
    fs.mkdirSync(path.join(proj, 'src'), { recursive: true });
    expect(isProjectRoot(proj)).toBe(true);
    expect(findProjectRoot(path.join(proj, 'src'))).toBe(proj);
  });

  it('started in an empty folder below the home: the root is that folder, never the home, and nothing under the home is written', async () => {
    const before = tree(fakeHome);
    process.chdir(empty);
    for (const hint of ['.', undefined, fakeHome]) {
      const got = resolveProjectRoot(hint);
      expect(got, String(hint)).toBe(empty);
    }
    process.env.CLAUDE_PROJECT_DIR = fakeHome;
    expect(resolveProjectRoot('.')).toBe(empty);
    delete process.env.CLAUDE_PROJECT_DIR;

    // What the server does next with that root: hand it to the session tracker
    // and record activity. With no project there, every session write is skipped.
    const { SessionTracker } = await import('./session-tracker.js');
    for (const root of [resolveProjectRoot('.'), fakeHome]) {
      const tracker = new SessionTracker();
      tracker.setRootDir(root);
      tracker.addBreadcrumb('tool-call', 'paradigm_status', { tool: 'paradigm_status' });
      tracker.saveCheckpoint({ phase: 'implementing', context: 'x' } as never);
    }
    expect(tree(fakeHome)).toEqual(before);
    expect(fs.existsSync(path.join(empty, '.paradigm'))).toBe(false);
  });

  it('the server path with no project: tools are listed, every call answers one line, and nothing is written (home and an ordinary folder alike)', async () => {
    const { registerTools, NOT_A_PROJECT_MESSAGE } = await import('../tools/index.js');
    const { ListToolsRequestSchema, CallToolRequestSchema } = await import('@modelcontextprotocol/sdk/types.js');
    const { isProjectRoot } = await import('./project-root.js');
    const outside = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'no-project-')));
    fs.writeFileSync(path.join(outside, 'a.ts'), 'export {};\n');
    try {
      for (const folder of [fakeHome, empty, outside]) {
        expect(isProjectRoot(folder), folder).toBe(false); // what index.ts tests before choosing this path
        const before = { home: tree(fakeHome), outside: tree(outside) };
        const handlers = new Map<unknown, (req: { params: Record<string, unknown> }) => Promise<unknown>>();
        const server = { setRequestHandler: (schema: unknown, h: never) => void handlers.set(schema, h), sendToolListChanged: async () => undefined };
        // getContext throws, as the server's does with no project: nothing may ask for it.
        const getContext = () => { throw new Error(NOT_A_PROJECT_MESSAGE); };
        registerTools(server as never, getContext as never, async () => { throw new Error('reload'); }, { noProjectRoot: folder });

        const listed = (await handlers.get(ListToolsRequestSchema)!({ params: {} })) as { tools: Array<{ name: string }> };
        expect(listed.tools.map((t) => t.name)).toContain('paradigm_status');
        for (const [name, args] of [['paradigm_status', {}], ['paradigm_lore', { op: 'record', title: 't', summary: 's' }], ['paradigm_session', { op: 'checkpoint', phase: 'implementing', context: 'x' }], ['paradigm_reindex', {}], ['no_such_tool', {}]] as const) {
          const r = (await handlers.get(CallToolRequestSchema)!({ params: { name, arguments: args } })) as { isError?: boolean; content: Array<{ text: string }> };
          expect(r.isError, name).toBe(true);
          expect(r.content[0].text, name).toBe(NOT_A_PROJECT_MESSAGE);
        }
        expect(tree(fakeHome), folder).toEqual(before.home);
        expect(tree(outside), folder).toEqual(before.outside);
      }
      expect(NOT_A_PROJECT_MESSAGE).toBe('This folder is not a Paradigm project. Run `paradigm shift` in a project folder, or open the session there.');
    } finally {
      fs.rmSync(outside, { recursive: true, force: true });
    }
  });

  // @covers #SessionTracker:round-trip seen file
  it('control: in a real project the tracker does write its session files (in the project and the machine sessions folder)', async () => {
    const proj = path.join(fakeHome, 'code', 'app');
    fs.mkdirSync(path.join(proj, '.paradigm'), { recursive: true });
    const { SessionTracker } = await import('./session-tracker.js');
    const tracker = new SessionTracker();
    tracker.setRootDir(proj);
    tracker.addBreadcrumb('tool-call', 'paradigm_status', { tool: 'paradigm_status' });
    expect(fs.existsSync(path.join(proj, '.paradigm', 'session-breadcrumbs.json'))).toBe(true);
    expect(fs.readdirSync(path.join(fakeHome, '.paradigm', 'sessions')).length).toBe(1);
    // the stray files at the top of the home are left exactly as they were
    expect(JSON.parse(fs.readFileSync(path.join(fakeHome, '.paradigm', 'session-breadcrumbs.prev.json'), 'utf8')).sessionId).toBe('older');
  });
});
