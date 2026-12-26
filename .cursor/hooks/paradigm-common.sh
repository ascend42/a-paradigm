#!/bin/sh
# paradigm-common.sh — Shared compliance checks for Paradigm stop hooks
# Sourced by claude-code-stop.sh and cursor-stop.sh
#
# Caller must set:
#   CWD      — Project root directory (already cd'd into)
#   MODIFIED — Output of `git diff --name-only HEAD`
#
# Caller may set:
#   PARADIGM_AUTO_FIX — Set to "1" to auto-fix trivial violations (missing lore). Uncovered
#                       directories are filed as a purpose-coverage task; no .purpose stub is ever written
#
# Sets:
#   VIOLATIONS      — Newline-separated violation messages
#   VIOLATION_COUNT — Number of violations
#   ADVISORY        — Non-blocking advisory text
#   SOURCE_COUNT    — Number of modified source files
#   AUTO_FIXED      — Newline-separated auto-fix actions taken
#   AUTO_FIX_COUNT  — Number of auto-fixes applied
#
# Checks:
#   1. Source directories modified without an update to the .purpose that covers them
#   2. Modified source directories missing .purpose files entirely
#   3. Route-like patterns added without portal.yaml updates
#   4. Aspect anchor files that no longer exist
#   5. Per-directory .purpose freshness (tracked via .pending-review)
#   6. Aspect coverage advisory
#   7. Lore entry expected for significant sessions (3+ source files)
#   8. Blocking habits not satisfied (from unified compliance-check)
#   9. Purpose-required patterns from config.yaml
#  10. Aspect drift detection with auto-heal (from unified compliance-check)
#  11. Portal gate implementation compliance (from unified compliance-check)
#  12. (removed in 9.0: habit graduation tracking; a graduated tier changed nothing)
#  13. Orchestration required for complex tasks
#  14. Active remediations from agent-authored .paradigm/remediations/ (v6.1)
#  15. Native memory hygiene nudge (advisory only, TD-2026-09-19-110)
#
# Generated-state scope: when every modified file is Paradigm's or Warpline's
# own generated state (.paradigm/*, .warpline/* — at the root or nested in a
# package, e.g. packages/x/.paradigm/events — the hooks, post-commit and
# MCP tools write these themselves), no code changed, so the checks that need
# code (purpose discovery + anchors, the compliance-check CLI) are skipped.
# Generated state (root or nested) is never counted as a source file.

# Per-section timing (#hook-monitor): the Claude Code Stop hook sources
# paradigm-hook-monitor.sh, which records each section's ms to
# .paradigm/events/stop-timing.jsonl. Callers without the monitor (Cursor) get
# no-ops, so every _pm_mark below costs nothing there.
command -v _pm_mark >/dev/null 2>&1 || _pm_mark() { :; }
command -v _pm_count >/dev/null 2>&1 || _pm_count() { :; }

# Path lists ($MODIFIED, $PURPOSE_PATHS, $UNCOVERED_SOURCE_DIRS) are one path
# per line. A loop over one splits on newlines only, with globbing off, so a
# file name with a space (or a *) is one path:
#   _pm_lines_on "$LIST"
#   for f in $LIST; do _pm_lines_off
# _pm_lines_on switches only for a list with at least one path (so the loop
# body runs and restores IFS and globbing at its first line); _pm_lines_off
# restores them. The list is expanded once, before the body runs.
_PM_NL='
'
_pm_lines_on() {
  case "$1" in
    *[!"$_PM_NL"]*) _PM_SAVED_IFS=$IFS; IFS=$_PM_NL; set -f ;;
  esac
}
_pm_lines_off() {
  [ -n "${_PM_SAVED_IFS+x}" ] || return 0
  IFS=$_PM_SAVED_IFS
  unset _PM_SAVED_IFS
  set +f
}

VIOLATIONS=""
VIOLATION_COUNT=0
# Warnings from every check accumulate here. Initialised ONCE: a later reset
# (there used to be one at Check 6) discards the warnings of earlier checks.
ADVISORY=""
AUTO_FIXED=""
AUTO_FIX_COUNT=0
PARADIGM_AUTO_FIX="${PARADIGM_AUTO_FIX:-0}"

# --- Scope: only Paradigm's own generated state modified? ---
# .paradigm/* (events, indexes, history, lore, curriculum) and .warpline/*
# (fabric, refs) are rewritten by the hooks, post-commit and MCP tools on every
# turn, so `git diff` is almost never empty. When nothing else changed there is
# no code to check: the expensive, code-driven steps below are skipped. Cheap
# state checks (remediations, purpose-required patterns, memory) still run.
PARADIGM_GENERATED_ONLY=true
_MODIFIED_COUNT=0
_pm_lines_on "$MODIFIED"
for file in $MODIFIED; do _pm_lines_off
  _MODIFIED_COUNT=$((_MODIFIED_COUNT + 1))
  case "$file" in
    .paradigm/*|.warpline/*|*/.paradigm/*|*/.warpline/*) ;;
    *) PARADIGM_GENERATED_ONLY=false ;;
  esac
done
# An empty list is not "generated only": callers that reach here with nothing
# modified (the Claude Code hook exits before sourcing) keep the full pass.
[ "$_MODIFIED_COUNT" -eq 0 ] && PARADIGM_GENERATED_ONLY=false
_pm_count modified "$_MODIFIED_COUNT"
[ "$PARADIGM_GENERATED_ONLY" = "true" ] && _pm_count generated_only 1

_pm_mark cli-resolve
# --- Resolve the paradigm CLI once (fail-closed on absence) ---
# Every compliance check below runs through $PARADIGM_BIN. If NO real paradigm
# CLI is resolvable, treat this as UNAVAILABLE (never a clean pass) and warn
# loudly. paradigm-resolve.sh (shared with the pre-commit hooks) owns the order:
# the project root's own @a-company/paradigm (never one committed to git), then
# `paradigm` on PATH; no npx. The project root is $CWD (the caller contract
# above), not $PWD.
# Beside this file: bash knows where it was sourced from; the stop hooks also set
# SCRIPT_DIR before sourcing.
if [ -n "${BASH_SOURCE:-}" ]; then
  _PM_LIB_DIR=$(dirname "$BASH_SOURCE")
else
  _PM_LIB_DIR="${SCRIPT_DIR:-$(dirname "$0")}"
fi
PARADIGM_BIN=""
PARADIGM_AVAILABLE=false
if [ -f "$_PM_LIB_DIR/paradigm-resolve.sh" ]; then
  . "$_PM_LIB_DIR/paradigm-resolve.sh"
  _pm_resolve_paradigm "${CWD:-$PWD}" && PARADIGM_AVAILABLE=true
else
  printf '%s\n' "[paradigm] WARNING: $_PM_LIB_DIR/paradigm-resolve.sh is missing; reinstall the hooks (paradigm hooks install)." >&2
fi

if [ "$PARADIGM_AVAILABLE" != "true" ]; then
  printf '%s\n' "[paradigm] WARNING: paradigm CLI not found — compliance checks were SKIPPED, this is NOT a clean pass. Install with 'npm i -g @a-company/paradigm' or add it as a devDependency." >&2
fi

_pm_mark enforcement-resolve
# --- Load enforcement config ---
ENFORCEMENT_MAP=""
if [ "$PARADIGM_AVAILABLE" = "true" ]; then
  ENFORCEMENT_MAP=$($PARADIGM_BIN enforcement resolve --json 2>/dev/null) || true
fi
# Normalise to compact JSON ONCE: drop every whitespace character that sits
# outside a string literal (escapes inside strings respected). The CLI prints
# pretty JSON (`"id": "value"`); the lookups below match the compact
# `"id":"value"` form, so without this every configured severity was silently
# ignored and each check ran at its hard-coded default.
if [ -n "$ENFORCEMENT_MAP" ]; then
  ENFORCEMENT_MAP=$(printf '%s\n' "$ENFORCEMENT_MAP" | awk '
    BEGIN { ins = 0; esc = 0; out = "" }
    {
      line = $0
      for (i = 1; i <= length(line); i++) {
        c = substr(line, i, 1)
        if (ins) {
          out = out c
          if (esc) esc = 0
          else if (c == "\\") esc = 1
          else if (c == "\"") ins = 0
        } else if (c == "\"") { ins = 1; out = out c }
        else if (c != " " && c != "\t" && c != "\r") out = out c
      }
    }
    END { print out }')
fi

# Helper: get severity for a check ID
_check_severity() {
  _id="$1"
  _default="$2"
  if [ -z "$ENFORCEMENT_MAP" ]; then
    echo "$_default"
    return
  fi
  _val=$(echo "$ENFORCEMENT_MAP" | grep -o "\"$_id\":\"[^\"]*\"" | sed 's/.*":\"//' | sed 's/"//')
  if [ -n "$_val" ]; then
    echo "$_val"
  else
    echo "$_default"
  fi
}

# Read orchestration threshold
ORCH_THRESHOLD=3
if [ -n "$ENFORCEMENT_MAP" ]; then
  _ot=$(echo "$ENFORCEMENT_MAP" | grep -o '"orchestrationThreshold":[0-9]*' | sed 's/.*://')
  [ -n "$_ot" ] && ORCH_THRESHOLD="$_ot"
fi

_pm_mark roster
# --- Missing-CLI enforcement (fail-closed) ---
# When no paradigm CLI is resolvable, none of the compliance checks below can
# run — a missing tool is NOT a clean pass. Record a blocking violation by
# default, honoring the same 'portal-compliance' severity knob used for a failed
# compliance-check run. Only an explicit 'off' fully suppresses it; anything
# else downgrades to a non-blocking advisory. (With the CLI absent the
# ENFORCEMENT_MAP is empty, so _check_severity returns the 'block' default.)
if [ "$PARADIGM_AVAILABLE" != "true" ]; then
  _SEV_PARADIGM_MISSING=$(_check_severity "portal-compliance" "block")
  if [ "$_SEV_PARADIGM_MISSING" = "block" ]; then
    VIOLATIONS="$VIOLATIONS
  - paradigm CLI not found — compliance checks were SKIPPED (NOT a clean pass).
    Install with 'npm i -g @a-company/paradigm' or add it as a devDependency."
    VIOLATION_COUNT=$((VIOLATION_COUNT + 1))
  elif [ "$_SEV_PARADIGM_MISSING" != "off" ]; then
    ADVISORY="$ADVISORY
  - (warn) paradigm CLI not found — compliance checks were SKIPPED (NOT a clean pass)."
  fi
fi

# --- Detect compliance archetype on roster (v6.0.4) ---
# Sets HAS_COMPLIANCE_CLAIMANT=true iff .paradigm/roster.yaml has 'compliance'
# under its 'active:' list (block- or inline-array form). Falls back to false on
# missing/unparseable. Wave 1: helper only — no callers yet (Wave 2 wires Check
# 6 and Check 10 to consume this gate).
HAS_COMPLIANCE_CLAIMANT=false
_ROSTER_FILE=".paradigm/roster.yaml"
if [ -f "$_ROSTER_FILE" ]; then
  # Extract the 'active:' section: from 'active:' line until the next non-indented
  # top-level key, then look for 'compliance' as a list item or array entry.
  _ACTIVE_BLOCK=$(awk '/^active:/{flag=1; print; next} /^[A-Za-z]/{flag=0} flag' "$_ROSTER_FILE" 2>/dev/null)
  # Portable bracket expressions (T-2026-11-30-003): ']' first in a bracket is literal in BSD and GNU grep alike. The
  # old '[\],[:space:]]' made GNU grep reject the whole pattern (exit 2), so on Linux compliance was never seen.
  if echo "$_ACTIVE_BLOCK" | grep -Eq '(^[[:space:]]*-[[:space:]]*compliance[[:space:]]*$|[[,[:space:]]compliance[],[:space:]])'; then
    HAS_COMPLIANCE_CLAIMANT=true
  fi
fi

_pm_mark remediations-fetch
# --- Cache active remediations JSON (v6.1, consumed by Check 14) ---
# Single shell-out per stop-hook run. Helper outputs `[]` on every error path
# (missing dir, parse failure, missing binary) so this never breaks the hook.
_REMEDIATIONS_JSON="[]"
if [ "$PARADIGM_AVAILABLE" = "true" ]; then
  _REMEDIATIONS_JSON=$($PARADIGM_BIN internal active-remediations --json 2>/dev/null) || _REMEDIATIONS_JSON="[]"
  [ -z "$_REMEDIATIONS_JSON" ] && _REMEDIATIONS_JSON="[]"
fi

# --- Helpers that avoid a fork per call (hot loops below) ---
# Every $(dirname ...) / $(echo | grep) costs a subshell plus a process. On a
# repo with many modified files those forks alone eat seconds of the Stop
# hook's 30 s budget, so the hot loops use these builtin-only helpers.
_NL='
'
# _pm_clean <text> [<max>] — sets PM_CLEAN to <text> as it may be printed in a
# block or advisory message: printable ASCII only, line breaks and tabs as
# spaces, at most <max> characters (default 200). Every string that comes from
# a file in the repository (a habit name, a remediation reason, an anchor, a
# directory name) goes through this before it is printed: the message is read
# by the model, and a repository must not be able to write lines into it.
# No process when <text> is already printable ASCII within <max> (the usual
# case: Check 4 calls this twice per missing anchor, and three processes each
# time cost seconds on a repository with hundreds of them). Bytes are compared
# in the C locale, so a character outside ASCII always takes the filter.
_pm_clean() {
  _pm_cs=${LC_ALL+set}; _pm_cl=${LC_ALL-}
  LC_ALL=C
  case $1 in
    *[!\ -~]*) _pm_cf=filter ;;
    *) if [ "${#1}" -le "${2:-200}" ]; then _pm_cf=asis; else _pm_cf=filter; fi ;;
  esac
  if [ "$_pm_cs" = set ]; then LC_ALL=$_pm_cl; else unset LC_ALL; fi
  if [ "$_pm_cf" = asis ]; then
    PM_CLEAN=$1
  else
    PM_CLEAN=$(printf '%s' "$1" | LC_ALL=C tr '\n\r\t' '   ' | LC_ALL=C tr -cd ' -~' | cut -c1-"${2:-200}")
  fi
}

# _pm_clean_id <text> — sets PM_CLEAN to <text> reduced to [A-Za-z0-9._-], at most 80 characters.
_pm_clean_id() {
  PM_CLEAN=$(printf '%s' "$1" | LC_ALL=C tr -cd 'A-Za-z0-9._-' | cut -c1-80)
}

# _pm_is_installed_hook <path> — status 0 for a hook script Paradigm installed into a
# project: .claude/hooks/paradigm-<name> or .cursor/hooks/paradigm-<name>, at
# the project root or below it, the name with no folder under it. The same rule
# as isInstalledHookScript (packages/premise/core/src/work-map.ts). Generated by
# `paradigm migrate` and refreshed by `paradigm hooks install`: not source. A
# user's own hook script (any other name) is source. Defined before the coverage
# loops below, which skip these paths (9.0.2): the loops run as this file is read.
_pm_is_installed_hook() {
  case "$1" in
    .claude/hooks/paradigm-*|.cursor/hooks/paradigm-*|*/.claude/hooks/paradigm-*|*/.cursor/hooks/paradigm-*) ;;
    *) return 1 ;;
  esac
  _pm_ih_dir=${1%/*}
  case "$_pm_ih_dir" in
    .claude/hooks|.cursor/hooks|*/.claude/hooks|*/.cursor/hooks) ;;
    *) return 1 ;;
  esac
  case "${1##*/}" in paradigm-?*) return 0 ;; esac
  return 1
}

