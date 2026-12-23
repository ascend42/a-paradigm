/**
 * paradigm classroom rule <agent> <journalIds...> [--allow-refined --refined <text>] [--term <name>]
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
 * `--allow-refined` lets a reworded form be stored instead of the entry's own
 * text. It takes the refined text itself (`--refined "<text>"`), for exactly
 * one journal id: the text is printed before the question, the ruling records
 * its fingerprint, and the promotion stores a refined form only when it is
 * that text. Nobody rules on wording they were not shown.
 *
 * Symbol: #classroom-rule-command
 */

import * as readline from 'readline';
import { termLine, outSafe as out, successSafe as success, warnSafe as warn, errorSafe as fail, dimSafe as dim, questionSafe } from '../utils/cli-output.js';
import { loadJournalEntries } from '../../../paradigm-mcp/src/utils/journal-loader.js';
import { recordHumanRuling, recordRunRuling } from '../../../paradigm-mcp/src/utils/human-ruling.js';
import { isSafeScenarioId, loadScenario } from '../../../paradigm-mcp/src/utils/scenario-loader.js';

export interface ClassroomRuleOptions {
  agent: string;
  journalIds: string[];
  allowRefined?: boolean;
  /** The refined text to be stored instead of the entry's own; required with allowRefined. */
  refined?: string;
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
    rl.question(questionSafe(question), (answer) => {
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
  const refined = typeof options.refined === 'string' ? options.refined : '';
  if (options.allowRefined && !refined.trim()) {
    fail('--allow-refined needs the refined text: --refined "<the text to store>". A ruling covers wording you were shown, and nothing was recorded.');
    return false;
  }
  if (options.allowRefined && options.journalIds.length !== 1) {
    fail('--allow-refined rules on one refined text for one journal entry: name exactly one id. Nothing was recorded.');
    return false;
  }
  if (!options.allowRefined && refined.trim()) {
    fail('--refined is the text for --allow-refined; pass both. Nothing was recorded.');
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
    // The person rules on the text that will be stored, so it is shown before the question
    // (9.0, Loid I8). The ruling records its fingerprint, and the promotion stores a refined
    // form only when it is this text.
    out('--allow-refined: this text will be stored INSTEAD of the entry above:');
    out(`  ${refined.replace(/\s+/g, ' ').trim().slice(0, 1200)}`);
    out('');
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
      ...(options.allowRefined ? { refinedForm: refined } : {}),
      term: options.term,
    });
  }
  success(`Recorded ${n} ruling${n === 1 ? '' : 's'}. The class can now promote ${n === 1 ? 'it' : 'them'}.`);
  return true;
}

// ── paradigm classroom confirm-run ───────────────────────────────────

export interface ClassroomConfirmRunOptions {
  scenarioId: string;
  /** The notebook entry (or skill) the run probed. */
  entryId: string;
  result: string;
  term?: string;
}

/**
 * paradigm classroom confirm-run <scenarioId> <entryId> --result <held|broke> [--term <name>]
 *
 * A person's confirmation of one scenario run (#human-ruling, Loid I5). A
 * confirmed run is what marks a certification survived or overturns it, and
 * `paradigm_classroom` op `scenario_run` no longer takes its caller's
 * `human_confirmed: true` as that confirmation: it looks for the row this
 * command records. Terminal only, a typed `y` after the scenario and the
 * result are shown, no flag that skips the question. Returns true when the
 * confirmation was recorded. Sets no exit code itself.
 */
export async function classroomConfirmRunCommand(rootDir: string, options: ClassroomConfirmRunOptions, io: ClassroomRuleIo = {}): Promise<boolean> {
  const isTerminal = io.isTerminal ?? (() => Boolean(process.stdin.isTTY && process.stdout.isTTY));
  if (!isTerminal()) {
    fail('paradigm classroom confirm-run needs a terminal: confirming a run is a person\'s statement of what they saw, and nothing was recorded.');
    dim('Run it yourself in a terminal window. An agent cannot confirm its own run.');
    return false;
  }
  if (options.result !== 'held' && options.result !== 'broke') {
    fail('--result must be held (the learning held under the probe) or broke. Nothing was recorded.');
    return false;
  }
  if (!isSafeScenarioId(options.scenarioId)) {
    fail('The scenario id must match [A-Za-z0-9._-]+ and contain no "..". Nothing was recorded.');
    return false;
  }
  const scenario = await loadScenario(rootDir, options.scenarioId);
  if (!scenario || scenario.id !== options.scenarioId) {
    fail(`No scenario ${options.scenarioId} in this project. Nothing was recorded.`);
    return false;
  }
  const probe = (scenario.probes ?? []).find((p) => p.learning_ref === options.entryId);
  if (!probe) {
    fail(`Scenario ${options.scenarioId} has no probe for ${options.entryId}. Nothing was recorded.`);
    return false;
  }
  const line = (v: unknown, max: number): string => termLine(v, max);
  out('');
  out(`${scenario.id}  probes ${options.entryId} (learner: ${line(probe.agent, 80)})`);
  if ((scenario as { title?: unknown }).title) out(`  ${line((scenario as { title?: unknown }).title, 200)}`);
  out(`  result to confirm: ${options.result === 'held' ? 'HELD (the learning held under the probe)' : 'BROKE (the probe broke the learning)'}`);
  if (options.term) out(`  term: ${line(options.term, 80)}`);
  out(options.result === 'held'
    ? '  A confirmed held run can mark the entry\'s certification survived.'
    : '  A confirmed broke run overturns the entry\'s certification and proposes a revision in paradigm upkeep.');
  out('');
  const confirm = io.confirm ?? terminalConfirm;
  if (!(await confirm(`Did you see this run end as "${options.result}"? [y/N] `))) {
    dim('Nothing recorded.');
    return false;
  }
  try {
    recordRunRuling(rootDir, { scenarioId: options.scenarioId, entryId: options.entryId, result: options.result, term: options.term });
  } catch (err) {
    fail(`${(err as Error).message}. Nothing was recorded.`);
    return false;
  }
  success('Recorded. The class can now record this run as confirmed (paradigm_classroom op scenario_run).');
  return true;
}
