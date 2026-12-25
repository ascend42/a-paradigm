/**
 * #migration-runner: the SessionStart status cache is always the unfiltered
 * pending count after an apply, and a dry run lists the follow-ups an applied
 * run would run (the reindex reads the steps that would apply as applied).
 * Every test runs under the temp HOME the vitest setup gives it.
 */
// @covers #migration-runner:round-trip seen file
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { migrateRoot } from './runner.js';
import { migrateCommand } from './index.js';
import { migrations } from './migrations.js';
import type { MigrationStep } from './types.js';
import { readMigrateStatusCache } from '../../../../paradigm-mcp/src/utils/migrate-state.js';
import { briefIndexDir } from '../../../../paradigm-mcp/src/utils/brief-index.js';
import { noteIndexDir } from '../../../../paradigm-mcp/src/utils/note-index.js';

let root: string;

/** A step that is needed until its file exists, and writes that file when applied. */
const writer = (id: string, file: string): MigrationStep => ({
  id,
  introducedIn: '9.0.0',
  description: `writes ${file}`,
  category: 'format',
  auto: true,
  async check(dir: string) {
    return { needed: !fs.existsSync(path.join(dir, file)), reason: `${file} is missing` };
  },
  async apply(dir: string, opts: { dryRun?: boolean }) {
    if (opts.dryRun) return { status: 'skipped', message: `Would write ${file}`, filesCreated: [file] };
    fs.writeFileSync(path.join(dir, file), 'x');
    return { status: 'applied', message: `wrote ${file}`, filesCreated: [file] };
  },
}) as unknown as MigrationStep;

/** The shipped reindex follow-up, taken from the registry. */
const reindex = migrations.find((s) => s.id === 'reindex') as MigrationStep;

/** Every generated index file and machine-home index directory present, so the reindex is not needed on its own. */
function indexed(): void {
  fs.mkdirSync(path.join(root, '.paradigm'), { recursive: true });
  for (const f of ['scan-index.json', 'navigator.yaml', 'import-edges.json', 'map.json']) {
    fs.writeFileSync(path.join(root, '.paradigm', f), '{}\n');
  }
  fs.mkdirSync(briefIndexDir(root), { recursive: true });
  fs.mkdirSync(noteIndexDir(root), { recursive: true });
}

/** Every file under the root with its bytes, so a dry run can be shown to write nothing. */
function tree(dir: string): string {
  const out: string[] = [];
  const walk = (d: string) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const abs = path.join(d, e.name);
      if (e.isDirectory()) walk(abs);
      else out.push(`${path.relative(dir, abs)}=${fs.readFileSync(abs, 'utf8')}`);
    }
  };
  walk(dir);
  return out.sort().join('\n');
}

beforeEach(() => {
  root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'migrate-cache-')));
  fs.mkdirSync(path.join(root, '.paradigm'));
  fs.writeFileSync(path.join(root, '.paradigm', 'config.yaml'), 'version: "2.0"\n');
});

afterEach(() => {
  fs.rmSync(root, { recursive: true, force: true });
});

describe('the status cache after an apply', () => {
  it('a filtered apply records the unfiltered pending count and step ids, not the filtered ones', async () => {
    const registry = [writer('step-a', 'a.txt'), writer('step-b', 'b.txt')];
    await migrateRoot(root, { apply: true, only: ['step-a'], registry });
    const cache = readMigrateStatusCache(root);
    expect(cache?.pending).toBe(1);
    expect(cache?.pendingSteps).toEqual(['step-b']);
    await migrateRoot(root, { apply: true, registry });
    expect(readMigrateStatusCache(root)?.pending).toBe(0);
  });

  it('a filtered refresh records the unfiltered count too, and applies nothing', async () => {
    const registry = [writer('step-a', 'a.txt'), writer('step-b', 'b.txt')];
    await migrateRoot(root, { refreshStatus: true, only: ['step-a'], registry });
    expect(readMigrateStatusCache(root)?.pendingSteps).toEqual(['step-a', 'step-b']);
    expect(readMigrateStatusCache(root)?.pending).toBe(2);
    expect(fs.existsSync(path.join(root, 'a.txt'))).toBe(false);
  });

  it('a --no-sync apply leaves the instruction files and the reindex pending in the cache', async () => {
    const registry = [writer('step-a', 'a.txt'), reindex];
    await migrateRoot(root, { apply: true, noSync: true, registry });
    // The reindex was filtered out of the apply, so it is still pending for the notice.
    const cache = readMigrateStatusCache(root);
    expect(cache?.pendingSteps).toEqual(['reindex']);
    expect(cache?.pending).toBe(1);
  });
});

describe('a dry run lists the follow-ups an applied run would run', () => {
  it('the reindex is would-apply after a step that would apply, and the dry run writes nothing', async () => {
    indexed();
    const registry = [writer('step-a', 'a.txt'), reindex];
    const before = tree(root);
    const { report } = await migrateRoot(root, { dryRun: true, registry });
    const re = report.steps.find((s) => s.id === 'reindex');
    expect(re?.status).toBe('would-apply');
    expect(re?.followUp).toBe(true);
    expect(re?.message).toMatch(/Would rebuild the generated index/);
    expect(fs.existsSync(path.join(root, 'a.txt'))).toBe(false);
    expect(tree(root)).toBe(before);
    expect(fs.existsSync(path.join(root, '.paradigm', '.migrate-status'))).toBe(false);
  });

  it('the reindex is not listed when no step would apply and the index is current', async () => {
    indexed();
    const { report } = await migrateRoot(root, { dryRun: true, registry: [reindex] });
    expect(report.steps.find((s) => s.id === 'reindex')).toBeUndefined();
  });

  it('with --no-sync the follow-ups are not checked at all', async () => {
    indexed();
    const { report } = await migrateRoot(root, { dryRun: true, noSync: true, registry: [writer('step-a', 'a.txt'), reindex] });
    expect(report.steps.map((s) => s.id)).toEqual(['step-a']);
  });
});

/** What a command prints (stdout and console.log), with colour codes removed. */
async function captured(fn: () => Promise<void>): Promise<string> {
  const lines: string[] = [];
  const write = process.stdout.write;
  const log = console.log;
  process.stdout.write = ((c: string | Uint8Array) => { lines.push(String(c)); return true; }) as typeof process.stdout.write;
  console.log = (...a: unknown[]) => { lines.push(`${a.join(' ')}\n`); };
  try { await fn(); } finally { process.stdout.write = write; console.log = log; }
  return lines.join('').replace(/\u001b\[[0-9;]*m/g, '');
}

describe('migrate --dry-run prints its follow-ups', () => {
  it('lists the reindex an applied run would run, says the instruction files are checked again, and writes nothing', async () => {
    const before = tree(root);
    const text = await captured(() => migrateCommand({ dryRun: true, root: [root] }));
    expect(text).toContain('Follow-ups after the steps');
    expect(text).toMatch(/● reindex\s+Would rebuild the generated index/);
    expect(text).toContain('Instruction files are checked again after the steps');
    expect(text).toContain('Dry run: nothing was written.');
    expect(tree(root)).toBe(before);
  }, 60_000);

  it('with --no-sync says the follow-ups are skipped and lists none', async () => {
    const text = await captured(() => migrateCommand({ dryRun: true, noSync: true, root: [root] }));
    expect(text).toContain('Follow-ups skipped (--no-sync): the instruction files and the reindex are not run');
    expect(text).not.toContain('Follow-ups after the steps');
    expect(text).not.toContain('Instruction files are checked again');
  }, 60_000);
});

