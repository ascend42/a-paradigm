/**
 * paradigm drift check — Aspect anchor drift detection with cascading auto-heal
 *
 * Reads .paradigm/aspect-graph.db directly and checks if code at anchor
 * locations has changed. When anchors have merely shifted (code inserted/removed
 * above them), auto-heals by updating line numbers in both the DB and .purpose files.
 *
 * Cascading heal: when any anchor in a file shifts, all other anchors below
 * it in the same file get the same offset applied.
 */

import * as fs from 'fs';
import * as path from 'path';
import * as crypto from 'crypto';
import { resolveInsideRoot } from '../utils/path-containment.js';
import chalk from 'chalk';
import { writeStateFile } from '../../../paradigm-mcp/src/utils/safe-write.js';
import { errorSafe, kvSafe, outSafe, successSafe, termLine } from '../utils/cli-output.js';
import { DRIFT_ACCEPTS_FILE, latestDriftAccepts, oldTextFromGit, recordDriftAccepts, type DriftAcceptRecord } from '../../../paradigm-mcp/src/utils/drift-accepts.js';
import { GENERATED_FILE_MAX_BYTES, openProjectFile, readProjectBytes } from '@a-company/purpose-core';
import type { Database } from 'sql.js';
import { anchorFileOf, baselineHashes, coveredLines, findBaselineAgain, hasBaseline, healAnchorLines, newSearchBudget, normalizeForHash } from '../../../paradigm-mcp/src/utils/aspect-graph.js';

interface AnchorRow {
  id: number;
  aspect_id: string;
  file_path: string;
  start_line: number;
  end_line: number;
  content_hash: string | null;
  normalized_hash: string | null;
  materialized_at_commit: string | null;
  drifted: number;
}

interface DriftDetail {
  aspectId: string;
  path: string;
  startLine: number;
  endLine: number;
  /**
   * 'ambiguous': the baseline text is at several places, so nothing says which is the anchor; it counts as drift.
   * 'unverified': the file is outside the project or cannot be read, or the search for the baseline would take too long, so
   * the anchor was not judged; it is never clean.
   */
  status: 'clean' | 'cosmetic' | 'shifted' | 'modified' | 'missing' | 'ambiguous' | 'unverified';
  autoHealed?: boolean;
}

interface DriftCheckResult {
  driftedCount: number;
  healedCount: number;
  cleanCount: number;
  missingCount: number;
  unverifiedCount: number;
  details: DriftDetail[];
  /** The latest accepts (drift-accepts.jsonl), oldest first. */
  recentAccepts?: DriftAcceptRecord[];
}

/** How many of the latest accepts `paradigm drift check` shows. */
const RECENT_ACCEPTS = 3;

// Paths here come from the aspect graph DB (repo content): see #path-containment.
export { resolveInsideRoot };

/** The folder of the .purpose file an aspect is defined in (the project root when the database names none). */
function purposeDirOf(db: Database, rootDir: string, aspectId: string): string {
  const stmt = db.prepare('SELECT defined_in FROM aspects WHERE id = ?');
  try {
    stmt.bind([aspectId]);
    const definedIn = stmt.step() ? (stmt.getAsObject() as { defined_in: string | null }).defined_in : null;
    return definedIn ? path.dirname(path.resolve(rootDir, definedIn)) : rootDir;
  } finally {
    stmt.free();
  }
}

