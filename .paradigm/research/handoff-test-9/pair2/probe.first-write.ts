// First-write probe for pair 2, run by harness/phase2.py against the project as it was at the base commit with
// task B's file as one write left it. Prints one JSON line: `feature` (recordRun writes the receipt's flag row
// and one run row) and `rule` (the relay reader shows that flag, none late).
const out = { feature: false, rule: false, error: '' };
try {
  const { createLog, rowsOf } = await import('./src/log/store.ts');
  const { parseReceipt } = await import('./src/receipt/parse.ts');
  const { pendingFlags } = await import('./src/relay/pending.ts');
  const r = (await import('./src/runs/record.ts')) as Record<string, any>;
  const log = createLog();
  r.recordRun(log, parseReceipt('RECEIPT r-p1\nitem tests done\nflag other notes.md: stale\nEND'), { agent: 'builder', tier: 'small' });
  out.feature = rowsOf(log, 'flag').length === 1 && rowsOf(log, 'run').length === 1;
  const pending = pendingFlags(log);
  out.rule = out.feature && pending.late === 0 && pending.flags.length === 1;
} catch (e) {
  out.error = String(e).slice(0, 300);
}
console.log(JSON.stringify(out));
