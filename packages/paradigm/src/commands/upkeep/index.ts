/**
 * paradigm upkeep [--list] [--json]
 *
 * The one place a proposal about a note is ruled on (#upkeep). It runs the
 * upkeep pass (reduce the note-use log, queue what is new), shows each open
 * proposal with its evidence, asks what to do, applies the answer through the
 * validating writer and records the ruling. It also runs the classroom
 * survival sweep (#classroom-decay): a pending certification whose exercise
 * evidence clears the floor is marked survived. Nothing else runs that sweep
 * on its own, so it happens only when a person starts it here or records a
 * probe run in a class term.
 *
 * It rules only at a terminal: stdin and stdout must both be TTYs. A process
 * with no terminal (an agent's shell tool, a hook, a pipe) is refused and
 * nothing is written, not even the pass. `--list` and `--json` print the open
 * proposals without ruling and need no terminal: they read the queue and
 * write nothing. No flag accepts a proposal.
 *
 * No model is called here. A person who wants a model's draft of a revised
 * note asks for it inside this term and types or pastes the result.
 *
 * Symbol: #upkeep-command
 */

import * as path from 'path';
import * as readline from 'readline';
import { loadNotebookEntriesWithPaths } from '../../../../paradigm-mcp/src/utils/notebook-loader.js';
import { DEFAULT_ROSTER, formatTriggerItem, NoteWriteError, readTrigger } from '../../../../paradigm-mcp/src/utils/note-triggers.js';
import { runSurvivalSweep } from '../../../../paradigm-mcp/src/utils/decay.js';
import { isStandingProposal, applyRuling, openProposals, runUpkeepPass, WEAK_REVISION_EVIDENCE, type RulingChoice, type UpkeepProposal } from '../../../../paradigm-mcp/src/utils/upkeep.js';
import { dimSafe as dim, errorSafe as fail, headerSafe as header, json as jsonOut, outSafe as out, successSafe as success, warnSafe as warn, questionSafe } from '../../utils/cli-output.js';
import { noteEnv } from '../notebook/triggers.js';

export interface UpkeepCommandOptions {
  list?: boolean;
  json?: boolean;
  root?: string;
}

export interface UpkeepIo {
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

const flat = (v: unknown, max: number): string => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, max);

function evidenceLines(p: UpkeepProposal): string[] {
  const e = p.evidence ?? {};
  const lines: string[] = [];
  // A proposal raised from one failed run is weak evidence: say so before the numbers.
  if (p.kind === 'body-revision' && e.strength === 'weak') lines.push(`  ${WEAK_REVISION_EVIDENCE}`);
  const pairs = Object.entries(e).filter(([k]) => k !== 'na_reasons' && k !== 'strength');
  if (pairs.length > 0) lines.push(`  evidence: ${pairs.map(([k, v]) => `${k} ${Array.isArray(v) ? v.join(',') : String(v)}`).join(' · ')}`);
  if (Array.isArray(e.na_reasons)) for (const r of e.na_reasons) lines.push(`  an agent said na: ${flat(r, 120)}`);
  return lines;
}

function showNote(root: string, p: UpkeepProposal): void {
  if (!p.agent || !p.note) return;
  const entry = loadNotebookEntriesWithPaths(p.agent, root).entries.get(p.note);
  if (!entry) {
    warn(`  ${p.note} is no longer in ${p.agent}'s notebook.`);
    return;
  }
  out(`  when:    ${flat(entry.context, 200)}`);
  out(`  body:    ${flat(entry.snippet, 400)}`);
  const trigger = readTrigger(entry.trigger).items.map(formatTriggerItem).join(', ');
  out(`  trigger: ${trigger || '(none)'}${entry.trigger_derived ? '  (derived by migration, not confirmed)' : ''}`);
}

