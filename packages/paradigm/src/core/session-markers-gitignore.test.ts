import { describe, it, expect, afterEach } from 'vitest';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { execFileSync } from 'child_process';
import { ensureHistoryGitattributes, ensureSessionMarkersGitignore, hasHistoryGitattributes, historyGitattributesBlock, SESSION_MARKERS, untrackGeneratedState } from './session-markers-gitignore.js';
import { SHELL_TEST_TIMEOUT } from '../test-shell-utils.js';

const dirs: string[] = [];
afterEach(() => { for (const d of dirs.splice(0)) fs.rmSync(d, { recursive: true, force: true }); });
const tmp = (): string => { const d = fs.mkdtempSync(path.join(os.tmpdir(), 'pdg-gi-')); dirs.push(d); return d; };

describe('ensureSessionMarkersGitignore', () => {
  // @covers #session-markers-gitignore:round-trip seen file
  it('creates .paradigm/.gitignore with every marker, idempotently', () => {
    const p = path.join(tmp(), '.paradigm');
    expect(ensureSessionMarkersGitignore(p)).toBe(true);
    const first = fs.readFileSync(path.join(p, '.gitignore'), 'utf8');
    for (const m of SESSION_MARKERS) expect(first).toContain(`/${m}\n`);
    expect(ensureSessionMarkersGitignore(p)).toBe(false);
    expect(fs.readFileSync(path.join(p, '.gitignore'), 'utf8')).toBe(first);
  });

  it('keeps user lines and replaces a stale managed block in place', () => {
    const p = path.join(tmp(), '.paradigm');
    fs.mkdirSync(p);
    fs.writeFileSync(path.join(p, '.gitignore'), 'mine.txt\n# >>> paradigm session markers (managed by paradigm init/sync) >>>\n/old\n# <<< paradigm session markers <<<\nalso-mine\n');
    ensureSessionMarkersGitignore(p);
    const s = fs.readFileSync(path.join(p, '.gitignore'), 'utf8');
    expect(s.startsWith('mine.txt\n')).toBe(true);
    expect(s.endsWith('also-mine\n')).toBe(true);
    expect(s).not.toContain('/old');
    expect(s).toContain('/.purpose-paths');
  });

  it('git actually ignores the markers but not real .paradigm content', () => {
    const root = tmp();
    execFileSync('git', ['init', '-q'], { cwd: root });
    const p = path.join(root, '.paradigm');
    ensureSessionMarkersGitignore(p);
    fs.writeFileSync(path.join(p, '.purpose-paths'), 'x');
    fs.writeFileSync(path.join(p, '.orchestrated'), 'x');
    fs.writeFileSync(path.join(p, '.purpose'), 'components: {}\n');
    fs.writeFileSync(path.join(p, 'config.yaml'), 'version: "1.0"\n');
    const untracked = execFileSync('git', ['ls-files', '-o', '--exclude-standard'], { cwd: root, encoding: 'utf8' });
    expect(untracked).not.toContain('.purpose-paths');
    expect(untracked).not.toContain('.orchestrated');
    expect(untracked).toContain('.paradigm/.purpose');
    expect(untracked).toContain('.paradigm/config.yaml');
  });

  // @covers #session-markers-gitignore:round-trip seen file
  it('the aspect index and the backups never show as new files; a committed index is untracked, a committed backup is not', () => {
    const root = tmp();
    const git = (...args: string[]) => execFileSync('git', ['-c', 'user.email=t@t', '-c', 'user.name=t', ...args], { cwd: root, encoding: 'utf8' });
    git('init', '-q');
    const p = path.join(root, '.paradigm');
    fs.mkdirSync(path.join(p, 'backups'), { recursive: true });
    fs.writeFileSync(path.join(p, 'aspect-graph.db'), 'x');
    fs.writeFileSync(path.join(p, 'backups', 'old.bak'), 'x');
    git('add', '-A');
    git('commit', '-qm', 'one');
    ensureSessionMarkersGitignore(p);
    expect(untrackGeneratedState(root)).toEqual(['.paradigm/aspect-graph.db']);
    expect(fs.existsSync(path.join(p, 'aspect-graph.db'))).toBe(true);
    fs.writeFileSync(path.join(p, 'backups', 'new.bak'), 'x');
    expect(git('ls-files', '-o', '--exclude-standard').trim()).toBe('.paradigm/.gitignore');
    expect(git('ls-files')).toContain('.paradigm/backups/old.bak');
  });

  it('untrackGeneratedState: git rm --cached on generated state only, safe to run again', () => {
    const root = tmp();
    const git = (...args: string[]) =>
      execFileSync('git', ['-c', 'user.email=t@t', '-c', 'user.name=t', ...args], { cwd: root, encoding: 'utf8' });
    git('init', '-q');
    const p = path.join(root, '.paradigm');
    const files: Record<string, string> = {
      'scan-index.json': '{}', 'navigator.yaml': 'a: 1', 'flow-index.json': '{}',
      'events/compliance-history.jsonl': '{}', 'events/team-funnel.jsonl': '{}',
      // tracked session markers (root and nested) and nested generated state
      'events/hook-timings.jsonl': '{}', '.orchestrated': '{}', '.sessions/s.touched': 'a.ts',
      'events/postflight-liveness.jsonl': '{}', 'events/settlement-liveness.jsonl': '{}',
      'lore/timeline.yaml': 'v: 1', 'protocols/index.yaml': 'v: 1',
      // authored: stays tracked
      'config.yaml': 'v: 1', 'lore/entries/2026-10-28/L-1.lore': 'x', 'docs/.index.yaml': 'x',
      'decisions/D-1.yaml': 'x', 'protocols/P-x.protocol': 'x', 'events/sub/nested.jsonl': '{}',
      // learning records and the authored history log: stay tracked
      'events/verdicts.jsonl': '{}', 'events/overrides.jsonl': '{}', 'events/debates.jsonl': '{}',
      'events/nominations.jsonl': '{}', 'events/promotion-decisions.jsonl': '{}',
      'events/provisional-mined.jsonl': '{}', 'events/stream.jsonl': '{}', 'events/.last-processed': '1',
      'history/log.jsonl': '{}',
      // the history index is generated from git + log.jsonl (T-2026-11-06-001): untracked
      'history/index.yaml': 'v: 1',
    };
    for (const [f, c] of Object.entries(files)) {
      fs.mkdirSync(path.dirname(path.join(p, f)), { recursive: true });
      fs.writeFileSync(path.join(p, f), c);
    }
    const nested = path.join(root, 'packages', 'x', '.paradigm');
    fs.mkdirSync(path.join(nested, 'events'), { recursive: true });
    fs.writeFileSync(path.join(nested, 'events', 'hook-timings.jsonl'), '{}');
    fs.writeFileSync(path.join(nested, 'scan-index.json'), '{}');
    fs.writeFileSync(path.join(nested, 'config.yaml'), 'v: 1');
    git('add', '-A');
    git('commit', '-qm', 'init');
    ensureSessionMarkersGitignore(p);
    const first = untrackGeneratedState(root).sort();
    expect(first).toEqual([
      '.paradigm/.orchestrated', '.paradigm/.sessions/s.touched',
      '.paradigm/events/compliance-history.jsonl', '.paradigm/events/hook-timings.jsonl',
      '.paradigm/events/postflight-liveness.jsonl', '.paradigm/events/settlement-liveness.jsonl',
      '.paradigm/events/team-funnel.jsonl', '.paradigm/flow-index.json',
      '.paradigm/history/index.yaml',
      '.paradigm/lore/timeline.yaml', '.paradigm/navigator.yaml',
      '.paradigm/protocols/index.yaml', '.paradigm/scan-index.json',
      'packages/x/.paradigm/events/hook-timings.jsonl', 'packages/x/.paradigm/scan-index.json',
    ]);
    // the nested folder gets the managed block; its authored files stay tracked
    expect(fs.readFileSync(path.join(nested, '.gitignore'), 'utf8')).toContain('/events/hook-timings.jsonl');
    expect(git('ls-files', 'packages/x/.paradigm/config.yaml').trim()).toBe('packages/x/.paradigm/config.yaml');
    for (const f of first) expect(fs.existsSync(path.join(root, f))).toBe(true); // kept on disk
    const tracked = git('ls-files', '.paradigm');
    for (const f of ['config.yaml', 'lore/entries/2026-10-28/L-1.lore', 'docs/.index.yaml', 'decisions/D-1.yaml', 'protocols/P-x.protocol', 'events/sub/nested.jsonl',
      'events/verdicts.jsonl', 'events/overrides.jsonl', 'events/debates.jsonl', 'events/nominations.jsonl', 'events/promotion-decisions.jsonl',
      'events/provisional-mined.jsonl', 'events/stream.jsonl', 'events/.last-processed', 'history/log.jsonl']) {
      expect(tracked).toContain(`.paradigm/${f}`);
    }
    expect(tracked).not.toContain('.paradigm/history/index.yaml');
    // second run: nothing left, nothing re-added, ignored files stay untracked
    expect(untrackGeneratedState(root)).toEqual([]);
    git('add', '-A');
    expect(git('ls-files', '.paradigm/scan-index.json')).toBe('');
    expect(git('ls-files', '.paradigm/events/compliance-history.jsonl')).toBe('');
    expect(git('ls-files', '.paradigm/events/team-funnel.jsonl')).toBe('');
    expect(git('ls-files', '.paradigm/history/index.yaml')).toBe('');
    expect(git('ls-files', '.paradigm/history/log.jsonl').trim()).toBe('.paradigm/history/log.jsonl');
    expect(git('ls-files', 'packages/x/.paradigm/events/hook-timings.jsonl')).toBe('');
    // the hook-timings trim temp file is ignored too
    fs.writeFileSync(path.join(p, 'events', 'hook-timings.jsonl.tmp.123'), 'x');
    expect(git('ls-files', '-o', '--exclude-standard', '--', '.paradigm/events')).not.toContain('hook-timings');
    // outside a git repository: a no-op
    expect(untrackGeneratedState(tmp())).toEqual([]);
  }, SHELL_TEST_TIMEOUT);
});

