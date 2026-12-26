/**
 * paradigm migrate — ordered migration registry
 *
 * Each migration is a self-contained plain object with check() and apply().
 * Order matters: earlier migrations may be prerequisites for later ones.
 */

import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import * as yaml from 'js-yaml';
import { createHash } from 'node:crypto';
import type { MigrationContext, MigrationStep } from './types.js';
import { backupFile, contextFor, getTemplatesDir } from './detector.js';
import { v9Steps } from './v9-steps.js';
import { legacyPermissionNames } from './permission-names.js';
import { DESCRIPTION_OVER_SIZE, WORK_MAP_WORKLIST, descriptionOverSizeItems, workMapWorklistItems } from '../../../../paradigm-mcp/src/utils/migrate-state.js';
import { briefIndexDir } from '../../../../paradigm-mcp/src/utils/brief-index.js';
import { noteIndexDir } from '../../../../paradigm-mcp/src/utils/note-index.js';
import { pluginProvidesHooks } from '../doctor/hook-health.js';
import { removeStateFile, safeCopyFile, safeMkdirAt, safeRename, writeStateFile } from '../../../../paradigm-mcp/src/utils/safe-write.js';

// ─── Helpers ────────────────────────────────────────────────────────

function dirExists(rootDir: string, ...segments: string[]): boolean {
  return fs.existsSync(path.join(rootDir, ...segments));
}

function ensureDir(rootDir: string, ...segments: string[]): void {
  safeMkdirAt(path.join(rootDir, ...segments), { root: rootDir });
}

function readConfig(rootDir: string): Record<string, unknown> | null {
  const p = path.join(rootDir, '.paradigm', 'config.yaml');
  if (!fs.existsSync(p)) return null;
  try {
    return yaml.load(fs.readFileSync(p, 'utf8')) as Record<string, unknown>;
  } catch {
    return null;
  }
}

function readConfigRaw(rootDir: string): string | null {
  const p = path.join(rootDir, '.paradigm', 'config.yaml');
  if (!fs.existsSync(p)) return null;
  return fs.readFileSync(p, 'utf8');
}

function writeConfigRaw(rootDir: string, content: string): void {
  writeStateFile(path.join(rootDir, '.paradigm', 'config.yaml'), content, { root: rootDir });
}

function findUnmigratedAssessments(assessDir: string): boolean {
  try {
    const walk = (dir: string): boolean => {
      const entries = fs.readdirSync(dir, { withFileTypes: true });
      for (const entry of entries) {
        if (entry.isDirectory()) {
          if (walk(path.join(dir, entry.name))) return true;
        } else if (entry.name.endsWith('.yaml') && !entry.name.endsWith('.migrated')) {
          // index.yaml and arc.yaml are metadata, not entries
          if (entry.name !== 'index.yaml' && entry.name !== 'arc.yaml') return true;
        }
      }
      return false;
    };
    return walk(assessDir);
  } catch {
    return false;
  }
}

function configHasField(config: Record<string, unknown>, field: string): boolean {
  // Check both kebab-case and snake_case
  return field in config
    || field.replace(/-/g, '_') in config
    || field.replace(/_/g, '-') in config;
}

// ─── Pre-3.0 (legacy, ported from upgrade.ts) ──────────────────────

const legacyFileToDirectory: MigrationStep = {
  id: 'legacy-file-to-directory',
  introducedIn: '1.0.0',
  description: 'Convert .paradigm file to .paradigm/ directory',
  category: 'directory',
  auto: true,
  async check(rootDir) {
    const p = path.join(rootDir, '.paradigm');
    if (!fs.existsSync(p)) return { needed: false, reason: 'No .paradigm found' };
    if (fs.statSync(p).isFile()) {
      return { needed: true, reason: '.paradigm is a file, not a directory', details: ['Legacy format — must convert to directory'] };
    }
    return { needed: false, reason: '.paradigm/ is already a directory' };
  },
  async apply(rootDir, opts) {
    if (opts.dryRun) return { status: 'skipped', message: 'Would convert .paradigm file to directory' };
    const p = path.join(rootDir, '.paradigm');
    const backup = path.join(rootDir, '.paradigm.backup');
    const content = fs.readFileSync(p, 'utf8');
    safeCopyFile(p, backup, { root: rootDir });
    removeStateFile(p, { root: rootDir });
    safeMkdirAt(p, { root: rootDir });
    safeMkdirAt(path.join(p, 'specs'), { root: rootDir });
    safeMkdirAt(path.join(p, 'docs'), { root: rootDir });
    safeMkdirAt(path.join(p, 'prompts'), { root: rootDir });
    // Write old content as config.yaml
    writeStateFile(path.join(p, 'config.yaml'), content, { root: rootDir });
    return {
      status: 'applied',
      message: 'Converted .paradigm file to directory (backup at .paradigm.backup)',
      filesCreated: ['.paradigm/', '.paradigm/config.yaml', '.paradigm/specs/', '.paradigm/docs/', '.paradigm/prompts/'],
    };
  },
};

const legacyScanIndexLocation: MigrationStep = {
  id: 'legacy-scan-index-location',
  introducedIn: '1.0.0',
  description: 'Move .paradigm-scan-index.json into .paradigm/',
  category: 'format',
  auto: true,
  async check(rootDir) {
    const old = path.join(rootDir, '.paradigm-scan-index.json');
    if (fs.existsSync(old)) {
      return { needed: true, reason: 'Scan index at root level needs relocation' };
    }
    return { needed: false, reason: 'No legacy scan index at root' };
  },
  async apply(rootDir, opts) {
    if (opts.dryRun) return { status: 'skipped', message: 'Would move .paradigm-scan-index.json' };
    const old = path.join(rootDir, '.paradigm-scan-index.json');
    const dest = path.join(rootDir, '.paradigm', 'scan-index.json');
    safeRename(old, dest, { root: rootDir });
    return { status: 'applied', message: 'Moved scan index into .paradigm/', filesModified: ['.paradigm/scan-index.json'] };
  },
};

