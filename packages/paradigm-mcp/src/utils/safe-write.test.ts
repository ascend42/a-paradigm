/**
 * #safe-write, and the generated-state writers that go through it
 * (#brief-index, #note-index, #work-map-store, #import-edges, #reindex,
 * #migrate-state): a repository that arrives with symbolic links in place of
 * `.paradigm` folders or files gets nothing written or removed outside
 * itself. Real symbolic links in temp folders; every link target is a temp
 * folder made here.
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { aggregateFromDirectory, buildSymbolIndex } from '@a-company/premise-core';
import {
  UnsafePathError,
  atomicWrite,
  boundedPath,
  linkOnPath,
  listRegularFiles,
  safeAppend,
  safeMkdir,
  safeRemoveFile,
  unsafeReason,
} from './safe-write.js';
import { briefIndexRefusal, compileBriefIndex, readBriefEntry, readBriefIndexHeader } from './brief-index.js';
import { briefIndexTrust, briefTrustDir, briefTrustKey, notePointerPath, readBriefNonce } from './brief-trust.js';
import { compileNoteIndex, LEGACY_NOTE_POINTER, noteIndexDir } from './note-index.js';
import { rebuildImportEdges } from './import-edges-store.js';
import { rebuildWorkMap } from './work-map-store.js';
import { migrationStateProblem, loadMigrationState, writeMigrateStatusCache } from './migrate-state.js';
import { rebuildStaticFiles, summarizeRebuild } from '../tools/reindex.js';
import type { LedgerSliceContext } from './ledger-slice.js';

let root: string;
let victim: string;

function write(rel: string, content: string, base = root): void {
  const abs = path.join(base, ...rel.split('/'));
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  fs.writeFileSync(abs, content);
}

/** Every file below `dir` with its bytes, and every folder: two snapshots are equal only when nothing was added, removed or changed. */
function snapshot(dir: string): Record<string, string> {
  const out: Record<string, string> = {};
  const walk = (d: string, prefix: string): void => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const rel = prefix ? `${prefix}/${e.name}` : e.name;
      if (e.isDirectory()) {
        out[`${rel}/`] = 'dir';
        walk(path.join(d, e.name), rel);
      } else out[rel] = fs.readFileSync(path.join(d, e.name)).toString('base64');
    }
  };
  walk(dir, '');
  return out;
}

async function ctx(): Promise<LedgerSliceContext> {
  const aggregation = await aggregateFromDirectory(root);
  return { rootDir: root, index: buildSymbolIndex(aggregation), aggregation };
}

const link = (target: string, rel: string): void => {
  const at = path.join(root, ...rel.split('/'));
  fs.mkdirSync(path.dirname(at), { recursive: true });
  fs.symlinkSync(target, at);
};

beforeEach(() => {
  root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'safe-write-root-')));
  victim = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'safe-write-victim-')));
  write('notes.txt', 'the person\'s own notes\n', victim);
  write('deep/keep.b', 'a file that only looks like an entry\n', victim);
  write('deep/photo.jpg', 'bytes\n', victim);
  write('src/x.ts', 'export const x = 1;\n');
  write('src/.purpose', 'version: "2.0"\ncomponents:\n  x-thing:\n    description: The x.\n    path: x.ts\n    traps:\n      - "Never rename x without its reader."\n');
});

afterEach(() => {
  fs.rmSync(root, { recursive: true, force: true });
  fs.rmSync(victim, { recursive: true, force: true });
});

