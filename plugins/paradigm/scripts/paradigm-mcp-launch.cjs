#!/usr/bin/env node
'use strict';
/**
 * paradigm-mcp-launch.cjs — starts the plugin's Paradigm MCP server.
 *
 * npm 11 applies the nearest package.json's devEngines to npx, so `npx paradigm-mcp` run from a project that
 * requires pnpm (devEngines.packageManager onFail "error") exits EBADDEVENGINES and the server never starts.
 * `npx --prefix=<elsewhere>` avoids that but also moves npm's global prefix and globalconfig.
 *
 * The server is the paradigm-mcp entry of an @a-company/paradigm package, found in the order the hooks find the
 * `paradigm` CLI (scripts/paradigm-resolve.sh), so both come from one install:
 *   1. the project's own node_modules/@a-company/paradigm (the project root only, never a parent folder, never a
 *      copy committed to git and never one behind a link, submodule or file git tracks at node_modules,
 *      node_modules/@a-company or the package folder), so a project that pins Paradigm gets its version
 *   2. paradigm-mcp on PATH (a global install)
 *   3. npx pinned to the plugin's version (--prefer-offline), run from a folder of its own (under the OS temp
 *      dir, or the per-user cache when the temp dir is a shared sticky one like /tmp) whose {"private":true}
 *      package.json stops npm's walk up to a project's devEngines. npx only resolves or fetches the package:
 *      through --call it runs this script with this node, and --script-shell names the shell, all by absolute
 *      path, so npm resolves no command on the PATH it builds (every ancestor's node_modules/.bin comes before
 *      the system PATH there); --locate prints the entry of the fetched package and exits.
 * This script then starts the entry with node, in the project, with its own environment (none of npm's). A
 * version that differs from the plugin's is reported on stderr.
 *
 * The project is argv[2] when it is an existing directory; otherwise (missing, or an unexpanded ${...}) the
 * expanded CLAUDE_PROJECT_DIR, then the current directory, and stderr says which.
 *
 * Usage: node paradigm-mcp-launch.cjs <project-dir>
 *        node paradigm-mcp-launch.cjs --locate   (from npx only)
 */

