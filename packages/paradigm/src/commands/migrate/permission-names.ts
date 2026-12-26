/**
 * Legacy permission names (9.0.1) — the `.claude/settings.json` and
 * `.claude/settings.local.json` permission lists (allow, deny, ask) may hold
 * retired per-operation tool names, e.g. `mcp__paradigm__paradigm_lore_record`.
 * This step rewrites each one to its family form where the legacy map knows
 * the replacement, drops a rewritten entry the list already has, and lists the
 * retired names with no replacement, leaving them as they are.
 *
 * A family form grants every op of the family, so in the ALLOW list it lets
 * Claude do more than the person approved (`lore_record` becomes all of lore,
 * `delete` included). Such an entry is left and listed for a person, unless
 * they said yes to it: the prompt of an interactive `paradigm migrate`, or
 * `--allow-wider-permissions`. In deny and ask a wider entry only restricts
 * more, and leaving the retired name would drop the restriction, so those are
 * rewritten as before.
 *
 * Only the permission lists change: every other key of the file is kept, and
 * the file's indentation and trailing newline are kept as far as JSON allows.
 * A file that is a symbolic link, or does not parse, is left and named. Each
 * changed file is copied to the run's backup folder before it is written.
 * Idempotent: a second run finds no retired name to rewrite.
 */
import * as fs from 'fs';
import * as path from 'path';
import type { MigrationApplyResult, MigrationCheckResult, MigrationContext, MigrationStep, WorklistItem } from './types.js';
import { backupFile, contextFor } from './detector.js';
import { WIDER_PERMISSION, WIDER_PERMISSIONS_FLAG } from './wider-permissions.js';
import { LEGACY_TOOL_MAP, REMOVED_TOOL_MAP } from '../../../../paradigm-mcp/src/tools/legacy-tool-map.js';
import { renamedLegacyTools } from '../../../../paradigm-mcp/src/tools/legacy-tool-rewrite.js';
import { unsafeReason, writeStateFile } from '../../../../paradigm-mcp/src/utils/safe-write.js';

const SETTINGS_FILES = ['settings.json', 'settings.local.json'] as const;
const LISTS = ['allow', 'deny', 'ask'] as const;
const NAME_RE = /^(mcp__\S*?__)?(paradigm_[a-z0-9_]+)$/;

/** The family form of a retired name, `'none'` when nothing replaces it, null when the name is not retired. */
function replacementFor(bare: string): string | 'none' | null {
  const renamed = renamedLegacyTools()[bare];
  if (renamed) return renamed.tool;
  if (bare in REMOVED_TOOL_MAP) {
    const t = REMOVED_TOOL_MAP[bare];
    return t && t.op ? t.tool : 'none';
  }
  return null;
}

/** The ops a family entry grants besides the one the retired name granted. Empty when the tool was only renamed. */
function alsoGrants(bare: string, tool: string): string[] {
  const own = (renamedLegacyTools()[bare] ?? REMOVED_TOOL_MAP[bare])?.op;
  const ops = Object.values(LEGACY_TOOL_MAP).filter((t) => t.tool === tool && t.op).map((t) => t.op as string);
  return [...new Set(ops)].filter((op) => op !== own).sort();
}

interface FilePlan {
  /** Allow entries left because the rewrite would grant more than was approved */
  wider: { entry: string; family: string; also: string[] }[];
  /** Project-relative path, e.g. .claude/settings.json */
  rel: string;
  /** Rewrites, e.g. `a to b (already listed: dropped)`; empty when nothing changes */
  rewrites: string[];
  /** Lines for retired names with no replacement, and for a file left alone */
  details: string[];
  /** Content to write (equal to the original when nothing changes) */
  next: string | null;
  /** The file is left as it is (a link, or not valid JSON) */
  left: boolean;
}

