/**
 * Project Type Detection & Agent Roster Suggestions
 *
 * Detects project type from file signatures and suggests
 * an agent roster appropriate for that type.
 */

import * as fs from 'fs';
import * as path from 'path';
import { DEFAULT_ROSTER } from '../../../paradigm-mcp/src/utils/roster.js';
// glob/raw, never 'glob': the package root is a prebuilt bundle with its own frozen minimatch npm audit can't see (#audit-shipped)
import { Glob } from 'glob/raw';

export type ProjectType =
  | 'saas-web-app'
  | 'web-app'
  | 'backend-api'
  | 'ios-app'
  | 'macos-app'
  | 'flutter-app'
  | 'game'
  | 'rust-project'
  | 'python-project'
  | 'generic';

/**
 * Detect project type from file system signatures.
 */
export function detectProjectType(cwd: string): ProjectType {
  const exists = (p: string) => {
    // Support glob patterns
    if (p.includes('*')) {
      try {
        const matches = new Glob(p, { cwd, nodir: true }).walkSync();
        return matches.length > 0;
      } catch { return false; }
    }
    return fs.existsSync(path.join(cwd, p));
  };

  // Game engines
  if (exists('project.godot') || exists('Assets/ProjectSettings')) return 'game';

  // Apple native
  if (exists('Package.swift') && !exists('package.json')) {
    return exists('Sources/*/App') || exists('**/AppDelegate.swift') ? 'macos-app' : 'ios-app';
  }

  // Flutter / Dart
  if (exists('pubspec.yaml')) return 'flutter-app';

  // Web apps with Supabase = SaaS
  if (exists('supabase') && (exists('next.config.*') || exists('vite.config.*'))) return 'saas-web-app';

  // Web apps
  if (exists('next.config.*') || exists('vite.config.*') || exists('nuxt.config.*')) return 'web-app';

  // Backend / API
  if (exists('Dockerfile') || exists('prisma') || exists('drizzle.config.*')) return 'backend-api';

  // Rust
  if (exists('Cargo.toml')) return 'rust-project';

  // Python
  if (exists('pyproject.toml') || exists('setup.py') || exists('requirements.txt')) return 'python-project';

  return 'generic';
}

/**
 * Bench agents a project of each type may want to activate (`paradigm agent
 * activate <id>`). None of them is put on a roster: they are a suggestion
 * printed once, and each is handed nothing until a person activates it.
 * (Until 9.0 these lists WERE the roster `paradigm shift` wrote: 10 to 26
 * agents a project, when 94% of delegations went to seven types.)
 */
export const BENCH_SUGGESTIONS: Record<ProjectType, string[]> = {
  'saas-web-app': ['advocate', 'compliance', 'documentor', 'copywriter', 'performance', 'devops', 'dba', 'e2e', 'dx', 'seo', 'pm', 'product', 'sales', 'legal', 'a11y', 'qa', 'debugger', 'release', 'narrator', 'analyst'],
  'web-app': ['advocate', 'compliance', 'documentor', 'copywriter', 'performance', 'devops', 'e2e', 'seo', 'a11y', 'qa', 'debugger'],
  'backend-api': ['advocate', 'compliance', 'documentor', 'devops', 'dba', 'performance', 'dx', 'qa', 'debugger', 'release', 'analyst'],
  'ios-app': ['advocate', 'compliance', 'documentor', 'mobile', 'performance', 'a11y', 'qa', 'debugger'],
  'macos-app': ['advocate', 'compliance', 'documentor', 'performance', 'qa', 'debugger'],
  'flutter-app': ['advocate', 'compliance', 'documentor', 'mobile', 'performance', 'a11y', 'debugger'],
  'game': ['advocate', 'compliance', 'documentor', 'gamedev', '3d', 'audio', 'performance', 'debugger'],
  'rust-project': ['advocate', 'compliance', 'documentor', 'performance', 'debugger', 'qa'],
  'python-project': ['advocate', 'compliance', 'documentor', 'performance', 'debugger', 'qa', 'analyst'],
  'generic': ['advocate', 'compliance', 'documentor', 'debugger', 'qa'],
};

/**
 * The roster `paradigm shift` and `paradigm agent roster init` write, for every
 * project type: the default roster (#default-roster), the one list in
 * paradigm-mcp utils/roster.ts.
 */
export const ROSTER_SUGGESTIONS: Record<ProjectType, string[]> = Object.fromEntries(
  (Object.keys(BENCH_SUGGESTIONS) as ProjectType[]).map((type) => [type, [...DEFAULT_ROSTER]]),
) as Record<ProjectType, string[]>;
