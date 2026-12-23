// @keeps guards the line-level extractors: what each pattern reads and what it must not, and their cost on hostile text
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import {
  extractCommandNames,
  extractToolNames,
  extractGateCalls,
  extractImportedNames,
  extractRouteCalls,
  extractToolAliases,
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

describe('a command with its parent and the file its action comes from', () => {
  const text = [
    "import { Command } from 'commander';",
    "import { runList } from './commands/list.js';",
    'import {',
    '  runShow as show,',
    "} from './commands/show.js';",
    'const taskCmd = program',
    "  .command('task')",
    "  .description('x');",
    'taskCmd',
    "  .command('ls')",
    '  .action(runList);',
    "const rosterCmd = taskCmd.command('roster');",
    "rosterCmd.command('init <name>').action(async () => {",
    "  const { init } = await import('./commands/roster-init.js');",
    '});',
    "taskCmd.command('show').action(show);",
    "program.command('solo [words...]');",
    "other.command('loose').action(notImported);",
  ].join('\n');

  it('records a subcommand with its parent when it is added to a variable a command was assigned to', () => {
    expect(extractCommandNames(text)).toEqual([
      { name: 'task', line: 7 },
      { name: 'ls', line: 10, parent: 'task', action: './commands/list.js' },
      { name: 'roster', line: 12, parent: 'task' },
      { name: 'init', line: 13, parent: 'task roster', action: './commands/roster-init.js' },
      { name: 'show', line: 16, parent: 'task', action: './commands/show.js' },
      // a word a command takes as an argument is not a subcommand; an unknown receiver gives no parent
      { name: 'solo', line: 17 },
      { name: 'loose', line: 18 },
    ]);
  });

  it('does not take the import of the next command for this one', () => {
    const two = "import 'commander';\nprogram.command('a');\nprogram.command('b').action(async () => {\n  await import('./b.js');\n});";
    expect(extractCommandNames(two)).toEqual([{ name: 'a', line: 2 }, { name: 'b', line: 3, action: './b.js' }]);
  });

  it('reads imported names on one line and across a block', () => {
    expect([...extractImportedNames(text)]).toEqual([
      ['Command', 'commander'],
      ['runList', './commands/list.js'],
      ['show', './commands/show.js'],
    ]);
    expect([...extractImportedNames("import def, { a, type B, c as d } from 'x';\nconst y = await import('z');")]).toEqual([
      ['def', 'x'], ['a', 'x'], ['B', 'x'], ['d', 'x'],
    ]);
  });
});

describe('extractRouteCalls and extractToolAliases', () => {
  it('reads route registrations and mounts with a literal path', () => {
    const text = [
      "router.get('/', list);",
      'router.post("/:id/close", close);',
      "app.use('/api/tasks', createTasksRouter(dir));",
      "app.use(express.json());",
      "map.get(key);",
      "// router.delete('/old', gone);",
    ].join('\n');
    expect(extractRouteCalls(text)).toEqual({
      routes: [{ method: 'GET', path: '/', line: 1 }, { method: 'POST', path: '/:id/close', line: 2 }],
      mounts: [{ prefix: '/api/tasks', name: 'createTasksRouter', line: 3 }],
    });
  });

  it('reads a table from a per-operation tool name to the tool and op that took it over', () => {
    const text = [
      'export const MAP = {',
      "  acme_note_add: { tool: 'acme_note', op: 'add' },",
      "  'acme_find': { tool: \"acme_search\" },",
      "  acme_fold: { tool: 'acme_status', args: { check: 'x' } },",
      '  acme_gone: null,',
      "  // acme_old: { tool: 'acme_note', op: 'old' },",
      "  description: 'the tool: { tool: none }',",
      '};',
    ].join('\n');
    expect(extractToolAliases(text)).toEqual([
      { name: 'acme_note_add', tool: 'acme_note', op: 'add' },
      { name: 'acme_find', tool: 'acme_search' },
      { name: 'acme_fold', tool: 'acme_status' },
    ]);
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

  it('names the file that answers each way in: a route handler, an imported action, the source of a copied hook script', () => {
    write('package.json', JSON.stringify({ name: 'acme' }));
    write('portal.yaml', [
      'routes:',
      '  GET /api/health: [^open]',
      '  GET /api/tasks: [^reader]',
      '  POST /api/tasks/:id/close: [^writer]',
      '  GET /api/twice: [^reader]',
      '  GET /api/nowhere: [^reader]',
      '',
    ].join('\n'));
    write('src/server.ts', [
      "import express from 'express';",
      "import { createTasksRouter } from './routes/tasks.js';",
      "import { createTwiceRouter } from './routes/twice-a.js';",
      "import { createTwiceRouter as other } from './routes/twice-b.js';",
      "app.get('/api/health', ok);",
      "app.use('/api/tasks', createTasksRouter());",
      "app.use('/api/twice', createTwiceRouter());",
      "app.use('/api/twice', other());",
      '',
    ].join('\n'));
    write('src/routes/tasks.ts', "router.get('/', list);\nrouter.post('/:id/close', close);\n");
    write('src/routes/twice-a.ts', "router.get('/', a);\n");
    write('src/routes/twice-b.ts', "router.get('/', b);\n");
    write('src/cli.ts', [
      "import { Command } from 'commander';",
      "const noteCmd = program.command('note');",
      "noteCmd.command('add').action(async () => {",
      "  const { add } = await import('./commands/note-add.js');",
      '});',
      "program.command('plain');",
      '',
    ].join('\n'));
    write('src/commands/note-add.ts', 'export const add = 1;\n');
    write('src/tools/notes.ts', "export const defs = [\n  {\n    name: 'acme_note_add',\n    inputSchema: {},\n  },\n  {\n    name: 'acme_plain',\n    inputSchema: {},\n  },\n];\n");
    write('src/tools/map.ts', "export const MAP = {\n  acme_note_add: { tool: 'acme_note', op: 'add' },\n};\n");
    write('plugin/hooks/hooks.json', JSON.stringify({ hooks: {
      Stop: [{ hooks: [{ command: '${CLAUDE_PLUGIN_ROOT}/scripts/acme-stop.sh' }] }],
      SessionStart: [{ hooks: [{ command: '${CLAUDE_PLUGIN_ROOT}/scripts/acme-start.sh' }] }],
    } }));
    write('plugin/scripts/acme-stop.sh', '#!/bin/sh\necho stop\n');
    write('src/hooks/stop.sh', '#!/bin/sh\necho stop\n');
    write('plugin/scripts/acme-start.sh', '#!/bin/sh\necho start\n');
    write('src/hooks/start-a.sh', '#!/bin/sh\necho start\n');
    write('src/hooks/start-b.sh', '#!/bin/sh\necho start\n');
    const files = [
      'package.json', 'portal.yaml', 'src/server.ts', 'src/routes/tasks.ts', 'src/routes/twice-a.ts', 'src/routes/twice-b.ts', 'src/cli.ts',
      'src/commands/note-add.ts', 'src/tools/notes.ts', 'src/tools/map.ts', 'plugin/hooks/hooks.json', 'plugin/scripts/acme-stop.sh',
      'src/hooks/stop.sh', 'plugin/scripts/acme-start.sh', 'src/hooks/start-a.sh', 'src/hooks/start-b.sh',
    ];
    const scan = scanWaysIn(root, files);
    const found = scan.found.map((f) => `${f.id} @ ${f.file}${f.handler ? ` -> ${f.handler}` : ''}`).sort();
    expect(found).toEqual([
      'cli:note @ src/cli.ts',
      'cli:note add @ src/cli.ts -> src/commands/note-add.ts',
      'cli:plain @ src/cli.ts',
      // two files with the same bytes: neither is named as the source
      'hook:SessionStart @ plugin/scripts/acme-start.sh',
      'hook:Stop @ plugin/scripts/acme-stop.sh -> src/hooks/stop.sh',
      'http:GET /api/health @ portal.yaml -> src/server.ts',
      'http:GET /api/nowhere @ portal.yaml',
      'http:GET /api/tasks @ portal.yaml -> src/routes/tasks.ts',
      // two routers under one mount path both register it: neither is named
      'http:GET /api/twice @ portal.yaml',
      'http:POST /api/tasks/:id/close @ portal.yaml -> src/routes/tasks.ts',
      // the family form, never the per-operation name; a name no table maps stays as registered
      'mcp:acme_note#add @ src/tools/notes.ts',
      'mcp:acme_plain @ src/tools/notes.ts',
    ]);
    expect(scan.byKind).toEqual({ http: 5, cli: 3, mcp: 2, hook: 2 });
    expect(scan.notScanned.join('\n')).toMatch(/with its parent only when/);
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
