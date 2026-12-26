/**
 * paradigm migrate — types for version-aware project migration
 */

/**
 * Where a step runs. `project`: once in each project, against `<root>/.paradigm`.
 * `home`: once per machine, against `~/.paradigm` (the agent roster, notebooks,
 * user habits), never per project. Both receive a `rootDir` whose `.paradigm/`
 * folder is the data directory (the project root, or the user's home folder),
 * so one transform can serve both scopes.
 */
export type MigrationScope = 'project' | 'home';

export type MigrationCategory = 'directory' | 'config' | 'template' | 'hook' | 'schema' | 'format' | 'agent' | 'docs';

/** One thing a command cannot do by itself: left for a person or an agent. */
export interface WorklistItem {
  /** Stable within a step: `<kind>:<target>` unless the step needs something finer. */
  id: string;
  /** What kind of work it is, e.g. `description-over-size`, `doc-needs-review`. */
  kind: string;
  /** A symbol (`#component`) or a path relative to the root. */
  target: string;
  why: string;
  /** Who should do it (an agent role, e.g. `documentor`). */
  role?: string;
  /** Where the fix is written, relative to the root. */
  file?: string;
}

/**
 * A worklist item with the step it came from. `derived` items are computed on
 * every read and never stored; the others were emitted by a step's apply() and
 * live in migrate.yaml until the step's stillNeeded() says they are done.
 */
export interface StoredWorklistItem extends WorklistItem {
  step: string;
  derived?: boolean;
}

export interface MigrationStep {
  id: string;
  /** A semver (`9.0.0`), or `evergreen` for a step re-checked on every run. */
  introducedIn: string;
  description: string;
  category: MigrationCategory;
  auto: boolean;
  /** Default `project`. */
  scope?: MigrationScope;
  /**
   * A follow-up (regenerated instruction files, the reindex): skipped by
   * `--no-sync`, which `paradigm shift` passes because it runs them itself.
   */
  followUp?: boolean;
  check(rootDir: string, ctx?: MigrationContext): Promise<MigrationCheckResult>;
  apply(rootDir: string, options: MigrateOptions, ctx?: MigrationContext): Promise<MigrationApplyResult>;
  /**
   * Worklist items that can be DERIVED from the tree as it is now. Called on
   * every read (`--worklist`, doctor, the run summary), never stored, so they
   * cannot go stale. Read-only.
   */
  derive?(rootDir: string, ctx?: MigrationContext): Promise<WorklistItem[]>;
  /**
   * For items this step EMITS from apply() (things only the step can know, such
   * as a hand-edited file it left alone): whether the item still needs doing.
   * A stored item is dropped from every read as soon as this returns false,
   * and from migrate.yaml on the next applying run. A step that emits items
   * must define it. Read-only.
   */
  stillNeeded?(rootDir: string, item: WorklistItem): Promise<boolean> | boolean;
}

/**
 * RULE for every `home` step (Paradigm 9.0 spec, update mechanism, difference 2):
 * the home it leaves must still be read correctly by the PREVIOUS release,
 * because `~/.paradigm` is shared by every project on the machine, including
 * ones still on the older CLI. A home step may add keys and may move files to
 * the backup; it may not change the meaning of a key the previous release
 * reads, nor remove one it requires. Each release that ships a home step ships
 * a test that loads the migrated home with the previous release's loaders.
 * Home steps never run from a project migrate: only `paradigm migrate --home`
 * and `paradigm migrate --all --apply` run them.
 */
export type HomeStepRule = 'readable-by-previous-release';

/** What a step is told about the run it is part of. */
export interface MigrationContext {
  scope: MigrationScope;
  /** Steps already applied in this run (the reindex step runs when any did). */
  appliedThisRun: string[];
  /**
   * A dry run only: the steps that would apply in this run. A follow-up check
   * (the reindex) reads them as applied, so a dry run lists the follow-ups an
   * applied run would run. Never written.
   */
  wouldApply?: string[];
  /** The stored state before this run; null on a first run. */
  state: MigrationState | null;
  cliVersion: string;
  /** `--verbose`: a step shows its file-by-file list after its grouped lines. */
  verbose?: boolean;
  /**
   * Where this run's backups go: `<root>/.paradigm/migrate-backup/<cli version>-<timestamp>/`
   * (the project's, or `~/.paradigm/migrate-backup/...` for a home step). Not created
   * until a step calls `backupFile`; a run that changes nothing makes none.
   */
  backupDir: string;
  /** The person said yes to permission entries that allow more than the ones they replace (MigrateOptions). */
  allowWiderPermissions?: boolean;
}

export interface MigrationCheckResult {
  needed: boolean;
  reason: string;
  details?: string[];
}

