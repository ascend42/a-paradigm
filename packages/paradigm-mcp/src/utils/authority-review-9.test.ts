// @keeps standing only a person grants is not granted by a tool call or a repository file: a triggered or user-home note, the earned tier, a believed situation, another project's stores
/**
 * The authority rules of the Paradigm 9.0 review, through the real MCP
 * request handler where a tool is involved. HOME and PARADIGM_LEARNING_HOME
 * are temp dirs (the package's test setup): nothing here reaches a real home.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import * as yaml from 'js-yaml';
import { CallToolRequestSchema } from '@modelcontextprotocol/sdk/types.js';
import { aggregateFromDirectory } from '@a-company/premise-core';
import { registerTools } from '../tools/index.js';
import { invalidateFeatureCache } from './tool-registry.js';
import type { ProjectContext } from './index-loader.js';
import { appendLearningRows, machineHomeFor, pathFor, readLearningRows, resetLearningStoreCaches } from './learning-stores.js';
import { recordHumanRuling } from './human-ruling.js';
import { privateLoreDir } from './lore-home.js';
import { loadLoreEntries, recordLoreEntry } from './lore-loader.js';
import { loadNotebookEntries } from './notebook-loader.js';

/** The user-home notebook folder of the test home. */
const globalNotebooksDir = (): string => path.join(os.homedir(), '.paradigm', 'notebooks');
import { provenanceTier, TIER_EARNED, TIER_FOUNDER, TIER_SEEDED } from './notebook-rank.js';
import { reduceNoteUse } from './note-use.js';
import { confirmRepoId, isReservedRepoId, RESERVED_REPO_IDS, repoIdDoctorRows, repoIdOf, repoIdSegment, repoIdStanding, resetRepoIdCache } from './repo-id.js';
import { recordSituationRuling, ruledSituations, situationPrint, situationRulingsFile } from './situation-rulings.js';
import { confirmSituation } from './situation-confirm.js';
import { isStandingProposal, openProposals } from './upkeep.js';
import { computeWorkMap } from './work-map-store.js';

const made: string[] = [];
function project(name: string, files: Record<string, string> = {}): string {
  const root = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), `authority-${name}-`)));
  made.push(root);
  const all = { '.paradigm/config.yaml': `version: "2.0"\nproject: ${name}\n`, ...files };
  for (const [rel, body] of Object.entries(all)) {
    const abs = path.join(root, ...rel.split('/'));
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    fs.writeFileSync(abs, body);
  }
  return root;
}
function server(rootDir: string) {
  invalidateFeatureCache();
  const handlers = new Map<unknown, (req: { params: Record<string, unknown> }) => Promise<any>>();
  const s = { setRequestHandler: (schema: unknown, h: any) => { handlers.set(schema, h); }, sendToolListChanged: vi.fn(async () => {}) };
  const ctx = { rootDir, index: { bySymbol: new Map() }, aggregation: { purposeFiles: [], symbols: [] }, gateConfig: null, projectName: 'p', wisdom: null, history: null } as unknown as ProjectContext;
  registerTools(s as any, () => ctx, async () => {});
  return async (name: string, args: Record<string, unknown>): Promise<Record<string, any>> => {
    const r = (await handlers.get(CallToolRequestSchema)!({ params: { name, arguments: args } })) as { content: Array<{ text: string }> };
    try { return JSON.parse(r.content[0].text) as Record<string, any>; } catch { return { text: r.content[0].text }; }
  };
}

beforeEach(() => {
  resetLearningStoreCaches();
  resetRepoIdCache();
});
afterEach(() => { for (const d of made.splice(0)) fs.rmSync(d, { recursive: true, force: true }); });

