/**
 * paradigm tutorial: start, step, checkpoint, next, status and reset against
 * the generated curriculum and a hand-made one (cleanup audit: the tutorial now
 * ends on `paradigm doctor`, and every command it tells users to run exists).
 */
import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import * as yaml from 'js-yaml';
import {
  tutorialStartCommand,
  tutorialStepCommand,
  tutorialCheckpointCommand,
  tutorialNextCommand,
  tutorialResetCommand,
  tutorialStatusCommand,
} from '../src/commands/tutorial/index.js';

const dirs: string[] = [];
let logs: string[] = [];

beforeEach(() => {
  logs = [];
  const capture = (...a: unknown[]) => { logs.push(a.map(String).join(' ')); };
  vi.spyOn(console, 'log').mockImplementation(capture);
  vi.spyOn(console, 'error').mockImplementation(capture);
  vi.spyOn(process, 'exit').mockImplementation(((code?: number) => {
    throw new Error(`exit ${code}`);
  }) as never);
});
afterEach(() => {
  vi.restoreAllMocks();
  for (const d of dirs.splice(0)) fs.rmSync(d, { recursive: true, force: true });
});

function tmp(): string {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'tutorial-cmd-'));
  dirs.push(root);
  return root;
}
const statePath = (root: string) => path.join(root, '.paradigm', 'tutorial', 'state.json');
const readState = (root: string) => JSON.parse(fs.readFileSync(statePath(root), 'utf8'));

/** A two-step curriculum whose checkpoints are files, so no CLI is spawned. */
function handMade(root: string, steps: Array<{ id: string; file: string; checkpoints: unknown[] }>): void {
  const dir = path.join(root, '.paradigm', 'tutorial');
  fs.mkdirSync(dir, { recursive: true });
  for (const s of steps) if (!s.file.includes('..')) fs.writeFileSync(path.join(dir, s.file), `# ${s.id}\n`);
  fs.writeFileSync(path.join(dir, 'curriculum.yaml'), yaml.dump({
    steps: steps.map((s) => ({ ...s, title: s.id, description: `about ${s.id}` })),
  }));
}

const cliSrc = fs.readFileSync(path.join(__dirname, '..', 'src', 'index.ts'), 'utf8');
const isTopLevelCommand = (name: string) => new RegExp(`\\.command\\('${name}(\\s|'|\\|)`).test(cliSrc);

describe('tutorial start', () => {
  it('generates the curriculum and sets the first step', async () => {
    const root = tmp();
    await tutorialStartCommand(root);
    expect(fs.existsSync(path.join(root, '.paradigm', 'tutorial', 'curriculum.yaml'))).toBe(true);
    expect(readState(root).currentStep).toMatch(/^step-1-/);
  });

  it('every `paradigm <cmd>` in a generated step file names a registered command', async () => {
    const root = tmp();
    await tutorialStartCommand(root);
    const dir = path.join(root, '.paradigm', 'tutorial');
    const used = new Set<string>();
    for (const f of fs.readdirSync(dir).filter((n) => n.endsWith('.md'))) {
      const text = fs.readFileSync(path.join(dir, f), 'utf8');
      for (const m of text.matchAll(/^\s*paradigm ([a-z][a-z-]*)/gm)) used.add(m[1]);
    }
    expect(used).toContain('doctor');
    expect(used).toContain('graph');
    expect(used).toContain('ripple');
    for (const cmd of used) expect(isTopLevelCommand(cmd), cmd).toBe(true);
  });
});

