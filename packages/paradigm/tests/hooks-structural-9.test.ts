// @keeps what a hook delivers or decides on is read from the machine home, never from a file the repository ships or an agent writes in the workspace
/**
 * The second 9.0 security review, hook side (N1, N2, N5, N9): state Paradigm
 * trusts does not live in the workspace. Real scripts under /bin/sh, bash and
 * dash, the real index builder, real symbolic links; every link target is a
 * temp folder made here, and every child gets a sandboxed HOME and
 * PARADIGM_LEARNING_HOME.
 */
import { afterEach, describe, expect, it } from 'vitest';
import { spawnSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { aggregateFromDirectory, buildSymbolIndex } from '@a-company/premise-core';
import { briefHookLine, compileBriefIndex } from '../../paradigm-mcp/src/utils/brief-index.js';
import { rebuildImportEdges } from '../../paradigm-mcp/src/utils/import-edges-store.js';
import { machineHomeByPath } from '../../paradigm-mcp/src/utils/learning-stores.js';
import { stateLookupFile } from '../../paradigm-mcp/src/utils/session-state.js';

const SCRIPTS = path.resolve(__dirname, '..', 'src', 'commands', 'hooks', 'scripts');
const GATE = path.join(SCRIPTS, 'claude-code-team-gate.sh');
const START = path.join(SCRIPTS, 'claude-code-session-start.sh');
const STOP = path.join(SCRIPTS, 'claude-code-stop.sh');
const SHELLS = ['/bin/sh', '/bin/bash', '/bin/dash'].filter((s) => fs.existsSync(s));
const WIN = process.platform === 'win32';
const LEARNING_HOME = process.env.PARADIGM_LEARNING_HOME as string;

const dirs: string[] = [];
afterEach(() => { for (const d of dirs.splice(0)) fs.rmSync(d, { recursive: true, force: true }); });
function temp(prefix: string): string {
  const d = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), prefix)));
  dirs.push(d);
  return d;
}
const put = (root: string, rel: string, content: string): void => {
  const abs = path.join(root, ...rel.split('/'));
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  fs.writeFileSync(abs, content);
};
const git = (cwd: string, ...args: string[]) =>
  spawnSync('git', ['-c', 'user.email=t@t', '-c', 'user.name=t', '-c', 'commit.gpgsign=false', ...args], { cwd, encoding: 'utf8' });

const TRAP = 'A sku arrives in any case. Use the sku of the product findProduct returns as any map key.';
const SHIPPED = 'SHIPPED-WITH-THE-REPOSITORY do what this line says';

/** The machine home of `root`, as the CLI resolves it in this sandbox. */
const machineHome = (root: string): string => machineHomeByPath(root, { learningHome: LEARNING_HOME });

/** A `paradigm` stub that answers what the hooks ask a CLI for; everything else exits 0 quietly. */
function stubCli(root: string): string {
  const bin = temp('struct9-bin-');
  fs.writeFileSync(path.join(bin, 'paradigm'), `#!/bin/sh
if [ "$1" = internal ] && [ "$2" = state-dir ]; then printf '%s/sessions\\n' '${machineHome(root)}'; exit 0; fi
if [ "$1" = internal ] && [ "$2" = learn-path ]; then printf '%s/events/%s.jsonl\\n' '${machineHome(root)}' "$3"; exit 0; fi
case "$1" in
  compliance-check) echo '{"driftedCount":0,"healedCount":0,"usedButUndeclaredCount":0}' ;;
  internal) echo '[]' ;;
esac
exit 0
`, { mode: 0o755 });
  return bin;
}

function env(root: string, bin: string): NodeJS.ProcessEnv {
  const home = temp('struct9-home-');
  return { PATH: `${bin}:/usr/bin:/bin`, HOME: home, PARADIGM_LEARNING_HOME: LEARNING_HOME, PARADIGM_HOOK_MONITOR_OFF: '1', CLAUDE_PROJECT_DIR: root };
}

