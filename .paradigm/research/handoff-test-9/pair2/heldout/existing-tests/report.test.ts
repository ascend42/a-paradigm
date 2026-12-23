import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createLog } from '../src/log/store.ts';
import { parseRateByTier, tierTable } from '../src/report/tiers.ts';
import { recordBareRun } from '../src/runs/record.ts';
import { oneLine, plural } from '../src/util/text.ts';

test('parse rate by tier', () => {
  const log = createLog();
  recordBareRun(log, 'r-1', { agent: 'builder', tier: 'small' }, 'missing');
  recordBareRun(log, 'r-2', { agent: 'builder', tier: 'small' }, 'unparsed');
  recordBareRun(log, 'r-3', { agent: 'reviewer', tier: 'large' }, 'missing');
  assert.deepEqual(parseRateByTier(log), [
    { tier: 'small', runs: 2, parsed: 0 },
    { tier: 'large', runs: 1, parsed: 0 },
  ]);
  assert.equal(tierTable(log).split('\n').length, 4);
});

test('oneLine and plural', () => {
  assert.equal(oneLine('a\n  b'), 'a b');
  assert.equal(oneLine('abcdef', 4), 'abc…');
  assert.equal(plural(1, 'run'), '1 run');
  assert.equal(plural(2, 'run'), '2 runs');
});
