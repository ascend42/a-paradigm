/**
 * Tests for native plugin-agent launch wiring (fix/sync-plugin-agents-to-claude-agents-dir).
 *
 * The paradigm Claude Code plugin ships five agents at plugins/paradigm/agents/
 * (architect, builder, reviewer, security, tester), loaded namespaced as
 * `paradigm:<role>` WITH real role-scoped tool guardrails. Execute-mode stage
 * agents must carry a `nativeSubagentType` of `paradigm:<role>` for those five
 * roles so a launcher can spawn them with their restrictions — while the portable
 * `subagentType: 'general-purpose'` default is preserved for every agent (the
 * fallback for hosts without namespaced plugin agents and for archetypes with no
 * plugin .md).
 */

import { describe, it, expect } from 'vitest';
import * as fs from 'fs';
import * as path from 'path';
import { buildAgentPromptInternal, PLUGIN_AGENT_ROLES } from './orchestration.js';
import { ANCHOR_TOOLS, FAMILY_META } from './families.js';
import { RECEIPT_CODES, RECEIPT_CODE_LINES, RECEIPT_FORM_OPTIONAL, parseReceipt } from '../utils/receipt.js';

/** Minimal AgentDefinition sufficient for prompt assembly. */
function agentDef(name: string) {
  return {
    name,
    role: `${name} role`,
    focus: { reads: ['**/*'], writes: ['**/*'] },
  } as any;
}

function build(name: string) {
  return buildAgentPromptInternal({
    agent: agentDef(name),
    task: 'Implement feature X',
    symbols: ['#feature-x'],
  });
}

describe('native plugin-agent launch wiring', () => {
  const CORE_FIVE = ['architect', 'builder', 'reviewer', 'security', 'tester'];

  it('exposes exactly the five plugin-shipped roles as PLUGIN_AGENT_ROLES', () => {
    expect([...PLUGIN_AGENT_ROLES].sort()).toEqual([...CORE_FIVE].sort());
  });

  for (const role of CORE_FIVE) {
    it(`sets nativeSubagentType to paradigm:${role} for the core-5 role "${role}"`, () => {
      const result = build(role);
      expect(result.nativeSubagentType).toBe(`paradigm:${role}`);
      // Portable default is unchanged.
      expect(result.subagentType).toBe('general-purpose');
    });
  }

  for (const role of ['advocate', 'captain', 'compliance', 'documentor', 'some-noncore']) {
    it(`leaves nativeSubagentType undefined for the non-core role "${role}"`, () => {
      const result = build(role);
      expect(result.nativeSubagentType).toBeUndefined();
      // Portable default is still general-purpose.
      expect(result.subagentType).toBe('general-purpose');
    });
  }

  it('a mixed roster (core + non-core) marks only the core member', () => {
    const architect = build('architect');
    const nonCore = build('some-noncore');
    expect(architect.nativeSubagentType).toBe('paradigm:architect');
    expect(nonCore.nativeSubagentType).toBeUndefined();
    // subagentType is the portable default for BOTH.
    expect(architect.subagentType).toBe('general-purpose');
    expect(nonCore.subagentType).toBe('general-purpose');
  });

  it('native id is always paradigm:<role>, never bare or aliased', () => {
    for (const role of CORE_FIVE) {
      expect(build(role).nativeSubagentType).toMatch(/^paradigm:[a-z]+$/);
    }
  });
});

/**
 * The five definitions themselves (Paradigm 9.0 phase 1, #agent-definitions):
 * each agent can call the Paradigm tools its own text names, under either
 * install name; a read-only role holds read-only tools only (L10: the
 * read-only anchors and no family, because an allowlist cannot name an op);
 * and each ends with the pre-printed receipt form. Hand-edited until phase 4
 * generates them.
 */
