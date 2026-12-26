/**
 * Git Hooks, Claude Code Hooks & Cursor Hooks CLI Commands
 *
 * Commands:
 * - paradigm hooks install - Install git hooks + Claude Code hooks + Cursor hooks
 * - paradigm hooks install --claude-code - Install only Claude Code hooks
 * - paradigm hooks install --cursor - Install only Cursor hooks
 * - paradigm hooks uninstall - Remove git hooks
 * - paradigm hooks uninstall --cursor - Remove Cursor hooks
 * - paradigm hooks status - Check hook status
 */

import * as fs from 'fs';
import { gitRead } from '../../../../paradigm-mcp/src/utils/safe-git.js';
import * as path from 'path';
import * as os from 'os';
import { execFileSync } from 'child_process';
import chalk from 'chalk';
import {
  COMMON_HOOK,
  RESOLVE_HOOK,
  HOOK_MONITOR,
  CLAUDE_CODE_STOP_HOOK,
  CLAUDE_CODE_POSTWRITE_HOOK,
  CLAUDE_CODE_PRECOMMIT_HOOK,
  CLAUDE_CODE_TEAM_GATE_HOOK,
  CLAUDE_CODE_SKILL_USED_HOOK,
  CLAUDE_CODE_DELEGATION_HOOK,
  CLAUDE_CODE_SUBAGENT_STOP_HOOK,
  CLAUDE_CODE_TASKSTOP_HOOK,
  CLAUDE_CODE_SESSION_START_HOOK,
  CURSOR_SESSION_START_HOOK,
  CURSOR_STOP_HOOK,
  CURSOR_POSTWRITE_HOOK,
  CURSOR_PRECOMMIT_HOOK,
  CURSOR_PRETOOLUSE_HOOK,
  CURSOR_POSTTOOLUSE_HOOK,
} from './generated-hooks.js';
import { error as printError, dim } from '../../utils/cli-output.js';
import { atomicWriteAt, relUnder, removeStateFile, safeMkdirAt, safeRemoveDir, safeRename, unsafeReason } from '../../../../paradigm-mcp/src/utils/safe-write.js';
import { pluginProvidesHooks } from '../doctor/hook-health.js';
import { GIT_HOOK_VERSION, HISTORY_FREE_POST_COMMIT_VERSION, foreignManagedBlocks, gitHookBackupDir, gitHookState, gitHookVersion, gitHooksDir, gitHooksDirOutside, hooksDirInWorkTree, type GitHookName } from './git-hook-state.js';

/**
 * Detect whether the Paradigm plugin is active for the project at `rootDir` in Claude Code.
 * The shared rule (pluginProvidesHooks, doctor/hook-health.ts): the install record, and the plugin
 * enabled for this project (its local, shared or user settings, the first that sets it). Then the
 * cache must exist with hooks.json.
 */
function isParadigmPluginActive(rootDir: string): { active: boolean; cacheVersion?: string } {
  try {
    if (!pluginProvidesHooks(rootDir, os.homedir())) return { active: false };

    // Verify the cache actually exists with hooks
    const cacheBase = path.join(os.homedir(), '.claude', 'plugins', 'cache', 'a-paradigm', 'paradigm');
    if (!fs.existsSync(cacheBase)) return { active: false };

    const versions = fs.readdirSync(cacheBase)
      .filter(d => fs.statSync(path.join(cacheBase, d)).isDirectory())
      .sort()
      .reverse();

    if (versions.length === 0) return { active: false };

    const latestCache = path.join(cacheBase, versions[0]);
    const hooksJson = path.join(latestCache, 'hooks', 'hooks.json');
    if (!fs.existsSync(hooksJson)) return { active: false };

    return { active: true, cacheVersion: versions[0] };
  } catch {
    return { active: false };
  }
}

/**
 * Check if the cached plugin version is compatible with the current paradigm version.
 * Reads compatibleVersions from the plugin's hooks.json if available.
 */
function checkPluginVersionCompatibility(rootDir: string): { compatible: boolean; message?: string } {
  try {
    const pluginInfo = isParadigmPluginActive(rootDir);
    if (!pluginInfo.active || !pluginInfo.cacheVersion) {
      return { compatible: true }; // No plugin, no check needed
    }

    // Read hooks.json from the plugin cache
    const hooksJsonPath = path.join(
      os.homedir(), '.claude', 'plugins', 'cache', 'a-paradigm', 'paradigm',
      pluginInfo.cacheVersion, 'hooks.json'
    );

    if (!fs.existsSync(hooksJsonPath)) {
      return { compatible: true }; // No hooks.json, skip check
    }

    const hooksData = JSON.parse(fs.readFileSync(hooksJsonPath, 'utf8'));
    const compatibleVersions = hooksData.compatibleVersions as string | undefined;

    if (!compatibleVersions) {
      return { compatible: true }; // No compatibility field defined
    }

    // Simple semver range check: ">=3.0.0 <4.0.0"
    const currentVersion = getCurrentParadigmVersion();
    if (!currentVersion) {
      return { compatible: true };
    }

    // Parse the range — support ">=X.Y.Z" and "<X.Y.Z"
    const parts = compatibleVersions.split(/\s+/);
    for (const part of parts) {
      const match = part.match(/^(>=?|<=?)\s*(\d+\.\d+\.\d+)/);
      if (!match) continue;
      const [, op, ver] = match;
      const cmp = compareVersions(currentVersion, ver);
      if (op === '>=' && cmp < 0) return { compatible: false, message: `Plugin requires paradigm ${compatibleVersions}, current: ${currentVersion}` };
      if (op === '>' && cmp <= 0) return { compatible: false, message: `Plugin requires paradigm ${compatibleVersions}, current: ${currentVersion}` };
      if (op === '<=' && cmp > 0) return { compatible: false, message: `Plugin requires paradigm ${compatibleVersions}, current: ${currentVersion}` };
      if (op === '<' && cmp >= 0) return { compatible: false, message: `Plugin requires paradigm ${compatibleVersions}, current: ${currentVersion}` };
    }

    return { compatible: true };
  } catch {
    return { compatible: true }; // On error, don't block
  }
}

/** Get current paradigm version from package.json */
function getCurrentParadigmVersion(): string | null {
  try {
    const pkgPath = path.join(path.dirname(new URL(import.meta.url).pathname), '..', '..', 'package.json');
    const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));
    return pkg.version || null;
  } catch {
    return null;
  }
}

/** Compare two semver strings. Returns -1, 0, or 1. */
function compareVersions(a: string, b: string): number {
  const pa = a.split('.').map(Number);
  const pb = b.split('.').map(Number);
  for (let i = 0; i < 3; i++) {
    if ((pa[i] || 0) < (pb[i] || 0)) return -1;
    if ((pa[i] || 0) > (pb[i] || 0)) return 1;
  }
  return 0;
}

/**
 * Remove paradigm project-level Claude Code hooks (scripts + settings.json entries).
 * Called when the plugin is handling hooks instead.
 */
function cleanupProjectClaudeCodeHooks(rootDir: string, dryRun = false, plan?: HookInstallPlan): { cleaned: boolean; removed: string[]; kept: string[] } {
  const removed: string[] = [];
  // Files under one of our names that Paradigm did not write: never deleted,
  // and the settings entries that run them are left alone too.
  const kept: string[] = [];

  // Remove hook scripts: the exact names Paradigm installs, and only a file
  // that opens with a Paradigm header.
  const claudeHooksDir = path.join(rootDir, '.claude', 'hooks');
  if (fs.existsSync(claudeHooksDir) && !leftBecause(plan, rootDir, claudeHooksDir, '.claude/hooks')) {
    for (const hookName of [...CLAUDE_HOOK_SCRIPT_NAMES, ...RETIRED_CLAUDE_HOOK_SCRIPT_NAMES]) {
      const hookPath = path.join(claudeHooksDir, hookName);
      if (!fs.existsSync(hookPath)) continue;
      // A linked script is never read as ours, and never removed through.
      if (leftBecause(plan, rootDir, hookPath, `.claude/hooks/${hookName}`)) {
        kept.push(hookName);
        continue;
      }
      let content = '';
      try { content = fs.readFileSync(hookPath, 'utf8'); } catch { /* unreadable: not ours to delete */ }
      if (!isParadigmHookFile(content)) {
        kept.push(hookName);
        continue;
      }
      if (!dryRun) removeStateFile(hookPath, { root: rootDir });
      removed.push(hookName);
    }
    // Remove hooks dir if empty
    try {
      const remaining = fs.readdirSync(claudeHooksDir);
      if (!dryRun && remaining.length === 0) {
        safeRemoveDir(claudeHooksDir, { root: rootDir, emptyOnly: true });
      }
    } catch {
      // Not critical
    }
  }

  // Remove paradigm hook entries from settings.json
  const settingsPath = path.join(rootDir, '.claude', 'settings.json');
  if (fs.existsSync(settingsPath) && !leftBecause(plan, rootDir, settingsPath, '.claude/settings.json')) {
    try {
      const settings = JSON.parse(fs.readFileSync(settingsPath, 'utf8'));
      const hooks = settings.hooks as Record<string, unknown[]> | undefined;

      if (hooks) {
        let modified = false;

        for (const [key, arr] of Object.entries(hooks)) {
          if (!Array.isArray(arr)) continue;
          // Only commands that run one of our scripts go; a user's own
          // `my-paradigm-lint.sh`, and other commands in the same entry, stay.
          let filtered: unknown[] = arr;
          for (const name of [...CLAUDE_HOOK_SCRIPT_NAMES, ...RETIRED_CLAUDE_HOOK_SCRIPT_NAMES]) {
            if (!kept.includes(name)) filtered = withoutHookCommand(filtered, name);
          }
          if (JSON.stringify(filtered) !== JSON.stringify(arr)) {
            modified = true;
            if (filtered.length === 0) {
              delete hooks[key];
            } else {
              hooks[key] = filtered;
            }
          }
        }

        if (modified) {
          // Remove empty hooks object
          if (Object.keys(hooks).length === 0) {
            delete settings.hooks;
          } else {
            settings.hooks = hooks;
          }
          if (!dryRun) atomicWriteAt(rootDir, settingsPath, JSON.stringify(settings, null, 2) + '\n');
          removed.push('settings.json hooks');
        }
      }
    } catch {
      // Ignore parse errors
    }
  }

  return { cleaned: removed.length > 0, removed, kept };
}

/**
 * Why the hook file or folder at `abs` may not be written, renamed, made
 * executable or removed, or null when it may (#safe-write). Every file this
 * command touches sits in the project a clone brought (`.claude/`, `.cursor/`)
 * or in its git dir, so a symbolic link at the target or at any folder between
 * `base` and it refuses the operation: the target is left, named in the plan
 * and on the terminal, and the command goes on with the others. `base` is the
 * project root, or the hooks folder itself when git keeps it outside the root.
 */
function leftBecause(plan: { refused?: string[] } | undefined, base: string, abs: string, label: string): string | null {
  const rel = relUnder(base, abs);
  const why = rel ? unsafeReason(base, rel) : 'it is not under the folder it belongs in';
  if (!why) return null;
  const line = `${label}: left (${why})`;
  if (plan) {
    plan.refused ??= [];
    if (!plan.refused.includes(line)) plan.refused.push(line);
  }
  console.log(chalk.yellow(`  ${label}: left as is (${why})`));
  return why;
}

