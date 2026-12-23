/**
 * paradigm notebook add <agent> --context <line> --snippet <text> [--trigger <kind:value>]...
 * paradigm notebook triggers --propose [--agent <id>]... [--json]
 *
 * `add` writes a note through the one validating writer (#note-triggers), the
 * same function `paradigm_notebook_add` calls. With a trigger, every item is
 * checked against this repository; the command prints what each matched, and
 * a trigger that matches nothing is refused with nothing written.
 *
 * `add --mine` is a person's own note (Loid's 9.0 review, B2). It runs only
 * at a terminal, writes only to the user home, and stamps the provenance
 * `source: founder`, which is what #notebook-rank reads as the founder tier:
 * delivered first, and never made quiet by agents answering `na`. No MCP
 * tool takes this path, so an agent cannot mint the tier for its own note.
 *
 * `trigger <agent> <id> --trigger <kind:value>` gives an EXISTING note a
 * trigger (Loid's 9.0 review, B3): the same validation, through reviseNote.
 * It prints what each item matched and refuses what matches nothing, leaving
 * the file as it was. `--context` replaces the context line in the same
 * write, for a note whose context is longer than a triggered note may carry.
 *
 * `triggers --propose` is a dry run: for the notes of the roster agents that
 * have no trigger, it reports the trigger that could be derived from the
 * note's own words (a path or symbol it names that resolves here, else a
 * medium from its technology words). It prints ids and triggers, never a
 * note's text, and writes nothing. Applying the result is a `paradigm
 * migrate` step.
 *
 * Symbol: #note-triggers
 */

import * as fs from 'fs';
import * as path from 'path';
import { aggregateFromDirectory, buildSymbolIndex } from '@a-company/premise-core';
import {
  DEFAULT_ROSTER,
  formatTriggerItem,
  NoteWriteError,
  proposeTriggers,
  reviseNote,
  validateTrigger,
  writeNote,
  type WriteNoteEnv,
} from '../../../../paradigm-mcp/src/utils/note-triggers.js';
import { proposeNoteStanding } from '../../../../paradigm-mcp/src/utils/upkeep.js';
import { listProjectFiles } from '../../../../paradigm-mcp/src/utils/project-files.js';
import { dimSafe as dim, errorSafe as error, headerSafe as header, json as jsonOut, outSafe as out, successSafe as success, warnSafe as warn } from '../../utils/cli-output.js';

/** The repository as the writer checks a trigger against it: the file list and the symbol index, read fresh. */
export async function noteEnv(root: string): Promise<WriteNoteEnv> {
  const aggregation = await aggregateFromDirectory(root);
  return { rootDir: root, index: buildSymbolIndex(aggregation), files: listProjectFiles(root).files };
}

export interface NotebookAddOptions {
  context?: string;
  snippet?: string;
  snippetFile?: string;
  trigger?: string[];
  concept?: string[];
  tag?: string[];
  /** Write to the user home (~/.paradigm/notebooks) instead of the repository. */
  global?: boolean;
  /** A person's own note: terminal only, user home only, founder tier. */
  mine?: boolean;
  json?: boolean;
  root?: string;
}

export interface NotebookAddIo {
  /** Whether a person is at a terminal. Default: stdin and stdout are both TTYs. */
  isTerminal?: () => boolean;
}

/** The provenance `--mine` stamps: exactly what provenanceTier (#notebook-rank) reads as founder, for a file in the user home. */
export const MINE_PROVENANCE = Object.freeze({ source: 'founder', createdBy: 'person' });

/**
 * Mark a note as a person's own: the founder provenance and the `human-taught`
 * tag. The ONE function that does it, for `paradigm notebook add --mine` and
 * for `paradigm teach --home user`; both call it only after checking that a
 * person is at a terminal, and only for a note going to the user home.
 */
export function stampMine<T extends { tags?: unknown; provenance?: unknown }>(note: T): T & { tags: string[]; provenance: { source: 'founder'; createdBy: 'person' } } {
  const tags = Array.isArray(note.tags) ? note.tags.map(String) : [];
  return { ...note, tags: tags.includes('human-taught') ? tags : [...tags, 'human-taught'], provenance: { source: 'founder', createdBy: 'person' } };
}

/** True when a person is at a terminal: stdin and stdout are both TTYs. */
export const atTerminal = (): boolean => Boolean(process.stdin.isTTY && process.stdout.isTTY);