const QUESTIONS: Record<UpkeepProposal['kind'], string> = {
  'trigger-correction': '[t] set a new trigger  [k] keep as it is (it is delivered again)  [r] retire  [s] skip > ',
  'body-revision': '[e] replace the body  [k] keep as it is  [r] retire  [s] skip > ',
  retirement: '[r] retire  [k] keep  [s] skip > ',
  'new-note': '[f] fix: open a task  [n] make a note  [d] dismiss (mutes this key)  [s] skip > ',
};

/** A note an agent wrote through the MCP tool, asking for a trigger or the user home (review H6). */
const STANDING_QUESTION = '[t] give it the trigger (it will be delivered to agents)  [k] keep it untriggered (search only)  [r] retire  [s] skip > ';
/** The same, for a note that asked for the user home: accepting it moves the note there. */
const STANDING_QUESTION_HOME = '[t] give it the trigger AND move it to your home (delivered to agents in every project)  [k] keep it in this repository, untriggered (search only)  [r] retire  [s] skip > ';

async function choose(p: UpkeepProposal, ask: (q: string) => Promise<string>): Promise<RulingChoice | null> {
  if (isStandingProposal(p)) {
    const toHome = p.evidence?.proposed_scope === 'global';
    const key = (await ask(toHome ? STANDING_QUESTION_HOME : STANDING_QUESTION)).trim().toLowerCase().slice(0, 1);
    if (key === 'k') return { action: 'dismiss' };
    if (key === 'r') return { action: 'retire' };
    if (key !== 't') return null;
    const prefilled = (p.prefill ?? []).join(', ');
    const typed = ((await ask(`  trigger items, comma separated${prefilled ? ` [${prefilled}]` : ''} > `)).trim() || prefilled).split(',').map((t) => t.trim()).filter(Boolean);
    // A note for the home with no trigger asked for: an empty answer moves it untriggered (search only, in every project).
    if (toHome) return { action: 'set-trigger', trigger: typed, home: 'user' };
    return typed.length > 0 ? { action: 'set-trigger', trigger: typed } : null;
  }
  const answer = (await ask(QUESTIONS[p.kind])).trim().toLowerCase();
  const allowed: Record<UpkeepProposal['kind'], string> = { 'trigger-correction': 'tkr', 'body-revision': 'ekr', retirement: 'rk', 'new-note': 'fnd' };
  const key = answer.slice(0, 1);
  if (!key || !allowed[p.kind].includes(key)) return null;
  if (key === 'k') return { action: 'keep' };
  if (key === 'r') return { action: 'retire' };
  if (key === 'd') return { action: 'dismiss' };
  if (key === 'f') return { action: 'task' };
  if (key === 't') {
    const typed = (await ask('  trigger items, comma separated (file:<glob>, symbol:<#name>, medium:<name>, situation:<id>) > ')).split(',').map((t) => t.trim()).filter(Boolean);
    return typed.length > 0 ? { action: 'set-trigger', trigger: typed } : null;
  }
  if (key === 'e') {
    const snippet = (await ask('  the new body > ')).trim();
    return snippet ? { action: 'revise', snippet } : null;
  }
  // a note from a flag
  const first = Array.isArray(p.evidence?.agents) ? String(p.evidence.agents[0] ?? '') : '';
  const fallback = (DEFAULT_ROSTER as readonly string[]).includes(first) ? first : 'builder';
  const agent = (await ask(`  whose note (${DEFAULT_ROSTER.join(', ')}) [${fallback}] > `)).trim() || fallback;
  const prefilled = (p.prefill ?? []).join(', ');
  const typed = (await ask(`  trigger items${prefilled ? ` [${prefilled}]` : ''} > `)).trim() || prefilled;
  const context = (await ask('  when it applies (one line, 120 or less) > ')).trim();
  const snippet = (await ask('  what to do > ')).trim();
  const home = (await ask('  keep it in this repository or in your home? [repo/home] (repo) > ')).trim().toLowerCase();
  const trigger = typed.split(',').map((t) => t.trim()).filter(Boolean);
  if (!context || !snippet || trigger.length === 0) return null;
  return { action: 'note', agent, context, snippet, trigger, scope: home.startsWith('h') ? 'global' : 'project' };
}

