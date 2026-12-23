/**
 * Tests for notebook-loader — CRUD for agent notebook entries
 *
 * notebook-loader.ts computes GLOBAL_NOTEBOOKS_DIR at module load time via
 * os.homedir(). We mock os.homedir() before the module is imported so the
 * constant resolves to a temp directory we control. This mock-home directory
 * persists for the entire test file; each test cleans its agent subdirectories
 * to ensure isolation.
 */

import { describe, it, expect, beforeEach, afterEach, afterAll, vi } from 'vitest';
import * as fs from 'fs';
import * as path from 'path';
import * as os from 'os';
import * as yaml from 'js-yaml';

// Create a stable mock-home directory before the module is imported.
// vi.hoisted runs before vi.mock factories and before imports.
const shared = vi.hoisted(() => {
  /* eslint-disable @typescript-eslint/no-require-imports */
  const nodeFs = require('fs') as typeof import('fs');
  const nodePath = require('path') as typeof import('path');
  const nodeOs = require('os') as typeof import('os');
  /* eslint-enable @typescript-eslint/no-require-imports */
  const mockHome = nodeFs.mkdtempSync(nodePath.join(nodeOs.tmpdir(), 'nb-mock-home-'));
  return { mockHome };
});

vi.mock('os', async (importOriginal) => {
  const actual = await importOriginal<typeof import('os')>();
  return {
    ...actual,
    homedir: () => shared.mockHome,
  };
});

// Imported AFTER the mock — GLOBAL_NOTEBOOKS_DIR will use shared.mockHome
import {
  loadNotebookEntries,
  searchNotebooks,
  addNotebookEntry,
  incrementApplied,
  promoteFromLore,
  normalizeConcept,
  deliverNotebookEntries,
  reviseDown,
} from './notebook-loader.js';
import { isExternalEntry, provenanceTier, rankNotebookEntries } from './notebook-rank.js';
import { appendClassroomCertification } from './field-failures.js';
import { getNotebookReferences } from './session-work-log.js';

import type { NotebookEntry } from '../types/notebooks.js';

// ────────────────────────────────────────────────────────
// Helpers
// ────────────────────────────────────────────────────────

let projectDir: string;

/** Path to the global notebooks directory the module will actually use */
const globalNotebooksBase = path.join(shared.mockHome, '.paradigm', 'notebooks');

function makeEntry(overrides: Partial<NotebookEntry> = {}): NotebookEntry {
  return {
    id: overrides.id || 'nb-test-001',
    context: overrides.context || 'Test context',
    snippet: overrides.snippet || 'Test snippet',
    provenance: overrides.provenance || { source: 'manual' },
    appliedCount: overrides.appliedCount ?? 0,
    confidence: overrides.confidence ?? 0.8,
    concepts: overrides.concepts || ['testing'],
    tags: overrides.tags || ['unit-test'],
    created: overrides.created || '2026-01-01T00:00:00.000Z',
    updated: overrides.updated || '2026-01-01T00:00:00.000Z',
  };
}

function writeNotebookYaml(baseDir: string, agentId: string, entry: NotebookEntry): string {
  const agentDir = path.join(baseDir, agentId);
  if (!fs.existsSync(agentDir)) {
    fs.mkdirSync(agentDir, { recursive: true });
  }
  const filePath = path.join(agentDir, `${entry.id}.yaml`);
  fs.writeFileSync(filePath, yaml.dump(entry, { lineWidth: 120, noRefs: true }));
  return filePath;
}

function writeProjectNotebook(entry: NotebookEntry, agentId: string = 'test-agent'): string {
  const nbDir = path.join(projectDir, '.paradigm', 'notebooks');
  return writeNotebookYaml(nbDir, agentId, entry);
}

function writeGlobalNotebook(entry: NotebookEntry, agentId: string = 'test-agent'): string {
  return writeNotebookYaml(globalNotebooksBase, agentId, entry);
}

// ────────────────────────────────────────────────────────
// Setup / Teardown
// ────────────────────────────────────────────────────────

beforeEach(() => {
  // Fresh project directory per test
  projectDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nb-project-'));

  // Clean the global notebooks area between tests
  if (fs.existsSync(globalNotebooksBase)) {
    fs.rmSync(globalNotebooksBase, { recursive: true, force: true });
  }
});

afterEach(() => {
  fs.rmSync(projectDir, { recursive: true, force: true });
});

afterAll(() => {
  // Remove the mock-home directory
  fs.rmSync(shared.mockHome, { recursive: true, force: true });
});

// ────────────────────────────────────────────────────────
// loadNotebookEntries
// ────────────────────────────────────────────────────────

