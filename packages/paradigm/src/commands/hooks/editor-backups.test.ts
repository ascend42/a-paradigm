// @keeps the editor hook installer keeps a rewritten hook's old copy in the backup folder, never beside the hook
import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest';
import * as fs from 'fs';
import * as path from 'path';
import { createTempProject } from '../../test-utils.js';
import { hooksInstallCommand } from './index.js';

/** Every file under `dir` whose name ends with `suffix`, as paths relative to `dir`. */
function filesEnding(dir: string, suffix: string, rel = ''): string[] {
  let out: string[] = [];
  let names: fs.Dirent[] = [];
  try { names = fs.readdirSync(path.join(dir, rel), { withFileTypes: true }); } catch { return out; }
  for (const d of names) {
    const r = path.join(rel, d.name);
    if (d.isDirectory()) out = out.concat(filesEnding(dir, suffix, r));
    else if (d.name.endsWith(suffix)) out.push(r.split(path.sep).join('/'));
  }
  return out;
}

describe('editor hook backups (hooks installer)', () => {
  let rootDir: string;
  let cleanup: () => void;

  beforeEach(() => {
    const project = createTempProject();
    rootDir = project.rootDir;
    cleanup = project.cleanup;
    vi.spyOn(process, 'cwd').mockReturnValue(rootDir);
    fs.mkdirSync(path.join(rootDir, '.cursor'), { recursive: true });
  });

  afterEach(() => {
    vi.restoreAllMocks();
    cleanup();
  });

  it('a rewritten Cursor hook keeps its old copy in the backup folder, and a leftover .bak beside Paradigm\'s hook moves there', async () => {
    vi.spyOn(console, 'log').mockImplementation(() => {});
    await hooksInstallCommand({ cursor: true });
    const hooks = path.join(rootDir, '.cursor', 'hooks');
    const stop = path.join(hooks, 'paradigm-stop.sh');
    // an older copy of Paradigm's own hook, and a leftover backup of it beside the script
    const old = `${fs.readFileSync(stop, 'utf8')}\n# an earlier release\n`;
    fs.writeFileSync(stop, old);
    fs.writeFileSync(path.join(hooks, 'paradigm-old.sh.bak'), '# left by an earlier install\n');

    await hooksInstallCommand({ cursor: true, upgrade: true });

    // nothing is written beside a hook any more
    expect(filesEnding(hooks, '.bak')).toEqual([]);
    // the old copy of the rewritten hook, and the moved leftover, are in one backup folder, at their paths under the root
    const backups = filesEnding(path.join(rootDir, '.paradigm', 'hooks-backup'), '.bak');
    expect(backups.map((b) => b.replace(/^[^/]+\//, ''))).toEqual(expect.arrayContaining([
      '.cursor/hooks/paradigm-stop.sh.bak',
      '.cursor/hooks/paradigm-old.sh.bak',
    ]));
    const stamp = fs.readdirSync(path.join(rootDir, '.paradigm', 'hooks-backup')).find((n) => n !== '.gitignore') ?? '';
    expect(fs.readFileSync(path.join(rootDir, '.paradigm', 'hooks-backup', stamp, '.cursor', 'hooks', 'paradigm-stop.sh.bak'), 'utf8')).toBe(old);
    // the backup folder ignores itself, as the migrate backup does
    expect(fs.readFileSync(path.join(rootDir, '.paradigm', 'hooks-backup', '.gitignore'), 'utf8')).toContain('*');
  });
});