// ─── 3.0–3.5 (foundation) ──────────────────────────────────────────

function makeDirectoryMigration(
  id: string,
  version: string,
  relPath: string,
  description: string,
  details?: string[],
): MigrationStep {
  return {
    id,
    introducedIn: version,
    description,
    category: 'directory',
    auto: true,
    async check(rootDir) {
      if (dirExists(rootDir, '.paradigm', relPath)) {
        return { needed: false, reason: `.paradigm/${relPath}/ already exists` };
      }
      return { needed: true, reason: `Missing .paradigm/${relPath}/`, details };
    },
    async apply(rootDir, opts) {
      if (opts.dryRun) return { status: 'skipped', message: `Would create .paradigm/${relPath}/` };
      ensureDir(rootDir, '.paradigm', relPath);
      return { status: 'applied', message: `Created .paradigm/${relPath}/`, filesCreated: [`.paradigm/${relPath}/`] };
    },
  };
}

const addSpecsDirectory = makeDirectoryMigration(
  'add-specs-directory', '3.0.0', 'specs',
  'Create .paradigm/specs/ for specifications',
  ['Stores logger spec, symbols spec, scan spec, etc.'],
);

const addDocsDirectory = makeDirectoryMigration(
  'add-docs-directory', '3.0.0', 'docs',
  'Create .paradigm/docs/ for documentation',
  ['Stores commands, patterns, troubleshooting docs'],
);

const addPromptsDirectory = makeDirectoryMigration(
  'add-prompts-directory', '3.0.0', 'prompts',
  'Create .paradigm/prompts/ for task templates',
  ['Stores add-feature, refactor, trace-flow prompts'],
);

const addTagBankConfig: MigrationStep = {
  id: 'add-tag-bank-config',
  introducedIn: '3.2.0',
  description: 'Add tag-bank section to config.yaml',
  category: 'config',
  auto: true,
  async check(rootDir) {
    const config = readConfig(rootDir);
    if (!config) return { needed: false, reason: 'No config.yaml found' };
    if (configHasField(config, 'tag-bank')) {
      return { needed: false, reason: 'tag-bank already configured' };
    }
    return { needed: true, reason: 'Missing tag-bank configuration' };
  },
  async apply(rootDir, opts) {
    if (opts.dryRun) return { status: 'skipped', message: 'Would add tag-bank to config.yaml' };
    const raw = readConfigRaw(rootDir);
    if (!raw) return { status: 'error', message: 'Cannot read config.yaml' };

    const tagBankBlock = `
# Tag bank configuration
tag-bank:
  file: tags.yaml
  core-tags:
    - feature
    - integration
    - state
    - idea
    - deprecated
    - critical
    - security
    - compliance
  allow-suggestions: true
`;
    writeConfigRaw(rootDir, raw.trimEnd() + '\n' + tagBankBlock);
    return { status: 'applied', message: 'Added tag-bank to config.yaml', filesModified: ['.paradigm/config.yaml'] };
  },
};

const addPurposeRequiredConfig: MigrationStep = {
  id: 'add-purpose-required-config',
  introducedIn: '3.3.0',
  description: 'Add purpose-required patterns to config.yaml',
  category: 'config',
  auto: true,
  async check(rootDir) {
    const config = readConfig(rootDir);
    if (!config) return { needed: false, reason: 'No config.yaml found' };
    if (configHasField(config, 'purpose-required')) {
      return { needed: false, reason: 'purpose-required already configured' };
    }
    return { needed: true, reason: 'Missing purpose-required patterns' };
  },
  async apply(rootDir, opts) {
    if (opts.dryRun) return { status: 'skipped', message: 'Would add purpose-required to config.yaml' };
    const raw = readConfigRaw(rootDir);
    if (!raw) return { status: 'error', message: 'Cannot read config.yaml' };

    const block = `
# Where .purpose files should exist
purpose-required:
  - pattern: "src/*"
    depth: 1
  - pattern: "lib/*"
    depth: 1
  - pattern: "packages/*"
    depth: 1
`;
    writeConfigRaw(rootDir, raw.trimEnd() + '\n' + block);
    return { status: 'applied', message: 'Added purpose-required to config.yaml', filesModified: ['.paradigm/config.yaml'] };
  },
};

// ─── 3.7–3.18 (features) ───────────────────────────────────────────

const addLoreDirectory = makeDirectoryMigration(
  'add-lore-directory', '3.7.0', 'lore',
  'Create .paradigm/lore/ for project reflections and decisions',
  ['Stores lore entries (reflections, decisions, arcs)'],
);

const addTasksDirectory = makeDirectoryMigration(
  'add-tasks-directory', '3.8.0', 'tasks',
  'Create .paradigm/tasks/ for work item tracking',
  ['Stores task YAML files for persistent task management'],
);

const addPersonasDirectory = makeDirectoryMigration(
  'add-personas-directory', '3.9.0', 'personas',
  'Create .paradigm/personas/ for actor-driven journey testing',
  ['Stores .persona files with traits, triggers, fixtures, journey steps'],
);

const addProtocolsDirectory = makeDirectoryMigration(
  'add-protocols-directory', '3.10.0', 'protocols',
  'Create .paradigm/protocols/ for repeatable implementation patterns',
  ['Stores protocol YAML files captured from implementation workflows'],
);

const addHabitsDirectory = makeDirectoryMigration(
  'add-habits-directory', '3.14.0', 'habits',
  'Create .paradigm/habits/ for session habit tracking',
);

const addWisdomDirectory = makeDirectoryMigration(
  'add-wisdom-directory', '3.5.0', 'wisdom',
  'Create .paradigm/wisdom/ for antipatterns and team knowledge',
  ['Stores antipatterns.yaml and other team knowledge files'],
);

const addHistoryDirectory = makeDirectoryMigration(
  'add-history-directory', '3.6.0', 'history',
  'Create .paradigm/history/ for symbol change history',
  ['Stores log.jsonl for commit-level symbol tracking'],
);

