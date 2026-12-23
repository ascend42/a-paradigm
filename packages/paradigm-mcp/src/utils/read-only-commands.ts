/**
 * #command-policy data: which CLI commands are read-only. The rule, the proof
 * (the CLI's readonly-commands test) and the functions that apply it to a
 * commander Command are in packages/paradigm/src/core/command-policy.ts,
 * which re-exports these two lists. They live here so the brief (#brief) can
 * read them too: a `paradigm ...` check command is shown to an agent only
 * for a read-only verb. ONE source: add or remove a command here only, with
 * its case in the CLI's readonly-commands test.
 */

/**
 * Full command paths (space-separated, primary names, no aliases). Options
 * do not change the class: every option of a listed command must stay
 * read-only. A command whose options can write (`--fix`, `--output`) does
 * not belong here.
 */
export const READ_ONLY_COMMANDS: readonly string[] = Object.freeze([
  'status',
  'doctor',
  'ripple',
  'integrity',
  'purpose validate',
  'portal validate',
  'task ls',
  'task show',
  'lore list',
  'lore show',
  'notices',
  'internal ledger-slice',
  'internal brief',
  'internal map',
  'brief',
  'relay',
  'situation list',
  'docs check',
]);

/**
 * Commands that are read-only for SOME invocations, decided by their words.
 * `refactor` reads only at depth `quick` (the word, `--quick` or `--plan`)
 * and for the word `status`; its other depths and words write. Each rule is
 * proven by the same test, with a case per read-only form.
 */
export const READ_ONLY_WHEN: Readonly<Record<string, (args: readonly string[], opts: Readonly<Record<string, unknown>>) => boolean>> = Object.freeze({
  refactor: (args, opts) => opts.quick === true || opts.plan === true || args.some((a) => typeof a === 'string' && (a.toLowerCase() === 'quick' || a.toLowerCase() === 'status')),
});
