// @covers #loop-checks-bundle:standalone
/**
 * The release audit of the built-in checker: an installed copy is checked by its own manifest (its inline code is its
 * own, not a third-party package to name), a built paradigm without its checker folder is named, a trial copy is refused,
 * and the manifest's packages are held to the root lock.
 */
import { describe, it, expect, afterAll } from 'vitest';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { createHash } from 'crypto';
// @ts-expect-error untyped repo script
import { installedDistProblems, vendoredCheckerProblems, checkerPresenceProblems } from '../../../scripts/audit-shipped.mjs';
// @ts-expect-error untyped repo script
import { verifyLoopChecks, LOOP_CHECKS_SCHEMA } from '../scripts/loop-checks-manifest.mjs';

const dirs: string[] = [];
const tmp = (): string => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'audit-checker-'));
  dirs.push(d);
  return d;
};
afterAll(() => {
  for (const d of dirs) fs.rmSync(d, { recursive: true, force: true });
});

/** A checker folder with a manifest that matches its files (no packages, no trial mark unless asked). */
function writeChecker(dir: string, body: string, extra: Record<string, unknown> = {}): void {
  fs.mkdirSync(dir, { recursive: true });
  const files: Record<string, string> = { 'loop-checks.mjs': body, THIRD_PARTY_NOTICES: 'notices\n' };
  for (const [n, t] of Object.entries(files)) fs.writeFileSync(path.join(dir, n), t);
  const manifest = {
    schema: LOOP_CHECKS_SCHEMA,
    version: '9.0.2',
    entry: 'loop-checks.mjs',
    files: Object.keys(files).sort().map((n) => {
      const buf = fs.readFileSync(path.join(dir, n));
      return { relativePath: n, sha256: createHash('sha256').update(buf).digest('hex'), size: buf.length };
    }),
    packages: [],
    ...extra,
  };
  fs.writeFileSync(path.join(dir, 'manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`);
}

/** minimatch's globstar symbol: the signature the audit reads as inlined minimatch. */
const MINIMATCH_CODE = 'var globstar=Symbol("globstar **");\n';

describe('audit-shipped: the installed copy of the built-in checker (B1)', () => {
  it("an installed app's checker is judged by its manifest, not by the inline-package signatures", () => {
    const app = tmp();
    writeChecker(path.join(app, 'node_modules', '@a-company', 'paradigm', 'dist', 'loop-checks'), `#!/usr/bin/env node\n${MINIMATCH_CODE}`);
    expect(installedDistProblems(app)).toEqual([]);
  });

  it('a changed byte in the installed checker is named', () => {
    const app = tmp();
    const dir = path.join(app, 'node_modules', '@a-company', 'paradigm', 'dist', 'loop-checks');
    writeChecker(dir, 'export {};\n');
    fs.appendFileSync(path.join(dir, 'loop-checks.mjs'), '\n');
    expect(installedDistProblems(app).join('\n')).toContain('does not match its sha256');
  });

  it('a trial copy in an installed app is refused', () => {
    const app = tmp();
    writeChecker(path.join(app, 'node_modules', '@a-company', 'paradigm', 'dist', 'loop-checks'), 'export {};\n', { trial: true });
    expect(installedDistProblems(app).join('\n')).toContain('trial copy');
  });
});

describe('audit-shipped: the built-in checker is present when paradigm is built (I7)', () => {
  it('a built packages/paradigm/dist without dist/loop-checks is named', () => {
    const root = tmp();
    fs.mkdirSync(path.join(root, 'packages', 'paradigm', 'dist'), { recursive: true });
    expect(checkerPresenceProblems(root).join('\n')).toContain('dist/loop-checks');
  });

  it('no built dist means there is nothing to require', () => {
    expect(checkerPresenceProblems(tmp())).toEqual([]);
  });

  it('a built checker is present, so nothing is named', () => {
    const root = tmp();
    writeChecker(path.join(root, 'packages', 'paradigm', 'dist', 'loop-checks'), 'export {};\n');
    expect(checkerPresenceProblems(root)).toEqual([]);
  });
});

describe("audit-shipped: the vendored checker's packages are held to the root lock (I7)", () => {
  const pkg = { name: 'left-pad', version: '1.0.0', license: 'MIT', lockKey: 'node_modules/left-pad' };
  const lock = { packages: { 'node_modules/left-pad': { version: '1.0.0' } } };

  it('passes a package at the version the lock resolves', () => {
    expect(vendoredCheckerProblems({ packages: [pkg] }, lock)).toEqual([]);
  });

  it('fails a version the lock does not resolve', () => {
    expect(vendoredCheckerProblems({ packages: [{ ...pkg, version: '0.9.0' }] }, lock).join('\n')).toContain('left-pad@0.9.0');
  });

  it('fails a dev-only lock entry', () => {
    const devLock = { packages: { 'node_modules/left-pad': { version: '1.0.0', dev: true } } };
    expect(vendoredCheckerProblems({ packages: [pkg] }, devLock).join('\n')).toContain('dev-only');
  });

  it('fails a package with no lockKey (it came from outside the lock)', () => {
    expect(vendoredCheckerProblems({ packages: [{ ...pkg, lockKey: null }] }, lock).join('\n')).toContain('outside the lock');
  });

  it('fails glob inlined without its minimatch and path-scurry', () => {
    const glob = { name: 'glob', version: '1.0.0', license: 'ISC', lockKey: 'node_modules/glob' };
    const globLock = { packages: { 'node_modules/glob': { version: '1.0.0' } } };
    expect(vendoredCheckerProblems({ packages: [glob] }, globLock).join('\n')).toContain("import 'glob/raw'");
  });

  it('fails a manifest with no packages recorded', () => {
    expect(vendoredCheckerProblems({ packages: [] }, lock)[0]).toContain('no packages recorded');
  });

  it('a workspace link is audited with its own package', () => {
    expect(vendoredCheckerProblems({ packages: [{ ...pkg, lockKey: 'packages/x' }] }, { packages: { 'packages/x': { link: true } } })).toEqual([]);
  });
});

describe('verifyLoopChecks refuses a trial copy unless asked (B2)', () => {
  it('a trial manifest fails by default and passes when the caller asks for a trial copy', () => {
    const dir = tmp();
    writeChecker(dir, 'export {};\n', { trial: true });
    expect(verifyLoopChecks(dir).problems.join('\n')).toContain('trial copy');
    expect(verifyLoopChecks(dir, { trial: true })).toEqual({ ok: true, problems: [] });
  });
});
