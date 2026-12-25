import { describe, it, expect, afterEach, vi, beforeEach } from 'vitest';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { execFileSync } from 'child_process';
import { fileURLToPath } from 'url';
import { createTempProject } from '../../test-utils.js';
import { SH, SYS_PATH, SHELL_TEST_TIMEOUT, WIN, baseEnv, nodeOnlyDir, pathValue, shellPath } from '../../test-shell-utils.js';

// Windows has no execute bits (Git Bash runs a script by its shebang), so mode checks are POSIX-only.
const expectExecutable = (p: string, label?: string): void => {
  if (!WIN) expect(fs.statSync(p).mode & 0o111, label).not.toBe(0);
};

let cleanup: (() => void) | undefined;
let rootDir: string;
let homeDir: string;
let originalHome: string | undefined;
let originalUserProfile: string | undefined;
/** The old copy of a rewritten editor hook: under `.paradigm/hooks-backup/<stamp>/` at the hook's path under the root, never beside it. */
const editorBackupOf = (rel: string): string => {
  const base = path.join(rootDir, '.paradigm', 'hooks-backup');
  if (!fs.existsSync(base)) return path.join(base, 'none', `${rel}.bak`);
  const stamp = fs.readdirSync(base).filter((n) => n !== '.gitignore').sort().pop() ?? 'none';
  return path.join(base, stamp, `${rel}.bak`);
};

beforeEach(() => {
  const project = createTempProject({ withGit: true });
  rootDir = project.rootDir;
  cleanup = project.cleanup;
  vi.spyOn(process, 'cwd').mockReturnValue(rootDir);
  // Isolate from the developer's real ~/.claude — otherwise installClaudeCodeHooks
  // detects an active paradigm plugin and skips project-level installation.
  // os.homedir() honors $HOME on macOS/Linux and %USERPROFILE% on Windows, so
  // re-pointing both gives a clean home for the duration of each test. (With
  // HOME alone, a Windows run read the real profile: the plugin the cleanup
  // test plants in the test home was never seen, and a plain install ran.)
  // (vi.spyOn on os.homedir does not work under ESM because the namespace is
  // non-configurable.)
  homeDir = fs.mkdtempSync(path.join(os.tmpdir(), 'paradigm-test-home-'));
  originalHome = process.env.HOME;
  originalUserProfile = process.env.USERPROFILE;
  process.env.HOME = homeDir;
  process.env.USERPROFILE = homeDir;
  // Suppress console output
  vi.spyOn(console, 'log').mockImplementation(() => {});
});

afterEach(() => {
  cleanup?.();
  cleanup = undefined;
  if (homeDir && fs.existsSync(homeDir)) {
    fs.rmSync(homeDir, { recursive: true, force: true });
  }
  if (originalHome === undefined) {
    delete process.env.HOME;
  } else {
    process.env.HOME = originalHome;
  }
  if (originalUserProfile === undefined) {
    delete process.env.USERPROFILE;
  } else {
    process.env.USERPROFILE = originalUserProfile;
  }
  vi.restoreAllMocks();
});

// Dynamic import to pick up mocked process.cwd()
async function importHooks() {
  return import('./index.js');
}