// ─── 3.19+ (refinements) ───────────────────────────────────────────

const migrateAssessmentsToLore: MigrationStep = {
  id: 'migrate-assessments-to-lore',
  introducedIn: '3.19.0',
  description: 'Convert old assessment entries to lore format',
  category: 'schema',
  auto: false, // Manual — delegates to `paradigm lore migrate-assessments`
  async check(rootDir) {
    const assessDir = path.join(rootDir, '.paradigm', 'assessments');
    if (!fs.existsSync(assessDir)) return { needed: false, reason: 'No assessments directory found' };
    try {
      // Check for unmigrated entries (non-.migrated YAML files in entries/ subdirs)
      const hasUnmigrated = findUnmigratedAssessments(assessDir);
      if (!hasUnmigrated) return { needed: false, reason: 'All assessments already migrated' };
      return {
        needed: true,
        reason: 'Unmigrated assessment entries found',
        details: ['Run: paradigm lore migrate-assessments --dry-run'],
      };
    } catch {
      return { needed: false, reason: 'Cannot read assessments directory' };
    }
  },
  async apply(_rootDir, _opts) {
    return { status: 'skipped', message: 'Run `paradigm lore migrate-assessments` manually' };
  },
};

const addComponentTypesConfig: MigrationStep = {
  id: 'add-component-types-config',
  introducedIn: '3.33.0',
  description: 'Add component_types glossary to config.yaml',
  category: 'config',
  auto: true,
  async check(rootDir) {
    const config = readConfig(rootDir);
    if (!config) return { needed: false, reason: 'No config.yaml found' };
    if (configHasField(config, 'component_types')) {
      return { needed: false, reason: 'component_types already configured' };
    }
    return { needed: true, reason: 'Missing component_types glossary' };
  },
  async apply(rootDir, opts) {
    if (opts.dryRun) return { status: 'skipped', message: 'Would add component_types to config.yaml' };
    const raw = readConfigRaw(rootDir);
    if (!raw) return { status: 'error', message: 'Cannot read config.yaml' };

    const block = `
# Component types glossary — defines the project vocabulary for the \`type\` field on components
component_types:
  command: "CLI command handler — registers subcommand, parses args, calls core logic"
  tool: "MCP tool definition + handler — serves AI agents via JSON-RPC"
  utility: "Shared helper function or module — no side effects, pure logic"
  engine: "Stateful processing core — owns data transformation lifecycle"
  loader: "Reads and parses data sources into typed structures"
  writer: "Writes structured data to files (YAML, JSON)"
  service: "Business logic coordinator — orchestrates tools, loaders, writers"
  model: "Data shape — TypeScript interface or type definition"
  view: "UI rendering unit — SwiftUI view, React component"
  provider: "Protocol-conforming platform capability wrapper — owns lifecycle"
  manager: "Stateful coordinator that owns child lifecycles"
  detector: "Observes external state and emits events"
  router: "Maps input signals to targets based on rules"
  filter: "Transforms or smooths data in a pipeline"
  store: "Persistent or reactive state container"
  handler: "Event handler, webhook receiver, or request processor"
  config: "Configuration, environment, constants"
`;
    writeConfigRaw(rootDir, raw.trimEnd() + '\n' + block);
    return { status: 'applied', message: 'Added component_types glossary to config.yaml', filesModified: ['.paradigm/config.yaml'] };
  },
};

const addDisciplineConfig: MigrationStep = {
  id: 'add-discipline-config',
  introducedIn: '3.4.0',
  description: 'Add discipline field to config.yaml',
  category: 'config',
  auto: true,
  async check(rootDir) {
    const config = readConfig(rootDir);
    if (!config) return { needed: false, reason: 'No config.yaml found' };
    if (configHasField(config, 'discipline')) {
      return { needed: false, reason: 'discipline already set' };
    }
    return { needed: true, reason: 'Missing discipline field' };
  },
  async apply(rootDir, opts) {
    if (opts.dryRun) return { status: 'skipped', message: 'Would add discipline to config.yaml' };
    const raw = readConfigRaw(rootDir);
    if (!raw) return { status: 'error', message: 'Cannot read config.yaml' };

    // Insert after the project: line
    const updated = raw.replace(
      /^(project:\s*.+)$/m,
      '$1\ndiscipline: auto',
    );
    if (updated === raw) {
      // Fallback: append
      writeConfigRaw(rootDir, raw.trimEnd() + '\ndiscipline: auto\n');
    } else {
      writeConfigRaw(rootDir, updated);
    }
    return { status: 'applied', message: 'Added discipline: auto to config.yaml', filesModified: ['.paradigm/config.yaml'] };
  },
};

// ─── Evergreen (always available) ───────────────────────────────────

/** Run `fn` with the process in `rootDir`: sync and hooks install read process.cwd(). */
async function inDir<T>(rootDir: string, fn: () => Promise<T>): Promise<T> {
  const before = process.cwd();
  const exitBefore = process.exitCode;
  if (path.resolve(before) !== path.resolve(rootDir)) process.chdir(rootDir);
  try {
    const value = await fn();
    // A command that reports a failure through process.exitCode (hooks install
    // on an unreadable settings.json, reindex) must fail the step, not the run.
    if (process.exitCode && process.exitCode !== exitBefore) throw new Error('the command reported a failure (see its output with --verbose)');
    return value;
  } finally {
    process.exitCode = exitBefore;
    if (process.cwd() !== before) process.chdir(before);
  }
}

function sha(text: string): string {
  return createHash('sha256').update(text).digest('hex');
}

const TEMPLATE_SUBDIRS = ['specs', 'docs', 'prompts'] as const;

/**
 * TemplateDocsPlan: what `sync-templates` would do with each doc Paradigm
 * installs under `.paradigm/` (specs/, docs/, prompts/). How a file is known to
 * be Paradigm's: the state records the sha256 of every doc as Paradigm wrote
 * it (`templates` in migrate.yaml). A file that still has that hash holds no
 * user text and is refreshed; a file that differs from the template and has no
 * matching hash is LEFT (it may be an edit, or an install older than the
 * record) and listed for review. Read-only.
 */