describe('tutorial step', () => {
  it('prints the step file for step n', async () => {
    const root = tmp();
    await tutorialStartCommand(root);
    logs = [];
    await tutorialStepCommand(root, '5');
    expect(logs.join('\n')).toContain('Step 5: Check Project Health');
    expect(logs.join('\n')).toContain('paradigm doctor');
  });

  it('rejects a step number out of range', async () => {
    const root = tmp();
    await tutorialStartCommand(root);
    await expect(tutorialStepCommand(root, '99')).rejects.toThrow('exit 1');
  });

  it('refuses a curriculum file path outside .paradigm/tutorial', async () => {
    const root = tmp();
    fs.writeFileSync(path.join(root, 'secret.md'), 'do not print');
    handMade(root, [{ id: 'evil', file: '../../secret.md', checkpoints: [] }]);
    await expect(tutorialStepCommand(root, '1')).rejects.toThrow('exit 1');
    expect(logs.join('\n')).not.toContain('do not print');
  });
});

describe('tutorial checkpoint and next', () => {
  it('without a started tutorial, checkpoint and next only warn', async () => {
    const root = tmp();
    handMade(root, [{ id: 'a', file: 'a.md', checkpoints: [] }]);
    await tutorialCheckpointCommand(root);
    await tutorialNextCommand(root);
    expect(logs.filter((l) => l.includes('No active step'))).toHaveLength(2);
  });

  it('a missing file-exists checkpoint fails and next does not advance', async () => {
    const root = tmp();
    handMade(root, [
      { id: 'a', file: 'a.md', checkpoints: [{ type: 'file-exists', path: 'portal.yaml' }] },
      { id: 'b', file: 'b.md', checkpoints: [] },
    ]);
    await tutorialStartCommand(root);
    await expect(tutorialCheckpointCommand(root)).rejects.toThrow('exit 1');
    expect(logs.join('\n')).toContain('Missing: portal.yaml');
    await expect(tutorialNextCommand(root)).rejects.toThrow('exit 1');
    expect(readState(root).currentStep).toBe('a');
  });

  it('a met checkpoint passes; next advances, then completes the tutorial', async () => {
    const root = tmp();
    handMade(root, [
      { id: 'a', file: 'a.md', checkpoints: [{ type: 'file-exists', path: 'portal.yaml' }] },
      { id: 'b', file: 'b.md', checkpoints: [] },
    ]);
    fs.writeFileSync(path.join(root, 'portal.yaml'), 'version: "1.0"\n');
    await tutorialStartCommand(root);
    await tutorialCheckpointCommand(root);
    expect(logs.join('\n')).toContain('All checkpoints passed');
    await tutorialNextCommand(root);
    expect(readState(root)).toMatchObject({ currentStep: 'b', completedSteps: ['a'] });
    await tutorialNextCommand(root);
    expect(readState(root)).toMatchObject({ currentStep: null, completedSteps: ['a', 'b'] });
    expect(logs.join('\n')).toContain("You've completed the tutorial");
  });

  it('a file-exists checkpoint pointing outside the project does not count', async () => {
    const root = tmp();
    handMade(root, [{ id: 'a', file: 'a.md', checkpoints: [{ type: 'file-exists', path: '/etc/hosts' }] }]);
    await tutorialStartCommand(root);
    await expect(tutorialCheckpointCommand(root)).rejects.toThrow('exit 1');
  });

  it('a command checkpoint that is not a built-in is refused, never run', async () => {
    const root = tmp();
    handMade(root, [{ id: 'a', file: 'a.md', checkpoints: [{ type: 'command-success', command: 'paradigm dream aggregate' }] }]);
    await tutorialStartCommand(root);
    await expect(tutorialCheckpointCommand(root)).rejects.toThrow('exit 1');
    expect(logs.join('\n')).toContain('Unsupported checkpoint command');
    expect(logs.join('\n')).toContain('paradigm doctor');
  });
});

describe('tutorial status and reset', () => {
  it('status shows progress; reset removes the state file', async () => {
    const root = tmp();
    await tutorialStartCommand(root);
    logs = [];
    await tutorialStatusCommand(root);
    expect(logs.join('\n')).toContain('Completed:0/5');
    await tutorialResetCommand(root);
    expect(fs.existsSync(statePath(root))).toBe(false);
  });
});