# _pm_cov_run <newline-separated directories> — `paradigm purpose coverage
# $_COV_QUEUE -- <dir>...`: each directory is ONE argument whatever characters
# it holds (no word splitting on spaces, no globbing), and all of them come
# after `--`, so a directory named like an option is still a directory.
_pm_cov_run() {
  _pm_cifs=$IFS
  set -f
  IFS=$_NL
  # shellcheck disable=SC2086
  set -- $1
  IFS=$_pm_cifs
  # shellcheck disable=SC2086
  $PARADIGM_BIN purpose coverage $_COV_QUEUE -- "$@" 2>/dev/null
  _pm_crc=$?
  set +f
  return $_pm_crc
}

# _pm_req_expand <purpose-required pattern> — adds to MISSING_REQUIRED (one
# directory per line) every directory the pattern matches that has no
# .purpose. The pattern comes from .paradigm/config.yaml, a file in the
# repository, so it is used only when it stays inside the project:
#   - ignored (and counted in _REQ_IGNORED, reported once): a pattern that is
#     absolute or starts with `~` or `-`, holds a `..` segment, holds a
#     character outside [A-Za-z0-9._/@+*?-], is longer than 200 characters or
#     has more than 4 wildcards;
#   - at most 500 matches are looked at;
#   - a match reached through a symbolic link is skipped, and so is one whose
#     name holds a character outside [A-Za-z0-9._/@+-] or starts with `-`.
_REQ_IGNORED=0
_pm_req_expand() {
  [ -n "$1" ] || return 0
  case "$1" in
    /*|[A-Za-z]:*|\~*|-*|..|../*|*/..|*/../*) _REQ_IGNORED=$((_REQ_IGNORED + 1)); return 0 ;;
    *[!A-Za-z0-9._/@+*?-]*) _REQ_IGNORED=$((_REQ_IGNORED + 1)); return 0 ;;
    *[*?]*[*?]*[*?]*[*?]*[*?]*) _REQ_IGNORED=$((_REQ_IGNORED + 1)); return 0 ;;
  esac
  [ "${#1}" -le 200 ] || { _REQ_IGNORED=$((_REQ_IGNORED + 1)); return 0; }
  _pm_rn=0
  # The one place the pattern is expanded: unquoted on purpose, checked above.
  # shellcheck disable=SC2086
  for _pm_rd in $1; do
    _pm_rn=$((_pm_rn + 1))
    [ "$_pm_rn" -le 500 ] || break
    case "$_pm_rd" in ''|-*|*[!A-Za-z0-9._/@+-]*) continue ;; esac
    [ -d "$_pm_rd" ] || continue
    # no symbolic link at any segment: the match is a folder of this project
    _pm_rw=""
    _pm_rr=${_pm_rd%/}
    _pm_rl=0
    while :; do
      case "$_pm_rr" in
        */*) _pm_rw="$_pm_rw${_pm_rw:+/}${_pm_rr%%/*}"; _pm_rr=${_pm_rr#*/} ;;
        *) _pm_rw="$_pm_rw${_pm_rw:+/}$_pm_rr"; _pm_rr="" ;;
      esac
      [ -L "$_pm_rw" ] && { _pm_rl=1; break; }
      [ -n "$_pm_rr" ] || break
    done
    [ "$_pm_rl" = "0" ] || continue
    [ -f "$_pm_rd/.purpose" ] && continue
    case "$_NL$MISSING_REQUIRED$_NL" in
      *"$_NL$_pm_rd$_NL"*) ;;
      *) MISSING_REQUIRED="$MISSING_REQUIRED${MISSING_REQUIRED:+$_NL}$_pm_rd" ;;
    esac
  done
  return 0
}