export interface MigrationApplyResult {
  status: 'applied' | 'skipped' | 'error';
  message: string;
  filesCreated?: string[];
  filesModified?: string[];
  /** Files left alone on purpose (user text), shown in the summary. */
  filesLeft?: string[];
  /** Merged into the stored state's `templates` (install hashes); the runner saves it. */
  templates?: Record<string, string>;
  /** Items only this step can know; stored in migrate.yaml until the step's stillNeeded() clears them. */
  worklist?: WorklistItem[];
}

export interface MigrationState {
  version: string;
  /** The CLI version this root was last migrated with. */
  cliVersion: string;
  lastMigrated: string;
  /**
   * Set when `paradigm init` or `paradigm shift` created the project with this
   * version (#migrate-created): the project started current, so it was never
   * "never migrated". Absent for a project an earlier version made.
   */
  created?: { cliVersion: string; at: string };
  /** `notNeeded`: recorded at creation, not run: the project was created with the layout the step adds. */
  applied: { id: string; appliedAt: string; cliVersion: string; notNeeded?: boolean }[];
  /**
   * sha256 of each template doc as Paradigm last wrote it (key: path relative
   * to `.paradigm/`). A file that still has this hash holds no user text and
   * is refreshed; any other differing file is left and listed for review.
   */
  templates?: Record<string, string>;
  /** Step-emitted worklist items (derived items are never stored). */
  worklist?: StoredWorklistItem[];
}

export interface MigrateOptions {
  dryRun?: boolean;
  apply?: boolean;
  force?: boolean;
  only?: string[];
  category?: string;
  noSync?: boolean;
  /**
   * `--allow-wider-permissions`: a person's yes to allow entries that grant more
   * than the retired ones they replace. One project at a time, never `--all`.
   */
  allowWiderPermissions?: boolean;
  verbose?: boolean;
  list?: boolean;
  quiet?: boolean;
  /** Print one JSON document (the MigrateReport) and nothing else. */
  json?: boolean;
  /** Read-only: pending steps and worklist counts. */
  status?: boolean;
  /** Print the worklist grouped by kind. */
  worklist?: boolean;
  /** With --worklist: print the first <n> items as a prompt-ready batch. */
  next?: string | number;
  /** Run the home-scope steps (`~/.paradigm`), not the project's. */
  home?: boolean;
  /** Every Paradigm project on this machine (dry run unless `apply`). */
  all?: boolean;
  /** `--all`: scan these directories instead of the known projects. */
  root?: string[];
  /** `--all --apply`: migrate a project with uncommitted tracked changes. */
  allowDirty?: boolean;
  /**
   * `--branch`: work on `paradigm/migrate-<cli version>` (the default under
   * `--all --apply`; `--no-branch`, false, stays on the current branch there).
   * A single-project migrate uses the current branch unless this is true.
   */
  branch?: boolean;
  /** Refuse to apply on the repository's default branch (the MCP apply op, and PARADIGM_TRIAL=1). */
  refuseDefaultBranch?: boolean;
  /** `--all --apply`: one commit per changed project. Never pushes. */
  commit?: boolean;
  /** Hidden: rewrite the SessionStart status cache and print nothing. */
  refreshStatus?: boolean;
}

export interface DetectionResult {
  configVersion: string;
  cliVersion: string;
  pendingMigrations: MigrationStep[];
  appliedIds: string[];
  health: {
    missingDirectories: string[];
    missingConfigFields: string[];
    staleTemplates: string[];
    hooksOutdated: boolean;
  };
}

/** One step's outcome in a MigrateReport. */
export interface StepReport {
  id: string;
  introducedIn: string;
  category: MigrationCategory;
  auto: boolean;
  /** A follow-up step (checked after the main steps, against what they left). */
  followUp?: boolean;
  /** `would-apply` is a dry run; `manual` needs a person. */
  status: 'applied' | 'would-apply' | 'skipped' | 'error' | 'manual';
  message: string;
  details?: string[];
}

/** MigrateReport: what one `paradigm migrate` run found and did in one root. */
export interface MigrateReport {
  root: string;
  scope: MigrationScope;
  dryRun: boolean;
  configVersion: string;
  cliVersion: string;
  /** The CLI version this root was last migrated with; null when never. */
  migratedWith: string | null;
  /** Pending before the run (auto and manual). */
  pending: number;
  steps: StepReport[];
  /** Files changed (or, in a dry run, that would change), relative to the root. */
  filesChanged: string[];
  /** Files a step left because they hold user text. */
  filesLeft: string[];
  backups: string[];
  worklist: { total: number; byKind: Record<string, number>; stored: number; derived: number };
  /** Project runs only: home steps waiting for `paradigm migrate --home` (never run from a project). */
  homePending: number;
  /** Set when the run refused to start (default branch, dirty tree under PARADIGM_TRIAL). */
  refused?: string;
  errors: number;
  /** True when the run changed nothing and nothing is pending. */
  upToDate: boolean;
}
