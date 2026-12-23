// @keeps guards the line-level extractors: what each pattern reads and what it must not, and their cost on hostile text
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import {
  extractCommandNames,
  extractToolNames,
  extractGateCalls,
  routesToWaysIn,
  hooksToWaysIn,
  scanWaysIn,
  WAYS_IN_MAX_FILE_BYTES,
} from './ways-in.js';

const names = (list: Array<{ name: string }>): string[] => list.map((x) => x.name);

describe('extractCommandNames', () => {
  const cases: Array<[string, string, string[]]> = [
    ['a commander program', "import { Command } from 'commander';\nprogram.command('reindex').action(run);", ['reindex']],
    ['arguments after the name', "const p = new Command();\np.command('serve <port> [host]')", ['serve']],
    ['a hidden command with options', "import 'commander';\ncmd.command('map', { hidden: true })", ['map']],
    ['the name on the next line', "import 'commander';\nprogram\n  .command(\n    'doctor')", ['doctor']],
    ['two on one line', "import 'commander';\na.command('x'); b.command(\"y\");", ['x', 'y']],
    ['yargs', "require('yargs').command('build', 'Build it')", ['build']],
    ['no CLI library in the file', "editor.command('bold')", []],
    ['a name built at run time', "import 'commander';\nprogram.command(name)", []],
    ['a template with an expression', "import 'commander';\nprogram.command(`${a}-x`)", []],
    ['a commented-out line', "import 'commander';\n// program.command('old')", []],
  ];
  it.each(cases)('%s', (_n, text, expected) => {
    expect(names(extractCommandNames(text))).toEqual(expected);
  });
  it('reports the line', () => {
    expect(extractCommandNames("import 'commander';\n\nprogram.command('a')")).toEqual([{ name: 'a', line: 3 }]);
  });
});

describe('extractToolNames', () => {
  const cases: Array<[string, string, string[]]> = [
    ['the high-level registration', "server.tool('lookup', schema, handler)", ['lookup']],
    ['registerTool', 'server.registerTool("save_note", {}, h)', ['save_note']],
    ['an object in a tools list', "return [\n  {\n    name: 'paradigm_ripple',\n    description:\n      'long text',\n    inputSchema: {\n      type: 'object',\n    },\n  },\n];", ['paradigm_ripple']],
    ['the whole object on one line', "{ name: 'a_tool', description: 'x', inputSchema: {} }", ['a_tool']],
    ['a property named name inside a schema', "const t = {\n  name: 'real_tool',\n  inputSchema: {\n    properties: {\n      name: 'not_a_tool',\n    },\n  },\n};", ['real_tool']],
    ['a name with no schema near it', "const person = {\n  name: 'ada',\n  age: 3,\n};\nconst inputSchema = 1;", []],
    ['another name literal before the schema', "x = {\n  name: 'first',\n  name: 'second',\n  inputSchema: {},\n}", ['second']],
    ['a name that is a variable', 'const t = { name: toolName, inputSchema: {} }', []],
  ];
  it.each(cases)('%s', (_n, text, expected) => {
    expect(names(extractToolNames(text))).toEqual(expected);
  });
});

describe('extractGateCalls', () => {
  it('reads literal gate names and nothing else', () => {
    const text = "requireGate('admin-only');\ncheckGate(\"^owner\", req)\nrequireGate(name)\n// requireGate('old')\nconst s = 1;";
    expect(extractGateCalls(text)).toEqual([
      { gate: '^admin-only', line: 1 },
      { gate: '^owner', line: 2 },
    ]);
  });
});

describe('routesToWaysIn and hooksToWaysIn', () => {
  it('reads a route with a gate list, one gate, a gates object, and none', () => {
    const doc = {
      routes: {
        'PUT /api/profile': ['^profile-owner', 'signed-in'],
        'GET  /api/health': '^local-only',
        'POST /api/x': { gates: ['^a'] },
        'GET /open': [],
        'GET /bad\u200b': ['^a'],
      },
    };
    expect(routesToWaysIn(doc, 'portal.yaml')).toEqual([
      { id: 'http:PUT /api/profile', kind: 'http', file: 'portal.yaml', gates: ['^profile-owner', '^signed-in'] },
      { id: 'http:GET /api/health', kind: 'http', file: 'portal.yaml', gates: ['^local-only'] },
      { id: 'http:POST /api/x', kind: 'http', file: 'portal.yaml', gates: ['^a'] },
      { id: 'http:GET /open', kind: 'http', file: 'portal.yaml' },
    ]);
    expect(routesToWaysIn({ routes: 'nope' }, 'portal.yaml')).toEqual([]);
    expect(routesToWaysIn(null, 'portal.yaml')).toEqual([]);
  });

  it('ties a hook to the script its command names, or to the file that declares it', () => {
    const doc = {
      hooks: {
        Stop: [{ hooks: [{ type: 'command', command: '${CLAUDE_PLUGIN_ROOT}/scripts/stop.sh' }] }],
        PreToolUse: [{ matcher: 'Edit|Write', hooks: [{ command: 'bash "$CLAUDE_PROJECT_DIR"/.claude/hooks/gate.sh --x' }, { command: 'echo hi' }] }],
        'Bad Event': [{ hooks: [{ command: 'x.sh' }] }],
        Odd: 'nope',
      },
    };
    const known: Record<string, string> = { '${CLAUDE_PLUGIN_ROOT}/scripts/stop.sh': 'plugin/scripts/stop.sh', '/.claude/hooks/gate.sh': '.claude/hooks/gate.sh' };
    expect(hooksToWaysIn(doc, 'plugin/hooks/hooks.json', (t) => known[t] ?? null)).toEqual([
      { id: 'hook:Stop', kind: 'hook', file: 'plugin/scripts/stop.sh' },
      { id: 'hook:PreToolUse(Edit|Write)', kind: 'hook', file: '.claude/hooks/gate.sh' },
      { id: 'hook:PreToolUse(Edit|Write)', kind: 'hook', file: 'plugin/hooks/hooks.json' },
    ]);
  });
});