/** The folder the link checks start from for a git hooks dir, and how its files are named in reports. */
function gitHookBase(rootDir: string, hooksDir: string): { base: string; label: (name: string) => string } {
  const rel = relUnder(rootDir, hooksDir);
  return rel
    ? { base: rootDir, label: (name) => `${rel.split(path.sep).join('/')}/${name}` }
    : { base: hooksDir, label: (name) => `git hook ${name}` };
}

/**
 * Validate bash syntax of a hook script using `bash -n`.
 * Returns null on success or an error string on failure.
 */
function validateBashSyntax(scriptContent: string, scriptName: string): string | null {
  try {
    // Write to a private temp dir (mkdtemp: fresh, 0700) so no other user can pre-create or swap the file.
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'paradigm-hook-validate-'));
    const tmpPath = path.join(tmpDir, 'hook.sh');
    fs.writeFileSync(tmpPath, scriptContent, { encoding: 'utf8', flag: 'wx' });
    try {
      // No shell. A failed execFileSync puts bash's stderr in err.message, which the catch below reads.
      execFileSync('bash', ['-n', tmpPath], { encoding: 'utf-8', stdio: ['ignore', 'pipe', 'pipe'] });
      return null; // Syntax OK
    } catch (err) {
      // Only a real syntax report blocks. No usable bash (Windows without Git Bash on PATH, or the WSL stub
      // bash.exe with no distro) is "can't validate", like the outer catch.
      const e = err as Error & { stdout?: string };
      const text = `${e.stdout ?? ''}\n${e.message ?? ''}`;
      if (!/syntax error|unexpected (EOF|end of file|token)/i.test(text)) return null;
      return `${scriptName}: bash syntax error — ${e.message?.split('\n')[0] || 'unknown error'}`;
    } finally {
      try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch { /* ignore */ }
    }
  } catch {
    return null; // Can't validate, assume OK
  }
}

/**
 * The git hooks below are standalone files in .git/hooks, so they carry their own
 * copy of paradigm-resolve.sh (RESOLVE_HOOK, the same source the Claude Code and
 * Cursor hooks use): the project's own @a-company/paradigm, then `paradigm` on
 * PATH. Never `npx paradigm`: without a TTY npx installs and runs whatever the
 * public registry calls "paradigm", an unrelated package.
 */
const GIT_HOOK_RESOLVE = `# --- paradigm CLI lookup (paradigm-resolve.sh) ---
${RESOLVE_HOOK.replace(/^#!.*\n/, '')}
# The repository root: git runs these hooks there; the lookup is pinned to it.
_PM_GIT_ROOT=$(git rev-parse --show-toplevel 2>/dev/null || pwd)
`;

/** PostToolUse matcher for the touched-files ledger (paradigm-postwrite.sh). */
export const POSTWRITE_MATCHER = 'Write|Edit|MultiEdit|NotebookEdit';

/** PreToolUse matcher for the team gate (first source edit): the same tool set as the postwrite hook. */
export const TEAM_GATE_MATCHER = POSTWRITE_MATCHER;

/**
 * PostToolUse matcher for the team gate's shell channel: a source file written
 * by a Bash command gets its ledger slice after the fact. The same script as
 * the PreToolUse entry; it tells the two apart by the input's tool_name.
 */
export const TEAM_GATE_BASH_MATCHER = 'Bash';

/**
 * PreToolUse matcher for the team gate's read channel (9.0): the first Read of
 * a source file delivers its brief from the compiled index. The entry passes
 * the argument `read`, so the script knows its channel before it reads stdin.
 */
export const TEAM_GATE_READ_MATCHER = 'Read';
/** PreToolUse matcher for the team gate's start channel (9.0): a subagent's start brief. The entry passes the argument `start`. */
export const TEAM_GATE_START_MATCHER = 'Agent|Task';
/** The arguments that tell the script's channels apart. */
export const TEAM_GATE_READ_ARG = 'read';
export const TEAM_GATE_START_ARG = 'start';
/** The argument of the SubagentStart entry (9.0, #note-index): an agent type's notes whose medium or work situation matches. */
export const TEAM_GATE_NOTES_ARG = 'notes';

/** The line every 8.5+ team gate carries; a Paradigm team gate without it predates the ledger push. */
const TEAM_GATE_V2_MARK = '# paradigm-hooks: team-gate v2';
/** The line a team gate with the shell channel carries. */
const TEAM_GATE_BASH_MARK = '# paradigm-hooks: bash-channel v1';
/** The line the PreToolUse Bash script carries once it records the shell channel's baseline (before that it was a no-op). */
const BASH_BASELINE_MARK = '# paradigm-hooks: bash-baseline v1';
/** The line a team gate with the read and start channels carries (9.0). */
const TEAM_GATE_READ_MARK = '# paradigm-hooks: read-channel v1';
/** The line a team gate that delivers notes carries (9.0). */
const TEAM_GATE_NOTES_MARK = '# paradigm-hooks: notes-channel v1';

/** Whether a `SubagentStart` hook list runs the team gate's notes channel. */
function hasNotesEntry(entries: unknown): boolean {
  return Array.isArray(entries) && entries.some((h) => /paradigm-team-gate\.sh\\?"? notes\b/.test(JSON.stringify(h)));
}

/** The team gate entry of a settings hook list that runs a given channel: `read`, `start`, or the bare command (edit and bash). */
function teamGateEntry<T extends { hooks?: unknown }>(entries: T[], channel: 'edit' | 'read' | 'start'): T | undefined {
  return entries.find((h) => {
    const text = JSON.stringify(h);
    if (!text.includes('paradigm-team-gate.sh')) return false;
    const isRead = /paradigm-team-gate\.sh\\?"? read\b/.test(text);
    const isStart = /paradigm-team-gate\.sh\\?"? start\b/.test(text);
    return channel === 'read' ? isRead : channel === 'start' ? isStart : !isRead && !isStart;
  });
}

/** A script `paradigm hooks install` wrote for Claude Code (all of them open with this header). */
function isParadigmClaudeHook(content: string): boolean {
  return /^#!\/bin\/sh\r?\n# Paradigm Claude Code /.test(content);
}

/** A script `paradigm hooks install` wrote for Cursor (all of them open with this header). */
function isParadigmCursorHook(content: string): boolean {
  return /^#!\/bin\/(ba)?sh\r?\n# (Paradigm Cursor |Legacy afterFileEdit hook — replaced by paradigm-posttooluse\.sh)/.test(content);
}

/** PreToolUse matcher for the receipt hook in auto mode: the tool a subagent hands its report back with. */
export const RECEIPT_HANDBACK_MATCHER = 'SubagentHandback';

/**
 * Hook scripts earlier versions installed and 9.0 removed: the navigate
 * reminder (it printed to stderr at exit 0, which no model reads, and its
 * marker was never cleared) and the prompt gate (a no-op since 8.5.0).
 * `paradigm hooks install` deletes a copy that carries a Paradigm header and
 * drops the settings entries that run them; the plugin cleanup does the same.
 */
export const RETIRED_CLAUDE_HOOK_SCRIPT_NAMES = ['paradigm-navigate-remind.sh', 'paradigm-prompt-gate.sh'] as const;

/** Every file `paradigm hooks install` writes into `.claude/hooks/`: the three sourced libraries, then the hook scripts. */
export const CLAUDE_HOOK_SCRIPT_NAMES = ['paradigm-common.sh', 'paradigm-resolve.sh', 'paradigm-hook-monitor.sh', 'paradigm-stop.sh', 'paradigm-precommit.sh', 'paradigm-postwrite.sh', 'paradigm-team-gate.sh', 'paradigm-skill-used.sh', 'paradigm-delegation.sh', 'paradigm-subagent-stop.sh', 'paradigm-session-start.sh', 'paradigm-taskstop.sh'] as const;

/** A hook script or one of the sourced libraries (paradigm-common.sh, paradigm-resolve.sh, the hook monitor), by its header. */
function isParadigmHookFile(content: string): boolean {
  return isParadigmClaudeHook(content)
    || /^#![^\n]*\r?\n# (paradigm-(common|resolve)\.sh\b|Paradigm hook self-monitoring)/.test(content);
}

/** True when `text` (a command, or the JSON of one) runs the file `scriptName`, not a file whose name merely ends with it. */
export function namesHookScript(text: string, scriptName: string): boolean {
  const escaped = scriptName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`(?:^|[\\\\/\\s"'=])${escaped}(?![\\w.-])`).test(text);
}

type SettingsHookEntry = { matcher?: unknown; hooks?: unknown };

/**
 * Remove every command that runs `scriptName` from a settings hook list. An
 * entry that also runs other commands keeps them; an entry left with no
 * command is dropped. Entries that never named the script are returned as
 * they are.
 */
export function withoutHookCommand(entries: unknown[], scriptName: string): unknown[] {
  const out: unknown[] = [];
  for (const entry of entries) {
    const e = entry as SettingsHookEntry | null;
    if (!e || typeof e !== 'object' || !namesHookScript(JSON.stringify(e), scriptName)) {
      out.push(entry);
      continue;
    }
    if (!Array.isArray(e.hooks)) continue; // an odd shape whose only content names the script
    const kept = e.hooks.filter((h) => !namesHookScript(JSON.stringify(h), scriptName));
    if (kept.length > 0) out.push({ ...e, hooks: kept });
  }
  return out;
}

export interface ClaudeHookMigrationState {
  /** `.claude/settings.json` still has a UserPromptSubmit entry running the retired prompt gate. */
  promptGateInSettings: boolean;
  /** `.claude/settings.json` still has a PreToolUse entry running the navigate reminder, removed in 9.0. */
  navigateReminderInSettings: boolean;
  /** `.claude/hooks/paradigm-team-gate.sh` is a Paradigm script from before 8.5.0. */
  teamGateOutdated: boolean;
  /** The team gate's settings entry has a matcher other than TEAM_GATE_MATCHER. */
  teamGateMatcherOutdated: boolean;
  /** `.claude/hooks/paradigm-team-gate.sh` exists and Paradigm did not write it: the installer leaves it, so the ledger push never runs. */
  teamGateForeign: boolean;
  /**
   * A project-level install whose ledger push does not cover source files
   * written through Bash: settings has the team gate but no PostToolUse `Bash`
   * entry running it, or the installed team gate or PreToolUse Bash script is
   * a Paradigm script without the shell channel.
   */
  bashChannelMissing: boolean;
  /**
   * A project-level install from before 9.0: settings has the team gate but no
   * PreToolUse `Read` entry (or no `Agent|Task` entry) running it, or the
   * installed team gate is a Paradigm script without the read channel. Briefs
   * then arrive only at or after the first write.
   */
  readChannelMissing: boolean;
  /**
   * A project-level install that delivers no notes (9.0): settings has the
   * team gate but no `SubagentStart` entry running it with `notes`, or the
   * installed team gate is a Paradigm script without the notes channel.
   */
  notesChannelMissing: boolean;
}

