// @keeps with no machine home the Stop hook exits 0 and says, on every Stop, the cause (no home, or a learning home inside the project) and the one-line fix; it never holds
/**
 * Paradigm 9.0.1, item 3. With no machine home the Stop hook holds nothing
 * (it cannot remember a block) and must say so plainly each time, naming the
 * cause and the fix. HOME is an empty temp folder and no CLI is on PATH, so
 * the state cannot resolve: the same path a person with no home hits.
 */
import { afterEach, describe, expect, it } from 'vitest';
import * as fs from 'fs';
import * as path from 'path';
import { spawnSync } from 'child_process';
import { SH, SYS_PATH, baseEnv, pathValue, shellPath, tempDir } from '../src/test-shell-utils.js';

const SCRIPTS = path.resolve(__dirname, '..', 'src', 'commands', 'hooks', 'scripts');
const dirs: string[] = [];
afterEach(() => {
  for (const d of dirs.splice(0)) fs.rmSync(d, { recursive: true, force: true, maxRetries: 3 });
});

function stop(script: string, root: string, env: Record<string, string>): { status: number | null; stderr: string; stdout: string } {
  const home = tempDir('paradigm-stophome-home-');
  dirs.push(home);
  const r = spawnSync(SH, [shellPath(path.join(SCRIPTS, script))], {
    input: JSON.stringify({ cwd: root, session_id: 'nohome', hook_event_name: 'Stop', stop_hook_active: false }),
    cwd: root,
    env: { ...baseEnv(), PATH: pathValue(SYS_PATH), HOME: shellPath(home), ...env },
    encoding: 'utf8',
  });
  return { status: r.status, stderr: r.stderr, stdout: r.stdout };
}

/** A git project with one source file committed and then changed, so a Stop has modified files to judge. */
function project(): string {
  const root = tempDir('paradigm-stophome-');
  dirs.push(root);
  fs.mkdirSync(path.join(root, '.paradigm'), { recursive: true });
  fs.writeFileSync(path.join(root, '.paradigm', 'config.yaml'), 'version: "2.0"\n');
  fs.mkdirSync(path.join(root, 'src'), { recursive: true });
  fs.writeFileSync(path.join(root, 'src', 'a.ts'), 'export const a = 1;\n');
  const g = (...args: string[]) => spawnSync('git', ['-c', 'user.email=t@t', '-c', 'user.name=t', ...args], { cwd: root });
  g('init', '-q'); g('add', '-A'); g('commit', '-qm', 'init');
  fs.writeFileSync(path.join(root, 'src', 'a.ts'), 'export const a = 2;\n');
  return root;
}

describe('the Stop hook with no machine home', () => {
  for (const script of ['claude-code-stop.sh', 'cursor-stop.sh']) {
    it(`${script}: a learning home inside a project is named as the cause, with the fix, on every Stop; the hook holds nothing`, () => {
      const root = project();
      const learning = path.join(root, '.learning');
      for (let i = 0; i < 2; i++) {
        const r = stop(script, root, { PARADIGM_LEARNING_HOME: learning });
        expect(r.status, r.stderr).toBe(0);
        expect(r.stderr).toContain('no machine state folder could be resolved');
        expect(r.stderr).toContain('a learning home inside a project');
        expect(r.stderr).toContain('export PARADIGM_LEARNING_HOME=');
        // one advisory line per Stop (the cursor path may also print its own CLI warning)
        expect(r.stderr.split('\n').filter((l) => l.includes('no machine state folder'))).toHaveLength(1);
        expect(r.stdout).toBe('');
      }
    });

    it(`${script}: with no home at all the cause is the missing home and the fix is paradigm doctor`, () => {
      const root = project();
      const r = stop(script, root, {});
      expect(r.status, r.stderr).toBe(0);
      expect(r.stderr).toContain('no machine state folder could be resolved');
      expect(r.stderr).toContain('no machine home');
      expect(r.stderr).toContain('paradigm doctor');
    });
  }
});
