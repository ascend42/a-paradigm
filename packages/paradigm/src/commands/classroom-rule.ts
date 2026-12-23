/**
 * paradigm classroom rule <agent> <journalIds...> [--allow-refined] [--term <name>]
 *
 * Records the human ruling `paradigm_classroom` op `promote` needs
 * (#human-ruling, 9.0 slice 1.7). The promote op refuses a journal entry
 * nobody ruled on; this command is the only writer of a ruling.
 *
 * It runs only at a terminal (stdin and stdout are TTYs) and asks for a typed
 * `y` after printing each entry, so a process with no terminal (an agent's
 * shell tool, a hook, a pipe) cannot record one. There is no flag that skips
 * the question.
 *
 * Symbol: #classroom-rule-command
 */

import * as readline from 'readline';
import { out, success, warn, error as fail, dim } from '../utils/cli-output.js';
import { loadJournalEntries } from '../../../paradigm-mcp/src/utils/journal-loader.js';
import { recordHumanRuling } from '../../../paradigm-mcp/src/utils/human-ruling.js';

export interface ClassroomRuleOptions {
  agent: string;
  journalIds: string[];
  allowRefined?: boolean;
  term?: string;
}

export interface ClassroomRuleIo {
  /** Whether a person is at a terminal. Default: stdin and stdout are both TTYs. */
  isTerminal?: () => boolean;
  /** Ask the yes/no question. Default: a readline prompt on the terminal. */
  confirm?: (question: string) => Promise<boolean>;
}

function terminalConfirm(question: string): Promise<boolean> {
  return new Promise((resolve) => {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
    rl.question(question, (answer) => {
      rl.close();
      resolve(/^y(es)?$/i.test(answer.trim()));
    });
  });
}

/** Returns true when at least one ruling was recorded. Sets no exit code itself. */
export async function classroomRuleCommand(
  rootDir: string,
  options: ClassroomRuleOptions,
  io: ClassroomRuleIo = {},
): Promise<boolean> {
  const isTerminal = io.isTerminal ?? (() => Boolean(process.stdin.isTTY && process.stdout.isTTY));
  if (!isTerminal()) {
    fail('paradigm classroom rule needs a terminal: a ruling is a person\'s decision, and nothing was recorded.');
    dim('Run it yourself in a terminal window. An agent cannot record a ruling.');
    return false;
  }
  if (options.journalIds.length === 0) {
    fail('Name at least one journal entry id.');
    return false;
  }

  const journal = loadJournalEntries(options.agent, { limit: 500 });
  const found = [];
  for (const id of options.journalIds) {
    const entry = journal.find((j) => j.id === id);
    if (!entry) {
      warn(`${options.agent} has no journal entry ${id}; skipped.`);
      continue;
    }
    if (entry.promoted_to_notebook) {
      warn(`${id} is already promoted (${entry.promoted_to_notebook}); skipped.`);
      continue;
    }
    found.push(entry);
  }
  if (found.length === 0) return false;

  out('');
  for (const entry of found) {
    out(`${entry.id}  [${entry.trigger}]`);
    out(`  ${String(entry.insight).replace(/\s+/g, ' ').slice(0, 400)}`);
    if (entry.pattern) {
      out(`  when: ${String(entry.pattern.applies_when).replace(/\s+/g, ' ').slice(0, 200)}`);
      out(`  do:   ${String(entry.pattern.correct_approach).replace(/\s+/g, ' ').slice(0, 300)}`);
    }
    out('');
  }
  if (options.allowRefined) {
    warn('--allow-refined: the agent may store a reworded form of each entry instead of the text above.');
  }

  const confirm = io.confirm ?? terminalConfirm;
  const n = found.length;
  const yes = await confirm(`Rule "promote" for ${n} ${n === 1 ? 'entry' : 'entries'} of ${options.agent}? [y/N] `);
  if (!yes) {
    dim('Nothing recorded.');
    return false;
  }
  for (const entry of found) {
    recordHumanRuling(rootDir, {
      agent: options.agent,
      journalId: entry.id,
      allowRefined: options.allowRefined,
      term: options.term,
    });
  }
  success(`Recorded ${n} ruling${n === 1 ? '' : 's'}. The class can now promote ${n === 1 ? 'it' : 'them'}.`);
  return true;
}
