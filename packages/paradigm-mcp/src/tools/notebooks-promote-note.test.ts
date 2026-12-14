/**
 * paradigm_notebook_promote's scope note names a command that exists.
 *
 * The note used to tell users to run `nevr notebook audit`, a CLI that never
 * shipped (nevr.land support was removed in 8.0.2). It now points at
 * `paradigm notebook show <id>` and the entry file's scope field.
 */

import { describe, it, expect, afterAll, vi } from 'vitest';
import * as fs from 'fs';
import * as path from 'path';
import * as os from 'os';
import * as yaml from 'js-yaml';

const shared = vi.hoisted(() => {
  /* eslint-disable @typescript-eslint/no-require-imports */
  const nodeFs = require('fs') as typeof import('fs');
  const nodePath = require('path') as typeof import('path');
  const nodeOs = require('os') as typeof import('os');
  /* eslint-enable @typescript-eslint/no-require-imports */
  const mockHome = nodeFs.mkdtempSync(nodePath.join(nodeOs.tmpdir(), 'nb-promote-home-'));
  return { mockHome };
});

vi.mock('os', async (importOriginal) => {
  const actual = await importOriginal<typeof import('os')>();
  return { ...actual, homedir: () => shared.mockHome };
});

import { handleNotebookTool } from './notebooks.js';
import type { ProjectContext } from '../utils/index-loader.js';

const LORE_DATE = '2026-01-01';
const LORE_ID = `L-${LORE_DATE}-tester-000000-001`;

const projectDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nb-promote-project-'));

afterAll(() => {
  fs.rmSync(projectDir, { recursive: true, force: true });
  fs.rmSync(shared.mockHome, { recursive: true, force: true });
});

describe('paradigm_notebook_promote scope note', () => {
  it('points at paradigm notebook show, not the nonexistent nevr CLI', async () => {
    const dateDir = path.join(projectDir, '.paradigm', 'lore', 'entries', LORE_DATE);
    fs.mkdirSync(dateDir, { recursive: true });
    fs.writeFileSync(
      path.join(dateDir, `${LORE_ID}.yaml`),
      yaml.dump({
        id: LORE_ID,
        type: 'agent-session',
        timestamp: `${LORE_DATE}T00:00:00.000Z`,
        author: 'tester',
        title: 'Auth middleware fix',
        summary: 'Fixed #auth-middleware ordering',
        symbols_touched: ['#auth-middleware'],
        tags: ['feature'],
        confidence: 0.85,
      }),
    );

    const ctx = { rootDir: projectDir } as unknown as ProjectContext;
    const res = await handleNotebookTool(
      'paradigm_notebook_promote',
      { agentId: 'tester', loreEntryId: LORE_ID, scope: 'project' },
      ctx,
    );
    expect(res.handled).toBe(true);
    const body = JSON.parse(res.text) as { id: string; note?: string; filePath: string };
    expect(body.note).toBeDefined();
    expect(body.note).not.toMatch(/nevr/);
    expect(body.note).toContain(`paradigm notebook show ${body.id}`);
    expect(body.note).toContain(body.filePath);
  });
});
