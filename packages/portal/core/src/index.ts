/**
 * @a-company/portal-core
 *
 * Gate configuration parsing and validation
 */

// Types
export type {
  Key,
  Lock,
  Prize,
  Gate,
  Flow,
  DevSettings,
  GateConfig,
  ParsedGateConfig,
  KeyResult,
  LockResult,
  GateCheckResult,
  WatcherEventType,
  WatcherEvent,
  ValidationIssue,
  ValidationResult,
  GraphNode,
  GraphEdge,
  GraphData,
} from './types.js';

// Parser
export type { GateFileAccess } from './parser.js';
export {
  parseGateConfig,
  parseGateFile,
  serializeGateConfig,
  getDefaultGateConfig,
  findGateFiles,
} from './parser.js';

// Validator
export {
  validateGateConfig,
  formatValidationResult,
} from './validator.js';

// YAML error classifier (v5.38.0 — single source of truth across CLI + MCP)
export {
  classifyYamlError,
} from './classify-yaml-error.js';
export type { YamlErrorClass } from './classify-yaml-error.js';
