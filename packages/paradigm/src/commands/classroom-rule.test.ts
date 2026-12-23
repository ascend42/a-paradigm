// #classroom-rule-command: the only writer of the human ruling the gated
// promotion needs. No terminal, no ruling; a typed "no", no ruling.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { classroomConfirmRunCommand, classroomRuleCommand } from './classroom-rule.js';
import { recordScenario } from '../../../paradigm-mcp/src/utils/scenario-loader.js';
import { recordJournalEntry } from '../../../paradigm-mcp/src/utils/journal-loader.js';
import { findHumanRuling, findRunRuling } from '../../../paradigm-mcp/src/utils/human-ruling.js';
import { gatedPromoteJournalEntry } from '../../../paradigm-mcp/src/utils/gated-promotion.js';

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

  it('--allow-refined shows the refined text before the question, and only that text can then be promoted', async () => {
    const terminal = { isTerminal: () => true };
    // no text to show: nothing is asked and nothing recorded
    const asked = vi.fn(async () => true);
    expect(await classroomRuleCommand(root, { agent: 'kit', journalIds: [id], allowRefined: true }, { ...terminal, confirm: asked })).toBe(false);
    expect(asked).not.toHaveBeenCalled();
    expect(printed.join('\n')).toContain('--allow-refined needs the refined text');
    expect(findHumanRuling(root, 'kit', id)).toBeNull();
    // one refined text rules on one entry
    expect(await classroomRuleCommand(root, { agent: 'kit', journalIds: [id, 'LJ-other'], allowRefined: true, refined: 'x' }, { ...terminal, confirm: asked })).toBe(false);
    expect(asked).not.toHaveBeenCalled();

    printed = [];
    let shownBeforeAsking = '';
    const REFINED = 'Retry a call only when it is idempotent; never a payment.';
    expect(await classroomRuleCommand(root, { agent: 'kit', journalIds: [id], allowRefined: true, refined: REFINED }, {
      ...terminal,
      confirm: async () => { shownBeforeAsking = printed.join('\n'); return true; },
    })).toBe(true);
    expect(shownBeforeAsking).toContain('this text will be stored INSTEAD of the entry above');
    expect(shownBeforeAsking).toContain(REFINED);
    expect(findHumanRuling(root, 'kit', id)).toMatchObject({ allowRefined: true, refinedSha: expect.stringMatching(/^[0-9a-f]{64}$/) });
    // a different wording was not what the person read
    expect(gatedPromoteJournalEntry(root, 'kit', id, { refinedForm: 'Retry every call.' })).toMatchObject({ promoted: false, reason: 'ruling does not allow a refined form' });
    const ok = gatedPromoteJournalEntry(root, 'kit', id, { refinedForm: REFINED });
    expect(ok.promoted).toBe(true);
  });
});

describe('paradigm classroom confirm-run', () => {
  const SC = 'SC-retry';
  const E = 'nb-kit-retry';
  beforeEach(async () => {
    await recordScenario(root, { id: SC, scenario: 'a non-idempotent call is retried', probes: [{ agent: 'kit', learning_ref: E, claim: 'retries are safe' }], origin: 'authored', expected: { must: 'survive' }, authored_by: 'security' } as never);
  });

  it('with no terminal it records nothing; at a terminal it shows the run, a "no" records nothing and a "yes" records the confirmation', async () => {
    const asked = vi.fn(async () => true);
    expect(await classroomConfirmRunCommand(root, { scenarioId: SC, entryId: E, result: 'held' }, { confirm: asked })).toBe(false);
    expect(asked).not.toHaveBeenCalled();
    expect(printed.join('\n')).toContain('needs a terminal');
    expect(findRunRuling(root, { scenarioId: SC, entryId: E, result: 'held' })).toBeNull();

    const terminal = { isTerminal: () => true };
    for (const bad of [{ scenarioId: SC, entryId: E, result: 'passed' }, { scenarioId: 'SC-none', entryId: E, result: 'held' }, { scenarioId: SC, entryId: 'nb-other', result: 'held' }, { scenarioId: '../x', entryId: E, result: 'held' }]) {
      expect(await classroomConfirmRunCommand(root, bad, { ...terminal, confirm: asked })).toBe(false);
    }
    expect(asked).not.toHaveBeenCalled();

    printed = [];
    expect(await classroomConfirmRunCommand(root, { scenarioId: SC, entryId: E, result: 'broke', term: 'december' }, { ...terminal, confirm: async () => false })).toBe(false);
    expect(printed.join('\n')).toContain(`${SC}  probes ${E} (learner: kit)`);
    expect(printed.join('\n')).toContain('result to confirm: BROKE');
    expect(findRunRuling(root, { scenarioId: SC, entryId: E, result: 'broke', term: 'december' })).toBeNull();

    expect(await classroomConfirmRunCommand(root, { scenarioId: SC, entryId: E, result: 'broke', term: 'december' }, { ...terminal, confirm: async () => true })).toBe(true);
    expect(findRunRuling(root, { scenarioId: SC, entryId: E, result: 'broke', term: 'december' })).toMatchObject({ kind: 'run-ruling', via: 'terminal', result: 'broke', term: 'december', home: 'user' });
    // it confirms that result in that term, nothing else
    expect(findRunRuling(root, { scenarioId: SC, entryId: E, result: 'held', term: 'december' })).toBeNull();
    expect(findRunRuling(root, { scenarioId: SC, entryId: E, result: 'broke', term: 'january' })).toBeNull();
  });
});