/**
 * What a pre-8.5 project-level Claude Code install still needs (shared with
 * doctor). `paradigm hooks install` fixes all of them but a foreign team gate
 * (that one needs --force). Read-only.
 */
export function claudeHookMigrationState(rootDir: string): ClaudeHookMigrationState {
  const state: ClaudeHookMigrationState = { promptGateInSettings: false, navigateReminderInSettings: false, teamGateOutdated: false, teamGateMatcherOutdated: false, teamGateForeign: false, bashChannelMissing: false, readChannelMissing: false, notesChannelMissing: false };
  // settings.json only: it is the file the installer writes, so everything
  // reported here is something `paradigm hooks install` can fix.
  try {
    const settings = JSON.parse(fs.readFileSync(path.join(rootDir, '.claude', 'settings.json'), 'utf8')) as { hooks?: Record<string, unknown> };
    const hooks = settings.hooks ?? {};
    if (JSON.stringify(hooks.UserPromptSubmit ?? []).includes('paradigm-prompt-gate.sh')) state.promptGateInSettings = true;
    if (JSON.stringify(hooks.PreToolUse ?? []).includes('paradigm-navigate-remind.sh')) state.navigateReminderInSettings = true;
    const pre = Array.isArray(hooks.PreToolUse) ? (hooks.PreToolUse as SettingsHookEntry[]) : [];
    const gate = teamGateEntry(pre, 'edit');
    if (gate && gate.matcher !== TEAM_GATE_MATCHER) state.teamGateMatcherOutdated = true;
    const read = teamGateEntry(pre, 'read');
    const start = teamGateEntry(pre, 'start');
    if (gate && (!read || read.matcher !== TEAM_GATE_READ_MATCHER || !start || start.matcher !== TEAM_GATE_START_MATCHER)) state.readChannelMissing = true;
    if (gate && !hasNotesEntry(hooks.SubagentStart)) state.notesChannelMissing = true;
    const post = Array.isArray(hooks.PostToolUse) ? (hooks.PostToolUse as SettingsHookEntry[]) : [];
    const bash = post.find((h) => JSON.stringify(h).includes('paradigm-team-gate.sh'));
    if (gate && (!bash || bash.matcher !== TEAM_GATE_BASH_MATCHER)) state.bashChannelMissing = true;
  } catch {
    // absent or unreadable: nothing to report
  }
  try {
    const script = fs.readFileSync(path.join(rootDir, '.claude', 'hooks', 'paradigm-team-gate.sh'), 'utf8');
    if (!isParadigmClaudeHook(script)) state.teamGateForeign = true;
    else if (!script.includes(TEAM_GATE_V2_MARK)) state.teamGateOutdated = true;
    else if (!script.includes(TEAM_GATE_BASH_MARK)) state.bashChannelMissing = true;
    if (isParadigmClaudeHook(script) && !script.includes(TEAM_GATE_READ_MARK)) state.readChannelMissing = true;
    if (isParadigmClaudeHook(script) && !script.includes(TEAM_GATE_NOTES_MARK)) state.notesChannelMissing = true;
  } catch {
    // not installed at project level
  }
  try {
    // Only when the team gate is installed here: the baseline script alone means nothing.
    if (fs.existsSync(path.join(rootDir, '.claude', 'hooks', 'paradigm-team-gate.sh'))) {
      const pre = fs.readFileSync(path.join(rootDir, '.claude', 'hooks', 'paradigm-precommit.sh'), 'utf8');
      if (isParadigmClaudeHook(pre) && !pre.includes(BASH_BASELINE_MARK)) state.bashChannelMissing = true;
    }
  } catch {
    // no PreToolUse Bash script: the PostToolUse hook takes its own baseline one command late
  }
  return state;
}

const POST_COMMIT_HOOK = `#!/bin/sh
# Paradigm post-commit hook - delegates commit symbols to linked external items
# Installed by: paradigm hooks install
# paradigm-hook-version: 4   (v2 adds the provider-agnostic sync-commit delegate;
#                             v3 resolves the CLI like the other hooks, no npx;
#                             v4 writes no history: it is derived from git on read,
#                             so the tree stays clean after a commit)

${GIT_HOOK_RESOLVE}
COMMIT_HASH=$(git rev-parse HEAD)
COMMIT_MSG=$(git log -1 --pretty=%B)

# Symbols from every Symbols: trailer (a squash merge body can carry several)
MSG_SYMBOLS=$(printf '%s\\n' "$COMMIT_MSG" | grep -E '^Symbols:' | sed 's/^Symbols://' | tr -d ' ' | tr '\\n' ',' | sed 's/,,*/,/g; s/^,//; s/,$//')

# Provider-agnostic sync delegate (Phase 2b). A touched symbol drops a comment
# on any linked external item. ENTIRELY best-effort: redirected + '|| true' so a
# commit is NEVER slowed-to-notice or blocked. The hook NEVER names a provider —
# sync-commit resolves it abstractly from the task's external_ref via the registry.
if [ -n "$MSG_SYMBOLS" ]; then
  if _pm_resolve_paradigm "$_PM_GIT_ROOT"; then
    $PARADIGM_BIN task sync-commit --hash "$COMMIT_HASH" --symbols "$MSG_SYMBOLS" >/dev/null 2>&1 || true
  fi
fi
`;

/**
 * v4: a no-op. The pre-v4 hook ran `paradigm history reindex`, rewriting the
 * tracked history/index.yaml before every push; the index is now generated
 * and git-ignored. Kept as a versioned stub so an outdated pre-push is still
 * detected and upgraded by `paradigm hooks install`.
 */
const PRE_PUSH_HOOK = `#!/bin/sh
# Paradigm pre-push hook - no-op (history is derived from git on read)
# Installed by: paradigm hooks install
# paradigm-hook-version: 4   (v4 no longer reindexes history: index.yaml is generated and git-ignored)
# Ends without \`exit\`: a block another tool appends later (Warpline's mirror push) still runs.
:
`;

export const PRE_COMMIT_HOOK = `#!/bin/sh
# Paradigm pre-commit hook - scoped learning guard (#learning-commit-guard)
# Installed by: paradigm hooks install
# paradigm-hook-version: 4
# Refuses a commit whose staged learning-store data carries a home: user/machine
# row, a machine path, or (learning.visibility public, the default) a
# human-taught entry whose home was only inferred. Escape (logged):
#   PARADIGM_OVERRIDE=learning-guard git commit ...
# Fails open when the CLI cannot be found.

${GIT_HOOK_RESOLVE}
# Blocks ONLY on exit 1 with the refusal line; any other failure (a crash, a
# YAML error, an older CLI without the command) lets the commit through.
if _pm_resolve_paradigm "$_PM_GIT_ROOT"; then
  _pm_lg_out=$($PARADIGM_BIN internal learning-guard --staged 2>&1)
  _pm_lg_rc=$?
  if [ "$_pm_lg_rc" -eq 1 ] && printf '%s\\n' "$_pm_lg_out" | grep -q '^\\[paradigm\\] commit refused'; then
    printf '%s\\n' "$_pm_lg_out" >&2
    exit 1
  fi
  [ "$_pm_lg_rc" -eq 0 ] || printf '[paradigm] learning guard did not run cleanly (exit %s); commit allowed\\n' "$_pm_lg_rc" >&2
fi
# Ends without \`exit\` so a block another tool appends later still runs.
:
`;

/**
 * Write one git hook. Without --force an existing hook is kept, except a
 * Paradigm-owned one (its own header) that is outdated (below
 * GIT_HOOK_VERSION, or still calling `npx paradigm`): that one is upgraded in
 * place and the old file kept beside it as <name>.paradigm-v<N>.bak, so any
 * local edits survive. A hook Paradigm did not write is never touched.
 */
function installGitHook(
  hooksDir: string,
  name: GitHookName,
  body: string,
  opts: { force?: boolean; dryRun?: boolean; backupDir?: string; plan?: HookInstallPlan; rootDir?: string },
  installed: string[],
): void {
  const hookPath = path.join(hooksDir, name);
  // Checked before the hook is read: a linked hook file (or hooks folder) is left, in a dry run too.
  const at = gitHookBase(opts.rootDir ?? hooksDir, hooksDir);
  if (leftBecause(opts.plan, at.base, hookPath, at.label(name))) return;
  const content = fs.existsSync(hookPath) ? fs.readFileSync(hookPath, 'utf8') : null;
  const state = gitHookState(content, name);
  const upgrade = !opts.force && state === 'outdated' && content !== null;
  const from = content !== null ? gitHookVersion(content) : 0;

  if (opts.dryRun) {
    const action = state === 'absent' || opts.force
      ? 'install'
      : upgrade ? `upgrade (v${from} → v${GIT_HOOK_VERSION})` : 'skip (exists)';
    console.log(chalk.gray(`  ${name}: ${action} → ${hookPath}`));
    // --force over an identical hook rewrites the same bytes: not a change.
    if (action !== 'skip (exists)' && !(opts.force && content === body)) opts.plan?.changed.push(`git hook ${name}`);
    return;
  }
  if (state !== 'absent' && !opts.force && !upgrade) {
    if (state === 'current') {
      console.log(chalk.gray(`${name} hook already installed by paradigm`));
    } else if (content !== null && content.includes('paradigm')) {
      console.log(chalk.yellow(`${name} hook exists but was not written by \`paradigm hooks install\`; left as is. Use --force to overwrite.`));
    } else {
      console.log(chalk.yellow(`${name} hook exists. Use --force to overwrite.`));
    }
    return;
  }
  // Blocks another tool appended (Warpline's `# >>> warpline auto-seal >>>`)
  // survive the rewrite byte for byte, in the layout that tool writes
  // (body, blank line, block), so its own install still finds and refreshes it.
  // A body ending in `exit 0` gets them before that line, where they still run.
  let out = body;
  let kept = 0;
  for (const block of content !== null ? foreignManagedBlocks(content) : []) {
    if (out.includes(block)) continue;
    const exitAt = out.search(/\nexit 0\s*$/);
    out = exitAt >= 0
      ? `${out.slice(0, exitAt).replace(/\n+$/, '\n')}\n${block}\n${out.slice(exitAt)}`
      : `${out.replace(/\n+$/, '\n')}\n${block}\n`;
    kept++;
  }
  let backup: string | null = null;
  if (upgrade && content !== null) {
    backup = `${name}.paradigm-v${from}.bak`;
  } else if (content !== null && content !== out) {
    // --force over a hook that differs (Paradigm's or not): never lose it.
    backup = `${name}.paradigm-prev-${Date.now()}.bak`;
  }
  // Backups live in the git dir (never the work tree, where core.hooksPath may point).
  const backupDir = opts.backupDir ?? hooksDir;
  if (backup && content !== null) {
    const backupAt = gitHookBase(opts.rootDir ?? backupDir, backupDir);
    if (leftBecause(opts.plan, backupAt.base, path.join(backupDir, backup), `${at.label(name)} (its backup ${backup})`)) return;
    atomicWriteAt(backupAt.base, path.join(backupDir, backup), content);
    if (backupDir !== hooksDir) backup = path.join(path.relative(hooksDir, backupDir), backup);
  }
  // A temp file made 0755 beside the hook, then a rename: the mode is never set on a final path.
  atomicWriteAt(at.base, hookPath, out, { mode: 0o755 });
  if (content !== out) opts.plan?.changed.push(`git hook ${name}`);
  const keptNote = kept > 0 ? `; kept ${kept} block(s) other tools manage` : '';
  installed.push(upgrade
    ? `${name} (upgraded from v${from}; previous kept as ${backup}${keptNote})`
    : `${name}${backup ? ` (previous kept as ${backup})` : ''}${keptNote ? ` (${keptNote.slice(2)})` : ''}`);
}

