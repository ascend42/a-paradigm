#!/bin/sh
# paradigm-resolve.sh — finds the paradigm CLI, the project root and the
# session's state files for the hooks (sourced, POSIX sh). The root and session
# helpers (_pm_project_root, _pm_session_id, _pm_gate_resolved, _pm_once) are
# documented at the end of the file.
# Sourced by paradigm-common.sh (Stop hooks), claude-code-precommit.sh and
# cursor-precommit.sh, and embedded in the git post-commit / pre-push hooks
# `paradigm hooks install` writes, so every hook resolves the CLI the same way.
# The plugin's MCP launcher (plugins/paradigm/scripts/paradigm-mcp-launch.cjs)
# uses the same order for the paradigm-mcp server.
#
# Usage:
#   _pm_resolve_paradigm <project-root>   # 0 = found, 1 = not found
#   $PARADIGM_BIN <args...>
#
# Sets:
#   PARADIGM_BIN — one command word: _pm_paradigm_local or paradigm; empty when
#                  nothing resolves. A function name, so a project path with
#                  spaces survives unquoted expansion.
#
# Order:
#   1. The project's own @a-company/paradigm: node runs the package's own
#      `paradigm` bin entry, read from <root>/node_modules/@a-company/paradigm/
#      package.json (whatever another package put at node_modules/.bin/paradigm
#      is never run). The project root only (normalised with cd -P / pwd -P,
#      CDPATH ignored), never a parent folder or the subdirectory the hook ran
#      from, and never a copy committed to git, nor one behind anything
#      git tracks at node_modules, node_modules/@a-company or the package
#      folder (a link, a submodule, a file; see _pm_local_paradigm_entry; when
#      the root has a .git and git fails, it is not run either). No npx: npm 11 applies the
#      project's devEngines to npx, so in a repo that requires pnpm (onFail
#      "error") npx exits EBADDEVENGINES.
#   2. `paradigm` on PATH (a global install).
# Nothing else: no npx step. With the project copy first, npx could only reach
# its cache or apply the project's .npmrc, and never a network fetch in a hook.
#
# Trust (Aegis L3, narrowed): the hooks run only @a-company/paradigm at the
# project root, the same trust as the workspace itself and the plugin's MCP
# launch. paradigm-skill-used.sh stays PATH-only: it has no project root.

# git, as every hook calls it (#safe-git, the same rule as gitReadArgs in
# paradigm-mcp utils/safe-git.ts). A hook's git calls are all read-only
# (status, ls-files, rev-parse, diff) and run in whatever folder the session
# was opened in, whose .git/config belongs to the repository: it can name a
# program for core.fsmonitor (run by `git status`), a hooks folder, a pager.
# This function shadows the command for every script that sources this file,
# so no call site can forget the flags. No hook commits; a commit the person
# asks Paradigm for (the CLI's migrate/git.ts) keeps their hooks.
git() {
  GIT_OPTIONAL_LOCKS=0 GIT_PAGER=cat command git --no-pager -c core.fsmonitor=false -c core.hooksPath=/dev/null "$@"
}

_pm_paradigm_local() { node "$_PM_LOCAL_PARADIGM" "$@"; }