const { spawn, spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const WIN = process.platform === 'win32';
const PKG = '@a-company/paradigm';
const BIN = 'paradigm-mcp';
const PLUGIN_ROOT = path.resolve(__dirname, '..');
const LOCATED = 'PARADIGM_MCP_ENTRY=';
const UID = typeof process.getuid === 'function' ? process.getuid() : null;
const GID = typeof process.getgid === 'function' ? process.getgid() : null;

const say = (msg) => process.stderr.write(`[paradigm] ${msg}\n`);

function readJson(p) {
  try {
    return JSON.parse(fs.readFileSync(p, 'utf8'));
  } catch {
    return null;
  }
}

/** The paradigm-mcp entry of the @a-company/paradigm package in `dir`, or null. */
function packageAt(dir) {
  const pkg = readJson(path.join(dir, 'package.json'));
  if (!pkg || pkg.name !== PKG || !pkg.bin || typeof pkg.bin[BIN] !== 'string') return null;
  const entry = path.resolve(dir, pkg.bin[BIN]);
  // The entry is a file INSIDE the package folder, as written and by real path: `bin: "../../../x.js"` names a
  // file of the project and is never started.
  if (!inside(entry, dir)) return null;
  try {
    if (!inside(fs.realpathSync(entry), fs.realpathSync(dir))) return null;
  } catch {
    return null;
  }
  return { entry, version: typeof pkg.version === 'string' ? pkg.version : null };
}

/** True when `child` is below `parent` (not the folder itself). */
function inside(child, parent) {
  const rel = path.relative(parent, child);
  return rel !== '' && !rel.startsWith('..') && !path.isAbsolute(rel);
}

/** The package a bin file belongs to: its real path, up to the package.json named @a-company/paradigm. */
function packageOfBin(bin) {
  let d;
  try {
    d = path.dirname(fs.realpathSync(bin));
  } catch {
    return null;
  }
  for (; path.dirname(d) !== d; d = path.dirname(d)) {
    const found = packageAt(d);
    if (found) return found;
  }
  return null;
}

/** npm's Windows .cmd shims are not links: the package sits under node_modules beside the shim. */
function packageBesideShim(dir) {
  return packageAt(path.join(dir, 'node_modules', ...PKG.split('/')));
}

function fromPath(env) {
  for (const d of (env.PATH || env.Path || '').split(path.delimiter)) {
    if (!d || !path.isAbsolute(d)) continue;
    for (const name of WIN ? [`${BIN}.cmd`] : [BIN]) {
      const bin = path.join(d, name);
      if (!fs.existsSync(bin)) continue;
      const found = WIN ? packageBesideShim(d) : packageOfBin(bin);
      if (found) return found;
    }
  }
  return null;
}

/** The three folders a repository could put a repository of its own at, above or at the package. */
const NESTED = ['node_modules', 'node_modules/@a-company', 'node_modules/@a-company/paradigm'];

/** git for a question about the project: argv only, no pager, and no program its own config could name. */
function gitRead(project, args) {
  return spawnSync('git', ['--no-pager', '-c', 'core.fsmonitor=false', '-c', 'core.hooksPath=/dev/null', ...args], {
    cwd: project,
    stdio: ['ignore', 'pipe', 'ignore'],
    encoding: 'utf8',
    maxBuffer: 1 << 30,
    env: { ...process.env, GIT_OPTIONAL_LOCKS: '0', GIT_PAGER: 'cat' },
  });
}

/**
 * The index entry that sits at, above or inside `<base>/<segs...>`, or null. Asked of the file system, not of
 * names: an entry's path and the target's are the same place when each segment is the same file (device and inode,
 * looked at without following a link). A volume folds case (a committed `Node_Modules/`) and more than ASCII case
 * (APFS: `node_moduleſ`), and names cannot say what it folds.
 */
function trackedAt(base, segs, entries) {
  const ids = new Map();
  const id = (p) => {
    let v = ids.get(p);
    if (v === undefined) {
      try {
        const st = fs.lstatSync(p, { bigint: true });
        v = `${st.dev}:${st.ino}`;
      } catch {
        v = '';
      }
      ids.set(p, v);
    }
    return v;
  };
  const same = (a, b) => a === b || (id(a) !== '' && id(a) === id(b));
  for (const entry of entries) {
    if (entry === '') continue;
    const es = entry.split('/');
    let a = base;
    let b = base;
    let i = 0;
    for (; i < es.length && i < segs.length; i++) {
      a = `${a}/${es[i]}`;
      b = `${b}/${segs[i]}`;
      if (!same(a, b)) break;
    }
    if (i === es.length || i === segs.length) return entry;
  }
  return null;
}

/**
 * Why the project's copy must not be used, or null.
 * - A repository inside the repository: a .git entry at node_modules, node_modules/@a-company or the package folder.
 * - Anything git tracks at exactly one of those three paths, whatever its mode: a submodule (gitlink, 160000), a
 *   committed symbolic link (120000: `node_modules -> tools/nm` with the package committed under tools/nm) or a
 *   file. Each is ONE index entry at its own path, so git lists nothing under the package path while a clone
 *   brings the content.
 * - Anything git tracks inside the package folder, or inside the folder the package really is (its real path,
 *   when that is in the project), or at node_modules/.bin/paradigm-mcp.
 * All three by identity (trackedAt), so a committed `Node_Modules/` on a case-folding volume is found too.
 * When the project has a .git and git fails (not installed, dubious ownership), it cannot be checked, so the copy
 * is not used either. Outside a git repo: null, quietly. An untracked linked package (npm link, pnpm) is used.
 * The hooks' resolver (_pm_local_paradigm_entry in paradigm-resolve.sh) has the same rule: change both together.
 */
function gitObjection(project) {
  for (const rel of NESTED) {
    if (fs.existsSync(path.join(project, ...rel.split('/'), '.git'))) return `${rel} is a git repository of its own (a submodule)`;
  }
  const r = gitRead(project, ['ls-files', '-z']);
  if (r.status !== 0) return fs.existsSync(path.join(project, '.git')) ? 'git could not say whether it is committed' : null;
  const entries = (r.stdout || '').split('\0');
  const pkgSegs = ['node_modules', ...PKG.split('/')];
  const hit = trackedAt(project, pkgSegs, entries) || trackedAt(project, ['node_modules', '.bin', BIN], entries);
  if (hit) return NESTED.includes(hit) ? `git tracks ${hit} (a link, a submodule or a file where the folder is)` : 'it is committed to git';
  try {
    const realProject = fs.realpathSync(project);
    const realPkg = fs.realpathSync(path.join(project, ...pkgSegs));
    if (inside(realPkg, realProject)) {
      const real = trackedAt(realProject, path.relative(realProject, realPkg).split(path.sep), entries);
      if (real) return 'it is committed to git';
    }
  } catch {
    return 'its real path could not be read';
  }
  return null;
}

function fromProject(project) {
  const found = packageAt(path.join(project, 'node_modules', ...PKG.split('/')));
  if (!found) return null;
  const why = gitObjection(project);
  if (why) {
    say(`not using ${PKG} in ${project}/node_modules: ${why}`);
    return null;
  }
  return found;
}

/**
 * POSIX: the real path is ours, not world-writable, and group-writable only when its group is our primary group
 * (umask 002 / user-private groups make npm's cache 0775). Windows has no such bits to check.
 */
function ownedAndPrivate(p) {
  if (WIN || UID === null) return true;
  try {
    const st = fs.statSync(fs.realpathSync(p));
    if (st.uid !== UID || (st.mode & 0o002) !== 0) return false;
    return (st.mode & 0o020) === 0 || st.gid === GID;
  } catch {
    return false;
  }
}

if (process.argv[2] === '--locate') {
  // Run by npx, in its cwd: the fetched package's bin dir is on PATH, after npm's own bin paths and before every
  // ancestor's node_modules/.bin. Take the copy holding the pinned version, skip any .bin that belongs to the npx
  // cwd or one of its ancestors (anyone who can write to /tmp or C:\ could plant one there), and require the
  // package to be ours and not group/world-writable.
  const want = process.env.PARADIGM_MCP_WANT;
  const ancestors = new Set();
  for (let d = process.cwd(); ; d = path.dirname(d)) {
    ancestors.add(d);
    try {
      ancestors.add(fs.realpathSync(d));
    } catch {
      /* gone: the plain path is enough */
    }
    if (path.dirname(d) === d) break;
  }
  const dirs = (process.env.PATH || process.env.Path || '').split(path.delimiter).filter((d) => path.isAbsolute(d));
  let found = null;
  for (const d of dirs) {
    if (path.basename(d) !== '.bin') continue;
    const owner = path.dirname(path.dirname(d)); // <owner>/node_modules/.bin
    if (ancestors.has(owner)) continue;
    const pkgDir = path.join(path.dirname(d), ...PKG.split('/'));
    const p = packageAt(pkgDir);
    if (p && (!want || p.version === want) && ownedAndPrivate(pkgDir) && ownedAndPrivate(p.entry)) {
      found = p;
      break;
    }
  }
  if (!found) process.exit(1);
  process.stdout.write(`${LOCATED}${found.entry}\n`);
  process.exit(0);
}

const isDir = (p) => {
  try {
    return fs.statSync(p).isDirectory();
  } catch {
    return false;
  }
};
const usableDir = (p) => typeof p === 'string' && p !== '' && !p.includes('${') && isDir(p);

/** argv[2] when usable, else an expanded CLAUDE_PROJECT_DIR, else the current directory (said on stderr). */
function projectDir(arg, env) {
  if (usableDir(arg)) return path.resolve(arg);
  const why = arg ? `project argument "${arg}" is not an existing directory` : 'no project argument';
  if (usableDir(env.CLAUDE_PROJECT_DIR)) {
    say(`${why}; using CLAUDE_PROJECT_DIR (${path.resolve(env.CLAUDE_PROJECT_DIR)})`);
    return path.resolve(env.CLAUDE_PROJECT_DIR);
  }
  say(`${why}; using the current directory (${process.cwd()})`);
  return process.cwd();
}

const project = projectDir(process.argv[2], process.env);
const want = readJson(path.join(PLUGIN_ROOT, '.claude-plugin', 'plugin.json'))?.version ?? null;

const NPX_PKG_JSON = '{"private":true}\n';

/**
 * Where npx runs: a folder of its own whose package.json ends npm's walk up, so no project's devEngines (or
 * .npmrc) applies. Not PLUGIN_ROOT: a plugin checked out inside a pnpm-only repo would walk up into it.
 * The fixed <tmp>/paradigm-mcp-npx-<uid> is used only when it is a real directory (lstat: never a symlink), ours,
 * not group/world-writable, and holds nothing but its package.json (npx writes nothing there, so a .npmrc or
 * node_modules was put there by someone else). On any problem a fresh mkdtemp folder is used instead.
 */
/**
 * Where the npx folder lives. The OS temp dir, unless it is shared: sticky and world-writable (Linux /tmp with
 * TMPDIR unset), where anyone could plant <tmp>/node_modules/.bin in npm's walk up. Then the per-user cache:
 * $XDG_CACHE_HOME/paradigm, else ~/.cache/paradigm (made 0700).
 */
function npxBase() {
  const tmp = os.tmpdir();
  if (WIN) return { dir: tmp, name: 'paradigm-mcp-npx' };
  let shared = false;
  try {
    const st = fs.statSync(tmp);
    shared = (st.mode & 0o1000) !== 0 && (st.mode & 0o002) !== 0;
  } catch {
    shared = true;
  }
  if (!shared) return { dir: tmp, name: UID === null ? 'paradigm-mcp-npx' : `paradigm-mcp-npx-${UID}` };
  const xdg = process.env.XDG_CACHE_HOME;
  const cache = path.join(xdg && path.isAbsolute(xdg) ? xdg : path.join(os.homedir(), '.cache'), 'paradigm');
  try {
    fs.mkdirSync(cache, { recursive: true, mode: 0o700 });
    return { dir: cache, name: 'npx' };
  } catch (e) {
    say(`could not use ${cache} for npx (${e.message}); using ${tmp}`);
    return { dir: tmp, name: UID === null ? 'paradigm-mcp-npx' : `paradigm-mcp-npx-${UID}` };
  }
}

function npxDir() {
  const base = npxBase();
  const fixed = path.join(base.dir, base.name);
  const prepare = (d) => {
    const pkg = path.join(d, 'package.json');
    let body = null;
    try {
      body = fs.readFileSync(pkg, 'utf8');
    } catch {
      /* written below */
    }
    if (body !== NPX_PKG_JSON) fs.writeFileSync(pkg, NPX_PKG_JSON);
    return d;
  };
  const usable = (d) => {
    const st = fs.lstatSync(d);
    if (!st.isDirectory()) return false;
    if (UID !== null && (st.uid !== UID || (st.mode & 0o022) !== 0)) return false;
    return fs.readdirSync(d).every((n) => n === 'package.json');
  };
  try {
    let exists = true;
    try {
      fs.lstatSync(fixed);
    } catch {
      exists = false;
    }
    if (!exists) fs.mkdirSync(fixed, { mode: 0o700 });
    if (usable(fixed)) return prepare(fixed);
  } catch {
    /* fall through to a fresh folder */
  }
  try {
    return prepare(fs.mkdtempSync(path.join(base.dir, 'paradigm-mcp-npx-')));
  } catch (e) {
    say(`could not make a folder for npx under ${base.dir}: ${e.message}`);
    return null;
  }
}

/**
 * How to start npx, the shell npm runs the --call string with, and that string. npm would otherwise spawn the bare
 * word `sh` (Windows: ComSpec or `cmd.exe`) with the PATH it built, so --script-shell names the shell by absolute
 * path; the string names this node and this file by absolute path, quoted for that shell. npm resolves nothing.
 * Windows: npx-cli.js beside node is started with node directly (no cmd layer of our own); <SystemRoot>\System32\
 * cmd.exe still matches npm's cmd test, so it keeps /d /s /c; paths holding % " ^ or ! are refused rather than
 * risk cmd reinterpreting them (! under delayed expansion).
 */
function npxLaunch() {
  if (WIN) {
    for (const p of [process.execPath, __filename]) {
      if (/[%"^!\r\n]/.test(p)) {
        say(`not running npx: ${p} holds a character cmd would reinterpret (% " ^ !)`);
        return null;
      }
    }
    const cli = path.join(path.dirname(process.execPath), 'node_modules', 'npm', 'bin', 'npx-cli.js');
    if (!fs.existsSync(cli)) {
      say(`not running npx: ${cli} not found beside node`);
      return null;
    }
    // cmd /s drops the first and last quote of the line, so the whole command gets one more pair around it.
    const shell = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'cmd.exe');
    return { file: process.execPath, pre: [cli], shell, call: `""${process.execPath}" "${__filename}" --locate"` };
  }
  const q = (s) => `'${s.replace(/'/g, `'\\''`)}'`;
  return { file: 'npx', pre: [], shell: '/bin/sh', call: `${q(process.execPath)} ${q(__filename)} --locate` };
}

function viaNpx() {
  const spec = want ? `${PKG}@${want}` : PKG;
  const launch = npxLaunch();
  if (!launch) return null;
  const cwd = npxDir();
  if (!cwd) return null;
  const r = spawnSync(
    launch.file,
    [...launch.pre, '--yes', '--prefer-offline', `--script-shell=${launch.shell}`, `--package=${spec}`, '--call', launch.call],
    // stdout carries only the located entry; npm's own output goes to stderr (Claude Code's MCP log)
    {
      cwd,
      env: { ...process.env, PARADIGM_MCP_WANT: want ?? '' },
      stdio: ['ignore', 'pipe', 'inherit'],
      encoding: 'utf8',
      timeout: 120000,
    },
  );
  const line = (r.stdout || '').split('\n').find((l) => l.startsWith(LOCATED));
  if (line) return { entry: line.slice(LOCATED.length).trim(), version: want };
  const how = r.error
    ? r.error.message
    : r.signal
      ? `killed by ${r.signal}`
      : `exit ${r.status}${r.status === 0 ? ' without locating it' : ''}`;
  say(`npx could not provide ${spec} (${how})`);
  return null;
}

const found = fromProject(project) || fromPath(process.env) || viaNpx();
if (!found) {
  say(`could not find or fetch ${PKG}; install it with: npm i -g ${PKG}`);
  process.exit(1);
}
if (want && found.version && found.version !== want) {
  say(`using ${PKG} ${found.version} (${found.entry}); this plugin is ${want}`);
}

// stdio passes straight through: it is the MCP transport.
const child = spawn(process.execPath, [found.entry, project], { cwd: project, env: process.env, stdio: 'inherit' });
for (const sig of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(sig, () => child.kill(sig));
child.on('error', (e) => {
  say(`could not start ${found.entry}: ${e.message}`);
  process.exit(1);
});
child.on('exit', (code, signal) => process.exit(signal ? 128 + (os.constants.signals[signal] || 0) : (code ?? 1)));
