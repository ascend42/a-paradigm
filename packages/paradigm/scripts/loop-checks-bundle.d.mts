// Declarations for scripts/loop-checks-bundle.mjs (#loop-checks-bundle), so TypeScript tests can import it.
export interface LoopChecksManifestFile {
  relativePath: string;
  sha256: string;
  size: number;
}

export interface LoopChecksManifestPackage {
  name: string;
  version: string;
  license: string;
  lockKey: string | null;
}

export interface LoopChecksManifest {
  schema: string;
  version: string;
  entry: string;
  files: LoopChecksManifestFile[];
  packages: LoopChecksManifestPackage[];
  /** Present (true) only in a local trial build (--trial), from a checkout whose node_modules are links elsewhere. */
  trial?: true;
}

export const LOOP_CHECKS_SCHEMA: string;
export const LOOP_CHECKS_ENTRY: string;
export const LOOP_CHECKS_OUT: string;
export function buildLoopChecks(options?: { outDir?: string; trial?: boolean }): Promise<LoopChecksManifest>;
export function buildLoopChecksReport(options?: { outDir?: string; trial?: boolean }): Promise<{
  manifest: LoopChecksManifest;
  inputs: string[];
  externals: Array<{ path: string; kind: string }>;
  warnings: unknown[];
}>;
export function verifyLoopChecks(dir: string, options?: { trial?: boolean }): { ok: boolean; problems: string[] };
export function realPathProblem(realFile: string, repo?: string, options?: { trial?: boolean }): string | null;
export function bundleOutputProblems(output: { warnings?: Array<{ text: string }>; externals?: Array<{ path: string }> }): string[];
export function workspaceDirs(repo?: string): string[];
/** The imports the written file holds, read from the file (a path held in a variable is literal there once minified). */
export function writtenImports(file: string): Promise<Array<{ path: string; kind: string }>>;
