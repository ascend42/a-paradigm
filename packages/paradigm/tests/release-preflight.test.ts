// @keeps guards the release preflight: CI never publishes a package whose exact first-party dependency is not on npm, and fails closed on a workspace glob it cannot expand
/**
 * #release-publish (scripts/release.mjs): CI's `npm run release` never publishes a package whose exact first-party
 * dependency (one this repo does not build, today @a-company/gnomon from ascend42/a-gnomon) is not on npm, reads the
 * workspace package folders that exist rather than a hardcoded list, and audits what ships before changeset publish.
 * Moved from packages/gnomon/test/release-excludes-gnomon.test.ts with the Gnomon split (PR-A2); the Gnomon-only
 * cases (manual-only packages, platform lock, founder publish order) live in ascend42/a-gnomon.
 */
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
// @ts-expect-error -- a plain .mjs script, no declarations
import * as release from '../../../scripts/release.mjs';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const rootPkg = JSON.parse(readFileSync(path.join(REPO, 'package.json'), 'utf8'));
const paradigmPin = JSON.parse(readFileSync(path.join(REPO, 'packages/paradigm/package.json'), 'utf8')).dependencies['@a-company/gnomon'] as string;

const dirs: string[] = [];
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

/** A fake checkout: root package.json with `workspaces`, and `pkgs` as { 'packages/x': packageJson }. */
function fakeRepo(workspaces: string[], pkgs: Record<string, object>): string {
  const root = mkdtempSync(path.join(os.tmpdir(), 'release-preflight-'));
  dirs.push(root);
  writeFileSync(path.join(root, 'package.json'), JSON.stringify({ name: 'root', private: true, workspaces }));
  for (const [dir, pj] of Object.entries(pkgs)) {
    mkdirSync(path.join(root, dir), { recursive: true });
    writeFileSync(path.join(root, dir, 'package.json'), JSON.stringify(pj));
  }
  return root;
}

const noRun = (ran: string[][]) => (cmd: string, args: string[]) => (ran.push([cmd, ...args]), 0);

describe('release wiring', () => {
  it('the root release script goes through the preflight, never a bare changeset publish', () => {
    expect(rootPkg.scripts.release).toBe('node scripts/release.mjs --check && npm run build && node scripts/release.mjs');
    expect(rootPkg.scripts.release).not.toMatch(/changeset publish/);
    const wf = readFileSync(path.join(REPO, '.github', 'workflows', 'release.yml'), 'utf8');
    expect(wf).toMatch(/publish: npm run release\b/);
  });

  it('#audit-shipped: every PR (paradigm-ci.yml, unfiltered) audits the root lock and scans the built dist', () => {
    const wf = readFileSync(path.join(REPO, '.github', 'workflows', 'paradigm-ci.yml'), 'utf8');
    const job = wf.slice(wf.indexOf('\n  audit-shipped:'), wf.indexOf('\n  build:'));
    expect(job).toContain('run: node scripts/audit-shipped.mjs --root');
    expect(job).toContain('run: node scripts/audit-shipped.mjs --dist');
    expect(job).not.toMatch(/\bif:|needs:/);
  });

  it("#audit-shipped: a weekly scheduled run (and workflow_dispatch) audits main's locks", () => {
    const wf = readFileSync(path.join(REPO, '.github', 'workflows', 'audit-shipped-weekly.yml'), 'utf8');
    expect(wf).toMatch(/schedule:\s*\n\s*- cron: '[^']+'/);
    expect(wf).toContain('workflow_dispatch:');
    expect(wf).toContain('ref: main');
    expect(wf).toContain('run: node scripts/audit-shipped.mjs --root');
  });
});

describe('workspaceDirs', () => {
  it('reads the folders that exist, with <folder>/* and <folder>/<prefix>* and ! exclusions', () => {
    const root = fakeRepo(['packages/*', 'packages/portal/*', 'tools/one', 'missing/*', '!packages/old*'], {
      'packages/a': { name: 'a' },
      'packages/old-b': { name: 'old-b' },
      'packages/portal/core': { name: 'core' },
      'tools/one': { name: 'one' },
    });
    mkdirSync(path.join(root, 'packages', 'no-manifest'));
    expect(release.workspaceDirs(root)).toEqual(['packages/a', 'packages/portal/core', 'tools/one']);
  });

  it('fails closed on a glob form it cannot expand', () => {
    const root = fakeRepo(['packages/**/x'], {});
    expect(() => release.workspaceDirs(root)).toThrow(/only <folder>/);
    expect(release.releasePreflightProblems({ root, hasVersion: () => true })[0]).toContain('cannot read the workspace packages');
  });

  it('this checkout: every workspace is a folder that exists, and none is a Gnomon package', () => {
    const ws: string[] = release.workspaceDirs();
    expect(ws).toContain('packages/paradigm');
    expect(ws).toContain('packages/paradigm-mcp');
    expect(ws.filter((d) => /gnomon/.test(d))).toEqual([]);
  });
});

