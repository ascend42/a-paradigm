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
#      from, and never a copy committed to git (`git ls-files` lists it; when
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
  # Committed to git: never run it. With a .git at the root and git failing
  # (not installed, dubious ownership) it cannot be checked: not run either.
  # Outside a git repo: fine, quietly.
  if _pm_tracked=$(git -C "$_pm_root" ls-files -- node_modules/@a-company/paradigm node_modules/.bin/paradigm 2>/dev/null); then
    [ -z "$_pm_tracked" ] || return 1
  elif [ -e "$_pm_root/.git" ]; then
    return 1
  fi
  _PM_LOCAL_PARADIGM=$(node -e '
const fs = require("fs"), path = require("path");
const f = process.argv[1];
const p = JSON.parse(fs.readFileSync(f, "utf8"));
const b = typeof p.bin === "string" ? p.bin : p.bin && p.bin.paradigm;
if (p.name !== "@a-company/paradigm" || typeof b !== "string") process.exit(1);
process.stdout.write(path.resolve(path.dirname(f), b));
' "$_pm_pkg" 2>/dev/null) || { _PM_LOCAL_PARADIGM=""; return 1; }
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

# Session state lives in <root>/.paradigm/.sessions/<session_id>.<kind>
# (gitignored): .touched (the Write/Edit ledger), .started (session start
# time, by mtime), .orchestrated (a team agent
# was delegated to this session), .stop-fp (the last blocked violation set),
# .team-reminded (the once-per-session team reminder), .ledger-pushed (files
# whose ledger slice was pushed; a subagent's is <session_id>.<agent_id>.ledger-pushed),
# .bash-baseline and .bash-seen (the shell channel of that push, below),
# .bypass-recorded (the Stop hook's one bypass row per session), and the brief
# state of the Read and start channels (.brief-ok, .bc.<key>, .briefs,
# .start-briefed, .brief-stale: see the compiled brief index below). A session file
# lasts for the session. The shared .paradigm/.orchestrated and .solo-declared
# (written by the MCP server and `paradigm solo`, which have no session id)
# still expire by age: PARADIGM_GATE_TTL_HOURS, default 4h.
_pm_session_file() { # <kind> -> path; status 1 without a session id
  [ -n "$PM_SID" ] && [ -n "$PM_ROOT" ] || return 1
  printf '%s' "$PM_ROOT/.paradigm/.sessions/$PM_SID.$1"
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
  if _pm_sf=$(_pm_session_file orchestrated) && [ -f "$_pm_sf" ]; then return 0; fi
  _pm_marker_fresh "$PM_ROOT/.paradigm/.orchestrated" && return 0
  _pm_marker_fresh "$PM_ROOT/.paradigm/.solo-declared" && return 0
  return 1
}

# _pm_once <kind> — status 0 the first time per session (per TTL window when
# the input has no session id) and records it; 1 afterwards. The claim is
# atomic (noclobber): of two hooks running side by side, a project install
# and the plugin, exactly one gets 0. When the marker cannot be written at all
# (a read-only checkout) the status is 0 every time: said twice, never lost.
_pm_once() {
  if _pm_sf=$(_pm_session_file "$1"); then
    mkdir -p "${_pm_sf%/*}" 2>/dev/null
  else
    _pm_sf="$PM_ROOT/.paradigm/.$1"
    _pm_marker_fresh "$_pm_sf" && return 1
    rm -f "$_pm_sf" 2>/dev/null
  fi
  ( set -C; : > "$_pm_sf" ) 2>/dev/null && return 0
  [ -f "$_pm_sf" ] && return 1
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
  while IFS= read -r _pm_l || [ -n "$_pm_l" ]; do _pm_n=$(( _pm_n + 1 )); done < "$1" 2>/dev/null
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
# subagent's) state file <session_id>[.<agent_id>].<kind> under
# $CLAUDE_PROJECT_DIR or an ancestor of $PWD, with builtins only. Sets PM_QF
# and returns 0 when found; 1 when it is not there (the caller then takes the
# full path: _pm_project_root).
_pm_quick_state() {
  PM_QF=""
  [ -n "$PM_QSID" ] || return 1
  _pm_qn=".paradigm/.sessions/$PM_QSID${PM_QAID:+.$PM_QAID}.$1"
  _pm_qd=$(_pm_quick_slashes "${CLAUDE_PROJECT_DIR:-}")
  if [ -n "$_pm_qd" ] && [ -f "${_pm_qd%/}/$_pm_qn" ]; then PM_QF="${_pm_qd%/}/$_pm_qn"; return 0; fi
  _pm_qd=$PWD
  while [ -n "$_pm_qd" ]; do
    if [ -f "$_pm_qd/$_pm_qn" ]; then PM_QF="$_pm_qd/$_pm_qn"; return 0; fi
    case "$_pm_qd" in */*) _pm_qd=${_pm_qd%/*} ;; *) break ;; esac
  done
  return 1
}
_pm_quick_slashes() { # <path> — _pm_slashes without a process when there is no backslash
  case "$1" in *\\*) _pm_slashes "$1" ;; *) printf '%s' "$1" ;; esac
}

# --- The compiled brief index: lookups for the Read channel (9.0) ---
#
# `paradigm reindex` stores every source file's finished brief under
# <root>/.paradigm/.brief/ (#brief-index: `index` is the header, f/<path>.b an
# entry). The helpers below find the index, turn the path a tool was given
# into the entry's key and read the per-run state, with builtins only: the
# Read hook runs on every Read and starts no process until it has something
# to print.
#
# Per-run state, in <root>/.paradigm/.sessions/ (gitignored, swept with the rest):
#   <session>.brief-ok                 written by the SessionStart hook once it
#       has checked that git does not track the index. The Read and start
#       channels deliver nothing without it: a pre-built index that arrives
#       with a clone is never trusted, and a session id cannot be committed.
#   <session>[.<agent_id>].bc.<key>    one empty file per file whose brief this
#       session or subagent already has, by any channel (the key with `/`
#       written `%`). Created with noclobber: the claim that makes two hooks
#       running side by side deliver once.
#   <session>[.<agent_id>].briefs      the run's log, one line per event:
#       <read|none|edit|bash|start> <chars> <fresh|stale|absent> <key>
#       write <1|0> <channel or -> <key>    the first write to <key>: 1 when
#                                           its brief was delivered before it
#       stale 0 stale <key>                 the "not in the scan" line
#   <session>.start-briefed            `<run id> <agent type> <chars> <key>` per
#       file a start brief carried (written by `paradigm internal brief-start`)
#   <session>.brief-stale              the "not in the scan" line went out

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

# _pm_brief_root <cwd> — sets PM_BR to the project root that holds a compiled
# brief index and PM_BRP to the physical root its header records. The root is
# $CLAUDE_PROJECT_DIR when that is a Paradigm project (as _pm_project_root
# takes it), else the nearest ancestor of <cwd> with an index. Status 1 when
# there is no index, or its header is not this version's. No process.
_pm_brief_root() {
  PM_BR=""
  PM_BRP=""
  _pm_unslash "${CLAUDE_PROJECT_DIR:-}"
  _pm_bd=${PM_UV%/}
  if [ -n "$_pm_bd" ] && [ -d "$_pm_bd/.paradigm" ]; then
    [ -f "$_pm_bd/.paradigm/.brief/index" ] || return 1
  else
    _pm_unslash "${1:-$PWD}"
    _pm_bd=${PM_UV%/}
    while :; do
      [ -n "$_pm_bd" ] || return 1
      [ -f "$_pm_bd/.paradigm/.brief/index" ] && break
      case "$_pm_bd" in */*) _pm_bd=${_pm_bd%/*} ;; *) return 1 ;; esac
    done
  fi
  # ~/.paradigm is the machine home, never a project
  _pm_unslash "${HOME:-}"
  [ "$_pm_bd" = "${PM_UV%/}" ] && return 1
  _pm_b1=""
  _pm_b2=""
  { IFS= read -r _pm_b1; IFS= read -r _pm_b2; } < "$_pm_bd/.paradigm/.brief/index" 2>/dev/null
  [ "$_pm_b1" = "paradigm-brief-index 1" ] || return 1
  case "$_pm_b2" in 'root '?*) PM_BRP=${_pm_b2#root } ;; *) return 1 ;; esac
  PM_BR=$_pm_bd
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
  done < "$1" 2>/dev/null
  [ -n "$PM_BD" ]
}

# _pm_brief_started <start-briefed file> <agent type> <key> — 0 when a start
# brief handed to an agent of this type carried <key>; PM_BDC is its length.
# Two agents of one type launched in the same session share this: the second
# is taken to have the brief the first was given. No process.
_pm_brief_started() {
  PM_BDC=""
  [ -n "$2" ] && [ -f "$1" ] || return 1
  while read -r _pm_s1 _pm_s2 _pm_s3 _pm_s4 _pm_s5 || [ -n "$_pm_s1" ]; do
    if [ "$_pm_s2" = "$2" ] && [ "$_pm_s4" = "$3" ]; then PM_BDC=$_pm_s3; return 0; fi
  done < "$1" 2>/dev/null
  return 1
}

# _pm_brief_index_state <absolute file> <root> — sets PM_BIS: absent (no
# compiled index), stale (the file changed after the index was built; never
# said inside a linked worktree, whose files are all newer) or fresh.
_pm_brief_index_state() {
  PM_BIS=absent
  [ -f "$2/.paradigm/.brief/index" ] || return 0
  PM_BIS=fresh
  [ "${PM_BWT:-}" = "1" ] && return 0
  [ "$1" -nt "$2/.paradigm/.brief/index" ] && PM_BIS=stale
  return 0
}

# _pm_learn_quick <artifact> <json line> <physical root> <sessions dir> —
# _pm_learn_append for a caller that knows the physical root already (the
# index header): reads the learn-path cache and appends. Two forks at most (a
# tab, a missing folder); status 1 on a cache miss, and the caller then uses
# _pm_learn_append, which asks the CLI once per root.
_pm_learn_quick() {
  [ -f "$4/learn-paths" ] || return 1
  _pm_lqt=$(printf '\t')
  _pm_lqk="$3$_pm_lqt${PARADIGM_LEARNING_HOME:-}$_pm_lqt$1$_pm_lqt"
  while IFS= read -r _pm_lql || [ -n "$_pm_lql" ]; do
    case $_pm_lql in
      "$_pm_lqk"?*)
        _pm_lqf=${_pm_lql#"$_pm_lqk"}
        [ -d "${_pm_lqf%/*}" ] || mkdir -p "${_pm_lqf%/*}" 2>/dev/null
        printf '%s\n' "$2" >> "$_pm_lqf" 2>/dev/null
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
# State, in <root>/.paradigm/.sessions/ (gitignored, swept after 7 days):
#   <session>[.<agent_id>].bash-baseline
#       #dir <directory git was run in>   (one line per directory seen)
#       #map <A|S> <path>   how git's paths map to root-relative ones: A = the
#                           worktree sits below the root (prepend), S = the
#                           root sits below the repository top (strip)
#       #head <commit>      (the last line of this kind counts)
#       then every source file already modified or untracked at capture
#       (root-relative). `#nogit` alone: not a git repository.
#   <session>.bash-seen     files the shell channel already reported, for the
#                           whole session (a parent does not re-report what
#                           its subagent's hook saw)
# Also known, so never reported: <session>.touched (written with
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
# Without $PM_BASE the map comes from $PM_MAPK / $PM_MAPV (capture). One awk.
_pm_bash_scan() {
  PM_PLAIN="${1:-}" PM_BASE="${PM_BASE:-}" PM_SEEN="${PM_SEEN:-}" PM_TOUCHED="${PM_TOUCHED:-}" PM_MARK="${PM_MARK:-}" \
  PM_GDIR="${PM_GDIR:-}" PM_MAPK="${PM_MAPK:-A}" PM_MAPV="${PM_MAPV:-}" awk '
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
  plain = ENVIRON["PM_PLAIN"]; base = ENVIRON["PM_BASE"]; gdir = ENVIRON["PM_GDIR"]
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
  git --no-optional-locks -c status.relativePaths=false -C "$PM_GDIR" status --porcelain=v2 --branch --untracked-files=all 2>/dev/null
}

# _pm_bash_files <agent_id> — sets the state paths for this session or subagent.
_pm_bash_files() {
  _pm_bs="$PM_ROOT/.paradigm/.sessions"
  PM_BASE="$_pm_bs/$PM_SID${1:+.$1}.bash-baseline"
  PM_SEEN="$_pm_bs/$PM_SID.bash-seen"
  PM_TOUCHED="$_pm_bs/$PM_SID.touched"
  PM_MARK="$_pm_bs/$PM_SID${1:+.$1}.ledger-pushed"
}

# _pm_bash_capture <agent_id> <cwd> — writes the baseline unless it exists
# (noclobber: of two hooks running side by side one writes it). Needs PM_ROOT
# and PM_SID. Two git calls, once per session or subagent.
_pm_bash_capture() {
  [ -n "$PM_SID" ] && [ -n "$PM_ROOT" ] || return 1
  _pm_bash_files "$1"
  [ -f "$PM_BASE" ] && return 0
  mkdir -p "${PM_BASE%/*}" 2>/dev/null
  _pm_bash_dir "$2"
  if ! _pm_bash_map; then
    ( set -C; printf '#nogit\n' > "$PM_BASE" ) 2>/dev/null
    return 1
  fi
  _pm_bc=$(_pm_bash_status | PM_BASE="" PM_SEEN="" PM_TOUCHED="" PM_MARK="" _pm_bash_scan)
  case "$_pm_bc" in 'H '*) ;; *) return 1 ;; esac
  _pm_bh=$(printf '%s\n' "$_pm_bc" | sed -n '1s/^H //p')
  ( set -C
    { printf '#dir %s\n#map %s %s\n#head %s\n' "$PM_GDIR" "$PM_MAPK" "$PM_MAPV" "$_pm_bh"
      printf '%s\n' "$_pm_bc" | sed -n 's/^N //p'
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
  _pm_bash_files "$1"
  if [ ! -f "$PM_BASE" ]; then
    _pm_bash_capture "$1" "$2"
    return 1
  fi
  IFS= read -r _pm_b1 < "$PM_BASE" 2>/dev/null
  [ "$_pm_b1" = "#nogit" ] && return 1
  _pm_bash_dir "$2"
  _pm_bash_read "$(_pm_bash_status | _pm_bash_scan)"
  if [ "$_pm_bd" = "1" ]; then
    # A directory not seen before. Same checkout as the baseline: note it
    # and read again. Another checkout (a worktree): start a new baseline.
    if _pm_bash_map && [ "$PM_MAPK $PM_MAPV" = "$_pm_bm" ]; then
      printf '#dir %s\n' "$PM_GDIR" >> "$PM_BASE" 2>/dev/null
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
    printf '#head %s\n' "$_pm_bh" >> "$PM_BASE" 2>/dev/null
  fi
  [ -n "$_pm_bn" ] || return 1
  printf '%s\n' "$_pm_bn" >> "$PM_SEEN" 2>/dev/null
  while IFS= read -r _pm_bf; do
    [ -n "$_pm_bf" ] || continue
    if [ -z "$PM_BASH_FILE" ]; then PM_BASH_FILE=$_pm_bf; else PM_BASH_OTHERS=$(( PM_BASH_OTHERS + 1 )); fi
  done <<_PM_EOF_
$_pm_bn
_PM_EOF_
  [ -n "$PM_BASH_FILE" ]
}

# _pm_session_started — writes .paradigm/.sessions/<id>.started once per session
# (SessionStart, else the first hook that has a session id). Its mtime is the
# session's start: without a ledger, the Stop hook judges files changed since.
_pm_session_started() {
  _pm_sf=$(_pm_session_file started) || return 0
  [ -f "$_pm_sf" ] && return 0
  mkdir -p "${_pm_sf%/*}" 2>/dev/null
  : > "$_pm_sf" 2>/dev/null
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
# Cached in <root>/.paradigm/.sessions/learn-paths, one line per artifact:
#   <physical root> TAB <$PARADIGM_LEARNING_HOME> TAB <artifact> TAB <path>
# A line whose root differs (the repo moved) is a miss and is dropped on the
# next write. Needs no HOME: the CLI resolves the home itself.
_pm_learn_path() {
  _pm_la=$1
  _pm_lr=${2:-${PM_ROOT:-${CLAUDE_PROJECT_DIR:-$PWD}}}
  _pm_lr=$(_pm_slashes "$_pm_lr")
  _pm_lr=$(CDPATH= cd -P -- "$_pm_lr" 2>/dev/null && pwd -P) || return 1
  _pm_is_project "$_pm_lr" || return 1
  _pm_tab=$(printf '\t')
  _pm_lc="$_pm_lr/.paradigm/.sessions/learn-paths"
  _pm_lk="$_pm_lr$_pm_tab${PARADIGM_LEARNING_HOME:-}$_pm_tab"
  if [ -f "$_pm_lc" ]; then
    while IFS= read -r _pm_ll || [ -n "$_pm_ll" ]; do
      case $_pm_ll in
        "$_pm_lk$_pm_la$_pm_tab"?*) printf '%s\n' "${_pm_ll#"$_pm_lk$_pm_la$_pm_tab"}"; return 0 ;;
      esac
    done < "$_pm_lc"
  fi
  _pm_resolve_paradigm "$_pm_lr" || return 1
  _pm_lp=$($PARADIGM_BIN internal learn-path "$_pm_la" --root "$_pm_lr" 2>/dev/null) || return 1
  _pm_lp=$(_pm_slashes "$(printf '%s\n' "$_pm_lp" | sed -n 1p)")
  case $_pm_lp in /*|[A-Za-z]:/*) ;; *) return 1 ;; esac
  mkdir -p "$_pm_lr/.paradigm/.sessions" 2>/dev/null
  # keep this root's lines only (a moved repo's stale lines go), then add ours
  if [ -f "$_pm_lc" ]; then
    { while IFS= read -r _pm_ll || [ -n "$_pm_ll" ]; do
        case $_pm_ll in "$_pm_lk"*) printf '%s\n' "$_pm_ll" ;; esac
      done < "$_pm_lc"; } > "$_pm_lc.$$" 2>/dev/null && mv -f "$_pm_lc.$$" "$_pm_lc" 2>/dev/null
  fi
  printf '%s%s%s%s\n' "$_pm_lk" "$_pm_la" "$_pm_tab" "$_pm_lp" >> "$_pm_lc" 2>/dev/null
  printf '%s\n' "$_pm_lp"
}

# _pm_learn_skip <artifact> [<root>] — counts a hook write skipped because
# learn-path could not resolve (one line per skip in the gitignored
# .paradigm/.sessions/learn-path-skips, last 500 kept), so `paradigm doctor`
# can tell lost data from no data. Silent; never fails.
_pm_learn_skip() {
  _pm_ksr=${2:-${PM_ROOT:-${CLAUDE_PROJECT_DIR:-$PWD}}}
  _pm_ksr=$(_pm_slashes "$_pm_ksr")
  _pm_is_project "$_pm_ksr" || return 0
  mkdir -p "$_pm_ksr/.paradigm/.sessions" 2>/dev/null || return 0
  _pm_ksf="$_pm_ksr/.paradigm/.sessions/learn-path-skips"
  printf '%s\t%s\n' "$(date -u +%Y-%m-%dT%H:%M:%SZ 2>/dev/null)" "$1" >> "$_pm_ksf" 2>/dev/null
  { tail -n 500 "$_pm_ksf" > "$_pm_ksf.$$" && mv -f "$_pm_ksf.$$" "$_pm_ksf"; } 2>/dev/null || rm -f "$_pm_ksf.$$" 2>/dev/null
  return 0
}

# _pm_learn_append <artifact> <json line> [<root>] — appends one row where
# _pm_learn_path says (creating its folder). Status 1 when it cannot resolve
# (the skip is counted by _pm_learn_skip).
_pm_learn_append() {
  _pm_lf=$(_pm_learn_path "$1" "${3:-}") || { _pm_learn_skip "$1" "${3:-}"; return 1; }
  mkdir -p "${_pm_lf%/*}" 2>/dev/null
  printf '%s\n' "$2" >> "$_pm_lf" 2>/dev/null
}

# --- Agent returns: the roster test, receipt ingest, lines for the coordinator (9.0) ---
#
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
# read from <root>/.paradigm/.sessions/<session>.<agent_id>.receipt, whose one
# line is `<state> <run> <asked> <credit> <why>`, with builtins.
# Status 1 (PM_RS empty) when there is none: no stop event was ingested.
# Needs PM_ROOT; PM_SID may be empty (the file is then named nosid.<agent_id>).
_pm_receipt_state() {
  PM_RS=""
  PM_RS_CREDIT=""
  PM_RS_WHY=""
  [ -n "$1" ] && [ -n "$PM_ROOT" ] || return 1
  _pm_rsf="$PM_ROOT/.paradigm/.sessions/${PM_SID:-nosid}.$1.receipt"
  [ -f "$_pm_rsf" ] || return 1
  read -r PM_RS _pm_rsrun _pm_rsasked PM_RS_CREDIT _pm_rswhy _pm_rsx < "$_pm_rsf" 2>/dev/null
  case "$_pm_rswhy" in no-work|open-blocker|claim-failed) PM_RS_WHY=$_pm_rswhy ;; esac
  # `incomplete`: a receipt with no item line read with a status (9.0): not parsed, no credit.
  case "$PM_RS" in parsed|incomplete|unparsed|none|unread) return 0 ;; esac
  PM_RS=""
  return 1
}

# _pm_open_blockers — status 0 while this session has an unresolved blocker
# from a Paradigm agent: receipt ingest keeps one line each in
# <root>/.paradigm/.sessions/<session>.blockers and removes the file when the
# last is resolved. One file test. Needs PM_ROOT.
_pm_open_blockers() {
  [ -n "$PM_ROOT" ] && [ -s "$PM_ROOT/.paradigm/.sessions/${PM_SID:-nosid}.blockers" ]
}

# _pm_receipt_ingest <event> <hook stdin json> — hands the payload to
# `paradigm internal receipt-ingest` (event: subagent-stop | handback |
# post-agent) and waits for it at most PARADIGM_RECEIPT_INGEST_S seconds
# (default 6), then stops it. Sets PM_RI_OUT to line 1 of its stdout (the
# SubagentStop block; `receipt-state <state> <credit|hold>` for post-agent;
# or empty). Status 0 when the CLI ran and exited 0; 1 when
# it cannot be found, failed or was stopped: the caller records `unread`.
# The payload travels in a file under .paradigm/.sessions (gitignored), removed
# before this returns; the CLI's stdin is /dev/null so a hook pipe is never
# held open. Needs PM_ROOT.
_pm_receipt_ingest() {
  PM_RI_OUT=""
  [ -n "$PM_ROOT" ] || return 1
  _pm_resolve_paradigm "$PM_ROOT" || return 1
  _pm_rid="$PM_ROOT/.paradigm/.sessions"
  mkdir -p "$_pm_rid" 2>/dev/null || return 1
  _pm_rin="$_pm_rid/.receipt-in.$$"
  PM_RI_TMP="$_pm_rid/.receipt-out.$$"
  ( umask 077; printf '%s' "$2" > "$_pm_rin" ) 2>/dev/null || return 1
  set -- internal receipt-ingest --event "$1" --root "$PM_ROOT" --input "$_pm_rin"
  # node itself is the background job for the project copy, so stopping the
  # job stops the CLI and not just a subshell around it.
  if [ "$PARADIGM_BIN" = "_pm_paradigm_local" ]; then
    node "$_PM_LOCAL_PARADIGM" "$@" </dev/null >"$PM_RI_TMP" 2>/dev/null &
  else
    $PARADIGM_BIN "$@" </dev/null >"$PM_RI_TMP" 2>/dev/null &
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
    IFS= read -r PM_RI_OUT < "$PM_RI_TMP" 2>/dev/null
    case "$PM_RI_OUT" in *"$(printf '\r')") PM_RI_OUT=${PM_RI_OUT%?} ;; esac
  fi
  rm -f "$_pm_rin" "$PM_RI_TMP" 2>/dev/null
  [ "$_pm_rrc" = "0" ]
}

# _pm_pending_deliver <hook stdin json> <EventName> — prints, once, the lines
# receipt ingest queued for the coordinator in
# <root>/.paradigm/.sessions/<session>.pending (a blocker, a missing receipt, a
# request for a higher tier) as one hook JSON object carrying
# additionalContext, and removes the file. Main thread only: inside a subagent
# (the input carries agent_id) it does nothing, so a line never lands in
# another agent's context. With nothing pending it costs no process (the quick
# readers above). The file is claimed with one `mv`, so of two hooks running
# side by side exactly one prints.
# The lines are built by the CLI from fixed words, an agent type, a run id, a
# code and a target token, never from an agent's free text. They are checked
# again here against the same character set (no quote, no backslash) and any
# other line is dropped, because this text is spliced into JSON by printf and
# reaches the model. At most 6 lines are printed.
# Status 0 when something was printed.
_pm_pending_deliver() {
  case "$2" in PreToolUse|PostToolUse) ;; *) return 1 ;; esac
  _pm_quick_ids "$1" || return 1
  [ -z "$PM_QAID" ] || return 1
  if ! _pm_quick_state pending; then
    # a caller that already resolved the root (the hook ran from another folder)
    PM_QF="${PM_ROOT:-}/.paradigm/.sessions/$PM_QSID.pending"
    [ -n "${PM_ROOT:-}" ] && [ -f "$PM_QF" ] || return 1
  fi
  _pm_pf="$PM_QF.$$"
  mv -f "$PM_QF" "$_pm_pf" 2>/dev/null || return 1
  _pm_pt=""
  _pm_pn=0
  while IFS= read -r _pm_pl || [ -n "$_pm_pl" ]; do
    case "$_pm_pl" in ''|*[!A-Za-z0-9\ .,:\;\(\)#\$^!~_/@=+-]*) continue ;; esac
    [ "${#_pm_pl}" -le 240 ] || continue
    _pm_pn=$(( _pm_pn + 1 ))
    [ "$_pm_pn" -le 6 ] || continue
    _pm_pt="$_pm_pt\\n$_pm_pl"
  done < "$_pm_pf" 2>/dev/null
  rm -f "$_pm_pf" 2>/dev/null
  [ -n "$_pm_pt" ] || return 1
  [ "$_pm_pn" -gt 6 ] && _pm_pt="$_pm_pt\\nand $(( _pm_pn - 6 )) more. Run: paradigm relay"
  printf '{"hookSpecificOutput":{"hookEventName":"%s","additionalContext":"%s%s"}}\n' "$2" "Paradigm relay, from agent receipts (agent types, run ids, codes and targets only):" "$_pm_pt"
}
