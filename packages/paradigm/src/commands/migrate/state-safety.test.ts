/**
 * #migrate-runner and migrate.yaml (9.0 security review H3, Judge N3): the
 * state file is written through #safe-write, and a state file that is there
 * and cannot be read stops the run instead of being taken for a first run.
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { migrateRoot, saveMigrationState } from './runner.js';
import { loadMigrationState } from './detector.js';
import type { MigrationState, MigrationStep } from './types.js';

let root: string;
let victim: string;
const state = (): string => path.join(root, '.paradigm', 'migrate.yaml');

/** A step that would change the tree, so a run that goes ahead is visible. */
const step = {
  id: 'test-step', version: '9.0.0', description: 'writes a file', scope: 'project',
  detect: async () => true,
  apply: async (dir: string) => { fs.writeFileSync(path.join(dir, 'applied.txt'), 'x'); return { changed: ['applied.txt'] }; },
} as unknown as MigrationStep;

beforeEach(() => {
  root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'migrate-state-')));
  victim = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'migrate-victim-')));
  fs.mkdirSync(path.join(root, '.paradigm'));
  fs.writeFileSync(path.join(root, '.paradigm', 'config.yaml'), 'version: "2.0"\n');
});
afterEach(() => {
  fs.rmSync(root, { recursive: true, force: true });
  fs.rmSync(victim, { recursive: true, force: true });
});

describe('migrate.yaml', () => {
  it('N3: a state file that does not parse refuses the run and says so; nothing is applied and the file is not replaced', async () => {
    const broken = 'version: 1\napplied: [unclosed\n  : :\n';
    fs.writeFileSync(state(), broken);
    const { report } = await migrateRoot(root, { apply: true, registry: [step] });
    expect(report.refused).toMatch(/migrate\.yaml cannot be read as YAML.*nothing was run/);
    expect(report.steps).toEqual([]);
    expect(fs.existsSync(path.join(root, 'applied.txt'))).toBe(false);
    expect(fs.readFileSync(state(), 'utf8')).toBe(broken);
    // a dry run is refused the same way: it would list every step as pending
    expect((await migrateRoot(root, { dryRun: true, registry: [step] })).report.refused).toMatch(/migrate\.yaml/);
  });

  it('N3: a state file that is a symbolic link, or too large to be one, refuses the run', async () => {
    fs.writeFileSync(path.join(victim, 'state.yaml'), 'version: 1\napplied: []\n');
    fs.symlinkSync(path.join(victim, 'state.yaml'), state());
    expect((await migrateRoot(root, { apply: true, registry: [step] })).report.refused).toMatch(/migrate\.yaml is a symbolic link/);
    expect(fs.readFileSync(path.join(victim, 'state.yaml'), 'utf8')).toBe('version: 1\napplied: []\n');
    fs.rmSync(state());
    fs.writeFileSync(state(), `# ${'x'.repeat(2 * 1024 * 1024 + 1)}\napplied: []\n`);
    expect((await migrateRoot(root, { apply: true, registry: [step] })).report.refused).toMatch(/over the 2048 KB/);
    expect(fs.existsSync(path.join(root, 'applied.txt'))).toBe(false);
  });

  it('no state file is still a first run', async () => {
    const { report } = await migrateRoot(root, { dryRun: true, registry: [step] });
    expect(report.refused).toBeUndefined();
    expect(report.migratedWith).toBeNull();
  });

  it('H3: the state is written by temp file and rename, and never through a symbolic link', () => {
    const s: MigrationState = { version: 1, applied: [{ id: 'a', appliedAt: '2026-01-01T00:00:00.000Z', cliVersion: '9.0.0' }] } as unknown as MigrationState;
    saveMigrationState(root, s);
    expect(loadMigrationState(root)?.applied.map((a) => a.id)).toEqual(['a']);
    expect(fs.readdirSync(path.join(root, '.paradigm')).filter((n) => n.endsWith('.tmp'))).toEqual([]);
    fs.rmSync(state());
    fs.writeFileSync(path.join(victim, 'target.txt'), 'untouched\n');
    fs.symlinkSync(path.join(victim, 'target.txt'), state());
    expect(() => saveMigrationState(root, s)).toThrow(/symbolic link/);
    expect(fs.readFileSync(path.join(victim, 'target.txt'), 'utf8')).toBe('untouched\n');
  });
});
