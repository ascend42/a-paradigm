// @keeps pins what the Stop hook is handed: with no config, or an unknown level, every check is off and the threshold is 3; a threshold of 0 is kept
/**
 * resolveForHooks: what `paradigm enforcement resolve --json` prints for the
 * Stop hook. Every check severity plus orchestrationThreshold (default 3).
 */
import { describe, it, expect, afterEach } from 'vitest';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { loadEnforcementConfig, resolveAllChecks, resolveForHooks, CHECK_IDS, getPreset } from './index.js';

const dirs: string[] = [];
afterEach(() => {
  for (const d of dirs.splice(0)) fs.rmSync(d, { recursive: true, force: true });
});

function load(configYaml: string | null) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'enf-loader-'));
  dirs.push(root);
  if (configYaml !== null) {
    fs.mkdirSync(path.join(root, '.paradigm'));
    fs.writeFileSync(path.join(root, '.paradigm', 'config.yaml'), configYaml);
  }
  return loadEnforcementConfig(root);
}

describe('resolveForHooks', () => {
  it('is resolveAllChecks plus orchestrationThreshold, nothing else', () => {
    const config = load('version: "1.0"\nproject: t\nenforcement:\n  level: strict\n  orchestration:\n    threshold: 7\n');
    const out = resolveForHooks(config);
    const { orchestrationThreshold, ...checks } = out;
    expect(orchestrationThreshold).toBe(7);
    expect(checks).toEqual(resolveAllChecks(config));
    expect(Object.keys(checks).sort()).toEqual([...CHECK_IDS].sort());
    // The rule, stated apart from the code under test (9.0 prune batch: the line above compares the
    // function with a function it calls): at `strict` no check is off.
    expect(Object.values(checks).filter((v) => v !== 'block' && v !== 'warn')).toEqual([]);
  });

  it('defaults to threshold 3 and the none preset with no config file', () => {
    const out = resolveForHooks(load(null));
    expect(out.orchestrationThreshold).toBe(3);
    const { orchestrationThreshold: _t, ...checks } = out;
    expect(checks).toEqual(getPreset('none'));
    // `none` means every check is off, whatever getPreset returns.
    expect(Object.keys(checks).length).toBe(CHECK_IDS.length);
    expect(Object.values(checks).filter((v) => v !== 'off')).toEqual([]);
  });

  it('a non-numeric threshold falls back to 3', () => {
    const out = resolveForHooks(load('version: "1.0"\nproject: t\nenforcement:\n  orchestration:\n    threshold: "5"\n'));
    expect(out.orchestrationThreshold).toBe(3);
  });

  it('keeps a threshold of 0 (every change orchestrates) rather than defaulting', () => {
    const out = resolveForHooks(load('version: "1.0"\nproject: t\nenforcement:\n  orchestration:\n    threshold: 0\n'));
    expect(out.orchestrationThreshold).toBe(0);
  });

  it('applies valid per-check overrides and ignores invalid ones', () => {
    const id = CHECK_IDS[0];
    const out = resolveForHooks(
      load(`version: "1.0"\nproject: t\nenforcement:\n  level: none\n  checks:\n    ${id}: block\n    not-a-check: block\n`),
    );
    expect(out[id]).toBe('block');
    expect((out as Record<string, unknown>)['not-a-check']).toBeUndefined();
  });

  it('an unknown level falls back to the default preset', () => {
    const out = resolveForHooks(load('version: "1.0"\nproject: t\nenforcement:\n  level: paranoid\n'));
    const { orchestrationThreshold: _t, ...checks } = out;
    expect(checks).toEqual(getPreset('none'));
    // `none` means every check is off, whatever getPreset returns.
    expect(Object.keys(checks).length).toBe(CHECK_IDS.length);
    expect(Object.values(checks).filter((v) => v !== 'off')).toEqual([]);
  });
});