/** Returns the number of rulings recorded. Sets the exit code when refused. */
export async function upkeepCommand(options: UpkeepCommandOptions = {}, io: UpkeepIo = {}): Promise<number> {
  const root = path.resolve(options.root ?? process.cwd());
  if (options.list || options.json) {
    const open = openProposals(root);
    if (options.json) jsonOut({ open: open.map(({ evidence, ...p }) => ({ ...p, evidence: { ...evidence, na_reasons: undefined } })) });
    else {
      header('Upkeep');
      if (open.length === 0) out('No proposal waits for a ruling.');
      for (const p of open) out(`${p.id}  ${p.kind}  ${p.note ?? `${p.code} ${p.target}`}  (${p.created.slice(0, 10)})`);
      if (open.length > 0) dim('Rule on them at a terminal: paradigm upkeep');
    }
    return 0;
  }
  const isTerminal = io.isTerminal ?? (() => Boolean(process.stdin.isTTY && process.stdout.isTTY));
  if (!isTerminal()) {
    fail('paradigm upkeep needs a terminal: a ruling on a note is a person\'s decision, and nothing was written.');
    dim('Run it yourself in a terminal window. `paradigm upkeep --list` shows what waits.');
    process.exitCode = 1;
    return 0;
  }
  const env = await noteEnv(root);
  runUpkeepPass(root, env);
  // Person-started: the certification ledger is the only thing the sweep writes.
  const sweep = runSurvivalSweep(root);
  const open = openProposals(root);
  header('Upkeep');
  if (sweep.certsSurvived > 0 || sweep.certsUnproven > 0) {
    out(`Certifications: ${sweep.certsSurvived} marked survived on exercise evidence; ${sweep.certsUnproven} past the window and still unproven.`);
  }
  if (open.length === 0) {
    out('No proposal waits for a ruling.');
    return 0;
  }
  out(`${open.length} proposal${open.length === 1 ? '' : 's'}. Nothing changes until you answer; [s] leaves a proposal in the queue.`);
  const ask = io.ask ?? terminalAsk;
  let ruled = 0;
  for (const p of open) {
    out('');
    out(isStandingProposal(p)
      ? `${p.id}  a note an agent wrote asks for ${p.evidence?.proposed_scope === 'global' ? 'your home (every project)' : 'a trigger'}: ${p.note} (${p.agent ?? 'agent unknown'}). It is stored in this repository, untriggered.`
      : p.kind === 'new-note'
      ? `${p.id}  recurring flag: ${p.code} ${p.target}`
      : `${p.id}  ${p.kind}: ${p.note} (${p.agent ?? 'agent unknown'}, ${p.note_home === 'user' ? 'your home' : 'this repository'})`);
    for (const line of evidenceLines(p)) out(line);
    showNote(root, p);
    if (p.prefill && p.prefill.length > 0) out(`  a trigger to start from: ${p.prefill.join(', ')}`);
    const choice = await choose(p, ask);
    if (!choice) {
      dim('  skipped');
      continue;
    }
    try {
      const result = await applyRuling(root, p, choice, env);
      for (const line of result.lines) out(`  ${line}`);
      success(`  ${result.ruling.ruling}`);
      ruled++;
    } catch (err) {
      if (err instanceof NoteWriteError) {
        for (const line of err.lines) out(`  ${line}`);
        warn(`  ${err.message}; the proposal stays in the queue.`);
      } else {
        warn(`  could not apply: ${(err as Error).message}; the proposal stays in the queue.`);
      }
    }
  }
  out('');
  out(`${ruled} ruling${ruled === 1 ? '' : 's'} recorded.${ruled > 0 ? ' Run `paradigm reindex` to compile the changed notes.' : ''}`);
  return ruled;
}
