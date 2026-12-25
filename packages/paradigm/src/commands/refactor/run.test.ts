// @covers $paradigm-refactor:default-depth-on-a-branch behind cli:refactor
/**
 * `paradigm refactor` at the depths that write (#refactor-command,
 * #refactor-run): the migrate stage on a branch, the assessment before and
 * after, the report files and the run record in a folder git ignores,
 * `status`, `continue`, `close`, the one lore entry in the home chosen at the
 * start, and the work orders of `deep`. The command calls no model: the test
 * plays the coordinator by writing the receipt rows agents would return.
 *
 * HOME and PARADIGM_LEARNING_HOME are temp folders (vitest.setup.ts); the
 * first test asserts neither is the developer's.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { execFileSync } from 'child_process';
import { refactorCommand } from './index.js';
import {
  ORDER_TOKEN,
  TEAM_ITEMS_MAX,
  TEAM_LAUNCH_MAX,
  WORK_ITEMS_MAX,
  WORK_LAUNCH_MAX,
  archivedRuns,
  damageChange,
  damageNumbers,
  matchReceipts,
  readRun,
  writeRun,
  refactorBranchName,
  teamOrders,
  workOrders,
  type StageHandout,
} from './run.js';
import type { StoredWorklistItem } from '../migrate/types.js';
import { resetV9StepCaches } from '../migrate/v9-steps.js';
import { appendLearningRows, resetLearningStoreCaches } from '../../../../paradigm-mcp/src/utils/learning-stores.js';
import { privateLoreDir } from '../../../../paradigm-mcp/src/utils/lore-home.js';
import { buildAssessment, REFACTOR_DEFINITION } from '../../../../paradigm-mcp/src/utils/assessment.js';

const AT = '@';
let base = '';
let root = '';
let home = '';
let printed: string[] = [];
const saved = { HOME: process.env.HOME, USERPROFILE: process.env.USERPROFILE };

function write(rel: string, content: string): void {
  const abs = path.join(root, rel);
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  fs.writeFileSync(abs, content);
}
const git = (...args: string[]): string =>
  execFileSync('git', ['-c', 'user.email=t@t', '-c', 'user.name=t', '-c', 'commit.gpgsign=false', ...args], { cwd: root, encoding: 'utf8' }).trim();
const text = (): string => printed.join('').replace(/\u001b\[[0-9;]*m/g, '');
const BRANCH = refactorBranchName(new Date());

/** Every file under `dir` (the git folder aside) with its bytes. */
function snapshot(dir: string): string {
  const out: string[] = [];
  const walk = (d: string): void => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      if (e.name === '.git') continue;
      const p = path.join(d, e.name);
      if (e.isDirectory()) { out.push(`${p}/`); walk(p); }
      else out.push(`${p} ${fs.readFileSync(p, 'latin1')}`);
    }
  };
  walk(dir);
  return out.sort().join('\n');
}
function filesHolding(dir: string, needle: string): string[] {
  const hits: string[] = [];
  const walk = (d: string): void => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      if (e.name === '.git') continue;
      const p = path.join(d, e.name);
      if (e.isDirectory()) walk(p);
      else if (e.isFile() && fs.readFileSync(p, 'latin1').includes(needle)) hits.push(path.relative(dir, p));
    }
  };
  walk(dir);
  return hits;
}
function loreFiles(dir: string): string[] {
  const out: string[] = [];
  const walk = (d: string): void => {
    let entries: fs.Dirent[];
    try { entries = fs.readdirSync(d, { withFileTypes: true }); } catch { return; }
    for (const e of entries) {
      if (e.isDirectory()) walk(path.join(d, e.name));
      else if (e.name.endsWith('.lore')) out.push(path.join(d, e.name));
    }
  };
  walk(dir);
  return out;
}
/** The receipt row an agent's return leaves in agent-runs (#receipt-ingest), as the coordinator's session would. */
/** A parsed receipt on record. With a stage, it echoes the id of that stage's order for the role, as the agent was told to; without, it is some other work of the session. */
function receipt(role: string, items = 3, stage?: 'team' | 'work'): void {
  const order = stage ? readRun(root)?.stages[stage]?.orders.find((o) => o.role === role)?.token : undefined;
  appendLearningRows('agent-runs', root, [{
    timestamp: new Date(Date.now() + 1000).toISOString(), run: `r-${role}-${Math.random().toString(36).slice(2, 8)}`, agent_type: `paradigm:${role}`, tier: 'sonnet', event: 'SubagentStop', attempt: 1, asked: false,
    receipt: { state: 'parsed', present: true, parsed: true, unparsed: 0, ended: true, ...(order ? { order } : {}), items: { done: items, na: 0, notdone: 0, unreported: 0 }, notes: 0 },
  }]);
}

