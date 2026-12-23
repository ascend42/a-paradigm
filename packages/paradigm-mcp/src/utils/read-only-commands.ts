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
 * `refactor` reads only when its words are exactly `quick` with at most one
 * scope word beside it (either order; `--quick` or `--plan` stands for the
 * word), or `status` alone, and never with `--apply` or a word that writes
 * (`close`, `continue`, `default`, `deep`): `refactor close quick` closes a
 * run, so "some word is quick" is not the test (L5 of the fourth check).
 * Each rule is proven by the same test, with a case per read-only form.
 */
const REFACTOR_WRITE_WORDS: ReadonlySet<string> = new Set(['close', 'continue', 'default', 'deep', 'apply', 'status']);
export const READ_ONLY_WHEN: Readonly<Record<string, (args: readonly string[], opts: Readonly<Record<string, unknown>>) => boolean>> = Object.freeze({
  refactor: (args, opts) => {
    if (opts.apply === true || opts.deep === true) return false;
    const words = args.filter((a): a is string => typeof a === 'string').map((a) => a.toLowerCase());
    if (words.length === 1 && words[0] === 'status') return true;
    const scope = words.filter((w) => w !== 'quick');
    const quickWords = words.length - scope.length;
    const quick = quickWords === 1 || (quickWords === 0 && (opts.quick === true || opts.plan === true));
    return quick && scope.length <= 1 && !scope.some((w) => REFACTOR_WRITE_WORDS.has(w));
  },
});
