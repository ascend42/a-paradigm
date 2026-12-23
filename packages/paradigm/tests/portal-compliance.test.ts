// @keeps guards the five auth-bypass shapes of the 2026-04-22 security audit: a prefixed gate key, duplicate route keys, gates as an array, an unparseable portal file
/**
 * Regression tests for portal-compliance.ts — v5.37.12 security patch.
 *
 * Covers the five auth-bypass scenarios A-E from the 2026-04-22 security audit:
 *
 *   A. Prefix mismatch (`^authenticated:` key) → compliance reports drift,
 *      stop hook blocks. (Bug 1 does NOT cause bypass in the stop-hook path
 *      because portal-compliance.ts strips `^` in `extractDeclaredGates` —
 *      test verifies no regression.)
 *
 *   B. Duplicate route keys → js-yaml throws → FAIL CLOSED: violation status,
 *      stop hook blocks. Regression guard against the silent-null cascade
 *      (portal-compliance.ts:93-95 pre-fix).
 *
 *   C. Gate[] Array shape (correct runtime) → compliance correctly resolves
 *      gate ids (not numeric indices from Object.keys). Regression guard
 *      against Scenario C auth-bypass in compliance-checker.ts / pm.ts.
 *
 *   D. `paradigm compliance-check` subprocess crash (non-zero exit) → stop
 *      hook blocks, NOT silently empty COMPLIANCE_RESULT. Tested via
 *      shell-level behavior: the `|| true` was removed so `$?` now flows.
 *
 *   E. Valid portal.yaml → compliance passes (regression direction — confirm
 *      the discriminated-union refactor didn't break the happy path).
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import * as fs from 'fs';
import * as path from 'path';
import * as os from 'os';
import { execFileSync } from 'child_process';
import {
  loadPortalConfig,
  checkPortalCompliance,
} from '../src/core/portal-compliance.js';

let tmpDir: string;

beforeEach(() => {
  tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'portal-compliance-test-'));
});

afterEach(() => {
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

describe('loadPortalConfig (discriminated union)', () => {
  it('returns { status: "missing" } when portal.yaml does not exist', () => {
    const r = loadPortalConfig(tmpDir);
    expect(r.status).toBe('missing');
  });

  it('returns { status: "ok" } with parsed data for valid portal.yaml', () => {
    fs.writeFileSync(
      path.join(tmpDir, 'portal.yaml'),
      'version: "2.0"\ngates:\n  authenticated:\n    description: x\n    prizes: []\n',
    );
    const r = loadPortalConfig(tmpDir);
    expect(r.status).toBe('ok');
    if (r.status === 'ok') {
      expect(r.data.gates?.authenticated).toBeDefined();
    }
  });

  it('returns { status: "unparseable", errorClass: "duplicate-key" } for duplicate keys', () => {
    fs.writeFileSync(
      path.join(tmpDir, 'portal.yaml'),
      [
        'version: "2.0"',
        'gates:',
        '  my-secret-gate:',
        '    description: a',
        '  my-secret-gate:',
        '    description: b',
      ].join('\n') + '\n',
    );
    const r = loadPortalConfig(tmpDir);
    expect(r.status).toBe('unparseable');
    if (r.status === 'unparseable') {
      expect(r.errorClass).toBe('duplicate-key');
      // SECURITY: detail MUST NOT contain the gate name from the file.
      expect(r.detail).not.toContain('my-secret-gate');
    }
  });
});

// ──────────────────────────────────────────────────────
// Scenario A: Prefix mismatch — ^authenticated: key form
// ──────────────────────────────────────────────────────
describe('Scenario A: ^-prefixed gate key form parses and matches bare references', () => {
  it('`^authenticated:` key is stripped and matches `^authenticated` refs in .purpose', async () => {
    // CLAUDE.md / site docs historically show `^authenticated:` as the key.
    // portal-compliance.ts strips `^` in extractDeclaredGates (Bug 1 does not
    // cause auth bypass in the stop-hook path). Regression guard.
    fs.writeFileSync(
      path.join(tmpDir, 'portal.yaml'),
      [
        'version: "2.0"',
        'gates:',
        '  "^authenticated":',
        '    description: user is logged in',
        '    prizes: []',
      ].join('\n') + '\n',
    );

    // .purpose file that references the gate.
    fs.writeFileSync(
      path.join(tmpDir, '.purpose'),
      [
        'version: 2.0.0',
        'description: test',
        'components:',
        '  handler:',
        '    description: guarded by ^authenticated',
        '    type: handler',
      ].join('\n') + '\n',
    );

    const report = await checkPortalCompliance(tmpDir);
    // With the prefix stripped, `authenticated` is declared AND referenced.
    expect(report.status).toBe('compliant');
    expect(report.usedButUndeclared).not.toContain('authenticated');
  });
});

// ──────────────────────────────────────────────────────
// Scenario B: Duplicate route keys — FAIL CLOSED
// ──────────────────────────────────────────────────────
describe('Scenario B: duplicate route keys block (do not silently fall through)', () => {
  it('compliance status is "violations" when portal.yaml has duplicate route keys', async () => {
    fs.writeFileSync(
      path.join(tmpDir, 'portal.yaml'),
      [
        'version: "2.0"',
        'gates:',
        '  authenticated:',
        '    description: x',
        '    prizes: []',
        'routes:',
        '  "GET /api/admin":',
        '    - ^authenticated',
        '    - ^admin',
        '  "GET /api/admin":',
        '    - ^authenticated',
      ].join('\n') + '\n',
    );

    const report = await checkPortalCompliance(tmpDir);
    expect(report.status).toBe('violations');
    expect(report.portalError).toBeDefined();
    expect(report.portalError?.kind).toBe('unparseable');
    expect(report.portalError?.errorClass).toBe('duplicate-key');

    // SECURITY: the suggestions string must not echo gate names or paths.
    const joined = report.suggestions.join(' ');
    expect(joined).not.toContain('/api/admin');
    expect(joined).not.toContain('^admin');
    expect(joined).not.toContain('authenticated');
  });

  it('stop hook reads non-zero usedButUndeclaredCount so session blocks', async () => {
    fs.writeFileSync(
      path.join(tmpDir, 'portal.yaml'),
      'gates:\n  a:\n    description: x\n  a:\n    description: y\n',
    );
    const report = await checkPortalCompliance(tmpDir);
    // The stop hook grep-extracts usedButUndeclaredCount from the JSON. A
    // non-zero value is what causes it to block. We emit the sentinel
    // '__portal_unparseable__' to force the count > 0.
    expect(report.usedButUndeclared.length).toBeGreaterThan(0);
  });
});

// ──────────────────────────────────────────────────────
// Scenario C: Gate[] Array shape — NOT Object.keys(Array)
// ──────────────────────────────────────────────────────
describe('Scenario C: gateConfig.gates as Gate[] resolves by id, not numeric index', () => {
  it('extractDeclaredGateNames returns gate ids, not ["0","1","2"]', async () => {
    // Exercise compliance-checker.ts via a dynamic import so the paradigm
    // package doesn't take a build-time dep on paradigm-mcp. We import the
    // already-built output (acceptable because the fix is runtime-only).
    const mod = await import('../../paradigm-mcp/src/utils/compliance-checker.js');
    const gateConfig = {
      version: '2.0',
      gates: [
        { id: 'authenticated', description: 'u', locks: [], prizes: [] },
        { id: 'admin', description: 'a', locks: [], prizes: [] },
      ],
      flows: [],
      settings: { dev: { visualizerPort: 1, watcherPort: 2, autoConnect: true } },
    };
    const names = mod.extractDeclaredGateNames(gateConfig as unknown as Parameters<typeof mod.extractDeclaredGateNames>[0]);
    expect(names.sort()).toEqual(['admin', 'authenticated']);
    expect(names).not.toContain('0');
    expect(names).not.toContain('1');
  });

  it('extractDeclaredGateNames throws on unrecognized gates shape (no silent degrade)', async () => {
    const mod = await import('../../paradigm-mcp/src/utils/compliance-checker.js');
    expect(() =>
      mod.extractDeclaredGateNames({ gates: 'not-an-array-or-record' as unknown } as Parameters<typeof mod.extractDeclaredGateNames>[0]),
    ).toThrow(/Invalid gateConfig.gates shape/);
  });
});

// ──────────────────────────────────────────────────────
// Scenario D: Stop-hook exit-code propagation (shell-level)
// ──────────────────────────────────────────────────────
describe('Scenario D: non-zero exit from compliance-check propagates', () => {
  it('removed `|| true` means subprocess failure flows to $?', () => {
    // The fix is in paradigm-common.sh. Verify the exact idiom is no longer
    // present at the portal-compliance invocation site.
    const scriptPath = path.resolve(
      __dirname,
      '..',
      'src',
      'commands',
      'hooks',
      'scripts',
      'paradigm-common.sh',
    );
    const src = fs.readFileSync(scriptPath, 'utf-8');

    // The specific masking idiom MUST NOT appear on compliance-check lines.
    const complianceLines = src
      .split('\n')
      .filter(l => l.includes('paradigm compliance-check'));
    expect(complianceLines.length).toBeGreaterThan(0);
    for (const line of complianceLines) {
      expect(line).not.toMatch(/\|\|\s*true\s*$/);
    }

    // And the new COMPLIANCE_EXIT tracking MUST be present.
    expect(src).toContain('COMPLIANCE_EXIT');
    expect(src).toContain('compliance-check failed to run');
  });

  it('simulated crashing compliance-check via bash wrapper → block violation emitted', () => {
    // Shell-level repro: write a tiny stand-in script that simulates the
    // `|| true` bug vs. the fixed behavior, confirm $? is now non-zero.
    const fakeBin = path.join(tmpDir, 'fake-compliance-check.sh');
    fs.writeFileSync(
      fakeBin,
      '#!/usr/bin/env bash\necho "simulated crash" >&2\nexit 42\n',
      { mode: 0o755 },
    );

    // Buggy (pre-fix) idiom: || true swallows exit code.
    const buggy = execFileSync('bash', [
      '-c',
      `RESULT=$(${fakeBin} 2>/dev/null) || true; echo "exit=$?"`,
    ], { encoding: 'utf-8' });
    expect(buggy.trim()).toBe('exit=0');

    // Fixed idiom: capture exit code explicitly.
    const fixed = execFileSync('bash', [
      '-c',
      `RESULT=$(${fakeBin} 2>/dev/null); CODE=$?; echo "exit=$CODE"`,
    ], { encoding: 'utf-8' });
    expect(fixed.trim()).toBe('exit=42');
  });
});

// ──────────────────────────────────────────────────────
// Scenario E: Valid portal.yaml compliance passes (regression direction)
// ──────────────────────────────────────────────────────
describe('Scenario E: valid portal.yaml → compliance passes', () => {
  it('a well-formed portal with declared gates and matching refs reports compliant', async () => {
    fs.writeFileSync(
      path.join(tmpDir, 'portal.yaml'),
      [
        'version: "2.0"',
        'gates:',
        '  authenticated:',
        '    description: user logged in',
        '    prizes: []',
        '  admin:',
        '    description: admin role',
        '    prizes: []',
        'routes:',
        '  "GET /api/foo":',
        '    - ^authenticated',
      ].join('\n') + '\n',
    );

    // .purpose file referencing both gates so they are "used".
    fs.writeFileSync(
      path.join(tmpDir, '.purpose'),
      [
        'version: 2.0.0',
        'description: test',
        'components:',
        '  foo:',
        '    description: uses ^authenticated and ^admin',
        '    type: handler',
      ].join('\n') + '\n',
    );

    const report = await checkPortalCompliance(tmpDir);
    // Compliant or warnings (depending on findGateReferences coverage of tmp
    // dirs). The critical assertion is: NOT violations, NO sentinel, NO
    // portalError.
    expect(['compliant', 'warnings']).toContain(report.status);
    expect(report.portalError).toBeUndefined();
    expect(report.usedButUndeclared).not.toContain('__portal_unparseable__');
  });
});

// ============================================================================
// v5.38.0 — Bug 1 lenient prefix parser + near-match suggestions
// ============================================================================

describe('Bug 1 (v5.38.0): lenient prefix parser accepts both `^gate:` and `gate:` keys', () => {
  it('strips leading `^` from gate key — bare form still matches', async () => {
    fs.writeFileSync(
      path.join(tmpDir, 'portal.yaml'),
      [
        'version: "2.0"',
        'gates:',
        '  authenticated:',
        '    description: bare form',
        '    prizes: []',
      ].join('\n') + '\n',
    );
    fs.writeFileSync(
      path.join(tmpDir, '.purpose'),
      [
        'version: 2.0.0',
        'description: test',
        'components:',
        '  foo:',
        '    description: uses ^authenticated',
        '    type: handler',
      ].join('\n') + '\n',
    );

    const report = await checkPortalCompliance(tmpDir);
    // Bare form should be recognized — no unparseable sentinel.
    expect(report.portalError).toBeUndefined();
    expect(report.usedButUndeclared).not.toContain('authenticated');
    expect(report.usedButUndeclared).not.toContain('__portal_unparseable__');
  });

  it('prefixed `^authenticated:` key still resolves to `authenticated` gate name', async () => {
    // Back-compat: projects that followed the pre-fix site docs have
    // `^authenticated:` keys. The stop-hook path (portal-compliance.ts)
    // already stripped `^` in extractDeclaredGates (v5.37.x), and the scan-index
    // path (portal-core parser.ts — v5.38.0 fix) now also strips it.
    fs.writeFileSync(
      path.join(tmpDir, 'portal.yaml'),
      [
        'version: "2.0"',
        'gates:',
        '  ^authenticated:',
        '    description: prefixed form',
        '    prizes: []',
      ].join('\n') + '\n',
    );
    fs.writeFileSync(
      path.join(tmpDir, '.purpose'),
      [
        'version: 2.0.0',
        'description: test',
        'components:',
        '  foo:',
        '    description: uses ^authenticated',
        '    type: handler',
      ].join('\n') + '\n',
    );

    const report = await checkPortalCompliance(tmpDir);
    // Stop-hook path: should not see undeclared because extractDeclaredGates
    // strips `^`. Bug 1 fix in portal-core parser is what's tested for the
    // scan-index path; portal-core parser test lives in that package.
    expect(report.portalError).toBeUndefined();
    expect(report.usedButUndeclared).not.toContain('authenticated');
  });
});

describe('Bug 1 / v5.38.0: portal-core parser strips `^` prefix from gate.id', async () => {
  // This test runs inline against the imported parser to verify the scan-index
  // symbol is `^authenticated`, not `^^authenticated`, after parseGateConfig.
  const { parseGateConfig } = await import('@a-company/portal-core');

  it('prefixed key produces bare id + single-caret symbol downstream', async () => {
    fs.writeFileSync(
      path.join(tmpDir, 'portal.yaml'),
      [
        'version: "2.0"',
        'gates:',
        '  ^authenticated:',
        '    description: test',
        '    prizes: []',
      ].join('\n') + '\n',
    );
    const parsed = await parseGateConfig(path.join(tmpDir, 'portal.yaml'));
    expect(parsed.gates).toHaveLength(1);
    // The Bug 1 fix: id is `authenticated`, not `^authenticated`
    expect(parsed.gates[0].id).toBe('authenticated');
  });

  it('bare key produces bare id (no regression)', async () => {
    fs.writeFileSync(
      path.join(tmpDir, 'portal.yaml'),
      [
        'version: "2.0"',
        'gates:',
        '  authenticated:',
        '    description: test',
        '    prizes: []',
      ].join('\n') + '\n',
    );
    const parsed = await parseGateConfig(path.join(tmpDir, 'portal.yaml'));
    expect(parsed.gates[0].id).toBe('authenticated');
  });
});

describe('v5.38.0: near-match suggestions on compliance report', () => {
  it('surfaces a typo hint when code uses `authencated` and portal declares `authenticated`', async () => {
    fs.writeFileSync(
      path.join(tmpDir, 'portal.yaml'),
      [
        'version: "2.0"',
        'gates:',
        '  authenticated:',
        '    description: real',
        '    prizes: []',
      ].join('\n') + '\n',
    );
    fs.writeFileSync(
      path.join(tmpDir, '.purpose'),
      [
        'version: 2.0.0',
        'description: test',
        'components:',
        '  foo:',
        '    description: uses ^authencated',
        '    type: handler',
      ].join('\n') + '\n',
    );

    const report = await checkPortalCompliance(tmpDir);
    expect(report.usedButUndeclared).toContain('authencated');
    expect(report.nearMatches).toBeDefined();
    const hint = report.nearMatches!.find(m => m.gate === 'authencated');
    expect(hint).toBeDefined();
    expect(hint!.didYouMean).toBe('authenticated');
  });
});

describe('v5.38.0: PARADIGM_STRICT=1 flag', () => {
  const ORIG_STRICT = process.env.PARADIGM_STRICT;
  afterEach(() => {
    if (ORIG_STRICT === undefined) delete process.env.PARADIGM_STRICT;
    else process.env.PARADIGM_STRICT = ORIG_STRICT;
  });

  it('isStrictMode reflects env var — off by default, on when set', async () => {
    const { isStrictMode } = await import('../../paradigm-mcp/src/utils/strict-mode.js');
    delete process.env.PARADIGM_STRICT;
    expect(isStrictMode()).toBe(false);
    process.env.PARADIGM_STRICT = '1';
    expect(isStrictMode()).toBe(true);
    process.env.PARADIGM_STRICT = 'true';
    expect(isStrictMode()).toBe(true);
    process.env.PARADIGM_STRICT = '0';
    expect(isStrictMode()).toBe(false);
  });
});

describe('gate reference scan scope (stop-hook false positives, 2026-10-18)', () => {
  const rootPortal = 'version: "2.0"\ngates:\n  real:\n    description: x\n    prizes: []\n';
  const write = (rel: string, body: string) => {
    fs.mkdirSync(path.dirname(path.join(tmpDir, rel)), { recursive: true });
    fs.writeFileSync(path.join(tmpDir, rel), body);
  };

  it('skips agent worktrees and build output that hold copies of .purpose files', async () => {
    write('portal.yaml', rootPortal);
    write('.purpose', 'components:\n  a:\n    gates: [^real]\n');
    write('.claude/worktrees/agent-x/pkg/.purpose', 'components:\n  a:\n    gates: [^worktree-only]\n');
    write('site/.next/standalone/pkg/.purpose', 'components:\n  a:\n    gates: [^build-only]\n');
    const report = await checkPortalCompliance(tmpDir);
    expect(report.usedButUndeclared).toEqual([]);
  });

  it('counts a gate declared in a nested portal.yaml or a .purpose gates: section as declared', async () => {
    write('portal.yaml', rootPortal);
    write('pkg/portal.yaml', 'version: "2.0"\ngates:\n  nested-portal:\n    description: x\n    prizes: []\nroutes:\n  "GET /x": [^nested-portal]\n');
    write('app/.purpose', '#app:\n  description: v2 symbol keys are not plain YAML\n^caret-declared:\n  description: x\n');
    write('svc/.purpose', 'flows:\n  f:\n    steps:\n      - \'^plain-declared\'\ngates:\n  plain-declared:\n    description: x\n');
    write('use/.purpose', 'components:\n  u:\n    gates: [^caret-declared]\n');
    const report = await checkPortalCompliance(tmpDir);
    expect(report.usedButUndeclared).toEqual([]);
  });

  it('does not read a caret inside a token (anchor syntax) or a decorator example in docs as a gate', async () => {
    write('portal.yaml', rootPortal);
    write('.purpose', 'components:\n  a:\n    description: links like file.md#^block-id and a^b\n');
    write('docs/README.md', '@' + "Gate('docs-example')\n"); // split so this source file is not itself a match
    const report = await checkPortalCompliance(tmpDir);
    expect(report.usedButUndeclared).toEqual([]);
  });

  it('still reports a genuinely undeclared gate', async () => {
    write('portal.yaml', rootPortal);
    write('.purpose', 'components:\n  a:\n    gates: [^missing-gate]\n');
    const report = await checkPortalCompliance(tmpDir);
    expect(report.usedButUndeclared).toEqual(['missing-gate']);
  });
});

describe('gates scan skips test files and fixtures (9.0 slice 1.4, inventory G16)', () => {
  const rootPortal = 'version: "2.0"\ngates:\n  real:\n    description: x\n    prizes: []\n';
  const write = (rel: string, body: string) => {
    fs.mkdirSync(path.dirname(path.join(tmpDir, rel)), { recursive: true });
    fs.writeFileSync(path.join(tmpDir, rel), body);
  };
  const hasCodeScanner = (): boolean => {
    for (const bin of ['rg', 'grep']) {
      try {
        execFileSync(bin, ['--version'], { stdio: 'ignore' });
        return true;
      } catch {
        // try the next one
      }
    }
    return false;
  };
  const call = (fn: string, gate: string) => `${fn}('${gate}');\n`;

  it('a gate string in a test file or a fixture folder is not a gate in use; the same string in source is', async () => {
    write('portal.yaml', rootPortal);
    write('src/admin.ts', call('requireGate', 'source-gate'));
    write('src/admin.test.ts', call('requireGate', 'test-file-gate'));
    write('tests/routes.ts', call('checkGate', 'tests-dir-gate'));
    write('src/__tests__/guard.ts', call('requireGate', 'dunder-tests-gate'));
    write('src/fixtures/sample.ts', call('requireGate', 'fixture-gate'));
    write('src/__fixtures__/sample.ts', call('checkGate', 'dunder-fixture-gate'));
    if (!hasCodeScanner()) return;
    const report = await checkPortalCompliance(tmpDir);
    expect(report.usedButUndeclared).toEqual(['source-gate']);
    expect(report.status).toBe('violations');
  });

  it('with only test and fixture uses the report is clean', async () => {
    write('portal.yaml', rootPortal);
    write('.purpose', 'components:\n  a:\n    gates: [^real]\n');
    write('src/admin.spec.ts', call('requireGate', 'spec-gate'));
    write('test/fixtures/app.ts', call('requireGate', 'nested-fixture-gate'));
    const report = await checkPortalCompliance(tmpDir);
    expect(report.usedButUndeclared).toEqual([]);
  });
});
