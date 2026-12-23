/**
 * Migrate MCP tools (#migrate-tools) — "update this project" as one call.
 *
 * One on-demand family, `paradigm_migrate` (activation key `migrate`), so the
 * default tools list does not grow:
 *
 *   status  read-only and local: the CLI version the project was last migrated
 *           with, the pending step count the installed CLI last measured, and
 *           the worklist counts. Reads records only (#migrate-state): no step
 *           runs, no process starts, nothing is written.
 *   apply   a WRITE: runs the project migration. The steps live in the CLI
 *           (paradigm-mcp must not import it), so this starts the CLI that
 *           ships in the same package, `paradigm migrate --apply --json`, and
 *           returns its report: the same code path as the command line.
 *           Project scope only: never home steps (the 9.0 home steps run only
 *           from `paradigm migrate --home` in a terminal; a pending count is
 *           returned as `homePending`), never --all, never a commit, never a
 *           branch of its own. It refuses on the default branch unless
 *           `allowDefaultBranch: true`.
 */
import { execFile } from 'child_process';
import * as fs from 'fs';
import * as path from 'path';
import { fileURLToPath } from 'url';
import type { ProjectContext } from '../utils/index-loader.js';
import { gnomonStaged } from '../utils/gnomon-staged.js';
import { readMigrateStatus } from '../utils/migrate-state.js';
import { log } from '../utils/mcp-logger.js';

export function getMigrateToolsList() {
  return [
    {
      name: 'paradigm_migrate_status',
      description: 'Is this project behind the installed Paradigm? Returns the version it was last migrated with, pending step count and worklist counts. Read-only. ~150 tokens.',
      inputSchema: { type: 'object' as const, properties: {} },
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true },
    },
    {
      name: 'paradigm_migrate_apply',
      description: 'Update this project to the installed Paradigm: pending migration steps, instruction files, hooks, reindex (the same run as `paradigm migrate --apply`). Writes project files on the current branch; never commits, never pushes. Refuses on the default branch unless allowDefaultBranch is true. ~400 tokens.',
      inputSchema: {
        type: 'object' as const,
        properties: {
          allowDefaultBranch: { type: 'boolean', description: 'Apply even when the repository is on its default branch.' },
        },
      },
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true },
    },
  ];
}

interface OwnPackage {
  version: string;
  /** The `paradigm` CLI entry of the package this server runs from; null when it is not the CLI package (a source run). */
  cliEntry: string | null;
}

let ownPackage: OwnPackage | undefined;

/** The package this server runs from: @a-company/paradigm when installed (the server ships inside the CLI package). */
export function resolveOwnPackage(): OwnPackage {
  if (ownPackage) return ownPackage;
  let dir = path.dirname(fileURLToPath(import.meta.url));
  for (let i = 0; i < 6; i++) {
    try {
      const pkg = JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8')) as { name?: string; version?: string; bin?: string | Record<string, string> };
      if (typeof pkg.name === 'string' && pkg.name.startsWith('@a-company/paradigm') && typeof pkg.version === 'string') {
        const bin = typeof pkg.bin === 'string' ? pkg.bin : pkg.bin?.paradigm;
        const entry = pkg.name === '@a-company/paradigm' && bin ? path.resolve(dir, bin) : null;
        ownPackage = { version: pkg.version, cliEntry: entry && fs.existsSync(entry) ? entry : null };
        return ownPackage;
      }
    } catch { /* keep walking up */ }
    dir = path.dirname(dir);
  }
  ownPackage = { version: 'unknown', cliEntry: null };
  return ownPackage;
}

/** How to start the CLI: [command, leading args]. $PARADIGM_CLI_ENTRY (a script run with this node) wins, then the CLI in this package, then `paradigm` on PATH. */
export function cliCommand(env: NodeJS.ProcessEnv = process.env): [string, string[]] {
  if (env.PARADIGM_CLI_ENTRY) return [process.execPath, [env.PARADIGM_CLI_ENTRY]];
  const own = resolveOwnPackage().cliEntry;
  if (own) return [process.execPath, [own]];
  return ['paradigm', []];
}