function readGitHookAt(hooksDir: string, name: GitHookName): string | null {
  try {
    return fs.readFileSync(path.join(hooksDir, name), 'utf8');
  } catch {
    return null;
  }
}

/**
 * paradigm hooks install
 */
/**
 * HookInstallPlan: what an install changed, or (dry run) would change.
 * `paradigm migrate` passes one so its hooks step can say whether anything is
 * out of date and list it; entries are paths relative to the project root, or
 * `git hook <name>` (the git hooks dir is outside the work tree).
 */
export interface HookInstallPlan {
  changed: string[];
  /**
   * Targets left alone because the path is, or is reached through, a symbolic
   * link: `<path>: left (<reason>)`, one line each. Filled in a dry run too.
   * The install goes on with the other targets.
   */
  refused?: string[];
}

export async function hooksInstallCommand(options: {
  force?: boolean;
  postCommit?: boolean;
  prePush?: boolean;
  claudeCode?: boolean;
  cursor?: boolean;
  /** The three git hooks, and no editor hooks unless claudeCode / cursor are also set. */
  git?: boolean;
  dryRun?: boolean;
  /**
   * Refresh (what `paradigm migrate` asks for): every Claude Code or Cursor
   * hook script that Paradigm wrote and that differs from the current one is
   * rewritten, the old copy kept beside it as <name>.bak. A file someone else
   * wrote under one of these names is left alone. Without it only the scripts
   * marked `upgrade` (Claude Code) are refreshed, and an existing Cursor
   * script is left as is unless --force.
   */
  upgrade?: boolean;
  plan?: HookInstallPlan;
  /** Where a rewritten Claude Code or Cursor hook's old copy goes: migrate's run folder; else `.paradigm/hooks-backup/<stamp>/`. */
  backupDir?: string;
} = {}): Promise<void> {
  const rootDir = process.cwd();
  const dryRun = options.dryRun || false;
  const plan = options.plan;

  if (dryRun) {
    console.log(chalk.cyan('\n  [dry-run] Showing what would be installed:\n'));
  }

  const onlyClaudeCode = options.claudeCode && !options.postCommit && !options.prePush && !options.cursor && !options.git;
  const onlyCursor = options.cursor && !options.postCommit && !options.prePush && !options.claudeCode && !options.git;

  // Validate hook script syntax before installation
  if (!dryRun) {
    const scriptsToValidate = [
      { name: 'post-commit', content: POST_COMMIT_HOOK },
      { name: 'pre-push', content: PRE_PUSH_HOOK },
      { name: 'pre-commit', content: PRE_COMMIT_HOOK },
      { name: 'paradigm-common', content: COMMON_HOOK },
      { name: 'paradigm-resolve', content: RESOLVE_HOOK },
      { name: 'paradigm-hook-monitor', content: HOOK_MONITOR },
      { name: 'claude-code-stop', content: CLAUDE_CODE_STOP_HOOK },
      { name: 'claude-code-precommit', content: CLAUDE_CODE_PRECOMMIT_HOOK },
      { name: 'claude-code-postwrite', content: CLAUDE_CODE_POSTWRITE_HOOK },
      { name: 'claude-code-team-gate', content: CLAUDE_CODE_TEAM_GATE_HOOK },
      { name: 'claude-code-skill-used', content: CLAUDE_CODE_SKILL_USED_HOOK },
      { name: 'claude-code-delegation', content: CLAUDE_CODE_DELEGATION_HOOK },
      { name: 'claude-code-subagent-stop', content: CLAUDE_CODE_SUBAGENT_STOP_HOOK },
      { name: 'claude-code-taskstop', content: CLAUDE_CODE_TASKSTOP_HOOK },
      { name: 'claude-code-session-start', content: CLAUDE_CODE_SESSION_START_HOOK },
      { name: 'cursor-session-start', content: CURSOR_SESSION_START_HOOK },
      { name: 'cursor-stop', content: CURSOR_STOP_HOOK },
      { name: 'cursor-precommit', content: CURSOR_PRECOMMIT_HOOK },
      { name: 'cursor-postwrite', content: CURSOR_POSTWRITE_HOOK },
      { name: 'cursor-pretooluse', content: CURSOR_PRETOOLUSE_HOOK },
      { name: 'cursor-posttooluse', content: CURSOR_POSTTOOLUSE_HOOK },
    ];

    for (const script of scriptsToValidate) {
      const err = validateBashSyntax(script.content, script.name);
      if (err) {
        console.log(chalk.red(`Hook syntax error: ${err}`));
        console.log(chalk.gray('Aborting installation. Fix the hook script and try again.'));
        return;
      }
    }
  }

  // Check plugin version compatibility
  const compat = checkPluginVersionCompatibility(rootDir);
  if (!compat.compatible) {
    console.log(chalk.yellow(`\n⚠  ${compat.message}`));
    console.log(chalk.gray('  Hook installation will continue, but behavior may differ from plugin expectations.\n'));
  }

  // Install git hooks (unless --claude-code or --cursor was the only flag)
  if (!onlyClaudeCode && !onlyCursor) {
    // Check if we're in a git repo
    // Where git really runs hooks from (core.hooksPath, linked worktrees).
    const hooksDir = gitHooksDir(rootDir);
    if (!hooksDir) {
      console.log(chalk.red('Not a git repository.'));
      return;
    }
    // A hooks folder that is neither in the project nor in its git folder (a core.hooksPath naming some other
    // folder): nothing is written there, with or without --force. It is named, and the run goes on.
    const outside = gitHooksDirOutside(rootDir, hooksDir);
    if (outside) {
      const line = `git hooks: left (${outside})`;
      if (plan) {
        plan.refused ??= [];
        if (!plan.refused.includes(line)) plan.refused.push(line);
      }
      console.log(chalk.yellow(`  git hooks: left as is (${outside}). Git hooks not written.`));
    }
    // core.hooksPath into the work tree (.githooks, .husky): committed, shared files.
    const workTreeBlocked = outside !== null || (!options.force && hooksDirInWorkTree(rootDir, hooksDir));
    if (workTreeBlocked && !outside) {
      console.log(chalk.yellow(`Git hooks dir ${hooksDir} is inside the work tree (core.hooksPath); its files are shared. Git hooks not written; re-run with --force to install into it.`));
    }
    const backupDir = outside ? hooksDir : gitHookBackupDir(rootDir, hooksDir);

    const installAllGit = !workTreeBlocked && (options.git || (!options.postCommit && !options.prePush && !options.claudeCode));
    const installed: string[] = [];

    if (!workTreeBlocked && (installAllGit || options.postCommit)) {
      installGitHook(hooksDir, 'post-commit', POST_COMMIT_HOOK, { force: options.force, dryRun, backupDir, plan, rootDir }, installed);
    }
    if (!workTreeBlocked && (installAllGit || options.prePush)) {
      installGitHook(hooksDir, 'pre-push', PRE_PUSH_HOOK, { force: options.force, dryRun, backupDir, plan, rootDir }, installed);
    }
    if (installAllGit) {
      installGitHook(hooksDir, 'pre-commit', PRE_COMMIT_HOOK, { force: options.force, dryRun, backupDir, plan, rootDir }, installed);
    }

    if (!dryRun && installed.length > 0) {
      console.log(chalk.green(`Git hooks installed: ${installed.join(', ')}`));
    }

    // Commit history needs no hook: it is derived from git on read. The
    // tracked index.yaml and the log.jsonl merge driver come from `paradigm sync`.
    if (!dryRun && fs.existsSync(path.join(rootDir, '.paradigm'))) {
      try {
        const tracked = gitRead(['--no-optional-locks', 'ls-files', '--', '.paradigm/history/index.yaml'], {
          cwd: rootDir, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'],
        }).trim();
        if (tracked) {
          console.log(chalk.yellow('.paradigm/history/index.yaml is still tracked: run `paradigm sync` and commit the removal so commits leave the tree clean.'));
        }
      } catch { /* not a work tree: nothing to advise */ }
    }
  }

  // Install Claude Code hooks (when --claude-code flag or no specific flags)
  const installAll = !options.postCommit && !options.prePush && !options.claudeCode && !options.cursor && !options.git;
  if (installAll || options.claudeCode) {
    if (dryRun) {
      console.log(chalk.gray('  Claude Code hooks: would install paradigm-stop.sh, paradigm-precommit.sh, paradigm-postwrite.sh, paradigm-team-gate.sh'));
      console.log(chalk.gray(`  → ${path.join(rootDir, '.claude', 'hooks')}/`));
      console.log(chalk.gray('  → Update .claude/settings.json with hook configuration'));
      // With a plan the installer itself runs, writing nothing, so the list is exact.
      if (plan) await installClaudeCodeHooks(rootDir, options.force, { dryRun: true, plan, upgrade: options.upgrade, backupDir: options.backupDir });
    } else {
      await installClaudeCodeHooks(rootDir, options.force, { plan, upgrade: options.upgrade, backupDir: options.backupDir });
    }
  }

  // Install Cursor hooks (when --cursor flag or no specific flags)
  if (installAll || options.cursor) {
    if (dryRun) {
      console.log(chalk.gray('  Cursor hooks: would install paradigm-session-start.sh, paradigm-stop.sh, paradigm-precommit.sh, paradigm-postwrite.sh, paradigm-pretooluse.sh, paradigm-posttooluse.sh'));
      console.log(chalk.gray(`  → ${path.join(rootDir, '.cursor', 'hooks')}/`));
      console.log(chalk.gray('  → Update .cursor/hooks.json'));
      if (plan) await installCursorHooks(rootDir, options.force, { dryRun: true, plan, upgrade: options.upgrade, backupDir: options.backupDir });
    } else {
      await installCursorHooks(rootDir, options.force, { plan, upgrade: options.upgrade, backupDir: options.backupDir });
    }
  }

  if (dryRun) {
    console.log(chalk.cyan('\n  [dry-run] No changes made.\n'));
  }
}

/**
 * Install Claude Code hooks (.claude/hooks/ scripts + settings.json)
 *
 * When the Paradigm plugin is active, project-level hooks are unnecessary —
 * the plugin's hooks.json delivers hooks via ${CLAUDE_PLUGIN_ROOT}/scripts/
 * which always resolves to the latest cached version. In that case, we skip
 * installation and clean up any existing stale project hooks.
 */
interface EditorHookRun { dryRun?: boolean; plan?: HookInstallPlan; upgrade?: boolean; backupDir?: string }

/**
 * Where the old copy of a rewritten Claude Code or Cursor hook goes: the backup folder the caller gave (migrate's run folder),
 * else `.paradigm/hooks-backup/<stamp>/`. Never beside the hook, so a repository does not collect `.bak` files next to
 * Paradigm's own scripts (#hooks-backup).
 */
