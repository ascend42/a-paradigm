/**
 * The docs checker behind `paradigm docs check` (9.0, spec P4, #docs-check).
 *
 * It reads docs and looks for names of things that no longer exist:
 *
 *   command     `paradigm <command> [sub]` not registered in the CLI
 *   tool        `paradigm_<tool>` that is not a tool: a legacy per-op name or a removed family
 *   tool-op     a real tool named beside an op it does not have
 *   hook        a `paradigm-*.sh` script Paradigm does not ship
 *   config-key  a dotted config key the schema does not hold, or one 9.0 ignores
 *   version     a version older than the previous minor, on a line that presents it as current
 *
 * Pure: it takes the command tree and the file texts and returns findings.
 * Reading files and printing is index.ts. It never writes.
 *
 * What it cannot see: prose with no name in it. A sentence can be wrong about
 * behaviour and pass. That needs a person's read.
 */

import { ANCHOR_TOOLS, FAMILY_META } from '../../../../paradigm-mcp/src/tools/families.js';
import { LEGACY_TOOL_MAP, REMOVED_TOOL_MAP } from '../../../../paradigm-mcp/src/tools/legacy-tool-map.js';

export type DocsFindingKind = 'command' | 'tool' | 'tool-op' | 'hook' | 'config-key' | 'version';

export interface DocsFinding {
  file: string;
  line: number;
  /** The name as the doc wrote it. */
  name: string;
  kind: DocsFindingKind;
  /** What to write instead, when the checker knows. */
  suggestion?: string;
}

/** One node of the CLI's command tree, read from the commander program. */
export interface CommandNode {
  name: string;
  aliases: string[];
  /** The command takes its own positional arguments, so a following word may be one. */
  hasArgs: boolean;
  subs: CommandNode[];
}

/** The slice of a commander `Command` this reads. */
interface CommanderLike {
  name(): string;
  aliases(): string[];
  commands: readonly CommanderLike[];
  registeredArguments?: readonly unknown[];
  _args?: readonly unknown[];
}

/** The command tree as commander holds it. Read from the program, not from help text. */
export function commandTreeOf(program: CommanderLike): CommandNode {
  return {
    name: program.name(),
    aliases: program.aliases(),
    hasArgs: (program.registeredArguments ?? program._args ?? []).length > 0,
    subs: program.commands.map((c) => commandTreeOf(c)),
  };
}

const findSub = (node: CommandNode, word: string): CommandNode | undefined =>
  node.subs.find((s) => s.name === word || s.aliases.includes(word));

/**
 * Commands 9.0 removed, with what replaces each (`null`: nothing does).
 * Listed here as well as read from the tree, so a doc is held to 9.0 even
 * when it is checked with a CLI that still registers one of them.
 */
export const REMOVED_COMMANDS: Readonly<Record<string, string | null>> = Object.freeze({
  'agent sync': null,
  graduate: null,
  ambient: 'paradigm upkeep (rulings on notes) or paradigm relay (what agents reported)',
  'notebook promote': 'paradigm notebook add <agent> --trigger <kind:value> --context "<one line>" --snippet "<text>"',
});

/** Ops 9.0 removed from a family that still exists. */
export const REMOVED_OPS: Readonly<Record<string, Readonly<Record<string, string | null>>>> = Object.freeze({
  paradigm_ambient: {
    promote: "paradigm_notebook({op:'add'}) with a trigger",
    learn: null,
    learn_postflight: null,
    health: 'paradigm doctor',
    nominations: 'paradigm relay',
    engage: null,
  },
  paradigm_notebook: {
    promote: "paradigm_notebook({op:'add'}) with a trigger",
  },
  paradigm_agent: {
    expertise: null,
  },
});

/** Hook scripts Paradigm ships: the plugin's names and the names a project install writes. */
export const SHIPPED_HOOKS: readonly string[] = Object.freeze([
  'paradigm-common.sh',
  'paradigm-resolve.sh',
  'paradigm-delegation.sh',
  'paradigm-hook-monitor.sh',
  'paradigm-postwrite.sh',
  'paradigm-precommit.sh',
  'paradigm-session-start.sh',
  'paradigm-skill-used.sh',
  'paradigm-stop.sh',
  'paradigm-subagent-stop.sh',
  'paradigm-taskstop.sh',
  'paradigm-team-gate.sh',
]);

export const REMOVED_HOOKS: Readonly<Record<string, string | null>> = Object.freeze({
  'paradigm-prompt-gate.sh': null,
  'prompt-gate.sh': null,
  'paradigm-navigate-reminder.sh': null,
  'paradigm-pretooluse.sh': 'paradigm-team-gate.sh',
});

