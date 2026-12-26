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
import { gitDiffSinceCommit } from '../../../paradigm-mcp/src/utils/safe-git.js';
import { resolveInsideRoot } from '../utils/path-containment.js';
import chalk from 'chalk';
import { writeStateFile } from '../../../paradigm-mcp/src/utils/safe-write.js';
import { errorSafe, kvSafe, outSafe, successSafe, termLine } from '../utils/cli-output.js';
import { DRIFT_ACCEPTS_FILE, latestDriftAccepts, oldTextFromGit, recordDriftAccepts, type DriftAcceptRecord } from '../../../paradigm-mcp/src/utils/drift-accepts.js';
import { baselineCommit, coveredLines } from '../../../paradigm-mcp/src/utils/aspect-graph.js';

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
  /** 'ambiguous': the baseline text is at several places, so the anchor cannot be judged; it counts as drift, never as clean. */
  status: 'clean' | 'cosmetic' | 'shifted' | 'modified' | 'missing' | 'ambiguous';
  autoHealed?: boolean;
}

interface DriftCheckResult {
  driftedCount: number;
  healedCount: number;
  cleanCount: number;
  missingCount: number;
  details: DriftDetail[];
  /** The latest accepts (drift-accepts.jsonl), oldest first. */
  recentAccepts?: DriftAcceptRecord[];
}

/** How many of the latest accepts `paradigm drift check` shows. */
const RECENT_ACCEPTS = 3;

/**
 * Normalize content for hash comparison — strips cosmetic differences.
 */
function normalizeForHash(content: string): string {
  return content
    .split('\n')
    .map(l => l.trimEnd())
    .filter(l => l.trim().length > 0)
    .join('\n')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Parse unified diff hunks from git diff output.
 */
function parseHunks(diff: string): Array<{ oldStart: number; oldCount: number; newCount: number }> {
  const hunks: Array<{ oldStart: number; oldCount: number; newCount: number }> = [];
  const pattern = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/gm;
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(diff)) !== null) {
    hunks.push({
      oldStart: parseInt(match[1], 10),
      oldCount: match[2] !== undefined ? parseInt(match[2], 10) : 1,
      newCount: match[4] !== undefined ? parseInt(match[4], 10) : 1,
    });
  }
  return hunks;
}

/**
 * Compute line shift for an anchor based on git diff hunks.
 * Returns null if a hunk overlaps the anchor (content was modified).
 */
function computeShift(
  rootDir: string,
  filePath: string,
  fromCommit: string,
  startLine: number,
  endLine: number,
): { newStart: number; newEnd: number } | null {
  // No shell: filePath is a .purpose anchor and fromCommit comes from the graph
  // (repo content). gitDiffSinceCommit refuses non-hex commit ids.
  const diff = gitDiffSinceCommit(rootDir, fromCommit, filePath);
  if (diff === null) return null;

  if (!diff.trim()) {
    return null; // No changes
  }

  const hunks = parseHunks(diff);
  let offset = 0;

  for (const hunk of hunks) {
    const hunkEnd = hunk.oldStart + hunk.oldCount;

    if (hunkEnd <= startLine) {
      offset += (hunk.newCount - hunk.oldCount);
      continue;
    }

    if (hunk.oldStart < endLine) {
      return null; // Overlaps anchor
    }

    break;
  }

  if (offset === 0) return null;

  return { newStart: startLine + offset, newEnd: endLine + offset };
}

// Paths here come from the aspect graph DB (repo content): see #path-containment.
export { resolveInsideRoot };

/**
 * Update anchor line numbers in a .purpose file.
 */
function healPurposeFile(
  rootDir: string,
  purposePath: string,
  anchorFile: string,
  oldStart: number,
  oldEnd: number,
  newStart: number,
  newEnd: number,
): boolean {
  // defined_in comes from the graph DB (repo content): only a real .purpose file
  // inside the project, symlinks resolved, is ever written.
  const absPath = resolveInsideRoot(rootDir, purposePath);
  if (!absPath || path.basename(absPath) !== '.purpose') return false;

  try {
    const content = fs.readFileSync(absPath, 'utf8');
    const oldRef = oldStart === oldEnd
      ? `${anchorFile}:${oldStart}`
      : `${anchorFile}:${oldStart}-${oldEnd}`;
    const newRef = newStart === newEnd
      ? `${anchorFile}:${newStart}`
      : `${anchorFile}:${newStart}-${newEnd}`;

    if (!content.includes(oldRef)) return false;
    writeStateFile(absPath, content.replace(oldRef, newRef), { root: rootDir });
    return true;
  } catch {
    return false;
  }
}

