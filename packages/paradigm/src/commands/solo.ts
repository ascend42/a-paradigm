/**
 * paradigm solo — declare a deliberate solo (no-team) session.
 *
 * Part of the team-invocation funnel (Pillar 0): bypassing orchestration is
 * allowed, but it must be a legible recorded choice, not silent drift. A solo
 * declaration satisfies the orchestration gates (the team gate and
 * the stop hook's orchestration-required check) for the current session, and
 * appends a structured `solo-declared` event to the team-funnel telemetry.
 *
 * Reasons are ENUMERATED, not free-form — "enums give distributions, strings
 * give vibes" (Loid). The optional note is free text for clustering.
 */

import * as fs from 'fs';
import * as path from 'path';
import { out, success, error, dim, warn } from '../utils/cli-output.js';
import { soloDeclaredFile } from '../../../paradigm-mcp/src/utils/session-state.js';
import { appendTeamFunnelEvent, SOLO_REASONS, SoloReason } from '../core/team-funnel.js';
import { removeStateFile, safeMkdirAt, writeStateFile } from '../../../paradigm-mcp/src/utils/safe-write.js';

export function soloDeclare(reason: string, noteParts: string[] = []): void {
  const rootDir = process.cwd();

  if (!fs.existsSync(path.join(rootDir, '.paradigm'))) {
    error('Not a Paradigm project (no .paradigm/ directory).');
    process.exitCode = 1;
    return;
  }

  if (!SOLO_REASONS.includes(reason as SoloReason)) {
    error(`Invalid reason: "${reason}"`);
    out(`Valid reasons: ${SOLO_REASONS.join(' | ')}`);
    dim('  trivial       — one-liner / mechanical change, team adds no value');
    dim('  hotfix        — urgent fix where team latency is unacceptable');
    dim('  user-directed — the user explicitly asked for solo work');
    dim('  exploratory   — research/spike, no production code intended');
    process.exitCode = 1;
    return;
  }

  const note = noteParts.join(' ').trim() || undefined;

  // The mark the team gate (first source edit) and stop-hook Check 13 read; it expires by age.
  // In the machine home beside the session folders (#session-state), never in the workspace:
  // a file an agent drops at .paradigm/.solo-declared satisfies nothing, so a solo
  // declaration always comes with the team-funnel row written below.
  let marked = false;
  try {
    const marker = soloDeclaredFile(rootDir);
    safeMkdirAt(path.dirname(marker), { root: rootDir, mode: 0o700 });
    removeStateFile(marker, { root: rootDir });
    writeStateFile(marker, JSON.stringify({ timestamp: new Date().toISOString(), reason, ...(note ? { note } : {}) }) + '\n', { root: rootDir, mode: 0o600, exclusive: true });
    marked = true;
  } catch {
    /* said below */
  }

  // Durable telemetry — Loid calibrates the gates from the reason distribution.
  appendTeamFunnelEvent(rootDir, {
    type: 'solo-declared',
    source: 'cli',
    reason: reason as SoloReason,
    ...(note ? { note } : {}),
  });

  if (!marked) {
    warn(`Solo declared (${reason}) and recorded, but the mark the hooks read could not be written to the machine home, so the orchestration gates are not satisfied.`);
    dim('Check that your home directory is writable (or set PARADIGM_LEARNING_HOME).');
    process.exitCode = 1;
    return;
  }
  success(`Solo session declared (${reason}${note ? `: ${note}` : ''}).`);
  dim('Orchestration gates are satisfied for this work window (expires after ~4h; PARADIGM_GATE_TTL_HOURS to adjust).');
  dim('Recorded to team-funnel telemetry.');
}
