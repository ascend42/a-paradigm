/**
 * The medium map (#medium-map): which agent types can observe which medium,
 * and which files' outcomes live in which medium.
 *
 * A medium is where an outcome exists (spec B1: program, record, file,
 * rendered, message, document, access). An agent that cannot observe a medium
 * cannot judge an outcome in it: a builder reading markup has not seen a
 * rendered state. The map ships with a default and a project overrides it in
 * `.paradigm/config.yaml`:
 *
 *   mediums:
 *     judges:                       # medium -> the agent types that can observe it
 *       rendered: [atelier-mika]    # replaces the shipped list for that medium
 *       access: [security, tester]
 *     map:                          # file class -> medium; first match wins,
 *       - { glob: "**\/*.{tsx,vue}", medium: rendered }   # before the shipped default
 *       - { glob: "db/**", medium: record }
 *
 * The reader is tolerant: a value it cannot use is left out and listed in
 * `ignored`, and nothing here throws on any config. Three things read the map:
 *
 *   - `judgesFor` and `mediumGaps` / `mediumAdvisory`: pure. The start brief
 *     calls `mediumAdvisory` for the launch advisory (the way up): one line to
 *     the coordinator when an agent type was handed an obligation in a medium
 *     it cannot observe, naming the types that can;
 *   - `mediumDoctorRows`: doctor's one-judge measure, the mediums this
 *     project's obligations and situations use that no agent on the roster
 *     can judge. A measurement: it never changes what doctor returns;
 *   - `mediumOfFile` (#note-triggers), handed `readMediumMap(root).files`.
 */

import * as fs from 'fs';
import * as path from 'path';
import * as yaml from 'js-yaml';
import { MEDIUMS, type Medium, readProjectText } from '@a-company/purpose-core';
import { aggregateFromDirectory, symbolObligations, type SymbolEntry } from '@a-company/premise-core';
import { loadProjectRoster } from './agent-loader.js';
import { DEFAULT_ROSTER, globToRegExp, isNoteGlob, mediumOfFile, type MediumFileRule } from './note-triggers.js';

export type MediumJudges = Record<Medium, string[]>;

/**
 * The shipped default: the agent types of the default roster that can observe
 * each medium. Equal to the `judges` lists of the six templates
 * (packages/paradigm/templates/agents), held so by a test.
 */
export const DEFAULT_MEDIUM_JUDGES: Readonly<MediumJudges> = Object.freeze({
  program: ['tester', 'builder'],
  record: ['tester', 'builder'],
  file: ['tester', 'builder'],
  message: ['tester'],
  rendered: ['designer'],
  access: ['security', 'tester'],
  document: ['reviewer', 'architect'],
});

/** A medium a config may write that is not in the closed list: `output` is what a program prints or exits with, the medium `program`. */
const MEDIUM_ALIASES: Readonly<Record<string, Medium>> = Object.freeze({ output: 'program' });

export const MEDIUM_JUDGES_MAX = 16;
export const MEDIUM_RULES_MAX = 64;
export const MEDIUM_IGNORED_MAX = 20;
const BRACE_EXPANSION_MAX = 32;
const AGENT_TYPE_RE = /^[A-Za-z][A-Za-z0-9:_-]{0,63}$/;

export type MediumIgnoredIssue =
  | 'not-a-map'
  | 'not-a-list'
  | 'unknown-key'
  | 'unknown-medium'
  | 'not-an-agent-type'
  | 'not-a-rule'
  | 'not-a-glob'
  | 'kind-rule-not-read'
  | 'too-many';

/** One value of `mediums:` the reader left out, with where it was. Never the value itself beyond a short printable cut. */
export interface MediumIgnored {
  at: string;
  issue: MediumIgnoredIssue;
  value?: string;
}

export interface MediumMap {
  judges: MediumJudges;
  /** The project's file-class rules, compiled. Tried before the shipped default. */
  files: MediumFileRule[];
  /** What the reader could not use. At most MEDIUM_IGNORED_MAX; `ignoredTotal` counts all. */
  ignored: MediumIgnored[];
  ignoredTotal: number;
  /** `config`: the project's config.yaml holds a `mediums:` value. */
  source: 'default' | 'config';
}

