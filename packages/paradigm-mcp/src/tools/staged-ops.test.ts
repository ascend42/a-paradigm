/**
 * TD-2026-10-27-833 (Aegis H2): every op in LOCAL_ONLY_OPS is class `read` in Gnomon, so it must not write. Each runs
 * in the staged mode against a fixture repo (a git repo with a populated .paradigm/) and must leave the repo and HOME
 * byte-identical. The only tolerated change is the session trail Paradigm keeps for itself under HOME (breadcrumbs and
 * the global session dir), which the staged mode moves OUT of the repo.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { spawnSync } from 'child_process';
import { createHash } from 'crypto';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { CallToolRequestSchema, ListToolsRequestSchema } from '@modelcontextprotocol/sdk/types.js';
import { LEGACY_TOOL_MAP } from './legacy-tool-map.js';
import { STAGED_REFUSED_FAMILIES } from '../utils/gnomon-staged.js';
import { buildRegistry, buildToolSurface, registerTools } from './index.js';
import { LOCAL_ONLY_OPS } from './families.js';
import { familyOpsFromMap } from '../utils/tool-family.js';
import { invalidateFeatureCache } from '../utils/tool-registry.js';
import { loadProjectContext } from '../utils/index-loader.js';
import { getSessionTracker } from '../utils/session-tracker.js';
import { createAgentProfile } from '../utils/agent-loader.js';
import { addNotebookEntry } from '../utils/notebook-loader.js';

const base = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'staged-ops-')));
const repo = path.join(base, 'repo');
const home = path.join(base, 'home');
const prev = { HOME: process.env.HOME, STAGED: process.env.PARADIGM_GNOMON_STAGED };

/** Session trail paths under HOME the staged mode writes on purpose (never in the repo). */
const TRAIL = [path.join(home, 'staged-project'), path.join(home, '.paradigm', 'sessions')];

function treeHash(dir: string, skip: readonly string[] = []): Record<string, string> {
  const out: Record<string, string> = {};
  const walk = (d: string): void => {
    for (const n of fs.readdirSync(d).sort()) {
      const p = path.join(d, n);
      if (skip.some((s) => p === s || p.startsWith(s + path.sep))) continue;
      const st = fs.lstatSync(p);
      if (st.isDirectory()) {
        out[`${path.relative(dir, p)}/`] = 'dir';
        walk(p);
      } else out[path.relative(dir, p)] = st.isFile() ? createHash('sha256').update(fs.readFileSync(p)).digest('hex') : `special:${st.mode}`;
    }
  };
  walk(dir);
  return out;
}

function argsFor(schema: Record<string, unknown> | undefined): Record<string, unknown> {
  const props = (schema?.properties ?? {}) as Record<string, { type?: string; enum?: unknown[] }>;
  const out: Record<string, unknown> = {};
  for (const r of (schema?.required as string[] | undefined) ?? []) {
    const p = props[r] ?? {};
    out[r] = p.enum?.[0] ?? (p.type === 'number' || p.type === 'integer' ? 1 : p.type === 'boolean' ? false : p.type === 'array' ? ['x'] : p.type === 'object' ? {} : '#x');
  }
  return out;
}

/**
 * `paradigm_agent.prompt` builds a prompt only for a dispatchable agent, so the generated args (`agent: '#x'`) never
 * exercised it. The fixture carries such an agent, and a notebook entry matching the task: since 9.0 the op places no
 * note in the prompt and touches no entry file.
 */
const NB_AGENT = 'staged-reader';
const NB_SNIPPET = 'staged notebook snippet';
const ARGS: Readonly<Record<string, Record<string, unknown>>> = {
  'paradigm_agent.prompt': { agent: NB_AGENT, task: 'work on #staged-concept' },
};
/**
 * `paradigm_agent.prompt` used to append a notebook-refs receipt row when it delivered an entry: the one write a listed
 * op was allowed. Since 9.0 it writes nothing (delivery and use are recorded by receipt ingest), so there is no
 * exception left: the file must not exist after the call.
 */
const RECEIPT = path.join('.paradigm', 'events', 'notebook-refs.jsonl');
let nbEntryFile = '';

let call: (name: string, args: Record<string, unknown>) => Promise<unknown>;
let list: () => Promise<Array<{ name: string }>>;
let annotations: () => { tools: Record<string, unknown> };

