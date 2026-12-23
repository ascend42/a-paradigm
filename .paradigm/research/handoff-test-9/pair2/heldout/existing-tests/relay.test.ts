import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createLog } from '../src/log/store.ts';
import { collapse } from '../src/relay/collapse.ts';
import { relayLine } from '../src/relay/line.ts';
import { pendingFlags } from '../src/relay/pending.ts';
import { raiseFlag } from '../src/relay/raise.ts';
import { recordBareRun } from '../src/runs/record.ts';

const META = { agent: 'builder', tier: 'small' };

test('flags are shown once their run is finished', () => {
  const log = createLog();
  raiseFlag(log, 'r-1', 'tool-missing', 'paradigm_ripple', 'the tool was refused');
  assert.deepEqual(pendingFlags(log), { flags: [], late: 0 });
  recordBareRun(log, 'r-1', META, 'missing');
  const pending = pendingFlags(log);
  assert.equal(pending.flags.length, 1);
  assert.equal(pending.flags[0].code, 'tool-missing');
  assert.equal(pending.late, 0);
});

test('a flag for a run that is already finished is counted late', () => {
  const log = createLog();
  recordBareRun(log, 'r-2', META, 'missing');
  raiseFlag(log, 'r-2', 'tool-missing', 'paradigm_ripple', 'the tool was refused');
  assert.deepEqual(pendingFlags(log), { flags: [], late: 1 });
});

test('the same flag from two runs collapses to one entry', () => {
  const log = createLog();
  raiseFlag(log, 'r-3', 'file-missing', 'src/a.ts', 'named in the task, not on disk');
  recordBareRun(log, 'r-3', META, 'missing');
  raiseFlag(log, 'r-4', 'file-missing', 'src/a.ts', 'not there');
  raiseFlag(log, 'r-4', 'tool-missing', 'paradigm_ripple', 'refused');
  recordBareRun(log, 'r-4', META, 'unparsed');
  const entries = collapse(pendingFlags(log).flags);
  assert.deepEqual(entries.map((entry) => [entry.code, entry.target, entry.count]), [
    ['file-missing', 'src/a.ts', 2],
    ['tool-missing', 'paradigm_ripple', 1],
  ]);
  assert.equal(relayLine(entries[0]), 'file-missing src/a.ts (2 runs): named in the task, not on disk');
});
