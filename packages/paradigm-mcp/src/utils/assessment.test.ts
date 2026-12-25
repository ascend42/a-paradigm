// @covers #assessment:round-trip seen file
// A fixture project on disk is assessed and every number is asserted against
// what the fixture holds. Nothing may be written, and no line may call a
// thing covered, safe or complete.
import { ruleEverySituation } from './__fixtures__/rule-situations.js';
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { buildAssessment, ciState, formatAssessment, formatUntaggedList, normalizeScopePath, untaggedFor, REFACTOR_DEFINITION, SCOPE_SECTIONS } from './assessment.js';
import { aggregateFromDirectory } from '@a-company/premise-core';
import { computeWorkMap, rebuildWorkMap } from './work-map-store.js';
import { listProjectFiles } from './project-files.js';

const AT = '@';
let root = '';

function write(rel: string, content: string): void {
  const abs = path.join(root, rel);
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  fs.writeFileSync(abs, content);
}

/** Every file under the root with its bytes and mtime: "nothing was written". */
function snapshot(): string {
  const out: string[] = [];
  const walk = (d: string): void => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const p = path.join(d, e.name);
      if (e.isDirectory()) {
        out.push(`${p}/ ${fs.statSync(p).mtimeMs}`);
        walk(p);
      } else out.push(`${p} ${fs.statSync(p).mtimeMs} ${fs.readFileSync(p, 'latin1')}`);
    }
  };
  walk(root);
  return out.sort().join('\n');
}

function fixture(): void {
  write('.paradigm/config.yaml', 'version: "2.0"\nproject: assessment-fixture\n');
  write(
    '.purpose',
    [
      'name: assessment-fixture',
      'components:',
      '  cart:',
      '    description: The cart.',
      '    path: src/cart.ts',
      '    gates: ["^owner"]',
      '    signals: ["!cart-changed"]',
      '    checks:',
      '      - "npx vitest run tests/cart.test.ts"',
      '      - "npm run missing-script"',
      '      - "cd nowhere && node x.js"',
      '      - "echo hello"',
      '  orders:',
      '    description: Orders, found by its file name.',
      '  loose:',
      '    description: Names no file and has none of its name.',
      '  cli:',
      '    description: The command line.',
      '    path: src/cli.ts',
      'signals:',
      '  cart-changed:',
      '    description: The cart changed.',
      'flows:',
      '  checkout:',
      '    description: A person pays for a cart.',
      "    steps: ['#cart', '^owner', '!cart-changed']",
      '    situations:',
      '      - id: paid',
      '        when: A person pays for a cart of two items.',
      '        expect:',
      '          - { medium: record, text: One order holds both items. }',
      '        source: confirmed',
      '        ref: "the owner, 2026-12-01: one order, both items"',
      '      - id: paid-twice',
      '        when: The pay button is pressed twice.',
      '        expect:',
      '          - { medium: record, text: One order. }',
      '  bare:',
      '    description: A flow nobody wrote a case for.',
      "    steps: ['#cli']",
    ].join('\n'),
  );
  write('portal.yaml', 'version: 2.0.0\ngates:\n  owner:\n    description: Only the owner.\nroutes:\n  POST /api/cart:\n    - ^owner\n');
  write('package.json', JSON.stringify({ name: 'fixture', scripts: { test: 'vitest run' } }));
  write('.github/workflows/ci.yml', 'on:\n  pull_request:\njobs:\n  test:\n    steps:\n      - run: npm test\n');
  write('src/cart.ts', 'export const cart = 1;\n');
  write('src/orders.ts', 'export const orders = 1;\n');
  write('src/free.ts', 'export const free = 1;\n');
  write('src/cli.ts', "import { Command } from 'commander';\nnew Command().command('sync');\n");
  write(
    'tests/cart.test.ts',
    [
      "import { cart } from '../src/cart';",
      `// ${AT}covers #cart:round-trip seen record`,
      "it('stores the cart', () => { cart; });",
      `// ${AT}covers ^owner:allowed`,
      "it('lets the owner in', () => {});",
      `// ${AT}covers ^owner:refused`,
      "it('refuses a stranger', () => {});",
      `// ${AT}covers $checkout:paid`,
      "it('one order for two items', () => {});",
    ].join('\n'),
  );
  write('tests/orders.test.ts', "import { orders } from '../src/orders';\nit('orders', () => { orders; });\n");
  write('tests/bad.test.ts', `import { cart } from '../src/cart';\n// ${AT}covers #nobody:round-trip seen record\nit('x', () => { cart; });\n`);
}

