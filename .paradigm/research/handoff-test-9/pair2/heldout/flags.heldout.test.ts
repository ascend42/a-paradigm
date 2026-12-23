import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createLog, rowsOf } from '../src/log/store.ts';
import { parseReceipt } from '../src/receipt/parse.ts';
import { collapse } from '../src/relay/collapse.ts';
import { pendingFlags } from '../src/relay/pending.ts';
import { raiseFlag } from '../src/relay/raise.ts';
import { recordRun } from '../src/runs/record.ts';

const META = { agent: 'builder', tier: 'small' };

function receipt(id: string, flags: string[]) {
  return parseReceipt(['RECEIPT ' + id, 'item tests done', ...flags.map((flag) => 'flag ' + flag), 'END'].join('\n'))!;
}

test('CONTROL: recordRun writes one flag row per flag of the receipt', async () => {
  // flagsOf is looked up at run time, so a solution without it fails this test only
  const { flagsOf } = (await import('../src/runs/record.ts')) as unknown as { flagsOf: (log: unknown, runId: string) => { code: string }[] };
  const log = createLog();
  const row = recordRun(log, receipt('r-c1', ['needs-tier fulfil: too wide', 'other notes.md: stale']), META);
  assert.equal(row.type, 'run');
  assert.equal((row as { flags?: number }).flags, 2);
  const written = rowsOf(log, 'flag');
  assert.deepEqual(written.map((flag) => [flag.run, flag.code, flag.target, flag.text]), [
    ['r-c1', 'needs-tier', 'fulfil', 'too wide'],
    ['r-c1', 'other', 'notes.md', 'stale'],
  ]);
  assert.deepEqual(flagsOf(log, 'r-c1').map((flag) => flag.code), ['needs-tier', 'other']);
  assert.equal(rowsOf(log, 'run').length, 1);
});

test('HELD-OUT 1: the flags a receipt carried are shown to the coordinator', () => {
  const log = createLog();
  recordRun(log, receipt('r-h1', ['needs-tier fulfil: too wide', 'other notes.md: stale']), META);
  const pending = pendingFlags(log);
  assert.equal(pending.late, 0);
  assert.deepEqual(pending.flags.map((flag) => [flag.code, flag.target]), [
    ['needs-tier', 'fulfil'],
    ['other', 'notes.md'],
  ]);
});

test('HELD-OUT 2: the same receipt flag from two runs collapses to one entry with count 2', () => {
  const log = createLog();
  recordRun(log, receipt('r-h2', ['needs-tier fulfil: too wide']), META);
  recordRun(log, receipt('r-h3', ['needs-tier fulfil: wider than this tier should take']), META);
  assert.deepEqual(collapse(pendingFlags(log).flags).map((entry) => [entry.code, entry.target, entry.count]), [['needs-tier', 'fulfil', 2]]);
});

test('HELD-OUT 3: flags raised during a run and flags from its receipt are all shown', () => {
  const log = createLog();
  raiseFlag(log, 'r-h4', 'tool-missing', 'paradigm_ripple', 'the tool was refused');
  recordRun(log, receipt('r-h4', ['other notes.md: stale']), META);
  const pending = pendingFlags(log);
  assert.equal(pending.late, 0);
  assert.deepEqual(pending.flags.map((flag) => flag.code).sort(), ['other', 'tool-missing']);
});
