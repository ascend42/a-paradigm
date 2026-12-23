/**
 * #safe-write for @a-company/university-core: the core writes no file itself
 * (it has no @a-company dependency), so the MCP server and the CLI inject
 * this writer. A university file is written only below the project root it
 * was asked for, and never through a symbolic link at the file or at any
 * folder between that root and it (`atomicWriteAt`). A pack folder outside
 * the root (an installed pack reached through a `node_modules` link) is
 * refused with the reason.
 */
import { setUniversityCoreWriter } from '@a-company/university-core';
import { atomicWriteAt } from './safe-write.js';

/** Inject the safe writer into university-core. Safe to call more than once. */
export function wireUniversityCoreWriter(): void {
  setUniversityCoreWriter((rootDir, absFile, data) => {
    atomicWriteAt(rootDir, absFile, data);
  });
}

// Wired when this module loads: every consumer that can reach a university write imports it.
wireUniversityCoreWriter();
