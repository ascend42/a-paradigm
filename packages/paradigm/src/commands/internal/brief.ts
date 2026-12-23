/**
 * paradigm brief <files...> [--json]                 for a person: each file's brief as text
 * paradigm internal brief --file <rel> […]            the hook verb (#ledger-slice-command, one implementation)
 * paradigm internal brief-start --input <file>        the start brief for one Agent launch
 *
 * `paradigm brief` shows what the hooks would put in a model's context for a
 * file, rendered now from the ledger (#brief), and beside it what the
 * compiled index holds for the Read hook (#brief-index): whether there is an
 * entry, and whether the file changed after the index was built. Read-only
 * (#command-policy).
 *
 * `internal brief-start` is called by the PreToolUse hook on `Agent`
 * (claude-code-team-gate.sh, argument `start`) with the hook's stdin object
 * in a file. It prints ONE line, the complete hook JSON with `updatedInput`
 * and `permissionDecision: "allow"`, or nothing when the prompt names no file
 * or #component the index knows (#brief-start). It writes session state and
 * one funnel row, so it is not a read-only command. Exit 1 when the input
 * could not be read; the hook then prints nothing.
 *
 * Symbol: #brief-command
 */

import * as fs from 'fs';
import * as path from 'path';
import { aggregateFromDirectory, buildSymbolIndex } from '@a-company/premise-core';
import { buildBrief, withNotes } from '../../../../paradigm-mcp/src/utils/brief.js';
import { notesForFile } from '../../../../paradigm-mcp/src/utils/note-index.js';
import { briefIndexState, readBriefEntry, readBriefIndexHeader } from '../../../../paradigm-mcp/src/utils/brief-index.js';
import { buildStartBrief } from '../../../../paradigm-mcp/src/utils/brief-start.js';
import type { LedgerSliceContext } from '../../../../paradigm-mcp/src/utils/ledger-slice.js';
import { dim, error, header, json as jsonOut, out } from '../../utils/cli-output.js';

export interface BriefCommandOptions {
  root?: string;
  json?: boolean;
  /** Add the owning component's description line. */
  description?: boolean;
  /** Show the brief as an agent of this type gets it on a first Read: with its notes whose trigger matches the file. */
  agent?: string;
}

export async function briefCommand(files: string[], options: BriefCommandOptions = {}): Promise<void> {
  const root = path.resolve(options.root ?? process.cwd());
  if (!fs.existsSync(path.join(root, '.paradigm'))) {
    error('This directory is not a Paradigm project (no .paradigm/ directory).');
    process.exitCode = 1;
    return;
  }
  const aggregation = await aggregateFromDirectory(root);
  const ctx: LedgerSliceContext = { rootDir: root, index: buildSymbolIndex(aggregation), aggregation };
  const indexHeader = readBriefIndexHeader(root);
  const results = files.map((file) => {
    const brief = buildBrief(ctx, { file, channel: 'read', includeDescription: options.description === true });
    if (!brief) return { file, found: false as const };
    const entry = readBriefEntry(root, brief.file);
    // The notes come from the compiled note index (machine home), as the hook reads them.
    const shown = options.agent ? withNotes(brief, notesForFile(root, options.agent, brief.file)) : brief;
    return {
      file: brief.file,
      found: true as const,
      text: shown.text,
      chars: shown.meta.chars,
      ...(options.agent ? { notes: shown.parts.notes.length > 0 } : {}),
      index: briefIndexState(root, brief.file),
      inIndex: entry ? entry.kind : null,
      matchesIndex: entry ? entry.text === brief.text : null,
    };
  });
  if (options.json) {
    jsonOut({ index: indexHeader ? { built: indexHeader.built, entries: indexHeader.entries, from: indexHeader.from } : null, briefs: results });
  } else {
    for (const r of results) {
      header(r.file);
      if (!r.found) {
        error('  Not a file inside this project.');
        continue;
      }
      out(r.text);
      if (r.index === 'absent') dim('  Read hook: no compiled index (run `paradigm reindex`).');
      else if (!r.inIndex) dim(`  Read hook: no entry in the compiled index${r.index === 'stale' ? '; the file changed after it was built' : ' (nothing to say, or not a source file)'}.`);
      else dim(`  Read hook: ${r.inIndex} entry${r.matchesIndex ? '' : ', older than this text'}${r.index === 'stale' ? '; the file changed after the index was built' : ''}.`);
    }
    if (!indexHeader) dim('\nNo compiled brief index: the Read hook is silent until `paradigm reindex` builds it.');
    else dim(`\nIndex built ${indexHeader.built}: ${indexHeader.entries} entries.`);
  }
  if (results.some((r) => !r.found)) process.exitCode = 1;
}

export interface BriefStartOptions {
  root?: string;
  /** A file holding the hook's stdin object. Default: stdin. */
  input?: string;
}

/** A launch prompt has no fixed upper size; this is a refusal bound, not a cut. */
const INPUT_MAX_BYTES = 8 * 1024 * 1024;

export async function briefStartCommand(options: BriefStartOptions = {}): Promise<void> {
  try {
    const root = path.resolve(options.root ?? process.cwd());
    if (!fs.existsSync(path.join(root, '.paradigm'))) throw new Error('not a Paradigm project');
    if (options.input && fs.statSync(options.input).size > INPUT_MAX_BYTES) throw new Error('input too large');
    const raw = fs.readFileSync(options.input ?? 0, 'utf8');
    const start = buildStartBrief(root, JSON.parse(raw) as unknown);
    if (start) process.stdout.write(`${start.output}\n`);
  } catch {
    process.exitCode = 1;
  }
}
