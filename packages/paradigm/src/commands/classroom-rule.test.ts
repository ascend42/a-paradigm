// #classroom-rule-command: the only writer of the human ruling the gated
// promotion needs. No terminal, no ruling; a typed "no", no ruling.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { classroomRuleCommand } from './classroom-rule.js';
import { recordJournalEntry } from '../../../paradigm-mcp/src/utils/journal-loader.js';
import { findHumanRuling } from '../../../paradigm-mcp/src/utils/human-ruling.js';
import { gatedPromoteJournalEntry } from '../../../paradigm-mcp/src/utils/nomination-engine.js';

let root = '';
let id = '';
let printed: string[] = [];

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'classroom-rule-'));
  fs.mkdirSync(path.join(root, '.paradigm'), { recursive: true });
  id = recordJournalEntry('kit', { trigger: 'human_feedback', insight: 'Retry only idempotent calls', project: 'p', transferable: false }).id;
  printed = [];
  const capture = ((chunk: string | Uint8Array) => { printed.push(String(chunk)); return true; }) as typeof process.stdout.write;
  vi.spyOn(process.stdout, 'write').mockImplementation(capture);
  vi.spyOn(process.stderr, 'write').mockImplementation(capture);
});

afterEach(() => {
  vi.restoreAllMocks();
  fs.rmSync(root, { recursive: true, force: true });
});

describe('paradigm classroom rule', () => {
  it('with no terminal it records nothing (the test process has none) and the promotion still refuses', async () => {
    const asked = vi.fn(async () => true);
    expect(await classroomRuleCommand(root, { agent: 'kit', journalIds: [id] }, { confirm: asked })).toBe(false);
    expect(asked).not.toHaveBeenCalled();
    expect(findHumanRuling(root, 'kit', id)).toBeNull();
    expect(printed.join('\n')).toContain('needs a terminal');
    expect(gatedPromoteJournalEntry(root, 'kit', id).reason).toBe('no human ruling');
  });

  it('at a terminal: shows the entry, a "no" records nothing, a "yes" records the ruling the promotion accepts', async () => {
    const terminal = { isTerminal: () => true };
    expect(await classroomRuleCommand(root, { agent: 'kit', journalIds: [id] }, { ...terminal, confirm: async () => false })).toBe(false);
    expect(printed.join('\n')).toContain('Retry only idempotent calls');
    expect(findHumanRuling(root, 'kit', id)).toBeNull();

    expect(await classroomRuleCommand(root, { agent: 'kit', journalIds: [id, 'LJ-missing'], term: 'december' }, { ...terminal, confirm: async () => true })).toBe(true);
    expect(findHumanRuling(root, 'kit', id)).toMatchObject({ kind: 'human-ruling', ruling: 'promote', via: 'terminal', term: 'december', home: 'user' });
    expect(findHumanRuling(root, 'kit', 'LJ-missing')).toBeNull();
    expect(gatedPromoteJournalEntry(root, 'kit', id).promoted).toBe(true);
  });
});
