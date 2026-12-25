import { describe, expect, it } from 'vitest';
import { newRunId } from './run.js';

const AT = new Date('2026-12-25T23:55:17.120Z');

describe('newRunId', () => {
  it('two runs in one second have their own ids, the later one last', () => {
    const first = newRunId(AT, []);
    const second = newRunId(new Date(AT.getTime() + 300), [first]);
    expect(second).not.toBe(first);
    expect([`${second}.json`, `${first}.json`].sort()).toEqual([`${first}.json`, `${second}.json`]);
  });

  it('an id that is taken is never used again, and the ids stay in order', () => {
    const ids: string[] = [];
    for (let i = 0; i < 5; i++) ids.push(newRunId(AT, ids));
    expect(new Set(ids).size).toBe(5);
    expect([...ids].sort()).toEqual(ids);
    for (const id of ids) expect(id).toMatch(/^[A-Za-z0-9_-]{1,80}$/);
  });
});