beforeEach(() => {
  base = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'refactor-run-')));
  root = path.join(base, 'project');
  home = path.join(base, 'home');
  fs.mkdirSync(root);
  fs.mkdirSync(home);
  process.env.HOME = home;
  process.env.USERPROFILE = home;
  resetLearningStoreCaches();
  resetV9StepCaches();
  write('.paradigm/config.yaml', 'version: "2.0"\nproject: fixture\ndiscipline: auto\n');
  write('.purpose', 'name: fixture\ncomponents:\n  cart:\n    description: The cart.\n    path: src/cart.ts\n  orders:\n    description: Orders.\n    path: src/orders.ts\nflows:\n  checkout:\n    description: A person pays.\n    steps: ["#cart"]\n');
  write('src/cart.ts', 'export const cart = 1;\n');
  write('src/orders.ts', 'export const orders = 1;\n');
  write('src/free.ts', 'export const free = 1;\n');
  write('README.md', '# fixture\n');
  write('tests/cart.test.ts', `import { cart } from '../src/cart';\n// ${AT}covers #cart:round-trip seen record\nit('stores', () => { cart; });\n`);
  write('tests/bad.test.ts', `import { orders } from '../src/orders';\n// ${AT}covers #nothing-here:round-trip seen record\nit('x', () => { orders; });\n`);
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

