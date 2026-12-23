import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { doctorCommand } from './doctor/index.js';
import { createTempProject } from '../test-utils.js';
import { appendLearningRows } from '../../../paradigm-mcp/src/utils/learning-stores.js';
// timed out at 5 s when the whole suite runs at once (passes alone): the multi-process hook tests' limit
import { SHELL_TEST_TIMEOUT } from '../test-shell-utils.js';

let cleanup: (() => void) | undefined;
// Isolate from the real ~/.claude (always-on census, hook health): HOME and
// USERPROFILE point at an empty temp dir, and the healthy-path tests also pass
// it explicitly as doctorCommand's homeDir.
const realHome = { HOME: process.env.HOME, USERPROFILE: process.env.USERPROFILE };
let fakeHome = '';
beforeEach(() => {
  fakeHome = fs.mkdtempSync(path.join(os.tmpdir(), 'doctor-home-'));
  process.env.HOME = fakeHome;
  process.env.USERPROFILE = fakeHome;
});

afterEach(() => {
  cleanup?.();
  cleanup = undefined;
  vi.restoreAllMocks();
  for (const [k, v] of Object.entries(realHome)) {
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
  fs.rmSync(fakeHome, { recursive: true, force: true });
});

/** A project that passes every doctor check. */
function healthyProject(opts: { withGit?: boolean } = {}): string {
  const { rootDir, cleanup: c } = createTempProject({
    withSpecs: true,
    withDocs: true,
    withPurpose: true,
    withScanIndex: true,
    ...(opts.withGit ? { withGit: true } : {}),
  });
  cleanup = c;
  fs.mkdirSync(path.join(rootDir, '.paradigm', 'prompts'), { recursive: true });
  fs.writeFileSync(path.join(rootDir, '.paradigm', 'specs', '.index.yaml'), 'version: 1.0.0\ndescription: stub\n', 'utf8');
  fs.writeFileSync(path.join(rootDir, '.paradigm', 'prompts', '.index.yaml'), 'version: 1.0.0\ndescription: stub\n', 'utf8');
  fs.writeFileSync(path.join(rootDir, '.premise'), '', 'utf8');
  fs.mkdirSync(path.join(rootDir, 'plugins', 'paradigm'), { recursive: true });
  fs.writeFileSync(path.join(rootDir, 'plugins', 'paradigm', 'hooks.json'), '{}', 'utf8');
  return rootDir;
}

describe('doctorCommand', () => {
  it('returns true for healthy project', async () => {
    const { rootDir, cleanup: c } = createTempProject({
      withSpecs: true,
      withDocs: true,
      withPurpose: true,
      withScanIndex: true,
    });
    cleanup = c;
    // Doctor checks for prompts dir, .premise file, and hooks
    fs.mkdirSync(path.join(rootDir, '.paradigm', 'prompts'), { recursive: true });
    // Satisfy docs-class index check — add .index.yaml stubs for specs and prompts
    fs.writeFileSync(path.join(rootDir, '.paradigm', 'specs', '.index.yaml'), 'version: 1.0.0\ndescription: stub\n', 'utf8');
    fs.writeFileSync(path.join(rootDir, '.paradigm', 'prompts', '.index.yaml'), 'version: 1.0.0\ndescription: stub\n', 'utf8');
    fs.writeFileSync(path.join(rootDir, '.premise'), '', 'utf8');
    // Create hooks so the hooks check passes
    fs.mkdirSync(path.join(rootDir, 'plugins', 'paradigm'), { recursive: true });
    fs.writeFileSync(path.join(rootDir, 'plugins', 'paradigm', 'hooks.json'), '{}', 'utf8');
    const result = await doctorCommand({ quiet: true, rootDir, homeDir: fakeHome });
    expect(result).toBe(true);
  });

  it('B1: Paradigm always-on text over the cap is advisory, so the project stays healthy', async () => {
    const rootDir = healthyProject();
    fs.appendFileSync(path.join(rootDir, '.paradigm', 'config.yaml'), '\ncontext:\n  always-on-max-chars: 100\n', 'utf8');
    fs.writeFileSync(path.join(rootDir, 'CLAUDE.md'), 'x'.repeat(150), 'utf8');
    expect(await doctorCommand({ quiet: true, rootDir, homeDir: fakeHome })).toBe(true);
  });

  it('reports an outdated Paradigm git hook (still running npx paradigm)', async () => {
    const { rootDir, cleanup: c } = createTempProject({
      withSpecs: true,
      withDocs: true,
      withPurpose: true,
      withScanIndex: true,
      withGit: true,
    });
    cleanup = c;
    fs.mkdirSync(path.join(rootDir, '.paradigm', 'prompts'), { recursive: true });
    fs.writeFileSync(path.join(rootDir, '.paradigm', 'specs', '.index.yaml'), 'version: 1.0.0\ndescription: stub\n', 'utf8');
    fs.writeFileSync(path.join(rootDir, '.paradigm', 'prompts', '.index.yaml'), 'version: 1.0.0\ndescription: stub\n', 'utf8');
    fs.writeFileSync(path.join(rootDir, '.premise'), '', 'utf8');
    fs.mkdirSync(path.join(rootDir, 'plugins', 'paradigm'), { recursive: true });
    fs.writeFileSync(path.join(rootDir, 'plugins', 'paradigm', 'hooks.json'), '{}', 'utf8');
    const hook = path.join(rootDir, '.git', 'hooks', 'pre-push');
    fs.writeFileSync(hook, '#!/bin/sh\n# Paradigm pre-push hook - reindex history before pushing\n# Installed by: paradigm hooks install\nnpx paradigm history reindex\n');
    const lines: string[] = [];
    vi.spyOn(console, 'log').mockImplementation((...a: unknown[]) => { lines.push(a.join(' ')); });
    expect(await doctorCommand({ rootDir, homeDir: fakeHome })).toBe(false);
    expect(lines.join('\n')).toMatch(/Git pre-push hook[\s\S]*Outdated \(v1, current v4\) and still runs `npx paradigm`/);
    // Without the hook the same project is healthy.
    fs.rmSync(hook);
    expect(await doctorCommand({ quiet: true, rootDir, homeDir: fakeHome })).toBe(true);
  });

  it('detects missing .paradigm/', async () => {
    const { rootDir, cleanup: c } = createTempProject();
    cleanup = c;
    // Remove .paradigm directory
    fs.rmSync(path.join(rootDir, '.paradigm'), { recursive: true });
    const result = await doctorCommand({ quiet: true, rootDir });
    expect(result).toBe(false);
  });

  it('detects legacy .paradigm file', async () => {
    const { rootDir, cleanup: c } = createTempProject();
    cleanup = c;
    // Replace directory with file
    fs.rmSync(path.join(rootDir, '.paradigm'), { recursive: true });
    fs.writeFileSync(path.join(rootDir, '.paradigm'), 'version: 1.0', 'utf8');
    const result = await doctorCommand({ quiet: true, rootDir });
    // Legacy format results in 'warn' status, not 'ok', so not fully healthy
    expect(result).toBe(false);
  });

  it('detects invalid config.yaml', async () => {
    const { rootDir, cleanup: c } = createTempProject();
    cleanup = c;
    fs.writeFileSync(
      path.join(rootDir, '.paradigm', 'config.yaml'),
      '{{invalid yaml::: [',
      'utf8',
    );
    const result = await doctorCommand({ quiet: true, rootDir });
    expect(result).toBe(false);
  });

  it('detects missing specs directory', async () => {
    const { rootDir, cleanup: c } = createTempProject();
    cleanup = c;
    // No specs directory = missing status
    const result = await doctorCommand({ quiet: true, rootDir });
    expect(result).toBe(false);
  });

  it('detects stale scan index (>24h)', async () => {
    const { rootDir, cleanup: c } = createTempProject({ withScanIndex: true });
    cleanup = c;
    // Set mtime to 25 hours ago
    const indexPath = path.join(rootDir, '.paradigm', 'scan-index.json');
    const past = new Date(Date.now() - 25 * 60 * 60 * 1000);
    fs.utimesSync(indexPath, past, past);
    const result = await doctorCommand({ quiet: true, rootDir });
    expect(result).toBe(false);
  });

  it('detects missing root .purpose', async () => {
    const { rootDir, cleanup: c } = createTempProject({
      withSpecs: true,
      withDocs: true,
      withScanIndex: true,
    });
    cleanup = c;
    fs.mkdirSync(path.join(rootDir, '.paradigm', 'prompts'), { recursive: true });
    // No .purpose file at root
    const result = await doctorCommand({ quiet: true, rootDir });
    expect(result).toBe(false);
  });

  it('spec-presence check looks for probe.md (not legacy scan.md)', async () => {
    // Regression guard for the scan→probe rename. The template ships
    // `specs/probe.md`; doctor must check for that filename, not the legacy
    // `specs/scan.md`. A mismatch caused fresh projects to report
    // "Spec file not found" warnings for scan.md.
    const { rootDir, cleanup: c } = createTempProject({ withSpecs: true });
    cleanup = c;
    // createTempProject({ withSpecs: true }) writes logger.md, probe.md, symbols.md
    // (post-rename). Confirm the probe spec exists on disk.
    expect(fs.existsSync(path.join(rootDir, '.paradigm', 'specs', 'probe.md'))).toBe(true);
    expect(fs.existsSync(path.join(rootDir, '.paradigm', 'specs', 'scan.md'))).toBe(false);

    // Capture doctor output to verify no "Spec file not found" for either name.
    const consoleSpy = vi.spyOn(console, 'log').mockImplementation(() => {});
    await doctorCommand({ rootDir });
    const allOutput = consoleSpy.mock.calls.map((c) => c.join(' ')).join('\n');
    expect(allOutput).not.toMatch(/specs\/scan\.md.*not found/i);
    expect(allOutput).not.toMatch(/specs\/probe\.md.*not found/i);
  });

  it('classroom health: renders calmly with no certification data', async () => {
    // No .paradigm/events/classroom-certifications.jsonl → must not throw and
    // must show the calm "no certifications yet" line, never an error.
    const consoleSpy = vi.spyOn(console, 'log').mockImplementation(() => {});
    const writeSpy = vi.spyOn(process.stdout, 'write').mockImplementation(() => true);
    const { rootDir, cleanup: c } = createTempProject({
      withSpecs: true,
      withDocs: true,
      withPurpose: true,
      withScanIndex: true,
    });
    cleanup = c;
    await doctorCommand({ rootDir });
    const allOutput =
      consoleSpy.mock.calls.map((a) => a.join(' ')).join('\n') +
      '\n' +
      writeSpy.mock.calls.map((a) => String(a[0])).join('');
    expect(allOutput).toContain('Classroom / learning health');
    expect(allOutput).toMatch(/No certifications yet/i);
  });

  it('classroom health: shows the repeat-failure-rate with an overturned cert', async () => {
    const consoleSpy = vi.spyOn(console, 'log').mockImplementation(() => {});
    const writeSpy = vi.spyOn(process.stdout, 'write').mockImplementation(() => true);
    const { rootDir, cleanup: c } = createTempProject({
      withSpecs: true,
      withDocs: true,
      withPurpose: true,
      withScanIndex: true,
    });
    cleanup = c;
    const eventsDir = path.join(rootDir, '.paradigm', 'events');
    fs.mkdirSync(eventsDir, { recursive: true });
    // 1 overturned + 1 survived = 2 resolved → rate 0.5 (not above the 0.5
    // warn threshold, and resolved < floor of 3, so no WARN — but the block
    // and rate must render without throwing).
    fs.writeFileSync(
      path.join(eventsDir, 'classroom-certifications.jsonl'),
      [
        JSON.stringify({ agent: 'builder', entryId: 'e1', outcome: 'overturned' }),
        // an EVIDENCED survival (T-2026-11-03-001): exercised and probed, so it counts as resolved
        JSON.stringify({ agent: 'builder', entryId: 'e2', outcome: 'survived', exercise: { timesExercised: 2, adversarialProbes: 1 } }),
      ].join('\n') + '\n',
      'utf8',
    );
    await doctorCommand({ rootDir });
    const allOutput =
      consoleSpy.mock.calls.map((a) => a.join(' ')).join('\n') +
      '\n' +
      writeSpy.mock.calls.map((a) => String(a[0])).join('');
    expect(allOutput).toContain('Classroom / learning health');
    expect(allOutput).toContain('repeat-failure-rate');
    expect(allOutput).toMatch(/0\.5/);
    // S4: the rate names its population (these rows have no home or author: legacy).
    expect(allOutput).toContain('repeat-failure-rate [population: legacy-prior]');
    // S4: the census line per home, with the legacy count.
    expect(allOutput).toMatch(/Learning census\s+classroom-certifications: repo 2 \(legacy 2\) · user 0 · machine 0 · last write/);
    // The healthy "loop is correcting" advisory fires on the overturned cert.
    expect(allOutput).toMatch(/loop is correcting/i);
  });

  it('classroom health (ruling 6): an empty exercises ledger is said plainly, not a silent n/a', async () => {
    const consoleSpy = vi.spyOn(console, 'log').mockImplementation(() => {});
    const writeSpy = vi.spyOn(process.stdout, 'write').mockImplementation(() => true);
    const rootDir = healthyProject();
    const eventsDir = path.join(rootDir, '.paradigm', 'events');
    fs.mkdirSync(eventsDir, { recursive: true });
    fs.writeFileSync(
      path.join(eventsDir, 'classroom-certifications.jsonl'),
      JSON.stringify({ agent: 'builder', entryId: 'e1', outcome: 'pending', ts: '2026-01-01T00:00:00.000Z' }) + '\n',
      'utf8',
    );
    const output = async () => {
      consoleSpy.mockClear();
      writeSpy.mockClear();
      await doctorCommand({ rootDir, homeDir: fakeHome });
      return consoleSpy.mock.calls.map((a) => a.join(' ')).join('\n') + '\n' + writeSpy.mock.calls.map((a) => String(a[0])).join('');
    };
    const empty = await output();
    expect(empty).toContain('no exercise events recorded yet (spec sub-phase 1): no cert can survive');
    expect(empty).not.toContain('n/a (no certs resolved yet)');

    fs.writeFileSync(
      path.join(eventsDir, 'classroom-exercises.jsonl'),
      JSON.stringify({ ts: '2026-01-02T00:00:00.000Z', certEntryId: 'e1', orchestrationId: 'o1', agent: 'builder', kind: 'application' }) + '\n',
      'utf8',
    );
    const withRows = await output();
    expect(withRows).not.toContain('no exercise events recorded yet');
  });

  it('quiet mode suppresses doctor console output', async () => {
    const consoleSpy = vi.spyOn(console, 'log').mockImplementation(() => {});
    const { rootDir, cleanup: c } = createTempProject();
    cleanup = c;
    await doctorCommand({ quiet: true, rootDir });
    // Doctor's own output is suppressed; only the logger may emit info lines
    const doctorCalls = consoleSpy.mock.calls.filter(
      (args) => {
        const str = String(args[0]);
        return !str.includes('[doctor]') && !str.includes('[doctor:');
      },
    );
    expect(doctorCalls).toHaveLength(0);
  });
});

describe('doctorCommand ledger rows (#ledger-report)', () => {
  it('a long description, a missing path and a component with no file give three warn rows and the same result as before', { timeout: SHELL_TEST_TIMEOUT }, async () => {
    const rootDir = healthyProject();
    const before = await doctorCommand({ quiet: true, rootDir, homeDir: fakeHome });

    fs.mkdirSync(path.join(rootDir, 'src', 'ledger'), { recursive: true });
    fs.writeFileSync(path.join(rootDir, 'src', 'ledger', 'real.ts'), "import { gone } from './gone.js';\nexport const real = gone;\n", 'utf8');
    fs.writeFileSync(
      path.join(rootDir, 'src', 'ledger', '.purpose'),
      [
        'version: "2.0"',
        'components:',
        '  ledger-long:',
        `    description: ${'word '.repeat(900)}`, // 4,500 characters
        '    path: real.ts',
        '  ledger-missing:',
        '    description: Names a file that was deleted.',
        '    path: old.ts',
        '  ledger-nofile:',
        '    description: Names no file.',
        '    traps: { not: a list }',
        '',
      ].join('\n'),
      'utf8',
    );

    const lines: string[] = [];
    vi.spyOn(process.stdout, 'write').mockImplementation((chunk: unknown) => { lines.push(String(chunk)); return true; });
    const after = await doctorCommand({ json: true, rootDir, homeDir: fakeHome });
    vi.restoreAllMocks();
    const report = JSON.parse(lines.join(''));

    const row = (name: string) => report.checks.find((c: { name: string }) => c.name === name);
    expect(row('Ledger description size')).toMatchObject({ status: 'warn', measure: true });
    expect(row('Ledger description size').message).toMatch(/median [\d,]+ chars, p90 [\d,]+; 1 over 4,000; largest #ledger-long 4,499 \(src\/ledger\/\.purpose\)/);
    expect(row('Ledger paths')).toMatchObject({ status: 'warn' });
    expect(row('Ledger paths').message).toContain('#ledger-missing → old.ts');
    expect(row('Ledger edges')).toMatchObject({ status: 'warn' });
    expect(row('Ledger edges').message).toMatch(/components name no file.*import-edges\.json has not been built/);
    expect(row('Ledger traps and checks').message).toContain('#ledger-nofile traps');
    expect(report.checks.filter((c: { name: string; status: string }) => c.name.startsWith('Ledger')).every((c: { status: string }) => c.status === 'warn')).toBe(true);

    // --json carries the full lists.
    expect(report.ledger.descriptions.over).toEqual([{ symbol: '#ledger-long', chars: 4499, purposeFile: 'src/ledger/.purpose' }]);
    expect(report.ledger.paths.missing).toEqual([{ symbol: '#ledger-missing', key: 'path', path: 'old.ts', purposeFile: 'src/ledger/.purpose' }]);
    expect(report.ledger.edges.withoutFile).toEqual(expect.arrayContaining(['#ledger-missing', '#ledger-nofile']));

    // A measurement never changes the result, and doctor writes nothing (it is read-only).
    expect(before).toBe(true);
    expect(after).toBe(before);
    expect(report.healthy).toBe(true);
    expect(fs.existsSync(path.join(rootDir, '.paradigm', 'import-edges.json'))).toBe(false);

    // 9.0: the work map row. With no map.json it says so and counts nothing.
    expect(row('Work map')).toMatchObject({ status: 'ok', measure: true, fix: 'run paradigm reindex' });
    expect(row('Work map').message).toMatch(/map\.json has not been built/);
    expect(report.ledger.map).toEqual({ state: 'absent' });
    expect(fs.existsSync(path.join(rootDir, '.paradigm', 'map.json'))).toBe(false);
  });

  // @covers #ledger-report:round-trip seen output
  it('the work map row counts ownership, ways in, obligations and tags, and an invalid tag never changes the result', async () => {
    const rootDir = healthyProject();
    const before = await doctorCommand({ quiet: true, rootDir, homeDir: fakeHome });
    const AT = '@';
    fs.mkdirSync(path.join(rootDir, 'src', 'shop'), { recursive: true });
    fs.writeFileSync(path.join(rootDir, 'src', 'shop', 'cart.ts'), 'export const cart = 1;\n', 'utf8');
    fs.writeFileSync(path.join(rootDir, 'src', 'shop', 'PriceTable.ts'), 'export const prices = 1;\n', 'utf8');
    fs.writeFileSync(path.join(rootDir, 'src', 'shop', 'loose.ts'), 'export const loose = 1;\n', 'utf8');
    fs.writeFileSync(
      path.join(rootDir, 'src', 'shop', '.purpose'),
      [
        'version: "2.0"',
        'components:',
        '  cart:',
        '    description: The cart.',
        '    path: cart.ts',
        '  price-table:',
        '    description: Prices. Names no file; one file has its name.',
        'flows:',
        '  buy:',
        '    description: A person buys what is in the cart.',
        "    steps: ['#cart', '#price-table']",
        "    ways_in: ['ui:/cart']",
        '    situations:',
        '      - id: empty-cart',
        '        when: A person presses buy with nothing in the cart.',
        '        expect:',
        '          - { medium: rendered, text: The button is disabled. }',
        '      - id: minted',
        '        when: Somebody typed the word confirmed.',
        '        expect:',
        '          - { medium: record, text: Nothing. }',
        '        source: confirmed',
        '',
      ].join('\n'),
      'utf8',
    );
    fs.writeFileSync(
      path.join(rootDir, 'src', 'shop', 'buy.test.ts'),
      [`// ${AT}covers $buy:empty-cart behind ui:/cart`, "it('disables the button', () => {});", `// ${AT}covers #nobody:round-trip seen record`, ''].join('\n'),
      'utf8',
    );
    const { aggregateFromDirectory } = await import('@a-company/premise-core');
    const { rebuildWorkMap } = await import('../../../paradigm-mcp/src/utils/work-map-store.js');
    rebuildWorkMap({ rootDir, aggregation: await aggregateFromDirectory(rootDir) });

    const lines: string[] = [];
    vi.spyOn(process.stdout, 'write').mockImplementation((chunk: unknown) => { lines.push(String(chunk)); return true; });
    const after = await doctorCommand({ json: true, rootDir, homeDir: fakeHome });
    vi.restoreAllMocks();
    const report = JSON.parse(lines.join(''));
    const row = report.checks.find((c: { name: string }) => c.name === 'Work map');

    expect(row).toMatchObject({ status: 'warn', measure: true });
    expect(row.message).toMatch(/derived by name/);
    expect(row.message).toMatch(/ways in: \d+ derived \(cli \d+, mcp \d+, http \d+, hook \d+\), 1 recorded/);
    expect(row.message).toMatch(/preserves 1 of which 1 handler only/);
    expect(row.message).toMatch(/tags: 1 valid, 1 invalid, in 1 of \d+ test files/);
    expect(row.message).not.toMatch(/\b(covered|safe|complete)\b/);

    const map = report.ledger.map;
    expect(map.state).toBe('built');
    expect(map.stats.components).toMatchObject({ derivedName: 1 });
    // A confirmed source with no ref is read as assumed and counted as read down.
    expect(map.stats.situations).toMatchObject({ total: 2, confirmed: 0, assumed: 2, ignored: 1 });
    expect(map.invalidTags).toEqual([expect.objectContaining({ file: 'src/shop/buy.test.ts', line: 3, issue: 'unknown-symbol' })]);
    expect(map.unownedFiles).toBeGreaterThanOrEqual(1);
    expect(map.notScanned.join(' ')).toMatch(/never derived/);

    // A measurement never changes the result.
    expect(after).toBe(before);
    expect(report.healthy).toBe(true);
  });
});

describe('doctorCommand 8.5 rows: founder-tier count, pre-8.5 hooks, team funnel', () => {
  async function report(rootDir: string): Promise<{ healthy: boolean; checks: Array<{ name: string; status: string; message: string; fix?: string; measure?: boolean }> }> {
    const lines: string[] = [];
    vi.spyOn(process.stdout, 'write').mockImplementation((chunk: unknown) => { lines.push(String(chunk)); return true; });
    await doctorCommand({ json: true, rootDir, homeDir: fakeHome });
    vi.restoreAllMocks();
    return JSON.parse(lines.join(''));
  }

  it('prints the founder-tier notebook count as a measure row; a project file cannot claim the tier', async () => {
    const rootDir = healthyProject();
    const count = async (): Promise<[number, number]> => {
      const row = (await report(rootDir)).checks.find((c) => c.name === 'Notebook founder tier');
      expect(row).toMatchObject({ status: 'ok', measure: true });
      const m = row!.message.match(/^(\d+) of (\d+) notebook entr(?:y|ies) rank in the founder tier$/);
      expect(m, row!.message).not.toBeNull();
      return [Number(m![1]), Number(m![2])];
    };
    const [founderBefore, totalBefore] = await count();
    const dir = path.join(rootDir, '.paradigm', 'notebooks', 'builder');
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'nb-claims-founder.yaml'), 'id: nb-claims-founder\ncontext: x\nsnippet: y\nconcepts: [x]\nconfidence: 0.9\nprovenance:\n  source: founder\n', 'utf8');
    // one more entry, and no more founder-tier entries: the claim sits in the project directory
    expect(await count()).toEqual([founderBefore, totalBefore + 1]);
  });

  it('warns when settings still runs the prompt gate or the team gate predates 8.5, and names the fix', { timeout: SHELL_TEST_TIMEOUT }, async () => {
    const rootDir = healthyProject();
    expect((await report(rootDir)).checks.find((c) => c.name === 'Claude Code hooks (8.5)')).toBeUndefined();
    fs.mkdirSync(path.join(rootDir, '.claude', 'hooks'), { recursive: true });
    fs.writeFileSync(path.join(rootDir, '.claude', 'hooks', 'paradigm-team-gate.sh'), '#!/bin/sh\n# Paradigm Claude Code PreToolUse — Team Edit Gate (advisory tier)\nexit 0\n', 'utf8');
    fs.writeFileSync(path.join(rootDir, '.claude', 'settings.json'), JSON.stringify({
      hooks: {
        PreToolUse: [{ matcher: 'Write|Edit', hooks: [{ type: 'command', command: 'bash "$CLAUDE_PROJECT_DIR/.claude/hooks/paradigm-team-gate.sh"' }] }],
        UserPromptSubmit: [{ hooks: [{ type: 'command', command: 'bash "$CLAUDE_PROJECT_DIR/.claude/hooks/paradigm-prompt-gate.sh"' }] }],
      },
    }), 'utf8');
    const row = (await report(rootDir)).checks.find((c) => c.name === 'Claude Code hooks (8.5)');
    expect(row).toMatchObject({ status: 'warn', fix: 'paradigm hooks install' });
    expect(row!.message).toContain('retired prompt gate');
    expect(row!.message).toContain('predates 8.5');
    expect(row!.message).toContain('MultiEdit');
    expect((await report(rootDir)).checks.find((c) => c.name === 'Claude Code team gate')).toBeUndefined();
    // a file under the team gate's name that Paradigm did not write: reported, since the installer leaves it
    fs.writeFileSync(path.join(rootDir, '.claude', 'hooks', 'paradigm-team-gate.sh'), '#!/bin/sh\n# mine\nexit 0\n', 'utf8');
    const foreign = (await report(rootDir)).checks.find((c) => c.name === 'Claude Code team gate');
    expect(foreign).toMatchObject({ status: 'warn' });
    expect(foreign!.message).toContain('not a Paradigm script');
    expect(foreign!.fix).toContain('--force');
  });

  it('team funnel line: first edits, reminders, delegations and the per-session rate; `eligible` only while the window holds some', async () => {
    const rootDir = healthyProject();
    const now = new Date().toISOString();
    const log = path.join(rootDir, '.paradigm', 'events', 'team-funnel.jsonl');
    fs.mkdirSync(path.dirname(log), { recursive: true });
    const rows = [
      `{"timestamp":"${now}","type":"edit-advisory","source":"team-gate","file":"a.ts","session":"s1","slice":"full","reminded":true}`,
      `{"timestamp":"${now}","type":"edit-advisory","source":"team-gate","file":"a.ts","session":"s1","agent_type":"paradigm:builder","slice":"full","reminded":false}`,
      `{"timestamp":"${now}","type":"edit-advisory","source":"team-gate","file":"b.ts","session":"s2","slice":"none","reminded":true}`,
      `{"timestamp":"${now}","type":"delegation","source":"delegation-hook","subagent":"paradigm:builder","credited":true,"session":"s1"}`,
    ];
    fs.writeFileSync(log, rows.join('\n') + '\n', 'utf8');
    const line = (await report(rootDir)).checks.find((c) => c.name === 'Team funnel (30d)');
    expect(line).toMatchObject({ status: 'info' });
    expect(line!.message).toBe('first edits 2 (+1 subagent) · reminders 2 · delegations 1 · orchestrated 0 · solo 0 · bypass 0 · invocation per session 50% (1/2) · by event n/a · legible n/a');

    // first edits the hook saw only after a Bash command wrote the file are split out
    fs.appendFileSync(log, `{"timestamp":"${now}","type":"edit-advisory","source":"team-gate","channel":"bash","file":"c.ts","session":"s1","agent_type":"paradigm:tester","slice":"full","reminded":false}\n`);
    const shell = (await report(rootDir)).checks.find((c) => c.name === 'Team funnel (30d)');
    expect(shell!.message).toMatch(/^first edits 2 \(\+2 subagent; 1 through the shell\) · reminders 2 /);
    fs.writeFileSync(log, rows.join('\n') + '\n', 'utf8');

    // a legacy prompt-gate row in the window brings `eligible` back; two bypasses against one delegation warn
    fs.appendFileSync(log, [
      `{"timestamp":"${now}","type":"eligible","source":"prompt-gate","matched":"implement"}`,
      `{"timestamp":"${now}","type":"bypass","source":"stop-hook","magnitude":4,"session":"s2"}`,
      `{"timestamp":"${now}","type":"bypass","source":"stop-hook","magnitude":4,"session":"s3"}`,
    ].join('\n') + '\n');
    const legacy = (await report(rootDir)).checks.find((c) => c.name === 'Team funnel (30d)');
    expect(legacy!.message).toMatch(/^eligible 1 · first edits 2 /);
    expect(legacy!.message).toContain('bypass 2');
    expect(legacy).toMatchObject({ status: 'warn', fix: 'Delegate large changes to a team agent with the Agent tool, or declare `paradigm solo <reason>`' });
  });
});