function defaultJudges(): MediumJudges {
  const out = {} as MediumJudges;
  for (const m of MEDIUMS) out[m] = [...DEFAULT_MEDIUM_JUDGES[m]];
  return out;
}

/** The shipped default, as a fresh map. */
export function defaultMediumMap(): MediumMap {
  return { judges: defaultJudges(), files: [], ignored: [], ignoredTotal: 0, source: 'default' };
}

/** A value as it may be shown: printable ASCII, one line, short. */
function shown(value: unknown): string {
  let text: string;
  try {
    text = typeof value === 'string' ? value : JSON.stringify(value) ?? String(value);
  } catch {
    text = String(value);
  }
  return text.replace(/[^\x20-\x7e]/g, '?').slice(0, 40);
}

function mediumOfName(name: unknown): Medium | null {
  if (typeof name !== 'string') return null;
  if ((MEDIUMS as readonly string[]).includes(name)) return name as Medium;
  return Object.prototype.hasOwnProperty.call(MEDIUM_ALIASES, name) ? MEDIUM_ALIASES[name] : null;
}

/** `a/{b,c}/*.{ts,tsx}` to its plain globs. One level of braces, no nesting; null when it is not that. */
function expandBraces(glob: string): string[] | null {
  let out = [''];
  let i = 0;
  while (i < glob.length) {
    const open = glob.indexOf('{', i);
    if (open < 0) {
      if (glob.indexOf('}', i) >= 0) return null;
      out = out.map((o) => o + glob.slice(i));
      break;
    }
    const close = glob.indexOf('}', open);
    const inner = close < 0 ? '' : glob.slice(open + 1, close);
    if (close < 0 || inner.includes('{') || glob.slice(i, open).includes('}')) return null;
    const parts = inner.split(',');
    if (parts.some((p) => p === '')) return null;
    const head = glob.slice(i, open);
    const next: string[] = [];
    for (const o of out) for (const p of parts) next.push(o + head + p);
    if (next.length > BRACE_EXPANSION_MAX) return null;
    out = next;
    i = close + 1;
  }
  return out;
}

/** The `agent type` a hook or a roster names, without the plugin namespace: `paradigm:builder` is `builder`. */
export function bareAgentType(agentType: unknown): string {
  if (typeof agentType !== 'string') return '';
  return agentType.startsWith('paradigm:') ? agentType.slice('paradigm:'.length) : agentType;
}

/**
 * The value of `mediums:` as a map. Tolerant: any value at all gives a map,
 * with the shipped default wherever the value says nothing usable, and what
 * was left out listed in `ignored`. `undefined` and `null` are the default.
 */
