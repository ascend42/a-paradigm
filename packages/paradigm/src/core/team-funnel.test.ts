/**
 * Tests for team-funnel telemetry (Pillar 0 — invocation reliability).
 * The summary metrics here are what Loid calibrates the gates from, so the
 * math must be exact: invocationRate = orchestrated / resolved,
 * legibleRate = (orchestrated + solo) / resolved, resolved = orch + solo + bypass.
 */

import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import * as fs from 'fs';
import * as path from 'path';
import * as os from 'os';
import {
  appendTeamFunnelEvent,
  readTeamFunnelEvents,
  summarizeTeamFunnel,
  SOLO_REASONS,
} from './team-funnel.js';

const FUNNEL = '.paradigm/events/team-funnel.jsonl';

describe('team-funnel', () => {
  let dir: string;

  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'funnel-test-'));
  });

  afterEach(() => {
    fs.rmSync(dir, { recursive: true, force: true });
  });

  // @covers #team-funnel:round-trip seen record
  it('appends and reads typed events', () => {
    appendTeamFunnelEvent(dir, { type: 'eligible', source: 'prompt-gate', matched: 'implement' });
    appendTeamFunnelEvent(dir, { type: 'solo-declared', reason: 'trivial', note: 'one-liner' });
    const events = readTeamFunnelEvents(dir);
    expect(events).toHaveLength(2);
    expect(events[0].type).toBe('eligible');
    expect(events[1].reason).toBe('trivial');
  });

  it('tolerates shell-written lines and garbage lines', () => {
    const filePath = path.join(dir, FUNNEL);
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    fs.writeFileSync(filePath, [
      // exactly what the shell hooks emit
      '{"timestamp":"2026-06-10T17:58:19Z","type":"eligible","source":"prompt-gate","matched":"implement"}',
      '{"timestamp":"2026-06-10T18:05:48Z","type":"bypass","source":"stop-hook","magnitude":5,"reasons":"4 source files","severity":"warn"}',
      'not json at all',
      '{"timestamp":"2026-06-10T18:06:00Z"}', // missing type → dropped
    ].join('\n') + '\n');
    const events = readTeamFunnelEvents(dir);
    expect(events).toHaveLength(2);
    expect(events[1].magnitude).toBe(5);
  });

  it('computes invocation + legible rates correctly', () => {
    appendTeamFunnelEvent(dir, { type: 'eligible' });
    appendTeamFunnelEvent(dir, { type: 'eligible' });
    appendTeamFunnelEvent(dir, { type: 'orchestrated', mode: 'plan' });
    appendTeamFunnelEvent(dir, { type: 'solo-declared', reason: 'hotfix' });
    appendTeamFunnelEvent(dir, { type: 'solo-declared', reason: 'hotfix' });
    appendTeamFunnelEvent(dir, { type: 'bypass', magnitude: 4 });

    const s = summarizeTeamFunnel(dir);
    expect(s.eligible).toBe(2);
    expect(s.orchestrated).toBe(1);
    expect(s.soloDeclared).toBe(2);
    expect(s.bypasses).toBe(1);
    // resolved = 4 → invocation 1/4, legible 3/4
    expect(s.invocationRate).toBeCloseTo(0.25);
    expect(s.legibleRate).toBeCloseTo(0.75);
    expect(s.soloByReason).toEqual({ hotfix: 2 });
  });

  it('returns null rates when nothing resolved (no divide-by-zero)', () => {
    appendTeamFunnelEvent(dir, { type: 'eligible' });
    const s = summarizeTeamFunnel(dir);
    expect(s.invocationRate).toBeNull();
    expect(s.legibleRate).toBeNull();
  });

  it('filters by window', () => {
    const filePath = path.join(dir, FUNNEL);
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    const old = new Date(Date.now() - 90 * 24 * 60 * 60 * 1000).toISOString();
    fs.writeFileSync(filePath,
      JSON.stringify({ timestamp: old, type: 'bypass' }) + '\n' +
      JSON.stringify({ timestamp: new Date().toISOString(), type: 'orchestrated' }) + '\n');
    const s = summarizeTeamFunnel(dir, 30);
    expect(s.bypasses).toBe(0);
    expect(s.orchestrated).toBe(1);
  });

  it('counts first edits, reminders, subagent rows and credited delegations (8.5 rows)', () => {
    const now = new Date().toISOString();
    const filePath = path.join(dir, FUNNEL);
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    fs.writeFileSync(filePath, [
      // exactly what the 8.5 hooks emit
      `{"timestamp":"${now}","type":"edit-advisory","source":"team-gate","file":"a.ts","session":"s1","slice":"full","owner":"explicit","edges":"recorded+derived","traps":1,"checks":2,"dropped":3,"chars":640,"reminded":true}`,
      `{"timestamp":"${now}","type":"edit-advisory","source":"team-gate","file":"b.ts","session":"s1","agent_type":"paradigm:builder","slice":"none","owner":"folder","edges":"none","traps":0,"checks":0,"dropped":0,"edge_reason":"import-edges-not-built","chars":120,"reminded":false}`,
      `{"timestamp":"${now}","type":"edit-advisory","source":"team-gate","file":"c.ts","session":"s2","slice":"unavailable","reminded":false}`,
      `{"timestamp":"${now}","type":"edit-advisory","source":"team-gate","file":"d.ts","session":"s2","chars":330,"reminded":true}`, // reminder after the first edit: not a second first edit
      `{"timestamp":"${now}","type":"edit-advisory","source":"team-gate","file":"e.ts","session":"s3","slice":"full","reminded":true}`,
      `{"timestamp":"${now}","type":"edit-advisory","source":"team-gate","file":"old.ts"}`, // pre-8.5 row: a reminder, no session
      `{"timestamp":"${now}","type":"delegation","source":"delegation-hook","subagent":"paradigm:builder","credited":true,"session":"s1"}`,
      `{"timestamp":"${now}","type":"delegation","source":"delegation-hook","subagent":"paradigm:builder","credited":true,"session":"s1"}`,
      `{"timestamp":"${now}","type":"delegation","source":"delegation-hook","subagent":"general-purpose","credited":false,"session":"s2"}`,
      `{"timestamp":"${now}","type":"delegation","source":"delegation-hook","subagent":"paradigm:tester","credited":true}`, // pre-8.5 row: no session
      `{"timestamp":"${now}","type":"bypass","source":"stop-hook","magnitude":4,"reasons":"4 source files","severity":"warn","session":"s2"}`,
      `{"timestamp":"${now}","type":"stop-block-unresolved","source":"stop-hook","fingerprint":"1 2","violations":1,"consecutive":2}`,
    ].join('\n') + '\n');

    const events = readTeamFunnelEvents(dir);
    expect(events).toHaveLength(12);
    expect(events[0].owner).toBe('explicit');
    expect(events[0].dropped).toBe(3);
    expect(events[1].edge_reason).toBe('import-edges-not-built');
    expect(events[1].agent_type).toBe('paradigm:builder');
    expect(events[10].session).toBe('s2');

    const s = summarizeTeamFunnel(dir);
    expect(s.firstEdits).toBe(4); // s1, s2, s3 and the pre-8.5 row
    expect(s.subagentFirstEdits).toBe(1);
    // none of these rows carries `channel`: all count as the edit channel
    expect(s.firstEditsByChannel).toEqual({ edit: 5, bash: 0 });
    expect(s.reminders).toBe(4); // s1, the late s2 reminder, s3, the pre-8.5 row
    expect(s.delegations).toBe(3); // credited only
    expect(s.eligible).toBe(0);
    expect(s.bypasses).toBe(1);
    // per session: s1 delegated, s2 and s3 did not
    expect(s.firstEditSessions).toBe(3);
    expect(s.teamSessions).toBe(1);
    expect(s.sessionInvocationRate).toBeCloseTo(1 / 3);
    // the old event-count rate is unchanged by delegations: 0 orchestrated of 1 resolved
    expect(s.invocationRate).toBe(0);
    expect(s.legibleRate).toBe(0);
  });

  it('9.0 delegation rows: only a parsed receipt is a credit; a background launch and a reply with no receipt are not', () => {
    const now = new Date().toISOString();
    const filePath = path.join(dir, FUNNEL);
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    const edit = (session: string) => `{"timestamp":"${now}","type":"edit-advisory","source":"team-gate","file":"a.ts","session":"${session}","slice":"full","reminded":true}`;
    fs.writeFileSync(filePath, [
      edit('fg'), edit('bg'), edit('bg-none'), edit('old-host'), edit('blocked'),
      // foreground: the delegation hook read the stop event's state
      `{"timestamp":"${now}","type":"delegation","source":"delegation-hook","subagent":"paradigm:builder","credited":true,"receipt":"parsed","session":"fg"}`,
      // background: a launch acknowledgement, then the credited row from receipt ingest at the stop
      `{"timestamp":"${now}","type":"delegation","source":"delegation-hook","subagent":"paradigm:builder","credited":false,"receipt":"launched","session":"bg"}`,
      `{"timestamp":"${now}","type":"delegation","source":"receipt-ingest","subagent":"paradigm:builder","credited":true,"receipt":"parsed","session":"bg"}`,
      // background, and the agent never gave a receipt: the launch row is all there is
      `{"timestamp":"${now}","type":"delegation","source":"delegation-hook","subagent":"paradigm:tester","credited":false,"receipt":"launched","session":"bg-none"}`,
      `{"timestamp":"${now}","type":"delegation","source":"delegation-hook","subagent":"paradigm:tester","credited":false,"receipt":"uncredited-no-receipt","session":"old-host"}`,
      // a parsed receipt that carried a blocker holds the credit
      `{"timestamp":"${now}","type":"delegation","source":"delegation-hook","subagent":"paradigm:tester","credited":false,"receipt":"parsed","session":"blocked"}`,
    ].join('\n') + '\n');

    const events = readTeamFunnelEvents(dir);
    expect(events.filter((e) => e.type === 'delegation').map((e) => e.receipt)).toEqual(['parsed', 'launched', 'parsed', 'launched', 'uncredited-no-receipt', 'parsed']);
    const s = summarizeTeamFunnel(dir);
    expect(s.delegations).toBe(2);
    expect(s.firstEditSessions).toBe(5);
    expect(s.teamSessions).toBe(2); // fg and bg
    expect(s.sessionInvocationRate).toBeCloseTo(2 / 5);
  });

  it('`channel` splits first edits: seen before an edit, or after a Bash command wrote the file', () => {
    appendTeamFunnelEvent(dir, { type: 'edit-advisory', source: 'team-gate', channel: 'edit', file: 'a.ts', session: 's1', slice: 'full', reminded: true });
    appendTeamFunnelEvent(dir, { type: 'edit-advisory', source: 'team-gate', channel: 'bash', file: 'b.ts', session: 's2', slice: 'full', dep_traps: 2, reminded: true });
    appendTeamFunnelEvent(dir, { type: 'edit-advisory', source: 'team-gate', channel: 'bash', file: 'c.ts', session: 's2', agent_type: 'paradigm:builder', slice: 'none', reminded: false });
    appendTeamFunnelEvent(dir, { type: 'edit-advisory', source: 'team-gate', channel: 'bash', file: 'd.ts', session: 's3', reminded: true }); // a reminder alone: not a first edit
    appendTeamFunnelEvent(dir, { type: 'edit-advisory', source: 'team-gate', file: 'e.ts', session: 's4', slice: 'full', reminded: false }); // a row from before the shell channel
    const events = readTeamFunnelEvents(dir);
    expect(events[1]).toMatchObject({ channel: 'bash', dep_traps: 2 });
    const s = summarizeTeamFunnel(dir);
    expect(s.firstEdits).toBe(3);
    expect(s.subagentFirstEdits).toBe(1);
    expect(s.firstEditsByChannel).toEqual({ edit: 2, bash: 2 });
    expect(s.firstEditSessions).toBe(3); // a bash first edit opens a session in the per-session rate like any other
  });

  it('9.0 rows: a first write of a file briefed on a Read counts as a first edit; a `brief` row is a delivery, not an edit', () => {
    // the read delivery, then the first write of that file: no push, so no `slice`
    appendTeamFunnelEvent(dir, { type: 'brief', source: 'team-gate', channel: 'read', file: 'a.ts', session: 's1', kind: 'full', delivered: 'read', brief_chars: 540, index: 'fresh' });
    appendTeamFunnelEvent(dir, { type: 'edit-advisory', source: 'team-gate', channel: 'edit', file: 'a.ts', session: 's1', delivered: 'read', before_write: true, brief_chars: 540, index: 'fresh', reminded: true });
    // a start brief for a subagent, and that subagent's first write
    appendTeamFunnelEvent(dir, { type: 'brief', source: 'brief-start', channel: 'start', session: 's1', agent_type: 'paradigm:builder', delivered: 'start', run: 'r-0a1b2c3d', files: 2, brief_chars: 858, index: 'fresh' });
    appendTeamFunnelEvent(dir, { type: 'edit-advisory', source: 'team-gate', channel: 'bash', file: 'b.ts', session: 's1', agent_type: 'paradigm:builder', delivered: 'start', before_write: true, reminded: false });
    // a file written without being read: the 8.5 push, said at the write
    appendTeamFunnelEvent(dir, { type: 'edit-advisory', source: 'team-gate', channel: 'edit', file: 'c.ts', session: 's2', slice: 'full', delivered: 'edit', before_write: false, index: 'stale', reminded: false });
    // a reminder with no file behind it is still not a first edit
    appendTeamFunnelEvent(dir, { type: 'edit-advisory', source: 'team-gate', channel: 'edit', file: 'x.test.ts', session: 's3', reminded: true });
    const events = readTeamFunnelEvents(dir);
    expect(events.filter((e) => e.type === 'brief').map((e) => [e.channel, e.delivered, e.run ?? null])).toEqual([['read', 'read', null], ['start', 'start', 'r-0a1b2c3d']]);
    const s = summarizeTeamFunnel(dir);
    expect(s.firstEdits).toBe(2); // s1 a.ts and s2 c.ts
    expect(s.subagentFirstEdits).toBe(1);
    expect(s.firstEditsByChannel).toEqual({ edit: 2, bash: 1 });
    expect(s.firstEditSessions).toBe(2);
    expect(s.reminders).toBe(2);
    // the share of first writes that had their brief first is readable from the rows
    const writes = events.filter((e) => e.type === 'edit-advisory' && e.before_write !== undefined);
    expect(writes.filter((e) => e.before_write).length / writes.length).toBeCloseTo(2 / 3);
  });

  it('per-session rate is null until a first-edit row carries a session', () => {
    appendTeamFunnelEvent(dir, { type: 'edit-advisory', source: 'team-gate', file: 'a.ts' });
    appendTeamFunnelEvent(dir, { type: 'delegation', subagent: 'paradigm:builder', credited: true });
    const s = summarizeTeamFunnel(dir);
    expect(s.firstEdits).toBe(1);
    expect(s.delegations).toBe(1);
    expect(s.sessionInvocationRate).toBeNull();
  });

  it('exports the four ratified solo reasons', () => {
    expect(SOLO_REASONS).toEqual(['trivial', 'hotfix', 'user-directed', 'exploratory']);
  });
});
