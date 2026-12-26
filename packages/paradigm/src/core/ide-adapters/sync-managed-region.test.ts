/**
 * syncToIDE single-file branch with #managed-region: what lands on disk for a
 * fresh file, a hand-written file, a pre-marker Paradigm file (backup path) and
 * a file with broken markers (nothing written).
 */
import { describe, it, expect, afterEach } from 'vitest';
import * as fs from 'fs';
import * as path from 'path';
import { getAdapter, resolveSyncTargets, DEFAULT_SYNC_TARGETS, syncToIDE } from './index.js';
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
    expect(out.indexOf('A line I added by hand.')).toBeGreaterThanOrEqual(0);
    expect(out.indexOf('A line I added by hand.')).toBeLessThan(out.indexOf(REGION_BEGIN));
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

  it('keeps hand-written notes above an old generated CLAUDE.md header (T-2026-12-13-002 item 1)', () => {
    const root = project();
    const notes = '# Orientation\n\nRead docs/BRIEF.md before touching billing.\n\n---\n';
    fs.writeFileSync(path.join(root, 'CLAUDE.md'), `${notes}${generated()}`);
    const result = syncToIDE(root, 'claude', files);
    expect(result.success).toBe(true);
    expect(result.message).toBe('Generated CLAUDE.md');
    const out = fs.readFileSync(path.join(root, 'CLAUDE.md'), 'utf8');
    expect(out.startsWith(`${notes}${REGION_BEGIN}\n`)).toBe(true);
    expect(out.split('Read docs/BRIEF.md').length).toBe(2);
    expect(backups(root)).toEqual([]);
  });

  it('makes no backup of an AGENTS.md an older generator wrote, and one when a person added a paragraph (item 2)', () => {
    // Lines the 8.x AGENTS.md generator wrote and 9.0 does not (legacy-generated-lines.ts holds them).
    const older = [
      '# test-project - AI Agent Instructions',
      '',
      '> Generated by [Paradigm](https://github.com/anthropics/paradigm) v2.0 | Universal AI agent instruction file',
      '',
      '## Symbol System',
      '',
      'Use these prefixes to reference project elements:',
      '',
      '## Paradigm Commands',
      '',
      '| Command | Description |',
      '|---------|-------------|',
      '| `paradigm index` | Generate scan index |',
      '',
      'See `.paradigm/docs/commands.md` for full reference.',
      '',
      '---',
      '',
      '*Generated by Paradigm. Run `paradigm sync agents` to regenerate.*',
      '',
    ].join('\n');

    const clean = project();
    fs.writeFileSync(path.join(clean, 'AGENTS.md'), older);
    expect(syncToIDE(clean, 'agents', files).message).toBe('Generated AGENTS.md');
    expect(backups(clean)).toEqual([]);
    cleanup?.();

    const edited = project();
    const withMine = older.replace(/\n## /, '\nOur staging database is shared: never run migrations against it.\n\n## ');
    fs.writeFileSync(path.join(edited, 'AGENTS.md'), withMine);
    expect(syncToIDE(edited, 'agents', files).message).toContain('previous version saved to');
    expect(backups(edited)).toHaveLength(1);
  });

  // @covers #legacy-generated-lines:round-trip seen file
  it('replaces each instruction file the 8.x generators wrote with no backup (the 9.0 cut retired almost every line)', () => {
    // __fixtures__/8x: the four files as 8.5 generated them for the mock project (level balanced, one override, both optional paths).
    const fixtures = path.join(__dirname, '__fixtures__', '8x');
    for (const [target, fixture, rel] of [
      ['claude', 'CLAUDE.md', 'CLAUDE.md'],
      ['agents', 'AGENTS.md', 'AGENTS.md'],
      ['windsurf', 'windsurfrules.md', '.windsurfrules'],
      ['copilot', 'copilot-instructions.md', path.join('.github', 'copilot-instructions.md')],
    ] as const) {
      const root = project();
      fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
      fs.writeFileSync(path.join(root, rel), fs.readFileSync(path.join(fixtures, fixture), 'utf8'));
      expect(syncToIDE(root, target, files).success, rel).toBe(true);
      expect(backups(root), rel).toEqual([]);
      const out = fs.readFileSync(path.join(root, rel), 'utf8');
      expect(out.startsWith(REGION_BEGIN), rel).toBe(true);
      expect(out, rel).not.toContain('## Agent Onboarding');
      expect(out, rel).not.toContain('## Paradigm Commands');
      cleanup?.();
    }
  });
});

