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
import { findPurposeParseFailures, type SymbolEntry } from '@a-company/premise-core';
import { collectRefusals, readProjectText, yamlAliasesTooLarge, type FlowSource, type ProjectFileRefusal } from '@a-company/purpose-core';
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
import { buildFlowIndex, readPurposeFlows } from '../../../../paradigm-mcp/src/utils/flow-index-build.js';
import { changedFileProblems, driftProblems, failureReason, flowProblems, validationProblems } from './reason.js';
import { MIGRATE_STATE_MAX, migrationStateProblem } from '../../../../paradigm-mcp/src/utils/migrate-state.js';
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
  /** Why a check could not judge (exit 2). */
  error?: string;
  /** The first problems of a check that judged and failed (exit 1), as plain text: see failureReason. */
  reason?: string;
  result?: unknown;
}

const num = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) ? v : 0);

/** The project file format this checker reads: `version` in .paradigm/migrate.yaml. */
export const CHECKER_FORMAT = '1.0';

/** A check that finds no aspect data is an error (exit 2), never a pass. */
export const DRIFT_NOT_BUILT = "this project's aspect data has not been built; run paradigm reindex in the project";
export const NO_PARADIGM_FILES = 'This project has no Paradigm files, so this check has nothing to look at.';
export const NO_PURPOSE_FILES = 'This project has no .purpose files to validate.';
/** flow-check in a project with no flow (item 6): the flow-health template checks one flow, so a flow must be defined. */
export const NO_FLOWS_FOUND = 'this project defines no flow, so there is nothing to check: define a flow with steps in a .purpose file (flows: with a steps list) or in .paradigm/flows.yaml, run paradigm reindex, then name it as the template flow';
export const ASPECT_DATA_STALE = "this project's aspect data is out of date: the .purpose files changed after the last reindex; run paradigm reindex";

/** `version` from .paradigm/migrate.yaml (the record of the project's file format), or null. */
function projectFormat(root: string): string | null {
  const file = path.join(root, '.paradigm', 'migrate.yaml');
  try {
    if (!fs.existsSync(file)) return null;
    const data = yaml.load(readProjectText(file, root, { maxBytes: MIGRATE_STATE_MAX })) as { version?: unknown } | null;
    return data && data.version !== undefined && data.version !== null ? String(data.version) : null;
  } catch {
    return null;
  }
}

/** True when format `v` (major.minor) is newer than `known`. */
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

/** The .purpose files that do not parse, as a reason a check that reads the project cannot judge it (exit 2), or null. */
function brokenPurposeReason(root: string, aggregation: Parameters<typeof findPurposeParseFailures>[0]): string | null {
  const broken = findPurposeParseFailures(aggregation);
  if (broken.length === 0) return null;
  const files = broken.map((f) => path.relative(root, f.file) || f.file).join(', ');
  return broken.length === 1
    ? `${files} does not parse, so this check would judge only part of the project: fix the file or restore it from git`
    : `${files} do not parse, so this check would judge only part of the project: fix the files or restore them from git`;
}

/** Why this checker cannot read the project's Paradigm files, or null when it can. A file that does not parse is a file present. */
function unreadableProjectReason(root: string, aggregation: { purposeFiles: readonly string[] } & Parameters<typeof findPurposeParseFailures>[0]): string | null {
  const present = aggregation.purposeFiles.length + findPurposeParseFailures(aggregation).length;
  if (!fs.existsSync(path.join(root, '.paradigm')) && !fs.existsSync(path.join(root, 'portal.yaml')) && present === 0) {
    return NO_PARADIGM_FILES;
  }
  const state = migrationStateProblem(root);
  if (state) return `this project's format record cannot be read, so its format is unknown: ${state}`;
  const format = projectFormat(root);
  if (format !== null && !/^\d+(\.\d+)?$/.test(format)) {
    return `the project format in .paradigm/migrate.yaml is "${format}", which this checker cannot read (format ${CHECKER_FORMAT})`;
  }
  if (format !== null && formatIsNewer(format, CHECKER_FORMAT)) {
    return `this project's Paradigm files are format ${format}, newer than this checker reads (format ${CHECKER_FORMAT}); update Paradigm`;
  }
  return null;
}