export interface TemplateDocsPlan {
  /** Missing in the project and installed by init today. */
  install: string[];
  /** Unchanged since Paradigm wrote it, and the template moved on. */
  refresh: string[];
  /** Differs from the template with no install record: may hold user text. */
  left: string[];
  /** Equal to the template but not recorded yet. */
  unrecorded: string[];
  /** Recorded, still on disk, and no longer shipped. */
  obsolete: string[];
  /** rel -> rendered template text, for install and refresh. */
  rendered: Record<string, string>;
}

export async function planTemplateDocs(rootDir: string, recorded: Record<string, string> = {}, templatesDir: string | null = getTemplatesDir()): Promise<TemplateDocsPlan> {
  const plan: TemplateDocsPlan = { install: [], refresh: [], left: [], unrecorded: [], obsolete: [], rendered: {} };
  if (!templatesDir) return plan;
  // What init leaves out because the MCP server serves it (prompts/, some reference docs).
  const { shouldSkipPath } = await import('../init.js');
  const projectName = path.basename(rootDir);
  const shipped = new Set<string>();
  for (const sub of TEMPLATE_SUBDIRS) {
    const templateSub = path.join(templatesDir, sub);
    let entries: fs.Dirent[] = [];
    try { entries = fs.readdirSync(templateSub, { withFileTypes: true }); } catch { continue; }
    for (const entry of entries.sort((a, b) => (a.name < b.name ? -1 : 1))) {
      if (!entry.isFile() || entry.name === '.DS_Store') continue;
      const rel = `${sub}/${entry.name}`;
      shipped.add(rel);
      const text = fs.readFileSync(path.join(templateSub, entry.name), 'utf8').replace(/\{\{PROJECT_NAME\}\}/g, projectName);
      let current: string | null = null;
      try { current = fs.readFileSync(path.join(rootDir, '.paradigm', rel), 'utf8'); } catch { /* absent */ }
      if (current === null) {
        if (!shouldSkipPath(rel) && !shouldSkipPath(sub)) { plan.install.push(rel); plan.rendered[rel] = text; }
      } else if (current === text) {
        if (recorded[rel] !== sha(text)) plan.unrecorded.push(rel);
      } else if (recorded[rel] === sha(current)) {
        plan.refresh.push(rel);
        plan.rendered[rel] = text;
      } else {
        plan.left.push(rel);
      }
    }
  }
  for (const rel of Object.keys(recorded).sort()) {
    if (!shipped.has(rel) && fs.existsSync(path.join(rootDir, '.paradigm', rel))) plan.obsolete.push(rel);
  }
  return plan;
}

const syncTemplates: MigrationStep = {
  id: 'sync-templates',
  introducedIn: 'evergreen',
  description: 'Install and refresh the specs/ and docs/ Paradigm ships; a doc that may hold user text is left and listed for review',
  category: 'docs',
  auto: true,
  async check(rootDir, ctx) {
    if (!getTemplatesDir()) return { needed: false, reason: 'Templates directory not found' };
    const plan = await planTemplateDocs(rootDir, ctx?.state?.templates);
    const details = [
      ...plan.install.map((f) => `New: .paradigm/${f}`),
      ...plan.refresh.map((f) => `Refresh: .paradigm/${f} (unchanged since Paradigm wrote it)`),
      ...(plan.unrecorded.length ? [`Record ${plan.unrecorded.length} install hash(es) in .paradigm/migrate.yaml, so a later update can tell your edits from Paradigm's text`] : []),
      ...plan.left.map((f) => `Left: .paradigm/${f} (differs from the shipped doc; may hold your text)`),
      ...plan.obsolete.map((f) => `No longer shipped: .paradigm/${f}`),
    ];
    const work = plan.install.length + plan.refresh.length + plan.unrecorded.length;
    if (work === 0) return { needed: false, reason: 'All templates are up to date', ...(details.length ? { details } : {}) };
    return {
      needed: true,
      reason: `${plan.install.length} new, ${plan.refresh.length} to refresh, ${plan.unrecorded.length} to record`,
      details,
    };
  },
  async apply(rootDir, opts, ctx) {
    if (!getTemplatesDir()) return { status: 'error', message: 'Templates directory not found' };
    const plan = await planTemplateDocs(rootDir, ctx?.state?.templates);
    const created = plan.install.map((f) => `.paradigm/${f}`);
    const modified = plan.refresh.map((f) => `.paradigm/${f}`);
    const left = plan.left.map((f) => `.paradigm/${f}`);
    if (opts.dryRun) {
      return {
        status: 'skipped',
        message: `Would install ${created.length} and refresh ${modified.length} template file(s)`,
        filesCreated: created,
        filesModified: modified,
        filesLeft: left,
      };
    }
    if (created.length + modified.length + plan.unrecorded.length === 0) {
      return { status: 'skipped', message: 'No new templates to sync', filesLeft: left };
    }
    const templates: Record<string, string> = {};
    // Unchanged since install, so nothing of the user's is lost; backed up all the same.
    if (ctx) for (const rel of plan.refresh) backupFile(ctx, rootDir, `.paradigm/${rel}`);
    for (const rel of [...plan.install, ...plan.refresh]) {
      const dest = path.join(rootDir, '.paradigm', rel);
      safeMkdirAt(path.dirname(dest), { root: rootDir });
      writeStateFile(dest, plan.rendered[rel], { root: rootDir });
      templates[rel] = sha(plan.rendered[rel]);
    }
    for (const rel of plan.unrecorded) templates[rel] = sha(fs.readFileSync(path.join(rootDir, '.paradigm', rel), 'utf8'));
    return {
      status: 'applied',
      message: `Installed ${created.length}, refreshed ${modified.length}, recorded ${plan.unrecorded.length} template file(s)`,
      filesCreated: created,
      filesModified: modified,
      filesLeft: left,
      templates,
    };
  },
  // Derivable from the tree and the install record, so never stored.
  async derive(rootDir, ctx) {
    const plan = await planTemplateDocs(rootDir, ctx?.state?.templates);
    return [
      ...plan.left.map((f) => ({
        id: `doc-needs-review:.paradigm/${f}`,
        kind: 'doc-needs-review',
        target: `.paradigm/${f}`,
        file: `.paradigm/${f}`,
        role: 'documentor',
        why: 'Differs from the doc Paradigm ships and is not recorded as unedited, so it was left. Compare it with the shipped text (paradigm://docs or paradigm://specs) and keep what you wrote; delete the file to take the shipped one on the next migrate.',
      })),
      ...plan.obsolete.map((f) => ({
        id: `doc-obsolete:.paradigm/${f}`,
        kind: 'doc-obsolete',
        target: `.paradigm/${f}`,
        file: `.paradigm/${f}`,
        role: 'documentor',
        why: 'Paradigm installed this doc and no longer ships it, so it may describe behaviour that no longer exists. Delete it or rewrite it as your own.',
      })),
    ];
  },
};

