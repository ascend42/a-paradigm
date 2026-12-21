/**
 * #import-edges: one table for the specifier extractor and resolver, then the
 * warm rebuild, the root bound and ownership.
 */

import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import {
  extractSpecifiers,
  scanImportEdges,
  refreshImportEdges,
  readImportEdgeFile,
  buildFileOwnership,
  buildImportGraph,
  IMPORT_EDGES_FILE,
} from './import-edges.js';
import { aggregateFromDirectory } from './aggregator.js';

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

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'import-edges-'));
  write('package.json', '{"name":"root","workspaces":["packages/*"]}');
  write('tsconfig.json', '{\n  // aliases\n  "compilerOptions": { "paths": { "@app/*": ["src/*"] } },\n}');
  write('packages/lib/package.json', '{"name":"@acme/lib"}');
  write('packages/lib/src/index.ts', 'export const lib = 1;\n');
  write('packages/lib/src/deep/tool.ts', 'export const tool = 1;\n');
  write('src/x.ts', 'export const x = 1;\n');
  write('src/view.tsx', 'export const view = 1;\n');
  write('src/dir/index.ts', 'export const dir = 1;\n');
  write('src/data.json', '{}');
});

afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

type Row = {
  name: string;
  source: string;
  imports?: string[];
  unresolved?: string[];
  external?: number;
};

const ROWS: Row[] = [
  { name: 'import … from, .js written for .ts', source: "import { x } from './x.js';", imports: ['src/x.ts'] },
  { name: 'import type', source: "import type { X } from './x.js';", imports: ['src/x.ts'] },
  { name: 'multi-line import', source: "import {\n  x,\n  y,\n} from './x.js';", imports: ['src/x.ts'] },
  { name: 'side-effect import', source: "import './x.js';", imports: ['src/x.ts'] },
  { name: 'export … from', source: "export { x } from './x.js';\nexport * from './dir/index.js';", imports: ['src/dir/index.ts', 'src/x.ts'] },
  { name: 'dynamic import', source: "const m = await import('./x.js');", imports: ['src/x.ts'] },
  { name: 'require', source: "const m = require('./x');", imports: ['src/x.ts'] },
  { name: 'extension guessing', source: "import { view } from './view';", imports: ['src/view.tsx'] },
  { name: '.jsx written for .tsx', source: "import { view } from './view.jsx';", imports: ['src/view.tsx'] },
  { name: 'directory index', source: "import { dir } from './dir';", imports: ['src/dir/index.ts'] },
  { name: 'workspace package name', source: "import { lib } from '@acme/lib';", imports: ['packages/lib/src/index.ts'] },
  { name: 'workspace package subpath', source: "import { tool } from '@acme/lib/deep/tool';", imports: ['packages/lib/src/deep/tool.ts'] },
  { name: 'external packages are skipped', source: "import fs from 'node:fs';\nimport yaml from 'js-yaml';", imports: [], external: 2 },
  { name: 'tsconfig alias counts as unresolved', source: "import { a } from '@app/a';", imports: [], unresolved: ['@app/a'] },
  { name: 'missing relative file is unresolved', source: "import { gone } from './gone.js';", imports: [], unresolved: ['./gone.js'] },
  { name: 'a path above the root is dropped', source: "import { secret } from '../../outside/secret.js';", imports: [], external: 1 },
  { name: 'a listed non-code file is neither', source: "import data from './data.json';", imports: [] },
  { name: 'a commented-out import is not read', source: "// import { x } from './x.js';\n * import './x.js';", imports: [] },
  { name: 'export without from is not an import', source: "export const from = 'x';\nexport function f() { return './x.js'; }", imports: [] },
];

