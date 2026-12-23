// @covers #situation-command:round-trip seen file
// `paradigm situation`: list reads only; confirm rules only at a terminal,
// asks once, and writes the two keys through the validating writer. The
// command functions are called directly (behind cli:confirm and cli:list).
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { situationConfirmCommand, situationListCommand } from './index.js';
import { SITUATION_RULINGS_FILE } from '../../../../paradigm-mcp/src/utils/situation-confirm.js';

const AT = '@';
let root = '';
let printed: string[] = [];

function write(rel: string, content: string): void {
  const abs = path.join(root, rel);
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  fs.writeFileSync(abs, content);
}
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
const text = (): string => printed.join('').replace(/\u001b\[[0-9;]*m/g, '');
/** A person at a terminal who answers in order; a question past the end is answered with nothing. */
const person = (...list: string[]) => {
  const asked: string[] = [];
  return { asked, io: { isTerminal: () => true, ask: async (q: string) => { asked.push(q); return list.shift() ?? ''; } } };
};

beforeEach(() => {
  root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'situation-cmd-')));
  write('.paradigm/config.yaml', 'version: "2.0"\nproject: fixture\n');
  write(
    '.purpose',
    [
      'name: fixture',
      'components:',
      '  cart:',
      '    description: The cart.',
      '    path: src/cart.ts',
      'flows:',
      '  checkout:',
      '    description: A person pays.',
      "    steps: ['#cart']",
      '    situations:',
      '      - id: paid',
      '        when: A person pays for a cart of two items.',
      '        expect:',
      '          - { medium: record, text: One order holds both items. }',
      '      - id: refunded',
      '        when: A person is refunded.',
      '        expect:',
      '          - { medium: record, text: The order is marked refunded. }',
      '        source: real-case',
      '        ref: T-2026-11-02-004',
    ].join('\n') + '\n',
  );
  write('src/cart.ts', 'export const cart = 1;\n');
  write('tests/pay.test.ts', `// ${AT}covers $checkout:paid\nit('one order', () => {});\n`);
  printed = [];
  const capture = ((chunk: string | Uint8Array) => { printed.push(String(chunk)); return true; }) as typeof process.stdout.write;
  vi.spyOn(process.stdout, 'write').mockImplementation(capture);
  vi.spyOn(process.stderr, 'write').mockImplementation(capture);
  process.exitCode = undefined;
});
afterEach(() => {
  vi.restoreAllMocks();
  process.exitCode = undefined;
  fs.rmSync(root, { recursive: true, force: true });
});

describe('paradigm situation list', () => {
  it('prints every situation with its source and writes nothing', async () => {
    const before = snapshot();
    await situationListCommand({ root });
    expect(text()).toContain('2 recorded: 0 confirmed, 1 real-case, 1 assumed');
    expect(text()).toContain('$checkout/paid  [assumed]');
    expect(text()).toContain('$checkout/refunded  [real-case]  T-2026-11-02-004');
    expect(text()).toContain('  expect: (record) One order holds both items.');
    expect(snapshot()).toBe(before);
  });

  it('--assumed leaves out what is believed; --json is the data', async () => {
    await situationListCommand({ root, assumed: true });
    expect(text()).toContain('$checkout/paid  [assumed]');
    expect(text()).not.toContain('$checkout/refunded');
    printed = [];
    await situationListCommand({ root, assumed: true, json: true });
    const data = JSON.parse(text());
    expect(data.counts).toEqual({ total: 2, confirmed: 0, realCase: 1, assumed: 1 });
    expect(data.situations.map((s: { target: string }) => s.target)).toEqual(['$checkout/paid']);
  });
});

