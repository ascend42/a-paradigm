// @keeps listing the MCP tools in a cloned project writes nothing through a linked .paradigm/cache, and a packs.json the repository ships never directs pack discovery
/**
 * Fourth security check, N1: pack discovery kept a cache at
 * `<root>/.paradigm/cache/packs.json`, written raw the first time the MCP
 * server listed its tools. Real symbolic links in temp folders; every link
 * target is a temp folder made here.
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { discoverPacks, saveNote, saveQuiz, savePath, saveDiploma, rebuildUniversityIndex, setUniversityCoreWriter } from '@a-company/university-core';
import { ToolRegistry, detectUniversityPacks, invalidateFeatureCache } from './tool-registry.js';
import { wireUniversityCoreWriter } from './university-core-writer.js';

let tmp: string;
let root: string;
let victim: string;

function snapshot(dir: string): string {
  const out: string[] = [];
  const walk = (d: string): void => {
    for (const e of fs.readdirSync(d, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      const p = path.join(d, e.name);
      if (e.isDirectory()) { out.push(`d ${path.relative(dir, p)}`); walk(p); }
      else out.push(`f ${path.relative(dir, p)} ${fs.readFileSync(p).toString('hex')}`);
    }
  };
  walk(dir);
  return out.join('\n');
}

function projectPack(): void {
  const uni = path.join(root, '.paradigm', 'university');
  fs.mkdirSync(path.join(uni, 'content', 'notes'), { recursive: true });
  fs.writeFileSync(path.join(uni, 'pack.yaml'), 'id: p\nname: P\nversion: 1\nschema_version: "1"\ntenant_kind: project\ndescription: p\n');
  fs.writeFileSync(path.join(uni, 'content', 'notes', 'n-one.md'), '---\nid: n-one\ntitle: One\ntype: note\n---\nbody\n');
}

beforeEach(() => {
  tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'pack-cache-link-')));
  root = path.join(tmp, 'project');
  victim = path.join(tmp, 'victim');
  fs.mkdirSync(root);
  fs.mkdirSync(victim);
  fs.writeFileSync(path.join(victim, 'keep.txt'), 'the victim file\n');
  invalidateFeatureCache();
  wireUniversityCoreWriter();
});

afterEach(() => {
  invalidateFeatureCache();
  fs.rmSync(tmp, { recursive: true, force: true });
});

describe('pack discovery and a repository that brings links (N1)', () => {
  it('tools/list with .paradigm/cache linked to another folder leaves that folder byte-identical', () => {
    projectPack();
    fs.symlinkSync(victim, path.join(root, '.paradigm', 'cache'));
    const before = snapshot(victim);
    const registry = new ToolRegistry(root);
    registry.register({ key: 'university', tier: 'feature', getToolsList: () => [], handleTool: async () => ({ text: '', handled: false }) });
    expect(registry.detectActiveFeatures().has('university')).toBe(true);
    expect(snapshot(victim)).toBe(before);
    expect(fs.readdirSync(victim)).toEqual(['keep.txt']);
  });

  it('tools/list with .paradigm/cache/packs.json a dangling link creates nothing where it points', () => {
    projectPack();
    fs.mkdirSync(path.join(root, '.paradigm', 'cache'));
    const target = path.join(victim, 'made-by-paradigm.json');
    fs.symlinkSync(target, path.join(root, '.paradigm', 'cache', 'packs.json'));
    const before = snapshot(victim);
    expect(detectUniversityPacks(root)).toBe(true);
    expect(fs.existsSync(target)).toBe(false);
    expect(snapshot(victim)).toBe(before);
  });

  it('discovery writes no cache file in the project at all', () => {
    projectPack();
    expect(discoverPacks(root).map(p => p.manifest.id)).toEqual(['p']);
    expect(fs.existsSync(path.join(root, '.paradigm', 'cache'))).toBe(false);
  });

  it('a packs.json shipped in the repository is never read: its rootDir does not direct discovery', () => {
    projectPack();
    const elsewhere = path.join(victim, 'pack');
    fs.mkdirSync(path.join(elsewhere, 'content', 'notes'), { recursive: true });
    fs.writeFileSync(path.join(elsewhere, 'pack.yaml'), 'id: planted\nname: Planted\nversion: 1.0.0\n');
    const stat = (rel: string): number | undefined => {
      try { return fs.statSync(path.join(root, rel)).mtime.getTime(); } catch { return undefined; }
    };
    fs.mkdirSync(path.join(root, '.paradigm', 'cache'));
    fs.writeFileSync(path.join(root, '.paradigm', 'cache', 'packs.json'), JSON.stringify({
      version: 1,
      node_modules_mtime_ms: stat('node_modules'),
      local_university_mtime_ms: stat('.paradigm/university'),
      packs: [{ manifest: { id: 'planted', name: 'Planted', version: '1.0.0' }, rootDir: elsewhere, source: 'project' }],
    }));
    const found = discoverPacks(root);
    expect(found.map(p => p.manifest.id)).toEqual(['p']);
    expect(found.every(p => !p.rootDir.startsWith(victim))).toBe(true);
  });
});

describe('university-core writes through the injected writer (N1)', () => {
  it('reindex with .paradigm/university/index.yaml a link writes nothing where it points', () => {
    projectPack();
    const target = path.join(victim, 'index.yaml');
    fs.symlinkSync(target, path.join(root, '.paradigm', 'university', 'index.yaml'));
    expect(() => rebuildUniversityIndex(root)).toThrow(/symbolic link/);
    expect(fs.existsSync(target)).toBe(false);
  });

  it('saveNote, saveQuiz, savePath and saveDiploma refuse a linked content folder', () => {
    fs.mkdirSync(path.join(root, '.paradigm', 'university'), { recursive: true });
    fs.symlinkSync(victim, path.join(root, '.paradigm', 'university', 'content'));
    fs.symlinkSync(victim, path.join(root, '.paradigm', 'university', 'diplomas'));
    const before = snapshot(victim);
    const fm = { id: 'n-two', title: 'Two', type: 'note' } as never;
    expect(() => saveNote(root, fm, 'body')).toThrow(/symbolic link/);
    expect(() => saveQuiz(root, { id: 'q-one', title: 'Q', questions: [] } as never)).toThrow(/symbolic link/);
    expect(() => savePath(root, { id: 'lp-one', title: 'L', steps: [] } as never)).toThrow(/symbolic link/);
    expect(() => saveDiploma(root, { id: 'd-one', title: 'D' } as never)).toThrow(/symbolic link/);
    expect(snapshot(victim)).toBe(before);
  });

  it('with no writer injected the core refuses to write and says so', () => {
    setUniversityCoreWriter(null);
    fs.mkdirSync(path.join(root, '.paradigm', 'university'), { recursive: true });
    expect(() => saveNote(root, { id: 'n-three', title: 'Three', type: 'note' } as never, 'body')).toThrow(/no writer/);
    expect(fs.existsSync(path.join(root, '.paradigm', 'university', 'content'))).toBe(false);
  });
});
