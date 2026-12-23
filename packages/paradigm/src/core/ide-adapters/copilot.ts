/**
 * GitHub Copilot IDE Adapter
 * Generates .github/copilot-instructions.md and .github/instructions/*.instructions.md
 *
 * 9.0 (docs/specs/paradigm-9.md H4): copilot-instructions.md is read in every
 * session, so it holds the shared always-loaded text (base.ts) and nothing
 * else. The instruction files are scoped by `applyTo` and load only for
 * matching files. The files 8.x wrote and 9.0 does not are in RETIRED_FILES;
 * sync deletes them.
 */

import * as fs from 'fs';
import * as path from 'path';
import type { IDEAdapter, ParadigmFiles, GeneratedFile } from './types.js';
import { generateAlwaysLoaded, generateConventions, generateCommitConvention } from './base.js';
import { PURPOSE_RULE_BODY } from './cursor.js';

/**
 * Generate YAML frontmatter for .instructions.md files
 */
function frontmatter(applyTo?: string, excludeAgent?: string): string {
  if (!applyTo && !excludeAgent) {
    return '';
  }
  
  const lines = ['---'];
  
  if (applyTo) {
    lines.push(`applyTo: "${applyTo}"`);
  }
  
  if (excludeAgent) {
    lines.push(`excludeAgent: "${excludeAgent}"`);
  }
  
  lines.push('---', '');
  return lines.join('\n');
}

export class CopilotAdapter implements IDEAdapter {
  readonly name = 'copilot';
  readonly displayName = 'GitHub Copilot';
  readonly outputPath = '.github/instructions';
  readonly multiFile = true;

  /**
   * Instruction files 8.x generated and 9.0 does not. Each was rewritten whole
   * on every sync, so none holds a person's text; sync deletes them.
   */
  static readonly RETIRED_FILES: readonly string[] = [
    'paradigm-symbols.instructions.md',
    'paradigm-logging.instructions.md',
    'paradigm-commands.instructions.md',
    'paradigm-agent-hints.instructions.md',
  ];

  /** Deleted by sync when this run did not generate them: the retired files, and the conventions file of a project with no conventions. */
  readonly removableFiles: readonly string[] = [...CopilotAdapter.RETIRED_FILES, 'paradigm-conventions.instructions.md'];

  detect(rootDir: string): boolean {
    // Check for existing copilot instructions (modern)
    if (fs.existsSync(path.join(rootDir, '.github', 'instructions'))) {
      return true;
    }
    
    // Check for existing copilot instructions (legacy)
    if (fs.existsSync(path.join(rootDir, '.github', 'copilot-instructions.md'))) {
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
   * Generate copilot-instructions.md (always applies) and the scoped instruction files
   */
  generateFiles(files: ParadigmFiles): GeneratedFile[] {
    const { config } = files;
    const generatedFiles: GeneratedFile[] = [];

    // 1. Always applies: the shared always-loaded text
    generatedFiles.push({
      path: '../copilot-instructions.md', // Goes to .github/copilot-instructions.md
      content: generateAlwaysLoaded(files, {
        title: (name) => `# Copilot Instructions for ${name}`,
        syncCommand: 'paradigm sync copilot',
      }),
      managed: true, // people edit this one: #managed-region
    });

    // 2. Purpose files
    generatedFiles.push({
      path: 'paradigm-purpose.instructions.md',
      content: frontmatter('**/.purpose') + PURPOSE_RULE_BODY,
    });

    // 3. Portal
    generatedFiles.push({
      path: 'paradigm-portal.instructions.md',
      content: this.generatePortalInstructions(),
    });

    // 4. The project's own conventions, only where the project set any
    const conventions = generateConventions(config);
    if (conventions) {
      generatedFiles.push({
        path: 'paradigm-conventions.instructions.md',
        content: frontmatter('**/*.ts,**/*.tsx,**/*.js,**/*.jsx') + `# Paradigm Conventions\n\n${conventions}\n`,
      });
    }

    // 5. Commit form
    generatedFiles.push({
      path: 'paradigm-commits.instructions.md',
      content: `# Paradigm Commit Conventions\n\n${generateCommitConvention()}\n`,
    });

    return generatedFiles;
  }

  /**
   * Portal instructions
   */
  private generatePortalInstructions(): string {
    return frontmatter('**/portal.yaml') +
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

}

export const copilotAdapter = new CopilotAdapter();