describe('plugin agent definitions: tool lists and the receipt form', () => {
  const AGENTS_DIR = path.resolve(__dirname, '..', '..', '..', '..', 'plugins', 'paradigm', 'agents');
  const fixture = JSON.parse(fs.readFileSync(path.resolve(__dirname, '__fixtures__', 'paradigm-tools-list.json'), 'utf8')) as {
    tools: Array<{ name: string; annotations?: { readOnlyHint?: boolean } }>;
  };
  const readOnly = new Set(fixture.tools.filter((t) => t.annotations?.readOnlyHint === true).map((t) => t.name));
  const families = new Set(FAMILY_META.map((f) => f.name));
  const BUILT_IN = ['Read', 'Grep', 'Glob', 'Edit', 'Write', 'Bash', 'WebSearch', 'WebFetch'];
  const READ_ONLY_ROLES = ['architect', 'reviewer', 'security'];
  const PROJECT = 'mcp__paradigm__';
  const PLUGIN = 'mcp__plugin_paradigm_paradigm__';

  function definition(role: string) {
    const text = fs.readFileSync(path.join(AGENTS_DIR, `${role}.md`), 'utf8');
    const [, front, body] = /^---\n([\s\S]*?)\n---\n([\s\S]*)$/.exec(text)!;
    const line = (key: string): string[] => (new RegExp(`^${key}: (.*)$`, 'm').exec(front)?.[1] ?? '').split(',').map((t) => t.trim()).filter(Boolean);
    const tools = line('tools');
    return {
      body,
      tools,
      disallowed: line('disallowedTools'),
      project: tools.filter((t) => t.startsWith(PROJECT)).map((t) => t.slice(PROJECT.length)),
      plugin: tools.filter((t) => t.startsWith(PLUGIN)).map((t) => t.slice(PLUGIN.length)),
    };
  }

  it('ships exactly the five role files', () => {
    expect(fs.readdirSync(AGENTS_DIR).sort()).toEqual(['architect.md', 'builder.md', 'reviewer.md', 'security.md', 'tester.md']);
  });

  for (const role of ['architect', 'builder', 'reviewer', 'security', 'tester']) {
    describe(role, () => {
      const def = definition(role);

      it('lists a built-in tool, so the list resolves under either install', () => {
        expect(def.tools.filter((t) => BUILT_IN.includes(t)).length).toBeGreaterThan(0);
        expect(def.tools).toContain('Read');
      });

      it('names every Paradigm tool explicitly under both install names, and each one exists', () => {
        expect(def.project.length).toBeGreaterThan(0);
        expect([...def.plugin].sort()).toEqual([...def.project].sort());
        expect(def.tools.some((t) => t.includes('*') || t === 'mcp__paradigm' || t === 'mcp__plugin_paradigm_paradigm')).toBe(false);
        for (const tool of def.project) {
          expect((ANCHOR_TOOLS as readonly string[]).includes(tool) || families.has(tool), tool).toBe(true);
          expect(fixture.tools.some((t) => t.name === tool), `${tool} is in the default tools list`).toBe(true);
        }
        // every tool in the list is a built-in or one of the two install names: nothing else to fail to resolve
        expect(def.tools.filter((t) => !BUILT_IN.includes(t) && !t.startsWith(PROJECT) && !t.startsWith(PLUGIN))).toEqual([]);
      });

      it('can call every Paradigm tool its own text names', () => {
        // tool names are written in backticks; `paradigm_<name>` in the note on install names is not one
        const named = new Set([...def.body.matchAll(/`(paradigm_[a-z_]+)`/g)].map((m) => m[1]));
        expect(named.size).toBeGreaterThan(0);
        for (const tool of named) expect(def.project, `${role}.md names ${tool}`).toContain(tool);
      });

      if (READ_ONLY_ROLES.includes(role)) {
        it('is read-only: no write tool, no shell, and every Paradigm tool is readOnlyHint in the tools-list fixture', () => {
          for (const t of ['Write', 'Edit', 'Bash', 'NotebookEdit']) {
            expect(def.tools).not.toContain(t);
            expect(def.disallowed).toContain(t);
          }
          for (const tool of def.project) {
            expect(readOnly.has(tool), `${tool} is read-only`).toBe(true);
            expect(families.has(tool), `${tool} is not an op family`).toBe(false);
          }
        });
      }

      it('ends with the pre-printed receipt form: its own items c1.., the two optional lines INSIDE the block, END, and nothing after it', () => {
        const at = def.body.lastIndexOf('## Receipt');
        expect(at).toBeGreaterThan(0);
        const section = def.body.slice(at);
        const listed = [...section.matchAll(/^ (c\d) \S/gm)].map((m) => m[1]);
        expect(listed.length).toBeGreaterThanOrEqual(3);
        expect(listed.length).toBeLessThanOrEqual(7);
        expect(listed).toEqual(listed.map((_, i) => `c${i + 1}`));
        const form = /```\n(RECEIPT --\n[\s\S]*?)\n```/.exec(section)![1].split('\n');
        // The optional lines are in the block, above END, to delete or fill in. Printed under END (phase 1) they drew
        // the agent's own lines there: 3 runs in 12 lost every blocker they wrote.
        expect(form).toEqual(['RECEIPT --', ...listed.map((id) => `item ${id}`), ...RECEIPT_FORM_OPTIONAL, 'END']);
        // the fence that closes the form is the end of the definition: nothing instructive follows END
        expect(def.body.trimEnd().endsWith('END\n```')).toBe(true);
        expect(section).toContain('`done`, `na` or `notdone`');
        expect(section).toContain('write nothing after `END`');
        expect(section).toContain('keep it inside the form, above `END`');
        // the form as printed is a form, not a receipt; filled in, it parses with nothing left over
        expect(parseReceipt(form.join('\n'))).toMatchObject({ present: true, parsed: false, unparsed: 0, blockers: [], flags: [] });
        const filled = form.map((l) => (l.startsWith('item ') ? `${l} done checked` : l)).join('\n');
        expect(parseReceipt(filled)).toMatchObject({ parsed: true, ended: true, unparsed: 0, blockers: [], flags: [] });
        expect(parseReceipt(filled).items.map((i) => i.id)).toEqual(listed);
        const used = form.map((l) => (l.startsWith('item ') ? `${l} notdone` : l.startsWith('blocker') ? 'blocker tool-missing paradigm_ripple not in my tool list' : l)).join('\n');
        expect(parseReceipt(used).blockers).toEqual([{ code: 'tool-missing', target: 'paradigm_ripple', text: 'not in my tool list' }]);
      });

      it('defines every code in a few words and says a target is ONE token', () => {
        const section = def.body.slice(def.body.lastIndexOf('## Receipt'));
        const before = section.slice(0, section.indexOf('```\nRECEIPT --'));
        for (const line of RECEIPT_CODE_LINES) expect(before.split('\n'), line).toContain(line);
        expect(RECEIPT_CODE_LINES).toHaveLength(RECEIPT_CODES.length);
        expect(before).toContain(' tool-missing      a tool your instructions name is not available to you');
        expect(before).toContain(' needs-tier        this needs a larger model');
        expect(before).toContain('`<target>` is ONE token: a file path, a tool name or a `#symbol`.');
      });

      it('stays short and repeats none of the statements that were false', () => {
        // 95, not 80: each form now carries the eleven code meanings (codes without them were invented or misused)
        expect(def.body.split('\n').length).toBeLessThanOrEqual(95);
        expect(def.body).not.toMatch(/WILL block|health\.yaml|paradigm_test_fixtures/);
        expect(def.body).not.toMatch(/paradigm_purpose[^\n]*validate/);
      });
    });
  }

  it('the builder holds the two write tools its text needs and the tester none', () => {
    const anchors = ['paradigm_gates_for_route', 'paradigm_navigate', 'paradigm_related', 'paradigm_retrieve', 'paradigm_ripple', 'paradigm_search', 'paradigm_status'];
    expect([...definition('builder').project].sort()).toEqual([...anchors, 'paradigm_purpose', 'paradigm_reindex'].sort());
    for (const role of ['architect', 'reviewer', 'security', 'tester']) expect([...definition(role).project].sort()).toEqual(anchors);
  });

  it('the reviewer and security are told how the change reaches them, and what to answer when it does not, in the same words', () => {
    // The measurement: the security agent was handed file names and no diff, and wrote `flag cannot-observe diff`
    // after END, where the reviewer's text would have had it write `blocker material-missing diff`.
    const seeing = (role: string): string => {
      const text = fs.readFileSync(path.join(AGENTS_DIR, `${role}.md`), 'utf8');
      const at = text.indexOf('## Seeing the change');
      expect(at).toBeGreaterThan(0);
      return text.slice(at, text.indexOf('\n## ', at + 5));
    };
    const [reviewer, security] = [seeing('reviewer'), seeing('security')];
    const shared = [
      'You have no shell, so you cannot run `git diff`. A change reaches you as a diff file named in your task: Read it first, then the changed files as they are now.',
      "- The task names no diff file and no files: do not guess at them. Fill in the form's `blocker` line as `blocker material-missing diff`, inside the form, and stop.",
      "- The task names the changed files and no diff file: work from the files as they are now, and fill in the form's `flag` line as `flag material-missing diff`, inside the form.",
    ];
    for (const text of [reviewer, security]) {
      for (const line of shared) expect(text.split('\n')).toContain(line);
      expect(text).not.toContain('cannot-observe');
    }
    // the first four lines (heading, blank, how it arrives, blank) and the two cases are the same text
    expect(reviewer.split('\n').slice(0, 6)).toEqual(security.split('\n').slice(0, 6));
  });
});