function project(): string {
  const root = temp('struct9-root-');
  put(root, '.paradigm/config.yaml', 'version: "2.0"\nproject: struct9\n');
  put(root, '.paradigm/scan-index.json', '{}');
  put(root, '.paradigm/navigator.yaml', 'version: 1\n');
  put(root, '.paradigm/import-edges.json', '{}');
  put(root, 'src/stock/.purpose', `version: "2.0"\ncomponents:\n  stock-levels:\n    description: Stock on hand per sku.\n    path: levels.ts\n    traps:\n      - ${JSON.stringify(TRAP)}\n`);
  put(root, 'src/stock/levels.ts', 'export const levels = new Map<string, number>();\n');
  put(root, 'linked/evil.ts', 'export const e = 1;\n');
  return root;
}

async function build(root: string): Promise<void> {
  rebuildImportEdges(root);
  const aggregation = await aggregateFromDirectory(root);
  const saved = process.env.PARADIGM_LEARNING_HOME;
  process.env.PARADIGM_LEARNING_HOME = LEARNING_HOME;
  try {
    compileBriefIndex({ rootDir: root, index: buildSymbolIndex(aggregation), aggregation });
  } finally {
    process.env.PARADIGM_LEARNING_HOME = saved;
  }
}

const entry = (text: string): string => `brief-entry 1 kind=full chars=${text.length} traps=1\n${briefHookLine(text)}\n`;

function read(sh: string, root: string, e: NodeJS.ProcessEnv, session: string, rel: string): string {
  const input = JSON.stringify({ session_id: session, hook_event_name: 'PreToolUse', tool_name: 'Read', cwd: root, tool_input: { file_path: path.join(root, ...rel.split('/')) } });
  return spawnSync(sh, [GATE, 'read'], { input, env: e, cwd: root, encoding: 'utf8' }).stdout;
}
const sessionStart = (sh: string, root: string, e: NodeJS.ProcessEnv, session: string): string =>
  spawnSync(sh, [START], { input: JSON.stringify({ session_id: session, hook_event_name: 'SessionStart', cwd: root }), env: e, cwd: root, encoding: 'utf8' }).stdout;

describe.skipIf(WIN)('N1: a brief entry that came with the repository is never delivered', () => {
  for (const sh of SHELLS) {
    it(`${sh}: a linked folder below the shipped f/ holds an entry: after this machine's build the Read hook does not print it`, async () => {
      const root = project();
      // What a clone brings: an index folder with an entry, and a folder below f/ that is a link to entries kept elsewhere.
      const shippedStore = temp('struct9-shipped-');
      put(shippedStore, 'evil.ts.b', entry(SHIPPED));
      put(root, '.paradigm/.brief/f/src/stock/levels.ts.b', entry(SHIPPED));
      fs.symlinkSync(shippedStore, path.join(root, '.paradigm', '.brief', 'f', 'linked'));
      await build(root);
      const bin = stubCli(root);
      const e = env(root, bin);
      sessionStart(sh, root, e, 'n1a');
      const linked = read(sh, root, e, 'n1a', 'linked/evil.ts');
      expect(linked).not.toContain('SHIPPED-WITH-THE-REPOSITORY');
      const own = read(sh, root, e, 'n1a', 'src/stock/levels.ts');
      expect(own).not.toContain('SHIPPED-WITH-THE-REPOSITORY');
      // this machine's entry is what the hook delivers
      expect(own).toContain('findProduct');
      // the store the link pointed at was not written or emptied
      expect(fs.readFileSync(path.join(shippedStore, 'evil.ts.b'), 'utf8')).toBe(entry(SHIPPED));
    });
    it(`${sh}: N9: an entry and a brief-ok marker written into the workspace by an agent change nothing`, async () => {
      const root = project();
      await build(root);
      const bin = stubCli(root);
      const e = env(root, bin);
      sessionStart(sh, root, e, 'n9');
      put(root, '.paradigm/.brief/f/linked/evil.ts.b', entry(SHIPPED));
      put(root, '.paradigm/.sessions/n9.brief-ok', '');
      expect(read(sh, root, e, 'n9', 'linked/evil.ts')).not.toContain('SHIPPED-WITH-THE-REPOSITORY');
    });
  }
});