/** Which editor hook surfaces the project already uses. Migration refreshes those and never adds an editor the project does not use. */
export function hookSurfaces(rootDir: string): { claudeCode: boolean; cursor: boolean } {
  const has = (dir: string): boolean => {
    try { return fs.readdirSync(path.join(rootDir, dir, 'hooks')).some((f) => f.startsWith('paradigm-')); } catch { return false; }
  };
  const cursor = has('.cursor');
  // Claude Code is the default surface: skipped in a Cursor-only project, and in a project whose hooks come from the
  // Paradigm plugin (nothing of its own under .claude/hooks to refresh, and an install would be one the person does not use).
  const claudeCode = has('.claude') || (!cursor && !pluginProvidesHooks(rootDir, os.homedir()));
  return { claudeCode, cursor };
}

/** A Claude Code hook Paradigm wrote is in this project's .claude/hooks folder. */
function hasParadigmClaudeHook(rootDir: string): boolean {
  try { return fs.readdirSync(path.join(rootDir, '.claude', 'hooks')).some((f) => f.startsWith('paradigm-')); } catch { return false; }
}

/** A git hook Paradigm wrote is in this repository's hooks folder. */
function hasParadigmGitHook(rootDir: string): boolean {
  for (const name of ['pre-commit', 'post-commit', 'pre-push']) {
    try {
      if (/paradigm/i.test(fs.readFileSync(path.join(rootDir, '.git', 'hooks', name), 'utf8'))) return true;
    } catch { /* absent, or .git is a file (a linked worktree): not this folder's hooks */ }
  }
  return false;
}

/**
 * The surfaces to refresh. A project an earlier version made gets the default
 * above (git hooks, and Claude Code unless it is Cursor-only). A project that
 * 9.0 CREATED (`created` in migrate.yaml) gets only the surfaces it has: it
 * was made by `paradigm init`, which installs no hooks, and "refresh" must not
 * report hooks nobody installed as a pending migration (#migrate-created).
 */
function surfacesFor(rootDir: string, created: boolean): { git: boolean; claudeCode: boolean; cursor: boolean } {
  const s = hookSurfaces(rootDir);
  if (!created) {
    // The Paradigm plugin provides the hooks and the project has none of its own: nothing to refresh (#migrate-plugin-hooks).
    const own = hasParadigmGitHook(rootDir) || s.cursor || hasParadigmClaudeHook(rootDir);
    if (!own && pluginProvidesHooks(rootDir, os.homedir())) return { git: false, claudeCode: false, cursor: false };
    return { git: true, ...s };
  }
  let claude = false;
  try { claude = fs.readdirSync(path.join(rootDir, '.claude', 'hooks')).some((f) => f.startsWith('paradigm-')); } catch { /* none */ }
  return { git: hasParadigmGitHook(rootDir), claudeCode: claude, cursor: s.cursor };
}

async function runHookInstall(rootDir: string, dryRun: boolean, created = false, givenBackupDir?: string): Promise<{ changed: string[]; refused: string[] }> {
  // The installer works from the current folder, whose links are resolved: the backup folder is named the same way, or a
  // project reached through a link refuses its own backups and keeps its old hooks.
  const backupDir = givenBackupDir && path.join(fs.realpathSync(rootDir), path.relative(rootDir, givenBackupDir));
  const { hooksInstallCommand } = await import('../hooks/index.js');
  // `refused`: hook files that are, or sit behind, a symbolic link. They are left, named with the reason (#safe-write).
  const plan = { changed: [] as string[], refused: [] as string[] };
  const surfaces = surfacesFor(rootDir, created);
  await inDir(rootDir, async () => {
    // One call per surface: a combined call stops at "not a git repository" before the editors.
    // Never --force: a hook Paradigm did not write is left alone.
    if (surfaces.git) await hooksInstallCommand({ git: true, dryRun, upgrade: true, plan });
    // A rewritten hook's old copy goes to the run's backup folder, never beside the hook.
    if (surfaces.claudeCode) await hooksInstallCommand({ claudeCode: true, dryRun, upgrade: true, plan, backupDir });
    if (surfaces.cursor) await hooksInstallCommand({ cursor: true, dryRun, upgrade: true, plan, backupDir });
  });
  return { changed: plan.changed, refused: plan.refused };
}

/** What the installer says is out of date in this project's Claude Code hook entries, one line each. Read-only. */
async function staleHookEntries(rootDir: string): Promise<string[]> {
  try {
    const { claudeHookMigrationState } = await import('../hooks/index.js');
    const state = claudeHookMigrationState(rootDir) as unknown as Record<string, boolean>;
    return Object.keys(state).filter((k) => state[k] === true).sort().map((k) => `installer state: ${k}${k === 'teamGateForeign' ? ' (a hook Paradigm did not write: left alone)' : ''}`);
  } catch {
    return [];
  }
}

