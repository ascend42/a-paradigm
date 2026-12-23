#!/usr/bin/env node
/**
 * trial-pack.mjs: pack this branch's BUILT CLI and plugin into a folder a
 * person can install into another project without publishing (Paradigm 9.0,
 * spec Q1; #trial-pack).
 *
 *   node packages/paradigm/scripts/trial-pack.mjs [--tag trial.1] [--out <dir>] [--dry-run]
 *
 * It builds nothing: run `npm run build` first; it refuses when `dist/` is
 * missing. The working tree is not changed: the package is copied to a temp
 * folder, its version becomes `<version>-<tag>` there, and `npm pack` runs
 * there with scripts off. A tarball is a fixed snapshot (unlike `npm link`,
 * which points at the live tree) and is what `npm publish` would ship.
 *
 * Writes, under --out (default ~/.paradigm/trial/<version>-<tag>/):
 *   a-company-paradigm-<version>-<tag>.tgz   the CLI and MCP server
 *   plugin/                                  a copy of plugins/paradigm at that version
 *   INSTALL.txt                              the exact commands, install and go back
 *
 * Nothing from a project or from ~/.paradigm is read or packed: only the
 * package's own `files`. An --out folder that already holds a tarball is
 * refused; a trial kit is never overwritten.
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const pkgDir = path.resolve(here, '..');
const repoRoot = path.resolve(pkgDir, '..', '..');

function arg(name) {
  const i = process.argv.indexOf(name);
  return i >= 0 ? process.argv[i + 1] : undefined;
}
const dryRun = process.argv.includes('--dry-run');
const now = new Date();
const stamp = now.toISOString().replace(/[-:T]/g, '').slice(0, 12);
const tag = arg('--tag') ?? `trial.${stamp}`;
if (!/^[0-9A-Za-z][0-9A-Za-z.-]{0,40}$/.test(tag)) {
  console.error(`trial-pack: --tag must be letters, digits, dots and dashes (got ${JSON.stringify(tag)}).`);
  process.exit(1);
}

const pkg = JSON.parse(fs.readFileSync(path.join(pkgDir, 'package.json'), 'utf8'));
const version = `${pkg.version}-${tag}`;
const out = path.resolve(arg('--out') ?? path.join(os.homedir(), '.paradigm', 'trial', version));
const tarball = `${pkg.name.replace(/^@/, '').replace(/\//g, '-')}-${version}.tgz`;
const pluginSrc = path.join(repoRoot, 'plugins', 'paradigm');
const shown = (p) => (p.startsWith(os.homedir() + path.sep) ? `~${p.slice(os.homedir().length)}` : p);

const commands = [
  `# Paradigm ${version}: a trial build. It is UNPUBLISHED: it is not on npm, nobody else has run it,`,
  '# and it has not been through a release. Try it on a project you can restore.',
  '',
  '# 1. Install the CLI globally from the tarball (a fixed snapshot):',
  `npm i -g ${shown(path.join(out, tarball))}`,
  `paradigm --version        # ${version}`,
  '',
  '# 2. Once per machine. The first command is a DRY RUN: it changes nothing and lists every file in your',
  '#    home (~/.paradigm, ~/.claude) the second would change. READ that list before going on. This build is',
  '#    unpublished and --apply writes to your home; each file is backed up first, and step "Going back" says where.',
  'paradigm migrate --home',
  '#    only after reading it:',
  'paradigm migrate --home --apply',
  '',
  '# 3. In the project to try it in, start a session with the trial plugin (this session only):',
  `PARADIGM_TRIAL=1 claude --plugin-dir ${shown(path.join(out, 'plugin'))}`,
  '#    then type:  paradigm refactor        (or: paradigm refactor deep)',
  '#    a first look that writes nothing:    paradigm refactor quick',
  '',
  '# 4. After a real task, in that project:',
  'paradigm trial note "<what helped, what was missing, what got in the way>"',
  'paradigm trial report     # one Markdown file to bring back; no file contents, no home paths',
  '',
  '# Going back:',
  `npm i -g ${pkg.name}@${pkg.version}     # the published release (or: npm rm -g ${pkg.name})`,
  '# start Claude Code without --plugin-dir: the installed plugin loads as before',
  '# in the project: git checkout <your-branch> && git branch -D paradigm/refactor-<yyyymmdd>',
  '# only if you want the home exactly as it was: copy the files back from ~/.paradigm/migrate-backup/<stamp>/',
  '',
].join('\n');

const want = Array.isArray(pkg.files) ? pkg.files : ['dist'];
const missing = ['dist'].filter((f) => !fs.existsSync(path.join(pkgDir, f)));

if (dryRun) {
  console.log(`trial-pack (dry run): would write ${shown(out)}`);
  console.log(`  ${tarball}   from ${want.join(', ')} of packages/paradigm`);
  console.log('  plugin/      a copy of plugins/paradigm');
  console.log('  INSTALL.txt');
  if (missing.length) console.log(`  NOT READY: packages/paradigm/${missing.join(', ')} is missing. Run: npm run build`);
  console.log('');
  console.log(commands);
  process.exit(missing.length ? 1 : 0);
}

if (missing.length) {
  console.error(`trial-pack: packages/paradigm/${missing.join(', ')} is missing. Run \`npm run build\` first; this script builds nothing.`);
  process.exit(1);
}
if (fs.existsSync(out) && fs.readdirSync(out).some((f) => f.endsWith('.tgz'))) {
  console.error(`trial-pack: ${shown(out)} already holds a trial kit. Choose another --tag or --out; a kit is never overwritten.`);
  process.exit(1);
}

const stage = fs.mkdtempSync(path.join(os.tmpdir(), 'paradigm-trial-pack-'));
try {
  for (const rel of [...want, 'README.md', 'LICENSE']) {
    const src = path.join(pkgDir, rel);
    if (!fs.existsSync(src)) continue;
    fs.cpSync(src, path.join(stage, rel), { recursive: true, dereference: false });
  }
  const staged = { ...pkg, version };
  // Scripts are for this repository's tree (generators, the publish gate): a trial tarball runs none.
  delete staged.scripts;
  delete staged.devDependencies;
  fs.writeFileSync(path.join(stage, 'package.json'), `${JSON.stringify(staged, null, 2)}\n`);
  fs.mkdirSync(out, { recursive: true });
  execFileSync('npm', ['pack', '--ignore-scripts', '--pack-destination', out], { cwd: stage, stdio: ['ignore', 'pipe', 'inherit'], shell: process.platform === 'win32' });
  if (!fs.existsSync(path.join(out, tarball))) throw new Error(`npm pack did not write ${tarball}`);

  const pluginOut = path.join(out, 'plugin');
  fs.cpSync(pluginSrc, pluginOut, { recursive: true, dereference: false });
  const manifest = path.join(pluginOut, '.claude-plugin', 'plugin.json');
  if (fs.existsSync(manifest)) {
    const m = JSON.parse(fs.readFileSync(manifest, 'utf8'));
    m.version = version;
    fs.writeFileSync(manifest, `${JSON.stringify(m, null, 2)}\n`);
  }
  fs.writeFileSync(path.join(out, 'INSTALL.txt'), commands);
} finally {
  fs.rmSync(stage, { recursive: true, force: true });
}

const size = fs.statSync(path.join(out, tarball)).size;
console.log(`trial-pack: wrote ${shown(out)}`);
console.log(`  ${tarball}   ${(size / 1024 / 1024).toFixed(1)} MB`);
console.log('  plugin/');
console.log('  INSTALL.txt');
console.log('');
console.log(commands);