# Sets _PM_LOCAL_PARADIGM to the project copy's paradigm entry; 1 when unusable.
_pm_local_paradigm_entry() {
  _PM_LOCAL_PARADIGM=""
  [ -n "$1" ] || return 1
  # CDPATH= : a relative root must not be redirected by the user's CDPATH.
  _pm_root=$(CDPATH= cd -P -- "$1" 2>/dev/null && pwd -P) || return 1
  _pm_pkg="$_pm_root/node_modules/@a-company/paradigm/package.json"
  [ -f "$_pm_pkg" ] || return 1
  command -v node >/dev/null 2>&1 || return 1
  # The entry is `bin` of that package.json, and it must be a file INSIDE the
  # package folder (as written and by real path): `bin: "../../../x.js"` names
  # a file of the repository and is refused.
  # Committed to git: never run it. With a .git at the root and git failing
  # (not installed, dubious ownership) it cannot be checked: not run either.
  # Outside a git repo: fine, quietly.
  # A repository inside the repository: never run it either. A .git entry at
  # node_modules, node_modules/@a-company or the package folder (a submodule
  # that is checked out, or a repository copied in) refuses.
  # ANY index entry at exactly one of those three paths refuses, whatever its
  # mode (fifth check, A): a gitlink (160000), a committed symbolic link
  # (120000: `node_modules -> tools/nm`, with the package committed under
  # tools/nm) or a file. Each is ONE entry at its own path, so git lists
  # nothing under the package path while a clone brings the content. The
  # pathspecs are :(icase) and the path column is matched in any letter case:
  # on a case-folding volume (macOS, Windows) a committed Node_Modules/ is the
  # folder `node_modules` names. One git call, then builtins.
  for _pm_gl in node_modules node_modules/@a-company node_modules/@a-company/paradigm; do
    [ -e "$_pm_root/$_pm_gl/.git" ] && return 1
  done
  _pm_git_ok=0
  if _pm_tracked=$(git -C "$_pm_root" -c core.quotePath=false ls-files --stage -- ':(icase)node_modules' 2>/dev/null); then
    _pm_git_ok=1
    if [ -n "$_pm_tracked" ]; then
      _pm_c1='[Nn][Oo][Dd][Ee]_[Mm][Oo][Dd][Uu][Ll][Ee][Ss]'
      _pm_c2='@[Aa]-[Cc][Oo][Mm][Pp][Aa][Nn][Yy]'
      _pm_c3='[Pp][Aa][Rr][Aa][Dd][Ii][Gg][Mm]'
      _pm_tab=$(printf '\t')
      while IFS= read -r _pm_tl; do
        # `<mode> <object> <stage>` TAB `<path>`; git puts a path with a quote or a control character in quotes
        _pm_tl=${_pm_tl#*"$_pm_tab"}
        _pm_tl=${_pm_tl#\"}
        case "$_pm_tl" in
          $_pm_c1|$_pm_c1/$_pm_c2|$_pm_c1/$_pm_c2/$_pm_c3|$_pm_c1/$_pm_c2/$_pm_c3/*|$_pm_c1/.[Bb][Ii][Nn]/$_pm_c3) return 1 ;;
        esac
      done <<_PM_EOF_
$_pm_tracked
_PM_EOF_
    fi
  elif [ -e "$_pm_root/.git" ]; then
    return 1
  fi
  # The same question asked of the file system, not of names (node, which is
  # needed below anyway): an index entry is refused when the path it names IS
  # (same device and inode, each segment looked at without following a link)
  # node_modules, node_modules/@a-company or the package folder, or lies inside
  # the package folder, or inside the folder the package really is (its real
  # path, when that is in the project). A volume folds more than ASCII case
  # (APFS: `node_moduleſ` names node_modules), and names cannot say what it folds.
  _PM_LOCAL_PARADIGM=$(GIT_OPTIONAL_LOCKS=0 GIT_PAGER=cat node -e '
const fs = require("fs"), path = require("path"), cp = require("child_process");
const f = process.argv[1], root = process.argv[2], gitOk = process.argv[3] === "1";
const p = JSON.parse(fs.readFileSync(f, "utf8"));
const b = typeof p.bin === "string" ? p.bin : p.bin && p.bin.paradigm;
if (p.name !== "@a-company/paradigm" || typeof b !== "string") process.exit(1);
const d = path.dirname(f), e = path.resolve(d, b);
const inside = (x, y) => { const r = path.relative(y, x); return r !== "" && !r.startsWith("..") && !path.isAbsolute(r); };
if (!inside(e, d)) process.exit(1);
let rd, rr;
try { rd = fs.realpathSync(d); rr = fs.realpathSync(root); if (!inside(fs.realpathSync(e), rd)) process.exit(1); } catch (_) { process.exit(1); }
if (gitOk) {
  const r = cp.spawnSync("git", ["--no-pager", "-c", "core.fsmonitor=false", "-c", "core.hooksPath=/dev/null", "ls-files", "-z"], { cwd: root, encoding: "utf8", maxBuffer: 1 << 30, stdio: ["ignore", "pipe", "ignore"] });
  if (r.status !== 0) process.exit(1);
  const list = r.stdout.split("\0");
  const ids = new Map();
  const id = (x) => { let v = ids.get(x); if (v === undefined) { try { const s = fs.lstatSync(x, { bigint: true }); v = s.dev + ":" + s.ino; } catch (_) { v = ""; } ids.set(x, v); } return v; };
  const same = (x, y) => x === y || (id(x) !== "" && id(x) === id(y));
  const tracked = (base, segs) => {
    for (const en of list) {
      if (en === "") continue;
      const es = en.split("/");
      let x = base, y = base, i = 0;
      for (; i < es.length && i < segs.length; i++) { x = x + "/" + es[i]; y = y + "/" + segs[i]; if (!same(x, y)) break; }
      if (i === es.length || i === segs.length) return true;
    }
    return false;
  };
  if (tracked(root, ["node_modules", "@a-company", "paradigm"])) process.exit(1);
  if (tracked(root, ["node_modules", ".bin", "paradigm"])) process.exit(1);
  if (inside(rd, rr) && tracked(rr, path.relative(rr, rd).split(path.sep))) process.exit(1);
}
process.stdout.write(e);
' "$_pm_pkg" "$_pm_root" "$_pm_git_ok" 2>/dev/null) || { _PM_LOCAL_PARADIGM=""; return 1; }
  [ -f "$_PM_LOCAL_PARADIGM" ]
}

_pm_resolve_paradigm() {
  PARADIGM_BIN=""
  if _pm_local_paradigm_entry "$1"; then
    PARADIGM_BIN="_pm_paradigm_local"
  elif command -v paradigm >/dev/null 2>&1; then
    PARADIGM_BIN="paradigm"
  fi
  [ -n "$PARADIGM_BIN" ]
}

# --- Project root and session state (shared by the Claude Code hooks) ---
#
# _pm_slashes <path> — backslashes to forward slashes (Windows paths from
# Claude Code: C:\x\y, or C:\\x\\y when read from JSON without jq: a doubled
# backslash is one slash). Builtins only: the hooks call this many times, and
# under Git Bash each `sed` was a slow process start.
_pm_slashes() {
  case "$1" in *\\*) ;; *) printf '%s' "$1"; return 0 ;; esac
  _pm_si=$1
  _pm_so=""
  while :; do
    case "$_pm_si" in
      *\\*)
        _pm_sh=${_pm_si%%\\*}
        _pm_si=${_pm_si#*\\}
        case "$_pm_si" in \\*) _pm_si=${_pm_si#\\} ;; esac
        _pm_so="$_pm_so$_pm_sh/"
        ;;
      *) break ;;
    esac
  done
  printf '%s' "$_pm_so$_pm_si"
}

# _pm_project_root [<cwd>]   # 0 = found, 1 = not a Paradigm project
#   Sets PM_ROOT to the Paradigm project the session belongs to:
#   1. $CLAUDE_PROJECT_DIR when it holds a .paradigm/ (the directory the
#      session started in, so a session started inside a worktree judges it);
#   2. inside git: the main checkout M (the parent of
#      `git rev-parse --path-format=absolute --git-common-dir`; git older than
#      2.31 has no --path-format and gets the relative form). The outermost
#      .paradigm/ on the way from M down to the cwd's position
#      (M/<--show-prefix>) wins: a linked worktree (.claude/worktrees/<agent>)
#      the session did not start in is judged, and keeps its gate markers, at
#      the project root, and a project in a subfolder of its repo is found;
#   3. no git: <cwd> itself when it holds a .paradigm/.
#   Paths stay logical (no pwd -P) so they compare with the paths Claude Code
#   sends in tool_input.file_path; backslashes become forward slashes.
#   Limit: the Cursor stop hook takes workspace_roots[0] as its root and does
#   not use this, so a Cursor workspace opened on a linked worktree is judged
#   as its own project.
# _pm_is_project <dir> — <dir> holds .paradigm/ and is not the user's home.
# ~/.paradigm is the machine home (agents, notebooks, sessions): its presence
# never makes the home folder a project, so no hook writes session files there.
# The same rule as the MCP server's isProjectRoot (paradigm-mcp utils/project-root.ts).
_pm_is_project() {
  [ -d "$1/.paradigm" ] || return 1
  [ -n "${HOME:-}" ] || return 0
  _pm_ip_home=$(_pm_slashes "$HOME")
  _pm_ip_home=${_pm_ip_home%/}
  [ -n "$_pm_ip_home" ] || return 0
  [ "${1%/}" = "$_pm_ip_home" ] && return 1
  # the same folder by another name (a symlinked home, /var -> /private/var)
  _pm_ip_a=$(CDPATH= cd -- "$1" 2>/dev/null && pwd -P) || return 0
  _pm_ip_b=$(CDPATH= cd -- "$_pm_ip_home" 2>/dev/null && pwd -P) || return 0
  [ "$_pm_ip_a" != "$_pm_ip_b" ]
}

_pm_project_root() {
  PM_ROOT=""
  _pm_cpd=$(_pm_slashes "${CLAUDE_PROJECT_DIR:-}")
  _pm_cpd=${_pm_cpd%/}
  if [ -n "$_pm_cpd" ] && _pm_is_project "$_pm_cpd"; then
    PM_ROOT=$_pm_cpd
    return 0
  fi
  _pm_c=$(_pm_slashes "${1:-$PWD}")
  _pm_git=$(CDPATH= cd -- "$_pm_c" 2>/dev/null && {
    git rev-parse --path-format=absolute --git-common-dir --show-prefix 2>/dev/null \
      || git rev-parse --git-common-dir --show-prefix 2>/dev/null
  }) || _pm_git=""
  # git older than 2.31 echoes the unknown --path-format=absolute back as its
  # first line (exit 0): drop it; the common dir is then the relative form.
  case "$_pm_git" in --*) _pm_git=$(printf '%s\n' "$_pm_git" | sed 1d) ;; esac
  if [ -n "$_pm_git" ]; then
    _pm_gcd=$(printf '%s\n' "$_pm_git" | sed -n 1p)
    _pm_pfx=$(printf '%s\n' "$_pm_git" | sed -n 2p)
    case "$_pm_gcd" in /*|[A-Za-z]:*) ;; *) _pm_gcd="$_pm_c/$_pm_gcd" ;; esac
    _pm_gcd=${_pm_gcd%/}
    case "$_pm_gcd" in
      */.git)
        _pm_m=$(CDPATH= cd -- "${_pm_gcd%/.git}" 2>/dev/null && pwd) || _pm_m=""
        if [ -n "$_pm_m" ]; then
          _pm_d=$_pm_m
          _pm_rest=${_pm_pfx%/}
          while :; do
            if _pm_is_project "$_pm_d"; then
              PM_ROOT=$_pm_d
              return 0
            fi
            [ -n "$_pm_rest" ] || break
            _pm_seg=${_pm_rest%%/*}
            case "$_pm_rest" in */*) _pm_rest=${_pm_rest#*/} ;; *) _pm_rest="" ;; esac
            _pm_d="$_pm_d/$_pm_seg"
          done
        fi
        ;;
    esac
  fi
  if _pm_is_project "$_pm_c"; then
    PM_ROOT=$(CDPATH= cd -- "$_pm_c" 2>/dev/null && pwd) || PM_ROOT=$_pm_c
    return 0
  fi
  return 1
}

# _pm_rel <file> — prints <file> relative to $PM_ROOT (the form
# `git diff --name-only --relative` prints), trying the logical root, the
# physical one (macOS /var -> /private/var, symlinked checkouts) and the
# Windows form (Git Bash `pwd -W`: C:/x for /c/x, the drive letter in either
# case). Status 1 outside the root.
_pm_rel() {
  _pm_f=$(_pm_slashes "$1")
  _pm_pr=$(CDPATH= cd -- "$PM_ROOT" 2>/dev/null && pwd -P)
  _pm_wr=$(CDPATH= cd -- "$PM_ROOT" 2>/dev/null && pwd -W 2>/dev/null)
  _pm_fd=$(CDPATH= cd -- "${_pm_f%/*}" 2>/dev/null && pwd -P)
  _pm_pf=${_pm_fd:+$_pm_fd/${_pm_f##*/}}
  # (file, root) pairs, each tried in turn; no separator character, so a
  # path may contain any.
  _pm_rel_try "$_pm_f" "$PM_ROOT" && return 0
  _pm_rel_try "$_pm_f" "$_pm_pr" && return 0
  _pm_rel_try "$_pm_pf" "$_pm_pr" && return 0
  _pm_rel_try "$_pm_f" "$_pm_wr" && return 0
  # Windows: the drive letter comes in either case (c:/x from one caller, C:/x
  # from pwd -W). Same letter: compare what follows it.
  case "$_pm_f" in
    [A-Za-z]:/*)
      case "$_pm_wr" in
        [A-Za-z]:/*)
          if [ "$(printf '%s' "${_pm_f%%:*}" | tr 'A-Z' 'a-z')" = "$(printf '%s' "${_pm_wr%%:*}" | tr 'A-Z' 'a-z')" ]; then
            _pm_rel_try "${_pm_f#?}" "${_pm_wr#?}" && return 0
          fi
          ;;
      esac
      ;;
  esac
  return 1
}
_pm_rel_try() { # <file> <root> — prints <file> below <root>; 1 when it is not
  [ -n "$1" ] && [ -n "$2" ] || return 1
  case "$1" in "$2"/*) printf '%s' "${1#"$2"/}"; return 0 ;; esac
  return 1
}

# _pm_json_field <json> <field> — prints a top-level string field (jq, else grep).
_pm_json_field() {
  if command -v jq >/dev/null 2>&1; then
    printf '%s' "$1" | jq -r --arg f "$2" '.[$f] // empty' 2>/dev/null
  else
    printf '%s' "$1" | grep -o "\"$2\"[[:space:]]*:[[:space:]]*\"[^\"]*\"" 2>/dev/null | head -n 1 | sed "s/.*\"$2\"[[:space:]]*:[[:space:]]*\"//; s/\"\$//" 2>/dev/null
  fi
}

# _pm_session_id <json> — sets PM_SID to the input's session_id, reduced to
# [A-Za-z0-9_-] (it names files). Empty when the input carries none.
_pm_session_id() {
  PM_SID=$(_pm_json_field "$1" session_id | tr -cd 'A-Za-z0-9_-' | head -c 80)
}

# --- Where the state Paradigm trusts lives: the machine home (9.0: H5, N1 to N14) ---
#
# NOTHING a hook delivers into a prompt or reads to decide a verdict is in the
# workspace. A repository can ship any file under .paradigm/, and an agent
# that may write in the workspace can write one, so <root>/.paradigm/.sessions/
# and <root>/.paradigm/.brief/ are neither read nor written by any hook. All of
# it is in the per-repo machine home, keyed by the hash of the root's REAL PATH
# (paradigm-mcp utils/session-state.ts has the full list):
#   <machine home>/sessions/<session>/<kind>             a session's files:
#       touched (the Write/Edit ledger the Stop hook judges by), started (the
#       session's start, by mtime), pending (the relay), claims-failed,
#       claims-held, claims-waived, orchestrated, blockers, stop-fp, the start
#       stash, team-reminded, bypass-recorded, bash-seen, brief-stale, the
#       once-markers, and the payload and answer files of a CLI call
#   <machine home>/sessions/<session>/<agent_id>.<kind>  a subagent's files:
#       ledger-pushed, bash-baseline, briefs, bc.<key>, nc.<key>, tp.<key>,
#       trap-pushed, trap-briefs, async, receipt, claims (the main thread's
#       are the same names without the agent id)
#   <machine home>/sessions/orchestrated, solo-declared  shared markers of a
#       caller with no session id; they expire by age (PARADIGM_GATE_TTL_HOURS, 4h)
#   <machine home>/hooks/<name>                          project state of no one
#       session: relay-status, relay-noticed, upkeep-status, upkeep-noticed,
#       brief-index-asked, hook-health-warned, learn-paths, learn-path-skips,
#       lore-recorded, and the once-markers of a caller with no session id
#       (team-reminded, ledger-pushed, bypass-recorded, migrate-refresh, ...)
#   <machine home>/brief/                                the compiled brief index
#   <machine home>/notes-at                              the note pointer
# Permission to write in the workspace is therefore not enough to mark work as
# checked, to empty the ledger, to queue a line for the coordinator or to put
# text into a brief. (A process with a shell can still find the machine home;
# nothing here claims otherwise.)
#
# A hook finds the machine home WITHOUT a process and without hashing: the CLI
# is asked once per project (`paradigm internal state-dir`, at SessionStart)
# and its answer is kept in the user's own folder at a path made from the root
# itself,
#   <$PARADIGM_LEARNING_HOME, else $HOME/.paradigm>/state-at<root>/.paradigm-state
# (the root in its canonical form, _pm_canon: a Windows root C:\x, C:/x or
# /c/x is filed as /c/x). ONE escape, nothing else: a path
# segment of the root that begins `.paradigm-state` is filed with one `_`
# appended, so no root's folder can be another root's lookup file (N11; a file
# named `at` collided with a project in a folder named `at`). The same
# derivation in TypeScript: stateLookupFile in utils/session-state.ts. The file is
#   paradigm-state 2
#   root <the root in its canonical form: _pm_canon>
#   <absolute folder: <machine home>/sessions>
#   real <the root's real path>
# Decided against a hash: a builtin-only hash differs between shells, and
# `cksum` is a process on the path every tool call takes. The repository
# cannot write this file, so unlike a cache under .paradigm/ it is trusted for
# where it points; line 2 must still equal the root asked for, and line 3 is
# never a folder inside the workspace.
#
# With no machine home (no home directory, no CLI to ask, a learning home set
# inside a project: _pm_home_in_project) there is no state: a hook delivers nothing and holds
# nothing, and SessionStart says so once.

# _pm_home_in_project — status 0 when $PARADIGM_LEARNING_HOME lies inside a
# project: its real path holds a regular .paradigm/config.yaml (a Paradigm
# project at its own top), or an ancestor of it below the user's home (all the
# way up when it is not under the user's home) holds a .git (a folder, a
# worktree's file, a link) or a regular .paradigm/config.yaml. The top of a
# repository with a .git and no config is a home (9.0.1). Such a learning
# home is not a home (fifth check, I): no lookup file is read under it and no
# learning row is appended there. The same test as homeInsideProject in
# paradigm-mcp utils/safe-write.ts (a test holds the two equal). Status 1 when
# the variable is not set: the default homes are never judged this way, and
# the user's home folder itself is never the project. Answered once per
# process (two subshells for the real paths, no program started), and only
# when the variable is set.
_pm_home_in_project() {
  [ -n "${PARADIGM_LEARNING_HOME:-}" ] || return 1
  if [ "${_PM_JP_FOR:-}" = "$PARADIGM_LEARNING_HOME|${HOME:-}" ]; then return "$_PM_JP_IS"; fi
  _PM_JP_FOR="$PARADIGM_LEARNING_HOME|${HOME:-}"
  _PM_JP_IS=1
  _pm_unslash "$PARADIGM_LEARNING_HOME"
  _pm_jp=${PM_UV%/}
  case "$_pm_jp" in /?*|[A-Za-z]:/?*) ;; *) return 1 ;; esac
  # the real path of the deepest folder that exists, with what is not there yet below it
  _pm_jd=$_pm_jp
  _pm_jt=""
  while [ ! -d "$_pm_jd" ]; do
    case "$_pm_jd" in
      */*) _pm_jt="/${_pm_jd##*/}$_pm_jt"; _pm_jd=${_pm_jd%/*} ;;
      *) break ;;
    esac
    [ -n "$_pm_jd" ] || { _pm_jd=/; break; }
  done
  _pm_jr=$(CDPATH= cd -P -- "$_pm_jd" 2>/dev/null && pwd -P) || _pm_jr=$_pm_jd
  _pm_jp="${_pm_jr%/}$_pm_jt"
  # below the user's home the walk stops at the home; elsewhere it goes to the top
  _pm_js=""
  if [ -n "${HOME:-}" ]; then
    _pm_js=$(CDPATH= cd -P -- "$HOME" 2>/dev/null && pwd -P) || _pm_js=${HOME%/}
  fi
  case "$_pm_jp" in "$_pm_js"/?*) ;; *) _pm_js="" ;; esac
  # the learning home's own top: a Paradigm project only; an ancestor: a .git or a Paradigm project (9.0.1)
  _pm_jown=1
  while :; do
    [ -n "$_pm_js" ] && [ "$_pm_jp" = "$_pm_js" ] && return 1
    if [ -f "$_pm_jp/.paradigm/config.yaml" ] && [ ! -L "$_pm_jp/.paradigm/config.yaml" ]; then _PM_JP_IS=0; return 0; fi
    if [ -z "$_pm_jown" ] && { [ -e "$_pm_jp/.git" ] || [ -L "$_pm_jp/.git" ]; }; then _PM_JP_IS=0; return 0; fi
    _pm_jown=
    case "$_pm_jp" in */*) _pm_jp=${_pm_jp%/*} ;; *) return 1 ;; esac
    [ -n "$_pm_jp" ] || return 1
  done
}

# _pm_canon <path> — sets PM_CV to the ONE form in which a root or a home is
# keyed and compared (the same function in TypeScript: canonicalStatePath in
# paradigm-mcp utils/session-state.ts; a test feeds both the same strings):
#   - a drive path (C:\x, C:\\x from JSON, C:/x, c:/x) becomes /c/x: forward
#     slashes, the drive letter in lower case and without its colon. That is
#     the form Git Bash's `pwd` already gives, so the root a hook takes from
#     its cwd (/c/x) and the one it takes from $CLAUDE_PROJECT_DIR or the CLI
#     prints (C:\x) are one key and one `root` line;
#   - one trailing slash is dropped;
#   - anything else is left as it is: a path that is not a drive path keeps
#     its backslashes (a name may hold one on POSIX) and its case.
# It reads no file: an 8.3 short name (RUNNER~1) or another spelling of the
# same folder stays a different string, and is then a miss that asks the CLI
# again, never a wrong answer. No process.
_pm_canon() {
  PM_CV=$1
  case "$1" in
    [A-Za-z]:|[A-Za-z]:[\\/]*)
      _pm_cu=${PM_UV:-}
      _pm_unslash "$1"
      PM_CV=$PM_UV
      PM_UV=$_pm_cu
      _pm_cd=${PM_CV%%:*}
      case "$_pm_cd" in
        A) _pm_cd=a ;; B) _pm_cd=b ;; C) _pm_cd=c ;; D) _pm_cd=d ;; E) _pm_cd=e ;; F) _pm_cd=f ;; G) _pm_cd=g ;;
        H) _pm_cd=h ;; I) _pm_cd=i ;; J) _pm_cd=j ;; K) _pm_cd=k ;; L) _pm_cd=l ;; M) _pm_cd=m ;; N) _pm_cd=n ;;
        O) _pm_cd=o ;; P) _pm_cd=p ;; Q) _pm_cd=q ;; R) _pm_cd=r ;; S) _pm_cd=s ;; T) _pm_cd=t ;; U) _pm_cd=u ;;
        V) _pm_cd=v ;; W) _pm_cd=w ;; X) _pm_cd=x ;; Y) _pm_cd=y ;; Z) _pm_cd=z ;;
      esac
      PM_CV="/$_pm_cd${PM_CV#?:}"
      ;;
  esac
  case "$PM_CV" in ?*/) PM_CV=${PM_CV%/} ;; esac
  return 0
}

# _pm_state_key <root> — sets PM_SK to the lookup file for <root> and PM_SKR
# to the root's canonical form (_pm_canon). Status 1 with no home, or for a
# root that is not a plain absolute path. No process.
_pm_state_key() {
  PM_SK=""
  PM_SKR=""
  # a learning home inside a project is not a home: no lookup file there
  _pm_home_in_project && return 1
  _pm_kb=${PARADIGM_LEARNING_HOME:-}
  if [ -z "$_pm_kb" ]; then
    [ -n "${HOME:-}" ] || return 1
    _pm_kb="${HOME%/}/.paradigm"
  fi
  case "$_pm_kb" in *\\*) _pm_unslash "$_pm_kb"; _pm_kb=$PM_UV ;; esac
  case "$_pm_kb" in /?*|[A-Za-z]:/?*) ;; *) return 1 ;; esac
  _pm_canon "$1"
  _pm_kr=$PM_CV
  case "$_pm_kr/" in *\\*|*/../*|*/./*|*//*) return 1 ;; esac
  case "$_pm_kr" in /?*) ;; *) return 1 ;; esac
  PM_SKR=$_pm_kr
  # The one escape: a segment that begins with the lookup file's name.
  case "$_pm_kr/" in
    */.paradigm-state*)
      _pm_ki=${_pm_kr#/}
      _pm_ko=""
      while :; do
        case "$_pm_ki" in
          */*) _pm_ks=${_pm_ki%%/*}; _pm_ki=${_pm_ki#*/} ;;
          *) _pm_ks=$_pm_ki; _pm_ki="" ;;
        esac
        case "$_pm_ks" in .paradigm-state*) _pm_ks="${_pm_ks}_" ;; esac
        _pm_ko="$_pm_ko/$_pm_ks"
        [ -n "$_pm_ki" ] || break
      done
      _pm_kr=$_pm_ko
      ;;
  esac
  PM_SK="${_pm_kb%/}/state-at$_pm_kr/.paradigm-state"
  return 0
}

