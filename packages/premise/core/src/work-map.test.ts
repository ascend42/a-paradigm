// @covers #work-map:round-trip seen file
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import {
  buildWorkMap,
  isMapFile,
  kebabFileName,
  kebabName,
  readMapFile,
  symbolObligations,
  writeMapFile,
  MAP_FILE,
  type MapFile,
} from './work-map.js';
import { aggregateFromDirectory } from './aggregator.js';
import type { SymbolEntry } from './types.js';

const AT = '@';
let root: string;

function write(rel: string, content: string): void {
  const abs = path.join(root, rel);
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  fs.writeFileSync(abs, content);
}

function listFiles(dir = root, rel = ''): string[] {
  const out: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const childRel = rel ? `${rel}/${entry.name}` : entry.name;
    if (entry.isDirectory()) out.push(...listFiles(path.join(dir, entry.name), childRel));
    else out.push(childRel);
  }
  return out.sort();
}

const isTest = (f: string): boolean => /(?:^|\/)tests\//.test(f) || /\.test\.[a-z]+$/.test(f);
const isFixture = (f: string): boolean => /(?:^|\/)fixtures\//.test(f);

async function build(): Promise<MapFile> {
  const aggregation = await aggregateFromDirectory(root);
  return buildWorkMap({ rootDir: root, symbols: aggregation.symbols, purposeFiles: aggregation.purposeFiles, files: listFiles(), isTest, isFixture }).map;
}

beforeEach(() => {
  root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'work-map-')));
});
afterEach(() => {
  fs.rmSync(root, { recursive: true, force: true });
});

describe('kebab names', () => {
  const cases: Array<[string, string]> = [
    ['BriefIndex', 'brief-index'],
    ['brief_index', 'brief-index'],
    ['#brief-index', 'brief-index'],
    ['MCPServer', 'mcp-server'],
    ['v2.parser', 'v2-parser'],
    ['  ', ''],
  ];
  it.each(cases)('%s reads %s', (name, expected) => {
    expect(kebabName(name)).toBe(expected);
  });
  it('drops only the last extension of a file', () => {
    expect(kebabFileName('src/a/BriefIndex.ts')).toBe('brief-index');
    expect(kebabFileName('src/profile.store.ts')).toBe('profile-store');
    expect(kebabFileName('Makefile')).toBe('makefile');
  });
});

describe('ownership, both ways', () => {
  it('gives each file and each component one of the four states', async () => {
    write(
      'src/.purpose',
      [
        'components:',
        '  cart:',
        '    description: The cart.',
        '    path: cart.ts',
        '  price-table:',
        '    description: Prices. Names no file; one file has its name.',
        '  twice:',
        '    description: Names no file; two files have its name.',
        '  nowhere:',
        '    description: Names no file and no file has its name.',
        '  taken:',
        '    description: Names no file; the one file of its name is already named by another component.',
        '  owner-of-taken:',
        '    description: Names taken.ts.',
        '    path: taken.ts',
      ].join('\n'),
    );
    write('empty/.purpose', 'components:\n  hollow:\n    description: Its folder holds no source file.\n');
    write('empty/notes.md', 'x');
    write('src/cart.ts', 'export const cart = 1;\n');
    write('src/lib/PriceTable.ts', 'export const p = 1;\n');
    write('src/a/twice.ts', '');
    write('src/b/twice.ts', '');
    write('src/taken.ts', '');
    write('src/loose.ts', '');
    write('scripts/run.sh', '');
    write('src/cart.test.ts', '');
    write('src/fixtures/sample.ts', '');
    write('README.md', '');

    const map = await build();
    expect(map.owners['src/cart.ts']).toEqual({ symbol: '#cart', how: 'explicit' });
    expect(map.owners['src/lib/PriceTable.ts']).toEqual({ symbol: '#price-table', how: 'derived-name' });
    expect(map.owners['src/taken.ts']).toEqual({ symbol: '#owner-of-taken', how: 'explicit' });
    expect(map.owners['src/loose.ts']).toEqual({ symbol: 'scope:src', how: 'folder' });
    expect(map.owners['src/a/twice.ts']).toEqual({ symbol: 'scope:src', how: 'folder' });
    // Tests, fixtures and non-source files are not owned code.
    expect(map.owners['src/cart.test.ts']).toBeUndefined();
    expect(map.owners['src/fixtures/sample.ts']).toBeUndefined();
    expect(map.owners['README.md']).toBeUndefined();
    expect(map.noLedger).toEqual(['scripts/run.sh']);
    expect(map.components).toEqual({
      '#cart': 'explicit',
      '#price-table': 'derived-name',
      '#twice': 'folder',
      '#nowhere': 'folder',
      '#taken': 'folder',
      '#owner-of-taken': 'explicit',
      '#hollow': 'none',
    });
    expect(map.stats.owners).toEqual({ explicit: 2, derivedName: 1, folder: 3, none: 1 });
    expect(map.stats.components).toEqual({ total: 7, explicit: 2, derivedName: 1, folder: 3, none: 1 });
    expect(map.stats.files).toBe(7);
  });
});