export function parseMediumMap(raw: unknown): MediumMap {
  const map = defaultMediumMap();
  if (raw === undefined || raw === null) return map;
  map.source = 'config';
  const ignore = (at: string, issue: MediumIgnoredIssue, value?: unknown): void => {
    map.ignoredTotal++;
    if (map.ignored.length < MEDIUM_IGNORED_MAX) map.ignored.push({ at, issue, ...(value !== undefined ? { value: shown(value) } : {}) });
  };
  if (typeof raw !== 'object' || Array.isArray(raw)) {
    ignore('mediums', 'not-a-map', raw);
    return map;
  }
  const top = raw as Record<string, unknown>;
  for (const key of Object.keys(top)) if (key !== 'judges' && key !== 'map') ignore(`mediums.${shown(key)}`, 'unknown-key');

  const judges = top.judges;
  if (judges !== undefined && judges !== null) {
    if (typeof judges !== 'object' || Array.isArray(judges)) ignore('mediums.judges', 'not-a-map', judges);
    else {
      const set = new Set<Medium>();
      for (const key of Object.keys(judges as Record<string, unknown>)) {
        const medium = mediumOfName(key);
        const at = `mediums.judges.${shown(key)}`;
        if (!medium) {
          ignore(at, 'unknown-medium');
          continue;
        }
        const value = (judges as Record<string, unknown>)[key];
        const list = typeof value === 'string' ? [value] : value;
        if (!Array.isArray(list)) {
          ignore(at, 'not-a-list', value);
          continue;
        }
        // The first list for a medium replaces the shipped one; `output` and `program` together add up.
        const types: string[] = set.has(medium) ? map.judges[medium] : [];
        for (const item of list) {
          const type = typeof item === 'string' ? bareAgentType(item.trim()) : '';
          if (!type || !AGENT_TYPE_RE.test(type)) ignore(at, 'not-an-agent-type', item);
          else if (types.length >= MEDIUM_JUDGES_MAX) ignore(at, 'too-many', item);
          else if (!types.includes(type)) types.push(type);
        }
        map.judges[medium] = types;
        set.add(medium);
      }
    }
  }

  const rules = top.map;
  if (rules !== undefined && rules !== null) {
    if (!Array.isArray(rules)) ignore('mediums.map', 'not-a-list', rules);
    else {
      rules.forEach((rule, i) => {
        const at = `mediums.map[${i}]`;
        if (!rule || typeof rule !== 'object' || Array.isArray(rule)) return ignore(at, 'not-a-rule', rule);
        const r = rule as Record<string, unknown>;
        const medium = mediumOfName(r.medium);
        if (!medium) return ignore(at, 'unknown-medium', r.medium);
        // A symbol's medium comes from its kind (a gate is `access`, a signal `message`): a `kind` rule changes nothing in 9.0.
        if (r.glob === undefined && r.kind !== undefined) return ignore(at, 'kind-rule-not-read', r.kind);
        const globs = typeof r.glob === 'string' && r.glob.length <= 200 ? expandBraces(r.glob) : null;
        if (!globs || globs.length === 0 || !globs.every(isNoteGlob)) return ignore(at, 'not-a-glob', r.glob);
        for (const glob of globs) {
          if (map.files.length >= MEDIUM_RULES_MAX) return ignore(at, 'too-many', glob);
          map.files.push({ glob, medium, re: globToRegExp(glob) });
        }
      });
    }
  }
  return map;
}

let cached: { file: string; mtimeMs: number; size: number; map: MediumMap } | null = null;

/**
 * The medium map of the project at `rootDir`: its `mediums:` over the shipped
 * default. A missing, unreadable or unparseable config is the default.
 * Read-only; one stat per call, and a parse only when the file changed.
 */
export function readMediumMap(rootDir: string): MediumMap {
  const file = path.join(path.resolve(rootDir), '.paradigm', 'config.yaml');
  try {
    const st = fs.statSync(file);
    if (cached && cached.file === file && cached.mtimeMs === st.mtimeMs && cached.size === st.size) return cached.map;
    const parsed = yaml.load(readProjectText(file, rootDir)) as unknown;
    const raw = parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? (parsed as Record<string, unknown>).mediums : undefined;
    const map = parseMediumMap(raw);
    cached = { file, mtimeMs: st.mtimeMs, size: st.size, map };
    return map;
  } catch {
    return defaultMediumMap();
  }
}

/** The medium of a file under this map: the project's rules first, the shipped default otherwise. */
export function mediumOf(file: string, config: MediumMap): Medium {
  return mediumOfFile(file, config.files);
}

/**
 * The agent types that can judge an outcome in `medium`, in the map's order.
 * With a roster, only those on it (a roster may name `paradigm:designer` or
 * `designer`); with `null`, every mapped type. Pure.
 */
export function judgesFor(medium: Medium, roster: readonly string[] | null | undefined, config: MediumMap = defaultMediumMap()): string[] {
  const mapped = config.judges[medium] ?? [];
  if (!roster) return [...mapped];
  const on = new Set(roster.filter((r) => typeof r === 'string').map(bareAgentType));
  return mapped.filter((type) => on.has(type));
}

/** The mediums `agentType` can observe under this map. Empty for a type the map does not name. */
export function mediumsOf(agentType: string, config: MediumMap = defaultMediumMap()): Medium[] {
  const type = bareAgentType(agentType);
  return MEDIUMS.filter((m) => (config.judges[m] ?? []).includes(type));
}

