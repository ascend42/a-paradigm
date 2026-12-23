/**
 * 8.3.0 — doctor lists each legacy permission entry with what the family-level
 * entry would ALSO allow; the migration never rewrites settings files.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import * as fs from 'fs';
import * as path from 'path';
import { doctorCommand } from '../src/commands/doctor/index.js';
import { createTempProject } from '../src/test-utils.js';

const ANSI_RE = /\[[0-9;]*m/g;
let cleanup: (() => void) | undefined;
afterEach(() => { cleanup?.(); cleanup = undefined; vi.restoreAllMocks(); });

describe('doctor legacy permission entries', () => {
  // @covers #doctor-claude-hooks-migration:entry behind cli:doctor
  it('reports each entry with the widening note', async () => {
    const proj = createTempProject();
    cleanup = proj.cleanup;
    const settings = JSON.stringify({ permissions: { allow: ['mcp__paradigm__paradigm_lore_record'] } }, null, 2);
    fs.mkdirSync(path.join(proj.rootDir, '.claude'), { recursive: true });
    fs.writeFileSync(path.join(proj.rootDir, '.claude', 'settings.json'), settings);
    const spy = vi.spyOn(console, 'log').mockImplementation(() => {});
    await doctorCommand({ rootDir: proj.rootDir });
    const out = spy.mock.calls.map((a) => a.join(' ')).join('\n').replace(ANSI_RE, '');
    expect(out).toContain('Legacy tool names (permissions)');
    expect(out).toMatch(/mcp__paradigm__paradigm_lore_record → the new name is mcp__paradigm__paradigm_lore, which also allows ops: [a-z_, ]*search[a-z_, ]*; add it yourself if you want that/);
    expect(fs.readFileSync(path.join(proj.rootDir, '.claude', 'settings.json'), 'utf8')).toBe(settings);
  });
});