function editorHookBackupRoot(rootDir: string, given?: string): string {
  return given ?? path.join(rootDir, '.paradigm', 'hooks-backup', new Date().toISOString().replace(/[:.]/g, '-'));
}

/** The backup of `file` (under `rootDir`): the same path under the backup folder, with `.bak` added. */
function editorHookBackupPath(rootDir: string, backupRoot: string, file: string): string {
  return path.join(backupRoot, path.relative(rootDir, file)) + '.bak';
}

/** A default backup folder ignores itself, as the migrate backup folder does. Written once, with the first backup. */
function ensureHookBackupIgnored(rootDir: string): void {
  const ignore = path.join(rootDir, '.paradigm', 'hooks-backup', '.gitignore');
  if (!fs.existsSync(ignore)) atomicWriteAt(rootDir, ignore, '*\n');
}

/**
 * A `paradigm-*.sh.bak` an earlier install left beside Paradigm's own scripts moves to the backup folder: the next install
 * does it. A dry run lists it as a change and moves nothing.
 */
function moveLeftoverEditorBackups(rootDir: string, hooksDir: string, backupRoot: string, run: EditorHookRun): void {
  let names: string[] = [];
  try { names = fs.readdirSync(hooksDir).filter((n) => /^paradigm-.*\.sh\.bak$/.test(n)).sort(); } catch { return; }
  for (const name of names) {
    const from = path.join(hooksDir, name);
    const rel = path.relative(rootDir, from).split(path.sep).join('/');
    const to = path.join(backupRoot, path.relative(rootDir, from));
    if (leftBecause(run.plan, rootDir, from, rel)) continue;
    if (leftBecause(run.plan, rootDir, to, `${rel} (its backup)`)) continue;
    if (run.plan && !run.plan.changed.includes(`${rel} (moved to the backup folder)`)) run.plan.changed.push(`${rel} (moved to the backup folder)`);
    if (run.dryRun) continue;
    if (!run.backupDir) ensureHookBackupIgnored(rootDir);
    safeMkdirAt(path.dirname(to), { root: rootDir });
    safeRename(from, to, { root: rootDir });
  }
}

