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
}

export const LOOP_CHECKS_SCHEMA: string;
export const LOOP_CHECKS_ENTRY: string;
export const LOOP_CHECKS_OUT: string;
export function buildLoopChecks(options?: { outDir?: string }): Promise<LoopChecksManifest>;
export function verifyLoopChecks(dir: string): { ok: boolean; problems: string[] };
