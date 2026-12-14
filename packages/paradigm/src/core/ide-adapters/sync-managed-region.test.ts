/**
 * syncToIDE single-file branch with #managed-region: what lands on disk for a
 * fresh file, a hand-written file, a pre-marker Paradigm file (backup path) and
 * a file with broken markers (nothing written).
 */
import { describe, it, expect, afterEach } from 'vitest';
import * as fs from 'fs';
import * as path from 'path';
import { getAdapter, syncToIDE } from './index.js';
import { REGION_BEGIN, REGION_END } from './managed-region.js';
import { createTempProject, createMockParadigmFiles } from '../../test-utils.js';

let cleanup: (() => void) | undefined;
afterEach(() => {
  cleanup?.();
  cleanup = undefined;
});

function project(): string {
  const { rootDir, cleanup: c } = createTempProject();
  cleanup = c;
  return rootDir;
}

const files = createMockParadigmFiles();
const generated = () => getAdapter('claude')!.generate(files);
const backups = (root: string) => {
  const dir = path.join(root, '.paradigm', 'backups');
  return fs.existsSync(dir) ? fs.readdirSync(dir) : [];
};

describe('syncToIDE single-file adapter (#managed-region)', () => {
  it('writes a fresh CLAUDE.md as the region alone', () => {
    const root = project();
    const result = syncToIDE(root, 'claude', files);
    expect(result.success).toBe(true);
    const out = fs.readFileSync(path.join(root, 'CLAUDE.md'), 'utf8');
    expect(out.startsWith(REGION_BEGIN)).toBe(true);
    expect(out.trimEnd().endsWith(REGION_END)).toBe(true);
    expect(backups(root)).toEqual([]);
  });

  it('keeps a hand-written file and appends the region, with no backup', () => {
    const root = project();
    const mine = '# My project\n\nRules I wrote by hand.\n';
    fs.writeFileSync(path.join(root, 'CLAUDE.md'), mine);
    const result = syncToIDE(root, 'claude', files);
    expect(result.success).toBe(true);
    expect(result.message).toBe('Generated CLAUDE.md');
    const out = fs.readFileSync(path.join(root, 'CLAUDE.md'), 'utf8');
    expect(out.startsWith(mine.trimEnd())).toBe(true);
    expect(out).toContain(REGION_BEGIN);
    expect(backups(root)).toEqual([]);
  });

  it('a second sync changes nothing and keeps user text outside the markers', () => {
    const root = project();
    syncToIDE(root, 'claude', files);
    const file = path.join(root, 'CLAUDE.md');
    fs.writeFileSync(file, `# Above\n\n${fs.readFileSync(file, 'utf8')}\nBelow, mine.\n`);
    const before = fs.readFileSync(file, 'utf8');
    expect(syncToIDE(root, 'claude', files).success).toBe(true);
    expect(fs.readFileSync(file, 'utf8')).toBe(before);
  });

  it('saves an edited pre-marker Paradigm file to .paradigm/backups before replacing it', () => {
    const root = project();
    const legacy = `${generated()}\nA line I added by hand.\n`;
    fs.writeFileSync(path.join(root, 'CLAUDE.md'), legacy);
    const result = syncToIDE(root, 'claude', files);
    expect(result.success).toBe(true);
    const saved = backups(root);
    expect(saved).toHaveLength(1);
    expect(saved[0]).toMatch(/^CLAUDE\.md\.\d{8}-\d{6}\.bak$/);
    expect(fs.readFileSync(path.join(root, '.paradigm', 'backups', saved[0]), 'utf8')).toBe(legacy);
    expect(result.message).toContain(path.join('.paradigm', 'backups', saved[0]));
    expect(result.message).toContain('outside the paradigm markers');
    const out = fs.readFileSync(path.join(root, 'CLAUDE.md'), 'utf8');
    expect(out.startsWith(REGION_BEGIN)).toBe(true);
    expect(out).not.toContain('A line I added by hand.');
  });

  it('does not back up an unedited pre-marker Paradigm file', () => {
    const root = project();
    fs.writeFileSync(path.join(root, 'CLAUDE.md'), generated());
    const result = syncToIDE(root, 'claude', files);
    expect(result.success).toBe(true);
    expect(result.message).toBe('Generated CLAUDE.md');
    expect(backups(root)).toEqual([]);
  });

  it('leaves a file with broken markers byte for byte and reports why', () => {
    const root = project();
    const broken = `# Mine\n${REGION_BEGIN}\nhalf a region, no end marker\n`;
    fs.writeFileSync(path.join(root, 'CLAUDE.md'), broken);
    const result = syncToIDE(root, 'claude', files);
    expect(result.success).toBe(false);
    expect(result.message).toMatch(/^Left CLAUDE\.md unchanged: found 1 paradigm:begin and 0 paradigm:end/);
    expect(fs.readFileSync(path.join(root, 'CLAUDE.md'), 'utf8')).toBe(broken);
    expect(backups(root)).toEqual([]);
  });

  it('refuses two marker pairs too', () => {
    const root = project();
    const twice = `${REGION_BEGIN}\na\n${REGION_END}\n${REGION_BEGIN}\nb\n${REGION_END}\n`;
    fs.writeFileSync(path.join(root, 'AGENTS.md'), twice);
    const result = syncToIDE(root, 'agents', files);
    expect(result.success).toBe(false);
    expect(fs.readFileSync(path.join(root, 'AGENTS.md'), 'utf8')).toBe(twice);
  });
});
