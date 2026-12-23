/**
 * paradigm internal note-start [--input <file>] [--root <dir>]
 *
 * The hook verb behind the SubagentStart entry (`paradigm-team-gate.sh notes`,
 * #note-index). It reads the hook's stdin object (`agent_id`, `agent_type`;
 * the event carries no task), runs the work-situation detectors on the
 * working tree, and answers ONE line: the hook object whose
 * `additionalContext` is the agent type's notes whose medium or situation
 * trigger matches, each with its pre-printed receipt line. Or nothing: the
 * main thread, a type that is not on the roster, nothing detected, every
 * matching note quiet or already delivered to this run.
 *
 * The shell calls it only for an agent type that has start candidates in the
 * compiled index, and prints the line only in exactly that shape.
 * Writes the run's delivery log and one note-deliveries row (machine home).
 * Exit 0 always but for unreadable input (1).
 *
 * Symbol: #note-index
 */

import * as fs from 'fs';
import * as path from 'path';
import { buildStartNotes } from '../../../../paradigm-mcp/src/utils/note-index.js';

export interface NoteStartOptions {
  root?: string;
  /** A file holding the hook's stdin object. Default: stdin. */
  input?: string;
}

const INPUT_MAX_BYTES = 1024 * 1024;

export async function noteStartCommand(options: NoteStartOptions = {}): Promise<void> {
  try {
    if (process.env.PARADIGM_NOTES === 'off') return;
    const root = path.resolve(options.root ?? process.cwd());
    if (!fs.existsSync(path.join(root, '.paradigm'))) return;
    if (options.input && fs.statSync(options.input).size > INPUT_MAX_BYTES) throw new Error('input too large');
    const payload = JSON.parse(fs.readFileSync(options.input ?? 0, 'utf8')) as unknown;
    const start = buildStartNotes(root, payload);
    if (start) process.stdout.write(start.output + '\n');
  } catch {
    process.exitCode = 1;
  }
}
