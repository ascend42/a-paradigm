#!/usr/bin/env node
// Builds dist/loop-checks (the Gnomon built-in checker, see scripts/loop-checks-bundle.mjs) and proves the folder
// matches its own manifest before it is published. Part of `npm run build`.
import { buildLoopChecks, verifyLoopChecks, LOOP_CHECKS_OUT } from './loop-checks-bundle.mjs';

const manifest = await buildLoopChecks({ outDir: LOOP_CHECKS_OUT });
const verdict = verifyLoopChecks(LOOP_CHECKS_OUT);
if (!verdict.ok) {
  process.stderr.write(`build-loop-checks: the built folder does not match its manifest:\n  ${verdict.problems.join('\n  ')}\n`);
  process.exit(1);
}
process.stdout.write(`build-loop-checks: ${manifest.files.map((f) => `${f.relativePath} ${f.size}`).join(', ')} (${manifest.packages.length} packages)\n`);