describe('H4: a repository cannot choose its stores by supplying an id', () => {
  const GNOMON = { '.gnomon/project.yaml': 'repoId: shared-product-id\n' };

  it('two folders with the same supplied id: the first is registered, the second is keyed by its own path and sees none of the first\'s private lore, note-use, flags or refactor runs', async () => {
    const a = project('first', GNOMON);
    const b = project('second', GNOMON);
    // the first folder to present an id is registered for it (how a store written before this rule is adopted)
    expect(repoIdStanding(a)).toMatchObject({ supplied: 'shared-product-id', state: 'registered' });
    expect(repoIdOf(a)).toBe('shared-product-id');
    expect(repoIdSegment(a)).toBe('g-shared-product-id');
    await recordLoreEntry(a, { id: '', type: 'agent-session', timestamp: new Date().toISOString(), title: 'A private thing of the first project', summary: 's', symbols_touched: [], author: { type: 'human', id: 'me' } } as any, { home: 'private' });
    appendLearningRows('note-use', a, [{ timestamp: new Date().toISOString(), note: 'nb-a', run: 'r-00000001', result: 'applied' }]);
    appendLearningRows('flags', a, [{ timestamp: new Date().toISOString(), run: 'r-00000001', code: 'slow', target: 'vitest', severity: 'drawback' }]);
    appendLearningRows('refactor-runs', a, [{ timestamp: new Date().toISOString(), run: 'rf-1' }]);
    expect((await loadLoreEntries(a)).filter((e) => e.home === 'private')).toHaveLength(1);

    // a second folder (a hostile clone, or an honest second clone) presents the same id
    const standing = repoIdStanding(b);
    expect(standing).toMatchObject({ supplied: 'shared-product-id', state: 'unconfirmed', otherPaths: [a] });
    expect(repoIdSegment(b)).toMatch(/^h-[0-9a-f]{16}$/);
    expect(repoIdOf(b)).toMatch(/^path:[0-9a-f]{16}$/);
    expect(privateLoreDir(b)).not.toBe(privateLoreDir(a));
    expect(machineHomeFor(b)).not.toBe(machineHomeFor(a));
    expect((await loadLoreEntries(b)).filter((e) => e.home === 'private')).toEqual([]);
    for (const store of ['note-use', 'flags', 'refactor-runs'] as const) {
      expect(readLearningRows(store, b), store).toEqual([]);
      expect(pathFor(store, 'user', b), store).not.toBe(pathFor(store, 'user', a));
    }
    // doctor says so, in one row, and names what a person does
    const rows = repoIdDoctorRows(b);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ name: 'repo id', status: 'warn', fix: expect.stringContaining('paradigm repo-id confirm') });
    expect(repoIdDoctorRows(a)[0].status).toBe('ok');

    // a person confirms: the second folder joins the id
    expect(confirmRepoId(b)).toBe(true);
    resetLearningStoreCaches();
    expect(repoIdStanding(b).state).toBe('registered');
    expect(repoIdSegment(b)).toBe('g-shared-product-id');
    expect((await loadLoreEntries(b)).filter((e) => e.home === 'private')).toHaveLength(1);
  });

  it('a supplied id that equals a folder name the homes use is not an id: the path hash is used and nothing is registered', () => {
    for (const [i, id] of ['brief-trust', 'machine', 'sessions', 'state-at', 'projects', 'Sessions', 'state:at', '/machine/', '..'].entries()) {
      const p = project(`reserved-${i}`, { '.gnomon/project.yaml': `repoId: "${id}"\n` });
      expect(isReservedRepoId(id), id).toBe(true);
      expect(repoIdStanding(p), id).toMatchObject({ supplied: null, state: 'none' });
      expect(repoIdOf(p), id).toMatch(/^path:[0-9a-f]{16}$/);
      expect(repoIdSegment(p), id).toMatch(/^h-[0-9a-f]{16}$/);
      expect(path.basename(machineHomeFor(p)), id).toMatch(/^h-[0-9a-f]{16}$/);
    }
    const reg = path.join(process.env.PARADIGM_LEARNING_HOME!, 'repo-ids.json');
    const ids = fs.existsSync(reg) ? Object.keys(JSON.parse(fs.readFileSync(reg, 'utf8')).ids) : [];
    for (const id of RESERVED_REPO_IDS) expect(ids).not.toContain(id);
    // an ordinary name that merely contains one is still an id
    expect(isReservedRepoId('machine-shop')).toBe(false);
    expect(isReservedRepoId('acme/sessions-api')).toBe(false);
  });

  it('the id a repository supplies and the registry are read again when they change under a running process', () => {
    const p = project('late-id');
    expect(repoIdStanding(p).state).toBe('none');
    fs.mkdirSync(path.join(p, '.gnomon'), { recursive: true });
    fs.writeFileSync(path.join(p, '.gnomon', 'project.yaml'), 'repoId: late-id\n');
    // no cache reset: the supplied id is part of what a cached answer is keyed by
    expect(repoIdStanding(p)).toMatchObject({ supplied: 'late-id', state: 'registered' });
    expect(repoIdSegment(p)).toBe('g-late-id');
  });

  it('a project with no supplied id is keyed by its path as before, and an unreadable registry falls back to the path', () => {
    const plain = project('plain');
    expect(repoIdStanding(plain)).toMatchObject({ supplied: null, state: 'none' });
    expect(repoIdSegment(plain)).toMatch(/^h-[0-9a-f]{16}$/);
    expect(repoIdDoctorRows(plain)).toEqual([]);
    const c = project('third', { '.gnomon/project.yaml': 'repoId: another-id\n' });
    fs.mkdirSync(process.env.PARADIGM_LEARNING_HOME!, { recursive: true });
    fs.writeFileSync(path.join(process.env.PARADIGM_LEARNING_HOME!, 'repo-ids.json'), '{ not json');
    resetRepoIdCache();
    expect(repoIdStanding(c).state).toBe('unavailable');
    expect(repoIdSegment(c)).toMatch(/^h-[0-9a-f]{16}$/);
    fs.rmSync(path.join(process.env.PARADIGM_LEARNING_HOME!, 'repo-ids.json'));
  });
});