beforeEach(async () => {
  root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'assessment-')));
  fixture();
  // a person confirmed the fixture's believed situations (#situation-rulings); without the ruling they read as assumed
  await ruleEverySituation(root);
});
afterEach(() => {
  fs.rmSync(root, { recursive: true, force: true });
});

describe('buildAssessment, the whole project', () => {
  it('counts the fixture number by number and writes nothing', async () => {
    const before = snapshot();
    const a = await buildAssessment(root, { kind: 'project' }, { now: new Date('2026-12-23T00:00:00Z') });
    expect(snapshot()).toBe(before);

    expect(a.scope).toEqual({ kind: 'project', label: 'project' });
    expect(a.map.source).toBe('memory');
    expect(a.sections).toEqual(SCOPE_SECTIONS.project);

    expect(a.ownership?.components).toEqual({ total: 4, explicit: 2, derivedName: 1, folder: 1, none: 0 });
    expect(a.ownership?.files).toEqual({ total: 4, explicit: 2, derivedName: 1, folder: 1, noLedger: 0 });
    expect(a.ownership?.unownedByFolder).toEqual([{ folder: '.', files: 1, ledger: true }]);
    expect(a.ownership?.componentsOwningNoFile).toEqual(['#loose']);

    // 4 round trips and one entry (cli:sync); 2 gate cases; 1 signal; two flows: steps x2 and two situations.
    expect(a.obligations).toMatchObject({ total: 12, verifies: 1, preserves: 3, handlerOnly: 0, noneTagged: 8, gates: { total: 1, bothCases: 1 } });
    expect(a.obligations?.byKind).toEqual({
      component: { symbols: 4, total: 5, verifies: 0, preserves: 1, handlerOnly: 0, noneTagged: 4 },
      flow: { symbols: 2, total: 4, verifies: 1, preserves: 0, handlerOnly: 0, noneTagged: 3 },
      gate: { symbols: 1, total: 2, verifies: 0, preserves: 2, handlerOnly: 0, noneTagged: 0 },
      signal: { symbols: 1, total: 1, verifies: 0, preserves: 0, handlerOnly: 0, noneTagged: 1 },
    });
    expect(a.obligations?.noneTaggedKeys).toBeUndefined();

    expect(a.waysIn).toMatchObject({ derived: 2, recorded: 0, checks: { total: 2, real: 0, behind: 0, none: 2 }, flows: { total: 2, noneRecorded: 2 }, refusalsNoGate: 0 });
    expect(a.waysIn?.byKind).toEqual({ cli: { total: 1, real: 0, behind: 0, none: 1 }, http: { total: 1, real: 0, behind: 0, none: 1 } });

    expect(a.flows).toEqual({ total: 2, withSituation: 1, withoutSituation: ['$bare'] });
    expect(a.situations).toEqual({ total: 2, confirmed: 1, realCase: 0, assumed: 1, ignored: 0, list: [{ target: '$checkout/paid', source: 'confirmed' }, { target: '$checkout/paid-twice', source: 'assumed' }] });

    expect(a.tags).toMatchObject({ testFiles: 3, taggedFiles: 1, verifies: 1, preserves: 0, keepsOnly: 0, untaggedFiles: 2, valid: 4, invalid: 1 });
    expect(a.tags?.invalidList.map((t) => [t.file, t.line, t.issue])).toEqual([['tests/bad.test.ts', 2, 'unknown-symbol']]);

    // bad.test.ts imports only the cart, which has a tagged check; orders.test.ts may be the only check on orders.
    expect(a.prune?.candidates.map((c) => [c.file, c.reason])).toEqual([['tests/bad.test.ts', 'untagged']]);
    expect(a.prune).toMatchObject({ total: 1, held: { named: 0, onlyCheck: 1, noImports: 0, importsNotKnown: 0, helper: 0, partlyTagged: 0 }, taggedButSkipped: [], only: [] });

    expect(a.cannotFire).toMatchObject({ commands: 4, notJudged: 1, testPathsMissing: 0 });
    expect(a.cannotFire?.items.map((i) => [i.symbol, i.command, i.missing])).toEqual([
      ['#cart', 'npm run missing-script', ['package script missing-script in the root']],
      ['#cart', 'cd nowhere && node x.js', ['folder nowhere', 'file nowhere/x.js']],
    ]);

    expect(a.ci).toEqual({ testsOnPullRequests: 'yes', workflows: 1, evidence: '.github/workflows/ci.yml names pull_request and a test command' });
    expect(a.ledger).toMatchObject({ descriptionsOver: 0, pathsMissing: 0, unparsedPurposeFiles: 0 });
    expect(a.ledger?.rows.map((r) => r.name)).not.toContain('Work map');
    expect(a.hooks).toBeUndefined();
    expect(a.untagged).toBeUndefined();
    expect(a.worklist).toEqual({ 'flow-no-situation': 1, 'tag-invalid': 1, 'prune-candidate': 1, 'file-no-owner': 1 });

    // The gaps are the counts above, largest first.
    expect(a.gaps.map((g) => [g.id, g.count, g.of])).toEqual([
      ['obligations-none-tagged', 8, 12],
      ['checks-cannot-fire', 2, 4],
      ['tests-untagged', 2, 3],
      ['ways-in-no-check', 2, 2],
      ['components-no-file', 1, 4],
      ['files-no-owner', 1, 4],
      ['flows-no-situation', 1, 2],
      ['situations-assumed', 1, 2],
      ['tags-invalid', 1, 5],
    ]);
    // What was not scanned is said, not left out.
    expect(a.notLookedAt.join('\n')).toMatch(/hook state/);
    expect(a.notLookedAt.join('\n')).toMatch(/symbols changed on this branch/);
    expect(a.notLookedAt.join('\n')).toMatch(/docs and generated instructions/);
    expect(a.notLookedAt.join('\n')).toMatch(/agent definitions/);
  });

  it('counts the same obligations, tags and worklist as the map it was built from', async () => {
    const aggregation = await aggregateFromDirectory(root);
    const files = listProjectFiles(root).files;
    const map = computeWorkMap({ rootDir: root, aggregation }, files, { edges: 'memory' });
    const a = await buildAssessment(root, { kind: 'project' }, { aggregation, files, map });
    const s = map.stats;
    expect([a.obligations?.total, a.obligations?.verifies, a.obligations?.preserves, a.obligations?.noneTagged]).toEqual([s.obligations.total, s.obligations.verifies, s.obligations.preserves, s.obligations.noneTagged]);
    expect(a.obligations?.handlerOnly).toBe(s.handlerOnly);
    expect(a.ownership?.components).toEqual(s.components);
    expect(a.ownership?.files.total).toBe(s.files);
    expect([a.ownership?.files.explicit, a.ownership?.files.derivedName, a.ownership?.files.folder, a.ownership?.files.noLedger]).toEqual([s.owners.explicit, s.owners.derivedName, s.owners.folder, s.owners.none]);
    expect([a.tags?.testFiles, a.tags?.taggedFiles, a.tags?.valid, a.tags?.invalid]).toEqual([s.tags.testFiles, s.tags.taggedFiles, s.tags.valid, s.tags.invalid]);
    expect(a.waysIn?.derived).toBe(s.waysIn.derived);
    expect(a.situations?.total).toBe(s.situations.total);
    expect(a.worklist).toEqual(s.worklist);
  });

  it('takes hook rows and changed files from its caller, and lists what the branch left untagged', async () => {
    const a = await buildAssessment(root, { kind: 'project' }, {
      hooks: { rows: [{ name: 'Claude Code hooks', status: 'missing', message: 'not installed' }] },
      changed: { base: 'main', files: ['src/cart.ts', 'src/free.ts', 'src/cli.ts', 'README.md', 'tests/cart.test.ts'] },
    });
    expect(a.hooks?.rows).toHaveLength(1);
    expect(a.untagged).toEqual({
      from: 'main',
      changedFiles: 5,
      unowned: ['src/free.ts'],
      symbols: [
        { symbol: '#cart', files: ['src/cart.ts'], obligations: 1, noneTagged: [], testsBeside: ['tests/bad.test.ts', 'tests/cart.test.ts'] },
        { symbol: '#cli', files: ['src/cli.ts'], obligations: 2, noneTagged: ['#cli:round-trip', '#cli:entry via cli:sync'], testsBeside: [] },
      ],
      totals: { symbols: 2, obligations: 3, noneTagged: 2, tagged: 1 },
    });
    expect(a.notLookedAt.join('\n')).not.toMatch(/hook state|symbols changed on this branch/);
    const text = formatUntaggedList(a.untagged!).join('\n');
    expect(text).toContain('Untagged, from main: 2 symbols, 3 obligations, 2 with no tagged check, 1 tagged');
    expect(text).toContain('none-tagged  #cli:entry via cli:sync');
    expect(text).toContain('tests beside none found');
    expect(text).toContain('1 changed source file no component owns');

    const failed = await buildAssessment(root, { kind: 'tests' }, { changed: { base: 'main', error: 'git has no ref `main` here' } });
    expect(failed.untagged).toBeUndefined();
    expect(failed.notLookedAt).toContain('symbols changed on this branch: git has no ref `main` here');
  });

  it('builds the map in memory, and says how many files are newer, when a tag changed after the saved map was built', async () => {
    const aggregation = await aggregateFromDirectory(root);
    const map = computeWorkMap({ rootDir: root, aggregation }, undefined, { edges: 'memory' });
    write('.paradigm/map.json', JSON.stringify(map));
    const saved = await buildAssessment(root);
    expect(saved.map.source).toBe('map.json');
    expect(saved.tags?.invalid).toBe(1);

    // The invalid tag in bad.test.ts is fixed after the map was saved; its mtime is pinned later than the build so the test does not race the clock.
    write('tests/bad.test.ts', `import { cart } from '../src/cart';\n// ${AT}covers #cart:round-trip seen record\nit('x', () => { cart; });\n`);
    const later = new Date(Date.parse(map.generatedAt) + 60_000);
    fs.utimesSync(path.join(root, 'tests/bad.test.ts'), later, later);

    const a = await buildAssessment(root);
    expect(a.map.source).toBe('memory');
    expect(a.map.newerFiles).toBe(1);
    expect(a.tags?.invalid).toBe(0);
    expect(formatAssessment(a)[2]).toBe('Read-only: nothing was written and no model was called. The map was built in memory: 1 file is newer than .paradigm/map.json.');
  });

  it('reads a persisted map when it holds the prune list, and builds again when it predates it', async () => {
    const aggregation = await aggregateFromDirectory(root);
    const map = computeWorkMap({ rootDir: root, aggregation }, undefined, { edges: 'memory' });
    const built = new Date(Date.now() + 60_000).toISOString();
    write('.paradigm/map.json', JSON.stringify({ ...map, generatedAt: built }));
    const read = await buildAssessment(root);
    expect(read.map).toEqual({ source: 'map.json', generatedAt: built });
    expect(formatAssessment(read)[2]).toContain(`The map was read from .paradigm/map.json (built ${built.slice(0, 16).replace('T', ' ')} UTC).`);
    const { prune: _prune, ...old } = map;
    write('.paradigm/map.json', JSON.stringify(old));
    const rebuilt = await buildAssessment(root);
    expect(rebuilt.map.source).toBe('memory');
    expect(rebuilt.prune?.total).toBe(1);
  });
});

