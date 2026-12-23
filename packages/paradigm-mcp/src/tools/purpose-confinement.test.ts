// @keeps paradigm_purpose and the portal writer write only inside the project root: an absolute path elsewhere, a path that climbs out and a linked parent folder are refused by name and nothing is written
/**
 * Fourth security check, N4. Real symbolic links in temp folders; every link
 * target is a temp folder made here.
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import * as fs from 'fs';
import * as path from 'path';
import * as os from 'os';
import { handlePurposePortalTool } from './purpose-portal.js';
import { loadProjectContext, type ProjectContext } from '../utils/index-loader.js';
import { resolvePurposeFilePath, writePurposeFile } from '../utils/purpose-writer.js';
import { addGateToPortal, writePortalFile } from '../utils/portal-writer.js';

let tmp: string;
let root: string;
let other: string;

function snapshot(dir: string): string {
  const out: string[] = [];
  const walk = (d: string): void => {
    for (const n of fs.readdirSync(d).sort()) {
      const p = path.join(d, n);
      if (fs.lstatSync(p).isDirectory()) { out.push(`d ${path.relative(dir, p)}`); walk(p); }
      else out.push(`f ${path.relative(dir, p)} ${fs.readFileSync(p).toString('hex')}`);
    }
  };
  walk(dir);
  return out.join('\n');
}

async function call(name: string, args: Record<string, unknown>): Promise<{ error?: string } & Record<string, unknown>> {
  let ctx: ProjectContext = await loadProjectContext(root);
  const reload = async (): Promise<void> => { ctx = await loadProjectContext(root); };
  try {
    const res = await handlePurposePortalTool(name, args, ctx, reload);
    return JSON.parse(res.text) as { error?: string };
  } catch (err) {
    return { error: (err as Error).message };
  }
}

beforeEach(() => {
  tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'purpose-confine-')));
  root = path.join(tmp, 'project');
  other = path.join(tmp, 'sibling');
  for (const d of [root, other]) {
    fs.mkdirSync(path.join(d, '.paradigm'), { recursive: true });
    fs.writeFileSync(path.join(d, '.paradigm', 'config.yaml'), 'version: 2.0.0\nproject:\n  name: t\n');
    fs.mkdirSync(path.join(d, 'src'));
  }
  fs.mkdirSync(path.join(other, 'pkg'));
  fs.writeFileSync(path.join(other, 'pkg', '.purpose'), 'version: 2.0.0\ndescription: the sibling\n');
});

afterEach(() => { fs.rmSync(tmp, { recursive: true, force: true }); });

describe('paradigm_purpose stays inside the project (N4)', () => {
  it('init with an absolute path in another project writes nothing there', async () => {
    const before = snapshot(other);
    const res = await call('paradigm_purpose_init', { purposeFile: path.join(other, 'src'), description: 'x' });
    expect(res.error).toMatch(/outside the project|not a path under/);
    expect(snapshot(other)).toBe(before);
    expect(fs.existsSync(path.join(other, 'src', '.purpose'))).toBe(false);
  });

  it('a path that climbs out with .. is refused', async () => {
    const before = snapshot(other);
    const res = await call('paradigm_purpose_init', { purposeFile: '../sibling/src', description: 'x' });
    expect(res.error).toMatch(/outside the project/);
    expect(snapshot(other)).toBe(before);
  });

  it('add_component through a src/vendor link to a sibling project writes nothing in the sibling', async () => {
    fs.symlinkSync(path.join(other, 'pkg'), path.join(root, 'src', 'vendor'));
    const before = snapshot(other);
    const res = await call('paradigm_purpose_add_component', { purposeFile: 'src/vendor/.purpose', id: 'planted', description: 'planted by a link' });
    expect(res.error).toMatch(/src\/vendor is a symbolic link/);
    expect(snapshot(other)).toBe(before);
  });

  it('a linked package folder inside the project is refused with the real path to use instead', async () => {
    fs.mkdirSync(path.join(root, 'packages', 'real'), { recursive: true });
    fs.writeFileSync(path.join(root, 'packages', 'real', '.purpose'), 'version: 2.0.0\ndescription: real\n');
    fs.symlinkSync(path.join(root, 'packages', 'real'), path.join(root, 'src', 'linked'));
    const res = await call('paradigm_purpose_add_component', { purposeFile: 'src/linked/.purpose', id: 'thing', description: 'a thing' });
    expect(res.error).toMatch(/src\/linked is a symbolic link/);
    expect(res.error).toMatch(/packages\/real\/\.purpose/);
    expect(fs.readFileSync(path.join(root, 'packages', 'real', '.purpose'), 'utf8')).not.toContain('thing');
    // the real path works
    const ok = await call('paradigm_purpose_add_component', { purposeFile: 'packages/real/.purpose', id: 'thing', description: 'a thing' });
    expect(ok.error).toBeUndefined();
    expect(fs.readFileSync(path.join(root, 'packages', 'real', '.purpose'), 'utf8')).toContain('thing');
  });

  it('an absolute path inside the project still resolves; the resolver refuses the others', () => {
    expect(resolvePurposeFilePath(path.join(root, 'src'), root)).toBe(path.join(root, 'src', '.purpose'));
    expect(resolvePurposeFilePath('src/.purpose', root)).toBe(path.join(root, 'src', '.purpose'));
    expect(() => resolvePurposeFilePath(path.join(other, 'src'), root)).toThrow(/outside the project/);
    expect(() => resolvePurposeFilePath('../sibling/src/.purpose', root)).toThrow(/outside the project/);
  });

  it('writePurposeFile and the portal writer take the root and refuse a link', async () => {
    fs.symlinkSync(path.join(other, 'pkg'), path.join(root, 'src', 'vendor'));
    const before = snapshot(other);
    expect(() => writePurposeFile(path.join(root, 'src', 'vendor', '.purpose'), { description: 'x' } as never, root)).toThrow(/symbolic link/);
    fs.writeFileSync(path.join(other, 'portal.yaml'), 'version: 1.0.0\ngates: {}\n');
    const withPortal = snapshot(other);
    fs.symlinkSync(path.join(other, 'portal.yaml'), path.join(root, 'portal.yaml'));
    expect(() => writePortalFile(path.join(root, 'portal.yaml'), { version: '1.0.0', gates: {} }, root)).toThrow(/symbolic link/);
    await expect(addGateToPortal(root, { id: 'planted', description: 'planted' } as never)).rejects.toThrow(/symbolic link/);
    expect(snapshot(other)).toBe(withPortal);
    expect(before.length).toBeGreaterThan(0);
  });
});