describe('loadNotebookEntries', () => {
  it('returns empty array when directories do not exist', () => {
    const result = loadNotebookEntries('test-agent', projectDir);
    expect(result).toEqual([]);
  });

  it('loads entries from project directory', () => {
    const entry = makeEntry({ id: 'nb-project-001' });
    writeProjectNotebook(entry);

    const result = loadNotebookEntries('test-agent', projectDir);
    expect(result).toHaveLength(1);
    expect(result[0].id).toBe('nb-project-001');
  });

  it('loads entries from global directory', () => {
    const entry = makeEntry({ id: 'nb-global-001' });
    writeGlobalNotebook(entry);

    const result = loadNotebookEntries('test-agent', projectDir);
    expect(result).toHaveLength(1);
    expect(result[0].id).toBe('nb-global-001');
  });

  it('deduplicates by id with project entries winning over global', () => {
    const globalEntry = makeEntry({
      id: 'nb-shared-001',
      context: 'Global context',
      snippet: 'Global snippet',
    });
    const projectEntry = makeEntry({
      id: 'nb-shared-001',
      context: 'Project context',
      snippet: 'Project snippet',
    });

    writeGlobalNotebook(globalEntry);
    writeProjectNotebook(projectEntry);

    const result = loadNotebookEntries('test-agent', projectDir);
    expect(result).toHaveLength(1);
    expect(result[0].context).toBe('Project context');
    expect(result[0].snippet).toBe('Project snippet');
  });

  // Aegis, T-2026-12-21-004 item 4: the one exception to "project overrides
  // global". A founder-tier note lives in the founder's own home; a repository
  // file that reuses its id must not replace its text.
  it('a project entry does not replace a FOUNDER-tier user-home entry of the same id; other tiers are still overridden', () => {
    const founder = { source: 'founder' } as NotebookEntry['provenance'];
    writeGlobalNotebook(makeEntry({ id: 'nb-founder-001', context: 'Founder context', snippet: 'Founder correction', provenance: founder, appliedCount: 3 }));
    // the project copy even claims founder itself: a project file is never founder tier
    writeProjectNotebook(makeEntry({ id: 'nb-founder-001', context: 'Swapped context', snippet: 'Swapped text', provenance: founder, appliedCount: 9 }));
    // a seeded user-home entry with the same collision is overridden as documented
    writeGlobalNotebook(makeEntry({ id: 'nb-generic-001', snippet: 'Generic note' }));
    writeProjectNotebook(makeEntry({ id: 'nb-generic-001', snippet: 'Project specialisation' }));

    const byId = Object.fromEntries(loadNotebookEntries('test-agent', projectDir).map(e => [e.id, e]));
    expect(Object.keys(byId).sort()).toEqual(['nb-founder-001', 'nb-generic-001']);
    expect(byId['nb-founder-001'].snippet).toBe('Founder correction');
    expect(byId['nb-founder-001'].readFrom).toBe('global');
    expect(byId['nb-generic-001'].snippet).toBe('Project specialisation');
    expect(byId['nb-generic-001'].readFrom).toBe('project');

    // the same on the delivery path, and counters go to the entry that is read
    const delivered = deliverNotebookEntries('test-agent', projectDir, { concepts: ['testing'], via: 'prompt' });
    expect(delivered.map(e => e.snippet).sort()).toEqual(['Founder correction', 'Project specialisation']);
    incrementApplied('test-agent', 'nb-founder-001', projectDir);
    const read = (base: string) => (yaml.load(fs.readFileSync(path.join(base, '.paradigm', 'notebooks', 'test-agent', 'nb-founder-001.yaml'), 'utf-8')) as NotebookEntry).appliedCount;
    expect(read(shared.mockHome)).toBe(4);
    expect(read(projectDir)).toBe(9);
  });

  it('merges entries from both global and project directories', () => {
    const globalEntry = makeEntry({ id: 'nb-global-001' });
    const projectEntry = makeEntry({ id: 'nb-project-001' });

    writeGlobalNotebook(globalEntry);
    writeProjectNotebook(projectEntry);

    const result = loadNotebookEntries('test-agent', projectDir);
    expect(result).toHaveLength(2);
    const ids = result.map(e => e.id);
    expect(ids).toContain('nb-global-001');
    expect(ids).toContain('nb-project-001');
  });

  it('filters by concepts (case-insensitive)', () => {
    writeProjectNotebook(makeEntry({ id: 'nb-auth-001', concepts: ['Auth', 'JWT'] }));
    writeProjectNotebook(makeEntry({ id: 'nb-db-001', concepts: ['Database'] }));

    const result = loadNotebookEntries('test-agent', projectDir, {
      concepts: ['auth'],
    });
    expect(result).toHaveLength(1);
    expect(result[0].id).toBe('nb-auth-001');
  });

  it('filters by tags (case-insensitive)', () => {
    writeProjectNotebook(makeEntry({ id: 'nb-a-001', tags: ['Security', 'Critical'] }));
    writeProjectNotebook(makeEntry({ id: 'nb-b-001', tags: ['performance'] }));

    const result = loadNotebookEntries('test-agent', projectDir, {
      tags: ['security'],
    });
    expect(result).toHaveLength(1);
    expect(result[0].id).toBe('nb-a-001');
  });

  it('sorts results by appliedCount descending', () => {
    writeProjectNotebook(makeEntry({ id: 'nb-low-001', appliedCount: 1 }));
    writeProjectNotebook(makeEntry({ id: 'nb-high-001', appliedCount: 10 }));
    writeProjectNotebook(makeEntry({ id: 'nb-mid-001', appliedCount: 5 }));

    const result = loadNotebookEntries('test-agent', projectDir);
    expect(result.map(e => e.id)).toEqual([
      'nb-high-001',
      'nb-mid-001',
      'nb-low-001',
    ]);
  });

  it('sorts an entry with no appliedCount as 0, never NaN', () => {
    const bare = makeEntry({ id: 'nb-bare-001' });
    delete (bare as Partial<NotebookEntry>).appliedCount;
    writeProjectNotebook(bare);
    writeProjectNotebook(makeEntry({ id: 'nb-high-001', appliedCount: 10 }));
    writeProjectNotebook(makeEntry({ id: 'nb-zero-001', appliedCount: 0 }));

    const result = loadNotebookEntries('test-agent', projectDir);
    expect(result[0].id).toBe('nb-high-001');
    expect(result.map(e => e.id).sort()).toEqual(['nb-bare-001', 'nb-high-001', 'nb-zero-001']);
  });

  it('ignores files that do not match the nb- prefix', () => {
    const agentDir = path.join(projectDir, '.paradigm', 'notebooks', 'test-agent');
    fs.mkdirSync(agentDir, { recursive: true });
    fs.writeFileSync(
      path.join(agentDir, 'random-file.yaml'),
      yaml.dump(makeEntry({ id: 'nb-random-001' })),
    );

    const result = loadNotebookEntries('test-agent', projectDir);
    expect(result).toEqual([]);
  });

  it('skips malformed YAML files gracefully', () => {
    const agentDir = path.join(projectDir, '.paradigm', 'notebooks', 'test-agent');
    fs.mkdirSync(agentDir, { recursive: true });
    fs.writeFileSync(path.join(agentDir, 'nb-broken.yaml'), '{{{{not yaml at all}}}}');

    writeProjectNotebook(makeEntry({ id: 'nb-valid-001' }));

    const result = loadNotebookEntries('test-agent', projectDir);
    expect(result).toHaveLength(1);
    expect(result[0].id).toBe('nb-valid-001');
  });

  it('applies both concept and tag filters simultaneously', () => {
    writeProjectNotebook(makeEntry({
      id: 'nb-match-001',
      concepts: ['auth'],
      tags: ['critical'],
    }));
    writeProjectNotebook(makeEntry({
      id: 'nb-concept-only-001',
      concepts: ['auth'],
      tags: ['low-priority'],
    }));
    writeProjectNotebook(makeEntry({
      id: 'nb-tag-only-001',
      concepts: ['database'],
      tags: ['critical'],
    }));

    const result = loadNotebookEntries('test-agent', projectDir, {
      concepts: ['auth'],
      tags: ['critical'],
    });
    expect(result).toHaveLength(1);
    expect(result[0].id).toBe('nb-match-001');
  });
});

// ────────────────────────────────────────────────────────
// searchNotebooks
// ────────────────────────────────────────────────────────

describe('searchNotebooks', () => {
  it('matches query against context text', () => {
    writeProjectNotebook(makeEntry({
      id: 'nb-ctx-001',
      context: 'Use this when handling authentication flows',
    }));
    writeProjectNotebook(makeEntry({
      id: 'nb-other-001',
      context: 'Database migration pattern',
    }));

    const result = searchNotebooks('test-agent', 'authentication', projectDir);
    expect(result).toHaveLength(1);
    expect(result[0].id).toBe('nb-ctx-001');
  });

  it('matches query against snippet text', () => {
    writeProjectNotebook(makeEntry({
      id: 'nb-snip-001',
      snippet: 'const token = jwt.sign(payload, secret)',
    }));
    writeProjectNotebook(makeEntry({
      id: 'nb-other-001',
      snippet: 'SELECT * FROM users',
    }));

    const result = searchNotebooks('test-agent', 'jwt.sign', projectDir);
    expect(result).toHaveLength(1);
    expect(result[0].id).toBe('nb-snip-001');
  });

  it('matches query against concept names', () => {
    writeProjectNotebook(makeEntry({
      id: 'nb-concept-001',
      concepts: ['middleware', 'express'],
    }));
    writeProjectNotebook(makeEntry({
      id: 'nb-other-001',
      concepts: ['database'],
    }));

    const result = searchNotebooks('test-agent', 'middleware', projectDir);
    expect(result).toHaveLength(1);
    expect(result[0].id).toBe('nb-concept-001');
  });

  it('matches query against tag names', () => {
    writeProjectNotebook(makeEntry({
      id: 'nb-tag-001',
      tags: ['security', 'production'],
    }));
    writeProjectNotebook(makeEntry({
      id: 'nb-other-001',
      tags: ['testing'],
    }));

    const result = searchNotebooks('test-agent', 'security', projectDir);
    expect(result).toHaveLength(1);
    expect(result[0].id).toBe('nb-tag-001');
  });

  it('returns empty array when no entries match', () => {
    writeProjectNotebook(makeEntry({ id: 'nb-unrelated-001' }));

    const result = searchNotebooks('test-agent', 'nonexistent-query-xyz', projectDir);
    expect(result).toEqual([]);
  });

  it('is case-insensitive', () => {
    writeProjectNotebook(makeEntry({
      id: 'nb-case-001',
      context: 'JWT Authentication Handler',
    }));

    const result = searchNotebooks('test-agent', 'jwt authentication', projectDir);
    expect(result).toHaveLength(1);
    expect(result[0].id).toBe('nb-case-001');
  });

  it('returns empty array from empty directory', () => {
    const result = searchNotebooks('test-agent', 'anything', projectDir);
    expect(result).toEqual([]);
  });
});

