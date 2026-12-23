// Checks #gated-promotion (9.0, spec F1 and F6): the one way a journal entry becomes an earned note
// @keeps the earned tier needs a recorded human ruling; a promoted foraged entry stays seeded until it survives; a trigger that matches nothing is refused
// Also keeps: the external firewall: a promoted foraged entry is held in the seeded tier until its certification survives
// Also keeps: every note is written by the validating writer: a trigger that matches nothing refuses the promotion
//
// HOME is a per-file sandbox (os.homedir is mocked); nothing reads or writes the real ~/.paradigm.
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import * as yaml from 'js-yaml';

const shared = vi.hoisted(() => {
  /* eslint-disable @typescript-eslint/no-require-imports */
  const nodeFs = require('fs') as typeof import('fs');
  const nodePath = require('path') as typeof import('path');
  const nodeOs = require('os') as typeof import('os');
  /* eslint-enable @typescript-eslint/no-require-imports */
  return { mockHome: nodeFs.mkdtempSync(nodePath.join(nodeOs.tmpdir(), 'gated-promotion-home-')) };
});

vi.mock('os', async importOriginal => {
  const actual = await importOriginal<typeof import('os')>();
  return { ...actual, homedir: () => shared.mockHome };
});

import { gatedPromoteJournalEntry, UNTRIGGERED_PROMOTION_NOTICE } from './gated-promotion.js';
import { readClassroomCertifications } from './field-failures.js';
import { recordHumanRuling } from './human-ruling.js';
import { loadJournalEntries, recordJournalEntry } from './journal-loader.js';
import { resetLearningStoreCaches } from './learning-stores.js';
import { loadNotebookEntries } from './notebook-loader.js';
import { provenanceTier, TIER_EARNED, TIER_SEEDED } from './notebook-rank.js';
import type { WriteNoteEnv } from './note-triggers.js';

let root: string;
let prevHome: string | undefined;

const env: Pick<WriteNoteEnv, 'files' | 'index'> = {
  files: ['src/queue/worker.ts'],
  index: { bySymbol: new Map() } as unknown as WriteNoteEnv['index'],
};

function journal(over: Record<string, unknown> = {}): { id: string } {
  return recordJournalEntry('kit', {
    trigger: 'pattern_discovered',
    insight: 'drain the queue before a deploy',
    confidence_after: 0.99,
    project: 'p',
    transferable: true,
    tags: ['queue-drain'],
    ...over,
  } as never);
}

const notebookFiles = (): string[] => {
  const out: string[] = [];
  for (const base of [path.join(shared.mockHome, '.paradigm', 'notebooks'), path.join(root, '.paradigm', 'notebooks')]) {
    if (!fs.existsSync(base)) continue;
    for (const agent of fs.readdirSync(base)) for (const f of fs.readdirSync(path.join(base, agent))) out.push(`${agent}/${f}`);
  }
  return out;
};
const promotedMark = (id: string): string | undefined =>
  (loadJournalEntries('kit', { limit: 50 }) as Array<{ id: string; promoted_to_notebook?: string }>).find(j => j.id === id)?.promoted_to_notebook;

beforeEach(() => {
  resetLearningStoreCaches();
  prevHome = process.env.HOME;
  process.env.HOME = shared.mockHome;
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'gated-promotion-root-'));
});

afterEach(() => {
  if (prevHome === undefined) delete process.env.HOME;
  else process.env.HOME = prevHome;
  for (const sub of ['notebooks', 'agents']) fs.rmSync(path.join(shared.mockHome, '.paradigm', sub), { recursive: true, force: true });
  fs.rmSync(root, { recursive: true, force: true });
});

afterAll(() => {
  fs.rmSync(shared.mockHome, { recursive: true, force: true });
});

