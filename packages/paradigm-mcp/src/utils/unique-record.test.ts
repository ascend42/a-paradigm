/**
 * Records written back to back never overwrite one another. The loaders used to
 * build an id from a timestamp plus a random 1-999 and write unconditionally:
 * journal entries in the same second, and decisions / work logs on the same
 * day, that drew the same number silently replaced an earlier record.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { writeUniqueRecord } from './unique-record.js';
import { recordJournalEntry, loadJournalEntries } from './journal-loader.js';
import { recordDecision } from './decision-loader.js';
import { recordWorkLog } from './work-log-loader.js';

const realHome = { HOME: process.env.HOME, USERPROFILE: process.env.USERPROFILE };
let home = '';
let root = '';

beforeEach(() => {
  home = fs.mkdtempSync(path.join(os.tmpdir(), 'unique-record-home-'));
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'unique-record-root-'));
  process.env.HOME = home;
  process.env.USERPROFILE = home;
  // One frozen instant: every record below lands in the same second and day.
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-11-23T10:00:00.000Z'));
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  for (const [k, v] of Object.entries(realHome)) {
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
  fs.rmSync(home, { recursive: true, force: true });
  fs.rmSync(root, { recursive: true, force: true });
});

describe('writeUniqueRecord', () => {
  // @covers #unique-record:round-trip seen file
  it('never overwrites: the same random draw gives the next free suffix', () => {
    vi.spyOn(Math, 'random').mockReturnValue(0.5); // always the same first suffix
    const dir = path.join(root, 'records');
    const ids = [1, 2, 3].map((n) => writeUniqueRecord(dir, (s) => `R-${s}`, () => `body ${n}\n`, '.yaml', dir));
    expect(new Set(ids).size).toBe(3);
    expect(ids).toEqual(['R-500', 'R-501', 'R-502']);
    expect(ids.map((id) => fs.readFileSync(path.join(dir, `${id}.yaml`), 'utf8'))).toEqual(['body 1\n', 'body 2\n', 'body 3\n']);
  });

  it('widens the suffix once all 999 short ids are taken', () => {
    const dir = path.join(root, 'full');
    fs.mkdirSync(dir, { recursive: true });
    for (let n = 1; n <= 999; n++) fs.writeFileSync(path.join(dir, `R-${String(n).padStart(3, '0')}.yaml`), 'old\n');
    const id = writeUniqueRecord(dir, (s) => `R-${s}`, () => 'new\n', '.yaml', dir);
    expect(id).toMatch(/^R-\d{6}$/);
    expect(fs.readdirSync(dir)).toHaveLength(1000);
    expect(fs.readFileSync(path.join(dir, 'R-500.yaml'), 'utf8')).toBe('old\n');
  });
});

describe('recordJournalEntry — many entries in one tick', () => {
  const entry = (n: number) => ({
    trigger: 'human_feedback' as const,
    insight: `insight ${n}`,
    confidence_before: 0.5,
    confidence_after: 0.6,
    transferable: false,
  });

  // @covers #journal-loader:round-trip seen file
  // @covers #unique-record:same-second-entries-all-survive
  it('1200 entries in the same second are 1200 distinct files', () => {
    const ids = new Set<string>();
    for (let n = 0; n < 1200; n++) ids.add(recordJournalEntry('kit', entry(n) as never).id);
    expect(ids.size).toBe(1200);
    const dir = path.join(home, '.paradigm', 'agents', 'kit', 'journal');
    expect(fs.readdirSync(dir).filter((f) => f.endsWith('.yaml'))).toHaveLength(1200);
    const insights = new Set(loadJournalEntries('kit').map((e) => e.insight));
    expect(insights.size).toBe(1200);
    for (const id of ids) expect(id).toMatch(/^LJ-2026-11-23-100000-\d{3,6}$/);
  }, 60_000);

  // @covers #unique-record:same-second-entries-all-survive
  it('two back-to-back entries that draw the same number both survive', () => {
    vi.spyOn(Math, 'random').mockReturnValue(0.25);
    const a = recordJournalEntry('kit', entry(1) as never);
    const b = recordJournalEntry('kit', entry(2) as never);
    expect(a.id).not.toBe(b.id);
    expect(loadJournalEntries('kit').map((e) => e.insight).sort()).toEqual(['insight 1', 'insight 2']);
  });
});

describe('decisions and work logs (same id scheme, a whole day wide)', () => {
  it('two decisions on the same day that draw the same number both survive', () => {
    vi.spyOn(Math, 'random').mockReturnValue(0.25);
    const a = recordDecision(root, { title: 'first' } as never);
    const b = recordDecision(root, { title: 'second' } as never);
    expect(a.id).not.toBe(b.id);
    expect(a.id).toMatch(/^TD-2026-11-23-\d{3}$/);
    const dir = path.join(root, '.paradigm', 'decisions');
    expect(fs.readdirSync(dir).filter((f) => f.endsWith('.yaml'))).toHaveLength(2);
    expect(fs.readFileSync(path.join(dir, `${a.id}.yaml`), 'utf8')).toContain('first');
  });

  it('two work logs by one agent on the same day that draw the same number both survive', () => {
    vi.spyOn(Math, 'random').mockReturnValue(0.25);
    const a = recordWorkLog(root, { agent: 'kit', summary: 'first' } as never);
    const b = recordWorkLog(root, { agent: 'kit', summary: 'second' } as never);
    expect(a.id).not.toBe(b.id);
    expect(a.id).toMatch(/^WL-kit-2026-11-23-\d{3}$/);
    const dayDir = path.dirname(
      fs
        .readdirSync(root, { recursive: true, encoding: 'utf8' })
        .map((f) => path.join(root, f))
        .find((f) => f.endsWith(`${a.id}.yaml`))!,
    );
    expect(fs.readdirSync(dayDir).filter((f) => f.endsWith('.yaml'))).toHaveLength(2);
  });
});

// 9.0 slice 1.7 (T-2026-12-21-004 item 4): the writer itself validates and
// clamps; it used to store whatever a caller handed it.
describe('recordJournalEntry validates and clamps', () => {
  const base = { trigger: 'human_feedback' as const, insight: 'an insight', project: 'p', transferable: false };

  it('refuses an agent id that is a path, an unknown trigger, an empty insight and an unreadable provenance', () => {
    for (const bad of ['../../etc', 'a/b', '..', '', 'x'.repeat(81)]) {
      expect(() => recordJournalEntry(bad, base), bad).toThrow(/agent id/);
    }
    expect(fs.existsSync(path.join(home, '.paradigm', 'etc'))).toBe(false);
    expect(() => recordJournalEntry('kit', { ...base, trigger: 'made_up' as never })).toThrow(/unknown trigger/);
    expect(() => recordJournalEntry('kit', { ...base, insight: '   ' })).toThrow(/insight/);
    expect(() => recordJournalEntry('kit', { ...base, insight: 42 as never })).toThrow(/insight/);
    expect(() => recordJournalEntry('kit', { ...base, provenance: 'external' as never })).toThrow(/provenance/);
    expect(loadJournalEntries('kit', {})).toHaveLength(0);
  });

  it('clamps confidences into [0, 1] and drops ones that are not numbers', () => {
    const e = recordJournalEntry('kit', { ...base, confidence_before: -3, confidence_after: 7 });
    expect([e.confidence_before, e.confidence_after]).toEqual([0, 1]);
    const f = recordJournalEntry('kit', { ...base, confidence_before: Number.NaN, confidence_after: 'high' as never });
    expect('confidence_before' in f).toBe(false);
    expect('confidence_after' in f).toBe(false);
  });

  it('caps an external entry at its source tier even when the caller is not the tool handler', () => {
    const e = recordJournalEntry('kit', { ...base, confidence_after: 0.95, tags: ['tier:B'], provenance: { source: 'External', trust: 'external' } as never });
    expect(e.confidence_after).toBe(0.45);
    expect(e.provenance).toMatchObject({ source: 'external', trust: 'external' });
    const noTier = recordJournalEntry('kit', { ...base, provenance: { source: 'external' } });
    expect(noTier.confidence_after).toBe(0.3);
  });

  it('caps sizes: insight, tags, pattern fields; keeps the other fields as given', () => {
    const e = recordJournalEntry('kit', {
      ...base,
      insight: 'x'.repeat(10_000),
      tags: [...Array.from({ length: 40 }, (_, i) => `t${i}`), 7 as never, 'y'.repeat(500)],
      pattern: { id: 'p', applies_when: 'w'.repeat(5000), correct_approach: 'c' },
      home: 'repo',
      home_source: 'explicit',
    });
    expect(e.insight).toHaveLength(4000);
    expect(e.tags).toHaveLength(24);
    expect(e.tags!.every(t => typeof t === 'string' && t.length <= 80)).toBe(true);
    expect(e.pattern!.applies_when).toHaveLength(2000);
    expect(e.home).toBe('repo');
    expect(e.home_source).toBe('explicit');
    // a pattern missing a field is dropped, not stored half-filled
    expect('pattern' in recordJournalEntry('kit', { ...base, pattern: { id: 'p' } as never })).toBe(false);
  });
});