describe('externalPins', () => {
  it('collects first-party shipped dependencies that are not workspaces, and nothing else', () => {
    const root = fakeRepo(['packages/*'], {
      'packages/app': { name: '@a-company/app', dependencies: { '@a-company/lib': '*', '@a-company/ext': '1.2.3', lodash: '4.0.0' }, devDependencies: { '@a-company/devonly': '1.0.0' } },
      'packages/inner': { name: '@a-company/inner', private: true, optionalDependencies: { '@a-company/ext': '1.2.3' }, peerDependencies: { '@a-company/peer': '^2.0.0' } },
      'packages/lib': { name: '@a-company/lib' },
    });
    expect(release.externalPins(root)).toEqual([
      { name: '@a-company/ext', specs: [{ dir: 'packages/app', spec: '1.2.3' }, { dir: 'packages/inner', spec: '1.2.3' }] },
      { name: '@a-company/peer', specs: [{ dir: 'packages/inner', spec: '^2.0.0' }] },
    ]);
  });

  it('this checkout: @a-company/gnomon is the one external pin, exact and the same in paradigm and paradigm-mcp', () => {
    expect(release.externalPins()).toEqual([
      { name: '@a-company/gnomon', specs: [{ dir: 'packages/paradigm', spec: paradigmPin }, { dir: 'packages/paradigm-mcp', spec: paradigmPin }] },
    ]);
    expect(release.pinProblems(release.externalPins()).problems).toEqual([]);
  });
});

describe('releasePreflightProblems / runRelease', () => {
  const ext = (spec = '8.2.6', spec2 = spec) => [{ name: '@a-company/gnomon', specs: [{ dir: 'packages/paradigm', spec }, { dir: 'packages/paradigm-mcp', spec: spec2 }] }];

  it('refuses a range and two different pins without asking the registry', () => {
    const asked: string[] = [];
    const hasVersion = (n: string, v: string) => (asked.push(`${n}@${v}`), true);
    expect(release.releasePreflightProblems({ external: ext('^8.2.6'), hasVersion })[0]).toContain('must be pinned to an exact version');
    expect(release.releasePreflightProblems({ external: ext('8.2.6', '8.2.5'), hasVersion })[0]).toContain('pinned at different versions');
    expect(asked).toEqual([]);
  });

  it('refuses, without running changeset publish, when the pinned version is not on npm', () => {
    const ran: string[][] = [];
    let msg = '';
    const code = release.runRelease({ external: ext(), hasVersion: () => false, run: noRun(ran), write: (s: string) => (msg += s) });
    expect(code).toBe(1);
    expect(ran).toEqual([]);
    expect(msg).toContain('@a-company/gnomon@8.2.6 (pinned by packages/paradigm, packages/paradigm-mcp) is not on npm');
    expect(msg).toContain('npm run gnomon:bump');
  });

  it('fails closed when the registry cannot be read', () => {
    const ran: string[][] = [];
    const hasVersion = () => {
      throw new Error('ETIMEDOUT');
    };
    expect(release.runRelease({ external: ext(), hasVersion, run: noRun(ran), write: () => undefined })).toBe(1);
    expect(ran).toEqual([]);
  });

  it('runs changeset publish once the pins are on npm and what ships is clean; --check never audits', () => {
    const ran: string[][] = [];
    const code = release.runRelease({ external: ext(), hasVersion: () => true, run: noRun(ran), write: () => undefined, auditShipped: () => [] });
    expect(code).toBe(0);
    expect(ran).toHaveLength(1);
    expect(ran[0].slice(1)).toEqual(['changeset', 'publish']);
    const audit = () => {
      throw new Error('audit-shipped ran under --check');
    };
    expect(release.runRelease({ external: ext(), hasVersion: () => true, run: () => 0, checkOnly: true, write: () => undefined, auditShipped: audit })).toBe(0);
  });

  it('#audit-shipped: refuses, without running changeset publish, when what paradigm ships is not clean', () => {
    const ran: string[][] = [];
    let msg = '';
    const code = release.runRelease({
      external: ext(),
      hasVersion: () => true,
      run: noRun(ran),
      write: (s: string) => (msg += s),
      auditShipped: () => ['root package-lock.json: npm audit --omit=dev reports 1 (1 high)'],
    });
    expect(code).toBe(1);
    expect(ran).toEqual([]);
    expect(msg).toContain('audit-shipped');
    expect(msg).toContain('1 high');
  });

  it('a checkout with no external pins passes the preflight without the registry', () => {
    const root = fakeRepo(['packages/*'], { 'packages/a': { name: '@a-company/a' } });
    expect(release.releasePreflightProblems({ root, hasVersion: () => { throw new Error('asked'); } })).toEqual([]);
  });
});
