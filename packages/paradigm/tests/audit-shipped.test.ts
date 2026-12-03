/**
 * #audit-shipped (scripts/audit-shipped.mjs): the pure parts of the shipped-code guard. 8.2.5 shipped glob 14.0.3 and
 * its minimatch inlined into dist, and glob's package root is itself a prebuilt bundle with a frozen minimatch 11.0.5;
 * npm audit saw neither. The scan finds inlined copies by strings that survive minification, and bare imports of a
 * prebuilt-bundle entry.
 */
import { describe, it, expect } from 'vitest';
import {
  auditCounts,
  auditProblems,
  bundledSignatures,
  fileProblems,
  forbiddenImports,
  vendoredBundleProblems,
  // @ts-expect-error untyped repo script
} from '../../../scripts/audit-shipped.mjs';

describe('audit-shipped: bundled third-party signatures', () => {
  it('finds minimatch by its GLOBSTAR symbol and path-scurry by its error strings, minified or not', () => {
    expect(bundledSignatures('var Nn=Symbol("globstar **");so.GLOBSTAR=Nn;')).toEqual(['minimatch']);
    expect(bundledSignatures("export const GLOBSTAR = Symbol('globstar **');")).toEqual(['minimatch']);
    expect(bundledSignatures('dV=Symbol("PathScurry setAsCwd")')).toEqual(['path-scurry (glob)']);
    expect(bundledSignatures('throw new TypeError("must provide nocase setting to PathScurryBase ctor")')).toEqual(['path-scurry (glob)']);
  });

  it('ignores first-party code that merely mentions GLOBSTAR (a placeholder in a glob-to-regex helper)', () => {
    const own = 'let e=n.replace(/\\*\\*/g,"{{GLOBSTAR}}").replace(/\\{\\{GLOBSTAR\\}\\}/g,".*");import{minimatch}from"minimatch";';
    expect(bundledSignatures(own)).toEqual([]);
    expect(fileProblems('dist/chunk.js', own)).toEqual([]);
  });
});

describe('audit-shipped: forbidden imports', () => {
  it("flags glob's prebuilt root in static, dynamic, require and side-effect form", () => {
    for (const t of ['import{glob}from"glob";', "import { glob } from 'glob';", 'await import("glob")', "require('glob')", 'import"glob";']) {
      expect(forbiddenImports(t).map((f: { specifier: string }) => f.specifier), t).toEqual(['glob']);
    }
  });

  it('allows glob/raw and unrelated names', () => {
    for (const t of ['import{glob}from"glob/raw";', 'await import("glob/raw")', 'import x from"globby";', 'const glob = "glob";', 'from"@x/glob"']) {
      expect(forbiddenImports(t), t).toEqual([]);
    }
  });

  it('names the file and the fix', () => {
    expect(fileProblems('dist/a.js', 'import{glob}from"glob";Symbol("globstar **")')).toEqual([
      'dist/a.js: inlines minimatch; keep it external in tsup.config.ts and declare it as a dependency',
      "dist/a.js: imports 'glob', a prebuilt bundle npm audit can't see into; import 'glob/raw'",
    ]);
  });
});

describe('audit-shipped: npm audit output', () => {
  const meta = (v: Record<string, number>) => JSON.stringify({ metadata: { vulnerabilities: { info: 0, low: 0, moderate: 0, high: 0, critical: 0, ...v } } });

  it('passes 0 and reports a count by severity otherwise', () => {
    expect(auditProblems('root', meta({ total: 0 }))).toEqual([]);
    expect(auditProblems('root', meta({ critical: 1, high: 3, moderate: 4, total: 8 }))).toEqual(['root: npm audit --omit=dev reports 8 (1 critical, 3 high, 4 moderate)']);
  });

  it('fails closed on output without counts', () => {
    expect(() => auditCounts('{"error":{"code":"ENOLOCK"}}')).toThrow(/metadata/);
  });
});

describe('audit-shipped: the vendored MCP bundle', () => {
  const lock = { packages: { 'node_modules/glob': { version: '14.0.7' }, 'node_modules/minimatch': { version: '11.0.10' }, 'node_modules/path-scurry': { version: '3.0.0' } } };
  const rec = (pkgs: Array<[string, string, string]>) => ({ packages: pkgs.map(([name, version, lockKey]) => ({ name, version, lockKey })) });
  const raw = rec([
    ['glob', '14.0.7', 'node_modules/glob'],
    ['minimatch', '11.0.10', 'node_modules/minimatch'],
    ['path-scurry', '3.0.0', 'node_modules/path-scurry'],
  ]);

  it('passes when every inlined package is the version the audited lock resolves', () => {
    expect(vendoredBundleProblems(raw, lock)).toEqual([]);
  });

  it('fails a version the lock does not resolve, or a package it lacks', () => {
    const stale = rec([...raw.packages.map((p: { name: string; version: string; lockKey: string }) => [p.name, p.version, p.lockKey] as [string, string, string]), ['ws', '8.22.0', 'node_modules/ws']]);
    stale.packages[1].version = '11.0.4';
    const problems = vendoredBundleProblems(stale, lock);
    expect(problems).toHaveLength(2);
    expect(problems[0]).toContain('minimatch@11.0.4');
    expect(problems[1]).toContain('no entry');
  });

  it("fails glob inlined without its own minimatch (it bundled glob's prebuilt root) and an empty record", () => {
    expect(vendoredBundleProblems(rec([['glob', '14.0.7', 'node_modules/glob']]), lock)[0]).toContain("glob/raw");
    expect(vendoredBundleProblems({ packages: [] }, lock)[0]).toContain('no packages recorded');
  });
});
