/**
 * paradigm internal ledger-slice --file <rel> --format hook-json [--max-chars 1200]
 *
 * What the first-source-edit hook (claude-code-team-gate.sh) puts in the
 * model's context: the ledger slice of the file about to be edited, as one
 * complete PreToolUse hook JSON object on stdout. The shell prints that line
 * as it is, so it never quotes or parses repository text.
 *
 *   {"hookSpecificOutput":{"hookEventName":"PreToolUse","additionalContext":"…"}}
 *
 * With --meta a second line follows, built from fixed words and integers only
 * (`ledger-slice-meta slice=… edges=… owner=… traps=N checks=N chars=N`); the
 * hook copies those into its team-funnel row.
 *
 * Read-only (#command-policy): when `.paradigm/import-edges.json` is absent
 * the import scan is taken in memory and never saved. Fail closed: on any
 * error, or a file outside the project, nothing is printed and the exit code
 * is 1, and the hook falls back to its fixed reminder text.
 *
 * Symbol: #ledger-slice-command
 */

import * as path from 'path';
import { aggregateFromDirectory, buildSymbolIndex } from '@a-company/premise-core';
import {
  buildLedgerSlice,
  ledgerGraph,
  type LedgerSlice,
  type LedgerSliceContext,
} from '../../../../paradigm-mcp/src/utils/ledger-slice.js';
import { sanitizeForPrompt } from '../../../../paradigm-mcp/src/utils/agent-loader.js';

/**
 * The team reminder, word for word as Loid's review of slice 6 gives it. The
 * hook script carries the same sentence for the case where this verb cannot
 * run; hooks-severity.test.ts holds the two copies equal.
 */
export const TEAM_REMINDER =
  'Team: this session has not delegated to a team agent. If this change will touch 3 or more source files, delegate the rest with the Agent tool. Run `paradigm solo <trivial|hotfix|user-directed|exploratory> "<why>"` only if that reason is true. A large change finished with neither is recorded as a bypass.';

export const LEDGER_PUSH_DEFAULT_CHARS = 1200;
const MIN_CHARS = 200;
/** Claude Code's own cap on an additionalContext field. */
const MAX_CHARS = 10_000;
const IMPORTER_FILES_SHOWN = 3;
const NAMES_SHOWN = 6;
const TRAP_CHARS = 300;
const CHECK_CHARS = 200;

export type SliceOwner = 'explicit' | 'folder' | 'none';

export interface LedgerPushMeta {
  /** `full`: the text carries edges, traps or checks. `none`: the ledger had nothing to say. */
  slice: 'full' | 'none';
  edges: LedgerSlice['edgeStatus'];
  owner: SliceOwner;
  /** Traps and checks that made it into the text, after the budget cuts. */
  traps: number;
  checks: number;
  chars: number;
}

export interface RenderOptions {
  owner: SliceOwner;
  /** Root-relative path of the .purpose that declares the owning component. */
  purposeFile?: string;
  maxChars?: number;
  /** Append the team reminder (main thread, gate unresolved). */
  teamReminder?: boolean;
  /** This is the session's first pushed slice: say so in the heading. */
  first?: boolean;
}

/**
 * One line of repository text, safe to place in a prompt: injection lines
 * stripped (sanitizeForPrompt), control characters and line breaks collapsed
 * to a space so an entry cannot start a line of its own, then cut to `max`.
 */
export function cleanLine(value: unknown, max: number): string {
  const text = sanitizeForPrompt(typeof value === 'string' ? value : String(value ?? ''), { maxLength: MAX_CHARS })
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u001f\u007f\u0085\u2028\u2029]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text;
}

/**
 * A trap or check for the pushed text, or '' to leave it out. An entry that
 * sanitizeForPrompt had to alter carried a prompt-injection marker; what is
 * left of such an entry is not shown at all.
 */
export function cleanItem(value: unknown, max: number): string {
  if (typeof value !== 'string') return '';
  const raw = value.trim();
  if (sanitizeForPrompt(raw, { maxLength: MAX_CHARS }) !== raw) return '';
  return cleanLine(raw, max);
}

