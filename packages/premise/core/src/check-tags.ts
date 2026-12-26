/**
 * #check-tags: the one tag a check carries, and the scanner that reads it.
 *
 * A check says what it discharges in a comment on its own line in the test
 * file (Paradigm 9.0, spec B5):
 *
 *   @covers <symbol>:<obligation>[ via|behind <way-in>][ seen <where>]
 *   @keeps <reason, at least 8 characters>
 *
 * `@covers` names an obligation a symbol really has (`^owner:refused`,
 * `$checkout:late-payment via http:POST /api/pay`,
 * `#cart:round-trip seen record`). `@keeps` marks a check that guards
 * intricate logic no obligation names, with the reason it stays.
 *
 * Two tokens narrow what a tag may claim (the 9.0 test sample, slice 3.0):
 *
 *   - `via <way-in>` says the check goes through the REAL entry (the CLI
 *     binary, the tool call through the server, the hook script, the HTTP
 *     server). `behind <way-in>` says it calls the handler behind that entry
 *     directly. Both are recorded; only `via` exercises the way in.
 *   - `seen <where>` says where the check observes the outcome: one of
 *     ROUND_TRIP_SEEN. A component's `round-trip` REQUIRES it, and refuses
 *     `return`: a test that calls a function and checks only what it returns
 *     is not a round trip. Tag such a test `@keeps <reason>` or leave it
 *     untagged.
 *
 * The scanner cannot read what a test body does. `seen record` is the
 * author's claim that the test reads the stored record back; the validator
 * holds the FORM (the symbol exists, it has that obligation, the way in is
 * one it has, a round trip names where it is observed and that place is not
 * a return value) and nothing more.
 *
 * The tag is a comment, so the file's language does not matter. A line counts
 * when its first characters are a comment leader (CHECK_TAG_COMMENT_LEADERS)
 * and the comment's text starts with the tag word. In TypeScript and
 * JavaScript a tag also binds to the next `test(`, `it(` or `describe(` title
 * (for `it.each(table)('title', ...)` the title after the table);
 * everywhere else, and when no title follows, it speaks for the whole file.
 *
 *   - parseCheckTags reads one file's text.
 *   - scanCheckTags reads a list of test files (the caller decides what a
 *     test file is) and never follows a symbolic link or leaves the root.
 *   - validateCheckTags holds each `@covers` against the obligations its
 *     symbol really has. A tag that fails is returned with its file, line and
 *     the reason, and is not counted. Nothing is dropped silently.
 *
 * A tag says a check CLAIMS an obligation. It does not say the check passes.
 *
 * Cost: one pass over the lines of each file. A line without `@` costs one
 * `includes`; a tag line is cut at CHECK_TAG_LINE_MAX before any pattern runs;
 * a file over CHECK_TAG_MAX_FILE_BYTES is not read; a file keeps at most
 * CHECK_TAG_INVALID_PER_FILE invalid tags (the rest are counted).
 */

import * as fs from 'fs';
import * as path from 'path';
import { parseWayIn, readProjectText } from '@a-company/purpose-core';

/** A test file larger than this is not read. */
export const CHECK_TAG_MAX_FILE_BYTES = 2 * 1024 * 1024;
/** A tag line longer than this is reported as `too-long` and not parsed. */
export const CHECK_TAG_LINE_MAX = 400;
/** Invalid tags kept per file; `invalidTotal` has the full count. */
export const CHECK_TAG_INVALID_PER_FILE = 50;
/** `@covers` tags kept per file. */
export const CHECK_TAG_COVERS_PER_FILE = 500;
export const KEEPS_MIN_CHARS = 8;
export const KEEPS_MAX_CHARS = 200;
/** Lines looked at after a tag for the test title it binds to. */
const TITLE_LOOKAHEAD_LINES = 8;
const SHOWN_TEXT_MAX = 120;

/**
 * The comment leaders a tag line may start with, after optional indentation.
 * Covers C-family and JS/TS (`//`, `/*`, a `*` continuation line), shell,
 * Python, Ruby, YAML, TOML, Elixir and R (`#`), SQL, Lua and Haskell (`--`),
 * HTML, Vue, Svelte and Markdown (`<!--`), Lisp, Clojure and assembly (`;`),
 * and TeX, Erlang and MATLAB (`%`).
 */
