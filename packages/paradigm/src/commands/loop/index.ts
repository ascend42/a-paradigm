/**
 * #loop-cli — `paradigm loop new|validate|list` (docs/specs/gnomon-loops.md §5; build plan LP1).
 *
 * Authoring side of Gnomon loops: `.paradigm/loops/<id>.yaml` is validated and compiled by #loop-schema
 * (`@a-company/gnomon/loops`, through #loop-files) into `<id>.loop.json`, the only form the kernel reads.
 * Writing or validating a file never makes a loop run: Gnomon runs a loop only after a human trusts its exact
 * content hash (`gnomon loop trust`, LP2).
 */
import * as fs from 'fs';
import * as path from 'path';
import * as yaml from 'js-yaml';
import { gitSpawnRead } from '../../../../paradigm-mcp/src/utils/safe-git.js';
import { out, success, warn, error, dim, header, kv, json } from '../../utils/cli-output.js';
import {
  defaultTemplateFlow,
  issueLines,
  listLoops,
  orphanLoopJson,
  validateAllLoops,
  validateLoopFile,
  writeLoop,
  isLoopId,
  loopYamlPath,
  type LoopFileResult,
} from '../../../../paradigm-mcp/src/utils/loop-files.js';
import {
  isTemplateName,
  loopTemplate,
  LOOP_TEMPLATE_NAMES,
  TemplateParamError,
} from '../../../../paradigm-mcp/src/utils/loop-templates.js';
import { log as libraryLog } from '../../../../paradigm-mcp/src/utils/mcp-logger.js';
import { buildFlowIndex } from '../../../../paradigm-mcp/src/utils/flow-index-build.js';
import { MIGRATE_STATE_MAX } from '../../../../paradigm-mcp/src/utils/migrate-state.js';
import type { DriftResult } from '../../../../paradigm-mcp/src/types/aspect-graph.js';

export interface LoopCliOptions {
  json?: boolean;
  /** Project root (default: cwd). */
  root?: string;
}

const TRUST_HINT = 'Nothing runs until you trust this exact definition in Gnomon.';

/** Library INFO lines (#loop-files) go to stderr for MCP use; on the CLI only cli-output lines show (as #brain-cli). */
function quiet(): void {
  if (process.env.LOG_LEVEL) return;
  (libraryLog as unknown as { level: string }).level = 'warn';
}

function printResult(r: LoopFileResult): void {
  if (r.ok) {
    success(`${r.file} is valid${r.compiledFile ? ` → ${r.compiledFile}` : ''}`);
  } else {
    error(`${r.file}: ${r.errors.length} problem${r.errors.length === 1 ? '' : 's'}`);
    for (const line of issueLines(r.errors)) out(`  ${line}`);
    if (r.removedStale) dim(`  removed the stale ${r.id}.loop.json (the kernel never reads a definition the YAML no longer says)`);
  }
  for (const line of issueLines(r.warnings)) warn(`  ${line}`);
}

/**
 * paradigm loop new <id> [--template flow-health|green|watch|tidy] [--flow $id] [--dir <path>]
 * (`--example` is the older name of `--template`).
 */
export async function loopNewCommand(
  id: string,
  options: LoopCliOptions & { template?: string; example?: string; flow?: string; dir?: string } = {},
): Promise<void> {
  quiet();
  const root = options.root ?? process.cwd();
  if (!isLoopId(id)) {
    error('A loop id is kebab-case, 64 characters at most (for example: nightly-typecheck).');
    process.exitCode = 1;
    return;
  }
  const template = options.template ?? options.example;
  if (template !== undefined && !isTemplateName(template)) {
    error(`--template is one of: ${LOOP_TEMPLATE_NAMES.join(', ')}`);
    process.exitCode = 1;
    return;
  }
  let text: string;
  try {
    text = loopTemplate(id, template, { flow: options.flow ?? defaultTemplateFlow(root), ...(options.dir !== undefined ? { dir: options.dir } : {}) });
  } catch (e) {
    if (!(e instanceof TemplateParamError)) throw e;
    error(e.message);
    process.exitCode = 1;
    return;
  }
  const r = writeLoop(root, 'create', { id, yaml: text });
  if (options.json) {
    json(r);
    if ('error' in r || !r.ok) process.exitCode = 1;
    return;
  }
  if ('error' in r) {
    error(r.error);
    process.exitCode = 1;
    return;
  }
  if (!r.ok) {
    printResult(r);
    process.exitCode = 1;
    return;
  }
  success(`Created ${r.file}${template ? ` from the ${template} template` : ''}`);
  kv('compiled', r.compiledFile ?? '');
  for (const line of issueLines(r.warnings)) warn(line);
  dim(TRUST_HINT);
}

