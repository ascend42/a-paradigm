/**
 * AGENTS.md Adapter
 * Generates AGENTS.md — the universal AI agent instruction file
 * (Cross-IDE standard backed by Google, OpenAI, Cursor, and others)
 *
 * AGENTS.md is a pure-markdown file at repo root. Unlike IDE-specific adapters,
 * it has no MCP configuration or nested contexts — just instructions.
 */

import * as fs from 'fs';
import * as path from 'path';
import type { IDEAdapter, ParadigmFiles } from './types.js';
import { generateAlwaysLoaded } from './base.js';

export class AgentsAdapter implements IDEAdapter {
  readonly name = 'agents';
  readonly displayName = 'AGENTS.md';
  readonly outputPath = 'AGENTS.md';
  readonly multiFile = false;

  detect(rootDir: string): boolean {
    return fs.existsSync(path.join(rootDir, 'AGENTS.md'));
  }

  /** AGENTS.md is read whole in every session: the always-loaded text and nothing else (base.ts). */
  generate(files: ParadigmFiles): string {
    return generateAlwaysLoaded(files, {
      title: (name) => `# ${name} - AI Agent Instructions`,
      syncCommand: 'paradigm sync agents',
    });
  }
}

export const agentsAdapter = new AgentsAdapter();