export const CHECK_TAG_COMMENT_LEADERS: readonly string[] = Object.freeze(['//', '/*', '*', '#', '--', '<!--', ';', '%']);

/** Extensions whose tags bind to the next test title. */
const TITLE_EXTENSIONS: readonly string[] = ['.ts', '.tsx', '.mts', '.cts', '.js', '.jsx', '.mjs', '.cjs'];

export type CheckTagIssue =
  /** The line starts like a tag and does not have the fixed form. */
  | 'malformed'
  /** The line holds a character a reader cannot see, or one outside printable ASCII in a `@covers`. */
  | 'invisible-characters'
  /** The line is longer than CHECK_TAG_LINE_MAX, or a `@keeps` reason longer than KEEPS_MAX_CHARS. */
  | 'too-long'
  /** A `@keeps` reason shorter than KEEPS_MIN_CHARS. */
  | 'keeps-too-short'
  /** A second `@keeps` in one file, or the same `@covers` written twice for one test. */
  | 'duplicate'
  /** No declared symbol has this name. */
  | 'unknown-symbol'
  /** The symbol exists and has no obligation of this name. */
  | 'unknown-obligation'
  /** The symbol has the obligation, and not through this way in. */
  | 'unknown-way-in'
  /** The symbol's obligation exists once per way in: the tag must say `via <way-in>` or `behind <way-in>`. */
  | 'via-required'
  /** A `round-trip` tag with no `seen <where>`. */
  | 'seen-required'
  /** `seen` names a place that is not in ROUND_TRIP_SEEN. */
  | 'unknown-seen'
  /** `seen return` (or `value`): a return value alone is not a round trip. */
  | 'return-value-only';

export interface InvalidCheckTag {
  file: string;
  /** 1-based. */
  line: number;
  issue: CheckTagIssue;
  /** The tag as written, invisible characters removed, cut to 120 characters. */
  text: string;
  /** What would be valid, when that can be said in a few words. */
  hint?: string;
}

export interface CoverTag {
  /** 1-based. */
  line: number;
  symbol: string;
  /** The obligation's name: `round-trip`, `steps`, `allowed`, `refused`, `observed`, `entry`, or a situation id. */
  name: string;
  via?: string;
  /** With `via`: `real` when written `via` (the real entry), `handler` when written `behind` (the handler called directly). */
  through?: 'real' | 'handler';
  /** Where the check observes the outcome (`seen <where>`). */
  seen?: string;
  /** `<symbol>:<name>` or `<symbol>:<name> via <way-in>`: the obligation's key. `behind` and `seen` are not part of it. */
  key: string;
  /** JS/TS only: the title of the `test(`, `it(` or `describe(` that follows. */
  test?: string;
}

export interface ParsedCheckTags {
  covers: CoverTag[];
  keeps?: { line: number; reason: string };
  /** At most CHECK_TAG_INVALID_PER_FILE; `file` is filled in by the scanner. */
  invalid: Array<Omit<InvalidCheckTag, 'file'>>;
  invalidTotal: number;
}

