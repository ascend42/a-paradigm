/**
 * The medium map (Paradigm 9.0 slice 4.4): the shipped default, the tolerant
 * reader of `mediums:` in `.paradigm/config.yaml`, who judges what, the
 * launch advisory, and doctor's one-judge measure.
 */

import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import * as yaml from 'js-yaml';
import { MEDIUMS, type Medium } from '@a-company/purpose-core';
import {
  DEFAULT_MEDIUM_JUDGES,
  MEDIUM_IGNORED_MAX,
  MEDIUM_JUDGES_MAX,
  MEDIUM_RULES_MAX,
  bareAgentType,
  defaultMediumMap,
  judgesFor,
  mediumAdvisory,
  mediumDoctorRows,
  mediumGaps,
  mediumOf,
  mediumsOf,
  parseMediumMap,
  readMediumMap,
} from './medium-map.js';
import { DEFAULT_ROSTER, detectWork, mediumOfFile, type WorkState } from './note-triggers.js';
import { PENDING_LINE } from './receipt.js';
import { SHIPPED_ROLE_DEFINITIONS } from './generated-agent-definitions.js';

let root: string;

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'paradigm-medium-map-'));
  fs.mkdirSync(path.join(root, '.paradigm'), { recursive: true });
});

afterEach(() => {
  fs.rmSync(root, { recursive: true, force: true });
});

function writeConfig(mediums: unknown, extra: Record<string, unknown> = {}): void {
  // a later write in the same millisecond must not be read from the cache: the size differs or the mtime is pushed on
  const file = path.join(root, '.paradigm', 'config.yaml');
  fs.writeFileSync(file, yaml.dump({ version: '1.0', project: 'demo', ...extra, ...(mediums === undefined ? {} : { mediums }) }));
  const t = new Date(Date.now() + Math.floor(Math.random() * 1e6) + 1000);
  fs.utimesSync(file, t, t);
}

function writePurpose(dir: string, content: Record<string, unknown>): void {
  fs.mkdirSync(path.join(root, dir), { recursive: true });
  fs.writeFileSync(path.join(root, dir, '.purpose'), yaml.dump(content));
}

describe('the shipped default', () => {
  it('maps every medium to at least one agent type of the default roster', () => {
    expect(Object.keys(DEFAULT_MEDIUM_JUDGES).sort()).toEqual([...MEDIUMS].sort());
    for (const m of MEDIUMS) {
      expect(DEFAULT_MEDIUM_JUDGES[m].length, m).toBeGreaterThan(0);
      for (const type of DEFAULT_MEDIUM_JUDGES[m]) expect(DEFAULT_ROSTER as readonly string[], `${m}: ${type}`).toContain(type);
    }
    expect(DEFAULT_MEDIUM_JUDGES.rendered).toEqual(['designer']);
    expect(DEFAULT_MEDIUM_JUDGES.access).toEqual(['security', 'tester']);
    for (const m of ['record', 'file', 'program'] as Medium[]) expect(DEFAULT_MEDIUM_JUDGES[m]).toEqual(['tester', 'builder']);
  });

  it("is the same statement as the six templates' `judges` lists", () => {
    for (const role of Object.keys(SHIPPED_ROLE_DEFINITIONS)) {
      expect([...SHIPPED_ROLE_DEFINITIONS[role].judges].sort(), role).toEqual([...mediumsOf(role)].sort());
    }
  });

  it('a fresh map each time: changing one changes no other', () => {
    const a = defaultMediumMap();
    a.judges.rendered.push('x');
    expect(defaultMediumMap().judges.rendered).toEqual(['designer']);
    expect(DEFAULT_MEDIUM_JUDGES.rendered).toEqual(['designer']);
  });
});