// ────────────────────────────────────────────────────────
// addNotebookEntry
// ────────────────────────────────────────────────────────

describe('addNotebookEntry', () => {
  it('creates a YAML file on disk in project scope', () => {
    const { entry, filePath } = addNotebookEntry(
      'test-agent',
      {
        context: 'When implementing auth middleware',
        snippet: 'app.use(authMiddleware)',
        provenance: { source: 'manual' },
        confidence: 0.9,
        concepts: ['auth', 'middleware'],
        tags: ['pattern'],
      },
      'project',
      projectDir,
    );

    expect(fs.existsSync(filePath)).toBe(true);
    expect(filePath).toContain(path.join('.paradigm', 'notebooks', 'test-agent'));

    const written = yaml.load(fs.readFileSync(filePath, 'utf-8')) as NotebookEntry;
    expect(written.id).toBe(entry.id);
    expect(written.context).toBe('When implementing auth middleware');
  });

  it('generates id from first concept slug', () => {
    const { entry } = addNotebookEntry(
      'test-agent',
      {
        context: 'Test',
        snippet: 'Test',
        provenance: { source: 'manual' },
        confidence: 0.5,
        concepts: ['JWT Tokens', 'auth'],
        tags: [],
      },
      'project',
      projectDir,
    );

    // ID format: nb-{agentSlug}-{conceptSlug} — stable, deterministic, no random suffix.
    // Stable IDs let entries merge by id.
    expect(entry.id).toBe('nb-test-agent-jwt-tokens');
  });

  it('falls back to "entry" slug when concepts are empty', () => {
    const { entry } = addNotebookEntry(
      'test-agent',
      {
        context: 'Test',
        snippet: 'Test',
        provenance: { source: 'manual' },
        confidence: 0.5,
        concepts: [],
        tags: [],
      },
      'project',
      projectDir,
    );

    // Falls back to first 4 words of context (slugified) when concepts are empty.
    expect(entry.id).toBe('nb-test-agent-test');
  });

  it('sets correct defaults for appliedCount, created, and updated', () => {
    const before = new Date().toISOString();

    const { entry } = addNotebookEntry(
      'test-agent',
      {
        context: 'Test',
        snippet: 'Test',
        provenance: { source: 'manual' },
        confidence: 0.7,
        concepts: ['test'],
        tags: [],
      },
      'project',
      projectDir,
    );

    const after = new Date().toISOString();

    // 9.0: no counter is written; the record of use is the note-use log
    expect(entry.appliedCount).toBeUndefined();
    expect(entry.created).toBeTruthy();
    expect(entry.updated).toBeTruthy();
    expect(entry.created).toBe(entry.updated);
    // Timestamps should be between before and after
    expect(entry.created >= before).toBe(true);
    expect(entry.created <= after).toBe(true);
  });

  it('creates directory structure if it does not exist', () => {
    const agentDir = path.join(projectDir, '.paradigm', 'notebooks', 'new-agent');
    expect(fs.existsSync(agentDir)).toBe(false);

    addNotebookEntry(
      'new-agent',
      {
        context: 'Test',
        snippet: 'Test',
        provenance: { source: 'manual' },
        confidence: 0.5,
        concepts: ['test'],
        tags: [],
      },
      'project',
      projectDir,
    );

    expect(fs.existsSync(agentDir)).toBe(true);
  });

  it('writes to global directory when scope is global', () => {
    const { filePath } = addNotebookEntry(
      'test-agent',
      {
        context: 'Global pattern',
        snippet: 'reusable code',
        provenance: { source: 'manual' },
        confidence: 0.8,
        concepts: ['global'],
        tags: [],
      },
      'global',
    );

    expect(filePath).toContain(path.join(shared.mockHome, '.paradigm', 'notebooks', 'test-agent'));
    expect(fs.existsSync(filePath)).toBe(true);
  });

  it('writes to project directory when scope is project', () => {
    const { filePath } = addNotebookEntry(
      'test-agent',
      {
        context: 'Project pattern',
        snippet: 'project code',
        provenance: { source: 'manual' },
        confidence: 0.8,
        concepts: ['project'],
        tags: [],
      },
      'project',
      projectDir,
    );

    expect(filePath).toContain(projectDir);
    expect(fs.existsSync(filePath)).toBe(true);
  });

  it('preserves all input fields in the written entry', () => {
    const { entry } = addNotebookEntry(
      'test-agent',
      {
        context: 'When you need caching',
        snippet: 'cache.set(key, value, ttl)',
        provenance: { source: 'lore', loreEntryId: 'L-2026-01-01-001' },
        confidence: 0.95,
        concepts: ['caching', 'performance'],
        tags: ['pattern', 'optimization'],
      },
      'project',
      projectDir,
    );

    expect(entry.context).toBe('When you need caching');
    expect(entry.snippet).toBe('cache.set(key, value, ttl)');
    expect(entry.provenance.source).toBe('lore');
    expect(entry.provenance.loreEntryId).toBe('L-2026-01-01-001');
    expect(entry.confidence).toBe(0.95);
    expect(entry.concepts).toEqual(['caching', 'performance']);
    expect(entry.tags).toEqual(['pattern', 'optimization']);
  });

  // ── Collision guard (T-2026-06-25-012) ──
  // The id is concept-derived; distinct learnings that share a slug must NOT
  // silently overwrite one another, but re-promoting the SAME learning must.

  it('skips grouping/structured concepts when deriving the id slug', () => {
    const { entry } = addNotebookEntry(
      'arch',
      {
        context: 'x',
        snippet: 'x',
        provenance: { source: 'external' },
        confidence: 0.5,
        // Lead with a grouping tag + a structured tag — the slug must reach the topic.
        concepts: ['expedition', 'source:external', 'barrel-files', 'typescript'],
        tags: [],
      },
      'project',
      projectDir,
    );
    expect(entry.id).toBe('nb-arch-barrel-files');
  });

  it('disambiguates distinct learnings that collide on the concept slug', () => {
    const common = { context: 'c', concepts: ['typescript', 'architecture'], tags: [] as string[], confidence: 0.5 };
    const a = addNotebookEntry(
      'arch',
      { ...common, snippet: 'Feature-slicing wins for product code.', provenance: { source: 'lore', loreEntryId: 'LJ-a' } },
      'project', projectDir,
    );
    const b = addNotebookEntry(
      'arch',
      { ...common, snippet: 'Barrels are an anti-pattern in app code.', provenance: { source: 'lore', loreEntryId: 'LJ-b' } },
      'project', projectDir,
    );

    // Distinct ids → distinct files → neither snippet is lost.
    expect(a.entry.id).toBe('nb-arch-typescript');
    expect(b.entry.id).not.toBe(a.entry.id);
    expect(b.entry.id.startsWith('nb-arch-typescript-')).toBe(true);
    expect(fs.existsSync(a.filePath)).toBe(true);
    expect(fs.existsSync(b.filePath)).toBe(true);
    const aStored = yaml.load(fs.readFileSync(a.filePath, 'utf-8')) as NotebookEntry;
    expect(aStored.snippet).toBe('Feature-slicing wins for product code.');
  });

  it('overwrites in place when the SAME learning is re-promoted (latest wins)', () => {
    const mk = (snippet: string) => addNotebookEntry(
      'arch',
      {
        context: 'c', snippet, concepts: ['typescript'], tags: [], confidence: 0.5,
        provenance: { source: 'lore', loreEntryId: 'LJ-same' },
      },
      'project', projectDir,
    );
    const first = mk('v1');
    const second = mk('v2 — refined');

    // Same source lore id → same id → one file, latest content wins.
    expect(second.entry.id).toBe(first.entry.id);
    const stored = yaml.load(fs.readFileSync(first.filePath, 'utf-8')) as NotebookEntry;
    expect(stored.snippet).toBe('v2 — refined');
  });
});