describe('the default depth', () => {
  it('runs in a sandbox: neither home is the real one', () => {
    expect(os.homedir()).toBe(home);
    expect(os.homedir()).not.toBe(process.env.PARADIGM_TEST_REAL_HOME);
    expect(privateLoreDir(root).startsWith(String(process.env.PARADIGM_LEARNING_HOME))).toBe(true);
  });

  // @covers $paradigm-refactor:default-depth-on-a-branch behind cli:refactor
  it('migrates on a branch, assesses before and after, writes the report where git ignores it, closes, and records one private lore entry', async () => {
    const mainBefore = git('rev-parse', 'main');
    await refactorCommand([], { root });
    expect(process.exitCode).toBeUndefined();
    const lines = text().split('\n');
    expect(lines[0]).toBe(REFACTOR_DEFINITION);
    expect(text()).toMatch(new RegExp(`paradigm refactor project \\(default\\) {2}\\d{4}-\\d{2}-\\d{2} {2}branch ${BRANCH}`));
    expect(text()).toContain('Refactors the Paradigm layer only. Source behaviour is not changed.');
    expect(text()).toMatch(/migrate {5}\d+ steps? applied, \d+ files? changed.*; a second run would change nothing/);
    expect(text()).toContain('assessed    2 components, 2 test files, 3 source files');
    expect(text()).toContain('DAMAGE  (claimed | held)');
    expect(text()).toContain('CHANGE  (this run, before its migrate stage -> now)');
    expect(text()).toContain('SINCE LAST RUN  first run');
    // what a person does next is said plainly
    expect(text()).toContain(`- Review what changed on ${BRANCH} (git status, git diff), commit it and merge it yourself. Nothing was committed, pushed or merged.`);
    expect(text()).toContain('is in your user home (private). It is not in the repository.');

    // never on the default branch; nothing committed
    expect(git('rev-parse', '--abbrev-ref', 'HEAD')).toBe(BRANCH);
    expect(git('rev-parse', 'main')).toBe(mainBefore);
    expect(git('rev-parse', 'HEAD')).toBe(mainBefore);

    // the run record: stage, scope, depth, started, the first statement, what each stage did
    const run = readRun(root);
    expect(run).toMatchObject({ version: 1, stage: 'closed', depth: 'default', scope: { kind: 'project', label: 'project' }, loreHome: 'private', git: { repo: true, original: 'main', branch: BRANCH, created: true } });
    expect(run?.first.run).toBe(run?.id);
    expect(run?.first.damage).toMatchObject({ 'tests.files': 2, 'tests.invalid-tags': 1, 'flows.without-situation': 1, 'files.owned-by-none': 1 });
    expect(run?.stages.migrate).toMatchObject({ errors: 0, second: { pending: 0, filesWouldChange: 0 } });
    expect(run?.stages.migrate?.steps.map((s) => s.id)).toEqual(expect.arrayContaining(['v9-config', 'instruction-files', 'reindex']));
    expect(run?.stages.assess?.worklist.byKind).toMatchObject({ 'flow-no-situation': 1, 'tag-invalid': 1 });
    expect(run?.stages.close?.lore).toMatchObject({ home: 'private' });
    expect(archivedRuns(root).map((r) => r.id)).toEqual([run?.id]);

    // the report: two files, in a folder git ignores
    for (const f of ['run.json', 'report.md', 'report.json']) expect(fs.existsSync(path.join(root, '.paradigm/refactor', f))).toBe(true);
    expect(git('status', '--porcelain', '--', '.paradigm/refactor')).toBe('');
    expect(git('check-ignore', '.paradigm/refactor/report.md')).toBe('.paradigm/refactor/report.md');
    const report = fs.readFileSync(path.join(root, '.paradigm/refactor/report.md'), 'utf8');
    expect(report).toContain('## Worklist (');
    expect(report).toContain('### tag-invalid (1)');
    expect(JSON.parse(fs.readFileSync(path.join(root, '.paradigm/refactor/report.json'), 'utf8'))).toMatchObject({ run: { id: run?.id }, assessment: { version: 1 } });

    // ONE lore entry, in the user home; its text is nowhere under the repository
    const priv = loreFiles(privateLoreDir(root));
    expect(priv).toHaveLength(1);
    const body = fs.readFileSync(priv[0], 'utf8');
    expect(body).toContain('home: private');
    expect(body).toContain('DAMAGE AS NUMBERS  (before this run | after)');
    expect(body).toContain('LEFT ON THE WORKLIST');
    expect(body).toMatch(/damage_before:/);
    expect(loreFiles(path.join(root, '.paradigm'))).toEqual([]);
    expect(filesHolding(root, 'DAMAGE AS NUMBERS')).toEqual([]);
    expect(git('status', '--porcelain')).not.toContain('.paradigm/lore/');
  }, 120_000);

  it('refuses a tree with uncommitted tracked changes unless --allow-dirty, and writes nothing', async () => {
    write('src/cart.ts', 'export const cart = 2;\n');
    const before = snapshot(root);
    await refactorCommand([], { root });
    expect(process.exitCode).toBe(1);
    expect(text()).toContain('This repository has uncommitted changes to tracked files. Nothing was written.');
    expect(text()).toContain('--allow-dirty');
    expect(snapshot(root)).toBe(before);
    expect(git('rev-parse', '--abbrev-ref', 'HEAD')).toBe('main');
    expect(git('branch', '--list', 'paradigm/*')).toBe('');
    printed = [];
    process.exitCode = undefined;
    await refactorCommand([], { root, allowDirty: true });
    expect(process.exitCode).toBeUndefined();
    expect(readRun(root)?.stage).toBe('closed');
    expect(git('rev-parse', '--abbrev-ref', 'HEAD')).toBe(BRANCH);
    expect(fs.readFileSync(path.join(root, 'src/cart.ts'), 'utf8')).toBe('export const cart = 2;\n');
  }, 120_000);

  it('refuses a config that does not read and a .paradigm that is a link, before anything is written', async () => {
    fs.writeFileSync(path.join(root, '.paradigm/config.yaml'), 'version: [unclosed');
    git('commit', '-qam', 'break');
    let before = snapshot(root);
    await refactorCommand([], { root });
    expect(process.exitCode).toBe(1);
    expect(text()).toMatch(/config\.yaml could not be read.*a project whose config cannot be read is not migrated\. Nothing was written\./);
    expect(snapshot(root)).toBe(before);
    expect(git('rev-parse', '--abbrev-ref', 'HEAD')).toBe('main');

    const elsewhere = path.join(base, 'elsewhere');
    fs.renameSync(path.join(root, '.paradigm'), elsewhere);
    fs.symlinkSync(elsewhere, path.join(root, '.paradigm'), 'dir');
    before = snapshot(elsewhere);
    printed = [];
    await refactorCommand(['deep'], { root, allowDirty: true });
    expect(text()).toMatch(/\.paradigm is a symbolic link/);
    expect(snapshot(elsewhere)).toBe(before);
    expect(git('branch', '--list', 'paradigm/*')).toBe('');
  });

  // @covers #lore-home:private-never-in-repo seen file
  it('--public records the one lore entry in the repository, on the branch; close again writes no second one', async () => {
    await refactorCommand([], { root, public: true });
    const inRepo = loreFiles(path.join(root, '.paradigm/lore'));
    expect(inRepo).toHaveLength(1);
    expect(fs.readFileSync(inRepo[0], 'utf8')).not.toMatch(/^home:/m);
    expect(loreFiles(privateLoreDir(root))).toEqual([]);
    expect(git('rev-parse', '--abbrev-ref', 'HEAD')).toBe(BRANCH);
    expect(text()).toContain('it is public once committed and pushed');
    printed = [];
    await refactorCommand(['close'], { root });
    expect(text()).toMatch(/already closed .*No second lore entry is written\./);
    expect(loreFiles(path.join(root, '.paradigm/lore'))).toHaveLength(1);
  }, 120_000);

  // @covers $paradigm-refactor:status-reads-only behind cli:refactor
  it('status shows the change against the first statement and writes nothing; a second run carries the first statement', async () => {
    await refactorCommand([], { root });
    const first = readRun(root);
    // a person fixes one thing: the invalid tag
    write('tests/bad.test.ts', `import { orders } from '../src/orders';\n// ${AT}covers #orders:round-trip seen record\nit('x', () => { orders; });\n`);
    const before = snapshot(root);
    const homeBefore = snapshot(String(process.env.PARADIGM_LEARNING_HOME));
    printed = [];
    await refactorCommand(['status'], { root });
    expect(snapshot(root)).toBe(before);
    expect(snapshot(String(process.env.PARADIGM_LEARNING_HOME))).toBe(homeBefore);
    expect(text()).toContain(`paradigm refactor status  project (default)  run ${first?.id}  stage closed  branch ${BRANCH}`);
    expect(text()).toContain('Read-only: nothing was written.');
    expect(text()).toMatch(/tests\.invalid-tags +1 -> 0 {2}\(-1, smaller gap\)/);
    printed = [];
    await refactorCommand(['status'], { root, json: true });
    expect(JSON.parse(text())).toMatchObject({ run: first?.id, stage: 'closed', now: { 'tests.invalid-tags': 0 }, first: { run: first?.id } });

    // the same command again: a new run on the same branch, with the first statement carried
    printed = [];
    await refactorCommand([], { root, allowDirty: true });
    const second = readRun(root);
    expect(second?.id).not.toBe(first?.id);
    expect(second?.first).toEqual(first?.first);
    expect(second?.previous?.id).toBe(first?.id);
    expect(text()).toContain(`CHANGE  (the first statement, ${first?.first.at.slice(0, 10)} -> now)`);
    expect(text()).toContain(`SINCE LAST RUN  ${first?.id} closed`);
    expect(archivedRuns(root)).toHaveLength(2);
  }, 180_000);

  it('a run is continued and closed only from its own branch', async () => {
    await refactorCommand(['deep'], { root });
    git('stash', '-q', '--include-untracked');
    git('checkout', '-q', 'main');
    git('stash', 'pop', '-q');
    for (const word of ['continue', 'close']) {
      printed = [];
      process.exitCode = undefined;
      await refactorCommand([word], { root });
      expect(process.exitCode).toBe(1);
      expect(text()).toContain(`This run is on branch ${BRANCH} and main is checked out.`);
    }
    expect(readRun(root)?.stage).toBe('team');
  }, 120_000);
});

