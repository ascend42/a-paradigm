/**
 * paradigm repo-id [confirm] [--json]
 *
 * A repository may name itself in `.gnomon/project.yaml` (`repoId`), and that
 * id keys its private lore and its learning stores in your home. A repository
 * cannot choose those stores alone (#repo-id, review H4): an id that another
 * folder on this machine already uses selects nothing until a PERSON confirms
 * that this folder is the same project.
 *
 *   paradigm repo-id            show the id in use and where it came from. Writes nothing.
 *   paradigm repo-id confirm    record that this folder may use the id it supplies.
 *                               Runs only at a terminal and asks for the id to be typed.
 *
 * A terminal check is not a security boundary against a process with a shell
 * (it can allocate a pseudo-terminal). It is what makes the ordinary case a
 * person's act, and the registry entry says how it was made (`via: confirmed`).
 *
 * Symbol: #repo-id-command
 */
import * as fs from 'fs';
import * as path from 'path';
import * as readline from 'readline';
import { confirmRepoId, forgetRepoIdPath, readRepoIdRegistry, repoIdSegment, repoIdStanding, resetRepoIdCache } from '../../../paradigm-mcp/src/utils/repo-id.js';
import { errorSafe as error, json as jsonOut, kvSafe as kv, outSafe as out, successSafe as success, warnSafe as warn, questionSafe } from '../utils/cli-output.js';

export interface RepoIdCommandOptions {
  json?: boolean;
  /** Project root (tests). Default: cwd. */
  root?: string;
}

export interface RepoIdIo {
  isTerminal?: () => boolean;
  ask?: (question: string) => Promise<string>;
}

function terminalAsk(question: string): Promise<string> {
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  return new Promise((resolve) => rl.question(questionSafe(question), (a) => { rl.close(); resolve(a); }));
}

export async function repoIdCommand(action: string | undefined, options: RepoIdCommandOptions = {}, io: RepoIdIo = {}, target?: string): Promise<boolean> {
  const root = path.resolve(options.root ?? process.cwd());
  if (!fs.existsSync(path.join(root, '.paradigm'))) {
    error('This directory is not a Paradigm project (no .paradigm/ directory).');
    process.exitCode = 1;
    return false;
  }
  resetRepoIdCache();
  const s = repoIdStanding(root);
  if (action === undefined || action === 'show') {
    const registry = readRepoIdRegistry();
    const registered = Object.entries(registry?.ids ?? {}).map(([id, e]) => ({ id, paths: e.paths.map((p) => ({ path: p.path, via: p.via })) }));
    if (options.json) jsonOut({ supplied: s.supplied, state: s.state, key: repoIdSegment(root), path_id: s.pathId, other_paths: s.otherPaths, store_exists: s.storeExists === true, registered });
    else {
      kv('supplied id', s.supplied ?? '(none: the stores are keyed by this folder\'s path)');
      kv('state', s.state);
      kv('store key', repoIdSegment(root));
      if (s.state === 'unconfirmed' && s.storeExists) {
        out('Stores written under this id already exist on this machine and no folder is registered for it.');
        out('If they are this project\'s, a person runs at a terminal: paradigm repo-id confirm');
      } else if (s.state === 'unconfirmed') {
        out(`Already used by: ${s.otherPaths.join(', ')}`);
        out('If this folder is the same project, a person runs at a terminal: paradigm repo-id confirm');
      }
      // every folder registered on this machine, so a person can see what `forget` would remove
      if (registered.length > 0) {
        out('');
        out('Registered folders:');
        for (const r of registered) for (const p of r.paths) out(`  ${r.id}  ${p.path}  (${p.via})`);
        out('Remove one, at a terminal: paradigm repo-id forget <path>');
      }
    }
    return true;
  }
  if (action === 'forget') {
    const isTty = io.isTerminal ?? (() => Boolean(process.stdin.isTTY && process.stdout.isTTY));
    if (!target) {
      error('Say which folder: paradigm repo-id forget <path>');
      process.exitCode = 1;
      return false;
    }
    if (!isTty()) {
      error('paradigm repo-id forget is a person\'s ruling and runs only at a terminal. Nothing was changed.');
      process.exitCode = 1;
      return false;
    }
    const from = forgetRepoIdPath(target);
    if (from === null) {
      error('The registry in your home could not be read or written. Nothing was changed.');
      process.exitCode = 1;
      return false;
    }
    if (from.length === 0) warn(`${path.resolve(target)} is not registered for any id. Nothing was changed.`);
    else success(`Forgotten: ${path.resolve(target)} no longer uses ${from.join(', ')}. Its stores are keyed by its own path from now on.`);
    return true;
  }
  if (action !== 'confirm') {
    error(`Unknown action "${String(action).slice(0, 40)}". Use: paradigm repo-id, paradigm repo-id confirm, or paradigm repo-id forget <path>`);
    process.exitCode = 1;
    return false;
  }
  if (!s.supplied) {
    warn('This project supplies no id (.gnomon/project.yaml has no repoId). There is nothing to confirm.');
    return true;
  }
  if (s.state === 'registered') {
    success(`${s.supplied} is already registered for this folder.`);
    return true;
  }
  const isTerminal = io.isTerminal ?? (() => Boolean(process.stdin.isTTY && process.stdout.isTTY));
  if (!isTerminal()) {
    error('paradigm repo-id confirm is a person\'s ruling and runs only at a terminal. Nothing was changed.');
    process.exitCode = 1;
    return false;
  }
  out(`This folder (${s.realPath}) supplies the id ${s.supplied}.`);
  if (s.otherPaths.length > 0) out(`It is already used by: ${s.otherPaths.join(', ')}`);
  out('Confirming it lets this folder read and write the private lore and learning stores kept under that id.');
  const typed = (await (io.ask ?? terminalAsk)(`Type the id to confirm (${s.supplied}) > `)).trim();
  if (typed !== s.supplied) {
    warn('Not confirmed: what was typed is not the id. Nothing was changed.');
    process.exitCode = 1;
    return false;
  }
  if (!confirmRepoId(root)) {
    error('The registry in your home could not be written. Nothing was changed.');
    process.exitCode = 1;
    return false;
  }
  success(`Confirmed: ${s.supplied} for ${s.realPath}. Store key: ${repoIdSegment(root)}`);
  return true;
}
