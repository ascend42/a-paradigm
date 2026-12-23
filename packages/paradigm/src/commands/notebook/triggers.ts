/**
 * paradigm notebook add <agent> --context <line> --snippet <text> [--trigger <kind:value>]...
 * paradigm notebook triggers --propose [--agent <id>]... [--json]
 *
 * `add` writes a note through the one validating writer (#note-triggers), the
 * same function `paradigm_notebook_add` calls. With a trigger, every item is
 * checked against this repository; the command prints what each matched, and
 * a trigger that matches nothing is refused with nothing written.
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
  writeNote,
  type WriteNoteEnv,
} from '../../../../paradigm-mcp/src/utils/note-triggers.js';
import { listProjectFiles } from '../../../../paradigm-mcp/src/utils/project-files.js';
import { dim, error, header, json as jsonOut, out, success } from '../../utils/cli-output.js';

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
  json?: boolean;
  root?: string;
}

/** Returns true when the note was written. Sets the exit code on a refusal. */
export async function notebookAddCommand(agent: string, options: NotebookAddOptions = {}): Promise<boolean> {
  const root = path.resolve(options.root ?? process.cwd());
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
  const scope = options.global ? 'global' : 'project';
  try {
    const result = writeNote({
      agentId: agent,
      context: options.context,
      snippet,
      concepts: options.concept ?? [],
      tags: options.tag ?? [],
      scope,
      ...(options.trigger && options.trigger.length > 0 ? { trigger: options.trigger } : {}),
    }, await noteEnv(root));
    if (options.json) jsonOut({ written: true, id: result.entry.id, filePath: result.filePath, trigger: result.lines });
    else {
      for (const line of result.lines) out(line);
      success(`Wrote ${result.entry.id} (${result.filePath}).`);
      if (result.trigger) dim('It is handed over after the next `paradigm reindex` compiles the note index.');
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