describe('deep: work orders for the session to launch', () => {
  // @covers $paradigm-refactor:deep-hands-out-work-orders behind cli:refactor
  it('hands out the team stage, waits for receipts, hands out the work stage, then closes; it starts no agent itself', async () => {
    await refactorCommand(['deep'], { root, json: true });
    const out1 = JSON.parse(text());
    expect(out1).toMatchObject({ stage: 'team', depth: 'deep', branch: BRANCH });
    expect(out1.team.map((o: { agent: string }) => o.agent)).toEqual(['paradigm:architect', 'paradigm:tester', 'paradigm:reviewer']);
    expect(out1.team[0]).toMatchObject({ id: 'team-1', stage: 'team', role: 'architect' });
    expect(out1.team[0].prompt).toContain('Are the recorded situations the real ones');
    expect(out1.team[0].items.map((i: { kind: string }) => i.kind)).toContain('flow-no-situation');
    expect(out1.team[1].items.map((i: { kind: string; target: string }) => [i.kind, i.target])).toContainEqual(['tag-invalid', 'tests/bad.test.ts:2']);
    expect(out1.team[1].files).toContain('tests/bad.test.ts');
    expect(out1.next[0]).toContain('Your session must now start these 3 agents');
    expect(out1.next[1]).toBe('Then run: paradigm refactor continue   (it reads the receipts and hands out the work stage)');
    // what was handed out is recorded
    expect(readRun(root)?.stages.team?.orders.map((o) => o.id)).toEqual(['team-1', 'team-2', 'team-3']);
    expect(loreFiles(privateLoreDir(root))).toEqual([]);

    // no receipt yet: continue waits and says who for
    printed = [];
    await refactorCommand(['continue'], { root });
    expect(text()).toContain('the team stage is waiting for 3 receipts');
    expect(text()).toContain('No parsed receipt yet from: team-1 (paradigm:architect), team-2 (paradigm:tester), team-3 (paradigm:reviewer).');
    expect(readRun(root)?.stage).toBe('team');

    // two agents return; the third never does
    // a reviewer the session ran for other work returns first: the right role, no order id. It answers nothing.
    receipt('reviewer', 9);
    receipt('architect', 4, 'team');
    receipt('tester', 2, 'team');
    printed = [];
    await refactorCommand(['continue'], { root });
    expect(text()).toContain('waiting for 1 receipt');
    expect(readRun(root)?.stages.team).toMatchObject({ judgments: 6 });
    printed = [];
    await refactorCommand(['continue'], { root, json: true, skipMissing: true });
    const out2 = JSON.parse(text());
    expect(out2.stage).toBe('work');
    expect(readRun(root)?.stages.team?.movedOnWithout).toEqual(['team-3']);
    expect(out2.work.map((o: { agent: string }) => o.agent)).toEqual(['paradigm:builder', 'paradigm:tester']);
    expect(out2.work[0].prompt).toContain('rewrite no description wholesale and change no source behaviour');
    expect(out2.work[1].prompt).toContain('delete no test and change no assertion');
    expect(out2.work.flatMap((o: { items: Array<{ kind: string }> }) => o.items.map((i) => i.kind)).sort()).toEqual(['file-no-owner', 'flow-no-situation', 'tag-invalid']);
    expect(out2.next[0]).toContain(`on branch ${BRANCH}`);

    // the agents do the work on the branch and return receipts; continue reads them and closes
    write('tests/bad.test.ts', `import { orders } from '../src/orders';\n// ${AT}covers #orders:round-trip seen record\nit('x', () => { orders; });\n`);
    receipt('builder', 2, 'work');
    receipt('tester', 1, 'work');
    printed = [];
    await refactorCommand(['continue'], { root });
    const run = readRun(root);
    expect(run?.stage).toBe('closed');
    expect(text()).toContain('team        3 agents handed out, 2 receipts parsed, 6 judgments');
    expect(text()).toContain('worked      2 launches handed out with 3 items, 2 receipts parsed');
    expect(text()).toMatch(/tests\.invalid-tags +1 -> 0/);
    expect(loreFiles(privateLoreDir(root))).toHaveLength(1);
    expect(run?.stages.close?.damage['tests.invalid-tags']).toBe(0);
  }, 180_000);

  it('continue on a stage handed out before orders carried an id says no receipt can answer it, exits non-zero with the way out, and never waits', async () => {
    await refactorCommand(['deep'], { root, json: true });
    // the run record as an earlier build wrote it: orders with no id of their own
    const old = readRun(root)!;
    for (const o of old.stages.team!.orders) delete (o as { token?: string }).token;
    writeRun(root, old);
    // receipts of the right roles come back, as that build's prompts asked for them: with no order id
    receipt('architect', 4);
    receipt('tester', 2);
    receipt('reviewer', 1);
    for (const json of [false, true]) {
      printed = [];
      process.exitCode = undefined;
      await refactorCommand(['continue'], { root, json });
      expect(process.exitCode).toBe(1);
      expect(text()).toContain('no receipt can answer them and waiting will never end');
      expect(text()).toContain('Start the run again: paradigm refactor close && paradigm refactor project deep');
      expect(text()).not.toContain('run `paradigm refactor continue` again when');
      if (json) expect(JSON.parse(text())).toMatchObject({ stage: 'team', unanswerable: ['team-1', 'team-2', 'team-3'] });
    }
    expect(readRun(root)?.stage).toBe('team');
    // status says the same, and does not tell anyone to start agents and continue
    printed = [];
    process.exitCode = undefined;
    await refactorCommand(['status'], { root, json: true });
    const st = JSON.parse(text());
    expect(st.next[0]).toContain('waiting will never end. Start the run again: paradigm refactor close && paradigm refactor project deep');
    // the other way out still works
    printed = [];
    process.exitCode = undefined;
    await refactorCommand(['continue'], { root, json: true, skipMissing: true });
    expect(process.exitCode ?? 0).toBe(0);
    expect(readRun(root)?.stages.team?.movedOnWithout).toEqual(['team-1', 'team-2', 'team-3']);
    process.exitCode = undefined;
  }, 180_000);

  it('--no-team is the default depth', async () => {
    await refactorCommand(['deep'], { root, team: false });
    expect(readRun(root)).toMatchObject({ depth: 'default', stage: 'closed' });
    expect(readRun(root)?.stages.team).toBeUndefined();
  }, 120_000);
});

