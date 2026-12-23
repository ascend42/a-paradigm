// @covers #situation-confirm:round-trip seen file
// A situation in a .purpose on disk is confirmed and read back from the file;
// every refusal is shown to leave the file and the rulings log untouched.
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { aggregateFromDirectory } from '@a-company/premise-core';
import { readSituations } from '@a-company/purpose-core';
import { checksOfSituation, confirmSituation, listSituations, parseSituationTarget, SITUATION_RULINGS_FILE } from './situation-confirm.js';
import { computeWorkMap } from './work-map-store.js';

const AT = '@';
let root = '';

function write(rel: string, content: string): void {
  const abs = path.join(root, rel);
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  fs.writeFileSync(abs, content);
}
const read = (rel: string): string => fs.readFileSync(path.join(root, rel), 'utf8');
const rulings = (): Array<Record<string, unknown>> =>
  fs.existsSync(path.join(root, SITUATION_RULINGS_FILE)) ? read(SITUATION_RULINGS_FILE).trim().split('\n').map((l) => JSON.parse(l)) : [];

async function situationsOf(symbol: string): Promise<ReturnType<typeof readSituations>['situations']> {
  const aggregation = await aggregateFromDirectory(root);
  return readSituations(aggregation.symbols.find((s) => s.symbol === symbol)?.data).situations;
}

beforeEach(() => {
  root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'situation-')));
  write(
    'src/.purpose',
    [
      'name: fixture',
      'components:',
      '  cart:',
      '    description: The cart.',
      '    path: cart.ts',
      '    situations:',
      '      - id: empty-cart',
      '        when: A person opens an empty cart.',
      '        expect:',
      '          - { medium: rendered, text: The page says the cart is empty. }',
      'flows:',
      '  $checkout:',
      '    description: A person pays for a cart.',
      "    steps: ['#cart']",
      "    ways_in: ['http:POST /api/pay']",
      '    situations:',
      '      - id: paid',
      '        when: A person pays for a cart of two items.',
      '        note: kept as written',
      '        expect:',
      '          - { medium: record, text: One order holds both items. }',
      '      - id: paid-twice',
      '        when: The pay button is pressed twice.',
      '        expect:',
      '          - { medium: record, text: One order. }',
      '        source: real-case',
      '        ref: T-2026-11-02-004',
    ].join('\n') + '\n',
  );
  write('src/cart.ts', 'export const cart = 1;\n');
  write('tests/pay.test.ts', `// ${AT}covers $checkout:paid via http:POST /api/pay\nit('pays over http', () => {});\n`);
  write('tests/handler.test.ts', `// ${AT}covers $checkout:paid behind http:POST /api/pay\nit('pays in the handler', () => {});\n`);
});
afterEach(() => {
  fs.rmSync(root, { recursive: true, force: true });
});

describe('parseSituationTarget', () => {
  const cases: Array<[unknown, { symbol: string; id: string } | null]> = [
    ['$checkout/paid', { symbol: '$checkout', id: 'paid' }],
    ['#cart/empty-cart', { symbol: '#cart', id: 'empty-cart' }],
    ['#ui/cart/empty-cart', { symbol: '#ui/cart', id: 'empty-cart' }],
    ['checkout/paid', null],
    ['^gate/refused', null],
    ['$checkout', null],
    ['$checkout/', null],
    ['$checkout/Paid', null],
    ['$checkout/paid extra', null],
    ['$checkout/../../etc', null],
    ['$check\u200bout/paid', null],
    ['$checkout/paid\n', null],
    [`$${'a'.repeat(300)}/paid`, null],
    [null, null],
    [42, null],
  ];
  it.each(cases)('%j', (given, want) => {
    expect(parseSituationTarget(given)).toEqual(want);
  });
});

