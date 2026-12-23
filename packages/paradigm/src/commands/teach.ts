/**
 * paradigm teach --home <repo|user> [entry-ids...] — confirm or flip the home
 * of taught lessons (scoped learning S3, TD-2026-10-28-820).
 *
 * The commit guard refuses a `human-taught` notebook entry whose home was only
 * inferred (`home_source: inferred`) in a public repository. This is the
 * human's answer:
 *   --home repo  the lesson belongs to the repo: stamp `home: repo` and
 *                `home_source: explicit`, so the commit passes;
 *   --home user  it is just yours: move the entry to your user notebooks
 *                (~/.paradigm/notebooks/<agent>/) with `home_source: explicit`,
 *                marked as a person's own note exactly as `paradigm notebook
 *                add --mine` marks one (stampMine: the founder provenance).
 *                Only at a terminal: a note in the user home is delivered in
 *                every project, first, and never goes quiet, so a pipe, a
 *                script or an agent's shell tool is refused and nothing moves.
 * With no ids, every inferred human-taught entry in the repo notebooks is
 * handled. For `--home user` that means each note is SHOWN (agent, id,
 * context, the first 200 characters of its body, terminal control characters
 * removed) and asked about one by one: nothing moves without a yes, and a
 * note read from the repository is marked as the person's own only when the
 * person typed its id or said yes to it (N7: a repository can ship a notebook
 * entry tagged human-taught, and it used to move unseen at founder standing).
 * Safe to run twice: an explicit entry is no longer selected.
 *
 * Symbol: #teach-command
 */

import * as fs from 'fs';
import * as path from 'path';
import * as yaml from 'js-yaml';
import { out, success, warn, dim, json as jsonOut, termLine } from '../utils/cli-output.js';
import { removeStateFile, writeStateFile } from '../../../paradigm-mcp/src/utils/safe-write.js';
import { pathFor, type LearningHome } from '../../../paradigm-mcp/src/utils/learning-stores.js';
import { isHumanTaughtInferred } from '../../../paradigm-mcp/src/utils/learning-commit-guard.js';
import { teachConfirmationLine } from '../../../paradigm-mcp/src/utils/teach-home.js';
import { validateTrigger, type TriggerEnv } from '../../../paradigm-mcp/src/utils/note-triggers.js';
import { listProjectFiles } from '../../../paradigm-mcp/src/utils/project-files.js';
import { atTerminal, stampMine } from './notebook/triggers.js';
import { aggregateFromDirectory, buildSymbolIndex } from '@a-company/premise-core';

export interface TeachHomeOptions {
  home: string;
  ids?: string[];
  json?: boolean;
}

export interface TeachHomeIo {
  /** Whether a person is at a terminal. Default: stdin and stdout are both TTYs. */
  isTerminal?: () => boolean;
  /** Ask one question and return the answer. Default: a line read from the terminal. */
  ask?: (question: string) => Promise<string>;
  /** Print one line of a note being shown. Default: stdout. */
  print?: (line: string) => void;
}

/** The inferred human-taught entries of the repo notebooks: what `--home user` with no ids asks about, one by one. */
export function teachCandidates(rootDir: string): Array<{ agent: string; id: string; context: string; body: string }> {
  const found: Array<{ agent: string; id: string; context: string; body: string }> = [];
  for (const { agent, file } of repoNotebookFiles(path.resolve(rootDir))) {
    try {
      const parsed = yaml.load(fs.readFileSync(file, 'utf8'));
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) continue;
      const entry = parsed as Entry;
      if (!isHumanTaughtInferred(entry)) continue;
      found.push({ agent, id: typeof entry.id === 'string' ? entry.id : path.basename(file, path.extname(file)), context: String(entry.context ?? ''), body: String(entry.snippet ?? '') });
    } catch {
      continue;
    }
  }
  return found;
}

async function askAtTerminal(question: string): Promise<string> {
  const readline = await import('readline');
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  return new Promise((resolve) => rl.question(question, (answer) => { rl.close(); resolve(answer); }));
}

export interface TeachHomeChange {
  id: string;
  agent: string;
  home: Extract<LearningHome, 'repo' | 'user'>;
  from: string;
  to: string;
  /** Set when the entry was NOT moved: why. The file stays where it was. */
  refused?: string;
}

/** What a trigger is checked against when a note moves to the user home (the validating writer's rule, #note-triggers). */
export type TeachEnv = Pick<TriggerEnv, 'index' | 'files'>;
const NO_SYMBOLS = { bySymbol: new Map() } as unknown as TriggerEnv['index'];

type Entry = Record<string, unknown>;

function* repoNotebookFiles(root: string): Generator<{ agent: string; file: string }> {
  const dir = path.join(root, '.paradigm', 'notebooks');
  let agents: fs.Dirent[];
  try {
    agents = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return;
  }
  for (const a of agents) {
    if (!a.isDirectory()) continue;
    let files: string[];
    try {
      files = fs.readdirSync(path.join(dir, a.name));
    } catch {
      continue;
    }
    for (const f of files) if (f.endsWith('.yaml') || f.endsWith('.yml')) yield { agent: a.name, file: path.join(dir, a.name, f) };
  }
}

/**
 * Confirm (`repo`) or flip (`user`) the home of repo notebook entries. Selects
 * the given ids, else every inferred human-taught entry. Returns the changes.
 */