/** The portal.yaml parse error, as a reason flow-check cannot judge the gates (exit 2), or null. */
function portalProblem(root: string): string | null {
  const file = path.join(root, 'portal.yaml');
  if (!fs.existsSync(file)) return null;
  try {
    yaml.load(readProjectText(file, root));
    return null;
  } catch (e) {
    return `portal.yaml does not parse, so the gates cannot be checked: ${(e as Error).message.split('\n')[0].slice(0, 200)}`;
  }
}

/** The project's own YAML files a check reads besides the .purpose files (their parser measures those). */
const measuredYaml = (name: string): string[] =>
  ['portal.yaml', '.paradigm/config.yaml', ...(name === 'paradigm.flow-check' ? ['.paradigm/flows.yaml'] : [])];

/** Why no check can walk one of the project's YAML files: a few lines of aliases stand for too many values (#yaml-size). Else null. */
function yamlTooLargeReason(root: string, name: string): string | null {
  for (const rel of measuredYaml(name)) {
    try {
      const text = readProjectText(path.join(root, rel), root);
      if (yamlAliasesTooLarge(yaml.load(text), text)) {
        return `this check could not judge the project: ${rel} is too large once its aliases (*name) are written out, or nested too deep`;
      }
    } catch {
      // absent, refused or broken: said by the reader that needs the file
    }
  }
  return null;
}

/** The gate keys portal.yaml declares, or [] when it is absent or does not parse (portalProblem reports that). */
function portalGateKeys(root: string): string[] {
  try {
    const data = yaml.load(readProjectText(path.join(root, 'portal.yaml'), root)) as { gates?: Record<string, unknown> } | null;
    return Object.keys(data?.gates ?? {});
  } catch {
    return [];
  }
}

