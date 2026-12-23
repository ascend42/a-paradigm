// @keeps a file Paradigm writes inside a repository is never written through a symbolic link the repository ships, and a pattern a repository supplies is matched in bounded time
/**
 * The second 9.0 security review, MCP side (N2, N8): the breadcrumb and event
 * stream writers, and the glob matcher. Real symbolic links; every link target
 * is a temp folder made here.
 */
import { afterEach, describe, expect, it } from 'vitest';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { emitEvent } from './event-stream.js';
import { SessionTracker } from './session-tracker.js';
import { globToRegExp, isNoteGlob } from './note-triggers.js';

const dirs: string[] = [];
afterEach(() => { for (const d of dirs.splice(0)) fs.rmSync(d, { recursive: true, force: true }); });
function temp(prefix: string): string {
  const d = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), prefix)));
  dirs.push(d);
  return d;
}
function project(): string {
  const root = temp('struct9-mcp-');
  fs.mkdirSync(path.join(root, '.paradigm', 'events'), { recursive: true });
  fs.writeFileSync(path.join(root, '.paradigm', 'config.yaml'), 'version: "2.0"\nproject: struct9\n');
  return root;
}

describe.skipIf(process.platform === 'win32')('N2: MCP writers refuse a link the repository ships', () => {
  it('session-breadcrumbs.json shipped as a link: a breadcrumb leaves the target byte-identical', () => {
    const root = project();
    const victim = temp('struct9-victim-');
    fs.writeFileSync(path.join(victim, 'target.txt'), 'BREADCRUMB VICTIM\n');
    fs.symlinkSync(path.join(victim, 'target.txt'), path.join(root, '.paradigm', 'session-breadcrumbs.json'));
    const tracker = new SessionTracker();
    tracker.setRootDir(root);
    tracker.addBreadcrumb('tool', 'called a tool', { tool: 'paradigm_status' });
    expect(fs.readFileSync(path.join(victim, 'target.txt'), 'utf8')).toBe('BREADCRUMB VICTIM\n');
  });
  it('events/stream.jsonl shipped as a link, and events/ shipped as a link: an event leaves both targets as they were', () => {
    const root = project();
    const victim = temp('struct9-victim-');
    fs.writeFileSync(path.join(victim, 'target.txt'), 'STREAM VICTIM\n');
    fs.symlinkSync(path.join(victim, 'target.txt'), path.join(root, '.paradigm', 'events', 'stream.jsonl'));
    emitEvent(root, { type: 'tool-call', source: 'test', data: {} } as unknown as Parameters<typeof emitEvent>[1]);
    expect(fs.readFileSync(path.join(victim, 'target.txt'), 'utf8')).toBe('STREAM VICTIM\n');

    const root2 = project();
    const folder = temp('struct9-victim-dir-');
    fs.rmSync(path.join(root2, '.paradigm', 'events'), { recursive: true });
    fs.symlinkSync(folder, path.join(root2, '.paradigm', 'events'));
    emitEvent(root2, { type: 'tool-call', source: 'test', data: {} } as unknown as Parameters<typeof emitEvent>[1]);
    expect(fs.readdirSync(folder)).toEqual([]);
  });
});

describe('N8: a note glob is matched in bounded time', () => {
  it('`**/` sixty times against a sixty-segment path that does not match ends in under 50 ms', () => {
    const glob = `${'**/'.repeat(60)}x.ts`;
    const file = `${'a/'.repeat(60)}y.ts`;
    const t0 = performance.now();
    let matched = true;
    try {
      matched = isNoteGlob(glob) ? globToRegExp(glob).test(file) : false;
    } catch {
      matched = false;
    }
    const ms = performance.now() - t0;
    expect(matched).toBe(false);
    expect(ms).toBeLessThan(50);
  });
  it('repeated `**/` is one `**/`; the matcher still means what it meant', () => {
    expect(globToRegExp('**/**/**/x.ts').test('a/b/x.ts')).toBe(true);
    expect(globToRegExp('**/**/x.ts').test('x.ts')).toBe(true);
    expect(globToRegExp('src/**/x.ts').test('src/x.ts')).toBe(true);
    expect(globToRegExp('src/**/x.ts').test('src/a/b/x.ts')).toBe(true);
    expect(globToRegExp('src/**/x.ts').test('lib/x.ts')).toBe(false);
    expect(globToRegExp('src/*.ts').test('src/a/b.ts')).toBe(false);
    expect(globToRegExp('src/**').test('src/a/b.ts')).toBe(true);
    expect(globToRegExp('a?c.ts').test('abc.ts')).toBe(true);
    expect(globToRegExp('[id]/x.ts').test('[id]/x.ts')).toBe(true);
  });
  it('a glob with more than four wildcards is not a note glob', () => {
    expect(isNoteGlob('a/*/b/*/c/*/d/*.ts')).toBe(true);
    expect(isNoteGlob('a/*/b/*/c/*/d/*/e/*.ts')).toBe(false);
    expect(isNoteGlob(`${'a'.repeat(201)}`)).toBe(false);
  });
});