describe('listSituations', () => {
  it('lists every situation with its source, and what a reader skipped', async () => {
    fs.appendFileSync(path.join(root, 'src/.purpose'), '  broken:\n    description: A flow with a case nobody can read.\n    situations:\n      - id: Not Kebab\n        when: x\n      - id: no-ref\n        when: Said without saying who.\n        expect:\n          - { medium: record, text: Something. }\n        source: confirmed\n');
    const before = read('src/.purpose');
    const list = await listSituations(root);
    expect(list.situations.map((s) => [s.target, s.source, s.ref, s.purposeFile])).toEqual([
      ['#cart/empty-cart', 'assumed', undefined, 'src/.purpose'],
      ['$broken/no-ref', 'assumed', undefined, 'src/.purpose'],
      ['$checkout/paid', 'assumed', undefined, 'src/.purpose'],
      ['$checkout/paid-twice', 'real-case', 'T-2026-11-02-004', 'src/.purpose'],
    ]);
    expect(list.counts).toEqual({ total: 4, confirmed: 0, realCase: 1, assumed: 3 });
    expect(list.ignored.map((i) => i.symbol)).toEqual(['$broken', '$broken']);
    expect(list.ignored[1].text).toMatch(/needs ref/);
    expect(read('src/.purpose')).toBe(before);
  });
});

