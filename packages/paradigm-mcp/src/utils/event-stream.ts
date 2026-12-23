/**
 * Event Stream — emit, store and query events
 *
 * Events are stored as JSONL in .paradigm/events/stream.jsonl (append-only).
 * The stream is bounded by max_events (default 1000) with automatic pruning.
 */

import { safeAppend, writeStateFile } from './safe-write.js';
import * as fs from 'fs';
import * as path from 'path';
import type { StreamEvent, EventType, EventSource } from '../types/ambient.js';

const EVENTS_DIR = '.paradigm/events';
const STREAM_FILE = 'stream.jsonl';
const DEFAULT_MAX_EVENTS = 1000;

let memoryStream: StreamEvent[] = [];

function getStreamPath(rootDir: string): string {
  return path.join(rootDir, EVENTS_DIR, STREAM_FILE);
}

// ── ID Generation ──

function generateEventId(): string {
  const now = Date.now();
  const rand = Math.floor(Math.random() * 9999).toString().padStart(4, '0');
  return `ev-${now}-${rand}`;
}

// ── Emit ──

export function emitEvent(rootDir: string, event: Omit<StreamEvent, 'id' | 'timestamp'>): StreamEvent {
  const full: StreamEvent = {
    id: generateEventId(),
    timestamp: new Date().toISOString(),
    ...event,
  };

  // Always keep in memory
  memoryStream.push(full);
  if (memoryStream.length > DEFAULT_MAX_EVENTS) {
    memoryStream = memoryStream.slice(-DEFAULT_MAX_EVENTS);
  }

  // Persist to file
  try {
    // Inside the repository: never through a symbolic link a clone brought (#safe-write, N2).
    const streamPath = safeAppend(rootDir, `${EVENTS_DIR}/${STREAM_FILE}`, JSON.stringify(full) + '\n');

    // Prune if over limit
    pruneIfNeeded(streamPath, rootDir);
  } catch {
    // File write failure is non-fatal — memory stream still works
  }

  return full;
}

function pruneIfNeeded(streamPath: string, rootDir: string) {
  try {
    const stat = fs.statSync(streamPath);
    // Prune if file exceeds ~500KB (rough estimate of 1000 events)
    if (stat.size > 512 * 1024) {
      const content = fs.readFileSync(streamPath, 'utf8');
      const lines = content.trim().split('\n');
      if (lines.length > DEFAULT_MAX_EVENTS) {
        const kept = lines.slice(-DEFAULT_MAX_EVENTS);
        writeStateFile(streamPath, kept.join('\n') + '\n', { root: rootDir });
      }
    }
  } catch {
    // Prune failure is non-fatal
  }
}

// ── Query ──

export function queryEvents(rootDir: string, opts?: {
  type?: EventType;
  source?: EventSource;
  symbol?: string;
  agent?: string;
  since?: string;
  limit?: number;
}): StreamEvent[] {
  let events = loadEventsFromDisk(rootDir);

  if (opts?.type) events = events.filter(e => e.type === opts.type);
  if (opts?.source) events = events.filter(e => e.source === opts.source);
  if (opts?.symbol) events = events.filter(e => e.symbols?.includes(opts.symbol!));
  if (opts?.agent) events = events.filter(e => e.agent === opts.agent);
  if (opts?.since) events = events.filter(e => e.timestamp >= opts.since!);

  events.sort((a, b) => b.timestamp.localeCompare(a.timestamp));

  if (opts?.limit) events = events.slice(0, opts.limit);

  return events;
}

function loadEventsFromDisk(rootDir: string): StreamEvent[] {
  const streamPath = getStreamPath(rootDir);
  if (!fs.existsSync(streamPath)) return [...memoryStream];

  try {
    const content = fs.readFileSync(streamPath, 'utf8');
    const events = content.trim().split('\n')
      .filter(line => line.trim())
      .map(line => {
        try { return JSON.parse(line) as StreamEvent; }
        catch { return null; }
      })
      .filter((e): e is StreamEvent => e !== null);

    return events;
  } catch {
    return [...memoryStream];
  }
}

// ── Reset (for testing) ──

export function resetMemoryStream(): void {
  memoryStream = [];
}
