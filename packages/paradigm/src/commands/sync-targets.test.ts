/**
 * A bare `paradigm sync` regenerates the targets already in the project, or
 * all of shift's targets when there are none (T-2026-12-13-002 item 4). It used
 * to sync only the one IDE detectIDE picked (Cursor first, and Cursor by
 * default), so a fresh repo got .cursor/rules and nothing else.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { syncCommand } from './sync.js';
import { createTempProject } from '../test-utils.js';

let cleanup: (() => void) | undefined;
const realHome = { HOME: process.env.HOME, USERPROFILE: process.env.USERPROFILE };
let fakeHome = '';
beforeEach(() => {
  fakeHome = fs.mkdtempSync(path.join(os.tmpdir(), 'sync-targets-home-'));
  process.env.HOME = fakeHome;
  process.env.USERPROFILE = fakeHome;
  vi.spyOn(console, 'log').mockImplementation(() => {});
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

function project(): string {
  const { rootDir, cleanup: c } = createTempProject();
  cleanup = c;
  vi.spyOn(process, 'cwd').mockReturnValue(rootDir);
  return rootDir;
}

const OUTPUTS = ['CLAUDE.md', '.cursor/rules', '.github/copilot-instructions.md', '.windsurfrules', 'AGENTS.md'];

describe('bare paradigm sync targets', () => {
  // @covers $ide-sync-flow:steps
  // @covers $ide-sync-flow:bare-sync-regenerates-present-targets
  it('writes every target shift writes in a project with none of them', async () => {
    const root = project();
    await syncCommand(undefined, { mcp: false, quiet: true });
    for (const rel of OUTPUTS) expect(fs.existsSync(path.join(root, rel)), rel).toBe(true);
  });

  // @covers $ide-sync-flow:bare-sync-regenerates-present-targets
  it('regenerates only the targets already present', async () => {
    const root = project();
    fs.writeFileSync(path.join(root, 'CLAUDE.md'), '# Mine\n');
    fs.writeFileSync(path.join(root, 'AGENTS.md'), '# Ours\n');
    await syncCommand(undefined, { mcp: false, quiet: true });
    expect(fs.readFileSync(path.join(root, 'CLAUDE.md'), 'utf8')).toContain('<!-- paradigm:begin');
    expect(fs.readFileSync(path.join(root, 'AGENTS.md'), 'utf8')).toContain('<!-- paradigm:begin');
    for (const rel of ['.cursor/rules', '.github/copilot-instructions.md', '.windsurfrules']) {
      expect(fs.existsSync(path.join(root, rel)), rel).toBe(false);
    }
  });

  it('fails (quiet: throws) when a target has broken markers, after syncing the others', async () => {
    const root = project();
    fs.writeFileSync(path.join(root, 'CLAUDE.md'), '<!-- paradigm:end -->\n');
    fs.writeFileSync(path.join(root, 'AGENTS.md'), '# Ours\n');
    await expect(syncCommand(undefined, { mcp: false, quiet: true })).rejects.toThrow(/Left CLAUDE\.md unchanged/);
    expect(fs.readFileSync(path.join(root, 'AGENTS.md'), 'utf8')).toContain('<!-- paradigm:begin');
  });
});