// @covers #medium-map:round-trip seen file
describe('the tolerant reader of `mediums:` in .paradigm/config.yaml', () => {
  it('no config, no `mediums:` and an unparseable config are all the default', () => {
    expect(readMediumMap(path.join(root, 'nowhere'))).toEqual(defaultMediumMap());
    writeConfig(undefined);
    expect(readMediumMap(root)).toEqual(defaultMediumMap());
    fs.writeFileSync(path.join(root, '.paradigm', 'config.yaml'), 'mediums: [unclosed\n  judges: {');
    expect(readMediumMap(root)).toEqual(defaultMediumMap());
  });

  it("a project's judges replace the shipped list for the mediums it names and leave the others", () => {
    writeConfig({ judges: { rendered: ['atelier-mika'], access: 'security', document: [] } });
    const map = readMediumMap(root);
    expect(map.source).toBe('config');
    expect(map.judges.rendered).toEqual(['atelier-mika']);
    expect(map.judges.access).toEqual(['security']);
    expect(map.judges.document).toEqual([]);
    expect(map.judges.program).toEqual(['tester', 'builder']);
    expect(map.ignored).toEqual([]);
    // the file is read again when it changes
    writeConfig({ judges: { rendered: ['designer', 'paradigm:tester'] } });
    expect(readMediumMap(root).judges.rendered).toEqual(['designer', 'tester']);
    expect(readMediumMap(root).judges.access).toEqual(['security', 'tester']);
  });

  it('`output` is the medium `program`, and the two together add up', () => {
    expect(parseMediumMap({ judges: { output: ['runner'] } }).judges.program).toEqual(['runner']);
    expect(parseMediumMap({ judges: { program: ['tester'], output: ['runner', 'tester'] } }).judges.program).toEqual(['tester', 'runner']);
  });

  it('unknown values are ignored and reported, and what can be used still is', () => {
    const map = parseMediumMap({
      judges: { rendered: ['designer', 7, 'has space', '', null, 'ok-type'], vibes: ['tester'], record: { tester: true } },
      map: [
        { glob: 'db/**', medium: 'record' },
        { glob: 'src/**/*.{tsx,vue}', medium: 'rendered' },
        { glob: '../outside/**', medium: 'record' },
        { glob: 'src/**', medium: 'feelings' },
        { kind: 'gate', medium: 'access' },
        'not a rule',
        { glob: 'a/{b,{c}}/x', medium: 'file' },
      ],
      owners: {},
    });
    expect(map.judges.rendered).toEqual(['designer', 'ok-type']);
    expect(map.judges.record).toEqual(['tester', 'builder']);
    expect(map.files.map((f) => [f.glob, f.medium])).toEqual([['db/**', 'record'], ['src/**/*.tsx', 'rendered'], ['src/**/*.vue', 'rendered']]);
    expect(map.ignored.map((i) => [i.at, i.issue])).toEqual([
      ['mediums.owners', 'unknown-key'],
      ['mediums.judges.rendered', 'not-an-agent-type'],
      ['mediums.judges.rendered', 'not-an-agent-type'],
      ['mediums.judges.rendered', 'not-an-agent-type'],
      ['mediums.judges.rendered', 'not-an-agent-type'],
      ['mediums.judges.vibes', 'unknown-medium'],
      ['mediums.judges.record', 'not-a-list'],
      ['mediums.map[2]', 'not-a-glob'],
      ['mediums.map[3]', 'unknown-medium'],
      ['mediums.map[4]', 'kind-rule-not-read'],
      ['mediums.map[5]', 'not-a-rule'],
      ['mediums.map[6]', 'not-a-glob'],
    ]);
    expect(map.ignoredTotal).toBe(12);
  });

  it('hostile values never throw, never grow without bound and never come back unprintable', () => {
    for (const raw of [7, 'rendered', true, [], [['judges']], () => 1, Symbol('s'), { judges: 7 }, { judges: [] }, { map: {} }, { map: 'x' }, { judges: { rendered: 7 } }, { map: [null, undefined, 7, []] }]) {
      const map = parseMediumMap(raw);
      expect(map.judges.program, String(raw)).toEqual(['tester', 'builder']);
      expect(map.files).toEqual([]);
      expect(map.ignoredTotal).toBeGreaterThan(0);
    }
    // an object with nothing in it says nothing: the default, and nothing to report
    for (const raw of [{}, new Date(0), { judges: null, map: null }]) expect(parseMediumMap(raw)).toEqual({ ...defaultMediumMap(), source: 'config' });
    const proto = JSON.parse('{"judges":{"__proto__":["evil"],"constructor":["evil"],"rendered":["__proto__","constructor","a".repeat]}}'.replace('"a".repeat', '"x"'));
    const p = parseMediumMap(proto);
    expect(p.judges.rendered).toEqual(['constructor', 'x']);
    expect(({} as Record<string, unknown>).evil).toBeUndefined();
    expect(Object.keys(p.judges).sort()).toEqual([...MEDIUMS].sort());

    const many = parseMediumMap({
      judges: { rendered: Array.from({ length: 500 }, (_, i) => `agent-${i}`), ['\u202eevil\u0007\n'.repeat(40)]: ['x'] },
      map: [
        ...Array.from({ length: 500 }, (_, i) => ({ glob: `dir-${i}/**`, medium: 'file' })),
        { glob: `${'{a,b}'.repeat(12)}`, medium: 'file' },
        { glob: 'x'.repeat(5000), medium: 'file' },
        { glob: '(a+)+$', medium: 'file' },
      ],
    });
    expect(many.judges.rendered).toHaveLength(MEDIUM_JUDGES_MAX);
    expect(many.files).toHaveLength(MEDIUM_RULES_MAX);
    expect(many.ignored.length).toBeLessThanOrEqual(MEDIUM_IGNORED_MAX);
    expect(many.ignoredTotal).toBeGreaterThan(MEDIUM_IGNORED_MAX);
    for (const i of many.ignored) {
      expect(`${i.at}${i.value ?? ''}`).toMatch(/^[\x20-\x7e]*$/);
      expect((i.value ?? '').length).toBeLessThanOrEqual(40);
    }
    // a glob is matched literally apart from * and ?: no pattern a config writes can run away
    const literal = parseMediumMap({ map: [{ glob: '(a+)+$', medium: 'file' }] });
    expect(mediumOf(`${'a'.repeat(40)}!`, literal)).toBe('program');
    expect(mediumOf('(a+)+$', literal)).toBe('file');
  });

  it("a project's file rules come first, and the shipped default answers for the rest", () => {
    writeConfig({ map: [{ glob: 'src/emails/**', medium: 'message' }, { glob: '**/*.tsx', medium: 'program' }, { glob: 'src/**', medium: 'record' }] });
    const map = readMediumMap(root);
    expect(mediumOf('src/emails/Welcome.tsx', map)).toBe('message');
    expect(mediumOf('app/ui/Cart.tsx', map)).toBe('program');
    expect(mediumOf('src/orders/allocation.ts', map)).toBe('record');
    expect(mediumOf('docs/guide.md', map)).toBe('document');
    expect(mediumOf('portal.yaml', map)).toBe('access');
    // with no rules, mediumOfFile is the shipped default it always was
    expect(mediumOfFile('app/ui/Cart.tsx')).toBe('rendered');
    expect(mediumOfFile('app/ui/Cart.tsx', [])).toBe('rendered');
    expect(mediumOfFile('.\\src\\emails\\a.ts', map.files)).toBe('message');
  });

  it('the work detectors read a changed file through the project rules they are handed', () => {
    const state: WorkState = { branch: 'main', changed: [{ path: 'warehouse/tables/orders.ts', status: 'modified', added: [], removed: [] }] };
    expect([...detectWork(state).situations]).toEqual([]);
    expect([...detectWork(state).mediums]).toEqual(['program']);
    const rules = parseMediumMap({ map: [{ glob: 'warehouse/tables/**', medium: 'record' }] }).files;
    expect([...detectWork(state, rules).situations]).toEqual(['schema-change']);
    expect([...detectWork(state, rules).mediums]).toEqual(['record']);
    // the state handed in is not changed
    expect(state.mediumRules).toBeUndefined();
  });
});