describe('obligations of a symbol', () => {
  const entry = (symbol: string, type: string, data: unknown = {}): SymbolEntry =>
    ({ id: symbol, symbol, type, source: 'purpose', filePath: '/x/.purpose', data, references: [], referencedBy: [] }) as unknown as SymbolEntry;
  const keys = (e: SymbolEntry, ways?: { derived: string[]; recorded: string[] }): string[] => symbolObligations(e, ways).map((s) => s.key);
  const situation = { id: 'late', when: 'A late change.', expect: [{ medium: 'record', text: 'Stored.' }], source: 'real-case', ref: 'T-1' };

  it('follows the kind', () => {
    expect(keys(entry('#c', 'component'))).toEqual(['#c:round-trip']);
    expect(keys(entry('$f', 'flow'))).toEqual(['$f:steps']);
    expect(keys(entry('^g', 'gate'))).toEqual(['^g:allowed', '^g:refused']);
    expect(keys(entry('!s', 'signal'))).toEqual(['!s:observed']);
    expect(keys(entry('~a', 'aspect'))).toEqual([]);
    expect(keys({ ...entry('#stub', 'component'), declared: false })).toEqual([]);
  });

  it('counts a situation once, or once per recorded way in', () => {
    expect(keys(entry('$f', 'flow', { situations: [situation] }))).toEqual(['$f:steps', '$f:late']);
    expect(keys(entry('$f', 'flow', { situations: [situation], ways_in: ['http:PUT /p', 'ui:/p'] }))).toEqual([
      '$f:steps',
      '$f:late via http:PUT /p',
      '$f:late via ui:/p',
    ]);
    const spec = symbolObligations(entry('$f', 'flow', { situations: [situation] }))[1];
    expect(spec).toMatchObject({ name: 'late', medium: 'record', source: 'real-case' });
  });

  it('counts a way in as entry: recorded ones when there is no situation, derived ones for a component only', () => {
    expect(keys(entry('$f', 'flow', { ways_in: ['cli:go'] }))).toEqual(['$f:steps', '$f:entry via cli:go']);
    expect(keys(entry('$f', 'flow'), { derived: ['cli:through-a-step'], recorded: [] })).toEqual(['$f:steps']);
    expect(keys(entry('#c', 'component'), { derived: ['cli:sync', 'mcp:t'], recorded: [] })).toEqual(['#c:round-trip', '#c:entry via cli:sync', '#c:entry via mcp:t']);
  });

  it('does not let a situation take the name of a built-in obligation', () => {
    expect(keys(entry('$f', 'flow', { situations: [{ ...situation, id: 'steps' }] }))).toEqual(['$f:steps']);
  });
});

