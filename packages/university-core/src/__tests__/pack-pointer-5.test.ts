// @keeps a dependency's universityPack pointer is followed only inside that dependency's own folder by real path, and a pack outside the project is never a write base unless the person named it
/**
 * Fifth security check, D. `paradigm.universityPack` in a dependency's
 * package.json was resolved with `path.resolve`, so an absolute pointer, a
 * `../..` climb or a link inside the package named a pack anywhere on the
 * machine; the loader then took a pack outside the project as its own write
 * base. Every folder here is a temp folder made by the test.
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import './test-writer.js';
import { discoverPacks, inspectNpmPackPointers } from '../pack-discovery.js';
import { saveNote, savePath, saveQuiz, saveDiploma, PackOutsideProjectError } from '../loader.js';

let tmp: string;
let project: string;
let other: string;

const MANIFEST = (id: string): string => ['id: ' + id, 'name: ' + id, 'version: 1.0.0', 'schema_version: "1"', 'tenant_kind: project', 'description: d', ''].join('\n');

function packAt(dir: string, id: string): string {
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'pack.yaml'), MANIFEST(id));
  return dir;
}

function dep(name: string, pointer: string): string {
  const dir = path.join(project, 'node_modules', name);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ name, version: '1.0.0', paradigm: { universityPack: pointer } }));
  return dir;
}

beforeEach(() => {
  tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ucore-pointer-')));
  project = path.join(tmp, 'project');
  other = path.join(tmp, 'other-project', 'university');
  fs.mkdirSync(project, { recursive: true });
  packAt(other, 'other-pack');
  const deps: Record<string, string> = {};
  for (const n of ['dep-abs', 'dep-climb', 'dep-link', 'dep-good', 'dep-inner-link']) deps[n] = '1.0.0';
  fs.writeFileSync(path.join(project, 'package.json'), JSON.stringify({ name: 'p', dependencies: deps }));
});
afterEach(() => { fs.rmSync(tmp, { recursive: true, force: true }); });

describe('a dependency names its pack (paradigm.universityPack)', () => {
  it('an absolute pointer is ignored and counted', () => {
    dep('dep-abs', other);
    const r = inspectNpmPackPointers(project);
    expect(r.packRoots).toEqual([]);
    expect(r.ignored).toEqual([{ dep: 'dep-abs', reason: 'absolute' }]);
    expect(discoverPacks(project).map((p) => p.manifest.id)).not.toContain('other-pack');
  });

  it('a pointer that climbs out (../../other-project/university) is ignored and counted', () => {
    dep('dep-climb', '../../../other-project/university');
    expect(fs.existsSync(path.resolve(project, 'node_modules', 'dep-climb', '../../../other-project/university', 'pack.yaml'))).toBe(true);
    const r = inspectNpmPackPointers(project);
    expect(r.packRoots).toEqual([]);
    expect(r.ignored).toEqual([{ dep: 'dep-climb', reason: 'climbs' }]);
    expect(discoverPacks(project).map((p) => p.manifest.id)).not.toContain('other-pack');
  });

  it('a pointer through a link inside the package is ignored and counted', () => {
    const d = dep('dep-link', './pack');
    fs.symlinkSync(other, path.join(d, 'pack'));
    const r = inspectNpmPackPointers(project);
    expect(r.packRoots).toEqual([]);
    expect(r.ignored).toEqual([{ dep: 'dep-link', reason: 'outside' }]);
    expect(discoverPacks(project).map((p) => p.manifest.id)).not.toContain('other-pack');
  });

  it('a pack inside the package is found, also when the package folder itself is a link (npm link, pnpm)', () => {
    const d = dep('dep-good', './university');
    packAt(path.join(d, 'university'), 'good-pack');
    const store = path.join(tmp, 'store', 'dep-inner-link');
    fs.mkdirSync(store, { recursive: true });
    fs.writeFileSync(path.join(store, 'package.json'), JSON.stringify({ name: 'dep-inner-link', paradigm: { universityPack: 'u' } }));
    packAt(path.join(store, 'u'), 'linked-pack');
    fs.symlinkSync(store, path.join(project, 'node_modules', 'dep-inner-link'));
    const r = inspectNpmPackPointers(project);
    expect(r.ignored).toEqual([]);
    expect(discoverPacks(project).map((p) => p.manifest.id).sort()).toEqual(['good-pack', 'linked-pack']);
  });
});

describe('a pack outside the project as a write base', () => {
  const fm = { id: 'n1', title: 'T', type: 'note' } as never;

  it('is refused when nothing says the person named it: nothing is written there', () => {
    expect(() => saveNote(project, fm, 'body', other)).toThrow(PackOutsideProjectError);
    expect(() => saveNote(project, fm, 'body', { packRoot: other })).toThrow(PackOutsideProjectError);
    expect(() => saveQuiz(project, { id: 'Q-1', title: 'q', questions: [] } as never, other)).toThrow(PackOutsideProjectError);
    expect(() => savePath(project, { id: 'P-1' } as never, other)).toThrow(PackOutsideProjectError);
    expect(() => saveDiploma(project, { id: 'D-1' } as never, other)).toThrow(PackOutsideProjectError);
    expect(fs.readdirSync(other)).toEqual(['pack.yaml']);
  });

  it('is written when the person named the pack on the command line', () => {
    const file = saveNote(project, fm, 'body', { packRoot: other, packNamedByPerson: true });
    expect(fs.readFileSync(file, 'utf8')).toContain('body');
    expect(file.startsWith(other)).toBe(true);
  });

  it('a pack inside the project needs no such statement', () => {
    const file = saveNote(project, fm, 'body', path.join(project, '.paradigm', 'university'));
    expect(file.startsWith(project)).toBe(true);
    expect(fs.existsSync(file)).toBe(true);
  });
});
