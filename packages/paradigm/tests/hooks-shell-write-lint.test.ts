// @keeps no hook script, source or plugin copy, removes, makes, moves, copies or redirects into a path built from the project root or its .paradigm folder, except inside the two link-testing helpers
/**
 * The shell half of the raw-write lint (9.0, third review, L8 and THE RULE).
 * A hook runs in whatever folder was opened, and a clone can ship `.paradigm`
 * or a name inside it as a symbolic link. So in
 * `src/commands/hooks/scripts/*.sh` a line that writes (`>`/`>>` to a file,
 * `mkdir`, `rm`, `mv`, `cp`, `touch`, `tee`) to a target spelled with
 * `.paradigm/`, `$ROOT`, `$PM_ROOT`, `$CWD`, `$CLAUDE_PROJECT_DIR` or
 * `$PWD` is allowed only inside these helpers of paradigm-resolve.sh, which
 * test `-L` on `.paradigm` and on the name before touching anything:
 *
 *   _pm_rm_markers <name>...   remove ./.paradigm/<name>
 *   _pm_touch_marker <name>    make ./.paradigm/<name>
 *
 * Everything else a hook writes is in the machine home, at a path a variable
 * holds (`$PM_MH`, `$PM_SS`, a learn-path answer `_pm_learn_ok` accepted).
 *
 * Fourth check: the same scan runs over `plugins/<plugin>/scripts/*.sh` (the
 * copies people run, and the scripts only a plugin has), and each plugin's
 * paradigm-resolve.sh must hold the two helpers byte for byte as the source
 * does. Not seen by this lint: a target held in a variable the script built
 * itself (the two known ones, cursor-posttooluse.sh and paradigm-common.sh's
 * session marker block, test `-L` by hand).
 */
import { describe, expect, it } from 'vitest';
import * as fs from 'node:fs';
import * as path from 'node:path';

const SCRIPTS = path.resolve(__dirname, '..', 'src', 'commands', 'hooks', 'scripts');
const PLUGINS = path.resolve(__dirname, '..', '..', '..', 'plugins');

/** Every folder of hook scripts: the source folder and each plugin's `scripts`. */
function scriptDirs(): Array<{ label: string; dir: string }> {
  const out = [{ label: 'src/commands/hooks/scripts', dir: SCRIPTS }];
  for (const plugin of fs.readdirSync(PLUGINS).sort()) {
    const dir = path.join(PLUGINS, plugin, 'scripts');
    if (fs.existsSync(dir)) out.push({ label: `plugins/${plugin}/scripts`, dir });
  }
  return out;
}

/** The text of a helper function, from its `name() {` line to its closing brace. */
function helperBody(script: string, name: string): string | null {
  const at = script.indexOf(`${name}() {`);
  if (at < 0) return null;
  return script.slice(at, script.indexOf('\n}\n', at) + 3);
}
const HELPERS = ['_pm_rm_markers', '_pm_touch_marker'];
const PROJECT = String.raw`(?:\.paradigm/|\$\{?(?:ROOT|PM_ROOT|CWD|CLAUDE_PROJECT_DIR|PWD)\b)`;
const WORD = String.raw`(?:"[^"]*"|'[^']*'|[^\s;|&)]+)`;
/** `cmd ... <a word naming the project>` for the commands that change files. */
const COMMAND = new RegExp(String.raw`(?:^|[;&|({]\s*|\bthen\s+|\bdo\s+|\belse\s+)(?:command\s+)?(?:mkdir|rm|rmdir|mv|cp|touch|tee|ln)\b(?:\s+${WORD})*?\s+["']?[^\s"']*${PROJECT}`);
/** `> target` or `>> target` where the target names the project (not `>&2`, not `2>/dev/null`). */
const REDIRECT = new RegExp(String.raw`(?<![0-9&])>>?\s*["']?[^\s"'&]*${PROJECT}`);

