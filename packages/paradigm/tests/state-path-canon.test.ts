// @keeps the hooks and the TypeScript side put a root or a home in the same canonical form, so a Windows root written as C:\x, C:/x or /c/x is one lookup file and one `root` line
/**
 * `_pm_canon` (paradigm-resolve.sh) and `canonicalStatePath` (paradigm-mcp
 * utils/session-state.ts) are one function in two languages, and so are
 * `_pm_state_key` and `stateLookupSegments`. Paradigm 9.0 moved the session
 * state to the machine home, found through a lookup file keyed by the root's
 * path. On Windows a hook under Git Bash knows the root as `/c/x` (its `pwd`)
 * while the CLI, `$CLAUDE_PROJECT_DIR` and this process know it as `C:\x`:
 * the two forms hit the same file on a case-blind disk and then failed the
 * `root` line, so every hook that took its root from the cwd had no state.
 *
 * Nothing here needs Windows: the strings are Windows-shaped, the functions
 * read no file. Every POSIX shell on the machine is tried (sh, bash, and dash
 * when it is installed); on Windows it is Git Bash, in both modes.
 */
import { afterAll, describe, expect, it } from 'vitest';
import { spawnSync } from 'child_process';
import { createHash } from 'crypto';
import * as fs from 'fs';
import * as path from 'path';
import { BASH, SH, SHELL_TEST_TIMEOUT, SYS_PATH, WIN, baseEnv, pathValue, recordStateDir, shellPath, tempDir } from '../src/test-shell-utils.js';
import { pathIdSegment, pathIdSegmentCandidates } from '../../paradigm-mcp/src/utils/repo-id.js';
import { STATE_LOOKUP_NAME, canonicalStatePath, stateLookupContent, stateLookupFile, stateLookupSegments } from '../../paradigm-mcp/src/utils/session-state.js';

const RESOLVE = path.resolve(__dirname, '..', 'src', 'commands', 'hooks', 'scripts', 'paradigm-resolve.sh');

const dashAt = WIN ? '' : ['/bin/dash', '/usr/bin/dash'].find((p) => fs.existsSync(p)) ?? '';
/** [label, program, leading args]. `sh` is bash 3.2 in POSIX mode on macOS and dash on Debian. */
const SHELLS: Array<[string, string, string[]]> = [
  ['sh', SH, WIN ? ['--posix'] : []],
  ['bash', BASH, []],
  ...(dashAt ? [['dash', dashAt, []] as [string, string, string[]]] : []),
];

const tmp = tempDir('paradigm-canon-');
afterAll(() => fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }));

/** Run `script` after sourcing paradigm-resolve.sh, with stdin from `input`. HOME is a plain temp folder; no learning home unless given. */
function run(shell: [string, string, string[]], script: string, input: string, env: Record<string, string> = {}): string {
  const home = path.join(tmp, 'home');
  fs.mkdirSync(home, { recursive: true });
  const file = path.join(tmp, `in-${Math.random().toString(36).slice(2)}`);
  fs.writeFileSync(file, input);
  const r = spawnSync(shell[1], [...shell[2], '-c', `. "$1"; ${script}`, 'sh', shellPath(RESOLVE), shellPath(file)], {
    encoding: 'utf8',
    cwd: tmp,
    env: { ...baseEnv(), PATH: pathValue(SYS_PATH), HOME: home, PARADIGM_LEARNING_HOME: '', ...env },
  });
  expect(r.status, `${shell[0]}: ${r.stderr}`).toBe(0);
  return r.stdout;
}

