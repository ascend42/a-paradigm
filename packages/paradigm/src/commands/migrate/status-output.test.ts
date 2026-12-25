/**
 * #migrate-advisory: `migrate --status` lists a manual step only under "Needs a
 * person or an agent", never under "Pending steps". Printed output, through migrateCommand.
 */
// @covers #migration-runner:round-trip seen output
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { migrateCommand } from './index.js';

let root: string;

/** An unmigrated assessment entry: the manual step `migrate-assessments-to-lore` needs a person. */
function manualPending(): void {
  const dir = path.join(root, '.paradigm', 'assessments', 'entries');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'old.yaml'), 'id: old\n');
}

/** What a command prints (stdout and console.log), with colour codes removed. */
async function captured(fn: () => Promise<void>): Promise<string> {
  const lines: string[] = [];
  const write = process.stdout.write;
  const log = console.log;
  process.stdout.write = ((c: string | Uint8Array) => { lines.push(String(c)); return true; }) as typeof process.stdout.write;
  console.log = (...a: unknown[]) => { lines.push(`${a.join(' ')}\n`); };
  try { await fn(); } finally { process.stdout.write = write; console.log = log; }
  return lines.join('').replace(/\u001b\[[0-9;]*m/g, '');
}

beforeEach(() => {
  root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'migrate-status-')));
  fs.mkdirSync(path.join(root, '.paradigm'));
  fs.writeFileSync(path.join(root, '.paradigm', 'config.yaml'), 'version: "2.0"\n');
});

afterEach(() => {
  fs.rmSync(root, { recursive: true, force: true });
});

describe('migrate --status: a manual step is not a pending step', () => {
  it('with only a manual step pending: no "Pending steps" section, and the step is listed under "Needs a person or an agent"', async () => {
    manualPending();
    // The automatic steps are applied first, so the manual step is the only one left.
    await migrateCommand({ quiet: true, root: [root] });
    const text = await captured(() => migrateCommand({ status: true, root: [root] }));
    expect(text).not.toContain('Pending steps');
    expect(text).toContain('Needs a person or an agent');
    expect(text.split('Needs a person or an agent')[1]).toContain('migrate-assessments-to-lore');
  }, 60_000);

  it('with one automatic and one manual step: "Pending steps" lists only the automatic one, the manual one is under "Needs"', async () => {
    manualPending();
    const text = await captured(() => migrateCommand({ status: true, root: [root] }));
    const [pending, needs] = text.split('Needs a person or an agent');
    expect(pending).toMatch(/Pending steps \(\d+\)/);
    expect(pending).not.toContain('migrate-assessments-to-lore');
    expect(needs).toContain('migrate-assessments-to-lore');
  }, 60_000);
});
