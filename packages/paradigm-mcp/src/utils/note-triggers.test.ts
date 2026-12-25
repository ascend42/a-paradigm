/**
 * #note-triggers: the trigger shape, the one validating writer, the
 * work-situation registry and its detectors, and the trigger proposal report.
 * Every note here is invented for the test. The home is sandboxed by
 * vitest.setup.ts, so `global` notes land in a temp HOME.
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { execFileSync } from 'child_process';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import * as yaml from 'js-yaml';
import { aggregateFromDirectory, buildSymbolIndex } from '@a-company/premise-core';
import { MEDIUMS } from '@a-company/purpose-core';
import {
  DEFAULT_ROSTER,
  NoteWriteError,
  SITUATIONS,
  SITUATION_IDS,
  detectWork,
  globToRegExp,
  hasTrigger,
  isExtensionClassGlob,
  isNoteGlob,
  mediumOfFile,
  parseTriggerSpec,
  proposeTriggers,
  readTrigger,
  readWorkState,
  reviseNote,
  rosterAgentOf,
  validateTrigger,
  writeNote,
  type ChangedFile,
  type WorkState,
  type WriteNoteEnv,
} from './note-triggers.js';
import { loadNotebookEntries } from './notebook-loader.js';
import { resetLearningStoreCaches } from './learning-stores.js';
import { listProjectFiles } from './project-files.js';

let root: string;

function write(rel: string, content: string): void {
  const abs = path.join(root, ...rel.split('/'));
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  fs.writeFileSync(abs, content);
}

async function env(): Promise<WriteNoteEnv> {
  const aggregation = await aggregateFromDirectory(root);
  return { rootDir: root, index: buildSymbolIndex(aggregation), files: listProjectFiles(root).files };
}

const PURPOSE = [
  'components:',
  '  "#orders":',
  '    description: Order allocation and fulfilment.',
  '    path: [allocation.ts, fulfil.ts]',
  'flows:',
  '  "$fulfil-order":',
  '    description: Reserve stock, then ship.',
  '    steps:',
  '      - component: "#orders"',
  '        action: reserve',
  '    situations:',
  '      - id: out-of-stock',
  '        when: an order asks for more than is on hand',
  '        expect:',
  '          - medium: record',
  '            text: nothing is reserved',
  '        source: assumed',
  '',
].join('\n');

beforeEach(() => {
  resetLearningStoreCaches();
  root = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'note-triggers-')));
  write('.paradigm/config.yaml', 'project: fixture\n');
  write('src/orders/.purpose', PURPOSE);
  write('src/orders/allocation.ts', 'export const reserve = () => 1;\n');
  write('src/orders/fulfil.ts', 'export const ship = () => 2;\n');
  write('src/ui/Cart.tsx', 'export const Cart = () => null;\n');
  write('docs/guide.md', '# Guide\n');
});
afterEach(() => {
  fs.rmSync(root, { recursive: true, force: true });
  fs.rmSync(path.join(os.homedir(), '.paradigm', 'notebooks'), { recursive: true, force: true });
});

describe('the roster and the glob form', () => {
  it('only the six roster types have a notebook to read, with or without the plugin prefix', () => {
    expect(DEFAULT_ROSTER).toEqual(['builder', 'tester', 'reviewer', 'security', 'designer', 'architect']);
    expect(['paradigm:builder', 'builder', 'paradigm:tester', 'designer'].map(rosterAgentOf)).toEqual(['builder', 'builder', 'tester', 'designer']);
    expect(['general-purpose', 'Explore', 'paradigm:forge', 'atelier-mika', '', undefined, 'paradigm:paradigm:builder'].map(rosterAgentOf)).toEqual([null, null, null, null, null, null, null]);
  });

  it('a glob is root-relative, with *, ** and ? only', () => {
    expect(['src/**/*.ts', 'src/orders/allocation.ts', '**/*.tsx', 'app/[id]/page.tsx', 'a?.ts'].every(isNoteGlob)).toBe(true);
    expect(['/abs/x.ts', '../x.ts', 'src/../x.ts', 'src//x.ts', 'src/', 'a b.ts', 'x***', '{a,b}.ts', ''].some(isNoteGlob)).toBe(false);
    expect(globToRegExp('src/**/*.ts').test('src/orders/allocation.ts')).toBe(true);
    expect(globToRegExp('src/**/*.ts').test('src/a.ts')).toBe(true);
    expect(globToRegExp('src/*.ts').test('src/orders/allocation.ts')).toBe(false);
    expect(globToRegExp('src/**').test('src/orders/allocation.ts')).toBe(true);
    expect(globToRegExp('app/[id]/page.tsx').test('app/[id]/page.tsx')).toBe(true);
    expect(globToRegExp('app/[id]/page.tsx').test('app/i/page.tsx')).toBe(false);
    expect(globToRegExp('a.ts').test('aXts')).toBe(false);
    expect([isExtensionClassGlob('**/*.tsx'), isExtensionClassGlob('*.sql'), isExtensionClassGlob('src/**/*.tsx'), isExtensionClassGlob('**/*')]).toEqual([true, true, false, false]);
  });

  it('a trigger is read from one-key objects or kind:value strings; anything else is reported, never dropped', () => {
    expect(parseTriggerSpec('file:src/**/*.ts')).toEqual({ file: 'src/**/*.ts' });
    expect(parseTriggerSpec('situation:$fulfil-order/out-of-stock')).toEqual({ situation: '$fulfil-order/out-of-stock' });
    expect([parseTriggerSpec('when editing hooks'), parseTriggerSpec('concept:auth'), parseTriggerSpec('file:')]).toEqual([null, null, null]);
    const r = readTrigger([{ file: 'a.ts' }, 'medium:rendered', { file: 'a.ts', symbol: '#x' }, 'free text', 7]);
    expect(r.items).toEqual([{ file: 'a.ts' }, { medium: 'rendered' }]);
    expect(r.bad).toHaveLength(3);
    expect([hasTrigger({}), hasTrigger({ trigger: [] }), hasTrigger({ trigger: 'nonsense' as never }), hasTrigger({ trigger: [{ medium: 'record' }] })]).toEqual([false, false, false, true]);
  });
});

