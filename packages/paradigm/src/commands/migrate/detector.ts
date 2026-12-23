/**
 * paradigm migrate — project state detection
 *
 * Reads migrate.yaml, config.yaml, and filesystem to determine
 * which migrations are pending.
 */

import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import * as yaml from 'js-yaml';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import type { MigrationState, MigrationStep, MigrationScope, MigrationContext, DetectionResult } from './types.js';
import { migrations } from './migrations.js';
import { loadMigrationState as loadSharedState } from '../../../../paradigm-mcp/src/utils/migrate-state.js';
import { backupOnce } from './safe-fs.js';

const require = createRequire(import.meta.url);

/**
 * This CLI's own package.json: `../package.json` from the bundle in dist/, and
 * the nearest @a-company/paradigm package.json above this file when run from
 * source (tests).
 */
function findCliPackageJson(): string {
  let dir = path.dirname(fileURLToPath(import.meta.url));
  for (let i = 0; i < 6; i++) {
    const candidate = path.join(dir, 'package.json');
    try {
      if ((JSON.parse(fs.readFileSync(candidate, 'utf8')) as { name?: string }).name === '@a-company/paradigm') return candidate;
    } catch { /* keep walking up */ }
    dir = path.dirname(dir);
  }
  return require.resolve('../package.json');
}

/** The SessionStart hook compares this file's version with the cached one without starting the CLI. */
export const CLI_PACKAGE_JSON: string = findCliPackageJson();
const { version: CLI_VERSION } = JSON.parse(fs.readFileSync(CLI_PACKAGE_JSON, 'utf8')) as { version: string };

export { CLI_VERSION };

/** The root of home-scope steps: the user's home folder, whose `.paradigm/` is the machine-wide store. */
export function homeRoot(): string {
  return os.homedir();
}

function versionParts(v: string): number[] {
  return v.split(/[.+-]/).slice(0, 3).map((n) => Number.parseInt(n, 10) || 0);
}

/** -1, 0 or 1. `evergreen` sorts after every version. */
export function compareIntroducedIn(a: string, b: string): number {
  if (a === b) return 0;
  if (a === 'evergreen') return 1;
  if (b === 'evergreen') return -1;
  const x = versionParts(a);
  const y = versionParts(b);
  for (let i = 0; i < 3; i++) {
    if ((x[i] ?? 0) !== (y[i] ?? 0)) return (x[i] ?? 0) < (y[i] ?? 0) ? -1 : 1;
  }
  return 0;
}

/**
 * The run order: by `introducedIn`, oldest first, evergreen steps last. Stable,
 * so two steps of one version keep their registry order (a prerequisite is
 * registered above what needs it). A step added for a later version runs after
 * every earlier one wherever it sits in the registry.
 */
export function orderSteps(steps: readonly MigrationStep[]): MigrationStep[] {
  return steps
    .map((step, i) => ({ step, i }))
    .sort((a, b) => compareIntroducedIn(a.step.introducedIn, b.step.introducedIn) || a.i - b.i)
    .map((x) => x.step);
}

/** The ordered steps of one scope. */
export function stepsFor(scope: MigrationScope, registry: readonly MigrationStep[] = migrations): MigrationStep[] {
  return orderSteps(registry.filter((m) => (m.scope ?? 'project') === scope));
}

export interface DetectOptions {
  /** Test seam and the home/project switch; default: the shipped registry, project scope. */
  registry?: readonly MigrationStep[];
  scope?: MigrationScope;
}

/** The folder a run's backups go under, relative to the root. It ignores itself in git (#migrate-safe-fs selfIgnore). */
export const BACKUP_DIR = '.paradigm/migrate-backup';

/** `<root>/.paradigm/migrate-backup/<cli version>-<timestamp>`: one folder per run, made only when a step backs something up. */
export function backupDirFor(rootDir: string, now: Date = new Date()): string {
  return path.join(rootDir, BACKUP_DIR, `${CLI_VERSION}-${now.toISOString().replace(/[:.]/g, '-')}`);
}

/**
 * Copy `<root>/<rel>` into the run's backup folder before a step changes it.
 * Returns the backup path, or null when the file does not exist (or is not a
 * regular file under the root). A step must call this before writing over or
 * removing any file it did not just create. A backup is never overwritten:
 * when two steps of one run back up the same file, the first copy (the
 * original) is the one kept.
 */
export function backupFile(ctx: MigrationContext, rootDir: string, rel: string): string | null {
  return backupOnce(ctx.backupDir, rootDir, rel);
}

export function contextFor(rootDir: string, scope: MigrationScope, appliedThisRun: string[] = []): MigrationContext {
  return { scope, appliedThisRun, state: loadMigrationState(rootDir), cliVersion: CLI_VERSION, backupDir: backupDirFor(rootDir) };
}

/** Load migration state from `<root>/.paradigm/migrate.yaml` (the reader lives in paradigm-mcp, #migrate-state, so the MCP status op shares it). */
export function loadMigrationState(rootDir: string): MigrationState | null {
  return loadSharedState(rootDir) as MigrationState | null;
}

