/**
 * Paradigm Sentinel - Seed Pattern Loader
 *
 * Built-in patterns live in JSON files next to this loader. They are imported
 * (not read from disk at runtime) so the bundler inlines them into every build
 * that uses the loader: sentinel's own dist, and paradigm's bundle, which
 * inlines sentinel. A runtime path lookup broke once bundled, because the
 * JSON only exists under src/seeds/ (T-sentinel-seed-path).
 */

import type { PatternExport } from '../types.js';
import universalPatterns from './universal-patterns.json' with { type: 'json' };
import paradigmPatterns from './paradigm-patterns.json' with { type: 'json' };

/** Fresh copy, so callers can mutate the result without touching the inlined data. */
function copy(data: unknown): PatternExport {
  return structuredClone(data) as PatternExport;
}

/**
 * Load universal patterns that apply to most projects
 */
export function loadUniversalPatterns(): PatternExport {
  return copy(universalPatterns);
}

/**
 * Load Paradigm-specific patterns
 */
export function loadParadigmPatterns(): PatternExport {
  return copy(paradigmPatterns);
}

/**
 * Load all seed patterns combined
 */
export function loadAllSeedPatterns(): PatternExport {
  const universal = loadUniversalPatterns();
  const paradigm = loadParadigmPatterns();

  return {
    version: '1.0.0',
    exportedAt: new Date().toISOString(),
    patterns: [...universal.patterns, ...paradigm.patterns],
  };
}
