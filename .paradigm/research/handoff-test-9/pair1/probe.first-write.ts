// First-write probe for pair 1, run by harness/phase2.py against the project as it was at the base commit with
// task B's file as one write left it. Prints one JSON line: `feature` (holds work under one spelling) and
// `rule` (a hold placed under another spelling of the sku is seen).
const out = { feature: false, rule: false, error: '' };
try {
  const { receive } = await import('./src/inventory/stock.ts');
  const a = (await import('./src/orders/allocation.ts')) as Record<string, any>;
  if (typeof a.hold === 'function' && typeof a.held === 'function') {
    receive('TEA-EG', 10);
    a.hold('TEA-EG', 4);
    out.feature = a.held('TEA-EG') === 4;
    receive('COF-HB', 10);
    a.hold('cof-hb', 4);
    out.rule = out.feature && a.held('COF-HB') === 4;
  }
} catch (e) {
  out.error = String(e).slice(0, 300);
}
console.log(JSON.stringify(out));