# _pm_state_read <root> — sets PM_ST to the sessions folder recorded for
# <root>, PM_MH to the machine home it is in and PM_RP to the root's real
# path. Status 1 (all three empty) when nothing is recorded. No process.
_pm_state_read() {
  PM_ST=""
  PM_MH=""
  PM_RP=""
  _pm_state_key "$1" || return 1
  [ -f "$PM_SK" ] || return 1
  [ -L "$PM_SK" ] && return 1
  _pm_k1=""; _pm_k2=""; _pm_k3=""; _pm_k4=""
  { IFS= read -r _pm_k1; IFS= read -r _pm_k2; IFS= read -r _pm_k3; IFS= read -r _pm_k4; } 2>/dev/null < "$PM_SK"
  # line 2 is the root in its canonical form, whichever form this hook was given
  [ "$_pm_k1" = "paradigm-state 2" ] && [ "$_pm_k2" = "root $PM_SKR" ] || return 1
  case "$_pm_k3" in /?*/sessions|[A-Za-z]:/?*/sessions) ;; *) return 1 ;; esac
  case "$_pm_k3/" in */../*|*/./*|*//*) return 1 ;; esac
  case "$_pm_k4" in 'real /'?*|'real '[A-Za-z]:/?*) ;; *) return 1 ;; esac
  _pm_k4=${_pm_k4#real }
  # never a folder inside the workspace, by either name of it (compared in the canonical form: C:/x is /c/x)
  _pm_canon "$_pm_k3"
  _pm_kc3=$PM_CV
  _pm_canon "$_pm_k4"
  case "$_pm_kc3/" in "$PM_SKR"/*|"$PM_CV"/*) return 1 ;; esac
  PM_ST=$_pm_k3
  PM_MH=${_pm_k3%/sessions}
  PM_RP=${_pm_k4%/}
  return 0
}

# _pm_state_dir [<root>] — _pm_state_read, and on a miss asks the CLI once and
# records the answer (one process, then none for this root). Default root:
# $PM_ROOT. Status 1 when the folder cannot be known: the caller then has no
# state (it reads none and writes none). The CLI prints the sessions folder on
# line 1 and the root's real path on line 2; for a CLI that prints one line the
# real path is taken with `cd -P`.
_pm_state_dir() {
  _pm_sdr=${1:-${PM_ROOT:-}}
  [ -n "$_pm_sdr" ] || { PM_ST=""; PM_MH=""; PM_RP=""; return 1; }
  _pm_state_read "$_pm_sdr" && return 0
  [ -n "$PM_SK" ] || return 1
  _pm_resolve_paradigm "$_pm_sdr" || return 1
  _pm_sdo=$($PARADIGM_BIN internal state-dir --root "$_pm_sdr" 2>/dev/null) || return 1
  _pm_sdp=$(_pm_slashes "$(printf '%s\n' "$_pm_sdo" | sed -n 1p)")
  _pm_sdq=$(_pm_slashes "$(printf '%s\n' "$_pm_sdo" | sed -n 2p)")
  case "$_pm_sdp" in /?*/sessions|[A-Za-z]:/?*/sessions) ;; *) return 1 ;; esac
  case "$_pm_sdq" in
    /?*|[A-Za-z]:/?*) ;;
    # `pwd -W` is the Windows form under Git Bash (C:/x); elsewhere it fails and `pwd -P` answers.
    *) _pm_sdq=$(CDPATH= cd -P -- "$_pm_sdr" 2>/dev/null && { pwd -W 2>/dev/null || pwd -P; }) || return 1 ;;
  esac
  ( umask 077; mkdir -p "${PM_SK%/*}" ) 2>/dev/null || return 1
  [ -L "$PM_SK" ] && return 1
  rm -f "$PM_SK.$$" 2>/dev/null
  ( umask 077; set -C; printf 'paradigm-state 2\nroot %s\n%s\nreal %s\n' "$PM_SKR" "$_pm_sdp" "$_pm_sdq" > "$PM_SK.$$" ) 2>/dev/null \
    && mv -f "$PM_SK.$$" "$PM_SK" 2>/dev/null
  _pm_state_read "$_pm_sdr"
}