describe('doctorCommand 9.0 rows: Relay and Receipt liveness (#relay)', () => {
  type Row = { name: string; status: string; message: string; fix?: string; measure?: boolean };
  async function report(rootDir: string): Promise<{ healthy: boolean; checks: Row[] }> {
    const lines: string[] = [];
    vi.spyOn(process.stdout, 'write').mockImplementation((chunk: unknown) => { lines.push(String(chunk)); return true; });
    await doctorCommand({ json: true, rootDir, homeDir: fakeHome });
    vi.restoreAllMocks();
    return JSON.parse(lines.join(''));
  }
  const now = new Date().toISOString();
  const run = (id: string, state: 'parsed' | 'none', tier = 'haiku') => ({
    timestamp: now, run: id, session: 'sess-1', agent_type: 'paradigm:builder', tier, event: 'subagent-stop', attempt: 1, asked: false,
    receipt: { state, present: state === 'parsed', parsed: state === 'parsed', unparsed: 0 }, blockers: 0, flags: 0,
  });

  it('with no agent returns both rows are info, and nothing else about doctor changes', async () => {
    const rootDir = healthyProject();
    const r = await report(rootDir);
    expect(r.checks.find((c) => c.name === 'Relay')).toEqual({ name: 'Relay', status: 'info', message: 'no flags from agent receipts in 30 days', measure: true });
    expect(r.checks.find((c) => c.name === 'Receipt liveness')).toEqual({ name: 'Receipt liveness', status: 'info', message: 'no returns from Paradigm agents recorded in 30 days', measure: true });
    expect(r.healthy).toBe(true);
  });

  it('agent returns with no receipt parsed is a FAIL line that does not flip the result; one parsed receipt clears it', async () => {
    const rootDir = healthyProject();
    appendLearningRows('agent-runs', rootDir, [run('r-00000001', 'none'), run('r-00000002', 'none', 'sonnet')]);
    // a team agent Paradigm does not own was never given the form: its returns are not counted
    appendLearningRows('agent-runs', rootDir, [{ ...run('r-00000009', 'none'), agent_type: 'atelier-mika', owned: false }]);
    const failing = await report(rootDir);
    const row = failing.checks.find((c) => c.name === 'Receipt liveness')!;
    expect(row).toMatchObject({ status: 'warn', measure: true });
    expect(row.message).toBe('FAIL: 0 of 2 Paradigm agent returns carried a parsed receipt (30d) · none 2 · unread 0 · asked once 0 · by tier: haiku 0/1, sonnet 0/1');
    expect(row.fix).toContain('paradigm hooks install --claude-code');
    expect(failing.healthy).toBe(true); // a measurement never fails the check

    appendLearningRows('agent-runs', rootDir, [run('r-00000003', 'parsed')]);
    const live = (await report(rootDir)).checks.find((c) => c.name === 'Receipt liveness')!;
    expect(live).toMatchObject({ status: 'ok', measure: true });
    expect(live.message).toMatch(/^1 of 3 Paradigm agent returns carried a parsed receipt \(30d\)/);
  });

  it('the Relay row collapses flags on code and target, counts blockers, and never prints what an agent wrote', async () => {
    const rootDir = healthyProject();
    const flag = (runId: string, over: Record<string, unknown> = {}) => ({
      timestamp: now, run: runId, agent_type: 'paradigm:builder', code: 'tool-missing', target: 'paradigm_ripple', text: 'SECRET-WORDING one', severity: 'drawback', ...over,
    });
    appendLearningRows('flags', rootDir, [flag('r-00000001'), flag('r-00000002', { agent_type: 'paradigm:tester', text: 'SECRET-WORDING two' })]);
    const quiet = await report(rootDir);
    expect(quiet.checks.find((c) => c.name === 'Relay')).toEqual({
      name: 'Relay', status: 'ok', measure: true,
      message: '1 open key (2 flags, 30d) · top: tool-missing paradigm_ripple x2 (builder, tester) · blockers in 7d: 0 · raised 3+ times across 2+ sessions: 0',
    });
    appendLearningRows('flags', rootDir, [flag('r-00000003', { code: 'cannot-observe', target: 'ui', severity: 'blocker' })]);
    const loud = await report(rootDir);
    expect(loud.checks.find((c) => c.name === 'Relay')).toMatchObject({ status: 'warn', measure: true, fix: 'paradigm relay' });
    expect(loud.checks.find((c) => c.name === 'Relay')!.message).toContain('blockers in 7d: 1');
    expect(JSON.stringify(loud)).not.toContain('SECRET-WORDING');
    expect(loud.healthy).toBe(true);
    // rows live in the user and machine homes: doctor read them and the repo holds none
    expect(fs.existsSync(path.join(rootDir, '.paradigm', 'events', 'flags.jsonl'))).toBe(false);
  });
});