describe('hooksInstallCommand - Claude Code', () => {
  it('creates .claude/settings.json with hook entries', async () => {
    const { hooksInstallCommand } = await importHooks();
    await hooksInstallCommand({ claudeCode: true });

    const settingsPath = path.join(rootDir, '.claude', 'settings.json');
    expect(fs.existsSync(settingsPath)).toBe(true);

    const settings = JSON.parse(fs.readFileSync(settingsPath, 'utf8'));
    expect(settings.hooks).toBeDefined();
    expect(settings.hooks.Stop).toBeDefined();
    expect(settings.hooks.PreToolUse).toBeDefined();
    expect(settings.hooks.PostToolUse).toBeDefined();
  });

  it('project-level install registers the SessionStart hook-health warning and writes its script + the monitor', async () => {
    const { hooksInstallCommand } = await importHooks();
    await hooksInstallCommand({ claudeCode: true });
    await hooksInstallCommand({ claudeCode: true }); // idempotent: no duplicate entry
    const settings = JSON.parse(fs.readFileSync(path.join(rootDir, '.claude', 'settings.json'), 'utf8'));
    const entries = JSON.stringify(settings.hooks.SessionStart ?? []).match(/paradigm-session-start\.sh/g) ?? [];
    expect(entries).toHaveLength(1);
    expect(settings.hooks.SessionStart[0].hooks[0]).toMatchObject({ type: 'command', timeout: 10 });
    // paradigm-resolve.sh: the CLI lookup paradigm-common.sh and the pre-commit hook source
    for (const f of ['paradigm-session-start.sh', 'paradigm-hook-monitor.sh', 'paradigm-resolve.sh']) {
      const p = path.join(rootDir, '.claude', 'hooks', f);
      expect(fs.existsSync(p), f).toBe(true);
      expectExecutable(p, f);
    }
  });

  it('registers the PostToolUse Agent|Task delegation hook once, kept on reinstall', async () => {
    const { hooksInstallCommand } = await importHooks();
    await hooksInstallCommand({ claudeCode: true });
    await hooksInstallCommand({ claudeCode: true }); // idempotent
    await hooksInstallCommand({ claudeCode: true, force: true }); // force keeps it, no duplicate
    const settings = JSON.parse(fs.readFileSync(path.join(rootDir, '.claude', 'settings.json'), 'utf8'));
    const post = settings.hooks.PostToolUse as Array<{ matcher: string; hooks: Array<{ command: string; timeout: number }> }>;
    const entries = post.filter((h) => JSON.stringify(h).includes('paradigm-delegation.sh'));
    expect(entries).toHaveLength(1);
    expect(entries[0].matcher).toBe('Agent|Task');
    expect(entries[0].hooks[0]).toMatchObject({
      command: 'bash "$CLAUDE_PROJECT_DIR/.claude/hooks/paradigm-delegation.sh"',
      timeout: 10,
    });
    const script = path.join(rootDir, '.claude', 'hooks', 'paradigm-delegation.sh');
    expect(fs.existsSync(script)).toBe(true);
    expectExecutable(script);
  });

  it('registers the receipt hook on SubagentStop and on PreToolUse SubagentHandback, once', async () => {
    const { hooksInstallCommand, CLAUDE_HOOK_SCRIPT_NAMES, RECEIPT_HANDBACK_MATCHER } = await importHooks();
    await hooksInstallCommand({ claudeCode: true });
    await hooksInstallCommand({ claudeCode: true }); // idempotent
    await hooksInstallCommand({ claudeCode: true, force: true });
    const read = () => JSON.parse(fs.readFileSync(path.join(rootDir, '.claude', 'settings.json'), 'utf8')) as { hooks: Record<string, Array<{ matcher?: string; hooks: Array<{ command: string; timeout: number }> }>> };
    const settings = read();
    const command = 'bash "$CLAUDE_PROJECT_DIR/.claude/hooks/paradigm-subagent-stop.sh"';
    // SubagentStop has no matcher: the script itself leaves for an agent that is not a team agent
    expect(settings.hooks.SubagentStop).toEqual([{ hooks: [{ type: 'command', command, timeout: 15 }] }]);
    const handback = settings.hooks.PreToolUse.filter((h) => JSON.stringify(h).includes('paradigm-subagent-stop.sh'));
    expect(handback).toEqual([{ matcher: 'SubagentHandback', hooks: [{ type: 'command', command, timeout: 15 }] }]);
    expect(RECEIPT_HANDBACK_MATCHER).toBe('SubagentHandback');
    // the delegation hook credits on a parsed receipt, so the two scripts are installed together
    const script = path.join(rootDir, '.claude', 'hooks', 'paradigm-subagent-stop.sh');
    expect(fs.readFileSync(script, 'utf8')).toMatch(/^#!\/bin\/sh\n# Paradigm Claude Code SubagentStop /);
    expectExecutable(script);
    expect(fs.existsSync(path.join(rootDir, '.claude', 'hooks', 'paradigm-delegation.sh'))).toBe(true);

    // the list that drives the plugin's cleanup of project-level copies and their settings entries
    expect(CLAUDE_HOOK_SCRIPT_NAMES).toContain('paradigm-subagent-stop.sh');
  });

  it('registers the notes channel on SubagentStart, once; an install without it is reported and install adds it (#note-index)', async () => {
    const { hooksInstallCommand, claudeHookMigrationState, TEAM_GATE_NOTES_ARG } = await importHooks();
    await hooksInstallCommand({ claudeCode: true });
    await hooksInstallCommand({ claudeCode: true }); // idempotent
    const settingsFile = path.join(rootDir, '.claude', 'settings.json');
    const read = () => JSON.parse(fs.readFileSync(settingsFile, 'utf8')) as { hooks: Record<string, Array<{ matcher?: string; hooks: Array<{ type?: string; command: string; timeout: number }> }>> };
    // no matcher: the event carries the agent's id and type and no tool; the script leaves for any type off the roster
    expect(TEAM_GATE_NOTES_ARG).toBe('notes');
    expect(read().hooks.SubagentStart).toEqual([{ hooks: [{ type: 'command', command: 'bash "$CLAUDE_PROJECT_DIR/.claude/hooks/paradigm-team-gate.sh" notes', timeout: 5 }] }]);
    // the installed script is the one that knows the argument
    expect(fs.readFileSync(path.join(rootDir, '.claude', 'hooks', 'paradigm-team-gate.sh'), 'utf8')).toContain('# paradigm-hooks: notes-channel v1');
    expect(claudeHookMigrationState(rootDir).notesChannelMissing).toBe(false);

    // a settings file from before the notes channel: reported, then repaired, other SubagentStart hooks kept
    const settings = read();
    settings.hooks.SubagentStart = [{ hooks: [{ type: 'command', command: 'echo mine', timeout: 1 }] }];
    fs.writeFileSync(settingsFile, JSON.stringify(settings, null, 2));
    expect(claudeHookMigrationState(rootDir).notesChannelMissing).toBe(true);
    await hooksInstallCommand({ claudeCode: true });
    expect(read().hooks.SubagentStart.map((h) => h.hooks[0].command)).toEqual(['echo mine', 'bash "$CLAUDE_PROJECT_DIR/.claude/hooks/paradigm-team-gate.sh" notes']);
    expect(claudeHookMigrationState(rootDir).notesChannelMissing).toBe(false);

    // a Paradigm team gate script from before the notes channel is reported too
    const gate = path.join(rootDir, '.claude', 'hooks', 'paradigm-team-gate.sh');
    fs.writeFileSync(gate, fs.readFileSync(gate, 'utf8').replace(/^# paradigm-hooks: notes-channel v1.*\n/m, ''));
    expect(claudeHookMigrationState(rootDir)).toMatchObject({ notesChannelMissing: true, readChannelMissing: false });
  });

  it('the plugin hooks.json runs the team gate with `notes` on SubagentStart', () => {
    const here = path.dirname(fileURLToPath(import.meta.url));
    const pluginHooks = JSON.parse(fs.readFileSync(path.resolve(here, '..', '..', '..', '..', '..', 'plugins', 'paradigm', 'hooks', 'hooks.json'), 'utf8'));
    expect(pluginHooks.hooks.SubagentStart).toEqual([{ hooks: [{ type: 'command', command: '${CLAUDE_PLUGIN_ROOT}/scripts/paradigm-team-gate.sh notes', timeout: 5 }] }]);
  });

  it('the plugin hooks.json runs the receipt hook on SubagentStop and before SubagentHandback, and ships the script', () => {
    const here = path.dirname(fileURLToPath(import.meta.url));
    const plugin = path.resolve(here, '..', '..', '..', '..', '..', 'plugins', 'paradigm');
    const pluginHooks = JSON.parse(fs.readFileSync(path.join(plugin, 'hooks', 'hooks.json'), 'utf8'));
    const entry = { type: 'command', command: '${CLAUDE_PLUGIN_ROOT}/scripts/paradigm-subagent-stop.sh', timeout: 15 };
    expect(pluginHooks.hooks.SubagentStop).toEqual([{ hooks: [entry] }]);
    expect((pluginHooks.hooks.PreToolUse as Array<{ matcher: string }>).filter((h) => h.matcher === 'SubagentHandback')).toEqual([{ matcher: 'SubagentHandback', hooks: [entry] }]);
    expect(fs.existsSync(path.join(plugin, 'scripts', 'paradigm-subagent-stop.sh'))).toBe(true);
    // every script hooks.json names exists in the plugin
    for (const m of JSON.stringify(pluginHooks).matchAll(/scripts\/([a-z-]+\.sh)/g)) {
      expect(fs.existsSync(path.join(plugin, 'scripts', m[1])), m[1]).toBe(true);
    }
  });

  it('merges with existing Claude settings (non-destructive)', async () => {
    // Create existing settings
    const claudeDir = path.join(rootDir, '.claude');
    fs.mkdirSync(claudeDir, { recursive: true });
    fs.writeFileSync(
      path.join(claudeDir, 'settings.json'),
      JSON.stringify({ customSetting: true }),
      'utf8',
    );

    const { hooksInstallCommand } = await importHooks();
    await hooksInstallCommand({ claudeCode: true });

    const settings = JSON.parse(
      fs.readFileSync(path.join(claudeDir, 'settings.json'), 'utf8'),
    );
    expect(settings.customSetting).toBe(true);
    expect(settings.hooks).toBeDefined();
  });

  it('force mode overwrites Claude hooks', async () => {
    const { hooksInstallCommand } = await importHooks();

    // Install once
    await hooksInstallCommand({ claudeCode: true });
    // Install again with force
    await hooksInstallCommand({ claudeCode: true, force: true });

    const hookPath = path.join(rootDir, '.claude', 'hooks', 'paradigm-stop.sh');
    expect(fs.existsSync(hookPath)).toBe(true);
  });
});

describe('hooksInstallCommand - Claude Code 8.5 migration', () => {
  const OLD_TEAM_GATE = '#!/bin/sh\n# Paradigm Claude Code PreToolUse — Team Edit Gate (advisory tier)\necho "[paradigm] Source edit without team orchestration this session." >&2\nexit 0\n';
  const OLD_PROMPT_GATE = '#!/bin/sh\n# Paradigm Claude Code UserPromptSubmit — Team Invocation Gate (advisory tier)\necho "[paradigm] This task looks orchestration-eligible"\nexit 0\n';
  const OLD_DELEGATION = '#!/bin/sh\n# Paradigm Claude Code PostToolUse — Agent delegation credit (!delegation-recorded)\nexit 0\n';
  const hookCmd = (name: string, timeout = 5) => ({ type: 'command', command: `bash "$CLAUDE_PROJECT_DIR/.claude/hooks/${name}"`, timeout });

  /** A project as 8.4 left it: old scripts, a Write|Edit team gate, the prompt gate beside the user's own hooks. */
  function install84(): { hooksDir: string; settingsPath: string } {
    const hooksDir = path.join(rootDir, '.claude', 'hooks');
    fs.mkdirSync(hooksDir, { recursive: true });
    fs.writeFileSync(path.join(hooksDir, 'paradigm-team-gate.sh'), OLD_TEAM_GATE);
    fs.writeFileSync(path.join(hooksDir, 'paradigm-prompt-gate.sh'), OLD_PROMPT_GATE);
    fs.writeFileSync(path.join(hooksDir, 'paradigm-delegation.sh'), OLD_DELEGATION);
    fs.writeFileSync(path.join(hooksDir, 'paradigm-stop.sh'), '#!/bin/sh\n# Paradigm Claude Code Stop Hook\n# old\nexit 0\n');
    const settingsPath = path.join(rootDir, '.claude', 'settings.json');
    fs.writeFileSync(settingsPath, JSON.stringify({
      hooks: {
        PreToolUse: [
          { matcher: 'Write|Edit', hooks: [hookCmd('paradigm-team-gate.sh')] },
          { matcher: 'Write|Edit', hooks: [{ type: 'command', command: 'my-own-lint.sh' }] },
        ],
        UserPromptSubmit: [
          { hooks: [hookCmd('paradigm-prompt-gate.sh')] },
          { hooks: [{ type: 'command', command: 'my-own-prompt-hook.sh' }] },
          { hooks: [hookCmd('paradigm-prompt-gate.sh'), { type: 'command', command: 'shares-an-entry.sh' }] },
        ],
      },
    }, null, 2));
    return { hooksDir, settingsPath };
  }

  // @covers #claude-hook-migration:round-trip seen file
  it('rewrites the team gate and delegation scripts in place, without --force, and deletes the retired prompt gate and navigate reminder', async () => {
    const { hooksDir, settingsPath } = install84();
    // an 8.x navigate reminder: the script and its Glob|Grep entry, beside a hook of the user's on the same matcher
    fs.writeFileSync(path.join(hooksDir, 'paradigm-navigate-remind.sh'), '#!/bin/sh\n# Paradigm Claude Code PreToolUse Hook — Navigate Reminder\nexit 0\n');
    const before = JSON.parse(fs.readFileSync(settingsPath, 'utf8'));
    before.hooks.PreToolUse.push({ matcher: 'Glob|Grep', hooks: [hookCmd('paradigm-navigate-remind.sh'), { type: 'command', command: 'my-grep-audit.sh' }] });
    fs.writeFileSync(settingsPath, JSON.stringify(before, null, 2));

    const { hooksInstallCommand, claudeHookMigrationState } = await importHooks();
    expect(claudeHookMigrationState(rootDir)).toMatchObject({ promptGateInSettings: true, navigateReminderInSettings: true });
    const generated = await import('./generated-hooks.js');
    const { CLAUDE_CODE_TEAM_GATE_HOOK, CLAUDE_CODE_DELEGATION_HOOK } = generated;
    await hooksInstallCommand({ claudeCode: true });

    expect(fs.readFileSync(path.join(hooksDir, 'paradigm-team-gate.sh'), 'utf8')).toBe(CLAUDE_CODE_TEAM_GATE_HOOK);
    expect(fs.readFileSync(path.join(hooksDir, 'paradigm-delegation.sh'), 'utf8')).toBe(CLAUDE_CODE_DELEGATION_HOOK);
    expectExecutable(path.join(hooksDir, 'paradigm-team-gate.sh'));
    // 9.0: neither retired script is shipped, and an installed copy Paradigm wrote is deleted
    expect(Object.keys(generated)).not.toContain('CLAUDE_CODE_PROMPT_GATE_HOOK');
    expect(Object.keys(generated)).not.toContain('CLAUDE_CODE_NAVIGATE_REMIND_HOOK');
    expect(fs.existsSync(path.join(hooksDir, 'paradigm-prompt-gate.sh'))).toBe(false);
    expect(fs.existsSync(path.join(hooksDir, 'paradigm-navigate-remind.sh'))).toBe(false);
    const settings = JSON.parse(fs.readFileSync(settingsPath, 'utf8'));
    expect(JSON.stringify(settings.hooks)).not.toContain('paradigm-navigate-remind.sh');
    expect(JSON.stringify(settings.hooks)).not.toContain('paradigm-prompt-gate.sh');
    expect(settings.hooks.PreToolUse).toContainEqual({ matcher: 'Glob|Grep', hooks: [{ type: 'command', command: 'my-grep-audit.sh' }] });
    expect(claudeHookMigrationState(rootDir)).toMatchObject({ promptGateInSettings: false, navigateReminderInSettings: false });
    expect(CLAUDE_CODE_TEAM_GATE_HOOK).toContain('internal ledger-slice');
    expect(CLAUDE_CODE_TEAM_GATE_HOOK).not.toMatch(/>&2/);
    // any other existing script still needs --force, as before
    expect(fs.readFileSync(path.join(hooksDir, 'paradigm-stop.sh'), 'utf8')).toContain('# old');
  });

  it('leaves a retired-name script Paradigm did not write, with its settings entry', async () => {
    const hooksDir = path.join(rootDir, '.claude', 'hooks');
    fs.mkdirSync(hooksDir, { recursive: true });
    fs.writeFileSync(path.join(hooksDir, 'paradigm-navigate-remind.sh'), '#!/bin/sh\n# mine\nexit 0\n');
    fs.writeFileSync(path.join(rootDir, '.claude', 'settings.json'), JSON.stringify({ hooks: { PreToolUse: [{ matcher: 'Glob', hooks: [hookCmd('paradigm-navigate-remind.sh')] }] } }));
    const { hooksInstallCommand } = await importHooks();
    await hooksInstallCommand({ claudeCode: true });
    expect(fs.readFileSync(path.join(hooksDir, 'paradigm-navigate-remind.sh'), 'utf8')).toBe('#!/bin/sh\n# mine\nexit 0\n');
    const settings = JSON.parse(fs.readFileSync(path.join(rootDir, '.claude', 'settings.json'), 'utf8'));
    expect(JSON.stringify(settings.hooks.PreToolUse)).toContain('paradigm-navigate-remind.sh');
  });

  it('leaves a same-named script Paradigm did not write, and does not install the retired prompt gate afresh', async () => {
    const hooksDir = path.join(rootDir, '.claude', 'hooks');
    fs.mkdirSync(hooksDir, { recursive: true });
    fs.writeFileSync(path.join(hooksDir, 'paradigm-team-gate.sh'), '#!/bin/sh\n# mine\nexit 0\n');
    const { hooksInstallCommand } = await importHooks();
    await hooksInstallCommand({ claudeCode: true });
    expect(fs.readFileSync(path.join(hooksDir, 'paradigm-team-gate.sh'), 'utf8')).toBe('#!/bin/sh\n# mine\nexit 0\n');
    expect(fs.existsSync(path.join(hooksDir, 'paradigm-prompt-gate.sh'))).toBe(false);
    const settings = JSON.parse(fs.readFileSync(path.join(rootDir, '.claude', 'settings.json'), 'utf8'));
    expect(settings.hooks.UserPromptSubmit).toBeUndefined();
    // doctor is told: the installer left it, so the ledger push does not run
    const { claudeHookMigrationState } = await importHooks();
    expect(claudeHookMigrationState(rootDir)).toMatchObject({ teamGateForeign: true, teamGateOutdated: false });
    // --force replaces it, and the user's file survives beside it
    await hooksInstallCommand({ claudeCode: true, force: true });
    expect(fs.readFileSync(editorBackupOf('.claude/hooks/paradigm-team-gate.sh'), 'utf8')).toBe('#!/bin/sh\n# mine\nexit 0\n');
    expect(claudeHookMigrationState(rootDir)).toMatchObject({ teamGateForeign: false, teamGateOutdated: false });
  });

  it('keeps the previous file as <name>.bak before rewriting a script in place', async () => {
    const { hooksDir } = install84();
    fs.writeFileSync(path.join(hooksDir, 'paradigm-common.sh'), '#!/bin/sh\n# paradigm-common.sh — old, with a local edit\n');
    const { hooksInstallCommand } = await importHooks();
    const { CLAUDE_CODE_TEAM_GATE_HOOK } = await import('./generated-hooks.js');
    await hooksInstallCommand({ claudeCode: true });
    expect(fs.readFileSync(editorBackupOf('.claude/hooks/paradigm-team-gate.sh'), 'utf8')).toBe(OLD_TEAM_GATE);
    expect(fs.readFileSync(editorBackupOf('.claude/hooks/paradigm-delegation.sh'), 'utf8')).toBe(OLD_DELEGATION);
    expect(fs.readFileSync(editorBackupOf('.claude/hooks/paradigm-common.sh'), 'utf8')).toContain('with a local edit');
    // a script that was left alone, or written for the first time, has no backup
    expect(fs.existsSync(editorBackupOf('.claude/hooks/paradigm-stop.sh'))).toBe(false);
    // nothing is written beside a hook: the backups are in the backup folder
    expect(fs.readdirSync(hooksDir).filter((f) => f.endsWith('.bak'))).toEqual([]);
    expect(fs.existsSync(editorBackupOf('.claude/hooks/paradigm-postwrite.sh'))).toBe(false);
    // a second run changes nothing, so the backups still hold the pre-8.5 files
    await hooksInstallCommand({ claudeCode: true });
    expect(fs.readFileSync(editorBackupOf('.claude/hooks/paradigm-team-gate.sh'), 'utf8')).toBe(OLD_TEAM_GATE);
    expect(fs.readFileSync(path.join(hooksDir, 'paradigm-team-gate.sh'), 'utf8')).toBe(CLAUDE_CODE_TEAM_GATE_HOOK);
  });

  for (const [label, body] of [
    ['a trailing comma', '{\n  "permissions": { "allow": ["Bash(npm test:*)"], },\n  "env": { "KEEP": "1" }\n}\n'],
    ['not an object', '["hooks"]\n'],
    ['a hooks value that is not an object', '{ "permissions": { "allow": ["Read"] }, "hooks": [] }\n'],
    ['an empty file', ''],
  ] as const) {
    it(`an unreadable .claude/settings.json (${label}) stops the install with an error and writes nothing`, async () => {
      const { hooksDir, settingsPath } = install84();
      fs.writeFileSync(settingsPath, body);
      const before = Object.fromEntries(fs.readdirSync(hooksDir).map((f) => [f, fs.readFileSync(path.join(hooksDir, f), 'utf8')]));
      const stderr: string[] = [];
      vi.spyOn(process.stderr, 'write').mockImplementation((chunk) => { stderr.push(String(chunk)); return true; });
      vi.spyOn(process.stdout, 'write').mockImplementation(() => true);
      const exitBefore = process.exitCode;
      const { hooksInstallCommand } = await importHooks();
      try {
        await hooksInstallCommand({ claudeCode: true });
        expect(process.exitCode).toBe(1);
      } finally {
        process.exitCode = exitBefore;
      }
      // the settings file is byte for byte what the user had: permissions and env are not replaced by hooks
      expect(fs.readFileSync(settingsPath, 'utf8')).toBe(body);
      // and no script was touched, added or backed up
      expect(Object.fromEntries(fs.readdirSync(hooksDir).map((f) => [f, fs.readFileSync(path.join(hooksDir, f), 'utf8')]))).toEqual(before);
      expect(stderr.join('')).toContain('Claude Code hooks not installed');
      expect(stderr.join('')).toContain(settingsPath);
      // --force does not override it either: the file is the user's
      await hooksInstallCommand({ claudeCode: true, force: true }).finally(() => { process.exitCode = exitBefore; });
      expect(fs.readFileSync(settingsPath, 'utf8')).toBe(body);
    });
  }

  it('plugin active: cleanup removes only Paradigm-written scripts under the known names, and only their settings commands', async () => {
    // the plugin as Claude Code records it in the (test) home
    fs.mkdirSync(path.join(homeDir, '.claude', 'plugins', 'cache', 'a-paradigm', 'paradigm', '8.5.0', 'hooks'), { recursive: true });
    fs.writeFileSync(path.join(homeDir, '.claude', 'plugins', 'cache', 'a-paradigm', 'paradigm', '8.5.0', 'hooks', 'hooks.json'), '{}');
    fs.writeFileSync(path.join(homeDir, '.claude', 'settings.json'), JSON.stringify({ enabledPlugins: { 'paradigm@a-paradigm': true } }));
    // and the install record Claude Code keeps beside it (the shared rule reads both, 9.0.2)
    fs.writeFileSync(path.join(homeDir, '.claude', 'plugins', 'installed_plugins.json'), JSON.stringify({ version: 2, plugins: { 'paradigm@a-paradigm': [{ scope: 'user', version: '8.5.0' }] } }));

    const { hooksDir, settingsPath } = install84();
    const { COMMON_HOOK, RESOLVE_HOOK, HOOK_MONITOR } = await import('./generated-hooks.js');
    fs.writeFileSync(path.join(hooksDir, 'paradigm-common.sh'), COMMON_HOOK);
    fs.writeFileSync(path.join(hooksDir, 'paradigm-resolve.sh'), RESOLVE_HOOK);
    fs.writeFileSync(path.join(hooksDir, 'paradigm-hook-monitor.sh'), HOOK_MONITOR);
    // a checkout that turned line endings into CRLF (git on Windows without the .gitattributes pin): still ours, by the header
    fs.writeFileSync(path.join(hooksDir, 'paradigm-resolve.sh'), RESOLVE_HOOK.replace(/\n/g, '\r\n'));
    fs.writeFileSync(path.join(hooksDir, 'paradigm-skill-used.sh'), '#!/bin/sh\r\n# Paradigm Claude Code PostToolUse (Skill)\r\nexit 0\r\n');
    // the user's own: one under a Paradigm name, two whose names merely contain "paradigm-"
    fs.writeFileSync(path.join(hooksDir, 'paradigm-postwrite.sh'), '#!/bin/sh\n# my own postwrite\nexit 0\n');
    fs.writeFileSync(path.join(hooksDir, 'my-paradigm-lint.sh'), '#!/bin/sh\nexit 0\n');
    fs.writeFileSync(path.join(hooksDir, 'paradigm-notes.sh'), '#!/bin/sh\n# Paradigm Claude Code lookalike header, not one of our names\nexit 0\n');
    const settings = JSON.parse(fs.readFileSync(settingsPath, 'utf8'));
    settings.permissions = { allow: ['Read'] };
    settings.hooks.PostToolUse = [
      { matcher: 'Write', hooks: [hookCmd('paradigm-postwrite.sh')] }, // runs the user's file: kept
      { matcher: 'Write', hooks: [hookCmd('my-paradigm-lint.sh')] },
      { matcher: 'Edit', hooks: [{ type: 'command', command: 'bash .claude/hooks/my-paradigm-stop.sh' }] }, // ends with a Paradigm name
      { matcher: 'Agent|Task', hooks: [hookCmd('paradigm-delegation.sh'), hookCmd('paradigm-notes.sh')] }, // shared entry
      // a command written the Windows way: backslashes and %VAR%
      { matcher: 'Skill', hooks: [{ type: 'command', command: 'bash "%CLAUDE_PROJECT_DIR%\\.claude\\hooks\\paradigm-skill-used.sh"' }] },
    ];
    settings.hooks.Stop = [{ hooks: [hookCmd('paradigm-stop.sh', 10)] }];
    fs.writeFileSync(settingsPath, JSON.stringify(settings, null, 2));

    const { hooksInstallCommand } = await importHooks();
    await hooksInstallCommand({ claudeCode: true });

    expect(fs.readdirSync(hooksDir).sort()).toEqual(['my-paradigm-lint.sh', 'paradigm-notes.sh', 'paradigm-postwrite.sh']);
    expect(fs.readFileSync(path.join(hooksDir, 'paradigm-postwrite.sh'), 'utf8')).toContain('my own postwrite');
    const after = JSON.parse(fs.readFileSync(settingsPath, 'utf8'));
    expect(after.permissions).toEqual({ allow: ['Read'] });
    expect(after.hooks.Stop).toBeUndefined();
    expect(after.hooks.UserPromptSubmit).toEqual([
      { hooks: [{ type: 'command', command: 'my-own-prompt-hook.sh' }] },
      { hooks: [{ type: 'command', command: 'shares-an-entry.sh' }] },
    ]);
    expect(after.hooks.PostToolUse).toEqual([
      { matcher: 'Write', hooks: [hookCmd('paradigm-postwrite.sh')] },
      { matcher: 'Write', hooks: [hookCmd('my-paradigm-lint.sh')] },
      { matcher: 'Edit', hooks: [{ type: 'command', command: 'bash .claude/hooks/my-paradigm-stop.sh' }] },
      { matcher: 'Agent|Task', hooks: [hookCmd('paradigm-notes.sh')] },
    ]);
    expect(JSON.stringify(after.hooks.PreToolUse)).not.toContain('paradigm-team-gate.sh');
    expect(JSON.stringify(after.hooks.PreToolUse)).toContain('my-own-lint.sh');
  });

  it('namesHookScript matches the script at a path boundary, not a longer name that ends with it', async () => {
    const { namesHookScript } = await importHooks();
    for (const cmd of [
      'bash "$CLAUDE_PROJECT_DIR/.claude/hooks/paradigm-stop.sh"', 'paradigm-stop.sh', 'sh .claude\\hooks\\paradigm-stop.sh --x', JSON.stringify({ command: 'bash "/p/paradigm-stop.sh"' }),
      // Windows forms: %VAR% and backslashes, plain and as JSON text (each backslash doubled)
      'bash "%CLAUDE_PROJECT_DIR%\\.claude\\hooks\\paradigm-stop.sh"', JSON.stringify({ command: 'bash C:\\p\\.claude\\hooks\\paradigm-stop.sh' }), 'bash C:/p/.claude/hooks/paradigm-stop.sh\r',
    ]) {
      expect(namesHookScript(cmd, 'paradigm-stop.sh'), cmd).toBe(true);
    }
    for (const cmd of ['bash .claude/hooks/my-paradigm-stop.sh', 'bash paradigm-stop.sh.bak', 'bash paradigm-stop-sh', 'bash x/paradigm-stopXsh', 'bash paradigm-stop.shell', 'bash C:\\p\\my-paradigm-stop.sh', JSON.stringify({ command: 'bash C:\\p\\my-paradigm-stop.sh' })]) {
      expect(namesHookScript(cmd, 'paradigm-stop.sh'), cmd).toBe(false);
    }
  });

  it('removes the prompt-gate settings entry, keeps every other one, and upgrades the team-gate matcher in place', async () => {
    const { settingsPath } = install84();
    const { hooksInstallCommand, TEAM_GATE_MATCHER } = await importHooks();
    await hooksInstallCommand({ claudeCode: true });
    await hooksInstallCommand({ claudeCode: true }); // idempotent

    const settings = JSON.parse(fs.readFileSync(settingsPath, 'utf8'));
    expect(JSON.stringify(settings.hooks.UserPromptSubmit)).not.toContain('paradigm-prompt-gate.sh');
    expect(settings.hooks.UserPromptSubmit).toEqual([
      { hooks: [{ type: 'command', command: 'my-own-prompt-hook.sh' }] },
      { hooks: [{ type: 'command', command: 'shares-an-entry.sh' }] },
    ]);
    const pre = settings.hooks.PreToolUse as Array<{ matcher: string; hooks: Array<{ command: string }> }>;
    // the edit entry, upgraded in place, then the 9.0 read and start entries (same script, an argument each)
    const gates = pre.filter((h) => JSON.stringify(h).includes('paradigm-team-gate.sh'));
    expect(gates.map((g) => [g.matcher, g.hooks[0].command.split('paradigm-team-gate.sh"')[1]])).toEqual([
      ['Write|Edit|MultiEdit|NotebookEdit', ''], ['Read', ' read'], ['Agent|Task', ' start'],
    ]);
    expect(TEAM_GATE_MATCHER).toBe('Write|Edit|MultiEdit|NotebookEdit');
    expect(gates[0].matcher).toBe(TEAM_GATE_MATCHER);
    expect(pre[0]).toBe(gates[0]); // in place: same position
    expect(pre.find((h) => JSON.stringify(h).includes('my-own-lint.sh'))?.matcher).toBe('Write|Edit');
  });

  it('a fresh install registers the team gate on all four edit tools and no UserPromptSubmit hook', async () => {
    const { hooksInstallCommand, TEAM_GATE_MATCHER } = await importHooks();
    await hooksInstallCommand({ claudeCode: true });
    const settings = JSON.parse(fs.readFileSync(path.join(rootDir, '.claude', 'settings.json'), 'utf8'));
    const gate = (settings.hooks.PreToolUse as Array<{ matcher: string }>).find((h) => JSON.stringify(h).includes('paradigm-team-gate.sh'));
    expect(gate?.matcher).toBe(TEAM_GATE_MATCHER);
    expect(settings.hooks.UserPromptSubmit).toBeUndefined();
  });

  it('claudeHookMigrationState names what a pre-8.5 install still needs (shared with doctor), and install clears it', async () => {
    const { hooksInstallCommand, claudeHookMigrationState } = await importHooks();
    expect(claudeHookMigrationState(rootDir)).toEqual({ promptGateInSettings: false, navigateReminderInSettings: false, teamGateOutdated: false, teamGateMatcherOutdated: false, teamGateForeign: false, bashChannelMissing: false, readChannelMissing: false, notesChannelMissing: false });
    install84();
    expect(claudeHookMigrationState(rootDir)).toEqual({ promptGateInSettings: true, navigateReminderInSettings: false, teamGateOutdated: true, teamGateMatcherOutdated: true, teamGateForeign: false, bashChannelMissing: true, readChannelMissing: true, notesChannelMissing: true });
    await hooksInstallCommand({ claudeCode: true });
    expect(claudeHookMigrationState(rootDir)).toEqual({ promptGateInSettings: false, navigateReminderInSettings: false, teamGateOutdated: false, teamGateMatcherOutdated: false, teamGateForeign: false, bashChannelMissing: false, readChannelMissing: false, notesChannelMissing: false });
  });

  it('the shell channel: PostToolUse Bash runs the team gate, an install without it is reported, and install adds it', async () => {
    const { hooksInstallCommand, claudeHookMigrationState, TEAM_GATE_BASH_MATCHER } = await importHooks();
    const { CLAUDE_CODE_TEAM_GATE_HOOK, CLAUDE_CODE_PRECOMMIT_HOOK } = await import('./generated-hooks.js');
    expect(TEAM_GATE_BASH_MATCHER).toBe('Bash');
    await hooksInstallCommand({ claudeCode: true });
    const hooksDir = path.join(rootDir, '.claude', 'hooks');
    const settingsPath = path.join(rootDir, '.claude', 'settings.json');
    const read = () => JSON.parse(fs.readFileSync(settingsPath, 'utf8')) as { hooks: Record<string, Array<{ matcher?: string; hooks: Array<{ command: string; timeout?: number }> }>> };
    const bashEntries = () => read().hooks.PostToolUse.filter((h) => JSON.stringify(h).includes('paradigm-team-gate.sh'));
    // a fresh install: one PostToolUse entry for Bash, the same script as the PreToolUse entry
    expect(bashEntries()).toEqual([{ matcher: 'Bash', hooks: [{ type: 'command', command: 'bash "$CLAUDE_PROJECT_DIR/.claude/hooks/paradigm-team-gate.sh"', timeout: 5 }] }]);
    expect(read().hooks.PreToolUse.filter((h) => JSON.stringify(h).includes('paradigm-team-gate.sh')).map((h) => h.matcher)).toEqual(['Write|Edit|MultiEdit|NotebookEdit', 'Read', 'Agent|Task']);
    expect(read().hooks.PreToolUse.filter((h) => h.matcher === 'Bash' && JSON.stringify(h).includes('paradigm-precommit.sh'))).toHaveLength(1);
    expect(claudeHookMigrationState(rootDir).bashChannelMissing).toBe(false);

    // an 8.5 install from before the shell channel: no PostToolUse Bash entry, a team gate
    // without the channel, and the PreToolUse Bash script still the retired no-op
    const OLD_PRECOMMIT = '#!/bin/sh\n# Paradigm Claude Code Pre-Commit Hook — retired (kept as a no-op).\ncat >/dev/null 2>&1\nexit 0\n';
    const withoutChannel = CLAUDE_CODE_TEAM_GATE_HOOK.replace('# paradigm-hooks: bash-channel v1 (8.5.0)\n', '');
    expect(withoutChannel).not.toBe(CLAUDE_CODE_TEAM_GATE_HOOK);
    const strip = () => {
      const settings = read();
      settings.hooks.PostToolUse = settings.hooks.PostToolUse.filter((h) => !JSON.stringify(h).includes('paradigm-team-gate.sh'));
      fs.writeFileSync(settingsPath, JSON.stringify(settings, null, 2));
    };
    // each of the three gaps alone is reported
    strip();
    expect(claudeHookMigrationState(rootDir)).toMatchObject({ bashChannelMissing: true, teamGateOutdated: false });
    await hooksInstallCommand({ claudeCode: true });
    expect(claudeHookMigrationState(rootDir).bashChannelMissing).toBe(false);
    fs.writeFileSync(path.join(hooksDir, 'paradigm-team-gate.sh'), withoutChannel);
    expect(claudeHookMigrationState(rootDir)).toMatchObject({ bashChannelMissing: true, teamGateOutdated: false });
    await hooksInstallCommand({ claudeCode: true });
    expect(claudeHookMigrationState(rootDir).bashChannelMissing).toBe(false);
    fs.writeFileSync(path.join(hooksDir, 'paradigm-precommit.sh'), OLD_PRECOMMIT);
    expect(claudeHookMigrationState(rootDir).bashChannelMissing).toBe(true);

    // install fixes all three at once, without --force, in place, and twice changes nothing more
    strip();
    fs.writeFileSync(path.join(hooksDir, 'paradigm-team-gate.sh'), withoutChannel);
    await hooksInstallCommand({ claudeCode: true });
    await hooksInstallCommand({ claudeCode: true });
    expect(bashEntries()).toHaveLength(1);
    expect(bashEntries()[0].matcher).toBe('Bash');
    expect(fs.readFileSync(path.join(hooksDir, 'paradigm-team-gate.sh'), 'utf8')).toBe(CLAUDE_CODE_TEAM_GATE_HOOK);
    expect(fs.readFileSync(path.join(hooksDir, 'paradigm-precommit.sh'), 'utf8')).toBe(CLAUDE_CODE_PRECOMMIT_HOOK);
    expect(fs.readFileSync(editorBackupOf('.claude/hooks/paradigm-precommit.sh'), 'utf8')).toBe(OLD_PRECOMMIT);
    expect(claudeHookMigrationState(rootDir)).toEqual({ promptGateInSettings: false, navigateReminderInSettings: false, teamGateOutdated: false, teamGateMatcherOutdated: false, teamGateForeign: false, bashChannelMissing: false, readChannelMissing: false, notesChannelMissing: false });

    // an entry someone re-pointed at another tool is corrected in place
    const settings = read();
    settings.hooks.PostToolUse.find((h) => JSON.stringify(h).includes('paradigm-team-gate.sh'))!.matcher = 'Bash|Read';
    fs.writeFileSync(settingsPath, JSON.stringify(settings, null, 2));
    expect(claudeHookMigrationState(rootDir).bashChannelMissing).toBe(true);
    await hooksInstallCommand({ claudeCode: true });
    expect(bashEntries().map((h) => h.matcher)).toEqual(['Bash']);
  });

  it('the plugin hooks.json runs the team gate after Bash too, once, and still has the baseline hook before Bash', () => {
    const here = path.dirname(fileURLToPath(import.meta.url));
    const pluginHooks = JSON.parse(fs.readFileSync(path.resolve(here, '..', '..', '..', '..', '..', 'plugins', 'paradigm', 'hooks', 'hooks.json'), 'utf8'));
    const post = pluginHooks.hooks.PostToolUse as Array<{ matcher: string; hooks: Array<{ command: string; timeout: number }> }>;
    const bash = post.filter((h) => h.matcher === 'Bash');
    expect(bash).toEqual([{ matcher: 'Bash', hooks: [{ type: 'command', command: '${CLAUDE_PLUGIN_ROOT}/scripts/paradigm-team-gate.sh', timeout: 5 }] }]);
    const pre = (pluginHooks.hooks.PreToolUse as Array<{ matcher: string }>).filter((h) => h.matcher === 'Bash');
    expect(pre).toHaveLength(1);
    expect(JSON.stringify(pre[0])).toContain('paradigm-precommit.sh');
  });

  it('the plugin hooks.json has no UserPromptSubmit block and the widened team-gate matcher', () => {
    const here = path.dirname(fileURLToPath(import.meta.url));
    const pluginHooks = JSON.parse(fs.readFileSync(path.resolve(here, '..', '..', '..', '..', '..', 'plugins', 'paradigm', 'hooks', 'hooks.json'), 'utf8'));
    expect(pluginHooks.hooks.UserPromptSubmit).toBeUndefined();
    const gate = (pluginHooks.hooks.PreToolUse as Array<{ matcher: string }>).find((h) => JSON.stringify(h).includes('paradigm-team-gate.sh'));
    expect(gate?.matcher).toBe('Write|Edit|MultiEdit|NotebookEdit');
  });
});

describe('hooksInstallCommand - Cursor', () => {
  it('creates .cursor/hooks.json', async () => {
    const { hooksInstallCommand } = await importHooks();
    // Create .cursor dir first
    fs.mkdirSync(path.join(rootDir, '.cursor'), { recursive: true });
    await hooksInstallCommand({ cursor: true });

    const hooksJsonPath = path.join(rootDir, '.cursor', 'hooks.json');
    expect(fs.existsSync(hooksJsonPath)).toBe(true);

    const hooksJson = JSON.parse(fs.readFileSync(hooksJsonPath, 'utf8'));
    expect(hooksJson.hooks).toBeDefined();
    expect(hooksJson.hooks.stop).toBeDefined();
    expect(hooksJson.hooks.afterFileEdit).toBeDefined();
    expect(hooksJson.hooks.beforeShellExecution).toBeDefined();
  });

  it('creates .cursor/hooks/paradigm-*.sh scripts', async () => {
    const { hooksInstallCommand } = await importHooks();
    fs.mkdirSync(path.join(rootDir, '.cursor'), { recursive: true });
    await hooksInstallCommand({ cursor: true });

    const hooksDir = path.join(rootDir, '.cursor', 'hooks');
    expect(fs.existsSync(path.join(hooksDir, 'paradigm-stop.sh'))).toBe(true);
    expect(fs.existsSync(path.join(hooksDir, 'paradigm-precommit.sh'))).toBe(true);
    expect(fs.existsSync(path.join(hooksDir, 'paradigm-postwrite.sh'))).toBe(true);
    expect(fs.existsSync(path.join(hooksDir, 'paradigm-resolve.sh'))).toBe(true);
  });

  it('hook scripts are executable (mode 755)', async () => {
    const { hooksInstallCommand } = await importHooks();
    fs.mkdirSync(path.join(rootDir, '.cursor'), { recursive: true });
    await hooksInstallCommand({ cursor: true });

    const hookPath = path.join(rootDir, '.cursor', 'hooks', 'paradigm-stop.sh');
    // Check that the file is executable (owner execute bit)
    expectExecutable(hookPath);
  });

  it('merges with existing .cursor/hooks.json', async () => {
    const cursorDir = path.join(rootDir, '.cursor');
    fs.mkdirSync(cursorDir, { recursive: true });
    fs.writeFileSync(
      path.join(cursorDir, 'hooks.json'),
      JSON.stringify({ version: 1, hooks: { stop: [{ command: 'other-hook.sh' }] } }),
      'utf8',
    );

    const { hooksInstallCommand } = await importHooks();
    await hooksInstallCommand({ cursor: true });

    const hooksJson = JSON.parse(
      fs.readFileSync(path.join(cursorDir, 'hooks.json'), 'utf8'),
    );
    // Existing hook preserved
    expect(hooksJson.hooks.stop.length).toBeGreaterThanOrEqual(2);
    expect(
      hooksJson.hooks.stop.some((h: Record<string, unknown>) => h.command === 'other-hook.sh'),
    ).toBe(true);
  });
});

describe('hooksInstallCommand - Git', () => {
  it('creates .git/hooks/post-commit', async () => {
    const { hooksInstallCommand } = await importHooks();
    await hooksInstallCommand({ postCommit: true });

    const hookPath = path.join(rootDir, '.git', 'hooks', 'post-commit');
    expect(fs.existsSync(hookPath)).toBe(true);
    const content = fs.readFileSync(hookPath, 'utf8');
    expect(content).toContain('paradigm');
  });

  it('post-commit delegates to the provider-agnostic sync-commit command (Phase 2b)', async () => {
    const { hooksInstallCommand } = await importHooks();
    await hooksInstallCommand({ postCommit: true, force: true });

    const hookPath = path.join(rootDir, '.git', 'hooks', 'post-commit');
    const content = fs.readFileSync(hookPath, 'utf8');
    // The delegation line: best-effort, redirected, '|| true', uses MSG_SYMBOLS.
    expect(content).toContain('task sync-commit --hash "$COMMIT_HASH" --symbols "$MSG_SYMBOLS"');
    expect(content).toContain('>/dev/null 2>&1 || true');
    // It must NEVER name a provider (provider-agnostic).
    // (`gh` as a command word: the embedded resolver's comments hold words that end in "gh".)
    expect(content).not.toMatch(/(?<![A-Za-z0-9_-])gh\s/);
    // Version marker bumped so `hooks install --force` re-emits.
    expect(content).toContain('paradigm-hook-version: 4');
  });

  // v4 (T-2026-11-06-001): history is derived from git on read. The hooks
  // never write .paradigm/history, so a commit leaves the tree clean.
  it('v4 post-commit writes no history and pre-push no longer reindexes', async () => {
    const { hooksInstallCommand } = await importHooks();
    await hooksInstallCommand({ postCommit: true, prePush: true, force: true });
    const hooksDir = path.join(rootDir, '.git', 'hooks');
    const post = fs.readFileSync(path.join(hooksDir, 'post-commit'), 'utf8');
    const push = fs.readFileSync(path.join(hooksDir, 'pre-push'), 'utf8');
    expect(post).not.toContain('.paradigm/history');
    expect(post).not.toContain('log.jsonl');
    expect(post).not.toMatch(/wc -l/);
    expect(push).not.toContain('history reindex');
    expect(push).toContain('paradigm-hook-version: 4');
    const { gitHookState } = await import('./git-hook-state.js');
    expect(gitHookState(push, 'pre-push')).toBe('current');
  });

  // The git hooks resolve the CLI like the other hooks (embedded paradigm-resolve.sh):
  // the project's own @a-company/paradigm, then PATH. Never `npx paradigm`, which
  // without a TTY installs and runs the unrelated public "paradigm" package.
  it('post-commit and pre-push run the project copy and never npx', { timeout: SHELL_TEST_TIMEOUT }, async () => {
    execFileSync('git', ['init', '-q', rootDir]); // the fixture's .git is only a hooks folder
    const { hooksInstallCommand } = await importHooks();
    await hooksInstallCommand({ postCommit: true, prePush: true, force: true });
    const hooksDir = path.join(rootDir, '.git', 'hooks');
    for (const f of ['post-commit', 'pre-push']) {
      const content = fs.readFileSync(path.join(hooksDir, f), 'utf8');
      expect(content, f).not.toMatch(/npx\s+(--\S+\s+)*paradigm/);
    }
    // pre-push is a v4 no-op stub; post-commit still resolves the CLI for sync-commit
    expect(fs.readFileSync(path.join(hooksDir, 'post-commit'), 'utf8')).toContain('_pm_resolve_paradigm "$_PM_GIT_ROOT"');

    // The project's own copy records each call; a stub npx would mark any use.
    const pkgDir = path.join(rootDir, 'node_modules', '@a-company', 'paradigm');
    fs.mkdirSync(path.join(pkgDir, 'dist'), { recursive: true });
    fs.writeFileSync(path.join(pkgDir, 'package.json'), JSON.stringify({ name: '@a-company/paradigm', bin: { paradigm: './dist/index.js' } }));
    fs.writeFileSync(
      path.join(pkgDir, 'dist', 'index.js'),
      `require('fs').appendFileSync(${JSON.stringify(path.join(rootDir, 'calls.log'))}, process.argv.slice(2, 4).join(' ') + '\\n');\n`,
    );
    fs.writeFileSync(path.join(rootDir, '.gitignore'), 'node_modules/\ncalls.log\nnpx.log\nbin/\n');
    const bin = path.join(rootDir, 'bin');
    fs.mkdirSync(bin);
    const cleanups: Array<() => void> = [];
    const nodeDir = nodeOnlyDir(cleanups);
    fs.writeFileSync(path.join(bin, 'npx'), `#!/bin/sh\necho "$*" >> '${shellPath(path.join(rootDir, 'npx.log'))}'\n`, { mode: 0o755 });
    fs.mkdirSync(path.join(rootDir, '.paradigm', 'history'), { recursive: true });
    fs.writeFileSync(path.join(rootDir, '.paradigm', 'history', 'log.jsonl'), '');

    const env = {
      ...baseEnv(),
      PATH: pathValue([bin, nodeDir, ...SYS_PATH]),
      HOME: homeDir,
      GIT_AUTHOR_NAME: 't',
      GIT_AUTHOR_EMAIL: 't@t',
      GIT_COMMITTER_NAME: 't',
      GIT_COMMITTER_EMAIL: 't@t',
    };
    try {
      execFileSync('git', ['commit', '-q', '--allow-empty', '-m', 'fix: x\n\nSymbols: #a'], { cwd: rootDir, env, stdio: 'pipe' });
      execFileSync(SH, [shellPath(path.join(hooksDir, 'pre-push'))], { cwd: rootDir, env, stdio: 'pipe' });
    } finally {
      cleanups.forEach((fn) => fn());
    }

    expect(fs.readFileSync(path.join(rootDir, 'calls.log'), 'utf8').split('\n').filter(Boolean)).toEqual(['task sync-commit']);
    expect(fs.existsSync(path.join(rootDir, 'npx.log'))).toBe(false);
    // the commit wrote no history row (pre-v4 appended one to the tracked log.jsonl)
    expect(fs.readFileSync(path.join(rootDir, '.paradigm', 'history', 'log.jsonl'), 'utf8')).toBe('');
  });

  // Hooks written by older `paradigm hooks install` (v1 pre-push had no marker; v2
  // post-commit ran `npx paradigm`) are upgraded without --force, old file kept.
  const OLD_POST_COMMIT = `#!/bin/sh
# Paradigm post-commit hook - captures history from commits
# Installed by: paradigm hooks install
# paradigm-hook-version: 2   (v2 adds the provider-agnostic sync-commit delegate)
npx paradigm task sync-commit --hash "$COMMIT_HASH" >/dev/null 2>&1 || true
# a local edit
`;
  const OLD_PRE_PUSH = `#!/bin/sh
# Paradigm pre-push hook - reindex history before pushing
# Installed by: paradigm hooks install
npx paradigm history reindex 2>/dev/null || true
`;

  it('upgrades outdated Paradigm git hooks without --force and keeps the old file', async () => {
    const hooksDir = path.join(rootDir, '.git', 'hooks');
    fs.writeFileSync(path.join(hooksDir, 'post-commit'), OLD_POST_COMMIT);
    fs.writeFileSync(path.join(hooksDir, 'pre-push'), OLD_PRE_PUSH);
    const { hooksInstallCommand } = await importHooks();
    const { gitHookState } = await import('./git-hook-state.js');
    await hooksInstallCommand({ postCommit: true, prePush: true });

    const post = fs.readFileSync(path.join(hooksDir, 'post-commit'), 'utf8');
    const push = fs.readFileSync(path.join(hooksDir, 'pre-push'), 'utf8');
    expect(gitHookState(post, 'post-commit')).toBe('current');
    expect(gitHookState(push, 'pre-push')).toBe('current');
    expect(fs.readFileSync(path.join(hooksDir, 'post-commit.paradigm-v2.bak'), 'utf8')).toBe(OLD_POST_COMMIT);
    expect(fs.readFileSync(path.join(hooksDir, 'pre-push.paradigm-v1.bak'), 'utf8')).toBe(OLD_PRE_PUSH);
  });

  // The latent bug: an upgrade rewrote the whole file and dropped the block
  // `warpline hook install` appends. It must survive byte for byte.
  const WARPLINE_BLOCK = [
    '# >>> warpline auto-seal >>>',
    '# Seal each git commit into the Warpline fabric (this project\'s native history).',
    "_wl_node='/opt/node bin/node'",
    '_wl_mode=none',
    'if [ "$_wl_mode" = none ]; then',
    '  echo "warpline: auto-seal SKIPPED" >&2',
    'fi',
    '# <<< warpline auto-seal <<<',
  ].join('\n');
  const V3_POST_COMMIT = `#!/bin/sh
# Paradigm post-commit hook - captures history from commits
# Installed by: paradigm hooks install
# paradigm-hook-version: 3   (v2 adds the provider-agnostic sync-commit delegate;
#                             v3 resolves the CLI like the other hooks, no npx)
COUNT=$(wc -l < ".paradigm/history/log.jsonl" | tr -d ' ')
echo "{}" >> .paradigm/history/log.jsonl

${WARPLINE_BLOCK}
`;

  it('v3 → v4 upgrade keeps the Warpline block byte for byte', async () => {
    const hooksDir = path.join(rootDir, '.git', 'hooks');
    fs.writeFileSync(path.join(hooksDir, 'post-commit'), V3_POST_COMMIT);
    const { hooksInstallCommand } = await importHooks();
    const { gitHookState, foreignManagedBlocks } = await import('./git-hook-state.js');
    await hooksInstallCommand({ postCommit: true });
    const post = fs.readFileSync(path.join(hooksDir, 'post-commit'), 'utf8');
    expect(gitHookState(post, 'post-commit')).toBe('current');
    expect(post).toContain(`\n\n${WARPLINE_BLOCK}\n`);
    expect(post.endsWith(`${WARPLINE_BLOCK}\n`)).toBe(true);
    expect(foreignManagedBlocks(post)).toEqual([WARPLINE_BLOCK]);
    expect(post).not.toContain('.paradigm/history');
    expect(fs.readFileSync(path.join(hooksDir, 'post-commit.paradigm-v3.bak'), 'utf8')).toBe(V3_POST_COMMIT);
    // a second install is a no-op: still one block
    await hooksInstallCommand({ postCommit: true });
    expect(foreignManagedBlocks(fs.readFileSync(path.join(hooksDir, 'post-commit'), 'utf8'))).toHaveLength(1);
    // --force keeps it too
    await hooksInstallCommand({ postCommit: true, force: true });
    expect(foreignManagedBlocks(fs.readFileSync(path.join(hooksDir, 'post-commit'), 'utf8'))).toEqual([WARPLINE_BLOCK]);
  });

  // Warpline 0.3.0 adds a second managed block (the opt-in record pre-push,
  // `# >>> warpline mirror push >>>`). Both families must survive an upgrade,
  // byte for byte and in order.
  const WARPLINE_PUSH_BLOCK = [
    '# >>> warpline mirror push >>>',
    "_wl_node='/opt/node bin/node'",
    'if [ -z "${WARPLINE_MIRROR_PUSH:-}" ] && [ -n "${1:-}" ]; then',
    '  warpline mirror push --detached "$1" </dev/null >>/dev/null 2>&1',
    'fi',
    ':',
    '# <<< warpline mirror push <<<',
  ].join('\n');

  it('v3 → v4 upgrade keeps BOTH Warpline blocks byte for byte', async () => {
    const hooksDir = path.join(rootDir, '.git', 'hooks');
    fs.writeFileSync(path.join(hooksDir, 'post-commit'), `${V3_POST_COMMIT}\n${WARPLINE_PUSH_BLOCK}\n`);
    const { hooksInstallCommand } = await importHooks();
    const { foreignManagedBlocks } = await import('./git-hook-state.js');
    await hooksInstallCommand({ postCommit: true });
    const post = fs.readFileSync(path.join(hooksDir, 'post-commit'), 'utf8');
    expect(foreignManagedBlocks(post)).toEqual([WARPLINE_BLOCK, WARPLINE_PUSH_BLOCK]);
    expect(post).toContain(WARPLINE_BLOCK);
    expect(post).toContain(WARPLINE_PUSH_BLOCK);
    expect(post).not.toContain('.paradigm/history');
  });

  // Warpline 0.3.0 appends a managed pre-push block. Carried across the v3 → v4
  // upgrade and --force byte for byte, and placed BEFORE the stub's `exit 0` so it runs.
  const MIRROR_BLOCK = [
    '# >>> warpline mirror push >>>',
    '# Push refs/warpline/fabric alongside the branch.',
    'git push --quiet origin refs/warpline/fabric 2>/dev/null || true',
    '# <<< warpline mirror push <<<',
  ].join('\n');
  const V3_PRE_PUSH = `#!/bin/sh
# Paradigm pre-push hook - reindex history before pushing
# Installed by: paradigm hooks install
# paradigm-hook-version: 3   (v3 resolves the CLI like the other hooks, no npx)
$PARADIGM_BIN history reindex 2>/dev/null || true

${MIRROR_BLOCK}
`;

  it('v3 → v4 pre-push upgrade and --force keep the Warpline mirror block where it runs', { timeout: SHELL_TEST_TIMEOUT }, async () => {
    const hooksDir = path.join(rootDir, '.git', 'hooks');
    fs.writeFileSync(path.join(hooksDir, 'pre-push'), V3_PRE_PUSH);
    const { hooksInstallCommand } = await importHooks();
    const { foreignManagedBlocks, gitHookState } = await import('./git-hook-state.js');
    const check = () => {
      const push = fs.readFileSync(path.join(hooksDir, 'pre-push'), 'utf8');
      expect(gitHookState(push, 'pre-push')).toBe('current');
      expect(foreignManagedBlocks(push)).toEqual([MIRROR_BLOCK]);
      expect(push).not.toContain('history reindex');
      expect(push).not.toMatch(/^exit\b/m); // nothing ends the script before the carried block
      expect(push.trimEnd().endsWith(MIRROR_BLOCK)).toBe(true);
    };
    await hooksInstallCommand({ prePush: true });
    check();
    expect(fs.readFileSync(path.join(hooksDir, 'pre-push.paradigm-v3.bak'), 'utf8')).toBe(V3_PRE_PUSH);
    await hooksInstallCommand({ prePush: true, force: true });
    check();
  });

  it('a block appended to the installed v4 pre-push / pre-commit later still runs', { timeout: SHELL_TEST_TIMEOUT }, async () => {
    const { hooksInstallCommand } = await importHooks();
    await hooksInstallCommand({ prePush: true });
    const hooksDir = path.join(rootDir, '.git', 'hooks');
    const marker = path.join(rootDir, 'mirror-ran');
    const hook = path.join(hooksDir, 'pre-push');
    fs.appendFileSync(hook, `# >>> warpline mirror push >>>\ntouch '${shellPath(marker)}'\n# <<< warpline mirror push <<<\n`);
    execFileSync(SH, [shellPath(hook)], { cwd: rootDir, env: { ...baseEnv(), PATH: pathValue(SYS_PATH) }, stdio: 'pipe' });
    expect(fs.existsSync(marker)).toBe(true);
    const { PRE_COMMIT_HOOK } = await importHooks();
    expect(PRE_COMMIT_HOOK.trimEnd().split('\n').pop()).not.toMatch(/^exit\b/);
  });

  it('--force over a hook Paradigm did not write keeps a backup', async () => {
    const hooksDir = path.join(rootDir, '.git', 'hooks');
    const mine = '#!/bin/sh\n# my own hook\necho mine\n';
    fs.writeFileSync(path.join(hooksDir, 'post-commit'), mine);
    const { hooksInstallCommand } = await importHooks();
    await hooksInstallCommand({ postCommit: true, force: true });
    const baks = fs.readdirSync(hooksDir).filter((f) => f.startsWith('post-commit.paradigm-prev-') && f.endsWith('.bak'));
    expect(baks).toHaveLength(1);
    expect(fs.readFileSync(path.join(hooksDir, baks[0]), 'utf8')).toBe(mine);
  });

  it('installs where git runs hooks: core.hooksPath, and a linked worktree whose .git is a file', async () => {
    const env = { ...process.env, GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@t', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@t' };
    const g = (cwd: string, ...a: string[]) => execFileSync('git', a, { cwd, env, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
    g(rootDir, 'init', '-q');
    g(rootDir, '-c', 'commit.gpgsign=false', 'commit', '-q', '--allow-empty', '-m', 'init');
    const { hooksInstallCommand } = await importHooks();
    // linked worktree: hooks land in the common dir's hooks folder, no ENOTDIR
    const wt = fs.mkdtempSync(path.join(os.tmpdir(), 'pdg-wt-'));
    fs.rmSync(wt, { recursive: true });
    g(rootDir, 'worktree', 'add', '-q', '-b', 'wtb', wt);
    try {
      vi.spyOn(process, 'cwd').mockReturnValue(wt);
      await hooksInstallCommand({ postCommit: true });
      expect(fs.statSync(path.join(wt, '.git')).isFile()).toBe(true);
      expect(fs.existsSync(path.join(rootDir, '.git', 'hooks', 'post-commit'))).toBe(true);
      // core.hooksPath into the work tree: refused without --force, written with it
      vi.spyOn(process, 'cwd').mockReturnValue(rootDir);
      g(rootDir, 'config', 'core.hooksPath', '.githooks');
      fs.mkdirSync(path.join(rootDir, '.githooks'));
      const theirs = '#!/bin/sh\n# husky-style shared hook\n';
      fs.writeFileSync(path.join(rootDir, '.githooks', 'pre-push'), theirs);
      await hooksInstallCommand({ prePush: true });
      expect(fs.readFileSync(path.join(rootDir, '.githooks', 'pre-push'), 'utf8')).toBe(theirs);
      await hooksInstallCommand({ prePush: true, force: true });
      const { readGitHook } = await import('./git-hook-state.js');
      expect(readGitHook(rootDir, 'pre-push')).toContain('paradigm-hook-version: 4');
      // the backup went to the git dir, never the work tree
      expect(fs.readdirSync(path.join(rootDir, '.githooks')).filter((f) => f.endsWith('.bak'))).toEqual([]);
      const backups = fs.readdirSync(path.join(rootDir, '.git', 'paradigm-hook-backups'));
      expect(backups.some((f) => f.startsWith('pre-push.paradigm-prev-'))).toBe(true);
    } finally {
      fs.rmSync(wt, { recursive: true, force: true });
    }
  });

  it('never touches a hook Paradigm did not write, even one that calls paradigm', async () => {
    const hooksDir = path.join(rootDir, '.git', 'hooks');
    const mine = '#!/bin/sh\n# my own hook\nnpx paradigm history reindex\n';
    fs.writeFileSync(path.join(hooksDir, 'pre-push'), mine);
    const { hooksInstallCommand } = await importHooks();
    await hooksInstallCommand({ prePush: true });
    expect(fs.readFileSync(path.join(hooksDir, 'pre-push'), 'utf8')).toBe(mine);
    expect(fs.readdirSync(hooksDir).filter((f) => f.endsWith('.bak'))).toEqual([]);
  });

  it('leaves a current Paradigm hook alone (no rewrite, no backup)', { timeout: SHELL_TEST_TIMEOUT }, async () => {
    const { hooksInstallCommand } = await importHooks();
    await hooksInstallCommand({ postCommit: true });
    const hookPath = path.join(rootDir, '.git', 'hooks', 'post-commit');
    fs.appendFileSync(hookPath, '# a local edit\n');
    await hooksInstallCommand({ postCommit: true });
    expect(fs.readFileSync(hookPath, 'utf8')).toContain('# a local edit');
    expect(fs.readdirSync(path.join(rootDir, '.git', 'hooks')).filter((f) => f.endsWith('.bak'))).toEqual([]);
  });

  it('gitHookState / outdatedGitHooks classify hooks (shared with doctor)', async () => {
    const { gitHookState, outdatedGitHooks } = await import('./git-hook-state.js');
    expect(gitHookState(null, 'pre-push')).toBe('absent');
    expect(gitHookState('#!/bin/sh\necho hi\n', 'pre-push')).toBe('foreign');
    expect(gitHookState(OLD_PRE_PUSH, 'pre-push')).toBe('outdated');
    expect(gitHookState(OLD_POST_COMMIT, 'post-commit')).toBe('outdated');
    const hooksDir = path.join(rootDir, '.git', 'hooks');
    fs.writeFileSync(path.join(hooksDir, 'post-commit'), OLD_POST_COMMIT);
    expect(outdatedGitHooks(rootDir)).toEqual([{ name: 'post-commit', version: 2, npx: true }]);
  });

  it('preserves existing git hooks (no overwrite)', async () => {
    // Create an existing hook
    const hookPath = path.join(rootDir, '.git', 'hooks', 'post-commit');
    fs.writeFileSync(hookPath, '#!/bin/sh\necho "existing hook"', 'utf8');

    const { hooksInstallCommand } = await importHooks();
    await hooksInstallCommand({ postCommit: true });

    // Should not overwrite (no --force)
    const content = fs.readFileSync(hookPath, 'utf8');
    expect(content).toContain('existing hook');
    expect(content).not.toContain('paradigm');
  });
});

describe('hooksUninstallCommand - Cursor', () => {
  it('removes Cursor hook scripts and entries', async () => {
    const { hooksInstallCommand, hooksUninstallCommand } = await importHooks();
    fs.mkdirSync(path.join(rootDir, '.cursor'), { recursive: true });

    // Install first
    await hooksInstallCommand({ cursor: true });
    expect(
      fs.existsSync(path.join(rootDir, '.cursor', 'hooks', 'paradigm-stop.sh')),
    ).toBe(true);

    // Uninstall
    await hooksUninstallCommand({ cursor: true });
    expect(
      fs.existsSync(path.join(rootDir, '.cursor', 'hooks', 'paradigm-stop.sh')),
    ).toBe(false);

    // Check hooks.json entries are cleaned up
    const hooksJsonPath = path.join(rootDir, '.cursor', 'hooks.json');
    if (fs.existsSync(hooksJsonPath)) {
      const hooksJson = JSON.parse(fs.readFileSync(hooksJsonPath, 'utf8'));
      const hooks = hooksJson.hooks || {};
      for (const key of ['stop', 'afterFileEdit', 'beforeShellExecution']) {
        if (hooks[key]) {
          expect(
            hooks[key].every(
              (h: Record<string, unknown>) => !JSON.stringify(h).includes('paradigm-'),
            ),
          ).toBe(true);
        }
      }
    }
  });
});

describe('Check 7 — Lore enforcement', () => {
  // Check 7 (lore enforcement) lives in the shared paradigm-common.sh library
  // which both stop hooks source. We assert (a) the stop hook sources the
  // library and (b) the library actually contains the check.
  it('Claude Code stop hook contains lore check', async () => {
    const { hooksInstallCommand } = await importHooks();
    await hooksInstallCommand({ claudeCode: true });

    const hooksDir = path.join(rootDir, '.claude', 'hooks');
    const hookPath = path.join(hooksDir, 'paradigm-stop.sh');
    const commonPath = path.join(hooksDir, 'paradigm-common.sh');

    expect(fs.existsSync(hookPath)).toBe(true);
    expect(fs.existsSync(commonPath)).toBe(true);

    const stopContent = fs.readFileSync(hookPath, 'utf8');
    expect(stopContent).toContain('paradigm-common.sh');

    const commonContent = fs.readFileSync(commonPath, 'utf8');
    expect(commonContent).toContain('Check 7');
    expect(commonContent).toContain('LORE_RECORDED');
    expect(commonContent).toContain('paradigm_lore (op: record)');
  });

  it('Cursor stop hook contains lore check', async () => {
    const { hooksInstallCommand } = await importHooks();
    fs.mkdirSync(path.join(rootDir, '.cursor'), { recursive: true });
    await hooksInstallCommand({ cursor: true });

    const hooksDir = path.join(rootDir, '.cursor', 'hooks');
    const hookPath = path.join(hooksDir, 'paradigm-stop.sh');
    const commonPath = path.join(hooksDir, 'paradigm-common.sh');

    expect(fs.existsSync(hookPath)).toBe(true);
    expect(fs.existsSync(commonPath)).toBe(true);

    const stopContent = fs.readFileSync(hookPath, 'utf8');
    expect(stopContent).toContain('paradigm-common.sh');

    const commonContent = fs.readFileSync(commonPath, 'utf8');
    expect(commonContent).toContain('Check 7');
    expect(commonContent).toContain('LORE_RECORDED');
    expect(commonContent).toContain('paradigm_lore (op: record)');
  });
});

describe('Check 15 — Native memory hygiene nudge (advisory only, TD-2026-09-19-110)', () => {
  // Check 15 lives in the shared paradigm-common.sh library. It is advisory-only:
  // it appends AT MOST one line to ADVISORY and must NEVER touch VIOLATIONS.
  // These tests EXECUTE the extracted block in isolation (POSIX sh) with a fake
  // repo + fake HOME to assert behavior, not just presence.
  const COMMON_SH = fileURLToPath(
    new URL('./scripts/paradigm-common.sh', import.meta.url),
  );

  // Extract just the Check 15 block (between its opening and END markers).
  function extractCheck15(): string {
    const src = fs.readFileSync(COMMON_SH, 'utf8');
    const start = src.indexOf('# --- Check 15:');
    const endMarker = '# --- END Check 15 ---';
    const end = src.indexOf(endMarker);
    expect(start).toBeGreaterThanOrEqual(0);
    expect(end).toBeGreaterThan(start);
    return src.slice(start, end + endMarker.length);
  }

  // Run the extracted block with the given CWD/HOME, returning parsed results.
  function runCheck15(cwd: string, home: string): {
    rc: number;
    violationCount: string;
    violations: string;
    advisory: string;
  } {
    const block = extractCheck15();
    const harness = [
      'VIOLATIONS=""',
      'VIOLATION_COUNT=0',
      'ADVISORY=""',
      `CWD="${cwd}"`,
      block,
      'echo "RC=$?"',
      'echo "VC=$VIOLATION_COUNT"',
      'echo "VIOL_START"',
      'printf "%s" "$VIOLATIONS"',
      'echo ""',
      'echo "VIOL_END"',
      'echo "ADV_START"',
      'printf "%s" "$ADVISORY"',
      'echo ""',
      'echo "ADV_END"',
    ].join('\n');
    const harnessPath = path.join(rootDir, 'check15-harness.sh');
    fs.writeFileSync(harnessPath, harness, 'utf8');
    const out = execFileSync(SH, [shellPath(harnessPath)], {
      cwd,
      env: { ...process.env, HOME: home },
      encoding: 'utf8',
    });
    const rc = Number(/^RC=(\d+)$/m.exec(out)?.[1] ?? '0');
    const violationCount = /^VC=(.*)$/m.exec(out)?.[1] ?? '';
    const violations = out
      .slice(out.indexOf('VIOL_START') + 'VIOL_START\n'.length, out.indexOf('VIOL_END'))
      .trim();
    const advisory = out
      .slice(out.indexOf('ADV_START') + 'ADV_START\n'.length, out.indexOf('ADV_END'))
      .trim();
    return { rc, violationCount, violations, advisory };
  }

  // Build the native-memory dir for a repo at `cwd` under a fake `home`. Claude Code's project key: every
  // character other than A-Z a-z 0-9 becomes '-' (Windows: C:\Users\x -> C--Users-x).
  function memoryDir(cwd: string, home: string): string {
    const slug = cwd.replace(/[^A-Za-z0-9]/g, '-');
    return path.join(home, '.claude', 'projects', slug, 'memory');
  }

  it('emits an advisory line when the entry-count threshold is crossed', () => {
    const mem = memoryDir(rootDir, homeDir);
    fs.mkdirSync(mem, { recursive: true });
    // 30 entries (> 25) and never reviewed.
    for (let i = 0; i < 30; i++) {
      fs.writeFileSync(path.join(mem, `entry-${i}.md`), '', 'utf8');
    }

    const res = runCheck15(rootDir, homeDir);
    expect(res.advisory).toMatch(
      /^- \(memory\) 30 entries \/ never reviewed — run: paradigm memory review$/,
    );
    // Advisory-only: never blocks.
    expect(res.rc).toBe(0);
    expect(res.violationCount).toBe('0');
    expect(res.violations).toBe('');
  });

  it('emits an advisory when MEMORY.md exceeds the byte-size threshold', () => {
    const mem = memoryDir(rootDir, homeDir);
    fs.mkdirSync(mem, { recursive: true });
    // Few entries, but a large MEMORY.md (> 32768 bytes).
    for (let i = 0; i < 5; i++) {
      fs.writeFileSync(path.join(mem, `e-${i}.md`), '', 'utf8');
    }
    fs.writeFileSync(path.join(mem, 'MEMORY.md'), 'x'.repeat(40000), 'utf8');

    const res = runCheck15(rootDir, homeDir);
    expect(res.advisory).toContain('(memory) 5 entries');
    expect(res.advisory).toContain('run: paradigm memory review');
    expect(res.rc).toBe(0);
    expect(res.violationCount).toBe('0');
  });

  it('emits an advisory when the review stamp is older than the day threshold', () => {
    const mem = memoryDir(rootDir, homeDir);
    fs.mkdirSync(mem, { recursive: true });
    for (let i = 0; i < 3; i++) {
      fs.writeFileSync(path.join(mem, `e-${i}.md`), '', 'utf8');
    }
    // Stamp exists but is ~60 days old.
    const stamp = path.join(rootDir, '.paradigm', '.memory-last-review');
    fs.writeFileSync(stamp, new Date().toISOString(), 'utf8');
    const old = new Date(Date.now() - 60 * 86400 * 1000);
    fs.utimesSync(stamp, old, old);

    const res = runCheck15(rootDir, homeDir);
    expect(res.advisory).toMatch(/\(memory\) 3 entries \/ \d+d since review/);
    expect(res.rc).toBe(0);
    expect(res.violationCount).toBe('0');
  });

  it('emits NOTHING (fail-open) and exits 0 when the memory dir is missing', () => {
    // No memory dir created at all under homeDir.
    const res = runCheck15(rootDir, homeDir);
    expect(res.advisory).toBe('');
    expect(res.rc).toBe(0);
    expect(res.violationCount).toBe('0');
  });

  it('emits NOTHING when HOME is empty (fail-open)', () => {
    const mem = memoryDir(rootDir, homeDir);
    fs.mkdirSync(mem, { recursive: true });
    for (let i = 0; i < 30; i++) {
      fs.writeFileSync(path.join(mem, `entry-${i}.md`), '', 'utf8');
    }
    const res = runCheck15(rootDir, '');
    expect(res.advisory).toBe('');
    expect(res.rc).toBe(0);
    expect(res.violationCount).toBe('0');
  });

  it('emits NOTHING on the common path (below all thresholds)', () => {
    const mem = memoryDir(rootDir, homeDir);
    fs.mkdirSync(mem, { recursive: true });
    // 10 entries (<= 15) and never reviewed → quiet.
    for (let i = 0; i < 10; i++) {
      fs.writeFileSync(path.join(mem, `e-${i}.md`), '', 'utf8');
    }
    const res = runCheck15(rootDir, homeDir);
    expect(res.advisory).toBe('');
    expect(res.rc).toBe(0);
    expect(res.violationCount).toBe('0');
  });

  it('never adds to the blocking/violation path even when nudging', () => {
    const mem = memoryDir(rootDir, homeDir);
    fs.mkdirSync(mem, { recursive: true });
    for (let i = 0; i < 40; i++) {
      fs.writeFileSync(path.join(mem, `entry-${i}.md`), '', 'utf8');
    }
    const res = runCheck15(rootDir, homeDir);
    // Nudge present…
    expect(res.advisory).toContain('(memory)');
    // …but the block never touched VIOLATIONS / VIOLATION_COUNT / exit code.
    expect(res.violations).toBe('');
    expect(res.violationCount).toBe('0');
    expect(res.rc).toBe(0);
  });

  it('the shared library contains the Check 15 block and never writes VIOLATIONS from it', () => {
    const src = fs.readFileSync(COMMON_SH, 'utf8');
    expect(src).toContain('# --- Check 15:');
    expect(src).toContain('# --- END Check 15 ---');
    // Structural guard: the Check 15 region must not mutate the blocking path.
    const block = extractCheck15();
    expect(block).not.toContain('VIOLATIONS=');
    expect(block).not.toContain('VIOLATION_COUNT=');
  });
});

describe('hooksStatusCommand', () => {
  it('reports installed hooks correctly', async () => {
    const { hooksInstallCommand, hooksStatusCommand } = await importHooks();

    // Install Claude Code hooks
    await hooksInstallCommand({ claudeCode: true });

    // Status should complete without throwing
    await expect(hooksStatusCommand()).resolves.not.toThrow();
  });
});
