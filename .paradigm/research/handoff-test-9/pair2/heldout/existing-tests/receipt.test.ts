import { test } from 'node:test';
import assert from 'node:assert/strict';
import { countItems, notDone } from '../src/receipt/items.ts';
import { parseReceipt } from '../src/receipt/parse.ts';

const MESSAGE = `Added the export and its tests.

RECEIPT r-4f2a
item tests done
item ledger na
item lint notdone
flag needs-tier fulfil: the change is wider than this tier should take
END`;

test('parseReceipt reads the run id, the items and the flags', () => {
  const receipt = parseReceipt(MESSAGE);
  assert.ok(receipt);
  assert.equal(receipt.runId, 'r-4f2a');
  assert.deepEqual(receipt.items.map((item) => item.status), ['done', 'na', 'notdone']);
  assert.deepEqual(receipt.flags, [{ code: 'needs-tier', target: 'fulfil', text: 'the change is wider than this tier should take' }]);
});

test('a message with no block, no END or no item gives null', () => {
  assert.equal(parseReceipt('All done.'), null);
  assert.equal(parseReceipt('RECEIPT r-1\nitem tests done'), null);
  assert.equal(parseReceipt('RECEIPT r-1\nflag other a.ts: x\nEND'), null);
});

test('countItems and notDone', () => {
  const receipt = parseReceipt(MESSAGE)!;
  assert.deepEqual(countItems(receipt), { done: 1, na: 1, notdone: 1 });
  assert.deepEqual(notDone(receipt), ['lint']);
});
