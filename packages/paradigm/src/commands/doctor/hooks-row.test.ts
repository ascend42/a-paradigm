// @keeps the Claude Code hooks row of doctor: a plugin that provides the hooks is named with its version and offers no install
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { doctorCommand } from './index.js';
import { createTempProject } from '../../test-utils.js';

interface Row { name: string; status: string; message: string; fix?: string }

function writeJson(file: string, body: unknown): void {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, typeof body === 'string' ? body : JSON.stringify(body));
}

/** An install record for the Paradigm plugin at user scope (or for `projectPath` at project scope). */
function installRecord(home: string, scope: 'user' | { projectPath: string }): void {
  const entry = scope === 'user' ? { scope: 'user', version: '9.0.0' } : { scope: 'project', projectPath: scope.projectPath, version: '9.0.0' };
  writeJson(path.join(home, '.claude', 'plugins', 'installed_plugins.json'), { plugins: { 'paradigm@ascend42': [entry] } });
}

/** The doctor's JSON document, read from the console; the rows are the same ones `paradigm doctor` prints. */
async function hooksRow(rootDir: string, homeDir: string): Promise<Row | undefined> {
  const lines: string[] = [];
  const logSpy = vi.spyOn(console, 'log').mockImplementation((...args: unknown[]) => { lines.push(args.map(String).join(' ')); });
  const writeSpy = vi.spyOn(process.stdout, 'write').mockImplementation((chunk: string | Uint8Array) => { lines.push(String(chunk)); return true; });
  try {
    await doctorCommand({ json: true, rootDir, homeDir });
  } finally {
    logSpy.mockRestore();
    writeSpy.mockRestore();
  }
  const doc = JSON.parse(lines.join('\n')) as { checks: Row[] };
  return doc.checks.find((c) => c.name === 'Claude Code hooks');
}

describe('the Claude Code hooks row (doctor)', () => {
  let project: { rootDir: string; cleanup: () => void };
  let home: string;

  beforeEach(() => {
    project = createTempProject();
    home = fs.mkdtempSync(path.join(os.tmpdir(), 'hooks-row-home-'));
  });

  afterEach(() => {
    project.cleanup();
    fs.rmSync(home, { recursive: true, force: true });
  });

  it('a Paradigm plugin installed for the user provides the hooks: the row says so with its version and offers no install', async () => {
    installRecord(home, 'user');
    writeJson(path.join(home, '.claude', 'settings.json'), { enabledPlugins: { 'paradigm@ascend42': true } });
    const row = await hooksRow(project.rootDir, home);
    expect(row).toMatchObject({ status: 'ok', message: expect.stringContaining('9.0.0') });
    expect(row?.message).toMatch(/plugin/i);
    expect(row?.fix).toBeUndefined();
  });

  it('no plugin and no project hooks: the row still offers the install', async () => {
    const row = await hooksRow(project.rootDir, home);
    expect(row).toMatchObject({ status: 'missing', message: 'No hooks installed', fix: 'paradigm hooks install' });
  });
});

describe('the Claude Code hooks row: a plugin provides the hooks only when it is enabled for this project', () => {
  let project: { rootDir: string; cleanup: () => void };
  let home: string;
  const NONE = { status: 'missing', message: 'No hooks installed', fix: 'paradigm hooks install' };

  beforeEach(() => {
    project = createTempProject();
    home = fs.mkdtempSync(path.join(os.tmpdir(), 'hooks-row-enabled-'));
  });

  afterEach(() => {
    project.cleanup();
    fs.rmSync(home, { recursive: true, force: true });
  });

  it('installed and enabled in the user settings: the plugin provides the hooks', async () => {
    installRecord(home, 'user');
    writeJson(path.join(home, '.claude', 'settings.json'), { enabledPlugins: { 'paradigm@ascend42': true } });
    const row = await hooksRow(project.rootDir, home);
    expect(row).toMatchObject({ status: 'ok', message: 'Provided by the Paradigm plugin 9.0.0; no project hooks to install' });
  });

  it('installed but disabled in the user settings: nothing provides the hooks, and the install is offered', async () => {
    installRecord(home, 'user');
    writeJson(path.join(home, '.claude', 'settings.json'), { enabledPlugins: { 'paradigm@ascend42': false } });
    expect(await hooksRow(project.rootDir, home)).toMatchObject(NONE);
  });

  it('installed, not named in any settings file: nothing provides the hooks', async () => {
    installRecord(home, 'user');
    writeJson(path.join(home, '.claude', 'settings.json'), { enabledPlugins: {} });
    expect(await hooksRow(project.rootDir, home)).toMatchObject(NONE);
  });

  it('installed and enabled only at project level (.claude/settings.json): the plugin is not reported as missing', async () => {
    installRecord(home, 'user');
    writeJson(path.join(project.rootDir, '.claude', 'settings.json'), { enabledPlugins: { 'paradigm@ascend42': true } });
    expect(await hooksRow(project.rootDir, home)).toMatchObject({ status: 'ok', message: 'Provided by the Paradigm plugin 9.0.0; no project hooks to install' });
  });

  it('installed and enabled only in .claude/settings.local.json: the plugin is not reported as missing', async () => {
    installRecord(home, 'user');
    writeJson(path.join(project.rootDir, '.claude', 'settings.local.json'), { enabledPlugins: { 'paradigm@ascend42': true } });
    expect(await hooksRow(project.rootDir, home)).toMatchObject({ status: 'ok', message: 'Provided by the Paradigm plugin 9.0.0; no project hooks to install' });
  });

  it('enabled in the user settings but disabled in the project settings: the project setting wins, nothing provides the hooks', async () => {
    installRecord(home, 'user');
    writeJson(path.join(home, '.claude', 'settings.json'), { enabledPlugins: { 'paradigm@ascend42': true } });
    writeJson(path.join(project.rootDir, '.claude', 'settings.json'), { enabledPlugins: { 'paradigm@ascend42': false } });
    expect(await hooksRow(project.rootDir, home)).toMatchObject(NONE);
  });

  it('absent: no install record, so nothing provides the hooks even when settings enable a plugin', async () => {
    writeJson(path.join(home, '.claude', 'settings.json'), { enabledPlugins: { 'paradigm@ascend42': true } });
    expect(await hooksRow(project.rootDir, home)).toMatchObject(NONE);
  });

  it('unreadable user settings: the enabled state is unknown, so the plugin is not counted and the install is offered', async () => {
    installRecord(home, 'user');
    writeJson(path.join(home, '.claude', 'settings.json'), '{ not json');
    expect(await hooksRow(project.rootDir, home)).toMatchObject(NONE);
  });
});

