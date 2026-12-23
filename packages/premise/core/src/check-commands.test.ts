// @keeps pins the narrow reading of a checks command: which words are files, folders and package scripts, and what is left unread
import { describe, it, expect } from 'vitest';
import { parseCheckCommand, CHECK_COMMAND_MAX } from './check-commands.js';

describe('parseCheckCommand', () => {
  const cases: Array<[string, string, string, { dirs?: string[]; files?: string[]; scripts?: Array<[string, string]> }]> = [
    ['a cd and two test files', 'cd packages/x && npx vitest run src/a.test.ts src/b.test.ts', '', { dirs: ['packages/x'], files: ['packages/x/src/a.test.ts', 'packages/x/src/b.test.ts'] }],
    ['a package script at the root', 'npm run typecheck', '', { scripts: [['', 'typecheck']] }],
    ['npm test is the test script', 'cd packages/x && npm test', '', { dirs: ['packages/x'], scripts: [['packages/x', 'test']] }],
    ['pnpm and yarn run', 'pnpm run lint; yarn run build', '', { scripts: [['', 'lint'], ['', 'build']] }],
    ['a start folder', 'npx vitest run a.test.ts', 'packages/y', { files: ['packages/y/a.test.ts'] }],
    ['cd back to the root', 'cd packages/x && cd .. && cd .. && node scripts/check.mjs', '', { dirs: ['packages/x', 'packages', ''], files: ['scripts/check.mjs'] }],
    ['quotes and env words', "CI=1 node 'scripts/a.mjs' \"scripts/b.mjs\"", '', { files: ['scripts/a.mjs', 'scripts/b.mjs'] }],
    ['options, globs and expansions are not files', 'npx vitest run --config=vitest.config.ts src/**/*.test.ts $FILE `x.ts`', '', {}],
    ['a script run in another workspace is not judged', 'npm run build --workspace=@a/b', '', {}],
    ['a file word that leaves the root is dropped', 'node ../../etc/x.js && cat /etc/passwd.json', '', {}],
    ['a cd that leaves the root is ignored', 'cd ../.. && node a.js', '', { files: ['a.js'] }],
    ['a URL and a scoped package are not files', 'curl https://example.com/a.json && npx @scope/tool.js', '', {}],
  ];
  it.each(cases)('%s', (_name, command, start, want) => {
    const got = parseCheckCommand(command, start);
    expect(got.read).toBe(true);
    expect(got.dirs).toEqual(want.dirs ?? []);
    expect(got.files).toEqual(want.files ?? []);
    expect(got.scripts.map((s) => [s.dir, s.name])).toEqual(want.scripts ?? []);
  });

  const hostile: Array<[string, unknown]> = [
    ['not a string', 42],
    ['null', null],
    ['an object', { cmd: 'npm test' }],
    ['empty', '   '],
    ['over the length cap', `node ${'a/'.repeat(CHECK_COMMAND_MAX)}x.js`],
    ['a zero-width character', 'npm run te\u200bst'],
    ['a bidi override', 'node \u202escripts/a.js'],
    ['a control character', 'npm run test\u0007'],
  ];
  it.each(hostile)('reads nothing from %s', (_name, command) => {
    expect(parseCheckCommand(command)).toEqual({ dirs: [], files: [], scripts: [], read: false });
  });

  it('stops reading after the word cap and never throws on a long chain', () => {
    const got = parseCheckCommand(Array.from({ length: 130 }, (_, i) => `n ${i}.js`).join(' && '));
    expect(got.read).toBe(true);
    expect(got.files.length).toBeLessThanOrEqual(100);
  });
});