// @keeps judgesFor, mediumGaps and mediumAdvisory are pure: same input, same line
describe('who can judge a medium, and the launch advisory', () => {
  it('judgesFor: the mapped types that are on the roster, in the map order', () => {
    expect(judgesFor('rendered', ['builder', 'tester'])).toEqual([]);
    expect(judgesFor('rendered', ['builder', 'paradigm:designer'])).toEqual(['designer']);
    expect(judgesFor('access', ['tester', 'security', 'builder'])).toEqual(['security', 'tester']);
    expect(judgesFor('access', null)).toEqual(['security', 'tester']);
    expect(judgesFor('access', [])).toEqual([]);
    expect(judgesFor('rendered', ['atelier-mika', 'designer'], parseMediumMap({ judges: { rendered: ['atelier-mika'] } }))).toEqual(['atelier-mika']);
    expect(judgesFor('rendered', [7, null, 'designer'] as unknown as string[])).toEqual(['designer']);
    expect(judgesFor('nonsense' as Medium, ['designer'])).toEqual([]);
    expect(bareAgentType('paradigm:builder')).toBe('builder');
    expect(bareAgentType(7)).toBe('');
  });

  it('mediumGaps: the mediums of the obligations an agent type cannot observe, with who can', () => {
    const obligations = [
      { id: 'o1', medium: 'program' as Medium },
      { id: 'o2', medium: 'rendered' as Medium },
      { id: 'o3', medium: 'rendered' as Medium, mediums: ['rendered', 'record'] as Medium[] },
      { id: 'o4', medium: 'access' as Medium },
      { id: 'o5' },
    ];
    expect(mediumGaps(obligations, 'paradigm:builder')).toEqual([
      { medium: 'rendered', items: ['o2', 'o3'], judges: ['designer'] },
      { medium: 'access', items: ['o4'], judges: ['security', 'tester'] },
    ]);
    expect(mediumGaps(obligations, 'designer').map((g) => g.medium)).toEqual(['program', 'record', 'access']);
    expect(mediumGaps(obligations.slice(0, 1), 'builder')).toEqual([]);
    expect(mediumGaps([], 'builder')).toEqual([]);
    // a type the map does not name: nothing is claimed about what it can observe
    expect(mediumGaps(obligations, 'general-purpose')).toEqual([]);
    expect(mediumGaps(obligations, 'Explore')).toEqual([]);
    expect(mediumGaps(obligations, '')).toEqual([]);
    // a project that maps rendered to nobody is told so
    expect(mediumGaps(obligations.slice(1, 2), 'builder', parseMediumMap({ judges: { rendered: [] } }))).toEqual([{ medium: 'rendered', items: ['o2'], judges: [] }]);
    // hostile lists
    expect(mediumGaps([null, 7, 'x', { medium: 'vibes' }, { mediums: 'rendered' }] as never, 'builder')).toEqual([]);
    expect(mediumGaps(null as never, 'builder')).toEqual([]);
    expect(mediumGaps([{ key: '#cart:round-trip', medium: 'rendered' }, { medium: 'rendered' }], 'builder')[0].items).toEqual(['#cart:round-trip', '#2']);
  });

  it('mediumAdvisory: one line naming the medium and the agent type that can judge it, or null', () => {
    expect(mediumAdvisory([{ id: 'o1', medium: 'program' }], 'paradigm:builder')).toBeNull();
    expect(mediumAdvisory([{ id: 'o2', medium: 'rendered' }, { id: 'o3', medium: 'rendered' }], 'paradigm:builder')).toBe(
      'Medium: paradigm:builder cannot observe rendered (o2, o3); designer can judge it.',
    );
    expect(mediumAdvisory([{ id: 'o2', medium: 'rendered' }, { id: 'o4', medium: 'access' }], 'builder')).toBe(
      'Medium: builder cannot observe rendered (o2); designer can judge it. Nor access (o4); security or tester can judge it.',
    );
    expect(mediumAdvisory([{ id: 'o2', medium: 'rendered' }], 'builder', parseMediumMap({ judges: { rendered: [] } }))).toBe(
      'Medium: builder cannot observe rendered (o2); no agent type is mapped to it.',
    );
  });

  it('the advisory is one pending line whatever it is handed', () => {
    const many = Array.from({ length: 60 }, (_, i) => ({ id: `o${i}\n"<script>\u202e`, medium: MEDIUMS[i % MEDIUMS.length] }));
    const line = mediumAdvisory(many, 'reviewer', parseMediumMap({ judges: { rendered: Array.from({ length: 16 }, (_, i) => `agent-with-a-long-name-${i}`) } }))!;
    expect(line).toMatch(PENDING_LINE);
    expect(line.length).toBeLessThanOrEqual(240);
    expect(line).not.toMatch(/[\n"<>]/);
    expect(mediumAdvisory([{ id: 'o2', medium: 'rendered' }], 'paradigm:builder')).toMatch(PENDING_LINE);
  });
});

// @covers #medium-map:round-trip seen output
describe("doctor's one-judge measure", () => {
  const cart = {
    components: {
      cart: {
        description: 'The cart',
        path: 'cart.ts',
        situations: [
          { id: 'empty-cart', when: 'the cart has no lines', expect: [{ medium: 'rendered', text: 'the empty state shows a link back to the shop' }], source: 'assumed' },
          { id: 'saved-cart', when: 'a line is added', expect: [{ medium: 'record', text: 'a cart_lines row exists' }, { medium: 'rendered', text: 'the count badge reads 1' }], source: 'assumed' },
        ],
      },
    },
    gates: { 'cart-owner': { description: 'Only the owner reads a cart' } },
  };

  function seed(): void {
    writeConfig(undefined);
    fs.mkdirSync(path.join(root, 'src', 'cart'), { recursive: true });
    fs.writeFileSync(path.join(root, 'src', 'cart', 'cart.ts'), 'export const cart = 1;\n');
    writePurpose('src/cart', cart);
  }

  it('a rendered expectation with no designer on the roster is a warn row that names the medium and who is mapped', async () => {
    seed();
    fs.writeFileSync(path.join(root, '.paradigm', 'roster.yaml'), yaml.dump({ version: '1.0', active: ['builder', 'tester', 'security'] }));
    const rows = await mediumDoctorRows(root);
    expect(rows).toHaveLength(1);
    expect(rows[0].name).toBe('Medium judges');
    expect(rows[0].status).toBe('warn');
    expect(rows[0].message).toMatch(/^no agent on the roster can judge: rendered \(2 obligations; mapped to designer, not on the roster\)$/);
    expect(rows[0].fix).toContain('mediums.judges');
  });

  it('with the designer on the roster, or the default six when there is no roster file, every medium in use has a judge', async () => {
    seed();
    const none = await mediumDoctorRows(root);
    expect(none).toEqual([{ name: 'Medium judges', status: 'ok', message: expect.stringMatching(/^4 mediums in use \(program 1, record 1, rendered 2, access 2\); each has a judge on the roster$/) }]);
    fs.writeFileSync(path.join(root, '.paradigm', 'roster.yaml'), yaml.dump({ version: '1.0', active: ['builder', 'tester', 'security', 'paradigm:designer'] }));
    expect((await mediumDoctorRows(root))[0].status).toBe('ok');
  });

  it("a project's own map decides: rendered mapped to an agent on the roster is judged, mapped to nobody is not", async () => {
    seed();
    fs.writeFileSync(path.join(root, '.paradigm', 'roster.yaml'), yaml.dump({ version: '1.0', active: ['builder', 'tester', 'security', 'atelier-mika'] }));
    writeConfig({ judges: { rendered: ['atelier-mika'] } });
    expect((await mediumDoctorRows(root))[0].status).toBe('ok');
    writeConfig({ judges: { rendered: [] } });
    expect((await mediumDoctorRows(root))[0].message).toContain('rendered (2 obligations; mapped to no agent type)');
  });

  it('values the reader left out get a second row, and a project with no obligations gets one quiet row', async () => {
    writeConfig({ judges: { vibes: ['tester'] }, colour: 'blue' });
    const rows = await mediumDoctorRows(root);
    expect(rows.map((r) => [r.name, r.status])).toEqual([['Medium judges', 'ok'], ['Medium map', 'warn']]);
    expect(rows[0].message).toBe('no obligation names a medium yet');
    expect(rows[1].message).toContain('2 values under mediums: in .paradigm/config.yaml were ignored: mediums.colour (unknown-key), mediums.judges.vibes (unknown-medium)');
  });

  it('is a measurement: every row is ok or warn, with nothing that could fail doctor', async () => {
    seed();
    fs.writeFileSync(path.join(root, '.paradigm', 'roster.yaml'), 'active: [');
    writeConfig('nonsense');
    for (const row of await mediumDoctorRows(root)) expect(['ok', 'warn', 'info']).toContain(row.status);
    // an explicit roster and symbol list are used as given, with no read of the project
    const given = await mediumDoctorRows(path.join(root, 'nowhere'), { roster: [], symbols: [] });
    expect(given).toEqual([{ name: 'Medium judges', status: 'ok', message: 'no obligation names a medium yet' }]);
  });
});