/** Characters a reader cannot see: controls other than tab, format characters, private use, separators, variation selectors. */
const INVISIBLE = /[\u0000-\u0008\u000b-\u001f\u007f-\u009f\p{Cf}\p{Co}\p{Zl}\p{Zp}\u{FE00}-\u{FE0F}\u{E0100}-\u{E01EF}]/gu;
const NON_PRINTABLE_ASCII = /[^\x20-\x7e]/;
const COVERS_RE = /^@covers[ \t]+([#$^!~][A-Za-z0-9][A-Za-z0-9_.\-/]{0,119}):([a-z0-9]+(?:-[a-z0-9]+){0,15})(?:[ \t]+(via|behind)[ \t]+(\S.{0,220}))?$/;
const SEEN_RE = /[ \t]+seen[ \t]+([A-Za-z-]{1,24})$/;

/**
 * Where a check may say it observes an outcome: the mediums of spec B1, with
 * `output` for what a program prints or exits with (medium `program`). A
 * return value is not on the list.
 */
export const ROUND_TRIP_SEEN: readonly string[] = Object.freeze(['record', 'file', 'output', 'message', 'rendered', 'document', 'access']);
/** `seen` words that name a return value: refused with their own reason. */
const RETURN_WORDS: readonly string[] = ['return', 'returns', 'returned', 'value', 'result'];
const TITLE_RE = /^[ \t]*(?:test|it|describe)(?:\.[A-Za-z]{1,12}){0,3}\(\s*(['"`])(.{1,200}?)\1/;
/** `it.each(`, `test.each(`, `describe.each(` or the tagged-template form: the title is in the call that follows the table. */
const EACH_OPEN_RE = /^[ \t]*(?:test|it|describe)(?:\.[A-Za-z]{1,12}){0,2}\.each[(`]/;
/** The title after a table: `)('title',` or `` `('title', ``. The comma keeps a call inside a table row from reading as one. */
const EACH_TITLE_RE = /[)`]\s*\(\s*(['"`])(.{1,200}?)\1\s*,/;
/** Lines of an `.each` table looked through for its title. */
const EACH_TABLE_LOOKAHEAD_LINES = 80;

/** The key of an obligation, as a tag writes it and the map stores it. */
export function obligationKey(symbol: string, name: string, via?: string): string {
  return via ? `${symbol}:${name} via ${via}` : `${symbol}:${name}`;
}

/** The comment's text when `line` opens with a comment leader, else null. `line` is already cut to a bounded length. */
function commentText(line: string): string | null {
  let i = 0;
  while (i < line.length && (line[i] === ' ' || line[i] === '\t')) i++;
  const rest = line.slice(i);
  let lead = 0;
  if (rest.startsWith('<!--')) lead = 4;
  else if (rest.startsWith('//') || rest.startsWith('/*') || rest.startsWith('--')) lead = 2;
  else if (rest[0] === '*' || rest[0] === '#' || rest[0] === ';' || rest[0] === '%') lead = 1;
  else return null;
  // Repeated leader characters (`///`, `/**`, `##`, `;;`) are part of the leader.
  let j = lead;
  while (j < rest.length && (rest[j] === '/' || rest[j] === '*' || rest[j] === '#' || rest[j] === ';' || rest[j] === '%' || rest[j] === '-' || rest[j] === '!')) j++;
  while (j < rest.length && (rest[j] === ' ' || rest[j] === '\t')) j++;
  return rest.slice(j);
}

/** `covers`, `keeps`, or a near miss (`cover`, `keep`, another case) when the comment text opens with one; else null. */
function tagWord(text: string): { word: 'covers' | 'keeps'; exact: boolean } | null {
  if (text[0] !== '@') return null;
  let end = 1;
  while (end < text.length && end < 12 && /[A-Za-z]/.test(text[end])) end++;
  const written = text.slice(1, end);
  const lower = written.toLowerCase();
  const word = lower === 'covers' || lower === 'cover' ? 'covers' : lower === 'keeps' || lower === 'keep' ? 'keeps' : null;
  if (!word) return null;
  const next = text[end];
  const boundary = next === undefined || next === ' ' || next === '\t';
  return { word, exact: written === word && boundary };
}

function shown(text: string): string {
  const clean = text.replace(INVISIBLE, '').replace(/\s+/g, ' ').trim();
  return clean.length > SHOWN_TEXT_MAX ? `${clean.slice(0, SHOWN_TEXT_MAX - 1)}…` : clean;
}

/** Remove a block comment's closer and trailing space. */
function stripCloser(text: string): string {
  let t = text.trimEnd();
  if (t.endsWith('*/')) t = t.slice(0, -2).trimEnd();
  else if (t.endsWith('-->')) t = t.slice(0, -3).trimEnd();
  return t;
}

/**
 * Read the tags in one file's text. `titles` asks for the JS/TS title binding.
 * Linear in the text; never throws.
 */
export function parseCheckTags(content: string, opts: { titles?: boolean } = {}): ParsedCheckTags {
  const out: ParsedCheckTags = { covers: [], invalid: [], invalidTotal: 0 };
  if (!content.includes('@')) return out;
  const lines = content.split('\n');
  const bad = (line: number, issue: CheckTagIssue, text: string, hint?: string): void => {
    out.invalidTotal++;
    if (out.invalid.length < CHECK_TAG_INVALID_PER_FILE) out.invalid.push({ line, issue, text: shown(text), ...(hint ? { hint } : {}) });
  };
  const written = new Set<string>();

  for (let n = 0; n < lines.length; n++) {
    // A CRLF file's carriage return is a line end, not a hidden character.
    const raw = lines[n].endsWith('\r') ? lines[n].slice(0, -1) : lines[n];
    if (!raw.includes('@')) continue;
    // Bounded before any pattern: the candidate test reads only the head of the line.
    const head = raw.length > CHECK_TAG_LINE_MAX ? raw.slice(0, CHECK_TAG_LINE_MAX) : raw;
    INVISIBLE.lastIndex = 0;
    const hasInvisible = INVISIBLE.test(head);
    const probe = hasInvisible ? head.replace(INVISIBLE, '') : head;
    const text = commentText(probe);
    if (text === null) continue;
    const tag = tagWord(text);
    if (!tag) continue;

    if (raw.length > CHECK_TAG_LINE_MAX) {
      bad(n + 1, 'too-long', text, `a tag line is at most ${CHECK_TAG_LINE_MAX} characters`);
      continue;
    }
    if (hasInvisible) {
      bad(n + 1, 'invisible-characters', text, 'retype the tag: it holds a character that cannot be seen');
      continue;
    }
    const body = stripCloser(text);
    if (!tag.exact) {
      bad(n + 1, 'malformed', body, tag.word === 'covers' ? 'write @covers <symbol>:<obligation>[ via <way-in>]' : 'write @keeps <reason>');
      continue;
    }

    if (tag.word === 'keeps') {
      const reason = body.slice('@keeps'.length).trim();
      if (reason.length < KEEPS_MIN_CHARS) bad(n + 1, 'keeps-too-short', body, `the reason is at least ${KEEPS_MIN_CHARS} characters`);
      else if (reason.length > KEEPS_MAX_CHARS) bad(n + 1, 'too-long', body, `the reason is at most ${KEEPS_MAX_CHARS} characters`);
      else if (out.keeps) bad(n + 1, 'duplicate', body, `this file already has @keeps on line ${out.keeps.line}`);
      else out.keeps = { line: n + 1, reason };
      continue;
    }

    if (NON_PRINTABLE_ASCII.test(body)) {
      bad(n + 1, 'invisible-characters', body, 'a @covers tag is plain ASCII');
      continue;
    }
    // `seen <where>` is the last token; what is left is the symbol, the obligation and the way in.
    const seenMatch = SEEN_RE.exec(body);
    const seen = seenMatch ? seenMatch[1].toLowerCase() : undefined;
    const m = COVERS_RE.exec(seenMatch ? body.slice(0, seenMatch.index) : body);
    const way = m && m[4] !== undefined ? parseWayIn(m[4]) : null;
    if (!m || (m[4] !== undefined && !way)) {
      bad(n + 1, 'malformed', body, 'write @covers <symbol>:<obligation>[ via|behind <kind>:<id>][ seen <where>]');
      continue;
    }
    if (seen !== undefined && !ROUND_TRIP_SEEN.includes(seen)) {
      if (RETURN_WORDS.includes(seen)) {
        bad(n + 1, 'return-value-only', body, 'a check of a return value alone discharges nothing: use @keeps <reason>, or leave it untagged');
      } else {
        bad(n + 1, 'unknown-seen', body, `seen is one of: ${ROUND_TRIP_SEEN.join(', ')}`);
      }
      continue;
    }
    if (m[2] === 'round-trip' && seen === undefined) {
      bad(n + 1, 'seen-required', body, `a round trip says where it is observed: add seen <${ROUND_TRIP_SEEN.join('|')}>. A return value alone is @keeps, not a round trip`);
      continue;
    }
    const via = way?.text;
    const through = via ? (m[3] === 'behind' ? ('handler' as const) : ('real' as const)) : undefined;
    const key = obligationKey(m[1], m[2], via);

    let test: string | undefined;
    if (opts.titles) {
      for (let k = n + 1; k < lines.length && k <= n + TITLE_LOOKAHEAD_LINES; k++) {
        const next = lines[k].length > CHECK_TAG_LINE_MAX ? lines[k].slice(0, CHECK_TAG_LINE_MAX) : lines[k];
        if (next.trim() === '' || commentText(next) !== null) continue;
        const t = TITLE_RE.exec(next);
        if (t) test = t[2];
        else if (EACH_OPEN_RE.test(next)) {
          // `it.each(table)('title', fn)`: the title follows the table, on this line or where the table closes.
          for (let e = k; e < lines.length && e <= k + EACH_TABLE_LOOKAHEAD_LINES; e++) {
            const row = lines[e].length > CHECK_TAG_LINE_MAX ? lines[e].slice(0, CHECK_TAG_LINE_MAX) : lines[e];
            const each = EACH_TITLE_RE.exec(row);
            if (each) {
              test = each[2];
              break;
            }
            // Another test opens before a title was found: the table had none this pattern reads.
            if (e > k && /^[ \t]*(?:test|it|describe)\b/.test(row)) break;
          }
        }
        break;
      }
    }
    const dedupe = `${key}\u0000${through ?? ''}\u0000${test ?? ''}`;
    if (written.has(dedupe)) {
      bad(n + 1, 'duplicate', body, 'the same tag is written above for the same test');
      continue;
    }
    written.add(dedupe);
    if (out.covers.length < CHECK_TAG_COVERS_PER_FILE) {
      out.covers.push({
        line: n + 1,
        symbol: m[1],
        name: m[2],
        ...(via ? { via, through } : {}),
        ...(seen ? { seen } : {}),
        key,
        ...(test ? { test } : {}),
      });
    }
  }
  return out;
}

export interface CheckTagScan {
  /** Root-relative test file to what it carries. Only files with at least one tag line, valid or not. */
  files: Record<string, ParsedCheckTags & { titles: boolean }>;
  /** Test files read. */
  scanned: number;
  /** Test files not read: over the size cap, a symbolic link, unreadable, or outside the root. */
  skipped: string[];
  ms: number;
}

function insideRoot(rel: string): boolean {
  if (!rel || path.posix.isAbsolute(rel) || /^[A-Za-z]:/.test(rel) || rel.includes('\\')) return false;
  return !rel.split('/').some((seg) => seg === '..' || seg === '');
}

/**
 * Read the tags of each file in `testFiles` (root-relative, forward slashes).
 * A symbolic link is never read, a path that leaves the root is skipped, and
 * a file over the size cap is listed in `skipped`.
 */
export function scanCheckTags(rootDir: string, testFiles: readonly string[]): CheckTagScan {
  const started = Date.now();
  const root = path.resolve(rootDir);
  const out: CheckTagScan = { files: {}, scanned: 0, skipped: [], ms: 0 };
  for (const rel of testFiles) {
    if (!insideRoot(rel)) {
      out.skipped.push(rel);
      continue;
    }
    const abs = path.join(root, rel);
    let content: string;
    try {
      const st = fs.lstatSync(abs);
      if (!st.isFile() || st.size > CHECK_TAG_MAX_FILE_BYTES) {
        out.skipped.push(rel);
        continue;
      }
      content = readProjectText(abs, root, { maxBytes: CHECK_TAG_MAX_FILE_BYTES });
    } catch {
      out.skipped.push(rel);
      continue;
    }
    out.scanned++;
    const dot = rel.lastIndexOf('.');
    const titles = dot > rel.lastIndexOf('/') && TITLE_EXTENSIONS.includes(rel.slice(dot));
    const parsed = parseCheckTags(content, { titles });
    if (parsed.covers.length > 0 || parsed.keeps || parsed.invalidTotal > 0) out.files[rel] = { ...parsed, titles };
  }
  out.ms = Date.now() - started;
  return out;
}

/** What a symbol offers a tag: its obligation keys, their names, and the ways in its obligations run through. */
export interface TagTarget {
  keys: ReadonlySet<string>;
  names: ReadonlySet<string>;
  /** Names whose obligations exist once per way in. */
  viaNames: ReadonlySet<string>;
  waysIn: readonly string[];
}

export interface CheckFileEntry {
  /** The obligation keys this file's valid `@covers` tags name. Sorted, no duplicates. */
  covers: string[];
  keeps?: string;
  /** `test`: every tag binds to a test title (JS/TS). `file`: the tags speak for the whole file. */
  granularity: 'test' | 'file';
  /** Obligation key to the titles of the tests tagged with it, when bound. */
  tests?: Record<string, string[]>;
  /** The keys, among `covers`, this file reaches only `behind` the way in: the handler called directly. */
  behind?: string[];
  /** Obligation key to where the file says it observes the outcome (`seen`). */
  seen?: Record<string, string>;
}

export interface ValidatedCheckTags {
  /** Obligation key to the files tagged with it. For a key with a way in: the files that go through the real entry (`via`). */
  byObligation: Record<string, string[]>;
  /** Obligation key to the files that reach it only `behind` its way in. */
  behind: Record<string, string[]>;
  byFile: Record<string, CheckFileEntry>;
  invalid: InvalidCheckTag[];
  /** The full count; `invalid` holds at most `invalidCap` of them. */
  invalidTotal: number;
  valid: number;
}

const HINT_NAMES = 6;

/**
 * Hold every `@covers` against the index. `target(symbol)` returns what the
 * symbol offers, or null when no declared symbol has that exact name. A tag
 * that fails goes to `invalid` with its file and line; it is not counted in
 * either direction of the map.
 */
export function validateCheckTags(
  scan: CheckTagScan,
  target: (symbol: string) => TagTarget | null,
  invalidCap = 500,
): ValidatedCheckTags {
  const out: ValidatedCheckTags = { byObligation: {}, behind: {}, byFile: {}, invalid: [], invalidTotal: 0, valid: 0 };
  const bad = (tag: InvalidCheckTag): void => {
    out.invalidTotal++;
    if (out.invalid.length < invalidCap) out.invalid.push(tag);
  };
  const targets = new Map<string, TagTarget | null>();
  for (const file of Object.keys(scan.files).sort()) {
    const parsed = scan.files[file];
    for (const i of parsed.invalid) bad({ file, ...i });
    // Counted, with no line to show: the file's list was cut at its cap.
    out.invalidTotal += parsed.invalidTotal - parsed.invalid.length;

    const covers = new Set<string>();
    const real = new Set<string>();
    const seen: Record<string, string> = {};
    const tests: Record<string, string[]> = {};
    let unbound = 0;
    for (const c of parsed.covers) {
      let t = targets.get(c.symbol);
      if (t === undefined) targets.set(c.symbol, (t = target(c.symbol)));
      const text = `@covers ${c.key}`;
      if (!t) {
        bad({ file, line: c.line, issue: 'unknown-symbol', text, hint: `${c.symbol} is not a declared symbol` });
        continue;
      }
      if (!t.keys.has(c.key)) {
        const names = [...t.names].slice(0, HINT_NAMES).join(', ');
        if (!t.names.has(c.name)) {
          bad({ file, line: c.line, issue: 'unknown-obligation', text, hint: names ? `${c.symbol} has: ${names}` : `${c.symbol} has no obligations` });
        } else if (c.via) {
          bad({ file, line: c.line, issue: 'unknown-way-in', text, hint: t.waysIn.length > 0 ? `its ways in: ${t.waysIn.slice(0, HINT_NAMES).join(', ')}` : `${c.symbol}:${c.name} takes no way in` });
        } else if (t.viaNames.has(c.name)) {
          bad({ file, line: c.line, issue: 'via-required', text, hint: `add via <way-in> (the real entry) or behind <way-in> (the handler): ${t.waysIn.slice(0, HINT_NAMES).join(', ')}` });
        } else {
          bad({ file, line: c.line, issue: 'unknown-obligation', text, hint: names ? `${c.symbol} has: ${names}` : undefined });
        }
        continue;
      }
      out.valid++;
      covers.add(c.key);
      if (c.through !== 'handler') real.add(c.key);
      if (c.seen) seen[c.key] = c.seen;
      if (c.test) (tests[c.key] ??= []).push(c.test);
      else unbound++;
    }
    const behind = [...covers].filter((k) => !real.has(k)).sort();
    for (const key of covers) {
      const files = ((real.has(key) ? out.byObligation : out.behind)[key] ??= []);
      if (!files.includes(file)) files.push(file);
    }
    if (covers.size === 0 && !parsed.keeps) continue;
    const bound = Object.keys(tests).length > 0;
    out.byFile[file] = {
      covers: [...covers].sort(),
      ...(parsed.keeps ? { keeps: parsed.keeps.reason } : {}),
      granularity: parsed.titles && covers.size > 0 && unbound === 0 ? 'test' : 'file',
      ...(bound ? { tests } : {}),
      ...(behind.length > 0 ? { behind } : {}),
      ...(Object.keys(seen).length > 0 ? { seen } : {}),
    };
  }
  for (const key of Object.keys(out.byObligation)) out.byObligation[key].sort();
  for (const key of Object.keys(out.behind)) out.behind[key].sort();
  return out;
}