describe('import-edges', () => {
  it.each(ROWS)('$name', (row) => {
    write('src/subject.ts', row.source);
    const { data } = scanImportEdges(root, listFiles());
    const entry = data.files['src/subject.ts'];
    expect(entry.imports).toEqual(row.imports ?? []);
    expect(entry.unresolved ?? []).toEqual(row.unresolved ?? []);
    expect(entry.external ?? 0).toBe(row.external ?? 0);
  });

  it('reads every statement form', () => {
    expect(
      extractSpecifiers(
        "import a from 'a';\nimport * as b from \"b\";\nimport 'c';\nexport * as d from 'd';\nconst e = require('e');\nconst f = import('f');\n",
      ),
    ).toEqual(['a', 'b', 'd', 'c', 'e', 'f']);
  });

  it('never follows a link out of the root', () => {
    const outside = fs.mkdtempSync(path.join(os.tmpdir(), 'import-edges-outside-'));
    try {
      fs.writeFileSync(path.join(outside, 'secret.ts'), "import { x } from './x.js';\n");
      fs.symlinkSync(path.join(outside, 'secret.ts'), path.join(root, 'src/link.ts'));
      const { data } = scanImportEdges(root, listFiles());
      expect(data.files['src/link.ts']).toBeUndefined();
      for (const entry of Object.values(data.files)) {
        for (const target of entry.imports) expect(target.startsWith('..')).toBe(false);
      }
    } finally {
      fs.rmSync(outside, { recursive: true, force: true });
    }
  });

  it('a warm rebuild re-reads only changed files and re-resolves old misses', () => {
    write('src/a.ts', "import { x } from './x.js';\nimport { later } from './later.js';\n");
    write('src/b.ts', "import { dir } from './dir/index.js';\n");
    const out = path.join(root, IMPORT_EDGES_FILE);

    const cold = refreshImportEdges(root, listFiles());
    expect(cold.reread).toBe(cold.data.stats.files);
    expect(cold.data.files['src/a.ts'].unresolved).toEqual(['./later.js']);
    expect(readImportEdgeFile(root, out)?.stats.files).toBe(cold.data.stats.files);

    const files = listFiles().filter((f) => f !== IMPORT_EDGES_FILE);
    expect(refreshImportEdges(root, files).reread).toBe(0);

    // One file changes, and the file an old miss named now exists.
    write('src/b.ts', "import { x } from './x.js'; // changed\n");
    const t = new Date(Date.now() + 5000);
    fs.utimesSync(path.join(root, 'src/b.ts'), t, t);
    write('src/later.ts', 'export const later = 1;\n');
    const warm = refreshImportEdges(root, [...files, 'src/later.ts'].sort());
    expect(warm.reread).toBe(2); // b.ts and the new later.ts; a.ts is not read again
    expect(warm.data.files['src/b.ts'].imports).toEqual(['src/x.ts']);
    expect(warm.data.files['src/a.ts'].imports).toEqual(['src/later.ts', 'src/x.ts']);
    expect(warm.data.files['src/a.ts'].unresolved).toBeUndefined();

    // A target that goes away sends its importer back through a read.
    fs.rmSync(path.join(root, 'src/later.ts'));
    const after = refreshImportEdges(root, files);
    expect(after.reread).toBe(1);
    expect(after.data.files['src/a.ts'].unresolved).toEqual(['./later.js']);
  });

  it('owns files by declared path (purpose dir, then ancestors, then root) and by scope otherwise', async () => {
    write('src/a.ts', "import { x } from './x.js';\nimport { lib } from '@acme/lib';\n");
    write('src/dir/deep.ts', "import { x } from '../x.js';\n");
    write(
      'src/.purpose',
      [
        'version: "2.0"',
        'components:',
        '  x-store:',
        '    description: The x store.',
        '    path: x.ts', // relative to the .purpose directory
        '  a-view:',
        '    description: The a view.',
        '    file: src/a.ts', // relative to the root',
        '    tests: [dir/deep.ts]', // a test key never makes an owner
        '',
      ].join('\n'),
    );
    write(
      'src/dir/.purpose',
      'version: "2.0"\ncomponents:\n  shared-view:\n    description: Named from a nested file.\n    path: view.tsx\n',
    );
    const files = listFiles();
    const aggregation = await aggregateFromDirectory(root);
    const ownership = buildFileOwnership(root, aggregation.symbols, aggregation.purposeFiles, files);

    expect(ownership.ownersOf('src/x.ts')).toEqual(['#x-store']);
    expect(ownership.ownersOf('src/a.ts')).toEqual(['#a-view']);
    // src/dir/view.tsx does not exist; the ancestor step finds src/view.tsx
    expect(ownership.ownersOf('src/view.tsx')).toEqual(['#shared-view']);
    expect(ownership.ownersOf('src/dir/deep.ts')).toEqual([]);
    expect(ownership.ownerLabels('src/dir/deep.ts')).toEqual(['scope:src/dir']);
    expect(ownership.scopeOf('packages/lib/src/index.ts')).toBeNull();

    const graph = buildImportGraph(scanImportEdges(root, files).data, ownership);
    expect(graph.importersOf('src/x.ts')).toEqual(['src/a.ts', 'src/dir/deep.ts']);
    expect(graph.dependentsOf('#x-store')).toEqual(['#a-view', 'scope:src/dir']);
    expect(graph.dependenciesOf('#a-view')).toEqual(['#x-store']);

    // Derived edges stay out of the symbol index.
    const xStore = aggregation.symbols.find((s) => s.symbol === '#x-store');
    expect(xStore?.referencedBy).toEqual([]);
  });
});