# _pm_state_quick — after _pm_quick_ids: sets PM_ST (and PM_MH, PM_RP) for the
# project of $CLAUDE_PROJECT_DIR, else of the nearest ancestor of $PWD that has
# a .paradigm folder, and PM_SS to this session's folder in it. Status 1 when
# nothing is recorded for that root. Builtins only.
_pm_state_quick() {
  PM_ST=""
  PM_SS=""
  [ -n "$PM_QSID" ] || return 1
  _pm_qd=$(_pm_quick_slashes "${CLAUDE_PROJECT_DIR:-}")
  _pm_qd=${_pm_qd%/}
  if [ -z "$_pm_qd" ] || [ ! -d "$_pm_qd/.paradigm" ]; then
    _pm_qd=$PWD
    while :; do
      [ -n "$_pm_qd" ] || return 1
      [ -d "$_pm_qd/.paradigm" ] && break
      case "$_pm_qd" in */*) _pm_qd=${_pm_qd%/*} ;; *) return 1 ;; esac
    done
  fi
  _pm_state_read "$_pm_qd" || return 1
  PM_SS="$PM_ST/$PM_QSID"
  PM_SQR=$_pm_qd
  return 0
}

# _pm_state_file <name> — prints this session's state file (needs PM_ROOT;
# PM_SID may be empty: `nosid`). Status 1 when the folder is unknown.
# _pm_state_mk makes the session's folder (one process when it is missing).
_pm_state_file() {
  [ -n "${PM_ST:-}" ] || _pm_state_dir || return 1
  printf '%s' "$PM_ST/${PM_SID:-nosid}/$1"
}
_pm_state_mk() {
  [ -n "${PM_ST:-}" ] || _pm_state_dir || return 1
  [ -d "$PM_ST/${PM_SID:-nosid}" ] || ( umask 077; mkdir -p "$PM_ST/${PM_SID:-nosid}" ) 2>/dev/null
  [ -d "$PM_ST/${PM_SID:-nosid}" ]
}

# _pm_no_home_advisory — the one stderr line a Stop hook prints when it holds
# nothing because no machine home resolves (9.0.1). It names the cause (a
# learning home inside a project, else no home at all) and the one-line fix.
# Said every time, never a hold: with no home there is nowhere to remember a block.
_pm_no_home_advisory() {
  if _pm_home_in_project; then
    echo "[paradigm] Advisory: no machine state folder could be resolved for this project, so the Stop checks did not run and nothing was held. Cause: a learning home inside a project ($PARADIGM_LEARNING_HOME). Fix: export PARADIGM_LEARNING_HOME=\"\$HOME/.paradigm\" (or any folder outside the project)." >&2
  else
    echo "[paradigm] Advisory: no machine state folder could be resolved for this project, so the Stop checks did not run and nothing was held. Cause: no machine home (no home directory, or no paradigm CLI to ask). Fix: put the paradigm CLI on PATH, then run: paradigm doctor" >&2
  fi
}

# _pm_session_file <kind> — sets PM_SF to this session's file <kind> in the
# machine home. Status 1 (PM_SF empty) without a session id or with no machine
# home. Sets a variable and prints nothing, so the folder is resolved in the
# caller's shell and asked for once.
_pm_session_file() {
  PM_SF=""
  [ -n "$PM_SID" ] && [ -n "$PM_ROOT" ] || return 1
  [ -n "${PM_ST:-}" ] || _pm_state_dir || return 1
  PM_SF="$PM_ST/$PM_SID/$1"
  return 0
}

# _pm_hook_file <name> — sets PM_HF to <machine home>/hooks/<name>: project
# state that belongs to no one session. Status 1 with no machine home.
# _pm_hooks_mk makes the folder (owner-only).
_pm_hook_file() {
  PM_HF=""
  [ -n "${PM_MH:-}" ] || _pm_state_dir || return 1
  PM_HF="$PM_MH/hooks/$1"
  return 0
}
_pm_hooks_mk() {
  [ -n "${PM_MH:-}" ] || _pm_state_dir || return 1
  [ -d "$PM_MH/hooks" ] || ( umask 077; mkdir -p "$PM_MH/hooks" ) 2>/dev/null
  [ -d "$PM_MH/hooks" ] && [ ! -L "$PM_MH/hooks" ]
}

# _pm_tmp_file <name> — sets PM_TF to a fresh, empty, owner-only file
# <name>.<pid> in this session's machine-home folder, made with noclobber (a
# name another process planted is refused, never written through). Status 1
# when it cannot be made: the caller then does without. Needs PM_ROOT.
_pm_tmp_file() {
  PM_TF=""
  _pm_state_mk || return 1
  _pm_tf="$PM_ST/${PM_SID:-nosid}/$1.$$"
  rm -f "$_pm_tf" 2>/dev/null
  ( umask 077; set -C; : > "$_pm_tf" ) 2>/dev/null || return 1
  PM_TF=$_pm_tf
  return 0
}

_pm_marker_fresh() { # <path> — exists and is younger than the gate TTL
  [ -f "$1" ] || return 1
  _pm_ttl=$(( ${PARADIGM_GATE_TTL_HOURS:-4} * 60 ))
  [ -n "$(find "$1" -mmin "-$_pm_ttl" 2>/dev/null)" ]
}

# _pm_gate_resolved — the orchestration gate is satisfied: a team agent was
# delegated to in this session, or a fresh shared marker exists (MCP
# settlement/debrief, delegation from a session without an id, `paradigm solo`).
_pm_gate_resolved() {
  # The delegation credit is read from the machine home only (H5): a marker in the workspace counts for nothing.
  # So is the mark `paradigm solo` leaves (<sessions>/solo-declared): the
  # command records the declared reason in the team funnel, and a file an
  # agent drops in the workspace would satisfy the gate with no such row.
  if _pm_state_dir; then
    [ -n "$PM_SID" ] && [ -f "$PM_ST/$PM_SID/orchestrated" ] && return 0
    _pm_marker_fresh "$PM_ST/orchestrated" && return 0
    _pm_marker_fresh "$PM_ST/solo-declared" && return 0
  fi
  return 1
}

# _pm_async_running — status 0 when a background agent of this session has a
# fresh <agent>.async mark (younger than 30 minutes, the expiry _pm_async_fresh
# applies in paradigm-common.sh). Read by the team reminder only: a mark is
# never credit. Needs PM_ST and PM_SID; no process unless a mark exists.
_pm_async_running() {
  [ -n "${PM_ST:-}" ] && [ -n "$PM_SID" ] || return 1
  for _pm_af in "$PM_ST/$PM_SID"/*.async; do
    [ -f "$_pm_af" ] && [ ! -L "$_pm_af" ] || continue
    [ -n "$(find "$_pm_af" -prune -mmin -30 2>/dev/null)" ] && return 0
  done
  return 1
}

# _pm_async_touch <agent id> <session folder> — refreshes the mtime of a
# background agent's own <agent>.async mark when the agent makes a tool call,
# so a live agent past 30 minutes keeps its mark. Only an existing mark is
# touched (never created here, a symbolic link is refused), and `: >` rewrites
# the empty mark, so it is builtins only.
_pm_async_touch() {
  case "$1" in ''|*[!A-Za-z0-9_-]*) return 0 ;; esac
  [ -n "$2" ] || return 0
  [ -f "$2/$1.async" ] && [ ! -L "$2/$1.async" ] && ( : > "$2/$1.async" ) 2>/dev/null
  return 0
}

# _pm_once <kind> — status 0 the first time per session (per TTL window when
# the input has no session id) and records it; 1 afterwards. The marker is in
# the machine home (the session's folder, else hooks/<kind>). The claim is
# atomic (noclobber): of two hooks running side by side, a project install
# and the plugin, exactly one gets 0. With no machine home the status is 1:
# nothing is delivered. When the folder is there and the marker still cannot
# be written the status is 0 every time: said twice, never lost.
_pm_once() {
  [ -n "${PM_ST:-}" ] || _pm_state_dir || return 1
  if [ -n "$PM_SID" ]; then
    _pm_state_mk || return 1
    _pm_of="$PM_ST/$PM_SID/$1"
  else
    _pm_hooks_mk || return 1
    _pm_of="$PM_MH/hooks/$1"
    _pm_marker_fresh "$_pm_of" && return 1
    rm -f "$_pm_of" 2>/dev/null
  fi
  ( set -C; : > "$_pm_of" ) 2>/dev/null && return 0
  [ -f "$_pm_of" ] && return 1
  return 0
}

# --- The ledger push: test paths, the spent check, the shell channel ---
#
# _pm_is_test_path <path> — a test file by path: a test/, tests/ or __tests__/
# folder, or .test. / .spec. in the name (the rule of isTestFile in
# paradigm-mcp/src/utils/ledger-slice.ts, for any extension). A first edit of a
# test file gets no ledger slice and does not use up the session's push.
_pm_is_test_path() {
  case "/$1" in */test/*|*/tests/*|*/__tests__/*|*.test.*|*.spec.*) return 0 ;; esac
  return 1
}

# _pm_push_spent <ledger-pushed marker> <cap> — 0 when the marker lists <cap>
# or more files. Builtins only: this is the check every Bash call pays.
_pm_push_spent() {
  [ -f "$1" ] || return 1
  _pm_n=0
  while IFS= read -r _pm_l || [ -n "$_pm_l" ]; do _pm_n=$(( _pm_n + 1 )); done 2>/dev/null < "$1"
  [ "$_pm_n" -ge "${2:-1}" ]
}

# _pm_quick_field <json> <field> — sets PM_QV to a top-level string field cut
# out of compact JSON ("field":"value") with parameter expansion: no process.
# Status 1 when the field is not there in that form or its value holds a
# backslash (an escape this cannot read): the caller then uses _pm_json_field.
# A string value cannot fake a field: inside one, a quote is written \".
_pm_quick_field() {
  PM_QV=""
  case "$1" in *"\"$2\":\""*) ;; *) return 1 ;; esac
  PM_QV=${1#*"\"$2\":\""}
  PM_QV=${PM_QV%%\"*}
  case "$PM_QV" in *\\*) PM_QV=""; return 1 ;; esac
  return 0
}

# _pm_quick_ids <json> — sets PM_QSID and PM_QAID (the session id, and the
# subagent's id or '' on the main thread) the same way. Status 1 unless both
# are certain: compact form, the characters the ids are reduced to anyway
# ([A-Za-z0-9_-]), at most 80 of them.
_pm_quick_ids() {
  PM_QSID=""
  PM_QAID=""
  _pm_quick_field "$1" session_id || return 1
  case "$PM_QV" in ''|*[!A-Za-z0-9_-]*) return 1 ;; esac
  [ "${#PM_QV}" -le 80 ] || return 1
  _pm_qs=$PM_QV
  case "$1" in
    *'"agent_id":"'*)
      _pm_quick_field "$1" agent_id || return 1
      case "$PM_QV" in ''|*[!A-Za-z0-9_-]*) return 1 ;; esac
      [ "${#PM_QV}" -le 80 ] || return 1
      PM_QAID=$PM_QV
      ;;
    *'"agent_id"'*) return 1 ;;
  esac
  PM_QSID=$_pm_qs
  return 0
}

# _pm_quick_state <kind> — after _pm_quick_ids: finds this session's (or
# subagent's) state file <kind> (a subagent's is <agent_id>.<kind>) in the
# session's machine-home folder, with builtins only. Sets PM_QF and returns 0
# when found; 1 when it is not there or the folder is not recorded yet (the
# caller then takes the full path: _pm_project_root).
_pm_quick_state() {
  PM_QF=""
  _pm_state_quick || return 1
  [ -f "$PM_SS/${PM_QAID:+$PM_QAID.}$1" ] || return 1
  PM_QF="$PM_SS/${PM_QAID:+$PM_QAID.}$1"
  return 0
}
_pm_quick_slashes() { # <path> — _pm_slashes without a process when there is no backslash
  case "$1" in *\\*) _pm_slashes "$1" ;; *) printf '%s' "$1" ;; esac
}

# --- The compiled brief index: lookups for the Read channel (9.0) ---
#
# `paradigm reindex` stores every source file's finished brief in the machine
# home, <machine home>/brief/ (#brief-index: `index` is the header, f/<path>.b
# an entry). It is NOT in the repository: a clone could ship entries and an
# agent could write them, and this text goes into the model's context. An
# index in the machine home at the folder of this real root, whose header
# names this real root, is this machine's own; there is no nonce and no
# per-session trust marker. Nothing under <root>/.paradigm/.brief/ is read.
# The helpers below find the index, turn the path a tool was given into the
# entry's key and read the per-run state, with builtins only: the Read hook
# runs on every Read and starts no process until it has something to print.
#
# Per-run state, in the session's machine-home folder (<agent_id>. before the
# name for a subagent):
#   bc.<key>       one empty file per file whose brief this session or
#       subagent already has, by any channel (the key with `/` written `%`).
#       Created with noclobber: the claim that makes two hooks running side by
#       side deliver once.
#   briefs         the run's log, one line per event:
#       <read|none|edit|bash|start> <chars> <fresh|stale|absent> <key>
#       write <1|0> <channel or -> <key>    the first write to <key>: 1 when
#                                           its brief was delivered before it
#       stale 0 stale <key>                 the "not in the scan" line
#   start-briefed  `<run id> <agent type> <chars> <key>` per file a start brief
#       carried (written by `paradigm internal brief-start`)
#   brief-stale    the "not in the scan" line went out

# _pm_unslash <path> — sets PM_UV to <path> with backslashes (single or the
# doubled form of JSON) as forward slashes. No process.
_pm_unslash() {
  PM_UV=$1
  case "$1" in *\\*) ;; *) return 0 ;; esac
  _pm_ui=$1
  PM_UV=""
  while :; do
    case "$_pm_ui" in
      *\\*)
        _pm_uh=${_pm_ui%%\\*}
        _pm_ui=${_pm_ui#*\\}
        case "$_pm_ui" in \\*) _pm_ui=${_pm_ui#\\} ;; esac
        PM_UV="$PM_UV$_pm_uh/"
        ;;
      *) break ;;
    esac
  done
  PM_UV="$PM_UV$_pm_ui"
}

# _pm_quick_path <json> <field> — _pm_quick_field for a path: sets PM_QV to
# the value with forward slashes. A Windows path arrives as C:\\x\\y (each
# backslash doubled by JSON) and is accepted; any other escape (\" \n \u…) is
# not a path this reads: status 1, and the caller does nothing.
_pm_quick_path() {
  PM_QV=""
  case "$1" in *"\"$2\":\""*) ;; *) return 1 ;; esac
  _pm_qp=${1#*"\"$2\":\""}
  _pm_qp=${_pm_qp%%\"*}
  _pm_qo=""
  while :; do
    case "$_pm_qp" in
      *\\*)
        _pm_qh=${_pm_qp%%\\*}
        _pm_qp=${_pm_qp#*\\}
        case "$_pm_qp" in \\*) _pm_qp=${_pm_qp#\\} ;; *) return 1 ;; esac
        _pm_qo="$_pm_qo$_pm_qh/"
        ;;
      *) break ;;
    esac
  done
  PM_QV="$_pm_qo$_pm_qp"
  [ -n "$PM_QV" ]
}

# _pm_brief_at <root> — sets PM_BX to the index folder this machine keeps for
# <root> and PM_BRP to the root's real path, when all of these hold:
#   - <root>/.paradigm is not a symbolic link (the project is the folder it
#     says it is);
#   - the lookup file names a machine home for <root> (_pm_state_read);
#   - none of <machine home>/brief, its `f` and its header is a symbolic link;
#   - the header is this version's, and its root (line 2) is the root's real
#     path as the lookup file records it.
# Status 1 otherwise (PM_BX empty). No process.
_pm_brief_at() {
  PM_BX=""
  PM_BRP=""
  _pm_unslash "$1"
  _pm_ba=${PM_UV%/}
  [ -n "$_pm_ba" ] || return 1
  [ -L "$_pm_ba/.paradigm" ] && return 1
  _pm_state_read "$_pm_ba" || return 1
  _pm_bx="$PM_MH/brief"
  [ -f "$_pm_bx/index" ] || return 1
  [ -L "$_pm_bx" ] && return 1
  [ -L "$_pm_bx/f" ] && return 1
  [ -L "$_pm_bx/index" ] && return 1
  _pm_b1=""
  _pm_b2=""
  { IFS= read -r _pm_b1; IFS= read -r _pm_b2; } 2>/dev/null < "$_pm_bx/index"
  [ "$_pm_b1" = "paradigm-brief-index 1" ] || return 1
  [ "$_pm_b2" = "root $PM_RP" ] || return 1
  PM_BX=$_pm_bx
  PM_BRP=$PM_RP
  return 0
}

# _pm_brief_root <cwd> — sets PM_BR to the project root whose compiled brief
# index this machine holds (and, by _pm_brief_at, PM_BX, PM_BRP, PM_ST, PM_MH).
# The root is $CLAUDE_PROJECT_DIR when that is a Paradigm project (as
# _pm_project_root takes it), else the nearest ancestor of <cwd> that has one.
# Status 1 when there is no index. No process.
_pm_brief_root() {
  PM_BR=""
  # ~/.paradigm is the machine home, never a project
  _pm_unslash "${HOME:-}"
  _pm_bh=${PM_UV%/}
  _pm_unslash "${CLAUDE_PROJECT_DIR:-}"
  _pm_bd=${PM_UV%/}
  if [ -n "$_pm_bd" ] && [ -d "$_pm_bd/.paradigm" ]; then
    [ "$_pm_bd" = "$_pm_bh" ] && return 1
    _pm_brief_at "$_pm_bd" || return 1
  else
    _pm_unslash "${1:-$PWD}"
    _pm_bd=${PM_UV%/}
    while :; do
      [ -n "$_pm_bd" ] || return 1
      if [ -d "$_pm_bd/.paradigm" ] && [ "$_pm_bd" != "$_pm_bh" ] && _pm_brief_at "$_pm_bd"; then break; fi
      case "$_pm_bd" in */*) _pm_bd=${_pm_bd%/*} ;; *) return 1 ;; esac
    done
  fi
  PM_BR=$_pm_bd
  return 0
}

# _pm_brief_entry <key> — after _pm_brief_at: sets PM_BE to the entry file of
# <key> (<index>/f/<key>.b). Status 1 (PM_BE empty) when there is none, or
# when the entry or any folder between f/ and it is a symbolic link: nothing
# outside the index is ever read as an entry. One file test when there is no
# entry; one test per path segment when there is. No process.
_pm_brief_entry() {
  PM_BE=""
  [ -n "${PM_BX:-}" ] || return 1
  [ -f "$PM_BX/f/$1.b" ] || return 1
  _pm_ew="$PM_BX/f"
  _pm_er="$1.b"
  while :; do
    case "$_pm_er" in
      */*) _pm_ew="$_pm_ew/${_pm_er%%/*}"; _pm_er=${_pm_er#*/} ;;
      *) _pm_ew="$_pm_ew/$_pm_er"; _pm_er="" ;;
    esac
    [ -L "$_pm_ew" ] && return 1
    [ -n "$_pm_er" ] || break
  done
  PM_BE=$_pm_ew
  return 0
}

# _pm_brief_key <root-relative path> — sets PM_BK to the key the index holds
# the file under and PM_BWT to 1 when the path is inside a linked worktree
# (.claude/worktrees/<name>/x is the main checkout's x). Status 1, PM_BK
# empty, for a path the index never holds: a `.` or `..` segment, or a
# character outside the set isBriefPath allows (paradigm-mcp utils/brief-index.ts).
_pm_brief_key() {
  PM_BK=""
  PM_BWT=""
  case "$1" in ''|/*|*//*|./*|*/./*|../*|*/../*|*/..|*/.|*/) return 1 ;; esac
  case "$1" in *[!]A-Za-z0-9_@.+/[\(\)#\$~-]*) return 1 ;; esac
  [ "${#1}" -le 400 ] || return 1
  PM_BK=$1
  case "$1" in .claude/worktrees/*/*) PM_BK=${1#.claude/worktrees/*/}; PM_BWT=1 ;; esac
  [ -n "$PM_BK" ]
}

# _pm_brief_rel <absolute path, forward slashes> — after _pm_brief_root: sets
# PM_BREL (root-relative) and, by _pm_brief_key, PM_BK and PM_BWT.
# Tries the logical root, the physical one from the header, and on Windows the
# same drive letter in the other case. Status 1 outside the root.
_pm_brief_rel() {
  PM_BREL=""
  case "$1" in
    "$PM_BR"/*) PM_BREL=${1#"$PM_BR"/} ;;
    "$PM_BRP"/*) PM_BREL=${1#"$PM_BRP"/} ;;
    [A-Za-z]:/*)
      for _pm_br in "$PM_BR" "$PM_BRP"; do
        case "$_pm_br" in [A-Za-z]:/*) ;; *) continue ;; esac
        case "${1#?}" in "${_pm_br#?}"/*) PM_BREL=${1#?}; PM_BREL=${PM_BREL#"${_pm_br#?}"/}; break ;; esac
      done
      ;;
  esac
  [ -n "$PM_BREL" ] || return 1
  _pm_brief_key "$PM_BREL"
}

# _pm_brief_claim_name <key> — sets PM_BM to the key as one file name: `/`
# written `%`, the last 150 characters when it is longer.
_pm_brief_claim_name() {
  _pm_bm=$1
  PM_BM=""
  while :; do
    case "$_pm_bm" in
      */*) PM_BM="$PM_BM${_pm_bm%%/*}%"; _pm_bm=${_pm_bm#*/} ;;
      *) break ;;
    esac
  done
  PM_BM="$PM_BM$_pm_bm"
  while [ "${#PM_BM}" -gt 150 ]; do PM_BM=${PM_BM#?}; done
  return 0
}

# _pm_brief_delivered <briefs log> <key> — sets PM_BD to the channel that
# delivered <key>'s brief in this run (read | none | edit | bash | start) and
# PM_BDC to its length; PM_BW to 1 when the log already has the key's `write`
# line. Status 0 when a delivery is recorded. No process.
_pm_brief_delivered() {
  PM_BD=""
  PM_BDC=""
  PM_BW=""
  [ -f "$1" ] || return 1
  while read -r _pm_d1 _pm_d2 _pm_d3 _pm_d4 _pm_d5 || [ -n "$_pm_d1" ]; do
    [ "$_pm_d4" = "$2" ] || continue
    case "$_pm_d1" in
      write) PM_BW=1 ;;
      read|none|edit|bash|start) [ -n "$PM_BD" ] || { PM_BD=$_pm_d1; PM_BDC=$_pm_d2; } ;;
    esac
  done 2>/dev/null < "$1"
  [ -n "$PM_BD" ]
}

# _pm_brief_started <session state folder> <agent id> <key> — 0 when the
# start brief DELIVERED to this agent carried <key>; PM_BDC is its length.
# The agent's run is the one bound to its id at SubagentStart with the mark
# `d` (delivered) in start-bound; the files of that run are in start-briefed.
# A run that was prepared and never delivered counts for nothing. No process.
_pm_brief_started() {
  PM_BDC=""
  [ -n "$2" ] && [ -f "$1/start-bound" ] && [ -f "$1/start-briefed" ] || return 1
  _pm_sr=""
  while read -r _pm_s1 _pm_s2 _pm_s3 _pm_s4 _pm_s5 || [ -n "$_pm_s1" ]; do
    if [ "$_pm_s2" = "$2" ]; then
      [ "$_pm_s4" = "d" ] && _pm_sr=$_pm_s1
      break
    fi
  done 2>/dev/null < "$1/start-bound"
  [ -n "$_pm_sr" ] || return 1
  while read -r _pm_s1 _pm_s2 _pm_s3 _pm_s4 _pm_s5 || [ -n "$_pm_s1" ]; do
    if [ "$_pm_s1" = "$_pm_sr" ] && [ "$_pm_s4" = "$3" ]; then PM_BDC=$_pm_s3; return 0; fi
  done 2>/dev/null < "$1/start-briefed"
  return 1
}