describe('#safe-write', () => {
  it('writes through a temp file made beside the target, and leaves no temp file', () => {
    const abs = atomicWrite(root, '.paradigm/a/b.json', '{}');
    expect(fs.readFileSync(abs, 'utf8')).toBe('{}');
    expect(fs.readdirSync(path.dirname(abs))).toEqual(['b.json']);
    atomicWrite(root, '.paradigm/a/b.json', '{"n":1}');
    expect(fs.readFileSync(abs, 'utf8')).toBe('{"n":1}');
  });

  it('refuses a symbolic link at the target, at a parent folder and at the first folder, and writes nothing', () => {
    const before = snapshot(victim);
    link(path.join(victim, 'notes.txt'), '.paradigm/target.json');
    link(victim, '.paradigm/linked');
    expect(() => atomicWrite(root, '.paradigm/target.json', 'x')).toThrow(UnsafePathError);
    expect(() => atomicWrite(root, '.paradigm/linked/new.json', 'x')).toThrow(/symbolic link/);
    expect(() => atomicWrite(root, '.paradigm/linked/deep/new.json', 'x')).toThrow(UnsafePathError);
    expect(() => safeAppend(root, '.paradigm/target.json', 'x')).toThrow(UnsafePathError);
    expect(() => safeAppend(root, '.paradigm/linked/log.jsonl', 'x')).toThrow(UnsafePathError);
    expect(() => safeMkdir(root, '.paradigm/linked/made')).toThrow(UnsafePathError);
    expect(safeRemoveFile(root, '.paradigm/linked/notes.txt')).toBe(false);
    expect(safeRemoveFile(root, '.paradigm/target.json')).toBe(false);
    expect(snapshot(victim)).toEqual(before);
    expect(linkOnPath(root, '.paradigm/linked/deep/new.json')).toBe('.paradigm/linked');
    expect(unsafeReason(root, '.paradigm/linked/x')).toMatch(/\.paradigm\/linked is a symbolic link/);
  });

  it('refuses a link that stays inside the root too: a link is never written through', () => {
    fs.mkdirSync(path.join(root, 'elsewhere'));
    link(path.join(root, 'elsewhere'), '.paradigm/inside');
    expect(() => atomicWrite(root, '.paradigm/inside/x.json', 'x')).toThrow(UnsafePathError);
    expect(fs.readdirSync(path.join(root, 'elsewhere'))).toEqual([]);
  });

  it('refuses a path that climbs out or is absolute', () => {
    expect(() => atomicWrite(root, '../out.json', 'x')).toThrow(UnsafePathError);
    expect(() => atomicWrite(root, path.join(victim, 'abs.json'), 'x')).toThrow(UnsafePathError);
    expect(boundedPath(root, '../x')).toBeNull();
    expect(fs.existsSync(path.join(victim, 'abs.json'))).toBe(false);
  });

  it('a planted temp name is not written through: the temp file is created exclusively under a random name', () => {
    write('.paradigm/x.json', 'old');
    for (let i = 0; i < 3; i++) atomicWrite(root, '.paradigm/x.json', `v${i}`);
    expect(fs.readdirSync(path.join(root, '.paradigm'))).toEqual(['x.json']);
  });

  it('lists regular files only and never enters or lists a link', () => {
    write('.paradigm/list/a.b', '1');
    write('.paradigm/list/sub/c.b', '1');
    write('.paradigm/list/sub/d.txt', '1');
    link(victim, '.paradigm/list/out');
    link(path.join(victim, 'deep', 'keep.b'), '.paradigm/list/sub/l.b');
    expect(listRegularFiles(root, '.paradigm/list', (n) => n.endsWith('.b')).sort()).toEqual(['a.b', 'sub/c.b']);
    expect(listRegularFiles(root, '.paradigm/list/out')).toEqual([]);
  });
});

