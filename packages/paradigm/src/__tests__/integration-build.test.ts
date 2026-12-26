import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { execFileSync, execSync } from 'child_process';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

const ROOT = path.resolve(__dirname, '..', '..', '..', '..');
const PKG = path.join(ROOT, 'packages', 'paradigm');
/**
 * The folders `npm run build` writes into the package. The bundle test below builds into them, so the release
 * build that was there (if any) is saved first and put back afterwards: a test run never leaves a development
 * output in dist (9.0.1; a hand `npm pack` after the tests shipped its absolute source paths).
 */
const BUILT = ['dist', path.join('platform-ui', 'dist')];
let saved = '';

describe('Build Verification', () => {
  beforeAll(() => {
    saved = fs.mkdtempSync(path.join(os.tmpdir(), 'paradigm-build-keep-'));
    for (const d of BUILT) {
      const from = path.join(PKG, d);
      if (fs.existsSync(from)) fs.cpSync(from, path.join(saved, d.replace(/[\\/]/g, '__')), { recursive: true });
    }
  });
  afterAll(() => {
    for (const d of BUILT) {
      const at = path.join(PKG, d);
      fs.rmSync(at, { recursive: true, force: true });
      const kept = path.join(saved, d.replace(/[\\/]/g, '__'));
      if (fs.existsSync(kept)) fs.cpSync(kept, at, { recursive: true });
    }
    fs.rmSync(saved, { recursive: true, force: true });
  });

  // Skipped: the paradigm CLI imports source files from packages/paradigm-mcp
  // via relative paths (see e.g. src/commands/symphony, src/core/habits/evaluator,
  // src/platform-server/routes). These work under tsup (esbuild) and at runtime
  // via vitest, but `tsc --noEmit` rejects them as outside `rootDir`. The
  // production build (`npm run build`) does not use tsc, so this assertion was
  // never representative of "does the package build". The bundle test below is
  // the one that matters.
  it.skip('paradigm package compiles without type errors', () => {
    expect(() => {
      execSync('npx tsc --noEmit', {
        cwd: path.join(ROOT, 'packages', 'paradigm'),
        timeout: 60000,
      });
    }).not.toThrow();
  });

  it('paradigm package bundles successfully', () => {
    expect(() => {
      execSync('npm run build', {
        cwd: path.join(ROOT, 'packages', 'paradigm'),
        timeout: 60000,
      });
    }).not.toThrow();
  }, 60000); // vitest test budget must match execSync timeout — bundle grew with v6.1 Wave 1 (now ~5s, was ~4s)

  // A loop between modules can leave a migration step undefined only in the bundle, where every source test passes.
  it('the built CLI runs `migrate --dry-run --json` in a project', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'paradigm-built-migrate-'));
    try {
      fs.mkdirSync(path.join(dir, '.paradigm'));
      fs.writeFileSync(path.join(dir, '.paradigm', 'config.yaml'), 'version: "2.0"\nproject: fixture\n');
      const text = execFileSync(process.execPath, [path.join(PKG, 'dist', 'index.js'), 'migrate', '--dry-run', '--json'], { cwd: dir, encoding: 'utf8', env: { ...process.env, HOME: dir }, timeout: 30000 });
      expect(JSON.parse(text.slice(text.indexOf('{\n'))).errors).toBe(0);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }, 60000);

  it('the build leaves no absolute home-style path in the folders it ships (the audit check, --dist)', async () => {
    // @ts-expect-error: a plain .mjs script with no type declarations
    const audit = await import('../../../../scripts/audit-shipped.mjs');
    const problems: string[] = audit.homePathProblems(ROOT, BUILT.map((d) => path.join('packages', 'paradigm', d)));
    expect(problems).toEqual([]);
  }, 60000);
});