# _parent <path> — sets _PD to dirname(<path>) without forking.
_parent() {
  case "$1" in
    */*) _PD=${1%/*}; [ -z "$_PD" ] && _PD=/ ;;
    *) _PD=. ;;
  esac
}
# _is_modified <path> — true iff <path> is a whole line of $MODIFIED.
_is_modified() {
  case "$_NL$MODIFIED$_NL" in
    *"$_NL$1$_NL"*) return 0 ;;
  esac
  return 1
}

_pm_mark purpose-discovery
# --- Discover .purpose files (fresh every run, never a persisted cache) ---
# Ask git, not find: `git ls-files` lists tracked + untracked-not-ignored files
# in milliseconds and does NOT descend into nested repositories — in particular
# Claude Code agent worktrees under .claude/worktrees/, each a full copy of the
# repo. The old `find . -not -path "*/node_modules/*"` walked every one of them
# (and every node_modules, since -not -path filters but does not prune), which
# on a repo with 16 agent worktrees found 2,195 .purpose files in 6 s and made
# Check 4 below take 30 s — the whole Stop hook timeout, so Claude Code killed
# the hook on every turn. The old .paradigm/.purpose-paths cache is no longer
# read: it was only cleared on a passing run, so a killed or blocked run left a
# stale list behind forever. Outside git (not reachable from the Stop hook,
# which needs `git diff`), fall back to a find that PRUNES those trees.
# Generated-state scope: no code changed, so no anchor can have broken (a
# deleted source file is itself a non-generated change) — skip discovery, which
# also turns Checks 4 and 6 into no-ops.
PURPOSE_PATHS=""
if [ "$PARADIGM_GENERATED_ONLY" != "true" ]; then
  PURPOSE_PATHS=$(git ls-files -co --exclude-standard 2>/dev/null | grep -E '(^|/)\.purpose$' | sed 's|^|./|')
  if [ -z "$PURPOSE_PATHS" ] && ! git rev-parse --is-inside-work-tree >/dev/null 2>&1; then
    PURPOSE_PATHS=$(find . \( -name node_modules -o -name .git -o -path ./.claude/worktrees \) -prune -o -name ".purpose" -type f -print 2>/dev/null)
  fi
fi
_pm_nwords() { _PM_NW=$#; }
_pm_nwords $PURPOSE_PATHS
_pm_count purpose_files "$_PM_NW"

_pm_mark purpose-coverage-resolve
# --- Shared coverage rule (#purpose-coverage) for Checks 1 and 2 ---
# A directory is covered by its own .purpose, or by an ANCESTOR .purpose that
# documents it (names its files or paths); placeholder stubs never count. This
# is the rule Cid's debrief and `paradigm doctor` use (purpose-core
# resolvePurposeCoverage). One CLI call scores every modified source dir:
#   paradigm purpose coverage <dirs...>  →  "<dir>\t(covered|uncovered)\t<file|->"
# If the CLI cannot answer (missing, or an older CLI without the command), the
# hook falls back to the nearest-.purpose walk so it never fails open silently;
# a missing CLI is already a blocking violation above.
_TAB=$(printf '\t')
_COV_DIRS=""
_pm_lines_on "$MODIFIED"
for file in $MODIFIED; do _pm_lines_off
  case "$file" in
    .paradigm/*|.warpline/*|*/.paradigm/*|*/.warpline/*|*.md|*.lock|*.log|.gitignore|.env*|*.json|*.purpose|portal.yaml) continue ;;
  esac
  _pm_is_installed_hook "$file" && continue
  _parent "$file"
  case "$_NL$_COV_DIRS$_NL" in
    *"$_NL$_PD$_NL"*) ;;
    *) _COV_DIRS="$_COV_DIRS$_NL$_PD" ;;
  esac
done
_COV_OUT=""
if [ "$PARADIGM_AVAILABLE" = "true" ] && [ -n "$_COV_DIRS" ]; then
  # PARADIGM_AUTO_FIX=1 files the uncovered dirs as one deduped purpose-coverage
  # task (#purpose-coverage-queue). The hook never writes .purpose stubs.
  _COV_QUEUE=""
  [ "$PARADIGM_AUTO_FIX" = "1" ] && _COV_QUEUE="--queue --source stop-hook"
  # One argument per directory, after `--` (_pm_cov_run): a name with a space, a `*` or a leading `-` is still one directory.
  _COV_OUT=$(_pm_cov_run "$_COV_DIRS") || _COV_OUT=""
fi
# "#queued\t<task id>" when --queue created a task.
_COV_TASK=""
case "$_NL$_COV_OUT" in
  *"$_NL#queued$_TAB"*) _COV_TASK=${_COV_OUT##*"#queued$_TAB"}; _COV_TASK=${_COV_TASK%%"$_NL"*} ;;
esac
case "$_COV_OUT" in
  *"${_TAB}covered${_TAB}"*|*"${_TAB}uncovered${_TAB}"*) _COV_SHARED=true ;;
  *) _COV_SHARED=false ;;
esac
_COV_NLW="$_NL$_COV_OUT$_NL"
if [ "$_COV_SHARED" = true ]; then _pm_count coverage_shared 1; else _pm_count coverage_shared 0; fi

# _covering_purpose <dir> — sets _CP to the .purpose that covers <dir>
# (repo-relative, as in $MODIFIED), or "" when nothing covers it.
_covering_purpose() {
  _CP=""
  if [ "$_COV_SHARED" = true ]; then
    _cov_rest=${_COV_NLW#*"$_NL$1$_TAB"}
    if [ "$_cov_rest" != "$_COV_NLW" ]; then
      _cov_line=${_cov_rest%%"$_NL"*}
      case "$_cov_line" in
        "covered$_TAB"*) _CP=${_cov_line#"covered$_TAB"} ;;
      esac
      return 0
    fi
  fi
  # Fallback: nearest .purpose in the ancestor chain (pre-8.0.4 rule).
  _cov_walk="$1"
  while [ "$_cov_walk" != "." ] && [ "$_cov_walk" != "" ] && [ "$_cov_walk" != "/" ]; do
    if [ -f "$_cov_walk/.purpose" ]; then
      _CP="$_cov_walk/.purpose"
      return 0
    fi
    _parent "$_cov_walk"; _cov_walk=$_PD
  done
  [ -f ".purpose" ] && _CP=".purpose"
  return 0
}

_pm_mark check1-purpose-coverage
# --- Check 1: Source files modified without .purpose updates ---
# Per directory: a directory whose source files were modified must have the
# .purpose that covers it (shared rule above) among the changed files. Updating
# some other Paradigm file (lore, an event log, portal.yaml, another .purpose)
# does not satisfy it. Content is not judged. Directories that nothing covers
# are Check 2's.
#
# "Changed" for the covering .purpose is wider than the judged set: the judged
# set ($MODIFIED) holds only files in the session's Write/Edit ledger, and a
# .purpose written through the MCP tool the block message recommends
# (paradigm_purpose add_component, ...) or through the shell is not in it. So
# the covering .purpose also counts when the working tree has it changed
# against HEAD, or new and untracked, and (when the session's start is known)
# it was written since the session started.
SOURCE_COUNT=0
# Files only delegated agents wrote (claude-code-stop.sh sets DELEGATED_ONLY, one
# path per line, before this file is sourced; Cursor leaves it empty). They are
# judged by every check but left out of the orchestration magnitude.
: "${DELEGATED_ONLY=}"
DELEGATED_SOURCE_COUNT=0
PARADIGM_COUNT=0
UNCOVERED_SOURCE_DIRS=""

# Changed tracked files in the whole tree: the Claude Code hook sets
# MODIFIED_ALL; other callers judge the whole tree already.
_PM_TREE_MODIFIED=${MODIFIED_ALL:-$MODIFIED}
# The session start marker, when it existed before this run (the Claude Code
# hook sets PM_STARTED_KNOWN; a marker the hook created a moment ago dates
# nothing).
_PM_STARTED_REF=""
if [ "${PM_STARTED_KNOWN:-false}" = "true" ] && [ -n "${STARTED:-}" ] && [ -f "$STARTED" ]; then
  _PM_STARTED_REF=$STARTED
fi

# The untracked files and the -newer answers are read once per run and kept as lines (9.0.2, D8): a
# git call or a find per changed file was most of the Stop hook's time on a large change set.
_PM_UNTRACKED_DONE=""; _PM_UNTRACKED=""; _PM_PUR_Y=$_NL; _PM_PUR_N=$_NL
# _purpose_updated <covering .purpose> — true when it is among the changed files.
_purpose_updated() {
  _is_modified "$1" && return 0
  [ -f "$1" ] || return 1
  case "$_NL$_PM_TREE_MODIFIED$_NL" in
    *"$_NL$1$_NL"*) ;;
    *)
      # Not a tracked change: new and untracked (never committed) still counts. One git call for the run.
      if [ -z "$_PM_UNTRACKED_DONE" ]; then
        _PM_UNTRACKED_DONE=1
        _PM_UNTRACKED="$_NL$(git -c core.quotePath=false ls-files --others --exclude-standard 2>/dev/null)$_NL"
      fi
      case "$_PM_UNTRACKED" in *"$_NL$1$_NL"*) ;; *) return 1 ;; esac
      ;;
  esac
  [ -z "$_PM_STARTED_REF" ] && return 0
  # two lists and a `case`: taking a value out of one long string with ${x#*key} costs milliseconds a call in bash
  case "$_PM_PUR_Y" in *"$_NL$1$_NL"*) return 0 ;; esac
  case "$_PM_PUR_N" in *"$_NL$1$_NL"*) return 1 ;; esac
  if [ -n "$(find "$1" -prune -newer "$_PM_STARTED_REF" 2>/dev/null)" ]; then _PM_PUR_Y="$_PM_PUR_Y$1$_NL"; return 0; fi
  _PM_PUR_N="$_PM_PUR_N$1$_NL"
  return 1
}
# _pm_route_hits <newline list of files> — the route-registration lines of those files, in one grep per 300
# files, then the three filters (comment lines, client calls, @example, @see), exactly as a grep per file
# applied them; each kept line starts with its file name and a colon (9.0.2, D8). The positional parameters
# are this function's own.
_pm_route_hits() {
  _prh_out=""
  _prh_rest=$1$_NL
  set --
  while [ -n "$_prh_rest" ]; do
    _prh_f=${_prh_rest%%"$_NL"*}; _prh_rest=${_prh_rest#*"$_NL"}
    [ -n "$_prh_f" ] && set -- "$@" "$_prh_f"
    if [ "$#" -ge 300 ] || { [ -z "$_prh_rest" ] && [ "$#" -gt 0 ]; }; then
      _prh_out="$_prh_out$(grep -nHE -e "$_PM_ROUTE_RE" -- "$@" 2>/dev/null \
          | grep -vE '^[^:]*:[0-9]+:[[:space:]]*(//|\*|/\*|<!--|#([^[]|$))' \
          | grep -vE "$_PM_CLIENT_RE" \
          | grep -vE '^[^:]*:[0-9]+:.*@(example|see)' || true)$_NL"
      set --
    fi
  done
  printf '%s' "$_prh_out"
}

_pm_lines_on "$MODIFIED"

for file in $MODIFIED; do _pm_lines_off
  case "$file" in
    .paradigm/*|*.purpose|portal.yaml)
      PARADIGM_COUNT=$((PARADIGM_COUNT + 1))
      ;;
    .warpline/*|*/.paradigm/*|*/.warpline/*|*.md|*.lock|*.log|.gitignore|.env*|*.json) ;;
    *)
      # An installed Paradigm hook script is generated (refreshed by hooks install
      # and migrate), not source: it counts for no threshold and no coverage.
      _pm_is_installed_hook "$file" && continue
      SOURCE_COUNT=$((SOURCE_COUNT + 1))
      case "$_NL$DELEGATED_ONLY$_NL" in
        *"$_NL$file$_NL"*) DELEGATED_SOURCE_COUNT=$((DELEGATED_SOURCE_COUNT + 1)) ;;
      esac
      _parent "$file"; src_dir=$_PD
      _covering_purpose "$src_dir"; covering=$_CP
      # No covering .purpose at all is Check 2's.
      if [ -n "$covering" ] && ! _purpose_updated "$covering"; then
        # One line per directory, naming the file to update.
        case "$_NL$UNCOVERED_SOURCE_DIRS$_NL" in
          *"$_NL$src_dir -> $covering$_NL"*) ;;
          *) UNCOVERED_SOURCE_DIRS="${UNCOVERED_SOURCE_DIRS:+$UNCOVERED_SOURCE_DIRS$_NL}$src_dir -> $covering" ;;
        esac
      fi
      ;;
  esac
done

_pm_count source "$SOURCE_COUNT"
_SEV=$(_check_severity "purpose-coverage" "block")
if [ "$_SEV" != "off" ] && [ -n "$UNCOVERED_SOURCE_DIRS" ]; then
  UNCOVERED_DIR_COUNT=0
  _UNCOVERED_LIST=""
  _pm_lines_on "$UNCOVERED_SOURCE_DIRS"
  for _d in $UNCOVERED_SOURCE_DIRS; do _pm_lines_off
    UNCOVERED_DIR_COUNT=$((UNCOVERED_DIR_COUNT + 1))
    _UNCOVERED_LIST="$_UNCOVERED_LIST
      $_d"
  done
  if [ "$_SEV" = "block" ]; then
    VIOLATIONS="$VIOLATIONS
  - You modified source files in $UNCOVERED_DIR_COUNT director(ies) without updating the .purpose that covers them
    (directory -> the .purpose to update):$_UNCOVERED_LIST
    Update each named .purpose for what changed (paradigm_purpose, or edit the file). Another Paradigm file does not count."
    VIOLATION_COUNT=$((VIOLATION_COUNT + 1))
  else
    ADVISORY="$ADVISORY
  - (warn) Source files in $UNCOVERED_DIR_COUNT director(ies) modified without .purpose updates
    (directory -> the .purpose to update):$_UNCOVERED_LIST"
  fi
fi

_pm_mark check2-purpose-exists
# --- Check 2: Modified source directories no .purpose documents (shared rule) ---
DIRS_WITHOUT_PURPOSE=""

_pm_lines_on "$MODIFIED"

for file in $MODIFIED; do _pm_lines_off
  case "$file" in
    .paradigm/*|.warpline/*|*/.paradigm/*|*/.warpline/*|*.md|*.lock|*.log|.gitignore|.env*|*.json|*.purpose|portal.yaml) continue ;;
  esac

  _pm_is_installed_hook "$file" && continue
  _parent "$file"; dir=$_PD
  _covering_purpose "$dir"

  if [ -z "$_CP" ]; then
    # Deduplicate directory names
    case "$DIRS_WITHOUT_PURPOSE" in
      *"$dir"*) ;;
      *) DIRS_WITHOUT_PURPOSE="$DIRS_WITHOUT_PURPOSE $dir" ;;
    esac
  fi
done

_SEV=$(_check_severity "purpose-exists" "block")
if [ "$_SEV" != "off" ] && [ -n "$DIRS_WITHOUT_PURPOSE" ]; then
  # Never write stubs into the tree. Under PARADIGM_AUTO_FIX=1 the resolver
  # call above filed these dirs as a purpose-coverage task; say so.
  _COV_QUEUED_NOTE=""
  if [ "$PARADIGM_AUTO_FIX" = "1" ]; then
    if [ -n "$_COV_TASK" ]; then
      _COV_QUEUED_NOTE="
    Queued for the Documentor as task $_COV_TASK (purpose-coverage)."
    else
      _COV_QUEUED_NOTE="
    Already queued for the Documentor (open purpose-coverage task), or queueing was unavailable."
    fi
  fi
  if [ "$_SEV" = "block" ]; then
    VIOLATIONS="$VIOLATIONS
  - These directories have modified source files but no .purpose documents them:
   $DIRS_WITHOUT_PURPOSE
    Give each its own .purpose (paradigm_purpose op: init + add_component), or name its files
    or path in an ancestor .purpose. Placeholder stubs (TODO-only, auto-generated) do not count.$_COV_QUEUED_NOTE"
    VIOLATION_COUNT=$((VIOLATION_COUNT + 1))
  else
    ADVISORY="$ADVISORY
  - (warn) Directories with modified source files that no .purpose documents:
   $DIRS_WITHOUT_PURPOSE$_COV_QUEUED_NOTE"
  fi
fi

_pm_mark check3-portal-routes
# --- Check 3: Route patterns added without portal.yaml ---
_SEV=$(_check_severity "portal-gates" "block")
if [ "$_SEV" != "off" ]; then
  if [ -f "portal.yaml" ] || echo "$MODIFIED" | grep -q "portal.yaml"; then
    : # portal.yaml exists or was modified — OK
  else
    # Does any modified file REGISTER a route? A route registration is a call
    # on a router with a string path as its first argument, or a routing
    # decorator/attribute:
    #   app.get('/orders', ...)   router.post("/orders/:id", ...)   @app.route("/x")
    #   r.GET("/x", h)   http.HandleFunc("/x", h)   @Get(':id')   #[get("/x")]
    #   .route("/x", get(handler))
    # A method named get/delete on anything else is not one: the 9.0 phase 1
    # measurement blocked on `bySku.get(skuKey(sku))`, a Map lookup. A call on
    # an HTTP client (axios.get('/api/x')) is a request, not a route.
    # Skip: test/spec/fixture files, and comment lines.
    _PM_ROUTE_RE='(^|[^A-Za-z0-9_$])[A-Za-z_$][A-Za-z0-9_$]*\.(get|post|put|patch|delete|head|options|all|route)[[:space:]]*\([[:space:]]*["'"'"'`]/|\.route[[:space:]]*\([[:space:]]*"/|\.(GET|POST|PUT|PATCH|DELETE|Any|Handle|HandleFunc)[[:space:]]*\([[:space:]]*"/|@(Get|Post|Put|Patch|Delete|All)[[:space:]]*\(|#\[(actix_web::)?(get|post|put|patch|delete)[[:space:]]*\('
    _PM_CLIENT_RE='(^|[^A-Za-z0-9_$])(axios|client|http|https|httpClient|request|requests|got|ky|superagent|supertest|session|agent|fetcher|api|\$http)\.(get|post|put|patch|delete|head|options)[[:space:]]*\('
    ROUTE_FILES=""
    # One grep for all the candidate files, and the same three filters once (9.0.2, D8): a grep per changed
    # file was four processes each. A line keeps its file name, so the files that keep a line are the ones listed.
    _rt_cands=""
    _pm_lines_on "$MODIFIED"
    for file in $MODIFIED; do _pm_lines_off
      # Skip test, spec, and fixture files entirely
      case "$file" in
        *test*|*spec*|*fixture*|*__tests__*|*__mocks__*|*.test.*|*.spec.*) continue ;;
      esac
      case "$file" in
        *.ts|*.js|*.tsx|*.jsx|*.mjs|*.cjs|*.py|*.rs|*.go)
          if [ -f "$file" ]; then _rt_cands="$_rt_cands$file$_NL"; fi
          ;;
      esac
    done
    if [ -n "$_rt_cands" ]; then
      _rt_hits=$(_pm_route_hits "$_rt_cands")
      # The files that keep a line, by name (the text before the first colon of each kept line)
      _rt_names=$_NL
      _rt_rest=$_rt_hits$_NL   # the command substitution above dropped the last newline
      while [ -n "$_rt_rest" ]; do
        _rt_l=${_rt_rest%%"$_NL"*}; _rt_rest=${_rt_rest#*"$_NL"}
        [ -n "$_rt_l" ] || continue
        _rt_n=${_rt_l%%:*}
        case "$_rt_names" in *"$_NL$_rt_n$_NL"*) ;; *) _rt_names="$_rt_names$_rt_n$_NL" ;; esac
      done
      # the candidates in their order, the ones that kept a line
      _rt_rest=$_rt_cands
      while [ -n "$_rt_rest" ]; do
        file=${_rt_rest%%"$_NL"*}; _rt_rest=${_rt_rest#*"$_NL"}
        [ -n "$file" ] || continue
        case "$_rt_names" in *"$_NL$file$_NL"*) ROUTE_FILES="$ROUTE_FILES $file" ;; esac
      done
    fi

    if [ -n "$ROUTE_FILES" ]; then
      if [ "$_SEV" = "block" ]; then
        VIOLATIONS="$VIOLATIONS
  - Route/endpoint patterns found in modified files but no portal.yaml exists:
   $ROUTE_FILES
    Create portal.yaml with gate definitions. Use paradigm_gates_for_route for suggestions."
        VIOLATION_COUNT=$((VIOLATION_COUNT + 1))
      else
        ADVISORY="$ADVISORY
  - (warn) Route/endpoint patterns found without portal.yaml:
   $ROUTE_FILES"
      fi
    fi
  fi
fi

_pm_mark check4-aspect-anchors
# --- Check 4: Aspect anchor files that no longer exist ---
_SEV=$(_check_severity "aspect-anchors" "block")
if [ "$_SEV" != "off" ] && [ -n "$PURPOSE_PATHS" ]; then
  # ONE awk pass extracts every (purpose file, anchor) pair; the shell then only
  # runs builtin `[ -f ]` tests. The old loop forked echo|sed|sed|tr for every
  # anchor line — 10,817 lines x 4 processes = 30 s on a large repo.
  # Extraction rules are unchanged: a line containing "anchors:" opens an
  # anchor list; a line containing "- " inside it is an anchor (text after the
  # LAST "- ", cut at the first ":", spaces removed); any other line closes it.
  _ANCHOR_PAIRS=$(awk '
    FNR == 1 { in_a = 0 }
    index($0, "anchors:") { in_a = 1; next }
    index($0, "- ") {
      if (in_a) {
        a = $0; sub(/.*- /, "", a); sub(/:.*/, "", a); gsub(/ /, "", a)
        if (a != "") print FILENAME "\t" a
      }
      next
    }
    { in_a = 0 }
  ' $PURPOSE_PATHS 2>/dev/null)
  _TAB=$(printf '\t')
  _ANCHOR_N=0
  while IFS="$_TAB" read -r purpose_file anchor_path; do
    [ -n "$anchor_path" ] || continue
    _ANCHOR_N=$((_ANCHOR_N + 1))
    _parent "$purpose_file"; purpose_dir=$_PD
    # Try relative to .purpose dir first, then project root
    if [ ! -f "$purpose_dir/$anchor_path" ] && [ ! -f "./$anchor_path" ]; then
      # Both strings come from the repository: printed cleaned and capped.
      _pm_clean "$anchor_path"; anchor_path=$PM_CLEAN
      _pm_clean "$purpose_file"; purpose_file=$PM_CLEAN
      if [ "$_SEV" = "block" ]; then
        VIOLATIONS="$VIOLATIONS
  - Aspect anchor '$anchor_path' in $purpose_file does not exist.
    Update the anchor or remove the stale aspect."
        VIOLATION_COUNT=$((VIOLATION_COUNT + 1))
      else
        ADVISORY="$ADVISORY
  - (warn) Aspect anchor '$anchor_path' in $purpose_file does not exist."
      fi
    fi
  done <<ANCHOREOF