/** Returns true when the note was written. Sets the exit code on a refusal. */
export async function notebookAddCommand(agent: string, options: NotebookAddOptions = {}, io: NotebookAddIo = {}): Promise<boolean> {
  const root = path.resolve(options.root ?? process.cwd());
  const isTerminal = io.isTerminal ?? atTerminal;
  const person = isTerminal();
  if (options.mine) {
    if (!person) {
      error('paradigm notebook add --mine needs a terminal: it marks a note as a person\'s own, and nothing was written.');
      dim('Run it yourself in a terminal window. An agent cannot write a person\'s own note.');
      process.exitCode = 1;
      return false;
    }
  }
  let snippet = options.snippet ?? '';
  if (options.snippetFile) {
    try {
      snippet = fs.readFileSync(options.snippetFile, 'utf8');
    } catch {
      error(`Cannot read ${options.snippetFile}.`);
      process.exitCode = 1;
      return false;
    }
  }
  if (!options.context || !snippet.trim()) {
    error('A note needs --context (when it applies, one line) and --snippet or --snippet-file (what to do).');
    process.exitCode = 1;
    return false;
  }
  // A person's own note lives in the user home only: a file in the repository can be written by anyone who can merge.
  const scope = options.global || options.mine ? 'global' : 'project';
  const tags = options.tag ?? [];
  const askedTrigger = Boolean(options.trigger && options.trigger.length > 0);
  // WHO MAY GIVE A NOTE STANDING: the rule of the MCP tool (paradigm-mcp tools/notebooks.ts,
  // review H6), for this command run away from a terminal (a pipe, a script, an agent's shell
  // tool). A trigger (delivery to agents) or the user home (every project) is not granted
  // there: the note is stored UNTRIGGERED in the PROJECT and one proposal is queued for a
  // person to rule on in `paradigm upkeep`. The trigger is still checked, so a proposal never
  // carries one that matches nothing.
  if (!person && (askedTrigger || scope === 'global')) return heldAdd(agent, { ...options, snippet }, root, scope);
  try {
    const base = { context: options.context, snippet, concepts: options.concept ?? [], tags };
    const result = writeNote({
      agentId: agent,
      ...(options.mine ? stampMine(base) : base),
      scope,
      ...(askedTrigger ? { trigger: options.trigger } : {}),
    }, await noteEnv(root));
    if (options.json) jsonOut({ written: true, id: result.entry.id, filePath: result.filePath, trigger: result.lines });
    else {
      for (const line of result.lines) out(line);
      success(`Wrote ${result.entry.id} (${result.filePath}).`);
      if (options.mine) dim('Your own note: delivered first, and agents answering `na` never make it quiet.');
      if (result.trigger && (DEFAULT_ROSTER as readonly string[]).includes(agent)) dim('It is handed over after the next `paradigm reindex` compiles the note index.');
    }
    return true;
  } catch (err) {
    if (!(err instanceof NoteWriteError)) throw err;
    if (options.json) jsonOut({ written: false, error: err.message, trigger: err.lines });
    else {
      for (const line of err.lines) out(line);
      error(`Not written: ${err.message}.`);
    }
    process.exitCode = 1;
    return false;
  }
}

export interface NotebookTriggerOptions {
  trigger?: string[];
  context?: string;
  json?: boolean;
  root?: string;
}

/** Give an existing note a trigger. Returns true when the note was changed. Sets the exit code on a refusal. */
export async function notebookTriggerCommand(agent: string, id: string, options: NotebookTriggerOptions = {}, io: NotebookAddIo = {}): Promise<boolean> {
  const root = path.resolve(options.root ?? process.cwd());
  if (!options.trigger || options.trigger.length === 0) {
    error('Say when the note applies: --trigger file:<glob>, symbol:<#name>, medium:<name> or situation:<id> (repeat for more).');
    process.exitCode = 1;
    return false;
  }
  // A trigger is what gets a note delivered to agents: a person grants it. Away from a terminal (a pipe, a script,
  // an agent's shell) the note is left as it is and the request is queued, as `notebook add` holds one.
  if (!(io.isTerminal ?? atTerminal)()) {
    let proposal: string | null = null;
    try {
      proposal = proposeNoteStanding(root, { agent, note: id, scope: 'project', trigger: options.trigger.map(String), from: 'cli-trigger' }).id;
    } catch {
      /* said below */
    }
    const notice = `paradigm notebook trigger needs a terminal: a trigger is what delivers a note to agents, and ${id} was not changed. ` +
      (proposal ? `The request is queued (${proposal}): a person rules on it with \`paradigm upkeep\`.` : 'The request could not be queued; run this in a terminal window.');
    if (options.json) jsonOut({ changed: false, held: true, proposal, notice });
    else warn(notice);
    return false;
  }
  try {
    const result = reviseNote(agent, id, {
      trigger: options.trigger,
      ...(typeof options.context === 'string' ? { context: options.context } : {}),
    }, await noteEnv(root));
    if (options.json) jsonOut({ changed: true, id: result.entry.id, filePath: result.filePath, trigger: result.lines });
    else {
      for (const line of result.lines) out(line);
      success(`${result.entry.id} now has a trigger (${result.filePath}).`);
      if ((DEFAULT_ROSTER as readonly string[]).includes(agent)) dim('It is handed over after the next `paradigm reindex` compiles the note index.');
      else dim(`Not handed over: only ${DEFAULT_ROSTER.join(', ')} receive notes in 9.0.`);
    }
    return true;
  } catch (err) {
    if (!(err instanceof NoteWriteError)) throw err;
    if (options.json) jsonOut({ changed: false, error: err.message, trigger: err.lines });
    else {
      for (const line of err.lines) out(line);
      error(`Not changed: ${err.message}.`);
    }
    process.exitCode = 1;
    return false;
  }
}

