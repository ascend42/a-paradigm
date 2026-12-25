// @keeps the Claude Code hooks row of doctor: a plugin that provides the hooks is named with its version and offers no install
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { doctorCommand } from './index.js';
import { createTempProject } from '../../test-utils.js';

interface Row { name: string; status: string; message: string; fix?: string }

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
    fs.mkdirSync(path.join(home, '.claude', 'plugins'), { recursive: true });
    fs.writeFileSync(path.join(home, '.claude', 'plugins', 'installed_plugins.json'), JSON.stringify({ plugins: { 'paradigm@ascend42': [{ scope: 'user', version: '9.0.0' }] } }));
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
