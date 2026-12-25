// paradigm receipt waive <run> finds a failed claim in any session folder of the project's machine home (newest first), says which session it was in, and says where it looked when there is none.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { receiptWaiveCommand } from './index.js';
import { recordFailedClaims, claimsFailedFile, readFailedClaims } from '../../../../paradigm-mcp/src/utils/receipt-claims.js';
import { resetLearningStoreCaches } from '../../../../paradigm-mcp/src/utils/learning-stores.js';
import { resetRepoIdCache } from '../../../../paradigm-mcp/src/utils/repo-id.js';

const RUN = 'r-eeadcc55';
const REASON = 'the gate script was changed on purpose';
let base: string;
let root: string;
const saved: Record<string, string | undefined> = {};
let stdout: string;
let stderr: string;

beforeEach(() => {
  base = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'waive-any-')));
  for (const k of ['HOME', 'USERPROFILE', 'PARADIGM_LEARNING_HOME', 'PARADIGM_LEARNING_ASSUME_REPO', 'CLAUDE_SESSION_ID', 'CLAUDE_CODE_SESSION_ID']) saved[k] = process.env[k];
  process.env.HOME = path.join(base, 'home');
  process.env.USERPROFILE = path.join(base, 'home');
  process.env.PARADIGM_LEARNING_HOME = path.join(base, 'home', '.paradigm');
  process.env.PARADIGM_LEARNING_ASSUME_REPO = '1';
  delete process.env.CLAUDE_SESSION_ID;
  delete process.env.CLAUDE_CODE_SESSION_ID;
  fs.mkdirSync(process.env.PARADIGM_LEARNING_HOME, { recursive: true });
  root = path.join(base, 'project');
  fs.mkdirSync(path.join(root, '.paradigm'), { recursive: true });
  fs.writeFileSync(path.join(root, '.paradigm', 'config.yaml'), 'version: "2.0"\nproject: p\n');
  resetLearningStoreCaches();
  resetRepoIdCache();
  process.exitCode = 0;
  stdout = '';
  stderr = '';
  vi.spyOn(process.stdout, 'write').mockImplementation((chunk: string | Uint8Array) => { stdout += String(chunk); return true; });
  vi.spyOn(process.stderr, 'write').mockImplementation((chunk: string | Uint8Array) => { stderr += String(chunk); return true; });
});

afterEach(() => {
  vi.restoreAllMocks();
  for (const [k, v] of Object.entries(saved)) { if (v === undefined) delete process.env[k]; else process.env[k] = v; }
  process.exitCode = 0;
  fs.rmSync(base, { recursive: true, force: true });
});

// The ingest writer's own call (receipt.ts recordFailedClaims), in a session folder.
const ingestFailure = (session: string, run: string): void => {
  recordFailedClaims(root, session, run, 'paradigm:builder', [{ item: 'c1', code: 'extra-files', target: 'claude-code-team-gate.sh' }]);
  expect(readFailedClaims(claimsFailedFile(root, session))).toHaveLength(1);
};

describe('paradigm receipt waive finds the failed claim from a plain shell', () => {
  it('waives a claim written by ingest in a session folder, with no session in the environment, and names the session', async () => {
    ingestFailure('sess-from-hook', RUN);
    await receiptWaiveCommand(RUN, { root, reason: REASON, terminal: true });
    expect(process.exitCode).toBe(0);
    expect(readFailedClaims(claimsFailedFile(root, 'sess-from-hook'))).toHaveLength(0);
    expect(stdout + stderr).toContain('sess-from-hook');
  });

  it('waives in every session folder that holds the run, newest first', async () => {
    ingestFailure('sess-older', RUN);
    const older = new Date(Date.now() - 3600 * 1000);
    fs.utimesSync(claimsFailedFile(root, 'sess-older'), older, older);
    ingestFailure('sess-newer', RUN);
    await receiptWaiveCommand(RUN, { root, reason: REASON, terminal: true });
    expect(process.exitCode).toBe(0);
    expect(readFailedClaims(claimsFailedFile(root, 'sess-older'))).toHaveLength(0);
    expect(readFailedClaims(claimsFailedFile(root, 'sess-newer'))).toHaveLength(0);
    const text = stdout + stderr;
    expect(text.indexOf('sess-newer')).toBeGreaterThanOrEqual(0);
    expect(text.indexOf('sess-newer')).toBeLessThan(text.indexOf('sess-older'));
  });

  it('when no session holds the run, says where it looked', async () => {
    ingestFailure('sess-other', 'r-0a0a0a0a');
    await receiptWaiveCommand(RUN, { root, reason: REASON, terminal: true });
    expect(process.exitCode).toBe(1);
    expect(readFailedClaims(claimsFailedFile(root, 'sess-other'))).toHaveLength(1);
    expect(stderr).toContain('No failed claim is recorded for run ' + RUN);
    expect(stderr).toContain(path.dirname(path.dirname(claimsFailedFile(root, 'sess-other'))));
  });
});
