/**
 * Reader seam for @a-company/university-core, the pair of the writer seam (writer.ts).
 *
 * A project's `.paradigm/university/` arrives with a clone, so its files are read under the rules of every project file.
 * Those rules live in purpose-core (#project-file), which this package does not depend on: the consumer injects the reader
 * (paradigm-mcp `utils/university-core-writer.ts`), with the folder the file must stay in.
 *
 * With no reader injected a file is read by its path: a consumer outside the MCP server and the CLI reads packs it chose.
 */
import * as fs from 'fs';

/** The text of `absFile`, which belongs to `rootDir`; throws when it is missing or refused. */
export type UniversityCoreReader = (rootDir: string, absFile: string) => string;

const readByPath: UniversityCoreReader = (_rootDir, absFile) => fs.readFileSync(absFile, 'utf8');

let activeReader: UniversityCoreReader = readByPath;

/** Inject the reader (null goes back to reading by path). Called once per process by each consumer. */
export function setUniversityCoreReader(reader: UniversityCoreReader | null): void {
  activeReader = reader ?? readByPath;
}

/** Internal: read through the injected reader. */
export function readUnderRoot(rootDir: string, absFile: string): string {
  return activeReader(rootDir, absFile);
}
