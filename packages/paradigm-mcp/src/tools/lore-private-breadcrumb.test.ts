// @keeps nothing of a private lore entry reaches the repository: not through the tool breadcrumb, not through the aspect graph (review B2, L5)
/**
 * A private lore entry (#lore-home) lives in the user home. This drives the
 * record through the DISPATCH layer (the MCP request handler, where the tool
 * breadcrumb is written) and then searches every file of the repository for a
 * sentence planted in the entry.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { CallToolRequestSchema } from '@modelcontextprotocol/sdk/types.js';
import { registerTools } from './index.js';
import { extractBreadcrumbInfo } from './context.js';
import { invalidateFeatureCache } from '../utils/tool-registry.js';
import { resetLearningStoreCaches } from '../utils/learning-stores.js';
import { privateLoreDir } from '../utils/lore-home.js';
import type { ProjectContext } from '../utils/index-loader.js';

const PLANTED = 'The vendor quoted nine thousand for the audit';
let root: string;

function server(rootDir: string) {
  invalidateFeatureCache();
  const handlers = new Map<unknown, (req: { params: Record<string, unknown> }) => Promise<any>>();
  const s = { setRequestHandler: (schema: unknown, h: any) => { handlers.set(schema, h); }, sendToolListChanged: vi.fn(async () => {}) };
  const ctx = { rootDir, index: {}, aggregation: { purposeFiles: [], symbols: [] }, gateConfig: null, projectName: 'p', wisdom: null, history: null } as unknown as ProjectContext;
  registerTools(s as any, () => ctx, async () => {});
  return async (name: string, args: Record<string, unknown>) =>
    (await handlers.get(CallToolRequestSchema)!({ params: { name, arguments: args } })) as { content: Array<{ text: string }>; isError?: boolean };
}

/** Every regular file under `dir`, as text. */
function* filesOf(dir: string): Generator<string> {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) yield* filesOf(p);
    else if (e.isFile()) yield p;
  }
}

beforeEach(() => {
  resetLearningStoreCaches();
  root = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'lore-private-crumb-')));
  fs.mkdirSync(path.join(root, '.paradigm'), { recursive: true });
  fs.writeFileSync(path.join(root, '.paradigm', 'config.yaml'), 'version: "2.0"\nproject: p\n');
});
afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

describe('a private lore entry recorded through the dispatch layer', () => {
  it('leaves its planted sentence nowhere in the repository tree, and is in the private home', async () => {
    const call = server(root);
    // every string argument an agent could put the sentence in
    const r = await call('paradigm_lore', {
      op: 'record', home: 'private', type: 'agent-session',
      title: `${PLANTED} (title)`, summary: `${PLANTED} (summary)`, symbols_touched: ['#billing'],
      learnings: [`${PLANTED} (learning)`], body: `${PLANTED} (body)`, tags: ['private'],
    });
    expect(r.isError, r.content[0].text).not.toBe(true);
    // it was written, privately
    const privateFiles = [...filesOf(privateLoreDir(root))];
    expect(privateFiles.some((f) => fs.readFileSync(f, 'utf8').includes(PLANTED))).toBe(true);
    // and the repository holds none of it: the breadcrumb file is there and says a lore entry was recorded, in fixed words
    const leaks = [...filesOf(root)].filter((f) => fs.readFileSync(f, 'latin1').includes('nine thousand'));
    expect(leaks.map((f) => `${path.relative(root, f)}: ${fs.readFileSync(f, "latin1").split("\n").filter((l) => l.includes("nine thousand")).join(" // ").slice(0, 300)}`)).toEqual([]);
    const crumbs = path.join(root, '.paradigm', 'session-breadcrumbs.json');
    if (fs.existsSync(crumbs)) expect(fs.readFileSync(crumbs, 'utf8')).toContain('Recorded a lore entry');
    // the legacy name of the same op, as an agent may still call it
    await call('paradigm_lore_record', { home: 'private', type: 'agent-session', title: `${PLANTED} again`, summary: 's', symbols_touched: [] });
    expect([...filesOf(root)].filter((f) => fs.readFileSync(f, 'latin1').includes('nine thousand'))).toEqual([]);
  });

  it('the breadcrumb of a lore record is fixed words, and a tool with no case of its own is named and nothing more', () => {
    expect(extractBreadcrumbInfo('paradigm_lore_record', { title: PLANTED, summary: PLANTED })).toEqual({ summary: 'Recorded a lore entry' });
    expect(extractBreadcrumbInfo('paradigm_lore_update', { id: 'L-1', title: PLANTED })).toEqual({ summary: 'Updated a lore entry' });
    // the fallback used to add the first string argument (60 characters of it)
    expect(extractBreadcrumbInfo('paradigm_notebook_add', { context: PLANTED, snippet: PLANTED })).toEqual({ summary: 'notebook_add', symbol: undefined });
    expect(extractBreadcrumbInfo('paradigm_some_future_tool', { text: PLANTED, symbol: '#billing' })).toEqual({ summary: 'some_future_tool', symbol: '#billing' });
    // a `symbol` argument that is not a symbol id is not carried either
    expect(extractBreadcrumbInfo('paradigm_some_future_tool', { symbol: PLANTED }).symbol).toBeUndefined();
  });
});
