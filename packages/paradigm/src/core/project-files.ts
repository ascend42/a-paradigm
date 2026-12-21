/**
 * #project-files: one list of a project's files per run.
 *
 * The implementation lives in paradigm-mcp (`src/utils/project-files.ts`) so
 * the MCP server and the CLI list files the same way: the import-edge scan
 * (#import-edges) is built from this list on both sides, and paradigm-mcp
 * cannot import from the CLI. This module re-exports it under the path the
 * CLI's callers already use.
 */

export {
  listProjectFiles,
  describeFileListSource,
  toPosixPath,
  hasDirSegment,
  PRUNE_DIRS,
  WALK_PRUNE_DIRS,
  GIT_TIMEOUT_MS,
} from '../../../paradigm-mcp/src/utils/project-files.js';
export type { ProjectFileList, WalkReason } from '../../../paradigm-mcp/src/utils/project-files.js';