describe('the map file', () => {
  async function project(): Promise<MapFile> {
    write(
      'src/.purpose',
      [
        'components:',
        '  profile-store:',
        '    description: Stores a profile.',
        '    path: profile-store.ts',
        '    signals: ["!profile-updated"]',
        '  cli:',
        '    description: The command line.',
        '    path: cli.ts',
        'signals:',
        '  profile-updated:',
        '    description: A profile changed.',
        'flows:',
        '  profile-edit:',
        '    description: A signed-in person changes their profile.',
        "    steps: ['#profile-store', '^profile-owner', '!profile-updated']",
        "    ways_in: ['http:PUT /api/profile']",
        '    situations:',
        '      - id: late-correction',
        '        when: A person corrects their date of birth a week after signing up.',
        '        expect:',
        '          - { medium: record, text: The stored date is the corrected one. }',
        '        source: real-case',
        '        ref: T-2026-11-02-004',
        '      - id: guessed',
        '        when: Someone saves twice.',
        '        expect:',
        '          - { medium: record, text: One record. }',
        '  bare:',
        '    description: A flow nobody wrote a case for.',
        "    steps: ['#cli']",
      ].join('\n'),
    );
    write('portal.yaml', 'version: 2.0.0\ngates:\n  profile-owner:\n    description: Only the owner.\nroutes:\n  PUT /api/profile:\n    - ^profile-owner\n  GET /open: []\n');
    write('src/profile-store.ts', "export function save() {}\nrequireGate('ghost');\n");
    write('src/cli.ts', "import { Command } from 'commander';\nnew Command().command('sync');\n");
    write(
      'tests/profile.test.ts',
      [
        `// ${AT}covers $profile-edit:late-correction via http:PUT /api/profile`,
        "it('stores the corrected date', () => {});",
        `// ${AT}covers $profile-edit:guessed behind http:PUT /api/profile`,
        "it('saves once', () => {});",
        `// ${AT}covers ^profile-owner:refused`,
        "it('refuses a stranger', () => {});",
        `// ${AT}covers #profile-store:round-trip`,
        `// ${AT}covers #nobody:round-trip seen record`,
      ].join('\n'),
    );
    write('tests/keeps.test.ts', `// ${AT}keeps guards the date parser's fourteen locale branches\n`);
    write('tests/untagged.test.ts', 'it("x", () => {});\n');
    return build();
  }

  it('holds ways in, both directions of the check map, the derived role and the worklist', async () => {
    const map = await project();
    expect(map.waysIn['#cli']).toEqual({ derived: ['cli:sync'], recorded: [] });
    expect(map.waysIn['^profile-owner']).toEqual({ derived: ['http:PUT /api/profile'], recorded: [] });
    // A flow takes its steps' ways in as derived, and its own list as recorded.
    expect(map.waysIn['$profile-edit']).toEqual({ derived: ['http:PUT /api/profile'], recorded: ['http:PUT /api/profile'] });
    expect(map.waysIn['$bare']).toEqual({ derived: ['cli:sync'], recorded: [] });
    expect(map.waysIn['#profile-store']).toBeUndefined();

    expect(map.checks.byObligation).toEqual({
      '$profile-edit:late-correction via http:PUT /api/profile': ['tests/profile.test.ts'],
      '^profile-owner:refused': ['tests/profile.test.ts'],
    });
    expect(map.checks.behind).toEqual({ '$profile-edit:guessed via http:PUT /api/profile': ['tests/profile.test.ts'] });
    // A real case behind the tag: the file verifies. Derived here, written by nobody.
    expect(map.checks.byFile['tests/profile.test.ts'].role).toBe('verifies');
    expect(map.checks.byFile['tests/keeps.test.ts']).toMatchObject({ covers: [], role: 'keeps', granularity: 'file' });
    expect(map.checks.byFile['tests/untagged.test.ts']).toBeUndefined();
    expect(map.checks.invalid.map((t) => [t.line, t.issue])).toEqual([
      [7, 'seen-required'],
      [8, 'unknown-symbol'],
    ]);

    expect(map.stats.tags).toEqual({ testFiles: 3, taggedFiles: 2, valid: 3, invalid: 2, keeps: 1, skippedFiles: 0 });
    expect(map.stats.situations).toMatchObject({ total: 2, realCase: 1, assumed: 1, confirmed: 0, flows: 2, flowsWithNone: 1 });
    // 2 round trips, 1 entry, 2 gate cases, 1 signal, and the two flows: steps x2, two situations through one way in.
    expect(map.stats.obligations).toEqual({ total: 10, verifies: 1, preserves: 2, noneTagged: 7 });
    expect(map.stats.handlerOnly).toBe(1);

    expect(map.worklist.map((w) => [w.kind, w.target, w.file])).toEqual([
      ['flow-no-situation', '$bare', 'src/.purpose'],
      ['refusal-no-gate', '^ghost', 'src/profile-store.ts'],
      ['refusal-no-gate', 'http:GET /open', 'portal.yaml'],
    ]);
    expect(map.stats.worklist).toEqual({ 'flow-no-situation': 1, 'refusal-no-gate': 2 });
    expect(JSON.stringify(map)).not.toMatch(/\b(covered|safe|complete)\b/);
  });

  it('is written, read back the same, and refused when it is not the expected shape', async () => {
    const map = await project();
    writeMapFile(root, map);
    expect(fs.existsSync(path.join(root, MAP_FILE))).toBe(true);
    expect(readMapFile(root)).toEqual(map);

    const file = path.join(root, MAP_FILE);
    const tamper = (change: (m: any) => void): unknown => {
      const copy = JSON.parse(JSON.stringify(map));
      change(copy);
      fs.writeFileSync(file, JSON.stringify(copy));
      return readMapFile(root);
    };
    const bad: Array<[string, (m: any) => void]> = [
      ['another version', (m) => { m.version = 2; }],
      ['a file key that leaves the root', (m) => { m.owners['../../etc/passwd'] = { symbol: '#x', how: 'explicit' }; }],
      ['an absolute file key', (m) => { m.owners['/etc/passwd'] = { symbol: '#x', how: 'explicit' }; }],
      ['an owner that is not a string', (m) => { m.owners['src/cli.ts'].symbol = { toString: 1 }; }],
      ['an unknown ownership word', (m) => { m.owners['src/cli.ts'].how = 'covered'; }],
      ['a check file outside the root', (m) => { m.checks.byObligation['^profile-owner:refused'] = ['../x.test.ts']; }],
      ['ways in that are not strings', (m) => { m.waysIn['#cli'].derived = [1]; }],
      ['a worklist file outside the root', (m) => { m.worklist[0].file = '../../x'; }],
      ['counts that are not numbers', (m) => { m.stats.obligations.total = 'many'; }],
      ['a role nobody derives', (m) => { m.checks.byFile['tests/keeps.test.ts'].role = 'proves'; }],
    ];
    for (const [name, change] of bad) expect(tamper(change), name).toBeNull();
    fs.writeFileSync(file, '{not json');
    expect(readMapFile(root)).toBeNull();
    expect(isMapFile(null)).toBe(false);
    expect(isMapFile([])).toBe(false);
  });

  it('does not read a map that is a symbolic link', async () => {
    const map = await project();
    const outside = fs.mkdtempSync(path.join(os.tmpdir(), 'work-map-out-'));
    try {
      fs.writeFileSync(path.join(outside, 'map.json'), JSON.stringify(map));
      fs.mkdirSync(path.join(root, '.paradigm'), { recursive: true });
      fs.symlinkSync(path.join(outside, 'map.json'), path.join(root, MAP_FILE));
      expect(readMapFile(root)).toBeNull();
    } finally {
      fs.rmSync(outside, { recursive: true, force: true });
    }
  });
});