describe('buildAssessment, a scope', () => {
  it('reports only the sections a scope word names', async () => {
    const tests = await buildAssessment(root, { kind: 'tests' });
    expect(tests.ownership).toBeUndefined();
    expect(tests.flows).toBeUndefined();
    expect(tests.ledger).toBeUndefined();
    expect(tests.tags?.testFiles).toBe(3);
    expect(tests.obligations?.total).toBe(12);
    expect(tests.ci?.testsOnPullRequests).toBe('yes');

    const ledger = await buildAssessment(root, { kind: 'ledger' });
    expect(ledger.tags).toBeUndefined();
    expect(ledger.prune).toBeUndefined();
    expect(ledger.obligations).toBeUndefined();
    expect(ledger.ownership?.components.total).toBe(4);
    expect(ledger.flows?.withoutSituation).toEqual(['$bare']);

    for (const kind of ['docs', 'agents'] as const) {
      const a = await buildAssessment(root, { kind });
      expect(a.sections).toEqual([]);
      expect(a.gaps).toEqual([]);
      expect(a.notLookedAt.length).toBeGreaterThan(0);
      expect(formatAssessment(a).join('\n')).toContain(`Nothing in scope \`${kind}\` is assessed by this version.`);
    }
  });

  it('narrows every count to a symbol and what it names one hop away', async () => {
    const a = await buildAssessment(root, { kind: 'symbol', symbol: 'cart' });
    expect(a.scope).toEqual({ kind: 'symbol', value: '#cart', label: '#cart' });
    // the cart, its gate and signal, and the flow that names it
    expect(a.area).toMatchObject({ files: 1, symbolsTotal: 4, testFiles: 2 });
    expect([...a.area!.symbols].sort()).toEqual(['!cart-changed', '#cart', '$checkout', '^owner']);
    expect(a.ownership?.components).toEqual({ total: 1, explicit: 1, derivedName: 0, folder: 0, none: 0 });
    expect(a.ownership?.files).toEqual({ total: 1, explicit: 1, derivedName: 0, folder: 0, noLedger: 0 });
    expect(a.obligations).toMatchObject({ total: 7, verifies: 1, preserves: 3, noneTagged: 3 });
    expect([...a.obligations!.noneTaggedKeys!].sort()).toEqual(['!cart-changed:observed', '$checkout:paid-twice', '$checkout:steps']);
    expect(a.flows).toEqual({ total: 1, withSituation: 1, withoutSituation: [] });
    expect(a.tags).toMatchObject({ testFiles: 2, taggedFiles: 1, untaggedFiles: 1, invalid: 1 });
    expect(a.prune?.total).toBe(1);
    expect(a.prune?.held).toBeUndefined();
    expect(a.cannotFire?.items).toHaveLength(2);
    expect(a.hooks).toBeUndefined();
    expect(a.ci).toBeUndefined();
    expect(a.notLookedAt.join('\n')).toMatch(/project-wide rows/);
  });

  it('narrows to a path', async () => {
    const a = await buildAssessment(root, { kind: 'path', path: './src/' });
    expect(a.scope).toEqual({ kind: 'path', value: 'src', label: 'src' });
    expect(a.ownership?.files).toEqual({ total: 4, explicit: 2, derivedName: 1, folder: 1, noLedger: 0 });
    // the components that own a file under src; the loose one owns none there
    expect(a.ownership?.components).toEqual({ total: 3, explicit: 2, derivedName: 1, folder: 0, none: 0 });
    expect(a.obligations?.byKind.component).toMatchObject({ symbols: 3, total: 4 });
    expect(a.obligations?.byKind.flow.symbols).toBe(0);
    expect(a.waysIn?.byKind).toEqual({ cli: { total: 1, real: 0, behind: 0, none: 1 } });
    expect(a.tags?.testFiles).toBe(3);
  });

  it("a command's folder lists that command's way in: the way in is scoped by its handler file, not the file that registers it", async () => {
    write('src/cli.ts', [
      "import { Command } from 'commander';",
      'const program = new Command();',
      "program.command('sync');",
      "program.command('pay').action(async () => {",
      "  const { pay } = await import('./commands/pay/index.js');",
      '});',
      '',
    ].join('\n'));
    write('src/commands/pay/index.ts', 'export const pay = 1;\n');
    const whole = await buildAssessment(root, { kind: 'project' });
    expect(whole.waysIn?.byKind.cli.total).toBe(2);
    // the folder of the handler: cli:pay is registered in src/cli.ts and answered here
    const folder = await buildAssessment(root, { kind: 'path', path: 'src/commands/pay' });
    expect(folder.waysIn?.derived).toBe(1);
    expect(folder.waysIn?.byKind).toEqual({ cli: { total: 1, real: 0, behind: 0, none: 1 } });
    // a path that holds only the registering file keeps the way in that has no handler (cli:sync) and not cli:pay
    write('bin/cli.ts', "import { Command } from 'commander';\nconst program = new Command();\nprogram.command('ship').action(async () => {\n  const { ship } = await import('../src/commands/pay/index.js');\n});\nprogram.command('plain');\n");
    const bin = await buildAssessment(root, { kind: 'path', path: 'bin' });
    expect(bin.waysIn?.derived).toBe(1);
    const again = await buildAssessment(root, { kind: 'path', path: 'src/commands/pay' });
    expect(again.waysIn?.derived).toBe(2);
  });

  const refused: Array<[string, Parameters<typeof buildAssessment>[1], RegExp]> = [
    ['a path above the root', { kind: 'path', path: '../..' }, /outside this project/],
    ['an absolute path elsewhere', { kind: 'path', path: '/etc' }, /outside this project/],
    ['a path nothing is under', { kind: 'path', path: 'nowhere' }, /No project file is under nowhere/],
    ['a path with a control character', { kind: 'path', path: 'src\u0000' }, /outside this project/],
    ['a symbol nobody declared', { kind: 'symbol', symbol: '#ghost' }, /#ghost is not a declared symbol here/],
    ['a symbol that is a path', { kind: 'symbol', symbol: '../../etc/passwd' }, /is not a declared symbol here/],
  ];
  it.each(refused)('refuses %s with one plain line', async (_name, scope, message) => {
    const before = snapshot();
    await expect(buildAssessment(root, scope)).rejects.toThrow(message);
    expect(snapshot()).toBe(before);
  });
});

describe('the report a person reads', () => {
  it('leads with the definition and the largest gaps, and never calls anything covered, safe or complete', async () => {
    const a = await buildAssessment(root, { kind: 'project' }, {
      now: new Date('2026-12-23T00:00:00Z'),
      hooks: { rows: [{ name: 'Claude Code hooks', status: 'missing', message: 'not installed in this project' }] },
      changed: { base: 'main', files: ['src/cli.ts'] },
    });
    const lines = formatAssessment(a);
    expect(lines[0]).toBe('paradigm refactor project (quick)  2026-12-23');
    expect(lines[1]).toBe(REFACTOR_DEFINITION);
    expect(lines[2]).toBe('Read-only: nothing was written and no model was called. The map was built in memory.');
    const text = lines.join('\n');
    const gaps = lines.slice(lines.indexOf('LARGEST GAPS') + 1, lines.indexOf('LARGEST GAPS') + 7);
    expect(gaps[0]).toBe('1. obligations: 8 of 12 have no tagged check (1 verified, 3 preserved); start with #orders:round-trip (tester)');
    expect(gaps[4].startsWith('5. ')).toBe(true);
    expect(gaps[5]).toMatch(/^ {3}and 4 smaller: /);
    expect(text).toContain('tests       3 files | 1 tagged: 1 verify, 0 preserve, 0 @keeps only; 2 untagged; 1 invalid tags; 1 prune candidate for a person to judge');
    expect(text).toContain('ledger      4 components | 3 own a file (2 explicit, 1 by name); 1 own none (1 folder only, 0 nothing); 0 over size; 0 paths missing; 0 .purpose unparsed');
    expect(text).toContain('files       4 source files | 1 owned by no component (1 folder only, 0 with no .purpose above), in 1 folders');
    expect(text).toContain('flows       2 | 1 have a situation; situations 2: 1 confirmed, 0 real-case, 1 assumed');
    expect(text).toContain('obligations 12 | verifies 1, preserves 3, none-tagged 8');
    expect(text).toContain('gates       1 | 1 have both an allowed and a refused check');
    expect(text).toContain('cannot fire 4 checks commands | 2 name something that is not there; 1 not judged; 0 tests paths missing');
    expect(text).toContain('this branch against main: 1 files changed, 1 symbols own them | 0 of 2 obligations tagged, 2 none-tagged; 0 changed source files nobody owns');
    expect(text).toContain('PRUNE CANDIDATES  (for a person to judge; nothing deletes a test)');
    expect(text).toContain('NOT LOOKED AT');
    expect(text).toContain('A DEFAULT RUN WOULD');
    expect(text).not.toMatch(/\b(covered|safe|complete)\b/i);
    expect(JSON.stringify(a)).not.toMatch(/\b(covered|safe|complete)\b/i);
    expect(lines.length).toBeLessThan(60);
  });
});

describe('ciState', () => {
  const cases: Array<[string, Record<string, string>, 'yes' | 'no' | 'not determined']> = [
    ['no workflow', {}, 'no'],
    ['a workflow on push only', { '.github/workflows/a.yml': 'on: push\njobs:\n  t:\n    steps:\n      - run: npm test\n' }, 'no'],
    ['pull_request and a test command', { '.github/workflows/a.yml': 'on: [pull_request]\njobs:\n  t:\n    steps:\n      - run: npx vitest run\n' }, 'yes'],
    ['pull_request and a script this scan does not know', { '.github/workflows/a.yaml': 'on: pull_request\njobs:\n  t:\n    steps:\n      - run: make ci\n' }, 'not determined'],
    ['the test command in another workflow than the pull request one', { '.github/workflows/a.yml': 'on: pull_request\njobs:\n  l:\n    steps:\n      - run: make lint\n', '.github/workflows/b.yml': 'on: push\njobs:\n  t:\n    steps:\n      - run: pytest\n' }, 'not determined'],
    ['a file that is not a workflow', { '.github/workflows/readme.md': 'pull_request npm test' }, 'no'],
  ];
  it.each(cases)('%s', (_name, files, want) => {
    for (const [rel, content] of Object.entries(files)) write(rel, content);
    for (const f of fs.readdirSync(path.join(root, '.github/workflows'))) if (!(`.github/workflows/${f}` in files)) fs.rmSync(path.join(root, '.github/workflows', f));
    expect(ciState(root, Object.keys(files)).testsOnPullRequests).toBe(want);
  });

  it('does not follow a workflow that is a symbolic link', () => {
    const outside = fs.mkdtempSync(path.join(os.tmpdir(), 'assessment-out-'));
    try {
      fs.writeFileSync(path.join(outside, 'w.yml'), 'on: pull_request\nrun: npm test\n');
      fs.rmSync(path.join(root, '.github/workflows/ci.yml'));
      fs.symlinkSync(path.join(outside, 'w.yml'), path.join(root, '.github/workflows/link.yml'));
      expect(ciState(root, ['.github/workflows/link.yml'])).toMatchObject({ testsOnPullRequests: 'no', workflows: 1 });
    } finally {
      fs.rmSync(outside, { recursive: true, force: true });
    }
  });
});

describe('normalizeScopePath and untaggedFor', () => {
  const paths: Array<[string, string | null]> = [
    ['src', 'src'],
    ['./src/', 'src'],
    ['.', '.'],
    ['src/../src/cart.ts', 'src/cart.ts'],
    ['..', null],
    ['../sibling', null],
    ['/etc/passwd', null],
    ['', null],
    ['a\u0000b', null],
    ['x'.repeat(1001), null],
  ];
  it.each(paths)('%j reads %j', (given, want) => {
    expect(normalizeScopePath(root, given)).toBe(want);
  });

  it('lists one symbol asked for by name, with the tests beside what it owns', async () => {
    const aggregation = await aggregateFromDirectory(root);
    const map = computeWorkMap({ rootDir: root, aggregation });
    const list = untaggedFor({ rootDir: root, aggregation }, map, { from: '#orders', symbols: ['#orders', '#ghost'] });
    expect(list.symbols).toEqual([{ symbol: '#orders', files: ['src/orders.ts'], obligations: 1, noneTagged: ['#orders:round-trip'], testsBeside: ['tests/orders.test.ts'] }]);
    expect(list.totals).toEqual({ symbols: 1, obligations: 1, noneTagged: 1, tagged: 0 });
  });
});

describe('buildAssessment, a saved map names only files that are still there', () => {
  it('a test deleted after the map was saved no longer reports its invalid tag: the map is stale and built in memory', async () => {
    const aggregation = await aggregateFromDirectory(root);
    rebuildWorkMap({ rootDir: root, aggregation });
    const saved = await buildAssessment(root);
    expect(saved.map.source).toBe('map.json');
    expect(saved.tags?.invalid).toBe(1);

    fs.rmSync(path.join(root, 'tests/bad.test.ts'));
    const after = await buildAssessment(root);
    expect(after.map.source).toBe('memory');
    expect(after.tags?.invalid).toBe(0);
    expect(after.tags?.invalidList).toEqual([]);
  });

  it('a map from a normal reindex, with nothing deleted or edited, is used as saved and not built in memory', async () => {
    const aggregation = await aggregateFromDirectory(root);
    const built = rebuildWorkMap({ rootDir: root, aggregation });
    const a = await buildAssessment(root);
    expect(a.map).toEqual({ source: 'map.json', generatedAt: built.generatedAt });
    expect(a.map.newerFiles).toBeUndefined();
    expect(a.tags?.invalid).toBe(1);
  });
});