/** Config keys 9.0 no longer reads, with what replaces each. */
export const REMOVED_CONFIG_KEYS: Readonly<Record<string, string | null>> = Object.freeze({
  'mcp.tools.legacy_listing': null,
  'ambient.nomination-ttl-days': null,
  'ambient.debate-ttl-days': null,
  'learning.promotion': null,
  'rune.promotion': 'paradigm enforcement set <level>',
});

/**
 * Sections of `.paradigm/config.yaml` the checker knows the keys of. A dotted
 * name under one of these that is not listed is a finding. Sections not listed
 * here are not judged: the checker says nothing about a key it cannot look up.
 */
export interface ConfigKeys {
  [section: string]: readonly string[];
}

/** A line that says the thing is gone is history, not a claim that it exists. */
const HISTORY_LINE = /\b(removed?|removes|removal|gone|no longer|deleted?|deletes|retired?|replaced?|replaces|deprecated|formerly|used to|was called|renamed|instead of|not (?:a |in |an )|does not exist|do(?:es)? not have|never existed|before 9|until 9|in 8\.|8\.x|7\.x|legacy|old name|older|there is no|no such|not yet|planned|future|proposed|rejected)\b|\bno\b[^.]*\bexists\b/i;

/** A line that dates a version in the past is not presenting it as current. */
const VERSION_PAST = /\b(since|until|before|after|as of|in|from|added|introduced|shipped|fixed|landed|released|removed|deprecated|through|prior|was|were|upgrad\w*|migrat\w*|older|earlier|v?\d+\.\d+\.\d+\s*(?:->|→|to)\s*v?\d)\b/i;
const VERSION_CURRENT = /\b(current(?:ly)?|latest|now|today|installed|this (?:version|release)|you are (?:on|running)|running)\b/i;

const escapeRe = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

export interface CheckInputs {
  /** The CLI's command tree (`commandTreeOf(program)`). */
  tree: CommandNode;
  /** The installed CLI version, `major.minor.patch`. */
  version: string;
  /** Known config sections and their keys. Absent: only removed keys are reported. */
  configKeys?: ConfigKeys;
  /** Names to accept, each for every file or for files matching `file`. */
  allow?: readonly AllowEntry[];
}

export interface AllowEntry {
  name: string;
  /** A function that says whether the entry applies to this file. Absent: every file. */
  inFile?: (file: string) => boolean;
}

interface ToolTables {
  tools: Set<string>;
  ops: Map<string, Set<string>>;
}

let tables: ToolTables | null = null;

/** Every tool name 9.0 lists (default and on-demand), and each family's ops. */
export function toolTables(): ToolTables {
  if (tables) return tables;
  const tools = new Set<string>([...ANCHOR_TOOLS, ...FAMILY_META.map((f) => f.name)]);
  const ops = new Map<string, Set<string>>();
  for (const target of Object.values(LEGACY_TOOL_MAP)) {
    if (!target.op) continue;
    if (!ops.has(target.tool)) ops.set(target.tool, new Set());
    ops.get(target.tool)!.add(target.op);
  }
  tables = { tools, ops };
  return tables;
}

function familyForm(tool: string, op?: string): string {
  return op ? `${tool}({op:'${op}'})` : tool;
}

/** What a `paradigm_<name>` token is: a tool, a legacy name with its family form, a removed name, or unknown. */
function judgeTool(name: string): { ok: true } | { ok: false; suggestion?: string } {
  const { tools } = toolTables();
  if (tools.has(name)) return { ok: true };
  if (name in REMOVED_TOOL_MAP) {
    const to = REMOVED_TOOL_MAP[name];
    return { ok: false, suggestion: to ? familyForm(to.tool, to.op) : 'removed in 9.0; nothing replaces it' };
  }
  const legacy = LEGACY_TOOL_MAP[name];
  if (legacy) {
    if (legacy.tool === name && !legacy.op) return { ok: true };
    const removed = legacy.op ? REMOVED_OPS[legacy.tool]?.[legacy.op] : undefined;
    if (removed !== undefined) return { ok: false, suggestion: removed ?? 'removed in 9.0; nothing replaces it' };
    return { ok: false, suggestion: familyForm(legacy.tool, legacy.op) };
  }
  return { ok: false };
}

/** Is `version` older than the minor before `current`? For an `x.0` release every version of the previous major is recent. */
export function olderThanPreviousMinor(version: string, current: string): boolean {
  const [vM, vm] = version.split('.').map((n) => Number.parseInt(n, 10));
  const [cM, cm] = current.split('.').map((n) => Number.parseInt(n, 10));
  if ([vM, vm, cM, cm].some((n) => Number.isNaN(n))) return false;
  const [pM, pm] = cm > 0 ? [cM, cm - 1] : [cM - 1, 0];
  return vM < pM || (vM === pM && vm < pm);
}