export async function driftCheckCommand(options: {
  json?: boolean;
  autoHeal?: boolean;
}): Promise<void> {
  const rootDir = process.cwd();
  const dbPath = path.join(rootDir, '.paradigm', 'aspect-graph.db');

  if (!fs.existsSync(dbPath)) {
    if (options.json) {
      console.log(JSON.stringify({ driftedCount: 0, healedCount: 0, cleanCount: 0, missingCount: 0, details: [] }));
    } else {
      console.log(chalk.gray('No aspect-graph.db found. Run paradigm_aspect (op: check) to initialize.'));
    }
    return;
  }

  const autoHeal = options.autoHeal !== false;

  try {
    // Dynamic import sql.js — it's an optional dependency
    const initSqlJs = (await import('sql.js')).default;
    const SQL = await initSqlJs();
    const buffer = readProjectBytes(dbPath, rootDir, { maxBytes: GENERATED_FILE_MAX_BYTES });
    const db = new SQL.Database(buffer);

    const results: DriftDetail[] = [];

    try {
      // Query all anchors
      const stmt = db.prepare('SELECT id, aspect_id, file_path, start_line, end_line, content_hash, normalized_hash, materialized_at_commit, drifted FROM anchors');
      const anchors: AnchorRow[] = [];
      while (stmt.step()) {
        const row = stmt.getAsObject() as unknown as AnchorRow;
        anchors.push(row);
      }
      stmt.free();

      const budget = newSearchBudget();
      for (const anchor of anchors) {
        // The file is found by the rule of the live check: the project root, then the folder of the .purpose file. A file
        // that is outside the project or cannot be read is not judged (unverified), and it is never opened.
        const found = anchorFileOf(anchor.file_path, purposeDirOf(db, rootDir, anchor.aspect_id), rootDir);
        const read = found.state === 'found' ? openProjectFile(found.file, rootDir) : null;
        if (found.state !== 'found' || read?.state !== 'ok') {
          results.push({
            aspectId: anchor.aspect_id,
            path: anchor.file_path,
            startLine: anchor.start_line,
            endLine: anchor.end_line,
            status: found.state === 'missing' || read?.state === 'missing' ? 'missing' : 'unverified',
          });
          continue;
        }

        const lines = read.text.split('\n');
        // a whole-file anchor (0-0) is the whole file (finding 4)
        const covered = coveredLines(anchor.start_line, anchor.end_line, lines.length);
        const startIdx = Math.max(0, covered.start - 1);
        const endIdx = Math.min(lines.length, covered.end);
        const slice = lines.slice(startIdx, endIdx).join('\n');
        const exactHash = crypto.createHash('sha256').update(slice).digest('hex');

        // Layer 1a: Exact hash match
        if (anchor.content_hash != null && exactHash === anchor.content_hash) {
          if (anchor.drifted === 1) {
            db.run('UPDATE anchors SET drifted = 0 WHERE id = ?', [anchor.id]);
          }
          // a file that really is empty, recorded by 9.0.2: recorded as one from now on
          if (!hasBaseline(anchor)) db.run('UPDATE anchors SET normalized_hash = NULL WHERE id = ?', [anchor.id]);
          results.push({
            aspectId: anchor.aspect_id,
            path: anchor.file_path,
            startLine: anchor.start_line,
            endLine: anchor.end_line,
            status: 'clean',
          });
          continue;
        }

        // Layer 1b: Normalized hash match
        const normHash = crypto.createHash('sha256').update(normalizeForHash(slice)).digest('hex');
        if (hasBaseline(anchor) && anchor.normalized_hash != null && normHash === anchor.normalized_hash) {
          db.run('UPDATE anchors SET content_hash = ?, normalized_hash = ?, drifted = 0 WHERE id = ?', [exactHash, baselineHashes(anchor, exactHash, normHash).normalized, anchor.id]);
          results.push({
            aspectId: anchor.aspect_id,
            path: anchor.file_path,
            startLine: anchor.start_line,
            endLine: anchor.end_line,
            status: 'cosmetic',
          });
          continue;
        }

        // No hash stored yet (or a whole-file anchor 9.0.2 recorded without its text)
        if (!hasBaseline(anchor)) {
          db.run('UPDATE anchors SET content_hash = ?, normalized_hash = ?, drifted = 0 WHERE id = ?',
            [exactHash, baselineHashes(anchor, exactHash, normHash).normalized, anchor.id]);
          results.push({
            aspectId: anchor.aspect_id,
            path: anchor.file_path,
            startLine: anchor.start_line,
            endLine: anchor.end_line,
            status: 'clean',
          });
          continue;
        }

        // Layer 2: the baseline is found again by the rule of the live check (findBaselineAgain)
        const again = findBaselineAgain(rootDir, found.file, lines, anchor, budget);
        if (again.state === 'shifted') {
          const healed = autoHeal && healAnchorLines(db, rootDir, anchor, again.startLine, again.endLine, again.exactHash);
          results.push({
            aspectId: anchor.aspect_id,
            path: anchor.file_path,
            startLine: healed ? again.startLine : anchor.start_line,
            endLine: healed ? again.endLine : anchor.end_line,
            status: 'shifted',
            autoHealed: healed,
          });
          continue;
        }
        if (again.state !== 'not-searched') db.run('UPDATE anchors SET drifted = 1 WHERE id = ?', [anchor.id]);
        results.push({
          aspectId: anchor.aspect_id,
          path: anchor.file_path,
          startLine: anchor.start_line,
          endLine: anchor.end_line,
          status: again.state === 'ambiguous' ? 'ambiguous' : again.state === 'not-searched' ? 'unverified' : 'modified',
        });
      }

      // Save DB changes
      const data = db.export();
      writeStateFile(dbPath, Buffer.from(data), { root: rootDir });

    } finally {
      db.close();
    }

    const recentAccepts = latestDriftAccepts(rootDir, RECENT_ACCEPTS);
    const summary: DriftCheckResult = {
      driftedCount: results.filter(r => r.status === 'modified' || r.status === 'ambiguous').length,
      healedCount: results.filter(r => r.status === 'shifted' && r.autoHealed).length,
      cleanCount: results.filter(r => r.status === 'clean' || r.status === 'cosmetic').length,
      missingCount: results.filter(r => r.status === 'missing').length,
      unverifiedCount: results.filter(r => r.status === 'unverified').length,
      details: results,
      recentAccepts,
    };

    if (options.json) {
      console.log(JSON.stringify(summary));
    } else {
      console.log(chalk.blue('\nAspect Drift Check\n'));

      if (summary.healedCount > 0) {
        console.log(chalk.green(`  Auto-healed: ${summary.healedCount} shifted anchor(s)`));
      }
      if (summary.cleanCount > 0) {
        console.log(chalk.green(`  Clean: ${summary.cleanCount} anchor(s)`));
      }
      if (summary.driftedCount > 0) {
        console.log(chalk.red(`  Drifted: ${summary.driftedCount} anchor(s) (content changed)`));
        for (const d of results.filter(d => d.status === 'modified' || d.status === 'ambiguous')) {
          const note = d.status === 'ambiguous' ? ' (its text is at several places)' : '';
          console.log(chalk.red(`    ${termLine(d.aspectId)}: ${termLine(d.path)}:${d.startLine}-${d.endLine}${note}`));
        }
      }
      if (summary.missingCount > 0) {
        console.log(chalk.yellow(`  Missing: ${summary.missingCount} anchor file(s) deleted`));
      }

      if (summary.unverifiedCount > 0) {
        console.log(chalk.yellow(`  Not judged: ${summary.unverifiedCount} anchor(s): the file is outside the project or cannot be read, or looking for the recorded text would take too long`));
        for (const d of results.filter(d => d.status === 'unverified')) {
          console.log(chalk.yellow(`    ${termLine(d.aspectId)}: ${termLine(d.path)}:${d.startLine}-${d.endLine}`));
        }
      }

      if (summary.driftedCount === 0 && summary.missingCount === 0 && summary.unverifiedCount === 0) {
        console.log(chalk.green('\n  All anchors are clean.\n'));
      } else {
        console.log(chalk.gray('\n  Run paradigm_aspect (op: check) to review and fix.\n'));
      }
      // the latest accepts, briefly: a person sees what was accepted and when (accept visibility)
      if (recentAccepts.length > 0) {
        console.log(chalk.blue(`  Recent accepts (latest ${recentAccepts.length}, from ${DRIFT_ACCEPTS_FILE}):`));
        for (const a of recentAccepts) {
          console.log(chalk.gray(`    ${termLine(a.at)} ${termLine(a.aspect)} ${termLine(a.path)}:${Number(a.startLine)}-${Number(a.endLine)}`));
        }
        console.log('');
      }
    }
  } catch (err) {
    if (options.json) {
      console.log(JSON.stringify({ driftedCount: 0, healedCount: 0, cleanCount: 0, missingCount: 0, details: [], error: String(err) }));
    } else {
      console.log(chalk.red(`Drift check failed: ${err}`));
    }
  }
}