function planFile(rootDir: string, name: string, allowWider: boolean): FilePlan | null {
  const rel = `.claude/${name}`;
  const abs = path.join(rootDir, rel);
  if (!fs.existsSync(abs) && !isLink(abs)) return null;
  const plan: FilePlan = { rel, wider: [], rewrites: [], details: [], next: null, left: false };
  const why = unsafeReason(rootDir, rel);
  if (why) {
    plan.left = true;
    plan.details.push(`${rel}: left as it is (${why})`);
    return plan;
  }
  const text = fs.readFileSync(abs, 'utf8');
  let parsed: Record<string, unknown>;
  try {
    parsed = JSON.parse(text);
  } catch {
    plan.left = true;
    plan.details.push(`${rel}: not valid JSON; left as it is`);
    return plan;
  }
  const perms = parsed?.permissions as Record<string, unknown> | undefined;
  if (!perms || typeof perms !== 'object') return null;

  const notes: string[] = [];
  for (const list of LISTS) {
    const entries = perms[list];
    if (!Array.isArray(entries)) continue;
    const retired = entries.some((e) => typeof e === 'string' && NAME_RE.test(e) && replacementFor(e.match(NAME_RE)![2]) !== null);
    if (!retired) continue;
    // Families the list already names, before any rewrite: a retired name whose family is there is dropped.
    const present = new Set(entries.filter((e): e is string => typeof e === 'string'));
    const out: unknown[] = [];
    for (const entry of entries) {
      const m = typeof entry === 'string' ? entry.match(NAME_RE) : null;
      const r = m ? replacementFor(m[2]) : null;
      if (!m || r === null) { out.push(entry); continue; }
      if (r === 'none') {
        out.push(entry);
        plan.details.push(`${rel}: ${entry}: no replacement; left as it is`);
        continue;
      }
      const family = `${m[1] ?? ''}${r}`;
      if (present.has(family)) {
        notes.push(`${entry} to ${family} (already listed: dropped)`);
        continue;
      }
      const also = list === 'allow' ? alsoGrants(m[2], r) : [];
      if (also.length > 0 && !allowWider) {
        out.push(entry);
        plan.wider.push({ entry: entry as string, family, also });
        plan.details.push(`${rel}: ${entry}: left as it is, because ${family} would also allow: ${also.join(', ')} (yours to decide: ${WIDER_PERMISSIONS_FLAG})`);
        continue;
      }
      present.add(family);
      out.push(family);
      notes.push(`${entry} to ${family}`);
    }
    perms[list] = out;
  }

  if (notes.length === 0) return plan;
  plan.rewrites = notes;
  plan.details.unshift(`${rel}: rewrite ${notes.join('; ')}`);
  const indent = /\n([ \t]+)\S/.exec(text)?.[1] ?? 0;
  plan.next = `${JSON.stringify(parsed, null, indent)}${text.endsWith('\n') ? '\n' : ''}`;
  return plan;
}

function isLink(abs: string): boolean {
  try { return fs.lstatSync(abs).isSymbolicLink(); } catch { return false; }
}

function planAll(rootDir: string, allowWider = false): FilePlan[] {
  return SETTINGS_FILES.map((name) => planFile(rootDir, name, allowWider)).filter((p): p is FilePlan => p !== null);
}

export const legacyPermissionNames: MigrationStep = {
  id: 'legacy-permission-names',
  introducedIn: 'evergreen',
  description: 'Rewrite retired per-operation tool names in .claude/settings{,.local}.json permission lists to their family form (asks before an entry would allow more)',
  category: 'format',
  auto: true,
  async check(rootDir, ctx): Promise<MigrationCheckResult> {
    const plans = planAll(rootDir, ctx?.allowWiderPermissions === true);
    const details = plans.flatMap((p) => p.details);
    const files = plans.filter((p) => p.rewrites.length > 0).length;
    return files > 0
      ? { needed: true, reason: `${files} settings file(s) name retired permission entries`, ...(details.length ? { details } : {}) }
      : { needed: false, reason: 'No retired permission names in the settings files', ...(details.length ? { details } : {}) };
  },
  async apply(rootDir, opts, ctx?: MigrationContext): Promise<MigrationApplyResult> {
    const plans = planAll(rootDir, opts.allowWiderPermissions === true);
    const left = plans.filter((p) => p.left).map((p) => p.rel);
    const changing = plans.filter((p) => p.rewrites.length > 0 && p.next !== null);
    const files = changing.map((p) => p.rel);
    if (opts.dryRun) {
      return { status: 'skipped', message: `Would rewrite ${files.length} settings file(s)${files.length ? `: ${files.join(', ')}` : ''}`, filesModified: files, filesLeft: left };
    }
    if (changing.length === 0) return { status: 'skipped', message: 'No retired permission names to rewrite', filesLeft: left };
    const run = ctx ?? contextFor(rootDir, 'project');
    for (const p of changing) {
      backupFile(run, rootDir, p.rel);
      writeStateFile(path.join(rootDir, p.rel), p.next as string, { root: rootDir });
    }
    const backup = path.relative(rootDir, run.backupDir).split(path.sep).join('/');
    return {
      status: 'applied',
      message: `Rewrote retired permission names in ${files.length} settings file(s) (backup: ${backup})`,
      filesModified: files,
      filesLeft: left,
    };
  },
  // Read from the settings files each time: an item goes once the person rewrites or removes the entry.
  async derive(rootDir): Promise<WorklistItem[]> {
    return planAll(rootDir).flatMap((p) => p.wider.map((w) => ({
      id: `${WIDER_PERMISSION}:${p.rel}:${w.entry}`,
      kind: WIDER_PERMISSION,
      target: w.entry,
      file: p.rel,
      why: `Retired in 9.0, so it matches nothing now. Its replacement ${w.family} would also allow: ${w.also.join(', ')}. Only the person decides this, never an agent: they run \`paradigm migrate --apply ${WIDER_PERMISSIONS_FLAG}\`, or remove the entry.`,
    })));
  },
};