describe('doctorCommand Paradigm version row (#migration-runner)', () => {
  const rows = async (rootDir: string): Promise<{ healthy: boolean; checks: Array<{ name: string; status: string; message: string; fix?: string }> }> => {
    const chunks: string[] = [];
    const spy = vi.spyOn(process.stdout, 'write').mockImplementation((c: string | Uint8Array) => { chunks.push(String(c)); return true; });
    try {
      await doctorCommand({ rootDir, json: true, homeDir: fakeHome });
    } finally {
      spy.mockRestore();
    }
    return JSON.parse(chunks.join('').slice(chunks.join('').indexOf('{')));
  };

  it('warns with the versions and the pending count while steps are pending, is ok after a migrate, and counts the worklist', async () => {
    const rootDir = healthyProject();
    fs.writeFileSync(path.join(rootDir, '.purpose'), `version: "2.0"\ncomponents:\n  big:\n    description: ${'x'.repeat(4100)}\n`, 'utf8');
    const before = await rows(rootDir);
    const row = before.checks.find((c) => c.name === 'Paradigm version')!;
    expect(row.status).toBe('warn');
    expect(row.message).toMatch(/^project migrated with never, CLI is \d+\.\d+\.\d+\S*, \d+ steps? pending \(/);
    expect(row.message).toContain('instruction-files');
    expect(row.fix).toContain('paradigm migrate');
    const worklist = before.checks.find((c) => c.name === 'Migration worklist')!;
    expect(worklist.message).toMatch(/^\d+ items? left for a person or an agent \(description-over-size 1[,)]/);
    expect(worklist.fix).toBe('paradigm migrate --worklist');
    // doctor read the status: it migrated nothing
    expect(fs.existsSync(path.join(rootDir, '.paradigm', 'migrate.yaml'))).toBe(false);

    const { migrateRoot } = await import('./migrate/runner.js');
    await migrateRoot(rootDir, { apply: true });
    const after = await rows(rootDir);
    const ok = after.checks.find((c) => c.name === 'Paradigm version')!;
    expect(ok.status, ok.message).toBe('ok');
    expect(ok.message).toMatch(/^project migrated with (\S+), CLI is \1, 0 steps pending$/);
  }, 120_000);

  it('pending steps are a warning, not an issue: a healthy project stays healthy', async () => {
    const rootDir = healthyProject();
    const { healthy, checks } = await rows(rootDir);
    expect(checks.find((c) => c.name === 'Paradigm version')?.status).toBe('warn');
    expect(healthy).toBe(true);
  }, 60_000);
});

describe('doctorCommand — what it tells a newcomer to run', () => {
  /** Run doctor (not quiet) and return everything it printed. */
  async function doctorOutput(rootDir: string): Promise<string> {
    const lines: string[] = [];
    vi.spyOn(console, 'log').mockImplementation((...a: unknown[]) => { lines.push(a.join(' ')); });
    await doctorCommand({ rootDir, homeDir: fakeHome });
    return lines.join('\n');
  }

  it('an uninitialised directory is told to run `paradigm shift`, not `paradigm init`', async () => {
    const { rootDir, cleanup: c } = createTempProject();
    cleanup = c;
    fs.rmSync(path.join(rootDir, '.paradigm'), { recursive: true });
    const text = await doctorOutput(rootDir);
    expect(text).toMatch(/Not initialized[\s\S]*?Fix: paradigm shift/);
    expect(text).not.toMatch(/Fix: paradigm init\b/);
  });

  it('does not point at a troubleshooting guide that is not there', async () => {
    const { rootDir, cleanup: c } = createTempProject();
    cleanup = c;
    fs.rmSync(path.join(rootDir, '.paradigm'), { recursive: true });
    const text = await doctorOutput(rootDir);
    expect(text).not.toContain('troubleshooting.md');
    expect(text).toContain('paradigm doctor --explain');
  });

  it('names the troubleshooting guide when the project has one', async () => {
    const { rootDir, cleanup: c } = createTempProject();
    cleanup = c;
    fs.mkdirSync(path.join(rootDir, '.paradigm', 'docs'), { recursive: true });
    fs.writeFileSync(path.join(rootDir, '.paradigm', 'docs', 'troubleshooting.md'), '# Troubleshooting\n', 'utf8');
    const text = await doctorOutput(rootDir);
    expect(text).toContain('Troubleshooting guide: .paradigm/docs/troubleshooting.md');
  });
});
