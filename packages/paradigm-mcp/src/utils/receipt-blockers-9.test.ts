/**
 * #receipt-ingest, 9.0.1: two codes that do not withhold credit (`brief-wrong`,
 * `waiting-on`), and a blocker or flag with no target is dropped as an unfilled
 * form line.
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { RECEIPT_CODE_LINES, RECEIPT_CODE_MEANINGS, RECEIPT_CODES, ingestReceipt, parseReceipt, type IngestInput } from './receipt.js';
import { RECEIPT_FORM_CODE_MEANINGS } from './receipt-form.js';
import { readLearningRows, resetLearningStoreCaches } from './learning-stores.js';
import { sessionFileByLegacyName } from './session-state.js';

describe('the two new codes are in the closed list and the form', () => {
  it('brief-wrong and waiting-on are codes, with their one-line meanings', () => {
    expect(RECEIPT_CODES).toContain('brief-wrong');
    expect(RECEIPT_CODES).toContain('waiting-on');
    expect(RECEIPT_CODES).toHaveLength(13);
    expect(RECEIPT_FORM_CODE_MEANINGS['brief-wrong']).toBe('the brief is for another task');
    expect(RECEIPT_FORM_CODE_MEANINGS['waiting-on']).toBe('done; a check waits on another agent');
    expect(RECEIPT_CODE_MEANINGS).toBe(RECEIPT_FORM_CODE_MEANINGS);
    expect(RECEIPT_CODE_LINES).toContain(` ${'brief-wrong'.padEnd(17)} the brief is for another task`);
    expect(RECEIPT_CODE_LINES).toContain(` ${'waiting-on'.padEnd(17)} done; a check waits on another agent`);
  });

  it('a blocker or flag with either code is read as that code', () => {
    const r = parseReceipt('RECEIPT --\nitem c1 done x\nblocker brief-wrong paradigm_ripple\nflag waiting-on vitest\nEND');
    expect(r.blockers).toEqual([{ code: 'brief-wrong', target: 'paradigm_ripple', text: '' }]);
    expect(r.flags).toEqual([{ code: 'waiting-on', target: 'vitest', text: '' }]);
    expect(r.unparsed).toBe(0);
  });
});

describe('a blocker or flag with no target is dropped and counted as an unfilled form line', () => {
  const dropped = [
    'blocker tool-missing none',
    'blocker tool-missing none I was not given it',
    'blocker tool-missing -',
    'blocker tool-missing n/a',
    'blocker tool-missing',
    'flag slow none',
    'flag slow -',
    'blocker cannot-observe',
    'blocker brief-wrong',
    'flag other none',
  ];
  for (const line of dropped) {
    it(`"${line}"`, () => {
      const r = parseReceipt(`RECEIPT --\nitem c1 done x\n${line}\nEND`);
      expect([r.blockers, r.flags, r.unparsed, r.unfilled]).toEqual([[], [], 0, 1]);
    });
  }

  it('a filled target is still a report', () => {
    const r = parseReceipt('RECEIPT --\nitem c1 done x\nblocker tool-missing paradigm_ripple it is not listed\nEND');
    expect(r.blockers).toEqual([{ code: 'tool-missing', target: 'paradigm_ripple', text: 'it is not listed' }]);
    expect(r.unfilled).toBe(0);
  });
});

describe('ingest: the two new codes do not withhold credit and are relayed with their own sentence', () => {
  let root: string;
  beforeEach(() => {
    resetLearningStoreCaches();
    root = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'receipt-blockers-9-')));
    fs.mkdirSync(path.join(root, '.paradigm'), { recursive: true });
    fs.mkdirSync(path.join(root, 'src'), { recursive: true });
    fs.writeFileSync(path.join(root, 'src', 'a.ts'), 'export const a = 1;\n');
  });
  afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

  const input = (over: Partial<IngestInput> = {}): IngestInput => ({
    event: 'subagent-stop', sessionId: 'sess-1', agentId: 'ag-1', agentType: 'paradigm:builder', model: 'claude-haiku-5-5', stopHookActive: false, text: null, ...over,
  });
  const session = (name: string): string => {
    const f = sessionFileByLegacyName(root, name);
    fs.mkdirSync(path.dirname(f), { recursive: true });
    return f;
  };
  const read = (name: string): string => fs.readFileSync(session(name), 'utf8');
  const flags = () => readLearningRows<Record<string, any>>('flags', root);

  it('brief-wrong: credited, relayed as BRIEF-WRONG, not held, not an open blocker', () => {
    // the item is na: a `done` claim the rejected brief would have to judge is not credited (rework S3, receipt-claims-rework.test.ts)
    const r = ingestReceipt(root, input({ text: 'Done.\nRECEIPT --\nitem c1 na the brief is for another task\nblocker brief-wrong paradigm_ripple the brief is for another task\nEND' }));
    expect(r).toMatchObject({ state: 'parsed', credited: true });
    expect(r.pending).toEqual([`BRIEF-WRONG from paradigm:builder (${r.run}): paradigm_ripple. The brief or its items are for another task; the work is credited and nothing is held.`]);
    expect(r.pending[0]).not.toContain('not done');
    expect(read('sess-1.ag-1.receipt')).toBe(`parsed ${r.run} 0 credit -\n`);
    expect(fs.existsSync(session('sess-1.blockers'))).toBe(false);
    expect(flags()).toEqual([expect.objectContaining({ code: 'brief-wrong', target: 'paradigm_ripple', severity: 'blocker' })]);
  });

  it('waiting-on as a flag: credited and relayed as WAITING-ON', () => {
    const r = ingestReceipt(root, input({ agentType: 'paradigm:tester', text: 'RECEIPT --\nitem c1 done ran the suite\nflag waiting-on vitest the ui check needs the other agent file\nEND' }));
    expect(r).toMatchObject({ state: 'parsed', credited: true });
    expect(r.pending).toEqual([`WAITING-ON from paradigm:tester (${r.run}): vitest. The work is done; a check waits on vitest, which another agent is producing.`]);
    expect(r.pending[0]).not.toContain('not done');
  });

  it('waiting-on as a blocker: credited, relayed as WAITING-ON', () => {
    const r = ingestReceipt(root, input({ text: 'RECEIPT --\nitem c1 done ran the suite\nblocker waiting-on paradigm_search\nEND' }));
    expect(r).toMatchObject({ credited: true });
    expect(r.pending).toEqual([`WAITING-ON from paradigm:builder (${r.run}): paradigm_search. The work is done; a check waits on paradigm_search, which another agent is producing.`]);
  });

  it('a withholding blocker still holds the credit and keeps its own sentence', () => {
    const r = ingestReceipt(root, input({ text: 'RECEIPT --\nitem c1 done x\nblocker brief-wrong ui\nblocker cannot-observe ui\nEND' }));
    expect(r).toMatchObject({ credited: false });
    expect(r.pending).toEqual(expect.arrayContaining([`BLOCKER from paradigm:builder (${r.run}): cannot-observe ui. The work is not done; its report has the detail.`]));
    expect(read('sess-1.ag-1.receipt')).toBe(`parsed ${r.run} 0 hold blocker\n`);
  });

  it('a blocker with no target is dropped: no hold, no relay line, and the run is not credited on it', () => {
    const r = ingestReceipt(root, input({ text: 'RECEIPT --\nitem c1 done changed src/a.ts only\nblocker tool-missing none\nEND' }));
    expect(r).toMatchObject({ state: 'parsed', credited: true });
    expect(r.pending).toEqual([]);
    expect(flags()).toEqual([]);
  });
});
