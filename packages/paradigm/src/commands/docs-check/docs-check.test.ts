// @covers #docs-check:round-trip seen output
/**
 * `paradigm docs check` (#docs-check) against a fixture docs tree
 * (__fixtures__/docs-tree): what is reported, what is skipped as history,
 * what the allow file accepts, and that nothing is written.
 */

import { describe, it, expect } from 'vitest';
import * as crypto from 'crypto';
import * as fs from 'fs';
import * as path from 'path';
import { Command } from 'commander';

import { checkText, commandTreeOf, olderThanPreviousMinor, toolTables, markedHistory, REMOVED_OPS, SHIPPED_HOOKS, type CommandNode } from './check.js';
import { configKeysFromSchema, formatDocsCheck, runDocsCheck } from './index.js';

const FIXTURE = path.join(__dirname, '__fixtures__', 'docs-tree');
const REPO = path.resolve(__dirname, '..', '..', '..', '..', '..');

function program(): Command {
  const p = new Command('paradigm');
  p.command('status').alias('st');
  p.command('doctor');
  p.command('migrate');
  p.command('ripple <symbol>');
  const purpose = p.command('purpose');
  purpose.command('validate [path]');
  const agent = p.command('agent');
  agent.command('list');
  agent.command('activate <id>');
  p.command('override [id]').command('list');
  return p;
}

const TREE: CommandNode = commandTreeOf(program());
const names = (file: string, r = runDocsCheck(FIXTURE, TREE, [], '9.0.0')): string[] =>
  r.findings.filter((f) => f.file === file).map((f) => `${f.kind}:${f.name}`);

function treeHash(dir: string): string {
  const h = crypto.createHash('sha256');
  const visit = (d: string): void => {
    for (const e of fs.readdirSync(d, { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : 1))) {
      const p = path.join(d, e.name);
      const s = fs.statSync(p);
      h.update(`${p}\0${s.mtimeMs}\0${s.size}\0`);
      if (e.isDirectory()) visit(p);
      else h.update(fs.readFileSync(p));
    }
  };
  visit(dir);
  return h.digest('hex');
}

describe('commandTreeOf', () => {
  it('reads names, aliases, arguments and subcommands from the commander program', () => {
    expect(TREE.subs.map((s) => s.name)).toEqual(['status', 'doctor', 'migrate', 'ripple', 'purpose', 'agent', 'override']);
    expect(TREE.subs[0].aliases).toEqual(['st']);
    expect(TREE.subs.find((s) => s.name === 'ripple')?.hasArgs).toBe(true);
    expect(TREE.subs.find((s) => s.name === 'purpose')?.subs.map((s) => s.name)).toEqual(['validate']);
  });
});