async function installClaudeCodeHooks(rootDir: string, force?: boolean, run: EditorHookRun = {}): Promise<void> {
  const dry = run.dryRun === true;
  const changed = (rel: string): void => { if (run.plan && !run.plan.changed.includes(rel)) run.plan.changed.push(rel); };
  // Check if the plugin is handling hooks
  const plugin = isParadigmPluginActive(rootDir);

  if (plugin.active) {
    console.log(chalk.cyan(`  Paradigm plugin v${plugin.cacheVersion} is active — hooks are managed by the plugin.`));

    // Clean up any stale project-level hooks that would shadow the plugin
    const { cleaned, removed, kept } = cleanupProjectClaudeCodeHooks(rootDir, dry, run.plan);
    for (const r of removed) changed(r === 'settings.json hooks' ? '.claude/settings.json' : `.claude/hooks/${r}`);
    if (cleaned) {
      console.log(chalk.green(`  Cleaned up stale project hooks: ${removed.join(', ')}`));
    } else {
      console.log(chalk.gray('  No stale project hooks to clean up.'));
    }
    if (kept.length > 0) {
      console.log(chalk.yellow(`  Left in place (not Paradigm scripts, and their settings entries): ${kept.join(', ')}`));
    }

    console.log(chalk.gray('  Plugin hooks auto-update with each session — no manual install needed.'));
    return;
  }

  // No plugin — install project-level hooks as before.
  // Read .claude/settings.json FIRST, before anything is written. A file that
  // exists and does not parse to an object stops the install: rewriting it
  // from scratch would replace the user's permissions and env with hooks only.
  const settingsPath = path.join(rootDir, '.claude', 'settings.json');
  let settings: Record<string, unknown> = {};
  if (fs.existsSync(settingsPath)) {
    let problem = '';
    try {
      const parsed: unknown = JSON.parse(fs.readFileSync(settingsPath, 'utf8'));
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) settings = parsed as Record<string, unknown>;
      else problem = 'it is not a JSON object';
      const h = settings.hooks;
      if (!problem && h !== undefined && (h === null || typeof h !== 'object' || Array.isArray(h))) problem = 'its "hooks" value is not an object';
    } catch (e) {
      problem = (e as Error)?.message ?? 'it is not valid JSON';
    }
    if (problem) {
      printError(`Claude Code hooks not installed: ${settingsPath} could not be read (${problem}).`);
      dim('Nothing was written. Fix the file (a trailing comma is the usual cause), then run `paradigm hooks install` again.');
      process.exitCode = 1;
      return;
    }
  }

  const claudeHooksDir = path.join(rootDir, '.claude', 'hooks');
  // The scripts and the settings entries that run them go together: when either place is, or sits behind, a
  // symbolic link, both are left (named in the plan) and nothing of this surface is written.
  const hooksLeft = leftBecause(run.plan, rootDir, claudeHooksDir, '.claude/hooks');
  const settingsLeft = leftBecause(run.plan, rootDir, path.join(rootDir, '.claude', 'settings.json'), '.claude/settings.json');
  if (hooksLeft || settingsLeft) return;
  const backupRoot = editorHookBackupRoot(rootDir, run.backupDir);
  moveLeftoverEditorBackups(rootDir, claudeHooksDir, backupRoot, run);

  const installed: string[] = [];
  const backedUp: string[] = [];
  /** Write one file into .claude/hooks/. An existing copy that differs is kept beside it as <name>.bak first. */
  const writeHookFile = (name: string, content: string): void => {
    const dest = path.join(claudeHooksDir, name);
    if (leftBecause(run.plan, rootDir, dest, `.claude/hooks/${name}`)) return;
    let previous: string | null = null;
    try { previous = fs.readFileSync(dest, 'utf8'); } catch { /* absent */ }
    if (previous !== content) changed(`.claude/hooks/${name}`);
    if (dry) return;
    if (previous !== null && previous !== content) {
      const bak = editorHookBackupPath(rootDir, backupRoot, dest);
      if (leftBecause(run.plan, rootDir, bak, path.relative(rootDir, bak).split(path.sep).join('/'))) return;
      if (!run.backupDir) ensureHookBackupIgnored(rootDir);
      atomicWriteAt(rootDir, bak, previous);
      backedUp.push(`${name}.bak`);
    }
    // A temp file made 0755 beside the script, then a rename: the mode is never set on a final path.
    atomicWriteAt(rootDir, dest, content, { mode: 0o755 });
  };

  // Always write the shared compliance library alongside hook scripts
  writeHookFile('paradigm-common.sh', COMMON_HOOK);

  // CLI resolution shared by paradigm-common.sh and the pre-commit hook
  writeHookFile('paradigm-resolve.sh', RESOLVE_HOOK);

  // Hook self-monitoring library (#hook-monitor), sourced by every hook script
  writeHookFile('paradigm-hook-monitor.sh', HOOK_MONITOR);

  // `upgrade`: 8.5.0 changed what these scripts do (the team gate pushes the
  // ledger slice on stdout, the delegation row
  // carries the session the team gate's row is joined on, the PreToolUse Bash
  // script records the shell channel's baseline), so an existing copy
  // that Paradigm wrote and that differs is rewritten in place without --force.
  // A file someone else wrote under the same name is left alone.
  const hookScripts: Array<{ name: string; content: string; upgrade?: boolean }> = [
    { name: 'paradigm-stop.sh', content: CLAUDE_CODE_STOP_HOOK },
    { name: 'paradigm-precommit.sh', content: CLAUDE_CODE_PRECOMMIT_HOOK, upgrade: true },
    { name: 'paradigm-postwrite.sh', content: CLAUDE_CODE_POSTWRITE_HOOK },
    { name: 'paradigm-team-gate.sh', content: CLAUDE_CODE_TEAM_GATE_HOOK, upgrade: true },
    { name: 'paradigm-skill-used.sh', content: CLAUDE_CODE_SKILL_USED_HOOK },
    { name: 'paradigm-delegation.sh', content: CLAUDE_CODE_DELEGATION_HOOK, upgrade: true },
    // 9.0: the delegation hook credits on a parsed receipt, and this script is what ingests it
    { name: 'paradigm-subagent-stop.sh', content: CLAUDE_CODE_SUBAGENT_STOP_HOOK, upgrade: true },
    { name: 'paradigm-session-start.sh', content: CLAUDE_CODE_SESSION_START_HOOK, upgrade: true },
    // 9.0.2: a stopped background agent's .async mark is removed here (TaskStop)
    { name: 'paradigm-taskstop.sh', content: CLAUDE_CODE_TASKSTOP_HOOK, upgrade: true },
  ];

  // Scripts 9.0 removed: a copy Paradigm wrote is deleted; a file someone else
  // wrote under the same name is left, with its settings entry.
  const retiredKept: string[] = [];
  for (const name of RETIRED_CLAUDE_HOOK_SCRIPT_NAMES) {
    const destPath = path.join(claudeHooksDir, name);
    if (!fs.existsSync(destPath)) continue;
    let current = '';
    try { current = fs.readFileSync(destPath, 'utf8'); } catch { /* unreadable: not ours to delete */ }
    if (!isParadigmClaudeHook(current)) {
      retiredKept.push(name);
      console.log(chalk.yellow(`  ${name}: Paradigm no longer uses this name and did not write this file; left as is`));
      continue;
    }
    if (leftBecause(run.plan, rootDir, destPath, `.claude/hooks/${name}`)) continue;
    run.plan?.changed.push(path.relative(rootDir, destPath).split(path.sep).join('/'));
    if (!run.dryRun) removeStateFile(destPath, { root: rootDir });
    installed.push(`${name} (removed: retired in 9.0)`);
  }

  for (const hook of hookScripts) {
    const destPath = path.join(claudeHooksDir, hook.name);
    const exists = fs.existsSync(destPath);

    if (exists && !force) {
      let current = '';
      try { current = fs.readFileSync(destPath, 'utf8'); } catch { /* unreadable: leave it */ }
      // run.upgrade (`paradigm migrate`): every script Paradigm wrote is refreshed, not only the 8.5 ones.
      const upgradable = hook.upgrade || run.upgrade === true;
      if (!(upgradable && current !== hook.content && isParadigmClaudeHook(current))) {
        if (upgradable && current !== hook.content) {
          console.log(chalk.yellow(`  ${hook.name}: exists and is not a Paradigm script; left as is (use --force to replace it, the old file is kept as ${hook.name}.bak)`));
        } else {
          console.log(chalk.gray(`  ${hook.name}: already installed`));
        }
        continue;
      }
    }

    writeHookFile(hook.name, hook.content);
    installed.push(exists && !force ? `${hook.name} (upgraded)` : hook.name);
  }

  // Update .claude/settings.json (read and checked above, before any write).
  // Merge hooks configuration (preserve existing hooks)
  const hooks = (settings.hooks || {}) as Record<string, unknown[]>;

  const stopHookEntry = {
    hooks: [{
      type: 'command',
      command: `bash "$CLAUDE_PROJECT_DIR/.claude/hooks/paradigm-stop.sh"`,
      timeout: 10,
    }],
  };

  const preCommitHookEntry = {
    matcher: 'Bash',
    hooks: [{
      type: 'command',
      command: `bash "$CLAUDE_PROJECT_DIR/.claude/hooks/paradigm-precommit.sh"`,
      timeout: 30,
    }],
  };

  // Add SessionStart hook-health warning (#hook-health-warning) if not already present
  const sessionStartHooks = (hooks.SessionStart || []) as Array<Record<string, unknown>>;
  if (!sessionStartHooks.some((h) => JSON.stringify(h).includes('paradigm-session-start.sh'))) {
    sessionStartHooks.push({
      hooks: [{
        type: 'command',
        command: `bash "$CLAUDE_PROJECT_DIR/.claude/hooks/paradigm-session-start.sh"`,
        timeout: 10,
      }],
    });
  }
  hooks.SessionStart = sessionStartHooks;

  // Add Stop hook if not already present
  const stopHooks = (hooks.Stop || []) as Array<Record<string, unknown>>;
  const hasParadigmStop = stopHooks.some(
    (h) => JSON.stringify(h).includes('paradigm-stop.sh'),
  );
  if (!hasParadigmStop) {
    stopHooks.push(stopHookEntry);
  }
  hooks.Stop = stopHooks;

  // Add PreToolUse hook if not already present
  const preToolUseHooks = (hooks.PreToolUse || []) as Array<Record<string, unknown>>;
  const hasParadigmPrecommit = preToolUseHooks.some(
    (h) => JSON.stringify(h).includes('paradigm-precommit.sh'),
  );
  if (!hasParadigmPrecommit) {
    preToolUseHooks.push(preCommitHookEntry);
  }
  hooks.PreToolUse = preToolUseHooks;

  // PreToolUse team gate: the first source edit's ledger slice and team
  // reminder. 'Write|Edit' (pre-8.5) missed MultiEdit and NotebookEdit, so any
  // other matcher is upgraded in place.
  const teamGateHookEntry = {
    matcher: TEAM_GATE_MATCHER,
    hooks: [{
      type: 'command',
      command: `bash "$CLAUDE_PROJECT_DIR/.claude/hooks/paradigm-team-gate.sh"`,
      timeout: 5,
    }],
  };

  const paradigmTeamGate = teamGateEntry(preToolUseHooks, 'edit');
  if (!paradigmTeamGate) {
    preToolUseHooks.push(teamGateHookEntry);
  } else if (paradigmTeamGate.matcher !== TEAM_GATE_MATCHER) {
    paradigmTeamGate.matcher = TEAM_GATE_MATCHER;
  }
  // PreToolUse `Read` — the team gate's read channel (9.0): the first Read of
  // a source file delivers its brief from the compiled index, before a write
  // is composed. PreToolUse `Agent|Task` — its start channel: a subagent's
  // start brief. The same script; the argument names the channel. An entry
  // with another matcher is corrected in place.
  // (SubagentStart, further down, runs the same script with `notes`.)
  for (const [channel, matcher, arg] of [
    ['read', TEAM_GATE_READ_MATCHER, TEAM_GATE_READ_ARG],
    ['start', TEAM_GATE_START_MATCHER, TEAM_GATE_START_ARG],
  ] as const) {
    const existing = teamGateEntry(preToolUseHooks, channel);
    if (!existing) {
      preToolUseHooks.push({
        matcher,
        hooks: [{
          type: 'command',
          command: `bash "$CLAUDE_PROJECT_DIR/.claude/hooks/paradigm-team-gate.sh" ${arg}`,
          timeout: 5,
        }],
      });
    } else if (existing.matcher !== matcher) {
      existing.matcher = matcher;
    }
  }
  hooks.PreToolUse = preToolUseHooks;

  // The prompt gate (UserPromptSubmit, retired in 8.5.0) and the navigate
  // reminder (PreToolUse Glob|Grep, removed in 9.0): drop the entries an older
  // install wrote. Every other command, in the same entry or not, is kept.
  for (const name of RETIRED_CLAUDE_HOOK_SCRIPT_NAMES) {
    if (retiredKept.includes(name)) continue;
    for (const event of ['UserPromptSubmit', 'PreToolUse'] as const) {
      const list = event === 'PreToolUse' ? preToolUseHooks : hooks[event];
      if (!Array.isArray(list)) continue;
      const kept = withoutHookCommand(list, name);
      if (event === 'PreToolUse') {
        preToolUseHooks.length = 0;
        preToolUseHooks.push(...(kept as Array<Record<string, unknown>>));
      } else if (kept.length > 0) hooks[event] = kept;
      else delete hooks[event];
    }
  }

  // PostToolUse Write|Edit|MultiEdit|NotebookEdit — the session's
  // touched-files ledger the Stop hook judges (.paradigm/.sessions/<id>.touched).
  // Matchers are regexes: the old 'Edit,Write' entry never matched a tool and
  // 'Write|Edit' missed NotebookEdit, so any other matcher is upgraded in place.
  const postWriteHookEntry = {
    matcher: POSTWRITE_MATCHER,
    hooks: [{
      type: 'command',
      command: `bash "$CLAUDE_PROJECT_DIR/.claude/hooks/paradigm-postwrite.sh"`,
      timeout: 5,
    }],
  };

  const postToolUseHooks = (hooks.PostToolUse || []) as Array<Record<string, unknown>>;
  const paradigmPostwrite = postToolUseHooks.find(
    (h) => JSON.stringify(h).includes('paradigm-postwrite.sh'),
  );
  if (!paradigmPostwrite) {
    postToolUseHooks.push(postWriteHookEntry);
  } else if (paradigmPostwrite.matcher !== POSTWRITE_MATCHER) {
    paradigmPostwrite.matcher = POSTWRITE_MATCHER;
  }
  // PostToolUse `Bash` — the team gate's shell channel: a source file a
  // command wrote gets its ledger slice after the fact. The same script as the
  // PreToolUse entry; an entry with another matcher is corrected in place.
  const paradigmBashChannel = postToolUseHooks.find(
    (h) => JSON.stringify(h).includes('paradigm-team-gate.sh'),
  );
  if (!paradigmBashChannel) {
    postToolUseHooks.push({
      matcher: TEAM_GATE_BASH_MATCHER,
      hooks: [{
        type: 'command',
        command: `bash "$CLAUDE_PROJECT_DIR/.claude/hooks/paradigm-team-gate.sh"`,
        timeout: 5,
      }],
    });
  } else if (paradigmBashChannel.matcher !== TEAM_GATE_BASH_MATCHER) {
    paradigmBashChannel.matcher = TEAM_GATE_BASH_MATCHER;
  }
  // PostToolUse `TaskStop` — removes a stopped background agent's <agent>.async
  // mark (9.0.2): SubagentStop never fires for a stopped agent. Silent, never blocks.
  if (!postToolUseHooks.some((h) => JSON.stringify(h).includes('paradigm-taskstop.sh'))) {
    postToolUseHooks.push({
      matcher: 'TaskStop',
      hooks: [{
        type: 'command',
        command: `bash "$CLAUDE_PROJECT_DIR/.claude/hooks/paradigm-taskstop.sh"`,
        timeout: 5,
      }],
    });
  }
  // PostToolUse `Skill` — !skill-used ledger for Paradigm projections (silent, never blocks)
  if (!postToolUseHooks.some((h) => JSON.stringify(h).includes('paradigm-skill-used.sh'))) {
    postToolUseHooks.push({
      matcher: 'Skill',
      hooks: [{
        type: 'command',
        command: `bash "$CLAUDE_PROJECT_DIR/.claude/hooks/paradigm-skill-used.sh"`,
        timeout: 10,
      }],
    });
  }
  // PostToolUse `Agent|Task` — !delegation-recorded: credits roster-agent
  // delegation by writing .paradigm/.orchestrated (silent, never blocks)
  if (!postToolUseHooks.some((h) => JSON.stringify(h).includes('paradigm-delegation.sh'))) {
    postToolUseHooks.push({
      matcher: 'Agent|Task',
      hooks: [{
        type: 'command',
        command: `bash "$CLAUDE_PROJECT_DIR/.claude/hooks/paradigm-delegation.sh"`,
        timeout: 10,
      }],
    });
  }
  hooks.PostToolUse = postToolUseHooks;
  // PostToolUseFailure `Bash` — a command that exits non-zero fires this event, not PostToolUse (verified live on
  // Claude Code 2.1.358). The same team gate does its state work for it and prints nothing (9.0.2, D1b). A host
  // that does not know the event never fires it.
  const failureHooks = (hooks.PostToolUseFailure || []) as Array<Record<string, unknown>>;
  if (!failureHooks.some((h) => JSON.stringify(h).includes('paradigm-team-gate.sh'))) {
    failureHooks.push({
      matcher: TEAM_GATE_BASH_MATCHER,
      hooks: [{
        type: 'command',
        command: `bash "$CLAUDE_PROJECT_DIR/.claude/hooks/paradigm-team-gate.sh"`,
        timeout: 5,
      }],
    });
  }
  hooks.PostToolUseFailure = failureHooks;

  // SubagentStop — the receipt at the end of an agent's reply (#receipt-ingest).
  // The delegation hook above credits only on a parsed receipt, so the two are
  // installed together. No matcher: the script itself leaves for an agent that
  // is not a team agent.
  const receiptHook = {
    type: 'command',
    command: `bash "$CLAUDE_PROJECT_DIR/.claude/hooks/paradigm-subagent-stop.sh"`,
    timeout: 15,
  };
  const subagentStopHooks = (hooks.SubagentStop || []) as Array<Record<string, unknown>>;
  if (!subagentStopHooks.some((h) => JSON.stringify(h).includes('paradigm-subagent-stop.sh'))) {
    subagentStopHooks.push({ hooks: [receiptHook] });
  }
  hooks.SubagentStop = subagentStopHooks;
  // SubagentStart — the team gate's notes channel (#note-index): a roster
  // agent starts with its notes whose medium or work situation matches. The
  // event carries the agent's id and type and no task. No matcher.
  const subagentStartHooks = (hooks.SubagentStart || []) as Array<Record<string, unknown>>;
  if (!hasNotesEntry(subagentStartHooks)) {
    subagentStartHooks.push({
      hooks: [{
        type: 'command',
        command: `bash "$CLAUDE_PROJECT_DIR/.claude/hooks/paradigm-team-gate.sh" ${TEAM_GATE_NOTES_ARG}`,
        timeout: 5,
      }],
    });
  }
  hooks.SubagentStart = subagentStartHooks;
  // PreToolUse `SubagentHandback` — auto mode: the report travels in that tool
  // call. The same script reads it there; it never denies the call.
  if (!preToolUseHooks.some((h) => h.matcher === RECEIPT_HANDBACK_MATCHER && JSON.stringify(h).includes('paradigm-subagent-stop.sh'))) {
    preToolUseHooks.push({ matcher: RECEIPT_HANDBACK_MATCHER, hooks: [receiptHook] });
  }
  hooks.PreToolUse = preToolUseHooks;

  settings.hooks = hooks;

  const settingsText = JSON.stringify(settings, null, 2) + '\n';
  let settingsBefore: string | null = null;
  try { settingsBefore = fs.readFileSync(settingsPath, 'utf8'); } catch { /* absent */ }
  if (settingsBefore !== settingsText) changed('.claude/settings.json');
  if (dry) return;
  atomicWriteAt(rootDir, settingsPath, settingsText);

  if (installed.length > 0) {
    console.log(chalk.green(`Claude Code hooks installed: ${installed.join(', ')}`));
  }
  if (backedUp.length > 0) {
    console.log(chalk.gray(`  Previous copies kept in .claude/hooks/: ${backedUp.join(', ')}`));
  }
  console.log(chalk.green('Claude Code settings.json updated with hook configuration'));
}

