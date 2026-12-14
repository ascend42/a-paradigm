/**
 * The generated tutorial only sends users to commands that exist (cleanup
 * audit). Its last step used to run `paradigm dream aggregate` and tell users
 * to run `paradigm visualize`, both removed long ago.
 */
import { describe, it, expect, afterEach, vi } from 'vitest';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import * as yaml from 'js-yaml';
import { tutorialStatusCommand, checkpointArgv, CHECKPOINT_COMMANDS } from '../src/commands/tutorial/index.js';

const dirs: string[] = [];
afterEach(() => {
  vi.restoreAllMocks();
  for (const d of dirs.splice(0)) fs.rmSync(d, { recursive: true, force: true });
});

const cliSrc = fs.readFileSync(path.join(__dirname, '..', 'src', 'index.ts'), 'utf8');
const isTopLevelCommand = (name: string) =>
  new RegExp(`\\.command\\('${name}(\\s|'|\\|)`).test(cliSrc);

describe('default tutorial curriculum', () => {
  it('every command-success checkpoint is a built-in command the CLI registers', async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'tutorial-curr-'));
    dirs.push(root);
    vi.spyOn(console, 'log').mockImplementation(() => {});
    await tutorialStatusCommand(root);

    const tdir = path.join(root, '.paradigm', 'tutorial');
    const curriculum = yaml.load(fs.readFileSync(path.join(tdir, 'curriculum.yaml'), 'utf8')) as {
      steps: Array<{ id: string; file: string; checkpoints: Array<{ type: string; command?: string }> }>;
    };
    const commands = curriculum.steps.flatMap((s) => s.checkpoints)
      .filter((c) => c.type === 'command-success').map((c) => c.command);
    expect(commands).toContain('paradigm doctor');
    for (const cmd of commands) {
      const argv = checkpointArgv(cmd);
      expect(argv, cmd).not.toBeNull();
      expect(isTopLevelCommand(argv![0]), cmd).toBe(true);
    }

    const last = curriculum.steps[curriculum.steps.length - 1];
    expect(last.id).toBe('step-5-check-health');
    for (const step of curriculum.steps) {
      const text = fs.readFileSync(path.join(tdir, step.file), 'utf8');
      for (const stale of ['paradigm visualize', 'paradigm dream', 'Dreamscape', 'paradigm gate validate']) {
        expect(text, `${step.file}: ${stale}`).not.toContain(stale);
      }
    }
  });

  it('every allowed checkpoint command is a registered top-level command', () => {
    for (const argv of Object.values(CHECKPOINT_COMMANDS)) {
      expect(isTopLevelCommand(argv[0]), argv.join(' ')).toBe(true);
    }
  });
});