export interface MediumGap {
  medium: Medium;
  /** The ids of the obligations in that medium, in the order given. */
  items: string[];
  /** The agent types the map says can judge it. Empty when the map names none. */
  judges: string[];
}

/** What `mediumGaps` reads of an obligation: #obligations' Obligation and premise-core's ObligationSpec both fit. */
export interface MediumBearing {
  id?: string;
  key?: string;
  medium?: Medium;
  mediums?: readonly Medium[];
}

/**
 * The mediums among `obligations` that `agentType` cannot observe, each with
 * the types that can. Empty when every obligation is in a medium the type
 * judges, when no obligation names a medium, and when the map does not name
 * the type at all (`general-purpose`, `Explore`: the map says nothing about
 * what they can observe, so nothing is claimed). Pure.
 */
export function mediumGaps(obligations: readonly MediumBearing[], agentType: string, config: MediumMap = defaultMediumMap()): MediumGap[] {
  const own = new Set<Medium>(mediumsOf(agentType, config));
  if (own.size === 0 || !Array.isArray(obligations)) return [];
  const gaps = new Map<Medium, MediumGap>();
  obligations.forEach((o, i) => {
    if (!o || typeof o !== 'object') return;
    const named: readonly unknown[] = Array.isArray(o.mediums) && o.mediums.length > 0 ? o.mediums : [o.medium];
    const mediums = named.filter((m): m is Medium => (MEDIUMS as readonly unknown[]).includes(m));
    for (const medium of mediums) {
      if (own.has(medium)) continue;
      let gap = gaps.get(medium);
      if (!gap) gaps.set(medium, (gap = { medium, items: [], judges: [...(config.judges[medium] ?? [])] }));
      const id = typeof o.id === 'string' && o.id ? o.id : typeof o.key === 'string' && o.key ? o.key : `#${i + 1}`;
      if (!gap.items.includes(id)) gap.items.push(id);
    }
  });
  return MEDIUMS.filter((m) => gaps.has(m)).map((m) => gaps.get(m)!);
}

