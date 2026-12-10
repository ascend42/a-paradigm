import { defineConfig } from 'tsup';
// #audit-shipped: per-config record of what esbuild inlined (.bundle-inputs/, outside dist); audit-shipped --dist
// fails any published output that inlines a path under node_modules/
import { recordBundleInputs } from '../../scripts/record-bundle-inputs.mjs';

const shared = {
  format: ['esm'] as const,
  clean: false,
  treeshake: true,
  minify: true,
  banner: {
    js: '#!/usr/bin/env node',
  },
  // every @a-company package but warpline and gnomon: noExternal wins over `external`, so a plain /^@a-company\//
  // inlined warpline (and its ignore + yaml) despite the index entry's external list below (#audit-shipped found it).
  // @a-company/gnomon (loops, agent) is the published package since the Gnomon split (PR-A1), installed from npm
  // through paradigm's exact pin, so it stays external like any other dependency (#audit-shipped).
  noExternal: [/^@a-company\/(?!(?:warpline|gnomon)(?:\/|$))/],
  // glob/minimatch stay external (#audit-shipped): an inlined copy freezes a version npm audit can't see.
  // portal-core and purpose-core import glob; they are inlined (noExternal above), their glob is not.
  external: [
    'glob',
    'minimatch',
    'express',
  ],
};

export default defineConfig([
  {
    ...shared,
    entry: { index: 'src/index.ts' },
    esbuildPlugins: [recordBundleInputs(process.cwd(), 'index')],
    dts: true,
    clean: true,
    // Keep the Warpline engine (and its TS-compiler dep) EXTERNAL: it pulls in
    // the `typescript` package via the code-lens, a large CJS module whose
    // dynamic `require('fs')` calls do not survive ESM bundling ("Dynamic
    // require of 'fs' is not supported" at runtime). Warpline is an
    // optionalDependency (it backs the optional /api/warpline routes only), so
    // it resolves from node_modules at runtime with its own resolution intact
    // when installed. The platform-server imports it lazily; without it those
    // routes answer 503 "Warpline is not installed" (routes/warpline.ts).
    external: [...shared.external, '@a-company/warpline', 'typescript'],
  },
  {
    ...shared,
    entry: { mcp: '../paradigm-mcp/src/index.ts' },
    esbuildPlugins: [recordBundleInputs(process.cwd(), 'mcp')],
    dts: false,
  },
  {
    ...shared,
    entry: { sentinel: '../sentinel/src/cli.ts' },
    esbuildPlugins: [recordBundleInputs(process.cwd(), 'sentinel')],
    dts: false,
    external: [...shared.external, 'simple-git', 'ws', 'sql.js'],
  },
  {
    ...shared,
    entry: { 'sentinel-mcp': '../sentinel/src/mcp.ts' },
    esbuildPlugins: [recordBundleInputs(process.cwd(), 'sentinel-mcp')],
    dts: false,
    external: [...shared.external, 'ws', 'sql.js'],
  },
]);
