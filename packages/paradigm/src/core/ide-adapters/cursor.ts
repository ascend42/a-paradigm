/**
 * Cursor IDE Adapter
 * Generates .cursor/rules/*.mdc files (modern format)
 *
 * 9.0 (docs/specs/paradigm-9.md H4): one rule loads in every session,
 * paradigm-core.mdc, holding the shared always-loaded text (base.ts), plus
 * paradigm-warpline.mdc where the project uses Warpline. Together they stay
 * within ALWAYS_LOADED_MAX_CHARS. The other rule files load only when a
 * matching file is open (globs) or when the agent asks for them by
 * description: Cursor's own delivery at the moment it matters. The rule files
 * 8.x wrote and 9.0 does not are in RETIRED_RULES; sync deletes them.
 */

import * as fs from 'fs';
import * as path from 'path';
import type { IDEAdapter, ParadigmFiles, GeneratedFile, McpConfig } from './types.js';
import { generateAlwaysLoaded, generateConventions, generateCommitConvention } from './base.js';
import { WARPLINE_BLOCK_TEXT } from './types.js';

/**
 * Generate YAML frontmatter for .mdc files
 */
function frontmatter(description: string, options: { globs?: string; alwaysApply?: boolean } = {}): string {
  // A plain YAML scalar holding ': ' does not parse, and a rule whose frontmatter does not parse is not
  // seen as alwaysApply by anything that reads it (8.x wrote 'Version control: Warpline' this way).
  if (description.includes(': ')) throw new Error(`cursor rule description must not contain ': ' (${description})`);
  const lines = ['---', `description: ${description}`];
  
  if (options.globs) {
    lines.push(`globs: ${options.globs}`);
  }
  
  if (options.alwaysApply !== undefined) {
    lines.push(`alwaysApply: ${options.alwaysApply}`);
  }
  
  lines.push('---', '');
  return lines.join('\n');
}

/** What a `.purpose` rule file says, shared with the Copilot adapter so the two cannot drift. */
export const PURPOSE_RULE_BODY = `# Purpose Files

A \`.purpose\` file is the ledger for its directory. Paradigm derives owners, importers and obligations from the code and from these files. Write here only what cannot be derived.

\`\`\`yaml
description: What this directory is for
components:
  component-name:
    description: What it does now, in present tense
    path: file-or-folder          # what the component owns
    traps:
      - 'A quoted rule another file must respect.'
    checks:
      - 'the command that proves the trap holds'
    situations:
      - id: kebab-case-id
        when: A real case, in one sentence.
        expect:
          - { medium: record, text: What must then be true. }
        source: assumed             # confirmed | real-case | assumed
\`\`\`

- A reason, a trap or a situation belongs here. A description that restates the code does not.
- A trap is delivered to whoever next reads or changes the files it covers; a description is not.
- An agent writes \`source: assumed\`. A \`ref\` to a real task or incident makes it \`real-case\`.
- Reference other items by prefix: \`#component\`, \`$flow\`, \`^gate\`, \`!signal\`, \`~aspect\`.
`;

export class CursorAdapter implements IDEAdapter {
  readonly name = 'cursor';
  readonly displayName = 'Cursor';
  readonly outputPath = '.cursor/rules';
  readonly multiFile = true;

  /** Rule file written only when Warpline is detected (T-2026-11-12-001). */
  static readonly WARPLINE_RULE = 'paradigm-warpline.mdc';

  /**
   * Rule files 8.x generated and 9.0 does not. Each was rewritten whole on
   * every sync, so none holds a person's text; sync deletes them
   * (index.ts removeRetiredRuleFiles). Five of them were alwaysApply and
   * would otherwise stay loaded in every session.
   */
  static readonly RETIRED_RULES: readonly string[] = [
    'paradigm-workflow.mdc',
    'paradigm-symbols.mdc',
    'paradigm-logging.mdc',
    'paradigm-commands.mdc',
    'paradigm-agent-hints.mdc',
    'paradigm-navigator.mdc',
    'paradigm-context.mdc',
    'paradigm-orchestration.mdc',
    'paradigm-flows.mdc',
    'paradigm-practices.mdc',
  ];

  /** Deleted by sync when this run did not generate them: the retired rules, and the conventions rule of a project with no conventions. */
  readonly removableFiles: readonly string[] = [...CursorAdapter.RETIRED_RULES, 'paradigm-conventions.mdc'];

  detect(rootDir: string): boolean {
    // Check for .cursor directory (Cursor workspace)
    if (fs.existsSync(path.join(rootDir, '.cursor'))) {
      return true;
    }
    
    // Check for existing .cursorrules file (legacy)
    if (fs.existsSync(path.join(rootDir, '.cursorrules'))) {
      return true;
    }
    
    // Check for .vscode (VS Code family, Cursor is based on it)
    if (fs.existsSync(path.join(rootDir, '.vscode'))) {
      return true;
    }
    
    return false;
  }

  /**
   * Generate single file content (legacy fallback)
   */
  generate(files: ParadigmFiles): string {
    // For backwards compatibility, return combined content
    const generatedFiles = this.generateFiles(files);
    return generatedFiles.map(f => `# ${f.path}\n\n${f.content}`).join('\n\n---\n\n');
  }