const ADVISORY_MEDIUMS = 3;
const ADVISORY_ITEMS = 3;
const ADVISORY_MAX = 240;
/** What an advisory line may hold: the characters of a pending line (#receipt PENDING_LINE). */
const ADVISORY_SAFE = /[^A-Za-z0-9 .,:;()#$^!~_/@=+-]/g;

/**
 * The launch advisory (the way up): ONE line for the coordinator when the
 * start brief was built for an agent type that cannot observe the medium of
 * an obligation in it, naming the medium and the types that can. Null when
 * there is no gap. Advice only: nothing is blocked. Pure.
 *
 *   Medium: paradigm:builder cannot observe rendered (o2, o3); designer can judge it.
 */
export function mediumAdvisory(obligations: readonly MediumBearing[], agentType: string, config: MediumMap = defaultMediumMap()): string | null {
  const gaps = mediumGaps(obligations, agentType, config);
  if (gaps.length === 0) return null;
  const parts = gaps.slice(0, ADVISORY_MEDIUMS).map((g) => {
    const ids = g.items.slice(0, ADVISORY_ITEMS).join(', ') + (g.items.length > ADVISORY_ITEMS ? `, +${g.items.length - ADVISORY_ITEMS}` : '');
    const who = g.judges.length > 0 ? `${g.judges.join(' or ')} can judge it` : 'no agent type is mapped to it';
    return `${g.medium} (${ids}); ${who}`;
  });
  const more = gaps.length > ADVISORY_MEDIUMS ? ` (+${gaps.length - ADVISORY_MEDIUMS} more mediums)` : '';
  const text = `Medium: ${agentType} cannot observe ${parts.join('. Nor ')}.${more}`;
  return text.replace(ADVISORY_SAFE, '').slice(0, ADVISORY_MAX);
}

// ── Doctor ──

export interface MediumDoctorRow {
  name: string;
  status: 'ok' | 'warn' | 'info';
  message: string;
  fix?: string;
}

export interface MediumUse {
  medium: Medium;
  /** Obligations and situations of declared symbols whose outcome is in this medium. */
  count: number;
  /** The agent types on the roster that can judge it. */
  judges: string[];
}

/** How many obligations each medium has among `symbols`, and who on `roster` can judge each. Mediums nothing uses are left out. Pure. */
export function mediumUse(symbols: readonly SymbolEntry[], roster: readonly string[] | null, config: MediumMap = defaultMediumMap()): MediumUse[] {
  const counts = new Map<Medium, number>();
  for (const entry of symbols) {
    let specs: ReturnType<typeof symbolObligations> = [];
    try {
      specs = symbolObligations(entry);
    } catch {
      continue;
    }
    for (const spec of specs) {
      for (const medium of spec.mediums && spec.mediums.length > 0 ? spec.mediums : [spec.medium]) {
        if (medium && (MEDIUMS as readonly string[]).includes(medium)) counts.set(medium, (counts.get(medium) ?? 0) + 1);
      }
    }
  }
  return MEDIUMS.filter((m) => counts.has(m)).map((m) => ({ medium: m, count: counts.get(m)!, judges: judgesFor(m, roster, config) }));
}

/**
 * Doctor's one-judge measure. One row, `Medium judges`: the mediums this
 * project's obligations and situations use, and any of them no agent on the
 * roster can judge (a `rendered` expectation with no designer). A second row
 * only when `mediums:` held values the reader left out. Both are
 * measurements: doctor marks them `measure`, so a `warn` here never changes
 * what doctor returns. Read-only. The roster is `.paradigm/roster.yaml`, or
 * the default six when the project has none.
 */
export async function mediumDoctorRows(
  rootDir: string,
  given: { symbols?: readonly SymbolEntry[]; roster?: readonly string[] | null } = {},
): Promise<MediumDoctorRow[]> {
  const root = path.resolve(rootDir);
  const config = readMediumMap(root);
  const roster = given.roster !== undefined ? given.roster : loadProjectRoster(root);
  const active = Array.isArray(roster) ? roster : [...DEFAULT_ROSTER];
  const symbols = given.symbols ?? (await aggregateFromDirectory(root)).symbols;
  const use = mediumUse(symbols, active, config);
  const rows: MediumDoctorRow[] = [];
  const unjudged = use.filter((u) => u.judges.length === 0);
  if (use.length === 0) {
    rows.push({ name: 'Medium judges', status: 'ok', message: 'no obligation names a medium yet' });
  } else if (unjudged.length === 0) {
    rows.push({ name: 'Medium judges', status: 'ok', message: `${use.length} medium${use.length === 1 ? '' : 's'} in use (${use.map((u) => `${u.medium} ${u.count}`).join(', ')}); each has a judge on the roster` });
  } else {
    const parts = unjudged.map((u) => {
      const mapped = config.judges[u.medium] ?? [];
      return `${u.medium} (${u.count} obligation${u.count === 1 ? '' : 's'}; ${mapped.length > 0 ? `mapped to ${mapped.join(', ')}, not on the roster` : 'mapped to no agent type'})`;
    });
    rows.push({
      name: 'Medium judges',
      status: 'warn',
      message: `no agent on the roster can judge: ${parts.join('; ')}`,
      fix: 'add a mapped agent to .paradigm/roster.yaml, or name one that can observe the medium under mediums.judges in .paradigm/config.yaml',
    });
  }
  if (config.ignoredTotal > 0) {
    const listed = config.ignored.slice(0, 5).map((i) => `${i.at} (${i.issue})`).join(', ');
    rows.push({
      name: 'Medium map',
      status: 'warn',
      message: `${config.ignoredTotal} value${config.ignoredTotal === 1 ? '' : 's'} under mediums: in .paradigm/config.yaml ${config.ignoredTotal === 1 ? 'was' : 'were'} ignored: ${listed}${config.ignoredTotal > 5 ? ', ...' : ''}`,
      fix: `mediums are ${MEDIUMS.join(', ')}; judges is medium: [agent types]; map is a list of { glob, medium }`,
    });
  }
  return rows;
}
