/**
 * command-policy.ts — which CLI commands are read-only.
 *
 * The rule: a command declared here performs NO filesystem writes (project
 * tree and home directory alike) and NO network calls, in its own action AND
 * in every global hook that runs around it (preAction notices, migrations,
 * caches, telemetry). A global hook asks `isReadOnlyCommand()` before it does
 * anything that writes.
 *
 * Every entry is proven by `src/__tests__/readonly-commands.test.ts`, which
 * runs each one against a temp project and a temp HOME and asserts both trees
 * are byte-identical afterwards. A new entry needs a case there (the test
 * fails if one is missing). Tools that auto-approve shell commands (Gnomon's
 * auto-edits classifier) rely on this guarantee, so only add a command after
 * checking its whole path, imports included.
 *
 * A command not listed here is treated as a write command.
 *
 * Symbol: #command-policy
 */

import type { Command } from 'commander';

// The two lists live in paradigm-mcp's utils/read-only-commands.ts, so the brief's check filter (#brief,
// which shows a `paradigm ...` check command only for a read-only verb) reads the same ones: one source.
import { READ_ONLY_COMMANDS, READ_ONLY_WHEN } from '../../../paradigm-mcp/src/utils/read-only-commands.js';
export { READ_ONLY_COMMANDS, READ_ONLY_WHEN };

const READ_ONLY = new Set(READ_ONLY_COMMANDS);

/** `task ls` for the `ls` subcommand of `task`; aliases resolve to the primary name. */
export function commandPath(cmd: Command): string {
  const names: string[] = [];
  for (let c: Command | null = cmd; c && c.parent; c = c.parent) names.unshift(c.name());
  return names.join(' ');
}

export function isReadOnlyCommand(pathOrCmd: string | Command): boolean {
  const p = typeof pathOrCmd === 'string' ? pathOrCmd : commandPath(pathOrCmd);
  return READ_ONLY.has(p);
}

/** isReadOnlyCommand, plus the commands that read only for the words they were given (READ_ONLY_WHEN). */
export function isReadOnlyInvocation(cmd: Command): boolean {
  const p = commandPath(cmd);
  if (READ_ONLY.has(p)) return true;
  const rule = READ_ONLY_WHEN[p];
  if (!rule) return false;
  try {
    // A variadic argument arrives as one array among the processed arguments.
    const args = (cmd.processedArgs ?? cmd.args ?? []).flat().filter((a): a is string => typeof a === 'string');
    return rule(args, cmd.opts());
  } catch {
    return false;
  }
}