  /**
   * Generate the .mdc files: one always-apply rule, then rules scoped by glob
   * or requested by description.
   */
  generateFiles(files: ParadigmFiles, _rootDir?: string): GeneratedFile[] {
    const { config } = files;
    const generatedFiles: GeneratedFile[] = [];

    // 1. Core (always apply): the shared always-loaded text. The Warpline
    // block is a rule file of its own here, so it is left out of this one.
    generatedFiles.push({
      path: 'paradigm-core.mdc',
      content:
        frontmatter('Paradigm core - symbols, briefs and receipts, where to look things up', { alwaysApply: true }) +
        generateAlwaysLoaded(files, {
          title: (name) => `# Paradigm - ${name}`,
          syncCommand: 'paradigm sync cursor',
          warpline: false,
        }),
    });

    // 2. Purpose files (when a .purpose is open)
    generatedFiles.push({
      path: 'paradigm-purpose.mdc',
      content: frontmatter('Purpose file conventions - what to write in a .purpose file', {
        globs: '**/.purpose',
        alwaysApply: false,
      }) + PURPOSE_RULE_BODY,
    });

    // 3. Portal (when portal.yaml is open)
    generatedFiles.push({
      path: 'paradigm-portal.mdc',
      content: this.generatePortalMdc(),
    });

    // 4. The project's own conventions (when source is open), only where the project set any
    const conventions = generateConventions(config);
    if (conventions) {
      generatedFiles.push({
        path: 'paradigm-conventions.mdc',
        content: frontmatter('Project conventions from .paradigm/config.yaml', {
          globs: '**/*.{ts,tsx,js,jsx}',
          alwaysApply: false,
        }) + conventions,
      });
    }

    // 5. Commit form (requested by description)
    generatedFiles.push({
      path: 'paradigm-commits.mdc',
      content:
        frontmatter('Paradigm commit conventions with the Symbols trailer - apply when creating git commits.') +
        generateCommitConvention(),
    });

    // 6. Warpline (always apply) — only when the project is versioned by
    // Warpline (T-2026-11-12-001). syncToIDE deletes a stale copy otherwise.
    if (files.warpline) {
      generatedFiles.push({
        path: CursorAdapter.WARPLINE_RULE,
        content: frontmatter('Version control with Warpline - start with warpline orient', { alwaysApply: true }) +
          `${WARPLINE_BLOCK_TEXT[files.warpline.mode]}\n`,
      });
    }

    return generatedFiles;
  }

  /**
   * Portal rules
   */
  private generatePortalMdc(): string {
    return frontmatter('Portal (gate) configuration rules', {
      globs: '**/portal.yaml',
      alwaysApply: false,
    }) +
      `# Portal Configuration

Portal files (\`portal.yaml\`) define authorization topology.

## Format

\`\`\`yaml
version: "1.0"

gates:
  gate-name:
    description: What this gate protects
    locks:
      - id: lock-id
        description: Requirement description
        keys:
          - expression: "user.authenticated"
            description: User must be logged in
    prizes:
      - id: prize-id
        oneTime: true
        metadata:
          event: "gate_passed"

flows:
  flow-name:
    description: User journey
    gates: [gate1, gate2, gate3]
\`\`\`

## Portal Validation

Use the Portal Validator for authorization checks:

\`\`\`typescript
import { portal } from '@a-company/portal-sdk/validator';

const gate = portal.check('^gate-name')
  .requires('requirement description')
  .context({ userId, role });

if (!condition) {
  gate.deny('Reason for denial');
  return redirect('/unauthorized');
}

gate.allow('Access granted');
\`\`\`
`;
  }

  /**
   * Generate MCP configuration for Cursor
   */
  generateMcpConfig(_rootDir: string): McpConfig {
    // Cursor's ${VAR} expansion in mcp env values is NOT confirmed. Neither env
    // form is safe without it: an unexpanded literal `${PATH}` would DESTROY the
    // PATH (append form), and a static absolute list would REPLACE the inherited
    // PATH (regressing nvm/Volta users). So Cursor keeps the bare command — no
    // env — until its expansion is verified (follow-up task). Only Claude Code
    // (confirmed to expand ${VAR}) gets the safe append-form PATH augmentation.
    //
    // .cursor/mcp.json is committed and shared: NEVER an absolute cwd (it names
    // this machine's folder and breaks every other clone). Cursor's spawn cwd for
    // stdio servers is not reliably the workspace, so the root comes from
    // PARADIGM_PROJECT_DIR = ${workspaceFolder} (Cursor's documented config
    // interpolation). This touches no PATH: if a Cursor build leaves it
    // unexpanded, the server ignores the literal and walks up from its cwd.
    return {
      mcpServers: {
        paradigm: {
          command: 'paradigm-mcp',
          args: ['.'],
          env: { ...CURSOR_PROJECT_ENV },
        },
      },
    };
  }
}

/** Cursor's project MCP env: the workspace root via Cursor's own interpolation (no absolute path in the file). */
export const CURSOR_PROJECT_ENV: Readonly<Record<string, string>> = Object.freeze({ PARADIGM_PROJECT_DIR: '${workspaceFolder}' });

export const cursorAdapter = new CursorAdapter();
