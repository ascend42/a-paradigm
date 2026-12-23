/**
 * paradigm internal active-remediations — list non-expired remediation
 * blocks as JSON for the Stop hook (Check 14, v6.1 Sprint 1 spec §4).
 *
 * The bash hook calls this with `--json` so it never has to parse YAML
 * directly. Behavior is graceful — every error path returns `[]` and
 * exits 0 so a missing/broken paradigm install never breaks the user's
 * Stop hook.
 *
 * Symbol: #internal-active-remediations
 */

import * as fs from 'fs/promises';
import * as path from 'path';
import * as yaml from 'js-yaml';

interface ActiveRemediationsOptions {
  json?: boolean;
}

interface RemediationFile {
  id?: string;
  claimant?: string;
  severity?: 'advise' | 'auto-author' | 'guard';
  reason?: string;
  /** js-yaml loads an unquoted ISO timestamp as a Date and a quoted one as a string. */
  expires_at?: string | Date;
  created?: string | Date;
  // ...other fields tolerated and ignored for the helper output
}

export interface RemediationOutput {
  id: string;
  claimant: string;
  severity: string;
  reason: string;
  expires_at?: string;
  created?: string;
}

/** A timestamp field as it came out of YAML, as an ISO string. A value that is neither a date nor a string is dropped. */
function isoOf(value: unknown): string | undefined {
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? undefined : value.toISOString();
  return typeof value === 'string' && value !== '' ? value : undefined;
}

/**
 * True when `expiresAt` names a moment before `nowMs`. Compared as instants,
 * not as text: an unquoted YAML timestamp is a Date (and `Date < string` is
 * always false, so an expired remediation used to block for ever:
 * BUG-V6.1-EXPIRES-AT), and two ISO strings in different offsets do not sort
 * as text. A value that is not a date is not expired: the remediation stays
 * active until someone fixes or overrides it.
 */
export function isExpired(expiresAt: unknown, nowMs: number = Date.now()): boolean {
  const ms = expiresAt instanceof Date ? expiresAt.getTime() : typeof expiresAt === 'string' ? Date.parse(expiresAt) : NaN;
  return Number.isFinite(ms) && ms < nowMs;
}

/**
 * Pure helper — walks `.paradigm/remediations/`, parses each YAML, filters
 * expired/malformed entries. Used by both the hidden CLI helper command
 * and the public `paradigm override list` command (Wave 3) so they share
 * one source of truth and avoid subprocess overhead.
 */
export async function getActiveRemediations(
  cwd: string = process.cwd()
): Promise<RemediationOutput[]> {
  const remediationsDir = path.join(cwd, '.paradigm', 'remediations');

  const records: RemediationOutput[] = [];

  let entries: string[];
  try {
    entries = await fs.readdir(remediationsDir);
  } catch {
    // Missing dir → empty list (graceful per spec §12 #10, §4)
    return records;
  }

  const nowMs = Date.now();

  for (const entry of entries) {
    // Skip hidden files (.gitkeep, .archived, dotfiles) and non-yaml
    if (entry.startsWith('.')) continue;
    if (!entry.endsWith('.yaml') && !entry.endsWith('.yml')) continue;

    const filePath = path.join(remediationsDir, entry);
    let raw: string;
    try {
      const stat = await fs.stat(filePath);
      if (!stat.isFile()) continue;
      raw = await fs.readFile(filePath, 'utf8');
    } catch {
      continue; // unreadable individual file → skip silently
    }

    let parsed: RemediationFile | null;
    try {
      parsed = yaml.load(raw) as RemediationFile | null;
    } catch (err) {
      // Per spec §12 #3: log to stderr, continue with others, exit 0
      process.stderr.write(
        `paradigm internal active-remediations: skipping ${entry}: ${(err as Error).message}\n`
      );
      continue;
    }

    if (!parsed || typeof parsed !== 'object') continue;

    // expires_at filtering — past timestamps are skipped (spec §4)
    if (isExpired(parsed.expires_at, nowMs)) continue;

    if (!parsed.id || !parsed.claimant || !parsed.severity || !parsed.reason) {
      // Malformed but not parse-broken — skip silently
      continue;
    }

    records.push({
      id: parsed.id,
      claimant: parsed.claimant,
      severity: parsed.severity,
      reason: parsed.reason,
      ...(isoOf(parsed.expires_at) ? { expires_at: isoOf(parsed.expires_at) } : {}),
      ...(isoOf(parsed.created) ? { created: isoOf(parsed.created) } : {}),
    });
  }

  return records;
}

export async function activeRemediationsCommand(
  options: ActiveRemediationsOptions = {}
): Promise<void> {
  const records = await getActiveRemediations();
  // --json is the only documented mode; default to JSON for safety.
  void options;
  process.stdout.write(JSON.stringify(records) + '\n');
}
