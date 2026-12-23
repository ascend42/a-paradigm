/**
 * Legacy tool-name rewrite (8.3.0) — the pure text transform behind the
 * `legacy-tool-names` migration (`paradigm migrate`). Shared so other callers
 * (e.g. a repo codemod script) can reuse it.
 *
 * Rewrites pre-7.13 `paradigm_<family>_<op>` names to the family form:
 *   - prose / docs:      paradigm_lore_record            → paradigm_lore({op:'record'})
 *   - call sites:        paradigm_lore_record({ a: 1 })  → paradigm_lore({op:'record', a: 1 })
 *                        paradigm_lore_record()          → paradigm_lore({op:'record'})
 *   - permission names:  mcp__paradigm__paradigm_lore_record → mcp__paradigm__paradigm_lore
 *   - folded anchors:    paradigm_plugin_check           → paradigm_status({check:'plugins'})
 * `form: 'dotted'` writes `paradigm_lore.record` instead (YAML-safe; habits and
 * #tool-family canonicalizeToolRef accept it).
 *
 * 9.0 also rewrites the per-op names of a removed family that has a replacement
 * (paradigm_assessment_record → paradigm_lore({op:'record'})).
 *
 * Idempotent: the output contains no renamed legacy name. NO runtime imports
 * beyond the legacy map — keep this file importable standalone.
 */
import { LEGACY_TOOL_MAP, REMOVED_TOOL_MAP, type LegacyToolTarget } from './legacy-tool-map.js';

export interface LegacyRewriteOptions {
  /** 'call' (default): family({op:'x'}); 'dotted': family.x */
  form?: 'call' | 'dotted';
  /** Quote for op / arg values in the call form (default "'") */
  quote?: "'" | '"';
}

export interface LegacyRewriteResult {
  text: string;
  /** Legacy names replaced, with counts */
  replaced: Record<string, number>;
}

/** Map entries whose name actually changed (anchors / same-name families excluded). */
export function renamedLegacyTools(map: Record<string, LegacyToolTarget> = LEGACY_TOOL_MAP): Record<string, LegacyToolTarget> {
  const out: Record<string, LegacyToolTarget> = {};
  for (const [k, t] of Object.entries(map)) if (t.tool !== k || t.args) out[k] = t;
  return out;
}

let cached: { re: RegExp; entries: Record<string, LegacyToolTarget> } | null = null;
/**
 * The per-op names of a family 9.0 removed that have a replacement
 * (paradigm_assessment_record → paradigm_lore record). The bare family name
 * and a name nothing replaces are left for a person: there is no one text to
 * put in their place.
 */
function removedWithReplacement(): Record<string, LegacyToolTarget> {
  const out: Record<string, LegacyToolTarget> = {};
  for (const [k, t] of Object.entries(REMOVED_TOOL_MAP)) if (t && t.op) out[k] = t;
  return out;
}

function matcher(): { re: RegExp; entries: Record<string, LegacyToolTarget> } {
  if (!cached) {
    const entries = { ...renamedLegacyTools(), ...removedWithReplacement() };
    const alt = Object.keys(entries).sort((a, b) => b.length - a.length).join('|');
    // `_` allowed before the name so `mcp__<server>__<name>` permission strings match.
    // Groups: 1 = name, 2 = call opener `(` + `{` (args follow), 3 = empty call `()`/`({})`.
    cached = { re: new RegExp(`(?<![A-Za-z0-9])(${alt})(?![A-Za-z0-9_])(?:(\\(\\s*\\{(?!\\s*\\}))\\s*|(\\(\\s*(?:\\{\\s*\\}\\s*)?\\)))?`, 'g'), entries };
  }
  return cached;
}

function pairs(t: LegacyToolTarget, q: string): string[] {
  return [
    ...(t.op ? [`op:${q}${t.op}${q}`] : []),
    ...Object.entries(t.args ?? {}).map(([k, v]) => `${k}:${q}${v}${q}`),
  ];
}

/** True when `text` names any renamed legacy tool. */
export function hasLegacyToolNames(text: string): boolean {
  const { re } = matcher();
  re.lastIndex = 0;
  const hit = re.test(text);
  re.lastIndex = 0;
  return hit;
}

export function rewriteLegacyToolNames(text: string, opts: LegacyRewriteOptions = {}): LegacyRewriteResult {
  const { re, entries } = matcher();
  const q = opts.quote ?? "'";
  const replaced: Record<string, number> = {};
  const out = text.replace(re, (_whole: string, name: string, opener: string | undefined, emptyCall: string | undefined, offset: number) => {
    const t = entries[name];
    replaced[name] = (replaced[name] ?? 0) + 1;
    const before = text.slice(Math.max(0, offset - 2), offset);
    // Permission / qualified name (mcp__server__paradigm_x_y): a tool NAME, op dropped.
    if (before === '__') return t.tool + (opener ?? '') + (emptyCall ?? '');
    const p = pairs(t, q);
    if (opts.form === 'dotted' && !opener && !emptyCall) return t.op ? `${t.tool}.${t.op}` : t.tool;
    if (opener) return p.length ? `${t.tool}({${p.join(', ')}, ` : `${t.tool}({`;
    if (p.length === 0) return emptyCall ? `${t.tool}()` : t.tool;
    return `${t.tool}({${p.join(', ')}})`;
  });
  return { text: out, replaced };
}