export function confirmTeachHome(rootDir: string, home: 'repo' | 'user', ids?: string[], env?: TeachEnv, opts: { /** The caller checked that a person is at a terminal: a note moved to the user home is marked as theirs (stampMine). */ mine?: boolean } = {}): TeachHomeChange[] {
  const root = path.resolve(rootDir);
  const wanted = ids && ids.length > 0 ? new Set(ids) : null;
  const changes: TeachHomeChange[] = [];
  for (const { agent, file } of repoNotebookFiles(root)) {
    let entry: Entry;
    try {
      const parsed = yaml.load(fs.readFileSync(file, 'utf8'));
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) continue;
      entry = parsed as Entry;
    } catch {
      continue;
    }
    const id = typeof entry.id === 'string' ? entry.id : path.basename(file, path.extname(file));
    if (wanted ? !wanted.has(id) : !isHumanTaughtInferred(entry)) continue;
    const dated: Entry = { ...entry, home, home_source: 'explicit', updated: new Date().toISOString() };
    const next = home === 'user' && opts.mine ? stampMine(dated) : dated;
    const body = yaml.dump(next, { lineWidth: 120, noRefs: true, sortKeys: false });
    if (home === 'repo') {
      // in the repository: never through a symbolic link a clone brought (#safe-write)
      writeStateFile(file, body, { root });
      changes.push({ id, agent, home, from: file, to: file });
    } else {
      // A note in the user home is delivered in every project, so the move goes through the
      // validating writer's checks (review I7): the trigger is validated again FOR the user home
      // (a file glob must match here or be an extension class; a symbol must be in the index),
      // and a different note already at the target is never overwritten (`wx`).
      const to = path.join(pathFor('notebooks', 'user', root), agent, path.basename(file));
      const hasTrigger = entry.trigger !== undefined && entry.trigger !== null && !(Array.isArray(entry.trigger) && entry.trigger.length === 0);
      if (hasTrigger) {
        const report = validateTrigger(entry.trigger, { rootDir: root, index: env?.index ?? NO_SYMBOLS, files: env?.files ?? listProjectFiles(root).files, userHome: true });
        if (!report.ok) {
          const why = report.report.filter((r) => !r.ok).map((r) => `${r.kind}:${r.value} ${r.says}`).join('; ');
          changes.push({ id, agent, home, from: file, to: file, refused: `its trigger does not hold for a user-home note (${why}). Correct the trigger (paradigm upkeep) and run this again` });
          continue;
        }
      }
      try {
        writeStateFile(to, body, { exclusive: true });
      } catch (e) {
        if ((e as NodeJS.ErrnoException).code !== 'EEXIST') throw e;
        changes.push({ id, agent, home, from: file, to: file, refused: `a note is already at ${to}. It was not overwritten: remove or rename one of the two` });
        continue;
      }
      removeStateFile(file, { root });
      changes.push({ id, agent, home, from: file, to });
    }
  }
  return changes;
}

export async function teachHomeCommand(options: TeachHomeOptions, io: TeachHomeIo = {}): Promise<boolean> {
  if (options.home !== 'repo' && options.home !== 'user') {
    warn('--home must be repo or user');
    return false;
  }
  if (options.home === 'user' && !(io.isTerminal ?? atTerminal)()) {
    const message = 'paradigm teach --home user needs a terminal: it moves a note to your home as your own, and nothing was moved.';
    if (options.json) jsonOut({ home: options.home, refused: message, changes: [] });
    else {
      warn(message);
      dim('Run it yourself in a terminal window. `--home repo` works anywhere.');
    }
    return false;
  }
  let env: TeachEnv | undefined;
  if (options.home === 'user') {
    try {
      const root = path.resolve(process.cwd());
      env = { index: buildSymbolIndex(await aggregateFromDirectory(root)) as unknown as TeachEnv['index'], files: listProjectFiles(root).files };
    } catch {
      // no index: a symbol trigger cannot be checked and such a note is not moved
    }
  }
  let ids = options.ids;
  if (options.home === 'user' && !(ids && ids.length > 0)) {
    // No ids: every candidate is shown and asked about. Nothing moves without a yes.
    const print = io.print ?? out;
    const ask = io.ask ?? askAtTerminal;
    const yes: string[] = [];
    for (const c of teachCandidates(process.cwd())) {
      print('');
      print(`${termLine(c.agent, 80)}  ${termLine(c.id, 120)}`);
      print(`  when: ${termLine(c.context, 200)}`);
      print(`  body: ${termLine(c.body, 200)}`);
      const answer = (await ask(`Move ${termLine(c.id, 120)} to your home as your own note? [y/N] `)).trim().toLowerCase();
      if (answer === 'y' || answer === 'yes') yes.push(c.id);
    }
    if (yes.length === 0) {
      if (options.json) jsonOut({ home: options.home, changes: [] });
      else success('nothing was moved');
      return true;
    }
    ids = yes;
  }
  const changes = confirmTeachHome(process.cwd(), options.home, ids, env, { mine: options.home === 'user' });
  if (options.json) {
    jsonOut({ home: options.home, changes });
    return true;
  }
  if (changes.length === 0) {
    success(options.ids?.length ? 'no matching repo notebook entries' : 'no inferred human-taught lessons to confirm');
    return true;
  }
  const moved = changes.filter((c) => !c.refused);
  for (const c of moved) {
    out(`  ${teachConfirmationLine(c.agent, c.home, 'explicit')} (${c.id})`);
    if (c.from !== c.to) dim(`    ${c.from} -> ${c.to}`);
  }
  for (const c of changes.filter((x) => x.refused)) warn(`  ${c.id} was not moved: ${c.refused}.`);
  if (moved.length > 0) success(`${moved.length} lesson(s) now ${options.home}-home, home_source: explicit`);
  return moved.length === changes.length;
}