/**
 * Detect the full project state and determine pending migrations.
 */
export async function detectProjectState(rootDir: string, opts: DetectOptions = {}): Promise<DetectionResult> {
  const scope = opts.scope ?? 'project';
  const steps = stepsFor(scope, opts.registry);
  const ctx = contextFor(rootDir, scope);
  const paradigmDir = path.join(rootDir, '.paradigm');
  const state = ctx.state;
  const appliedIds = state?.applied.map(a => a.id) ?? [];

  // Read config version
  let configVersion = 'unknown';
  const configPath = path.join(paradigmDir, 'config.yaml');
  if (fs.existsSync(configPath)) {
    try {
      const config = yaml.load(fs.readFileSync(configPath, 'utf8')) as Record<string, unknown>;
      configVersion = String(config.version ?? 'unknown');
    } catch { /* ignore */ }
  }

  // Health checks
  const expectedDirs = ['specs', 'docs', 'prompts', 'lore', 'tasks', 'protocols', 'personas'];
  const missingDirectories = expectedDirs.filter(d => !fs.existsSync(path.join(paradigmDir, d)));

  const expectedConfigFields = ['discipline', 'tag-bank', 'purpose-required', 'component_types'];
  let missingConfigFields: string[] = [];
  if (fs.existsSync(configPath)) {
    try {
      const config = yaml.load(fs.readFileSync(configPath, 'utf8')) as Record<string, unknown>;
      missingConfigFields = expectedConfigFields.filter(f => {
        const key = f.replace(/-/g, '_');
        return !(f in config) && !(key in config) && !(f.replace(/_/g, '-') in config);
      });
    } catch { /* ignore */ }
  }

  // Check template staleness
  const staleTemplates: string[] = [];
  const templatesDir = getTemplatesDir();
  if (templatesDir) {
    const templateSubdirs = ['specs', 'docs'];
    for (const sub of templateSubdirs) {
      const templateSub = path.join(templatesDir, sub);
      const projectSub = path.join(paradigmDir, sub);
      if (fs.existsSync(templateSub) && fs.existsSync(projectSub)) {
        const templateFiles = fs.readdirSync(templateSub).filter(f => !fs.statSync(path.join(templateSub, f)).isDirectory());
        for (const file of templateFiles) {
          const projectFile = path.join(projectSub, file);
          if (!fs.existsSync(projectFile)) {
            staleTemplates.push(`${sub}/${file}`);
          }
        }
      }
    }
  }

  // Check hooks
  const hooksOutdated = !fs.existsSync(path.join(rootDir, '.claude', 'hooks'));

  // Run all migration checks
  const pendingMigrations: MigrationStep[] = [];
  for (const migration of steps) {
    // Skip if already applied (unless it's an evergreen migration — no introducedIn version)
    const isEvergreen = migration.introducedIn === 'evergreen';
    if (appliedIds.includes(migration.id) && !isEvergreen) continue;

    const result = await migration.check(rootDir, ctx);
    if (result.needed) {
      pendingMigrations.push(migration);
    }
  }

  // First-run bootstrap: if no migrate.yaml exists yet, auto-mark migrations
  // that check() says "not needed" as already applied (prevents false positives)
  if (!state) {
    // This will be handled when we save the state — we record all non-pending
    // migrations as implicitly applied
  }

  return {
    configVersion,
    cliVersion: CLI_VERSION,
    pendingMigrations,
    appliedIds,
    health: {
      missingDirectories,
      missingConfigFields,
      staleTemplates,
      hooksOutdated,
    },
  };
}

/**
 * Build the initial applied list for first-run bootstrap.
 * Auto-marks migrations whose check() returns needed=false as applied.
 */
export async function bootstrapAppliedList(rootDir: string, opts: DetectOptions = {}): Promise<{ id: string; appliedAt: string; cliVersion: string }[]> {
  const applied: { id: string; appliedAt: string; cliVersion: string }[] = [];
  const now = new Date().toISOString();
  const scope = opts.scope ?? 'project';
  const ctx = contextFor(rootDir, scope);

  for (const migration of stepsFor(scope, opts.registry)) {
    if (migration.introducedIn === 'evergreen') continue;
    const result = await migration.check(rootDir, ctx);
    if (!result.needed) {
      applied.push({ id: migration.id, appliedAt: now, cliVersion: CLI_VERSION });
    }
  }

  return applied;
}

/**
 * Locate the templates directory shipped with the CLI.
 */
function getTemplatesDir(): string | null {
  const __filename = new URL(import.meta.url).pathname;
  const __dirname = path.dirname(__filename);
  const candidates = [
    path.join(__dirname, '..', '..', '..', 'templates', 'paradigm'),
    path.join(__dirname, '..', '..', 'templates', 'paradigm'),
    path.join(__dirname, '..', 'templates', 'paradigm'),
  ];

  for (const p of candidates) {
    if (fs.existsSync(p)) return p;
  }
  return null;
}

export { getTemplatesDir };