const refreshHooks: MigrationStep = {
  id: 'refresh-hooks',
  introducedIn: 'evergreen',
  description: 'Refresh the hook scripts and settings entries `paradigm hooks install` writes (only hooks Paradigm wrote)',
  category: 'hook',
  auto: true,
  async check(rootDir, ctx) {
    try {
      const created = Boolean(ctx?.state?.created);
      const s = surfacesFor(rootDir, created);
      if (created && !s.git && !s.claudeCode && !s.cursor) {
        return { needed: false, reason: 'No Paradigm hooks in this project: it was created without them (`paradigm hooks install` adds them)' };
      }
      const { changed, refused } = await runHookInstall(rootDir, true, created);
      // The installer's own account of what predates the current channels (#hooks-install claudeHookMigrationState).
      const stale = await staleHookEntries(rootDir);
      return changed.length > 0
        ? { needed: true, reason: `${changed.length} hook file(s) out of date`, details: [...changed, ...stale, ...refused] }
        : { needed: false, reason: refused.length ? `Hooks are current; ${refused.length} left (a symbolic link)` : 'Hooks are current', ...(stale.length || refused.length ? { details: [...stale, ...refused] } : {}) };
    } catch (err) {
      return { needed: false, reason: `Hooks not checked: ${(err as Error).message}` };
    }
  },
  async apply(rootDir, opts, ctx) {
    try {
      const { changed, refused } = await runHookInstall(rootDir, opts.dryRun === true, Boolean(ctx?.state?.created), ctx?.backupDir);
      const left = refused.length ? { filesLeft: refused } : {};
      const leftNote = refused.length ? `; left ${refused.length} (a symbolic link)` : '';
      if (opts.dryRun) return { status: 'skipped', message: `Would refresh ${changed.length} hook file(s)${leftNote}`, filesModified: changed, ...left };
      return changed.length > 0
        ? { status: 'applied', message: `Refreshed ${changed.length} hook file(s)${leftNote}; they take effect in the next session`, filesModified: changed, ...left }
        : { status: 'skipped', message: `Hooks are current${leftNote}`, ...left };
    } catch (err) {
      return { status: 'error', message: `Hook install failed: ${(err as Error).message}` };
    }
  },
};

async function runInstructionSync(rootDir: string, dryRun: boolean, ctx?: MigrationContext): Promise<{ changed: string[]; refused: string[] }> {
  const { syncCommand } = await import('../sync.js');
  const { resolveSyncTargets, writeMcpConfig } = await import('../../core/ide-adapters/index.js');
  // `refused`: targets that are, or sit behind, a symbolic link. They are left, named with the reason, and the rest is written (#safe-write).
  // `backup`: the old copy of every file replaced or removed goes to the run's backup folder first; git may not hold it.
  const backup = (rel: string): void => {
    if (ctx && !backupFile(ctx, rootDir, rel)) throw new Error(`${rel} could not be backed up, so it was left`);
  };
  const plan = { dryRun, changed: [] as string[], refused: [] as string[], backup };
  await inDir(rootDir, async () => {
    // The bare `paradigm sync`: the targets already in the project. MCP config
    // files are refreshed where one exists; migration never adds one.
    try {
      await syncCommand(undefined, { quiet: true, mcp: false, plan });
    } catch (err) {
      // sync visits every target and then fails when one was not written. A target left because it is a
      // symbolic link is in `plan.refused` and is reported as left; any other failure is still an error.
      const parts = (err as Error).message.split('; ').filter((part) => !plan.refused.some((line) => part.includes(line.slice(line.indexOf(': left (') + 8, -1))));
      if (plan.refused.length === 0 || parts.length > 0) throw err;
    }
    const mcpFiles: Record<string, string> = { claude: '.mcp.json', cursor: '.cursor/mcp.json' };
    for (const name of resolveSyncTargets(rootDir)) {
      let there = true;
      try { if (mcpFiles[name]) fs.lstatSync(path.join(rootDir, mcpFiles[name])); } catch { there = false; }
      if (mcpFiles[name] && there) writeMcpConfig(rootDir, name, plan);
    }
  });
  return { changed: plan.changed, refused: plan.refused };
}

async function configLoads(rootDir: string): Promise<boolean> {
  const { loadParadigmFiles } = await import('../../core/ide-adapters/index.js');
  try { return loadParadigmFiles(rootDir) !== null; } catch { return false; }
}

const instructionFiles: MigrationStep = {
  id: 'instruction-files',
  introducedIn: 'evergreen',
  description: 'Regenerate the instruction files (`paradigm sync`): CLAUDE.md, AGENTS.md, editor rules, .paradigm/.gitignore',
  category: 'template',
  auto: true,
  followUp: true,
  async check(rootDir) {
    if (!fs.existsSync(path.join(rootDir, '.paradigm', 'config.yaml'))) return { needed: false, reason: 'No config.yaml found' };
    // sync needs the config; a file that does not parse is a person's to fix (see derive below), not a failed run.
    if (!(await configLoads(rootDir))) return { needed: false, reason: '.paradigm/config.yaml could not be read: instruction files not regenerated' };
    try {
      const { changed, refused } = await runInstructionSync(rootDir, true);
      return changed.length > 0
        ? { needed: true, reason: `${changed.length} generated file(s) out of date`, details: [...changed, ...refused] }
        : { needed: false, reason: refused.length ? `Instruction files are current; ${refused.length} left (a symbolic link)` : 'Instruction files are current', ...(refused.length ? { details: refused } : {}) };
    } catch (err) {
      return { needed: true, reason: `sync cannot run: ${(err as Error).message}` };
    }
  },
  async apply(rootDir, opts, ctx) {
    try {
      const { changed, refused } = await runInstructionSync(rootDir, opts.dryRun === true, ctx ?? contextFor(rootDir, 'project'));
      const left = refused.length ? { filesLeft: refused } : {};
      const leftNote = refused.length ? `; left ${refused.length} (a symbolic link)` : '';
      if (opts.dryRun) return { status: 'skipped', message: `Would regenerate ${changed.length} file(s)${leftNote}`, filesModified: changed, ...left };
      return changed.length > 0
        ? { status: 'applied', message: `Regenerated ${changed.length} file(s)${leftNote}`, filesModified: changed, ...left }
        : { status: 'skipped', message: `Instruction files are current${leftNote}`, ...left };
    } catch (err) {
      return { status: 'error', message: `sync failed: ${(err as Error).message}` };
    }
  },
  async derive(rootDir) {
    if (!fs.existsSync(path.join(rootDir, '.paradigm', 'config.yaml')) || (await configLoads(rootDir))) return [];
    return [{
      id: 'config-unreadable:.paradigm/config.yaml',
      kind: 'config-unreadable',
      target: '.paradigm/config.yaml',
      file: '.paradigm/config.yaml',
      why: 'The config does not load, so `paradigm sync` cannot regenerate the instruction files. Fix it (`paradigm doctor` names the problem), then run `paradigm migrate` again.',
    }];
  },
};

