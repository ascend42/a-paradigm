/**
 * #check-commands: what a `.purpose` `checks` command names on disk.
 *
 * A `checks` entry is a shell command a person or an agent runs to prove a
 * change whole (`cd packages/x && npx vitest run src/a.test.ts`,
 * `npm run typecheck`). Nothing here runs it. parseCheckCommand reads the
 * words only, to answer two questions the work map and the assessment ask:
 *
 *   - which files does the command name (so a test file named by a check is
 *     never listed as a prune candidate);
 *   - can the command fire at all: does the folder it changes into exist, do
 *     the files it names exist, does the package script it runs exist.
 *
 * The reading is deliberately narrow. A word counts as a file only when it
 * has a path shape (a slash or a known extension), no glob, no shell
 * expansion and no option dash. A package script is read only from
 * `npm|pnpm|yarn|bun run <name>` and `npm test`. Anything else is not judged
 * and is returned as such: a command this module cannot read is never called
 * broken.
 *
 * Bound: a command is cut at CHECK_COMMAND_MAX before any pattern runs, at
 * most CHECK_COMMAND_WORDS words are read, and every path returned is
 * root-relative with no `..` segment.
 */

import * as path from 'path';

/** A command longer than this is not read. */
export const CHECK_COMMAND_MAX = 2000;
/** Words read from one command. */
export const CHECK_COMMAND_WORDS = 200;

export interface CheckCommandScript {
  /** Root-relative folder whose package.json should hold the script ('' is the root). */
  dir: string;
  name: string;
}

export interface ParsedCheckCommand {
  /** Root-relative folders the command changes into, in order. */
  dirs: string[];
  /** Root-relative files the command names, each resolved against the folder in effect. */
  files: string[];
  scripts: CheckCommandScript[];
  /** False when the command is too long, empty, or holds a character a reader cannot see: nothing was read. */
  read: boolean;
}

const FILE_EXT_RE = /\.(?:[cm]?[jt]sx?|py|go|rs|rb|java|kts?|swift|sh|bash|zsh|sql|ya?ml|json|md)$/i;
const UNSEEN_RE = /[\u0000-\u0008\u000b-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2060-\u206f\ufeff]/;
const SCRIPT_NAME_RE = /^[A-Za-z0-9][A-Za-z0-9:._-]{0,79}$/;
const RUNNERS: ReadonlySet<string> = new Set(['npm', 'pnpm', 'yarn', 'bun']);

/** `dir/rel` inside the root ('' is the root itself), or null when it leaves it. */
function joinInside(dir: string, rel: string): string | null {
  const p = rel.replace(/\\/g, '/').replace(/^\.\//, '');
  if (!p || p.startsWith('/') || /^[A-Za-z]:/.test(p) || p.startsWith('~')) return null;
  const joined = path.posix.normalize(dir ? `${dir}/${p}` : p).replace(/\/+$/, '');
  if (joined === '.' || joined === '') return '';
  if (joined === '..' || joined.startsWith('../') || path.posix.isAbsolute(joined)) return null;
  return joined;
}

function unquote(word: string): string {
  return word.length >= 2 && ((word[0] === "'" && word.endsWith("'")) || (word[0] === '"' && word.endsWith('"'))) ? word.slice(1, -1) : word;
}

/** True when `word` has the shape of a file path this module will look up. */
function isFileWord(word: string): boolean {
  if (!word || word.startsWith('-') || word.length > 400) return false;
  if (/[*?[\]{}$`|<>=()!,;&]/.test(word) || word.includes('://') || word.startsWith('@')) return false;
  return FILE_EXT_RE.test(word);
}

/**
 * Read one `checks` command. `startDir` is the folder the command is taken to
 * start in, root-relative ('' is the root): commands in this repository are
 * written from the root, so that is the default. Never throws.
 */
export function parseCheckCommand(command: unknown, startDir = ''): ParsedCheckCommand {
  const out: ParsedCheckCommand = { dirs: [], files: [], scripts: [], read: false };
  if (typeof command !== 'string') return out;
  const text = command.trim();
  if (!text || text.length > CHECK_COMMAND_MAX || UNSEEN_RE.test(text)) return out;
  out.read = true;
  let dir = startDir;
  let words = 0;
  for (const segment of text.split(/&&|\|\||;|\n/)) {
    const parts = segment.trim().split(/[ \t]+/).filter(Boolean).map(unquote);
    if (parts.length === 0) continue;
    words += parts.length;
    if (words > CHECK_COMMAND_WORDS) break;
    // Leading `VAR=value` words set the environment and name nothing.
    let at = 0;
    while (at < parts.length && /^[A-Za-z_][A-Za-z0-9_]*=/.test(parts[at])) at++;
    const head = parts[at];
    if (head === undefined) continue;
    if (head === 'cd') {
      const target = parts[at + 1];
      const next = target && !/[*?$`~]/.test(target) ? joinInside(dir, target) : null;
      if (next !== null) {
        dir = next;
        if (!out.dirs.includes(dir)) out.dirs.push(dir);
      }
      continue;
    }
    if (RUNNERS.has(head)) {
      const verb = parts[at + 1];
      const name = verb === 'run' || verb === 'run-script' ? parts[at + 2] : head === 'npm' && verb === 'test' ? 'test' : undefined;
      // `npm run x --workspace=y` and `-w y` run the script somewhere else: not judged.
      const elsewhere = parts.some((p) => p === '-w' || p.startsWith('--workspace') || p === '--prefix' || p === '-C' || p === '--filter' || p === '--cwd');
      if (name && SCRIPT_NAME_RE.test(name) && !elsewhere && !out.scripts.some((s) => s.dir === dir && s.name === name)) out.scripts.push({ dir, name });
    }
    for (const word of parts.slice(at + 1)) {
      if (!isFileWord(word)) continue;
      const file = joinInside(dir, word);
      if (file && !out.files.includes(file)) out.files.push(file);
    }
  }
  return out;
}
