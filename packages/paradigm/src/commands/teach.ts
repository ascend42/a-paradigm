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
import { outSafe as out, successSafe as success, warnSafe as warn, dimSafe as dim, json as jsonOut, termLine, termSafe, questionSafe } from '../utils/cli-output.js';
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

/** A body longer than this is not moved to the user home: a person is asked about what they were shown, and all of it. */
export const TEACH_BODY_MAX = 2000;

/** One repo notebook entry as `--home user` shows it: the exact file, so a yes moves that file and no other (M3). */
export interface TeachCandidate {
  agent: string; file: string; id: string; context: string; body: string;
  /** The entry as it was read for the showing: a yes writes THIS, and the file is not read again. */
  entry: Record<string, unknown>;
}

/**
 * The repo notebook entries `--home user` asks about, one by one: with no
 * ids, the inferred human-taught ones; with ids, every entry that has one of
 * them (the same id in two agent folders is two candidates, asked separately).
 */
export function teachCandidates(rootDir: string, ids?: string[]): TeachCandidate[] {
  const found: TeachCandidate[] = [];
  const wanted = ids && ids.length > 0 ? new Set(ids) : null;
  for (const { agent, file } of repoNotebookFiles(path.resolve(rootDir))) {
    try {
      const parsed = yaml.load(fs.readFileSync(file, 'utf8'));
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) continue;
      const entry = parsed as Entry;
      const id = typeof entry.id === 'string' ? entry.id : path.basename(file, path.extname(file));
      if (wanted ? !wanted.has(id) : !isHumanTaughtInferred(entry)) continue;
      found.push({ agent, file, id, context: String(entry.context ?? ''), body: String(entry.snippet ?? ''), entry: entry as Record<string, unknown> });
    } catch {
      continue;
    }
  }
  return found;
}

async function askAtTerminal(question: string): Promise<string> {
  const readline = await import('readline');
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  return new Promise((resolve) => rl.question(questionSafe(question), (answer) => { rl.close(); resolve(answer); }));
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
export function confirmTeachHome(rootDir: string, home: 'repo' | 'user', ids?: string[], env?: TeachEnv, opts: {
  /** The caller checked that a person is at a terminal: a note moved to the user home is marked as theirs (stampMine). */
  mine?: boolean;
  /** Act on exactly these files (the ones a person was shown and said yes to), whatever their ids: an id is never matched across agent folders (M3). */
  only?: ReadonlyArray<{ agent: string; file: string; entry?: Record<string, unknown> }>;
} = {}): TeachHomeChange[] {
  const root = path.resolve(rootDir);
  const wanted = ids && ids.length > 0 ? new Set(ids) : null;
  const only = opts.only ? new Map(opts.only.map((o) => [`${o.agent}\0${path.resolve(o.file)}`, o.entry])) : null;
  const changes: TeachHomeChange[] = [];
  for (const { agent, file } of repoNotebookFiles(root)) {
    if (only && !only.has(`${agent}\0${path.resolve(file)}`)) continue;
    let entry: Entry;
    // The entry a person was shown, when the caller holds it: the file is not read again after the yes,
    // so what is written is what was on the screen, whatever the repository's copy has become since (M3).
    const shown = only?.get(`${agent}\0${path.resolve(file)}`);
    if (shown) {
      entry = shown as Entry;
    } else {
      try {
        const parsed = yaml.load(fs.readFileSync(file, 'utf8'));
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) continue;
        entry = parsed as Entry;
      } catch {
        continue;
      }
    }
    const id = typeof entry.id === 'string' ? entry.id : path.basename(file, path.extname(file));
    if (!only && (wanted ? !wanted.has(id) : !isHumanTaughtInferred(entry))) continue;
    // A note moved to the user home is one a person read in full (M3): a longer body is refused, here too.
    if (home === 'user' && (String(entry.snippet ?? '').length > TEACH_BODY_MAX || String(entry.context ?? '').length > TEACH_BODY_MAX)) {
      changes.push({ id, agent, home, from: file, to: file, refused: `its body or its context is over 2,000 characters, more than is shown in full before a yes. Shorten it in the repository, or keep it there with --home repo` });
      continue;
    }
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
        writeStateFile(to, body, { root: rootDir, exclusive: true });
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
  const ids = options.ids;
  let only: Array<{ agent: string; file: string; entry: Record<string, unknown> }> | undefined;
  if (options.home === 'user') {
    // Every candidate is shown IN FULL and asked about, whether its id was typed or found: nothing
    // moves without a yes, and a yes moves the one file shown (its agent folder and file name).
    const print = io.print ?? out;
    const ask = io.ask ?? askAtTerminal;
    only = [];
    const tooLong: TeachCandidate[] = [];
    for (const c of teachCandidates(process.cwd(), ids)) {
      print('');
      print(`${termLine(c.agent, 80)}  ${termLine(c.id, 120)}`);
      if (c.body.length > TEACH_BODY_MAX || c.context.length > TEACH_BODY_MAX) {
        print(`  ${termLine(c.id, 120)} was not offered: its ${c.body.length > TEACH_BODY_MAX ? 'body' : 'context'} is over 2,000 characters, more than is shown in full before a yes. Shorten it in the repository, or keep it there with --home repo.`);
        tooLong.push(c);
        continue;
      }
      // The whole context, line by line (it was cut at 400 characters while the whole of it moved).
      print('  when:');
      for (const line of c.context.split(/\r?\n|\r/)) print(`    ${termLine(line, TEACH_BODY_MAX)}`);
      print('  body:');
      // The whole body, line by line, with nothing a terminal would act on (termSafe keeps line breaks out of a line).
      for (const line of c.body.split(/\r?\n|\r/)) print(`    ${termLine(line, TEACH_BODY_MAX)}`);
      // Every other field moves with the note: each is named, with its value (the trigger decides where the note is delivered).
      const others = Object.keys(c.entry).filter((k) => !['id', 'context', 'snippet'].includes(k));
      if (others.length > 0) {
        print('  also moves with it:');
        for (const k of others) print(`    ${termLine(k, 60)}: ${termLine(JSON.stringify(c.entry[k]) ?? '', TEACH_BODY_MAX)}`);
      }
      const answer = (await ask(termSafe(`Move ${termLine(c.id, 120)} (${termLine(c.agent, 80)}) to your home as your own note? [y/N] `))).trim().toLowerCase();
      if (answer === 'y' || answer === 'yes') only.push({ agent: c.agent, file: c.file, entry: c.entry });
    }
    if (only.length === 0) {
      if (options.json) jsonOut({ home: options.home, changes: [] });
      else success(tooLong.length > 0 ? 'nothing was moved' : ids?.length ? 'nothing was moved (no yes, or no matching repo notebook entries)' : 'nothing was moved');
      return tooLong.length === 0;
    }
  }
  const changes = confirmTeachHome(process.cwd(), options.home, ids, env, { mine: options.home === 'user', ...(only ? { only } : {}) });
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
    out(termSafe(`  ${teachConfirmationLine(c.agent, c.home, 'explicit')} (${c.id})`));
    if (c.from !== c.to) dim(termSafe(`    ${c.from} -> ${c.to}`));
  }
  for (const c of changes.filter((x) => x.refused)) warn(termSafe(`  ${c.id} was not moved: ${c.refused}.`));
  if (moved.length > 0) success(`${moved.length} lesson(s) now ${options.home}-home, home_source: explicit`);
  return moved.length === changes.length;
}
