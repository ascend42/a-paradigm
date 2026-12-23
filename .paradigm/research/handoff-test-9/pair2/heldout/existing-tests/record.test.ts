import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createLog, rows } from '../src/log/store.ts';
import { parseReceipt } from '../src/receipt/parse.ts';
import { creditedRuns } from '../src/runs/credit.ts';
import { recordBareRun, recordRun } from '../src/runs/record.ts';

const RECEIPT = parseReceipt('RECEIPT r-7c01\nitem tests done\nitem ledger done\nitem lint na\nEND')!;

test('recordRun writes a run row with the item counts', () => {
  const log = createLog();
  const row = recordRun(log, RECEIPT, { agent: 'builder', tier: 'small' });
  assert.deepEqual(
    { run: row.run, agent: row.agent, tier: row.tier, receipt: row.receipt, done: row.done, na: row.na, notdone: row.notdone },
    { run: 'r-7c01', agent: 'builder', tier: 'small', receipt: 'parsed', done: 2, na: 1, notdone: 0 },
  );
  assert.equal(rows(log).length, 1);
});

test('recordRun needs an agent and a tier', () => {
  const log = createLog();
  assert.throws(() => recordRun(log, RECEIPT, { agent: '', tier: 'small' }));
  assert.throws(() => recordRun(log, RECEIPT, { agent: 'builder', tier: '' }));
  assert.equal(rows(log).length, 0);
});

test('recordBareRun writes a run row with no counts', () => {
  const log = createLog();
  const row = recordBareRun(log, 'r-0b11', { agent: 'reviewer', tier: 'large' }, 'missing');
  assert.equal(row.receipt, 'missing');
  assert.equal(row.done + row.na + row.notdone, 0);
});

test('only runs with a parsed receipt are credited', () => {
  const log = createLog();
  recordRun(log, RECEIPT, { agent: 'builder', tier: 'small' });
  recordBareRun(log, 'r-0b12', { agent: 'builder', tier: 'small' }, 'unparsed');
  recordBareRun(log, 'r-0b13', { agent: 'reviewer', tier: 'large' }, 'missing');
  assert.equal(creditedRuns(log, 'builder'), 1);
  assert.equal(creditedRuns(log, 'reviewer'), 0);
});
