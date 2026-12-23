/**
 * Purpose Writer - Read-modify-write helpers for .purpose files
 *
 * This module is the sole interface for mutating .purpose files.
 * AI agents pass structured parameters; this module handles all
 * YAML formatting, validation, and symbol prefix normalization.
 */

import * as fs from 'fs';
import * as path from 'path';
import {
  parsePurposeFileDetailed,
  serializePurposeFile,
  findPurposeFiles,
} from '@a-company/purpose-core';
import type {
  PurposeFile,
  PurposeItem,
  PurposeItemArray,
  FlowWithSteps,
  FlowDefinition,
} from '@a-company/purpose-core';
import {
  writeAndConfirm,
  WriteVerificationError,
  type WriteEnvelope,
} from './write-and-confirm.js';
import { log } from './mcp-logger.js';
import { UnsafePathError, atomicWriteAt, boundedPath, linkOnPath, relUnder, safeMkdirAt, unsafeReason } from './safe-write.js';

// ============================================
// Symbol Prefix Utilities
// ============================================

const SYMBOL_PREFIXES = ['#', '$', '^', '!', '~'] as const;
type SymbolPrefix = typeof SYMBOL_PREFIXES[number];

/**
 * Strip any Paradigm symbol prefix (#, $, ^, !, ~) from a name.
 * e.g. "#payment-service" → "payment-service", "~rate-limited" → "rate-limited"
 */
export function stripSymbolPrefix(name: string): string {
  if (name.length > 1 && SYMBOL_PREFIXES.includes(name[0] as SymbolPrefix)) {
    return name.slice(1);
  }
  return name;
}

/**
 * Ensure a symbol reference has the correct prefix.
 * e.g. ensurePrefix("payment-completed", "!") → "!payment-completed"
 *      ensurePrefix("!payment-completed", "!") → "!payment-completed"
 */
export function ensurePrefix(name: string, prefix: SymbolPrefix): string {
  const stripped = stripSymbolPrefix(name);
  return `${prefix}${stripped}`;
}

// ============================================
// Path Resolution
// ============================================

/**
 * Resolve a .purpose file path. Accepts either:
 * - A path ending in .purpose (used as-is)
 * - A directory path (appends /.purpose)
 *
 * The path must stay inside the project root (#safe-write, fourth check N4):
 * a path that climbs out with `..`, an absolute path outside the root, and a
 * path that reaches its file through a symbolic link are refused
 * (UnsafePathError) before anything is read or written. An absolute path
 * INSIDE the root is taken as its project-relative form.
 *
 * A symbolic link at a folder on the way is refused even when it points back
 * into the project (a monorepo that links a package folder into another
 * place): the message names the link and the real path to pass instead, so
 * every .purpose file has one path it is written by.
 */