describe('scope home', () => {
  it('is paradigm migrate --home: the path first, a dry run without --apply, and deep is reserved', async () => {
    fs.mkdirSync(path.join(home, '.paradigm/agents'), { recursive: true });
    fs.writeFileSync(path.join(home, '.paradigm/agents/builder.agent'), 'id: builder\nrole: Builder agent\ndescription: old\nversion: 1.0.0\npersonality:\n  style: rapid\nexpertise: []\ntransferable: []\n');
    const before = snapshot(home);
    const projectBefore = snapshot(root);
    await refactorCommand(['home'], { root });
    const t = text();
    expect(t.split('\n')[0]).toBe(REFACTOR_DEFINITION);
    expect(t).toContain(`Home steps read and write only ${path.join(home, '.paradigm')}`);
    // the agents step groups its lines by kind of change; the file-by-file line is --verbose only
    expect(t).toContain('1 default profile: remove personality, expertise, transferable');
    expect(t).toContain('e.g. builder');
    expect(t).toContain('Dry run: nothing was written.');
    expect(t).toContain('To apply: paradigm refactor home --apply');
    expect(snapshot(home)).toBe(before);
    expect(snapshot(root)).toBe(projectBefore);
    printed = [];
    await refactorCommand(['home'], { root, apply: true });
    expect(fs.readFileSync(path.join(home, '.paradigm/agents/builder.agent'), 'utf8')).toContain('purpose:');
    expect(fs.readdirSync(path.join(home, '.paradigm/migrate-backup')).length).toBe(2);
    // the project was never touched by a home run
    expect(snapshot(root)).toBe(projectBefore);
  });
});