/**
 * paradigm loop validate [file|id] [--all] — writes each compiled .loop.json on success. A file must sit directly
 * in .paradigm/loops/ (Aegis LP1 #6); --all (the default with no file) also removes orphan compiled JSON.
 */
export async function loopValidateCommand(file: string | undefined, options: LoopCliOptions & { all?: boolean } = {}): Promise<void> {
  quiet();
  const root = options.root ?? process.cwd();
  let results: LoopFileResult[];
  let removedOrphans: string[] = [];
  try {
    if (file && !options.all) {
      const target = isLoopId(file) ? loopYamlPath(root, file) : path.resolve(root, file);
      results = [validateLoopFile(root, target)];
    } else {
      const all = validateAllLoops(root);
      results = all.results;
      removedOrphans = all.removedOrphans;
    }
  } catch (e) {
    error((e as Error).message);
    process.exitCode = 1;
    return;
  }
  const ok = results.every((r) => r.ok);
  if (!ok) process.exitCode = 1;
  if (options.json) {
    json({ ok, results, removedOrphans });
    return;
  }
  for (const o of removedOrphans) dim(`removed ${o} (its YAML is gone)`);
  if (results.length === 0) {
    dim('No loops in .paradigm/loops/. Create one with: paradigm loop new <id> --template flow-health');
    return;
  }
  header('Loops');
  for (const r of results) printResult(r);
  if (ok) dim(TRUST_HINT);
}

/** paradigm loop list */
export async function loopListCommand(options: LoopCliOptions = {}): Promise<void> {
  quiet();
  const root = options.root ?? process.cwd();
  let loops: ReturnType<typeof listLoops>;
  let orphans: string[];
  try {
    loops = listLoops(root);
    orphans = orphanLoopJson(root);
  } catch (e) {
    error((e as Error).message);
    process.exitCode = 1;
    return;
  }
  if (options.json) {
    json({ loops, orphans });
    return;
  }
  for (const o of orphans) warn(`${o} has no YAML (run paradigm loop validate --all to remove it)`);
  if (loops.length === 0) {
    dim('No loops in .paradigm/loops/. Create one with: paradigm loop new <id> --template flow-health');
    return;
  }
  header(`Loops (${loops.length})`);
  for (const l of loops) {
    const state = l.refused ? `refused: ${l.refused}` : !l.ok ? `invalid (${l.errorCount})` : l.compiled === 'fresh' ? 'valid' : l.compiled === 'stale' ? 'valid, compiled JSON stale' : 'valid, not compiled';
    out(`  ${l.id}${l.title ? ` — ${l.title}` : ''}`);
    kv('  state', state);
    if (l.autonomy) kv('  autonomy', l.autonomy);
    kv('  triggers', l.triggers.length ? l.triggers.join(', ') : 'manual');
  }
  if (loops.some((l) => l.compiled !== 'fresh' && l.ok)) dim('Run paradigm loop validate --all to refresh the compiled JSON.');
}

/** The builtins a loop check node may name (#loop-schema LOOP_BUILTINS); Gnomon runs them through this command. */
export const LOOP_BUILTIN_NAMES = [
  'paradigm.flow-check', 'paradigm.flow-affected', 'paradigm.ripple', 'paradigm.purpose-validate',
  'paradigm.drift', 'paradigm.reindex', 'git.clean',
] as const;
export type LoopBuiltinName = (typeof LOOP_BUILTIN_NAMES)[number];

export interface LoopBuiltinResult {
  builtin: string;
  ok: boolean;
  passed: number;
  failed: number;
  error?: string;
  result?: unknown;
}

const num = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) ? v : 0);

