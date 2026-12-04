import { defineConfig } from 'tsup';
// #audit-shipped: per-config record of what esbuild inlined (.bundle-inputs/, outside dist)
import { recordBundleInputs } from '../../scripts/record-bundle-inputs.mjs';

// glob/minimatch/js-yaml stay external in every entry (#audit-shipped): portal-core and purpose-core are bundled in
// (they are not runtime dependencies), and their third-party imports would otherwise be inlined as frozen copies npm
// audit can't see. Each is a declared dependency.
const UNBUNDLED = ['glob', 'minimatch', 'js-yaml'];

export default defineConfig([
  // Config 1: Library + Server + Adapters (with DTS)
  {
    entry: {
      index: 'src/index.ts',
      transport: 'src/transport.ts',
      'server/index': 'src/server/index.ts',
      'adapters/express': 'src/adapters/express.ts',
      'adapters/fastify': 'src/adapters/fastify.ts',
      'adapters/hono': 'src/adapters/hono.ts',
    },
    format: ['esm'],
    dts: true,
    clean: true,
    treeshake: true,
    minify: true,
    external: [...UNBUNDLED, 'express', 'simple-git', 'open', 'ws'],
    esbuildPlugins: [recordBundleInputs(process.cwd(), 'library')],
  },
  // Config 2: CLI entry (shebang, no DTS)
  {
    entry: { cli: 'src/cli.ts' },
    format: ['esm'],
    dts: false,
    clean: false,
    treeshake: true,
    minify: true,
    banner: { js: '#!/usr/bin/env node' },
    external: [...UNBUNDLED, 'express', 'simple-git', 'open', 'sql.js'],
    esbuildPlugins: [recordBundleInputs(process.cwd(), 'cli')],
  },
  // Config 3: MCP server entry (shebang, no DTS)
  {
    entry: { mcp: 'src/mcp.ts' },
    format: ['esm'],
    dts: false,
    clean: false,
    treeshake: true,
    minify: true,
    banner: { js: '#!/usr/bin/env node' },
    external: [...UNBUNDLED, 'sql.js'],
    esbuildPlugins: [recordBundleInputs(process.cwd(), 'mcp')],
  },
]);