describe('scanWaysIn', () => {
  let root: string;
  beforeEach(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'ways-in-'));
  });
  afterEach(() => {
    fs.rmSync(root, { recursive: true, force: true });
  });
  const write = (rel: string, body: string): void => {
    fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
    fs.writeFileSync(path.join(root, rel), body);
  };

  it('finds each kind, ties it to a file, and says what it did not scan', () => {
    write('package.json', JSON.stringify({ name: '@acme/tool', bin: { acme: './dist/cli.js', helper: './bin/helper.js' } }));
    write('src/cli.ts', "import { Command } from 'commander';\nconst program = new Command();\nprogram.command('sync');\n");
    write('bin/helper.js', '#!/usr/bin/env node\n');
    write('src/server.ts', "server.tool('acme_lookup', {}, h);\nrequireGate('ghost-gate');\n");
    write('src/job.py', 'print(1)\n');
    write('portal.yaml', 'routes:\n  PUT /api/profile:\n    - ^profile-owner\n  GET /open: []\n');
    write('plugin/hooks/hooks.json', JSON.stringify({ hooks: { Stop: [{ hooks: [{ command: '${CLAUDE_PLUGIN_ROOT}/scripts/stop.sh' }] }] } }));
    write('plugin/scripts/stop.sh', '#!/bin/sh\n');
    write('tests/cli.test.ts', "import 'commander';\nprogram.command('only-in-a-test');\n");
    const files = ['package.json', 'src/cli.ts', 'bin/helper.js', 'src/server.ts', 'src/job.py', 'portal.yaml', 'plugin/hooks/hooks.json', 'plugin/scripts/stop.sh', 'tests/cli.test.ts'];
    const scan = scanWaysIn(root, files, { skip: (f) => f.startsWith('tests/') });
    const found = scan.found.map((f) => `${f.id} @ ${f.file}${f.line ? `:${f.line}` : ''}`).sort();
    expect(found).toEqual([
      'cli:acme @ src/cli.ts',
      'cli:helper @ bin/helper.js',
      'cli:sync @ src/cli.ts:3',
      'hook:Stop @ plugin/scripts/stop.sh',
      'http:GET /open @ portal.yaml',
      'http:PUT /api/profile @ portal.yaml',
      'mcp:acme_lookup @ src/server.ts:1',
    ]);
    expect(scan.byKind).toEqual({ http: 2, cli: 3, mcp: 1, hook: 1 });
    expect(scan.gateCalls).toEqual([{ gate: '^ghost-gate', file: 'src/server.ts', line: 2 }]);
    expect(scan.notScanned.join('\n')).toMatch(/ui, file and job ways in are never derived/);
    expect(scan.notScanned.join('\n')).toMatch(/1 source file in other languages not read/);
  });

  it('with nothing to find, every derived kind reads 0 and the not-scanned lines are still there', () => {
    write('src/a.ts', 'export const a = 1;\n');
    const scan = scanWaysIn(root, ['src/a.ts']);
    expect(scan.found).toEqual([]);
    expect(scan.byKind).toEqual({ http: 0, cli: 0, mcp: 0, hook: 0 });
    expect(scan.notScanned.length).toBeGreaterThanOrEqual(4);
  });

  it('skips a symbolic link, a file over the size cap, and a bin target that leaves the root', () => {
    const outside = fs.mkdtempSync(path.join(os.tmpdir(), 'ways-in-out-'));
    try {
      fs.writeFileSync(path.join(outside, 'cli.ts'), "import 'commander';\nprogram.command('leak');\n");
      fs.mkdirSync(path.join(root, 'src'));
      fs.symlinkSync(path.join(outside, 'cli.ts'), path.join(root, 'src', 'link.ts'));
      write('src/big.ts', `import 'commander';\nprogram.command('big');\n${'//x\n'.repeat(WAYS_IN_MAX_FILE_BYTES / 4)}`);
      write('package.json', JSON.stringify({ name: 'p', bin: { p: '../../outside.js' } }));
      const scan = scanWaysIn(root, ['src/link.ts', 'src/big.ts', 'package.json']);
      expect(scan.found).toEqual([{ id: 'cli:p', kind: 'cli', file: 'package.json' }]);
      expect(scan.skipped).toBe(2);
      expect(scan.notScanned.join('\n')).toMatch(/2 files not read/);
    } finally {
      fs.rmSync(outside, { recursive: true, force: true });
    }
  });

  it('reads 2 MB of near matches quickly', () => {
    const body = `import 'commander';\n${".command('\n".repeat(60_000)}${'  name: "x\n'.repeat(60_000)}const inputSchema = 1;\n${'.command('.repeat(400)}\n`;
    expect(body.length).toBeLessThan(WAYS_IN_MAX_FILE_BYTES);
    const started = Date.now();
    expect(extractCommandNames(body)).toEqual([]);
    expect(extractToolNames(body)).toEqual([]);
    expect(extractGateCalls(`${'requireGate(\n'.repeat(100_000)}`)).toEqual([]);
    expect(Date.now() - started).toBeLessThan(3000);
  });
});
