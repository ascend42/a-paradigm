// @keeps every file a migrate replaces or removes has its old text in the run's backup folder, also when git never held it
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { execFileSync } from 'child_process';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { migrateRoot } from './runner.js';

describe('the instruction-files step backs up what it replaces or removes', () => {
  let root: string;
  beforeEach(() => { root = fs.mkdtempSync(path.join(os.tmpdir(), 'migrate-instr-')); });
  afterEach(() => { fs.rmSync(root, { recursive: true, force: true }); });

  const put = (rel: string, text: string): void => {
    fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
    fs.writeFileSync(path.join(root, rel), text);
  };

  it('editor rules, Copilot files, the managed files and MCP configs', async () => {
    put('.paradigm/config.yaml', 'version: "2.0"\nproject: fixture\n');
    const old: Record<string, string> = {
      '.cursor/rules/paradigm-core.mdc': '---\nalwaysApply: true\n---\nold core\n',
      '.cursor/rules/paradigm-commands.mdc': '---\nalwaysApply: false\n---\nold commands\n',
      '.github/copilot-instructions.md': '# old copilot\n',
      '.github/instructions/paradigm-commands.instructions.md': 'old commands\n',
      '.windsurfrules': '# fixture - Paradigm Context\nGenerated for Windsurf by Paradigm.\n',
      'CLAUDE.md': '# mine\n',
      '.mcp.json': '{"mcpServers":{"paradigm":{"command":"old","args":[]}}}',
      '.cursor/mcp.json': '{"mcpServers":{"paradigm":{"command":"old","args":[]}}}',
    };
    for (const [rel, text] of Object.entries(old)) put(rel, text);

    const { report } = await migrateRoot(root, { apply: true, only: ['instruction-files'] });
    expect(report.errors).toBe(0);
    const changed = Object.keys(old).filter((rel) => !fs.existsSync(path.join(root, rel)) || fs.readFileSync(path.join(root, rel), 'utf8') !== old[rel]);
    expect(changed).toEqual(expect.arrayContaining(['.cursor/rules/paradigm-core.mdc', '.cursor/rules/paradigm-commands.mdc', '.github/copilot-instructions.md', '.mcp.json']));
    expect(report.backups).toHaveLength(1);
    for (const rel of changed) expect(fs.readFileSync(path.join(root, report.backups[0], rel), 'utf8'), rel).toBe(old[rel]);
  });

  it('the shared Cursor hook scripts, with the refresh-hooks step', async () => {
    put('.paradigm/config.yaml', 'version: "2.0"\nproject: fixture\n');
    execFileSync('git', ['init', '-q'], { cwd: root });
    put('.cursor/hooks/paradigm-common.sh', '#!/bin/bash\n# Paradigm old common\n');
    const { report } = await migrateRoot(root, { apply: true, only: ['refresh-hooks'] });
    expect(report.steps.filter((s) => s.status === 'error')).toEqual([]);
    expect(fs.readFileSync(path.join(root, '.cursor/hooks/paradigm-common.sh'), 'utf8')).not.toContain('old common');
    expect(fs.readFileSync(path.join(root, report.backups[0], '.cursor/hooks/paradigm-common.sh.bak'), 'utf8')).toContain('old common');
  });

  it('a dry run makes no backup', async () => {
    put('.paradigm/config.yaml', 'version: "2.0"\nproject: fixture\n');
    put('CLAUDE.md', '# mine\n');
    await migrateRoot(root, { dryRun: true, only: ['instruction-files'] });
    expect(fs.existsSync(path.join(root, '.paradigm', 'migrate-backup'))).toBe(false);
  });
});