/** Roots and homes as Windows and POSIX write them. No line holds a tab or a newline. */
const INPUTS = [
  // drive forms of one folder
  'C:\\Users\\runneradmin\\AppData\\Local\\Temp\\paradigm-attr-x1',
  'C:\\\\Users\\\\runneradmin\\\\AppData\\\\Local\\\\Temp\\\\paradigm-attr-x1', // as JSON doubles it
  'C:/Users/runneradmin/AppData/Local/Temp/paradigm-attr-x1',
  'c:/Users/runneradmin/AppData/Local/Temp/paradigm-attr-x1',
  'c:\\Users\\runneradmin\\AppData\\Local\\Temp\\paradigm-attr-x1\\',
  'C:/Users/runneradmin/AppData/Local/Temp/paradigm-attr-x1/',
  '/c/Users/runneradmin/AppData/Local/Temp/paradigm-attr-x1', // Git Bash `pwd`
  '/c/Users/runneradmin/AppData/Local/Temp/paradigm-attr-x1/',
  // not the same string, so not the same key: an 8.3 short name, another case, an upper-case mount
  'C:\\Users\\RUNNER~1\\AppData\\Local\\Temp\\paradigm-attr-x1',
  'C:/USERS/RunnerAdmin/AppData/Local/Temp/paradigm-attr-x1',
  '/C/Users/runneradmin/AppData/Local/Temp/paradigm-attr-x1',
  // mixed separators, spaces, other drives, a bare drive
  'D:\\work/my project\\app',
  'z:\\a b\\c d',
  'Z:\\',
  'C:/',
  'C:',
  'c:',
  'C:\\a\\\\\\b', // three backslashes: an empty segment
  'C:/a//b',
  'C:/a/./b',
  'C:\\a\\..\\b',
  'C:\\Users\\x\\.paradigm-state',
  'C:/Users/x/.paradigm-state.d/p',
  'C:\\Users\\Zoë\\проект',
  // UNC, and what is not a drive path
  '\\\\server\\share\\proj',
  '//server/share/proj',
  'C:relative',
  '1:/x',
  'ab:/x',
  'relative/p',
  './p',
  '',
  // POSIX roots
  '/',
  '/Users/a/proj',
  '/Users/a/proj/',
  '/Users/a/proj//',
  '/private/var/folders/x y/T/p',
  '/w/p/.paradigm-state',
  '/w/p/.paradigm-state_',
  '/w/.paradigm-statex/q',
  '/w/a\\b', // a backslash in a POSIX name: never read as a separator, and never keyed
  '/w/../p',
  '/w/./p',
  '/tmp/x:',
  '/c',
];

