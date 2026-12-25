#!/usr/bin/env node
// Builds dist/loop-checks (the Gnomon built-in checker, see scripts/loop-checks-bundle.mjs) and proves the folder
// matches its own manifest before it is published. Part of `npm run build`. `--trial` builds a local trial copy from a
// checkout whose node_modules are links elsewhere: its manifest says trial: true, and the audit refuses it.
import { buildLoopChecks, verifyLoopChecks, LOOP_CHECKS_OUT } from './loop-checks-bundle.mjs';

const args = process.argv.slice(2);
const unknown = args.filter((a) => a !== '--trial');
if (unknown.length) {
  process.stderr.write(`build-loop-checks: unknown argument ${unknown.join(' ')} (use --trial for a local trial copy)\n`);
  process.exit(2);
}
const trial = args.includes('--trial');
let manifest;
try {
  manifest = await buildLoopChecks({ outDir: LOOP_CHECKS_OUT, trial });
} catch (e) {
  process.stderr.write(`${e.message}\n`);
  process.exit(1);
}
const verdict = verifyLoopChecks(LOOP_CHECKS_OUT, { trial });
if (!verdict.ok) {
  process.stderr.write(`build-loop-checks: the built folder does not match its manifest:\n  ${verdict.problems.join('\n  ')}\n`);
  process.exit(1);
}
process.stdout.write(`build-loop-checks${trial ? ' (trial)' : ''}: ${manifest.files.map((f) => `${f.relativePath} ${f.size}`).join(', ')} (${manifest.packages.length} packages)\n`);
