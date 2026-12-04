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
  bundleInputProblems,
  bundledSignatures,
  embeddedGuiHash,
  guiBundleProblems,
  isNodeModulesInput,
  unrecordedOutputs,
  vendoredLockProblems,
  fileProblems,
  forbiddenImports,
  vendoredBundleProblems,
  // @ts-expect-error untyped repo script
} from '../../../scripts/audit-shipped.mjs';
// @ts-expect-error untyped repo script
import { recordBundleInputs } from '../../../scripts/record-bundle-inputs.mjs';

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
    for (const t of ['import{glob}from"glob";', "import { glob } from 'glob';", 'await import("glob")', "require('glob')", 'import"glob";', 'var g=__require("glob");', 'x=__require ( "glob" )']) {
      expect(forbiddenImports(t).map((f: { specifier: string }) => f.specifier), t).toEqual(['glob']);
    }
  });

  it('allows glob/raw and unrelated names', () => {
    for (const t of ['import{glob}from"glob/raw";', 'await import("glob/raw")', '__require("glob/raw")', 'import x from"globby";', 'const glob = "glob";', 'from"@x/glob"', 'myrequire("glob")']) {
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

  it('fails an inlined package whose lock entry is dev-only (npm audit --omit=dev never checks it)', () => {
    const devLock = { packages: { ...lock.packages, 'node_modules/minimatch': { version: '11.0.10', dev: true } } };
    const problems = vendoredBundleProblems(raw, devLock);
    expect(problems).toHaveLength(1);
    expect(problems[0]).toContain('minimatch@11.0.10, a dev-only lock entry');
  });

  it("fails glob inlined without its own minimatch (it bundled glob's prebuilt root) and an empty record", () => {
    expect(vendoredBundleProblems(rec([['glob', '14.0.7', 'node_modules/glob']]), lock)[0]).toContain("glob/raw");
    expect(vendoredBundleProblems({ packages: [] }, lock)[0]).toContain('no packages recorded');
  });
});

describe('audit-shipped: tsup inline records', () => {
  it('knows a node_modules input at any depth and either separator, and nothing else', () => {
    for (const i of ['../../node_modules/glob/dist/esm/index.js', 'node_modules/yaml/dist/index.js', '..\\..\\node_modules\\ignore\\index.js', '../../node_modules/a/node_modules/b/x.js']) expect(isNodeModulesInput(i), i).toBe(true);
    for (const i of ['src/index.ts', '../purpose/core/dist/index.js', '../warpline/dist/chunk.js', 'my_node_modules_helper.ts']) expect(isNodeModulesInput(i), i).toBe(false);
  });

  it('passes a record of first-party inputs only', () => {
    expect(bundleInputProblems('rec', { outputs: { 'dist/index.js': ['src/index.ts', '../purpose/core/dist/index.js'] } })).toEqual([]);
  });

  it('names each output that inlines node_modules code and its innermost packages (a bypass the signatures miss)', () => {
    const problems = bundleInputProblems('rec', {
      outputs: {
        'dist/a.js': ['src/a.ts', '../../node_modules/yaml/dist/compose/a.js', '../../node_modules/yaml/dist/b.js', '../../node_modules/x/node_modules/@scope/y/index.js'],
        'dist/b.js': ['src/b.ts'],
      },
    });
    expect(problems).toEqual(['rec: dist/a.js inlines yaml, @scope/y from node_modules; keep it external in tsup.config.ts and declare it as a dependency']);
  });

  it('fails an empty or missing record', () => {
    expect(bundleInputProblems('rec', { outputs: {} })[0]).toContain('no outputs recorded');
    expect(bundleInputProblems('rec', null)[0]).toContain('no outputs recorded');
  });
});

describe('audit-shipped: the Gnomon GUI bundle (dev-only lock entries, audited anyway)', () => {
  const record = {
    hash: 'sha256:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
    packages: [
      { name: 'nanoid', version: '3.3.11', lockKey: 'node_modules/nanoid' },
      { name: 'react', version: '19.3.1', lockKey: 'packages/gnomon-gui/node_modules/react' },
    ],
  };
  const lock = { packages: { 'node_modules/nanoid': { version: '3.3.11', dev: true }, 'packages/gnomon-gui/node_modules/react': { version: '19.3.1', dev: true } } };
  const advisory = { source: 1, title: 'nanoid: loops with negative size', url: 'https://github.com/advisories/GHSA-28wg-ghj8-5hjv' };
  // the shape of a real `npm audit --json` entry
  const audit = (vulnerabilities: Record<string, unknown>) => ({ vulnerabilities, metadata: { vulnerabilities: { total: Object.keys(vulnerabilities).length } } });

  it('fails every direct advisory against an inlined package, dev or not', () => {
    const problems = guiBundleProblems({ record, embeddedHash: 'sha256:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa', lock, audit: audit({ nanoid: { severity: 'high', via: [advisory], nodes: ['node_modules/nanoid'] } }) });
    expect(problems).toEqual(['gui bundle inlines nanoid@3.3.11 (node_modules/nanoid): high: nanoid: loops with negative size https://github.com/advisories/GHSA-28wg-ghj8-5hjv']);
  });

  it('ignores an advisory against a copy the bundle does not inline, and a package that only depends on a vulnerable one', () => {
    const v = audit({
      nanoid: { severity: 'high', via: [advisory], nodes: ['node_modules/postcss/node_modules/nanoid'] },
      react: { severity: 'moderate', via: ['scheduler'], nodes: ['packages/gnomon-gui/node_modules/react'] },
    });
    expect(guiBundleProblems({ record, embeddedHash: 'sha256:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa', lock, audit: v })).toEqual([]);
  });

  it('fails a record that is not for the pinned bundle, an empty one, and a version the lock does not resolve', () => {
    expect(guiBundleProblems({ record, embeddedHash: 'sha256:dddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddd', lock, audit: audit({}) })[0]).toContain('pins sha256:dddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddd');
    expect(guiBundleProblems({ record: { hash: 'x', packages: [] }, embeddedHash: 'x', lock, audit: audit({}) })[0]).toContain('no packages recorded');
    // no pin on either side is not a match
    for (const pin of [null, undefined, '', 'sha256:', 'sha256:xyz', 'md5:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa']) {
      expect(guiBundleProblems({ record: { ...record, hash: pin as unknown as string }, embeddedHash: pin, lock, audit: audit({}) })[0], String(pin)).toContain('no GUI_BUNDLE_HASH pin');
    }
    const stale = { packages: { ...lock.packages, 'node_modules/nanoid': { version: '3.3.20', dev: true } } };
    expect(guiBundleProblems({ record, embeddedHash: 'sha256:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa', lock: stale, audit: audit({}) })[0]).toContain('package-lock.json has 3.3.20');
  });

  it('reads the pin from a generated gui-bundle.ts', () => {
    expect(embeddedGuiHash('export const GUI_BUNDLE_HASH = "sha256:0123";\n')).toBe('sha256:0123');
    expect(embeddedGuiHash('nothing here')).toBeNull();
  });
});

describe('audit-shipped: every built file is an output of some record', () => {
  it('names each built .js no record covers (stale record, unrecorded config), nothing else', () => {
    const recorded = new Set(['packages/paradigm/dist/index.js', 'packages/paradigm/dist/chunk-A.js']);
    expect(unrecordedOutputs(['packages/paradigm/dist/index.js', 'packages/paradigm/dist/chunk-A.js'], recorded)).toEqual([]);
    const problems = unrecordedOutputs(['packages/paradigm/dist/index.js', 'packages/paradigm/dist/chunk-B.js'], recorded);
    expect(problems).toHaveLength(1);
    expect(problems[0]).toMatch(/^packages\/paradigm\/dist\/chunk-B\.js: not an output in any inline record/);
  });
});

describe('audit-shipped: a vendored Vite bundle (the Sentinel UI)', () => {
  const lock = { packages: { 'node_modules/react': { version: '18.3.1' }, 'node_modules/vite': { version: '6.4.5', dev: true } } };

  it('passes runtime lock entries at the inlined version', () => {
    expect(vendoredLockProblems('ui.js', [{ name: 'react', version: '18.3.1', lockKey: 'node_modules/react' }], lock)).toEqual([]);
  });

  it('fails a dev-only entry, a version mismatch and a package the lock lacks', () => {
    const problems = vendoredLockProblems('ui.js', [
      { name: 'vite', version: '6.4.5', lockKey: 'node_modules/vite' },
      { name: 'react', version: '18.2.0', lockKey: 'node_modules/react' },
      { name: 'x', version: '1.0.0', lockKey: 'node_modules/x' },
    ], lock);
    expect(problems).toHaveLength(3);
    expect(problems[0]).toContain('dev-only');
    expect(problems[1]).toContain('package-lock.json has 18.3.1');
    expect(problems[2]).toContain('no entry');
  });
});

describe('record-bundle-inputs', () => {
  // a fake esbuild builder: setup() registers onEnd, the test fires it
  const fire = (result: Record<string, unknown>): void => {
    let end: ((r: Record<string, unknown>) => void) | undefined;
    const initialOptions: Record<string, unknown> = {};
    recordBundleInputs('/nowhere', 'x').setup({ initialOptions, onEnd: (cb: (r: Record<string, unknown>) => void) => (end = cb) });
    expect(initialOptions.metafile).toBe(true);
    end!(result);
  };

  it('fails a successful build that produced no metafile instead of leaving dist unrecorded', () => {
    expect(() => fire({ errors: [] })).toThrow(/produced no metafile/);
  });

  it('leaves a failed build to report its own errors', () => {
    expect(() => fire({ errors: [{ text: 'boom' }] })).not.toThrow();
  });
});
