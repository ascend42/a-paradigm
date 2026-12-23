/**
 * Ambient types: the event stream.
 *
 * Tool calls and file edits append events to a shared stream that
 * `paradigm_ambient` op `events` queries. The 8.x attention scoring,
 * nominations, debates and surfacing rules built on top of it were removed in
 * Paradigm 9.0 (spec F6).
 */

// ────────────────────────────────────────────────────────
// Event Stream
// ────────────────────────────────────────────────────────

export type EventSource =
  | 'post-write-hook'
  | 'mcp-tool-call'
  | 'stop-hook'
  | 'conversation'
  | 'agent-action'
  | 'error';

export type EventType =
  | 'file-modified'
  | 'symbol-queried'
  | 'gate-checked'
  | 'compliance-violation'
  | 'concept-mentioned'
  | 'work-completed'
  | 'decision-made'
  | 'error-encountered'
  | 'route-created'
  | 'gate-added'
  | 'flow-modified'
  | 'test-result';

export interface StreamEvent {
  /** Unique event ID */
  id: string;
  /** Event classification */
  type: EventType;
  /** Where this event originated */
  source: EventSource;
  /** ISO 8601 timestamp */
  timestamp: string;
  /** File path (if applicable) */
  path?: string;
  /** Paradigm symbols referenced */
  symbols?: string[];
  /** Semantic keywords extracted */
  keywords?: string[];
  /** Brief context snippet */
  context?: string;
  /** Agent that produced this event (if from agent action) */
  agent?: string;
  /** Tool name (if from MCP tool call) */
  tool?: string;
  /** Severity for compliance/error events */
  severity?: 'info' | 'warning' | 'error' | 'critical';
  /** Structured metadata */
  data?: Record<string, unknown>;
}

// ────────────────────────────────────────────────────────
// Event Stream Configuration
// ────────────────────────────────────────────────────────

export interface EventStreamConfig {
  /** Whether ambient coordination is enabled */
  enabled: boolean;
  /** Maximum events to retain in the stream */
  max_events?: number;
  /** Event TTL in seconds (default: 3600 = 1 hour) */
  event_ttl_seconds?: number;
  /** Event types to emit */
  emit?: EventType[];
  /** Event types to suppress */
  suppress?: EventType[];
  /** Storage location for event stream */
  storage?: 'memory' | 'file';
  /** File path for file-based storage */
  storage_path?: string;
}