/** Inline code spans of a line, with the column each starts at. */
function codeSpans(line: string): string[] {
  const spans: string[] = [];
  const re = /(`+)([^`]+?)\1(?!`)/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(line)) !== null) spans.push(m[2]);
  return spans;
}

const COMMAND_RE = /(?<![\w./@-])paradigm((?:[ \t]+[a-z][a-z0-9-]*)+)/g;
const TOOL_RE = /\bparadigm_[a-z0-9]+(?:_[a-z0-9]+)*\b/g;
const HOOK_RE = /(?<![\w/-])((?:paradigm-)?[a-z][a-z0-9-]*\.sh)\b/g;
const VERSION_RE = /(?<![\w.@/-])v?(\d{1,2}\.\d{1,3}\.\d{1,3})(?![\w-]|\.\d)/g;
/** Names that start like a tool and are something else (a config key, a fixture file stem). */
const NOT_TOOLS = new Set(['paradigm_schema', 'paradigm_tools_list', 'paradigm_tools']);
// Every white-space run is bounded (N13): three unbounded runs side by side took cubic time on a long run of spaces in a document.
const OP_NEAR_RE = /^\s{0,40}(?:\(\s{0,40}\{\s{0,40}op\s{0,40}:\s{0,40}['"]([a-z_]{1,60})['"]|`?[ \t]{0,40}\(?[ \t]{0,40}op\s{1,40}`?['"]?([a-z_]{1,60}))/;
/** What may stand before `paradigm` on a fenced line that is a command: nothing, a prompt, `npx`, or a list operator. Bounded runs (N13), and at most the last 400 characters of the line are looked at. */
const COMMAND_LEAD_RE = /^(?:[ \t]{0,80}(?:[$>#][ \t]{1,8})?(?:npx[ \t]{1,8})?|[^\n]{0,400}(?:&&|\|\||;)[ \t]{0,80})$/;

/**
 * Check one file's text. `markdown` decides how code is found: in a Markdown
 * file commands are read from inline code and fenced blocks; in any other
 * text file (YAML, JSON, plain text) from inline code only.
 */
export function checkText(file: string, text: string, inputs: CheckInputs, markdown = /\.mdx?$/i.test(file)): DocsFinding[] {
  const findings: DocsFinding[] = [];
  const allowed = (name: string): boolean =>
    (inputs.allow ?? []).some((a) => a.name === name && (!a.inFile || a.inFile(file)));
  const add = (line: number, name: string, kind: DocsFindingKind, suggestion?: string | null): void => {
    if (allowed(name)) return;
    if (findings.some((f) => f.line === line && f.name === name && f.kind === kind)) return;
    findings.push({ file, line, name, kind, ...(suggestion ? { suggestion } : {}) });
  };

  const lines = text.split(/\r?\n/);
  let fence: string | null = null;
  let off = false;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const n = i + 1;

    if (/<!--\s*docs-check:\s*off\s*-->/.test(line)) { off = true; continue; }
    if (/<!--\s*docs-check:\s*on\s*-->/.test(line)) { off = false; continue; }

    let inFence = false;
    if (markdown) {
      const f = /^\s*(```+|~~~+)/.exec(line);
      if (f) {
        if (fence === null) fence = f[1][0];
        else if (f[1][0] === fence) fence = null;
        continue;
      }
      inFence = fence !== null;
    }
    if (off) continue;

    const history = HISTORY_LINE.test(line);
    const code = inFence ? [line] : codeSpans(line);

    // ── commands ──
    if (!history) {
      for (const span of code) {
        COMMAND_RE.lastIndex = 0;
        let m: RegExpExecArray | null;
        while ((m = COMMAND_RE.exec(span)) !== null) {
          // In a fenced block only a line that reads as a command is taken: `paradigm x` at its start, after a prompt, or after `npx`/`&&`.
          if (inFence && !COMMAND_LEAD_RE.test(span.slice(Math.max(0, m.index - 400), m.index))) continue;
          const words = m[1].trim().split(/\s+/);
          let node = inputs.tree;
          const path: string[] = [];
          for (const word of words.slice(0, 3)) {
            const removedKey = [...path, word].join(' ');
            if (removedKey in REMOVED_COMMANDS) {
              add(n, `paradigm ${removedKey}`, 'command', REMOVED_COMMANDS[removedKey] ?? 'removed in 9.0; nothing replaces it');
              break;
            }
            const sub = findSub(node, word);
            if (!sub) {
              // A word after a command that takes arguments may be an argument; after a command with none and no subcommands it is not checked.
              if (path.length === 0 || (node.subs.length > 0 && !node.hasArgs)) add(n, `paradigm ${removedKey}`, 'command');
              break;
            }
            path.push(word);
            node = sub;
          }
        }
      }
    }

    // ── tools and ops (anywhere on the line: these names are unambiguous) ──
    TOOL_RE.lastIndex = 0;
    let t: RegExpExecArray | null;
    while ((t = TOOL_RE.exec(line)) !== null) {
      const name = t[0];
      // A longer identifier that only starts like a tool name (paradigm_tools_list.json, PARADIGM_X) is not one.
      if (/^[\w-]*\.(json|ya?ml|ts|js|md)\b/.test(line.slice(t.index + name.length - 1).replace(/^./, '')) ) continue;
      if (NOT_TOOLS.has(name)) continue;
      const verdict = judgeTool(name);
      if (!verdict.ok) {
        if (!history) add(n, name, 'tool', verdict.suggestion);
        continue;
      }
      const after = line.slice(t.index + name.length);
      const opMatch = OP_NEAR_RE.exec(after);
      const op = opMatch?.[1] ?? opMatch?.[2];
      if (!op || history) continue;
      const removed = REMOVED_OPS[name]?.[op];
      if (removed !== undefined) {
        add(n, `${name} op ${op}`, 'tool-op', removed ?? 'removed in 9.0; nothing replaces it');
        continue;
      }
      const ops = toolTables().ops.get(name);
      if (ops && !ops.has(op)) add(n, `${name} op ${op}`, 'tool-op', `ops: ${[...ops].sort().join(', ')}`);
    }

    // ── hook scripts ──
    if (!history) {
      HOOK_RE.lastIndex = 0;
      let h: RegExpExecArray | null;
      while ((h = HOOK_RE.exec(line)) !== null) {
        const name = h[1];
        if (name in REMOVED_HOOKS) add(n, name, 'hook', REMOVED_HOOKS[name] ?? 'removed in 9.0; nothing replaces it');
        else if (name.startsWith('paradigm-') && !SHIPPED_HOOKS.includes(name)) add(n, name, 'hook');
      }
    }

    // ── config keys (inline code and fenced lines only) ──
    if (!history) {
      for (const span of code) {
        for (const key of Object.keys(REMOVED_CONFIG_KEYS)) {
          if (new RegExp(`(?<![\\w.-])${escapeRe(key)}(?![\\w-])`).test(span)) add(n, key, 'config-key', REMOVED_CONFIG_KEYS[key] ?? 'ignored in 9.0; nothing replaces it');
        }
        // A dotted name is read as a config key only on a line that names config.yaml.
        if (inFence || !inputs.configKeys || !/config\.yaml/.test(line)) continue;
        const dotted = /^([a-z][a-z-]*)\.([a-zA-Z][\w-]*)(?:\.[\w-]+)*:?$/.exec(span.trim());
        if (!dotted || /\.(md|ya?ml|json|ts|js|sh|txt)$/.test(span.trim())) continue;
        const known = inputs.configKeys[dotted[1]];
        const full = span.trim().replace(/:$/, '');
        if (known && !known.includes(dotted[2]) && !(full in REMOVED_CONFIG_KEYS)) add(n, full, 'config-key', `keys of ${dotted[1]}: ${[...known].sort().join(', ')}`);
      }
    }

    // ── versions presented as current ──
    if (VERSION_CURRENT.test(line) && !VERSION_PAST.test(line.replace(VERSION_CURRENT, ''))) {
      VERSION_RE.lastIndex = 0;
      let v: RegExpExecArray | null;
      while ((v = VERSION_RE.exec(line)) !== null) {
        // The version must be Paradigm's own (the word just before it), and not a minimum (`8.0.0+`, `>= 8.0.0`).
        if (!/paradigm(?:\s+(?:cli|version|is|at|v))*\s*v?$/i.test(line.slice(0, v.index)) || /(?:>=?|at least)\s*$/i.test(line.slice(0, v.index)) || line[v.index + v[0].length] === '+') continue;
        if (olderThanPreviousMinor(v[1], inputs.version)) add(n, v[1], 'version', inputs.version);
      }
    }
  }
  return findings;
}

/** The first lines of a document say it is a record of the past. */
export function markedHistory(text: string): boolean {
  const head = text.split(/\r?\n/, 15).join('\n');
  return /<!--\s*docs-check:\s*history\s*-->/.test(head)
    || /^\W*(?:status|state)\W+.*\b(superseded|historical|archived|withdrawn|shipped in|closed)\b/im.test(head);
}

export function countByKind(findings: readonly DocsFinding[]): Record<string, number> {
  const by: Record<string, number> = {};
  for (const f of findings) by[f.kind] = (by[f.kind] ?? 0) + 1;
  return by;
}