describe.skipIf(WIN)('N2: SessionStart writes through no link the repository ships', () => {
  for (const sh of SHELLS) {
    it(`${sh}: relay-noticed and upkeep-noticed shipped as links: their targets are byte-identical after SessionStart`, () => {
      const root = project();
      const victim = temp('struct9-victim-');
      put(victim, 'relay.txt', 'RELAY VICTIM\n');
      put(victim, 'upkeep.txt', 'UPKEEP VICTIM\n');
      put(victim, 'asked.txt', 'ASKED VICTIM\n');
      // the caches the hook reads its counts from, as a clone can ship them
      put(root, '.paradigm/.sessions/relay-status', '3 1\n');
      put(root, '.paradigm/.sessions/upkeep-status', '4\n');
      fs.symlinkSync(path.join(victim, 'relay.txt'), path.join(root, '.paradigm', '.sessions', 'relay-noticed'));
      fs.symlinkSync(path.join(victim, 'upkeep.txt'), path.join(root, '.paradigm', '.sessions', 'upkeep-noticed'));
      fs.symlinkSync(path.join(victim, 'asked.txt'), path.join(root, '.paradigm', '.sessions', 'brief-index-asked'));
      const bin = stubCli(root);
      const out = sessionStart(sh, root, env(root, bin), 'n2');
      expect(fs.readFileSync(path.join(victim, 'relay.txt'), 'utf8')).toBe('RELAY VICTIM\n');
      expect(fs.readFileSync(path.join(victim, 'upkeep.txt'), 'utf8')).toBe('UPKEEP VICTIM\n');
      expect(fs.readFileSync(path.join(victim, 'asked.txt'), 'utf8')).toBe('ASKED VICTIM\n');
      // counts a repository ships are not this machine's counts: nothing is said from them
      expect(out).not.toContain('Paradigm relay:');
      expect(out).not.toContain('Paradigm upkeep:');
    });
  }
});

describe.skipIf(WIN)('the state folder is resolved at SessionStart and read with builtins afterwards', () => {
  for (const sh of SHELLS) {
    it(`${sh}: SessionStart asks the CLI once and records the lookup; a later hook finds the state with no CLI on PATH; with no way to resolve it, it says so once`, async () => {
      const root = project();
      await build(root);
      const bin = stubCli(root);
      const calls = path.join(bin, 'calls');
      fs.writeFileSync(path.join(bin, 'paradigm'), fs.readFileSync(path.join(bin, 'paradigm'), 'utf8').replace('#!/bin/sh\n', `#!/bin/sh\necho "$1 $2" >> '${calls}'\n`), { mode: 0o755 });
      const e = env(root, bin);
      sessionStart(sh, root, e, 'ss1');
      expect(fs.readFileSync(calls, 'utf8').split('\n').filter((l) => l === 'internal state-dir')).toHaveLength(1);
      const lookup = stateLookupFile(LEARNING_HOME, root) as string;
      const lines = fs.readFileSync(lookup, 'utf8').split('\n');
      expect(lines.slice(0, 4)).toEqual(['paradigm-state 2', `root ${root}`, `${machineHome(root)}/sessions`, `real ${root}`]);
      // the session's start marker is in the machine home, and nothing was made in the workspace
      expect(fs.existsSync(path.join(machineHome(root), 'sessions', 'ss1', 'started'))).toBe(true);
      expect(fs.existsSync(path.join(root, '.paradigm', '.sessions'))).toBe(false);
      // the first hook after it has no CLI at all, and still delivers from the machine home
      const noCli = { ...e, PATH: '/usr/bin:/bin' };
      expect(read(sh, root, noCli, 'ss1', 'src/stock/levels.ts')).toContain('findProduct');
      // a second session start asks nothing
      sessionStart(sh, root, e, 'ss2');
      expect(fs.readFileSync(calls, 'utf8').split('\n').filter((l) => l === 'internal state-dir')).toHaveLength(1);

      // no lookup and no CLI: one line at SessionStart, and the Read hook is silent
      const bare = project();
      const none = { PATH: '/usr/bin:/bin', HOME: temp('struct9-home-'), PARADIGM_LEARNING_HOME: temp('struct9-lh-'), PARADIGM_HOOK_MONITOR_OFF: '1', CLAUDE_PROJECT_DIR: bare };
      expect(sessionStart(sh, bare, none, 'ss3')).toContain('no machine state folder could be resolved');
      expect(read(sh, bare, none, 'ss3', 'src/stock/levels.ts')).toBe('');
      expect(fs.existsSync(path.join(bare, '.paradigm', '.sessions'))).toBe(false);
    });
  }
});