describe('paradigm docs check on the fixture tree', () => {
  const result = runDocsCheck(FIXTURE, TREE, [], '9.0.0');

  it('reports each kind in README.md with its line', () => {
    expect(names('README.md', result).sort()).toEqual([
      'command:paradigm frobnicate',
      'command:paradigm graduate',
      'command:paradigm purpose polish',
      'config-key:limits.maxTokens',
      'config-key:mcp.tools.legacy_listing',
      'hook:paradigm-prompt-gate.sh',
      'tool-op:paradigm_ambient op learn',
      'tool-op:paradigm_lore op teleport',
      'tool:paradigm_assessment',
      'tool:paradigm_lore_record',
      'version:7.15.0',
    ].sort());
    const frob = result.findings.find((f) => f.name === 'paradigm frobnicate' && f.file === 'README.md');
    expect(frob?.line).toBe(3);
  });

  it('suggests the family form for a legacy tool name and the replacement for a removed one', () => {
    const by = (name: string) => result.findings.find((f) => f.name === name)?.suggestion;
    expect(by('paradigm_lore_record')).toBe("paradigm_lore({op:'record'})");
    expect(by('paradigm_assessment')).toBe('paradigm_lore');
    expect(by('paradigm graduate')).toMatch(/nothing replaces it/);
    expect(by('paradigm_lore op teleport')).toMatch(/^ops: .*record/);
  });

  it('does not report: a real command, an alias-free family call, a line that says the thing was removed, prose inside an output block, a shipped hook, a known key, a dated or minimum version', () => {
    const readme = names('README.md', result).join('\n');
    expect(readme).not.toMatch(/paradigm status|paradigm doctor|paradigm purpose validate/);
    expect(readme).not.toMatch(/agent sync/);
    expect(readme).not.toMatch(/paradigm agents/);
    expect(readme).not.toMatch(/paradigm-stop\.sh/);
    expect(readme).not.toMatch(/toolCacheTtlMs/);
    expect(result.findings.filter((f) => f.kind === 'version')).toHaveLength(1);
    expect(result.findings.find((f) => f.kind === 'version')?.line).toBe(30);
  });

  it('skips history: lore, design specs, a file marked superseded, and a region switched off', () => {
    expect(names('.paradigm/lore/entry.md', result)).toEqual([]);
    expect(names('docs/specs/design.md', result)).toEqual([]);
    expect(names('docs/guides/old-design.md', result)).toEqual([]);
    expect(names('docs/guides/clean.md', result)).toEqual([]);
    expect(result.filesSkippedAsHistory).toBe(2);
  });

  it('honours the allow file for the file it names only', () => {
    expect(names('docs/guides/allowed.md', result)).toEqual([]);
    expect(names('README.md', result)).toContain('command:paradigm frobnicate');
  });

  it('reads a skill and reports a removed op', () => {
    expect(names('plugins/demo/skills/thing/SKILL.md', result)).toEqual(['tool-op:paradigm_notebook op promote']);
  });

  it('checks a history file when a path names it', () => {
    const r = runDocsCheck(FIXTURE, TREE, ['docs/specs/design.md'], '9.0.0');
    expect(r.findings.map((f) => f.name)).toEqual(['paradigm graduate']);
  });

  it('prints file:line, the kind, the name and the suggestion, then one count line', () => {
    const lines = formatDocsCheck(result);
    expect(lines).toContain("README.md:18  tool  paradigm_lore_record  ->  paradigm_lore({op:'record'})");
    expect(lines[lines.length - 1]).toMatch(/^docs check: 12 stale names in 2 of 4 files \(command 3, tool 2, tool-op 3, hook 1, config-key 2, version 1\); 2 skipped as history\.$/);
  });

  it('writes nothing', () => {
    const before = treeHash(FIXTURE);
    runDocsCheck(FIXTURE, TREE, [], '9.0.0');
    expect(treeHash(FIXTURE)).toBe(before);
  });
});

describe('the tables the checker reads', () => {
  it('knows every tool in the tools-list fixture and every op each lists', () => {
    const list = JSON.parse(fs.readFileSync(path.join(REPO, 'packages/paradigm-mcp/src/tools/__fixtures__/paradigm-tools-list.json'), 'utf8')) as {
      tools: Array<{ name: string; inputSchema?: { properties?: { op?: { enum?: string[] } } } }>;
    };
    const { tools, ops } = toolTables();
    for (const t of list.tools) {
      expect(tools.has(t.name), t.name).toBe(true);
      for (const op of t.inputSchema?.properties?.op?.enum ?? []) {
        // An op 9.0 removed may still be in a fixture captured before the removal: the checker reports it either way.
        if (REMOVED_OPS[t.name]?.[op] !== undefined) continue;
        expect(ops.get(t.name)?.has(op), `${t.name} ${op}`).toBe(true);
      }
    }
  });

  it('names the hook scripts the plugin ships', () => {
    const shipped = fs.readdirSync(path.join(REPO, 'plugins/paradigm/scripts')).filter((f) => f.endsWith('.sh') && f.startsWith('paradigm-'));
    for (const f of shipped) expect(SHIPPED_HOOKS, f).toContain(f);
  });

  it('reads config sections from the schema', () => {
    expect(configKeysFromSchema().limits).toContain('toolCacheTtlMs');
  });

  it('treats every version of the previous major as recent for an x.0 release', () => {
    expect(olderThanPreviousMinor('7.15.0', '9.0.0')).toBe(true);
    expect(olderThanPreviousMinor('8.0.0', '9.0.0')).toBe(false);
    expect(olderThanPreviousMinor('8.3.0', '8.5.0')).toBe(true);
    expect(olderThanPreviousMinor('8.4.1', '8.5.0')).toBe(false);
  });

  it('reads a status line as a history mark, and not a sentence that only uses the word', () => {
    expect(markedHistory('# T\n\nStatus: superseded by X\n')).toBe(true);
    expect(markedHistory('# T\n\n**Status:** historical\n')).toBe(true);
    expect(markedHistory('# T\n\nThis page lists what was superseded.\n')).toBe(false);
  });

  it('does not take a word after a command with arguments for a subcommand', () => {
    expect(checkText('x.md', '`paradigm ripple checkout` and `paradigm override abc`', { tree: TREE, version: '9.0.0' })).toEqual([]);
    expect(checkText('x.md', '`paradigm agent promote`', { tree: TREE, version: '9.0.0' }).map((f) => f.name)).toEqual(['paradigm agent promote']);
  });
});