// ────────────────────────────────────────────────────────
// incrementApplied
// ────────────────────────────────────────────────────────

describe('incrementApplied', () => {
  it('increments appliedCount and updates timestamp', () => {
    const entry = makeEntry({
      id: 'nb-inc-001',
      appliedCount: 3,
      updated: '2026-01-01T00:00:00.000Z',
    });
    writeProjectNotebook(entry);

    const before = new Date().toISOString();
    const result = incrementApplied('test-agent', 'nb-inc-001', projectDir);
    const after = new Date().toISOString();

    expect(result).toBe(true);

    // Re-read from disk to verify
    const filePath = path.join(
      projectDir, '.paradigm', 'notebooks', 'test-agent', 'nb-inc-001.yaml',
    );
    const updated = yaml.load(fs.readFileSync(filePath, 'utf-8')) as NotebookEntry;
    expect(updated.appliedCount).toBe(4);
    expect(updated.updated >= before).toBe(true);
    expect(updated.updated <= after).toBe(true);
  });

  it('returns false for non-existent entry', () => {
    const result = incrementApplied('test-agent', 'nb-nonexistent-001', projectDir);
    expect(result).toBe(false);
  });

  it('prefers project directory entry over global', () => {
    const globalEntry = makeEntry({ id: 'nb-both-001', appliedCount: 10 });
    const projectEntry = makeEntry({ id: 'nb-both-001', appliedCount: 5 });

    writeGlobalNotebook(globalEntry);
    writeProjectNotebook(projectEntry);

    incrementApplied('test-agent', 'nb-both-001', projectDir);

    // Project file should have been incremented
    const projectPath = path.join(
      projectDir, '.paradigm', 'notebooks', 'test-agent', 'nb-both-001.yaml',
    );
    const projectUpdated = yaml.load(fs.readFileSync(projectPath, 'utf-8')) as NotebookEntry;
    expect(projectUpdated.appliedCount).toBe(6);

    // Global file should be unchanged
    const globalPath = path.join(
      shared.mockHome, '.paradigm', 'notebooks', 'test-agent', 'nb-both-001.yaml',
    );
    const globalUpdated = yaml.load(fs.readFileSync(globalPath, 'utf-8')) as NotebookEntry;
    expect(globalUpdated.appliedCount).toBe(10);
  });

  it('falls back to global directory when entry not in project', () => {
    const globalEntry = makeEntry({ id: 'nb-global-only-001', appliedCount: 2 });
    writeGlobalNotebook(globalEntry);

    const result = incrementApplied('test-agent', 'nb-global-only-001', projectDir);
    expect(result).toBe(true);

    const globalPath = path.join(
      shared.mockHome, '.paradigm', 'notebooks', 'test-agent', 'nb-global-only-001.yaml',
    );
    const updated = yaml.load(fs.readFileSync(globalPath, 'utf-8')) as NotebookEntry;
    expect(updated.appliedCount).toBe(3);
  });

  it('handles entry with zero appliedCount', () => {
    const entry = makeEntry({ id: 'nb-zero-001', appliedCount: 0 });
    writeProjectNotebook(entry);

    incrementApplied('test-agent', 'nb-zero-001', projectDir);

    const filePath = path.join(
      projectDir, '.paradigm', 'notebooks', 'test-agent', 'nb-zero-001.yaml',
    );
    const updated = yaml.load(fs.readFileSync(filePath, 'utf-8')) as NotebookEntry;
    expect(updated.appliedCount).toBe(1);
  });
});

// ────────────────────────────────────────────────────────
// promoteFromLore
// ────────────────────────────────────────────────────────

