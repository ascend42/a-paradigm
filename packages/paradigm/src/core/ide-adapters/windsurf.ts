/**
 * Windsurf IDE Adapter
 * Generates .windsurfrules files
 */

import * as fs from 'fs';
import * as path from 'path';
import type { IDEAdapter, ParadigmFiles } from './types.js';
import { generateAlwaysLoaded } from './base.js';

export class WindsurfAdapter implements IDEAdapter {
  readonly name = 'windsurf';
  readonly displayName = 'Windsurf';
  readonly outputPath = '.windsurfrules';

  detect(rootDir: string): boolean {
    // Check for existing windsurf rules
    if (fs.existsSync(path.join(rootDir, '.windsurfrules'))) {
      return true;
    }
    
    // Check for windsurf-specific markers
    if (fs.existsSync(path.join(rootDir, '.windsurf'))) {
      return true;
    }
    
    return false;
  }

  /** .windsurfrules is read whole in every session: the always-loaded text and nothing else (base.ts). */
  generate(files: ParadigmFiles): string {
    return generateAlwaysLoaded(files, { title: (name) => `# ${name} - Paradigm Context` });
  }
}

export const windsurfAdapter = new WindsurfAdapter();