function names(list: string[]): string {
  const shown = list.slice(0, NAMES_SHOWN).map((s) => cleanLine(s, 80));
  return shown.join(', ') + (list.length > NAMES_SHOWN ? ` (+${list.length - NAMES_SHOWN} more)` : '');
}

/**
 * The injected text for a file's slice, within `maxChars`. Over budget, parts
 * go in this order: what the file depends on, recorded dependents, the
 * importing file names (the count stays), checks from the last one, traps
 * from the last one. A description is never included.
 */
export function renderLedgerPush(slice: LedgerSlice, opts: RenderOptions): { text: string; meta: LedgerPushMeta } {
  const max = Math.min(Math.max(Math.trunc(opts.maxChars ?? LEDGER_PUSH_DEFAULT_CHARS) || LEDGER_PUSH_DEFAULT_CHARS, MIN_CHARS), MAX_CHARS);
  const file = cleanLine(slice.file ?? slice.files[0] ?? slice.symbol, 200);
  const tail = opts.teamReminder ? [TEAM_REMINDER] : [];

  const importers = slice.analysis.importers;
  const recorded = slice.analysis.directlyAffected.filter((d) => d.via !== 'import').map((d) => d.symbol);
  const dependsOn = slice.analysis.dependsOn.map((d) => d.symbol);
  const traps = slice.traps.map((t) => cleanItem(t, TRAP_CHARS)).filter(Boolean);
  const checks = slice.checks.map((c) => cleanItem(c, CHECK_CHARS)).filter(Boolean);
  const hasEdges = importers.count > 0 || slice.analysis.directlyAffected.length > 0 || dependsOn.length > 0;
  const hasContent = hasEdges || traps.length > 0 || checks.length > 0;

  const finish = (text: string, shown: { traps: number; checks: number }): { text: string; meta: LedgerPushMeta } => {
    const cut = text.length > max ? `${text.slice(0, max - 1)}…` : text;
    return {
      text: cut,
      meta: {
        slice: hasContent ? 'full' : 'none',
        edges: slice.edgeStatus,
        owner: opts.owner,
        traps: shown.traps,
        checks: shown.checks,
        chars: cut.length,
      },
    };
  };

  // Nothing owns the file by name and nothing is known about it: one line.
  if (!hasContent && opts.owner !== 'explicit') {
    const line = `[paradigm] No ledger entry covers ${file}, and no edges are recorded or derived. Search for usages before changing its exports.`;
    return finish([line, ...tail].join('\n'), { traps: 0, checks: 0 });
  }

  const head: string[] = [`[paradigm] Ledger for ${file}${opts.first ? ' (first source edit this session)' : ''}`];
  const owners = slice.owners ?? [slice.symbol];
  if (opts.owner === 'explicit') {
    const where = opts.purposeFile ? ` (${cleanLine(opts.purposeFile, 160)})` : '';
    head.push(`${owners.length > 1 ? 'Components' : 'Component'}: ${names(owners)}${where}`);
  } else if (opts.owner === 'folder') {
    head.push(`No component names this file; its folder ledger is ${cleanLine(slice.symbol, 160)}, so edges are by folder.`);
  } else {
    head.push('No .purpose covers this file.');
  }
  if (!hasContent) {
    head.push('No edges are recorded or derived, and no traps or checks are listed. Search for usages before changing its exports.');
  }

  const state = {
    dependsOn: dependsOn.length > 0,
    recorded: recorded.length > 0,
    importerFiles: importers.files.length > 0,
    checks: checks.length,
    traps: traps.length,
  };
  const compose = (): string => {
    const lines = [...head];
    if (importers.count > 0) {
      const shown = importers.files.slice(0, IMPORTER_FILES_SHOWN).map((f) => cleanLine(f, 120));
      const more = importers.count - shown.length;
      lines.push(
        `Imported by ${importers.count} file${importers.count === 1 ? '' : 's'}` +
          (state.importerFiles ? `: ${shown.join(', ')}${more > 0 ? ` (+${more} more)` : ''}` : ''),
      );
    } else if (hasContent && !slice.edgeReason) {
      lines.push('Imported by 0 files (TS/JS imports scanned).');
    } else if (hasContent && slice.edgeReason) {
      lines.push(`Importers not derived (${slice.edgeReason}).`);
    }
    if (state.recorded) lines.push(`Recorded dependents: ${names(recorded)}`);
    if (state.dependsOn) lines.push(`Depends on: ${names(dependsOn)}`);
    if (state.traps > 0) lines.push('Traps:', ...traps.slice(0, state.traps).map((t) => `- ${t}`));
    if (state.checks > 0) {
      lines.push(slice.checksFrom === 'tests' ? 'Checks (from tests):' : 'Checks:', ...checks.slice(0, state.checks).map((c) => `- ${c}`));
    }
    if (opts.owner === 'explicit') lines.push(`More: paradigm_ripple({symbol:"${cleanLine(slice.symbol, 80).replace(/"/g, '')}"})`);
    return [...lines, ...tail].join('\n');
  };

  const cuts: Array<() => boolean> = [
    () => state.dependsOn && !(state.dependsOn = false),
    () => state.recorded && !(state.recorded = false),
    () => state.importerFiles && !(state.importerFiles = false),
    () => state.checks > 0 && (state.checks--, true),
    () => state.traps > 0 && (state.traps--, true),
  ];
  let text = compose();
  for (const cut of cuts) {
    while (text.length > max && cut()) text = compose();
    if (text.length <= max) break;
  }
  return finish(text, { traps: state.traps, checks: state.checks });
}