/**
 * Install Cursor hooks (.cursor/hooks/ scripts + hooks.json)
 */
async function installCursorHooks(rootDir: string, force?: boolean, run: EditorHookRun = {}): Promise<void> {
  const dry = run.dryRun === true;
  const changed = (rel: string): void => { if (run.plan && !run.plan.changed.includes(rel)) run.plan.changed.push(rel); };
  const cursorHooksDir = path.join(rootDir, '.cursor', 'hooks');
  // As for Claude Code: the scripts and hooks.json go together, and a linked one leaves both.
  const hooksLeft = leftBecause(run.plan, rootDir, cursorHooksDir, '.cursor/hooks');
  const jsonLeft = leftBecause(run.plan, rootDir, path.join(rootDir, '.cursor', 'hooks.json'), '.cursor/hooks.json');
  if (hooksLeft || jsonLeft) return;
  const backupRoot = editorHookBackupRoot(rootDir, run.backupDir);
  moveLeftoverEditorBackups(rootDir, cursorHooksDir, backupRoot, run);

  const installed: string[] = [];
  /** Write one script into .cursor/hooks/, recording it when the bytes differ. `keep` saves the old copy as <name>.bak. */
  const writeScript = (name: string, content: string, keep = false): void => {
    const dest = path.join(cursorHooksDir, name);
    if (leftBecause(run.plan, rootDir, dest, `.cursor/hooks/${name}`)) return;
    let previous: string | null = null;
    try { previous = fs.readFileSync(dest, 'utf8'); } catch { /* absent */ }
    if (previous !== content) changed(`.cursor/hooks/${name}`);
    if (dry) return;
    if (keep && previous !== null && previous !== content) {
      const bak = editorHookBackupPath(rootDir, backupRoot, dest);
      if (leftBecause(run.plan, rootDir, bak, path.relative(rootDir, bak).split(path.sep).join('/'))) return;
      if (!run.backupDir) ensureHookBackupIgnored(rootDir);
      atomicWriteAt(rootDir, bak, previous);
    }
    // A temp file made 0755 beside the script, then a rename: the mode is never set on a final path.
    atomicWriteAt(rootDir, dest, content, { mode: 0o755 });
  };

  // Always write the shared compliance library alongside hook scripts
  writeScript('paradigm-common.sh', COMMON_HOOK, true);

  // CLI resolution shared by paradigm-common.sh and the pre-commit hook
  writeScript('paradigm-resolve.sh', RESOLVE_HOOK, true);

  const hookScripts = [
    { name: 'paradigm-session-start.sh', content: CURSOR_SESSION_START_HOOK },
    { name: 'paradigm-stop.sh', content: CURSOR_STOP_HOOK },
    { name: 'paradigm-precommit.sh', content: CURSOR_PRECOMMIT_HOOK },
    { name: 'paradigm-postwrite.sh', content: CURSOR_POSTWRITE_HOOK },
    { name: 'paradigm-pretooluse.sh', content: CURSOR_PRETOOLUSE_HOOK },
    { name: 'paradigm-posttooluse.sh', content: CURSOR_POSTTOOLUSE_HOOK },
  ];

  for (const hook of hookScripts) {
    const destPath = path.join(cursorHooksDir, hook.name);

    if (fs.existsSync(destPath) && !force) {
      let current = '';
      try { current = fs.readFileSync(destPath, 'utf8'); } catch { /* unreadable: leave it */ }
      // upgrade: only a script Paradigm wrote, and only when it differs.
      if (!(run.upgrade && current !== hook.content && isParadigmCursorHook(current))) {
        console.log(chalk.gray(`  ${hook.name}: already installed (Cursor)`));
        continue;
      }
    }

    writeScript(hook.name, hook.content, run.upgrade === true);
    installed.push(hook.name);
  }

  // Write/merge .cursor/hooks.json
  const hooksJsonPath = path.join(rootDir, '.cursor', 'hooks.json');
  let hooksConfig: Record<string, unknown> = {};

  if (fs.existsSync(hooksJsonPath)) {
    try {
      hooksConfig = JSON.parse(fs.readFileSync(hooksJsonPath, 'utf8'));
    } catch {
      // Start fresh if corrupt
    }
  }

  hooksConfig.version = 1;

  const hooks = (hooksConfig.hooks || {}) as Record<string, unknown[]>;

  // Paradigm hook entries
  const paradigmSessionStartEntry = {
    command: '.cursor/hooks/paradigm-session-start.sh',
    timeout: 5,
  };
  const paradigmStopEntry = {
    command: '.cursor/hooks/paradigm-stop.sh',
    timeout: 10,
    loop_limit: 3,
  };
  const paradigmPostwriteEntry = {
    command: '.cursor/hooks/paradigm-postwrite.sh',
    timeout: 5,
  };
  const paradigmPrecommitEntry = {
    command: '.cursor/hooks/paradigm-precommit.sh',
    matcher: 'git commit',
    timeout: 30,
  };

  // Merge sessionStart hooks
  const sessionStartHooks = (hooks.sessionStart || []) as Array<Record<string, unknown>>;
  const hasParadigmSessionStart = sessionStartHooks.some(
    (h) => JSON.stringify(h).includes('paradigm-session-start.sh'),
  );
  if (!hasParadigmSessionStart) {
    sessionStartHooks.push(paradigmSessionStartEntry);
  }
  hooks.sessionStart = sessionStartHooks;

  // Merge stop hooks (preserve non-paradigm entries)
  const stopHooks = (hooks.stop || []) as Array<Record<string, unknown>>;
  const hasParadigmStop = stopHooks.some(
    (h) => JSON.stringify(h).includes('paradigm-stop.sh'),
  );
  if (!hasParadigmStop) {
    stopHooks.push(paradigmStopEntry);
  }
  hooks.stop = stopHooks;

  // Merge afterFileEdit hooks
  const afterFileEditHooks = (hooks.afterFileEdit || []) as Array<Record<string, unknown>>;
  const hasParadigmPostwrite = afterFileEditHooks.some(
    (h) => JSON.stringify(h).includes('paradigm-postwrite.sh'),
  );
  if (!hasParadigmPostwrite) {
    afterFileEditHooks.push(paradigmPostwriteEntry);
  }
  hooks.afterFileEdit = afterFileEditHooks;

  // Merge preToolUse hooks (graduated blocking before Edit/Write)
  const paradigmPretoolUseEntry = {
    command: '.cursor/hooks/paradigm-pretooluse.sh',
    matcher: 'Edit|Write',
    timeout: 5,
  };
  const preToolUseHooks = (hooks.preToolUse || []) as Array<Record<string, unknown>>;
  const hasParadigmPretoolUse = preToolUseHooks.some(
    (h) => JSON.stringify(h).includes('paradigm-pretooluse.sh'),
  );
  if (!hasParadigmPretoolUse) {
    preToolUseHooks.push(paradigmPretoolUseEntry);
  }
  hooks.preToolUse = preToolUseHooks;

  // Merge postToolUse hooks (advisory feedback after Edit/Write)
  const paradigmPosttoolUseEntry = {
    command: '.cursor/hooks/paradigm-posttooluse.sh',
    matcher: 'Edit|Write',
    timeout: 5,
  };
  const postToolUseHooks = (hooks.postToolUse || []) as Array<Record<string, unknown>>;
  const hasParadigmPosttoolUse = postToolUseHooks.some(
    (h) => JSON.stringify(h).includes('paradigm-posttooluse.sh'),
  );
  if (!hasParadigmPosttoolUse) {
    postToolUseHooks.push(paradigmPosttoolUseEntry);
  }
  hooks.postToolUse = postToolUseHooks;

  // Merge beforeShellExecution hooks
  const beforeShellHooks = (hooks.beforeShellExecution || []) as Array<Record<string, unknown>>;
  const hasParadigmPrecommit = beforeShellHooks.some(
    (h) => JSON.stringify(h).includes('paradigm-precommit.sh'),
  );
  if (!hasParadigmPrecommit) {
    beforeShellHooks.push(paradigmPrecommitEntry);
  }
  hooks.beforeShellExecution = beforeShellHooks;

  hooksConfig.hooks = hooks;

  const hooksJsonText = JSON.stringify(hooksConfig, null, 2) + '\n';
  let hooksJsonBefore: string | null = null;
  try { hooksJsonBefore = fs.readFileSync(hooksJsonPath, 'utf8'); } catch { /* absent */ }
  if (hooksJsonBefore !== hooksJsonText) changed('.cursor/hooks.json');
  if (dry) return;
  atomicWriteAt(rootDir, hooksJsonPath, hooksJsonText);

  if (installed.length > 0) {
    console.log(chalk.green(`Cursor hooks installed: ${installed.join(', ')}`));
  }
  console.log(chalk.green('Cursor hooks.json updated with hook configuration'));
}

/**
 * paradigm hooks uninstall
 */
