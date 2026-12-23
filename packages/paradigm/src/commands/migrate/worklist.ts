/**
 * #migrate-worklist — the work `paradigm migrate` cannot do itself.
 *
 * Two sources, printed as one list:
 *   - DERIVED items come from a step's `derive()` on every read and are never
 *     stored, so they cannot go stale (a description over the size limit).
 *   - EMITTED items come back from a step's `apply()` (things only the step can
 *     know, such as a hand-edited file it left alone). They are stored in
 *     `<root>/.paradigm/migrate.yaml` with the step id, and the step's
 *     `stillNeeded()` drops each one as soon as it is fixed: at once on every
 *     read, and from the file on the next applying run.
 *
 * migrate.yaml is committed, so several people work one list. Items are kept
 * sorted and carry no timestamps: two runs over one tree write the same bytes.
 * The storage readers live in paradigm-mcp (#migrate-state) so the MCP status
 * op reads the same records.
 */
import type { MigrationContext, MigrationState, MigrationStep, StoredWorklistItem, WorklistItem } from './types.js';
import { countByKind, sortWorklist, storedWorklist } from '../../../../paradigm-mcp/src/utils/migrate-state.js';

export { countByKind };

/** Stored items that still need doing. An item whose step left the registry is dropped; one whose step has no stillNeeded() is kept. */
export async function liveStoredItems(
  rootDir: string,
  state: MigrationState | null,
  steps: readonly MigrationStep[],
): Promise<StoredWorklistItem[]> {
  const byId = new Map(steps.map((s) => [s.id, s]));
  const out: StoredWorklistItem[] = [];
  for (const item of storedWorklist(state)) {
    const step = byId.get(item.step);
    if (!step) continue;
    let needed = true;
    try {
      if (step.stillNeeded) needed = await step.stillNeeded(rootDir, item);
    } catch {
      needed = true; // cannot tell: keep it
    }
    if (needed) out.push(item);
  }
  return out;
}

/** Every step's derived items for the tree as it is now. A step whose derive() throws contributes none. */
export async function derivedItems(rootDir: string, steps: readonly MigrationStep[], ctx: MigrationContext): Promise<StoredWorklistItem[]> {
  const out: StoredWorklistItem[] = [];
  for (const step of steps) {
    if (!step.derive) continue;
    try {
      for (const item of await step.derive(rootDir, ctx)) out.push({ ...item, step: step.id, derived: true });
    } catch {
      /* nothing to measure here */
    }
  }
  return out;
}

/** Merge what steps emitted in this run into the stored items: one item per (step, id), the newest wins. */
export function mergeEmitted(live: readonly StoredWorklistItem[], emitted: ReadonlyMap<string, readonly WorklistItem[]>): StoredWorklistItem[] {
  const byKey = new Map<string, StoredWorklistItem>();
  for (const item of live) byKey.set(`${item.step}\u0000${item.id}`, item);
  for (const [step, list] of emitted) {
    for (const raw of list) {
      const item: StoredWorklistItem = { ...raw, id: raw.id || `${raw.kind}:${raw.target}`, step };
      byKey.set(`${step}\u0000${item.id}`, item);
    }
  }
  return sortWorklist([...byKey.values()]).map(({ derived: _derived, ...rest }) => rest);
}

/** The union `--worklist` and doctor print: stored (still needed) then derived, sorted. */
export function unionWorklist(stored: readonly StoredWorklistItem[], derived: readonly StoredWorklistItem[]): StoredWorklistItem[] {
  return sortWorklist([...stored, ...derived]);
}

/**
 * `--worklist --next <n>`: the first n items as text an agent can be handed.
 * Items that name a `file` come first (an agent already in that file can take
 * them), then the list order.
 */
export function promptBatch(items: readonly StoredWorklistItem[], n: number): string {
  const batch = [...items].sort((a, b) => Number(!a.file) - Number(!b.file)).slice(0, Math.max(0, n));
  if (batch.length === 0) return 'The migration worklist is empty: nothing to do.';
  const lines = [
    `Work these ${batch.length} item(s) from the Paradigm migration worklist (${items.length} in total).`,
    'Do each one fully, change nothing else, then run `paradigm migrate --worklist` to confirm they are gone.',
    '',
  ];
  batch.forEach((item, i) => {
    lines.push(`${i + 1}. [${item.kind}] ${item.target}`);
    lines.push(`   Why: ${item.why}`);
    if (item.file) lines.push(`   File: ${item.file}`);
    if (item.role) lines.push(`   Role: ${item.role}`);
  });
  return lines.join('\n');
}