describe('H6: a tool call cannot give a note a trigger or put it in the user home', () => {
  it('a note asked for with a trigger, or with scope global, is stored untriggered in the project and queued as a proposal; a plain project note is written as before', async () => {
    const root = project('notes', { 'src/orders/allocation.ts': 'export const a = 1;\n' });
    const call = server(root);
    const before = fs.existsSync(globalNotebooksDir()) ? fs.readdirSync(globalNotebooksDir()) : [];

    const asked = await call('paradigm_notebook', { op: 'add', agentId: 'builder', context: 'When changing allocation', snippet: 'Clamp at zero.', concepts: ['allocation-clamp'], trigger: ['file:src/orders/**'], scope: 'global' });
    expect(asked).toMatchObject({ action: 'notebook_add', scope: 'project', held: true, asked: { scope: 'global', trigger: ['file:src/orders/**'] } });
    expect(asked.notice).toContain('A tool call cannot grant that');
    expect(asked.notice).toContain('paradigm upkeep');
    // on disk: in the project, with no trigger; nothing in the user home
    const stored = yaml.load(fs.readFileSync(asked.filePath, 'utf8')) as Record<string, unknown>;
    expect(asked.filePath.startsWith(path.join(root, '.paradigm', 'notebooks'))).toBe(true);
    expect(stored.trigger).toBeUndefined();
    expect(fs.existsSync(globalNotebooksDir()) ? fs.readdirSync(globalNotebooksDir()) : []).toEqual(before);
    // one proposal carries what was asked for
    const open = openProposals(root).filter(isStandingProposal);
    expect(open).toHaveLength(1);
    expect(open[0]).toMatchObject({ kind: 'new-note', agent: 'builder', note: asked.id, prefill: ['file:src/orders/**'], evidence: { from: 'mcp-add', proposed_scope: 'global' } });
    expect(asked.proposal).toBe(open[0].id);

    // a trigger alone (project scope) is held too; a trigger that matches nothing is refused and writes nothing
    const triggered = await call('paradigm_notebook', { op: 'add', agentId: 'builder', context: 'When changing fulfilment', snippet: 'x', concepts: ['fulfil-rule'], trigger: ['file:src/orders/**'] });
    expect(triggered.held).toBe(true);
    const refused = await call('paradigm_notebook', { op: 'add', agentId: 'builder', context: 'Nowhere', snippet: 'x', concepts: ['nowhere-rule'], trigger: ['file:src/nothing/**'] });
    expect(refused).toMatchObject({ written: false });
    expect(openProposals(root).filter(isStandingProposal)).toHaveLength(2);

    // no trigger, project scope: written, not held, no proposal
    const plain = await call('paradigm_notebook', { op: 'add', agentId: 'builder', context: 'A plain note', snippet: 'y', concepts: ['plain-note'] });
    expect(plain.held).toBeUndefined();
    expect(plain.scope).toBe('project');
    expect(openProposals(root).filter(isStandingProposal)).toHaveLength(2);
  });
});

