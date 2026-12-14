/**
 * `paradigm symphony` subcommands (src/commands/symphony/index.ts) against
 * two temp projects and an isolated HOME (the score lives in ~/.paradigm/score,
 * resolved from os.homedir() at import time, so HOME is set BEFORE import).
 *
 * Covered for real: join, leave, whoami, list, send, read, threads, thread,
 * resolve, status, request, requests, approve, deny, watch (fake interval).
 * Network commands (serve, join --remote) are tested on their error paths only.
 */
import { describe, it, expect, beforeEach, afterEach, afterAll, vi } from 'vitest';
import * as fs from 'node:fs';
import * as net from 'node:net';
import * as os from 'node:os';
import * as path from 'node:path';

const realHome = process.env.HOME;
const home = fs.mkdtempSync(path.join(os.tmpdir(), 'paradigm-symphony-home-'));
process.env.HOME = home;
const scoreDir = path.join(home, '.paradigm', 'score');

const sym = await import('../src/commands/symphony/index.js');

let alpha: string;
let beta: string;
let cwd: string;
let cwdSpy: ReturnType<typeof vi.spyOn>;
let logSpy: ReturnType<typeof vi.spyOn>;

const out = () => logSpy.mock.calls.map(c => c.join(' ')).join('\n');
const lastJson = () => {
  const calls = logSpy.mock.calls.map(c => String(c[0]));
  return JSON.parse(calls.reverse().find(c => /^\s*[[{]/.test(c))!);
};
const identityFile = (id: string) => path.join(scoreDir, 'agents', ...id.split('/'), 'identity.json');
const inAs = (dir: string) => { cwd = dir; };

function makeProject(name: string) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), `paradigm-sym-${name}-`));
  fs.mkdirSync(path.join(dir, '.paradigm'), { recursive: true });
  fs.writeFileSync(path.join(dir, '.paradigm', 'config.yaml'), `project: ${name}\n`);
  return dir;
}

beforeEach(() => {
  fs.rmSync(path.join(home, '.paradigm'), { recursive: true, force: true });
  alpha = makeProject('alpha');
  beta = makeProject('beta');
  cwd = alpha;
  cwdSpy = vi.spyOn(process, 'cwd').mockImplementation(() => cwd);
  logSpy = vi.spyOn(console, 'log').mockImplementation(() => {});
});

afterEach(() => {
  cwdSpy.mockRestore();
  logSpy.mockRestore();
  fs.rmSync(alpha, { recursive: true, force: true });
  fs.rmSync(beta, { recursive: true, force: true });
});

afterAll(() => {
  process.env.HOME = realHome;
  fs.rmSync(home, { recursive: true, force: true });
});

describe('join, whoami, leave', () => {
  it('whoami before join says not joined', async () => {
    await sym.symphonyWhoamiCommand();
    expect(out()).toContain('Not joined');
  });

  it('join registers this project and finds other live sessions', async () => {
    await sym.symphonyJoinCommand({});
    expect(out()).toContain('Joined as alpha/core');
    expect(out()).toContain('No other sessions found');
    const identity = JSON.parse(fs.readFileSync(identityFile('alpha/core'), 'utf8'));
    expect(identity).toMatchObject({ id: 'alpha/core', project: 'alpha', role: 'core', pid: process.pid });

    inAs(beta);
    logSpy.mockClear();
    await sym.symphonyJoinCommand({});
    expect(out()).toContain('Found 1 other session');
    expect(out()).toContain('alpha/core');
  });

  it('whoami shows identity, peers, threads and unread counts', async () => {
    await sym.symphonyJoinCommand({});
    inAs(beta);
    await sym.symphonyJoinCommand({});
    logSpy.mockClear();
    await sym.symphonyWhoamiCommand();
    expect(out()).toContain('beta/core');
    expect(out()).toContain('Project: beta');
    expect(out()).toMatch(/1 linked peer\b.*0 active threads.*0 unread/);
  });

  it('leave removes the identity, and a second leave finds nothing', async () => {
    await sym.symphonyJoinCommand({});
    await sym.symphonyLeaveCommand();
    expect(out()).toContain('Left the score: alpha/core');
    expect(fs.existsSync(identityFile('alpha/core'))).toBe(false);
    await sym.symphonyLeaveCommand();
    expect(out()).toContain('No active part found');
  });
});

