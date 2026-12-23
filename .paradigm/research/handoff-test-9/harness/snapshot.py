#!/usr/bin/env python3
"""Copy a built Paradigm into a snapshot folder, so a measurement does not move when the tree is rebuilt.

usage: snapshot.py <repo> <dest>

Copies packages/paradigm/{dist,package.json,templates,bin,platform-ui/dist} and plugins/paradigm, and the
dependency closure of the package's `dependencies` and `optionalDependencies` into <dest>/node_modules
(resolved the way node does, by walking up `node_modules`; a workspace link is copied as files, without
its `src` and `node_modules`). A second version of a name already copied is nested under the package
that asked for it. Writes <dest>/SNAPSHOT.json with the git head, the dirty state of packages/ and
plugins/, and the newest dist file time. Reads the repo only; refuses an existing <dest>.
"""
import json
import os
import shutil
import subprocess
import sys

sys.dont_write_bytecode = True


def resolve(name, from_dir):
    d = from_dir
    while True:
        cand = os.path.join(d, 'node_modules', name)
        if os.path.isfile(os.path.join(cand, 'package.json')):
            return os.path.realpath(cand)
        if os.path.dirname(d) == d:
            return None
        d = os.path.dirname(d)


def main():
    if len(sys.argv) != 3:
        sys.exit(__doc__)
    repo, dest = os.path.realpath(sys.argv[1]), os.path.expanduser(sys.argv[2])
    if os.path.exists(dest):
        sys.exit(f'refusing: {dest} exists')
    pkg_src = os.path.join(repo, 'packages', 'paradigm')
    pkg_dst = os.path.join(dest, 'packages', 'paradigm')
    os.makedirs(pkg_dst)
    for rel in ('dist', 'templates', 'bin', os.path.join('platform-ui', 'dist')):
        if os.path.exists(os.path.join(pkg_src, rel)):
            shutil.copytree(os.path.join(pkg_src, rel), os.path.join(pkg_dst, rel), symlinks=False)
    shutil.copy2(os.path.join(pkg_src, 'package.json'), os.path.join(pkg_dst, 'package.json'))
    shutil.copytree(os.path.join(repo, 'plugins', 'paradigm'), os.path.join(dest, 'plugins', 'paradigm'),
                    ignore=shutil.ignore_patterns('.in_use', '.git', 'node_modules'))

    nm = os.path.join(dest, 'node_modules')
    os.makedirs(nm)
    placed = {}      # real source dir -> copied dir
    flat = {}        # name -> real source dir at the top level
    missing, nested = [], []
    root_pkg = json.load(open(os.path.join(pkg_src, 'package.json')))
    queue = [(n, pkg_src, None, n in (root_pkg.get('optionalDependencies') or {}))
             for n in list(root_pkg.get('dependencies') or {}) + list(root_pkg.get('optionalDependencies') or {})]
    while queue:
        name, from_src, from_dst, optional = queue.pop(0)
        src = resolve(name, from_src)
        if src is None:
            if not optional:
                missing.append(f'{name} (wanted by {from_src})')
            continue
        if src in placed:
            continue
        if name not in flat:
            flat[name] = src
            dst = os.path.join(nm, name)
        else:
            dst = os.path.join(from_dst, 'node_modules', name)
            nested.append(os.path.relpath(dst, dest))
        os.makedirs(os.path.dirname(dst), exist_ok=True)
        workspace = os.sep + 'node_modules' + os.sep not in src
        shutil.copytree(src, dst, symlinks=False,
                        ignore=shutil.ignore_patterns('node_modules', 'src', 'tests', 'coverage', '.git') if workspace
                        else shutil.ignore_patterns('node_modules'))
        placed[src] = dst
        p = json.load(open(os.path.join(src, 'package.json')))
        opt = p.get('optionalDependencies') or {}
        for dep in list(p.get('dependencies') or {}) + list(opt):
            queue.append((dep, src, dst, dep in opt or optional))

    def git(*args):
        r = subprocess.run(['git', '-C', repo, '-c', 'core.fsmonitor=false', *args], capture_output=True, text=True)
        return r.stdout.strip()

    newest = 0
    for base, _, files in os.walk(os.path.join(pkg_src, 'dist')):
        for f in files:
            newest = max(newest, os.path.getmtime(os.path.join(base, f)))
    import datetime
    info = {'git_head': git('rev-parse', 'HEAD'), 'git_head_date': git('log', '-1', '--format=%cI'), 'branch': git('rev-parse', '--abbrev-ref', 'HEAD'),
            'dirty_in_packages_and_plugins': git('status', '--porcelain', '--', 'packages', 'plugins').splitlines(),
            'newest_dist_file': datetime.datetime.fromtimestamp(newest).isoformat(timespec='seconds'),
            'package_version': root_pkg.get('version'), 'modules_copied': len(placed), 'nested_second_versions': nested, 'not_resolved': missing}
    json.dump(info, open(os.path.join(dest, 'SNAPSHOT.json'), 'w'), indent=1)
    print(json.dumps(info, indent=1))
    if missing:
        sys.exit('some dependencies did not resolve')


if __name__ == '__main__':
    main()