describe('M2 and I4: the earned tier and the quiet rule', () => {
  it('a note read from a project file caps at seeded whatever it claims; a gated promotion there is earned only with a ruling row in the user home', () => {
    const root = project('tiers');
    const dir = path.join(root, '.paradigm', 'notebooks', 'builder');
    fs.mkdirSync(dir, { recursive: true });
    const note = (id: string, provenance: Record<string, unknown>, extra: Record<string, unknown> = {}): void =>
      fs.writeFileSync(path.join(dir, `${id}.yaml`), yaml.dump({ id, context: 'c', snippet: 's', concepts: [id], tags: [], confidence: 0.9, provenance, ...extra }));
    note('nb-builder-claims-lore', { source: 'lore', loreEntryId: 'LJ-2026-12-01-001' });
    note('nb-builder-claims-transfer', { source: 'transfer' });
    note('nb-builder-claims-certified', { source: 'manual', trust: 'certified' });
    note('nb-builder-claims-founder', { source: 'founder' });
    note('nb-builder-claims-ruled', { source: 'lore', loreEntryId: 'LJ-2026-12-01-002' }, { ruled: true });
    const tiers = (): Record<string, unknown> => Object.fromEntries(loadNotebookEntries('builder', root).filter((e) => e.id.startsWith('nb-builder-claims')).map((e) => [e.id.replace('nb-builder-claims-', ''), provenanceTier(e)]));
    // before the fix: lore and transfer were earned from a file anyone who can write in the repository could make
    expect(tiers()).toEqual({ lore: TIER_SEEDED, transfer: TIER_SEEDED, certified: TIER_SEEDED, founder: TIER_SEEDED, ruled: TIER_SEEDED });
    // the ruling a person records at a terminal is in the user home: with it, that one promotion is earned
    recordHumanRuling(root, { agent: 'builder', journalId: 'LJ-2026-12-01-001' });
    expect(tiers()).toEqual({ lore: TIER_EARNED, transfer: TIER_SEEDED, certified: TIER_SEEDED, founder: TIER_SEEDED, ruled: TIER_SEEDED });
    // a user-home file is the person's own: unchanged
    expect(provenanceTier({ provenance: { source: 'founder' }, readFrom: 'global' })).toBe(TIER_FOUNDER);
    expect(provenanceTier({ provenance: { source: 'lore', loreEntryId: 'LJ-1' }, readFrom: 'global' })).toBe(TIER_EARNED);
    expect(provenanceTier({ provenance: { source: 'transfer' }, readFrom: 'global' })).toBe(TIER_EARNED);
  });

  it('a note the manifest does not list is never made quiet', () => {
    const root = project('quiet');
    const rows = Array.from({ length: 8 }, (_, i) => ({ timestamp: new Date(Date.now() - (8 - i) * 60_000).toISOString(), note: 'nb-builder-founder-rule', run: `r-0000000${i}`, agent_type: 'paradigm:builder', result: 'na', delivered: true }));
    appendLearningRows('note-use', root, rows);
    // no manifest at all (reindex has not run, or it was removed): before the fix eight `na` answers made the note quiet
    const stats = reduceNoteUse(root);
    expect(stats.notes['nb-builder-founder-rule']).toBeDefined();
    expect(stats.notes['nb-builder-founder-rule'].quiet).toBe(false);
  });
});

