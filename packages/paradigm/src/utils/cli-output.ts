import chalk from 'chalk';

/**
 * CLI output helpers for user-facing messages.
 *
 * The Paradigm project convention requires the Paradigm logger for library code,
 * but CLI commands need direct stdout output. These helpers provide structured
 * output without conflating user messages with debug logging.
 */

/** Print a line to stdout */
/**
 * Text that came from a file (a note, a scenario, a .purpose value, a path, a
 * registry row) as it may be shown at a terminal before a person rules on it:
 * every terminal control and escape character removed (C0 except tab and line
 * break, DEL, C1, and the Unicode marks that reorder or hide text), so what a
 * person reads is what is there (N12: an escape sequence in a note could
 * repaint the screen above a y/n question). The ONE function for it:
 * `paradigm classroom rule`, `upkeep`, `situation confirm`, `repo-id` and
 * `teach` print file text through it.
 */
export function termSafe(text: unknown): string {
  // eslint-disable-next-line no-control-regex
  return String(text ?? '').replace(/[\u0000-\u0008\u000b-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2060-\u2069\ufeff]/g, '');
}

/** termSafe, on one line (white space runs become one space), at most `max` characters. */
export function termLine(text: unknown, max = 400): string {
  return termSafe(text).replace(/\s+/g, ' ').trim().slice(0, max);
}

/** Print file text: `out` through termSafe. */
export function outSafe(message: string) {
  out(termSafe(message));
}

export function out(message: string) {
  process.stdout.write(message + '\n');
}

/** Print a success message */
export function success(message: string) {
  out(chalk.green('✓') + ' ' + message);
}

/** Print a warning */
export function warn(message: string) {
  out(chalk.yellow('⚠') + ' ' + message);
}

/** Print an error */
export function error(message: string) {
  process.stderr.write(chalk.red('✗') + ' ' + message + '\n');
}

/** Print a dim/muted line */
export function dim(message: string) {
  out(chalk.dim(message));
}

/** Print a header */
export function header(message: string) {
  out('\n' + chalk.bold(message));
}

/** Print a key-value pair */
export function kv(key: string, value: string) {
  out('  ' + chalk.dim(key + ':') + ' ' + value);
}

// The same printers for text that came from a repository file or an agent (N12): the message goes
// through termSafe before the mark and the colour are added, so a file cannot move the cursor,
// clear the screen or recolour what follows. The commands that print notes, ids, situations and
// paths (`classroom-rule`, `repo-id`, `situation`, `upkeep`, `teach`, `notebook`) import these
// under the plain names.
/** success() for repository or agent text. */
export function successSafe(message: string) {
  success(termSafe(message));
}
/** warn() for repository or agent text. */
export function warnSafe(message: string) {
  warn(termSafe(message));
}
/** error() for repository or agent text. */
export function errorSafe(message: string) {
  error(termSafe(message));
}
/** dim() for repository or agent text. */
export function dimSafe(message: string) {
  dim(termSafe(message));
}
/** header() for repository or agent text. */
export function headerSafe(message: string) {
  header(termSafe(message));
}
/** kv() for repository or agent text (key and value). */
export function kvSafe(key: string, value: string) {
  kv(termSafe(key), termSafe(value));
}
/** A readline question string for repository or agent text: termSafe, line breaks kept out. */
export function questionSafe(question: string): string {
  return termSafe(question).replace(/[\r\n]+/g, ' ');
}

/** Print JSON to stdout (for --json flags) */
export function json(data: unknown) {
  out(JSON.stringify(data, null, 2));
}
