/**
 * #yaml-size: how much larger a loaded YAML document is once its aliases are written out. js-yaml gives an alias the same
 * object as its anchor, so a document of a few lines can stand for more values than any program can walk: the schema, the
 * index and JSON all walk it written out. Everything loaded from a project is measured before it is walked.
 */

/** How many characters and values the aliases of a document may add to it. */
export const YAML_ALIAS_MAX = 8 * 1024 * 1024;
/** How deep lists and mappings may go: aliases reach any depth, and what walks them goes one call deeper each time. */
const DEPTH_MAX = 1000;

/**
 * True when the document loaded from `text` is more than `max` larger than the text once its aliases are written out,
 * contains itself, or is nested deeper than a reader can follow. Each object is measured once, so the work follows the
 * size of the file. Without aliases a document has at most two characters and values for each character of its text.
 */
export function yamlAliasesTooLarge(data: unknown, text: string, max = YAML_ALIAS_MAX): boolean {
  const limit = 2 * (text.length + 1) + max;
  const known = new Map<object, { size: number; height: number }>();
  const open = new Set<object>();
  const tooLarge = { size: Infinity, height: 0 };
  const measure = (value: unknown, depth: number): { size: number; height: number } => {
    if (typeof value === 'string') return { size: value.length + 1, height: 0 };
    if (typeof value !== 'object' || value === null) return { size: 1, height: 0 };
    const before = known.get(value);
    if (before) return before;
    if (open.has(value) || depth > DEPTH_MAX) return tooLarge;
    open.add(value);
    let size = 1;
    let height = 0;
    for (const key of Object.keys(value)) {
      const member = measure((value as Record<string, unknown>)[key], depth + 1);
      size += (Array.isArray(value) ? 0 : key.length) + member.size;
      height = Math.max(height, member.height + 1);
      if (size > limit || height > DEPTH_MAX) return tooLarge;
    }
    open.delete(value);
    const measured = { size, height };
    known.set(value, measured);
    return measured;
  };
  return measure(data, 0).size > limit;
}