$_ANCHOR_PAIRS
ANCHOREOF
  _pm_count anchors "$_ANCHOR_N"
fi

_pm_mark check5-purpose-freshness
# --- Check 5: Per-directory .purpose freshness ---
# Uses .pending-review if available, plus a git-based fallback that cross-references
# modified source files against .purpose modification times.
PENDING_FILE=".paradigm/.pending-review"
STALE_PURPOSES=""

# Helper: record a stale .purpose (deduplicating)
_record_stale_purpose() {
  _cov="$1"
  case "$STALE_PURPOSES" in
    *"$_cov"*) ;;
    *) STALE_PURPOSES="$STALE_PURPOSES $_cov" ;;
  esac
}

# Strategy A: Use .pending-review tracking file if present
if [ -f "$PENDING_FILE" ]; then
  _PENDING_N=0
  while IFS= read -r tracked_file; do
    [ -z "$tracked_file" ] && continue
    # Cid's debrief appends JSON queue entries for the Documentor; they are
    # not file paths, so they never mark a .purpose stale.
    case "$tracked_file" in "{"*) continue ;; esac
    _PENDING_N=$((_PENDING_N + 1))
    # Find covering .purpose for this tracked file
    _parent "$tracked_file"; check_dir=$_PD
    covering_purpose=""
    while [ "$check_dir" != "." ] && [ "$check_dir" != "" ] && [ "$check_dir" != "/" ]; do
      if [ -f "$check_dir/.purpose" ]; then
        covering_purpose="$check_dir/.purpose"
        break
      fi
      _parent "$check_dir"; check_dir=$_PD
    done
    if [ -z "$covering_purpose" ] && [ -f ".purpose" ]; then
      covering_purpose=".purpose"
    fi
    # Check if covering .purpose was also modified
    if [ -n "$covering_purpose" ]; then
      if ! _is_modified "$covering_purpose"; then
        _record_stale_purpose "$covering_purpose"
      fi
    fi
  done < "$PENDING_FILE"
  _pm_count pending_review "$_PENDING_N"
fi

