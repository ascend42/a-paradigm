// Checks the 9.0 removal of the 8.x learning machinery (spec F6): what no longer exists, checked from the source tree
// @keeps a receipt-waive row is never mined into a journal entry; only the validating writer and its one primitive call addNotebookEntry
// Also keeps: no module but the validating writer and its one primitive calls addNotebookEntry
import { describe, expect, it } from 'vitest';
import * as fs from 'fs';
import * as path from 'path';

const SRC = path.resolve(__dirname, '..');

function sources(dir: string): string[] {
  const out: string[] = [];
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) out.push(...sources(p));
    else if (e.name.endsWith('.ts') && !e.name.endsWith('.test.ts')) out.push(p);
  }
  return out;
}
const files = sources(SRC).map(f => ({ rel: path.relative(SRC, f), text: fs.readFileSync(f, 'utf8') }));
/** Code only: comments say what was removed, and are not calls. */
const code = (text: string): string => text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');

describe('8.x learning machinery is gone', () => {
  it('the modules are deleted', () => {
    for (const gone of ['utils/nomination-engine.ts', 'utils/provisional-intake.ts', 'utils/field-failure-reducer.ts', 'utils/orchestration-marker.ts']) {
      expect(fs.existsSync(path.join(SRC, gone)), gone).toBe(false);
    }
  });

  it('nothing reads the overrides store into a journal: the only readers of `overrides` write no journal entry', () => {
    const readers = files.filter(f => /readLearningRows(<[^>]*>)?\(\s*'overrides'/.test(code(f.text)));
    for (const f of readers) expect(code(f.text), f.rel).not.toMatch(/recordJournalEntry\(/);
    expect(files.some(f => /mineProvisionalCandidates|receipt-waive['"]\s*\)\s*continue/.test(code(f.text)))).toBe(false);
  });

  it('addNotebookEntry is called by the validating writer only', () => {
    const callers = files.filter(f => /\baddNotebookEntry\(/.test(code(f.text))).map(f => f.rel).sort();
    expect(callers).toEqual(['utils/note-triggers.ts', 'utils/notebook-loader.ts']);
  });

  it('no code calls the removed functions', () => {
    const removed = /\b(autoPromoteJournalEntries|runPostflightLearning|decayUnusedEntry|incrementApplied|markApplied|promoteFromLore|recordNotebookReference|getNotebookReferences|adjustAttentionFromFeedback|recordOrchestrationCompletion|emitAndProcess|loadNominations|reviseDown)\(/;
    for (const f of files) expect(code(f.text), f.rel).not.toMatch(removed);
  });
});
