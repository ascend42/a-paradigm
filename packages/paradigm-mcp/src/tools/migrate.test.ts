// @covers #migrate-tools:round-trip seen record
/**
 * The MCP migrate ops (#migrate-tools): `status` reads records only; `apply`
 * starts the CLI for THIS project and nothing wider. The CLI is replaced by a
 * script that records how it was started, so what the op can ask for is
 * asserted on the arguments themselves: never `--home`, never `--all`, never
 * `--commit`, never a `--root` that could point elsewhere.
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { getMigrateToolsList, handleMigrateTool } from './migrate.js';

let base: string;
let root: string;
let argvFile: string;
const savedEntry = process.env.PARADIGM_CLI_ENTRY;

function fakeCli(report: Record<string, unknown>): void {
  const script = path.join(base, 'fake-cli.cjs');
  fs.writeFileSync(script, `require('fs').writeFileSync(${JSON.stringify(argvFile)}, JSON.stringify({ argv: process.argv.slice(2), cwd: process.cwd() }));\nprocess.stdout.write(${JSON.stringify(JSON.stringify(report))});\n`);
  process.env.PARADIGM_CLI_ENTRY = script;
}
const started = (): { argv: string[]; cwd: string } => JSON.parse(fs.readFileSync(argvFile, 'utf8'));
const ctx = (): never => ({ rootDir: root } as never);

beforeEach(() => {
  base = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'mcp-migrate-')));
  root = path.join(base, 'project');
  argvFile = path.join(base, 'argv.json');
  fs.mkdirSync(path.join(root, '.paradigm'), { recursive: true });
  fs.writeFileSync(path.join(root, '.paradigm', 'config.yaml'), 'version: "2.0"\nproject: fixture\n');
});
afterEach(() => {
  if (savedEntry === undefined) delete process.env.PARADIGM_CLI_ENTRY;
  else process.env.PARADIGM_CLI_ENTRY = savedEntry;
  fs.rmSync(base, { recursive: true, force: true });
});

describe('paradigm_migrate', () => {
  it('has two ops, and the write one takes one boolean and nothing that names a place', () => {
    const tools = getMigrateToolsList();
    expect(tools.map((t) => t.name)).toEqual(['paradigm_migrate_status', 'paradigm_migrate_apply']);
    expect(tools[0].annotations.readOnlyHint).toBe(true);
    expect(Object.keys(tools[1].inputSchema.properties)).toEqual(['allowDefaultBranch']);
  });

  it('apply starts the CLI in this project with the project-scope arguments only: never the home, never every project, never a commit', async () => {
    fakeCli({ cliVersion: '9.0.0', migratedWith: '8.5.0', steps: [{ id: 'v9-config', status: 'applied', message: 'ok' }], filesChanged: ['.paradigm/config.yaml'], filesLeft: [], backups: ['.paradigm/migrate-backup/x'], worklist: { total: 0 }, homePending: 3, errors: 0 });
    // arguments a caller might try to widen the run with are not passed on
    const res = JSON.parse((await handleMigrateTool('paradigm_migrate_apply', { home: true, all: true, commit: true, root: os.homedir(), scope: 'home' }, ctx())).text);
    expect(started().argv).toEqual(['migrate', '--apply', '--json', '--refuse-default-branch']);
    expect(fs.realpathSync(started().cwd)).toBe(root);
    expect(res).toMatchObject({ applied: true, committed: false, homePending: 3, backups: ['.paradigm/migrate-backup/x'] });
    expect(res.home).toContain('paradigm migrate --home');

    await handleMigrateTool('paradigm_migrate_apply', { allowDefaultBranch: true }, ctx());
    expect(started().argv).toEqual(['migrate', '--apply', '--json']);
  });

  it('a refusal comes back as one, with a fix that fits it', async () => {
    fakeCli({ root, cliVersion: '9.0.0', refused: 'on the default branch (main): switch to a branch first' });
    let res = JSON.parse((await handleMigrateTool('paradigm_migrate_apply', {}, ctx())).text);
    expect(res).toMatchObject({ applied: false });
    expect(res.fix).toContain('Switch to a branch');
    fakeCli({ root, cliVersion: '9.0.0', refused: '.paradigm is a symbolic link: a migration writes only inside the folder it was asked to migrate, so nothing was read or written' });
    res = JSON.parse((await handleMigrateTool('paradigm_migrate_apply', {}, ctx())).text);
    expect(res.applied).toBe(false);
    expect(res.fix).toBe('Nothing was written. Fix what the refusal names, then call again.');
  });

  it('status reads records only: no process starts and the project is unchanged', async () => {
    fakeCli({});
    const before = fs.readdirSync(path.join(root, '.paradigm')).sort();
    const res = JSON.parse((await handleMigrateTool('paradigm_migrate_status', {}, ctx())).text);
    expect(res).toMatchObject({ migratedWith: null, pending: null });
    expect(fs.existsSync(argvFile)).toBe(false);
    expect(fs.readdirSync(path.join(root, '.paradigm')).sort()).toEqual(before);
  });
});
