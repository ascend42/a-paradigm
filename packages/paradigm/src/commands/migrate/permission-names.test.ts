// @keeps a retired per-operation tool name in .claude permission lists becomes its family form; nothing else in the file moves
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { migrateRoot } from './runner.js';

describe('the permission lists: retired names become their family form (9.0.1)', () => {
  let root: string;

  beforeEach(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'v901-permissions-'));
    fs.mkdirSync(path.join(root, '.paradigm'), { recursive: true });
    fs.writeFileSync(path.join(root, '.paradigm', 'config.yaml'), 'version: "2.0"\nproject: fixture\n');
    fs.mkdirSync(path.join(root, '.claude'), { recursive: true });
  });

  afterEach(() => {
    fs.rmSync(root, { recursive: true, force: true });
  });

  const readJson = (rel: string): Record<string, unknown> => JSON.parse(fs.readFileSync(path.join(root, rel), 'utf8'));

  it('with the person\'s yes, rewrites a retired name to its family, keeps every other key, lists what has no replacement, backs up first, and a second apply changes nothing', async () => {
    const before = {
      permissions: {
        allow: ['Bash(npm test)', 'mcp__paradigm__paradigm_agent_activate', 'mcp__paradigm__paradigm_lore', 'mcp__paradigm__paradigm_lore_record', 'mcp__paradigm__paradigm_graduation'],
        deny: ['mcp__paradigm__paradigm_assessment_record'],
        ask: ['mcp__paradigm__paradigm_totally_unknown'],
      },
      model: 'opus',
      hooks: { Stop: [{ hooks: [{ type: 'command', command: 'bash x.sh' }] }] },
    };
    const text = `${JSON.stringify(before, null, 2)}\n`;
    fs.writeFileSync(path.join(root, '.claude', 'settings.json'), text);
    fs.writeFileSync(path.join(root, '.claude', 'settings.local.json'), `${JSON.stringify({ permissions: { allow: ['mcp__paradigm__paradigm_lore_record'] } }, null, 2)}\n`);

    const dry = (await migrateRoot(root, { dryRun: true, allowWiderPermissions: true, only: ['legacy-permission-names'] })).report;
    expect(fs.readFileSync(path.join(root, '.claude', 'settings.json'), 'utf8')).toBe(text);
    expect(dry.steps[0].details).toEqual(expect.arrayContaining([
      '.claude/settings.json: rewrite mcp__paradigm__paradigm_agent_activate to mcp__paradigm__paradigm_agent; mcp__paradigm__paradigm_lore_record to mcp__paradigm__paradigm_lore (already listed: dropped); mcp__paradigm__paradigm_assessment_record to mcp__paradigm__paradigm_lore',
      expect.stringContaining('mcp__paradigm__paradigm_graduation: no replacement; left as it is'),
    ]));

    const applied = (await migrateRoot(root, { apply: true, allowWiderPermissions: true, only: ['legacy-permission-names'] })).report;
    expect(applied.errors).toBe(0);
    expect(applied.filesChanged).toEqual(expect.arrayContaining(['.claude/settings.json', '.claude/settings.local.json']));
    const after = readJson('.claude/settings.json');
    expect(after.permissions).toEqual({
      allow: ['Bash(npm test)', 'mcp__paradigm__paradigm_agent', 'mcp__paradigm__paradigm_lore', 'mcp__paradigm__paradigm_graduation'],
      deny: ['mcp__paradigm__paradigm_lore'],
      ask: ['mcp__paradigm__paradigm_totally_unknown'],
    });
    // no other key is touched
    expect(after.model).toBe('opus');
    expect(after.hooks).toEqual(before.hooks);
    expect(readJson('.claude/settings.local.json')).toEqual({ permissions: { allow: ['mcp__paradigm__paradigm_lore'] } });
    // the whole file is backed up first, as it was
    const runs = fs.readdirSync(path.join(root, '.paradigm', 'migrate-backup')).filter((n) => n !== '.gitignore');
    expect(fs.readFileSync(path.join(root, '.paradigm', 'migrate-backup', runs[runs.length - 1], '.claude', 'settings.json'), 'utf8')).toBe(text);

    const second = (await migrateRoot(root, { apply: true, allowWiderPermissions: true, only: ['legacy-permission-names'] })).report;
    expect(second.filesChanged).toEqual([]);
    expect(readJson('.claude/settings.json')).toEqual(after);
  });

  it('without a yes, an allow entry that would widen is left and listed for a person, while deny and an already listed family are still rewritten', async () => {
    const rel = path.join(root, '.claude', 'settings.local.json');
    fs.writeFileSync(rel, JSON.stringify({ permissions: {
      allow: ['mcp__paradigm__paradigm_lore_record', 'mcp__paradigm__paradigm_agent', 'mcp__paradigm__paradigm_agent_list'],
      deny: ['mcp__paradigm__paradigm_lore_delete'],
    } }, null, 2));
    const { report, worklist } = await migrateRoot(root, { apply: true, only: ['legacy-permission-names'] });
    expect(report.errors).toBe(0);
    expect(readJson('.claude/settings.local.json')).toEqual({ permissions: {
      allow: ['mcp__paradigm__paradigm_lore_record', 'mcp__paradigm__paradigm_agent'],
      deny: ['mcp__paradigm__paradigm_lore'],
    } });
    const items = worklist.filter((i) => i.kind === 'permission-would-widen');
    expect(items.map((i) => i.target)).toEqual(['mcp__paradigm__paradigm_lore_record']);
    expect(items[0].why).toMatch(/would also allow: .*delete/);

    // what is left for a person is not a pending step, and a second run writes nothing
    const again = (await migrateRoot(root, { apply: true, only: ['legacy-permission-names'] })).report;
    expect(again.pending).toBe(0);
    expect(again.filesChanged).toEqual([]);
  });
});