describe('C1: the brief index never writes or removes through a link', () => {
  const cases: Array<[string, () => void, RegExp]> = [
    ['.paradigm/.brief/f is a link', () => link(victim, '.paradigm/.brief/f'), /\.paradigm\/\.brief\/f is a symbolic link/],
    ['.paradigm/.brief is a link', () => link(victim, '.paradigm/.brief'), /\.paradigm\/\.brief is a symbolic link/],
    ['.paradigm is a link', () => link(victim, '.paradigm'), /\.paradigm is a symbolic link/],
  ];
  for (const [name, plant, why] of cases) {
    it(`${name}: the build is refused and the folder it points at is byte-identical`, async () => {
      plant();
      const before = snapshot(victim);
      const context = await ctx();
      const build = compileBriefIndex(context, { files: ['src/x.ts'] });
      expect(build.refused).toMatch(why);
      expect(build).toMatchObject({ entries: 0, written: 0, removed: 0 });
      expect(briefIndexRefusal(root)).toMatch(why);
      expect(snapshot(victim)).toEqual(before);
      // The note index writes its pointer nowhere near the repository, and never through the link.
      compileNoteIndex(context, { files: ['src/x.ts'] });
      expect(snapshot(victim)).toEqual(before);
    });

    it(`${name}: the reindex tool leaves the folder it points at byte-identical and says why`, async () => {
      plant();
      const before = snapshot(victim);
      let summary: Record<string, unknown> | null = null;
      let thrown = '';
      try {
        summary = summarizeRebuild(await rebuildStaticFiles(root));
      } catch (e) {
        thrown = (e as Error).message;
      }
      expect(snapshot(victim)).toEqual(before);
      if (summary) expect((summary.briefIndex as { refused?: string }).refused).toMatch(/^brief index refused: /);
      else expect(thrown).toMatch(/reindex refused: \.paradigm is a symbolic link/);
    });
  }

  it('a link in a nested entry folder: that entry is skipped, the rest is built, the target is untouched', async () => {
    write('src/deep/y.ts', 'export const y = 1;\n');
    write('src/deep/.purpose', 'version: "2.0"\ncomponents:\n  y-thing:\n    description: The y.\n    path: y.ts\n    traps:\n      - "Keep y."\n');
    link(victim, '.paradigm/.brief/f/src/deep');
    const before = snapshot(victim);
    const build = compileBriefIndex(await ctx(), { files: ['src/x.ts', 'src/deep/y.ts'] });
    expect(build.refused).toBeUndefined();
    expect(snapshot(victim)).toEqual(before);
    expect(readBriefEntry(root, 'src/x.ts')?.kind).toBe('full');
    expect(readBriefEntry(root, 'src/deep/y.ts')).toBeNull();
    expect(fs.lstatSync(path.join(root, '.paradigm', '.brief', 'f', 'src', 'deep')).isSymbolicLink()).toBe(true);
  });

  it('in a genuine f: a stale .b entry is removed, a planted file that is not an entry survives, a linked entry is not followed', async () => {
    const context = await ctx();
    compileBriefIndex(context, { files: ['src/x.ts'] });
    const f = path.join(root, '.paradigm', '.brief', 'f');
    write('.paradigm/.brief/f/src/gone.ts.b', 'brief-entry 1 kind=none chars=1\n{}\n');
    write('.paradigm/.brief/f/src/planted.txt', 'not an entry\n');
    write('.paradigm/.brief/f/README', 'not an entry\n');
    fs.symlinkSync(path.join(victim, 'deep', 'keep.b'), path.join(f, 'src', 'linked.ts.b'));
    const before = snapshot(victim);
    const build = compileBriefIndex(context, { files: ['src/x.ts'] });
    expect(build.removed).toBe(1);
    expect(fs.existsSync(path.join(f, 'src', 'gone.ts.b'))).toBe(false);
    expect(fs.readFileSync(path.join(f, 'src', 'planted.txt'), 'utf8')).toBe('not an entry\n');
    expect(fs.readFileSync(path.join(f, 'README'), 'utf8')).toBe('not an entry\n');
    expect(fs.lstatSync(path.join(f, 'src', 'linked.ts.b')).isSymbolicLink()).toBe(true);
    expect(snapshot(victim)).toEqual(before);
    // An entry that is a link is not read as an entry either.
    expect(readBriefEntry(root, 'src/linked.ts')).toBeNull();
  });
});

