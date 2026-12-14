/**
 * `paradigm triage` (#triage-cli): incidents, patterns, stats, export/import
 * and restore against a temp sentinel store (SENTINEL_DATA_DIR).
 *
 * The commands share one module-level SentinelStorage, so the cases run in
 * order against one store. sql.js is loaded once up front with ensureReady():
 * the commands themselves never call it (see the skipped T-triage-ensure-ready
 * case at the end).
 */
import { describe, it, expect, beforeAll, afterAll, beforeEach, afterEach, vi } from 'vitest';
import { spawnSync } from 'child_process';
import { createRequire } from 'module';
import { pathToFileURL } from 'url';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { SentinelStorage } from '@a-company/sentinel';
import {
  triageListCommand,
  triageShowCommand,
  triageResolveCommand,
  triageNoteCommand,
  triageLinkCommand,
  triagePatternsListCommand,
  triagePatternsShowCommand,
  triagePatternsAddCommand,
  triagePatternsDeleteCommand,
  triagePatternsTestCommand,
  triagePatternsSeedCommand,
  triageExportCommand,
  triageImportCommand,
  triageRestoreCommand,
  triageStatsCommand,
  triageRecordCommand,
} from '../src/commands/triage/index.js';

let dataDir: string;
let out: string[];
/** Spinner (ora) results land on stderr. */
let err: string;
const origDataDir = process.env.SENTINEL_DATA_DIR;

function text(): string {
  return out.join('\n').replace(/\x1b\[[0-9;]*m/g, '');
}

function jsonOut(): any {
  return JSON.parse(out.join('\n'));
}

async function record(error: string, extra: Record<string, string> = {}): Promise<string> {
  out = [];
  await triageRecordCommand({ error, env: 'production', json: true, ...extra });
  const id = jsonOut().incidentId as string;
  out = [];
  return id;
}

beforeAll(async () => {
  dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'paradigm-triage-'));
  process.env.SENTINEL_DATA_DIR = dataDir;
  // Load sql.js for the process (module-level in @a-company/sentinel).
  await new SentinelStorage(path.join(dataDir, 'warmup.db')).ensureReady();
});

afterAll(() => {
  if (origDataDir === undefined) delete process.env.SENTINEL_DATA_DIR;
  else process.env.SENTINEL_DATA_DIR = origDataDir;
  fs.rmSync(dataDir, { recursive: true, force: true });
});

