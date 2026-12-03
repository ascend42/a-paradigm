/**
 * #audit-shipped: an esbuild plugin for tsup configs that records, per output file, every input esbuild inlined. It
 * turns the metafile on (what tsup's `metafile: true` does) but writes <pkgDir>/.bundle-inputs/<name>.json itself:
 * tsup's own metafile-<format>.json lands in dist/ (so it would ship) and every config of one package shares that
 * name (paradigm has four esm configs, each would overwrite the last). scripts/audit-shipped.mjs --dist reads these
 * records and fails any output that inlines a path under node_modules/.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';

export const BUNDLE_INPUTS_DIR = '.bundle-inputs';
export const BUNDLE_INPUTS_SCHEMA = 'bundle-inputs:v1';

/** `pkgDir` is the package root; `name` names this config's record (unique per config). */
export function recordBundleInputs(pkgDir, name) {
  return {
    name: 'record-bundle-inputs',
    setup(b) {
      b.initialOptions.metafile = true;
      b.onEnd((result) => {
        if (!result.metafile) return;
        const rel = (p) => path.relative(pkgDir, path.resolve(p)).split(path.sep).join('/');
        const outputs = {};
        for (const [out, meta] of Object.entries(result.metafile.outputs)) {
          if (out.endsWith('.map')) continue;
          outputs[rel(out)] = Object.keys(meta.inputs ?? {}).map((i) => rel(i.replace(/^[a-z-]+:/, ''))).sort();
        }
        const dir = path.join(pkgDir, BUNDLE_INPUTS_DIR);
        mkdirSync(dir, { recursive: true });
        writeFileSync(path.join(dir, `${name}.json`), `${JSON.stringify({ schema: BUNDLE_INPUTS_SCHEMA, outputs }, null, 2)}\n`);
      });
    },
  };
}