describe('list and status', () => {
  it('list with nobody joined', async () => {
    await sym.symphonyListCommand({});
    expect(out()).toContain('No agents joined');
  });

  it('list shows local agents and non-revoked remote peers', async () => {
    await sym.symphonyJoinCommand({});
    fs.writeFileSync(path.join(scoreDir, 'peers.json'), JSON.stringify([
      { id: 'peer-1', displayName: 'P1', address: '10.0.0.2:3939', sharedSecret: 'x', connectedAt: 'c', lastSeen: 'l', revoked: false,
        agents: [{ id: 'remote/core', project: 'remote', role: 'core', status: 'awake' }] },
      { id: 'peer-2', displayName: 'P2', address: '10.0.0.3:3939', sharedSecret: 'x', connectedAt: 'c', lastSeen: 'l', revoked: true,
        agents: [{ id: 'gone/core', project: 'gone', role: 'core', status: 'awake' }] },
    ]));
    await sym.symphonyListCommand({ json: true });
    const res = lastJson();
    expect(res.local.map((a: any) => a.id)).toEqual(['alpha/core']);
    expect(res.remote).toEqual([{ id: 'remote/core', project: 'remote', role: 'core', status: 'awake', peerId: 'peer-1' }]);

    logSpy.mockClear();
    await sym.symphonyListCommand({});
    expect(out()).toContain('Symphony Agents (2)');
    expect(out()).toContain('remote: peer-1');
    expect(out()).not.toContain('gone/core');

    logSpy.mockClear();
    await sym.symphonyStatusCommand({});
    expect(out()).toContain('Identity: alpha/core');
    expect(out()).toContain('Peers: 1 connected (1 remote agents)');
  });

  it('list drops agents whose process is gone', async () => {
    await sym.symphonyJoinCommand({});
    const f = identityFile('alpha/core');
    const id = JSON.parse(fs.readFileSync(f, 'utf8'));
    id.pid = 2 ** 22 + 12345; // above any real pid
    fs.writeFileSync(f, JSON.stringify(id));
    await sym.symphonyListCommand({ json: true });
    expect(lastJson().local).toEqual([]);
    expect(fs.existsSync(f)).toBe(false);
  });

  it('status before joining, as JSON and plain', async () => {
    await sym.symphonyStatusCommand({ json: true });
    expect(lastJson()).toMatchObject({ identity: null, agents: [], peers: [], activeThreads: 0, unreadMessages: 0, pendingFileRequests: 0 });
    await sym.symphonyStatusCommand({});
    expect(out()).toContain('Not joined.');
    expect(out()).toContain('Peers:');
  });
});

describe('send, read, threads, resolve', () => {
  it('send auto-joins, opens a thread and delivers to the named agent; read shows then acknowledges', async () => {
    inAs(beta);
    await sym.symphonyJoinCommand({});
    inAs(alpha);
    logSpy.mockClear();
    await sym.symphonySendCommand('Please review #widget\nsecond line', { to: 'beta/core' });
    expect(out()).toContain('Auto-joined as alpha/core');
    expect(out()).toContain('Sent to 1 agent');
    const threadId = out().match(/Thread: (\S+)/)![1];

    inAs(beta);
    logSpy.mockClear();
    await sym.symphonyWhoamiCommand();
    expect(out()).toMatch(/1 active thread\b.*1 unread/);

    logSpy.mockClear();
    await sym.symphonyReadCommand();
    expect(out()).toContain('1 unread note');
    expect(out()).toContain('Please review #widget');
    expect(out()).toContain('second line');
    expect(out()).toContain(threadId);

    logSpy.mockClear();
    await sym.symphonyReadCommand();
    expect(out()).toContain('No unread notes');
  });

  it('read before joining says not joined', async () => {
    await sym.symphonyReadCommand();
    expect(out()).toContain('Not joined');
  });

  it('threads, thread and resolve round-trip a decision', async () => {
    await sym.symphonyThreadsCommand({});
    expect(out()).toContain('No threads');

    await sym.symphonySendCommand('Should we ship the very long topic that goes past the limit?', {});
    const threadId = out().match(/Thread: (\S+)/)![1];
    await sym.symphonySendCommand('Follow-up note', { thread: threadId });

    await sym.symphonyThreadsCommand({ json: true });
    const threads = lastJson();
    expect(threads).toHaveLength(1);
    expect(threads[0]).toMatchObject({ id: threadId, status: 'active' });

    logSpy.mockClear();
    await sym.symphonyThreadsCommand({});
    expect(out()).toContain('Threads (1)');

    logSpy.mockClear();
    await sym.symphonyThreadCommand(threadId);
    expect(out()).toContain('Follow-up note');
    expect(out()).toContain('Status: active');

    logSpy.mockClear();
    await sym.symphonyResolveCommand(threadId, { decision: 'Ship it' });
    expect(out()).toContain('Thread resolved');
    expect(out()).toContain('Decision: Ship it');

    logSpy.mockClear();
    await sym.symphonyThreadCommand(threadId);
    expect(out()).toContain('Status: resolved');
    expect(out()).toContain('Decision: Ship it');
  });

  it('thread and resolve report an unknown id', async () => {
    await sym.symphonyThreadCommand('t-missing');
    await sym.symphonyResolveCommand('t-missing', {});
    expect(out().match(/Thread not found: t-missing/g)).toHaveLength(2);
  });
});