describe('paradigm situation confirm', () => {
  // @covers $situation-confirmation:no-terminal-nothing-written behind cli:situation confirm
  it('with no terminal it refuses and writes nothing, and never asks', async () => {
    const before = snapshot();
    const p = person('y');
    // the test process has no terminal; the injected `ask` must never be reached
    expect(await situationConfirmCommand('$checkout/paid', { root, ref: 'the owner said so' }, { ask: p.io.ask })).toBe(false);
    expect(p.asked).toEqual([]);
    expect(process.exitCode).toBe(1);
    expect(text()).toContain('needs a terminal');
    expect(text()).toContain('nothing was written');
    expect(snapshot()).toBe(before);
    expect(fs.existsSync(path.join(root, SITUATION_RULINGS_FILE))).toBe(false);
  });

  // @covers $situation-confirmation:confirmed-check-verifies behind cli:situation confirm
  it('at a terminal it shows the situation, asks once, writes the ruling and says which checks now verify', async () => {
    const p = person('y');
    expect(await situationConfirmCommand('$checkout/paid', { root, ref: 'the owner, 2026-12-01: one order, both items' }, p.io)).toBe(true);
    expect(p.asked).toEqual(['Is this what should happen? Set it to confirmed? [y/N] > ']);
    expect(process.exitCode).toBeUndefined();
    expect(text()).toContain('  when:   A person pays for a cart of two items.');
    expect(text()).toContain('  source: assumed  ->  confirmed (the owner, 2026-12-01: one order, both items)');
    expect(text()).toContain('$checkout/paid: assumed -> confirmed, in .purpose');
    expect(text()).toContain('1 check now verifies:\n  tests/pay.test.ts');
    const purpose = fs.readFileSync(path.join(root, '.purpose'), 'utf8');
    expect(purpose).toMatch(/source: confirmed/);
    expect(purpose).toContain('the owner, 2026-12-01: one order, both items');
    const rows = fs.readFileSync(path.join(root, SITUATION_RULINGS_FILE), 'utf8').trim().split('\n').map((l) => JSON.parse(l));
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ situation: '$checkout/paid', from: 'assumed', to: 'confirmed', purpose_file: '.purpose' });
  });

  it('--real-case sets real-case, and says when no check is tagged', async () => {
    fs.rmSync(path.join(root, 'tests/pay.test.ts'));
    expect(await situationConfirmCommand('$checkout/paid', { root, ref: 'T-2026-12-02-001', realCase: true }, person('yes').io)).toBe(true);
    expect(text()).toContain('$checkout/paid: assumed -> real-case, in .purpose');
    expect(text()).toContain('No check is tagged to this situation yet, so nothing verifies it.');
  });

  const left: Array<[string, string, Record<string, unknown>, string[], RegExp]> = [
    ['an answer other than yes', '$checkout/paid', { ref: 'said so' }, ['n'], /Left as it was\. Nothing was written\./],
    ['no answer', '$checkout/paid', { ref: 'said so' }, [], /Left as it was\. Nothing was written\./],
    ['no --ref', '$checkout/paid', {}, ['y'], /--ref is needed/],
    ['a blank --ref', '$checkout/paid', { ref: '   ' }, ['y'], /--ref is needed/],
    ['a case that is not recorded', '$checkout/shipped', { ref: 'said so' }, ['y'], /\$checkout has no situation shipped\. Nothing was written\./],
    ['a symbol that is not declared', '$ghost/paid', { ref: 'said so' }, ['y'], /\$ghost has no situation paid/],
    ['a target that is not a situation name', '../../etc/passwd', { ref: 'said so' }, ['y'], /Name the situation as/],
    ['a ref a reader cannot see all of', '$checkout/paid', { ref: 'the owner\u200b said so' }, ['y'], /ref must be/],
    ['a ref over the length cap', '$checkout/paid', { ref: 'r'.repeat(300) }, ['y'], /ref must be/],
  ];
  it.each(left)('%s leaves the file as it was', async (_name, target, options, answers, message) => {
    const before = snapshot();
    expect(await situationConfirmCommand(target, { root, ...options }, person(...answers).io)).toBe(false);
    expect(text()).toMatch(message);
    expect(text()).not.toMatch(/\n\s+at .+:\d+:\d+/);
    expect(snapshot()).toBe(before);
  });
});