describe('the pieces', () => {
  it('damage numbers compare two statements, and say which way a change goes', async () => {
    const a = await buildAssessment(root, { kind: 'project' });
    const d = damageNumbers(a);
    expect(d).toMatchObject({ 'tests.files': 2, 'tests.untagged': 1, 'tests.invalid-tags': 1, 'ledger.components': 2, 'files.source': 3, 'files.owned-by-none': 1, 'flows.total': 1, 'flows.without-situation': 1 });
    expect(damageChange(d, d)).toEqual([]);
    expect(damageChange(d, { ...d, 'files.owned-by-none': 0, 'flows.with-situation': 1 })).toEqual([
      'files.owned-by-none            1 -> 0  (-1, smaller gap)',
      'flows.with-situation           0 -> 1  (+1, smaller gap)',
    ]);
    // a key one statement lacks is not a change
    expect(damageChange({}, d)).toEqual([]);
  });

  it('team orders: the architect first, one launch per judging role present, bounded', async () => {
    const a = await buildAssessment(root, { kind: 'project' });
    const worklist: StoredWorklistItem[] = Array.from({ length: 40 }, (_, i) => ({ id: `flow-no-situation:$f${i}`, kind: 'flow-no-situation', target: `$f${i}`, why: 'no situation', role: 'architect', file: `.purpose`, step: 'work-map', derived: true }));
    const orders = teamOrders({ assessment: a, worklist, rolesPresent: ['reviewer', 'tester', 'designer', 'security', 'someone-else'] });
    expect(orders.map((o) => o.role)).toEqual(['architect', 'security', 'tester', 'designer', 'reviewer']);
    expect(orders.length).toBeLessThanOrEqual(TEAM_LAUNCH_MAX);
    for (const o of orders) expect(o.items.length).toBeLessThanOrEqual(TEAM_ITEMS_MAX);
    expect(orders[0].items).toHaveLength(TEAM_ITEMS_MAX);
    expect(teamOrders({ assessment: a, worklist: [], rolesPresent: [] }).map((o) => o.role)).toEqual(['architect']);
  });

  it('work orders: at most four launches and thirty items; --items lowers it; what an agent cannot work is left for a person', async () => {
    const a = await buildAssessment(root, { kind: 'project' });
    const item = (kind: string, i: number, role: string): StoredWorklistItem => ({ id: `${kind}:${i}`, kind, target: `t${i}`, why: 'w', role, file: `f${i % 5}.ts`, step: 'work-map', derived: true });
    const worklist = [
      ...Array.from({ length: 50 }, (_, i) => item('file-no-owner', i, 'builder')),
      ...Array.from({ length: 50 }, (_, i) => item('tag-invalid', i, 'tester')),
      ...Array.from({ length: 9 }, (_, i) => item('prune-candidate', i, 'tester')),
      ...Array.from({ length: 3 }, (_, i) => item('doc-needs-review', i, 'documentor')),
    ];
    const { orders, left } = workOrders({ assessment: a, worklist, rolesPresent: [] });
    expect(orders.length).toBe(WORK_LAUNCH_MAX);
    expect(orders.map((o) => o.role)).toEqual(['builder', 'builder', 'tester', 'tester']);
    expect(orders.reduce((n, o) => n + o.items.length, 0)).toBe(WORK_ITEMS_MAX);
    expect(left).toEqual({ 'file-no-owner': 35, 'tag-invalid': 35, 'prune-candidate': 9, 'doc-needs-review': 3 });
    const few = workOrders({ assessment: a, worklist, rolesPresent: [], items: 6 });
    expect(few.orders.reduce((n, o) => n + o.items.length, 0)).toBe(6);
    expect(workOrders({ assessment: a, worklist, rolesPresent: [], items: 0 }).orders).toEqual([]);
    expect(workOrders({ assessment: a, worklist: worklist.filter((w) => w.kind === 'prune-candidate'), rolesPresent: [] }).orders).toEqual([]);
  });

  // @keeps a refactor order is answered only by a receipt that echoes its id; a receipt of the right role from other work answers nothing (review I3)
  it('receipts: each order takes the one parsed receipt that echoes its id, returned after the hand-out, and none twice', async () => {
    const o = (id: string, role: string, token: string) => ({ id, stage: 'team' as const, role, agent: `paradigm:${role}`, token, prompt: '', items: [], files: [], obligations: [] });
    const handout: StageHandout = { at: '2026-12-23T10:00:00.000Z', orders: [o('team-1', 'architect', 'ro-00000001'), o('team-2', 'tester', 'ro-00000002'), o('team-3', 'tester', 'ro-00000003')], received: {}, judgments: 0 };
    const m = matchReceipts(handout, [
      { run: 'old', role: 'architect', timestamp: '2026-12-23T09:00:00.000Z', items: 9, order: 'ro-00000001' },
      // a tester the session ran for other work: the right role, after the hand-out, no order id. It used to take team-2.
      { run: 'other', role: 'tester', timestamp: '2026-12-23T10:02:00.000Z', items: 7 },
      { run: 'a', role: 'tester', timestamp: '2026-12-23T10:05:00.000Z', items: 2, order: 'ro-00000002' },
      // the id of an order of another role, and an id nobody was handed
      { run: 'b', role: 'builder', timestamp: '2026-12-23T10:06:00.000Z', items: 5, order: 'ro-00000003' },
      { run: 'c', role: 'tester', timestamp: '2026-12-23T10:07:00.000Z', items: 5, order: 'ro-0000dead' },
    ]);
    expect(m.received).toEqual({ 'team-2': 'a' });
    expect(m.judgments).toBe(2);
    expect(m.waiting.map((w) => w.id)).toEqual(['team-1', 'team-3']);
    // every order carries its id in the prompt line, for the agent to write back
    const made = teamOrders({ assessment: await buildAssessment(root, { kind: 'project' }), worklist: [], rolesPresent: ['tester'] });
    for (const order of made) {
      expect(order.token).toMatch(ORDER_TOKEN);
      expect(order.prompt.endsWith(`Put this line in your receipt, as it is: order ${order.token}`)).toBe(true);
    }
    expect(new Set(made.map((x) => x.token)).size).toBe(made.length);
    // counted once: the same receipts again add nothing
    const again = matchReceipts({ ...handout, received: m.received, judgments: m.judgments }, [{ run: 'a', role: 'tester', timestamp: '2026-12-23T10:05:00.000Z', items: 2 }]);
    expect(again.judgments).toBe(2);
    expect(again.waiting.map((w) => w.id)).toEqual(['team-1', 'team-3']);
  });
});
