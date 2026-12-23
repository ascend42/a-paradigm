#!/usr/bin/env node
/**
 * principles-inventory: joins the dated inventory of every principle Paradigm
 * states with the disposition 9.0 gives each one, and reports the rows by
 * disposition and any row without one (spec measure M8, phase 5's end state).
 *
 *   node scripts/principles-inventory.mjs            # summary; exit 1 when a row has no disposition
 *   node scripts/principles-inventory.mjs --json     # the same as data
 *   node scripts/principles-inventory.mjs --rows     # every row, one per line
 *   node scripts/principles-inventory.mjs --inventory <file> --dispositions <file>
 *
 * Reads two markdown files and writes nothing:
 *   .paradigm/research/principles-inventory-2026-12-22.md   (the inventory: its table rows give the ids)
 *   .paradigm/research/principles-dispositions-9.0.md       (one row per id: disposition, holder, state, note)
 *
 * It fails (exit 1) when an inventory id has no disposition row, a
 * disposition is empty or is not one of the five, a disposition row names an
 * id the inventory does not have, or an id appears twice. A `pending <slice>`
 * state is reported and does not fail: the disposition is decided, the work
 * is another slice's.
 */
import { readFileSync } from 'fs';
import { dirname, join, resolve } from 'path';
import { fileURLToPath } from 'url';

const REPO = join(dirname(fileURLToPath(import.meta.url)), '..');
export const DISPOSITIONS = ['derived', 'checked', 'delivered', 'text', 'removed'];
const ID_RE = /^(?:G|W|AR|BU|RV|SE|TE|DS|H|K|S)\d+$/;

function arg(name, fallback) {
  const at = process.argv.indexOf(name);
  return at > 0 && process.argv[at + 1] ? resolve(process.argv[at + 1]) : fallback;
}

/** The cells of one markdown table row, or null for any other line. A `|` inside a code span does not split a cell. */
function cells(line) {
  if (!line.startsWith('|')) return null;
  const out = [];
  let cur = '';
  let inCode = false;
  for (const ch of line.slice(1)) {
    if (ch === '`') inCode = !inCode;
    if (ch === '|' && !inCode) { out.push(cur.trim()); cur = ''; } else cur += ch;
  }
  return out;
}

/** Inventory ids in file order, with the principle text of each. */
export function readInventory(text) {
  const rows = [];
  for (const line of text.split(/\r?\n/)) {
    const c = cells(line);
    if (!c || !ID_RE.test(c[0])) continue;
    rows.push({ id: c[0], principle: (c[1] ?? '').replace(/\s+/g, ' ').slice(0, 120) });
  }
  return rows;
}

/** Disposition rows by id; `duplicates` lists an id written twice. */
export function readDispositions(text) {
  const byId = new Map();
  const duplicates = [];
  for (const line of text.split(/\r?\n/)) {
    const c = cells(line);
    if (!c || !ID_RE.test(c[0])) continue;
    if (byId.has(c[0])) duplicates.push(c[0]);
    byId.set(c[0], { disposition: c[1] ?? '', holder: c[2] ?? '', state: c[3] ?? '', note: c[4] ?? '' });
  }
  return { byId, duplicates };
}

export function report(inventoryText, dispositionsText) {
  const inventory = readInventory(inventoryText);
  const { byId, duplicates } = readDispositions(dispositionsText);
  const by = Object.fromEntries(DISPOSITIONS.map((d) => [d, []]));
  const without = [];
  const invalid = [];
  const pending = [];
  const seen = new Set();
  const repeatedInInventory = [];
  for (const row of inventory) {
    if (seen.has(row.id)) repeatedInInventory.push(row.id);
    seen.add(row.id);
    const d = byId.get(row.id);
    if (!d || d.disposition === '') without.push({ id: row.id, state: d?.state ?? '', note: d?.note ?? 'no row in the dispositions file' });
    else if (!DISPOSITIONS.includes(d.disposition)) invalid.push({ id: row.id, disposition: d.disposition });
    else by[d.disposition].push(row.id);
    if (d && d.state.startsWith('pending')) pending.push({ id: row.id, state: d.state, note: d.note });
  }
  const unknown = [...byId.keys()].filter((id) => !seen.has(id));
  return {
    rows: inventory.length,
    byDisposition: Object.fromEntries(DISPOSITIONS.map((d) => [d, by[d].length])),
    ids: by,
    without,
    invalid,
    unknown,
    duplicates: [...duplicates, ...repeatedInInventory],
    pending,
    inventory,
    dispositions: byId,
  };
}

function main() {
  const inventoryPath = arg('--inventory', join(REPO, '.paradigm', 'research', 'principles-inventory-2026-12-22.md'));
  const dispositionsPath = arg('--dispositions', join(REPO, '.paradigm', 'research', 'principles-dispositions-9.0.md'));
  const r = report(readFileSync(inventoryPath, 'utf8'), readFileSync(dispositionsPath, 'utf8'));
  const failed = r.without.length + r.invalid.length + r.unknown.length + r.duplicates.length > 0;

  if (process.argv.includes('--json')) {
    const { inventory: _i, dispositions: _d, ...data } = r;
    process.stdout.write(JSON.stringify({ ...data, ok: !failed }, null, 2) + '\n');
  } else if (process.argv.includes('--rows')) {
    for (const row of r.inventory) {
      const d = r.dispositions.get(row.id);
      process.stdout.write(`${row.id.padEnd(5)} ${(d?.disposition || '(none)').padEnd(10)} ${(d?.state || '').padEnd(14)} ${d?.holder || ''}\n`);
    }
  } else {
    const held = r.byDisposition.derived + r.byDisposition.checked + r.byDisposition.delivered;
    const lines = [
      `Principles inventory: ${r.rows} rows`,
      ...DISPOSITIONS.map((d) => `  ${d.padEnd(10)} ${String(r.byDisposition[d]).padStart(3)}`),
      `  ${'(none)'.padEnd(10)} ${String(r.without.length).padStart(3)}`,
      `Held by something that derives, checks or delivers it: ${held} of ${r.rows}. Kept as text: ${r.byDisposition.text}. Removed: ${r.byDisposition.removed}.`,
    ];
    if (r.without.length) lines.push('Rows without a disposition:', ...r.without.map((w) => `  ${w.id}  ${w.state}  ${w.note}`));
    if (r.invalid.length) lines.push('Rows with a disposition that is not one of the five:', ...r.invalid.map((w) => `  ${w.id}  ${w.disposition}`));
    if (r.unknown.length) lines.push(`Disposition rows for ids the inventory does not have: ${r.unknown.join(', ')}`);
    if (r.duplicates.length) lines.push(`Ids written twice: ${r.duplicates.join(', ')}`);
    if (r.pending.length) lines.push(`Decided, with the work in another slice (${r.pending.length}):`, ...r.pending.map((p) => `  ${p.id}  ${p.state}  ${p.note}`));
    process.stdout.write(lines.join('\n') + '\n');
  }
  process.exit(failed ? 1 : 0);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