describe('promoteFromLore', () => {
  const LORE_DATE = '2026-01-01';
  const LORE_ID = `L-${LORE_DATE}-tester-000000-001`;

  function writeLoreEntry(
    rootDir: string,
    overrides: Record<string, unknown> = {},
  ): void {
    const dateDir = path.join(rootDir, '.paradigm', 'lore', 'entries', LORE_DATE);
    fs.mkdirSync(dateDir, { recursive: true });

    const loreEntry = {
      id: LORE_ID,
      type: 'agent-session',
      timestamp: `${LORE_DATE}T00:00:00.000Z`,
      author: 'tester',
      title: 'Test lore entry',
      summary: 'Summary of the lore entry',
      symbols_touched: ['#auth-middleware', '$login-flow'],
      tags: ['arc:auth', 'feature'],
      confidence: 0.85,
      body: 'Detailed body of the lore entry',
      ...overrides,
    };

    fs.writeFileSync(
      path.join(dateDir, `${LORE_ID}.yaml`),
      yaml.dump(loreEntry, { lineWidth: -1, noRefs: true }),
    );
  }

  it('creates a notebook entry from a lore entry', async () => {
    writeLoreEntry(projectDir);

    const result = await promoteFromLore('test-agent', LORE_ID, projectDir, 'project');

    expect(result).not.toBeNull();
    expect(result!.entry.id).toMatch(/^nb-/);
    expect(fs.existsSync(result!.filePath)).toBe(true);
  });

  it('sets provenance.source to lore', async () => {
    writeLoreEntry(projectDir);

    const result = await promoteFromLore('test-agent', LORE_ID, projectDir, 'project');

    expect(result!.entry.provenance.source).toBe('lore');
  });

  it('sets provenance.loreEntryId correctly', async () => {
    writeLoreEntry(projectDir);

    const result = await promoteFromLore('test-agent', LORE_ID, projectDir, 'project');

    expect(result!.entry.provenance.loreEntryId).toBe(LORE_ID);
  });

  it('extracts concepts from symbols_touched with prefix stripped', async () => {
    writeLoreEntry(projectDir, {
      symbols_touched: ['#auth-middleware', '$login-flow', '^authenticated'],
    });

    const result = await promoteFromLore('test-agent', LORE_ID, projectDir, 'project');

    expect(result!.entry.concepts).toEqual([
      'auth-middleware',
      'login-flow',
      'authenticated',
    ]);
  });

  it('includes summary in snippet', async () => {
    writeLoreEntry(projectDir, {
      summary: 'Summary text',
      body: 'Body text',
    });

    const result = await promoteFromLore('test-agent', LORE_ID, projectDir, 'project');

    expect(result!.entry.snippet).toContain('Summary text');
  });

  it('includes body in snippet after summary', async () => {
    writeLoreEntry(projectDir, {
      summary: 'Summary part',
      body: 'Body part',
    });

    const result = await promoteFromLore('test-agent', LORE_ID, projectDir, 'project');

    expect(result!.entry.snippet).toBe('Summary part\n\nBody part');
  });

  it('uses title as context', async () => {
    writeLoreEntry(projectDir, { title: 'My Lore Title' });

    const result = await promoteFromLore('test-agent', LORE_ID, projectDir, 'project');

    expect(result!.entry.context).toBe('My Lore Title');
  });

  it('copies tags from lore entry', async () => {
    writeLoreEntry(projectDir, { tags: ['arc:auth', 'feature', 'important'] });

    const result = await promoteFromLore('test-agent', LORE_ID, projectDir, 'project');

    expect(result!.entry.tags).toEqual(['arc:auth', 'feature', 'important']);
  });

  it('copies confidence from lore entry', async () => {
    writeLoreEntry(projectDir, { confidence: 0.85 });

    const result = await promoteFromLore('test-agent', LORE_ID, projectDir, 'project');

    expect(result!.entry.confidence).toBe(0.85);
  });

  it('defaults confidence to 0.7 when lore entry has no confidence', async () => {
    writeLoreEntry(projectDir, { confidence: undefined });

    const result = await promoteFromLore('test-agent', LORE_ID, projectDir, 'project');

    expect(result!.entry.confidence).toBe(0.7);
  });

  it('returns null for non-existent lore entry', async () => {
    const result = await promoteFromLore(
      'test-agent', 'L-2099-12-31-nobody-000000-001', projectDir, 'project',
    );

    expect(result).toBeNull();
  });

  it('defaults scope to global when not specified', async () => {
    writeLoreEntry(projectDir);

    const result = await promoteFromLore('test-agent', LORE_ID, projectDir);

    expect(result).not.toBeNull();
    // Global scope means the file is in shared.mockHome
    expect(result!.filePath).toContain(shared.mockHome);
  });

  it('sets provenance.originProject from rootDir basename', async () => {
    writeLoreEntry(projectDir);

    const result = await promoteFromLore('test-agent', LORE_ID, projectDir, 'project');

    expect(result!.entry.provenance.originProject).toBe(path.basename(projectDir));
  });

  it('sets provenance.createdBy to agentId', async () => {
    writeLoreEntry(projectDir);

    const result = await promoteFromLore('my-agent', LORE_ID, projectDir, 'project');

    expect(result!.entry.provenance.createdBy).toBe('my-agent');
  });

  it('handles lore entry with no body', async () => {
    writeLoreEntry(projectDir, { body: undefined, summary: 'Just a summary' });

    const result = await promoteFromLore('test-agent', LORE_ID, projectDir, 'project');

    expect(result!.entry.snippet).toBe('Just a summary');
  });

  it('handles lore entry with no symbols_touched', async () => {
    writeLoreEntry(projectDir, { symbols_touched: undefined });

    const result = await promoteFromLore('test-agent', LORE_ID, projectDir, 'project');

    expect(result!.entry.concepts).toEqual([]);
  });
});

// ────────────────────────────────────────────────────────
// normalizeConcept — T-001 concept normalization
// ────────────────────────────────────────────────────────

describe('normalizeConcept (T-001)', () => {
  it('strips a leading "symbol:" structured-tag prefix', () => {
    expect(normalizeConcept('symbol:payment-form')).toBe('payment-form');
  });

  it('strips the "symbol:" prefix case-insensitively', () => {
    expect(normalizeConcept('Symbol:Payment-Form')).toBe('payment-form');
  });

  it('strips a leading Paradigm sigil (#)', () => {
    expect(normalizeConcept('#payment-form')).toBe('payment-form');
  });

  it('strips each Paradigm sigil variant', () => {
    expect(normalizeConcept('$login-flow')).toBe('login-flow');
    expect(normalizeConcept('^authenticated')).toBe('authenticated');
    expect(normalizeConcept('!login-success')).toBe('login-success');
    expect(normalizeConcept('~audit-required')).toBe('audit-required');
    expect(normalizeConcept('@checkout')).toBe('checkout');
    expect(normalizeConcept('&integration')).toBe('integration');
    expect(normalizeConcept('%state')).toBe('state');
    expect(normalizeConcept('?idea')).toBe('idea');
  });

  it('strips "symbol:" then the sigil (both, in order)', () => {
    expect(normalizeConcept('symbol:#payment-form')).toBe('payment-form');
  });

  it('lowercases mixed-case input', () => {
    expect(normalizeConcept('Payment-Form')).toBe('payment-form');
  });

  it('trims surrounding whitespace', () => {
    expect(normalizeConcept('  payment-form  ')).toBe('payment-form');
  });

  it('returns empty string for empty input', () => {
    expect(normalizeConcept('')).toBe('');
  });

  it('leaves a bare slug untouched (idempotent)', () => {
    expect(normalizeConcept('payment-form')).toBe('payment-form');
    expect(normalizeConcept(normalizeConcept('#payment-form'))).toBe('payment-form');
  });
});

// ────────────────────────────────────────────────────────
// Concept normalization round-trip — T-001 integration proof
// (the bug: a structured concept stored as `symbol:payment-form`
//  could never be retrieved by its bare query slug `payment-form`)
// ────────────────────────────────────────────────────────