# Strategy B: Git-based fallback — for each modified source file, check whether
# its covering .purpose was modified more recently (by filesystem mtime).
# This catches cases where .pending-review is missing or out of sync.
_STALE_P=""; _STALE_F=""
# _stale_flush — records _STALE_P as stale when its newest source (_STALE_F) is newer in whole seconds: -nt can be
# finer, and a .purpose written in the same second as its source is up to date. GNU stat first: on Linux
# `stat -f` succeeds with file system output, not a time.
_stale_flush() {
  [ -n "$_STALE_F" ] && command -v stat >/dev/null 2>&1 || { _STALE_F=""; return 0; }
  src_mtime=$(stat -c %Y -- "$_STALE_F" 2>/dev/null || stat -f %m -- "$_STALE_F" 2>/dev/null || echo 0)
  purpose_mtime=$(stat -c %Y -- "$_STALE_P" 2>/dev/null || stat -f %m -- "$_STALE_P" 2>/dev/null || echo 0)
  if [ "$src_mtime" -gt "$purpose_mtime" ] 2>/dev/null; then _record_stale_purpose "$_STALE_P"; fi
  _STALE_F=""
  return 0
}
_pm_lines_on "$MODIFIED"
for file in $MODIFIED; do _pm_lines_off
  case "$file" in
    .paradigm/*|.warpline/*|*/.paradigm/*|*/.warpline/*|*.md|*.lock|*.log|.gitignore|.env*|*.json|*.purpose|portal.yaml) continue ;;
  esac
  [ -f "$file" ] || continue
  _pm_is_installed_hook "$file" && continue

  # Find covering .purpose
  _parent "$file"; check_dir=$_PD
  covering_purpose=""
  while [ "$check_dir" != "." ] && [ "$check_dir" != "" ] && [ "$check_dir" != "/" ]; do
    if [ -f "$check_dir/.purpose" ]; then
      covering_purpose="$check_dir/.purpose"
      break
    fi
    _parent "$check_dir"; check_dir=$_PD
  done
  if [ -z "$covering_purpose" ] && [ -f ".purpose" ]; then
    covering_purpose=".purpose"
  fi
  [ -n "$covering_purpose" ] || continue

  # Skip if .purpose was in the modified list (already updated this session)
  _is_modified "$covering_purpose" && continue

  # Compare modification times: if source file is newer than .purpose, it's stale
  if [ -f "$covering_purpose" ]; then
    # Only the newest source of each .purpose is kept here, by the builtin -nt (9.0.2, D8); _stale_flush reads the
    # times once for it. A list that goes back and forth between folders flushes more often, with the same answer.
    [ "$covering_purpose" = "$_STALE_P" ] || { _stale_flush; _STALE_P=$covering_purpose; }
    [ "$file" -nt "$covering_purpose" ] || continue
    if [ -z "$_STALE_F" ] || [ "$file" -nt "$_STALE_F" ]; then _STALE_F=$file; fi
  fi
done
_stale_flush

_SEV=$(_check_severity "purpose-freshness" "warn")
if [ "$_SEV" != "off" ] && [ -n "$STALE_PURPOSES" ]; then
  if [ "$_SEV" = "block" ]; then
    VIOLATIONS="$VIOLATIONS
  - These .purpose files cover modified source code but were NOT updated:
   $STALE_PURPOSES
    Update each with: #components, ~aspects (with anchors), !signals, \$flows, ^gates."
    VIOLATION_COUNT=$((VIOLATION_COUNT + 1))
  else
    ADVISORY="$ADVISORY
  - (warn) These .purpose files cover modified source code but were NOT updated:
   $STALE_PURPOSES"
  fi
fi

_pm_mark check6-aspect-advisory
# --- Check 6: Aspect coverage advisory ---
_SEV=$(_check_severity "aspect-advisory" "warn")
if [ "$_SEV" != "off" ]; then
  HAS_ASPECTS=false
  _pm_lines_on "$PURPOSE_PATHS"
  for purpose_file in $PURPOSE_PATHS; do _pm_lines_off
    if grep -qE '^\s*~' "$purpose_file" 2>/dev/null; then
      HAS_ASPECTS=true
      break
    fi
  done

  if [ "$HAS_ASPECTS" = true ] && [ "$SOURCE_COUNT" -gt 0 ]; then
    ASPECT_UPDATED=false
    _pm_lines_on "$MODIFIED"
    for file in $MODIFIED; do _pm_lines_off
      case "$file" in
        *.purpose)
          if grep -qE '^\s*~|anchors:|applies-to:' "$file" 2>/dev/null; then
            ASPECT_UPDATED=true
            break
          fi
          ;;
      esac
    done

    # v6.0.4: emit only when a compliance archetype is rostered (Rune owns aspect
    # advisories). Detection above runs unconditionally for data-continuity
    # symmetry with Check 10; only the user-facing emission is gated.
    if [ "$ASPECT_UPDATED" = false ] && [ "$HAS_COMPLIANCE_CLAIMANT" = "true" ]; then
      ADVISORY="$ADVISORY
  - (aspects) This project defines ~aspects with code anchors. Check if existing
    ~aspects need updated anchors or applies-to patterns."
    fi
  fi
fi

_pm_mark check7-lore
# --- Check 7: Lore entry expected for significant sessions ---
_SEV=$(_check_severity "lore-required" "block")
if [ "$_SEV" != "off" ] && [ "$SOURCE_COUNT" -ge 3 ] && [ -d ".paradigm/lore" ]; then
  LORE_RECORDED=false

  # Check git diff first (covers staged/committed lore)
  _pm_lines_on "$MODIFIED"
  for file in $MODIFIED; do _pm_lines_off
    case "$file" in
      .paradigm/lore/entries/*.yaml|.paradigm/lore/entries/*/*.yaml|.paradigm/lore/entries/*.lore|.paradigm/lore/entries/*/*.lore)
        LORE_RECORDED=true
        break
        ;;
    esac
  done

  # A lore entry this session wrote to disk without Write/Edit (the MCP tool
  # writes it, so it is in no ledger). 9.0: it must be newer than this
  # session's start marker (`started` in the session's machine-home folder). Until 9.0 any file under
  # today's date folder counted, so another session's entry, or one from this
  # morning, satisfied the check for work it never described.
  # lore-recorded (the machine home's hook state) is touched by the lore writer
  # on every record, so an entry kept in the private lore home (outside the
  # repo) counts too.
  # No session start (older hosts, Cursor): the judged set is the whole tree's
  # uncommitted changes, so an uncommitted lore entry is the same scope.
  if [ "$LORE_RECORDED" = false ]; then
    _LORE_SINCE=""
    _LORE_MARK=""
    if [ -n "${PM_SID:-}" ] && command -v _pm_state_dir >/dev/null 2>&1 && { [ -n "${PM_ST:-}" ] || _pm_state_dir "${CWD:-$PWD}"; } && [ -f "$PM_ST/$PM_SID/started" ]; then
      _LORE_SINCE="$PM_ST/$PM_SID/started"
      [ -f "$PM_MH/hooks/lore-recorded" ] && [ ! -L "$PM_MH/hooks/lore-recorded" ] && _LORE_MARK="$PM_MH/hooks/lore-recorded"
    fi
    if [ -n "$_LORE_SINCE" ]; then
      _LORE_NEW=$(find .paradigm/lore/entries ${_LORE_MARK:+"$_LORE_MARK"} -type f \( -name "*.yaml" -o -name "*.lore" -o -name "lore-recorded" \) -newer "$_LORE_SINCE" 2>/dev/null | head -1)
      [ -n "$_LORE_NEW" ] && LORE_RECORDED=true
    elif [ -n "$(git status --porcelain --untracked-files=all -- .paradigm/lore/entries 2>/dev/null | head -1)" ]; then
      LORE_RECORDED=true
    fi
  fi

  if [ "$LORE_RECORDED" = false ]; then
    if [ "$PARADIGM_AUTO_FIX" = "1" ]; then
      # Auto-fix: create a stub lore entry with modified file info
      TODAY=$(date -u +"%Y-%m-%d" 2>/dev/null || date +"%Y-%m-%d")
      LORE_TIMESTAMP=$(date -u +"%H%M%S" 2>/dev/null || date +"%H%M%S")
      LORE_DIR=".paradigm/lore/entries/$TODAY"
      LORE_ID="L-${TODAY}-auto-${LORE_TIMESTAMP}"
      LORE_FILE="$LORE_DIR/${LORE_ID}.yaml"
      # The stub is written into the repository: never through a symbolic link
      # at any folder on the way, and never over a file that is already there.
      _LORE_OK=true
      for _lp in .paradigm .paradigm/lore .paradigm/lore/entries "$LORE_DIR"; do
        [ -L "$_lp" ] && _LORE_OK=false
      done
      [ "$_LORE_OK" = true ] && mkdir -p "$LORE_DIR" 2>/dev/null
      { [ -L "$LORE_DIR" ] || [ -L "$LORE_FILE" ] || [ -e "$LORE_FILE" ]; } && _LORE_OK=false

      # Extract symbols from modified file paths (directory basenames as component names)
      LORE_SYMBOLS=""
      _pm_lines_on "$MODIFIED"
      for file in $MODIFIED; do _pm_lines_off
        case "$file" in
          .paradigm/*|.warpline/*|*/.paradigm/*|*/.warpline/*|*.md|*.lock|*.log|.gitignore|.env*|*.json|*.purpose|portal.yaml) continue ;;
        esac
        sym_dir=$(basename "$(dirname "$file")")
        case "$LORE_SYMBOLS" in
          *"#$sym_dir"*) ;;
          *) LORE_SYMBOLS="$LORE_SYMBOLS \"#$sym_dir\"" ;;
        esac
      done

      [ "$_LORE_OK" = true ] && ( set -C; cat > "$LORE_FILE" ) 2>/dev/null <<LOREEOF
id: "$LORE_ID"
type: agent-session
title: "Auto-recorded session — $SOURCE_COUNT files modified"
summary: "Session modified $SOURCE_COUNT source files. Auto-recorded by stop hook."
symbols_touched: [$(echo $LORE_SYMBOLS | sed 's/^ //')]
timestamp: "$(date -u +"%Y-%m-%dT%H:%M:%SZ" 2>/dev/null || date +"%Y-%m-%dT%H:%M:%SZ")"
LOREEOF
      AUTO_FIXED="$AUTO_FIXED
  - Created stub lore entry $LORE_ID (update with real summary)"
      AUTO_FIX_COUNT=$((AUTO_FIX_COUNT + 1))
    elif [ "$_SEV" = "block" ]; then
      VIOLATIONS="$VIOLATIONS
  - You modified $SOURCE_COUNT source files but recorded no lore entry.
    Record your session: paradigm_lore (op: record) (MCP) or paradigm lore record (CLI).
    Include: type, title, summary, and symbols_touched."
      VIOLATION_COUNT=$((VIOLATION_COUNT + 1))
    else
      ADVISORY="$ADVISORY
  - (warn) $SOURCE_COUNT source files modified without a lore entry."
    fi
  fi
fi

_pm_mark compliance-check-cli
# --- Checks 8, 10, 11: Unified compliance check (single Node.js process) ---
# Replaces 3 separate subprocess calls (habits check, drift check, portal check)
# with a single `paradigm compliance-check` invocation.
#
# v5.37.12 fail-closed fix (security audit 2026-04-22, Scenario D):
# the prior `|| true` swallowed non-zero exits, which masked every upstream
# failure mode (missing binary, corrupt index, uncaught exception on malformed
# portal.yaml). On non-zero exit we now record the exit code and block with
# an explicit "compliance check failed to run" violation — never silently
# fall through to the habits-only branch.
COMPLIANCE_RESULT=""
COMPLIANCE_EXIT=0
if [ "$PARADIGM_GENERATED_ONLY" = "true" ]; then
  # Generated-state scope: habits, drift and portal gates all read code
  # changes; none happened. The next turn that changes code runs the full pass.
  :
elif [ "$PARADIGM_AVAILABLE" = "true" ]; then
  # PARADIGM_SESSION_ID scopes the habit context to this session: its ledger,
  # the files changed since it started, the tool calls and lore recorded since
  # (core/habits/session-context.ts). Empty for a host with no session id; the
  # habits that need a session fact then answer `unknown`.
  # Exported inside the substitution's subshell: $PARADIGM_BIN may be a shell
  # function, where a VAR=value prefix is not reliably exported to its child.
  COMPLIANCE_RESULT=$(PARADIGM_SESSION_ID="${PM_SID:-}"; export PARADIGM_SESSION_ID; $PARADIGM_BIN compliance-check --json --auto-heal --trigger on-stop 2>/dev/null)
  COMPLIANCE_EXIT=$?
else
  # No binary available at all — mark as unavailable, not as silent success.
  # (The npx-degrade branch is gone: it masked "not installed" as a run. The
  # loud missing-CLI banner + fail-closed violation are emitted upfront.)
  COMPLIANCE_EXIT=127
fi

# Fail-closed: non-zero exit MUST block the stop hook. The prior behavior
# silently dropped this signal via `|| true`.
# Only fires when the CLI is PRESENT (catches a present-but-crashing CLI). The
# absent-CLI case is already reported once, with an actionable install hint, by
# the upfront missing-CLI enforcement block above — gating on PARADIGM_AVAILABLE
# here avoids a redundant, misleading "run paradigm compliance-check manually"
# violation when the CLI does not exist to run.
#
# A non-zero exit that CARRIES A RESULT is not a failure to run:
# compliance-check exits 1 when it found something (a blocking habit, drift, a
# gate used and not declared) and prints the result all the same; Checks 8, 10
# and 11 below read it. Saying "failed to run (exit 1)" beside the habit that
# blocked was a second, false finding (9.0 phase 1 measurement). The command
# did not run only when it left no result.
_PM_COMPLIANCE_REPORTED=false
case "$COMPLIANCE_RESULT" in *'"violations"'*) _PM_COMPLIANCE_REPORTED=true ;; esac
_SEV_COMPLIANCE_RUN=$(_check_severity "portal-compliance" "block")
if [ "$PARADIGM_AVAILABLE" = "true" ] && [ "$COMPLIANCE_EXIT" -ne 0 ] && [ "$_PM_COMPLIANCE_REPORTED" != "true" ] && [ "$_SEV_COMPLIANCE_RUN" != "off" ]; then
  if [ "$_SEV_COMPLIANCE_RUN" = "block" ]; then
    VIOLATIONS="$VIOLATIONS
  - paradigm compliance-check failed to run (exit $COMPLIANCE_EXIT).
    Refusing to complete session. Run 'paradigm compliance-check' manually
    to see the error. If portal.yaml is malformed, run 'paradigm doctor'."
    VIOLATION_COUNT=$((VIOLATION_COUNT + 1))
  else
    ADVISORY="$ADVISORY
  - (warn) paradigm compliance-check failed to run (exit $COMPLIANCE_EXIT)."
  fi
fi

if [ -n "$COMPLIANCE_RESULT" ]; then
  # --- Check 8: Blocking habits (from unified result) ---
  _SEV=$(_check_severity "habits-blocking" "block")
  if [ "$_SEV" != "off" ] && [ -f ".paradigm/.habits-blocking" ] && [ ! -L ".paradigm/.habits-blocking" ]; then
    # A file in the repository: its first 2,000 bytes, as one cleaned line of at most 200 characters.
    _pm_clean "$(head -c 2000 ".paradigm/.habits-blocking" 2>/dev/null)"
    HABITS_BLOCKING=$PM_CLEAN
    if [ "$_SEV" = "block" ]; then
      VIOLATIONS="$VIOLATIONS
  - Blocking habit(s) not satisfied:
    $HABITS_BLOCKING
    Fix: satisfy the habit(s), or change severity to 'warn' in .paradigm/habits.yaml to make advisory."
      VIOLATION_COUNT=$((VIOLATION_COUNT + 1))
    else
      ADVISORY="$ADVISORY
  - (warn) Blocking habit(s) not satisfied: $HABITS_BLOCKING"
    fi
  fi

  # --- Check 8b: `warn` habits this Stop found missed ---
  # compliance-check leaves them in .paradigm/.habits-warned (one line each,
  # written fresh or removed on every on-stop run). Until 9.0 nothing read a
  # warn result, so the level reached nobody.
  if [ "$_SEV" != "off" ] && [ -s ".paradigm/.habits-warned" ] && [ ! -L ".paradigm/.habits-warned" ]; then
    # A file in the repository: five lines at most, each printable ASCII and at most 200 characters.
    HABITS_WARNED=$(head -5 ".paradigm/.habits-warned" | LC_ALL=C tr -cd '\n -~' | cut -c1-200 | sed 's/^/    /')
    ADVISORY="$ADVISORY
  - (warn) Habit(s) not followed:
$HABITS_WARNED"
  fi

  # --- Check 10: Aspect drift (from unified result) ---
  _SEV=$(_check_severity "drift-detection" "block")
  DRIFTED_COUNT=$(echo "$COMPLIANCE_RESULT" | grep -o '"driftedCount":[0-9]*' | sed 's/.*://')
  HEALED_COUNT=$(echo "$COMPLIANCE_RESULT" | grep -o '"healedCount":[0-9]*' | sed 's/.*://')

  if [ -n "$HEALED_COUNT" ] && [ "$HEALED_COUNT" -gt 0 ] 2>/dev/null; then
    echo "[paradigm] Auto-healed $HEALED_COUNT shifted anchor(s)." >&2
  fi

  # v6.0.4: drift emission gated on compliance archetype being rostered (Rune
  # owns aspect-drift policy). DRIFTED_COUNT compute above stays unconditional
  # so it still flows to compliance-history.jsonl for Loid's data continuity.
  # NOTE: gate placement matters — invocation (lines ~538-547) and the
  # v5.37.12 fail-closed audit fix (lines ~549-563) MUST stay outside this
  # guard. Only the user-facing emission is gated.
  if [ "$HAS_COMPLIANCE_CLAIMANT" = "true" ] && [ "$_SEV" != "off" ] && [ -n "$DRIFTED_COUNT" ] && [ "$DRIFTED_COUNT" -gt 0 ] 2>/dev/null; then
    if [ "$_SEV" = "block" ]; then
      VIOLATIONS="$VIOLATIONS
  - $DRIFTED_COUNT aspect anchor(s) have drifted (content genuinely changed).
    Run paradigm_aspect (op: check) to review. Update anchors in .purpose files."
      VIOLATION_COUNT=$((VIOLATION_COUNT + 1))
    else
      ADVISORY="$ADVISORY
  - (warn) $DRIFTED_COUNT aspect anchor(s) have drifted."
    fi
  fi

  # --- Check 11: Portal gate compliance (from unified result) ---
  _SEV=$(_check_severity "portal-compliance" "block")
  UNDECLARED=$(echo "$COMPLIANCE_RESULT" | grep -o '"usedButUndeclaredCount":[0-9]*' | sed 's/.*://')

  # v5.37.12: detect unparseable-portal sentinel (classifier, not a gate name).
  # checkPortalCompliance emits `__portal_unparseable__` in usedButUndeclared
  # to force a block when portal.yaml fails to parse. We never render the
  # sentinel or the raw YAMLException to the user — only a redacted class.
  PORTAL_ERR_CLASS=$(echo "$COMPLIANCE_RESULT" | grep -o '"errorClass":"[^"]*"' | head -1 | sed 's/.*"errorClass":"\([^"]*\)".*/\1/')

  if [ "$_SEV" != "off" ] && [ -n "$UNDECLARED" ] && [ "$UNDECLARED" -gt 0 ] 2>/dev/null; then
    UNDECLARED_LIST=$(echo "$COMPLIANCE_RESULT" | grep -o '"usedButUndeclared":\[[^]]*\]' | sed 's/.*\[//;s/\].*//;s/"//g')
    # Strip the unparseable-portal sentinel from the user-visible list.
    CLEAN_LIST=$(echo "$UNDECLARED_LIST" | sed 's/__portal_unparseable__,//g; s/,__portal_unparseable__//g; s/__portal_unparseable__//g')
    # Gate names found in the code and the parser's error class: printed cleaned and capped.
    _pm_clean "$CLEAN_LIST"; CLEAN_LIST=$PM_CLEAN
    _pm_clean_id "$PORTAL_ERR_CLASS"; PORTAL_ERR_CLASS=$PM_CLEAN

    if echo "$UNDECLARED_LIST" | grep -q '__portal_unparseable__'; then
      # Portal unparseable path — redacted message, classifier only.
      if [ "$_SEV" = "block" ]; then
        VIOLATIONS="$VIOLATIONS
  - portal.yaml unparseable${PORTAL_ERR_CLASS:+ ($PORTAL_ERR_CLASS)}.
    Run 'paradigm doctor' locally for line-specific details.
    Fix the YAML error or run 'paradigm portal check'."
        VIOLATION_COUNT=$((VIOLATION_COUNT + 1))
      else
        ADVISORY="$ADVISORY
  - (warn) portal.yaml unparseable${PORTAL_ERR_CLASS:+ ($PORTAL_ERR_CLASS)} — run 'paradigm doctor'."
      fi
    elif [ -n "$CLEAN_LIST" ]; then
      # Real undeclared gates — existing behavior.
      if [ "$_SEV" = "block" ]; then
        VIOLATIONS="$VIOLATIONS
  - $UNDECLARED gate(s) used in code but not declared in portal.yaml:
    $CLEAN_LIST
    Add them to portal.yaml or use paradigm_purpose (op: portal_add_gate)."
        VIOLATION_COUNT=$((VIOLATION_COUNT + 1))
      else
        ADVISORY="$ADVISORY
  - (warn) $UNDECLARED gate(s) used in code but not declared in portal.yaml: $CLEAN_LIST"
      fi
    fi
  fi