/** The flows object of .paradigm/flows.yaml, own keys only; {} when the file is absent or does not parse (flows.ts reports that). */
function readFlowsYaml(root: string): Record<string, unknown> {
  const file = path.join(root, '.paradigm', 'flows.yaml');
  if (!fs.existsSync(file)) return {};
  try {
    const data = yaml.load(readProjectText(file, root)) as { flows?: unknown } | null;
    return data?.flows && typeof data.flows === 'object' && !Array.isArray(data.flows) ? (data.flows as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

const STEP_TYPES = ['gate', 'action', 'signal'];

/** One flow the checker did not judge, and why (N4). `flow` is the flow's `$` id. */
export interface UnjudgedFlow {
  flow: string;
  reason: string;
}

/** `$`-prefixed flow id, as a check's flowId names it. */
const flowName = (id: string): string => (id.startsWith('$') ? id : `$${id}`);

/**
 * The flows.yaml file does not hold a mapping of flows under `flows:` (a list, text, or `flows:` with nothing under it), so
 * flows.ts would count its entries or characters as flows (R3). Null when the file is absent, does not parse (flows.ts
 * reports that) or holds a mapping.
 */
function flowsYamlShapeProblem(root: string): string | null {
  const file = path.join(root, '.paradigm', 'flows.yaml');
  if (!fs.existsSync(file)) return null;
  try {
    const data = yaml.load(readProjectText(file, root)) as { flows?: unknown } | null;
    if (!data || typeof data !== 'object' || !('flows' in data)) return null;
    const flows = data.flows;
    // nothing under flows: holds no flows, as {} does (S5)
    if (flows === null || flows === undefined) return null;
    if (typeof flows === 'object' && !Array.isArray(flows)) return null;
    return '.paradigm/flows.yaml does not hold a mapping of flows under flows:, so its flows cannot be checked';
  } catch {
    return null;
  }
}

/**
 * What in .paradigm/flows.yaml the checker cannot judge, each with its reason: a flow with no definition (`$x:` and
 * nothing under it), a flow with no steps (or an empty list), and a step flows.ts would not check: a type that is not
 * gate, action or signal, a gate step whose symbol is not a `^` gate, or a `^` gate typed action or signal (R3).
 * flows.ts passes or skips these without a word, so the checker names them.
 */
function flowsYamlUnjudged(root: string): UnjudgedFlow[] {
  const out: UnjudgedFlow[] = [];
  for (const [id, def] of Object.entries(readFlowsYaml(root))) {
    const name = flowName(id);
    if (def === null || def === undefined || typeof def !== 'object' || Array.isArray(def)) {
      out.push({ flow: name, reason: `${name} has no definition to check` });
      continue;
    }
    const steps = (def as { steps?: unknown }).steps;
    if (!Array.isArray(steps) || steps.length === 0) {
      out.push({ flow: name, reason: `${name} has no steps to check` });
      continue;
    }
    for (const step of steps) {
      const s = (step && typeof step === 'object' ? step : {}) as { type?: unknown; symbol?: unknown };
      const sym = s.symbol === undefined ? '(no symbol)' : String(s.symbol);
      const type = String(s.type);
      const isGate = typeof s.symbol === 'string' && s.symbol.startsWith('^');
      if (!STEP_TYPES.includes(type)) {
        out.push({ flow: name, reason: `${name} has a step ${sym} with no type gate, action or signal` });
      } else if (type === 'gate' && !isGate) {
        out.push({ flow: name, reason: `${name} has a gate step ${sym} whose symbol is not a gate (^id), so its gate is not checked` });
      } else if (type !== 'gate' && isGate) {
        out.push({ flow: name, reason: `${name} has a ${type} step ${sym}, which names a gate: a gate step needs type gate, so the gate is not checked` });
      }
    }
  }
  return out;
}

/**
 * The steps of the flows in the .purpose files that buildFlowIndex leaves out: a step that names a symbol and has no action,
 * description or component. Its symbol is never checked, so the checker names it (N4). The flows come from the reader
 * buildFlowIndex uses. A file that does not parse is named elsewhere (brokenPurposeReason).
 */
function purposeStepsUnjudged(flows: ReadonlyMap<string, FlowSource>): UnjudgedFlow[] {
  const out: UnjudgedFlow[] = [];
  for (const [id, { item }] of flows) {
    const steps: unknown = item.steps;
    if (!Array.isArray(steps)) continue;
    for (const step of steps as unknown[]) {
      const s = (step && typeof step === 'object' ? step : {}) as { symbol?: unknown; action?: unknown; description?: unknown; component?: unknown };
      if (typeof s.symbol === 'string' && !(s.action || s.description || s.component)) {
        const name = flowName(id);
        out.push({ flow: name, reason: `${name} has a step ${s.symbol} with no action, description or component` });
      }
    }
  }
  return out;
}

/** The flow ids this project has, as a check's flowId may name them: the .purpose flows and the flows.yaml keys (own keys only). */
function flowIdsOf(root: string, flowIndex: { flows?: Record<string, unknown> } | null | undefined): Set<string> {
  const ids = new Set<string>(Object.keys(flowIndex?.flows ?? {}));
  for (const id of Object.keys(readFlowsYaml(root))) {
    ids.add(id);
    ids.add(id.startsWith('$') ? id : `$${id}`);
  }
  return ids;
}

/** Why an anchor the offline drift check left unverified cannot be judged. */
function unverifiedReason(r: { path: string; startLine: number; endLine: number; unverified?: string }): string {
  const where = `${r.path}:${r.startLine}-${r.endLine}`;
  switch (r.unverified) {
    case 'needs-git':
      return `${where} may have moved; only git can place it, and this check does not run git`;
    case 'out-of-range':
      return `${where} is not a line range the file has (a whole-file or out-of-range anchor), so its drift cannot be judged here`;
    case 'unreadable':
      return `${where} cannot be read, so its drift cannot be judged here`;
    case 'outside-root':
      return `${where} resolves outside the project, so its drift cannot be judged here`;
    case 'search-too-long':
      return `${where} holds another text, and looking for its recorded text in the rest of the file would take too long, so its drift cannot be judged here: anchor fewer lines, or look at the change and accept it (paradigm drift accept)`;
    case 'no-purpose-file':
      return `${where} is defined in no .purpose file of this project, so its drift cannot be judged here`;
    default:
      return `${where} has no recorded baseline, so its drift cannot be judged. Run paradigm reindex in a terminal: it records the text as it is now, so review the code first. A loop's own reindex does not record one.`;
  }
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
  if (ids.length === 0) return { error: '--args symbols is empty, so it names no aspect to check (leave symbols out to check them all)' };
  // aspect ids are stored with one leading '~'
  return { ids: ids.map((s) => (s.startsWith('~') ? s : `~${s}`)) };
}

/**
 * paradigm.drift: the code anchors checked against their recorded hashes, read-only. Git is never run and nothing is
 * saved. Data that is missing, out of date, empty, only judged by git or unreadable is an error (exit 2), never a pass.
 */
async function driftBuiltin(root: string, args: Record<string, unknown>, symbols: SymbolEntry[]): Promise<LoopBuiltinResult> {
  const name = 'paradigm.drift';
  const fail = (error: string): LoopBuiltinResult => ({ builtin: name, ok: false, passed: 0, failed: 0, error });
  const scope = driftScope(args);
  if (scope.error) return fail(scope.error);
  if (!fs.existsSync(path.join(root, '.paradigm', 'aspect-graph.db'))) return fail(DRIFT_NOT_BUILT);

  const { openAspectGraph, closeAspectGraph, checkDrift, aspectDataKeys, aspectPurposeFiles, storedAspectDataKeys } = await import('../../../../paradigm-mcp/src/utils/aspect-graph.js');
  const { readDriftThresholds } = await import('../../../../paradigm-mcp/src/tools/aspect-graph.js');
  let db: Awaited<ReturnType<typeof openAspectGraph>>;
  try {
    db = await openAspectGraph(root);
  } catch (e) {
    return fail(`the aspect data could not be read: ${(e as Error).message.slice(0, 200)}`);
  }
  try {
    // the stored data must be the .purpose files' current data: a check against data from before an edit is no check
    if (storedAspectDataKeys(db).join('\n') !== aspectDataKeys(symbols).join('\n')) return fail(ASPECT_DATA_STALE);
    const { suggestThreshold, healThreshold } = readDriftThresholds(root);
    let results: DriftResult[];
    try {
      results = checkDrift(db, root, undefined, false, suggestThreshold, healThreshold, {
        offline: true,
        aspectIds: scope.ids,
        purposeFiles: aspectPurposeFiles(root, symbols),
      });
    } catch (e) {
      return fail(`the aspect data could not be checked: ${(e as Error).message.slice(0, 200)}`);
    }
    if (scope.ids) {
      const missing = scope.ids.filter((id) => !results.some((r) => r.aspectId === id));
      if (missing.length) {
        // a flow is never an aspect: drift has no anchor for it, so the name is said as a flow and the fix is named (R1)
        const flows = missing.filter((id) => id.startsWith('~$')).map((id) => id.slice(1));
        const others = missing.filter((id) => !id.startsWith('~$'));
        const parts: string[] = [];
        if (flows.length) {
          parts.push(`${flows.join(', ')} ${flows.length === 1 ? 'is a flow' : 'are flows'}, and drift checks aspects, so ${flows.length === 1 ? 'it has' : 'they have'} no code anchor: remove ${flows.length === 1 ? 'it' : 'them'} from symbols (leave symbols out to check every aspect), or name the aspects ${flows.length === 1 ? 'it uses' : 'they use'} as ~<id>`);
        }
        if (others.length) parts.push(`the named symbols have no code anchor (${others.join(', ')})`);
        return fail(parts.join('; '));
      }
    }
    if (results.length === 0) return fail(DRIFT_NOT_BUILT);
    const unverified = results.filter((r) => r.status === 'unverified');
    if (unverified.length) {
      // a known change is named beside the anchors that could not be judged: it is not hidden by them
      const changed = results.filter((r) => ['modified', 'ambiguous', 'missing', 'relocated'].includes(r.status));
      const known = changed.length
        ? `; known to have changed: ${changed.slice(0, 5).map((r) => `${r.aspectId} ${r.path}:${r.startLine}-${r.endLine} (${r.status})`).join(', ')}`
        : '';
      return fail(`${unverified.length} of ${results.length} anchors could not be judged: ${unverified.slice(0, 5).map(unverifiedReason).join('; ')}${known}`);
    }

    const count = (status: string) => results.filter((r) => r.status === status).length;
    const clean = count('clean');
    const cosmetic = count('cosmetic');
    const shifted = count('shifted');
    const modified = count('modified');
    const missing = count('missing');
    const relocated = count('relocated');
    const ambiguous = count('ambiguous');
    const report = {
      ...(scope.ids ? { scope: scope.ids } : { scope: 'all' }),
      totalAnchors: results.length,
      clean,
      cosmetic,
      shifted,
      modified,
      ambiguous,
      missing,
      status: modified > 0 || ambiguous > 0 || missing > 0 || relocated > 0 ? 'drift-detected' : cosmetic > 0 || shifted > 0 ? 'clean-with-heals' : 'clean',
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
    const failed = modified + ambiguous + missing + relocated;
    return { builtin: name, ok: failed === 0, passed: clean + cosmetic + shifted, failed, ...(failed > 0 ? { reason: failureReason(driftProblems(results), root) } : {}), result: report };
  } finally {
    closeAspectGraph(db);
  }
}

/** The symbols a loop check may name: in the .purpose files, in the flow index, or a gate in portal.yaml. */
function symbolIsKnown(root: string, ctx: { aggregation: { symbols: SymbolEntry[] }; flowIndex?: { symbolToFlows?: Record<string, string[]> } | null }, symbol: string): boolean {
  return ctx.aggregation.symbols.some((s) => s.symbol === symbol)
    || ctx.flowIndex?.symbolToFlows?.[symbol] !== undefined
    || portalGateKeys(root).includes(symbol);
}

/** How many refused files a check names. */
const REFUSED_NAMED = 5;

/**
 * Why a check could not judge the project, when a file of the project was refused while it ran (#project-file: a link out
 * of the project, a folder or a named pipe in the place of a file, a file that is too large or cannot be read). Null when
 * none was. The files are named by path; nothing of what they hold is said.
 */
function refusedReason(root: string, refusals: readonly ProjectFileRefusal[]): string | null {
  if (refusals.length === 0) return null;
  const named = refusals.slice(0, REFUSED_NAMED).map((r) => `${path.relative(root, r.file) || r.file} ${r.why}`).join('; ');
  const more = refusals.length > REFUSED_NAMED ? `; and ${refusals.length - REFUSED_NAMED} more` : '';
  return `this check could not judge the project: ${named}${more}`;
}

/** The real folder of a project root, or the path as given when it cannot be resolved (one resolution for the whole check). */
function realRootOf(root: string): string {
  try {
    return fs.realpathSync(path.resolve(root));
  } catch {
    return path.resolve(root);
  }
}

/**
 * Run one builtin against `root` through the existing MCP handlers (never reimplemented) and count pass/fail. A check
 * during which a file of the project was refused could not judge the project: an error (exit 2), whatever it counted.
 */
export async function runLoopBuiltin(name: string, root: string, args: Record<string, unknown> = {}): Promise<LoopBuiltinResult> {
  // the project root is resolved once, here: a root reached through a link is checked where it really is (item 2)
  const real = realRootOf(root);
  const { value, refusals } = await collectRefusals((soFar) => runBuiltin(name, real, args, soFar));
  const refused = refusedReason(real, refusals);
  return refused === null ? value : { builtin: name, ok: false, passed: 0, failed: 0, error: refused };
}

async function runBuiltin(name: string, root: string, args: Record<string, unknown>, refusals: readonly ProjectFileRefusal[]): Promise<LoopBuiltinResult> {
  if (!(LOOP_BUILTIN_NAMES as readonly string[]).includes(name)) {
    return { builtin: name, ok: false, passed: 0, failed: 0, error: `unknown builtin (one of: ${LOOP_BUILTIN_NAMES.join(', ')})` };
  }
  const done = (passed: number, failed: number, result: unknown, problems: readonly string[] = []): LoopBuiltinResult =>
    ({ builtin: name, ok: failed === 0, passed, failed, ...(failed > 0 ? { reason: failureReason(problems, root) } : {}), result });
  const fail = (error: string, result?: unknown): LoopBuiltinResult => ({ builtin: name, ok: false, passed: 0, failed: 0, error, ...(result !== undefined ? { result } : {}) });
  const errorOf = (r: unknown): string | null => (r && typeof r === 'object' && typeof (r as { error?: unknown }).error === 'string' ? (r as { error: string }).error : null);
  try {
    if (name === 'git.clean') {
      const g = gitSpawnRead(['-c', 'core.fsmonitor=false', 'status', '--porcelain'], { cwd: root, encoding: 'utf8' });
      if (g.status !== 0) return fail(`git status failed: ${(g.stderr || String(g.error ?? '')).trim().slice(0, 300)}`);
      const lines = g.stdout.split('\n').filter(Boolean);
      return done(lines.length ? 0 : 1, lines.length, { dirty: lines }, changedFileProblems(lines));
    }
    const tooLarge = yamlTooLargeReason(root, name);
    if (tooLarge) return fail(tooLarge);
    const { loadProjectContext } = await import('../../../../paradigm-mcp/src/utils/index-loader.js');
    const ctx = await loadProjectContext(root, { ignoreWorkspace: true });
    // a refused file ends the check here, before a reindex writes anything
    const refused = refusedReason(root, refusals);
    if (refused) return fail(refused);
    const unreadable = unreadableProjectReason(root, ctx.aggregation);
    if (unreadable) return fail(unreadable);
    // purpose-validate reports a broken file as one of its results; the checks that read the project's data cannot judge it
    if (name !== 'paradigm.purpose-validate' && name !== 'paradigm.reindex') {
      const broken = brokenPurposeReason(root, ctx.aggregation);
      if (broken) return fail(broken);
    }
    if (name === 'paradigm.drift') return await driftBuiltin(root, args, ctx.aggregation.symbols);
    if ((name === 'paradigm.flow-affected' || name === 'paradigm.ripple') && (typeof args.symbol !== 'string' || args.symbol === '')) {
      return fail('--args symbol must be a symbol id');
    }

    let text: string;
    let skipped: UnjudgedFlow[] = [];
    let reindexFailed: Array<{ step: string; error: string }> = [];
    let reindexProblems: string[] = [];
    switch (name as LoopBuiltinName) {
      case 'paradigm.flow-check':
      case 'paradigm.flow-affected': {
        const portal = name === 'paradigm.flow-check' ? portalProblem(root) : null;
        if (portal) return fail(portal);
        const shape = name === 'paradigm.flow-check' ? flowsYamlShapeProblem(root) : null;
        if (shape) return fail(shape);
        // The flows come from the .purpose files now, not from a saved .paradigm/flow-index.json (which may be old or missing).
        const unusable: string[] = [];
        ctx.flowIndex = buildFlowIndex(root, ctx.aggregation.purposeFiles, unusable);
        if (name === 'paradigm.flow-affected' && !symbolIsKnown(root, ctx, args.symbol as string)) {
          return fail(`${args.symbol as string} is not a symbol of this project`);
        }
        // a flowId must name one of this project's flows: flows.ts would answer for a property of the object instead (N4)
        if (name === 'paradigm.flow-check' && args.flowId !== undefined) {
          if (typeof args.flowId !== 'string') return fail('--args flowId must be a flow id');
          if (!flowIdsOf(root, ctx.flowIndex).has(args.flowId)) return fail(`${args.flowId} is not a flow of this project`);
        }
        skipped = [
          ...unusable.map((id) => ({ flow: flowName(id), reason: `${flowName(id)} has no steps to check` })),
          ...flowsYamlUnjudged(root),
          ...purposeStepsUnjudged(readPurposeFlows(root, ctx.aggregation.purposeFiles)),
        ];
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
        // the portal's own warnings are results too: a project with no .purpose file has nothing to validate, whatever they say (N4)
        if (ctx.aggregation.purposeFiles.length + findPurposeParseFailures(ctx.aggregation).length === 0) return fail(NO_PURPOSE_FILES);
        const { handlePurposePortalTool } = await import('../../../../paradigm-mcp/src/tools/purpose-portal.js');
        text = (await handlePurposePortalTool('paradigm_purpose_validate', args, ctx, async () => {})).text;
        break;
      }
      default: {
        const { handleReindexTool } = await import('../../../../paradigm-mcp/src/tools/reindex.js');
        // a check writes inside the project only: the machine-home note index and upkeep state are not its to write
        const rr = await handleReindexTool('paradigm_reindex', args, ctx, () => loadProjectContext(root, { ignoreWorkspace: true }), { machineHome: false, recordBaselines: false });
        text = rr.text;
        reindexFailed = rr.failedSteps ?? [];
        reindexProblems = rr.problems ?? [];
      }
    }
    if (reindexFailed.length) {
      return fail(`the reindex did not finish: ${reindexFailed.map((f) => `${f.step}: ${f.error}`).join('; ')}`);
    }
    let r: Record<string, unknown>;
    try {
      r = JSON.parse(text) as Record<string, unknown>;
    } catch {
      return fail(text.slice(0, 300));
    }
    const e = errorOf(r);
    // item 6: a project with no flow says what a person does next; the flow-health template names the flow it checks
    if (e === 'No flows found' && name === 'paradigm.flow-check') {
      return { builtin: name, ok: false, passed: 0, failed: 0, error: NO_FLOWS_FOUND, result: r };
    }
    if (e) return { builtin: name, ok: false, passed: 0, failed: 0, error: e, result: r };
    switch (name as LoopBuiltinName) {
      case 'paradigm.flow-check': {
        if (num(r.validFlows) + num(r.invalidFlows) === 0) return fail('no flow was judged: the project has no flow with steps to check', r);
        // a check of one flow (flowId) is refused only by that flow's own unjudged parts (R2)
        const named = typeof args.flowId === 'string' ? flowName(args.flowId) : null;
        const mine = named ? skipped.filter((u) => u.flow === named) : skipped;
        if (mine.length) {
          // a flow with no steps holds the whole project's check to exit 2; a flowId limits the check to one flow (item 6)
          const hint = named ? '' : '. A flowId names one flow to check on its own';
          return fail(`not judged: ${mine.map((u) => u.reason).join('; ')}${hint}`, r);
        }
        return done(num(r.validFlows), num(r.invalidFlows), r, flowProblems(r));
      }
      case 'paradigm.flow-affected':
        return done(num(r.totalFlows), 0, r);
      case 'paradigm.ripple':
        if (r.status === 'not-indexed') return fail(`${args.symbol as string} is not indexed in this project, so its impact cannot be judged here`, r);
        return done(num((r.summary as Record<string, unknown> | undefined)?.totalAffected), 0, r);
      case 'paradigm.purpose-validate': {
        const files = Array.isArray(r.results) ? (r.results as Array<{ valid?: boolean }>) : [];
        if (files.length === 0) return fail(NO_PURPOSE_FILES, r);
        return done(files.filter((f) => f.valid !== false).length, files.filter((f) => f.valid === false).length, r, validationProblems(r));
      }
      default:
        return done(num(r.symbolCount), num(r.issues), r, reindexProblems);
    }
  } catch (err) {
    return { builtin: name, ok: false, passed: 0, failed: 0, error: (err as Error).message };
  }
}

/**
 * paradigm loop builtin <name> --json [--args <json>] — the thin wrapper Gnomon's #loop-check runs as
 * `node <pinned paradigm cli> loop builtin <name> --json` inside the loop-check sandbox (gnomon-loops.md §2).
 * Prints one JSON object {builtin, ok, passed, failed, error?, reason?, result}; exit 0 pass, 1 fail (reason), 2 error (error).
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