describe('file requests', () => {
  it('request needs --from and lists the agents it could ask', async () => {
    inAs(beta);
    await sym.symphonyJoinCommand({});
    inAs(alpha);
    logSpy.mockClear();
    await sym.symphonyRequestCommand('src/a.ts', {});
    expect(out()).toContain('--from is required');
    expect(out()).toContain('beta/core');
  });

  it('request refuses a hard-denied path', async () => {
    await sym.symphonyRequestCommand('.env', { from: 'beta/core' });
    expect(out()).toContain('hard-deny list');
    await sym.symphonyRequestsCommand();
    expect(out()).toContain('No pending file requests');
  });

  it('request, list, approve delivers the file; approving twice fails', async () => {
    fs.writeFileSync(path.join(alpha, 'notes.txt'), 'hello world');
    await sym.symphonyRequestCommand('notes.txt', { from: 'beta/core', reason: 'need it' });
    const reqId = out().match(/File request created: (\S+)/)![1];

    logSpy.mockClear();
    await sym.symphonyRequestsCommand();
    expect(out()).toContain('Pending File Requests (1)');
    expect(out()).toContain('Reason: need it');

    logSpy.mockClear();
    await sym.symphonyApproveCommand(reqId, {});
    expect(out()).toContain('File request approved');
    expect(out()).toContain('Size: 11 bytes');

    logSpy.mockClear();
    await sym.symphonyApproveCommand(reqId, {});
    expect(out()).toContain('Request already');
  });

  it('deny resolves a pending request and rejects an unknown one', async () => {
    await sym.symphonyRequestCommand('notes.txt', { from: 'beta/core' });
    const reqId = out().match(/File request created: (\S+)/)![1];
    logSpy.mockClear();
    await sym.symphonyDenyCommand(reqId, { reason: 'not now' });
    expect(out()).toContain(`File request denied: ${reqId}`);
    expect(out()).toContain('Reason: not now');
    await sym.symphonyDenyCommand(reqId, {});
    expect(out()).toContain('not found or already resolved');
    await sym.symphonyApproveCommand('nope', {});
    expect(out()).toContain('File request not found: nope');
  });
});

describe('watch', () => {
  afterEach(() => {
    vi.clearAllTimers();
    vi.useRealTimers();
    process.removeAllListeners('SIGINT');
  });

  it('prints only new inbox notes and new threads, honouring the thread filter', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    inAs(beta);
    void sym.symphonyWatchCommand({ interval: '1000' });
    await Promise.resolve();
    expect(out()).toContain('Auto-joined as beta/core');
    expect(out()).toContain('Symphony Watch');

    inAs(alpha);
    await sym.symphonySendCommand('Hello beta', { to: 'beta/core' });
    logSpy.mockClear();
    vi.advanceTimersByTime(1000);
    expect(out()).toContain('Hello beta');
    expect(out()).toContain('[context]');
    expect(out()).toContain('New thread:');

    logSpy.mockClear();
    vi.advanceTimersByTime(1000);
    expect(out()).not.toContain('Hello beta'); // already shown

    // Heartbeat: the watcher marks its agent awake.
    const id = JSON.parse(fs.readFileSync(identityFile('beta/core'), 'utf8'));
    expect(id.lastPoll).toBeTruthy();
  });

  it('a thread filter hides notes from other threads', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    inAs(beta);
    await sym.symphonyJoinCommand({});
    void sym.symphonyWatchCommand({ interval: '500', thread: 't-other', quiet: true });
    await Promise.resolve();
    inAs(alpha);
    await sym.symphonySendCommand('Filtered out', { to: 'beta/core' });
    logSpy.mockClear();
    vi.advanceTimersByTime(500);
    expect(out()).not.toContain('Filtered out');
    expect(out()).not.toContain('New thread:'); // quiet
  });
});

describe('network commands (error paths only)', () => {
  // Regression symphony-serve-port-in-use: serve once printed "listening" and
  // hung when the port was taken (a dual-stack '::' bind succeeded beside an
  // IPv4 holder). startServer now binds IPv4, waits for 'listening' and
  // rejects on bind errors; serve reports one line and exits non-zero.
  it('symphony-serve-port-in-use: serve reports a port that is already in use', async () => {
    const blocker = net.createServer();
    await new Promise<void>(r => blocker.listen(0, '0.0.0.0', () => r()));
    const port = (blocker.address() as net.AddressInfo).port;
    const errSpy = vi.spyOn(process.stderr, 'write').mockImplementation(() => true);
    try {
      await sym.symphonyServeCommand({ port: String(port) });
      const err = errSpy.mock.calls.map(c => String(c[0])).join('');
      expect(err).toContain('Failed to start server');
      expect(err).toContain(`port ${port} is already in use`);
      expect(out()).not.toContain('listening');
      expect(process.exitCode).toBe(1);
    } finally {
      process.exitCode = undefined;
      errSpy.mockRestore();
      await new Promise<void>(r => blocker.close(() => r()));
    }
  });

  it('join --remote with an embedded code reports a refused connection', async () => {
    const probe = net.createServer();
    await new Promise<void>(r => probe.listen(0, '127.0.0.1', () => r()));
    const port = (probe.address() as net.AddressInfo).port;
    await new Promise<void>(r => probe.close(() => r()));
    await sym.symphonyJoinCommand({ remote: `127.0.0.1:${port}#123456` });
    expect(out()).toContain('embedded pairing code');
    expect(out()).toContain('Failed to connect');
  }, 20_000);
});
