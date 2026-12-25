// @keeps a caller-supplied id that is not one safe name reads nothing and writes nothing outside its store folder, whichever loader or writer it reaches
/**
 * Paradigm 9.0.1, item 5. A `../` id joined into a store path reads or writes
 * a file beside the store (a read is a disclosure). Each case plants a file
 * just outside the store folder and asks for it by a traversal id.
 */
import { afterEach, describe, expect, it } from 'vitest';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { loadAgentState, saveAgentState } from './agent-state.js';
import { loadPersona } from './personas-loader.js';
import { saveHabit } from './habits-loader.js';
import { loadScenario } from './scenario-loader.js';
import { isSafeId } from './safe-id.js';

const dirs: string[] = [];
afterEach(() => {
  for (const d of dirs.splice(0)) fs.rmSync(d, { recursive: true, force: true });
});
function temp(): string {
  const d = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'pd-ids-5-')));
  dirs.push(d);
  return d;
}

describe('a caller-supplied id joined into a store path', () => {
  it('a read by a traversal id does not reach a file beside the store (agent state)', () => {
    const root = temp();
    fs.writeFileSync(path.join(root, 'escape.yaml'), 'leaked: true\n');
    expect(loadAgentState('../../escape', root)).toBeNull();
  });

  it('a read by a traversal id does not reach a file beside the store (persona)', async () => {
    const root = temp();
    fs.writeFileSync(path.join(root, 'escape.persona'), 'id: escape\nname: leaked\n');
    await expect(loadPersona(root, '../../escape')).resolves.toBeNull();
  });

  it('a read by a traversal id does not reach a file beside the store (scenario)', async () => {
    const root = temp();
    fs.writeFileSync(path.join(root, 'escape.scenario'), 'id: escape\nname: leaked\n');
    await expect(loadScenario(root, '../../../escape')).resolves.toBeNull();
  });

  it('a write by a traversal id is refused and writes nothing (agent state)', () => {
    const root = temp();
    expect(() => saveAgentState('../../escape2', root, { ok: true } as never)).toThrow(/not a valid agent id/);
    expect(fs.existsSync(path.join(root, 'escape2.yaml'))).toBe(false);
  });

  it('a habit saved under a traversal id is refused and writes nothing', () => {
    const root = temp();
    const habit = { id: '../../escape3', name: 'x', description: 'x' } as never;
    expect(() => saveHabit(root, habit, 'project')).toThrow(/not a valid habit id/);
    expect(fs.existsSync(path.join(root, 'escape3.habit'))).toBe(false);
  });

  it('the one validator: a slash, a dot or a backslash is never one safe name; a plain dashed id is', () => {
    for (const bad of ['../x', 'a/b', 'a.b', 'a\\b', '', '.', '..', 'x'.repeat(81)]) expect(isSafeId(bad), bad).toBe(false);
    for (const good of ['agent-1', 'T-2026-12-24-001', 'nb_x-9']) expect(isSafeId(good), good).toBe(true);
  });
});