/** The project file format this checker reads: `version` in .paradigm/migrate.yaml. */
export const CHECKER_FORMAT = '1.0';

/** A check that finds no aspect data is an error (exit 2), never a pass. */
export const DRIFT_NOT_BUILT = "this project's aspect data has not been built";
export const NO_PARADIGM_FILES = 'This project has no Paradigm files, so this check has nothing to look at.';

/** `version` from .paradigm/migrate.yaml (the record of the project's file format), or null. */
function projectFormat(root: string): string | null {
  const file = path.join(root, '.paradigm', 'migrate.yaml');
  try {
    if (!fs.existsSync(file) || fs.statSync(file).size > MIGRATE_STATE_MAX) return null;
    const data = yaml.load(fs.readFileSync(file, 'utf8')) as { version?: unknown } | null;
    return data && data.version !== undefined && data.version !== null ? String(data.version) : null;
  } catch {
    return null;
  }
}

/** True when format `v` (major.minor) is newer than `known`. An unparseable version is not called newer. */
function formatIsNewer(v: string, known: string): boolean {
  const parse = (s: string): [number, number] | null => {
    const m = /^(\d+)(?:\.(\d+))?/.exec(s);
    return m ? [Number(m[1]), Number(m[2] ?? 0)] : null;
  };
  const a = parse(v);
  const b = parse(known);
  if (!a || !b) return false;
  return a[0] > b[0] || (a[0] === b[0] && a[1] > b[1]);
}

/** Why this checker cannot read the project's Paradigm files, or null when it can. */
function unreadableProjectReason(root: string, purposeFiles: readonly string[]): string | null {
  if (!fs.existsSync(path.join(root, '.paradigm')) && !fs.existsSync(path.join(root, 'portal.yaml')) && purposeFiles.length === 0) {
    return NO_PARADIGM_FILES;
  }
  const format = projectFormat(root);
  if (format !== null && formatIsNewer(format, CHECKER_FORMAT)) {
    return `this project's Paradigm files are format ${format}, newer than this checker reads (format ${CHECKER_FORMAT}); update Paradigm`;
  }
  return null;
}

/** The aspect ids a drift check is scoped to (`aspectId` and/or `symbols` in --args), or undefined for all. */
function driftScope(args: Record<string, unknown>): { ids?: string[]; error?: string } {
  const ids: string[] = [];
  if (args.aspectId !== undefined) {
    if (typeof args.aspectId !== 'string') return { error: '--args aspectId must be a symbol id' };
    ids.push(args.aspectId);
  }
  if (args.symbols !== undefined) {
    if (!Array.isArray(args.symbols) || !args.symbols.every((s) => typeof s === 'string')) {
      return { error: '--args symbols must be a list of symbol ids' };
    }
    ids.push(...(args.symbols as string[]));
  }
  if (args.aspectId === undefined && args.symbols === undefined) return {};
  // aspect ids are stored with one leading '~'
  return { ids: ids.map((s) => (s.startsWith('~') ? s : `~${s}`)) };
}

/** Why an anchor the offline drift check left unverified cannot be judged. */
function unverifiedReason(r: { path: string; startLine: number; endLine: number; unverified?: string }): string {
  const where = `${r.path}:${r.startLine}-${r.endLine}`;
  return r.unverified === 'needs-git'
    ? `${where} may have moved; only git can place it, and this check does not run git`
    : `${where} has no recorded baseline, so its drift cannot be judged here; run the aspect drift check in the project once to record it`;
}

/**
 * paradigm.drift: the code anchors checked against their recorded hashes, read-only. Git is never run and nothing is
 * saved. Data that is missing, empty or only judged by git is an error (exit 2), never a pass.
 */