export interface NotebookTriggersOptions {
  propose?: boolean;
  agent?: string[];
  json?: boolean;
  root?: string;
}

export async function notebookTriggersCommand(options: NotebookTriggersOptions = {}): Promise<void> {
  if (!options.propose) {
    error('Say what to do: `paradigm notebook triggers --propose` reports the triggers that could be derived. It writes nothing.');
    process.exitCode = 1;
    return;
  }
  const root = path.resolve(options.root ?? process.cwd());
  const agents = options.agent && options.agent.length > 0 ? options.agent : [...DEFAULT_ROSTER];
  const report = proposeTriggers(await noteEnv(root), { agents });
  if (options.json) {
    jsonOut(report);
    return;
  }
  header('Triggers that could be derived (dry run: nothing is written)');
  out(`Agents: ${report.agents.join(', ')}`);
  out(`${report.read} notes read; ${report.alreadyTriggered} already have a trigger; ${report.skipped} external or retired.`);
  out(`${report.proposals.length} could get one (file ${report.byKind.file}, symbol ${report.byKind.symbol}, medium ${report.byKind.medium}); ${report.none} stay untriggered.`);
  let agent = '';
  for (const p of report.proposals) {
    if (p.agent !== agent) {
      agent = p.agent;
      out('');
      out(agent);
    }
    out(`  ${p.id}  [${p.home}]  ${p.propose.map(formatTriggerItem).join(', ')}  (from a ${p.by})`);
  }
  out('');
  dim('Each proposed trigger would be written with trigger_derived: true. A derived note goes quiet after two `na` answers.');
  dim('A note with no proposal is left untriggered: found by search, never pushed. No trigger is invented.');
}

/** `notebook add` away from a terminal with a trigger or the user home asked for: stored untriggered in the project, one proposal queued. */
async function heldAdd(agent: string, options: NotebookAddOptions & { snippet: string }, root: string, scope: 'global' | 'project'): Promise<boolean> {
  const env = await noteEnv(root);
  const askedTrigger = Boolean(options.trigger && options.trigger.length > 0);
  const refuse = (message: string, lines: string[]): boolean => {
    if (options.json) jsonOut({ written: false, error: message, trigger: lines });
    else {
      for (const line of lines) out(line);
      error(`Not written: ${message}.`);
    }
    process.exitCode = 1;
    return false;
  };
  let proposed: string[] = [];
  let triggerLines: string[] = [];
  if (askedTrigger) {
    const report = validateTrigger(options.trigger, { ...env, userHome: scope === 'global' });
    triggerLines = report.report.map((r) => `${r.ok ? 'ok     ' : 'refused'} ${r.kind}:${r.value}  ${r.says}`);
    if (!report.ok) return refuse('the note was not written', triggerLines);
    proposed = report.report.map((r) => `${r.kind}:${r.value}`);
  }
  let result: ReturnType<typeof writeNote>;
  try {
    result = writeNote({ agentId: agent, context: options.context ?? '', snippet: options.snippet, concepts: options.concept ?? [], tags: options.tag ?? [], scope: 'project' }, env);
  } catch (err) {
    if (!(err instanceof NoteWriteError)) throw err;
    return refuse(err.message, err.lines);
  }
  let proposal: string | null = null;
  try {
    proposal = proposeNoteStanding(root, { agent, note: result.entry.id, scope, trigger: proposed, from: 'cli-add' }).id;
  } catch {
    /* said below */
  }
  const asked = [scope === 'global' ? 'the user home (every project)' : null, askedTrigger ? 'a trigger (delivery to agents)' : null].filter(Boolean).join(' and ');
  const notice = `You asked for ${asked}, and this command was not run at a terminal, so that was not granted: the note was stored in this project with NO trigger. It is found by search and is not delivered to any agent. ` +
    (proposal
      ? `Proposal ${proposal} is queued. A person accepts or dismisses it at a terminal: paradigm upkeep`
      : 'The proposal could not be queued. A person can run this command again at a terminal.');
  if (options.json) {
    jsonOut({ written: true, held: true, id: result.entry.id, filePath: result.filePath, scope: 'project', asked: { scope, trigger: proposed }, trigger: [...triggerLines, 'untriggered: the note is found by search and is never pushed.'], notice, ...(proposal ? { proposal } : {}) });
  } else {
    for (const line of triggerLines) out(line);
    success(`Wrote ${result.entry.id} (${result.filePath}), untriggered, in this project.`);
    out(notice);
  }
  return true;
}
