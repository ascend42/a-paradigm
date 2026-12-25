// @keeps 9.0.2: the hook names the doctor reads (HOOK_NAMES) and the names the session-start script allows (HOOK_ALLOW) are the same set
/**
 * The doctor keeps a hook's timing rows only for names in HOOK_NAMES (doctor/hook-health.ts), and
 * claude-code-session-start.sh summarises only the names in HOOK_ALLOW. A hook that is in one and not
 * the other is silently dropped from one of them (9.0.2: PostToolUse-TaskStop was in HOOK_ALLOW only).
 */
import { describe, expect, it } from 'vitest';
import * as fs from 'fs';
import * as path from 'path';
import { HOOK_NAMES } from '../src/commands/doctor/hook-health.js';

const SCRIPT = path.resolve(__dirname, '..', 'src', 'commands', 'hooks', 'scripts', 'claude-code-session-start.sh');

describe('hook names the doctor and the session-start summary share (9.0.2, R6)', () => {
  it('HOOK_NAMES and HOOK_ALLOW hold the same names, including PostToolUse-TaskStop', () => {
    const src = fs.readFileSync(SCRIPT, 'utf8');
    const m = /^HOOK_ALLOW="([^"]*)"/m.exec(src);
    expect(m).not.toBeNull();
    const allow = m![1].trim().split(/\s+/).sort();
    expect(HOOK_NAMES.includes('PostToolUse-TaskStop')).toBe(true);
    expect([...HOOK_NAMES].sort()).toEqual(allow);
  });
});