async function driftBuiltin(root: string, args: Record<string, unknown>): Promise<LoopBuiltinResult> {
  const name = 'paradigm.drift';
  const fail = (error: string): LoopBuiltinResult => ({ builtin: name, ok: false, passed: 0, failed: 0, error });
  const scope = driftScope(args);
  if (scope.error) return fail(scope.error);
  if (!fs.existsSync(path.join(root, '.paradigm', 'aspect-graph.db'))) return fail(DRIFT_NOT_BUILT);

  const { openAspectGraph, closeAspectGraph, checkDrift } = await import('../../../../paradigm-mcp/src/utils/aspect-graph.js');
  const { readDriftThresholds } = await import('../../../../paradigm-mcp/src/tools/aspect-graph.js');
  let db: Awaited<ReturnType<typeof openAspectGraph>>;
  try {
    db = await openAspectGraph(root);
  } catch (e) {
    return fail(`the aspect data could not be read: ${(e as Error).message.slice(0, 200)}`);
  }
  let results: DriftResult[];
  const { suggestThreshold, healThreshold } = readDriftThresholds(root);
  try {
    results = checkDrift(db, root, undefined, false, suggestThreshold, healThreshold, { offline: true, aspectIds: scope.ids });
  } catch (e) {
    return fail(`the aspect data could not be checked: ${(e as Error).message.slice(0, 200)}`);
  } finally {
    closeAspectGraph(db);
  }
  if (results.length === 0) {
    return fail(scope.ids ? `the named symbols have no code anchor (${scope.ids.join(', ')})` : DRIFT_NOT_BUILT);
  }
  const unverified = results.find((r) => r.status === 'unverified');
  if (unverified) return fail(unverifiedReason(unverified));

  const count = (status: string) => results.filter((r) => r.status === status).length;
  const clean = count('clean');
  const cosmetic = count('cosmetic');
  const shifted = count('shifted');
  const modified = count('modified');
  const missing = count('missing');
  const relocated = count('relocated');
  const report = {
    ...(scope.ids ? { scope: scope.ids } : { scope: 'all' }),
    totalAnchors: results.length,
    clean,
    cosmetic,
    shifted,
    modified,
    missing,
    status: modified > 0 || missing > 0 || relocated > 0 ? 'drift-detected' : cosmetic > 0 || shifted > 0 ? 'clean-with-heals' : 'clean',
    results: results.map((r) => ({
      aspectId: r.aspectId,
      path: r.path,
      startLine: r.startLine,
      endLine: r.endLine,
      status: r.status,
      resolvedBy: r.resolvedBy,
      exists: r.exists,
    })),
  };
  // a relocation is drift: the check does not move anchors, so the anchor stays where it was
  const failed = modified + missing + relocated;
  return { builtin: name, ok: failed === 0, passed: clean + cosmetic + shifted, failed, result: report };
}