// `map.json` (9.0, #work-map) is the two-way map between symbols and checks: a project without one gets it built here.
// The compiled brief index (9.0) is not among them: it lives in the machine home (#brief-index), is this machine's and not the project's,
// and SessionStart builds it when it is missing.
const GENERATED_INDEX_FILES = ['scan-index.json', 'navigator.yaml', 'import-edges.json', 'map.json'];

const reindexStep: MigrationStep = {
  id: 'reindex',
  introducedIn: 'evergreen',
  description: 'Rebuild the symbol index and the import scan (`paradigm reindex`)',
  category: 'format',
  auto: true,
  followUp: true,
  async check(rootDir, ctx) {
    // A project `init --quick` created has no index yet: `shift` builds it, so a missing index is not pending for it (#migrate-created).
    const createdNoIndex = Boolean(ctx?.state?.created);
    const missing = createdNoIndex ? [] : GENERATED_INDEX_FILES.filter((f) => !fs.existsSync(path.join(rootDir, '.paradigm', f)));
    // reindex also writes the brief index and the note index into the machine home (#brief-index, #note-index), not the repository
    const machine = createdNoIndex ? [] : [['brief index', briefIndexDir(rootDir)], ['note index', noteIndexDir(rootDir)]].filter(([, dir]) => !fs.existsSync(dir)).map(([name]) => name);
    if (missing.length > 0 || machine.length > 0) {
      return {
        needed: true,
        reason: `Generated index missing: ${[...missing, ...machine.map((m) => `${m} (machine home)`)].join(', ')}`,
        details: [...missing.map((f) => `.paradigm/${f} (generated, not committed)`), ...machine.map((m) => `${m} (machine home, not built yet)`)],
      };
    }
    // A dry run reads the steps that would apply as applied, so it lists this follow-up as an applied run would run it.
    const applied = [...(ctx?.appliedThisRun ?? []), ...(ctx?.wouldApply ?? [])];
    if (applied.length > 0) return { needed: true, reason: `Rebuild after ${applied.length} step(s) changed the project` };
    return { needed: false, reason: 'Index present and nothing changed' };
  },
  async apply(rootDir, opts) {
    if (opts.dryRun) {
      return {
        status: 'skipped',
        message: 'Would rebuild the generated index (.paradigm/scan-index.json, navigator.yaml, flow-index.json, import-edges.json, map.json; not committed) and the brief and note indexes in the machine home',
      };
    }
    try {
      const { reindexCommand } = await import('../reindex/index.js');
      const ok = await inDir(rootDir, () => reindexCommand(rootDir, { quiet: true }));
      return ok
        ? { status: 'applied', message: 'Symbol index and import scan rebuilt' }
        : { status: 'error', message: 'Reindex failed' };
    } catch (err) {
      return { status: 'error', message: `Reindex failed: ${(err as Error).message}` };
    }
  },
};

// ─── Worklist-only steps ────────────────────────────────────────────
// A step whose check never needs anything and whose derive() lists what a
// person or an agent has to do. Evergreen: evaluated on every read.

const descriptionOverSize: MigrationStep = {
  id: DESCRIPTION_OVER_SIZE,
  introducedIn: 'evergreen',
  description: 'List components whose description is over the size the ledger warns at',
  category: 'schema',
  auto: true,
  async check() {
    return { needed: false, reason: 'Worklist only: nothing to apply' };
  },
  async apply() {
    return { status: 'skipped', message: 'Worklist only: nothing to apply' };
  },
  // #ledger-report (8.5): the same measurement `paradigm doctor` shows, shared with the MCP status op.
  derive: (rootDir) => descriptionOverSizeItems(rootDir),
};

// The work map's derived kinds (9.0, #work-map): flows with no situation,
// refusals no gate names, invalid tags, prune candidates (for a person to
// judge; nothing acts on them) and files nobody owns, one item per folder.
// Evergreen and worklist only: the 9.0 step that rebuilds the map is phase 5's.
const workMapWorklist: MigrationStep = {
  id: WORK_MAP_WORKLIST,
  introducedIn: 'evergreen',
  description: 'List what the work map derives for a person or an agent: flows with no situation, refusals with no gate, invalid tags, prune candidates, files nobody owns',
  category: 'schema',
  auto: true,
  async check() {
    return { needed: false, reason: 'Worklist only: nothing to apply' };
  },
  async apply() {
    return { status: 'skipped', message: 'Worklist only: nothing to apply' };
  },
  derive: (rootDir) => workMapWorklistItems(rootDir),
};

// ─── 7.12.0 learning-store consolidation ───────────────────────────