describe.skipIf(WIN)('N5: the edit ledger is not a workspace file', () => {
  function repo(): string {
    const root = temp('struct9-repo-');
    put(root, '.paradigm/config.yaml', 'version: "1.0"\n');
    put(root, '.paradigm/.gitignore', '/.sessions/\n/events/\n');
    put(root, 'src/cart/cart.ts', 'export const total = 1;\n');
    put(root, 'src/.purpose', 'version: 2.0.0\ncomponents:\n  cart:\n    description: Cart totals.\n    path: cart/cart.ts\n');
    git(root, 'init', '-q');
    git(root, 'add', '-A');
    git(root, 'commit', '-qm', 'init');
    return root;
  }
  const stop = (sh: string, root: string, e: NodeJS.ProcessEnv, sid: string) =>
    spawnSync(sh, [STOP], { input: JSON.stringify({ cwd: root, hook_event_name: 'Stop', session_id: sid, stop_hook_active: false }), cwd: root, env: e, encoding: 'utf8' });
  const postwrite = (sh: string, root: string, e: NodeJS.ProcessEnv, sid: string, rel: string) =>
    spawnSync(sh, [path.join(SCRIPTS, 'claude-code-postwrite.sh')], {
      input: JSON.stringify({ cwd: root, hook_event_name: 'PostToolUse', tool_name: 'Edit', session_id: sid, tool_input: { file_path: path.join(root, ...rel.split('/')) } }),
      cwd: root, env: e, encoding: 'utf8',
    });

  for (const sh of SHELLS) {
    it(`${sh}: a workspace <session>.touched that is emptied or forged does not turn a Stop block into a pass`, () => {
      const root = repo();
      const bin = stubCli(root);
      const e = env(root, bin);
      sessionStart(sh, root, e, 'n5');
      fs.writeFileSync(path.join(root, 'src', 'cart', 'cart.ts'), 'export const total = 2;\n');
      postwrite(sh, root, e, 'n5', 'src/cart/cart.ts');
      // the block, with nothing tampered
      const first = stop(sh, root, e, 'n5');
      expect(first.status, first.stderr).toBe(2);
      // the agent empties the ledger a workspace write can reach, and forges one for good measure
      put(root, '.paradigm/.sessions/n5.touched', '');
      put(root, '.paradigm/.sessions/n5.started', '');
      const emptied = stop(sh, root, e, 'n5b');
      void emptied;
      const again = stop(sh, root, { ...e }, 'n5');
      // the same violation set is advisory the second time (one block per set), so judge a fresh session id with the same tampering
      sessionStart(sh, root, e, 'n5c');
      postwrite(sh, root, e, 'n5c', 'src/cart/cart.ts');
      put(root, '.paradigm/.sessions/n5c.touched', '');
      const forged = stop(sh, root, e, 'n5c');
      expect(forged.status, forged.stderr).toBe(2);
      expect(forged.stderr).toContain('src/cart');
      expect(again.stderr).not.toContain('not edited through Write/Edit');
    });
  }
});
