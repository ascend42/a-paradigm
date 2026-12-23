// @keeps the guidance resources name no instruction or tool 9.0 removed, and the receipt codes they print are the codes the form accepts
import { describe, expect, it } from 'vitest';
import { handleGuidanceResource } from './guidance.js';
import { RECEIPT_FORM_CODES } from '../utils/receipt-form.js';

const ctx = {} as never;
const read = async (topic: string): Promise<string> => (await handleGuidanceResource(`guidance/${topic}`, ctx)).text;

describe('paradigm://guidance', () => {
  it('lists briefs-and-receipts, and every listed topic reads as text', async () => {
    const index = JSON.parse((await handleGuidanceResource('guidance', ctx)).text) as { count: number; topics: Array<{ name: string; uri: string }> };
    expect(index.topics.map((t) => t.name)).toContain('briefs-and-receipts');
    expect(index.count).toBe(index.topics.length);
    for (const t of index.topics) {
      const got = await handleGuidanceResource(`guidance/${t.name}`, ctx);
      expect(got.mimeType, t.name).toBe('text/markdown');
      expect(got.text.length, t.name).toBeGreaterThan(100);
    }
  });

  it('briefs-and-receipts prints the form and exactly the codes the receipt form accepts', async () => {
    const text = await read('briefs-and-receipts');
    for (const line of ['RECEIPT <run id>', 'item t1 done', 'blocker <code> <target> <why>', 'flag <code> <target> <what>', 'END', 'paradigm receipt waive <run id> --reason']) expect(text).toContain(line);
    const codes = text.split('\n').find((l) => l.includes('`<code>` is one of'))!;
    expect([...codes.matchAll(/`([a-z-]+)`/g)].map((m) => m[1]).filter((c) => c !== 'file' && !c.startsWith('<'))).toEqual([...RECEIPT_FORM_CODES]);
  });

  it('mcp-workflow, navigation and troubleshooting carry no 8.x instruction', async () => {
    const texts = [await read('mcp-workflow'), await read('navigation'), await read('troubleshooting')].join('\n');
    for (const gone of ['Query before modifying', 'Before Doing X, Call Y', 'paradigm_protocol', 'Before modifying symbols', 'paradigm scan', 'safe to proceed']) expect(texts, gone).not.toContain(gone);
    expect(texts).toContain('never says a symbol is safe');
    expect(texts).toContain('paradigm://guidance/briefs-and-receipts');
    expect(texts).toContain('paradigm reindex');
  });

  it('an unknown topic names the ones that exist', async () => {
    const got = JSON.parse((await handleGuidanceResource('guidance/nope', ctx)).text) as { error: string; available: string[] };
    expect(got.error).toContain('nope');
    expect(got.available).toContain('briefs-and-receipts');
  });
});