describe('one canonical form of a path, in the shell and in TypeScript', () => {
  it('canonicalStatePath: the forms of one Windows folder are one string; another spelling stays another string', () => {
    const one = '/c/Users/runneradmin/AppData/Local/Temp/paradigm-attr-x1';
    for (const form of INPUTS.slice(0, 8)) expect(canonicalStatePath(form), form).toBe(one);
    expect(canonicalStatePath(INPUTS[8])).toBe('/c/Users/RUNNER~1/AppData/Local/Temp/paradigm-attr-x1');
    expect(canonicalStatePath(INPUTS[9])).toBe('/c/USERS/RunnerAdmin/AppData/Local/Temp/paradigm-attr-x1');
    expect(canonicalStatePath(INPUTS[10])).toBe(INPUTS[10]);
    expect(canonicalStatePath('D:\\work/my project\\app')).toBe('/d/work/my project/app');
    expect(canonicalStatePath('Z:\\')).toBe('/z');
    expect(canonicalStatePath('C:')).toBe('/c');
    // not drive paths: returned as they are (one trailing slash dropped)
    expect(canonicalStatePath('\\\\server\\share\\proj')).toBe('\\\\server\\share\\proj');
    expect(canonicalStatePath('//server/share/proj')).toBe('//server/share/proj');
    expect(canonicalStatePath('C:relative')).toBe('C:relative');
    expect(canonicalStatePath('/w/a\\b')).toBe('/w/a\\b');
    expect(canonicalStatePath('/')).toBe('/');
    expect(canonicalStatePath('/Users/a/proj/')).toBe('/Users/a/proj');
    expect(canonicalStatePath('')).toBe('');
    // the key: the folders below state-at
    expect(stateLookupSegments('C:\\Users\\x\\.paradigm-state')).toEqual(['c', 'Users', 'x', '.paradigm-state_']);
    for (const bad of ['\\\\server\\share\\proj', '//server/share/proj', 'C:relative', 'relative/p', '', '/', 'C:\\a\\\\\\b', 'C:\\a\\..\\b', '/w/a\\b']) expect(stateLookupSegments(bad), bad).toBeNull();
  });

  for (const shell of SHELLS) {
    it(`${shell[0]}: _pm_canon equals canonicalStatePath and _pm_state_key equals stateLookupSegments, input by input`, () => {
      const script = [
        'while IFS= read -r line || [ -n "$line" ]; do',
        '  _pm_canon "$line"',
        '  if _pm_state_key "$line"; then key=$PM_SK; else key=-; fi',
        "  printf '%s\\t%s\\n' \"$PM_CV\" \"$key\"",
        'done < "$2"',
      ].join('\n');
      const out = run(shell, script, `${INPUTS.join('\n')}\n`).split('\n');
      // the base as the shell spells it: $HOME/.paradigm, whatever form the shell gives $HOME
      const base = run(shell, "printf '%s' \"${HOME%/}/.paradigm\"", '');
      const rows = INPUTS.map((input, i) => {
        const [canon, key] = (out[i] ?? '').split('\t');
        const segs = stateLookupSegments(input);
        return {
          input,
          shell: { canon, key },
          ts: { canon: canonicalStatePath(input), key: segs ? `${base}/state-at/${segs.join('/')}/${STATE_LOOKUP_NAME}` : '-' },
        };
      });
      for (const row of rows) expect(row.shell, `${shell[0]}: ${JSON.stringify(row.input)}`).toEqual(row.ts);
      expect(out.length).toBe(INPUTS.length + 1);
    }, SHELL_TEST_TIMEOUT);

    it(`${shell[0]}: a lookup file written for one form of a Windows root is found by every form, and by no other root`, () => {
      const home = path.join(tmp, `lk-${shell[0]}`);
      const base = path.join(home, '.paradigm');
      const sessions = `${shellPath(path.join(tmp, 'machine', 'h-1'))}/sessions`;
      const written = stateLookupFile(base, 'C:/proj/app') as string;
      fs.mkdirSync(path.dirname(written), { recursive: true });
      fs.writeFileSync(written, stateLookupContent('C:/proj/app', sessions, 'C:/proj/app'));
      expect(fs.readFileSync(written, 'utf8').split('\n')[1]).toBe('root /c/proj/app');
      const script = [
        'while IFS= read -r line || [ -n "$line" ]; do',
        "  if _pm_state_read \"$line\"; then printf 'found\\t%s\\t%s\\t%s\\n' \"$PM_ST\" \"$PM_MH\" \"$PM_RP\"; else printf 'none\\n'; fi",
        'done < "$2"',
      ].join('\n');
      const same = ['C:\\proj\\app', 'C:\\\\proj\\\\app', 'C:/proj/app', 'c:/proj/app/', '/c/proj/app', '/c/proj/app/'];
      const other = ['/C/proj/app', 'C:/proj/App', 'C:/proj', 'C:/proj/app/sub', 'D:/proj/app', '/proj/app', 'proj/app'];
      const out = run(shell, script, `${[...same, ...other].join('\n')}\n`, { HOME: home }).split('\n');
      const at = (form: string): string => out[[...same, ...other].indexOf(form)] ?? '';
      for (const form of same) expect(at(form), `${shell[0]}: ${form}\nlookup ${written}:\n${fs.readFileSync(written, 'utf8')}`).toBe(`found\t${sessions}\t${sessions.replace(/\/sessions$/, '')}\tC:/proj/app`);
      for (const form of other) expect(at(form), `${shell[0]}: ${form}`).toBe('none');

      // the sessions folder is never inside the workspace, in whichever form either is written
      for (const inside of ['C:/proj/app/.paradigm/sessions', '/c/proj/app/x/sessions', 'c:/proj/app/sessions']) {
        fs.writeFileSync(written, stateLookupContent('C:/proj/app', inside, 'C:/proj/app'));
        expect(run(shell, script, 'C:/proj/app\n/c/proj/app\n', { HOME: home }), `${shell[0]}: ${inside}`).toBe('none\nnone\n');
      }
      for (const [real, inside] of [['D:/real/app', 'd:/real/app/sessions'], ['/d/real/app', 'D:/real/app/s/sessions']]) {
        fs.writeFileSync(written, stateLookupContent('C:/proj/app', inside, real));
        expect(run(shell, script, '/c/proj/app\n', { HOME: home }), `${shell[0]}: ${real} ${inside}`).toBe('none\n');
      }
    }, SHELL_TEST_TIMEOUT);

    // The one test here that uses real folders, so on Windows it shows what Git Bash makes of them: the root a
    // hook finds must be, in its canonical form, the canonical form of the path this process knows. On a failure
    // the message carries every spelling the shell had (this is what only a Windows run can show).
    it(`${shell[0]}: a real project: the root found from the cwd and from CLAUDE_PROJECT_DIR is this process's root in the canonical form, and its recorded state is found with no CLI`, () => {
      const root = tempDir('paradigm-canon-root-');
      const home = tempDir('paradigm-canon-home-');
      const machine = path.join(tempDir('paradigm-canon-machine-'), 'h-1');
      try {
        fs.mkdirSync(path.join(root, '.paradigm'));
        recordStateDir(home, root, machine, path.join(home, '.paradigm'));
        const script = [
          "printf 'PWD\t%s\n' \"$PWD\"",
          "printf 'pwd\t%s\n' \"$(pwd)\"",
          "printf 'pwd-P\t%s\n' \"$(pwd -P)\"",
          "printf 'pwd-W\t%s\n' \"$(pwd -W 2>/dev/null)\"",
          "printf 'HOME\t%s\n' \"$HOME\"",
          "printf 'CLAUDE_PROJECT_DIR\t%s\n' \"${CLAUDE_PROJECT_DIR:-}\"",
          '_pm_canon "$HOME"',
          "printf 'canon-home\t%s\n' \"$PM_CV\"",
          '_pm_project_root',
          "printf 'root\t%s\n' \"$PM_ROOT\"",
          '_pm_canon "$PM_ROOT"',
          "printf 'canon-root\t%s\n' \"$PM_CV\"",
          '_pm_state_key "$PM_ROOT"',
          "printf 'lookup\t%s\n' \"$PM_SK\"",
          "if [ -f \"$PM_SK\" ]; then printf 'lookup-line-2\t%s\n' \"$(sed -n 2p \"$PM_SK\")\"; else printf 'lookup-line-2\t(no such file)\n'; fi",
          "if _pm_state_dir; then printf 'state\t%s\n' \"$PM_ST\"; else printf 'state\t(none)\n'; fi",
        ].join('\n');
        const expectedRoot = canonicalStatePath(shellPath(root));
        const expectedState = `${shellPath(machine)}/sessions`;
        for (const [how, env] of [['cwd', {}], ['CLAUDE_PROJECT_DIR', { CLAUDE_PROJECT_DIR: root }]] as Array<[string, Record<string, string>]>) {
          const r = spawnSync(shell[1], [...shell[2], '-c', `. "$1"; ${script}`, 'sh', shellPath(RESOLVE)], {
            encoding: 'utf8',
            cwd: root,
            // no CLI on PATH: the state must be found through the lookup file this process recorded
            env: { ...baseEnv(), PATH: pathValue(SYS_PATH), HOME: home, PARADIGM_LEARNING_HOME: '', ...env },
          });
          const seen = Object.fromEntries(r.stdout.split('\n').filter(Boolean).map((l) => [l.slice(0, l.indexOf('\t')), l.slice(l.indexOf('\t') + 1)]));
          const why = `${shell[0]}, root from ${how}\nthis process: root ${root}\n  canonical ${expectedRoot}\n  lookup file ${stateLookupFile(path.join(home, '.paradigm'), shellPath(root))}\n  home ${home} (canonical ${canonicalStatePath(shellPath(home))})\nthe shell: ${JSON.stringify(seen, null, 2)}\nstderr: ${r.stderr}`;
          expect(seen['canon-root'], why).toBe(expectedRoot);
          expect(seen['canon-home'], why).toBe(canonicalStatePath(shellPath(home)));
          expect(seen['lookup-line-2'], why).toBe(`root ${expectedRoot}`);
          expect(seen.state, why).toBe(expectedState);
        }
      } finally {
        for (const d of [root, home, path.dirname(machine)]) fs.rmSync(d, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
      }
    }, SHELL_TEST_TIMEOUT);

    it(`${shell[0]}: _pm_learn_ok compares the answer, the root and the homes in the canonical form`, () => {
      // <path> TAB <physical root> TAB <artifact>; HOME, LOCALAPPDATA and the learning home come from the environment
      const script = [
        'tab=$(printf \'\\t\')',
        'while IFS="$tab" read -r p root art || [ -n "$p" ]; do',
        "  if _pm_learn_ok \"$p\" \"$root\" \"$art\"; then printf 'ok\\n'; else printf 'no\\n'; fi",
        'done < "$2"',
      ].join('\n');
      const ask = (rows: Array<[string, string, string]>, env: Record<string, string>): string[] =>
        run(shell, script, `${rows.map((r) => r.join('\t')).join('\n')}\n`, env).trim().split('\n');
      const root = '/c/Users/x/proj'; // `pwd -P` under Git Bash
      // HOME as Git Bash holds it, the answers as the CLI prints them (C:/...)
      expect(ask([
        ['C:/Users/x/.paradigm/projects/p-1/events/overrides.jsonl', root, 'overrides'],
        ['C:/Users/x/AppData/Local/paradigm/state/h-1/events/hook-timings.jsonl', root, 'hook-timings'],
        ['C:/Users/x/proj/.paradigm/events/overrides.jsonl', root, 'overrides'], // a repo-home store
        ['C:/Users/x/proj/.paradigm/events/team-funnel.jsonl', root, 'team-funnel'], // machine-kept: never in the project
        ['C:/Users/x/proj/elsewhere/p/events/overrides.jsonl', root, 'overrides'], // under the project, not a store
        ['c:/Users/x/proj/.paradigm/events/hook-timings.jsonl', 'C:/Users/x/proj', 'hook-timings'],
        ['C:/Users/y/.paradigm/projects/p-1/events/overrides.jsonl', root, 'overrides'], // another user's home
        ['/c/Users/x/.paradigm/projects/p-1/events/overrides.jsonl', root, 'overrides'],
      ], { HOME: '/c/Users/x', LOCALAPPDATA: 'C:\\Users\\x\\AppData\\Local' })).toEqual(['ok', 'ok', 'ok', 'no', 'no', 'no', 'no', 'ok']);
      // a learning home handed over in Windows form, with an 8.3 name: compared as written, in either slash form
      expect(ask([
        ['C:/pd-canon-none/RUNNER~1/Temp/lh/machine/stub-1/events/team-funnel.jsonl', root, 'team-funnel'],
        ['/c/pd-canon-none/RUNNER~1/Temp/lh/projects/p-1/events/flags.jsonl', root, 'flags'],
        ['C:/pd-canon-none/runneradmin/Temp/lh/machine/stub-1/events/team-funnel.jsonl', root, 'team-funnel'], // the long name is another string
        ['C:/pd-canon-none/RUNNER~1/Temp/lh/machine/a/b/events/team-funnel.jsonl', root, 'team-funnel'],
      ], { HOME: '/c/Users/x', PARADIGM_LEARNING_HOME: 'C:\\pd-canon-none\\RUNNER~1\\Temp\\lh' })).toEqual(['ok', 'ok', 'no', 'no']);
    }, SHELL_TEST_TIMEOUT);
  }
});

describe('the machine-home segment hashes the canonical form of the real path (9.0.1)', () => {
  it('pathIdSegment is h-<sha256 of canonicalStatePath(realpathSync.native(root))>, and its legacy candidate is the 9.0.0 hash', () => {
    const root = tempDir('paradigm-canon-seg-');
    try {
      const real = fs.realpathSync.native(root);
      const canonHash = createHash('sha256').update(canonicalStatePath(real)).digest('hex').slice(0, 16);
      const legacyHash = createHash('sha256').update(fs.realpathSync(root)).digest('hex').slice(0, 16);
      expect(pathIdSegment(root)).toBe(`h-${canonHash}`);
      expect(pathIdSegmentCandidates(root)).toEqual(canonHash === legacyHash ? [`h-${canonHash}`] : [`h-${canonHash}`, `h-${legacyHash}`]);
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });
});