describe('ensureHistoryGitattributes', () => {
  it('writes the managed merge=union block once, keeping other lines', () => {
    const root = tmp();
    fs.writeFileSync(path.join(root, '.gitattributes'), '*.purpose linguist-language=YAML');
    expect(hasHistoryGitattributes(root)).toBe(false);
    expect(ensureHistoryGitattributes(root)).toBe(true);
    const first = fs.readFileSync(path.join(root, '.gitattributes'), 'utf8');
    expect(first.startsWith('*.purpose linguist-language=YAML\n')).toBe(true);
    expect(first).toContain(`${historyGitattributesBlock()}\n`);
    expect(hasHistoryGitattributes(root)).toBe(true);
    // idempotent: no rewrite, no second block
    expect(ensureHistoryGitattributes(root)).toBe(false);
    expect(fs.readFileSync(path.join(root, '.gitattributes'), 'utf8')).toBe(first);
    expect(first.split('merge=union').length).toBe(2);
  });

  it('replaces a stale managed block in place and git reads the attribute', () => {
    const root = tmp();
    execFileSync('git', ['init', '-q'], { cwd: root });
    fs.writeFileSync(path.join(root, '.gitattributes'), 'a\n# >>> paradigm history (managed by paradigm init/sync) >>>\nold\n# <<< paradigm history <<<\nb\n');
    ensureHistoryGitattributes(root);
    const s = fs.readFileSync(path.join(root, '.gitattributes'), 'utf8');
    expect(s.startsWith('a\n')).toBe(true);
    expect(s.endsWith('b\n')).toBe(true);
    expect(s).not.toContain('\nold\n');
    const attr = execFileSync('git', ['check-attr', 'merge', '--', '.paradigm/history/log.jsonl'], { cwd: root, encoding: 'utf8' });
    expect(attr.trim()).toBe('.paradigm/history/log.jsonl: merge: union');
  });
});
