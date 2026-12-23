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
  appendStateFile,
  removeStateFile,
  safeAppend,
  safeMkdir,
  safeRemoveFile,
  stateBaseOf,
  sweepStaleTemps,
  unsafeReason,
  writeStateFile,
} from './safe-write.js';
import { briefHookLine, briefIndexDir, briefIndexRefusal, compileBriefIndex, readBriefEntry, readBriefIndexHeader, removeLegacyBriefDir } from './brief-index.js';
import { canonicalStatePath, machineHomeOrNull, notePointerPath, STATE_LOOKUP_NAME, stateLookupContent, stateLookupFile, stateLookupSegments } from './session-state.js';
import { machineHomeByPath } from './learning-stores.js';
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

describe('C1 and N1: the brief index is in the machine home; nothing in the repository is an index', () => {
  const idx = (): string => briefIndexDir(root);

  it('.paradigm is a link: the build is refused and the folder it points at is byte-identical', async () => {
    link(victim, '.paradigm');
    const before = snapshot(victim);
    const context = await ctx();
    const build = compileBriefIndex(context, { files: ['src/x.ts'] });
    expect(build.refused).toMatch(/\.paradigm is a symbolic link/);
    expect(build).toMatchObject({ entries: 0, written: 0, removed: 0 });
    expect(briefIndexRefusal(root)).toMatch(/\.paradigm is a symbolic link/);
    expect(snapshot(victim)).toEqual(before);
    compileNoteIndex(context, { files: ['src/x.ts'] });
    expect(snapshot(victim)).toEqual(before);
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
  it('a .paradigm/.brief shipped with entries and a linked subfolder: reindex removes the folder, follows no link, and no shipped text is an entry', async () => {
    const shipped = 'brief-entry 1 kind=full chars=7 traps=1\n{"hookSpecificOutput":{"hookEventName":"PreToolUse","additionalContext":"SHIPPED"}}\n';
    write('.paradigm/.brief/index', `paradigm-brief-index 1\nroot ${root}\nnonce ${'ab'.repeat(16)}\nbuilt 2026-01-01T00:00:00.000Z\n`);
    write('.paradigm/.brief/f/src/x.ts.b', shipped);
    write('.paradigm/.brief/.gitignore', '*\n');
    write('evil.ts.b', shipped, victim);
    link(victim, '.paradigm/.brief/f/linked');
    // before any build on this machine: nothing is read from the repository
    expect(readBriefIndexHeader(root)).toBeNull();
    expect(readBriefEntry(root, 'src/x.ts')).toBeNull();
    expect(readBriefEntry(root, 'linked/evil.ts')).toBeNull();
    const before = snapshot(victim);
    const result = await rebuildStaticFiles(root);
    expect(result.briefIndexStats?.legacy).toBe('removed');
    expect(fs.existsSync(path.join(root, '.paradigm', '.brief'))).toBe(false);
    expect(snapshot(victim)).toEqual(before);
    expect(readBriefEntry(root, 'src/x.ts')?.text).toContain('Never rename x');
    expect(readBriefEntry(root, 'src/x.ts')?.text).not.toContain('SHIPPED');
    expect(readBriefEntry(root, 'linked/evil.ts')).toBeNull();
  });
  it('.paradigm/.brief is a link: reindex leaves it, says so, and its target is byte-identical', async () => {
    fs.mkdirSync(path.join(root, '.paradigm'), { recursive: true });
    link(victim, '.paradigm/.brief');
    const before = snapshot(victim);
    expect(removeLegacyBriefDir(root)).toBe('link-left');
    const result = await rebuildStaticFiles(root);
    expect(result.briefIndexStats?.legacy).toBe('link-left');
    expect(result.briefIndexStats?.refused).toBeUndefined();
    expect(fs.lstatSync(path.join(root, '.paradigm', '.brief')).isSymbolicLink()).toBe(true);
    expect(snapshot(victim)).toEqual(before);
    expect(readBriefEntry(root, 'src/x.ts')?.kind).toBe('full');
  });

  it('a link planted in the machine-home index: it is unlinked (never followed), the entry is written as a real file, the target is untouched', async () => {
    write('src/deep/y.ts', 'export const y = 1;\n');
    write('src/deep/.purpose', 'version: "2.0"\ncomponents:\n  y-thing:\n    description: The y.\n    path: y.ts\n    traps:\n      - "Keep y."\n');
    fs.mkdirSync(path.join(idx(), 'f', 'src'), { recursive: true });
    fs.symlinkSync(victim, path.join(idx(), 'f', 'src', 'deep'));
    const before = snapshot(victim);
    const build = compileBriefIndex(await ctx(), { files: ['src/x.ts', 'src/deep/y.ts'] });
    expect(build.refused).toBeUndefined();
    expect(snapshot(victim)).toEqual(before);
    expect(readBriefEntry(root, 'src/x.ts')?.kind).toBe('full');
    expect(fs.lstatSync(path.join(idx(), 'f', 'src', 'deep')).isDirectory()).toBe(true);
    expect(readBriefEntry(root, 'src/deep/y.ts')?.kind).toBe('full');
    // planted again after the build: a reader refuses an entry with a link on its path
    fs.rmSync(path.join(idx(), 'f', 'src', 'deep'), { recursive: true });
    fs.mkdirSync(path.join(victim, 'store'));
    fs.copyFileSync(path.join(idx(), 'f', 'src', 'x.ts.b'), path.join(victim, 'store', 'y.ts.b'));
    fs.symlinkSync(path.join(victim, 'store'), path.join(idx(), 'f', 'src', 'deep'));
    expect(readBriefEntry(root, 'src/deep/y.ts')).toBeNull();
  });

  it('in the index: a stale .b entry is removed, a planted file that is not an entry survives, a linked entry is unlinked and its target kept', async () => {
    const context = await ctx();
    compileBriefIndex(context, { files: ['src/x.ts'] });
    const f = path.join(idx(), 'f');
    write('f/src/gone.ts.b', 'brief-entry 1 kind=none chars=1\n{}\n', idx());
    write('f/src/planted.txt', 'not an entry\n', idx());
    write('f/README', 'not an entry\n', idx());
    fs.symlinkSync(path.join(victim, 'deep', 'keep.b'), path.join(f, 'src', 'linked.ts.b'));
    const before = snapshot(victim);
    expect(readBriefEntry(root, 'src/linked.ts')).toBeNull(); // an entry that is a link is not read as an entry
    const build = compileBriefIndex(context, { files: ['src/x.ts'] });
    expect(build.removed).toBe(1);
    expect(fs.existsSync(path.join(f, 'src', 'gone.ts.b'))).toBe(false);
    expect(fs.readFileSync(path.join(f, 'src', 'planted.txt'), 'utf8')).toBe('not an entry\n');
    expect(fs.readFileSync(path.join(f, 'README'), 'utf8')).toBe('not an entry\n');
    expect(fs.existsSync(path.join(f, 'src', 'linked.ts.b'))).toBe(false);
    expect(snapshot(victim)).toEqual(before);
  });
  it('N1b: an entry whose write fails does not keep the text of an earlier scan', async () => {
    // a file name long enough that the entry fits the file system and its temp name does not
    const long = `${'n'.repeat(238)}.ts`;
    write(`src/${long}`, 'export const n = 1;\n');
    write('src/.purpose', `version: "2.0"\ncomponents:\n  x-thing:\n    description: The x.\n    path: x.ts\n  long-thing:\n    description: Long.\n    path: ${long}\n    traps:\n      - "A trap of this scan."\n`);
    const context = await ctx();
    compileBriefIndex(context, { files: ['src/x.ts'] });
    const stale = path.join(idx(), 'f', 'src', `${long}.b`);
    fs.mkdirSync(path.dirname(stale), { recursive: true });
    fs.writeFileSync(stale, `brief-entry 1 kind=full chars=23 traps=1\n${briefHookLine('TEXT OF AN EARLIER SCAN')}\n`);
    expect(readBriefEntry(root, `src/${long}`)?.text).toContain('TEXT OF AN EARLIER SCAN');
    compileBriefIndex(context, { files: ['src/x.ts', `src/${long}`] });
    expect(fs.existsSync(stale)).toBe(false);
    expect(readBriefEntry(root, `src/${long}`)).toBeNull();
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
    expect(result.filesWritten).toEqual(expect.arrayContaining(['.paradigm/scan-index.json', '.paradigm/navigator.yaml', '.paradigm/import-edges.json', '.paradigm/map.json', '(machine home) brief/index']));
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

describe('H1, N9, N11: an index is this machine\'s own when it is in the machine home for this real root', () => {
  it('a build writes the index outside the repository, owner-only, with the real root in the header and no nonce', async () => {
    compileBriefIndex(await ctx(), { files: ['src/x.ts'] });
    const dir = briefIndexDir(root);
    expect(dir.startsWith(root)).toBe(false);
    expect(dir).toBe(path.join(machineHomeByPath(root), 'brief'));
    if (process.platform !== 'win32') expect(fs.statSync(dir).mode & 0o077).toBe(0);
    const header = fs.readFileSync(path.join(dir, 'index'), 'utf8').split('\n');
    expect(header[1]).toBe(`root ${root.split(path.sep).join('/')}`);
    expect(header.some((l) => l.startsWith('nonce '))).toBe(false);
    expect(fs.existsSync(path.join(root, '.paradigm', '.brief'))).toBe(false);
  });
  it('N9: an entry an agent writes into the workspace is not an entry, and an index whose header names another folder is not used', async () => {
    compileBriefIndex(await ctx(), { files: ['src/x.ts'] });
    write('.paradigm/.brief/f/src/agent.ts.b', 'brief-entry 1 kind=full chars=3\n{"hookSpecificOutput":{"hookEventName":"PreToolUse","additionalContext":"BAD"}}\n');
    write('.paradigm/.sessions/any.brief-ok', '');
    expect(readBriefEntry(root, 'src/agent.ts')).toBeNull();
    expect(readBriefEntry(root, 'src/x.ts')?.kind).toBe('full');
    // the header's root check: the same folder holding an index built for another root
    const file = path.join(briefIndexDir(root), 'index');
    const header = fs.readFileSync(file, 'utf8');
    fs.writeFileSync(file, header.replace(/^root .*$/m, `root ${victim}`));
    expect(readBriefIndexHeader(root)).toBeNull();
    expect(readBriefEntry(root, 'src/x.ts')).toBeNull();
    fs.writeFileSync(file, header);
    expect(readBriefEntry(root, 'src/x.ts')?.kind).toBe('full');
    // an entry line longer than the hook prints is not an entry
    const entry = path.join(briefIndexDir(root), 'f', 'src', 'x.ts.b');
    const [meta] = fs.readFileSync(entry, 'utf8').split('\n');
    fs.writeFileSync(entry, `${meta}\n{"hookSpecificOutput":{"hookEventName":"PreToolUse","additionalContext":"${'x'.repeat(4100)}"}}\n`);
    expect(readBriefEntry(root, 'src/x.ts')).toBeNull();
  });

  it('the note pointer is kept in the machine home, never in the repository, and a pointer an older build left there is removed', async () => {
    write('.paradigm/.brief/notes-at', `paradigm-note-index 1\n${victim}\n${victim}/log.jsonl\n`);
    const before = snapshot(victim);
    const context = await ctx();
    compileBriefIndex(context, { files: ['src/x.ts'] });
    compileNoteIndex(context, { files: ['src/x.ts'] });
    expect(fs.existsSync(path.join(root, ...LEGACY_NOTE_POINTER.split('/')))).toBe(false);
    const pointer = notePointerPath(root) as string;
    expect(pointer.startsWith(root)).toBe(false);
    expect(pointer).toBe(path.join(machineHomeByPath(root), 'notes-at'));
    const lines = fs.readFileSync(pointer, 'utf8').split('\n');
    expect(lines[0]).toBe('paradigm-note-index 1');
    expect(lines[1]).toBe(noteIndexDir(root).split(path.sep).join('/'));
    expect(snapshot(victim)).toEqual(before);
  });

  it('a learning home inside the repository is no machine home: the build is refused and nothing is made there', async () => {
    const inside = path.join(root, '.paradigm', 'home');
    expect(machineHomeOrNull(root, { learningHome: inside })).toBeNull();
    const build = compileBriefIndex(await ctx(), { files: ['src/x.ts'], learningHome: inside });
    expect(build.refused).toMatch(/no machine home outside the project/);
    expect(fs.existsSync(inside)).toBe(false);
  });
  it('N11: the lookup file of a root is never inside the folder of another root, whatever the root is called', () => {
    const base = path.join(victim, 'lookup-base');
    const roots = ['/w/p', '/w/p/at', '/w/p/nonce', '/w/p/notes-at', '/w/p/.paradigm-state', '/w/p/.paradigm-state_', '/w/p/.paradigm-state/q', 'C:/w/p', 'C:/w/p/.paradigm-state'];
    const files = roots.map((r) => stateLookupFile(base, r) as string);
    expect(new Set(files).size).toBe(roots.length);
    for (const f of files) expect(path.basename(f)).toBe(STATE_LOOKUP_NAME);
    // every lookup file can exist beside every other: no file sits where another root needs a folder
    for (const [i, f] of files.entries()) {
      fs.mkdirSync(path.dirname(f), { recursive: true });
      fs.writeFileSync(f, stateLookupContent(roots[i], '/m/sessions', roots[i]));
    }
    // line 2 is the root in its canonical form: a POSIX root as it is, a drive root as /c/...
    for (const [i, f] of files.entries()) expect(fs.readFileSync(f, 'utf8').split('\n')[1]).toBe(`root ${canonicalStatePath(roots[i])}`);
    expect(canonicalStatePath('/w/p/.paradigm-state')).toBe('/w/p/.paradigm-state');
    expect(canonicalStatePath('C:/w/p')).toBe('/c/w/p');
    // the one escape, and nothing else: only a segment that begins with the lookup name changes
    expect(stateLookupSegments('/w/p/at')).toEqual(['w', 'p', 'at']);
    expect(stateLookupSegments('/w/p/.paradigm-state')).toEqual(['w', 'p', '.paradigm-state_']);
    expect(stateLookupSegments('/w/p/.paradigm-state_')).toEqual(['w', 'p', '.paradigm-state__']);
    // a drive path is keyed in its canonical form, whichever way it was written (canonicalStatePath)
    expect(stateLookupSegments('C:/w/.x')).toEqual(['c', 'w', '.x']);
    expect(stateLookupSegments('C:\\w\\.x')).toEqual(['c', 'w', '.x']);
    expect(stateLookupSegments('/c/w/.x')).toEqual(['c', 'w', '.x']);
    expect(stateLookupSegments('//server/share/p')).toBeNull();
    expect(stateLookupSegments('/w/a\\b')).toBeNull();
    expect(stateLookupSegments('relative/p')).toBeNull();
    expect(stateLookupSegments('/w/../p')).toBeNull();
  });
});

describe('N2 and N14: state files known by an absolute path, and temp files left behind', () => {
  it('writeStateFile and appendStateFile, given the project root, refuse a link at the file or at any folder below the root', () => {
    // nothing is inferred from folder names: a project path belongs to no Paradigm home
    expect(stateBaseOf(path.join(root, '.paradigm', 'events', 'x.jsonl'))).toBeNull();
    expect(stateBaseOf(path.join(victim, '.paradigm', 'projects', 'g-1', 'events', 'x.jsonl'))).toBeNull();
    expect(stateBaseOf(path.join(victim, 'Library', 'Application Support', 'paradigm', 'state', 'h-1', 'x'))).toBeNull();
    const at = { root };
    const target = path.join(victim, 'notes.txt');
    link(target, '.paradigm/session-breadcrumbs.json');
    expect(() => writeStateFile(path.join(root, '.paradigm', 'session-breadcrumbs.json'), 'x', at)).toThrow(UnsafePathError);
    link(victim, '.paradigm/events');
    const before = snapshot(victim);
    expect(() => appendStateFile(path.join(root, '.paradigm', 'events', 'stream.jsonl'), 'x\n', at)).toThrow(UnsafePathError);
    expect(snapshot(victim)).toEqual(before);
    // with real folders it writes, appends, and keeps the mode asked for
    const file = path.join(root, '.paradigm', 'real', 'a.jsonl');
    appendStateFile(file, 'one\n', { ...at, mode: 0o600 });
    appendStateFile(file, 'two\n', at);
    expect(fs.readFileSync(file, 'utf8')).toBe('one\ntwo\n');
    writeStateFile(file, 'three\n', at);
    expect(fs.readFileSync(file, 'utf8')).toBe('three\n');
    expect(() => writeStateFile(file, 'four\n', { ...at, exclusive: true })).toThrow(/EEXIST/);
    expect(removeStateFile(file, at)).toBe(true);
    expect(removeStateFile(path.join(root, '.paradigm', 'session-breadcrumbs.json'), at)).toBe(false); // a link is never removed
  });
  it('temp files of an interrupted write older than a day are swept; a young one, a file of another name and a link are left', () => {
    const dir = path.join(root, '.paradigm');
    fs.mkdirSync(path.join(dir, 'sub'), { recursive: true });
    const old = path.join(dir, 'sub', 'map.json.4242.0a1b2c3d.tmp');
    const young = path.join(dir, 'map.json.4243.0a1b2c3e.tmp');
    const other = path.join(dir, 'notes.tmp');
    for (const f of [old, young, other]) fs.writeFileSync(f, 'x');
    const twoDays = new Date(Date.now() - 2 * 24 * 3600 * 1000);
    fs.utimesSync(old, twoDays, twoDays);
    fs.utimesSync(other, twoDays, twoDays);
    fs.symlinkSync(path.join(victim, 'notes.txt'), path.join(dir, 'x.json.1.0a1b2c3f.tmp'));
    expect(sweepStaleTemps(root, '.paradigm')).toBe(1);
    expect(fs.existsSync(old)).toBe(false);
    expect(fs.existsSync(young) && fs.existsSync(other)).toBe(true);
    expect(fs.readFileSync(path.join(victim, 'notes.txt'), 'utf8')).toBe('the person\'s own notes\n');
  });
});
