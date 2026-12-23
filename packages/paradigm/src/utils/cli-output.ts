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

/** Print JSON to stdout (for --json flags) */
export function json(data: unknown) {
  out(JSON.stringify(data, null, 2));
}