/**
 * `paradigm drift accept <aspect-id>`: a reviewed edit of one named aspect becomes the baseline its anchors are judged
 * against (N3). Only named aspects are accepted, and the command is the one writer of a baseline a person accepted: it is
 * not a loop builtin, no loop check reaches it, and no MCP tool offers it. Every anchor is read first; when one cannot be
 * read, nothing is written and the reason names it.
 */
export async function driftAcceptCommand(aspectArg: string, options: { root?: string } = {}): Promise<void> {
  const rootDir = options.root ?? process.cwd();
  const aspectId = aspectArg.startsWith('~') ? aspectArg : `~${aspectArg}`;
  if (!fs.existsSync(path.join(rootDir, '.paradigm', 'aspect-graph.db'))) {
    errorSafe('No aspect data is built here, so there is no baseline to accept. Run paradigm reindex first.');
    process.exitCode = 1;
    return;
  }
  const { openAspectGraph, closeAspectGraph, acceptAspectBaselines, aspectPurposeFiles } = await import('../../../paradigm-mcp/src/utils/aspect-graph.js');
  const { aggregateFromDirectory } = await import('@a-company/premise-core');
  const db = await openAspectGraph(rootDir);
  let result: ReturnType<typeof acceptAspectBaselines>;
  try {
    const symbols = (await aggregateFromDirectory(rootDir)).symbols;
    result = acceptAspectBaselines(db, rootDir, aspectId, aspectPurposeFiles(rootDir, symbols));
  } catch (err) {
    closeAspectGraph(db); // nothing is saved when the accept fails
    throw err;
  }
  if (!result.ok) {
    closeAspectGraph(db);
    errorSafe(`${result.reason}. Nothing was accepted.`);
    process.exitCode = 1;
    return;
  }
  // the record is appended first, then the database is saved: if the record cannot be written nothing is accepted (S2)
  const at = new Date().toISOString();
  try {
    recordDriftAccepts(rootDir, result.anchors.map((a) => ({ at, aspect: aspectId, path: a.path, startLine: a.startLine, endLine: a.endLine, oldHash: a.oldHash, newHash: a.newHash })));
  } catch (err) {
    closeAspectGraph(db);
    errorSafe(`the accept record ${DRIFT_ACCEPTS_FILE} could not be written (${termLine((err as Error).message, 200)}). Nothing was accepted.`);
    process.exitCode = 1;
    return;
  }
  closeAspectGraph(db, rootDir);
  successSafe(`${aspectId}: ${result.anchors.length} anchor(s) accepted; their current text is the baseline drift checks against`);
  for (const a of result.anchors) {
    outSafe(`  ${a.path}:${a.startLine}-${a.endLine}`);
    kvSafe('    old hash', a.oldHash ?? 'none');
    kvSafe('    new hash', a.newHash);
    const old = oldTextFromGit(rootDir, { file: a.file, length: a.oldLength, oldHash: a.oldHash }, a.commit);
    if (old) {
      printBounded('    old text (from git)', old, '-');
    } else {
      outSafe('    the old text was not found in git, so only the hashes are known');
    }
    printBounded('    new text', a.newText, '+');
  }
  outSafe(`  Recorded in ${DRIFT_ACCEPTS_FILE}`);
}

/** At most ACCEPT_TEXT_LINES lines of a text, each marked, then how many more there are. */
const ACCEPT_TEXT_LINES = 12;
function printBounded(title: string, lines: string[], mark: string): void {
  outSafe(`${title}:`);
  for (const line of lines.slice(0, ACCEPT_TEXT_LINES)) outSafe(`      ${mark} ${line}`);
  if (lines.length > ACCEPT_TEXT_LINES) outSafe(`      ... ${lines.length - ACCEPT_TEXT_LINES} more line(s)`);
}
