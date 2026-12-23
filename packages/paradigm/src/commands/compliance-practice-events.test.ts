// @keeps a Stop-path compliance check records its habit results as practice events in the project's sentinel.db, and refuses a linked sentinel folder
/**
 * Fourth security check, N8 and its side bug: compliance-check passed the
 * sentinel FOLDER as the database path, so the Stop hook's practice events
 * were never recorded. Real symbolic links; every target is a temp folder.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { SentinelStorage } from '@a-company/sentinel';
import { complianceCheckCommand } from './compliance.js';
import { createTempProject } from '../test-utils.js';

const realHome = { HOME: process.env.HOME, USERPROFILE: process.env.USERPROFILE, PARADIGM_LEARNING_HOME: process.env.PARADIGM_LEARNING_HOME };
let fakeHome = '';
let rootDir = '';
let printed: string[] = [];

beforeEach(() => {
  fakeHome = fs.mkdtempSync(path.join(os.tmpdir(), 'compliance-pe-home-'));
  process.env.HOME = fakeHome;
  process.env.USERPROFILE = fakeHome;
  process.env.PARADIGM_LEARNING_HOME = path.join(fakeHome, 'learning');
  rootDir = createTempProject({ withPurpose: true }).rootDir;
  vi.spyOn(process, 'cwd').mockReturnValue(rootDir);
  printed = [];
  vi.spyOn(console, 'log').mockImplementation((...args: unknown[]) => { printed.push(args.join(' ')); });
  vi.spyOn(console, 'error').mockImplementation((...args: unknown[]) => { printed.push(args.join(' ')); });
});

afterEach(() => {
  vi.restoreAllMocks();
  process.exitCode = 0;
  for (const [k, v] of Object.entries(realHome)) {
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
  fs.rmSync(rootDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  fs.rmSync(fakeHome, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
});

function habits(): { recorded: number; habits: Array<{ result: string }> } {
  const line = printed.find((l) => l.startsWith('{'));
  if (!line) throw new Error('no JSON line printed');
  return (JSON.parse(line) as { habits: { recorded: number; habits: Array<{ result: string }> } }).habits;
}

describe('compliance-check on-stop and practice events', () => {
  it('records one practice event for each habit it observed, readable from sentinel.db', async () => {
    fs.mkdirSync(path.join(rootDir, '.paradigm', 'sentinel'), { recursive: true });
    await complianceCheckCommand({ json: true, autoHeal: true, trigger: 'on-stop' });
    const res = habits();
    const observed = res.habits.filter((h) => h.result !== 'unknown').length;
    expect(observed).toBeGreaterThan(0);
    expect(res.recorded).toBe(observed);
    const db = path.join(rootDir, '.paradigm', 'sentinel', 'sentinel.db');
    expect(fs.statSync(db).isFile()).toBe(true);
    const storage = new SentinelStorage(db);
    await storage.ensureReady();
    expect(storage.getPracticeEvents({}).length).toBe(observed);
  });

  it('a linked sentinel folder is refused: nothing is recorded and nothing appears where it points', async () => {
    const victim = fs.mkdtempSync(path.join(os.tmpdir(), 'compliance-pe-victim-'));
    try {
      fs.mkdirSync(path.join(rootDir, '.paradigm'), { recursive: true });
      fs.symlinkSync(victim, path.join(rootDir, '.paradigm', 'sentinel'));
      await complianceCheckCommand({ json: true, autoHeal: true, trigger: 'on-stop' });
      expect(habits().recorded).toBe(0);
      expect(fs.readdirSync(victim)).toEqual([]);
    } finally {
      fs.rmSync(victim, { recursive: true, force: true });
    }
  });
});
