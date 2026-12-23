// Checks #protocol-loader rebuildProtocolIndex (9.0): a protocol's computed status goes in the index only
// @keeps reindex never writes a tracked, hand-written protocol file
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import * as yaml from 'js-yaml';
import { rebuildProtocolIndex } from './protocol-loader.js';

let root: string;

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'protocol-reindex-'));
  fs.mkdirSync(path.join(root, '.paradigm', 'protocols'), { recursive: true });
});
afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

describe('rebuildProtocolIndex', () => {
  it('reports a broken protocol as broken in the index and leaves the protocol file byte-identical', async () => {
    const file = path.join(root, '.paradigm', 'protocols', 'add-route.protocol');
    // Hand-written: a comment, its own key order and quoting, and a stored status that is no longer true.
    const text = [
      '# how we add a route (kept by hand)',
      'id: P-add-route',
      'name: "Add a route"',
      'description: Add an HTTP route',
      'status: current',
      "last_verified: '2026-01-01T00:00:00.000Z'",
      'exemplar: src/routes/gone.ts',
      'trigger: [add route]',
      'tags: [http]',
      'steps:',
      '  - action: create',
      '    target: "src/routes/{name}.ts"',
      '',
    ].join('\n');
    fs.writeFileSync(file, text);

    const index = await rebuildProtocolIndex(root);
    expect(index.protocols).toMatchObject([{ id: 'P-add-route', status: 'broken' }]);
    expect(index.health).toMatchObject({ total: 1, broken: 1, current: 0 });
    expect(fs.readFileSync(file, 'utf8')).toBe(text);

    const written = yaml.load(fs.readFileSync(path.join(root, '.paradigm', 'protocols', 'index.yaml'), 'utf8')) as { protocols: Array<{ status: string }> };
    expect(written.protocols[0].status).toBe('broken');

    // a second pass changes nothing either
    await rebuildProtocolIndex(root);
    expect(fs.readFileSync(file, 'utf8')).toBe(text);
  });
});