function runCli(rootDir: string, args: string[]): Promise<{ stdout: string; stderr: string; code: number | null; failed?: string }> {
  const [command, lead] = cliCommand();
  return new Promise((resolve) => {
    execFile(command, [...lead, ...args], { cwd: rootDir, encoding: 'utf8', timeout: 300_000, maxBuffer: 16 * 1024 * 1024, windowsHide: true }, (err, stdout, stderr) => {
      const e = err as (NodeJS.ErrnoException & { code?: number | string }) | null;
      if (e && typeof e.code === 'string') return resolve({ stdout, stderr, code: null, failed: e.code === 'ENOENT' ? 'the paradigm CLI was not found' : e.message });
      resolve({ stdout, stderr, code: e ? (typeof e.code === 'number' ? e.code : 1) : 0 });
    });
  });
}

const NEXT_SESSION = 'Hook scripts and settings entries are read when a session starts: changes to them take effect in the next session.';

export async function handleMigrateTool(
  name: string,
  args: Record<string, unknown>,
  ctx: ProjectContext,
  reloadContext?: () => Promise<void>,
): Promise<{ handled: boolean; text: string }> {
  if (name === 'paradigm_migrate_status') {
    const status = await readMigrateStatus(ctx.rootDir, resolveOwnPackage().version);
    return {
      handled: true,
      text: JSON.stringify({
        ...status,
        next: status.pending === 0 && status.worklist.total === 0
          ? 'Up to date.'
          : status.pending
            ? "Call paradigm_migrate({op:'apply'}) on a branch, or run `paradigm migrate --dry-run` first."
            : status.pending === null ? 'Run `paradigm migrate --dry-run` to list pending steps.' : 'Work the list: `paradigm migrate --worklist --next 5`.',
      }, null, 2),
    };
  }

  if (name === 'paradigm_migrate_apply') {
    // The staged Gnomon mode runs no other program.
    if (gnomonStaged()) {
      return { handled: true, text: JSON.stringify({ error: 'not-available-staged', fix: 'Run `paradigm migrate` in a terminal.' }, null, 2) };
    }
    const cliArgs = ['migrate', '--apply', '--json', ...(args.allowDefaultBranch === true ? [] : ['--refuse-default-branch'])];
    const run = await runCli(ctx.rootDir, cliArgs);
    if (run.failed) {
      log.component('#migrate-tools').warn('Migration could not start', { reason: run.failed });
      return { handled: true, text: JSON.stringify({ error: 'cli-not-started', reason: run.failed, fix: 'Run `paradigm migrate --apply` in a terminal.' }, null, 2) };
    }
    let report: Record<string, unknown>;
    try {
      report = JSON.parse(run.stdout.slice(run.stdout.indexOf('{'))) as Record<string, unknown>;
    } catch {
      return { handled: true, text: JSON.stringify({ error: 'migrate-failed', exitCode: run.code, output: (run.stderr || run.stdout).trim().slice(-600) }, null, 2) };
    }
    if (typeof report.refused === 'string') {
      return {
        handled: true,
        text: JSON.stringify({
          applied: false,
          refused: report.refused,
          // The CLI also refuses a `.paradigm` that is a symbolic link or resolves outside the project: a branch does not fix that.
          fix: /default branch/.test(report.refused)
            ? 'Switch to a branch and call again, or pass allowDefaultBranch: true. This tool never creates a branch or commits.'
            : 'Nothing was written. Fix what the refusal names, then call again.',
        }, null, 2),
      };
    }
    // The index was rebuilt on disk: load it.
    try { await reloadContext?.(); } catch { /* the next call reloads */ }
    const steps = Array.isArray(report.steps) ? (report.steps as Array<Record<string, unknown>>) : [];
    log.component('#migrate-tools').info('Project migrated', { applied: steps.filter((s) => s.status === 'applied').length, errors: report.errors });
    return {
      handled: true,
      text: JSON.stringify({
        applied: true,
        cliVersion: report.cliVersion,
        migratedWith: report.migratedWith,
        steps: steps.map((s) => ({ id: s.id, status: s.status, message: s.message })),
        filesChanged: report.filesChanged,
        filesLeft: report.filesLeft,
        backups: report.backups,
        worklist: report.worklist,
        ...(report.homePending ? { homePending: report.homePending, home: 'Home steps are not run from here: `paradigm migrate --home` in a terminal.' } : {}),
        errors: report.errors,
        committed: false,
        note: NEXT_SESSION,
      }, null, 2),
    };
  }

  return { handled: false, text: '' };
}