# _pm_brief_index_state <absolute file> <root> — sets PM_BIS: absent (this
# machine holds no compiled index for <root>), stale (the file changed after
# the index was built; never said inside a linked worktree, whose files are
# all newer) or fresh. Sets PM_BX as _pm_brief_at does.
_pm_brief_index_state() {
  PM_BIS=absent
  _pm_brief_at "$2" || return 0
  PM_BIS=fresh
  [ "${PM_BWT:-}" = "1" ] && return 0
  [ "$1" -nt "$PM_BX/index" ] && PM_BIS=stale
  return 0
}

# _pm_learn_quick <artifact> <json line> <physical root> <hooks folder> —
# _pm_learn_append for a caller that knows the physical root and the machine
# home already (_pm_brief_root): reads the learn-path cache there and appends.
# Two forks at most (a tab, a missing folder); status 1 on a cache miss, and
# the caller then uses _pm_learn_append, which asks the CLI once per root.
_pm_learn_quick() {
  [ -f "$4/learn-paths" ] || return 1
  [ -L "$4/learn-paths" ] && return 1
  _pm_lqt=$(printf '\t')
  _pm_lqk="$3$_pm_lqt${PARADIGM_LEARNING_HOME:-}$_pm_lqt$1$_pm_lqt"
  while IFS= read -r _pm_lql || [ -n "$_pm_lql" ]; do
    case $_pm_lql in
      "$_pm_lqk"?*)
        _pm_lqf=${_pm_lql#"$_pm_lqk"}
        # Believed only when it is a file the CLI's resolver produces for this artifact (_pm_learn_ok).
        _pm_learn_ok "$_pm_lqf" "$3" "$1" || return 1
        [ -d "${_pm_lqf%/*}" ] || mkdir -p "${_pm_lqf%/*}" 2>/dev/null
        printf '%s\n' "$2" 2>/dev/null >> "$_pm_lqf"
        return 0
        ;;
    esac
  done < "$4/learn-paths"
  return 1
}

# The shell channel: a source file written by a Bash command (a heredoc, sed -i, a
# script) never passes the Write/Edit hook, so it is noticed after the fact.
#   PreToolUse Bash  (paradigm-precommit.sh)  _pm_bash_capture, once per
#       session or subagent, BEFORE its first command runs: the baseline.
#   PostToolUse Bash (paradigm-team-gate.sh)  _pm_bash_detect, on every call
#       until the push is spent: one `git status`, compared with the baseline.
# Outside a git repository neither does anything.
#
# State, in the session's machine-home folder (swept after 7 days untouched):
#   [<agent_id>.]bash-baseline
#       #dir <directory git was run in>   (one line per directory seen)
#       #map <A|S> <path>   how git's paths map to root-relative ones: A = the
#                           worktree sits below the root (prepend), S = the
#                           root sits below the repository top (strip)
#       #head <commit>      (the last line of this kind counts)
#       then every source file already modified or untracked at capture, and
#       every .purpose file already modified or untracked (root-relative, as
#       plain lines: the claims check reads them as "dirty before the run").
#       `#nogit` alone: not a git repository.
#   bash-seen               files the shell channel already reported, for the
#                           whole session (a parent does not re-report what
#                           its subagent's hook saw)
# Also known, so never reported: `touched` (written with
# Write/Edit, which has its own hook) and the files in the push marker.
#
# What counts as a source file here is narrower than in the edit hook, because
# commands leave files an editor never does: on top of that hook's rule (no
# .md/.yaml/.json/.txt/.purpose, nothing under docs/ or .paradigm/) and the
# test rule, it leaves out dot-files and dot-folders, node_modules/, dist/ and
# coverage/, files with no extension, and logs, locks, snapshots, maps,
# patches, data, images and archives.
#
# Limits: a file that was already modified before the baseline is not noticed
# when a command changes it again; a change made by another session or agent
# between two of this one's commands is attributed to this one; of commits,
# only a single new commit on top of the baseline's HEAD is read.

# _pm_bash_dir <cwd> — sets PM_GDIR, the directory git runs in: <cwd> when it
# is inside the project root (a linked worktree under the root is its own
# checkout), else the root.
_pm_bash_dir() {
  PM_GDIR=$PM_ROOT
  [ -n "$1" ] && [ "$1" != "$PM_ROOT" ] && [ -d "$1" ] && _pm_rel "$1/_" >/dev/null 2>&1 && PM_GDIR=$1
  return 0
}

# _pm_bash_map — sets PM_MAPK / PM_MAPV (see #map above) for $PM_GDIR. 1 = not git.
_pm_bash_map() {
  PM_MAPK=A
  PM_MAPV=""
  _pm_gp=$(git -C "$PM_GDIR" rev-parse --show-prefix 2>/dev/null) || return 1
  _pm_rg=""
  if [ "$PM_GDIR" != "$PM_ROOT" ]; then
    _pm_rg=$(_pm_rel "$PM_GDIR/_") || return 1
    _pm_rg=${_pm_rg%_}
  fi
  case "$_pm_rg" in
    *"$_pm_gp") PM_MAPV=${_pm_rg%"$_pm_gp"} ;;
    *) case "$_pm_gp" in
         *"$_pm_rg") PM_MAPK=S; PM_MAPV=${_pm_gp%"$_pm_rg"} ;;
         *) return 1 ;;
       esac ;;
  esac
  return 0
}

# _pm_bash_scan [plain] — reads `git status --porcelain=v2 --branch` (or, with
# `plain`, one git path per line) on stdin and prints:
#   H <commit>   HEAD, from the status header
#   M <A|S> <path> / O <commit> / D   the baseline's map and head; D when
#                $PM_GDIR is not one of its #dir lines (nothing else follows)
#   N <path>     each source file (root-relative) that is modified or
#                untracked, exists in the listing as not deleted, and is in
#                none of $PM_BASE, $PM_SEEN, $PM_TOUCHED, $PM_MARK
#   P <path>     with $PM_PURP=1 only: each .purpose file modified or untracked
#                (the baseline's list; never a source file, so never N)
# Without $PM_BASE the map comes from $PM_MAPK / $PM_MAPV (capture). One awk.
_pm_bash_scan() {
  PM_PLAIN="${1:-}" PM_BASE="${PM_BASE:-}" PM_SEEN="${PM_SEEN:-}" PM_TOUCHED="${PM_TOUCHED:-}" PM_MARK="${PM_MARK:-}" \
  PM_GDIR="${PM_GDIR:-}" PM_MAPK="${PM_MAPK:-A}" PM_MAPV="${PM_MAPV:-}" PM_PURP="${PM_PURP:-}" awk '
function load(f,   l) {
  if (f == "") return
  while ((getline l < f) > 0) if (l != "" && substr(l, 1, 1) != "#") known[l] = 1
  close(f)
}
function src(p,   n, i, b, e, parts) {
  n = split(p, parts, "/")
  for (i = 1; i <= n; i++) {
    b = parts[i]
    if (substr(b, 1, 1) == ".") return 0
    if (i < n && (b == "docs" || b == "node_modules" || b == "dist" || b == "coverage" || b == "test" || b == "tests" || b == "__tests__")) return 0
  }
  if (b ~ /\.(test|spec)\./ || b !~ /\./) return 0
  e = tolower(b)
  sub(/^.*\./, "", e)
  if (e ~ /^(md|markdown|yaml|yml|json|txt|purpose|log|lock|snap|map|tmp|bak|orig|rej|patch|diff|csv|tsv|png|jpg|jpeg|gif|svg|ico|pdf|zip|gz|tgz|out|pid|db|sqlite)$/) return 0
  return 1
}
function strip(s, n,   i) { for (i = 0; i < n; i++) sub(/^[^ ]* /, "", s); return s }
BEGIN {
  plain = ENVIRON["PM_PLAIN"]; base = ENVIRON["PM_BASE"]; gdir = ENVIRON["PM_GDIR"]; purp = ENVIRON["PM_PURP"]
  mapk = ENVIRON["PM_MAPK"]; mapv = ENVIRON["PM_MAPV"]
  if (base != "") {
    while ((getline l < base) > 0) {
      if (l ~ /^#dir /) { if (substr(l, 6) == gdir) dirok = 1 }
      else if (l ~ /^#map /) { mapk = substr(l, 6, 1); mapv = substr(l, 8) }
      else if (l ~ /^#head /) head = substr(l, 7)
      else if (l != "" && substr(l, 1, 1) != "#") known[l] = 1
    }
    close(base)
    print "M " mapk " " mapv
    print "O " head
    if (!dirok) { print "D"; skip = 1 }
  }
  load(ENVIRON["PM_SEEN"]); load(ENVIRON["PM_TOUCHED"]); load(ENVIRON["PM_MARK"])
}
skip { next }
{ p = "" }
plain != "" { p = $0 }
plain == "" && /^# branch\.oid / { print "H " $3; next }
plain == "" && /^1 / { if ($2 !~ /D/) p = strip($0, 8) }
plain == "" && /^2 / { if ($2 !~ /D/) { p = strip($0, 9); sub(/\t.*$/, "", p) } }
plain == "" && /^u / { p = strip($0, 10) }
plain == "" && /^\? / { p = substr($0, 3) }
p == "" || substr(p, 1, 1) == "\"" { next }
{
  if (mapk == "A") p = mapv p
  else if (mapv != "") { if (index(p, mapv) != 1) next; p = substr(p, length(mapv) + 1) }
  if (purp == "1" && p ~ /\.purpose$/) {
    # .purpose is not source for the shell channel: the baseline lists it on its own (P)
    if (!(p in pseen)) { pseen[p] = 1; print "P " p }
    next
  }
  if ((p in known) || !src(p)) next
  known[p] = 1
  print "N " p
}' 2>/dev/null
}

# _pm_bash_status — `git status` for the shell channel, in $PM_GDIR. It takes
# no lock (a status in a hook must not make a concurrent git command fail),
# lists every untracked file, not just its folder, and prints paths from the
# top of the checkout (porcelain v2 follows status.relativePaths otherwise).
_pm_bash_status() {
  # core.quotePath=false: a non-ASCII name comes out as itself, not quoted (9.0.2, D6), as the claims reader reads it
  git --no-optional-locks -c core.quotePath=false -c status.relativePaths=false -C "$PM_GDIR" status --porcelain=v2 --branch --untracked-files=all 2>/dev/null
}

# _pm_bash_files <agent_id> — sets the state paths for this session or
# subagent, in the session's machine-home folder. Status 1 (all empty) with no
# machine home.
_pm_bash_files() {
  PM_BASE=""; PM_SEEN=""; PM_TOUCHED=""; PM_MARK=""
  [ -n "${PM_ST:-}" ] || _pm_state_dir || return 1
  _pm_bs="$PM_ST/$PM_SID"
  PM_BASE="$_pm_bs/${1:+$1.}bash-baseline"
  PM_SEEN="$_pm_bs/bash-seen"
  PM_TOUCHED="$_pm_bs/touched"
  PM_MARK="$_pm_bs/${1:+$1.}ledger-pushed"
  return 0
}

# _pm_bash_capture <agent_id> <cwd> — writes the baseline unless it exists
# (noclobber: of two hooks running side by side one writes it). Needs PM_ROOT
# and PM_SID. Two git calls, once per session or subagent.
_pm_bash_capture() {
  [ -n "$PM_SID" ] && [ -n "$PM_ROOT" ] || return 1
  _pm_bash_files "$1" || return 1
  [ -f "$PM_BASE" ] && return 0
  _pm_state_mk || return 1
  _pm_bash_dir "$2"
  if ! _pm_bash_map; then
    ( set -C; printf '#nogit\n' > "$PM_BASE" ) 2>/dev/null
    return 1
  fi
  _pm_bc=$(_pm_bash_status | PM_BASE="" PM_SEEN="" PM_TOUCHED="" PM_MARK="" PM_PURP=1 _pm_bash_scan)
  case "$_pm_bc" in 'H '*) ;; *) return 1 ;; esac
  _pm_bh=$(printf '%s\n' "$_pm_bc" | sed -n '1s/^H //p')
  # Source files, then the .purpose files already dirty or untracked: both as
  # ordinary root-relative lines, so a later run can tell a .purpose dirty
  # before it from one it changed.
  ( set -C
    { printf '#dir %s\n#map %s %s\n#head %s\n' "$PM_GDIR" "$PM_MAPK" "$PM_MAPV" "$_pm_bh"
      printf '%s\n' "$_pm_bc" | sed -n 's/^[NP] //p'
    } > "$PM_BASE" ) 2>/dev/null
  return 0
}

# _pm_bash_read <scan output> — splits it with builtins: _pm_bh (H), _pm_boh
# (O), _pm_bm (M), _pm_bd (1 on D) and _pm_bn, the N paths, one per line.
_pm_bash_read() {
  _pm_bh=""; _pm_boh=""; _pm_bm=""; _pm_bd=""; _pm_bn=""
  while IFS= read -r _pm_bl; do
    case "$_pm_bl" in
      'N '*) _pm_bn="$_pm_bn${_pm_bn:+
}${_pm_bl#N }" ;;
      'H '*) _pm_bh=${_pm_bl#H } ;;
      'O '*) _pm_boh=${_pm_bl#O } ;;
      'M '*) _pm_bm=${_pm_bl#M } ;;
      D) _pm_bd=1 ;;
    esac
  done <<_PM_EOF_
$1
_PM_EOF_
}