/**
 * Moves an anchor to new lines: its .purpose file is patched first, and the row moves (with its hash and the commit that holds
 * the text at the new lines, or none) only once that was done. Returns whether the anchor moved.
 */
interface StoreDb {
  prepare(sql: string): { bind(p: any[]): unknown; step(): boolean; getAsObject(): unknown; free(): void };
  run(sql: string, params?: any[]): unknown;
}
function moveAnchor(db: StoreDb, rootDir: string, anchor: AnchorRow, newStart: number, newEnd: number, newHash: string): boolean {
  const stmt = db.prepare('SELECT defined_in FROM aspects WHERE id = ?');
  stmt.bind([anchor.aspect_id]);
  const definedIn = stmt.step() ? (stmt.getAsObject() as { defined_in: string }).defined_in : null;
  stmt.free();
  if (definedIn === null || !healPurposeFile(rootDir, definedIn, anchor.file_path, anchor.start_line, anchor.end_line, newStart, newEnd)) return false;
  const commit = baselineCommit(rootDir, definedIn, anchor.file_path, newStart, newEnd, newHash);
  db.run('UPDATE anchors SET start_line = ?, end_line = ?, content_hash = ?, materialized_at_commit = ?, drifted = 0 WHERE id = ?', [newStart, newEnd, newHash, commit, anchor.id]);
  return true;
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
    const buffer = fs.readFileSync(dbPath);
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

      for (const anchor of anchors) {
        // Refuse anchor paths outside the project (reported as missing).
        const absFile = resolveInsideRoot(rootDir, anchor.file_path);

        if (!absFile) {
          results.push({
            aspectId: anchor.aspect_id,
            path: anchor.file_path,
            startLine: anchor.start_line,
            endLine: anchor.end_line,
            status: 'missing',
          });
          continue;
        }

        const fileContent = fs.readFileSync(absFile, 'utf8');
        const lines = fileContent.split('\n');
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
        if (anchor.normalized_hash != null && normHash === anchor.normalized_hash) {
          db.run('UPDATE anchors SET content_hash = ?, drifted = 0 WHERE id = ?', [exactHash, anchor.id]);
          results.push({
            aspectId: anchor.aspect_id,
            path: anchor.file_path,
            startLine: anchor.start_line,
            endLine: anchor.end_line,
            status: 'cosmetic',
          });
          continue;
        }

        // No hash stored yet
        if (anchor.content_hash == null && anchor.normalized_hash == null) {
          db.run('UPDATE anchors SET content_hash = ?, normalized_hash = ?, drifted = 0 WHERE id = ?',
            [exactHash, normHash, anchor.id]);
          results.push({
            aspectId: anchor.aspect_id,
            path: anchor.file_path,
            startLine: anchor.start_line,
            endLine: anchor.end_line,
            status: 'clean',
          });
          continue;
        }

        // Layer 2: Git-aware line mapping
        let resolved = false;
        // a whole-file anchor has no lines to shift (finding 4): its text changed or it did not
        const wholeFile = anchor.start_line === 0 && anchor.end_line === 0;
        if (anchor.materialized_at_commit && !wholeFile) {
          const shift = computeShift(rootDir, anchor.file_path, anchor.materialized_at_commit, anchor.start_line, anchor.end_line);
          if (shift) {
            const shiftedSlice = lines.slice(Math.max(0, shift.newStart - 1), Math.min(lines.length, shift.newEnd)).join('\n');
            const shiftedHash = crypto.createHash('sha256').update(shiftedSlice).digest('hex');

            if ((anchor.content_hash != null && shiftedHash === anchor.content_hash) ||
                (anchor.normalized_hash != null && crypto.createHash('sha256').update(normalizeForHash(shiftedSlice)).digest('hex') === anchor.normalized_hash)) {
              // Shifted — auto-heal: the .purpose file is patched first, and the row moves only once it was (the two agree)
              let healed = false;
              let definedIn: string | null = null;
              if (autoHeal) {
                const aspectStmt = db.prepare('SELECT defined_in FROM aspects WHERE id = ?');
                aspectStmt.bind([anchor.aspect_id]);
                if (aspectStmt.step()) {
                  const aspectRow = aspectStmt.getAsObject() as { defined_in: string };
                  definedIn = aspectRow.defined_in;
                  healed = healPurposeFile(rootDir, aspectRow.defined_in, anchor.file_path,
                    anchor.start_line, anchor.end_line, shift.newStart, shift.newEnd);
                }
                aspectStmt.free();
              }
              if (healed) {
                const newHash = crypto.createHash('sha256').update(shiftedSlice).digest('hex');
                // the commit moves with the lines: kept only where it holds the baseline text at the new lines (finding 1)
                const commit = definedIn === null ? null : baselineCommit(rootDir, definedIn, anchor.file_path, shift.newStart, shift.newEnd, newHash);
                db.run('UPDATE anchors SET start_line = ?, end_line = ?, content_hash = ?, materialized_at_commit = ?, drifted = 0 WHERE id = ?',
                  [shift.newStart, shift.newEnd, newHash, commit, anchor.id]);
              }

              results.push({
                aspectId: anchor.aspect_id,
                path: anchor.file_path,
                startLine: healed ? shift.newStart : anchor.start_line,
                endLine: healed ? shift.newEnd : anchor.end_line,
                status: 'shifted',
                autoHealed: healed,
              });
              resolved = true;
            }
          }
        }

        if (!resolved) {
          // git could not place the anchor (no commit, or a commit out of step with its lines): the baseline text is looked for
          // in the file. One place is the anchor's new place; several places are a question, never a change or a pass (findings 1, 2)
          const len = wholeFile ? 0 : anchor.end_line - anchor.start_line + 1;
          const starts: number[] = [];
          for (let s = 0; len > 0 && s + len <= lines.length; s++) {
            const window = lines.slice(s, s + len).join('\n');
            if ((anchor.content_hash != null && crypto.createHash('sha256').update(window).digest('hex') === anchor.content_hash) ||
                (anchor.normalized_hash != null && crypto.createHash('sha256').update(normalizeForHash(window)).digest('hex') === anchor.normalized_hash)) {
              starts.push(s);
            }
          }
          const others = starts.filter((s) => s !== anchor.start_line - 1);
          if (others.length === 1) {
            const newStart = others[0] + 1;
            const newEnd = newStart + len - 1;
            const newHash = crypto.createHash('sha256').update(lines.slice(newStart - 1, newEnd).join('\n')).digest('hex');
            const moved = autoHeal && moveAnchor(db, rootDir, anchor, newStart, newEnd, newHash);
            results.push({
              aspectId: anchor.aspect_id,
              path: anchor.file_path,
              startLine: moved ? newStart : anchor.start_line,
              endLine: moved ? newEnd : anchor.end_line,
              status: 'shifted',
              autoHealed: moved,
            });
          } else if (others.length > 1) {
            results.push({
              aspectId: anchor.aspect_id,
              path: anchor.file_path,
              startLine: anchor.start_line,
              endLine: anchor.end_line,
              status: 'ambiguous',
            });
          } else {
            db.run('UPDATE anchors SET drifted = 1 WHERE id = ?', [anchor.id]);
            results.push({
              aspectId: anchor.aspect_id,
              path: anchor.file_path,
              startLine: anchor.start_line,
              endLine: anchor.end_line,
              status: 'modified',
            });
          }
        }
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
        for (const d of results.filter(d => d.status === 'modified')) {
          console.log(chalk.red(`    ${d.aspectId}: ${d.path}:${d.startLine}-${d.endLine}`));
        }
      }
      if (summary.missingCount > 0) {
        console.log(chalk.yellow(`  Missing: ${summary.missingCount} anchor file(s) deleted`));
      }

      if (summary.driftedCount === 0 && summary.missingCount === 0) {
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