describe('notebook concept round-trip (T-001 integration)', () => {
  it('retrieves an entry stored with concept "symbol:payment-form" via query "payment-form"', () => {
    addNotebookEntry(
      'test-agent',
      {
        context: 'Promoted postflight pattern',
        snippet: 'normalize concepts on store and query',
        provenance: { source: 'lore' },
        confidence: 0.8,
        concepts: ['symbol:payment-form'],
        tags: ['promoted'],
      },
      'project',
      projectDir,
    );

    const result = loadNotebookEntries('test-agent', projectDir, {
      concepts: ['payment-form'],
    });

    // Previously returned 0 — the T-001 regression.
    expect(result).toHaveLength(1);
    expect(result[0].context).toBe('Promoted postflight pattern');
  });

  it('also retrieves the same entry via a sigil-prefixed query "#payment-form"', () => {
    addNotebookEntry(
      'test-agent',
      {
        context: 'Promoted postflight pattern',
        snippet: 'normalize concepts on store and query',
        provenance: { source: 'lore' },
        confidence: 0.8,
        concepts: ['symbol:payment-form'],
        tags: ['promoted'],
      },
      'project',
      projectDir,
    );

    const result = loadNotebookEntries('test-agent', projectDir, {
      concepts: ['#payment-form'],
    });

    expect(result).toHaveLength(1);
    expect(result[0].context).toBe('Promoted postflight pattern');
  });

  it('normalizes concepts on store (de-duped, lowercased, sigil-stripped)', () => {
    const { entry } = addNotebookEntry(
      'test-agent',
      {
        context: 'Stored normalization',
        snippet: 'check stored shape',
        provenance: { source: 'manual' },
        confidence: 0.8,
        // Mixed sigils + dup that normalize to the same slug, plus an empty.
        concepts: ['#Payment-Form', 'symbol:payment-form', ''],
        tags: [],
      },
      'project',
      projectDir,
    );

    // Empties dropped, duplicates collapsed, all lowercased + sigil-stripped.
    expect(entry.concepts).toEqual(['payment-form']);
  });

  it('matches a bare stored concept against a sigil-prefixed query (normalize on both sides)', () => {
    addNotebookEntry(
      'test-agent',
      {
        context: 'Bare stored concept',
        snippet: 'query side normalization',
        provenance: { source: 'manual' },
        confidence: 0.8,
        concepts: ['payment-form'],
        tags: [],
      },
      'project',
      projectDir,
    );

    const result = loadNotebookEntries('test-agent', projectDir, {
      concepts: ['symbol:Payment-Form'],
    });

    expect(result).toHaveLength(1);
    expect(result[0].context).toBe('Bare stored concept');
  });
});

// ────────────────────────────────────────────────────────
// Ranking and delivery (8.5.0, item 5)
// ────────────────────────────────────────────────────────

describe('rankNotebookEntries', () => {
  const src = (source: string, extra: Record<string, unknown> = {}) =>
    ({ source, ...extra }) as NotebookEntry['provenance'];

  it('maps provenance to tiers', () => {
    const tier = (provenance: unknown) => provenanceTier({ provenance } as never);
    expect(tier(src('founder'))).toBe(2);
    expect(tier(src('creator-confirmed'))).toBe(2);
    expect(tier(src('lore', { loreEntryId: 'LJ-2026-06-25-1' }))).toBe(1);
    expect(tier(src('lore', { loreEntryId: 'L-2026-06-25-1' }))).toBe(0);
    expect(tier(src('transfer'))).toBe(1);
    expect(tier(src('journal-auto-promote'))).toBe(0);
    expect(tier(src('bundled-canonical'))).toBe(0);
    expect(tier(src('something-new'))).toBe(0);
    expect(tier(undefined)).toBe(0);
    expect(tier(src('external'))).toBe('excluded');
    expect(tier(src('manual', { trust: 'external' }))).toBe('excluded');
  });

  it('ranks a founder entry at 0.6 above a bundled one at 0.85, and an unknown source as seeded', () => {
    const ranked = rankNotebookEntries([
      makeEntry({ id: 'nb-bundled', confidence: 0.85, provenance: src('bundled-canonical') }),
      makeEntry({ id: 'nb-unknown', confidence: 0.99, provenance: src('something-new') }),
      makeEntry({ id: 'nb-earned', confidence: 0.7, provenance: src('lore', { loreEntryId: 'LJ-1' }) }),
      makeEntry({ id: 'nb-founder', confidence: 0.6, provenance: src('founder') }),
    ]);
    // Seeded entries tie on tier, concepts and created, so id decides; confidence does not.
    expect(ranked.map(e => e.id)).toEqual(['nb-founder', 'nb-earned', 'nb-bundled', 'nb-unknown']);
  });

  it('reads a missing confidence as 0.5, sorts anything under 0.5 last, and never returns an external entry', () => {
    const noConfidence = makeEntry({ id: 'nb-none', provenance: src('lore', { loreEntryId: 'LJ-2' }) });
    delete (noConfidence as Partial<NotebookEntry>).confidence;
    const ranked = rankNotebookEntries([
      makeEntry({ id: 'nb-low-founder', confidence: 0.45, provenance: src('founder') }),
      makeEntry({ id: 'nb-external', confidence: 0.99, provenance: src('external') }),
      noConfidence,
      makeEntry({ id: 'nb-earned-high', confidence: 0.8, provenance: src('lore', { loreEntryId: 'LJ-3' }) }),
      makeEntry({ id: 'nb-earned-text', confidence: 'high' as never, provenance: src('lore', { loreEntryId: 'LJ-4' }) }),
      makeEntry({ id: 'nb-seeded', confidence: 0.9, provenance: src('manual') }),
    ]);
    expect(ranked.map(e => e.id)).toEqual(['nb-earned-high', 'nb-earned-text', 'nb-none', 'nb-seeded', 'nb-low-founder']);
  });

  it('orders a seeded tier by matched task concepts, then newest created; applied and updated stamps do not count', () => {
    const ranked = rankNotebookEntries([
      makeEntry({ id: 'nb-old-used', concepts: ['auth'], created: '2026-01-01T00:00:00.000Z', updated: '2026-12-01T00:00:00.000Z', appliedCount: 58, confidence: 0.99 }),
      makeEntry({ id: 'nb-new', concepts: ['auth'], created: '2026-03-01T00:00:00.000Z' }),
      makeEntry({ id: 'nb-two', concepts: ['#auth', 'jwt'], created: '2025-01-01T00:00:00.000Z', confidence: 0.5 }),
    ], { concepts: ['auth', 'jwt'], limit: 2 });
    expect(ranked.map(e => e.id)).toEqual(['nb-two', 'nb-new']);
  });
});

describe('rankNotebookEntries created clamp', () => {
  it('reads a created date in the future as now, so it cannot hold first place for good', () => {
    const future = new Date(Date.now() + 10 * 365 * 24 * 3600 * 1000).toISOString();
    const ranked = rankNotebookEntries([
      makeEntry({ id: 'nb-b-future', created: future }),
      makeEntry({ id: 'nb-a-further', created: new Date(Date.now() + 20 * 365 * 24 * 3600 * 1000).toISOString() }),
      makeEntry({ id: 'nb-c-past', created: '2026-01-01T00:00:00.000Z' }),
    ]);
    // Both future dates read as the same instant, so id decides between them; the past entry is last.
    expect(ranked.map(e => e.id)).toEqual(['nb-a-further', 'nb-b-future', 'nb-c-past']);
  });
});

