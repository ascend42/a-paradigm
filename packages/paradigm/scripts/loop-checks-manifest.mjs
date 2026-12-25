// #loop-checks-bundle — the manifest of the Gnomon built-in checker (dist/loop-checks/manifest.json). Node built-ins
// only: the release audit (scripts/audit-shipped.mjs) imports this without the build's dependencies.
import { createHash } from 'node:crypto';
import * as fs from 'node:fs';
import * as path from 'node:path';

export const LOOP_CHECKS_SCHEMA = 'paradigm-loop-checks:v1';
export const LOOP_CHECKS_ENTRY = 'loop-checks.mjs';
export const LOOP_CHECKS_MANIFEST = 'manifest.json';
export const sha256 = (buf) => createHash('sha256').update(buf).digest('hex');

/**
 * Check a checker folder against its manifest: every listed file is present, a regular file (no link), of the listed
 * size and hash, and the folder holds nothing else. A trial copy (manifest trial: true) is a problem unless the caller
 * passes {trial: true}. Returns {ok, problems}.
 */
export function verifyLoopChecks(dir, { trial = false } = {}) {
  const problems = [];
  let manifest;
  try {
    manifest = JSON.parse(fs.readFileSync(path.join(dir, LOOP_CHECKS_MANIFEST), 'utf8'));
  } catch (e) {
    return { ok: false, problems: [`manifest.json cannot be read: ${e.code ?? e.message}`] };
  }
  if (manifest.schema !== LOOP_CHECKS_SCHEMA) problems.push(`manifest schema is ${manifest.schema}, not ${LOOP_CHECKS_SCHEMA}`);
  if (manifest.trial === true && !trial) {
    problems.push('the manifest marks a trial copy (built from a checkout whose node_modules are links), not a release copy');
  }
  const listed = new Set();
  for (const f of manifest.files ?? []) {
    listed.add(f.relativePath);
    const abs = path.join(dir, f.relativePath);
    let st;
    try {
      st = fs.lstatSync(abs);
    } catch {
      problems.push(`${f.relativePath} is missing`);
      continue;
    }
    if (!st.isFile()) {
      problems.push(`${f.relativePath} is not a regular file`);
      continue;
    }
    const buf = fs.readFileSync(abs);
    if (buf.length !== f.size) problems.push(`${f.relativePath} has ${buf.length} bytes, the manifest says ${f.size}`);
    if (sha256(buf) !== f.sha256) problems.push(`${f.relativePath} does not match its sha256 in the manifest`);
  }
  for (const n of fs.readdirSync(dir)) {
    if (n !== LOOP_CHECKS_MANIFEST && !listed.has(n)) problems.push(`${n} is not in the manifest`);
  }
  if (!listed.has(LOOP_CHECKS_ENTRY)) problems.push(`the manifest does not list ${LOOP_CHECKS_ENTRY}`);
  return { ok: problems.length === 0, problems };
}