beforeAll(async () => {
  for (const d of ['lore', 'wisdom', 'history', 'tasks', 'protocols', 'agents', 'notebooks', 'docs']) fs.mkdirSync(path.join(repo, '.paradigm', d), { recursive: true });
  // Paradigm's global dir itself (getGlobalDir makes it on any call; the trail lives inside it)
  fs.mkdirSync(path.join(home, '.paradigm'), { recursive: true });
  fs.writeFileSync(path.join(repo, '.paradigm', 'config.yaml'), 'version: "2.0"\nproject: staged-ops\n');
  fs.writeFileSync(path.join(repo, '.purpose'), 'version: "2.0"\ncomponents:\n  x:\n    description: a component\n');
  fs.writeFileSync(path.join(repo, 'portal.yaml'), 'version: "1.0"\ngates: {}\n');
  fs.writeFileSync(path.join(repo, 'a.ts'), '// #x\nexport const a = 1;\n');
  spawnSync('git', ['init', '-q'], { cwd: repo });
  // HOME is the sandbox from here on, so nothing below can read or write the real global dir.
  process.env.HOME = home;
  createAgentProfile(NB_AGENT, { role: 'Staged reader', scope: 'project', rootDir: repo });
  nbEntryFile = addNotebookEntry(NB_AGENT, {
    context: 'staged fixture', snippet: NB_SNIPPET, concepts: ['staged-concept'], tags: [],
    confidence: 0.9, provenance: { source: 'manual' },
  } as never, 'project', repo).filePath;
  spawnSync('git', ['-c', 'user.email=t@t', '-c', 'user.name=t', 'add', '-A'], { cwd: repo });
  spawnSync('git', ['-c', 'user.email=t@t', '-c', 'user.name=t', 'commit', '-qm', 'init'], { cwd: repo });
  fs.cpSync(repo, path.join(base, 'repo.tpl'), { recursive: true });
  fs.cpSync(home, path.join(base, 'home.tpl'), { recursive: true });
  process.env.HOME = home;
  process.env.PARADIGM_GNOMON_STAGED = '1';
  invalidateFeatureCache();
  const ctx = await loadProjectContext(repo);
  getSessionTracker().setRootDir(repo);
  const handlers = new Map<unknown, (req: { params: Record<string, unknown> }) => Promise<unknown>>();
  const server = { setRequestHandler: (s: unknown, h: never) => void handlers.set(s, h), sendToolListChanged: async () => undefined };
  const reg = registerTools(server as never, () => ctx, async () => ctx);
  annotations = reg.opAnnotations as never;
  list = async () => ((await handlers.get(ListToolsRequestSchema)!({ params: {} })) as { tools: Array<{ name: string }> }).tools;
  call = (name, args) => handlers.get(CallToolRequestSchema)!({ params: { name, arguments: args } });
});

afterAll(() => {
  if (prev.HOME === undefined) delete process.env.HOME;
  else process.env.HOME = prev.HOME;
  if (prev.STAGED === undefined) delete process.env.PARADIGM_GNOMON_STAGED;
  else process.env.PARADIGM_GNOMON_STAGED = prev.STAGED;
  fs.rmSync(base, { recursive: true, force: true });
});

