// @keeps guards the one parse rule: lint, purpose validate, integrity and doctor each report a .purpose that strict YAML rejects (T-2026-12-14-001)
/**
 * purpose-one-parse-rule.test — T-2026-12-14-001: every CLI reader of a
 * .purpose file (lint, purpose validate, integrity, doctor) uses the one shared
 * purpose-core parse and REPORTS a file that does not parse. Before the fix
 * lint and validate accepted a bare `- !signal` item that js-yaml rejects, and
 * integrity silently dropped a file with an unquoted `key: value` inside a
 * description (its symbols vanished; undeclared references jumped).
 *
 * Commands run in-process; process.exit is mocked to throw so the exit code is
 * observable.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import * as fs from 'fs';
import * as path from 'path';
import * as yaml from 'js-yaml';
import { lintCommand } from '../src/commands/lint.js';
import { purposeValidateCommand } from '../src/commands/purpose/validate.js';
import { integrityCommand } from '../src/commands/integrity.js';
import { doctorCommand } from '../src/commands/doctor/index.js';
import { createTempProject } from '../src/test-utils.js';

const MALFORMED = {
  'bare signal item': 'description: x\ncomponents:\n  checkout:\n    description: y\n    signals:\n      - !order-placed\n',
  'colon inside a plain description': 'description: x\ncomponents:\n  checkout:\n    description: runs with discipline: auto set\n',
};

class ExitCalled extends Error {}

let root: string;
let cleanup: () => void;
let out: string[];
let exitCode: number | undefined;

beforeEach(() => {
  const project = createTempProject();
  root = project.rootDir;
  cleanup = project.cleanup;
  out = [];
  exitCode = undefined;
  process.exitCode = undefined;
  const capture = (...args: unknown[]) => { out.push(args.map(String).join(' ')); };
  vi.spyOn(console, 'log').mockImplementation(capture);
  vi.spyOn(console, 'error').mockImplementation(capture);
  vi.spyOn(console, 'warn').mockImplementation(capture);
  vi.spyOn(process.stderr, 'write').mockImplementation(((chunk: unknown) => { out.push(String(chunk)); return true; }) as never);
  vi.spyOn(process, 'exit').mockImplementation(((code?: number) => {
    exitCode = code;
    throw new ExitCalled();
  }) as never);
  // A healthy file beside the broken one: it must still be read.
  fs.mkdirSync(path.join(root, 'ok'), { recursive: true });
  fs.writeFileSync(path.join(root, 'ok', '.purpose'), 'description: ok\ncomponents:\n  ok-widget:\n    description: fine\n');
});

afterEach(() => {
  vi.restoreAllMocks();
  process.exitCode = undefined;
  cleanup();
});

async function run(fn: () => Promise<unknown>): Promise<string> {
  try { await fn(); } catch (e) { if (!(e instanceof ExitCalled)) throw e; }
  return out.join('\n').replace(/\x1b\[[0-9;]*m/g, '');
}

function writeBroken(content: string): string {
  const dir = path.join(root, 'src');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, '.purpose'), content);
  return path.join(dir, '.purpose');
}

describe.each(Object.entries(MALFORMED))('one parse rule: %s', (_name, content) => {
  it('js-yaml rejects the file (the rule matches strict YAML)', () => {
    expect(() => yaml.load(content)).toThrow();
  });

  it('lint reports an error and exits 1', async () => {
    writeBroken(content);
    const text = await run(() => lintCommand(root, { json: true }));
    const res = JSON.parse(text.slice(text.indexOf('{')));
    const broken = res.files.find((f: { path: string }) => f.path.startsWith('src'));
    expect(broken.valid).toBe(false);
    expect(broken.errors[0].message).toMatch(/YAML syntax error|Unquoted symbol list item/);
    expect(exitCode).toBe(1);
  });

  it('purpose validate reports an error and exits 1 (directory and single file)', async () => {
    const file = writeBroken(content);
    let text = await run(() => purposeValidateCommand(root));
    expect(text).toContain(path.join('src', '.purpose'));
    expect(text).toMatch(/Validation failed: [1-9]\d* error/);
    expect(exitCode).toBe(1);
    out.length = 0; exitCode = undefined;
    text = await run(() => purposeValidateCommand(file));
    expect(text).toMatch(/Validation failed/);
    expect(exitCode).toBe(1);
  });

  it('integrity reports a parse failure instead of skipping the file', async () => {
    writeBroken(content);
    const text = await run(() => integrityCommand({ json: true, rootDir: root }));
    const res = JSON.parse(text.slice(text.indexOf('{"parseFailureCount"')));
    expect(res.parseFailureCount).toBe(1);
    expect(res.details.parseFailures[0].file).toBe(path.join('src', '.purpose'));
    expect(res.details.parseFailures[0].message).toContain('did not parse');
    expect(process.exitCode).toBe(1);
  });

  it('doctor reports an error result naming the file', async () => {
    writeBroken(content);
    const text = await run(() => doctorCommand({ rootDir: root }));
    expect(text).toMatch(/Purpose files parse/);
    expect(text).toContain(path.join('src', '.purpose'));
  });
});

describe('one parse rule: healthy project', () => {
  it('integrity text mode says every .purpose parses', async () => {
    const text = await run(() => integrityCommand({ rootDir: root }));
    expect(text).toContain('All .purpose files parse');
    expect(process.exitCode).toBeUndefined();
  });
});
