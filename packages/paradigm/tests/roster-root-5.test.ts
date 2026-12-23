// @keeps `paradigm agent roster init` writes the project's .paradigm/roster.yaml under the project root it names, and never through a linked .paradigm
/**
 * Fifth security check, B (the other rootless writes). The roster was written
 * by absolute path with no root: outside a Paradigm home that is refused, so
 * `roster init`, `add` and `remove` wrote nothing. HOME and
 * PARADIGM_LEARNING_HOME are temp folders made here.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';

let tmp: string;
let project: string;
const cwd0 = process.cwd();
const saved = { HOME: process.env.HOME, USERPROFILE: process.env.USERPROFILE, PARADIGM_LEARNING_HOME: process.env.PARADIGM_LEARNING_HOME };

beforeEach(() => {
  tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'roster-root-')));
  project = path.join(tmp, 'project');
  fs.mkdirSync(project);
  fs.mkdirSync(path.join(tmp, 'home'));
  process.env.HOME = path.join(tmp, 'home');
  process.env.USERPROFILE = path.join(tmp, 'home');
  process.env.PARADIGM_LEARNING_HOME = path.join(tmp, 'home', 'learning');
  vi.spyOn(console, 'log').mockImplementation(() => undefined);
  process.chdir(project);
});
afterEach(() => {
  process.chdir(cwd0);
  vi.restoreAllMocks();
  for (const [k, v] of Object.entries(saved)) {
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
  fs.rmSync(tmp, { recursive: true, force: true });
});

describe('the project roster is written under the project root', () => {
  it('roster init writes .paradigm/roster.yaml', async () => {
    fs.mkdirSync(path.join(project, '.paradigm'));
    const { rosterInitCommand } = await import('../src/commands/agent/roster.js');
    await rosterInitCommand({ json: true });
    expect(fs.readFileSync(path.join(project, '.paradigm', 'roster.yaml'), 'utf8')).toMatch(/^version:/m);
  });

  it('a .paradigm that is a link is not written through', async () => {
    const victim = path.join(tmp, 'victim');
    fs.mkdirSync(victim);
    fs.symlinkSync(victim, path.join(project, '.paradigm'));
    const { rosterInitCommand } = await import('../src/commands/agent/roster.js');
    await expect(rosterInitCommand({ json: true })).rejects.toThrow(/symbolic link/);
    expect(fs.readdirSync(victim)).toEqual([]);
  });
});