describe('LOCAL_ONLY_OPS write nothing (staged mode)', () => {
  const surface = buildToolSurface(buildRegistry(os.tmpdir()));
  const ops = familyOpsFromMap();
  for (const [fam, list] of Object.entries(LOCAL_ONLY_OPS)) {
    for (const op of list) {
      it(`${fam}.${op}`, async () => {
        const legacy = ops.get(fam)![op]!;
        const args = { op, ...argsFor(surface.legacyDefs.get(legacy)?.inputSchema as Record<string, unknown>), ...ARGS[`${fam}.${op}`] };
        // a pristine fixture per op: a cache one op creates must not hide the next op's write
        for (const [d, t] of [[repo, 'repo.tpl'], [home, 'home.tpl']] as const) {
          for (const n of fs.readdirSync(d)) fs.rmSync(path.join(d, n), { recursive: true, force: true });
          fs.cpSync(path.join(base, t), d, { recursive: true });
        }
        invalidateFeatureCache();
        const repoBefore = treeHash(repo);
        const homeBefore = treeHash(home, TRAIL);
        const result = await call(fam, args).catch(() => undefined);
        await new Promise((r) => setTimeout(r, 300)); // a background write the op started must land inside its window
        const repoAfter = treeHash(repo);
        if (`${fam}.${op}` === 'paradigm_agent.prompt') {
          // The prompt is built for the fixture agent...
          // 9.0: no note is placed in the prompt this op returns (a note reaches an agent through its trigger).
          expect(JSON.stringify(result)).not.toContain(NB_SNIPPET);
          // ...and nothing was written: no receipt row, and the entry file is byte-identical. No path is
          // removed from the comparison below; the op is held to the same rule as every other listed op.
          expect(fs.existsSync(path.join(repo, RECEIPT))).toBe(false);
          const entryRel = path.relative(repo, nbEntryFile);
          expect(entryRel.startsWith('..')).toBe(false);
          expect(repoAfter[entryRel]).toBe(repoBefore[entryRel]);
        }
        expect(repoAfter, `${fam}.${op} changed the repo`).toEqual(repoBefore);
        expect(treeHash(home, TRAIL), `${fam}.${op} changed HOME`).toEqual(homeBefore);
      });
    }
  }

  it('Aegis M2: network/exec families are not listed, carry no annotations and refuse (also by a legacy name)', async () => {
    await call('paradigm_tool_activate', { feature: 'sentinel' });
    const names = (await list()).map((t) => t.name);
    for (const f of STAGED_REFUSED_FAMILIES) {
      expect(names, f).not.toContain(f);
      expect(annotations().tools[f], f).toBeUndefined();
      const r = (await call(f, { op: 'list' })) as { isError?: boolean; content: Array<{ text: string }> };
      expect(r.isError, f).toBe(true);
      expect(r.content[0]!.text).toMatch(/staged/);
    }
    const legacy = Object.entries(LEGACY_TOOL_MAP).find(([, t]) => t.tool === 'paradigm_symphony')![0];
    expect(((await call(legacy, {})) as { isError?: boolean }).isError).toBe(true);
  });

  it('the session trail lands under HOME, never in the repo', () => {
    expect(fs.existsSync(path.join(repo, '.paradigm', 'session-breadcrumbs.json'))).toBe(false);
  });
});

/**
 * #migrate-tools: `paradigm_migrate` is one on-demand family. `status` is read-only and local-only (it is in
 * LOCAL_ONLY_OPS, so the loop above already ran it against the fixture and found the repo and HOME byte-identical);
 * `apply` is a write that starts the CLI, so it must never be classed local-only.
 */