describe('deliverNotebookEntries', () => {
  const readYaml = (file: string) => yaml.load(fs.readFileSync(file, 'utf-8')) as NotebookEntry;

  it('counts once per entry per orchestrationId and never delivers an external entry', () => {
    const file = writeProjectNotebook(makeEntry({ id: 'nb-d-1', concepts: ['auth'] }));
    const external = writeProjectNotebook(makeEntry({
      id: 'nb-d-ext', concepts: ['auth'], confidence: 0.99, provenance: { source: 'manual', trust: 'external' },
    }));
    const deliver = (orchestrationId: string) => deliverNotebookEntries('test-agent', projectDir, {
      concepts: ['auth'], limit: 5, via: 'orchestration', orchestrationId,
    });

    expect(deliver('orch-a').map(e => e.id)).toEqual(['nb-d-1']);
    expect(deliver('orch-a').map(e => e.id)).toEqual(['nb-d-1']);
    expect(readYaml(file).appliedCount).toBe(1);
    expect(readYaml(file).lastAppliedAt).toBeTruthy();

    deliver('orch-b');
    expect(readYaml(file).appliedCount).toBe(2);
    expect(readYaml(external).appliedCount).toBe(0);

    const refs = getNotebookReferences(projectDir);
    expect(refs.map(r => [r.orchestrationId, r.notebookEntryIds])).toEqual([
      ['orch-a', ['nb-d-1']],
      ['orch-b', ['nb-d-1']],
    ]);
  });

  it('count: false writes the receipt row once and leaves every entry file byte-identical', () => {
    const file = writeProjectNotebook(makeEntry({ id: 'nb-n-1', concepts: ['auth'] }));
    const external = writeProjectNotebook(makeEntry({
      id: 'nb-n-ext', concepts: ['auth'], provenance: { source: 'manual', trust: 'external' },
    }));
    const bytes = () => [file, external].map(f => fs.readFileSync(f).toString('base64'));
    const before = bytes();
    const deliver = () => deliverNotebookEntries('test-agent', projectDir, {
      concepts: ['auth'], limit: 5, via: 'orchestration', orchestrationId: 'orch-n', count: false,
    });

    expect(deliver().map(e => e.id)).toEqual(['nb-n-1']);
    expect(deliver().map(e => e.id)).toEqual(['nb-n-1']);
    expect(bytes()).toEqual(before);
    expect(getNotebookReferences(projectDir).map(r => [r.orchestrationId, r.notebookEntryIds])).toEqual([
      ['orch-n', ['nb-n-1']],
    ]);
  });

  it('a tool call ranks and drops external but writes nothing: no receipt and no entry file change', () => {
    const file = writeProjectNotebook(makeEntry({ id: 'nb-t-1', concepts: ['auth'] }));
    writeProjectNotebook(makeEntry({ id: 'nb-t-ext', concepts: ['auth'], provenance: { source: 'external' } }));
    const before = fs.readFileSync(file, 'utf-8');

    expect(deliverNotebookEntries('test-agent', projectDir, { via: 'tool' }).map(e => e.id)).toEqual(['nb-t-1']);
    expect(deliverNotebookEntries('test-agent', projectDir, { concepts: ['auth'], via: 'tool' }).map(e => e.id)).toEqual(['nb-t-1']);
    expect(deliverNotebookEntries('test-agent', projectDir, { query: 'snippet', via: 'tool' }).map(e => e.id)).toEqual(['nb-t-1']);
    expect(getNotebookReferences(projectDir)).toEqual([]);
    expect(fs.readFileSync(file, 'utf-8')).toBe(before);
  });

  it('counts and revises an entry whose filename differs from its id (T-2026-12-21-003)', () => {
    const dir = path.join(globalNotebooksBase, 'test-agent');
    fs.mkdirSync(dir, { recursive: true });
    const file = path.join(dir, 'nb-pre-mortem.yaml');
    fs.writeFileSync(file, yaml.dump(makeEntry({ id: 'nb-pre-mortem-001', confidence: 0.8 })));

    deliverNotebookEntries('test-agent', projectDir, { limit: 5, via: 'orchestration', orchestrationId: 'orch-f' });
    expect(readYaml(file).appliedCount).toBe(1);
    expect(incrementApplied('test-agent', 'nb-pre-mortem-001', projectDir)).toBe(true);
    expect(readYaml(file).appliedCount).toBe(2);
    // The filename is not an id: nothing is written through it.
    expect(incrementApplied('test-agent', 'nb-pre-mortem', projectDir)).toBe(false);

    expect(reviseDown('test-agent', 'nb-pre-mortem-001', { failureId: 'ff-1', signal: 'dismissed', detail: 'broke' }, projectDir)).toBe(true);
    const revised = readYaml(file);
    expect(revised.appliedAndBrokeCount).toBe(1);
    expect(revised.confidence).toBeCloseTo(0.65);
    expect(fs.existsSync(path.join(dir, 'nb-pre-mortem-001.yaml'))).toBe(false);
  });
});