export function projectWrites(script: string): Array<{ line: number; text: string }> {
  const out: Array<{ line: number; text: string }> = [];
  let helper: string | null = null;
  script.split('\n').forEach((raw, i) => {
    const text = raw.trim();
    const def = /^(_[A-Za-z0-9_]+)\(\)\s*\{/.exec(text);
    if (def) helper = def[1];
    if (text === '}') { helper = null; return; }
    if (text.startsWith('#') || text.startsWith('echo ') || text.startsWith('printf ')) {
      // an echo or printf line writes only where its redirect says
      if (text.startsWith('#') || !REDIRECT.test(text)) return;
    }
    if (helper && HELPERS.includes(helper)) return;
    if (COMMAND.test(text) || REDIRECT.test(text)) out.push({ line: i + 1, text });
  });
  return out;
}

describe('hook scripts: writes under the project', () => {
  it('the detector sees the forms a hook could use', () => {
    const bad = [
      'rm -f ".paradigm/.pending-review"',
      '  touch ".paradigm/.session-started"',
      'echo x >> .paradigm/events/log.jsonl',
      'printf "%s\\n" "$row" > "$ROOT/.paradigm/x"',
      'mkdir -p "$PM_ROOT/.paradigm/events"',
      'if true; then mv "$tmp" "$CLAUDE_PROJECT_DIR/.paradigm/x"; fi',
      'cp a "${ROOT}/b"',
      '[ -n "$x" ] && rm -rf "$CWD/.paradigm/.brief"',
    ];
    for (const line of bad) expect(projectWrites(line), line).toHaveLength(1);
    const fine = [
      '# rm -f ".paradigm/.pending-review"',
      'echo "[paradigm] see .paradigm/config.yaml" >&2',
      '_pm_x=$(cat .paradigm/.pending-review 2>/dev/null | wc -l)',
      '[ -f ".paradigm/.habits-blocking" ] && _pm_rm_markers .habits-blocking',
      'rm -f "$LOOP_GUARD_FILE"',
      'printf \'%s\\n\' "$2" >> "$_pm_lf" 2>/dev/null',
      '( cd "$ROOT" && $PARADIGM_BIN reindex --quiet ) </dev/null >/dev/null 2>&1 &',
      'find .paradigm/lore/entries -type f -newer "$_LORE_SINCE" 2>/dev/null | head -1',
    ];
    for (const line of fine) expect(projectWrites(line), line).toEqual([]);
    expect(projectWrites('_pm_rm_markers() {\n  rm -f ".paradigm/$_pm_rmn" 2>/dev/null\n}\nrm -f ".paradigm/x"')).toEqual([{ line: 4, text: 'rm -f ".paradigm/x"' }]);
  });

  it('no hook script, in the source folder or in a plugin, writes under the project outside the two helpers', () => {
    const found: string[] = [];
    const dirs = scriptDirs();
    expect(dirs.map((d) => d.label)).toEqual(expect.arrayContaining(['src/commands/hooks/scripts', 'plugins/paradigm/scripts', 'plugins/paradigm-cursor/scripts']));
    for (const { label, dir } of dirs) {
      for (const name of fs.readdirSync(dir).filter((n) => n.endsWith('.sh')).sort()) {
        for (const hit of projectWrites(fs.readFileSync(path.join(dir, name), 'utf8'))) found.push(`${label}/${name}:${hit.line}: ${hit.text}`);
      }
    }
    expect(found).toEqual([]);
  });

  it('each plugin copy of paradigm-resolve.sh holds the two helpers exactly as the source does', () => {
    const source = fs.readFileSync(path.join(SCRIPTS, 'paradigm-resolve.sh'), 'utf8');
    for (const { label, dir } of scriptDirs().slice(1)) {
      const file = path.join(dir, 'paradigm-resolve.sh');
      expect(fs.existsSync(file), `${label}/paradigm-resolve.sh`).toBe(true);
      const copy = fs.readFileSync(file, 'utf8');
      for (const h of HELPERS) {
        expect(helperBody(source, h), h).not.toBeNull();
        expect(helperBody(copy, h), `${label}: ${h}`).toBe(helperBody(source, h));
      }
    }
  });

  it('the helpers exist, test .paradigm for a link first, and take single-segment names only', () => {
    const resolve = fs.readFileSync(path.join(SCRIPTS, 'paradigm-resolve.sh'), 'utf8');
    for (const h of HELPERS) {
      const at = resolve.indexOf(`${h}() {`);
      expect(at, h).toBeGreaterThan(-1);
      const body = resolve.slice(at, resolve.indexOf('\n}\n', at));
      expect(body.indexOf('[ -L .paradigm ] && return 0'), h).toBeGreaterThan(-1);
      expect(body.indexOf('[ -L .paradigm ] && return 0'), h).toBeLessThan(body.search(/\brm -f|: >>/));
      expect(body, h).toContain("''|*/*|.|..)");
    }
  });
});
