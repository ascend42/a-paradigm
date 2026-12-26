/**
 * #safe-write for @a-company/university-core: the core writes no file itself
 * (it has no @a-company dependency), so the MCP server and the CLI inject
 * this writer. A university file is written only below the project root it
 * was asked for, and never through a symbolic link at the file or at any
 * folder between that root and it (`atomicWriteAt`).
 *
 * The root is the project root for every pack inside the project. An
 * installed pack reached through a `node_modules` link is under the project
 * by path, so it is checked from the project root and refused at the link.
 * A pack folder OUTSIDE the project is never the root on its own account:
 * university-core passes it as the root only when the person named the pack
 * with `--pack` on the command line (SaveOptions.packNamedByPerson, set by
 * the CLI alone), and refuses the write before it reaches this writer
 * otherwise (PackOutsideProjectError). A dependency's `universityPack`
 * pointer is followed only inside that dependency's own folder.
 */
import { setUniversityCoreReader, setUniversityCoreWriter } from '@a-company/university-core';
import { readProjectText } from '@a-company/purpose-core';
import { atomicWriteAt } from './safe-write.js';

/** Inject the safe writer into university-core. Safe to call more than once. */
export function wireUniversityCoreWriter(): void {
  setUniversityCoreWriter((rootDir, absFile, data) => {
    atomicWriteAt(rootDir, absFile, data);
  });
}

/** Inject the shared project-file reader (#project-file): a university file is a regular file really inside the folder it belongs to. */
export function wireUniversityCoreReader(): void {
  setUniversityCoreReader((rootDir, absFile) => readProjectText(absFile, rootDir));
}

// Wired when this module loads: every consumer that can reach a university write imports it.
wireUniversityCoreWriter();
wireUniversityCoreReader();
