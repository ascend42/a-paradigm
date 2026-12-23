// @keeps the Stop hook appends nothing to the repository's event stream: no hook source calls `paradigm event emit`
/**
 * Loid's 9.0 review, I10: a hook writes nothing new into the repository.
 * `.paradigm/events/stream.jsonl` is a file in the repository, and the Stop
 * hook appended to it on every held turn through `paradigm event emit`.
 * This reads the hook SOURCES (scripts/), which generate-hooks.mjs copies.
 */
import { describe, expect, it } from 'vitest';
import * as fs from 'fs';
import * as path from 'path';

const SCRIPTS = path.resolve(__dirname, '../src/commands/hooks/scripts');

describe('hook sources and the repository event stream', () => {
  it('no hook script runs `event emit` or names stream.jsonl', () => {
    const scripts = fs.readdirSync(SCRIPTS).filter((f) => f.endsWith('.sh'));
    expect(scripts).toContain('claude-code-stop.sh');
    for (const name of scripts) {
      const code = fs.readFileSync(path.join(SCRIPTS, name), 'utf8').split('\n').filter((l) => !l.trim().startsWith('#')).join('\n');
      expect(code, name).not.toMatch(/\bevent emit\b/);
      expect(code, name).not.toMatch(/events\/stream\.jsonl/);
    }
  });
});