elif [ "$PARADIGM_GENERATED_ONLY" != "true" ]; then
  # Fallback: check habits blocking marker even if compliance-check unavailable
  _SEV=$(_check_severity "habits-blocking" "block")
  if [ "$_SEV" != "off" ] && [ -f ".paradigm/.habits-blocking" ] && [ ! -L ".paradigm/.habits-blocking" ]; then
    # A file in the repository: its first 2,000 bytes, as one cleaned line of at most 200 characters.
    _pm_clean "$(head -c 2000 ".paradigm/.habits-blocking" 2>/dev/null)"
    HABITS_BLOCKING=$PM_CLEAN
    if [ "$_SEV" = "block" ]; then
      VIOLATIONS="$VIOLATIONS
  - Blocking habit(s) not satisfied:
    $HABITS_BLOCKING
    Fix: satisfy the habit(s), or change severity to 'warn' in .paradigm/habits.yaml to make advisory."
      VIOLATION_COUNT=$((VIOLATION_COUNT + 1))
    else
      ADVISORY="$ADVISORY
  - (warn) Blocking habit(s) not satisfied: $HABITS_BLOCKING"
    fi
  fi
fi

_pm_mark check9-required-patterns
# --- Check 9: Purpose-required patterns from config.yaml ---
_SEV=$(_check_severity "purpose-required-patterns" "block")
CONFIG_FILE=".paradigm/config.yaml"
if [ "$_SEV" != "off" ] && [ -f "$CONFIG_FILE" ]; then
  MISSING_REQUIRED=""
  in_section=false
  current_pattern=""

  while IFS= read -r line; do
    # Detect start of purpose-required section
    case "$line" in
      "purpose-required:"*|"  purpose-required:"*)
        in_section=true
        continue
        ;;
    esac

    if [ "$in_section" = true ]; then
      # Check if we've left the section (new top-level or same-level key)
      case "$line" in
        "  - pattern:"*)
          current_pattern=$(echo "$line" | sed 's/.*pattern:[[:space:]]*//' | tr -d '"' | tr -d "'")
          ;;
        "    depth:"*)
          # We have pattern + depth — validate
          if [ -n "$current_pattern" ]; then
            _pm_req_expand "$current_pattern"
            current_pattern=""
          fi
          ;;
        [a-z]*|[A-Z]*)
          # New top-level key — end of section
          # Handle last pattern if depth wasn't specified
          if [ -n "$current_pattern" ]; then
            _pm_req_expand "$current_pattern"
            current_pattern=""
          fi
          in_section=false
          ;;
      esac
    fi
  done < "$CONFIG_FILE"

  # Handle last pattern if file ended while in section
  if [ "$in_section" = true ] && [ -n "$current_pattern" ]; then
    _pm_req_expand "$current_pattern"
  fi

  # Patterns that were not used, said once (a count only: the pattern text is the repository's).
  if [ "$_REQ_IGNORED" -gt 0 ]; then
    ADVISORY="$ADVISORY
  - (warn) $_REQ_IGNORED purpose-required pattern(s) in .paradigm/config.yaml were ignored: a pattern must be a relative path inside the project (no leading /, no .., at most 4 wildcards)."
  fi

  if [ -n "$MISSING_REQUIRED" ]; then
    # Never write stubs into the tree. Under PARADIGM_AUTO_FIX=1 file the dirs
    # as a purpose-coverage task (own .purpose required) and say so.
    _REQ_QUEUED_NOTE=""
    if [ "$PARADIGM_AUTO_FIX" = "1" ] && [ "$PARADIGM_AVAILABLE" = "true" ]; then
      # One argument per directory, after `--` (_pm_cov_run).
      _COV_QUEUE_SAVE=${_COV_QUEUE:-}
      _COV_QUEUE="--require-own --queue --source stop-hook-purpose-required"
      _REQ_OUT=$(_pm_cov_run "$MISSING_REQUIRED") || _REQ_OUT=""
      _COV_QUEUE=$_COV_QUEUE_SAVE
      case "$_NL$_REQ_OUT" in
        *"$_NL#queued$_TAB"*)
          _REQ_TASK=${_REQ_OUT##*"#queued$_TAB"}; _REQ_TASK=${_REQ_TASK%%"$_NL"*}
          _REQ_QUEUED_NOTE="
    Queued for the Documentor as task $_REQ_TASK (purpose-coverage)." ;;
      esac
    fi
    # Printed on one line, at most 600 characters of names (each already [A-Za-z0-9._/@+-]).
    _pm_clean "$MISSING_REQUIRED" 600
    MISSING_REQUIRED=" $PM_CLEAN"
    if [ "$_SEV" = "block" ]; then
      VIOLATIONS="$VIOLATIONS
  - These directories match purpose-required patterns but have no .purpose file:
   $MISSING_REQUIRED
    Create .purpose files: paradigm_purpose (op: init) + paradigm_purpose (op: add_component).$_REQ_QUEUED_NOTE"
      VIOLATION_COUNT=$((VIOLATION_COUNT + 1))
    else
      ADVISORY="$ADVISORY
  - (warn) Directories matching purpose-required patterns without .purpose file:
   $MISSING_REQUIRED$_REQ_QUEUED_NOTE"
    fi
  fi
fi


_pm_mark check13-orchestration
# _pm_async_fresh DIR — prints how many background-agent marks (<agent>.async) in DIR are
# no older than 30 minutes. A mark older than that is absent (9.0.1): an agent the
# coordinator stopped never returns, so the mark is removed here, not counted.
_pm_async_fresh() {
  _AF_N=0
  for _AF_F in "$1"/*.async; do
    [ -f "$_AF_F" ] || continue
    if [ -n "$(find "$_AF_F" -prune -mmin +30 2>/dev/null)" ]; then
      rm -f "$_AF_F" 2>/dev/null
    else
      _AF_N=$((_AF_N + 1))
    fi
  done
  echo "$_AF_N"
}

# --- Check 13: Orchestration required for complex tasks (magnitude-based) ---
_SEV=$(_check_severity "orchestration-required" "warn")
if [ "$_SEV" != "off" ]; then
  # Compute magnitude score from multiple signals
  MAGNITUDE=0
  MAGNITUDE_REASONS=""

  # Signal 1: Source files modified (1 point each)
  # Files only delegated agents wrote are left out (see DELEGATED_ONLY above);
  # a file the main thread also wrote is in ORCH_MODIFIED and counts.
  ORCH_SOURCE_COUNT=$((SOURCE_COUNT - DELEGATED_SOURCE_COUNT))
  _ORCH=${ORCH_MODIFIED-$MODIFIED}
  MAGNITUDE=$((MAGNITUDE + ORCH_SOURCE_COUNT))
  [ "$ORCH_SOURCE_COUNT" -gt 0 ] && MAGNITUDE_REASONS="$ORCH_SOURCE_COUNT source files"

  # Signal 2: Cross-package changes (2 points — different packages/ dirs)
  CROSS_PKG_COUNT=0
  SEEN_PKGS=""
  _pm_lines_on "$_ORCH"
  for file in $_ORCH; do _pm_lines_off
    # An installed Paradigm hook script is generated, not work: no signal of Check 13 counts it (9.0.2, R2).
    _pm_is_installed_hook "$file" && continue
    case "$file" in
      */.paradigm/*|*/.warpline/*) ;;
      packages/*)
        _pkg=${file#*/}; _pkg=${_pkg%%/*}  # the second path field, by builtins (9.0.2, D8): no subshell per file
        case "$SEEN_PKGS" in
          *"|$_pkg|"*) ;;
          *)
            SEEN_PKGS="$SEEN_PKGS|$_pkg|"
            CROSS_PKG_COUNT=$((CROSS_PKG_COUNT + 1))
            ;;
        esac
        ;;
    esac
  done
  if [ "$CROSS_PKG_COUNT" -ge 2 ]; then
    MAGNITUDE=$((MAGNITUDE + 2))
    MAGNITUDE_REASONS="$MAGNITUDE_REASONS, $CROSS_PKG_COUNT packages"
  fi

  # Signal 3: Security-adjacent files (2 points each)
  SEC_ADJACENT=0
  _pm_lines_on "$_ORCH"
  for file in $_ORCH; do _pm_lines_off
    # An installed Paradigm hook script is generated, not work: no signal of Check 13 counts it (9.0.2, R2).
    _pm_is_installed_hook "$file" && continue
    case "$file" in
      .paradigm/*|.warpline/*|*/.paradigm/*|*/.warpline/*) ;;
      portal.yaml|*/portal.yaml) SEC_ADJACENT=$((SEC_ADJACENT + 1)) ;;
      *auth*|*permission*|*gate*|*security*|*token*|*session*) SEC_ADJACENT=$((SEC_ADJACENT + 1)) ;;
    esac
  done
  if [ "$SEC_ADJACENT" -gt 0 ]; then
    MAGNITUDE=$((MAGNITUDE + SEC_ADJACENT * 2))
    MAGNITUDE_REASONS="$MAGNITUDE_REASONS, $SEC_ADJACENT security-adjacent"
  fi

  # Signal 4: Symbol-bearing files (1 point if .purpose files were changed alongside source)
  SYMBOL_FILES=0
  _pm_lines_on "$_ORCH"
  for file in $_ORCH; do _pm_lines_off
    # An installed Paradigm hook script is generated, not work: no signal of Check 13 counts it (9.0.2, R2).
    _pm_is_installed_hook "$file" && continue
    case "$file" in
      *.purpose) SYMBOL_FILES=$((SYMBOL_FILES + 1)) ;;
    esac
  done
  if [ "$SYMBOL_FILES" -ge 2 ]; then
    MAGNITUDE=$((MAGNITUDE + 1))
    MAGNITUDE_REASONS="$MAGNITUDE_REASONS, $SYMBOL_FILES .purpose files"
  fi

  # Compare magnitude against threshold (default 3)
  if [ "$MAGNITUDE" -ge "$ORCH_THRESHOLD" ]; then
    # Gate markers are never cleared here (Stop fires per assistant turn, so
    # clearing would erase declarations mid-session). A team-agent delegation
    # in this session (`orchestrated` in the session's machine-home folder, written by
    # receipt ingest when a Paradigm agent returns a parsed, credited receipt)
    # lasts for the session; the shared markers (a receipt credited with no
    # session id, `paradigm solo <reason>`) expire by age, TTL default 4h.
    # Either satisfies the gate — bypass becomes a legible recorded choice
    # instead of silent drift. The project root is $CWD (cd'd into).
    _GATE_TTL_MIN=$(( ${PARADIGM_GATE_TTL_HOURS:-4} * 60 ))
    _marker_fresh() {
      [ -f "$1" ] || return 1
      [ -n "$(find "$1" -mmin "-$_GATE_TTL_MIN" 2>/dev/null)" ]
    }
    # The delegation credit is read from the machine home only (9.0, H5:
    # paradigm-resolve.sh, "The state that judges agents"). A marker of that
    # name in the workspace counts for nothing: an agent could write it.
    # The same holds for the mark `paradigm solo` leaves (solo-declared, beside
    # the shared orchestrated marker): a file .paradigm/.solo-declared in the
    # workspace counts for nothing.
    _GATE_SESSION_MARKER=""
    _GATE_SHARED_MARKER=""
    _GATE_SOLO_MARKER=""
    if command -v _pm_state_dir >/dev/null 2>&1 && _pm_state_dir "${CWD:-$PWD}"; then
      [ -n "${PM_SID:-}" ] && _GATE_SESSION_MARKER="$PM_ST/$PM_SID/orchestrated"
      _GATE_SHARED_MARKER="$PM_ST/orchestrated"
      _GATE_SOLO_MARKER="$PM_ST/solo-declared"
    fi
    if { [ -z "$_GATE_SESSION_MARKER" ] || [ ! -f "$_GATE_SESSION_MARKER" ]; } \
      && { [ -z "$_GATE_SHARED_MARKER" ] || ! _marker_fresh "$_GATE_SHARED_MARKER"; } \
      && { [ -z "$_GATE_SOLO_MARKER" ] || ! _marker_fresh "$_GATE_SOLO_MARKER"; }; then
      # Record the bypass to the team-funnel telemetry regardless of severity —
      # the invocation-rate metric needs the event even when only warning.
      # Deduped: Stop fires per turn, and per-turn duplicates would
      # structurally deflate the invocation rate Loid calibrates from. Once
      # per session when the input has a session id (so a second session in
      # the same window still records its own bypass, and the row carries
      # `session` to join it to that session's first-edit row); once per TTL
      # window otherwise.
      if [ -n "${PM_SID:-}" ]; then
        # machine home (the session's folder); with none the row is written each time
        _BYPASS_MARK=""
        [ -n "${PM_ST:-}" ] && _BYPASS_MARK="$PM_ST/$PM_SID/bypass-recorded"
        _BYPASS_SESSION=",\"session\":\"$PM_SID\""
        _BYPASS_SEEN=false
        [ -n "$_BYPASS_MARK" ] && [ -f "$_BYPASS_MARK" ] && _BYPASS_SEEN=true
      else
        _BYPASS_MARK=""
        [ -n "${PM_MH:-}" ] && _BYPASS_MARK="$PM_MH/hooks/team-bypass-recorded"
        _BYPASS_SESSION=""
        _BYPASS_SEEN=false
        [ -n "$_BYPASS_MARK" ] && _marker_fresh "$_BYPASS_MARK" && _BYPASS_SEEN=true
      fi
      if [ "$_BYPASS_SEEN" != "true" ]; then
        _BYPASS_TS=$(date -u +"%Y-%m-%dT%H:%M:%SZ")
        _BYPASS_REASONS=$(printf '%s' "$MAGNITUDE_REASONS" | tr -cd 'a-zA-Z0-9,. ' | head -c 120)
        _BYPASS_SEV=$(printf '%s' "$_SEV" | tr -cd 'a-z' | head -c 20)
        _pm_learn_append team-funnel "{\"timestamp\":\"$_BYPASS_TS\",\"type\":\"bypass\",\"source\":\"stop-hook\",\"magnitude\":$MAGNITUDE,\"reasons\":\"$_BYPASS_REASONS\",\"severity\":\"$_BYPASS_SEV\"$_BYPASS_SESSION}" "$PWD" 2>/dev/null || true
        if [ -n "$_BYPASS_MARK" ]; then
          ( umask 077; mkdir -p "${_BYPASS_MARK%/*}" ) 2>/dev/null
          [ -L "$_BYPASS_MARK" ] || ( : > "$_BYPASS_MARK" ) 2>/dev/null
        fi
      fi

      # Delegated agents still running (fresh <agent>.async marks, 9.0.1): advisory, whatever the severity.
      _ASYNC_N=0
      if [ -n "${PM_SID:-}" ] && [ -n "${PM_ST:-}" ]; then
        _ASYNC_N=$(_pm_async_fresh "$PM_ST/$PM_SID")
      fi
      if [ "$_ASYNC_N" -gt 0 ]; then
        ADVISORY="$ADVISORY
  - (orchestration) Magnitude $MAGNITUDE ($MAGNITUDE_REASONS): $_ASYNC_N delegated agents have not returned yet. Credit is given when their receipts return."
      elif [ "$_SEV" = "block" ]; then
        VIOLATIONS="$VIOLATIONS
  - Task magnitude $MAGNITUDE >= $ORCH_THRESHOLD without orchestration ($MAGNITUDE_REASONS).
    Delegate to a team agent (Agent tool: a paradigm:* agent, or one in .claude/agents or ~/.claude/agents), or declare solo explicitly:
    paradigm solo <trivial|hotfix|user-directed|exploratory>
    Override: paradigm enforcement override orchestration-required warn"
        VIOLATION_COUNT=$((VIOLATION_COUNT + 1))
      else
        ADVISORY="$ADVISORY
  - (orchestration) Magnitude $MAGNITUDE ($MAGNITUDE_REASONS) without team orchestration.
    Bypass recorded to team-funnel telemetry. Next time: delegate to a team agent (Agent tool), or declare \`paradigm solo <reason>\`."
      fi
    fi
  fi
fi

_pm_mark check14-remediations
# --- Check 14: Active remediations (v6.1 soft-block primitive) ---
# Iterates the cached _REMEDIATIONS_JSON array. severity=guard adds to
# VIOLATIONS (block); advise|auto-author goes to ADVISORY. PARADIGM_OVERRIDE
# (comma-separated id list) skips matching remediations and writes an
# override audit row to the overrides store (_pm_learn_append: the repo home,
# .paradigm/events/overrides.jsonl, in a git repository).
#
# Iteration uses a temp file + redirect (NOT pipe) so VIOLATION_COUNT
# increments propagate out of the loop (POSIX subshell-safe — spec §12 #4).
if [ "$_REMEDIATIONS_JSON" != "[]" ] && [ -n "$_REMEDIATIONS_JSON" ]; then
  # Split JSON array into one record per line: strip outer brackets, split on `},{`.
  # Held in a variable and read through a here-document: no temp file with a
  # name another process could guess (it was /tmp/.paradigm-rmds-<pid>).
  _RMD_LINES=$(echo "$_REMEDIATIONS_JSON" | sed 's/^\[//; s/\]$//; s/},{/}\n{/g')
  _OVERRIDE_LIST=",${PARADIGM_OVERRIDE:-},"
  while IFS= read -r _line; do
    [ -z "$_line" ] && continue
    case "$_line" in
      *'"id":"'*) ;;
      *) continue ;;
    esac
    _RID=$(echo "$_line" | grep -o '"id":"[^"]*"' | head -1 | sed 's/^"id":"//; s/"$//')
    _RSEV=$(echo "$_line" | grep -o '"severity":"[^"]*"' | head -1 | sed 's/^"severity":"//; s/"$//')
    _RCLAIM=$(echo "$_line" | grep -o '"claimant":"[^"]*"' | head -1 | sed 's/^"claimant":"//; s/"$//')
    _RREASON=$(echo "$_line" | grep -o '"reason":"[^"]*"' | head -1 | sed 's/^"reason":"//; s/"$//')
    [ -z "$_RID" ] && continue
    # Remediation files are in the repository: an id, a claimant and a severity
    # are plain tokens, a reason is one cleaned line of at most 200 characters.
    _pm_clean_id "$_RID"; _RID=$PM_CLEAN
    _pm_clean_id "$_RCLAIM"; _RCLAIM=$PM_CLEAN
    _pm_clean_id "$_RSEV"; _RSEV=$PM_CLEAN
    _pm_clean "$_RREASON"; _RREASON=$PM_CLEAN
    [ -z "$_RID" ] && continue

    # PARADIGM_OVERRIDE check — comma-separated list, exact id match.
    case "$_OVERRIDE_LIST" in
      *",$_RID,"*)
        # Write override audit event (mirror compliance-snapshot pattern, line 906).
        _ts=$(date -u +"%Y-%m-%dT%H:%M:%SZ" 2>/dev/null || date +"%Y-%m-%dT%H:%M:%SZ")
        _pm_learn_append overrides "$(printf '{"timestamp":"%s","remediation_id":"%s","claimant":"%s","mechanism":"env","unblock_predicate_matched":false}' \
          "$_ts" "$_RID" "$_RCLAIM")" "$PWD" 2>/dev/null || true
        continue
        ;;
    esac

    case "$_RSEV" in
      guard)
        VIOLATIONS="$VIOLATIONS
  - [$_RID] ($_RCLAIM) $_RREASON
    Override: paradigm override $_RID  (or PARADIGM_OVERRIDE=$_RID <cmd>)"
        VIOLATION_COUNT=$((VIOLATION_COUNT + 1))
        ;;
      advise|auto-author)
        ADVISORY="$ADVISORY
  - (remediation:$_RSEV) [$_RID] ($_RCLAIM) $_RREASON"
        ;;
    esac
  done <<_PM_RMD_EOF_
$_RMD_LINES
_PM_RMD_EOF_
fi

_pm_mark check15-memory
# --- Check 15: Native memory hygiene nudge (advisory only, TD-2026-09-19-110) ---
# Cheap O(1)/O(entries) heuristic that nudges `paradigm memory review` when the
# native Claude Code memory store looks due for curation. This block is
# ADVISORY ONLY — it appends AT MOST ONE line to ADVISORY and NEVER touches
# VIOLATIONS / VIOLATION_COUNT, so it can never block a Stop.
#
# FAIL-OPEN on EVERYTHING (mirrors the _REMEDIATIONS_JSON="[]" discipline above):
# empty $HOME, missing memory dir, a stat/find/date that errors, or any slug
# surprise → emit NOTHING, never error. NO LLM, NO scan, NO file-content reads —
# only filesystem metadata (byte size, entry count, stamp mtime). On the common
# path (no threshold crossed) it emits nothing, adding zero tokens.
#
# Native memory lives OUTSIDE the repo at:
#   $HOME/.claude/projects/<slug>/memory/
# where <slug> is Claude Code's project key: the absolute repo path ($CWD) with
# every character other than A-Z a-z 0-9 replaced by '-' (so '/', '.', '_',
# spaces, and on Windows ':' and '\': C:\Users\<you>\repo -> C--Users-<you>-repo).
# Under Git Bash / MSYS a POSIX-form $CWD (/c/Users/...) is first turned back
# into the Windows path Claude Code keys on ($OSTYPE, no fork elsewhere).
#
# Tunable thresholds (edit these four vars to retune the nudge cadence):
_MEM_MAX_ENTRIES=25    # nudge if memory/*.md count (excl. MEMORY.md) exceeds this
_MEM_MAX_BYTES=32768   # nudge if MEMORY.md byte size exceeds this (32 KiB)
_MEM_MAX_DAYS=30       # nudge if days-since-review exceeds this
_MEM_NEVER_ENTRIES=15  # if never reviewed, nudge once entry count exceeds this
if [ -n "$HOME" ] && [ -n "$CWD" ]; then
  _mem_cwd=$CWD
  case "${OSTYPE:-}" in
    msys*|cygwin*) _mem_cwd=$(cygpath -w "$CWD" 2>/dev/null || printf %s "$CWD") ;;
  esac
  _mem_slug=$(printf %s "$_mem_cwd" | sed 's/[^A-Za-z0-9]/-/g' 2>/dev/null)
  _MEM_DIR="$HOME/.claude/projects/$_mem_slug/memory"
  if [ -n "$_mem_slug" ] && [ -d "$_MEM_DIR" ]; then
    # Entry count: memory/*.md excluding MEMORY.md (metadata only, O(entries)).
    _mem_entries=$(find "$_MEM_DIR" -maxdepth 1 -type f -name '*.md' ! -name 'MEMORY.md' 2>/dev/null | wc -l | tr -d ' ')
    [ -z "$_mem_entries" ] && _mem_entries=0
    # MEMORY.md byte size — portable stat: BSD/macOS -f%z, GNU -c%s, wc -c fallback.
    _mem_bytes=0
    if [ -f "$_MEM_DIR/MEMORY.md" ]; then
      _mem_bytes=$(stat -f%z "$_MEM_DIR/MEMORY.md" 2>/dev/null || stat -c%s "$_MEM_DIR/MEMORY.md" 2>/dev/null || wc -c 2>/dev/null < "$_MEM_DIR/MEMORY.md" | tr -d ' ')
      [ -z "$_mem_bytes" ] && _mem_bytes=0
    fi
    # Days since review = now - mtime(.paradigm/.memory-last-review). Absent = never.
    _mem_never=1
    _mem_days=0
    if [ -f ".paradigm/.memory-last-review" ]; then
      _mem_never=0
      _mem_mtime=$(stat -f%m ".paradigm/.memory-last-review" 2>/dev/null || stat -c%Y ".paradigm/.memory-last-review" 2>/dev/null)
      _mem_now=$(date +%s 2>/dev/null)
      if [ -n "$_mem_mtime" ] && [ -n "$_mem_now" ] && [ "$_mem_now" -ge "$_mem_mtime" ] 2>/dev/null; then
        _mem_days=$(( (_mem_now - _mem_mtime) / 86400 ))
      fi
    fi
    # Decide — every comparison guarded (2>/dev/null) so a non-numeric surprise
    # simply fails the test rather than erroring out. At most one line emitted.
    _mem_nudge=0
    if [ "$_mem_entries" -gt "$_MEM_MAX_ENTRIES" ] 2>/dev/null; then _mem_nudge=1; fi
    if [ "$_mem_bytes" -gt "$_MEM_MAX_BYTES" ] 2>/dev/null; then _mem_nudge=1; fi
    if [ "$_mem_never" -eq 0 ] && [ "$_mem_days" -gt "$_MEM_MAX_DAYS" ] 2>/dev/null; then _mem_nudge=1; fi
    if [ "$_mem_never" -eq 1 ] && [ "$_mem_entries" -gt "$_MEM_NEVER_ENTRIES" ] 2>/dev/null; then _mem_nudge=1; fi
    if [ "$_mem_nudge" -eq 1 ]; then
      if [ "$_mem_never" -eq 1 ]; then
        _mem_since="never reviewed"
      else
        _mem_since="${_mem_days}d since review"
      fi
      ADVISORY="$ADVISORY
  - (memory) $_mem_entries entries / $_mem_since — run: paradigm memory review"
    fi
  fi
fi
# --- END Check 15 ---

_pm_mark snapshot
# --- Compliance snapshot (non-fatal, fire-and-forget) ---
# Record this stop-hook run to the machine-home compliance-history.jsonl
# (_pm_learn_append) for trend analysis.
# VIOLATION_COUNT and SOURCE_COUNT are now final at this point.
_compliance_snapshot() {
  _ts=$(date -u +"%Y-%m-%dT%H:%M:%SZ" 2>/dev/null || date +"%Y-%m-%dT%H:%M:%SZ")
  _checks=$((SOURCE_COUNT + PARADIGM_COUNT))
  [ "$_checks" -eq 0 ] && _checks=1  # Avoid divide-by-zero downstream
  _pm_learn_append compliance-history "$(printf '{"timestamp":"%s","violations":%d,"warnings":0,"checks":%d}' \
    "$_ts" "$VIOLATION_COUNT" "$_checks")" "$PWD" 2>/dev/null || true
}
_compliance_snapshot

# --- Stop-hook loop guard helpers (called by the stop scripts' verdict) ---
# Claude Code sets stop_hook_active=true on a Stop that follows a turn the
# Stop hook itself continued; Cursor sends loop_count. A violation the agent
# cannot fix inside the turn would otherwise block every stop forever. The
# stop scripts compare this run's violation fingerprint with the one stored in
# .paradigm/.stop-block-fingerprint (line 1 fingerprint, line 2 consecutive
# blocks) and end the turn when a fix attempt changed nothing.
#
# _pm_violation_fp — prints a fingerprint of the violation SET. Only the
# headline lines ("  - ...") count; digits are stripped because some lines
# embed a magnitude or count that drifts without the violation changing.
_pm_violation_fp() {
  printf '%s' "$VIOLATIONS" | grep '^  - ' | sed 's/[0-9][0-9]*//g' | sort | cksum
}

# _pm_record_unresolved <fingerprint> <consecutive> — appends a
# stop-block-unresolved row to the machine-home team-funnel.jsonl
# (_pm_learn_append, like the bypass row in Check 13). Best-effort, never fails.
_pm_record_unresolved() {
  _UNRES_TS=$(date -u +"%Y-%m-%dT%H:%M:%SZ" 2>/dev/null)
  _UNRES_FP=$(printf '%s' "$1" | tr -cd '0-9 ')
  _UNRES_K=$(printf '%s' "$2" | tr -cd '0-9')
  _pm_learn_append team-funnel "{\"timestamp\":\"$_UNRES_TS\",\"type\":\"stop-block-unresolved\",\"source\":\"stop-hook\",\"fingerprint\":\"$_UNRES_FP\",\"violations\":${VIOLATION_COUNT:-0},\"consecutive\":${_UNRES_K:-0}}" "$PWD" 2>/dev/null
  return 0
}