describe('H3: the other generated-state writers', () => {
  it('map.json, import-edges.json and .migrate-status are not written through a linked file', async () => {
    fs.mkdirSync(path.join(root, '.paradigm'));
    for (const name of ['map.json', 'import-edges.json', '.migrate-status', 'scan-index.json', 'navigator.yaml', 'manifest.consistency.json']) {
      link(path.join(victim, 'notes.txt'), `.paradigm/${name}`);
    }
    const before = snapshot(victim);
    const context = await ctx();
    expect(() => rebuildWorkMap({ rootDir: root, aggregation: context.aggregation }, ['src/x.ts'])).toThrow(UnsafePathError);
    expect(() => rebuildImportEdges(root)).toThrow(UnsafePathError);
    writeMigrateStatusCache(root, { cliVersion: '9.0.0', pending: 1, migratedWith: 'never', cliPackageJson: '/x/package.json', pendingSteps: [] });
    await rebuildStaticFiles(root).catch(() => undefined);
    expect(snapshot(victim)).toEqual(before);
    expect(fs.readFileSync(path.join(victim, 'notes.txt'), 'utf8')).toBe('the person\'s own notes\n');
  });

  it('reindex writes nothing through a linked index folder or a linked aspect-graph.db', async () => {
    write('personas/p.persona', 'id: p\nname: P\n', victim);
    write('protocols/one.protocol', 'id: one\nname: One\ndescription: d\ntrigger: [x]\nsteps:\n  - action: create\n    target: src/x.ts\n', victim);
    write('curriculum/s.syllabus', 'id: s\n', victim);
    write('university/content/notes/n.md', '---\nid: n\ntitle: N\ntype: note\n---\nbody\n', victim);
    write('sessions/keep', 'k\n', victim);
    fs.mkdirSync(path.join(root, '.paradigm'));
    link(path.join(victim, 'notes.txt'), '.paradigm/aspect-graph.db');
    for (const name of ['personas', 'protocols', 'curriculum', 'university']) link(path.join(victim, name), `.paradigm/${name}`);
    link(path.join(victim, 'sessions'), '.paradigm/.sessions');
    const before = snapshot(victim);
    await rebuildStaticFiles(root);
    const after = snapshot(victim);
    expect(Object.keys(after).filter((k) => !(k in before))).toEqual([]);
    expect(after).toEqual(before);
  });

  it('with real folders the same writers write their files', async () => {
    const result = await rebuildStaticFiles(root);
    expect(result.filesWritten).toEqual(expect.arrayContaining(['.paradigm/scan-index.json', '.paradigm/navigator.yaml', '.paradigm/import-edges.json', '.paradigm/map.json', '.paradigm/.brief/index']));
    writeMigrateStatusCache(root, { cliVersion: '9.0.0', pending: 2, migratedWith: 'never', cliPackageJson: '/x/package.json', pendingSteps: ['a-step'] });
    expect(fs.readFileSync(path.join(root, '.paradigm', '.migrate-status'), 'utf8')).toBe('9.0.0 2 never /x/package.json\na-step\n');
    expect(fs.readdirSync(path.join(root, '.paradigm')).filter((n) => n.endsWith('.tmp'))).toEqual([]);
  });

  it('N3: a migrate.yaml that is there and unreadable is a problem, not a first run', () => {
    expect(migrationStateProblem(root)).toBeNull(); // absent: a first run
    write('.paradigm/migrate.yaml', 'version: 1\napplied: []\n');
    expect(migrationStateProblem(root)).toBeNull();
    write('.paradigm/migrate.yaml', 'applied: [unclosed\n  : :\n');
    expect(migrationStateProblem(root)).toMatch(/cannot be read as YAML.*nothing was run/);
    write('.paradigm/migrate.yaml', '- a list\n');
    expect(migrationStateProblem(root)).toMatch(/not a YAML mapping/);
    write('.paradigm/migrate.yaml', `# ${'x'.repeat(2 * 1024 * 1024 + 10)}\napplied: []\n`);
    expect(migrationStateProblem(root)).toMatch(/over the 2048 KB/);
    expect(loadMigrationState(root)).toBeNull();
    fs.rmSync(path.join(root, '.paradigm', 'migrate.yaml'));
    write('state.yaml', 'version: 1\napplied:\n  - id: planted\n', victim);
    link(path.join(victim, 'state.yaml'), '.paradigm/migrate.yaml');
    expect(migrationStateProblem(root)).toMatch(/symbolic link/);
    expect(loadMigrationState(root)).toBeNull();
  });
});