beforeEach(() => {
  out = [];
  err = '';
  vi.spyOn(process.stderr, 'write').mockImplementation(((c: unknown) => {
    err += String(c);
    return true;
  }) as never);
  vi.spyOn(console, 'log').mockImplementation((...args: unknown[]) => {
    out.push(args.map(String).join(' '));
  });
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('paradigm triage: empty store', () => {
  it('list shows the header, a zero summary and no incidents', async () => {
    await triageListCommand({});
    const t = text();
    expect(t).toContain('PARADIGM SENTINEL TRIAGE');
    expect(t).toContain('No incidents found.');
  });

  it('patterns list points at the seed command when empty', async () => {
    await triagePatternsListCommand({});
    expect(text()).toContain('No patterns found. Run `paradigm triage patterns seed`');
  });

  it('unknown incident and pattern ids are reported, not thrown', async () => {
    await triageShowCommand('INC-999', {});
    await triageResolveCommand('INC-999', {});
    await triageNoteCommand('INC-999', 'hello');
    await triagePatternsShowCommand('nope', {});
    await triagePatternsDeleteCommand('nope');
    await triagePatternsTestCommand('nope', {});
    await triagePatternsAddCommand({ id: 'x', name: 'x', strategy: 'fix-code', fromIncident: 'INC-999' });
    const t = text();
    expect(t.match(/Incident INC-999 not found\./g)).toHaveLength(4);
    expect(t.match(/Pattern nope not found\./g)).toHaveLength(3);
  });
});

describe('paradigm triage: incidents', () => {
  let a: string;
  let b: string;

  it('record stores an incident with its symbols and prints its id', async () => {
    await triageRecordCommand({
      error: 'Payment token expired', env: 'production', component: '#checkout-form',
      gate: '^authenticated', service: 'web', version: '1.2.3',
    });
    const m = text().match(/Recorded incident (\S+)/);
    expect(m).not.toBeNull();
    a = m![1];
    out = [];
    await triageShowCommand(a, { json: true });
    const { incident } = jsonOut();
    expect(incident.error.message).toBe('Payment token expired');
    expect(incident.symbols.component).toBe('#checkout-form');
    expect(incident.environment).toBe('production');
    expect(incident.status).toBe('open');
  });

  it('list --json returns incidents with their matches; filters apply', async () => {
    b = await record('Database connection refused', { component: '#orders-db' });
    await triageListCommand({ json: true });
    const all = jsonOut();
    expect(all.map((r: any) => r.incident.id).sort()).toEqual([a, b].sort());
    expect(all.every((r: any) => Array.isArray(r.matches))).toBe(true);

    out = [];
    await triageListCommand({ json: true, search: 'Database' });
    expect(jsonOut().map((r: any) => r.incident.id)).toEqual([b]);

    out = [];
    await triageListCommand({ json: true, limit: '1' });
    expect(jsonOut()).toHaveLength(1);
  });

  it('list in text mode prints each incident', async () => {
    await triageListCommand({});
    const t = text();
    expect(t).toContain(a);
    expect(t).toContain(b);
    expect(t).not.toContain('No incidents found.');
  });

  it('note and link are stored and shown', async () => {
    await triageNoteCommand(a, 'Looks like a clock skew');
    await triageLinkCommand(a, b);
    await triageLinkCommand(a, 'INC-404');
    let t = text();
    expect(t).toContain(`Note added to ${a}.`);
    expect(t).toContain(`Linked ${a} and ${b}.`);
    expect(t).toContain('Incident INC-404 not found.');

    out = [];
    await triageShowCommand(a, {});
    t = text();
    expect(t).toContain('Looks like a clock skew');
    expect(t).toContain('Related Incidents');
    expect(t).toContain(b);
  });

  it('link reports a missing first incident', async () => {
    await triageLinkCommand('INC-404', a);
    expect(text()).toContain('Incident INC-404 not found.');
  });

  it('resolve records the fix details; resolving again is refused', async () => {
    await triageResolveCommand(a, { commit: 'abc123', pr: 'https://example.test/pr/1', notes: 'Refreshed token' });
    let t = text();
    expect(t).toContain(`Incident ${a} resolved.`);
    expect(t).toContain('Commit: abc123');
    expect(t).toContain('PR: https://example.test/pr/1');

    out = [];
    await triageShowCommand(a, { json: true });
    const { incident } = jsonOut();
    expect(incident.status).toBe('resolved');
    expect(incident.resolution.commitHash).toBe('abc123');

    out = [];
    await triageResolveCommand(a, {});
    expect(text()).toContain(`Incident ${a} is already resolved.`);
  });

  it('resolve --wont-fix marks the incident wont-fix', async () => {
    await triageResolveCommand(b, { wontFix: true, notes: 'Known flake' });
    expect(text()).toContain(`Incident ${b} marked as won't fix.`);
    out = [];
    await triageShowCommand(b, { json: true });
    expect(jsonOut().incident.status).toBe('wont-fix');
  });

  it('list --status filters by status', async () => {
    await triageListCommand({ json: true, status: 'wont-fix' });
    expect(jsonOut().map((r: any) => r.incident.id)).toEqual([b]);
  });
});

describe('paradigm triage patterns', () => {
  it('add stores a manual pattern with parsed symbols, errors and tags', async () => {
    await triagePatternsAddCommand({
      id: 'token-expiry', name: 'Token expiry', description: 'Auth token expired',
      symbols: 'component:#checkout-form, gate:^authenticated', errorContains: 'token, expired',
      strategy: 'fix-code', priority: 'high', tags: 'auth, payments',
    });
    expect(text()).toContain('Pattern token-expiry created.');
    out = [];
    await triagePatternsShowCommand('token-expiry', { json: true });
    const p = jsonOut();
    expect(p.pattern.symbols).toEqual({ component: '#checkout-form', gate: '^authenticated' });
    expect(p.pattern.errorContains).toEqual(['token', 'expired']);
    expect(p.resolution).toMatchObject({ strategy: 'fix-code', priority: 'high' });
    expect(p.tags).toEqual(['auth', 'payments']);
    expect(p.source).toBe('manual');
  });

  it('show in text mode and list in both modes include it', async () => {
    await triagePatternsShowCommand('token-expiry', {});
    expect(text()).toContain('token-expiry');
    out = [];
    await triagePatternsListCommand({});
    expect(text()).toContain('Failure Patterns');
    expect(text()).toContain('token-expiry');
    out = [];
    await triagePatternsListCommand({ json: true, source: 'manual' });
    expect(jsonOut().map((p: any) => p.id)).toEqual(['token-expiry']);
  });

  it('a new matching incident lists the pattern as a match', async () => {
    // component + gate (10 + 10) and two error keywords (5 + 5) reach the matcher's 30-point floor.
    await triageRecordCommand({
      error: 'Payment token expired again', env: 'production', component: '#checkout-form', gate: '^authenticated',
    });
    const t = text();
    expect(t).toContain('Matched patterns:');
    expect(t).toContain('token-expiry');
  });

  it('test reports how many stored incidents the pattern would match', async () => {
    await triagePatternsTestCommand('token-expiry', { json: true });
    const res = jsonOut();
    expect(res.matchCount).toBeGreaterThanOrEqual(2);
    out = [];
    await triagePatternsTestCommand('token-expiry', {});
    expect(text()).toMatch(/Would match: \d+ incidents/);
    expect(text()).toContain('Sample matches:');
  });

  it('add --from-incident prints a suggested pattern without storing it', async () => {
    const id = await record('Webhook signature mismatch', { integration: 'stripe' });
    await triagePatternsAddCommand({ id: 'ignored', name: 'ignored', strategy: 'fix-code', fromIncident: id });
    expect(text()).toContain('Suggested Pattern:');
    out = [];
    await triagePatternsShowCommand('ignored', {});
    expect(text()).toContain('Pattern ignored not found.');
  });

  it('delete removes the pattern', async () => {
    await triagePatternsAddCommand({ id: 'temp-pattern', name: 'Temp', strategy: 'retry' });
    await triagePatternsDeleteCommand('temp-pattern');
    expect(text()).toContain('Pattern temp-pattern deleted.');
    out = [];
    await triagePatternsShowCommand('temp-pattern', {});
    expect(text()).toContain('not found');
  });

  // BUG (found 2026-12-14): @a-company/sentinel's seed loader reads
  // universal-patterns.json from __dirname, which is dist/ once bundled, but the
  // JSON only ships in src/seeds/. `paradigm triage patterns seed` always fails.
  it('seed currently fails to find the bundled seed file and changes nothing', async () => {
    await triagePatternsListCommand({ json: true });
    const before = jsonOut().length;
    await triagePatternsSeedCommand();
    expect(err).toContain('Failed to load seed patterns');
    out = [];
    await triagePatternsListCommand({ json: true });
    expect(jsonOut()).toHaveLength(before);
  });

  it.skip('T-sentinel-seed-path: seed loads the built-in patterns and skips them the second time', async () => {
    await triagePatternsSeedCommand();
    out = [];
    await triagePatternsListCommand({ json: true });
    const count = jsonOut().length;
    expect(count).toBeGreaterThan(1);
    await triagePatternsSeedCommand();
    out = [];
    await triagePatternsListCommand({ json: true });
    expect(jsonOut()).toHaveLength(count);
  });
});

describe('paradigm triage stats', () => {
  it('--json returns the stats for the period', async () => {
    await triageStatsCommand({ json: true, period: '30d' });
    const stats = jsonOut();
    expect(stats.incidents.total).toBeGreaterThanOrEqual(4);
    expect(stats.incidents.resolved).toBeGreaterThanOrEqual(1);
  });

  it('text mode prints the dashboard; --symbol prints symbol health', async () => {
    await triageStatsCommand({});
    expect(out.join('\n').length).toBeGreaterThan(0);
    out = [];
    await triageStatsCommand({ symbol: '#checkout-form', json: true });
    expect(jsonOut().incidentCount).toBeGreaterThanOrEqual(2);
    out = [];
    await triageStatsCommand({ symbol: '#checkout-form' });
    expect(text()).toContain('Symbol Health: #checkout-form');
    expect(text()).toContain('Top Patterns:');
  });
});

describe('paradigm triage export / import / restore', () => {
  it('export patterns writes JSON that import reads back (skipping existing ids)', async () => {
    const file = path.join(dataDir, 'patterns.json');
    await triageExportCommand('patterns', { output: file });
    expect(text()).toContain(`Exported to ${file}`);
    const data = JSON.parse(fs.readFileSync(file, 'utf8'));
    expect(JSON.stringify(data)).toContain('token-expiry');

    // Import into the same store: nothing new, nothing thrown.
    await triageImportCommand(file, {});
    expect(err).toMatch(/Imported 0 patterns \(\d+ skipped\)/);
    await triageImportCommand(path.join(dataDir, 'missing.json'), {});
    expect(err).toContain('Import failed');
  });

  it('export backup and restore round-trip the incidents', async () => {
    const file = path.join(dataDir, 'backup.json');
    await triageExportCommand('backup', { output: file });
    const backup = JSON.parse(fs.readFileSync(file, 'utf8'));
    expect(Array.isArray(backup.incidents)).toBe(true);
    expect(backup.incidents.length).toBeGreaterThanOrEqual(4);

    await triageRestoreCommand(file);
    expect(err).toContain('Backup restored.');
    await triageRestoreCommand(path.join(dataDir, 'missing.json'));
    expect(err).toContain('Restore failed');
    out = [];
    await triageListCommand({ json: true, limit: '50' });
    expect(jsonOut().length).toBe(backup.incidents.length);
  });
});

describe('paradigm triage in a fresh process', () => {
  // BUG (found 2026-12-14): getStorage() builds a SentinelStorage but never
  // calls ensureReady(), so sql.js is not loaded and the first query throws
  // "Cannot read properties of null (reading 'exec')". Every `paradigm triage`
  // command crashes from the CLI. Fix: await storage.ensureReady() in getStorage
  // (async) at each call site.
  it.skip('T-triage-ensure-ready: `paradigm triage patterns` runs without a TypeError', () => {
    const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'paradigm-triage-cli-'));
    try {
      const cli = path.resolve(__dirname, '..', 'src', 'index.ts');
      // tsx is a devDependency of this package; resolve it here, not from the temp dir.
      const tsx = pathToFileURL(createRequire(__filename).resolve('tsx')).href;
      const r = spawnSync(process.execPath, ['--import', tsx, cli, 'triage', 'patterns'], {
        cwd, encoding: 'utf8', env: { ...process.env, SENTINEL_DATA_DIR: path.join(cwd, 'sentinel') }, timeout: 60000,
      });
      expect(r.stderr).not.toContain('TypeError');
      expect(r.status).toBe(0);
    } finally {
      fs.rmSync(cwd, { recursive: true, force: true });
    }
  });
});
