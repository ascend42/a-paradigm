/**
 * What @a-company/paradigm makes users install (8.0.3).
 *
 * tsup bundles every @a-company package into paradigm's dist (noExternal), so listing a bundled one as a runtime
 * dependency only installs a stale npm copy nobody loads. 8.0.2 did that with "*" and pulled zod 3 back into every
 * user's `npm audit`. A runtime @a-company dependency is allowed only when it is genuinely loaded from node_modules:
 * @a-company/gnomon (loaded by the bin/gnomon.js trampoline) and the packages tsup keeps external (warpline). Those, and the chain
 * they load, must use real ranges, never "*", so a stale published version can't satisfy them.
 */

import { describe, it, expect } from 'vitest';
import * as fs from 'node:fs';
import * as path from 'node:path';

const PKG = path.resolve(__dirname, '..');
const PACKAGES = path.resolve(PKG, '..');
const read = (p: string): Record<string, any> => JSON.parse(fs.readFileSync(p, 'utf8'));
const companyDeps = (j: Record<string, any>): Record<string, string> =>
  Object.fromEntries(
    ['dependencies', 'optionalDependencies', 'peerDependencies']
      .flatMap((s) => Object.entries((j[s] ?? {}) as Record<string, string>))
      .filter(([n]) => n.startsWith('@a-company/')),
  );

/** The @a-company packages tsup keeps external in any entry (loaded from node_modules at runtime). */
function tsupExternals(): Set<string> {
  const src = fs.readFileSync(path.join(PKG, 'tsup.config.ts'), 'utf8');
  return new Set([...src.matchAll(/'(@a-company\/[a-z0-9-]+)'/g)].map((m) => m[1]));
}

describe('paradigm runtime dependencies', () => {
  it('lists only @a-company packages it really loads from node_modules', () => {
    const allowed = new Set(['@a-company/gnomon', ...tsupExternals()]);
    const deps = companyDeps(read(path.join(PKG, 'package.json')));
    expect(Object.keys(deps).filter((n) => !allowed.has(n))).toEqual([]);
  });

  it('never uses "*" for a runtime @a-company dependency, here or in the chain warpline loads', () => {
    const manifests = ['paradigm', 'warpline', 'premise/core', 'purpose/core', 'portal/core'].map((p) => path.join(PACKAGES, p, 'package.json'));
    const stars = manifests.flatMap((m) => Object.entries(companyDeps(read(m))).filter(([, v]) => v === '*' || v === 'latest').map(([n]) => `${path.relative(PACKAGES, m)}: ${n}`));
    expect(stars).toEqual([]);
  });

  // #audit-shipped: glob and minimatch are loaded from node_modules (npm audit sees them), never inlined. tsup inlines
  // portal-core and purpose-core (noExternal / not runtime deps), which import glob; only `external` keeps it out.
  it('keeps glob and minimatch external and declares them with ranges at or above the fixed versions', () => {
    const FLOOR: Record<string, [number, number, number]> = { glob: [14, 0, 7], minimatch: [11, 0, 10] };
    const atLeast = (range: string, floor: [number, number, number]): boolean => {
      const m = /^\^(\d+)\.(\d+)\.(\d+)$/.exec(range ?? '');
      if (!m) return false;
      const v = m.slice(1).map(Number);
      return v[0] === floor[0] && (v[1] > floor[1] || (v[1] === floor[1] && v[2] >= floor[2]));
    };
    for (const [dir, need] of [['paradigm', ['glob', 'minimatch']], ['sentinel', ['glob']]] as const) {
      const config = fs.readFileSync(path.join(PACKAGES, dir, 'tsup.config.ts'), 'utf8');
      const deps = read(path.join(PACKAGES, dir, 'package.json')).dependencies ?? {};
      for (const name of ['glob', 'minimatch']) expect(config, `${dir} tsup.config.ts keeps ${name} external`).toContain(`'${name}'`);
      for (const name of need) expect(atLeast(deps[name], FLOOR[name]), `${dir} ${name}: ${deps[name]}`).toBe(true);
    }
  });
});