export interface LedgerSliceCommandOptions {
  file?: string;
  root?: string;
  format?: string;
  maxChars?: string | number;
  teamReminder?: boolean;
  first?: boolean;
  meta?: boolean;
}

/** The two output lines (hook JSON, then the meta line). Throws when no slice can be built. */
export async function ledgerSliceHookOutput(options: LedgerSliceCommandOptions): Promise<{ json: string; metaLine: string; meta: LedgerPushMeta }> {
  if ((options.format ?? 'hook-json') !== 'hook-json') throw new Error(`unknown format: ${options.format}`);
  if (!options.file) throw new Error('--file is required');
  const root = path.resolve(options.root ?? process.cwd());

  const aggregation = await aggregateFromDirectory(root);
  const ctx: LedgerSliceContext = { rootDir: root, index: buildSymbolIndex(aggregation), aggregation };
  // In memory: this verb runs inside a hook and must never write the scan file.
  const built = buildLedgerSlice(ctx, { file: options.file }, { depth: 1, buildEdges: 'memory' });
  if (!built.ok) throw new Error(`no slice: ${built.reason}`);

  const { slice, entry } = built;
  const rel = slice.file ?? options.file;
  const owner: SliceOwner = !slice.symbol.startsWith('scope:')
    ? 'explicit'
    : ledgerGraph(ctx, { buildEdges: 'memory' }).ownership.scopeOf(rel)
      ? 'folder'
      : 'none';
  let purposeFile: string | undefined;
  if (entry?.filePath) {
    const p = path.relative(root, path.resolve(root, entry.filePath)).split(path.sep).join('/');
    if (p && !p.startsWith('..')) purposeFile = p;
  }

  const maxChars = Number(options.maxChars);
  const { text, meta } = renderLedgerPush(slice, {
    owner,
    purposeFile,
    maxChars: Number.isFinite(maxChars) && maxChars > 0 ? maxChars : undefined,
    teamReminder: options.teamReminder === true,
    first: options.first === true,
  });
  return {
    json: JSON.stringify({ hookSpecificOutput: { hookEventName: 'PreToolUse', additionalContext: text } }),
    metaLine: `ledger-slice-meta slice=${meta.slice} edges=${meta.edges} owner=${meta.owner} traps=${meta.traps} checks=${meta.checks} chars=${meta.chars}`,
    meta,
  };
}

export async function ledgerSliceCommand(options: LedgerSliceCommandOptions = {}): Promise<void> {
  try {
    const { json, metaLine } = await ledgerSliceHookOutput(options);
    process.stdout.write(`${json}\n${options.meta ? `${metaLine}\n` : ''}`);
  } catch {
    process.exitCode = 1;
  }
}