const learningStoresConsolidation: MigrationStep = {
  id: 'learning-stores-7.12',
  introducedIn: '7.12.0',
  description: 'Consolidate learning stores (legacy wisdom decisions, "Work completed" nominations) — `paradigm migrate learning-stores`',
  category: 'format',
  auto: false,
  async check(rootDir) {
    const { learningStoresMigrationNeeded } = await import('../migrate-learning-stores.js');
    const r = learningStoresMigrationNeeded(rootDir);
    return r.needed
      ? { needed: true, reason: 'Legacy learning-store data found: `paradigm migrate learning-stores --dry-run` previews it, `paradigm migrate learning-stores` applies it', details: r.reasons }
      : { needed: false, reason: 'Learning stores already consolidated' };
  },
  async apply(rootDir, opts) {
    const { migrateLearningStores } = await import('../migrate-learning-stores.js');
    const res = migrateLearningStores(rootDir, { dryRun: opts.dryRun });
    if (opts.dryRun) {
      return { status: 'skipped', message: res.steps.map(s => `${s.step}. ${s.summary}`).join('; ') };
    }
    if (res.warnings.length > 0) {
      return { status: 'error', message: `learning-stores migration warnings: ${res.warnings.join('; ')}` };
    }
    return {
      status: 'applied',
      message: res.backupDir ? `Learning stores consolidated (backup: ${res.backupDir})` : 'Learning stores consolidated',
    };
  },
};

// ─── 7.15.2 lore legacy entries ────────────────────────────────────
// Read paths (`paradigm lore list/show`) used to move legacy root-level lore
// entries into dated directories as a side effect. They are read-only now, so
// the move happens here (and on any lore write).

const loreLegacyEntries: MigrationStep = {
  id: 'lore-legacy-entries',
  introducedIn: '7.15.2',
  description: 'Move legacy root-level lore entries into dated v2 files',
  category: 'format',
  auto: true,
  async check(rootDir) {
    const { countLegacyEntries } = await import('../../core/lore/storage.js');
    const n = countLegacyEntries(rootDir);
    return n > 0
      ? { needed: true, reason: `${n} legacy root-level lore entr${n === 1 ? 'y' : 'ies'} found` }
      : { needed: false, reason: 'No legacy root-level lore entries' };
  },
  async apply(rootDir, opts) {
    const { countLegacyEntries, migrateLegacyEntries } = await import('../../core/lore/storage.js');
    if (opts.dryRun) {
      return { status: 'skipped', message: `Would move ${countLegacyEntries(rootDir)} legacy lore entries` };
    }
    const moved = migrateLegacyEntries(rootDir);
    return { status: 'applied', message: `Moved ${moved} legacy lore entries into dated directories` };
  },
};

// ─── 8.3.0 legacy tool names ───────────────────────────────────────
// Pre-7.13 `paradigm_<family>_<op>` names copied into user files (habits,
// skills, commands, protocols, agents, CLAUDE.md/AGENTS.md outside the managed
// region, settings permissions). They dispatch with a deprecation notice until
// 9.0. Evergreen: files copied later are caught on the next run.

const legacyToolNames: MigrationStep = {
  id: 'legacy-tool-names',
  introducedIn: 'evergreen',
  description: 'Rewrite pre-7.13 paradigm_<family>_<op> tool names to paradigm_<family>({op}) (removed in 9.0)',
  category: 'format',
  auto: true,
  async check(rootDir) {
    const { scanLegacyToolNameFiles, legacyPermissionEntries } = await import('./legacy-tool-names.js');
    const changes = scanLegacyToolNameFiles(rootDir);
    // Settings permission lists belong to the legacy-permission-names step, which asks before it widens what is allowed.
    const perms = legacyPermissionEntries(rootDir).map(p => `${p.file} ${p.list} (not rewritten): ${p.note}`);
    return changes.length > 0
      ? { needed: true, reason: `${changes.length} file(s) name legacy tools`, details: [...changes.map(c => `${c.file} (${c.count})`), ...perms] }
      : { needed: false, reason: 'No legacy tool names in project files', ...(perms.length ? { details: perms } : {}) };
  },
  async apply(rootDir, opts) {
    const { migrateLegacyToolNames } = await import('./legacy-tool-names.js');
    const res = migrateLegacyToolNames(rootDir, { dryRun: opts.dryRun });
    const files = res.changes.map(c => c.file);
    if (opts.dryRun) return { status: 'skipped', message: `Would rewrite ${files.length} file(s): ${files.join(', ')}` };
    if (files.length === 0) return { status: 'skipped', message: 'No legacy tool names found' };
    return { status: 'applied', message: `Rewrote legacy tool names in ${files.length} file(s) (backup: ${res.backupDir})`, filesModified: files };
  },
};

// ─── Migration registry (ordered) ──────────────────────────────────

export const migrations: MigrationStep[] = [
  // Pre-3.0 legacy
  legacyFileToDirectory,
  legacyScanIndexLocation,

  // 3.0–3.5 foundation
  addSpecsDirectory,
  addDocsDirectory,
  addPromptsDirectory,
  addTagBankConfig,
  addPurposeRequiredConfig,
  addDisciplineConfig,

  // 3.5–3.18 features
  addWisdomDirectory,
  addHistoryDirectory,
  addLoreDirectory,
  addTasksDirectory,
  addPersonasDirectory,
  addProtocolsDirectory,
  addHabitsDirectory,

  // 3.19+ refinements
  migrateAssessmentsToLore,
  addComponentTypesConfig,

  // 7.12.0
  learningStoresConsolidation,

  // 7.15.2
  loreLegacyEntries,

  // 9.0.0 (#migrate-v9-steps): config, agents, notebooks, habits, protocols; home and project scope
  ...v9Steps,

  // Evergreen
  legacyToolNames,
  legacyPermissionNames,
  syncTemplates,
  refreshHooks,
  // Follow-ups: what a user would otherwise run by hand after upgrading.
  // Checked after the steps above have run, and last in this order. The
  // reindex comes first: the instruction files print the indexed symbol count.
  reindexStep,
  instructionFiles,
  // Worklist only
  descriptionOverSize,
  workMapWorklist,
];