describe('copilot-instructions.md under #managed-region (item 3)', () => {
  const COPILOT = path.join('.github', 'copilot-instructions.md');
  const rule = (root: string) => path.join(root, '.github', 'instructions', 'paradigm-purpose.instructions.md');
  const core = () => getAdapter('copilot')!.generateFiles!(files).find((f) => f.managed)!.content;

  it('writes copilot-instructions.md as a region and the rule files whole', () => {
    const root = project();
    const result = syncToIDE(root, 'copilot', files);
    expect(result.success).toBe(true);
    const out = fs.readFileSync(path.join(root, COPILOT), 'utf8');
    expect(out.startsWith(REGION_BEGIN)).toBe(true);
    expect(out.trimEnd().endsWith(REGION_END)).toBe(true);
    expect(fs.readFileSync(rule(root), 'utf8')).not.toContain(REGION_BEGIN);
    // stable
    syncToIDE(root, 'copilot', files);
    expect(fs.readFileSync(path.join(root, COPILOT), 'utf8')).toBe(out);
  });

  it('keeps a hand-written copilot-instructions.md and appends the region', () => {
    const root = project();
    fs.mkdirSync(path.join(root, '.github'), { recursive: true });
    const mine = '# Copilot rules\n\nPrefer small PRs.\n';
    fs.writeFileSync(path.join(root, COPILOT), mine);
    expect(syncToIDE(root, 'copilot', files).success).toBe(true);
    const out = fs.readFileSync(path.join(root, COPILOT), 'utf8');
    expect(out.startsWith(mine.trimEnd())).toBe(true);
    expect(out).toContain(REGION_BEGIN);
  });

  it('turns an unedited pre-marker copilot-instructions.md into the region with no backup', () => {
    const root = project();
    fs.mkdirSync(path.join(root, '.github'), { recursive: true });
    fs.writeFileSync(path.join(root, COPILOT), core());
    const result = syncToIDE(root, 'copilot', files);
    expect(result.success).toBe(true);
    expect(result.message).not.toContain('previous version saved');
    expect(fs.readFileSync(path.join(root, COPILOT), 'utf8').startsWith(REGION_BEGIN)).toBe(true);
    expect(backups(root)).toEqual([]);
  });

  it('backs up an edited pre-marker copilot-instructions.md', () => {
    const root = project();
    fs.mkdirSync(path.join(root, '.github'), { recursive: true });
    fs.writeFileSync(path.join(root, COPILOT), `${core()}\nAlways answer in British English.\n`);
    const result = syncToIDE(root, 'copilot', files);
    expect(result.message).toContain('previous version saved to');
    expect(backups(root)[0]).toMatch(/^copilot-instructions\.md\.\d{8}-\d{6}\.bak$/);
  });

  it('leaves copilot-instructions.md with broken markers unchanged, reports it, and still writes the rule files', () => {
    const root = project();
    fs.mkdirSync(path.join(root, '.github'), { recursive: true });
    const broken = `${REGION_BEGIN}\nno end\n`;
    fs.writeFileSync(path.join(root, COPILOT), broken);
    const result = syncToIDE(root, 'copilot', files);
    expect(result.success).toBe(false);
    expect(result.message).toMatch(/^Left \.github\/copilot-instructions\.md unchanged/);
    expect(fs.readFileSync(path.join(root, COPILOT), 'utf8')).toBe(broken);
    expect(fs.existsSync(rule(root))).toBe(true);
  });
});

// @covers #sync-plan:round-trip seen file
describe('rule files 9.0 retired', () => {
  it('sync cursor deletes the retired rules, keeps a rule Paradigm never wrote, and a dry run only lists them', () => {
    const root = project();
    const rules = path.join(root, '.cursor', 'rules');
    fs.mkdirSync(rules, { recursive: true });
    for (const name of ['paradigm-workflow.mdc', 'paradigm-navigator.mdc', 'paradigm-logging.mdc']) {
      fs.writeFileSync(path.join(rules, name), '---\nalwaysApply: true\n---\nold text\n');
    }
    fs.writeFileSync(path.join(rules, 'team-style.mdc'), 'ours\n');

    const plan = { dryRun: true, changed: [] as string[] };
    syncToIDE(root, 'cursor', files, false, plan);
    expect(plan.changed).toContain('.cursor/rules/paradigm-workflow.mdc');
    expect(fs.existsSync(path.join(rules, 'paradigm-workflow.mdc'))).toBe(true);

    expect(syncToIDE(root, 'cursor', files).success).toBe(true);
    for (const name of ['paradigm-workflow.mdc', 'paradigm-navigator.mdc', 'paradigm-logging.mdc']) {
      expect(fs.existsSync(path.join(rules, name)), name).toBe(false);
    }
    expect(fs.readFileSync(path.join(rules, 'team-style.mdc'), 'utf8')).toBe('ours\n');
    expect(fs.existsSync(path.join(rules, 'paradigm-core.mdc'))).toBe(true);
  });

  it('sync copilot deletes the retired instruction files', () => {
    const root = project();
    const dir = path.join(root, '.github', 'instructions');
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'paradigm-agent-hints.instructions.md'), 'old\n');
    expect(syncToIDE(root, 'copilot', files).success).toBe(true);
    expect(fs.existsSync(path.join(dir, 'paradigm-agent-hints.instructions.md'))).toBe(false);
    expect(fs.existsSync(path.join(dir, 'paradigm-purpose.instructions.md'))).toBe(true);
  });
});

describe('resolveSyncTargets (item 4)', () => {
  it('is every shift target in a project with no instruction files', () => {
    expect(resolveSyncTargets(project())).toEqual([...DEFAULT_SYNC_TARGETS]);
  });

  it('is the targets already present, in shift order, legacy files included', () => {
    const root = project();
    fs.writeFileSync(path.join(root, 'AGENTS.md'), 'x');
    fs.writeFileSync(path.join(root, '.cursorrules'), 'x');
    fs.mkdirSync(path.join(root, '.vscode'));
    expect(resolveSyncTargets(root)).toEqual(['cursor', 'agents']);
  });
});