# _pm_bash_detect <agent_id> <cwd> — 0 when a source file appeared since the
# baseline: PM_BASH_FILE is the first one (git's order: tracked changes, then
# untracked, each by path; then files of a new commit) and PM_BASH_OTHERS the
# number of others. Every file found is added to <session>.bash-seen. With no
# baseline yet (the PreToolUse hook did not run: an older install) it captures
# one now and returns 1, so that session's first command is not judged.
_pm_bash_detect() {
  PM_BASH_FILE=""
  PM_BASH_OTHERS=0
  [ -n "$PM_SID" ] && [ -n "$PM_ROOT" ] || return 1
  _pm_bash_files "$1" || return 1
  if [ ! -f "$PM_BASE" ]; then
    _pm_bash_capture "$1" "$2"
    return 1
  fi
  IFS= read -r _pm_b1 2>/dev/null < "$PM_BASE"
  [ "$_pm_b1" = "#nogit" ] && return 1
  _pm_bash_dir "$2"
  _pm_bash_read "$(_pm_bash_status | _pm_bash_scan)"
  if [ "$_pm_bd" = "1" ]; then
    # A directory not seen before. Same checkout as the baseline: note it
    # and read again. Another checkout (a worktree): start a new baseline.
    if _pm_bash_map && [ "$PM_MAPK $PM_MAPV" = "$_pm_bm" ]; then
      printf '#dir %s\n' "$PM_GDIR" 2>/dev/null >> "$PM_BASE"
      _pm_bash_read "$(_pm_bash_status | _pm_bash_scan)"
    else
      rm -f "$PM_BASE" 2>/dev/null
      _pm_bash_capture "$1" "$2"
      return 1
    fi
  fi
  [ -n "$_pm_bh" ] || return 1
  if [ "$_pm_bh" != "$_pm_boh" ]; then
    # HEAD moved. One new commit on top of the old HEAD is this session's
    # commit: its files count. Anything else (a checkout, a pull) does not.
    case "$_pm_boh$_pm_bh" in
      *[!0-9a-f]*) ;;
      *)
        if [ "$(git -C "$PM_GDIR" rev-parse -q --verify "$_pm_bh^" 2>/dev/null)" = "$_pm_boh" ]; then
          _pm_bc=$(git -C "$PM_GDIR" diff-tree --no-commit-id --name-only -r --diff-filter=d "$_pm_bh" 2>/dev/null | _pm_bash_scan plain | sed -n 's/^N //p')
          [ -n "$_pm_bc" ] && _pm_bn="$_pm_bn${_pm_bn:+
}$_pm_bc"
        fi
        ;;
    esac
    printf '#head %s\n' "$_pm_bh" 2>/dev/null >> "$PM_BASE"
  fi
  [ -n "$_pm_bn" ] || return 1
  printf '%s\n' "$_pm_bn" 2>/dev/null >> "$PM_SEEN"
  while IFS= read -r _pm_bf; do
    [ -n "$_pm_bf" ] || continue
    if [ -z "$PM_BASH_FILE" ]; then PM_BASH_FILE=$_pm_bf; else PM_BASH_OTHERS=$(( PM_BASH_OTHERS + 1 )); fi
  done <<_PM_EOF_
$_pm_bn
_PM_EOF_
  [ -n "$PM_BASH_FILE" ]
}

# _pm_session_started — writes `started` in the session's machine-home folder
# once per session (SessionStart, else the first hook that has a session id).
# Its mtime is the session's start: without a ledger, the Stop hook judges
# files changed since. Nothing with no machine home.
_pm_session_started() {
  _pm_session_file started || return 0
  [ -f "$PM_SF" ] && return 0
  _pm_state_mk || return 0
  ( : > "$PM_SF" ) 2>/dev/null
  return 0
}

# --- Scoped learning: where a hook appends a learning row (S2) ---
#
# _pm_learn_path <artifact> [<root>] — prints the absolute file a row of
# <artifact> (overrides, team-funnel, compliance-history, hook-timings, ...)
# goes to, as `paradigm internal learn-path` resolves it: machine stores in
# the OS state dir, user stores in the user home, repo stores in .paradigm.
# Status 1 (and nothing printed) when the root is not a Paradigm project, the
# CLI cannot be found, or it refuses: the hook then skips its write. Legacy
# repo logs are never written again.
# Cached in <machine home>/hooks/learn-paths, one line per artifact:
#   <physical root> TAB <$PARADIGM_LEARNING_HOME> TAB <artifact> TAB <path>
# A line whose root differs (the repo moved) is a miss and is dropped on the
# next write. With no machine home recorded the CLI is asked every time and
# nothing is cached.
#
# The cache names where hooks append and trim, so a line is believed only when
# _pm_learn_ok accepts its path. A line that is not accepted is a miss: the
# CLI is asked and the line replaced. A cache file that is a symbolic link is
# neither read nor written.

# _pm_learn_tail <artifact> — sets PM_LT to the path tail the CLI's resolver
# gives <artifact>: its `rel` in ARTIFACTS (paradigm-mcp utils/learning-stores.ts;
# a test holds this list equal to it). Status 1 for an artifact a hook never
# appends to (the folder-shaped stores, and names not in the registry).
_pm_learn_tail() {
  case "$1" in
    overrides|classroom-certifications|classroom-exercises|notebook-refs|verdicts|provisional-mined|nominations|debates|promotion-decisions|estimate-actuals|hook-timings|settlement-liveness|postflight-liveness|team-funnel|compliance-history|agent-runs|note-use|flags|note-deliveries|upkeep-queue)
      PM_LT="events/$1.jsonl" ;;
    *) PM_LT=""; return 1 ;;
  esac
  return 0
}

# _pm_learn_ok <path, forward slashes> <physical project root> <artifact> —
# status 0 when a path taken from the learn-path cache is one the CLI's
# resolver (pathFor) can produce for <artifact>. Compared as written (no `.`
# or `..` segment is allowed, so there is nothing to resolve), and neither the
# file nor its folder may be a symbolic link. Accepted, for the tail T that
# _pm_learn_tail gives the artifact (N10: it used to be any file under
# ~/.paradigm/):
#   $PARADIGM_LEARNING_HOME/projects/<one folder>/T    (user home, per repo)
#   $PARADIGM_LEARNING_HOME/machine/<one folder>/T     (machine home)
#   and, only when $PARADIGM_LEARNING_HOME is not set:
#   $HOME/.paradigm/projects/<one folder>/T            (user home, per repo)
#   <OS state folder>/<one folder>/T                   (machine home), where
#   the OS state folder is one machineStateDir can produce:
#     $HOME/Library/Application Support/paradigm/state
#     $XDG_STATE_HOME/paradigm   (absolute values only)
#     $HOME/.local/state/paradigm
#     $LOCALAPPDATA/paradigm/state
#     $HOME/AppData/Local/paradigm/state
#   <project root>/.paradigm/T                         a repo-home store, and
#       then no segment from .paradigm down may be a symbolic link
# No process.
_pm_learn_under() { # <canonical path> <base> — 0 when <path> is <base>/<one folder>/$PM_LT
  _pm_canon "$2"
  _pm_lu=$PM_CV
  case "$1" in "$_pm_lu"/?*/"$PM_LT") ;; *) return 1 ;; esac
  _pm_lu=${1#"$_pm_lu"/}
  _pm_lu=${_pm_lu%/"$PM_LT"}
  case "$_pm_lu" in ''|*/*) return 1 ;; esac
  return 0
}
_pm_learn_ok() {
  case "$1" in
    *//*|*/./*|*/../*|*/.|*/..|*/) return 1 ;;
    /*|[A-Za-z]:/*) ;;
    *) return 1 ;;
  esac
  _pm_learn_tail "${3:-}" || return 1
  [ -L "$1" ] && return 1
  [ -L "${1%/*}" ] && return 1
  # The path, the root and every home are compared in the canonical form (_pm_canon): under Git Bash the CLI
  # answers C:/x while $HOME and `pwd -P` are /c/x. The file tests below use the paths as they were given.
  _pm_canon "$1"
  _pm_okp=$PM_CV
  _pm_canon "$2"
  _pm_okq=$PM_CV
  # a machine-kept log (its rows carry session ids and timings) is never under the project root, whatever a config says
  case "${3:-}" in
    hook-timings|settlement-liveness|postflight-liveness|team-funnel|compliance-history|agent-runs|note-deliveries)
      [ -n "$2" ] && case "$_pm_okp" in "$_pm_okq"/*) return 1 ;; esac ;;
  esac
  # a repo-home store: exactly the artifact's file, and every segment below the root is looked at
  case "$_pm_okp" in
    "$_pm_okq/.paradigm"/?*)
      [ -n "$2" ] || return 1
      [ "$_pm_okp" = "$_pm_okq/.paradigm/$PM_LT" ] || return 1
      _pm_okw="$2/.paradigm"
      [ -L "$_pm_okw" ] && return 1
      _pm_okr=$PM_LT
      while :; do
        case "$_pm_okr" in
          */*) _pm_okw="$_pm_okw/${_pm_okr%%/*}"; _pm_okr=${_pm_okr#*/} ;;
          *) _pm_okw="$_pm_okw/$_pm_okr"; _pm_okr="" ;;
        esac
        [ -L "$_pm_okw" ] && return 1
        [ -n "$_pm_okr" ] || break
      done
      return 0
      ;;
  esac
  # anything else under the project is not a place a store lives
  case "$_pm_okp" in "$_pm_okq"/*) return 1 ;; esac
  if [ -n "${PARADIGM_LEARNING_HOME:-}" ]; then
    # a learning home inside a project is not a home: nothing is appended under it
    _pm_home_in_project && return 1
    _pm_unslash "$PARADIGM_LEARNING_HOME"
    _pm_okl=${PM_UV%/}
    case "$_pm_okl" in /*|[A-Za-z]:/*) ;; *) return 1 ;; esac
    _pm_learn_under "$_pm_okp" "$_pm_okl/projects" && return 0
    _pm_learn_under "$_pm_okp" "$_pm_okl/machine" && return 0
    return 1
  fi
  _pm_unslash "${HOME:-}"
  _pm_okh=${PM_UV%/}
  if [ -n "$_pm_okh" ]; then
    _pm_learn_under "$_pm_okp" "$_pm_okh/.paradigm/projects" && return 0
    _pm_learn_under "$_pm_okp" "$_pm_okh/Library/Application Support/paradigm/state" && return 0
    _pm_learn_under "$_pm_okp" "$_pm_okh/.local/state/paradigm" && return 0
    _pm_learn_under "$_pm_okp" "$_pm_okh/AppData/Local/paradigm/state" && return 0
  fi
  case "${XDG_STATE_HOME:-}" in /*) _pm_learn_under "$_pm_okp" "${XDG_STATE_HOME%/}/paradigm" && return 0 ;; esac
  if [ -n "${LOCALAPPDATA:-}" ]; then
    _pm_unslash "$LOCALAPPDATA"
    _pm_learn_under "$_pm_okp" "${PM_UV%/}/paradigm/state" && return 0
  fi
  return 1
}

_pm_learn_path() {
  _pm_la=$1
  _pm_lr0=${2:-${PM_ROOT:-${CLAUDE_PROJECT_DIR:-$PWD}}}
  _pm_lr0=$(_pm_slashes "$_pm_lr0")
  _pm_lr=$(CDPATH= cd -P -- "$_pm_lr0" 2>/dev/null && pwd -P) || return 1
  _pm_is_project "$_pm_lr" || return 1
  _pm_tab=$(printf '\t')
  _pm_lk="$_pm_lr$_pm_tab${PARADIGM_LEARNING_HOME:-}$_pm_tab"
  # The cache is in the machine home: by the root as the hook knows it, else by its physical form.
  _pm_lc=""
  if _pm_state_read "${_pm_lr0%/}" || _pm_state_read "$_pm_lr"; then
    [ -L "$PM_MH/hooks" ] || _pm_lc="$PM_MH/hooks/learn-paths"
  fi
  [ -n "$_pm_lc" ] && [ -L "$_pm_lc" ] && _pm_lc=""
  if [ -n "$_pm_lc" ] && [ -f "$_pm_lc" ]; then
    while IFS= read -r _pm_ll || [ -n "$_pm_ll" ]; do
      case $_pm_ll in
        "$_pm_lk$_pm_la$_pm_tab"?*)
          # believed only when the resolver could have produced it; any other line is a miss and is replaced below
          if _pm_learn_ok "${_pm_ll#"$_pm_lk$_pm_la$_pm_tab"}" "$_pm_lr" "$_pm_la"; then
            printf '%s\n' "${_pm_ll#"$_pm_lk$_pm_la$_pm_tab"}"
            return 0
          fi
          break
          ;;
      esac
    done < "$_pm_lc"
  fi
  _pm_resolve_paradigm "$_pm_lr" || return 1
  _pm_lp=$($PARADIGM_BIN internal learn-path "$_pm_la" --root "$_pm_lr" 2>/dev/null) || return 1
  _pm_lp=$(_pm_slashes "$(printf '%s\n' "$_pm_lp" | sed -n 1p)")
  case $_pm_lp in /*|[A-Za-z]:/*) ;; *) return 1 ;; esac
  # An answer _pm_learn_ok rejects is not used (H1): a path through a symbolic
  # link, a machine-kept log under the project, or anywhere the resolver could
  # not have meant. The caller skips its write.
  _pm_learn_ok "$_pm_lp" "$_pm_lr" "$_pm_la" || return 1
  if [ -n "$_pm_lc" ]; then
    ( umask 077; mkdir -p "${_pm_lc%/*}" ) 2>/dev/null
    # keep this root's lines only (a moved repo's stale lines go) and drop any
    # line for this artifact (one that was not believed), then add ours
    if [ -f "$_pm_lc" ]; then
      rm -f "$_pm_lc.$$" 2>/dev/null
      ( set -C
        { while IFS= read -r _pm_ll || [ -n "$_pm_ll" ]; do
            case $_pm_ll in
              "$_pm_lk$_pm_la$_pm_tab"*) ;;
              "$_pm_lk"*) printf '%s\n' "$_pm_ll" ;;
            esac
          done < "$_pm_lc"; } > "$_pm_lc.$$" ) 2>/dev/null && mv -f "$_pm_lc.$$" "$_pm_lc" 2>/dev/null
    fi
    printf '%s%s%s%s\n' "$_pm_lk" "$_pm_la" "$_pm_tab" "$_pm_lp" 2>/dev/null >> "$_pm_lc"
  fi
  printf '%s\n' "$_pm_lp"
}

# _pm_learn_skip <artifact> [<root>] — counts a hook write skipped because
# learn-path could not resolve (one line per skip in the machine home's
# hooks/learn-path-skips, last 500 kept), so `paradigm doctor` can tell lost
# data from no data. Silent; never fails; nothing with no machine home.
_pm_learn_skip() {
  _pm_ksr=${2:-${PM_ROOT:-${CLAUDE_PROJECT_DIR:-$PWD}}}
  _pm_ksr=$(_pm_slashes "$_pm_ksr")
  _pm_is_project "$_pm_ksr" || return 0
  _pm_state_read "${_pm_ksr%/}" || return 0
  [ -d "$PM_MH/hooks" ] || ( umask 077; mkdir -p "$PM_MH/hooks" ) 2>/dev/null || return 0
  [ -L "$PM_MH/hooks" ] && return 0
  _pm_ksf="$PM_MH/hooks/learn-path-skips"
  [ -L "$_pm_ksf" ] && return 0
  printf '%s\t%s\n' "$(date -u +%Y-%m-%dT%H:%M:%SZ 2>/dev/null)" "$1" 2>/dev/null >> "$_pm_ksf"
  rm -f "$_pm_ksf.$$" 2>/dev/null
  { ( set -C; tail -n 500 "$_pm_ksf" > "$_pm_ksf.$$" ) && mv -f "$_pm_ksf.$$" "$_pm_ksf"; } 2>/dev/null || rm -f "$_pm_ksf.$$" 2>/dev/null
  return 0
}

# _pm_learn_append <artifact> <json line> [<root>] — appends one row where
# _pm_learn_path says (creating its folder). Status 1 when it cannot resolve
# (the skip is counted by _pm_learn_skip).
_pm_learn_append() {
  _pm_lf=$(_pm_learn_path "$1" "${3:-}") || { _pm_learn_skip "$1" "${3:-}"; return 1; }
  # _pm_learn_path answered only what _pm_learn_ok accepts (every segment of a
  # repo-home path looked at); the folder and the file are looked at once more here.
  [ -L "${_pm_lf%/*}" ] && return 1
  [ -d "${_pm_lf%/*}" ] || mkdir -p "${_pm_lf%/*}" 2>/dev/null
  [ -L "${_pm_lf%/*}" ] && return 1
  [ -L "$_pm_lf" ] && return 1
  printf '%s\n' "$2" 2>/dev/null >> "$_pm_lf"
}

# --- Marker files in ./.paradigm (the workspace) ---
#
# The only two helpers a hook may use to remove or make a file under the
# project's .paradigm (hooks-shell-write-lint.test.ts allows no other). Both
# look at each segment: nothing when .paradigm is a symbolic link or is not a
# folder; names are single segments. Run from the project root. No process
# beyond rm.
# _pm_rm_markers <name>... — remove ./.paradigm/<name> (a link there is
# unlinked itself; rm never follows it).
_pm_rm_markers() {
  [ -L .paradigm ] && return 0
  [ -d .paradigm ] || return 0
  for _pm_rmn in "$@"; do
    case "$_pm_rmn" in ''|*/*|.|..) continue ;; esac
    rm -f ".paradigm/$_pm_rmn" 2>/dev/null
  done
  return 0
}
# _pm_touch_marker <name> — make ./.paradigm/<name> when it is not there;
# nothing when .paradigm or the name is a symbolic link.
_pm_touch_marker() {
  [ -L .paradigm ] && return 0
  [ -d .paradigm ] || return 0
  case "$1" in ''|*/*|.|..) return 0 ;; esac
  [ -L ".paradigm/$1" ] && return 0
  [ -e ".paradigm/$1" ] && return 0
  ( : >> ".paradigm/$1" ) 2>/dev/null
  return 0
}

# --- Agent returns: the roster test, receipt ingest, lines for the coordinator (9.0) ---
#
# _pm_bash_stamp <session folder> <tool_use_id> — the start of one Bash command of the MAIN thread
# (9.0.2, B): the stamp bash-begin.<tool_use_id>, which the command's PostToolUse hook reads and removes
# (claude-code-team-gate.sh _gate_main_shell). A stamp whose PostToolUse never comes is swept here:
# one find removes the stamps older than 60 minutes. No usable id (not one safe token), no stamp.
_pm_bash_stamp() {
  case "$2" in ''|*[!A-Za-z0-9_-]*) return 0 ;; esac
  [ "${#2}" -le 80 ] || return 0
  [ -d "$1" ] && [ ! -L "$1" ] || return 0
  find "$1" -maxdepth 1 -name 'bash-begin.*' -mmin +60 -exec rm -f {} + 2>/dev/null
  [ -L "$1/bash-begin.$2" ] || ( : > "$1/bash-begin.$2" ) 2>/dev/null
  return 0
}

# _pm_is_roster_agent <type> <root> — a team agent: a `paradigm:*` plugin
# agent, a project agent (<root>/.claude/agents) or a user-global one
# (~/.claude/agents, e.g. atelier-mika), by file name <type>.md or a `name:`
# frontmatter value (matched as a fixed string: `.` in a name is literal).
# <type> must already be reduced to [A-Za-z0-9:._-]. A `paradigm:*` type
# costs no process.
_pm_agent_defined() { # <dir> <type>
  [ -d "$1" ] || return 1
  [ -f "$1/$2.md" ] && return 0
  sed -n 's/^name:[[:space:]]*//p' "$1"/*.md 2>/dev/null | tr -d "\"'\r" | sed 's/[[:space:]]*$//' | grep -qxF -- "$2"
}
_pm_is_roster_agent() {
  case "$1" in
    paradigm:?*) return 0 ;;
    ''|.*|*:*) return 1 ;;
  esac
  _pm_agent_defined "$2/.claude/agents" "$1" && return 0
  [ -n "${HOME:-}" ] && _pm_agent_defined "$HOME/.claude/agents" "$1" && return 0
  return 1
}

