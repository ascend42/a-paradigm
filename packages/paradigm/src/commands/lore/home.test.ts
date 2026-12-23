// @covers #lore-home:private-never-in-repo seen file
/**
 * `paradigm lore record --private` and `paradigm lore list` (#lore-home): a
 * private entry is written outside the repository and listed with its mark.
 * HOME and PARADIGM_LEARNING_HOME are temp folders (vitest.setup.ts).
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { loreRecordCommand } from './record.js';
import { loreListCommand } from './list.js';
import { loadLoreEntries } from '../../core/lore/index.js';
import { privateLoreDir } from '../../../../paradigm-mcp/src/utils/lore-home.js';
import { resetLearningStoreCaches } from '../../../../paradigm-mcp/src/utils/learning-stores.js';

const PLANTED = 'the refund gate is never refused: walnut-harbor-2290';
let root = '';
let cwd = '';
let printed: string[] = [];

function holding(dir: string, needle: string): string[] {
  const hits: string[] = [];
  const walk = (d: string): void => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const p = path.join(d, e.name);
      if (e.isDirectory()) walk(p);
      else if (fs.readFileSync(p, 'latin1').includes(needle)) hits.push(path.relative(dir, p));
    }
  };
  walk(dir);
  return hits;
}

beforeEach(() => {
  root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'lore-cli-home-')));
  fs.mkdirSync(path.join(root, '.paradigm'));
  fs.writeFileSync(path.join(root, '.paradigm', 'config.yaml'), 'version: "2.0"\nproject: fixture\n');
  cwd = process.cwd();
  process.chdir(root);
  resetLearningStoreCaches();
  printed = [];
  vi.spyOn(console, 'log').mockImplementation((...a: unknown[]) => { printed.push(a.join(' ')); });
});
afterEach(() => {
  vi.restoreAllMocks();
  process.chdir(cwd);
  fs.rmSync(root, { recursive: true, force: true });
});

describe('paradigm lore record --private', () => {
  it('writes the entry to the user home, says so, and leaves nothing of it in the repository', async () => {
    await loreRecordCommand({ title: 'What was found', summary: PLANTED, private: true });
    expect(printed.join('\n')).toContain('(private: in your user home, not in the repository)');
    expect(holding(root, 'walnut-harbor-2290')).toEqual([]);
    expect(fs.existsSync(path.join(root, '.paradigm', 'lore'))).toBe(false);
    expect(holding(privateLoreDir(root), 'walnut-harbor-2290')).toHaveLength(1);
    expect(privateLoreDir(root).startsWith(String(process.env.PARADIGM_LEARNING_HOME))).toBe(true);

    await loreRecordCommand({ title: 'A public note', summary: 'fine to share', home: 'repo' });
    expect((await loadLoreEntries(root)).map((e) => [e.title, e.home]).sort()).toEqual([['A public note', 'repo'], ['What was found', 'private']]);
    printed = [];
    await loreListCommand({});
    const list = printed.join('\n').replace(/\u001b\[[0-9;]*m/g, '');
    expect(list).toMatch(/What was found \[private\]/);
    expect(list).toMatch(/A public note\n/);
    expect(list).not.toMatch(/A public note \[private\]/);
  });

  it('config lore.default_home: private makes a plain record private; --home repo still wins', async () => {
    fs.writeFileSync(path.join(root, '.paradigm', 'config.yaml'), 'version: "2.0"\nproject: fixture\nlore:\n  default_home: private\n');
    await loreRecordCommand({ title: 'By default', summary: PLANTED });
    expect(holding(root, 'walnut-harbor-2290')).toEqual([]);
    await loreRecordCommand({ title: 'Asked for the repo', summary: 'public words', home: 'repo' });
    expect(holding(root, 'public words').length).toBe(1);
  });
});
