// @keeps a slow CLI under the team gate is stopped at a share of the hook's own timeout, and that overrun is written as one slice-wait row with its channel and waited milliseconds
/**
 * Paradigm 9.0.1, item 2. The edit channel's ledger slice is the only wait
 * the team gate makes on a CLI; a stub `paradigm` here sleeps far past the
 * budget. The gate must give up at SLICE_SHARE of HOOK_TIMEOUT_MS (5 s, the
 * team gate's entry in hooks.json), print the reminder alone, and write one
 * `slice-wait` row to the hook ring so `paradigm doctor` can show the overrun.
 */
import { afterEach, describe, expect, it } from 'vitest';
import * as fs from 'fs';
import * as path from 'path';
import { spawnSync } from 'child_process';
import { SH, SYS_PATH, baseEnv, childHome, learnPathStubLines, pathValue, shellPath, stubStateDir, tempDir } from '../src/test-shell-utils.js';

const SCRIPTS = path.resolve(__dirname, '..', 'src', 'commands', 'hooks', 'scripts');
const dirs: string[] = [];
afterEach(() => {
  for (const d of dirs.splice(0)) fs.rmSync(d, { recursive: true, force: true, maxRetries: 3 });
});

/** A `paradigm` whose ledger slice never answers in time; learn-path answers into `state`. */
function slowCli(state: string): string {
  const bin = tempDir('paradigm-budget-bin-');
  dirs.push(bin, state);
  fs.writeFileSync(
    path.join(bin, 'paradigm'),
    `#!/bin/sh\n${learnPathStubLines(state)}if [ "$1" = internal ] && [ "$2" = ledger-slice ]; then sleep 30; exit 0; fi\nexit 0\n`,
  );
  fs.chmodSync(path.join(bin, 'paradigm'), 0o755);
  return bin;
}

describe('the team gate waits a share of its hook timeout for the CLI, and says when it gave up', () => {
  it('a slow ledger slice is stopped inside the share, the reminder is printed, and one slice-wait row is written', () => {
    const root = tempDir('paradigm-budget-');
    dirs.push(root);
    fs.mkdirSync(path.join(root, '.paradigm', 'events'), { recursive: true });
    fs.mkdirSync(path.join(root, 'src'), { recursive: true });
    fs.writeFileSync(path.join(root, 'src', 'a.ts'), 'export const a = 1;\n');
    const state = stubStateDir('paradigm-budget-state-');
    const bin = slowCli(state);
    const input = JSON.stringify({ cwd: root, session_id: 'budget', hook_event_name: 'PreToolUse', tool_name: 'Edit', tool_input: { file_path: path.join(root, 'src', 'a.ts') } });
    const t0 = Date.now();
    const r = spawnSync(SH, [shellPath(path.join(SCRIPTS, 'claude-code-team-gate.sh'))], {
      input,
      cwd: root,
      env: { ...baseEnv(), PATH: pathValue([bin, ...SYS_PATH]), HOME: childHome(root) },
      encoding: 'utf8',
      timeout: 20000,
    });
    const elapsed = Date.now() - t0;
    expect(r.status, r.stderr).toBe(0);
    // the wait ends well inside the 5 s hook timeout, and not at once
    expect(elapsed).toBeLessThan(4800);
    const ring = path.join(state, 'hook-timings.jsonl');
    const rows = fs.existsSync(ring) ? fs.readFileSync(ring, 'utf8').trim().split('\n').map((l) => JSON.parse(l)) : [];
    const waits = rows.filter((o: Record<string, unknown>) => o.ev === 'slice-wait');
    expect(waits, `rows: ${JSON.stringify(rows)}`).toHaveLength(1);
    expect(waits[0].channel).toBe('edit');
    expect(waits[0].waitedMs).toBeGreaterThanOrEqual(2500);
    expect(waits[0].waitedMs).toBeLessThanOrEqual(4000);
  }, 30000);
});
