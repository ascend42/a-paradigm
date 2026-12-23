import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import * as fs from 'fs';
import * as path from 'path';
import * as os from 'os';

// Mock @a-company/premise-core before importing the module under test
vi.mock('@a-company/premise-core', () => ({
  searchSymbols: vi.fn(),
  checkAspectAnchors: vi.fn(),
}));

import { checkSpecCompliance, type ComplianceContext } from './compliance-checker.js';
import { searchSymbols, checkAspectAnchors, type SymbolIndex } from '@a-company/premise-core';

const mockSearchSymbols = vi.mocked(searchSymbols);
const mockCheckAspectAnchors = vi.mocked(checkAspectAnchors);

let tmpDir: string;

beforeEach(() => {
  tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'compliance-check-'));
  vi.clearAllMocks();
  // Default: checkAspectAnchors returns empty (no aspect-anchor issues)
  mockCheckAspectAnchors.mockReturnValue([]);
});

afterEach(() => {
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

// ────────────────────────────────────────────────────────
// checkSpecCompliance
// ────────────────────────────────────────────────────────

describe('checkSpecCompliance', () => {
  function makeCtx(overrides?: Partial<ComplianceContext>): ComplianceContext {
    return {
      rootDir: tmpDir,
      // premise-core is mocked here, so the index is never read.
      index: {} as SymbolIndex,
      gateConfig: null,
      purposeFiles: [],
      ...overrides,
    };
  }

  it('unregistered symbol produces blocking finding with purpose-coverage category', () => {
    mockSearchSymbols.mockReturnValue([]);

    const findings = checkSpecCompliance([], ['#unregistered'], makeCtx());

    expect(findings.length).toBeGreaterThanOrEqual(1);
    const purposeFinding = findings.find(f => f.category === 'purpose-coverage');
    expect(purposeFinding).toBeDefined();
    expect(purposeFinding!.type).toBe('blocking');
    expect(purposeFinding!.message).toContain('#unregistered');
  });

  it('gate symbol not in portal produces blocking finding with portal-compliance category', () => {
    // searchSymbols returns empty for the gate (not registered in purpose)
    // but the portal-compliance check is independent of that
    mockSearchSymbols.mockReturnValue([]);

    const ctx = makeCtx({
      gateConfig: {
        gates: {},
        routes: {},
      },
    });

    const findings = checkSpecCompliance([], ['^my-gate'], ctx);

    const portalFinding = findings.find(f => f.category === 'portal-compliance');
    expect(portalFinding).toBeDefined();
    expect(portalFinding!.type).toBe('blocking');
    expect(portalFinding!.message).toContain('^my-gate');
  });

  it('gate declared in portal does not produce portal-compliance finding', () => {
    mockSearchSymbols.mockReturnValue([
      { id: '1', symbol: '^auth', type: 'gate', source: 'portal', filePath: 'portal.yaml', data: {}, references: [], referencedBy: [] },
    ]);

    const ctx = makeCtx({
      gateConfig: {
        gates: { '^auth': { description: 'Auth gate' } },
        routes: {},
      },
    });

    const findings = checkSpecCompliance([], ['^auth'], ctx);
    const portalFinding = findings.find(f => f.category === 'portal-compliance');

    expect(portalFinding).toBeUndefined();
  });

  it('empty inputs produce no findings', () => {
    const findings = checkSpecCompliance([], [], makeCtx());

    expect(findings).toEqual([]);
  });

  it('registered symbol does not produce purpose-coverage finding', () => {
    mockSearchSymbols.mockReturnValue([
      { id: '1', symbol: '#known', type: 'component', source: 'purpose', filePath: '.purpose', data: {}, references: [], referencedBy: [] },
    ]);

    const findings = checkSpecCompliance([], ['#known'], makeCtx());
    const purposeFinding = findings.find(f => f.category === 'purpose-coverage');

    expect(purposeFinding).toBeUndefined();
  });
});
