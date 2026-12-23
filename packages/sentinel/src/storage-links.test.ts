// @keeps sentinel.db is never opened or saved through a symbolic link at the file or its folder, and a guard the caller injects can refuse the open with its reason
/**
 * Fourth security check, N8. Real symbolic links in temp folders; every link
 * target is a temp folder made here.
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { SentinelStorage } from './storage.js';

let tmp: string;
let victim: string;

const event = { habitId: 'h', habitCategory: 'discovery', result: 'followed', engineer: 'agent', sessionId: 's', symbolsTouched: [], filesModified: [] } as never;

beforeEach(() => {
  tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'sentinel-links-')));
  victim = path.join(tmp, 'victim');
  fs.mkdirSync(victim);
});
afterEach(() => { fs.rmSync(tmp, { recursive: true, force: true }); });

describe('sentinel.db and symbolic links (N8)', () => {
  it('a linked sentinel folder is refused with one line and nothing is made where it points', async () => {
    fs.mkdirSync(path.join(tmp, 'p', '.paradigm'), { recursive: true });
    fs.symlinkSync(victim, path.join(tmp, 'p', '.paradigm', 'sentinel'));
    const storage = new SentinelStorage(path.join(tmp, 'p', '.paradigm', 'sentinel', 'sentinel.db'));
    await expect(storage.ensureReady()).rejects.toThrow(/sentinel\.db was not opened: .*symbolic link/);
    expect(fs.readdirSync(victim)).toEqual([]);
  });

  it('a linked sentinel.db is refused and the file it points at keeps its bytes', async () => {
    const dir = path.join(tmp, 'p', '.paradigm', 'sentinel');
    fs.mkdirSync(dir, { recursive: true });
    const target = path.join(victim, 'other.db');
    fs.writeFileSync(target, 'not a database');
    fs.symlinkSync(target, path.join(dir, 'sentinel.db'));
    const storage = new SentinelStorage(path.join(dir, 'sentinel.db'));
    await expect(storage.ensureReady()).rejects.toThrow(/sentinel\.db was not opened: .*symbolic link/);
    expect(fs.readFileSync(target, 'utf8')).toBe('not a database');
  });

  it('a dangling linked sentinel.db creates nothing where it points', async () => {
    const dir = path.join(tmp, 'p', '.paradigm', 'sentinel');
    fs.mkdirSync(dir, { recursive: true });
    const target = path.join(victim, 'made.db');
    fs.symlinkSync(target, path.join(dir, 'sentinel.db'));
    await expect(new SentinelStorage(path.join(dir, 'sentinel.db')).ensureReady()).rejects.toThrow(/symbolic link/);
    expect(fs.existsSync(target)).toBe(false);
  });

  it('a linked .paradigm above the sentinel folder is refused', async () => {
    fs.mkdirSync(path.join(tmp, 'p'));
    fs.mkdirSync(path.join(victim, 'sentinel'));
    fs.symlinkSync(victim, path.join(tmp, 'p', '.paradigm'));
    await expect(new SentinelStorage(path.join(tmp, 'p', '.paradigm', 'sentinel', 'sentinel.db')).ensureReady()).rejects.toThrow(/symbolic link/);
    expect(fs.readdirSync(path.join(victim, 'sentinel'))).toEqual([]);
  });

  it('the injected guard refuses the open with its own reason', async () => {
    const db = path.join(tmp, 'p', '.paradigm', 'sentinel', 'sentinel.db');
    const storage = new SentinelStorage(db, { guard: () => 'the caller said no' });
    await expect(storage.ensureReady()).rejects.toThrow('sentinel.db was not opened: the caller said no');
    expect(fs.existsSync(path.dirname(db))).toBe(false);
  });

  it('a file swapped for a link after the open is refused at the next save, never written through', async () => {
    const dir = path.join(tmp, 'p', '.paradigm', 'sentinel');
    const db = path.join(dir, 'sentinel.db');
    const storage = new SentinelStorage(db);
    await storage.ensureReady();
    storage.recordPracticeEvent(event);
    const target = path.join(victim, 'other.db');
    fs.writeFileSync(target, 'not a database');
    fs.unlinkSync(db);
    fs.symlinkSync(target, db);
    expect(() => storage.recordPracticeEvent(event)).toThrow(/symbolic link/);
    expect(fs.readFileSync(target, 'utf8')).toBe('not a database');
  });

  it('a plain folder still works and the events are read back', async () => {
    const db = path.join(tmp, 'p', '.paradigm', 'sentinel', 'sentinel.db');
    const storage = new SentinelStorage(db);
    await storage.ensureReady();
    storage.recordPracticeEvent(event);
    const again = new SentinelStorage(db);
    await again.ensureReady();
    expect(again.getPracticeEvents({}).length).toBe(1);
    expect(fs.readdirSync(path.dirname(db))).toEqual(['sentinel.db']);
  });
});
