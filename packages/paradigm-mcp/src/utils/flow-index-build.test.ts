// @covers #flow-index-build:one-flow-reader
/**
 * The flow index takes its flows from the reader of the symbol index (purpose-core extractFlows): every way a flow can be
 * written gives the same flows in both.
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { aggregateFromDirectory } from '@a-company/premise-core';
import { buildFlowIndex } from './flow-index-build.js';

let root: string;
const write = (rel: string, text: string) => {
  fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
  fs.writeFileSync(path.join(root, rel), text);
};
beforeEach(() => { root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'flow-index-'))); });
afterEach(() => { fs.rmSync(root, { recursive: true, force: true }); });

async function read() {
  const aggregation = await aggregateFromDirectory(root);
  const unusable: string[] = [];
  const index = buildFlowIndex(root, aggregation.purposeFiles, unusable);
  return { index, unusable, symbols: aggregation.symbols.filter((s) => s.type === 'flow').map((s) => s.symbol).sort() };
}

describe('buildFlowIndex reads flows with the shared reader', () => {
  it('a map, a list, a $ in the name and a flow at the top of the file are the flows the symbol index has', async () => {
    write('.purpose', [
      'name: t', 'description: t',
      'flows:',
      '  plain-flow:', '    description: p', "    trigger: 'POST /x'", '    steps:', "      - '#one'", '      - component: "#two"', '        action: go',
      '  $dollar-flow:', '    description: d', "    steps: ['#one']",
      '  empty-flow:', '    description: e',
      '$top-flow:', '  description: top', "  steps: ['#three']", '',
    ].join('\n'));
    write('list/.purpose', ['name: l', 'description: l', 'flows:', '  - name: listed-flow', '    description: l', "    steps: ['^gate']", ''].join('\n'));
    const { index, unusable, symbols } = await read();
    expect([...Object.keys(index!.flows), ...unusable].sort()).toEqual(symbols);
    expect(Object.keys(index!.flows).sort()).toEqual(['$dollar-flow', '$listed-flow', '$plain-flow', '$top-flow']);
    expect(unusable).toEqual(['$empty-flow']);
    expect(index!.flows['$plain-flow']).toMatchObject({
      trigger: 'POST /x', definedIn: '.purpose',
      steps: [{ id: 'step-1', action: '#one', symbol: '#one' }, { id: 'step-2', action: 'go', symbol: '#two' }],
    });
    expect(index!.symbolToFlows).toEqual({ '#one': ['$plain-flow', '$dollar-flow'], '#two': ['$plain-flow'], '#three': ['$top-flow'], '^gate': ['$listed-flow'] });
  });

  it('a flow defined in two files is one flow, and its symbols are those of the definition that counts', async () => {
    write('a/.purpose', "name: a\ndescription: a\nflows:\n  same-flow:\n    description: first\n    steps: ['#old']\n");
    write('b/.purpose', "name: b\ndescription: b\nflows:\n  same-flow:\n    description: second\n    steps: ['#new']\n");
    const { index } = await read();
    const flow = index!.flows['$same-flow'];
    const symbol = flow.steps[0].symbol!;
    expect(Object.keys(index!.symbolToFlows)).toEqual([symbol]);
    expect(flow.definedIn).toBe(symbol === '#new' ? 'b/.purpose' : 'a/.purpose');
  });
});
