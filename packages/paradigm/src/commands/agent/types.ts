/**
 * CLI option interfaces for paradigm agent commands
 */

export interface AgentListOptions {
  json?: boolean;
  global?: boolean;
  project?: boolean;
}

export interface AgentShowOptions {
  json?: boolean;
}

export interface AgentCreateOptions {
  role?: string;
  description?: string;
  /** The one sentence that says what the role is for (9.0 `purpose`). */
  purpose?: string;
  global?: boolean;
  denyPaths?: string;
}

