/**
 * Writer seam for @a-company/university-core.
 *
 * The core never writes a file itself: a project's `.paradigm/university/`
 * arrives with a clone, and a clone can bring symbolic links. Every write in
 * this package goes through a function the consumer injects, together with
 * the project root the path must stay under, so the consumer's link checks
 * (paradigm-mcp `utils/safe-write.ts`) decide. The core stays free of
 * @a-company dependencies, the way the logger seam keeps it.
 *
 *   // paradigm-mcp and the CLI (utils/university-core-writer.ts)
 *   setUniversityCoreWriter((root, abs, data) => atomicWriteAt(root, abs, data));
 *
 * With no writer injected a write throws and nothing is written: a consumer
 * that forgets to wire fails loudly, never with a raw write.
 */

/** Write `data` to the absolute path `absFile`, which must be under `rootDir`; throws when the path is refused. Parents are made by the writer. */
export type UniversityCoreWriter = (rootDir: string, absFile: string, data: string) => void;

let activeWriter: UniversityCoreWriter | null = null;

/** Inject the writer (null removes it). Called once per process by each consumer. */
export function setUniversityCoreWriter(writer: UniversityCoreWriter | null): void {
  activeWriter = writer;
}

/** Internal: write through the injected writer, or throw when there is none. */
export function writeUnderRoot(rootDir: string, absFile: string, data: string): void {
  if (!activeWriter) {
    throw new Error('university-core: no writer was injected (setUniversityCoreWriter), so nothing was written');
  }
  activeWriter(rootDir, absFile, data);
}