/** Run one builtin against `root` through the existing MCP handlers (never reimplemented) and count pass/fail. */
export async function runLoopBuiltin(name: string, root: string, args: Record<string, unknown> = {}): Promise<LoopBuiltinResult> {
  if (!(LOOP_BUILTIN_NAMES as readonly string[]).includes(name)) {
    return { builtin: name, ok: false, passed: 0, failed: 0, error: `unknown builtin (one of: ${LOOP_BUILTIN_NAMES.join(', ')})` };
  }
  const done = (passed: number, failed: number, result: unknown): LoopBuiltinResult => ({ builtin: name, ok: failed === 0, passed, failed, result });
  const errorOf = (r: unknown): string | null => (r && typeof r === 'object' && typeof (r as { error?: unknown }).error === 'string' ? (r as { error: string }).error : null);
  try {
    if (name === 'git.clean') {
      const g = gitSpawnRead(['-c', 'core.fsmonitor=false', 'status', '--porcelain'], { cwd: root, encoding: 'utf8' });
      if (g.status !== 0) return { builtin: name, ok: false, passed: 0, failed: 0, error: `git status failed: ${(g.stderr || String(g.error ?? '')).trim().slice(0, 300)}` };
      const lines = g.stdout.split('\n').filter(Boolean);
      return done(lines.length ? 0 : 1, lines.length, { dirty: lines });
    }
    const { loadProjectContext } = await import('../../../../paradigm-mcp/src/utils/index-loader.js');
    const ctx = await loadProjectContext(root);
    const unreadable = unreadableProjectReason(root, ctx.aggregation.purposeFiles);
    if (unreadable) return { builtin: name, ok: false, passed: 0, failed: 0, error: unreadable };
    if (name === 'paradigm.drift') return await driftBuiltin(root, args);
    let text: string;
    switch (name as LoopBuiltinName) {
      case 'paradigm.flow-check':
      case 'paradigm.flow-affected': {
        // The flows come from the .purpose files now, not from a saved .paradigm/flow-index.json (which may be old or missing).
        ctx.flowIndex = buildFlowIndex(root, ctx.aggregation.purposeFiles);
        const { handleFlowTool } = await import('../../../../paradigm-mcp/src/tools/flows.js');
        text = (await handleFlowTool(name === 'paradigm.flow-check' ? 'paradigm_flow_check' : 'paradigm_flows_affected', args, ctx)).text;
        break;
      }
      case 'paradigm.ripple': {
        ctx.flowIndex = buildFlowIndex(root, ctx.aggregation.purposeFiles);
        const { handleRippleTool } = await import('../../../../paradigm-mcp/src/tools/ripple.js');
        // A loop check reads; it never saves the import scan (#command-policy).
        text = (await handleRippleTool('paradigm_ripple', args, ctx, { buildEdges: 'memory' })).text;
        break;
      }
      case 'paradigm.purpose-validate': {
        const { handlePurposePortalTool } = await import('../../../../paradigm-mcp/src/tools/purpose-portal.js');
        text = (await handlePurposePortalTool('paradigm_purpose_validate', args, ctx, async () => {})).text;
        break;
      }
      default: {
        const { handleReindexTool } = await import('../../../../paradigm-mcp/src/tools/reindex.js');
        // a check writes inside the project only: the machine-home note index and upkeep state are not its to write
        text = (await handleReindexTool('paradigm_reindex', args, ctx, () => loadProjectContext(root), { machineHome: false })).text;
      }
    }
    let r: Record<string, unknown>;
    try {
      r = JSON.parse(text) as Record<string, unknown>;
    } catch {
      return { builtin: name, ok: false, passed: 0, failed: 0, error: text.slice(0, 300) };
    }
    const e = errorOf(r);
    if (e) return { builtin: name, ok: false, passed: 0, failed: 0, error: e, result: r };
    switch (name as LoopBuiltinName) {
      case 'paradigm.flow-check':
        return done(num(r.validFlows), num(r.invalidFlows), r);
      case 'paradigm.flow-affected':
        return done(num(r.totalFlows), 0, r);
      case 'paradigm.ripple':
        return done(num((r.summary as Record<string, unknown> | undefined)?.totalAffected), 0, r);
      case 'paradigm.purpose-validate': {
        const files = Array.isArray(r.results) ? (r.results as Array<{ valid?: boolean }>) : [];
        return done(files.filter((f) => f.valid !== false).length, files.filter((f) => f.valid === false).length, r);
      }
      default:
        return done(num(r.symbolCount), num(r.issues), r);
    }
  } catch (err) {
    return { builtin: name, ok: false, passed: 0, failed: 0, error: (err as Error).message };
  }
}

/**
 * paradigm loop builtin <name> --json [--args <json>] — the thin wrapper Gnomon's #loop-check runs as
 * `node <pinned paradigm cli> loop builtin <name> --json` inside the loop-check sandbox (gnomon-loops.md §2).
 * Prints one JSON object {builtin, ok, passed, failed, error?, result}; exit 0 pass, 1 fail, 2 error.
 */
export async function loopBuiltinCommand(name: string, options: LoopCliOptions & { args?: string } = {}): Promise<void> {
  quiet();
  const root = options.root ?? process.cwd();
  let args: Record<string, unknown> = {};
  if (options.args !== undefined) {
    try {
      const parsed = JSON.parse(options.args) as unknown;
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('not an object');
      args = parsed as Record<string, unknown>;
    } catch {
      const r: LoopBuiltinResult = { builtin: name, ok: false, passed: 0, failed: 0, error: '--args must be a JSON object' };
      if (options.json) json(r);
      else error(r.error!);
      process.exitCode = 2;
      return;
    }
  }
  const r = await runLoopBuiltin(name, root, args);
  process.exitCode = r.error ? 2 : r.ok ? 0 : 1;
  if (options.json) {
    json(r);
    return;
  }
  if (r.error) {
    error(`${name}: ${r.error}`);
    return;
  }
  (r.ok ? success : warn)(`${name}: ${r.passed} passed, ${r.failed} failed`);
}
