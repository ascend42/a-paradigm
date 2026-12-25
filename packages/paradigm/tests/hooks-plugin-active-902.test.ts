// @keeps 9.0.2: the plugin-active check reads the shared project-level rule, so a project-enabled plugin counts and a project-disabled one does not
/**
 * Whether the Paradigm Claude Code plugin is active for a project. Both the installer and `hooks status`
 * read it through isParadigmPluginActive (commands/hooks/index.ts), which uses the shared rule
 * (pluginProvidesHooks in commands/doctor/hook-health.ts): the install record, then the first settings file
 * that sets enabledPlugins (project local, project shared, user). Every fixture runs in a temp home.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import * as fs from 'fs';
import * as path from 'path';
import { tempDir } from '../src/test-shell-utils.js';
import { pluginProvidesHooks } from '../src/commands/doctor/hook-health.js';
import { hooksStatusCommand } from '../src/commands/hooks/index.js';

const KEY = 'paradigm@a-paradigm';
const dirs: string[] = [];
let savedHome: string | undefined;
afterEach(() => {
  vi.restoreAllMocks();
  if (savedHome === undefined) delete process.env.HOME; else process.env.HOME = savedHome;
  savedHome = undefined;
  for (const d of dirs.splice(0)) fs.rmSync(d, { recursive: true, force: true, maxRetries: 3 });
});

function writeJson(file: string, value: unknown): void {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(value, null, 2));
}

/** A home with the plugin installed for `root` (project scope), its cache with hooks, and the given enabledPlugins flags. */
function fixture(flags: { project?: boolean; user?: boolean }): { home: string; root: string } {
  const home = tempDir('paradigm-902-plugin-home-');
  const root = tempDir('paradigm-902-plugin-proj-');
  dirs.push(home, root);
  writeJson(path.join(home, '.claude', 'plugins', 'installed_plugins.json'), {
    version: 2,
    plugins: { [KEY]: [{ scope: 'project', projectPath: root, version: '9.0.2' }] },
  });
  fs.mkdirSync(path.join(home, '.claude', 'plugins', 'cache', 'a-paradigm', 'paradigm', '9.0.2', 'hooks'), { recursive: true });
  fs.writeFileSync(path.join(home, '.claude', 'plugins', 'cache', 'a-paradigm', 'paradigm', '9.0.2', 'hooks', 'hooks.json'), '{"hooks":{}}\n');
  if (flags.user !== undefined) writeJson(path.join(home, '.claude', 'settings.json'), { enabledPlugins: { [KEY]: flags.user } });
  if (flags.project !== undefined) writeJson(path.join(root, '.claude', 'settings.json'), { enabledPlugins: { [KEY]: flags.project } });
  return { home, root };
}

/** Runs `hooks status` for a project in a temp home and returns what it printed. */
async function statusOutput(home: string, root: string): Promise<string> {
  savedHome = process.env.HOME;
  process.env.HOME = home;
  vi.spyOn(process, 'cwd').mockReturnValue(root);
  const lines: string[] = [];
  vi.spyOn(console, 'log').mockImplementation((...args: unknown[]) => { lines.push(args.map(String).join(' ')); });
  await hooksStatusCommand();
  return lines.join('\n');
}

describe('plugin active for the project (9.0.2): the shared rule', () => {
  it('enabled only at project level: the plugin provides this project\'s hooks', () => {
    const { home, root } = fixture({ project: true });
    expect(pluginProvidesHooks(root, home)).toEqual({ version: '9.0.2' });
  });

  it('disabled at project level while enabled for the user: the plugin provides nothing here', () => {
    const { home, root } = fixture({ project: false, user: true });
    expect(pluginProvidesHooks(root, home)).toBeNull();
  });

  it('enabled only at project level: `hooks status` reports the plugin as active', async () => {
    const { home, root } = fixture({ project: true });
    const out = await statusOutput(home, root);
    expect(out).toContain('Plugin: paradigm v9.0.2 (active)');
  });

  it('disabled at project level while enabled for the user: `hooks status` does not report it active', async () => {
    const { home, root } = fixture({ project: false, user: true });
    const out = await statusOutput(home, root);
    expect(out).not.toContain('(active)');
  });
});
