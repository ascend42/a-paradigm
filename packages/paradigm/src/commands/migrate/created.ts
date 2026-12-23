/**
 * A project `paradigm init` or `paradigm shift` has just created is current
 * by definition (#migrate-created, Paradigm 9.0 phase 1 fix pass).
 *
 * Before this, a new project had no `.paradigm/migrate.yaml`, so `paradigm
 * doctor` and every SessionStart told it "this project has never been
 * migrated (13 steps pending)": the steps that brought OLDER projects up to
 * the current layout were being offered to a project that was created with
 * it.
 *
 *   recordCreatedProject   writes migrate.yaml: this CLI's version, a
 *                          `created` stamp, every versioned step marked as not
 *                          needed (the layout it would add is made on first
 *                          use, or was written by init), and the hash of each
 *                          template doc init installed.
 *   settleCreatedProject   runs the evergreen steps that still have work
 *                          (the reindex) and writes the status cache the
 *                          SessionStart hook reads.
 *
 * Neither touches a project that already has a migrate.yaml: that is a
 * project an earlier version made, and `paradigm migrate` owns it.
 */

import { createHash } from 'crypto';
import * as fs from 'fs';
import * as path from 'path';
import { CLI_VERSION, loadMigrationState, stepsFor } from './detector.js';
import { planTemplateDocs } from './migrations.js';
import { migrateRoot, saveMigrationState } from './runner.js';
import type { MigrationState, MigrationStep } from './types.js';

export interface CreatedRecord {
  /** False when the project already had a migrate.yaml (nothing was written). */
  recorded: boolean;
  /** Versioned steps marked as not needed. */
  notNeeded: string[];
}

/** Record a just-created project as current. No-op when a migrate.yaml exists. Never throws. */
export async function recordCreatedProject(rootDir: string, registry?: readonly MigrationStep[]): Promise<CreatedRecord> {
  const none: CreatedRecord = { recorded: false, notNeeded: [] };
  try {
    if (!fs.existsSync(path.join(rootDir, '.paradigm')) || loadMigrationState(rootDir)) return none;
    const now = new Date().toISOString();
    const versioned = stepsFor('project', registry).filter((s) => s.introducedIn !== 'evergreen');
    const templates: Record<string, string> = {};
    const plan = await planTemplateDocs(rootDir, {});
    for (const rel of plan.unrecorded) {
      templates[rel] = createHash('sha256').update(fs.readFileSync(path.join(rootDir, '.paradigm', rel), 'utf8')).digest('hex');
    }
    const state: MigrationState = {
      version: '1.0',
      cliVersion: CLI_VERSION,
      lastMigrated: now,
      created: { cliVersion: CLI_VERSION, at: now },
      applied: versioned.map((s) => ({ id: s.id, appliedAt: now, cliVersion: CLI_VERSION, notNeeded: true })),
      templates,
    };
    saveMigrationState(rootDir, state);
    return { recorded: true, notNeeded: versioned.map((s) => s.id) };
  } catch {
    return none;
  }
}

/**
 * Bring the evergreen steps of a just-created project to "nothing pending"
 * and write the status cache. Only for a project whose migrate.yaml says it
 * was created by this CLI version. Returns the ids still pending (a step that
 * failed), or null when the project is not one this function settles.
 */
export async function settleCreatedProject(rootDir: string, registry?: readonly MigrationStep[]): Promise<string[] | null> {
  try {
    const state = loadMigrationState(rootDir);
    if (!state?.created || state.created.cliVersion !== CLI_VERSION) return null;
    const { report } = await migrateRoot(rootDir, { apply: true, quiet: true, ...(registry ? { registry } : {}) });
    return report.steps.filter((s) => s.status === 'error' || s.status === 'manual').map((s) => s.id);
  } catch {
    return null;
  }
}
