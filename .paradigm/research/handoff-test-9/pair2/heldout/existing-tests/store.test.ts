import { test } from 'node:test';
import assert from 'node:assert/strict';
import { append, createLog, rows, rowsOf } from '../src/log/store.ts';

test('append numbers rows from 1 and keeps them in order', () => {
  const log = createLog();
  const first = append(log, { type: 'flag', run: 'r-1', code: 'other', target: 'a.ts', text: 'x' });
  const second = append(log, { type: 'flag', run: 'r-1', code: 'other', target: 'b.ts', text: 'y' });
  assert.equal(first.seq, 1);
  assert.equal(second.seq, 2);
  assert.deepEqual(rows(log).map((row) => row.seq), [1, 2]);
});

test('rowsOf returns the rows of one type', () => {
  const log = createLog();
  append(log, { type: 'flag', run: 'r-1', code: 'other', target: 'a.ts', text: 'x' });
  append(log, { type: 'run', run: 'r-1', agent: 'builder', tier: 'small', receipt: 'missing', done: 0, na: 0, notdone: 0 });
  assert.equal(rowsOf(log, 'run').length, 1);
  assert.equal(rowsOf(log, 'flag')[0].target, 'a.ts');
});