describe('validateTrigger says what each item matched and refuses what matches nothing', () => {
  it('accepts each good kind', async () => {
    const e = { ...(await env()), userHome: false };
    const r = validateTrigger(['file:src/orders/*.ts', 'symbol:#orders', 'medium:rendered', 'situation:release', 'situation:$fulfil-order/out-of-stock'], e);
    expect(r.ok).toBe(true);
    expect(r.report.map((x) => x.ok)).toEqual([true, true, true, true, true]);
    expect(r.report[0].says).toBe('matches 2 files: src/orders/allocation.ts, src/orders/fulfil.ts');
    expect(r.report[1].says).toMatch(/^component #orders, declared in /);
    expect(r.report[3].says).toContain('its detector: a version line changed');
    expect(r.report[4].says).toContain('a recorded case of $fulfil-order');
    expect(r.items).toHaveLength(5);
  });

  it('refuses each bad kind, with the reason', async () => {
    const e = { ...(await env()), userHome: false };
    const bad = (t: unknown): string => {
      const r = validateTrigger(t, e);
      expect(r.ok).toBe(false);
      return r.report.filter((x) => !x.ok).map((x) => x.says).join(' | ');
    };
    expect(bad(['file:src/nothing/**'])).toBe('matches no file in this repository');
    expect(bad(['file:**/*.rs'])).toBe('matches no file in this repository');
    expect(bad(['file:/etc/passwd'])).toMatch(/^not a glob from the repository root/);
    expect(bad(['file:../other/*.ts'])).toMatch(/^not a glob/);
    expect(bad(['symbol:#no-such-thing'])).toMatch(/^not in the symbol index/);
    expect(bad(['symbol:orders'])).toMatch(/^not in the symbol index/);
    expect(bad(['medium:code'])).toBe(`not a medium: one of ${MEDIUMS.join(', ')}`);
    expect(bad(['situation:when-tired'])).toMatch(/^not a work situation: one of release, dependency-change, schema-change, new-way-in, test-prune, migration/);
    expect(bad(['situation:$fulfil-order/no-such-case'])).toBe('$fulfil-order has no situation "no-such-case"');
    expect(bad(['situation:$no-flow/x'])).toBe('$no-flow is not in the symbol index');
    expect(bad(['whenever the build is slow'])).toMatch(/^not a trigger item/);
    expect(bad([])).toBe('');
    expect(bad(Array.from({ length: 9 }, () => 'medium:record'))).toContain('at most 8 items');
    // one bad item refuses the whole trigger
    expect(validateTrigger(['medium:record', 'medium:nope'], e).ok).toBe(false);
  });

  it('an extension-class glob with no match is accepted for a user-home note only', async () => {
    const base = await env();
    expect(validateTrigger(['file:**/*.swift'], { ...base, userHome: true })).toMatchObject({ ok: true, report: [{ says: 'an extension class (user-home note); matches no file in this repository' }] });
    expect(validateTrigger(['file:**/*.swift'], { ...base, userHome: false }).ok).toBe(false);
    expect(validateTrigger(['file:ios/**/*.swift'], { ...base, userHome: true }).ok).toBe(false);
  });
});

describe('writeNote: the one writer', () => {
  // @covers #note-triggers:round-trip seen file
  it('writes a triggered note, says what matched, and writes no counter', async () => {
    const r = writeNote({
      agentId: 'builder', context: 'When changing how stock is reserved', snippet: 'Reserve inside the same transaction as the order row.',
      concepts: ['allocation'], trigger: ['file:src/orders/*.ts', 'situation:schema-change'], scope: 'project',
    }, await env());
    expect(r.lines[0]).toMatch(/^ok {5} file:src\/orders\/\*\.ts {2}matches 2 files/);
    expect(r.filePath.startsWith(path.join(root, '.paradigm', 'notebooks', 'builder'))).toBe(true);
    const stored = yaml.load(fs.readFileSync(r.filePath, 'utf8')) as Record<string, unknown>;
    expect(stored.trigger).toEqual([{ file: 'src/orders/*.ts' }, { situation: 'schema-change' }]);
    expect(stored.context).toBe('When changing how stock is reserved');
    expect(stored.provenance).toMatchObject({ source: 'manual', createdBy: 'builder' });
    for (const counter of ['appliedCount', 'lastAppliedAt', 'appliedAndBrokeCount', 'trigger_derived', 'retired']) expect(counter in stored).toBe(false);
  });

  it('refuses a bad trigger and writes nothing', async () => {
    const e = await env();
    const attempt = (trigger: unknown, over: Record<string, unknown> = {}): string[] => {
      try {
        writeNote({ agentId: 'builder', context: 'When x', snippet: 'Do y.', concepts: ['x'], trigger, scope: 'project', ...over }, e);
      } catch (err) {
        expect(err).toBeInstanceOf(NoteWriteError);
        return (err as NoteWriteError).lines;
      }
      throw new Error('the writer accepted it');
    };
    expect(attempt(['file:src/gone/*.ts'])[0]).toMatch(/^refused file:src\/gone\/\*\.ts {2}matches no file/);
    expect(attempt(['symbol:#ghost'])[0]).toMatch(/^refused symbol:#ghost/);
    expect(attempt(['medium:vibes'])[0]).toMatch(/^refused medium:vibes/);
    expect(attempt(['situation:friday'])[0]).toMatch(/^refused situation:friday/);
    expect(attempt('when the moon is full')[0]).toMatch(/^refused /);
    // a good trigger with a context that is not one short line
    expect(attempt(['medium:record'], { context: 'x'.repeat(121) }).at(-1)).toMatch(/^refused context: 121 characters/);
    expect(attempt(['medium:record'], { context: '   ' }).at(-1)).toMatch(/^refused context: empty/);
    // an external entry cannot be given a trigger: it is never pushed
    expect(attempt(['medium:record'], { provenance: { source: 'external' } }).at(-1)).toMatch(/^refused trigger: an external/);
    expect(attempt(['medium:record'], { provenance: { source: 'manual', trust: 'external' } }).at(-1)).toMatch(/^refused trigger: an external/);
    expect(attempt(['medium:record'], { agentId: '../x' })[0]).toMatch(/^refused agent/);
    expect(fs.existsSync(path.join(root, '.paradigm', 'notebooks'))).toBe(false);
  });

  it('a note with no trigger is written untriggered and says so; a multi-line context becomes one line on a triggered note', async () => {
    const e = await env();
    const plain = writeNote({ agentId: 'tester', context: 'When a test flakes', snippet: 'Run it alone first.', concepts: ['flaky'], scope: 'project' }, e);
    expect(plain.trigger).toBeNull();
    expect(plain.lines).toEqual(['untriggered: the note is found by search and is never pushed. Add a trigger to have it handed over.']);
    expect(hasTrigger(plain.entry)).toBe(false);
    const flat = writeNote({ agentId: 'tester', context: 'When a UI\n  test flakes', snippet: 'Wait for the element.', concepts: ['ui-flaky'], trigger: ['medium:rendered'], scope: 'project' }, e);
    expect(flat.entry.context).toBe('When a UI test flakes');
  });

  it('a user-home note goes to the home and may carry an extension class', async () => {
    const r = writeNote({ agentId: 'builder', context: 'When writing Swift', snippet: 'Prefer value types.', concepts: ['swift'], trigger: ['file:**/*.swift'], scope: 'global' }, await env());
    expect(r.filePath.startsWith(path.join(os.homedir(), '.paradigm', 'notebooks', 'builder'))).toBe(true);
    expect(r.filePath.startsWith(root)).toBe(false);
  });

  it('reviseNote changes a trigger through the same checks, confirms a derived one, replaces a body and retires', async () => {
    const e = await env();
    const made = writeNote({ agentId: 'builder', context: 'When changing reservation', snippet: 'Old body.', concepts: ['reserve'], trigger: ['medium:record'], scope: 'project' }, e);
    // a migration would mark it derived; the file is edited as that step will
    const stored = yaml.load(fs.readFileSync(made.filePath, 'utf8')) as Record<string, unknown>;
    fs.writeFileSync(made.filePath, yaml.dump({ ...stored, trigger_derived: true, appliedCount: 4 }));
    expect(() => reviseNote('builder', made.entry.id, { trigger: ['file:src/none/*.ts'] }, e)).toThrow(NoteWriteError);
    expect((yaml.load(fs.readFileSync(made.filePath, 'utf8')) as Record<string, unknown>).trigger_derived).toBe(true);
    const fixed = reviseNote('builder', made.entry.id, { trigger: ['file:src/orders/allocation.ts'] }, e);
    expect(fixed.lines[0]).toMatch(/^ok {5} file:src\/orders\/allocation\.ts {2}matches 1 file/);
    let now = yaml.load(fs.readFileSync(made.filePath, 'utf8')) as Record<string, unknown>;
    expect(now.trigger).toEqual([{ file: 'src/orders/allocation.ts' }]);
    expect('trigger_derived' in now).toBe(false);
    reviseNote('builder', made.entry.id, { snippet: 'New body.' }, e);
    reviseNote('builder', made.entry.id, { retire: true }, e);
    now = yaml.load(fs.readFileSync(made.filePath, 'utf8')) as Record<string, unknown>;
    expect(now).toMatchObject({ snippet: 'New body.', retired: true });
    expect(() => reviseNote('builder', 'nb-builder-nope', { retire: true }, e)).toThrow(/no such note/);
    expect(loadNotebookEntries('builder', root)).toHaveLength(1);
  });
});

describe('the work-situation registry', () => {
  const state = (changed: Array<Partial<ChangedFile> & { path: string }>, branch = 'feat/x'): WorkState => ({
    branch, changed: changed.map((c) => ({ status: 'modified', added: [], removed: [], ...c })),
  });
  const found = (s: WorkState): string[] => [...detectWork(s).situations].sort();

  it('is closed, and every entry has a detector', () => {
    expect(SITUATION_IDS).toEqual(['release', 'dependency-change', 'schema-change', 'new-way-in', 'test-prune', 'migration']);
    for (const s of SITUATIONS) {
      expect(typeof s.detect).toBe('function');
      expect(s.detects.length).toBeGreaterThan(10);
    }
    expect(found(state([]))).toEqual([]);
  });

  it('release: a version line of a manifest changed', () => {
    expect(found(state([{ path: 'packages/a/package.json', added: ['  "version": "9.0.0",'], removed: ['  "version": "8.5.0",'] }]))).toEqual(['release']);
    expect(found(state([{ path: 'Cargo.toml', added: ['version = "1.2.0"'] }]))).toEqual(['release']);
    expect(found(state([{ path: 'package.json', added: ['    "build": "tsup",'] }]))).toEqual([]);
    expect(found(state([{ path: 'src/version.ts', added: ['"version": "1"'] }]))).toEqual([]);
  });

  it('dependency-change: a lockfile, or a dependency line of a manifest', () => {
    expect(found(state([{ path: 'package-lock.json', added: ['x'] }]))).toEqual(['dependency-change']);
    expect(found(state([{ path: 'packages/a/package.json', added: ['    "left-pad": "^1.3.0",'] }]))).toEqual(['dependency-change']);
    expect(found(state([{ path: 'go.mod', added: ['require x v1'] }]))).toEqual(['dependency-change']);
    expect(found(state([{ path: 'package.json', added: ['  "description": "a tool",'] }]))).toEqual([]);
  });

  it('schema-change, new-way-in, test-prune, migration', () => {
    expect(found(state([{ path: 'db/migrations/004_add_sku.sql', status: 'added' }]))).toEqual(['schema-change']);
    expect(found(state([{ path: 'src/cli.ts', added: ["program.command('refactor')"] }]))).toEqual(['new-way-in']);
    expect(found(state([{ path: 'src/api.ts', added: ["router.post('/orders', handler);"] }]))).toEqual(['new-way-in']);
    expect(found(state([{ path: 'src/api.test.ts', added: ["router.post('/orders', handler);"] }]))).toEqual([]);
    expect(found(state([{ path: 'src/a.test.ts', removed: ['it("x")'] }, { path: 'tests/b.test.ts', status: 'deleted' }]))).toEqual(['test-prune']);
    expect(found(state([{ path: 'src/a.test.ts', removed: ['it("x")'], added: ['it("y")'] }]))).toEqual([]);
    expect(found(state([{ path: 'src/a.ts', removed: ['x'] }]))).toEqual([]);
    expect(found(state([], 'paradigm/migrate-9.0'))).toEqual(['migration']);
    expect(found(state([], 'paradigm/refactor-project'))).toEqual(['migration']);
    expect(found(state([], 'feature/paradigm/migrate-x'))).toEqual([]);
  });

  it('mediums of changed files come from the file map', () => {
    expect([mediumOfFile('src/ui/Cart.tsx'), mediumOfFile('db/schema.prisma'), mediumOfFile('docs/guide.md'), mediumOfFile('portal.yaml'), mediumOfFile('src/orders/allocation.ts'), mediumOfFile('src/auth/session.ts')])
      .toEqual(['rendered', 'record', 'document', 'access', 'program', 'access']);
    expect([...detectWork(state([{ path: 'src/ui/Cart.tsx' }, { path: 'README.md' }])).mediums].sort()).toEqual(['document', 'rendered']);
  });

  it('readWorkState reads the branch and the uncommitted change from git, and is empty outside git', () => {
    expect(readWorkState(root)).toEqual({ branch: '', changed: [] });
    const g = (...args: string[]): void => {
      execFileSync('git', ['-C', root, ...args], { stdio: 'ignore', env: { ...process.env, GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@example.com', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@example.com', GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_SYSTEM: '/dev/null' } });
    };
    write('package.json', '{\n  "name": "fixture",\n  "version": "1.0.0"\n}\n');
    write('src/old.test.ts', 'it("a", () => {});\nit("b", () => {});\n');
    g('init', '-q', '-b', 'paradigm/migrate-9.0');
    g('add', '-A');
    g('commit', '-q', '-m', 'base');
    write('package.json', '{\n  "name": "fixture",\n  "version": "1.1.0"\n}\n');
    write('src/old.test.ts', 'it("a", () => {});\n');
    write('src/routes.ts', "router.get('/health', ok);\n");
    const s = readWorkState(root);
    expect(s.branch).toBe('paradigm/migrate-9.0');
    expect(s.changed.find((f) => f.path === 'package.json')).toMatchObject({ status: 'modified', added: ['  "version": "1.1.0"'], removed: ['  "version": "1.0.0"'] });
    expect(s.changed.find((f) => f.path === 'src/routes.ts')).toMatchObject({ status: 'added' });
    expect([...detectWork(s).situations].sort()).toEqual(['migration', 'new-way-in', 'release', 'test-prune']);
  });
});

describe('proposeTriggers: a dry run over existing entries', () => {
  const entry = (agent: string, home: 'repo' | 'user', id: string, over: Record<string, unknown>): string => {
    const dir = home === 'repo' ? path.join(root, '.paradigm', 'notebooks', agent) : path.join(os.homedir(), '.paradigm', 'notebooks', agent);
    fs.mkdirSync(dir, { recursive: true });
    const file = path.join(dir, `${id}.yaml`);
    fs.writeFileSync(file, yaml.dump({ id, context: 'When working', snippet: 'Do the thing.', provenance: { source: 'manual' }, appliedCount: 0, confidence: 0.9, concepts: [], tags: [], created: '2026-03-01T00:00:00.000Z', updated: '2026-03-01T00:00:00.000Z', ...over }));
    return file;
  };

  it('never derives medium:program from a note\'s words, and its words still keep the note out of another medium', async () => {
    entry('builder', 'repo', 'nb-builder-tests', { context: 'When writing vitest tests for the cli', concepts: ['vitest', 'testing', 'typescript'], tags: ['testing'] });
    // more program words than document words: nothing is proposed, not `document`
    entry('builder', 'repo', 'nb-builder-mixed', { context: 'When the cli build changes', concepts: ['docs', 'cli', 'build', 'node'] });
    const report = proposeTriggers(await env());
    expect(report.proposals).toEqual([]);
    expect(report).toMatchObject({ read: 2, none: 2, byKind: { medium: 0 } });
  });

  it('a project note takes a keyword medium only for rendered or access; a withheld keyword is counted, never proposed', async () => {
    entry('tester', 'user', 'nb-tester-home-css', { context: 'When styling a list', concepts: ['css'], tags: ['layout'] });
    entry('tester', 'repo', 'nb-tester-repo-css', { context: 'When styling a list', concepts: ['css'], tags: ['layout'] });
    entry('builder', 'repo', 'nb-builder-repo-sql', { context: 'When the schema migration runs', concepts: ['sql', 'migration'] });
    entry('builder', 'repo', 'nb-builder-repo-auth', { context: 'When a route needs a session check', concepts: ['auth', 'jwt'] });
    const report = proposeTriggers(await env());
    expect(report.proposals).toEqual([
      { agent: 'builder', id: 'nb-builder-repo-auth', home: 'repo', propose: [{ medium: 'access' }], by: 'keyword' },
      { agent: 'tester', id: 'nb-tester-repo-css', home: 'repo', propose: [{ medium: 'rendered' }], by: 'keyword' },
    ]);
    expect(report).toMatchObject({ none: 2, withheld: 2, byKind: { medium: 2 } });
  });

  it('derives file, symbol and medium triggers from the entry itself, invents none, and writes nothing', async () => {
    const files = [
      entry('builder', 'repo', 'nb-builder-path', { snippet: 'See src/orders/allocation.ts:12 for the reserve call.' }),
      entry('builder', 'user', 'nb-builder-base', { snippet: 'The same trap is in fulfil.ts.' }),
      entry('builder', 'repo', 'nb-builder-sym', { context: 'When touching #orders', snippet: 'Keep reserve and ship apart.' }),
      entry('tester', 'user', 'nb-tester-kw', { context: 'When styling a list', concepts: ['css', 'tailwind'], tags: ['layout'] }),
      entry('tester', 'user', 'nb-tester-tie', { concepts: ['css', 'sql'] }),
      entry('reviewer', 'repo', 'nb-reviewer-none', { context: 'When the founder asks twice', snippet: 'Answer the question first.' }),
      entry('reviewer', 'repo', 'nb-reviewer-gone', { snippet: 'Look at dist/index.js and middleware.ts.' }),
      entry('builder', 'repo', 'nb-builder-has', { trigger: [{ medium: 'record' }], snippet: 'src/orders/fulfil.ts' }),
      entry('builder', 'repo', 'nb-builder-ext', { provenance: { source: 'external' }, snippet: 'src/orders/fulfil.ts' }),
      // an agent that is not on the roster is not read at all
      entry('forge', 'user', 'nb-forge-x', { snippet: 'src/orders/fulfil.ts' }),
    ];
    const before = files.map((f) => fs.readFileSync(f, 'utf8'));
    const report = proposeTriggers(await env());
    expect(report.agents).toEqual([...DEFAULT_ROSTER]);
    // a user-home note takes no keyword medium: nb-tester-kw stays untriggered and is withheld
    expect(report).toMatchObject({ read: 9, alreadyTriggered: 1, skipped: 1, none: 4, withheld: 1, byKind: { file: 2, symbol: 1, medium: 0 } });
    expect(report.proposals).toEqual([
      { agent: 'builder', id: 'nb-builder-base', home: 'user', propose: [{ file: 'src/orders/fulfil.ts' }], by: 'basename' },
      { agent: 'builder', id: 'nb-builder-path', home: 'repo', propose: [{ file: 'src/orders/allocation.ts' }], by: 'path' },
      { agent: 'builder', id: 'nb-builder-sym', home: 'repo', propose: [{ symbol: '#orders' }], by: 'symbol' },
    ]);
    // the report carries ids and triggers, never a note's words
    expect(JSON.stringify(report)).not.toMatch(/reserve call|same trap|styling a list/);
    expect(files.map((f) => fs.readFileSync(f, 'utf8'))).toEqual(before);
    // every proposal would pass the writer
    const e = await env();
    for (const p of report.proposals) expect(validateTrigger(p.propose, { ...e, userHome: p.home === 'user' }).ok).toBe(true);
  });
});