export async function hooksUninstallCommand(options: { cursor?: boolean; dryRun?: boolean } = {}): Promise<void> {
  const rootDir = process.cwd();
  const dryRun = options.dryRun || false;

  if (dryRun) {
    console.log(chalk.cyan('\n  [dry-run] Showing what would be removed:\n'));
  }

  if (!options.cursor) {
    // Uninstall git hooks
    const hooksDir = gitHooksDir(rootDir);

    if (!hooksDir) {
      console.log(chalk.red('Not a git repository.'));
      return;
    }
    const removed: string[] = [];
    const at = gitHookBase(rootDir, hooksDir);
    // A hooks folder outside the project and its git folder: nothing is removed from it (named, as install does).
    const outside = gitHooksDirOutside(rootDir, hooksDir);
    if (outside) console.log(chalk.yellow(`  git hooks: left as is (${outside}). Nothing removed there.`));

    for (const hookName of outside ? [] : ['post-commit', 'pre-push', 'pre-commit']) {
      const hookPath = path.join(hooksDir, hookName);
      // A linked hook is never read as ours and never removed (the link is left, and said).
      if (leftBecause(undefined, at.base, hookPath, at.label(hookName))) continue;
      if (fs.existsSync(hookPath)) {
        const content = fs.readFileSync(hookPath, 'utf8');
        if (content.includes('paradigm')) {
          if (dryRun) {
            console.log(chalk.gray(`  Would remove: ${hookPath}`));
          } else if (!removeStateFile(hookPath, { root: at.base })) {
            continue;
          }
          removed.push(hookName);
        }
      }
    }

    if (!dryRun) {
      if (removed.length > 0) {
        console.log(chalk.green(`Git hooks removed: ${removed.join(', ')}`));
      } else {
        console.log(chalk.gray('No paradigm git hooks found to remove'));
      }
    } else if (removed.length === 0) {
      console.log(chalk.gray('  No paradigm git hooks to remove'));
    }
  }

  if (options.cursor) {
    // Uninstall Cursor hooks
    const cursorHooksDir = path.join(rootDir, '.cursor', 'hooks');
    const cursorRemoved: string[] = [];

    for (const hookName of ['paradigm-session-start.sh', 'paradigm-stop.sh', 'paradigm-precommit.sh', 'paradigm-postwrite.sh', 'paradigm-pretooluse.sh', 'paradigm-posttooluse.sh']) {
      const hookPath = path.join(cursorHooksDir, hookName);
      if (leftBecause(undefined, rootDir, hookPath, `.cursor/hooks/${hookName}`)) continue;
      if (fs.existsSync(hookPath)) {
        if (dryRun) {
          console.log(chalk.gray(`  Would remove: ${hookPath}`));
        } else if (!removeStateFile(hookPath, { root: rootDir })) {
          continue;
        }
        cursorRemoved.push(hookName);
      }
    }

    // Remove paradigm entries from .cursor/hooks.json
    const hooksJsonPath = path.join(rootDir, '.cursor', 'hooks.json');
    if (fs.existsSync(hooksJsonPath) && !leftBecause(undefined, rootDir, hooksJsonPath, '.cursor/hooks.json')) {
      if (dryRun) {
        console.log(chalk.gray(`  Would clean paradigm entries from: ${hooksJsonPath}`));
      } else {
        try {
          const hooksConfig = JSON.parse(fs.readFileSync(hooksJsonPath, 'utf8'));
          const hooks = hooksConfig.hooks || {};

          for (const key of ['sessionStart', 'stop', 'afterFileEdit', 'beforeShellExecution', 'preToolUse', 'postToolUse']) {
            if (Array.isArray(hooks[key])) {
              hooks[key] = hooks[key].filter(
                (h: Record<string, unknown>) => !JSON.stringify(h).includes('paradigm-'),
              );
              if (hooks[key].length === 0) {
                delete hooks[key];
              }
            }
          }

          hooksConfig.hooks = hooks;
          atomicWriteAt(rootDir, hooksJsonPath, JSON.stringify(hooksConfig, null, 2) + '\n');
        } catch {
          // Ignore parse errors
        }
      }
    }

    if (!dryRun) {
      if (cursorRemoved.length > 0) {
        console.log(chalk.green(`Cursor hooks removed: ${cursorRemoved.join(', ')}`));
      } else {
        console.log(chalk.gray('No paradigm Cursor hooks found to remove'));
      }
    } else if (cursorRemoved.length === 0) {
      console.log(chalk.gray('  No paradigm Cursor hooks to remove'));
    }
  }

  if (dryRun) {
    console.log(chalk.cyan('\n  [dry-run] No changes made.\n'));
  }
}

/**
 * paradigm hooks status
 */
export async function hooksStatusCommand(): Promise<void> {
  const rootDir = process.cwd();
  const hooksDir = gitHooksDir(rootDir);

  // Git hooks status
  if (hooksDir) {
    console.log(chalk.magenta('\n  Git Hooks Status\n'));

    const hooks = ['post-commit', 'pre-push', 'pre-commit'];

    for (const hookName of hooks) {
      const hookPath = path.join(hooksDir, hookName);
      if (fs.existsSync(hookPath)) {
        const content = fs.readFileSync(hookPath, 'utf8');
        const state = gitHookState(content, hookName as GitHookName);
        if (state === 'outdated') {
          console.log(chalk.yellow(`  ${hookName}: outdated (paradigm v${gitHookVersion(content)}, current v${GIT_HOOK_VERSION}) — run \`paradigm hooks install\``));
        } else if (content.includes('paradigm')) {
          console.log(chalk.green(`  ${hookName}: installed (paradigm)`));
        } else {
          console.log(chalk.yellow(`  ${hookName}: exists (other)`));
        }
      } else {
        console.log(chalk.gray(`  ${hookName}: not installed`));
      }
    }

    console.log();

    // History is derived from git on read (v4); log.jsonl holds authored rows only.
    const postCommit = readGitHookAt(hooksDir, 'post-commit');
    if (postCommit !== null && gitHookState(postCommit, 'post-commit') !== 'foreign' && gitHookVersion(postCommit) < HISTORY_FREE_POST_COMMIT_VERSION) {
      console.log(chalk.yellow('  History: post-commit still writes tracked history (tree dirty after every commit) — run `paradigm sync && paradigm hooks install`'));
    } else {
      console.log(chalk.white('  History: derived from git on read (no hook writes it)'));
    }
    const logPath = path.join(rootDir, '.paradigm', 'history', 'log.jsonl');
    if (fs.existsSync(logPath)) {
      const count = fs.readFileSync(logPath, 'utf8').split('\n').filter((l) => l.trim()).length;
      console.log(chalk.gray(`  Authored + legacy rows in log.jsonl: ${count}`));
    }
  } else {
    console.log(chalk.gray('\n  Not a git repository (git hooks N/A)\n'));
  }

  // Claude Code hooks status
  console.log(chalk.magenta('  Claude Code Hooks Status\n'));

  const plugin = isParadigmPluginActive(rootDir);
  if (plugin.active) {
    console.log(chalk.cyan(`  Plugin: paradigm v${plugin.cacheVersion} (active)`));
    console.log(chalk.green('  Hooks are managed by the plugin — auto-updates with each session.'));

    // Warn about stale project hooks that shadow the plugin
    const claudeHooksDir = path.join(rootDir, '.claude', 'hooks');
    const staleHooks: string[] = [];
    for (const hookName of CLAUDE_HOOK_SCRIPT_NAMES) {
      if (fs.existsSync(path.join(claudeHooksDir, hookName))) {
        staleHooks.push(hookName);
      }
    }

    const settingsPath = path.join(rootDir, '.claude', 'settings.json');
    let hasProjectHookEntries = false;
    if (fs.existsSync(settingsPath)) {
      try {
        const settings = JSON.parse(fs.readFileSync(settingsPath, 'utf8'));
        const hooksJson = JSON.stringify(settings.hooks || {});
        hasProjectHookEntries = CLAUDE_HOOK_SCRIPT_NAMES.some((name) => namesHookScript(hooksJson, name));
      } catch {
        // Ignore
      }
    }

    if (staleHooks.length > 0 || hasProjectHookEntries) {
      console.log(chalk.yellow(`  WARNING: Stale project hooks detected (${staleHooks.join(', ')}${hasProjectHookEntries ? ', settings.json entries' : ''})`));
      console.log(chalk.yellow('  These shadow the plugin hooks and may run outdated logic.'));
      console.log(chalk.gray('  Run `paradigm hooks install --claude-code` to clean them up.'));
    }
  } else {
    console.log(chalk.gray('  Plugin: not active (using project-level hooks)'));

    const claudeHooksDir = path.join(rootDir, '.claude', 'hooks');
    const claudeHooks = ['paradigm-stop.sh', 'paradigm-precommit.sh', 'paradigm-postwrite.sh', 'paradigm-team-gate.sh'];

    for (const hookName of claudeHooks) {
      const hookPath = path.join(claudeHooksDir, hookName);
      if (fs.existsSync(hookPath)) {
        console.log(chalk.green(`  ${hookName}: installed`));
      } else {
        console.log(chalk.gray(`  ${hookName}: not installed`));
      }
    }

    // Check settings.json
    const settingsPath = path.join(rootDir, '.claude', 'settings.json');
    if (fs.existsSync(settingsPath)) {
      try {
        const settings = JSON.parse(fs.readFileSync(settingsPath, 'utf8'));
        const hooks = settings.hooks || {};
        const hasStop = JSON.stringify(hooks.Stop || []).includes('paradigm-stop.sh');
        const hasPrecommit = JSON.stringify(hooks.PreToolUse || []).includes('paradigm-precommit.sh');
        const hasPostwrite = JSON.stringify(hooks.PostToolUse || []).includes('paradigm-postwrite.sh');
        console.log(chalk.gray(`  settings.json Stop hook: ${hasStop ? 'configured' : 'missing'}`));
        console.log(chalk.gray(`  settings.json PreToolUse hook: ${hasPrecommit ? 'configured' : 'missing'}`));
        console.log(chalk.gray(`  settings.json PostToolUse hook: ${hasPostwrite ? 'configured' : 'missing'}`));
      } catch {
        console.log(chalk.yellow('  settings.json: parse error'));
      }
    } else {
      console.log(chalk.gray('  settings.json: not found'));
    }
  }

  // Cursor hooks status
  console.log(chalk.magenta('\n  Cursor Hooks Status\n'));

  const cursorHooksDir = path.join(rootDir, '.cursor', 'hooks');
  const cursorHooks = ['paradigm-session-start.sh', 'paradigm-stop.sh', 'paradigm-precommit.sh', 'paradigm-postwrite.sh', 'paradigm-pretooluse.sh', 'paradigm-posttooluse.sh'];

  for (const hookName of cursorHooks) {
    const hookPath = path.join(cursorHooksDir, hookName);
    if (fs.existsSync(hookPath)) {
      console.log(chalk.green(`  ${hookName}: installed`));
    } else {
      console.log(chalk.gray(`  ${hookName}: not installed`));
    }
  }

  // Check hooks.json
  const cursorHooksJsonPath = path.join(rootDir, '.cursor', 'hooks.json');
  if (fs.existsSync(cursorHooksJsonPath)) {
    try {
      const hooksJson = JSON.parse(fs.readFileSync(cursorHooksJsonPath, 'utf8'));
      const hooks = hooksJson.hooks || {};
      const hasSessionStart = JSON.stringify(hooks.sessionStart || []).includes('paradigm-session-start.sh');
      const hasStop = JSON.stringify(hooks.stop || []).includes('paradigm-stop.sh');
      const hasPostwrite = JSON.stringify(hooks.afterFileEdit || []).includes('paradigm-postwrite.sh');
      const hasPrecommit = JSON.stringify(hooks.beforeShellExecution || []).includes('paradigm-precommit.sh');
      const hasPretoolUse = JSON.stringify(hooks.preToolUse || []).includes('paradigm-pretooluse.sh');
      const hasPosttoolUse = JSON.stringify(hooks.postToolUse || []).includes('paradigm-posttooluse.sh');
      console.log(chalk.gray(`  hooks.json sessionStart: ${hasSessionStart ? 'configured' : 'missing'}`));
      console.log(chalk.gray(`  hooks.json stop: ${hasStop ? 'configured' : 'missing'}`));
      console.log(chalk.gray(`  hooks.json afterFileEdit: ${hasPostwrite ? 'configured' : 'missing'}`));
      console.log(chalk.gray(`  hooks.json preToolUse: ${hasPretoolUse ? 'configured' : 'missing'}`));
      console.log(chalk.gray(`  hooks.json postToolUse: ${hasPosttoolUse ? 'configured' : 'missing'}`));
      console.log(chalk.gray(`  hooks.json beforeShellExecution: ${hasPrecommit ? 'configured' : 'missing'}`));
    } catch {
      console.log(chalk.yellow('  hooks.json: parse error'));
    }
  } else {
    console.log(chalk.gray('  hooks.json: not found'));
  }

  console.log();
}
