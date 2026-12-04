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
        // a failed build reports its own errors; a successful one without a metafile would leave dist unrecorded,
        // which audit-shipped --dist refuses anyway, so fail here where the cause is visible
        if (!result.metafile) {
          if ((result.errors ?? []).length) return;
          throw new Error(`record-bundle-inputs (${name}): esbuild produced no metafile, so ${pkgDir}/${BUNDLE_INPUTS_DIR}/${name}.json cannot be written`);
        }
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

/**
 * The Vite/Rollup counterpart, for a Vite app whose dist ships inside a published package (the Sentinel UI, copied
 * into paradigm's dist/sentinel-ui). Writes <pkgDir>/.bundle-inputs/<name>.json in the same shape: each emitted chunk
 * (relative to pkgDir, e.g. dist/assets/index-x.js) with the module files Rollup put in it. audit-shipped --dist
 * requires each inlined node_modules package to be a runtime (non-dev) lock entry at that version.
 */
export function recordViteInputs(pkgDir, name) {
  return {
    name: 'record-vite-inputs',
    apply: 'build',
    writeBundle(options, bundle) {
      const outDir = options.dir ?? path.dirname(options.file ?? '');
      const rel = (p) => path.relative(pkgDir, path.resolve(p)).split(path.sep).join('/');
      const outputs = {};
      for (const [fileName, chunk] of Object.entries(bundle)) {
        if (chunk.type !== 'chunk') continue;
        outputs[rel(path.join(outDir, fileName))] = Object.keys(chunk.modules ?? {})
          .filter((id) => !id.startsWith('\0'))
          .map((id) => rel(id.split('?')[0]))
          .sort();
      }
      if (Object.keys(outputs).length === 0) throw new Error(`record-vite-inputs (${name}): the bundle emitted no chunk`);
      const dir = path.join(pkgDir, BUNDLE_INPUTS_DIR);
      mkdirSync(dir, { recursive: true });
      writeFileSync(path.join(dir, `${name}.json`), `${JSON.stringify({ schema: BUNDLE_INPUTS_SCHEMA, outputs }, null, 2)}\n`);
    },
  };
}