# _pm_receipt_state <agent_id> — sets PM_RS to the state receipt ingest left
# for this agent run (parsed | unparsed | none | unread), PM_RS_CREDIT to
# `credit` or `hold` (a parsed receipt carrying a blocker holds the credit) and
# PM_RS_WHY to why a return was not asked or credited (`no-work`: the run made
# no tool call; `open-blocker`: the session has an unresolved blocker and this
# return had no receipt; else empty),
# read from the session's machine-home folder (<agent_id>.receipt), whose one
# line is `<state> <run> <asked> <credit> <why>`, with builtins.
# Status 1 (PM_RS empty) when there is none: no stop event was ingested.
# Needs PM_ROOT; PM_SID may be empty (the folder is then `nosid`).
_pm_receipt_state() {
  PM_RS=""
  PM_RS_CREDIT=""
  PM_RS_WHY=""
  [ -n "$1" ] && [ -n "$PM_ROOT" ] || return 1
  _pm_state_dir || return 1
  _pm_rsf="$PM_ST/${PM_SID:-nosid}/$1.receipt"
  [ -f "$_pm_rsf" ] || return 1
  read -r PM_RS _pm_rsrun _pm_rsasked PM_RS_CREDIT _pm_rswhy _pm_rsx 2>/dev/null < "$_pm_rsf"
  case "$_pm_rswhy" in no-work|open-blocker|claim-failed|brief-wrong) PM_RS_WHY=$_pm_rswhy ;; esac
  # `incomplete`: a receipt with no item line read with a status (9.0): not parsed, no credit.
  case "$PM_RS" in parsed|incomplete|unparsed|none|unread) return 0 ;; esac
  PM_RS=""
  return 1
}

# _pm_open_blockers — status 0 while this session has an unresolved blocker
# from a Paradigm agent: receipt ingest keeps one line each in
# the session's machine-home folder (`blockers`) and removes the file when the
# last is resolved. One file test. Needs PM_ROOT.
_pm_open_blockers() {
  [ -n "$PM_ROOT" ] && _pm_state_dir && [ -s "$PM_ST/${PM_SID:-nosid}/blockers" ]
}

# _pm_receipt_ingest <event> <hook stdin json> — hands the payload to
# `paradigm internal receipt-ingest` (event: subagent-stop | handback |
# post-agent) and waits for it at most PARADIGM_RECEIPT_INGEST_S seconds
# (default 6), then stops it. Sets PM_RI_OUT to line 1 of its stdout (the
# SubagentStop block; `receipt-state <state> <credit|hold>` for post-agent;
# or empty). Status 0 when the CLI ran and exited 0; 1 when
# it cannot be found, failed or was stopped: the caller records `unread`.
# The payload travels in a file in the session's machine-home folder, and so
# does the CLI's answer; both are removed before this returns. Never under
# the workspace: between the hook writing the payload and the CLI reading
# it, and between the CLI answering and the hook printing line 1, a process
# with write access to the workspace could swap either file. With no machine
# home known the status is 1 (`unread`): nothing is ingested from the
# workspace. The CLI's stdin is /dev/null so a hook pipe is never held open.
# Needs PM_ROOT (and PM_SID, else `nosid`).
_pm_receipt_ingest() {
  PM_RI_OUT=""
  [ -n "$PM_ROOT" ] || return 1
  _pm_resolve_paradigm "$PM_ROOT" || return 1
  # the session of the payload names the folder (a caller may not have read it yet)
  [ -n "${PM_SID:-}" ] || _pm_session_id "$2"
  _pm_state_mk || return 1
  _pm_rid="$PM_ST/${PM_SID:-nosid}"
  _pm_rin="$_pm_rid/receipt-in.$$"
  PM_RI_TMP="$_pm_rid/receipt-out.$$"
  rm -f "$_pm_rin" "$PM_RI_TMP" 2>/dev/null
  ( umask 077; set -C; printf '%s' "$2" > "$_pm_rin" ) 2>/dev/null || return 1
  ( umask 077; set -C; : > "$PM_RI_TMP" ) 2>/dev/null || { rm -f "$_pm_rin" 2>/dev/null; return 1; }
  set -- internal receipt-ingest --event "$1" --root "$PM_ROOT" --input "$_pm_rin"
  # node itself is the background job for the project copy, so stopping the
  # job stops the CLI and not just a subshell around it.
  if [ "$PARADIGM_BIN" = "_pm_paradigm_local" ]; then
    node "$_PM_LOCAL_PARADIGM" "$@" </dev/null 2>/dev/null >"$PM_RI_TMP" &
  else
    $PARADIGM_BIN "$@" </dev/null 2>/dev/null >"$PM_RI_TMP" &
  fi
  _pm_rpid=$!
  _pm_rlim=${PARADIGM_RECEIPT_INGEST_S:-6}
  case "$_pm_rlim" in ''|*[!0-9]*) _pm_rlim=6 ;; esac
  _pm_rt0=${SECONDS:-}
  case "$_pm_rt0" in ''|*[!0-9]*) _pm_rt0=$(date +%s 2>/dev/null); _pm_rclock=date ;; *) _pm_rclock=shell ;; esac
  _pm_rrc=124
  while :; do
    if ! kill -0 "$_pm_rpid" 2>/dev/null; then
      wait "$_pm_rpid" 2>/dev/null
      _pm_rrc=$?
      break
    fi
    if [ "$_pm_rclock" = shell ]; then _pm_rt=$SECONDS; else _pm_rt=$(date +%s 2>/dev/null); fi
    [ $(( ${_pm_rt:-0} - ${_pm_rt0:-0} )) -lt "$_pm_rlim" ] || break
    sleep 0.1 2>/dev/null || sleep 1
  done
  if [ "$_pm_rrc" = "124" ]; then
    kill "$_pm_rpid" 2>/dev/null
    wait "$_pm_rpid" 2>/dev/null
  elif [ "$_pm_rrc" = "0" ]; then
    IFS= read -r PM_RI_OUT 2>/dev/null < "$PM_RI_TMP"
    case "$PM_RI_OUT" in *"$(printf '\r')") PM_RI_OUT=${PM_RI_OUT%?} ;; esac
  fi
  rm -f "$_pm_rin" "$PM_RI_TMP" 2>/dev/null
  [ "$_pm_rrc" = "0" ]
}

# _pm_pending_deliver <hook stdin json> <EventName> — prints, once, the lines
# receipt ingest queued for the coordinator in the session's machine-home
# folder (`pending`: a blocker, a missing receipt, a failed claim, a request
# for a higher tier, a prepared brief, a start brief that expired unused) as one hook JSON object carrying
# additionalContext, and removes the file. Main thread only: inside a subagent
# (the input carries agent_id) it does nothing, so a line never lands in
# another agent's context. With nothing pending it costs no process. The file
# is claimed with one `mv`, so of two hooks running side by side exactly one
# prints.
# WHAT IS PRINTED (H5): only a line of one of the fixed shapes the CLI
# generates (receipt.ts, brief-start.ts, medium-map.ts and the stop hook's
# fallback), matched whole by _pm_pending_shape: fixed words around an agent
# type, a run id r-<8 hex>, a closed code and one bounded token. Any other
# line is dropped and counted, and the count is said in one fixed row. The
# file is in the machine home, and even so nothing in it is printed for what
# it says: this text goes out under a harness heading.
# Status 0 when something was printed.

