// @covers #active-remediations:round-trip seen output
/**
 * v6.1 Sprint 1 Wave 5 — Case I + helper coverage
 *
 * Pure-function tests for `getActiveRemediations(cwd)`. The helper backs both
 * the hidden CLI (`paradigm internal active-remediations --json`) and the
 * `paradigm override list` command, so its filtering contract is load-bearing
 * for the bash Stop hook (Check 14) and the user-facing list view.
 *
 * Coverage:
 *   - Case I: expires_at honored — past timestamps filtered, future kept,
 *     missing-field treated as never-expiring.
 *   - Case J (helper side): missing `.paradigm/remediations/` dir → `[]`.
 *   - Schema discipline: malformed YAML and missing-required-field entries
 *     are skipped silently (per spec §12 #3) without crashing the helper.
 *   - .archived/ subdirectory is never read (Wave 1 audit-trail invariant).
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { isExpired, getActiveRemediations } from './active-remediations.js';

let tmpRoot: string;

function writeRemediation(id: string, body: string): void {
  const dir = path.join(tmpRoot, '.paradigm', 'remediations');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, `${id}.yaml`), body, 'utf8');
}

beforeEach(() => {
  tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'paradigm-active-rmd-'));
});

afterEach(() => {
  fs.rmSync(tmpRoot, { recursive: true, force: true });
});

describe('getActiveRemediations — helper contract', () => {
  // -------------------------------------------------------------------------
  // Case I: expires_at filtering
  //
  // BUG-V6.1-EXPIRES-AT (found 2026-04-27, fixed in 9.0): js-yaml loads an
  // unquoted ISO timestamp as a Date. The helper compared it to a string with
  // `<`, which is always false for a Date, so an expired remediation was
  // never filtered and a `guard` blocked the Stop hook for ever. It now
  // compares instants (isExpired) and prints ISO strings.
  // -------------------------------------------------------------------------
  it('I.1: filters out remediation whose expires_at is in the past', async () => {
    const past = new Date(Date.now() - 60_000).toISOString(); // 1 min ago
    writeRemediation(
      'rmd-expired',
      [
        'id: rmd-expired',
        'claimant: compliance',
        'severity: guard',
        'reason: should be filtered out',
        'unblock_hint: nothing to do',
        `created: ${new Date(Date.now() - 120_000).toISOString()}`,
        `expires_at: ${past}`,
      ].join('\n') + '\n',
    );

    const records = await getActiveRemediations(tmpRoot);
    expect(records.find((r) => r.id === 'rmd-expired')).toBeUndefined();
  });

  it('I.2: keeps remediation whose expires_at is in the future, and prints it as an ISO string', async () => {
    const future = new Date(Date.now() + 3_600_000).toISOString(); // 1h ahead
    writeRemediation(
      'rmd-future',
      [
        'id: rmd-future',
        'claimant: compliance',
        'severity: guard',
        'reason: still active',
        'unblock_hint: clear me later',
        `created: ${new Date().toISOString()}`,
        `expires_at: ${future}`,
      ].join('\n') + '\n',
    );

    const records = await getActiveRemediations(tmpRoot);
    const found = records.find((r) => r.id === 'rmd-future');
    expect(found).toBeDefined();
    expect(found!.expires_at).toBe(future);
  });

  it('I.2b: a quoted timestamp, another offset, and a value that is not a date', async () => {
    const body = (id: string, expires: string) => `id: ${id}\nclaimant: compliance\nseverity: guard\nreason: r\nexpires_at: ${expires}\n`;
    // quoted (a string after YAML), an hour ago
    writeRemediation('rmd-quoted-past', body('rmd-quoted-past', `"${new Date(Date.now() - 3_600_000).toISOString()}"`));
    // 30 minutes ahead, written in +14:00: as text it sorts after any UTC "now" only by luck; as an instant it is in the future
    const ahead = new Date(Date.now() + 1_800_000 + 14 * 3_600_000).toISOString().replace('Z', '+14:00');
    writeRemediation('rmd-offset-future', body('rmd-offset-future', `"${ahead}"`));
    // 30 minutes ago, written in -12:00: as text it can sort after "now"; as an instant it is past
    const behind = new Date(Date.now() - 1_800_000 - 12 * 3_600_000).toISOString().replace('Z', '-12:00');
    writeRemediation('rmd-offset-past', body('rmd-offset-past', `"${behind}"`));
    writeRemediation('rmd-not-a-date', body('rmd-not-a-date', 'whenever'));

    const ids = (await getActiveRemediations(tmpRoot)).map((r) => r.id);
    expect(ids).not.toContain('rmd-quoted-past');
    expect(ids).toContain('rmd-offset-future');
    expect(ids).not.toContain('rmd-offset-past');
    expect(ids).toContain('rmd-not-a-date'); // unreadable expiry: stays active, never silently dropped
    expect(isExpired(new Date(Date.now() - 1))).toBe(true);
    expect(isExpired(undefined)).toBe(false);
  });

  it('I.3: keeps remediation with no expires_at (never-expires semantics)', async () => {
    writeRemediation(
      'rmd-eternal',
      [
        'id: rmd-eternal',
        'claimant: security',
        'severity: advise',
        'reason: never expires',
        'unblock_hint: noop',
        `created: ${new Date().toISOString()}`,
      ].join('\n') + '\n',
    );

    const records = await getActiveRemediations(tmpRoot);
    const found = records.find((r) => r.id === 'rmd-eternal');
    expect(found).toBeDefined();
    expect(found!.expires_at).toBeUndefined();
  });

  // -------------------------------------------------------------------------
  // Case J (helper side): missing dir
  // -------------------------------------------------------------------------
  it('J: missing .paradigm/remediations/ directory returns [] without throwing', async () => {
    // Note: tmpRoot exists but no .paradigm/remediations/ underneath
    expect(fs.existsSync(path.join(tmpRoot, '.paradigm', 'remediations'))).toBe(
      false,
    );
    const records = await getActiveRemediations(tmpRoot);
    expect(records).toEqual([]);
  });

  // -------------------------------------------------------------------------
  // Defensive: malformed entries
  // -------------------------------------------------------------------------
  it('skips entries missing required fields and continues', async () => {
    writeRemediation(
      'rmd-good',
      [
        'id: rmd-good',
        'claimant: compliance',
        'severity: guard',
        'reason: valid record',
        'unblock_hint: do thing',
        `created: ${new Date().toISOString()}`,
      ].join('\n') + '\n',
    );
    // Missing claimant + severity + reason
    writeRemediation('rmd-malformed', 'id: rmd-malformed\n');

    const records = await getActiveRemediations(tmpRoot);
    expect(records.map((r) => r.id)).toContain('rmd-good');
    expect(records.map((r) => r.id)).not.toContain('rmd-malformed');
  });

  it('skips dotfiles like .gitkeep', async () => {
    const dir = path.join(tmpRoot, '.paradigm', 'remediations');
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, '.gitkeep'), '', 'utf8');
    fs.writeFileSync(path.join(dir, 'README.md'), '# notes\n', 'utf8');

    const records = await getActiveRemediations(tmpRoot);
    expect(records).toEqual([]);
  });

  it('does NOT read the .archived/ subdirectory', async () => {
    // Place a "live-looking" YAML inside .archived/ — must be invisible.
    const archivedDir = path.join(
      tmpRoot,
      '.paradigm',
      'remediations',
      '.archived',
    );
    fs.mkdirSync(archivedDir, { recursive: true });
    fs.writeFileSync(
      path.join(archivedDir, 'rmd-archived.yaml'),
      [
        'id: rmd-archived',
        'claimant: compliance',
        'severity: guard',
        'reason: cleared yesterday',
        'unblock_hint: noop',
        `created: ${new Date().toISOString()}`,
      ].join('\n') + '\n',
      'utf8',
    );

    const records = await getActiveRemediations(tmpRoot);
    expect(records.find((r) => r.id === 'rmd-archived')).toBeUndefined();
  });
});
