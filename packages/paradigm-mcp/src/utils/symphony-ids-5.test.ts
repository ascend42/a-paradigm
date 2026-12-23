// @keeps a Symphony id from a caller, a file or a network frame is one safe name before it becomes a path segment: an id with a slash or dots reads nothing and writes nothing
/**
 * Fifth security check, F. Thread, file-request and agent ids were joined
 * into paths under ~/.paradigm/score as they came: `../peers` read the peers
 * file as a thread, and `../../repo-ids` wrote the id registry. HOME is a
 * temp folder made here, set before the loader is imported.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

let tmp: string;
let home: string;
let score: string;
const saved = { HOME: process.env.HOME, USERPROFILE: process.env.USERPROFILE, PARADIGM_LEARNING_HOME: process.env.PARADIGM_LEARNING_HOME };

async function loader() {
  return import('./symphony-loader.js');
}

/** Every file below `dir`, with its content, to compare before and after. */
function snapshot(dir: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const f of fs.readdirSync(dir, { recursive: true }).map(String)) {
    const p = path.join(dir, f);
    if (fs.statSync(p).isFile()) out[f] = fs.readFileSync(p, 'utf8');
  }
  return out;
}

beforeEach(() => {
  tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'symphony-ids-')));
  home = path.join(tmp, 'home');
  score = path.join(home, '.paradigm', 'score');
  fs.mkdirSync(path.join(score, 'threads'), { recursive: true });
  process.env.HOME = home;
  process.env.USERPROFILE = home;
  delete process.env.PARADIGM_LEARNING_HOME;
  vi.resetModules();
});
afterEach(() => {
  for (const [k, v] of Object.entries(saved)) {
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
  fs.rmSync(tmp, { recursive: true, force: true });
});

describe('thread ids', () => {
  it('threadId "../peers" reads nothing (the peers file is not handed back as a thread)', async () => {
    fs.writeFileSync(path.join(score, 'peers.json'), JSON.stringify({ id: 'x', topic: 'secret', participants: [], status: 'active', lastActivity: '', messageCount: 0 }));
    const s = await loader();
    expect(s.loadThread('../peers')).toBeNull();
  });

  it('updateThread("../../repo-ids", ...) writes nothing', async () => {
    const registry = path.join(home, '.paradigm', 'repo-ids.json');
    fs.writeFileSync(registry, JSON.stringify({ id: 'r', participants: [], status: 'active', lastActivity: '', messageCount: 0, mine: true }));
    const before = snapshot(path.join(home, '.paradigm'));
    const s = await loader();
    expect(s.updateThread('../../repo-ids', { status: 'resolved' })).toBe(false);
    expect(s.resolveThread('../../repo-ids', 'x')).toBe(false);
    expect(snapshot(path.join(home, '.paradigm'))).toEqual(before);
  });

  it('a made thread (thr-<hex>) still loads and updates', async () => {
    const s = await loader();
    const t = s.createThread('topic', { id: 'proj/core', name: 'p', type: 'agent' });
    expect(s.loadThread(t.id)?.topic).toBe('topic');
    expect(s.updateThread(t.id, { status: 'resolved' })).toBe(true);
  });

  it('a message whose threadRoot is a path (a network frame) updates no file', async () => {
    fs.writeFileSync(path.join(score, 'peers.json'), JSON.stringify({ participants: [], messageCount: 0 }));
    const s = await loader();
    const before = fs.readFileSync(path.join(score, 'peers.json'), 'utf8');
    const m = s.buildMessage({ sender: { id: 'proj/core', name: 'p', type: 'agent' }, recipients: [{ id: 'proj/other', name: 'o', type: 'agent' }], intent: 'inform' as never, text: 'hi', threadRoot: '../peers' });
    s.routeMessage(m);
    expect(fs.readFileSync(path.join(score, 'peers.json'), 'utf8')).toBe(before);
  });
});

describe('agent ids', () => {
  it('an agent id that climbs is refused with a plain error: no folder is made, nothing is appended', async () => {
    const s = await loader();
    const before = snapshot(path.join(home, '.paradigm'));
    expect(() => s.getAgentDir('../../../victim')).toThrow(/not a valid agent id/);
    expect(() => s.appendToInbox('../../victim', { id: 'm' } as never)).toThrow(/not a valid agent id/);
    expect(() => s.getAgentDir('proj/..')).toThrow(/not a valid agent id/);
    expect(() => s.getAgentDir('a/b/c/d')).toThrow(/not a valid agent id/);
    expect(s.readInbox('../../victim')).toEqual([]);
    expect(snapshot(path.join(home, '.paradigm'))).toEqual(before);
    expect(fs.existsSync(path.join(home, 'victim'))).toBe(false);
  });

  it('a role with a slash or dots is refused at registration', async () => {
    const project = path.join(tmp, 'proj');
    fs.mkdirSync(project);
    const s = await loader();
    expect(() => s.registerAgent(project, '../../../../victim')).toThrow(/not a valid agent id/);
    expect(fs.existsSync(path.join(tmp, 'victim'))).toBe(false);
    expect(s.registerAgent(project, 'ui').id).toBe('proj/ui');
  });

  it('routeMessage delivers to valid recipients and skips one whose id is a path', async () => {
    const s = await loader();
    const m = s.buildMessage({ sender: { id: 'proj/core', name: 'p', type: 'agent' }, recipients: [{ id: '../../../victim', name: 'v', type: 'agent' }, { id: 'proj/other', name: 'o', type: 'agent' }], intent: 'inform' as never, text: 'hi' });
    expect(s.routeMessage(m)).toBe(1);
    expect(fs.existsSync(path.join(home, 'victim'))).toBe(false);
    expect(s.readInbox('proj/other').length).toBe(1);
  });
});

describe('file request ids', () => {
  it('a request id that is a path loads nothing and denies nothing', async () => {
    fs.writeFileSync(path.join(score, 'peers.json'), JSON.stringify({ request: { requestId: 'x' }, status: 'pending', createdAt: new Date().toISOString() }));
    const s = await loader();
    const before = fs.readFileSync(path.join(score, 'peers.json'), 'utf8');
    expect(s.loadFileRequest('../peers')).toBeNull();
    expect(s.denyFileRequest('../peers', 'no')).toBe(false);
    expect(fs.readFileSync(path.join(score, 'peers.json'), 'utf8')).toBe(before);
  });

  it('a stored record whose own requestId is a path is not written back anywhere else when it expires', async () => {
    fs.mkdirSync(path.join(score, 'file-requests'), { recursive: true });
    const registry = path.join(home, '.paradigm', 'repo-ids.json');
    fs.writeFileSync(registry, 'mine');
    fs.writeFileSync(path.join(score, 'file-requests', 'freq-aaaa.json'), JSON.stringify({ request: { requestId: '../../repo-ids' }, status: 'pending', createdAt: '2000-01-01T00:00:00.000Z' }));
    const s = await loader();
    s.expireOldRequests();
    expect(fs.readFileSync(registry, 'utf8')).toBe('mine');
  });
});
