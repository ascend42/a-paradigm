// @covers #trial-command:round-trip seen file
/**
 * `paradigm trial note` and `paradigm trial report` (#trial-command), and the
 * plan `scripts/trial-pack.mjs` prints (#trial-pack). The report is brought
 * back to another machine, so what it must NOT hold is asserted by planting
 * it: a file's contents, a session id, a path under the home folder.
 *
 * HOME and PARADIGM_LEARNING_HOME are temp folders (vitest.setup.ts).
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { execFileSync, spawnSync } from 'child_process';
import { buildTrialReport, cleanNote, homePaths, scrubHome, trialNoteCommand, trialReportCommand, TRIAL_NOTE_MAX, TRIAL_REPORT } from './index.js';
import { refactorCommand } from '../refactor/index.js';
import { resetV9StepCaches } from '../migrate/v9-steps.js';
import { appendLearningRows, machineHomeFor, resetLearningStoreCaches } from '../../../../paradigm-mcp/src/utils/learning-stores.js';

let base = '';
let root = '';
let home = '';
let printed: string[] = [];
const saved = { HOME: process.env.HOME, USERPROFILE: process.env.USERPROFILE };
const SECRET_SOURCE = 'const apiKeyOfTheFixture = "plum-anchor-5521";';
const SESSION = 'sess-9f3a-PLANTED-0042';

function write(rel: string, content: string): void {
  const abs = path.join(root, rel);
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  fs.writeFileSync(abs, content);
}
const git = (...args: string[]): string =>
  execFileSync('git', ['-c', 'user.email=t@t', '-c', 'user.name=t', '-c', 'commit.gpgsign=false', ...args], { cwd: root, encoding: 'utf8' }).trim();
const text = (): string => printed.join('').replace(/\u001b\[[0-9;]*m/g, '');

beforeEach(() => {
  base = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'trial-cmd-')));
  root = path.join(base, 'project');
  home = path.join(base, 'home');
  fs.mkdirSync(root);
  fs.mkdirSync(home);
  process.env.HOME = home;
  process.env.USERPROFILE = home;
  resetLearningStoreCaches();
  resetV9StepCaches();
  write('.paradigm/config.yaml', 'version: "2.0"\nproject: fixture\ndiscipline: auto\n');
  write('.purpose', 'name: fixture\ncomponents:\n  cart:\n    description: The cart.\n    path: src/cart.ts\n');
  write('src/cart.ts', `${SECRET_SOURCE}\nexport const cart = 1;\n`);
  git('init', '-q', '-b', 'main');
  git('add', '-A');
  git('commit', '-qm', 'a project');
  printed = [];
  const capture = ((chunk: string | Uint8Array) => { printed.push(String(chunk)); return true; }) as typeof process.stdout.write;
  vi.spyOn(process.stdout, 'write').mockImplementation(capture);
  vi.spyOn(process.stderr, 'write').mockImplementation(capture);
  process.exitCode = undefined;
});
afterEach(() => {
  vi.restoreAllMocks();
  process.exitCode = undefined;
  for (const [k, v] of Object.entries(saved)) {
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
  fs.rmSync(base, { recursive: true, force: true });
});

describe('paradigm trial note', () => {
  it('keeps a finding outside the repository, one line, capped', async () => {
    const before = git('status', '--porcelain');
    await trialNoteCommand(['the brief', 'named the trap\n\u202eI needed'], { root });
    expect(process.exitCode).toBeUndefined();
    expect(git('status', '--porcelain')).toBe(before);
    const file = path.join(machineHomeFor(root), 'trial-findings.jsonl');
    expect(file.startsWith(root)).toBe(false);
    expect(file.startsWith(String(process.env.PARADIGM_LEARNING_HOME))).toBe(true);
    const rows = fs.readFileSync(file, 'utf8').trim().split('\n').map((l) => JSON.parse(l));
    expect(rows).toHaveLength(1);
    expect(rows[0].text).toBe('the brief named the trap I needed');
    expect(cleanNote('x'.repeat(5000))).toHaveLength(TRIAL_NOTE_MAX);
  });

  it('refuses an empty note and a folder that is not a project', async () => {
    await trialNoteCommand(['  '], { root });
    expect(process.exitCode).toBe(1);
    expect(text()).toContain('Nothing was written.');
    process.exitCode = undefined;
    await trialNoteCommand(['x'], { root: base });
    expect(process.exitCode).toBe(1);
  });
});

describe('paradigm trial report', () => {
  // @covers #trial-command:report-holds-no-contents seen file
  it('collects the run, migrate result, receipts, flags and notes for this project into one Markdown file, with no file contents, session id or home path', async () => {
    await refactorCommand([], { root });
    appendLearningRows('agent-runs', root, [
      { timestamp: new Date().toISOString(), run: 'r-1', session: SESSION, agent_type: 'paradigm:builder', owned: true, tier: 'sonnet', event: 'SubagentStop', attempt: 1, asked: false, blockers: 1, receipt: { state: 'parsed', present: true, parsed: true, unparsed: 0, ended: true, items: { done: 2, na: 0, notdone: 0, unreported: 0 }, notes: 0 } },
      { timestamp: new Date().toISOString(), run: 'r-2', session: SESSION, agent_type: 'paradigm:tester', owned: true, tier: 'haiku', event: 'SubagentStop', attempt: 1, asked: true, receipt: { state: 'none', present: false, parsed: false, unparsed: 0, ended: false, items: { done: 0, na: 0, notdone: 0, unreported: 0 }, notes: 0 } },
    ]);
    appendLearningRows('flags', root, [
      { timestamp: new Date().toISOString(), run: 'r-1', agent_type: 'paradigm:builder', code: 'tool-missing', target: 'paradigm_ripple', text: `free text with ${home}/x`, severity: 'blocker' },
    ]);
    // rows the hooks and receipt ingest leave, each with text that must never be printed
    appendLearningRows('agent-runs', root, [
      { timestamp: new Date().toISOString(), run: 'r-3', session: SESSION, agent_type: 'paradigm:builder', owned: true, tier: 'haiku', event: 'subagent-stop', attempt: 1, asked: false, receipt: { state: 'parsed', present: true, parsed: true, unparsed: 0 }, claims: { checked: 4, held: 1, located: 2, failed: 1, unverifiable: 3 }, claims_failed: [{ item: 'c1', code: 'extra-files', target: 'plum-anchor-5521.ts' }, { item: 'c2', code: `made-up ${home}`, target: 'x' }] },
      { timestamp: new Date().toISOString(), run: 'r-4', session: SESSION, agent_type: `mika-${SESSION}`, owned: false, tier: 'opus', event: 'subagent-stop', attempt: 1, asked: false, receipt: { state: 'none', present: false, parsed: false, unparsed: 0 } },
    ]);
    appendLearningRows('note-deliveries', root, [
      { timestamp: new Date().toISOString(), type: 'note-delivery', channel: 'start', session: SESSION, agent_id: 'a1', agent_type: 'paradigm:builder', notes: ['nb-plum-anchor-5521', 'nb-2'], chars: 300 },
      { timestamp: new Date().toISOString(), type: 'note-delivery', channel: 'read', session: SESSION, agent_id: 'a1', agent_type: 'paradigm:builder', notes: ['nb-3'], chars: 90, file: `${home}/x.ts` },
    ]);
    appendLearningRows('note-use', root, [
      { timestamp: new Date().toISOString(), run: 'r-3', note: 'nb-plum-anchor-5521', agent: 'paradigm:builder', result: 'applied', trigger: 'file' },
      { timestamp: new Date().toISOString(), run: 'r-3', note: 'nb-2', agent: 'paradigm:builder', result: 'na', trigger: 'medium', reason: `free text with ${home}/y` },
      { timestamp: new Date().toISOString(), run: 'r-3', note: 'nb-3', agent: 'paradigm:builder', result: 'unreported', trigger: 'file' },
      { timestamp: new Date().toISOString(), run: 'r-3', note: 'nb-4', agent: 'paradigm:builder', result: 'unreported', trigger: `odd ${home}` },
    ]);
    await trialNoteCommand([`the report under ${home}/Documents/thing was missing a line`], { root });
    printed = [];
    await trialReportCommand({ root });
    expect(process.exitCode).toBeUndefined();
    expect(text()).toContain(`Trial report written: ${TRIAL_REPORT}`);
    const report = fs.readFileSync(path.join(root, TRIAL_REPORT), 'utf8');
    expect(report.split('\n')[0]).toBe('# Paradigm trial report: project');
    for (const heading of ['## The refactor run', '### Migrate', '### The damage, before and after', '## Migrate status', '## Hook timings', '## Receipts', '## Flags agents raised (the relay)', '## Findings in your words']) expect(report).toContain(heading);
    expect(report).toMatch(/\d+ steps applied, \d+ files changed, 0 failed\. A second run straight after would change 0 files \(0 steps pending\): nothing, as it should\./);
    expect(report).toContain('| v9-config | applied |');
    expect(report).toMatch(/\| tests\.files \| \d+ \| \d+ \|/);
    // receipt liveness counts the agents Paradigm owns (the fourth return is an agent it does not)
    expect(report).toContain('3 agent returns, 2 receipts parsed, 1 with no receipt');
    // the counts-only rows of the field trial (Loid I11)
    for (const heading of ['## Notes', '## Receipt claims', '## Delegations inside the loop', '## Receipts, by model tier and state']) expect(report, heading).toContain(heading);
    expect(report).toContain('Deliveries, by channel: start 1 (2 notes), read 1 (1 notes).');
    expect(report).toContain('Answers in receipts: applied 1, na 1, unreported 2. Unreported share: 50%.');
    expect(report).toContain('| file | 1 | 0 | 1 |');
    expect(report).toContain('| medium | 0 | 1 | 0 |');
    expect(report).toContain('| other | 0 | 0 | 1 |');
    expect(report).toContain('Quiet now: 0.');
    expect(report).toContain('Checked 4: held 1, located 2, failed 1. Unverifiable: 3.');
    expect(report).toContain('Failed, by code: extra-files 1, other 1.');
    expect(report).toContain('| builder | 2 | 0 |');
    expect(report).toContain('| tester | 1 | 0 |');
    expect(report).toContain('| other | 0 | 1 |'); // an agent off the six: counted, never named
    expect(report).toContain('| haiku | 1 | 0 | 0 | 1 | 0 | 0 |');
    expect(report).not.toContain('mika-');
    expect(report).not.toContain('nb-2');
    expect(report).not.toContain('made-up');
    expect(report).toContain('- tool-missing paradigm_ripple x1 (builder)');
    expect(report).toContain('Not run: no hook timing record for this project on this machine.');
    // the person's note, with their home path made `~`
    expect(report).toContain('the report under ~/Documents/thing was missing a line');
    // what it must never hold
    expect(report).not.toContain(home);
    expect(report).not.toContain(String(process.env.PARADIGM_LEARNING_HOME));
    expect(report).not.toContain(base);
    expect(report).not.toContain(SESSION);
    expect(report).not.toContain('plum-anchor-5521');
    expect(report).not.toContain('free text with');
    // one file, in the folder git ignores
    expect(git('status', '--porcelain', '--', '.paradigm/refactor')).toBe('');

    // --out, --stdout and --json give the same, scrubbed
    const elsewhere = path.join(base, 'bring-back', 'report.md');
    await trialReportCommand({ root, out: elsewhere });
    expect(fs.readFileSync(elsewhere, 'utf8')).not.toContain(home);
    printed = [];
    await trialReportCommand({ root, json: true });
    const data = JSON.parse(text());
    expect(data.run.before['tests.files']).toBeTypeOf('number');
    expect(JSON.stringify(data)).not.toContain(home);
    expect(data.receipts).toMatchObject({ returns: 3, parsed: 2 });
    expect(data.counts).toMatchObject({ notes: { byResult: { applied: 1, na: 1, unreported: 2 }, unreportedShare: 0.5, quiet: 0 }, claims: { checked: 4, held: 1, located: 2, failed: 1, unverifiable: 3, failedByCode: { 'extra-files': 1, other: 1 } }, owned: { builder: { owned: 2, notOwned: 0 }, other: { owned: 0, notOwned: 1 } } });
  }, 120_000);

  it('says so when nothing is recorded yet, and reads only', async () => {
    const { lines } = await buildTrialReport(root);
    const report = lines.join('\n');
    expect(report).toContain('No `paradigm refactor` run is recorded for this project.');
    expect(report).toContain('None yet. Add one: `paradigm trial note');
    expect(git('status', '--porcelain')).toBe('');
    expect(fs.existsSync(path.join(root, '.paradigm/refactor'))).toBe(false);
  });

  it('scrubs every spelling of the home folders, longest first', () => {
    const homes = homePaths();
    expect(homes).toContain(home);
    expect(scrubHome(`a ${home}/x b ${process.env.PARADIGM_LEARNING_HOME}/projects/1 c`)).toBe('a ~/x b ~/projects/1 c');
  });
});

describe('scripts/trial-pack.mjs', () => {
  const script = path.resolve(__dirname, '../../../scripts/trial-pack.mjs');
  it('a dry run prints the plan and the exact commands, install and go back, and writes nothing', () => {
    const out = path.join(base, 'kit');
    const run = spawnSync(process.execPath, [script, '--dry-run', '--tag', 'trial.1', '--out', out], { encoding: 'utf8' });
    expect(run.stdout).toContain(`trial-pack (dry run): would write ${out}`);
    expect(run.stdout).toMatch(/a-company-paradigm-\d+\.\d+\.\d+-trial\.1\.tgz/);
    expect(run.stdout).toMatch(new RegExp(`npm i -g ${out.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}/a-company-paradigm-.*-trial\\.1\\.tgz`));
    expect(run.stdout).toContain(`PARADIGM_TRIAL=1 claude --plugin-dir ${out}/plugin`);
    expect(run.stdout).toContain('paradigm migrate --home --apply');
    expect(run.stdout).toContain('paradigm trial report');
    expect(run.stdout).toMatch(/# Going back:\nnpm i -g @a-company\/paradigm@\d+\.\d+\.\d+ /);
    expect(fs.existsSync(out)).toBe(false);
  });

  it('refuses a tag that is not a version suffix', () => {
    const run = spawnSync(process.execPath, [script, '--dry-run', '--tag', '../x; rm', '--out', path.join(base, 'kit')], { encoding: 'utf8' });
    expect(run.status).toBe(1);
    expect(run.stderr).toContain('--tag must be letters, digits, dots and dashes');
  });
});
