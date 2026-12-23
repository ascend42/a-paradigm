/**
 * paradigm situation list [--assumed] [--json]
 * paradigm situation confirm <$flow|#component>/<case-id> --ref <what confirms it> [--real-case]
 *
 * `list` prints every situation the project's flows and components record,
 * with where each expectation came from. It reads only (#command-policy).
 *
 * `confirm` is a person's command. It sets one situation's source to
 * `confirmed` (the person's own words, quoted in `--ref`) or, with
 * `--real-case`, to `real-case` (`--ref` names the record, task or incident).
 * It rules only at a terminal: stdin and stdout must both be TTYs. A process
 * with no terminal (an agent's shell tool, a hook, a pipe) is refused and
 * nothing is written. It shows the situation, asks once, writes the two keys
 * through the validating writer (#situation-confirm), records the ruling in
 * `.paradigm/events/situation-rulings.jsonl`, and prints which checks now
 * verify. No flag skips the question.
 *
 * Symbol: #situation-command
 */

import * as path from 'path';
import * as readline from 'readline';
import { confirmSituation, listSituations, parseSituationTarget, SITUATION_RULINGS_FILE } from '../../../../paradigm-mcp/src/utils/situation-confirm.js';
import { dimSafe as dim, errorSafe as fail, headerSafe as header, json as jsonOut, outSafe as out, successSafe as success, questionSafe } from '../../utils/cli-output.js';

export interface SituationListOptions {
  assumed?: boolean;
  json?: boolean;
  root?: string;
}

export interface SituationConfirmOptions {
  ref?: string;
  realCase?: boolean;
  root?: string;
}

export interface SituationIo {
  /** Whether a person is at a terminal. Default: stdin and stdout are both TTYs. */
  isTerminal?: () => boolean;
  /** Ask one question and return the typed line. Default: a readline prompt. */
  ask?: (question: string) => Promise<string>;
}

function terminalAsk(question: string): Promise<string> {
  return new Promise((resolve) => {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
    rl.question(questionSafe(question), (answer) => {
      rl.close();
      resolve(answer);
    });
  });
}

export async function situationListCommand(options: SituationListOptions = {}): Promise<void> {
  const root = path.resolve(options.root ?? process.cwd());
  const list = await listSituations(root);
  const shown = options.assumed ? list.situations.filter((s) => s.source === 'assumed') : list.situations;
  if (options.json) {
    jsonOut({ counts: list.counts, situations: shown, ignored: list.ignored });
    return;
  }
  header(options.assumed ? 'Situations with an assumed expectation' : 'Situations');
  out(`${list.counts.total} recorded: ${list.counts.confirmed} confirmed, ${list.counts.realCase} real-case, ${list.counts.assumed} assumed`);
  for (const s of shown) {
    out('');
    out(`${s.target}  [${s.source}]${s.ref ? `  ${s.ref}` : ''}`);
    out(`  when:   ${s.when}`);
    for (const e of s.expect) out(`  expect: (${e.medium}) ${e.text}`);
    dim(`  ${s.purposeFile}`);
  }
  if (list.ignored.length > 0) {
    out('');
    out(`${list.ignored.length} value${list.ignored.length === 1 ? '' : 's'} a reader skipped or read as assumed:`);
    for (const i of list.ignored) out(`  ${i.symbol}  ${i.text}  (${i.purposeFile})`);
  }
  if (list.counts.assumed > 0) {
    out('');
    dim('A person confirms one at a terminal: paradigm situation confirm <symbol>/<case-id> --ref "<what confirms it>"');
  }
}

/** Returns true when a ruling was written. Sets the exit code when refused. */
export async function situationConfirmCommand(target: string, options: SituationConfirmOptions = {}, io: SituationIo = {}): Promise<boolean> {
  const refuse = (line: string, hint?: string): boolean => {
    fail(line);
    if (hint) dim(hint);
    process.exitCode = 1;
    return false;
  };
  const isTerminal = io.isTerminal ?? (() => Boolean(process.stdin.isTTY && process.stdout.isTTY));
  if (!isTerminal()) {
    return refuse(
      "paradigm situation confirm needs a terminal: saying an expectation is right is a person's decision, and nothing was written.",
      'Run it yourself in a terminal window. `paradigm situation list --assumed` shows what waits.',
    );
  }
  const root = path.resolve(options.root ?? process.cwd());
  const parsed = parseSituationTarget(target);
  if (!parsed) return refuse('Name the situation as $flow/case-id or #component/case-id. Nothing was written.');
  const ref = typeof options.ref === 'string' ? options.ref.trim() : '';
  if (!ref) return refuse('--ref is needed: the words that confirm it, or the record, task or incident it came from. Nothing was written.');

  const list = await listSituations(root);
  const row = list.situations.find((s) => s.symbol === parsed.symbol && s.id === parsed.id);
  if (!row) {
    const known = list.situations.filter((s) => s.symbol === parsed.symbol).map((s) => s.id);
    return refuse(
      `${parsed.symbol} has no situation ${parsed.id}. Nothing was written.`,
      known.length > 0 ? `It has: ${known.join(', ')}` : '`paradigm situation list` shows every recorded situation.',
    );
  }
  const to = options.realCase ? 'real-case' : 'confirmed';
  header(row.target);
  out(`  when:   ${row.when}`);
  for (const e of row.expect) out(`  expect: (${e.medium}) ${e.text}`);
  out(`  source: ${row.source}${row.ref ? ` (${row.ref})` : ''}  ->  ${to} (${ref})`);
  const answer = (await (io.ask ?? terminalAsk)(`Is this what should happen? Set it to ${to}? [y/N] > `)).trim().toLowerCase();
  if (answer !== 'y' && answer !== 'yes') {
    out('Left as it was. Nothing was written.');
    return false;
  }

  const result = await confirmSituation(root, target, { ref, realCase: options.realCase });
  if (!result.ok) return refuse(result.error);
  if (result.unchanged) {
    // The file already said so (an agent or an earlier version wrote the word). What counts is the ruling, and that is now on record (#situation-rulings).
    out(`${result.target} already reads ${result.to} with that ref, so the file was not changed. Your ruling is recorded in your home: the map now counts it as ${result.to}.`);
  } else {
    success(`${result.target}: ${result.from} -> ${result.to}, in ${result.purposeFile}`);
    dim(`Recorded in ${SITUATION_RULINGS_FILE}`);
  }
  const { tagged, handlerOnly } = result.checks;
  if (tagged.length === 0 && handlerOnly.length === 0) {
    out('No check is tagged to this situation yet, so nothing verifies it.');
    dim(`Tag one: // @covers ${parsed.symbol}:${parsed.id}`);
  } else {
    if (tagged.length > 0) {
      out(`${tagged.length} check${tagged.length === 1 ? '' : 's'} now verif${tagged.length === 1 ? 'ies' : 'y'}:`);
      for (const f of tagged) out(`  ${f}`);
    }
    if (handlerOnly.length > 0) {
      out(`${handlerOnly.length} still preserve${handlerOnly.length === 1 ? 's' : ''} only (tagged behind the way in, so the real entry is not exercised):`);
      for (const f of handlerOnly) out(`  ${f}`);
    }
  }
  return !result.unchanged;
}