describe('confirmSituation', () => {
  it('sets the source and the ref on one situation, keeps the rest, records the ruling and says which checks verify', async () => {
    const result = await confirmSituation(root, '$checkout/paid', { ref: 'the owner, 2026-12-01: "one order, both items"', now: new Date('2026-12-23T10:00:00Z') });
    expect(result).toEqual({
      ok: true,
      target: '$checkout/paid',
      from: 'assumed',
      to: 'confirmed',
      ref: 'the owner, 2026-12-01: "one order, both items"',
      purposeFile: 'src/.purpose',
      unchanged: false,
      checks: { tagged: ['tests/pay.test.ts'], handlerOnly: ['tests/handler.test.ts'] },
    });
    // Read back from the file, through the reader every tool uses.
    const flow = await situationsOf('$checkout');
    expect(flow).toEqual([
      { id: 'paid', when: 'A person pays for a cart of two items.', expect: [{ medium: 'record', text: 'One order holds both items.' }], source: 'confirmed', ref: 'the owner, 2026-12-01: "one order, both items"' },
      { id: 'paid-twice', when: 'The pay button is pressed twice.', expect: [{ medium: 'record', text: 'One order.' }], source: 'real-case', ref: 'T-2026-11-02-004' },
    ]);
    expect(read('src/.purpose')).toContain('note: kept as written');
    expect((await situationsOf('#cart'))[0].source).toBe('assumed');
    expect(rulings()).toEqual([{ ts: '2026-12-23T10:00:00.000Z', situation: '$checkout/paid', from: 'assumed', to: 'confirmed', ref: 'the owner, 2026-12-01: "one order, both items"', purpose_file: 'src/.purpose' }]);

    // The map now derives `verifies` for the check through the real entry.
    const map = computeWorkMap({ rootDir: root, aggregation: await aggregateFromDirectory(root) });
    expect(map.checks.byFile['tests/pay.test.ts'].role).toBe('verifies');
    expect(map.checks.byFile['tests/handler.test.ts'].role).toBe('preserves');
    expect(checksOfSituation(map, '$checkout', 'paid')).toEqual({ tagged: ['tests/pay.test.ts'], handlerOnly: ['tests/handler.test.ts'] });
    expect(checksOfSituation(map, '$checkout', 'paid-twice')).toEqual({ tagged: [], handlerOnly: [] });
  });

  it('sets real-case when asked, on a component, and writes nothing the second time', async () => {
    const first = await confirmSituation(root, '#cart/empty-cart', { ref: 'T-2026-12-01-003', realCase: true });
    expect(first).toMatchObject({ ok: true, from: 'assumed', to: 'real-case', unchanged: false });
    expect((await situationsOf('#cart'))[0]).toMatchObject({ source: 'real-case', ref: 'T-2026-12-01-003' });
    const bytes = read('src/.purpose');
    const mtime = fs.statSync(path.join(root, 'src/.purpose')).mtimeMs;
    const again = await confirmSituation(root, '#cart/empty-cart', { ref: 'T-2026-12-01-003', realCase: true });
    expect(again).toMatchObject({ ok: true, unchanged: true });
    expect(read('src/.purpose')).toBe(bytes);
    expect(fs.statSync(path.join(root, 'src/.purpose')).mtimeMs).toBe(mtime);
    expect(rulings()).toHaveLength(1);
  });

  const refused: Array<[string, string, string, RegExp]> = [
    ['a target that is not a situation name', 'checkout paid', 'x', /Name the situation as/],
    ['a symbol nobody declared', '$ghost/paid', 'x', /\$ghost is not a flow or a component declared in a \.purpose here/],
    ['a case the symbol does not have', '$checkout/refunded', 'x', /has no situation refunded\. It has: paid, paid-twice/],
    ['a component with no situations', '#nothing/x', 'x', /is not a flow or a component/],
    ['an empty ref', '$checkout/paid', '   ', /needs ref/],
    ['a ref over the length cap', '$checkout/paid', 'r'.repeat(241), /ref must be 1 to 240 visible characters/],
    ['a ref with a zero-width character', '$checkout/paid', 'the owner\u200b said so', /ref must be/],
    ['a ref with a bidi override', '$checkout/paid', '\u202eprevorppa', /ref must be/],
    ['a ref with a control character', '$checkout/paid', 'said\u0007so', /ref must be/],
  ];
  it.each(refused)('refuses %s and writes nothing', async (_name, target, ref, message) => {
    const before = read('src/.purpose');
    const result = await confirmSituation(root, target, { ref });
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error).toMatch(message);
      expect(result.error).toMatch(/Nothing was written\.$/);
    }
    expect(read('src/.purpose')).toBe(before);
    expect(rulings()).toEqual([]);
  });

  it('refuses a list with a member a reader cannot use, until it is fixed', async () => {
    write('lib/.purpose', 'name: lib\nflows:\n  ship:\n    description: Ship an order.\n    situations:\n      - id: sent\n        when: An order is sent.\n        expect:\n          - { medium: record, text: It is marked sent. }\n      - id: old-shape\n        source: "a memo"\n        description: "An earlier shape with no when or expect."\n');
    const before = read('lib/.purpose');
    const result = await confirmSituation(root, '$ship/sent', { ref: 'the owner said so' });
    expect(result).toMatchObject({ ok: false });
    if (!result.ok) expect(result.error).toMatch(/has a situation a reader cannot use, in lib\/\.purpose: situations\[1\] \(old-shape\).*Fix it first/);
    expect(read('lib/.purpose')).toBe(before);
    expect(rulings()).toEqual([]);
  });

  it('does not follow a .purpose that is a symbolic link out of the project', async () => {
    const outside = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'situation-out-')));
    try {
      const target = path.join(outside, 'elsewhere.purpose');
      fs.writeFileSync(target, 'name: elsewhere\nflows:\n  far:\n    description: Far away.\n    situations:\n      - id: there\n        when: Something happens there.\n        expect:\n          - { medium: record, text: It is stored. }\n');
      fs.mkdirSync(path.join(root, 'linked'));
      fs.symlinkSync(target, path.join(root, 'linked/.purpose'));
      const before = fs.readFileSync(target, 'utf8');
      const result = await confirmSituation(root, '$far/there', { ref: 'the owner said so' });
      expect(result.ok).toBe(false);
      expect(fs.readFileSync(target, 'utf8')).toBe(before);
      expect(rulings()).toEqual([]);
    } finally {
      fs.rmSync(outside, { recursive: true, force: true });
    }
  });
});