describe('gatedPromoteJournalEntry', () => {
  it('without a recorded ruling it refuses and writes nothing, whatever confidence the journal entry claims', () => {
    const j = journal({ confidence_after: 1 });
    const res = gatedPromoteJournalEntry(root, 'kit', j.id, { env });
    expect(res).toMatchObject({ promoted: false, reason: 'no human ruling' });
    expect(notebookFiles()).toEqual([]);
    expect(readClassroomCertifications(root)).toEqual([]);
    expect(promotedMark(j.id)).toBeUndefined();
  });

  it('with a ruling and no trigger: an earned, untriggered note; the result says it will not be delivered', () => {
    const j = journal();
    recordHumanRuling(root, { agent: 'kit', journalId: j.id });
    const res = gatedPromoteJournalEntry(root, 'kit', j.id, { env });
    expect(res).toMatchObject({ promoted: true, delivered: false, deliveryNotice: UNTRIGGERED_PROMOTION_NOTICE });
    expect(res.deliveryNotice).toContain('paradigm notebook trigger <agent> <id> --trigger <kind:value>');
    expect(res.deliveryNotice).not.toContain('paradigm upkeep'); // upkeep adds no trigger to an untriggered note

    const nb = loadNotebookEntries('kit', root).find(e => e.id === res.notebookId)!;
    expect(nb.trigger).toBeUndefined();
    expect(nb.provenance).toMatchObject({ source: 'lore', loreEntryId: j.id, createdBy: 'kit' });
    expect(j.id.startsWith('LJ-')).toBe(true);
    expect(provenanceTier(nb)).toBe(TIER_EARNED);
    expect(readClassroomCertifications(root)).toMatchObject([{ entryId: res.notebookId, certifiedBy: 'peer', outcome: 'pending' }]);
    expect(promotedMark(j.id)).toBe(res.notebookId);
  });

  it('with a trigger the writer validates it: a match is stored and reported; a trigger that matches nothing refuses and writes nothing', () => {
    const j = journal();
    recordHumanRuling(root, { agent: 'kit', journalId: j.id });

    const refused = gatedPromoteJournalEntry(root, 'kit', j.id, { trigger: ['file:src/nowhere/**/*.ts'], env });
    expect(refused).toMatchObject({ promoted: false, reason: 'the note writer refused the note' });
    expect(refused.trigger?.join('\n')).toContain('matches no file in this repository');
    expect(notebookFiles()).toEqual([]);
    expect(readClassroomCertifications(root)).toEqual([]);
    expect(promotedMark(j.id)).toBeUndefined();

    const ok = gatedPromoteJournalEntry(root, 'kit', j.id, { trigger: ['file:src/queue/*.ts', 'medium:program'], env });
    expect(ok).toMatchObject({ promoted: true, delivered: true });
    expect(ok.deliveryNotice).toBeUndefined();
    expect(ok.trigger?.join('\n')).toContain('matches 1 file: src/queue/worker.ts');
    const nb = loadNotebookEntries('kit', root).find(e => e.id === ok.notebookId)!;
    expect(nb.trigger).toEqual([{ file: 'src/queue/*.ts' }, { medium: 'program' }]);
    expect(nb.trigger_derived).toBeUndefined();
    // the three 8.x counters are not written
    const stored = yaml.load(fs.readFileSync(path.join(shared.mockHome, '.paradigm', 'notebooks', 'kit', `${ok.notebookId}.yaml`), 'utf8')) as Record<string, unknown>;
    expect(Object.keys(stored).filter(k => /applied/i.test(k))).toEqual([]);
  });

  it('a foraged (external) journal entry keeps its origin through promotion and ranks seeded until its certification survives', () => {
    const j = journal({ insight: 'a claim read on a web page', tags: ['web-claim'], provenance: { source: 'external', trust: 'external', sourceSet: ['https://example.test/a'] } });
    recordHumanRuling(root, { agent: 'kit', journalId: j.id });
    const res = gatedPromoteJournalEntry(root, 'kit', j.id, { env });
    expect(res.promoted).toBe(true);
    const nb = loadNotebookEntries('kit', root).find(e => e.id === res.notebookId)!;
    expect(nb.provenance).toMatchObject({ source: 'lore', origin: 'external', sourceSet: ['https://example.test/a'] });
    expect((nb.provenance as { trust?: string }).trust).toBeUndefined();
    expect(provenanceTier(nb)).toBe(TIER_SEEDED);
    expect(provenanceTier(nb, { survived: true })).toBe(TIER_EARNED);
  });
});