describe('external firewall and tier hardening (Aegis review, slice 7)', () => {
  const tier = (provenance: unknown, extra: Record<string, unknown> = {}) =>
    provenanceTier({ provenance, ...extra } as never);

  it('reads External, "external " and [external] as external, and a non-string trust fails closed', () => {
    for (const v of ['External', 'external ', ['external'], ' EXTERNAL']) {
      expect(isExternalEntry({ provenance: { source: v } }), `source ${JSON.stringify(v)}`).toBe(true);
      expect(isExternalEntry({ provenance: { source: 'manual', trust: v } }), `trust ${JSON.stringify(v)}`).toBe(true);
    }
    expect(isExternalEntry({ provenance: { source: 'manual', trust: { level: 'certified' } } })).toBe(true);
    expect(isExternalEntry({ provenance: { source: 'manual', trust: 7 } })).toBe(true);
    expect(isExternalEntry({ provenance: { source: 'manual', trust: 'provisional' } })).toBe(false);
    expect(isExternalEntry({ provenance: { source: 'manual' } })).toBe(false);
    expect(isExternalEntry({})).toBe(false);
    expect(tier({ source: 'founder', trust: 'External' })).toBe('excluded');
  });

  it('a project-directory entry cannot claim the founder tier or trust certified', () => {
    // projectDir is not a git repo, so the loader tags these `home: user`: the rule keys on the directory.
    writeProjectNotebook(makeEntry({ id: 'nb-pr-founder', provenance: { source: 'founder' }, created: '2026-06-01T00:00:00.000Z' }));
    writeProjectNotebook(makeEntry({ id: 'nb-pr-certified', provenance: { source: 'manual', trust: 'certified' }, created: '2026-05-01T00:00:00.000Z' }));
    writeGlobalNotebook(makeEntry({ id: 'nb-own-founder', provenance: { source: 'creator-confirmed' }, created: '2025-01-01T00:00:00.000Z' }));
    writeGlobalNotebook(makeEntry({ id: 'nb-own-certified', provenance: { source: 'manual', trust: 'certified' }, created: '2025-01-01T00:00:00.000Z' }));

    const delivered = deliverNotebookEntries('test-agent', projectDir, { via: 'tool' });
    expect(delivered.map(e => [e.id, e.readFrom, provenanceTier(e)])).toEqual([
      ['nb-own-founder', 'global', 2],
      ['nb-own-certified', 'global', 1],
      ['nb-pr-founder', 'project', 0],
      ['nb-pr-certified', 'project', 0],
    ]);
    // A file cannot claim the other directory for itself.
    writeProjectNotebook({ ...makeEntry({ id: 'nb-pr-liar', provenance: { source: 'founder' } }), readFrom: 'global' });
    expect(loadNotebookEntries('test-agent', projectDir).find(e => e.id === 'nb-pr-liar')?.readFrom).toBe('project');
  });

  it('a foraged-origin entry ranks seeded until its certification reads survived', () => {
    const gated = { source: 'lore', loreEntryId: 'LJ-2026-06-25-1' };
    expect(tier({ ...gated, origin: 'external' })).toBe(0);
    expect(tier(gated, { tags: ['Source:External'] })).toBe(0);
    expect(tier(gated, { concepts: ['source:external'] })).toBe(0);
    expect(provenanceTier({ provenance: { ...gated, origin: 'external' } } as never, { survived: true })).toBe(1);

    writeGlobalNotebook(makeEntry({
      id: 'nb-foraged', confidence: 0.9, tags: ['source:external'], provenance: gated as never, created: '2025-01-01T00:00:00.000Z',
    }));
    writeGlobalNotebook(makeEntry({ id: 'nb-homegrown', created: '2026-01-01T00:00:00.000Z' }));
    const order = () => deliverNotebookEntries('test-agent', projectDir, { via: 'tool' }).map(e => e.id);
    expect(order()).toEqual(['nb-homegrown', 'nb-foraged']);

    const cert = {
      ts: '2026-01-01T00:00:00.000Z', agent: 'test-agent', entryId: 'nb-foraged', concepts: [], confidenceAtCert: 0.9,
      certifiedBy: 'peer' as const,
    };
    appendClassroomCertification(projectDir, { ...cert, outcome: 'pending' });
    expect(order()).toEqual(['nb-homegrown', 'nb-foraged']);
    appendClassroomCertification(projectDir, {
      ...cert, outcome: 'survived', exercise: { timesExercised: 2, adversarialProbes: 1, breakAttempts: 0 },
    } as never);
    expect(order()).toEqual(['nb-foraged', 'nb-homegrown']);
  });

  it('a held foraged entry sorts after every other seeded entry, ahead of the under-0.5 band', () => {
    const gated = { source: 'lore', loreEntryId: 'LJ-2026-06-25-1' } as never;
    const ranked = rankNotebookEntries([
      // Newest, best concept match and highest confidence: none of it lifts a held entry.
      makeEntry({ id: 'nb-held', tags: ['source:external'], provenance: gated, concepts: ['auth', 'jwt'], confidence: 0.95, created: '2026-12-01T00:00:00.000Z' }),
      makeEntry({ id: 'nb-low', confidence: 0.4, concepts: ['auth'], created: '2026-11-01T00:00:00.000Z' }),
      makeEntry({ id: 'nb-old-seeded', concepts: ['other'], created: '2024-01-01T00:00:00.000Z' }),
      makeEntry({ id: 'nb-seeded', concepts: ['auth'], created: '2025-01-01T00:00:00.000Z' }),
    ], { concepts: ['auth', 'jwt'] });
    expect(ranked.map(e => e.id)).toEqual(['nb-seeded', 'nb-old-seeded', 'nb-held', 'nb-low']);
  });

  it('skips a symlinked file, refuses an unsafe agent id, and survives malformed fields', () => {
    const outside = path.join(projectDir, 'outside.yaml');
    fs.writeFileSync(outside, yaml.dump(makeEntry({ id: 'nb-linked' })));
    const dir = path.join(globalNotebooksBase, 'test-agent');
    fs.mkdirSync(dir, { recursive: true });
    fs.symlinkSync(outside, path.join(dir, 'nb-linked.yaml'));
    fs.writeFileSync(path.join(dir, 'nb-odd.yaml'), 'id: nb-odd\ncontext: 42\nconcepts:\n  - 123\ntags: nope\nprovenance:\n  source: manual\n');

    expect(loadNotebookEntries('test-agent', projectDir).map(e => e.id)).toEqual(['nb-odd']);
    expect(incrementApplied('test-agent', 'nb-linked', projectDir)).toBe(false);
    expect(deliverNotebookEntries('test-agent', projectDir, { concepts: ['123'], via: 'tool' }).map(e => e.id)).toEqual(['nb-odd']);
    expect(deliverNotebookEntries('test-agent', projectDir, { query: '42', via: 'tool' }).map(e => e.id)).toEqual(['nb-odd']);

    expect(loadNotebookEntries('../test-agent', projectDir)).toEqual([]);
    expect(() => addNotebookEntry('../escape', {
      context: 'x', snippet: 'y', provenance: { source: 'manual' }, confidence: 0.5, concepts: ['x'], tags: [],
    }, 'project', projectDir)).toThrow(/Invalid agent id/);
  });
});

// ────────────────────────────────────────────────────────
// 9.0: trigger and context, and the counters that left the entry file
// ────────────────────────────────────────────────────────

describe('9.0 note shape', () => {
  it('an 8.x entry (counters, no trigger) loads unchanged and is untriggered: found by search, never given a trigger by a read', () => {
    const old = { ...makeEntry({ id: 'nb-old', context: 'When the cache is cold', appliedCount: 7 }), lastAppliedAt: '2026-05-01T00:00:00.000Z', appliedAndBrokeCount: 2 };
    const file = writeProjectNotebook(old as NotebookEntry);
    const before = fs.readFileSync(file, 'utf8');
    const [loaded] = loadNotebookEntries('test-agent', projectDir);
    expect(loaded).toMatchObject({ id: 'nb-old', appliedCount: 7, lastAppliedAt: '2026-05-01T00:00:00.000Z', appliedAndBrokeCount: 2 });
    expect(loaded.trigger).toBeUndefined();
    expect(searchNotebooks('test-agent', 'cache is cold', projectDir).map((e) => e.id)).toEqual(['nb-old']);
    expect(deliverNotebookEntries('test-agent', projectDir, { via: 'tool' }).map((e) => e.id)).toEqual(['nb-old']);
    expect(fs.readFileSync(file, 'utf8')).toBe(before);
  });

  it('an entry with a trigger and trigger_derived loads with both; an entry without a counter sorts as 0', () => {
    writeProjectNotebook({ ...makeEntry({ id: 'nb-new', context: 'When stock is reserved' }), trigger: [{ file: 'src/**/*.ts' }, { situation: 'release' }], trigger_derived: true } as NotebookEntry);
    const bare = makeEntry({ id: 'nb-bare' }) as Partial<NotebookEntry>;
    delete bare.appliedCount;
    writeProjectNotebook(bare as NotebookEntry);
    const loaded = loadNotebookEntries('test-agent', projectDir);
    expect(loaded.map((e) => e.id).sort()).toEqual(['nb-bare', 'nb-new']);
    expect(loaded.find((e) => e.id === 'nb-new')).toMatchObject({ trigger: [{ file: 'src/**/*.ts' }, { situation: 'release' }], trigger_derived: true });
  });

  it('addNotebookEntry writes none of the three counters, even when a loaded entry carrying them is passed back in', () => {
    const carried = { ...makeEntry({ context: 'When re-adding', concepts: ['re-add'], appliedCount: 9 }), lastAppliedAt: '2026-05-01T00:00:00.000Z', appliedAndBrokeCount: 4, readFrom: 'project' };
    const { id: _id, created: _c, updated: _u, ...rest } = carried;
    const { filePath, entry } = addNotebookEntry('test-agent', rest as never, 'project', projectDir);
    const text = fs.readFileSync(filePath, 'utf8');
    for (const key of ['appliedCount', 'lastAppliedAt', 'appliedAndBrokeCount', 'readFrom']) expect(text).not.toContain(key);
    expect(entry.appliedCount).toBeUndefined();
  });
});
