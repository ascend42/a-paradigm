/**
 * paradigm internal learn-path <artifact> [--root <dir>] — print the file a
 * learning-store row of <artifact> is appended to (scoped learning S2,
 * TD-2026-10-28-820).
 *
 * The hook writers (overrides, team-funnel, compliance-history, hook-timings)
 * call it through `_pm_learn_path` in paradigm-resolve.sh, which caches the
 * answer in the machine home's `hooks/learn-paths` keyed by the physical root and
 * $PARADIGM_LEARNING_HOME, so a hook pays the node start only on a miss (and
 * again after the repo moves).
 *
 * Output: one absolute path on stdout, nothing else. On any failure (unknown
 * artifact, no home directory, the guard refusing the path) nothing is
 * printed and the exit code is 1, so the hook skips its write instead of
 * landing a row in the wrong home. Never prints a relative path.
 *
 * Symbol: #learn-path-command
 */

import * as path from 'path';
import {
  ARTIFACTS,
  effectiveHome,
  homeOf,
  isLearningHome,
  pathFor,
  readLearningHomeConfig,
  type LearningArtifact,
  type LearningHome,
} from '../../../../paradigm-mcp/src/utils/learning-stores.js';
import { relUnder, unsafeReason } from '../../../../paradigm-mcp/src/utils/safe-write.js';
import { machineHomeOrNull, physicalRoot, sessionStateRoot, sweepSessionState } from '../../../../paradigm-mcp/src/utils/session-state.js';

export interface LearnPathOptions {
  root?: string;
  /** Explicit home (beats config and the registry default). */
  home?: string;
}

export function isLearningArtifact(v: string): v is LearningArtifact {
  return Object.prototype.hasOwnProperty.call(ARTIFACTS, v);
}

/** The resolved, guarded path. Throws on an unknown artifact or a misplaced home. */
export function resolveLearnPath(artifact: string, options: LearnPathOptions = {}): string {
  if (!isLearningArtifact(artifact)) throw new Error(`unknown learning artifact: ${artifact}`);
  const root = path.resolve(options.root ?? process.cwd());
  if (options.home !== undefined && !isLearningHome(options.home)) throw new Error(`unknown home: ${options.home}`);
  const explicit = options.home as LearningHome | undefined;
  const home = effectiveHome(homeOf(artifact, explicit ? { home: explicit } : null, readLearningHomeConfig(root)), root);
  const p = pathFor(artifact, home, root);
  if (!path.isAbsolute(p)) throw new Error(`resolved a relative path: ${p}`);
  // A repo-home answer is a path under a folder the repository controls: no
  // symbolic link at any segment, or the hook would append through it (H1).
  if (home === 'repo') {
    const rel = relUnder(root, p);
    const why = rel ? unsafeReason(root, rel) : 'the path is not under the root';
    if (why) throw new Error(`refused: ${why}`);
  }
  return p;
}

export async function learnPathCommand(artifact: string, options: LearnPathOptions = {}): Promise<void> {
  try {
    process.stdout.write(resolveLearnPath(artifact, options) + '\n');
  } catch {
    process.exitCode = 1;
  }
}

/**
 * paradigm internal state-dir [--root <dir>] — print the folder that holds
 * the session state judging agents (#session-state): one absolute path with
 * forward slashes on line 1, the root's real path on line 2, nothing else; exit 1 and nothing printed on any failure
 * (no home directory, or a home pointed inside the project). The hooks call
 * it once per project through `_pm_state_dir` (paradigm-resolve.sh), which
 * keeps the answer in the machine home. Also sweeps session folders older
 * than 7 days, at most once a day.
 */
export function resolveStateDir(options: { root?: string } = {}): string {
  const root = path.resolve(options.root ?? process.cwd());
  const dir = sessionStateRoot(root);
  if (!path.isAbsolute(dir)) throw new Error(`resolved a relative path: ${dir}`);
  // By the path as written and by the real path: a learning home configured inside the project is not outside the workspace.
  if (!machineHomeOrNull(root)) throw new Error('the session state folder would be inside the project');
  return dir.split(path.sep).join('/');
}

export async function stateDirCommand(options: { root?: string } = {}): Promise<void> {
  try {
    const dir = resolveStateDir(options);
    sweepSessionState(path.resolve(options.root ?? process.cwd()));
    // Line 2: the root's real path. The hooks keep both lines in the lookup file and compare an index header's root with it.
    process.stdout.write(`${dir}\n${physicalRoot(path.resolve(options.root ?? process.cwd()))}\n`);
  } catch {
    process.exitCode = 1;
  }
}