export function resolvePurposeFilePath(fileOrDir: string, rootDir: string): string {
  const given = typeof fileOrDir === 'string' ? fileOrDir : '';
  const asPurpose = (p: string): string => (p.endsWith('.purpose') ? p : path.join(p, '.purpose'));
  const rel = path.isAbsolute(given) ? relUnder(rootDir, asPurpose(given)) : asPurpose(given === '' ? '.' : given);
  const abs = rel ? boundedPath(rootDir, rel) : null;
  if (!rel || !abs) {
    // A link that leaves the project is named; anything else is simply outside.
    const link = rel && !path.isAbsolute(rel) ? linkOnPath(rootDir, rel) : null;
    if (link) throw new UnsafePathError(`${link} is a symbolic link that leaves the project: nothing was read or written through it`);
    throw new UnsafePathError(`${given || '(empty path)'} is outside the project: a .purpose file is read and written only inside the project root`);
  }
  const link = linkOnPath(rootDir, rel);
  if (link) {
    let hint = '';
    try {
      const rootReal = fs.realpathSync.native(rootDir);
      const target = fs.realpathSync.native(path.join(rootReal, link));
      const targetRel = relUnder(rootReal, target);
      const rest = rel.split(path.sep).join('/').slice(link.length).replace(/^\//, '');
      if (targetRel) hint = `. Use the real path instead: ${[targetRel.split(path.sep).join('/'), rest].filter(Boolean).join('/')}`;
    } catch { /* a dangling link: no real path to offer */ }
    throw new UnsafePathError(`${link} is a symbolic link: Paradigm does not read or write a .purpose file through one${hint}`);
  }
  // As written under the root the caller gave (not its real form), so messages and indexes keep the caller's spelling.
  return path.join(path.resolve(rootDir), path.relative(fs.realpathSync.native(rootDir), abs));
}

// ============================================
// Read / Write
// ============================================

/**
 * Read and parse a .purpose file. Returns empty PurposeFile if the file doesn't exist.
 */
export function readPurposeFile(filePath: string): PurposeFile {
  if (!fs.existsSync(filePath)) {
    return {};
  }

  const result = parsePurposeFileDetailed(filePath);
  if (!result.data) {
    throw new Error(`Failed to parse ${filePath}: ${result.errors.join(', ')}`);
  }
  return result.data;
}

/**
 * Write a PurposeFile to disk. Creates parent directories if needed.
 */
export function writePurposeFile(filePath: string, data: PurposeFile, rootDir: string): void {
  // `rootDir` is the project root: the file and every folder between the root and it are checked for a
  // symbolic link, and a path outside the root is refused (#safe-write).
  const dir = path.dirname(filePath);
  if (!fs.existsSync(dir)) {
    safeMkdirAt(dir, { root: rootDir });
  }

  const content = serializePurposeFile(data);
  atomicWriteAt(rootDir, filePath, content);
}

/**
 * Write a PurposeFile atomically with read-back verification.
 *
 * v5.38.0: closes silent-no-op failures for the high-value mutation handlers
 * (`purpose_add_component`, `purpose_link`, `purpose_remove`). The `verify`
 * callback is passed the RAW read-back string AND the parsed data so callers
 * can assert mutation-specific invariants.
 *
 * Returns a WriteEnvelope for downstream consumers (hashHint + bytes).
 * Throws if the mutation didn't land. Logs are redacted.
 */
export async function writePurposeFileAndConfirm(
  rootDir: string,
  filePath: string,
  data: PurposeFile,
  verify: (parsed: PurposeFile) => boolean,
  surface: string = 'purpose.yaml',
): Promise<WriteEnvelope> {
  // `rootDir` is the project root; a file outside it, or behind a symbolic link, is refused before any write.
  const rel = relUnder(rootDir, filePath);
  const why = rel ? unsafeReason(rootDir, rel) : `${path.basename(filePath)} is outside the project`;
  if (why) throw new UnsafePathError(`${why}: nothing was written`);
  const dir = path.dirname(filePath);
  if (!fs.existsSync(dir)) {
    safeMkdirAt(dir, { root: rootDir });
  }

  const content = serializePurposeFile(data);

  try {
    return await writeAndConfirm(filePath, content, (_readBack) => {
      // Parse the read-back file and pass the parsed PurposeFile to the caller's
      // verifier. If parse fails, treat as verify failure.
      const result = parsePurposeFileDetailed(filePath);
      if (!result.data) return false;
      try {
        return verify(result.data);
      } catch {
        return false;
      }
    }, rootDir);
  } catch (err) {
    if (err instanceof WriteVerificationError) {
      // Redacted: log the classifier surface and stage only.
      log.component('#purpose-writer').error('purpose write verification failed', {
        surface,
        stage: 'writeAndConfirm',
      });
      throw new Error(`purpose write verification failed (${surface})`);
    }
    throw err;
  }
}

// ============================================
// Normalization Helpers
// ============================================

/**
 * Convert features/components from array format [{id, description, ...}]
 * to record format {id: {description, ...}} (canonical form for writing).
 */
export function normalizeToRecord(
  items: Record<string, PurposeItem> | PurposeItemArray[] | undefined
): Record<string, PurposeItem> {
  if (!items) return {};

  // Already record format
  if (!Array.isArray(items)) return items;

  // Convert array → record
  const record: Record<string, PurposeItem> = {};
  for (const item of items) {
    const { id, ...rest } = item;
    record[id] = rest;
  }
  return record;
}

/**
 * Convert flows from array format [{name, steps}] to record format {id: {description, ...}}.
 */
export function normalizeFlowsToRecord(
  flows: FlowWithSteps[] | Record<string, FlowDefinition> | undefined
): Record<string, FlowDefinition> {
  if (!flows) return {};

  // Already record format — clone and strip any stray "undefined" key so a
  // poisoned input (from an earlier write of an unnamed array entry) does not
  // propagate into the YAML.
  if (!Array.isArray(flows)) {
    const cleaned: Record<string, FlowDefinition> = {};
    for (const [key, value] of Object.entries(flows)) {
      if (!key || key === 'undefined') continue;
      cleaned[key] = value;
    }
    return cleaned;
  }

  // Convert array → record. Skip entries without a usable key so an unnamed
  // entry's undefined name does not coerce to the literal "undefined" key.
  const record: Record<string, FlowDefinition> = {};
  for (const flow of flows) {
    if (!flow || !flow.name) continue;
    record[flow.name] = {
      description: flow.description,
      steps: flow.steps,
      // Kept as written (9.0): a flow moved to record form does not lose its cases.
      ...(flow.situations !== undefined ? { situations: flow.situations } : {}),
      ...(flow.ways_in !== undefined ? { ways_in: flow.ways_in } : {}),
    };
  }
  return record;
}

/**
 * Merge new items into an existing array, deduplicating by value.
 */
export function mergeArrayField(
  existing: string[] | undefined,
  additions: string[] | undefined
): string[] | undefined {
  if (!additions || additions.length === 0) return existing;
  if (!existing || existing.length === 0) return additions;

  const set = new Set(existing);
  for (const item of additions) {
    set.add(item);
  }
  return Array.from(set);
}

// ============================================
// Rename Across All Files
// ============================================

/**
 * Prefix map for symbol types
 */
const SYMBOL_TYPE_PREFIX: Record<string, SymbolPrefix> = {
  '#': '#',
  '^': '^',
  '!': '!',
  '$': '$',
  '~': '~',
};

/**
 * Rename a symbol across ALL .purpose files in the project.
 * Updates both definitions (keys) and references (in arrays).
 * Returns the list of modified file paths.
 */
export async function renameSymbolAcrossFiles(
  rootDir: string,
  oldId: string,
  newId: string,
  symbolType: string
): Promise<string[]> {
  const prefix = SYMBOL_TYPE_PREFIX[symbolType];
  if (!prefix) {
    throw new Error(`Invalid symbol type: ${symbolType}. Expected one of: # ^ ! $ ~`);
  }

  const oldBare = stripSymbolPrefix(oldId);
  const newBare = stripSymbolPrefix(newId);
  const oldPrefixed = ensurePrefix(oldBare, prefix);
  const newPrefixed = ensurePrefix(newBare, prefix);

  // Never rename inside gitignored build/release copies.
  const files = await findPurposeFiles(rootDir, { respectGitignore: true });
  const modifiedFiles: string[] = [];

  for (const filePath of files) {
    const data = readPurposeFile(filePath);
    let modified = false;

    // Determine which section the symbol is defined in
    const sectionMap: Record<string, string> = {
      '#': 'components', // Also check features
      '^': 'gates',
      '!': 'signals',
      '$': 'flows',
      '~': 'aspects',
    };

    // Rename definition keys
    const section = sectionMap[prefix];
    if (section && section !== 'flows') {
      const sectionData = (data as Record<string, unknown>)[section] as Record<string, unknown> | undefined;
      if (sectionData && !Array.isArray(sectionData) && oldBare in sectionData) {
        sectionData[newBare] = sectionData[oldBare];
        delete sectionData[oldBare];
        modified = true;
      }
    }

    // For components, also check features section
    if (prefix === '#') {
      for (const sec of ['features', 'components']) {
        const sectionData = (data as Record<string, unknown>)[sec] as Record<string, unknown> | undefined;
        if (sectionData && !Array.isArray(sectionData) && oldBare in sectionData) {
          sectionData[newBare] = sectionData[oldBare];
          delete sectionData[oldBare];
          modified = true;
        }
      }
    }

    // Rename flow definitions (record format)
    if (prefix === '$' && data.flows && !Array.isArray(data.flows)) {
      if (oldBare in data.flows) {
        (data.flows as Record<string, FlowDefinition>)[newBare] = (data.flows as Record<string, FlowDefinition>)[oldBare];
        delete (data.flows as Record<string, FlowDefinition>)[oldBare];
        modified = true;
      }
    }

    // Rename references in all components/features
    for (const sec of ['features', 'components']) {
      const items = normalizeToRecord((data as Record<string, unknown>)[sec] as Record<string, PurposeItem> | PurposeItemArray[] | undefined);
      for (const [_key, item] of Object.entries(items)) {
        modified = renameInRefArrays(item, oldPrefixed, newPrefixed) || modified;
      }
      // Write back normalized form if we modified it
      if (modified && Object.keys(items).length > 0) {
        (data as Record<string, unknown>)[sec] = items;
      }
    }

    // Rename references in flow steps
    if (data.flows) {
      const flows = normalizeFlowsToRecord(data.flows);
      for (const [_key, flow] of Object.entries(flows)) {
        if (flow.gates) {
          const idx = flow.gates.indexOf(oldPrefixed);
          if (idx !== -1) { flow.gates[idx] = newPrefixed; modified = true; }
        }
        if (flow.signals) {
          const idx = flow.signals.indexOf(oldPrefixed);
          if (idx !== -1) { flow.signals[idx] = newPrefixed; modified = true; }
        }
        if (flow.components) {
          const idx = flow.components.indexOf(oldPrefixed);
          if (idx !== -1) { flow.components[idx] = newPrefixed; modified = true; }
        }
        if (flow.steps) {
          for (const step of flow.steps) {
            if (typeof step === 'object' && 'component' in step) {
              if (step.component === oldPrefixed || step.component === oldBare) {
                step.component = prefix === '#' ? newBare : newPrefixed;
                modified = true;
              }
            }
          }
        }
      }
      if (modified) {
        data.flows = flows;
      }
    }

    // Rename references in gate definitions
    if (data.gates) {
      for (const [_key, gate] of Object.entries(data.gates)) {
        if (gate.signals) {
          const idx = gate.signals.indexOf(oldPrefixed);
          if (idx !== -1) { gate.signals[idx] = newPrefixed; modified = true; }
        }
      }
    }

    // Rename references in aspect definitions
    if (data.aspects) {
      for (const [_key, aspect] of Object.entries(data.aspects)) {
        if (aspect['applies-to']) {
          const idx = aspect['applies-to'].indexOf(oldPrefixed);
          if (idx !== -1) { aspect['applies-to'][idx] = newPrefixed; modified = true; }
        }
      }
    }

    if (modified) {
      try {
        writePurposeFile(filePath, data, rootDir);
        modifiedFiles.push(filePath);
      } catch (err) {
        // A .purpose file reached through a symbolic link is left as it is; the rename goes on with the others.
        if (!(err instanceof UnsafePathError)) throw err;
      }
    }
  }

  return modifiedFiles;
}

/**
 * Rename a symbol in reference arrays of a PurposeItem.
 */
function renameInRefArrays(item: PurposeItem, oldRef: string, newRef: string): boolean {
  let modified = false;
  const refFields: Array<keyof PurposeItem> = ['signals', 'gates', 'flows', 'components', 'states'];

  for (const field of refFields) {
    const arr = item[field] as string[] | undefined;
    if (arr) {
      const idx = arr.indexOf(oldRef);
      if (idx !== -1) {
        arr[idx] = newRef;
        modified = true;
      }
    }
  }

  // Also check aspects (array of string references)
  if (item.aspects && Array.isArray(item.aspects)) {
    const idx = item.aspects.indexOf(oldRef);
    if (idx !== -1) {
      item.aspects[idx] = newRef;
      modified = true;
    }
  }

  return modified;
}