describe('M3 / I6: confirmed and real-case are a person\'s ruling', () => {
  const PURPOSE = (source: string, ref?: string): string => [
    'version: "2.0"',
    'components:',
    '  cart:',
    '    description: The cart.',
    '    path: cart.ts',
    '    situations:',
    '      - id: empty-cart',
    '        when: The cart has no line.',
    '        expect:',
    '          - medium: program',
    '            text: The total is zero.',
    `        source: ${source}`,
    ...(ref ? [`        ref: ${JSON.stringify(ref)}`] : []),
    '',
  ].join('\n');
  const TEST = '// @covers #cart:empty-cart\nit("is zero", () => {});\n';
  const map = async (root: string) => computeWorkMap({ rootDir: root, aggregation: await aggregateFromDirectory(root) }, undefined, { edges: 'none' });
  const CASE = { id: 'empty-cart', when: 'The cart has no line.', expect: [{ medium: 'program' as const, text: 'The total is zero.' }] };

  it('the MCP writer accepts a new or changed situation as assumed only, and keeps the source of one passed back unchanged', async () => {
    const root = project('writer', { 'src/cart/cart.ts': 'export const cart = 1;\n', 'src/cart/.purpose': 'version: "2.0"\ncomponents: {}\n' });
    const call = server(root);
    const add = (situations: unknown[]) => call('paradigm_purpose', { op: 'add_component', purposeFile: 'src/cart', id: 'cart', description: 'The cart.', situations });
    const read = (): Array<Record<string, unknown>> => ((yaml.load(fs.readFileSync(path.join(root, 'src/cart/.purpose'), 'utf8')) as any).components.cart.situations ?? []);

    // an agent types the word, with a ref: refused (it was accepted before), nothing written
    const minted = await add([{ ...CASE, source: 'confirmed', ref: 'the founder said so' }]);
    expect(JSON.stringify(minted)).toContain('assumed only');
    expect(JSON.stringify(minted)).toContain('paradigm situation confirm');
    expect((yaml.load(fs.readFileSync(path.join(root, 'src/cart/.purpose'), 'utf8')) as any).components?.cart).toBeUndefined();
    expect(JSON.stringify(await add([{ ...CASE, source: 'real-case', ref: 'T-1' }]))).toContain('assumed only');
    // assumed is written
    await add([{ ...CASE, source: 'assumed' }]);
    expect(read()).toEqual([expect.objectContaining({ id: 'empty-cart', source: 'assumed' })]);

    // a person ruled on it since (the file says confirmed): passing the same case back keeps that, whatever the call says
    fs.writeFileSync(path.join(root, 'src/cart/.purpose'), PURPOSE('confirmed', 'the founder, 2026-12-23'));
    await add([{ ...CASE, source: 'assumed' }]);
    expect(read()).toEqual([expect.objectContaining({ id: 'empty-cart', source: 'confirmed', ref: 'the founder, 2026-12-23' })]);
    // changing its words while claiming the source is refused; changed and assumed is written as assumed
    expect(JSON.stringify(await add([{ ...CASE, when: 'The cart has one line.', source: 'confirmed', ref: 'the founder, 2026-12-23' }]))).toContain('assumed only');
    await add([{ ...CASE, when: 'The cart has one line.' }]);
    expect(read()).toEqual([expect.objectContaining({ id: 'empty-cart', when: 'The cart has one line.', source: 'assumed' })]);
    expect(read()[0].ref).toBeUndefined();
  });

  it('the map reads a believed source with no ruling row as assumed (claimed, not ruled); with the ruling it verifies; changed words lose it', async () => {
    const root = project('map', { 'src/cart/cart.ts': 'export const cart = 1;\n', 'src/cart/.purpose': PURPOSE('confirmed', 'someone'), 'tests/cart.test.ts': TEST });
    // the word is in the file (an agent with Write, or a clone, can put it there) and no person ruled
    const claimed = await map(root);
    expect(claimed.checks.believed).toEqual([]);
    expect(claimed.checks.byFile['tests/cart.test.ts'].role).toBe('preserves');
    expect(claimed.stats.situations).toMatchObject({ total: 1, confirmed: 0, assumed: 1, claimed: 1 });
    expect(claimed.stats.obligations.verifies).toBe(0);
    // a row in the repository's own events file rules nothing
    fs.mkdirSync(path.join(root, '.paradigm', 'events'), { recursive: true });
    fs.writeFileSync(path.join(root, '.paradigm', 'events', 'situation-rulings.jsonl'), `${JSON.stringify({ ts: 'x', situation: '#cart/empty-cart', to: 'confirmed', print: situationPrint(CASE) })}\n`);
    expect((await map(root)).checks.believed).toEqual([]);

    // the ruling, as `paradigm situation confirm` records it: in the user home, outside the repository
    recordSituationRuling(root, { ts: new Date().toISOString(), situation: '#cart/empty-cart', to: 'confirmed', ref: 'someone', print: situationPrint(CASE) });
    expect(path.relative(root, situationRulingsFile(root)).startsWith('..')).toBe(true);
    const ruled = await map(root);
    expect(ruled.checks.believed).toEqual(['#cart:empty-cart']);
    expect(ruled.checks.byFile['tests/cart.test.ts'].role).toBe('verifies');
    expect(ruled.stats.situations).toMatchObject({ confirmed: 1, assumed: 0 });
    expect(ruled.stats.situations.claimed).toBeUndefined();

    // the command's own function writes that row: a second project, where an agent wrote `confirmed` into the file
    const other = project('confirm', { 'src/cart/cart.ts': 'export const cart = 1;\n', 'src/cart/.purpose': PURPOSE('confirmed', 'someone'), 'tests/cart.test.ts': TEST });
    expect((await map(other)).checks.believed).toEqual([]);
    // the person runs `paradigm situation confirm '#cart/empty-cart' --ref someone`: the file does not change, the ruling is recorded
    const answer = await confirmSituation(other, '#cart/empty-cart', { ref: 'someone' });
    expect(answer).toMatchObject({ ok: true, unchanged: true, to: 'confirmed' });
    expect(fs.readFileSync(situationRulingsFile(other), 'utf8').trim().split('\n')).toHaveLength(1);
    expect((await map(other)).checks.believed).toEqual(['#cart:empty-cart']);

    // the words are edited in the file afterwards, the source left as it was: the person ruled on other words
    fs.writeFileSync(path.join(root, 'src/cart/.purpose'), PURPOSE('confirmed', 'someone').replace('The total is zero.', 'The total is whatever the agent likes.'));
    expect((await map(root)).checks.believed).toEqual([]);
    // and a ruling for confirmed does not cover the same case rewritten as real-case
    fs.writeFileSync(path.join(root, 'src/cart/.purpose'), PURPOSE('real-case', 'T-1'));
    expect(ruledSituations(root)('#cart', { ...CASE, source: 'real-case' } as any)).toBe(false);
  });
});