describe('paradigm_migrate: status reads, apply writes', () => {
  const text = (r: unknown): Record<string, unknown> => {
    const t = (r as { content: Array<{ text: string }> }).content[0]!.text;
    return JSON.parse(t.slice(t.indexOf('{'))) as Record<string, unknown>;
  };

  it('status is classed read-only and local; apply is a write and is not in LOCAL_ONLY_OPS', async () => {
    expect(LOCAL_ONLY_OPS.paradigm_migrate).toEqual(['status']);
    expect(familyOpsFromMap().get('paradigm_migrate')).toEqual({ apply: 'paradigm_migrate_apply', status: 'paradigm_migrate_status' });
    // on-demand: not in the default list, listed once activated
    for (const [d, t] of [[repo, 'repo.tpl'], [home, 'home.tpl']] as const) {
      for (const n of fs.readdirSync(d)) fs.rmSync(path.join(d, n), { recursive: true, force: true });
      fs.cpSync(path.join(base, t), d, { recursive: true });
    }
    await call('paradigm_tool_activate', { feature: 'migrate' });
    expect((await list()).map((t) => t.name)).toContain('paradigm_migrate');
    const ann = annotations().tools.paradigm_migrate as Record<string, Record<string, boolean>>;
    expect(ann.status).toMatchObject({ readOnlyHint: true, openWorldHint: false });
    expect(ann.apply!.readOnlyHint).toBe(false);
    expect(ann.apply!.openWorldHint).not.toBe(false);
  });

  it('status reports the recorded version, the cached pending count and the worklist, and writes nothing', async () => {
    const { resolveOwnPackage } = await import('./migrate.js');
    const version = resolveOwnPackage().version;
    fs.writeFileSync(path.join(repo, '.paradigm', 'migrate.yaml'), [
      'version: "1.0"', 'cliVersion: 8.4.0', 'lastMigrated: "2026-01-01T00:00:00.000Z"', 'applied: []',
      'worklist:', '  - step: v9-home-agents', '    kind: agent-hand-edited', '    id: agent-hand-edited:x', '    target: x', '    why: left', '',
    ].join('\n'));
    fs.writeFileSync(path.join(repo, '.paradigm', '.migrate-status'), `${version} 3 8.4.0 /nowhere/package.json\nv9-config\ninstruction-files\nreindex\n`);
    const before = treeHash(repo);
    const status = text(await call('paradigm_migrate', { op: 'status' }));
    expect(treeHash(repo)).toEqual(before);
    expect(status).toMatchObject({
      version, migratedWith: '8.4.0', pending: 3, pendingSteps: ['v9-config', 'instruction-files', 'reindex'],
      worklist: { stored: 1 },
    });
    // The stored item, plus what the work map derives from the fixture's tree (9.0): never stored, counted on every read.
    const worklist = status.worklist as { total: number; byKind: Record<string, number>; stored: number; derived: number };
    expect(worklist.byKind['agent-hand-edited']).toBe(1);
    expect(worklist.total).toBe(worklist.stored + worklist.derived);
    expect(Object.keys(worklist.byKind).filter((k) => k !== 'agent-hand-edited').every((k) => ['file-no-owner', 'flow-no-situation', 'refusal-no-gate', 'tag-invalid', 'prune-candidate', 'description-over-size'].includes(k))).toBe(true);
    expect(String(status.line)).toBe(`Paradigm ${version} is installed; this project was last migrated with 8.4.0 (3 steps pending). Run: paradigm migrate --dry-run`);
    expect(String(status.line).length).toBeLessThanOrEqual(160);
    // a cache written by another CLI version is not reported as this version's count
    fs.writeFileSync(path.join(repo, '.paradigm', '.migrate-status'), '1.2.3 9 1.0.0 /nowhere/package.json\n');
    const stale = text(await call('paradigm_migrate', { op: 'status' }));
    expect(stale.pending).toBeNull();
    expect(String(stale.pendingNote)).toContain('paradigm migrate --dry-run');
  });

  it('apply starts nothing in the staged mode', async () => {
    const before = treeHash(repo);
    expect(text(await call('paradigm_migrate', { op: 'apply' }))).toMatchObject({ error: 'not-available-staged' });
    expect(treeHash(repo)).toEqual(before);
  });

  it('apply runs the CLI (`migrate --apply --json`) in the project, refusing the default branch unless told otherwise', async () => {
    const stub = path.join(base, 'cli-stub.mjs');
    const seen = path.join(base, 'cli-seen.json');
    fs.writeFileSync(stub, [
      "import * as fs from 'node:fs';",
      `fs.writeFileSync(${JSON.stringify(seen)}, JSON.stringify({ argv: process.argv.slice(2), cwd: fs.realpathSync.native(process.cwd()) }));`,
      "const refuse = process.argv.includes('--refuse-default-branch');",
      "console.log('noise before the document');",
      "console.log(JSON.stringify(refuse ? { refused: 'on the default branch (main)' } : { cliVersion: '9.0.0', migratedWith: '8.5.0', steps: [{ id: 'refresh-hooks', status: 'applied', message: 'ok', category: 'hook' }], filesChanged: ['CLAUDE.md'], filesLeft: [], backups: [], worklist: { total: 0, byKind: {}, stored: 0, derived: 0 }, homePending: 2, errors: 0 }));",
    ].join('\n'));
    const prevEntry = process.env.PARADIGM_CLI_ENTRY;
    delete process.env.PARADIGM_GNOMON_STAGED;
    process.env.PARADIGM_CLI_ENTRY = stub;
    try {
      const refused = text(await call('paradigm_migrate', { op: 'apply' }));
      expect(refused).toMatchObject({ applied: false, refused: 'on the default branch (main)' });
      expect(JSON.parse(fs.readFileSync(seen, 'utf8'))).toEqual({ argv: ['migrate', '--apply', '--json', '--refuse-default-branch'], cwd: repo });

      const applied = text(await call('paradigm_migrate', { op: 'apply', allowDefaultBranch: true }));
      // project scope only: never --all, --home, --commit or --branch
      expect((JSON.parse(fs.readFileSync(seen, 'utf8')) as { argv: string[] }).argv).toEqual(['migrate', '--apply', '--json']);
      expect(applied).toMatchObject({ applied: true, committed: false, filesChanged: ['CLAUDE.md'], homePending: 2, errors: 0 });
      expect(String(applied.note)).toContain('next session');
      expect(String(applied.home)).toContain('paradigm migrate --home');
    } finally {
      process.env.PARADIGM_GNOMON_STAGED = '1';
      if (prevEntry === undefined) delete process.env.PARADIGM_CLI_ENTRY;
      else process.env.PARADIGM_CLI_ENTRY = prevEntry;
    }
  });
});
