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
import { confirmRepoId, repoIdSegment, repoIdStanding, resetRepoIdCache } from '../../../paradigm-mcp/src/utils/repo-id.js';
import { error, json as jsonOut, kv, out, success, warn } from '../utils/cli-output.js';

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
  return new Promise((resolve) => rl.question(question, (a) => { rl.close(); resolve(a); }));
}

export async function repoIdCommand(action: string | undefined, options: RepoIdCommandOptions = {}, io: RepoIdIo = {}): Promise<boolean> {
  const root = path.resolve(options.root ?? process.cwd());
  if (!fs.existsSync(path.join(root, '.paradigm'))) {
    error('This directory is not a Paradigm project (no .paradigm/ directory).');
    process.exitCode = 1;
    return false;
  }
  resetRepoIdCache();
  const s = repoIdStanding(root);
  if (action === undefined || action === 'show') {
    if (options.json) jsonOut({ supplied: s.supplied, state: s.state, key: repoIdSegment(root), path_id: s.pathId, other_paths: s.otherPaths });
    else {
      kv('supplied id', s.supplied ?? '(none: the stores are keyed by this folder\'s path)');
      kv('state', s.state);
      kv('store key', repoIdSegment(root));
      if (s.state === 'unconfirmed') {
        out(`Already used by: ${s.otherPaths.join(', ')}`);
        out('If this folder is the same project, a person runs at a terminal: paradigm repo-id confirm');
      }
    }
    return true;
  }
  if (action !== 'confirm') {
    error(`Unknown action "${String(action).slice(0, 40)}". Use: paradigm repo-id, or paradigm repo-id confirm`);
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