describe('H1: the nonce that says an index was built here', () => {
  it('a build stores a nonce outside the repository, keyed by the real path, and writes the same one in the header', async () => {
    const context = await ctx();
    compileBriefIndex(context, { files: ['src/x.ts'] });
    const header = readBriefIndexHeader(root);
    expect(header?.nonce).toMatch(/^[0-9a-f]{32}$/);
    expect(readBriefNonce(root)).toBe(header?.nonce);
    const at = briefTrustDir(root);
    expect(at?.key).toBe(briefTrustKey(root.split(path.sep).join('/')));
    expect(at?.dir.startsWith(root)).toBe(false);
    expect(at?.dir.startsWith(path.join(process.env.PARADIGM_LEARNING_HOME as string, 'machine', 'brief-trust'))).toBe(true);
    expect(fs.readFileSync(path.join(at!.dir, 'nonce'), 'utf8')).toBe(`${header?.nonce}\nroot ${root.split(path.sep).join('/')}\n`);
    expect(fs.readFileSync(path.join(root, '.paradigm', '.brief', 'index'), 'utf8').split('\n')[2]).toBe(`nonce ${header?.nonce}`);
    expect(briefIndexTrust(root)).toEqual({ trusted: true });
    // A second build keeps the nonce: two builds running side by side agree.
    compileBriefIndex(context, { files: ['src/x.ts'] });
    expect(readBriefIndexHeader(root)?.nonce).toBe(header?.nonce);
  });

  it('an index that arrived with the repository is not trusted: no nonce, a made-up nonce, another root, a linked folder', async () => {
    // Shipped whole, never built here: no record in the machine state folder.
    write('.paradigm/.brief/index', `paradigm-brief-index 1\nroot ${root}\nnonce ${'ab'.repeat(16)}\nbuilt 2026-01-01T00:00:00.000Z\n`);
    fs.mkdirSync(path.join(root, '.paradigm', '.brief', 'f'), { recursive: true });
    expect(briefIndexTrust(root)).toMatchObject({ trusted: false, why: expect.stringMatching(/not built on this machine/) });
    write('.paradigm/.brief/index', `paradigm-brief-index 1\nroot ${root}\nbuilt 2026-01-01T00:00:00.000Z\n`);
    expect(briefIndexTrust(root)).toMatchObject({ trusted: false, why: expect.stringMatching(/no nonce/) });

    // Built here, then the header is replaced by one naming another folder.
    compileBriefIndex(await ctx(), { files: ['src/x.ts'] });
    expect(briefIndexTrust(root)).toEqual({ trusted: true });
    const header = fs.readFileSync(path.join(root, '.paradigm', '.brief', 'index'), 'utf8');
    write('.paradigm/.brief/index', header.replace(/^root .*$/m, `root ${victim}`));
    expect(briefIndexTrust(root)).toMatchObject({ trusted: false, why: expect.stringMatching(/another folder/) });
    write('.paradigm/.brief/index', header);

    // The entries folder swapped for a link after the build.
    fs.rmSync(path.join(root, '.paradigm', '.brief', 'f'), { recursive: true });
    link(victim, '.paradigm/.brief/f');
    expect(briefIndexTrust(root)).toMatchObject({ trusted: false, why: '.paradigm/.brief/f is a symbolic link' });
  });

  it('the note pointer is kept beside the nonce, never in the repository, and a pointer an older build left there is removed', async () => {
    write('.paradigm/.brief/notes-at', `paradigm-note-index 1\n${victim}\n${victim}/log.jsonl\n`);
    const before = snapshot(victim);
    const context = await ctx();
    compileBriefIndex(context, { files: ['src/x.ts'] });
    compileNoteIndex(context, { files: ['src/x.ts'] });
    expect(fs.existsSync(path.join(root, ...LEGACY_NOTE_POINTER.split('/')))).toBe(false);
    const pointer = notePointerPath(root) as string;
    expect(pointer.startsWith(root)).toBe(false);
    const lines = fs.readFileSync(pointer, 'utf8').split('\n');
    expect(lines[0]).toBe('paradigm-note-index 1');
    expect(lines[1]).toBe(noteIndexDir(root).split(path.sep).join('/'));
    expect(snapshot(victim)).toEqual(before);
  });

  it('a learning home inside the repository keeps no nonce: nothing in the repository can vouch for the index', async () => {
    const inside = path.join(root, '.paradigm', 'home');
    expect(briefTrustDir(root, { learningHome: inside })).toBeNull();
    compileBriefIndex(await ctx(), { files: ['src/x.ts'], learningHome: inside });
    expect(readBriefIndexHeader(root)?.nonce).toBe('');
    expect(fs.existsSync(inside)).toBe(false);
  });
});
