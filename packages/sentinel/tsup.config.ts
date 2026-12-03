import { defineConfig } from 'tsup';

// glob/minimatch stay external in every entry (#audit-shipped): portal-core and purpose-core are bundled in (they are
// not runtime dependencies), and their glob would otherwise be inlined as a frozen copy npm audit can't see.
const UNBUNDLED = ['glob', 'minimatch'];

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
  },
]);
