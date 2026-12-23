/**
 * paradigm relay [--json] [--days <n>]
 *
 * What agents flagged in their receipts, for this project: one line per
 * (code, target) with its count, the agent types that raised it and when it
 * was first and last seen, grouped by code. Read-only (#command-policy).
 *
 * A flag's free text is never printed, in either format: an agent may run
 * this command, and that text is whatever an earlier agent wrote.
 *
 * Symbol: #relay
 */

import {
  RELAY_BLOCKER_DAYS,
  RELAY_THRESHOLD_COUNT,
  RELAY_THRESHOLD_SESSIONS,
  relayLine,
  relaySummary,
  type RelayKey,
} from '../../../../paradigm-mcp/src/utils/relay.js';
import { dim, header, json, out } from '../../utils/cli-output.js';

export interface RelayCommandOptions {
  json?: boolean;
  days?: string;
  /** Project root (tests). Default: cwd. */
  root?: string;
}

const day = (iso: string): string => (iso ? iso.slice(0, 10) : 'unknown');

export async function relayCommand(options: RelayCommandOptions = {}): Promise<void> {
  const parsed = Number.parseInt(options.days ?? '', 10);
  const days = Number.isFinite(parsed) && parsed > 0 && parsed <= 3650 ? parsed : undefined;
  const summary = relaySummary(options.root ?? process.cwd(), days ? { days } : {});

  if (options.json) {
    json(summary);
    return;
  }

  header('Relay');
  if (summary.total === 0) {
    out(`No flags from agent receipts in the last ${summary.windowDays} days.`);
    return;
  }
  out(`${summary.keys.length} open key${summary.keys.length === 1 ? '' : 's'}, ${summary.total} flag${summary.total === 1 ? '' : 's'} in ${summary.windowDays} days; ${summary.blockers7d} blocker${summary.blockers7d === 1 ? '' : 's'} in the last ${RELAY_BLOCKER_DAYS}.`);
  const byCode = new Map<string, RelayKey[]>();
  for (const key of summary.keys) byCode.set(key.code, [...(byCode.get(key.code) ?? []), key]);
  const codes = [...byCode.entries()]
    .map(([code, keys]) => ({ code, keys, count: keys.reduce((n, k) => n + k.count, 0) }))
    .sort((a, b) => b.count - a.count || (a.code < b.code ? -1 : 1));
  for (const group of codes) {
    out('');
    out(`${group.code}  ${group.count}`);
    for (const key of group.keys) {
      const marks = [
        ...(key.blockers > 0 ? [`${key.blockers} as blocker`] : []),
        ...(key.atThreshold ? [`${RELAY_THRESHOLD_COUNT}+ times across ${RELAY_THRESHOLD_SESSIONS}+ sessions`] : []),
      ];
      out(`  ${relayLine(key)}  first ${day(key.first)}, last ${day(key.last)}${marks.length > 0 ? `  [${marks.join('; ')}]` : ''}`);
    }
  }
  out('');
  dim('Keys collect on code and target. The text agents wrote with a flag is stored and not shown.');
}
