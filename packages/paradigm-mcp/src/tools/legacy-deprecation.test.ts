// @covers #tool-family:round-trip seen output
/**
 * 9.0: the pre-7.13 per-op tool names and the two removed families
 * (paradigm_assessment, paradigm_graduation) are not callable. A call returns
 * an error that names what to call instead. The rewrite `paradigm migrate`
 * uses still knows every old name.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { CallToolRequestSchema, ListToolsRequestSchema } from '@modelcontextprotocol/sdk/types.js';
import { registerTools, removedToolError } from './index.js';
import { invalidateFeatureCache } from '../utils/tool-registry.js';
import { loadProjectContext } from '../utils/index-loader.js';
import { getSessionTracker } from '../utils/session-tracker.js';
import { rewriteLegacyToolNames, renamedLegacyTools, hasLegacyToolNames } from './legacy-tool-rewrite.js';
import { LEGACY_TOOL_MAP, REMOVED_TOOL_MAP } from './legacy-tool-map.js';
import { isDeprecatedAlias } from '../utils/tool-family.js';

type Result = { content: Array<{ type: string; text: string }>; isError?: boolean };
const repo = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'legacy-removed-')));
let call: (name: string, args: Record<string, unknown>) => Promise<Result>;
let list: () => Promise<Array<{ name: string }>>;
const prevRecovery = process.env.PARADIGM_AUTO_RECOVERY;

beforeAll(async () => {
  process.env.PARADIGM_AUTO_RECOVERY = '0';
  for (const d of ['lore', 'tasks']) fs.mkdirSync(path.join(repo, '.paradigm', d), { recursive: true });
  fs.writeFileSync(path.join(repo, '.paradigm', 'config.yaml'), 'version: "2.0"\nproject: legacy-removed\n');
  fs.writeFileSync(path.join(repo, '.purpose'), 'version: "2.0"\ncomponents:\n  x:\n    description: a component\n');
  invalidateFeatureCache();
  const ctx = await loadProjectContext(repo);
  getSessionTracker().setRootDir(repo);
  const handlers = new Map<unknown, (req: { params: Record<string, unknown> }) => Promise<unknown>>();
  const server = { setRequestHandler: (s: unknown, h: never) => void handlers.set(s, h), sendToolListChanged: async () => undefined };
  registerTools(server as never, () => ctx, async () => ctx);
  list = async () => ((await handlers.get(ListToolsRequestSchema)!({ params: {} })) as { tools: Array<{ name: string }> }).tools;
  call = (name, args) => handlers.get(CallToolRequestSchema)!({ params: { name, arguments: args } }) as Promise<Result>;
});

afterAll(() => {
  if (prevRecovery === undefined) delete process.env.PARADIGM_AUTO_RECOVERY;
  else process.env.PARADIGM_AUTO_RECOVERY = prevRecovery;
  fs.rmSync(repo, { recursive: true, force: true });
});

describe('a pre-7.13 per-op name is not callable', () => {
  it('returns an error naming the family form, and runs nothing', async () => {
    const r = await call('paradigm_lore_timeline', {});
    expect(r.isError).toBe(true);
    expect(r.content).toHaveLength(1);
    const { error } = JSON.parse(r.content[0].text) as { error: string };
    expect(error).toBe("paradigm_lore_timeline was removed in Paradigm 9.0. Call paradigm_lore({op:'timeline'}) instead. `paradigm migrate` rewrites old names in instruction files, habits and permission lists.");
    // the handler did not run: a write through the old name leaves nothing on disk
    const w = await call('paradigm_lore_record', { type: 'agent-session', title: 't', summary: 's' });
    expect(w.isError).toBe(true);
    expect(fs.readdirSync(path.join(repo, '.paradigm', 'lore'))).toEqual([]);
  });

  it('every renamed name is refused, and a folded anchor names its argument', () => {
    for (const name of Object.keys(LEGACY_TOOL_MAP)) {
      if (isDeprecatedAlias(name)) expect(removedToolError(name), name).toContain('was removed in Paradigm 9.0');
      else expect(removedToolError(name), name).toBeNull();
    }
    expect(removedToolError('paradigm_plugin_check')).toContain("paradigm_status({check:'plugins'})");
    expect(removedToolError('paradigm_no_such_tool')).toBeNull();
  });

  it('the family form runs and carries no notice', async () => {
    const r = await call('paradigm_lore', { op: 'timeline' });
    expect(r.isError).toBeFalsy();
    expect(r.content).toHaveLength(1);
    expect(r.content[0].text).not.toContain('deprecated');
    expect(r.content[0].text).not.toContain('removed in');
  });
});

describe('the families 9.0 removed', () => {
  it('paradigm_assessment is not listed, cannot be activated into the list, and a call names paradigm_lore', async () => {
    await call('paradigm_tool_activate', { feature: 'assessment' });
    const names = (await list()).map((t) => t.name);
    expect(names).not.toContain('paradigm_assessment');
    expect(names).not.toContain('paradigm_graduation');
    const r = await call('paradigm_assessment', { op: 'list' });
    expect(r.isError).toBe(true);
    expect(r.content[0].text).toContain('paradigm_assessment was removed in Paradigm 9.0. Call paradigm_lore instead.');
    expect(removedToolError('paradigm_assessment_record')).toContain("paradigm_lore({op:'record'})");
  });

  it('paradigm_graduation says nothing replaces it', async () => {
    const r = await call('paradigm_graduation', { op: 'status' });
    expect(r.isError).toBe(true);
    expect(r.content[0].text).toContain('nothing replaces it');
    expect(removedToolError('paradigm_graduate_check')).toContain('nothing replaces it');
  });

  it('no removed name is a registered handler key', () => {
    for (const name of Object.keys(REMOVED_TOOL_MAP)) expect(LEGACY_TOOL_MAP[name], name).toBeUndefined();
  });
});

describe('rewriteLegacyToolNames', () => {
  it('rewrites prose, call sites, permissions and folded anchors', () => {
    const src = [
      'Call `paradigm_lore_record` after work.',
      'paradigm_lore_record({ title: "x" })',
      'paradigm_lore_timeline()',
      'mcp__paradigm__paradigm_lore_record',
      'paradigm_plugin_check',
      'paradigm_search stays',
    ].join('\n');
    expect(rewriteLegacyToolNames(src).text).toBe([
      "Call `paradigm_lore({op:'record'})` after work.",
      "paradigm_lore({op:'record', title: \"x\" })",
      "paradigm_lore({op:'timeline'})",
      'mcp__paradigm__paradigm_lore',
      "paradigm_status({check:'plugins'})",
      'paradigm_search stays',
    ].join('\n'));
    expect(rewriteLegacyToolNames('- paradigm_lore_record', { form: 'dotted' }).text).toBe('- paradigm_lore.record');
  });

  it('rewrites the per-op names of a removed family to what replaces them', () => {
    expect(rewriteLegacyToolNames('Call `paradigm_assessment_record` then paradigm_assessment_search.').text)
      .toBe("Call `paradigm_lore({op:'record'})` then paradigm_lore({op:'search'}).");
    // a name nothing replaces is left for a person to remove: rewriting it to nothing would break the sentence
    expect(rewriteLegacyToolNames('run paradigm_graduate_status').text).toBe('run paradigm_graduate_status');
  });

  it('is idempotent over every legacy name', () => {
    const all = Object.keys(renamedLegacyTools()).map(n => `${n} ${n}({ a: 1 }) mcp__p__${n}`).join('\n');
    const once = rewriteLegacyToolNames(all).text;
    expect(hasLegacyToolNames(once)).toBe(false);
    expect(rewriteLegacyToolNames(once).text).toBe(once);
  });
});