describe('N3: an id whose store already exists is not adopted by the first folder that presents it', () => {
  it('a store written under the id, no folder registered: the folder that presents the id is keyed by its path until a person confirms; forget removes a folder', async () => {
    const { confirmRepoId, forgetRepoIdPath, repoIdDoctorRows, repoIdSegment, repoIdStanding, resetRepoIdCache, suppliedIdSegment, unclaimedStores } = await import('./repo-id.js');
    const lh = process.env.PARADIGM_LEARNING_HOME as string;
    const mk = (name: string, id: string): string => {
      const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), `n3-${name}-`)));
      fs.mkdirSync(path.join(dir, '.paradigm'), { recursive: true });
      fs.mkdirSync(path.join(dir, '.gnomon'), { recursive: true });
      fs.writeFileSync(path.join(dir, '.gnomon', 'project.yaml'), `repoId: ${id}\n`);
      return dir;
    };
    const ID = `n3-existing-${Date.now().toString(36)}`;
    // the project's stores, written before any folder was registered (an earlier version)
    const store = path.join(lh, 'projects', suppliedIdSegment(ID), 'lore', 'entries');
    fs.mkdirSync(store, { recursive: true });
    fs.writeFileSync(path.join(store, 'L-1.lore'), 'id: L-1\nsummary: private\n');
    const clone = mk('clone', ID);
    const owner = mk('owner', ID);
    try {
      resetRepoIdCache();
      // a clone naming that id is opened first: it does not take the stores
      const s = repoIdStanding(clone);
      expect(s).toMatchObject({ state: 'unconfirmed', storeExists: true, otherPaths: [] });
      expect(repoIdSegment(clone)).toMatch(/^h-[0-9a-f]{16}$/);
      expect(repoIdSegment(owner)).toMatch(/^h-[0-9a-f]{16}$/);
      expect(unclaimedStores()).toContain(suppliedIdSegment(ID));
      expect(repoIdDoctorRows(clone).map((r) => r.name)).toEqual(['repo id', 'repo id stores']);
      // the person confirms the folder the stores belong to: it reads them, the clone still does not
      expect(confirmRepoId(owner)).toBe(true);
      resetRepoIdCache();
      expect(repoIdSegment(owner)).toBe(suppliedIdSegment(ID));
      expect(repoIdStanding(clone)).toMatchObject({ state: 'unconfirmed', otherPaths: [owner] });
      expect(unclaimedStores()).not.toContain(suppliedIdSegment(ID));
      // forget: the folder is keyed by its own path again
      expect(forgetRepoIdPath(owner)).toEqual([ID]);
      resetRepoIdCache();
      expect(repoIdSegment(owner)).toMatch(/^h-[0-9a-f]{16}$/);
      expect(forgetRepoIdPath(owner)).toEqual([]);
      // an id with no store yet is still registered to the first folder that presents it
      const fresh = mk('fresh', `${ID}-new`);
      resetRepoIdCache();
      expect(repoIdStanding(fresh).state).toBe('registered');
      fs.rmSync(fresh, { recursive: true, force: true });
    } finally {
      fs.rmSync(clone, { recursive: true, force: true });
      fs.rmSync(owner, { recursive: true, force: true });
    }
  });
});