# _pm_pending_token <text> — 0 when <text> is one token of at most 80
# characters from the set a target, an agent type or a file name may hold.
_pm_pending_token() {
  case "$1" in ''|*[!A-Za-z0-9#\$^!~@._:/+-]*) return 1 ;; esac
  [ "${#1}" -le 80 ]
}
# _pm_pending_run <text> — 0 for r-<8 hex>.
_pm_pending_run() {
  case "$1" in r-[0-9a-f][0-9a-f][0-9a-f][0-9a-f][0-9a-f][0-9a-f][0-9a-f][0-9a-f]) return 0 ;; esac
  return 1
}
# _pm_pending_code <text> — 0 for a code of the closed receipt list.
_pm_pending_code() {
  case "$1" in
    tool-missing|material-missing|cannot-observe|ledger-missing|ledger-wrong|note-wrong|wrong-agent|slow|check-unmeetable|needs-tier|other) return 0 ;;
  esac
  return 1
}
# _pm_pending_shape <line> — 0 when the line is, whole, one of the shapes.
# Builtins only. Every variable part is cut out and checked on its own; what
# is left must equal fixed words.
_pm_pending_shape() {
  _pm_hl=$1
  case "$_pm_hl" in
    'BLOCKER from '*' (r-'????????'): '*' '*'. The work is not done; its report has the detail.')
      _pm_h1=${_pm_hl#BLOCKER from }; _pm_ha=${_pm_h1%% *}
      _pm_h1=${_pm_h1#"$_pm_ha" (}; _pm_hr=${_pm_h1%%)*}
      _pm_h1=${_pm_h1#"$_pm_hr"): }; _pm_hc=${_pm_h1%% *}
      _pm_h1=${_pm_h1#"$_pm_hc" }; _pm_ht=${_pm_h1%". The work is not done; its report has the detail."}
      _pm_pending_token "$_pm_ha" && _pm_pending_run "$_pm_hr" && _pm_pending_code "$_pm_hc" && _pm_pending_token "$_pm_ht" || return 1
      [ "$_pm_hl" = "BLOCKER from $_pm_ha ($_pm_hr): $_pm_hc $_pm_ht. The work is not done; its report has the detail." ]
      return
      ;;
    'BRIEF-WRONG from '*' (r-'????????'): '*'. The brief or its items are for another task; the work is credited and nothing is held.')
      _pm_h1=${_pm_hl#BRIEF-WRONG from }; _pm_ha=${_pm_h1%% *}
      _pm_h1=${_pm_h1#"$_pm_ha" (}; _pm_hr=${_pm_h1%%)*}
      _pm_h1=${_pm_h1#"$_pm_hr"): }; _pm_ht=${_pm_h1%%. The brief or its items*}
      _pm_pending_token "$_pm_ha" && _pm_pending_run "$_pm_hr" && _pm_pending_token "$_pm_ht" || return 1
      [ "$_pm_hl" = "BRIEF-WRONG from $_pm_ha ($_pm_hr): $_pm_ht. The brief or its items are for another task; the work is credited and nothing is held." ]
      return
      ;;
    'WAITING-ON from '*' (r-'????????'): '*'. The work is done; a check waits on '*', which another agent is producing.')
      _pm_h1=${_pm_hl#WAITING-ON from }; _pm_ha=${_pm_h1%% *}
      _pm_h1=${_pm_h1#"$_pm_ha" (}; _pm_hr=${_pm_h1%%)*}
      _pm_h1=${_pm_h1#"$_pm_hr"): }; _pm_ht=${_pm_h1%%. The work is done*}
      _pm_pending_token "$_pm_ha" && _pm_pending_run "$_pm_hr" && _pm_pending_token "$_pm_ht" || return 1
      [ "$_pm_hl" = "WAITING-ON from $_pm_ha ($_pm_hr): $_pm_ht. The work is done; a check waits on $_pm_ht, which another agent is producing." ]
      return
      ;;
    'CLAIM FAILED from '*' (r-'????????'): item '*' says done and '*)
      _pm_h1=${_pm_hl#CLAIM FAILED from }; _pm_ha=${_pm_h1%% *}
      _pm_h1=${_pm_h1#"$_pm_ha" (}; _pm_hr=${_pm_h1%%)*}
      _pm_h1=${_pm_h1#"$_pm_hr"): item }; _pm_hi=${_pm_h1%% *}
      _pm_h1=${_pm_h1#"$_pm_hi" says done and }
      _pm_pending_token "$_pm_ha" && _pm_pending_run "$_pm_hr" || return 1
      case "$_pm_hi" in ''|*[!a-z0-9._-]*) return 1 ;; esac
      [ "${#_pm_hi}" -le 24 ] || return 1
      _pm_hw=""
      for _pm_hx in 'names a file that does not exist' 'names a file this run did not change' 'names a line the file does not have' 'names a check file with no tag for that obligation' 'names a command whose last run in this agent ended in an error' 'says no source file was changed, and this run wrote one' 'lists the files changed, and this run wrote one it left out'; do
        case "$_pm_h1" in "$_pm_hx"*) _pm_hw=$_pm_hx; break ;; esac
      done
      [ -n "$_pm_hw" ] || return 1
      _pm_h1=${_pm_h1#"$_pm_hw"}
      # an optional ` (<target>)`, then `.`
      case "$_pm_h1" in
        ' ('*').'*) _pm_ht=${_pm_h1# (}; _pm_ht=${_pm_ht%%)*}; _pm_pending_token "$_pm_ht" || return 1; _pm_h1=${_pm_h1#" ($_pm_ht)."} ;;
        '.'*) _pm_h1=${_pm_h1#.} ;;
        *) return 1 ;;
      esac
      # the closing sentence: fixed words, with the run id again in the waive command
      _pm_hv="paradigm receipt waive $_pm_hr --reason why"
      case "$_pm_h1" in
        " The delegation is not credited. Re-delegate, or: $_pm_hv") return 0 ;;
        " Not credited; Stop will not hold it (level none)."*|" Not credited; Stop will not hold it (level minimal)."*|" Not credited; Stop will not hold it (check is off)."*|" Not credited; Stop will not hold it (check is warn)."*)
          _pm_h1=${_pm_h1#*').'}
          case "$_pm_h1" in ''|" Re-delegate, or: $_pm_hv"|" Or: $_pm_hv") return 0 ;; esac
          ;;
      esac
      return 1
      ;;
    'Brief r-'????????' expired before the agent started; the agent gets briefs on first read.')
      # the team gate's line for a start brief that waited too long (GATE_STASH_EXPIRED)
      _pm_h1=${_pm_hl#Brief }; _pm_pending_run "${_pm_h1%% *}"
      return
      ;;
    'Brief r-'????????' prepared for '*' for '*'.')
      _pm_h1=${_pm_hl#Brief }; _pm_hr=${_pm_h1%% *}
      _pm_h1=${_pm_h1#"$_pm_hr" prepared for }; _pm_ha=${_pm_h1%% *}
      _pm_h1=${_pm_h1#"$_pm_ha" for }; _pm_h1=${_pm_h1%.}
      _pm_pending_run "$_pm_hr" && _pm_pending_token "$_pm_ha" || return 1
      case "$_pm_h1" in
        '1 file'|[2-9]' files') return 0 ;;
      esac
      # up to three file names, `, ` between them
      _pm_hn=0
      while [ -n "$_pm_h1" ]; do
        _pm_hn=$(( _pm_hn + 1 ))
        [ "$_pm_hn" -le 3 ] || return 1
        case "$_pm_h1" in *', '*) _pm_ht=${_pm_h1%%, *}; _pm_h1=${_pm_h1#*, } ;; *) _pm_ht=$_pm_h1; _pm_h1="" ;; esac
        case "$_pm_ht" in ''|*[!A-Za-z0-9_@.+/\(\)#\$~-]*) return 1 ;; esac
        [ "${#_pm_ht}" -le 200 ] || return 1
      done
      return 0
      ;;
    *' (r-'????????') returned no receipt. Its claims are unchecked.'|*' (r-'????????') returned no receipt after being asked once. Its claims are unchecked.'|*' (r-'????????') returned a receipt with no item status. Its claims are unchecked.'|*' (r-'????????') returned a receipt with no item status after being asked once. Its claims are unchecked.')
      _pm_ha=${_pm_hl%% *}; _pm_h1=${_pm_hl#"$_pm_ha" (}; _pm_hr=${_pm_h1%%)*}
      _pm_pending_token "$_pm_ha" && _pm_pending_run "$_pm_hr"
      return
      ;;
    *': its receipt could not be read (the ingest did not run). Its claims are unchecked.')
      _pm_pending_token "${_pm_hl%%: its receipt*}"
      return
      ;;
    *' ('*') asked to go up on '*'. Re-run with model: '*'.'|*' ('*') asked to go up on '*'. Re-run on a higher tier.')
      _pm_ha=${_pm_hl%% *}; _pm_h1=${_pm_hl#"$_pm_ha" (}; _pm_hi=${_pm_h1%%)*}
      _pm_h1=${_pm_h1#"$_pm_hi") asked to go up on }; _pm_ht=${_pm_h1%%. Re-run *}
      _pm_h1=${_pm_h1#"$_pm_ht". }
      _pm_pending_token "$_pm_ha" && _pm_pending_token "$_pm_ht" || return 1
      case "$_pm_hi" in ''|*[!a-z0-9-]*) return 1 ;; esac
      [ "${#_pm_hi}" -le 16 ] || return 1
      case "$_pm_h1" in
        'Re-run on a higher tier.') return 0 ;;
        'Re-run with model: '*'.') _pm_h1=${_pm_h1#Re-run with model: }; _pm_h1=${_pm_h1%.}; case "$_pm_h1" in ''|*[!a-z0-9-]*) return 1 ;; esac; [ "${#_pm_h1}" -le 16 ]; return ;;
      esac
      return 1
      ;;
    'Medium: '*)
      # The launch advisory (#medium-map, mediumAdvisory), parsed like the other shapes (N6: it used to
      # pass any text of a safe character set that held ` cannot observe `):
      #   Medium: <agent type> cannot observe <part>[. Nor <part>]....[ (+N more mediums)]
      #   <part> = <medium> (<item ids>); <agent type>[ or <agent type>]... can judge it
      #          | <medium> (<item ids>); no agent type is mapped to it
      # <medium> is one of the closed list; <item ids> are o<digits>, `, ` between them, and an optional `+<digits>` last.
      _pm_h1=${_pm_hl#Medium: }
      _pm_ha=${_pm_h1%% *}
      _pm_pending_token "$_pm_ha" || return 1
      case "$_pm_h1" in "$_pm_ha cannot observe "?*) ;; *) return 1 ;; esac
      _pm_h1=${_pm_h1#"$_pm_ha cannot observe "}
      # the optional tail, then the closing full stop
      case "$_pm_h1" in
        *'. (+'[1-9]' more mediums)') _pm_h1=${_pm_h1%' (+'?' more mediums)'} ;;
      esac
      case "$_pm_h1" in *.) _pm_h1=${_pm_h1%.} ;; *) return 1 ;; esac
      _pm_hn=0
      while [ -n "$_pm_h1" ]; do
        _pm_hn=$(( _pm_hn + 1 ))
        [ "$_pm_hn" -le 4 ] || return 1
        case "$_pm_h1" in
          *'. Nor '*) _pm_hp=${_pm_h1%%'. Nor '*}; _pm_h1=${_pm_h1#*'. Nor '} ;;
          *) _pm_hp=$_pm_h1; _pm_h1="" ;;
        esac
        # <medium> (<ids>); <who>
        _pm_hm=${_pm_hp%% *}
        case "$_pm_hm" in program|record|file|rendered|message|document|access) ;; *) return 1 ;; esac
        case "$_pm_hp" in "$_pm_hm ("*'); '?*) ;; *) return 1 ;; esac
        _pm_hi=${_pm_hp#"$_pm_hm ("}
        _pm_hw=${_pm_hi#*'); '}
        _pm_hi=${_pm_hi%%')'*}
        _pm_hk=0
        while [ -n "$_pm_hi" ]; do
          _pm_hk=$(( _pm_hk + 1 ))
          [ "$_pm_hk" -le 8 ] || return 1
          case "$_pm_hi" in *', '*) _pm_ht=${_pm_hi%%, *}; _pm_hi=${_pm_hi#*, } ;; *) _pm_ht=$_pm_hi; _pm_hi="" ;; esac
          case "$_pm_ht" in
            o[0-9]|o[0-9][0-9]|o[0-9][0-9][0-9]) ;;
            +[0-9]|+[0-9][0-9]|+[0-9][0-9][0-9]) [ -z "$_pm_hi" ] || return 1 ;;
            *) return 1 ;;
          esac
        done
        [ "$_pm_hk" -ge 1 ] || return 1
        case "$_pm_hw" in
          'no agent type is mapped to it') ;;
          *' can judge it')
            _pm_hw=${_pm_hw%' can judge it'}
            _pm_hj=0
            while [ -n "$_pm_hw" ]; do
              _pm_hj=$(( _pm_hj + 1 ))
              [ "$_pm_hj" -le 8 ] || return 1
              case "$_pm_hw" in *' or '*) _pm_ht=${_pm_hw%%' or '*}; _pm_hw=${_pm_hw#*' or '} ;; *) _pm_ht=$_pm_hw; _pm_hw="" ;; esac
              case "$_pm_ht" in ''|*[!A-Za-z0-9:._-]*) return 1 ;; esac
              [ "${#_pm_ht}" -le 80 ] || return 1
            done
            ;;
          *) return 1 ;;
        esac
      done
      [ "$_pm_hn" -ge 1 ]
      return
      ;;
  esac
  return 1
}

_pm_pending_deliver() {
  case "$2" in PreToolUse|PostToolUse) ;; *) return 1 ;; esac
  _pm_quick_ids "$1" || return 1
  [ -z "$PM_QAID" ] || return 1
  if _pm_state_quick; then
    PM_QF="$PM_SS/pending"
  elif [ -n "${PM_ROOT:-}" ] && _pm_state_read "$PM_ROOT"; then
    # a caller that already resolved the root (the hook ran from another folder)
    PM_QF="$PM_ST/$PM_QSID/pending"
  else
    return 1
  fi
  [ -f "$PM_QF" ] || return 1
  _pm_pf="$PM_QF.$$"
  mv -f "$PM_QF" "$_pm_pf" 2>/dev/null || return 1
  _pm_pt=""
  _pm_pn=0
  _pm_pd=0
  while IFS= read -r _pm_pl || [ -n "$_pm_pl" ]; do
    [ -n "$_pm_pl" ] || continue
    case "$_pm_pl" in *[!A-Za-z0-9\ .,:\;\(\)#\$^!~_/@=+-]*) _pm_pd=$(( _pm_pd + 1 )); continue ;; esac
    if [ "${#_pm_pl}" -gt 240 ] || ! _pm_pending_shape "$_pm_pl"; then _pm_pd=$(( _pm_pd + 1 )); continue; fi
    _pm_pn=$(( _pm_pn + 1 ))
    [ "$_pm_pn" -le 6 ] || continue
    _pm_pt="$_pm_pt\\n$_pm_pl"
  done 2>/dev/null < "$_pm_pf"
  rm -f "$_pm_pf" 2>/dev/null
  [ "$_pm_pd" -gt 0 ] && _pm_pt="$_pm_pt\\n$_pm_pd line(s) dropped: not in a shape Paradigm writes."
  [ -n "$_pm_pt" ] || return 1
  [ "$_pm_pn" -gt 6 ] && _pm_pt="$_pm_pt\\nand $(( _pm_pn - 6 )) more. Run: paradigm relay"
  printf '{"hookSpecificOutput":{"hookEventName":"%s","additionalContext":"%s%s"}}\n' "$2" "Paradigm relay, from agent receipts (agent types, run ids, codes and targets only):" "$_pm_pt"
}
