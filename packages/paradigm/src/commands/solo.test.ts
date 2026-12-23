// @keeps a solo declaration is the command's own act: its mark is written in the machine home with a team-funnel row, and never in the workspace where an agent could drop one
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { soloDeclare } from './solo.js';
import { soloDeclaredFile } from '../../../paradigm-mcp/src/utils/session-state.js';
import { readLearningRows, resetLearningStoreCaches } from '../../../paradigm-mcp/src/utils/learning-stores.js';

let root: string;
let cwd: string;

beforeEach(() => {
  root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'paradigm-solo-')));
  fs.mkdirSync(path.join(root, '.paradigm'), { recursive: true });
  cwd = process.cwd();
  process.chdir(root);
  resetLearningStoreCaches();
  vi.spyOn(console, 'log').mockImplementation(() => {});
  vi.spyOn(console, 'error').mockImplementation(() => {});
  process.exitCode = undefined;
});

afterEach(() => {
  process.chdir(cwd);
  vi.restoreAllMocks();
  fs.rmSync(root, { recursive: true, force: true });
  process.exitCode = undefined;
});

describe('paradigm solo', () => {
  it('writes its mark beside the session folders in the machine home, records the reason, and leaves no marker in the workspace', () => {
    soloDeclare('trivial', ['one', 'liner']);
    expect(process.exitCode ?? 0).toBe(0);
    const mark = soloDeclaredFile(root);
    expect(mark.startsWith(root + path.sep)).toBe(false);
    expect(path.basename(path.dirname(mark))).toBe('sessions');
    expect(JSON.parse(fs.readFileSync(mark, 'utf8'))).toMatchObject({ reason: 'trivial', note: 'one liner' });
    expect(fs.existsSync(path.join(root, '.paradigm', '.solo-declared'))).toBe(false);
    expect(readLearningRows<Record<string, unknown>>('team-funnel', root)).toEqual([
      expect.objectContaining({ type: 'solo-declared', source: 'cli', reason: 'trivial', note: 'one liner' }),
    ]);
    // declaring again replaces the mark (its age is the gate's window)
    soloDeclare('hotfix');
    expect(JSON.parse(fs.readFileSync(mark, 'utf8'))).toMatchObject({ reason: 'hotfix' });
  });

  it('an unknown reason writes nothing', () => {
    soloDeclare('because');
    expect(process.exitCode).toBe(1);
    expect(fs.existsSync(soloDeclaredFile(root))).toBe(false);
    expect(readLearningRows('team-funnel', root)).toEqual([]);
  });
});
