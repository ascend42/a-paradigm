/**
 * 8.3.0: legacy alias calls still run and carry a deprecation notice once per
 * name per process; paradigm_assessment no longer auto-loads from .paradigm/lore.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { CallToolRequestSchema, ListToolsRequestSchema } from '@modelcontextprotocol/sdk/types.js';
import { buildRegistry, registerTools, resetDeprecationNotices } from './index.js';
import { invalidateFeatureCache } from '../utils/tool-registry.js';
import { loadProjectContext } from '../utils/index-loader.js';
import { getSessionTracker } from '../utils/session-tracker.js';
import { rewriteLegacyToolNames, renamedLegacyTools, hasLegacyToolNames } from './legacy-tool-rewrite.js';

type Result = { content: Array<{ type: string; text: string }>; isError?: boolean };
const repo = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'legacy-deprecation-')));
let call: (name: string, args: Record<string, unknown>) => Promise<Result>;
let list: () => Promise<Array<{ name: string }>>;
const prevRecovery = process.env.PARADIGM_AUTO_RECOVERY;

beforeAll(async () => {
  process.env.PARADIGM_AUTO_RECOVERY = '0';
  for (const d of ['lore', 'tasks']) fs.mkdirSync(path.join(repo, '.paradigm', d), { recursive: true });
  fs.writeFileSync(path.join(repo, '.paradigm', 'config.yaml'), 'version: "2.0"\nproject: legacy-deprecation\n');
  fs.writeFileSync(path.join(repo, '.purpose'), 'version: "2.0"\ncomponents:\n  x:\n    description: a component\n');
  invalidateFeatureCache();
  resetDeprecationNotices();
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

const NOTICE = 'paradigm_lore_timeline is deprecated; call paradigm_lore with op "timeline". Old names are removed in Paradigm 9.0.';

describe('legacy alias deprecation notice', () => {
  it('runs the call and adds the notice once per name', async () => {
    const first = await call('paradigm_lore_timeline', {});
    expect(first.isError).toBeFalsy();
    expect(first.content.length).toBe(2);
    expect(first.content[1].text).toBe(NOTICE);
    // same result body as the family form
    const fam = await call('paradigm_lore', { op: 'timeline' });
    expect(fam.content.length).toBe(1);
    const second = await call('paradigm_lore_timeline', {});
    expect(second.isError).toBeFalsy();
    expect(second.content.length).toBe(1);
    expect(second.content.map(c => c.text).join('\n')).not.toContain('deprecated');
  });

  it('warns separately for another legacy name', async () => {
    const r = await call('paradigm_lore_search', { query: 'x' });
    expect(r.content.at(-1)!.text).toBe('paradigm_lore_search is deprecated; call paradigm_lore with op "search". Old names are removed in Paradigm 9.0.');
  });

  it('family calls never carry a notice', async () => {
    const r = await call('paradigm_lore', { op: 'search', query: 'y' });
    expect(r.content.some(c => c.text.includes('is deprecated'))).toBe(false);
  });
});

describe('paradigm_assessment', () => {
  it('is not auto-loaded when .paradigm/lore exists', async () => {
    invalidateFeatureCache();
    const reg = buildRegistry(repo);
    expect(reg.getRegistryInfo().activeFeatures).not.toContain('assessment');
    expect((await list()).map(t => t.name)).not.toContain('paradigm_assessment');
  });

  it('lists after explicit activation, and its ops return a deprecation notice once', async () => {
    await call('paradigm_tool_activate', { feature: 'assessment' });
    expect((await list()).map(t => t.name)).toContain('paradigm_assessment');
    const r = await call('paradigm_assessment', { op: 'list' });
    expect(r.content.at(-1)!.text).toContain('paradigm_assessment op "list" is deprecated');
    expect(r.content.at(-1)!.text).toContain('removed in Paradigm 9.0');
    const again = await call('paradigm_assessment', { op: 'list' });
    expect(again.content.some(c => c.text.includes('is deprecated'))).toBe(false);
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

  it('is idempotent over every legacy name', () => {
    const all = Object.keys(renamedLegacyTools()).map(n => `${n} ${n}({ a: 1 }) mcp__p__${n}`).join('\n');
    const once = rewriteLegacyToolNames(all).text;
    expect(hasLegacyToolNames(once)).toBe(false);
    expect(rewriteLegacyToolNames(once).text).toBe(once);
  });
});
