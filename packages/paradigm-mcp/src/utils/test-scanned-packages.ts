/**
 * Test helper: the packages the lint tests read (raw-write-lint.test.ts,
 * git-spawn-lint.test.ts). Every @a-company package the CLI or the MCP server
 * imports at run time, by its source folder under packages/: the build
 * inlines them into the published CLI, so a rule about what that program does
 * is a rule about all of them. raw-write-lint.test.ts fails when either
 * program imports a package that is not listed here.
 */
export const SCANNED: Record<string, string> = {
  '@a-company/paradigm': 'paradigm/src',
  '@a-company/paradigm-mcp': 'paradigm-mcp/src',
  '@a-company/sentinel': 'sentinel/src',
  '@a-company/university-core': 'university-core/src',
  '@a-company/purpose-core': 'purpose/core/src',
  '@a-company/premise-core': 'premise/core/src',
  '@a-company/portal-core': 'portal/core/src',
  '@a-company/probe-core': 'probe/core/src',
  '@a-company/paradigm-logger': 'logger/src',
};
