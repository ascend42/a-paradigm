// AUTO-GENERATED — DO NOT EDIT
// Source: packages/paradigm/src/commands/hooks/scripts/*.sh
// Generator: packages/paradigm/scripts/generate-hooks.mjs
//
// To update, edit the .sh files and run: node scripts/generate-hooks.mjs

export const COMMON_HOOK = `#!/bin/sh
# paradigm-common.sh — Shared compliance checks for Paradigm stop hooks
# Sourced by claude-code-stop.sh and cursor-stop.sh
#
# Caller must set:
#   CWD      — Project root directory (already cd'd into)
#   MODIFIED — Output of \`git diff --name-only HEAD\`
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
#  12. Graduation failure tracking (auto-demotion)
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
  [ -n "\${_PM_SAVED_IFS+x}" ] || return 0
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
PARADIGM_AUTO_FIX="\${PARADIGM_AUTO_FIX:-0}"

# --- Scope: only Paradigm's own generated state modified? ---
# .paradigm/* (events, indexes, history, lore, curriculum) and .warpline/*
# (fabric, refs) are rewritten by the hooks, post-commit and MCP tools on every
# turn, so \`git diff\` is almost never empty. When nothing else changed there is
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
# \`paradigm\` on PATH; no npx. The project root is $CWD (the caller contract
# above), not $PWD.
# Beside this file: bash knows where it was sourced from; the stop hooks also set
# SCRIPT_DIR before sourcing.
if [ -n "\${BASH_SOURCE:-}" ]; then
  _PM_LIB_DIR=$(dirname "$BASH_SOURCE")
else
  _PM_LIB_DIR="\${SCRIPT_DIR:-$(dirname "$0")}"
fi
PARADIGM_BIN=""
PARADIGM_AVAILABLE=false
if [ -f "$_PM_LIB_DIR/paradigm-resolve.sh" ]; then
  . "$_PM_LIB_DIR/paradigm-resolve.sh"
  _pm_resolve_paradigm "\${CWD:-$PWD}" && PARADIGM_AVAILABLE=true
else
  printf '%s\\n' "[paradigm] WARNING: $_PM_LIB_DIR/paradigm-resolve.sh is missing; reinstall the hooks (paradigm hooks install)." >&2
fi

if [ "$PARADIGM_AVAILABLE" != "true" ]; then
  printf '%s\\n' "[paradigm] WARNING: paradigm CLI not found — compliance checks were SKIPPED, this is NOT a clean pass. Install with 'npm i -g @a-company/paradigm' or add it as a devDependency." >&2
fi

_pm_mark enforcement-resolve
# --- Load enforcement config ---
ENFORCEMENT_MAP=""
if [ "$PARADIGM_AVAILABLE" = "true" ]; then
  ENFORCEMENT_MAP=$($PARADIGM_BIN enforcement resolve --json 2>/dev/null) || true
fi
# Normalise to compact JSON ONCE: drop every whitespace character that sits
# outside a string literal (escapes inside strings respected). The CLI prints
# pretty JSON (\`"id": "value"\`); the lookups below match the compact
# \`"id":"value"\` form, so without this every configured severity was silently
# ignored and each check ran at its hard-coded default.
if [ -n "$ENFORCEMENT_MAP" ]; then
  ENFORCEMENT_MAP=$(printf '%s\\n' "$ENFORCEMENT_MAP" | awk '
    BEGIN { ins = 0; esc = 0; out = "" }
    {
      line = $0
      for (i = 1; i <= length(line); i++) {
        c = substr(line, i, 1)
        if (ins) {
          out = out c
          if (esc) esc = 0
          else if (c == "\\\\") esc = 1
          else if (c == "\\"") ins = 0
        } else if (c == "\\"") { ins = 1; out = out c }
        else if (c != " " && c != "\\t" && c != "\\r") out = out c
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
  _val=$(echo "$ENFORCEMENT_MAP" | grep -o "\\"$_id\\":\\"[^\\"]*\\"" | sed 's/.*":\\"//' | sed 's/"//')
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
  # old '[\\],[:space:]]' made GNU grep reject the whole pattern (exit 2), so on Linux compliance was never seen.
  if echo "$_ACTIVE_BLOCK" | grep -Eq '(^[[:space:]]*-[[:space:]]*compliance[[:space:]]*$|[[,[:space:]]compliance[],[:space:]])'; then
    HAS_COMPLIANCE_CLAIMANT=true
  fi
fi

_pm_mark remediations-fetch
# --- Cache active remediations JSON (v6.1, consumed by Check 14) ---
# Single shell-out per stop-hook run. Helper outputs \`[]\` on every error path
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
# _parent <path> — sets _PD to dirname(<path>) without forking.
_parent() {
  case "$1" in
    */*) _PD=\${1%/*}; [ -z "$_PD" ] && _PD=/ ;;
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
# Ask git, not find: \`git ls-files\` lists tracked + untracked-not-ignored files
# in milliseconds and does NOT descend into nested repositories — in particular
# Claude Code agent worktrees under .claude/worktrees/, each a full copy of the
# repo. The old \`find . -not -path "*/node_modules/*"\` walked every one of them
# (and every node_modules, since -not -path filters but does not prune), which
# on a repo with 16 agent worktrees found 2,195 .purpose files in 6 s and made
# Check 4 below take 30 s — the whole Stop hook timeout, so Claude Code killed
# the hook on every turn. The old .paradigm/.purpose-paths cache is no longer
# read: it was only cleared on a passing run, so a killed or blocked run left a
# stale list behind forever. Outside git (not reachable from the Stop hook,
# which needs \`git diff\`), fall back to a find that PRUNES those trees.
# Generated-state scope: no code changed, so no anchor can have broken (a
# deleted source file is itself a non-generated change) — skip discovery, which
# also turns Checks 4 and 6 into no-ops.
PURPOSE_PATHS=""
if [ "$PARADIGM_GENERATED_ONLY" != "true" ]; then
  PURPOSE_PATHS=$(git ls-files -co --exclude-standard 2>/dev/null | grep -E '(^|/)\\.purpose$' | sed 's|^|./|')
  if [ -z "$PURPOSE_PATHS" ] && ! git rev-parse --is-inside-work-tree >/dev/null 2>&1; then
    PURPOSE_PATHS=$(find . \\( -name node_modules -o -name .git -o -path ./.claude/worktrees \\) -prune -o -name ".purpose" -type f -print 2>/dev/null)
  fi
fi
_pm_nwords() { _PM_NW=$#; }
_pm_nwords $PURPOSE_PATHS
_pm_count purpose_files "$_PM_NW"

_pm_mark purpose-coverage-resolve
# --- Shared coverage rule (#purpose-coverage) for Checks 1 and 2 ---
# A directory is covered by its own .purpose, or by an ANCESTOR .purpose that
# documents it (names its files or paths); placeholder stubs never count. This
# is the rule Cid's debrief and \`paradigm doctor\` use (purpose-core
# resolvePurposeCoverage). One CLI call scores every modified source dir:
#   paradigm purpose coverage <dirs...>  →  "<dir>\\t(covered|uncovered)\\t<file|->"
# If the CLI cannot answer (missing, or an older CLI without the command), the
# hook falls back to the nearest-.purpose walk so it never fails open silently;
# a missing CLI is already a blocking violation above.
_TAB=$(printf '\\t')
_COV_DIRS=""
_pm_lines_on "$MODIFIED"
for file in $MODIFIED; do _pm_lines_off
  case "$file" in
    .paradigm/*|.warpline/*|*/.paradigm/*|*/.warpline/*|*.md|*.lock|*.log|.gitignore|.env*|*.json|*.purpose|portal.yaml) continue ;;
  esac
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
  # shellcheck disable=SC2086
  _COV_OUT=$($PARADIGM_BIN purpose coverage $_COV_QUEUE $_COV_DIRS 2>/dev/null) || _COV_OUT=""
fi
# "#queued\\t<task id>" when --queue created a task.
_COV_TASK=""
case "$_NL$_COV_OUT" in
  *"$_NL#queued$_TAB"*) _COV_TASK=\${_COV_OUT##*"#queued$_TAB"}; _COV_TASK=\${_COV_TASK%%"$_NL"*} ;;
esac
case "$_COV_OUT" in
  *"\${_TAB}covered\${_TAB}"*|*"\${_TAB}uncovered\${_TAB}"*) _COV_SHARED=true ;;
  *) _COV_SHARED=false ;;
esac
_COV_NLW="$_NL$_COV_OUT$_NL"
if [ "$_COV_SHARED" = true ]; then _pm_count coverage_shared 1; else _pm_count coverage_shared 0; fi

# _covering_purpose <dir> — sets _CP to the .purpose that covers <dir>
# (repo-relative, as in $MODIFIED), or "" when nothing covers it.
_covering_purpose() {
  _CP=""
  if [ "$_COV_SHARED" = true ]; then
    _cov_rest=\${_COV_NLW#*"$_NL$1$_TAB"}
    if [ "$_cov_rest" != "$_COV_NLW" ]; then
      _cov_line=\${_cov_rest%%"$_NL"*}
      case "$_cov_line" in
        "covered$_TAB"*) _CP=\${_cov_line#"covered$_TAB"} ;;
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
PARADIGM_COUNT=0
UNCOVERED_SOURCE_DIRS=""

# Changed tracked files in the whole tree: the Claude Code hook sets
# MODIFIED_ALL; other callers judge the whole tree already.
_PM_TREE_MODIFIED=\${MODIFIED_ALL:-$MODIFIED}
# The session start marker, when it existed before this run (the Claude Code
# hook sets PM_STARTED_KNOWN; a marker the hook created a moment ago dates
# nothing).
_PM_STARTED_REF=""
if [ "\${PM_STARTED_KNOWN:-false}" = "true" ] && [ -n "\${STARTED:-}" ] && [ -f "$STARTED" ]; then
  _PM_STARTED_REF=$STARTED
fi

# _purpose_updated <covering .purpose> — true when it is among the changed files.
_purpose_updated() {
  _is_modified "$1" && return 0
  [ -f "$1" ] || return 1
  case "$_NL$_PM_TREE_MODIFIED$_NL" in
    *"$_NL$1$_NL"*) ;;
    *)
      # Not a tracked change: new and untracked (never committed) still counts.
      [ -n "$(git ls-files --others --exclude-standard -- "$1" 2>/dev/null)" ] || return 1
      ;;
  esac
  [ -z "$_PM_STARTED_REF" ] && return 0
  [ -n "$(find "$1" -prune -newer "$_PM_STARTED_REF" 2>/dev/null)" ]
}

_pm_lines_on "$MODIFIED"

for file in $MODIFIED; do _pm_lines_off
  case "$file" in
    .paradigm/*|*.purpose|portal.yaml)
      PARADIGM_COUNT=$((PARADIGM_COUNT + 1))
      ;;
    .warpline/*|*/.paradigm/*|*/.warpline/*|*.md|*.lock|*.log|.gitignore|.env*|*.json) ;;
    *)
      SOURCE_COUNT=$((SOURCE_COUNT + 1))
      _parent "$file"; src_dir=$_PD
      _covering_purpose "$src_dir"; covering=$_CP
      # No covering .purpose at all is Check 2's.
      if [ -n "$covering" ] && ! _purpose_updated "$covering"; then
        # One line per directory, naming the file to update.
        case "$_NL$UNCOVERED_SOURCE_DIRS$_NL" in
          *"$_NL$src_dir -> $covering$_NL"*) ;;
          *) UNCOVERED_SOURCE_DIRS="\${UNCOVERED_SOURCE_DIRS:+$UNCOVERED_SOURCE_DIRS$_NL}$src_dir -> $covering" ;;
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
    # measurement blocked on \`bySku.get(skuKey(sku))\`, a Map lookup. A call on
    # an HTTP client (axios.get('/api/x')) is a request, not a route.
    # Skip: test/spec/fixture files, and comment lines.
    _PM_ROUTE_RE='(^|[^A-Za-z0-9_$])[A-Za-z_$][A-Za-z0-9_$]*\\.(get|post|put|patch|delete|head|options|all|route)[[:space:]]*\\([[:space:]]*["'"'"'\`]/|\\.route[[:space:]]*\\([[:space:]]*"/|\\.(GET|POST|PUT|PATCH|DELETE|Any|Handle|HandleFunc)[[:space:]]*\\([[:space:]]*"/|@(Get|Post|Put|Patch|Delete|All)[[:space:]]*\\(|#\\[(actix_web::)?(get|post|put|patch|delete)[[:space:]]*\\('
    _PM_CLIENT_RE='(^|[^A-Za-z0-9_$])(axios|client|http|https|httpClient|request|requests|got|ky|superagent|supertest|session|agent|fetcher|api|\\$http)\\.(get|post|put|patch|delete|head|options)[[:space:]]*\\('
    ROUTE_FILES=""
    _pm_lines_on "$MODIFIED"
    for file in $MODIFIED; do _pm_lines_off
      # Skip test, spec, and fixture files entirely
      case "$file" in
        *test*|*spec*|*fixture*|*__tests__*|*__mocks__*|*.test.*|*.spec.*) continue ;;
      esac
      case "$file" in
        *.ts|*.js|*.tsx|*.jsx|*.mjs|*.cjs|*.py|*.rs|*.go)
          if [ -f "$file" ]; then
            # Route registrations, minus comment lines (\`#[\` opens a Rust attribute, not a comment) and client calls
            ROUTE_MATCH=$(grep -nE "$_PM_ROUTE_RE" "$file" 2>/dev/null \\
              | grep -vE '^[0-9]+:[[:space:]]*(//|\\*|/\\*|<!--|#([^[]|$))' \\
              | grep -vE "$_PM_CLIENT_RE" \\
              | grep -v '@example' \\
              | grep -v '@see' \\
              || true)
            if [ -n "$ROUTE_MATCH" ]; then
              ROUTE_FILES="$ROUTE_FILES $file"
            fi
          fi
          ;;
      esac
    done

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
  # runs builtin \`[ -f ]\` tests. The old loop forked echo|sed|sed|tr for every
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
        if (a != "") print FILENAME "\\t" a
      }
      next
    }
    { in_a = 0 }
  ' $PURPOSE_PATHS 2>/dev/null)
  _TAB=$(printf '\\t')
  _ANCHOR_N=0
  while IFS="$_TAB" read -r purpose_file anchor_path; do
    [ -n "$anchor_path" ] || continue
    _ANCHOR_N=$((_ANCHOR_N + 1))
    _parent "$purpose_file"; purpose_dir=$_PD
    # Try relative to .purpose dir first, then project root
    if [ ! -f "$purpose_dir/$anchor_path" ] && [ ! -f "./$anchor_path" ]; then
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
_pm_lines_on "$MODIFIED"
for file in $MODIFIED; do _pm_lines_off
  case "$file" in
    .paradigm/*|.warpline/*|*/.paradigm/*|*/.warpline/*|*.md|*.lock|*.log|.gitignore|.env*|*.json|*.purpose|portal.yaml) continue ;;
  esac
  [ -f "$file" ] || continue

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
    # Use portable stat-based mtime comparison (works on macOS + Linux)
    if command -v stat >/dev/null 2>&1; then
      # macOS stat: -f %m gives epoch seconds; Linux stat: -c %Y
      src_mtime=$(stat -f %m "$file" 2>/dev/null || stat -c %Y "$file" 2>/dev/null || echo "0")
      purpose_mtime=$(stat -f %m "$covering_purpose" 2>/dev/null || stat -c %Y "$covering_purpose" 2>/dev/null || echo "0")
      if [ "$src_mtime" -gt "$purpose_mtime" ] 2>/dev/null; then
        _record_stale_purpose "$covering_purpose"
      fi
    fi
  fi
done

_SEV=$(_check_severity "purpose-freshness" "warn")
if [ "$_SEV" != "off" ] && [ -n "$STALE_PURPOSES" ]; then
  if [ "$_SEV" = "block" ]; then
    VIOLATIONS="$VIOLATIONS
  - These .purpose files cover modified source code but were NOT updated:
   $STALE_PURPOSES
    Update each with: #components, ~aspects (with anchors), !signals, \\$flows, ^gates."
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
    if grep -qE '^\\s*~' "$purpose_file" 2>/dev/null; then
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
          if grep -qE '^\\s*~|anchors:|applies-to:' "$file" 2>/dev/null; then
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

  # Also check for recent lore on disk (covers MCP-written entries not yet staged)
  if [ "$LORE_RECORDED" = false ]; then
    TODAY=$(date -u +"%Y-%m-%d")
    if [ -d ".paradigm/lore/entries/$TODAY" ]; then
      ENTRY_COUNT=$(find ".paradigm/lore/entries/$TODAY" \\( -name "*.yaml" -o -name "*.lore" \\) 2>/dev/null | head -1)
      if [ -n "$ENTRY_COUNT" ]; then
        LORE_RECORDED=true
      fi
    fi
  fi

  if [ "$LORE_RECORDED" = false ]; then
    if [ "$PARADIGM_AUTO_FIX" = "1" ]; then
      # Auto-fix: create a stub lore entry with modified file info
      TODAY=$(date -u +"%Y-%m-%d" 2>/dev/null || date +"%Y-%m-%d")
      LORE_TIMESTAMP=$(date -u +"%H%M%S" 2>/dev/null || date +"%H%M%S")
      LORE_DIR=".paradigm/lore/entries/$TODAY"
      mkdir -p "$LORE_DIR" 2>/dev/null
      LORE_ID="L-\${TODAY}-auto-\${LORE_TIMESTAMP}"
      LORE_FILE="$LORE_DIR/\${LORE_ID}.yaml"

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
          *) LORE_SYMBOLS="$LORE_SYMBOLS \\"#$sym_dir\\"" ;;
        esac
      done

      cat > "$LORE_FILE" <<LOREEOF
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
# with a single \`paradigm compliance-check\` invocation.
#
# v5.37.12 fail-closed fix (security audit 2026-04-22, Scenario D):
# the prior \`|| true\` swallowed non-zero exits, which masked every upstream
# failure mode (missing binary, corrupt index, uncaught exception on malformed
# portal.yaml). On non-zero exit we now record the exit code and block with
# an explicit "compliance check failed to run" violation — never silently
# fall through to the habits-only branch.
COMPLIANCE_RESULT=""
COMPLIANCE_EXIT=0
if [ "$PARADIGM_GENERATED_ONLY" = "true" ]; then
  # Generated-state scope: habits, drift, portal gates and postflight learning
  # all read code changes; none happened. The next turn that changes code runs
  # the full pass (pending verdicts wait in their durable store until then).
  :
elif [ "$PARADIGM_AVAILABLE" = "true" ]; then
  # PARADIGM_SESSION_ID scopes the habit context to this session: its ledger,
  # the files changed since it started, the tool calls and lore recorded since
  # (core/habits/session-context.ts). Empty for a host with no session id; the
  # habits that need a session fact then answer \`unknown\`.
  # Exported inside the substitution's subshell: $PARADIGM_BIN may be a shell
  # function, where a VAR=value prefix is not reliably exported to its child.
  COMPLIANCE_RESULT=$(PARADIGM_SESSION_ID="\${PM_SID:-}"; export PARADIGM_SESSION_ID; $PARADIGM_BIN compliance-check --json --auto-heal --learn --trigger on-stop 2>/dev/null)
  COMPLIANCE_EXIT=$?
else
  # No binary available at all — mark as unavailable, not as silent success.
  # (The npx-degrade branch is gone: it masked "not installed" as a run. The
  # loud missing-CLI banner + fail-closed violation are emitted upfront.)
  COMPLIANCE_EXIT=127
fi

# Fail-closed: non-zero exit MUST block the stop hook. The prior behavior
# silently dropped this signal via \`|| true\`.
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
  if [ "$_SEV" != "off" ] && [ -f ".paradigm/.habits-blocking" ]; then
    HABITS_BLOCKING=$(cat ".paradigm/.habits-blocking")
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
  # checkPortalCompliance emits \`__portal_unparseable__\` in usedButUndeclared
  # to force a block when portal.yaml fails to parse. We never render the
  # sentinel or the raw YAMLException to the user — only a redacted class.
  PORTAL_ERR_CLASS=$(echo "$COMPLIANCE_RESULT" | grep -o '"errorClass":"[^"]*"' | head -1 | sed 's/.*"errorClass":"\\([^"]*\\)".*/\\1/')

  if [ "$_SEV" != "off" ] && [ -n "$UNDECLARED" ] && [ "$UNDECLARED" -gt 0 ] 2>/dev/null; then
    UNDECLARED_LIST=$(echo "$COMPLIANCE_RESULT" | grep -o '"usedButUndeclared":\\[[^]]*\\]' | sed 's/.*\\[//;s/\\].*//;s/"//g')
    # Strip the unparseable-portal sentinel from the user-visible list.
    CLEAN_LIST=$(echo "$UNDECLARED_LIST" | sed 's/__portal_unparseable__,//g; s/,__portal_unparseable__//g; s/__portal_unparseable__//g')

    if echo "$UNDECLARED_LIST" | grep -q '__portal_unparseable__'; then
      # Portal unparseable path — redacted message, classifier only.
      if [ "$_SEV" = "block" ]; then
        VIOLATIONS="$VIOLATIONS
  - portal.yaml unparseable\${PORTAL_ERR_CLASS:+ ($PORTAL_ERR_CLASS)}.
    Run 'paradigm doctor' locally for line-specific details.
    Fix the YAML error or run 'paradigm portal check'."
        VIOLATION_COUNT=$((VIOLATION_COUNT + 1))
      else
        ADVISORY="$ADVISORY
  - (warn) portal.yaml unparseable\${PORTAL_ERR_CLASS:+ ($PORTAL_ERR_CLASS)} — run 'paradigm doctor'."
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
  if [ "$_SEV" != "off" ] && [ -f ".paradigm/.habits-blocking" ]; then
    HABITS_BLOCKING=$(cat ".paradigm/.habits-blocking")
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
            for dir in $current_pattern; do
              [ -d "$dir" ] || continue
              if [ ! -f "$dir/.purpose" ]; then
                # Deduplicate
                case "$MISSING_REQUIRED" in
                  *"$dir"*) ;;
                  *) MISSING_REQUIRED="$MISSING_REQUIRED $dir" ;;
                esac
              fi
            done
            current_pattern=""
          fi
          ;;
        [a-z]*|[A-Z]*)
          # New top-level key — end of section
          # Handle last pattern if depth wasn't specified
          if [ -n "$current_pattern" ]; then
            for dir in $current_pattern; do
              [ -d "$dir" ] || continue
              if [ ! -f "$dir/.purpose" ]; then
                case "$MISSING_REQUIRED" in
                  *"$dir"*) ;;
                  *) MISSING_REQUIRED="$MISSING_REQUIRED $dir" ;;
                esac
              fi
            done
            current_pattern=""
          fi
          in_section=false
          ;;
      esac
    fi
  done < "$CONFIG_FILE"

  # Handle last pattern if file ended while in section
  if [ "$in_section" = true ] && [ -n "$current_pattern" ]; then
    for dir in $current_pattern; do
      [ -d "$dir" ] || continue
      if [ ! -f "$dir/.purpose" ]; then
        case "$MISSING_REQUIRED" in
          *"$dir"*) ;;
          *) MISSING_REQUIRED="$MISSING_REQUIRED $dir" ;;
        esac
      fi
    done
  fi

  if [ -n "$MISSING_REQUIRED" ]; then
    # Never write stubs into the tree. Under PARADIGM_AUTO_FIX=1 file the dirs
    # as a purpose-coverage task (own .purpose required) and say so.
    _REQ_QUEUED_NOTE=""
    if [ "$PARADIGM_AUTO_FIX" = "1" ] && [ "$PARADIGM_AVAILABLE" = "true" ]; then
      # shellcheck disable=SC2086
      _REQ_OUT=$($PARADIGM_BIN purpose coverage --require-own --queue --source stop-hook-purpose-required $MISSING_REQUIRED 2>/dev/null) || _REQ_OUT=""
      case "$_NL$_REQ_OUT" in
        *"$_NL#queued$_TAB"*)
          _REQ_TASK=\${_REQ_OUT##*"#queued$_TAB"}; _REQ_TASK=\${_REQ_TASK%%"$_NL"*}
          _REQ_QUEUED_NOTE="
    Queued for the Documentor as task $_REQ_TASK (purpose-coverage)." ;;
      esac
    fi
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

_pm_mark check12-graduation
# --- Check 12: Graduation failure tracking ---
# When violations occur for graduated habits, record failures for auto-demotion.
_SEV=$(_check_severity "graduation-tracking" "warn")
if [ "$_SEV" != "off" ] && [ "$VIOLATION_COUNT" -gt 0 ] && [ -f ".paradigm/graduation.yaml" ]; then
  GRAD_FAILURES_DIR=".paradigm/.graduation-failures"
  mkdir -p "$GRAD_FAILURES_DIR" 2>/dev/null

  # Map violations to graduated habit IDs
  # Check 1/2/5 → purpose-coverage, Check 3/11 → gates-for-routes, Check 7 → record-lore-for-significant
  NOW=$(date -u +%Y-%m-%dT%H:%M:%SZ 2>/dev/null || date +%Y-%m-%dT%H:%M:%SZ)

  # Purpose coverage violations → purpose-coverage habit
  if echo "$VIOLATIONS" | grep -q "source file.*without .purpose\\|missing .purpose\\|purpose.*stale" 2>/dev/null; then
    if grep -q "purpose-coverage" ".paradigm/graduation.yaml" 2>/dev/null && grep -A1 "purpose-coverage" ".paradigm/graduation.yaml" | grep -q "tier: hook" 2>/dev/null; then
      echo "$NOW" >> "$GRAD_FAILURES_DIR/purpose-coverage"
    fi
  fi

  # Portal gate violations → gates-for-routes habit
  if echo "$VIOLATIONS" | grep -q "portal.yaml\\|gate.*undeclared\\|gate.*not declared" 2>/dev/null; then
    if grep -q "gates-for-routes" ".paradigm/graduation.yaml" 2>/dev/null && grep -A1 "gates-for-routes" ".paradigm/graduation.yaml" | grep -q "tier: hook" 2>/dev/null; then
      echo "$NOW" >> "$GRAD_FAILURES_DIR/gates-for-routes"
    fi
  fi

  # Lore entry violations → record-lore-for-significant habit
  if echo "$VIOLATIONS" | grep -q "lore entry expected\\|no lore" 2>/dev/null; then
    if grep -q "record-lore-for-significant" ".paradigm/graduation.yaml" 2>/dev/null && grep -A1 "record-lore-for-significant" ".paradigm/graduation.yaml" | grep -q "tier: hook" 2>/dev/null; then
      echo "$NOW" >> "$GRAD_FAILURES_DIR/record-lore-for-significant"
    fi
  fi

  # Count recent failures and emit advisory if approaching demotion threshold
  for fail_file in "$GRAD_FAILURES_DIR"/*; do
    [ -f "$fail_file" ] || continue
    habit_id=$(basename "$fail_file")
    fail_count=$(wc -l < "$fail_file" | tr -d ' ')
    if [ "$fail_count" -ge 3 ]; then
      ADVISORY="$ADVISORY
  - Graduated habit '$habit_id' has $fail_count failures — auto-demotion triggered.
    Run paradigm_graduation (op: status) to review tier changes."
    elif [ "$fail_count" -ge 2 ]; then
      ADVISORY="$ADVISORY
  - Graduated habit '$habit_id' has $fail_count failures (demotion at 3).
    Fix the underlying issue or it will be demoted to habit tier."
    fi
  done
fi

_pm_mark check13-orchestration
# --- Check 13: Orchestration required for complex tasks (magnitude-based) ---
_SEV=$(_check_severity "orchestration-required" "warn")
if [ "$_SEV" != "off" ]; then
  # Compute magnitude score from multiple signals
  MAGNITUDE=0
  MAGNITUDE_REASONS=""

  # Signal 1: Source files modified (1 point each)
  MAGNITUDE=$((MAGNITUDE + SOURCE_COUNT))
  [ "$SOURCE_COUNT" -gt 0 ] && MAGNITUDE_REASONS="$SOURCE_COUNT source files"

  # Signal 2: Cross-package changes (2 points — different packages/ dirs)
  CROSS_PKG_COUNT=0
  SEEN_PKGS=""
  _pm_lines_on "$MODIFIED"
  for file in $MODIFIED; do _pm_lines_off
    case "$file" in
      */.paradigm/*|*/.warpline/*) ;;
      packages/*)
        _pkg=$(echo "$file" | cut -d'/' -f2)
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
  _pm_lines_on "$MODIFIED"
  for file in $MODIFIED; do _pm_lines_off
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
  _pm_lines_on "$MODIFIED"
  for file in $MODIFIED; do _pm_lines_off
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
    # in this session (.paradigm/.sessions/<id>.orchestrated, written by the
    # PostToolUse Agent|Task hook) lasts for the session; the shared markers
    # (settlement, debrief, \`paradigm solo <reason>\`) expire by age, TTL
    # default 4h. Either satisfies the gate — bypass becomes a legible recorded
    # choice instead of silent drift. The project root is $CWD (cd'd into).
    _GATE_TTL_MIN=$(( \${PARADIGM_GATE_TTL_HOURS:-4} * 60 ))
    _marker_fresh() {
      [ -f "$1" ] || return 1
      [ -n "$(find "$1" -mmin "-$_GATE_TTL_MIN" 2>/dev/null)" ]
    }
    _GATE_SESSION_MARKER=""
    [ -n "\${PM_SID:-}" ] && _GATE_SESSION_MARKER=".paradigm/.sessions/$PM_SID.orchestrated"
    if { [ -z "$_GATE_SESSION_MARKER" ] || [ ! -f "$_GATE_SESSION_MARKER" ]; } \\
      && ! _marker_fresh ".paradigm/.orchestrated" && ! _marker_fresh ".paradigm/.solo-declared"; then
      # Record the bypass to the team-funnel telemetry regardless of severity —
      # the invocation-rate metric needs the event even when only warning.
      # Deduped: Stop fires per turn, and per-turn duplicates would
      # structurally deflate the invocation rate Loid calibrates from. Once
      # per session when the input has a session id (so a second session in
      # the same window still records its own bypass, and the row carries
      # \`session\` to join it to that session's first-edit row); once per TTL
      # window otherwise.
      if [ -n "\${PM_SID:-}" ]; then
        _BYPASS_MARK=".paradigm/.sessions/$PM_SID.bypass-recorded"
        _BYPASS_SESSION=",\\"session\\":\\"$PM_SID\\""
        _BYPASS_SEEN=false
        [ -f "$_BYPASS_MARK" ] && _BYPASS_SEEN=true
      else
        _BYPASS_MARK=".paradigm/.team-bypass-recorded"
        _BYPASS_SESSION=""
        _BYPASS_SEEN=false
        _marker_fresh "$_BYPASS_MARK" && _BYPASS_SEEN=true
      fi
      if [ "$_BYPASS_SEEN" != "true" ]; then
        _BYPASS_TS=$(date -u +"%Y-%m-%dT%H:%M:%SZ")
        _BYPASS_REASONS=$(printf '%s' "$MAGNITUDE_REASONS" | tr -cd 'a-zA-Z0-9,. ' | head -c 120)
        _BYPASS_SEV=$(printf '%s' "$_SEV" | tr -cd 'a-z' | head -c 20)
        _pm_learn_append team-funnel "{\\"timestamp\\":\\"$_BYPASS_TS\\",\\"type\\":\\"bypass\\",\\"source\\":\\"stop-hook\\",\\"magnitude\\":$MAGNITUDE,\\"reasons\\":\\"$_BYPASS_REASONS\\",\\"severity\\":\\"$_BYPASS_SEV\\"$_BYPASS_SESSION}" "$PWD" 2>/dev/null || true
        mkdir -p "\${_BYPASS_MARK%/*}" 2>/dev/null
        touch "$_BYPASS_MARK" 2>/dev/null
      fi

      if [ "$_SEV" = "block" ]; then
        VIOLATIONS="$VIOLATIONS
  - Task magnitude $MAGNITUDE >= $ORCH_THRESHOLD without orchestration ($MAGNITUDE_REASONS).
    Delegate to a team agent (Agent tool: a paradigm:* agent, or one in .claude/agents or ~/.claude/agents), or declare solo explicitly:
    paradigm solo <trivial|hotfix|user-directed|exploratory>
    Override: paradigm enforcement override orchestration-required warn"
        VIOLATION_COUNT=$((VIOLATION_COUNT + 1))
      else
        ADVISORY="$ADVISORY
  - (orchestration) Magnitude $MAGNITUDE ($MAGNITUDE_REASONS) without team orchestration.
    Bypass recorded to team-funnel telemetry. Next time: delegate to a team agent (Agent tool), or declare \\\`paradigm solo <reason>\\\`."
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
  _RMD_TMP="/tmp/.paradigm-rmds-$$"
  # Split JSON array into one record per line: strip outer brackets, split on \`},{\`.
  echo "$_REMEDIATIONS_JSON" | sed 's/^\\[//; s/\\]$//; s/},{/}\\n{/g' > "$_RMD_TMP"
  _OVERRIDE_LIST=",\${PARADIGM_OVERRIDE:-},"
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

    # PARADIGM_OVERRIDE check — comma-separated list, exact id match.
    case "$_OVERRIDE_LIST" in
      *",$_RID,"*)
        # Write override audit event (mirror compliance-snapshot pattern, line 906).
        _ts=$(date -u +"%Y-%m-%dT%H:%M:%SZ" 2>/dev/null || date +"%Y-%m-%dT%H:%M:%SZ")
        _pm_learn_append overrides "$(printf '{"timestamp":"%s","remediation_id":"%s","claimant":"%s","mechanism":"env","unblock_predicate_matched":false}' \\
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
  done < "$_RMD_TMP"
  rm -f "$_RMD_TMP"
fi

_pm_mark check15-memory
# --- Check 15: Native memory hygiene nudge (advisory only, TD-2026-09-19-110) ---
# Cheap O(1)/O(entries) heuristic that nudges \`paradigm memory review\` when the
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
# spaces, and on Windows ':' and '\\': C:\\Users\\me\\repo -> C--Users-me-repo).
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
  case "\${OSTYPE:-}" in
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
      _mem_bytes=$(stat -f%z "$_MEM_DIR/MEMORY.md" 2>/dev/null || stat -c%s "$_MEM_DIR/MEMORY.md" 2>/dev/null || wc -c < "$_MEM_DIR/MEMORY.md" 2>/dev/null | tr -d ' ')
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
        _mem_since="\${_mem_days}d since review"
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
  _pm_learn_append compliance-history "$(printf '{"timestamp":"%s","violations":%d,"warnings":0,"checks":%d}' \\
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
  _pm_learn_append team-funnel "{\\"timestamp\\":\\"$_UNRES_TS\\",\\"type\\":\\"stop-block-unresolved\\",\\"source\\":\\"stop-hook\\",\\"fingerprint\\":\\"$_UNRES_FP\\",\\"violations\\":\${VIOLATION_COUNT:-0},\\"consecutive\\":\${_UNRES_K:-0}}" "$PWD" 2>/dev/null
  return 0
}
`;

export const RESOLVE_HOOK = `#!/bin/sh
# paradigm-resolve.sh — finds the paradigm CLI, the project root and the
# session's state files for the hooks (sourced, POSIX sh). The root and session
# helpers (_pm_project_root, _pm_session_id, _pm_gate_resolved, _pm_once) are
# documented at the end of the file.
# Sourced by paradigm-common.sh (Stop hooks), claude-code-precommit.sh and
# cursor-precommit.sh, and embedded in the git post-commit / pre-push hooks
# \`paradigm hooks install\` writes, so every hook resolves the CLI the same way.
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
#      \`paradigm\` bin entry, read from <root>/node_modules/@a-company/paradigm/
#      package.json (whatever another package put at node_modules/.bin/paradigm
#      is never run). The project root only (normalised with cd -P / pwd -P,
#      CDPATH ignored), never a parent folder or the subdirectory the hook ran
#      from, and never a copy committed to git (\`git ls-files\` lists it; when
#      the root has a .git and git fails, it is not run either). No npx: npm 11 applies the
#      project's devEngines to npx, so in a repo that requires pnpm (onFail
#      "error") npx exits EBADDEVENGINES.
#   2. \`paradigm\` on PATH (a global install).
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
# Claude Code: C:\\x\\y, or C:\\\\x\\\\y when read from JSON without jq: a doubled
# backslash is one slash). Builtins only: the hooks call this many times, and
# under Git Bash each \`sed\` was a slow process start.
_pm_slashes() {
  case "$1" in *\\\\*) ;; *) printf '%s' "$1"; return 0 ;; esac
  _pm_si=$1
  _pm_so=""
  while :; do
    case "$_pm_si" in
      *\\\\*)
        _pm_sh=\${_pm_si%%\\\\*}
        _pm_si=\${_pm_si#*\\\\}
        case "$_pm_si" in \\\\*) _pm_si=\${_pm_si#\\\\} ;; esac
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
#      \`git rev-parse --path-format=absolute --git-common-dir\`; git older than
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
  [ -n "\${HOME:-}" ] || return 0
  _pm_ip_home=$(_pm_slashes "$HOME")
  _pm_ip_home=\${_pm_ip_home%/}
  [ -n "$_pm_ip_home" ] || return 0
  [ "\${1%/}" = "$_pm_ip_home" ] && return 1
  # the same folder by another name (a symlinked home, /var -> /private/var)
  _pm_ip_a=$(CDPATH= cd -- "$1" 2>/dev/null && pwd -P) || return 0
  _pm_ip_b=$(CDPATH= cd -- "$_pm_ip_home" 2>/dev/null && pwd -P) || return 0
  [ "$_pm_ip_a" != "$_pm_ip_b" ]
}

_pm_project_root() {
  PM_ROOT=""
  _pm_cpd=$(_pm_slashes "\${CLAUDE_PROJECT_DIR:-}")
  _pm_cpd=\${_pm_cpd%/}
  if [ -n "$_pm_cpd" ] && _pm_is_project "$_pm_cpd"; then
    PM_ROOT=$_pm_cpd
    return 0
  fi
  _pm_c=$(_pm_slashes "\${1:-$PWD}")
  _pm_git=$(CDPATH= cd -- "$_pm_c" 2>/dev/null && {
    git rev-parse --path-format=absolute --git-common-dir --show-prefix 2>/dev/null \\
      || git rev-parse --git-common-dir --show-prefix 2>/dev/null
  }) || _pm_git=""
  # git older than 2.31 echoes the unknown --path-format=absolute back as its
  # first line (exit 0): drop it; the common dir is then the relative form.
  case "$_pm_git" in --*) _pm_git=$(printf '%s\\n' "$_pm_git" | sed 1d) ;; esac
  if [ -n "$_pm_git" ]; then
    _pm_gcd=$(printf '%s\\n' "$_pm_git" | sed -n 1p)
    _pm_pfx=$(printf '%s\\n' "$_pm_git" | sed -n 2p)
    case "$_pm_gcd" in /*|[A-Za-z]:*) ;; *) _pm_gcd="$_pm_c/$_pm_gcd" ;; esac
    _pm_gcd=\${_pm_gcd%/}
    case "$_pm_gcd" in
      */.git)
        _pm_m=$(CDPATH= cd -- "\${_pm_gcd%/.git}" 2>/dev/null && pwd) || _pm_m=""
        if [ -n "$_pm_m" ]; then
          _pm_d=$_pm_m
          _pm_rest=\${_pm_pfx%/}
          while :; do
            if _pm_is_project "$_pm_d"; then
              PM_ROOT=$_pm_d
              return 0
            fi
            [ -n "$_pm_rest" ] || break
            _pm_seg=\${_pm_rest%%/*}
            case "$_pm_rest" in */*) _pm_rest=\${_pm_rest#*/} ;; *) _pm_rest="" ;; esac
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
# \`git diff --name-only --relative\` prints), trying the logical root, the
# physical one (macOS /var -> /private/var, symlinked checkouts) and the
# Windows form (Git Bash \`pwd -W\`: C:/x for /c/x, the drive letter in either
# case). Status 1 outside the root.
_pm_rel() {
  _pm_f=$(_pm_slashes "$1")
  _pm_pr=$(CDPATH= cd -- "$PM_ROOT" 2>/dev/null && pwd -P)
  _pm_wr=$(CDPATH= cd -- "$PM_ROOT" 2>/dev/null && pwd -W 2>/dev/null)
  _pm_fd=$(CDPATH= cd -- "\${_pm_f%/*}" 2>/dev/null && pwd -P)
  _pm_pf=\${_pm_fd:+$_pm_fd/\${_pm_f##*/}}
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
          if [ "$(printf '%s' "\${_pm_f%%:*}" | tr 'A-Z' 'a-z')" = "$(printf '%s' "\${_pm_wr%%:*}" | tr 'A-Z' 'a-z')" ]; then
            _pm_rel_try "\${_pm_f#?}" "\${_pm_wr#?}" && return 0
          fi
          ;;
      esac
      ;;
  esac
  return 1
}
_pm_rel_try() { # <file> <root> — prints <file> below <root>; 1 when it is not
  [ -n "$1" ] && [ -n "$2" ] || return 1
  case "$1" in "$2"/*) printf '%s' "\${1#"$2"/}"; return 0 ;; esac
  return 1
}

# _pm_json_field <json> <field> — prints a top-level string field (jq, else grep).
_pm_json_field() {
  if command -v jq >/dev/null 2>&1; then
    printf '%s' "$1" | jq -r --arg f "$2" '.[$f] // empty' 2>/dev/null
  else
    printf '%s' "$1" | grep -o "\\"$2\\"[[:space:]]*:[[:space:]]*\\"[^\\"]*\\"" 2>/dev/null | head -n 1 | sed "s/.*\\"$2\\"[[:space:]]*:[[:space:]]*\\"//; s/\\"\\$//" 2>/dev/null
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
# (written by the MCP server and \`paradigm solo\`, which have no session id)
# still expire by age: PARADIGM_GATE_TTL_HOURS, default 4h.
_pm_session_file() { # <kind> -> path; status 1 without a session id
  [ -n "$PM_SID" ] && [ -n "$PM_ROOT" ] || return 1
  printf '%s' "$PM_ROOT/.paradigm/.sessions/$PM_SID.$1"
}

_pm_marker_fresh() { # <path> — exists and is younger than the gate TTL
  [ -f "$1" ] || return 1
  _pm_ttl=$(( \${PARADIGM_GATE_TTL_HOURS:-4} * 60 ))
  [ -n "$(find "$1" -mmin "-$_pm_ttl" 2>/dev/null)" ]
}

# _pm_gate_resolved — the orchestration gate is satisfied: a team agent was
# delegated to in this session, or a fresh shared marker exists (MCP
# settlement/debrief, delegation from a session without an id, \`paradigm solo\`).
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
    mkdir -p "\${_pm_sf%/*}" 2>/dev/null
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
  [ "$_pm_n" -ge "\${2:-1}" ]
}

# _pm_quick_field <json> <field> — sets PM_QV to a top-level string field cut
# out of compact JSON ("field":"value") with parameter expansion: no process.
# Status 1 when the field is not there in that form or its value holds a
# backslash (an escape this cannot read): the caller then uses _pm_json_field.
# A string value cannot fake a field: inside one, a quote is written \\".
_pm_quick_field() {
  PM_QV=""
  case "$1" in *"\\"$2\\":\\""*) ;; *) return 1 ;; esac
  PM_QV=\${1#*"\\"$2\\":\\""}
  PM_QV=\${PM_QV%%\\"*}
  case "$PM_QV" in *\\\\*) PM_QV=""; return 1 ;; esac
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
  [ "\${#PM_QV}" -le 80 ] || return 1
  _pm_qs=$PM_QV
  case "$1" in
    *'"agent_id":"'*)
      _pm_quick_field "$1" agent_id || return 1
      case "$PM_QV" in ''|*[!A-Za-z0-9_-]*) return 1 ;; esac
      [ "\${#PM_QV}" -le 80 ] || return 1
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
  _pm_qn=".paradigm/.sessions/$PM_QSID\${PM_QAID:+.$PM_QAID}.$1"
  _pm_qd=$(_pm_quick_slashes "\${CLAUDE_PROJECT_DIR:-}")
  if [ -n "$_pm_qd" ] && [ -f "\${_pm_qd%/}/$_pm_qn" ]; then PM_QF="\${_pm_qd%/}/$_pm_qn"; return 0; fi
  _pm_qd=$PWD
  while [ -n "$_pm_qd" ]; do
    if [ -f "$_pm_qd/$_pm_qn" ]; then PM_QF="$_pm_qd/$_pm_qn"; return 0; fi
    case "$_pm_qd" in */*) _pm_qd=\${_pm_qd%/*} ;; *) break ;; esac
  done
  return 1
}
_pm_quick_slashes() { # <path> — _pm_slashes without a process when there is no backslash
  case "$1" in *\\\\*) _pm_slashes "$1" ;; *) printf '%s' "$1" ;; esac
}

# --- The compiled brief index: lookups for the Read channel (9.0) ---
#
# \`paradigm reindex\` stores every source file's finished brief under
# <root>/.paradigm/.brief/ (#brief-index: \`index\` is the header, f/<path>.b an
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
#       session or subagent already has, by any channel (the key with \`/\`
#       written \`%\`). Created with noclobber: the claim that makes two hooks
#       running side by side deliver once.
#   <session>[.<agent_id>].briefs      the run's log, one line per event:
#       <read|none|edit|bash|start> <chars> <fresh|stale|absent> <key>
#       write <1|0> <channel or -> <key>    the first write to <key>: 1 when
#                                           its brief was delivered before it
#       stale 0 stale <key>                 the "not in the scan" line
#   <session>.start-briefed            \`<run id> <agent type> <chars> <key>\` per
#       file a start brief carried (written by \`paradigm internal brief-start\`)
#   <session>.brief-stale              the "not in the scan" line went out

# _pm_unslash <path> — sets PM_UV to <path> with backslashes (single or the
# doubled form of JSON) as forward slashes. No process.
_pm_unslash() {
  PM_UV=$1
  case "$1" in *\\\\*) ;; *) return 0 ;; esac
  _pm_ui=$1
  PM_UV=""
  while :; do
    case "$_pm_ui" in
      *\\\\*)
        _pm_uh=\${_pm_ui%%\\\\*}
        _pm_ui=\${_pm_ui#*\\\\}
        case "$_pm_ui" in \\\\*) _pm_ui=\${_pm_ui#\\\\} ;; esac
        PM_UV="$PM_UV$_pm_uh/"
        ;;
      *) break ;;
    esac
  done
  PM_UV="$PM_UV$_pm_ui"
}

# _pm_quick_path <json> <field> — _pm_quick_field for a path: sets PM_QV to
# the value with forward slashes. A Windows path arrives as C:\\\\x\\\\y (each
# backslash doubled by JSON) and is accepted; any other escape (\\" \\n \\u…) is
# not a path this reads: status 1, and the caller does nothing.
_pm_quick_path() {
  PM_QV=""
  case "$1" in *"\\"$2\\":\\""*) ;; *) return 1 ;; esac
  _pm_qp=\${1#*"\\"$2\\":\\""}
  _pm_qp=\${_pm_qp%%\\"*}
  _pm_qo=""
  while :; do
    case "$_pm_qp" in
      *\\\\*)
        _pm_qh=\${_pm_qp%%\\\\*}
        _pm_qp=\${_pm_qp#*\\\\}
        case "$_pm_qp" in \\\\*) _pm_qp=\${_pm_qp#\\\\} ;; *) return 1 ;; esac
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
  _pm_unslash "\${CLAUDE_PROJECT_DIR:-}"
  _pm_bd=\${PM_UV%/}
  if [ -n "$_pm_bd" ] && [ -d "$_pm_bd/.paradigm" ]; then
    [ -f "$_pm_bd/.paradigm/.brief/index" ] || return 1
  else
    _pm_unslash "\${1:-$PWD}"
    _pm_bd=\${PM_UV%/}
    while :; do
      [ -n "$_pm_bd" ] || return 1
      [ -f "$_pm_bd/.paradigm/.brief/index" ] && break
      case "$_pm_bd" in */*) _pm_bd=\${_pm_bd%/*} ;; *) return 1 ;; esac
    done
  fi
  # ~/.paradigm is the machine home, never a project
  _pm_unslash "\${HOME:-}"
  [ "$_pm_bd" = "\${PM_UV%/}" ] && return 1
  _pm_b1=""
  _pm_b2=""
  { IFS= read -r _pm_b1; IFS= read -r _pm_b2; } < "$_pm_bd/.paradigm/.brief/index" 2>/dev/null
  [ "$_pm_b1" = "paradigm-brief-index 1" ] || return 1
  case "$_pm_b2" in 'root '?*) PM_BRP=\${_pm_b2#root } ;; *) return 1 ;; esac
  PM_BR=$_pm_bd
  return 0
}

# _pm_brief_key <root-relative path> — sets PM_BK to the key the index holds
# the file under and PM_BWT to 1 when the path is inside a linked worktree
# (.claude/worktrees/<name>/x is the main checkout's x). Status 1, PM_BK
# empty, for a path the index never holds: a \`.\` or \`..\` segment, or a
# character outside the set isBriefPath allows (paradigm-mcp utils/brief-index.ts).
_pm_brief_key() {
  PM_BK=""
  PM_BWT=""
  case "$1" in ''|/*|*//*|./*|*/./*|../*|*/../*|*/..|*/.|*/) return 1 ;; esac
  case "$1" in *[!]A-Za-z0-9_@.+/[\\(\\)#\\$~-]*) return 1 ;; esac
  [ "\${#1}" -le 400 ] || return 1
  PM_BK=$1
  case "$1" in .claude/worktrees/*/*) PM_BK=\${1#.claude/worktrees/*/}; PM_BWT=1 ;; esac
  [ -n "$PM_BK" ]
}

# _pm_brief_rel <absolute path, forward slashes> — after _pm_brief_root: sets
# PM_BREL (root-relative) and, by _pm_brief_key, PM_BK and PM_BWT.
# Tries the logical root, the physical one from the header, and on Windows the
# same drive letter in the other case. Status 1 outside the root.
_pm_brief_rel() {
  PM_BREL=""
  case "$1" in
    "$PM_BR"/*) PM_BREL=\${1#"$PM_BR"/} ;;
    "$PM_BRP"/*) PM_BREL=\${1#"$PM_BRP"/} ;;
    [A-Za-z]:/*)
      for _pm_br in "$PM_BR" "$PM_BRP"; do
        case "$_pm_br" in [A-Za-z]:/*) ;; *) continue ;; esac
        case "\${1#?}" in "\${_pm_br#?}"/*) PM_BREL=\${1#?}; PM_BREL=\${PM_BREL#"\${_pm_br#?}"/}; break ;; esac
      done
      ;;
  esac
  [ -n "$PM_BREL" ] || return 1
  _pm_brief_key "$PM_BREL"
}

# _pm_brief_claim_name <key> — sets PM_BM to the key as one file name: \`/\`
# written \`%\`, the last 150 characters when it is longer.
_pm_brief_claim_name() {
  _pm_bm=$1
  PM_BM=""
  while :; do
    case "$_pm_bm" in
      */*) PM_BM="$PM_BM\${_pm_bm%%/*}%"; _pm_bm=\${_pm_bm#*/} ;;
      *) break ;;
    esac
  done
  PM_BM="$PM_BM$_pm_bm"
  while [ "\${#PM_BM}" -gt 150 ]; do PM_BM=\${PM_BM#?}; done
  return 0
}

# _pm_brief_delivered <briefs log> <key> — sets PM_BD to the channel that
# delivered <key>'s brief in this run (read | none | edit | bash | start) and
# PM_BDC to its length; PM_BW to 1 when the log already has the key's \`write\`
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
  [ "\${PM_BWT:-}" = "1" ] && return 0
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
  _pm_lqt=$(printf '\\t')
  _pm_lqk="$3$_pm_lqt\${PARADIGM_LEARNING_HOME:-}$_pm_lqt$1$_pm_lqt"
  while IFS= read -r _pm_lql || [ -n "$_pm_lql" ]; do
    case $_pm_lql in
      "$_pm_lqk"?*)
        _pm_lqf=\${_pm_lql#"$_pm_lqk"}
        [ -d "\${_pm_lqf%/*}" ] || mkdir -p "\${_pm_lqf%/*}" 2>/dev/null
        printf '%s\\n' "$2" >> "$_pm_lqf" 2>/dev/null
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
#       until the push is spent: one \`git status\`, compared with the baseline.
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
#       (root-relative). \`#nogit\` alone: not a git repository.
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
    _pm_rg=\${_pm_rg%_}
  fi
  case "$_pm_rg" in
    *"$_pm_gp") PM_MAPV=\${_pm_rg%"$_pm_gp"} ;;
    *) case "$_pm_gp" in
         *"$_pm_rg") PM_MAPK=S; PM_MAPV=\${_pm_gp%"$_pm_rg"} ;;
         *) return 1 ;;
       esac ;;
  esac
  return 0
}

# _pm_bash_scan [plain] — reads \`git status --porcelain=v2 --branch\` (or, with
# \`plain\`, one git path per line) on stdin and prints:
#   H <commit>   HEAD, from the status header
#   M <A|S> <path> / O <commit> / D   the baseline's map and head; D when
#                $PM_GDIR is not one of its #dir lines (nothing else follows)
#   N <path>     each source file (root-relative) that is modified or
#                untracked, exists in the listing as not deleted, and is in
#                none of $PM_BASE, $PM_SEEN, $PM_TOUCHED, $PM_MARK
# Without $PM_BASE the map comes from $PM_MAPK / $PM_MAPV (capture). One awk.
_pm_bash_scan() {
  PM_PLAIN="\${1:-}" PM_BASE="\${PM_BASE:-}" PM_SEEN="\${PM_SEEN:-}" PM_TOUCHED="\${PM_TOUCHED:-}" PM_MARK="\${PM_MARK:-}" \\
  PM_GDIR="\${PM_GDIR:-}" PM_MAPK="\${PM_MAPK:-A}" PM_MAPV="\${PM_MAPV:-}" awk '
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
  if (b ~ /\\.(test|spec)\\./ || b !~ /\\./) return 0
  e = tolower(b)
  sub(/^.*\\./, "", e)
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
plain == "" && /^# branch\\.oid / { print "H " $3; next }
plain == "" && /^1 / { if ($2 !~ /D/) p = strip($0, 8) }
plain == "" && /^2 / { if ($2 !~ /D/) { p = strip($0, 9); sub(/\\t.*$/, "", p) } }
plain == "" && /^u / { p = strip($0, 10) }
plain == "" && /^\\? / { p = substr($0, 3) }
p == "" || substr(p, 1, 1) == "\\"" { next }
{
  if (mapk == "A") p = mapv p
  else if (mapv != "") { if (index(p, mapv) != 1) next; p = substr(p, length(mapv) + 1) }
  if ((p in known) || !src(p)) next
  known[p] = 1
  print "N " p
}' 2>/dev/null
}

# _pm_bash_status — \`git status\` for the shell channel, in $PM_GDIR. It takes
# no lock (a status in a hook must not make a concurrent git command fail),
# lists every untracked file, not just its folder, and prints paths from the
# top of the checkout (porcelain v2 follows status.relativePaths otherwise).
_pm_bash_status() {
  git --no-optional-locks -c status.relativePaths=false -C "$PM_GDIR" status --porcelain=v2 --branch --untracked-files=all 2>/dev/null
}

# _pm_bash_files <agent_id> — sets the state paths for this session or subagent.
_pm_bash_files() {
  _pm_bs="$PM_ROOT/.paradigm/.sessions"
  PM_BASE="$_pm_bs/$PM_SID\${1:+.$1}.bash-baseline"
  PM_SEEN="$_pm_bs/$PM_SID.bash-seen"
  PM_TOUCHED="$_pm_bs/$PM_SID.touched"
  PM_MARK="$_pm_bs/$PM_SID\${1:+.$1}.ledger-pushed"
}

# _pm_bash_capture <agent_id> <cwd> — writes the baseline unless it exists
# (noclobber: of two hooks running side by side one writes it). Needs PM_ROOT
# and PM_SID. Two git calls, once per session or subagent.
_pm_bash_capture() {
  [ -n "$PM_SID" ] && [ -n "$PM_ROOT" ] || return 1
  _pm_bash_files "$1"
  [ -f "$PM_BASE" ] && return 0
  mkdir -p "\${PM_BASE%/*}" 2>/dev/null
  _pm_bash_dir "$2"
  if ! _pm_bash_map; then
    ( set -C; printf '#nogit\\n' > "$PM_BASE" ) 2>/dev/null
    return 1
  fi
  _pm_bc=$(_pm_bash_status | PM_BASE="" PM_SEEN="" PM_TOUCHED="" PM_MARK="" _pm_bash_scan)
  case "$_pm_bc" in 'H '*) ;; *) return 1 ;; esac
  _pm_bh=$(printf '%s\\n' "$_pm_bc" | sed -n '1s/^H //p')
  ( set -C
    { printf '#dir %s\\n#map %s %s\\n#head %s\\n' "$PM_GDIR" "$PM_MAPK" "$PM_MAPV" "$_pm_bh"
      printf '%s\\n' "$_pm_bc" | sed -n 's/^N //p'
    } > "$PM_BASE" ) 2>/dev/null
  return 0
}

# _pm_bash_read <scan output> — splits it with builtins: _pm_bh (H), _pm_boh
# (O), _pm_bm (M), _pm_bd (1 on D) and _pm_bn, the N paths, one per line.
_pm_bash_read() {
  _pm_bh=""; _pm_boh=""; _pm_bm=""; _pm_bd=""; _pm_bn=""
  while IFS= read -r _pm_bl; do
    case "$_pm_bl" in
      'N '*) _pm_bn="$_pm_bn\${_pm_bn:+
}\${_pm_bl#N }" ;;
      'H '*) _pm_bh=\${_pm_bl#H } ;;
      'O '*) _pm_boh=\${_pm_bl#O } ;;
      'M '*) _pm_bm=\${_pm_bl#M } ;;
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
      printf '#dir %s\\n' "$PM_GDIR" >> "$PM_BASE" 2>/dev/null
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
          [ -n "$_pm_bc" ] && _pm_bn="$_pm_bn\${_pm_bn:+
}$_pm_bc"
        fi
        ;;
    esac
    printf '#head %s\\n' "$_pm_bh" >> "$PM_BASE" 2>/dev/null
  fi
  [ -n "$_pm_bn" ] || return 1
  printf '%s\\n' "$_pm_bn" >> "$PM_SEEN" 2>/dev/null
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
  mkdir -p "\${_pm_sf%/*}" 2>/dev/null
  : > "$_pm_sf" 2>/dev/null
  return 0
}

# --- Scoped learning: where a hook appends a learning row (S2) ---
#
# _pm_learn_path <artifact> [<root>] — prints the absolute file a row of
# <artifact> (overrides, team-funnel, compliance-history, hook-timings, ...)
# goes to, as \`paradigm internal learn-path\` resolves it: machine stores in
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
  _pm_lr=\${2:-\${PM_ROOT:-\${CLAUDE_PROJECT_DIR:-$PWD}}}
  _pm_lr=$(_pm_slashes "$_pm_lr")
  _pm_lr=$(CDPATH= cd -P -- "$_pm_lr" 2>/dev/null && pwd -P) || return 1
  _pm_is_project "$_pm_lr" || return 1
  _pm_tab=$(printf '\\t')
  _pm_lc="$_pm_lr/.paradigm/.sessions/learn-paths"
  _pm_lk="$_pm_lr$_pm_tab\${PARADIGM_LEARNING_HOME:-}$_pm_tab"
  if [ -f "$_pm_lc" ]; then
    while IFS= read -r _pm_ll || [ -n "$_pm_ll" ]; do
      case $_pm_ll in
        "$_pm_lk$_pm_la$_pm_tab"?*) printf '%s\\n' "\${_pm_ll#"$_pm_lk$_pm_la$_pm_tab"}"; return 0 ;;
      esac
    done < "$_pm_lc"
  fi
  _pm_resolve_paradigm "$_pm_lr" || return 1
  _pm_lp=$($PARADIGM_BIN internal learn-path "$_pm_la" --root "$_pm_lr" 2>/dev/null) || return 1
  _pm_lp=$(_pm_slashes "$(printf '%s\\n' "$_pm_lp" | sed -n 1p)")
  case $_pm_lp in /*|[A-Za-z]:/*) ;; *) return 1 ;; esac
  mkdir -p "$_pm_lr/.paradigm/.sessions" 2>/dev/null
  # keep this root's lines only (a moved repo's stale lines go), then add ours
  if [ -f "$_pm_lc" ]; then
    { while IFS= read -r _pm_ll || [ -n "$_pm_ll" ]; do
        case $_pm_ll in "$_pm_lk"*) printf '%s\\n' "$_pm_ll" ;; esac
      done < "$_pm_lc"; } > "$_pm_lc.$$" 2>/dev/null && mv -f "$_pm_lc.$$" "$_pm_lc" 2>/dev/null
  fi
  printf '%s%s%s%s\\n' "$_pm_lk" "$_pm_la" "$_pm_tab" "$_pm_lp" >> "$_pm_lc" 2>/dev/null
  printf '%s\\n' "$_pm_lp"
}

# _pm_learn_skip <artifact> [<root>] — counts a hook write skipped because
# learn-path could not resolve (one line per skip in the gitignored
# .paradigm/.sessions/learn-path-skips, last 500 kept), so \`paradigm doctor\`
# can tell lost data from no data. Silent; never fails.
_pm_learn_skip() {
  _pm_ksr=\${2:-\${PM_ROOT:-\${CLAUDE_PROJECT_DIR:-$PWD}}}
  _pm_ksr=$(_pm_slashes "$_pm_ksr")
  _pm_is_project "$_pm_ksr" || return 0
  mkdir -p "$_pm_ksr/.paradigm/.sessions" 2>/dev/null || return 0
  _pm_ksf="$_pm_ksr/.paradigm/.sessions/learn-path-skips"
  printf '%s\\t%s\\n' "$(date -u +%Y-%m-%dT%H:%M:%SZ 2>/dev/null)" "$1" >> "$_pm_ksf" 2>/dev/null
  { tail -n 500 "$_pm_ksf" > "$_pm_ksf.$$" && mv -f "$_pm_ksf.$$" "$_pm_ksf"; } 2>/dev/null || rm -f "$_pm_ksf.$$" 2>/dev/null
  return 0
}

# _pm_learn_append <artifact> <json line> [<root>] — appends one row where
# _pm_learn_path says (creating its folder). Status 1 when it cannot resolve
# (the skip is counted by _pm_learn_skip).
_pm_learn_append() {
  _pm_lf=$(_pm_learn_path "$1" "\${3:-}") || { _pm_learn_skip "$1" "\${3:-}"; return 1; }
  mkdir -p "\${_pm_lf%/*}" 2>/dev/null
  printf '%s\\n' "$2" >> "$_pm_lf" 2>/dev/null
}

# --- Agent returns: the roster test, receipt ingest, lines for the coordinator (9.0) ---
#
# _pm_is_roster_agent <type> <root> — a team agent: a \`paradigm:*\` plugin
# agent, a project agent (<root>/.claude/agents) or a user-global one
# (~/.claude/agents, e.g. atelier-mika), by file name <type>.md or a \`name:\`
# frontmatter value (matched as a fixed string: \`.\` in a name is literal).
# <type> must already be reduced to [A-Za-z0-9:._-]. A \`paradigm:*\` type
# costs no process.
_pm_agent_defined() { # <dir> <type>
  [ -d "$1" ] || return 1
  [ -f "$1/$2.md" ] && return 0
  sed -n 's/^name:[[:space:]]*//p' "$1"/*.md 2>/dev/null | tr -d "\\"'\\r" | sed 's/[[:space:]]*$//' | grep -qxF -- "$2"
}
_pm_is_roster_agent() {
  case "$1" in
    paradigm:?*) return 0 ;;
    ''|.*|*:*) return 1 ;;
  esac
  _pm_agent_defined "$2/.claude/agents" "$1" && return 0
  [ -n "\${HOME:-}" ] && _pm_agent_defined "$HOME/.claude/agents" "$1" && return 0
  return 1
}

# _pm_receipt_state <agent_id> — sets PM_RS to the state receipt ingest left
# for this agent run (parsed | unparsed | none | unread), PM_RS_CREDIT to
# \`credit\` or \`hold\` (a parsed receipt carrying a blocker holds the credit) and
# PM_RS_WHY to why a return was not asked or credited (\`no-work\`: the run made
# no tool call; \`open-blocker\`: the session has an unresolved blocker and this
# return had no receipt; else empty),
# read from <root>/.paradigm/.sessions/<session>.<agent_id>.receipt, whose one
# line is \`<state> <run> <asked> <credit> <why>\`, with builtins.
# Status 1 (PM_RS empty) when there is none: no stop event was ingested.
# Needs PM_ROOT; PM_SID may be empty (the file is then named nosid.<agent_id>).
_pm_receipt_state() {
  PM_RS=""
  PM_RS_CREDIT=""
  PM_RS_WHY=""
  [ -n "$1" ] && [ -n "$PM_ROOT" ] || return 1
  _pm_rsf="$PM_ROOT/.paradigm/.sessions/\${PM_SID:-nosid}.$1.receipt"
  [ -f "$_pm_rsf" ] || return 1
  read -r PM_RS _pm_rsrun _pm_rsasked PM_RS_CREDIT _pm_rswhy _pm_rsx < "$_pm_rsf" 2>/dev/null
  case "$_pm_rswhy" in no-work|open-blocker|claim-failed) PM_RS_WHY=$_pm_rswhy ;; esac
  # \`incomplete\`: a receipt with no item line read with a status (9.0): not parsed, no credit.
  case "$PM_RS" in parsed|incomplete|unparsed|none|unread) return 0 ;; esac
  PM_RS=""
  return 1
}

# _pm_open_blockers — status 0 while this session has an unresolved blocker
# from a Paradigm agent: receipt ingest keeps one line each in
# <root>/.paradigm/.sessions/<session>.blockers and removes the file when the
# last is resolved. One file test. Needs PM_ROOT.
_pm_open_blockers() {
  [ -n "$PM_ROOT" ] && [ -s "$PM_ROOT/.paradigm/.sessions/\${PM_SID:-nosid}.blockers" ]
}

# _pm_receipt_ingest <event> <hook stdin json> — hands the payload to
# \`paradigm internal receipt-ingest\` (event: subagent-stop | handback |
# post-agent) and waits for it at most PARADIGM_RECEIPT_INGEST_S seconds
# (default 6), then stops it. Sets PM_RI_OUT to line 1 of its stdout (the
# SubagentStop block; \`receipt-state <state> <credit|hold>\` for post-agent;
# or empty). Status 0 when the CLI ran and exited 0; 1 when
# it cannot be found, failed or was stopped: the caller records \`unread\`.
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
  _pm_rlim=\${PARADIGM_RECEIPT_INGEST_S:-6}
  case "$_pm_rlim" in ''|*[!0-9]*) _pm_rlim=6 ;; esac
  _pm_rt0=\${SECONDS:-}
  case "$_pm_rt0" in ''|*[!0-9]*) _pm_rt0=$(date +%s 2>/dev/null); _pm_rclock=date ;; *) _pm_rclock=shell ;; esac
  _pm_rrc=124
  while :; do
    if ! kill -0 "$_pm_rpid" 2>/dev/null; then
      wait "$_pm_rpid" 2>/dev/null
      _pm_rrc=$?
      break
    fi
    if [ "$_pm_rclock" = shell ]; then _pm_rt=$SECONDS; else _pm_rt=$(date +%s 2>/dev/null); fi
    [ $(( \${_pm_rt:-0} - \${_pm_rt0:-0} )) -lt "$_pm_rlim" ] || break
    sleep 0.1 2>/dev/null || sleep 1
  done
  if [ "$_pm_rrc" = "124" ]; then
    kill "$_pm_rpid" 2>/dev/null
    wait "$_pm_rpid" 2>/dev/null
  elif [ "$_pm_rrc" = "0" ]; then
    IFS= read -r PM_RI_OUT < "$PM_RI_TMP" 2>/dev/null
    case "$PM_RI_OUT" in *"$(printf '\\r')") PM_RI_OUT=\${PM_RI_OUT%?} ;; esac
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
# readers above). The file is claimed with one \`mv\`, so of two hooks running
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
    PM_QF="\${PM_ROOT:-}/.paradigm/.sessions/$PM_QSID.pending"
    [ -n "\${PM_ROOT:-}" ] && [ -f "$PM_QF" ] || return 1
  fi
  _pm_pf="$PM_QF.$$"
  mv -f "$PM_QF" "$_pm_pf" 2>/dev/null || return 1
  _pm_pt=""
  _pm_pn=0
  while IFS= read -r _pm_pl || [ -n "$_pm_pl" ]; do
    case "$_pm_pl" in ''|*[!A-Za-z0-9\\ .,:\\;\\(\\)#\\$^!~_/@=+-]*) continue ;; esac
    [ "\${#_pm_pl}" -le 240 ] || continue
    _pm_pn=$(( _pm_pn + 1 ))
    [ "$_pm_pn" -le 6 ] || continue
    _pm_pt="$_pm_pt\\\\n$_pm_pl"
  done < "$_pm_pf" 2>/dev/null
  rm -f "$_pm_pf" 2>/dev/null
  [ -n "$_pm_pt" ] || return 1
  [ "$_pm_pn" -gt 6 ] && _pm_pt="$_pm_pt\\\\nand $(( _pm_pn - 6 )) more. Run: paradigm relay"
  printf '{"hookSpecificOutput":{"hookEventName":"%s","additionalContext":"%s%s"}}\\n' "$2" "Paradigm relay, from agent receipts (agent types, run ids, codes and targets only):" "$_pm_pt"
}
`;

export const CLAUDE_CODE_STOP_HOOK = `#!/bin/sh
# Paradigm Claude Code Stop Hook (v2)
# Validates paradigm compliance before allowing the agent to finish.
# Installed by: paradigm hooks install --claude-code
#
# Hook type: Stop
# Exit 0 = allow, Exit 2 = block with message
#
# Checks 1–13 are defined in paradigm-common.sh (shared with Cursor hook).

# Read JSON from stdin (hook input)
# Hook self-monitoring (#hook-monitor, fail open): wall time + outcome -> .paradigm/events/hook-timings.jsonl
case "$0" in */*) _PM_DIR=\${0%/*} ;; *) _PM_DIR=. ;; esac
[ -f "$_PM_DIR/paradigm-hook-monitor.sh" ] && . "$_PM_DIR/paradigm-hook-monitor.sh" && _pm_begin Stop 30000 10000
# Per-section timing -> .paradigm/events/stop-timing.jsonl (no-ops without the monitor)
command -v _pm_mark >/dev/null 2>&1 || _pm_mark() { :; }
command -v _pm_count >/dev/null 2>&1 || _pm_count() { :; }

_pm_mark read-input
INPUT=$(cat)

# Extract cwd and stop_hook_active from input (try jq first, fallback to grep).
# stop_hook_active=true: this Stop follows a turn that a Stop-hook block
# continued (the agent already had one attempt at fixing the violations).
if command -v jq >/dev/null 2>&1; then
  CWD=$(echo "$INPUT" | jq -r '.cwd // empty' 2>/dev/null)
  STOP_ACTIVE=$(echo "$INPUT" | jq -r '.stop_hook_active // false' 2>/dev/null)
else
  CWD=$(echo "$INPUT" | grep -o '"cwd"[[:space:]]*:[[:space:]]*"[^"]*"' | sed 's/.*"cwd"[[:space:]]*:[[:space:]]*"//' | sed 's/"$//')
  if echo "$INPUT" | grep -q '"stop_hook_active"[[:space:]]*:[[:space:]]*true'; then
    STOP_ACTIVE=true
  else
    STOP_ACTIVE=false
  fi
fi
[ "$STOP_ACTIVE" = "true" ] || STOP_ACTIVE=false

if [ -z "$CWD" ]; then
  CWD="$(pwd)"
fi

# Project root (paradigm-resolve.sh): $CLAUDE_PROJECT_DIR, else the main
# checkout (parent of the git common dir), else $CWD. A linked worktree the
# session did not start in is judged at the project root.
SCRIPT_DIR=$(dirname "$0")
[ -f "$SCRIPT_DIR/paradigm-resolve.sh" ] && . "$SCRIPT_DIR/paradigm-resolve.sh"
if command -v _pm_project_root >/dev/null 2>&1; then
  _pm_project_root "$CWD" || exit 0  # Not a paradigm project — pass
  CWD=$PM_ROOT
  _pm_session_id "$INPUT"
else
  [ -d "$CWD/.paradigm" ] || exit 0
  PM_SID=""
fi

cd "$CWD" || exit 0

# The last blocked violation set: per session when the input has a session id.
if [ -n "$PM_SID" ]; then
  STOP_FP_FILE=".paradigm/.sessions/$PM_SID.stop-fp"
else
  STOP_FP_FILE=".paradigm/.stop-block-fingerprint"
fi

# Get modified files (uncommitted changes), relative to the project root:
# --relative keeps a project that lives in a subfolder of its repository (and
# matches the root-relative ledger); core.quotePath=false keeps non-ASCII names
# unquoted.
_pm_mark git-diff
MODIFIED_ALL=$(git -c core.quotePath=false diff --name-only --relative HEAD 2>/dev/null)

# --- Session attribution (touched-files ledger) ---
# The PostToolUse Write|Edit|MultiEdit|NotebookEdit hook records every file
# this session edited in .paradigm/.sessions/<session_id>.touched. Only those
# files are judged; the rest of the tree's changes (Bash edits, other
# sessions, generated state) are listed as advisory.
# No ledger at all (the session edited only through Bash, or the postwrite
# hook is not registered): judge the changed files modified since the session
# started (.sessions/<id>.started, written at SessionStart or by the first
# hook), or the whole tree when the start is unknown. Without a session id
# (older hosts, tests) the whole tree of TRACKED changes is judged, as before;
# new untracked files are judged only when a session can be shown to have made
# them (below).
UNATTRIBUTED=""
_NL='
'
if [ -n "$PM_SID" ]; then
  LEDGER=".paradigm/.sessions/$PM_SID.touched"
  STARTED=".paradigm/.sessions/$PM_SID.started"
  MODIFIED=""
  while IFS= read -r _f; do
    [ -n "$_f" ] || continue
    if [ -f "$LEDGER" ] && grep -qxF -- "$_f" "$LEDGER" 2>/dev/null; then
      MODIFIED="$MODIFIED$_f$_NL"
    else
      case "$_f" in
        .paradigm/*|.warpline/*|*/.paradigm/*|*/.warpline/*) ;;  # generated state
        *)
          if [ ! -f "$LEDGER" ] && { [ ! -f "$STARTED" ] || [ ! -e "$_f" ] || [ -n "$(find "$_f" -prune -newer "$STARTED" 2>/dev/null)" ]; }; then
            MODIFIED="$MODIFIED$_f$_NL"  # no ledger: changed since the session started
          else
            UNATTRIBUTED="$UNATTRIBUTED$_f$_NL"
          fi
          ;;
      esac
    fi
  done <<EOF_MODIFIED
$MODIFIED_ALL
EOF_MODIFIED
  # New files. \`git diff HEAD\` lists tracked files only, so a source file the
  # session CREATED (Write of a path that was never committed) was not judged
  # at all: exit 0 and silence. An untracked, not ignored file is judged like a
  # modified one when this session made it: it is in the ledger, or (no ledger)
  # it was written since the session started. Any other untracked file is
  # someone else's and is left out, unlisted (a tree can hold hundreds).
  # One git call; the ledger match is one grep; the date test is a builtin.
  _UNTRACKED=$(git -c core.quotePath=false ls-files --others --exclude-standard 2>/dev/null | head -n 2000)
  if [ -n "$_UNTRACKED" ]; then
    _NEW=""
    if [ -f "$LEDGER" ]; then
      _NEW=$(printf '%s\\n' "$_UNTRACKED" | grep -xFf "$LEDGER" 2>/dev/null)
    elif [ -f "$STARTED" ]; then
      while IFS= read -r _f; do
        [ -n "$_f" ] || continue
        # generated state; a nested repository or linked worktree (git lists it as one \`dir/\` entry): not this session's files
        case "$_f" in .paradigm/*|.warpline/*|*/.paradigm/*|*/.warpline/*|*/|.claude/worktrees/*) continue ;; esac
        [ -f "$_f" ] && [ "$_f" -nt "$STARTED" ] 2>/dev/null && _NEW="$_NEW$_f$_NL"
      done <<EOF_UNTRACKED
$_UNTRACKED
EOF_UNTRACKED
    fi
    _NEW=\${_NEW%"$_NL"}
    [ -n "$_NEW" ] && MODIFIED="$MODIFIED$_NEW$_NL"
  fi
  MODIFIED=\${MODIFIED%"$_NL"}
  UNATTRIBUTED=\${UNATTRIBUTED%"$_NL"}
  # Whether the start marker predates this run: Check 1 dates an unattributed
  # .purpose change by it (paradigm-common.sh), and a marker created below
  # would date nothing.
  PM_STARTED_KNOWN=false
  [ -f "$STARTED" ] && PM_STARTED_KNOWN=true
  # From now on the session has a known start.
  if [ ! -f "$STARTED" ]; then
    mkdir -p ".paradigm/.sessions" 2>/dev/null
    : > "$STARTED" 2>/dev/null
  fi
else
  MODIFIED=$MODIFIED_ALL
fi

# _print_unattributed — advisory list of changes this session did not make
# through Write/Edit (capped at 10 paths).
_print_unattributed() {
  [ -n "$UNATTRIBUTED" ] || return 0
  _n=$(printf '%s\\n' "$UNATTRIBUTED" | wc -l | tr -d ' ')
  echo "" >&2
  echo "[paradigm] Advisory: $_n changed file(s) not edited through Write/Edit in this session (Bash, another session or worktree); not judged:" >&2
  printf '%s\\n' "$UNATTRIBUTED" | head -n 10 | sed 's/^/  - /' >&2
  [ "$_n" -gt 10 ] && echo "  ... and $((_n - 10)) more" >&2
  return 0
}

if [ -z "$MODIFIED" ]; then
  _print_unattributed
  # Clean up session markers on pass (no modifications)
  rm -f ".paradigm/.pending-review"
  rm -f ".paradigm/.session-started"
  rm -f "$STOP_FP_FILE"
  exit 0
fi

# Source shared compliance checks
. "$SCRIPT_DIR/paradigm-common.sh"

_pm_mark receipt-claims
# --- Receipt claims (9.0, #receipt-claims) ---
# Receipt ingest checks what an agent's \`done\` lines can be held to (a named
# file exists and was changed in the run, a named check file carries the tag)
# and keeps one line per FAILED claim in .sessions/<session>.claims-failed:
#   <run> <agent type> <item> <code> <target>
# every field a token the CLI built; each is checked again here, and the words
# after "says done and" come from the fixed list below, so nothing an agent
# wrote is printed. The session holds ONCE for a set of failed claims, at most
# twice in all (.sessions/<session>.claims-held: one fingerprint per hold); the
# same set, a third set, a set seen while a background agent is still running
# (a re-delegation), and work that changed no source are advisory. Severity
# \`receipt-claims\`: block at strict and balanced, off at minimal and none.
# Cleared by \`paradigm receipt waive <run> --reason "<why>"\` or by a later
# clean receipt from the same agent type. Off switch: PARADIGM_RECEIPT_GATE=off.
_CL_FILE=".paradigm/.sessions/$PM_SID.claims-failed"
if [ -n "$PM_SID" ] && [ "\${PARADIGM_RECEIPT_GATE:-}" != "off" ] && [ -s "$_CL_FILE" ]; then
  _CL_SEV=$(_check_severity "receipt-claims" "block")
  if [ "$_CL_SEV" != "off" ]; then
    _CL_TEXT=""
    _CL_SET=""
    _CL_N=0
    while read -r _cl_run _cl_type _cl_item _cl_code _cl_target _cl_rest || [ -n "$_cl_run" ]; do
      [ -z "$_cl_rest" ] || continue
      case "$_cl_run" in r-[0-9a-f][0-9a-f][0-9a-f][0-9a-f][0-9a-f][0-9a-f][0-9a-f][0-9a-f]) ;; *) continue ;; esac
      case "$_cl_type" in ''|*[!A-Za-z0-9:._-]*) continue ;; esac
      case "$_cl_item" in ''|*[!a-z0-9._-]*) continue ;; esac
      case "$_cl_target" in ''|*[!A-Za-z0-9#\\$^!~@._:/-]*) continue ;; esac
      [ "\${#_cl_type}" -le 80 ] && [ "\${#_cl_item}" -le 24 ] && [ "\${#_cl_target}" -le 40 ] || continue
      case "$_cl_code" in
        file-missing) _cl_why='names a file that does not exist' ;;
        file-unchanged) _cl_why='names a file this run did not change' ;;
        line-missing) _cl_why='names a line the file does not have' ;;
        tag-missing) _cl_why='names a check file with no tag for that obligation' ;;
        command-failed) _cl_why='names a command whose last run in this agent ended in an error' ;;
        wrote-source) _cl_why='says no source file was changed, and this run wrote one' ;;
        *) continue ;;
      esac
      _CL_N=$((_CL_N + 1))
      _CL_SET="$_CL_SET$_cl_run $_cl_item $_cl_code|"
      [ "$_CL_N" -le 5 ] || continue
      _CL_TEXT="$_CL_TEXT
  - (receipt) $_cl_type, run $_cl_run: item $_cl_item says done and $_cl_why ($_cl_target).
    Re-delegate the work, or record why it stands: paradigm receipt waive $_cl_run --reason \\"<why>\\""
    done < "$_CL_FILE" 2>/dev/null
    if [ "$_CL_N" -gt 0 ]; then
      [ "$_CL_N" -gt 5 ] && _CL_TEXT="$_CL_TEXT
    ... and $((_CL_N - 5)) more failed claim(s): paradigm relay"
      _CL_FP=$(printf '%s' "$_CL_SET" | cksum 2>/dev/null | tr -cd '0-9')
      _CL_HELD=".paradigm/.sessions/$PM_SID.claims-held"
      _CL_HOLDS=0
      _CL_SEEN=false
      if [ -f "$_CL_HELD" ]; then
        while IFS= read -r _cl_l || [ -n "$_cl_l" ]; do
          _CL_HOLDS=$((_CL_HOLDS + 1))
          [ "$_cl_l" = "$_CL_FP" ] && _CL_SEEN=true
        done < "$_CL_HELD" 2>/dev/null
      fi
      _CL_RUNNING=false
      for _cl_f in ".paradigm/.sessions/$PM_SID".*.async; do
        [ -f "$_cl_f" ] && _CL_RUNNING=true && break
      done
      if [ "$_CL_SEV" = "block" ] && [ "$_CL_SEEN" = "false" ] && [ "$_CL_HOLDS" -lt 2 ] && [ "$_CL_RUNNING" = "false" ] && [ "\${SOURCE_COUNT:-0}" -gt 0 ] && [ -n "$_CL_FP" ]; then
        printf '%s\\n' "$_CL_FP" >> "$_CL_HELD" 2>/dev/null
        VIOLATIONS="$VIOLATIONS$_CL_TEXT"
        [ "$_CL_N" -gt 5 ] && _CL_N=5
        VIOLATION_COUNT=$((VIOLATION_COUNT + _CL_N))
      else
        ADVISORY="$ADVISORY$_CL_TEXT"
      fi
    fi
  fi
fi

_pm_mark verdict
# --- Report auto-fixes if any ---
if [ "$AUTO_FIX_COUNT" -gt 0 ]; then
  echo "" >&2
  echo "[paradigm] Auto-fixed $AUTO_FIX_COUNT issue(s):" >&2
  echo "$AUTO_FIXED" >&2
fi

# --- Final verdict ---
if [ "$VIOLATION_COUNT" -gt 0 ]; then
  # --- Loop cap: one block per violation set ---
  # A violation set blocks once. After that the identical set (digits
  # ignored) is advisory: on the Stop that follows a Stop-hook continuation
  # (stop_hook_active — the agent already had its fix attempt) and, when the
  # input has a session id, on every later turn of that session. A changed set blocks again, up to 3 consecutive
  # continuations. The last blocked set is kept per session
  # (.paradigm/.sessions/<id>.stop-fp) and cleared by a passing run.
  # PARADIGM_OVERRIDE is unaffected: overridden remediations never reach
  # VIOLATIONS.
  STOP_FP=$(_pm_violation_fp)
  PREV_FP=""
  PREV_COUNT=0
  if [ -f "$STOP_FP_FILE" ]; then
    PREV_FP=$(sed -n 1p "$STOP_FP_FILE" 2>/dev/null)
    PREV_COUNT=$(sed -n 2p "$STOP_FP_FILE" 2>/dev/null | tr -cd '0-9')
    PREV_COUNT=\${PREV_COUNT:-0}
  fi
  if [ "$STOP_ACTIVE" = "true" ] && { [ "$STOP_FP" = "$PREV_FP" ] || [ "$PREV_COUNT" -ge 3 ]; }; then
    echo "" >&2
    echo "Paradigm: unresolved after a fix attempt — ending the turn; advisory from now on ($VIOLATION_COUNT violation(s)):" >&2
    echo "$VIOLATIONS" >&2
    _print_unattributed
    _pm_record_unresolved "$STOP_FP" "$PREV_COUNT"
    exit 0
  fi
  # Later turns: only with a session id, so one session's block never
  # silences another's (the shared no-id fingerprint serves the retry only).
  if [ -n "$PM_SID" ] && [ "$STOP_FP" = "$PREV_FP" ]; then
    echo "" >&2
    echo "[paradigm] Advisory: already reported this session, not blocking again ($VIOLATION_COUNT violation(s)):" >&2
    echo "$VIOLATIONS" >&2
    _print_unattributed
    exit 0
  fi
  if [ "$STOP_ACTIVE" = "true" ]; then
    STOP_COUNT=$((PREV_COUNT + 1))
  else
    STOP_COUNT=1
  fi
  mkdir -p "\${STOP_FP_FILE%/*}" 2>/dev/null
  printf '%s\\n%s\\n' "$STOP_FP" "$STOP_COUNT" > "$STOP_FP_FILE" 2>/dev/null

  # Emit compliance-violation event (fire-and-forget, backgrounded)
  # NOTE: Could be absorbed into compliance-check command in a future iteration.
  # FULLY detached: a background child that inherits the hook's stdout/stderr
  # keeps Claude Code's pipe open, and Claude Code waits for EOF on that pipe —
  # not for this script's exit — until the hook timeout. Never background a
  # command in a hook without </dev/null >/dev/null 2>&1.
  if [ "$PARADIGM_AVAILABLE" = "true" ]; then
    $PARADIGM_BIN event emit --type compliance-violation --source stop-hook --severity error --context "Stop hook: $VIOLATION_COUNT violation(s)" </dev/null >/dev/null 2>&1 &
  fi
  echo "" >&2
  echo "Paradigm compliance check failed ($VIOLATION_COUNT violation(s)):" >&2
  echo "$VIOLATIONS" >&2
  if [ -n "$ADVISORY" ]; then
    echo "" >&2
    echo "Advisory:" >&2
    echo "$ADVISORY" >&2
  fi
  _print_unattributed
  echo "" >&2
  echo "Run these MCP tools to fix:" >&2
  echo "  1. paradigm_purpose (op: add_component) — register new code units" >&2
  echo "  2. paradigm_purpose (op: add_aspect) — register cross-cutting concerns (with anchors)" >&2
  echo "  3. paradigm_purpose (op: portal_add_route) — register new endpoints with gates" >&2
  echo "  4. paradigm_reindex — rebuild indexes after updates" >&2
  echo "  5. paradigm_lore (op: record) — record session lore entry" >&2
  echo "  6. paradigm_habits (op: check) — evaluate habit compliance" >&2
  echo "" >&2
  echo "Tip: Set PARADIGM_AUTO_FIX=1 to auto-fix trivial violations (missing .purpose stubs, missing lore)." >&2
  # Point only at help that exists: name the troubleshooting doc when this
  # project has one, otherwise a command every install has.
  if [ -f "$CWD/.paradigm/docs/troubleshooting.md" ]; then
    echo "Help: See .paradigm/docs/troubleshooting.md for step-by-step resolution guides." >&2
  else
    echo "Help: Run \\\`paradigm doctor\\\` to check this project's setup (\\\`paradigm doctor --explain\\\` describes each issue)." >&2
  fi
  exit 2
fi

# Print advisory even on pass (informational)
if [ -n "$ADVISORY" ]; then
  echo "" >&2
  echo "[paradigm] Advisory:" >&2
  echo "$ADVISORY" >&2
fi
_print_unattributed

# Auto-demote graduated habits with 3+ failures
# NOTE: Could be absorbed into compliance-check command in a future iteration.
if [ -d ".paradigm/.graduation-failures" ]; then
  for fail_file in .paradigm/.graduation-failures/*; do
    [ -f "$fail_file" ] || continue
    habit_id=$(basename "$fail_file")
    fail_count=$(wc -l < "$fail_file" | tr -d ' ')
    if [ "$fail_count" -ge 3 ]; then
      if [ "$PARADIGM_AVAILABLE" = "true" ]; then
        $PARADIGM_BIN graduate demote "$habit_id" --cooldown 14 2>/dev/null || true
      fi
      rm -f "$fail_file"
      echo "[paradigm] Auto-demoted '$habit_id' after $fail_count failures." >&2
    fi
  done
fi

# Clean up session markers on pass
rm -f ".paradigm/.pending-review"
rm -f ".paradigm/.habits-blocking"
rm -f ".paradigm/.session-started"
rm -f ".paradigm/.purpose-paths"
rm -f "$STOP_FP_FILE"
# NOTE: gate markers (.orchestrated / .solo-declared / .team-prompted /
# .team-reminded / .team-bypass-recorded, and the per-session files in
# .paradigm/.sessions/) are deliberately NOT cleared here — Stop fires per
# assistant turn, and clearing would erase delegation credit and solo
# declarations mid-session and re-nag every turn. Session files last for the
# session (pruned after 7 days); the shared markers expire by age
# (PARADIGM_GATE_TTL_HOURS, default 4h).
find ".paradigm/.sessions" -type f -mtime +7 -exec rm -f {} + 2>/dev/null

# Postflight learning already ran above: paradigm-common.sh calls
# \`compliance-check --learn\`, which runs the same runPostflightLearning pass in
# the foreground. The old second \`ambient postflight &\` here was a duplicate
# pass, and as a background child holding the hook's stdout open it made
# Claude Code wait for EOF until the hook timeout.

exit 0
`;

export const CLAUDE_CODE_POSTWRITE_HOOK = `#!/bin/sh
# Paradigm Claude Code PostToolUse (Write|Edit|MultiEdit|NotebookEdit) — the session's touched-files ledger.
# Appends the edited file, relative to the project root, to
# <root>/.paradigm/.sessions/<session_id>.touched. The Stop hook judges only the
# files in this ledger; the rest of the tree's changes (Bash edits, other
# sessions, other worktrees) are reported as advisory, never blocked on.
# Installed by: paradigm hooks install --claude-code
#
# Hook type: PostToolUse (matcher: Write|Edit|MultiEdit|NotebookEdit)
# Contract: NEVER fails loudly — always exit 0, no stdout/stderr output.

# Hook self-monitoring (#hook-monitor, fail open): wall time + outcome -> .paradigm/events/hook-timings.jsonl
case "$0" in */*) _PM_DIR=\${0%/*} ;; *) _PM_DIR=. ;; esac
[ -f "$_PM_DIR/paradigm-hook-monitor.sh" ] && . "$_PM_DIR/paradigm-hook-monitor.sh" && _pm_begin PostToolUse-Write 10000 2000
[ -f "$_PM_DIR/paradigm-resolve.sh" ] && . "$_PM_DIR/paradigm-resolve.sh"
command -v _pm_project_root >/dev/null 2>&1 || exit 0

INPUT=$(cat 2>/dev/null)
[ -n "$INPUT" ] || exit 0

CWD=$(_pm_slashes "$(_pm_json_field "$INPUT" cwd)")
[ -n "$CWD" ] || CWD=$(pwd)
_pm_project_root "$CWD" || exit 0
_pm_session_id "$INPUT"
[ -n "$PM_SID" ] || exit 0
_pm_session_started

# Write, Edit and MultiEdit send tool_input.file_path; NotebookEdit sends notebook_path.
if command -v jq >/dev/null 2>&1; then
  FILE=$(printf '%s' "$INPUT" | jq -r '.tool_input.file_path // .tool_input.notebook_path // empty' 2>/dev/null)
else
  FILE=$(printf '%s' "$INPUT" | grep -oE '"(file_path|notebook_path)"[[:space:]]*:[[:space:]]*"([^"\\\\]|\\\\.)*"' 2>/dev/null | head -n 1 | sed -E 's/^"[a-z_]+"[[:space:]]*:[[:space:]]*"//; s/"$//' 2>/dev/null)
fi
FILE=$(_pm_slashes "$FILE")
[ -n "$FILE" ] || exit 0
case "$FILE" in /*|[A-Za-z]:*) ;; *) FILE="$CWD/$FILE" ;; esac

# Root-relative path, the form \`git diff --name-only --relative\` prints.
REL=$(_pm_rel "$FILE") || exit 0  # outside the project
[ -n "$REL" ] || exit 0

LEDGER="$PM_ROOT/.paradigm/.sessions/$PM_SID.touched"
mkdir -p "\${LEDGER%/*}" 2>/dev/null
if ! grep -qxF -- "$REL" "$LEDGER" 2>/dev/null; then
  printf '%s\\n' "$REL" >> "$LEDGER" 2>/dev/null
fi

exit 0
`;

export const CLAUDE_CODE_PRECOMMIT_HOOK = `#!/bin/sh
# Paradigm Claude Code PreToolUse (Bash) — baseline for the shell channel of the ledger push
# Before a session's (or a subagent's) FIRST Bash command it records which
# source files are already modified or untracked. The PostToolUse Bash hook
# (paradigm-team-gate.sh) compares against it, so a source file a command
# writes gets its ledger slice, and a file that was dirty before does not.
# paradigm-hooks: bash-baseline v1 (8.5.0)
#
# It keeps the name of the retired pre-commit hook (which rebuilt and staged
# the index on \`git commit\`; those files are gitignored generated state now)
# because installed settings.json / hooks.json entries call it. It never
# stages anything.
# Installed by: paradigm hooks install --claude-code
#
# Since 9.0 it also hands the coordinator what agents left for it: lines
# queued by receipt ingest in <session>.pending are printed once as
# additionalContext (_pm_pending_deliver, main thread only).
#
# Hook type: PreToolUse (matcher: Bash)
# And it hands a command that opens with a viewer word (\`cat\`, \`head\`, \`tail\`,
# \`less\`, \`bat\`, \`sed -n\`) to the team-gate script's view channel, which
# prints the viewed file's brief the way a Read would have.
#
# Contract: always exit 0, no stderr; it never blocks a command and carries no
# permission decision. stdout is empty unless a queued line or a brief is delivered.
# Cost: once the baseline exists, or the push is spent, it leaves after one
# file test, before the hook monitor: the \`cat\` that reads stdin is the only
# process it starts (_pm_quick_state). The capture itself is two git calls, once.
# Off with PARADIGM_LEDGER_PUSH=off or PARADIGM_LEDGER_PUSH_MAX=0.

case "$0" in */*) _PM_DIR=\${0%/*} ;; *) _PM_DIR=. ;; esac

INPUT=$(cat 2>/dev/null)
[ -f "$_PM_DIR/paradigm-resolve.sh" ] && . "$_PM_DIR/paradigm-resolve.sh"

# The relay (#relay): lines receipt ingest queued for the coordinator (a
# background agent's blocker, a missing receipt) go out here, once, on the
# main thread's next command. With nothing queued it is one file test.
_PM_PENDING_SAID=false
command -v _pm_pending_deliver >/dev/null 2>&1 && _pm_pending_deliver "$INPUT" PreToolUse 2>/dev/null && _PM_PENDING_SAID=true

# A file viewed through the shell (run 3: \`cat\`, \`sed -n\`, \`head\` before a
# write got no brief). A command that OPENS with a viewer word is handed to the
# team-gate script's view channel, which decides with builtins whether it is
# one viewer and one path inside the project and, if so, prints that file's
# brief under the Read channel's once-per-file claim. Every other command
# costs one \`case\` here. One hook object per event: not when a relay line was
# just printed.
if [ "$_PM_PENDING_SAID" = "false" ] && [ "\${PARADIGM_BRIEF:-}" != "off" ] && [ "\${PARADIGM_LEDGER_PUSH:-}" != "off" ] && [ "\${PARADIGM_BRIEF_READ:-}" != "off" ]; then
  case "$INPUT" in
    *'"command":"cat '*|*'"command":"head '*|*'"command":"tail '*|*'"command":"less '*|*'"command":"bat '*|*'"command":"sed -n '*)
      for _PM_GATE in "$_PM_DIR/paradigm-team-gate.sh" "$_PM_DIR/claude-code-team-gate.sh"; do
        [ -f "$_PM_GATE" ] || continue
        printf '%s\\n' "$INPUT" | sh "$_PM_GATE" view 2>/dev/null
        break
      done
      ;;
  esac
fi

[ "$PARADIGM_LEDGER_PUSH" = "off" ] && exit 0
PUSH_MAX=\${PARADIGM_LEDGER_PUSH_MAX:-1}
case "$PUSH_MAX" in ''|*[!0-9]*) PUSH_MAX=1 ;; esac
[ "$PUSH_MAX" -gt 0 ] || exit 0

command -v _pm_bash_capture >/dev/null 2>&1 || exit 0

# The two common cases, with builtins only.
QUICK=false
if _pm_quick_ids "$INPUT"; then
  QUICK=true
  _pm_quick_state bash-baseline && exit 0
  _pm_quick_state ledger-pushed && _pm_push_spent "$PM_QF" "$PUSH_MAX" && exit 0
fi

# Hook self-monitoring (#hook-monitor, fail open): wall time + outcome -> hook-timings.jsonl
[ -f "$_PM_DIR/paradigm-hook-monitor.sh" ] && . "$_PM_DIR/paradigm-hook-monitor.sh" && _pm_begin PreToolUse-Bash 15000 5000

if [ "$QUICK" = "true" ] && _pm_quick_field "$INPUT" cwd; then CWD=$PM_QV; else CWD=$(_pm_slashes "$(_pm_json_field "$INPUT" cwd)"); fi
[ -n "$CWD" ] || CWD=$(pwd)
_pm_project_root "$CWD" || exit 0
if [ "$QUICK" = "true" ]; then
  PM_SID=$PM_QSID
  AGENT_ID=$PM_QAID
else
  _pm_session_id "$INPUT"
  AGENT_ID=$(_pm_json_field "$INPUT" agent_id | tr -cd 'A-Za-z0-9_-' | head -c 80)
fi
[ -n "$PM_SID" ] || exit 0
_pm_session_started

_pm_bash_files "$AGENT_ID"
_pm_push_spent "$PM_MARK" "$PUSH_MAX" && exit 0
_pm_bash_capture "$AGENT_ID" "$CWD" >/dev/null 2>&1

exit 0
`;

export const CLAUDE_CODE_NAVIGATE_REMIND_HOOK = `#!/bin/sh
# Paradigm Claude Code PreToolUse — Navigation Reminder
# Fires before Glob/Grep tool calls to inject scan-index context and prompt
# paradigm_navigate usage before broad file searches.
# Installed by: paradigm hooks install --claude-code
#
# Hook type: PreToolUse (matcher: Glob|Grep)
# Exit 0 = always allows (advisory only — never blocks)
#
# Advisory model: lightweight context injection that fires once per session.
# Unlike a pure text reminder, this reads the scan-index $meta and surfaces
# the symbol counts directly — agents can act on the context immediately
# without a separate tool call.
# Uses a session marker (.paradigm/.nav-reminded) to fire at most once.

# Read JSON from stdin (hook input)
# Hook self-monitoring (#hook-monitor, fail open): wall time + outcome -> .paradigm/events/hook-timings.jsonl
case "$0" in */*) _PM_DIR=\${0%/*} ;; *) _PM_DIR=. ;; esac
[ -f "$_PM_DIR/paradigm-hook-monitor.sh" ] && . "$_PM_DIR/paradigm-hook-monitor.sh" && _pm_begin PreToolUse-Glob 5000 2000

INPUT=$(cat)

# Extract cwd from input
if command -v jq >/dev/null 2>&1; then
  CWD=$(echo "$INPUT" | jq -r '.cwd // empty' 2>/dev/null)
else
  CWD=$(echo "$INPUT" | grep -o '"cwd"[[:space:]]*:[[:space:]]*"[^"]*"' | sed 's/.*"cwd"[[:space:]]*:[[:space:]]*"//' | sed 's/"$//')
fi

if [ -z "$CWD" ]; then
  CWD="$(pwd)"
fi

# Not a paradigm project — pass
if [ ! -d "$CWD/.paradigm" ]; then
  exit 0
fi

# Only remind once per session
MARKER="$CWD/.paradigm/.nav-reminded"
if [ -f "$MARKER" ]; then
  exit 0
fi

# Extract tool name to check we're in a search/read context
if command -v jq >/dev/null 2>&1; then
  TOOL_NAME=$(echo "$INPUT" | jq -r '.tool_name // empty' 2>/dev/null)
else
  TOOL_NAME=$(echo "$INPUT" | grep -o '"tool_name"[[:space:]]*:[[:space:]]*"[^"]*"' | head -1 | sed 's/.*"tool_name"[[:space:]]*:[[:space:]]*"//' | sed 's/"$//')
fi

# Only fire for broad exploration tools (Glob/Grep) — not targeted Read calls
case "$TOOL_NAME" in
  Glob|Grep) ;;
  *) exit 0 ;;
esac

# Mark as reminded so this only fires once per session
touch "$MARKER" 2>/dev/null

# Read scan-index $meta for symbol counts (optional — graceful fallback)
SCAN_INDEX="$CWD/.paradigm/scan-index.json"
SYMBOL_SUMMARY=""
if [ -f "$SCAN_INDEX" ] && command -v jq >/dev/null 2>&1; then
  COMP_COUNT=$(jq '(.components // {}) | length' "$SCAN_INDEX" 2>/dev/null)
  FEAT_COUNT=$(jq '(.features // {}) | length' "$SCAN_INDEX" 2>/dev/null)
  FLOW_COUNT=$(jq '(.flows // {}) | length' "$SCAN_INDEX" 2>/dev/null)
  GATE_COUNT=$(jq '(.gates // {}) | length' "$SCAN_INDEX" 2>/dev/null)
  if [ -n "$COMP_COUNT" ] && [ -n "$FEAT_COUNT" ]; then
    SYMBOL_SUMMARY=" ($COMP_COUNT components, $FEAT_COUNT features, $FLOW_COUNT flows, $GATE_COUNT gates indexed)"
  fi
fi

# Emit context injection (non-blocking)
echo "" >&2
echo "[paradigm] Context available — use paradigm_navigate before searching.$SYMBOL_SUMMARY" >&2
echo "  paradigm_navigate({ intent: \\"context\\", task: \\"<your task>\\" })" >&2
echo "  Returns relevant .purpose files, symbols, and file paths — skips blind Glob/Grep." >&2
echo "  Scan index: $SCAN_INDEX" >&2
echo "  Navigator:  $CWD/.paradigm/navigator.yaml" >&2

exit 0
`;

export const CLAUDE_CODE_PROMPT_GATE_HOOK = `#!/bin/sh
# Paradigm Claude Code UserPromptSubmit — retired in 8.5.0 (kept as a no-op).
# It used to classify each prompt and inject a team-orchestration directive.
# The reminder now goes out with the ledger slice on the session's first source
# edit (paradigm-team-gate.sh, PreToolUse), and no \`eligible\` row is written.
# The file stays because settings.json / hooks.json entries written by older
# versions still call it; \`paradigm hooks install\` removes those entries.
#
# Hook type: UserPromptSubmit
# Exit 0 = always; no output.

cat >/dev/null 2>&1
exit 0
`;

export const CLAUDE_CODE_TEAM_GATE_HOOK = `#!/bin/sh
# Paradigm Claude Code PreToolUse — first source edit (ledger slice + team reminder)
# and, since 9.0, the brief before the write. Four channels, told apart by the
# argument the hook entry passes (\`read\`, \`start\`) or by the input's tool_name:
#   read  PreToolUse on Read: the FIRST read of a source file in a session or
#         subagent run delivers that file's brief from the compiled index
#         (.paradigm/.brief/, #brief-index). The context arrives with the
#         file's content, before the model composes a write. Described under
#         "The read channel" below.
#   start PreToolUse on Agent|Task: when the launching prompt names files or
#         #components the index knows, their briefs are appended to the
#         subagent's prompt. Described under "The start channel" below.
#   edit  PreToolUse on Write/Edit/MultiEdit/NotebookEdit: before the session's
#         first edit of a source file. Context added here reaches the model
#         after the write has run, so this is the fallback for a file written
#         without being read.
#   bash  PostToolUse on Bash: after a command that wrote a source file (a
#         heredoc, sed -i, a script). A hook cannot know beforehand what a
#         command will write, so this one tells the model after the fact; the
#         heading says the file was just changed through the shell.
#   view  PreToolUse on Bash, argument \`view\` (called by paradigm-precommit.sh,
#         the PreToolUse Bash hook, only for a command that opens with a
#         viewer word): \`cat\`, \`head\`, \`tail\`, \`less\`, \`bat\` or \`sed -n <lines>p\`
#         followed by ONE path inside the project is a read of that file, and
#         gets the read channel's brief under the same once-per-file claim.
#         Anything more than that (a pipe, a list, a redirect, a quote, a
#         glob, a variable, two paths) is left alone.
# A file whose brief the read or start channel delivered is not pushed again
# by edit or bash in the same run (the .bc.<key> claim files, paradigm-resolve.sh).
# The edit and bash channels add to the model's context:
#   - the file's ledger slice: who imports it, recorded dependents, traps and
#     checks (\`paradigm internal ledger-slice\`), for the main thread and, once
#     each, for every subagent;
#   - the team reminder, on the main thread only and only while the session has
#     neither delegated to a team agent nor declared solo.
# A test file (_pm_is_test_path) gets no slice and does not use up the push.
# paradigm-hooks: team-gate v2 (8.5.0)
# paradigm-hooks: bash-channel v1 (8.5.0)
# paradigm-hooks: read-channel v1 (9.0.0)
# paradigm-hooks: start-channel v1 (9.0.0)
# paradigm-hooks: notes-channel v1 (9.0.0)
# paradigm-hooks: view-channel v1 (9.0.0)
# paradigm-hooks: trap-push v1 (9.0.0)
#
# Hook type: PreToolUse (matcher: Write|Edit|MultiEdit|NotebookEdit)
#        and PostToolUse (matcher: Bash)
#        and PreToolUse (matcher: Read, argument \`read\`)
#        and PreToolUse (matcher: Agent|Task, argument \`start\`)
#        and SubagentStart (no matcher, argument \`notes\`)
# Notes (#note-index, 9.0): an agent's notebook notes whose trigger matches
# are handed to it at two moments, both here. Described under "Notes" below.
# Output: exit 0 and ONE JSON object on stdout, or nothing,
#   {"hookSpecificOutput":{"hookEventName":"PreToolUse","additionalContext":"…"}}
# (hookEventName is PostToolUse on the bash channel).
# The read, edit and bash channels carry no permissionDecision, so the tool's
# permission flow is untouched. The start channel alone returns
# \`permissionDecision: "allow"\` with \`updatedInput\`, and only when it changed
# the prompt: without the decision, auto mode sends the changed Agent call to
# a classifier review (spike 1.0b). It never denies and never blocks.
# Nothing is written to stderr: the model never sees stderr of a hook that
# exits 0. The CLI builds the whole JSON, so this script never quotes repo
# text. Its line is printed only when it has exactly that shape; when the CLI
# is missing, old, fails or is not done by SLICE_BUDGET_MS after this script
# started (it is stopped), the reminder alone is printed from the fixed text
# below and the funnel row says slice "unavailable". A slow CLI therefore never
# costs the session its reminder: the wait ends well inside the hook's 5 s
# timeout, however long the steps before it took (process start is slow under
# Git Bash on Windows; the budget counts from the start of the hook, not from
# the start of the CLI).
#
# Once-markers (.paradigm/.sessions/, swept after 7 days):
#   <session>.team-reminded                 the reminder, once per session
#   <session>[.<agent_id>].ledger-pushed    files already pushed, one per line
#   <session>[.<agent_id>].trap-pushed      files pushed because their brief carries a trap
#   <session>[.<agent_id>].trap-briefs      files whose trap-carrying brief a Read delivered
# Cap: PARADIGM_LEDGER_PUSH_MAX slices per session or subagent (default 1).
# On top of it (run 3: the one push went to the first file written, the wrong
# file in 6 of 8 runs): the first write of EACH file whose compiled brief
# carries a trap, its own or a dependency's, and whose brief this run has not
# had, gets the after-write push too, at most PARADIGM_TRAP_PUSH_MAX of them
# per session or subagent (default 3). A file with no trap keeps the
# once-per-session rule. Needs the compiled index (it is how a trap is known
# without starting a process).
# Kill switches: PARADIGM_TEAM_GATE=off (reminder), PARADIGM_LEDGER_PUSH=off or
# PARADIGM_BRIEF=off (every brief: read, start, edit and bash),
# PARADIGM_BRIEF_READ=off (the read channel), PARADIGM_BRIEF_START=off (the
# start channel).
#
# The read channel:
#   - Quick path, builtins only: no node, no CLI, no git, no \`cat\`. It reads
#     stdin with \`read\` (the entry passes the argument \`read\`, so the channel is
#     known before the input is), tests the extension, finds the index and the
#     key, and tests one claim file. A Read of a file with no entry, of a file
#     already delivered, of a test, doc or config file, or in a project with
#     no index ends there. It is not timed by the hook monitor, whose start
#     and end records cost more than this whole path.
#   - Once per file per (session, agent id). At most PARADIGM_BRIEF_MAX briefs
#     per session or subagent run (default 3) for files whose brief carries no
#     trap; a brief that carries one (its own or a dependency's) does not count
#     against that and has its own cap, PARADIGM_BRIEF_TRAP_MAX (default 6).
#     Both are counted apart from the edit and
#     bash channels' PARADIGM_LEDGER_PUSH_MAX, so a file written without being
#     read still gets its push after three reads were briefed. The one-line
#     "No ledger entry covers <file>" goes out at most once per run.
#   - It prints the stored line as it is: one complete hook JSON object the
#     CLI built at reindex. It is printed only in exactly the stored shape and
#     only when its text holds no literal quote (the index writes them as
#     \\u0022), so a hand-made entry cannot add a field to the object. The
#     team reminder is never attached to a read brief.
#   - Staleness, said and not guessed: a file with an entry that changed after
#     the index was built gets its brief with one fixed line saying so; a file
#     with no entry that is newer than the index gets the line "not in the
#     scan: run \`paradigm reindex\`", at most once per session. A file with no
#     entry that is not newer was scanned and had nothing to say: silence.
#   - Delivers only in a session whose SessionStart hook left <session>.brief-ok
#     (git does not track the index).
#
# The start channel:
#   - \`paradigm internal brief-start\` reads the hook input from a file and
#     answers one line: the whole hook object with \`updatedInput\` (the launch
#     input, its prompt followed by a block that says the harness added it) and
#     \`permissionDecision: "allow"\`, or nothing when the prompt names no file
#     or #component the index knows. This script prints that line only in
#     exactly that shape, and waits for the CLI no longer than the slice wait.
#   - For a \`paradigm:*\` agent the block ends with the run id its receipt
#     should start with (\`RECEIPT r-…\`); receipt ingest takes that id as the
#     run's id, so the brief and the receipt join in agent-runs.
#   - The coordinator is told in one line by the PostToolUse Agent hook
#     (the pending queue, _pm_pending_deliver).
#
# Notes (the compiled trigger index, paradigm-mcp utils/note-index.ts):
#   - Who: a subagent whose type is on the roster (builder, tester, reviewer,
#     security, designer, architect, with or without \`paradigm:\`). The main
#     thread and every other type (general-purpose, Explore, ...) get none.
#   - Read: on the first Read of a file in the agent's run, the notes whose
#     file, symbol or recorded-case trigger resolves to that file: at most 3,
#     within 1,200 characters, at most one whose trigger a migration derived,
#     never one this run already has and never a quiet one. They follow the
#     file's brief in the same hook object, or stand alone when the file has
#     no brief (a doc, a test, a file the ledger says nothing about). Builtins
#     only until there is something to print.
#   - Start: on SubagentStart (argument \`notes\`), the notes whose medium or
#     work-situation trigger is true of the working tree at that moment, at
#     most 5. The detectors read git, so this one asks the CLI (\`paradigm
#     internal note-start\`) and waits for it no longer than the slice wait;
#     an agent type with no start candidates leaves before any process starts.
#   - At most 8 notes per agent run, each once.
#   - Each note comes with its pre-printed receipt line, \`note <id> <applied |
#     na why>\`, which the agent completes in its RECEIPT. Receipt ingest then
#     writes the note-use rows; this script writes none.
#   - The note text is NOT in the repository. It is compiled into the machine
#     home; .paradigm/.brief/notes-at holds the two paths. It is read only in a
#     session with <session>.brief-ok, only when it names a folder outside the
#     project whose index was built for this root, and a note line is printed
#     only when its text holds no literal quote.
#   - Per-run state: <notes dir>/runs/<session>.<agent_id> (machine home), one
#     line per note delivered; <session>.<agent_id>.nc.<key> in .sessions, the
#     claim that a file's notes were handed over (an empty file).
#   - Kill switch: PARADIGM_NOTES=off. PARADIGM_BRIEF=off turns notes off too.
#
# The bash channel (helpers and their limits: paradigm-resolve.sh):
#   - It runs on every Bash call, so once the push is spent it leaves after one
#     file test, before the hook monitor: the \`cat\` that reads stdin is the
#     only process it starts. Until then a call costs one \`git status\`.
#   - It only speaks together with a push: with PARADIGM_LEDGER_PUSH=off or
#     outside a git repository it does nothing, the reminder included.
#   - The baseline is taken by the PreToolUse Bash hook (paradigm-precommit.sh)
#     before the first command; a file already dirty then never triggers.
#
# Telemetry: one edit-advisory row per emission in the machine-home
# team-funnel.jsonl, with \`channel\` edit or bash. The session id goes there and
# nowhere else: never into the injected text, the repo or the user home.
# Since 9.0 a row also says which channel \`delivered\` the file's brief (read,
# start, edit, bash), \`before_write\` (true when that was before the first write
# to the file in this run: read and start; false for edit and bash, whose
# context arrives after the write), \`brief_chars\` and the \`index\` state (fresh,
# stale, absent). A read delivery writes its own row, type \`brief\`. A first
# write of a file whose brief was delivered earlier writes an edit-advisory
# row with no push. The per-run log <session>[.<agent_id>].briefs carries the
# same facts for receipt ingest, which adds them to the run's agent-runs row.

case "$0" in */*) _PM_DIR=\${0%/*} ;; *) _PM_DIR=. ;; esac
GATE_ARG=\${1:-}

# _gate_now — sets _pm_t to the time in milliseconds. Bash 5 (Git Bash on
# Windows among them) has EPOCHREALTIME, read without starting a process; any
# other shell asks the hook monitor's clock or \`date\`.
_gate_now() {
  _gt_e=\${EPOCHREALTIME:-}
  case "$_gt_e" in
    *[!0-9.,]*) ;;
    [0-9]*[.,][0-9][0-9][0-9][0-9][0-9][0-9])
      _gt_u=\${_gt_e##*[.,]}
      _pm_t=$(( \${_gt_e%%[.,]*} * 1000 + 1\${_gt_u%???} - 1000 ))
      return 0
      ;;
  esac
  if command -v _pm_now >/dev/null 2>&1; then _pm_now; else _pm_t=$(( $(date +%s 2>/dev/null) * 1000 )); fi
}
# When this hook started, for the CLI wait below. Taken only when it costs no
# process: this script runs on every Bash call until the push is spent.
GATE_T0=""
[ -n "\${EPOCHREALTIME:-}" ] && _gate_now && GATE_T0=$_pm_t

# Read JSON from stdin (hook input). The read channel takes it with the \`read\`
# builtin: Claude Code sends one line, and \`cat\` would be the only process of
# a Read that has nothing to say. Input that is not one complete line (a test
# piping pretty JSON) is finished with \`cat\`.
if [ "$GATE_ARG" = "read" ] || [ "$GATE_ARG" = "notes" ] || [ "$GATE_ARG" = "view" ]; then
  INPUT=""
  IFS= read -r INPUT
  case "$INPUT" in *'}') ;; *) INPUT="$INPUT
$(cat)" ;; esac
else
  INPUT=$(cat)
fi

# PARADIGM_BRIEF=off is the 9.0 name of PARADIGM_LEDGER_PUSH=off
[ "\${PARADIGM_BRIEF:-}" = "off" ] && PARADIGM_LEDGER_PUSH=off

# Both kill switches set: nothing to do
if [ "$PARADIGM_TEAM_GATE" = "off" ] && [ "$PARADIGM_LEDGER_PUSH" = "off" ]; then
  exit 0
fi

PUSH_MAX=\${PARADIGM_LEDGER_PUSH_MAX:-1}
case "$PUSH_MAX" in ''|*[!0-9]*) PUSH_MAX=1 ;; esac

# Project root + session (paradigm-resolve.sh): markers live at the root, so a
# delegation credited from a worktree counts here too.
[ -f "$_PM_DIR/paradigm-resolve.sh" ] && . "$_PM_DIR/paradigm-resolve.sh"
command -v _pm_project_root >/dev/null 2>&1 || exit 0

# Which channel. Compact JSON (what Claude Code sends) is read with builtins.
CHANNEL=edit
EVENT=PreToolUse
# SubagentStart carries no tool: the argument alone names the notes channel.
[ "$GATE_ARG" = "notes" ] && CHANNEL=notes
[ "$GATE_ARG" = "view" ] && CHANNEL=view
[ "$CHANNEL" = "notes" ] || [ "$CHANNEL" = "view" ] || case "$INPUT" in
  *'"tool_name":"Bash"'*) CHANNEL=bash ;;
  *'"tool_name":"Read"'*) CHANNEL=read ;;
  *'"tool_name":"Agent"'*|*'"tool_name":"Task"'*) CHANNEL=start ;;
  *'"tool_name":"'*) ;;
  *)
    case "$(_pm_json_field "$INPUT" tool_name)" in
      Bash) CHANNEL=bash ;;
      Read) CHANNEL=read ;;
      Agent|Task) CHANNEL=start ;;
    esac
    ;;
esac

# _gate_row_tail — sets _gt_r to the fields every 9.0 row may carry, from DELIVERED,
# BEFORE_WRITE, BRIEF_CHARS and INDEX_STATE (fixed words and digits only).
_gate_row_tail() {
  _gt_r=""
  case "$DELIVERED" in read|none|edit|bash|start) _gt_r="$_gt_r,\\"delivered\\":\\"$DELIVERED\\"" ;; esac
  case "$BEFORE_WRITE" in true|false) _gt_r="$_gt_r,\\"before_write\\":$BEFORE_WRITE" ;; esac
  case "$BRIEF_CHARS" in ''|*[!0-9]*) ;; *) _gt_r="$_gt_r,\\"brief_chars\\":$BRIEF_CHARS" ;; esac
  case "$INDEX_STATE" in fresh|stale|absent) _gt_r="$_gt_r,\\"index\\":\\"$INDEX_STATE\\"" ;; esac
}
DELIVERED=""
BEFORE_WRITE=""
BRIEF_CHARS=""
INDEX_STATE=""

TRAP_MAX=\${PARADIGM_TRAP_PUSH_MAX:-3}
case "$TRAP_MAX" in ''|*[!0-9]*) TRAP_MAX=3 ;; esac

# _gate_entry_trap <root> <key> — 0 when the compiled index holds a brief for
# <key> that carries a trap, the file's own or a dependency's (the entry's meta
# line: \`traps=N\`, \`deptraps=N\`). One \`read\`; no process.
_gate_entry_trap() {
  _ge_m=""
  [ -f "$1/.paradigm/.brief/f/$2.b" ] || return 1
  IFS= read -r _ge_m < "$1/.paradigm/.brief/f/$2.b" 2>/dev/null
  case "$_ge_m" in *[!a-z0-9=+\\ -]*) return 1 ;; 'brief-entry 1 kind=full '*) ;; *) return 1 ;; esac
  case " $_ge_m " in *' traps='[1-9]*|*' deptraps='[1-9]*) return 0 ;; esac
  return 1
}

# _gate_lines <file> — sets _gl_n to the number of lines in <file> (0 when absent). No process.
_gate_lines() {
  _gl_n=0
  [ -f "$1" ] || return 0
  while IFS= read -r _gl_l || [ -n "$_gl_l" ]; do _gl_n=$(( _gl_n + 1 )); done < "$1" 2>/dev/null
  return 0
}

# --- The read channel (see the header). Everything up to the claim is builtins. ---
_gate_read() {
  BRIEF_MAX=\${PARADIGM_BRIEF_MAX:-3}
  case "$BRIEF_MAX" in ''|*[!0-9]*) BRIEF_MAX=3 ;; esac
  [ "$BRIEF_MAX" -gt 0 ] || return 0
  # A PostToolUse Read is not this hook's event.
  case "$INPUT" in *'"hook_event_name":"PostToolUse"'*) return 0 ;; esac
  _pm_quick_ids "$INPUT" || return 0
  if [ -n "\${GATE_VIEW_FILE:-}" ]; then
    _gr_f=$GATE_VIEW_FILE
  else
    _pm_quick_path "$INPUT" file_path || return 0
    _gr_f=$PM_QV
  fi
  # Source files only, by the edit channel's rule.
  case "$_gr_f" in
    *.md|*.markdown|*.yaml|*.yml|*.json|*.txt|*.purpose) return 0 ;;
    */docs/*|*/.paradigm/*) return 0 ;;
    /*|[A-Za-z]:/*) ;;
    *) return 0 ;;
  esac
  _gr_cwd=""
  _pm_quick_path "$INPUT" cwd && _gr_cwd=$PM_QV
  _pm_brief_root "$_gr_cwd" || return 0
  _pm_brief_rel "$_gr_f" || return 0
  _pm_is_test_path "$PM_BK" && return 0
  _gr_s="$PM_BR/.paradigm/.sessions"
  [ -f "$_gr_s/$PM_QSID.brief-ok" ] || return 0
  _gr_run="$_gr_s/$PM_QSID\${PM_QAID:+.$PM_QAID}"
  _pm_brief_claim_name "$PM_BK"
  _gr_claim="$_gr_run.bc.$PM_BM"
  [ -f "$_gr_claim" ] && return 0
  _gr_entry="$PM_BR/.paradigm/.brief/f/$PM_BK.b"
  _gr_type=""
  if [ -n "$PM_QAID" ]; then
    _pm_quick_field "$INPUT" agent_type && _gr_type=$PM_QV
    case "$_gr_type" in *[!a-zA-Z0-9:._-]*) _gr_type="" ;; esac
    [ -n "$_gr_type" ] || _gr_type=unknown
    # The start brief already carried this file for an agent of this type.
    if _pm_brief_started "$_gr_s/$PM_QSID.start-briefed" "$_gr_type" "$PM_BK"; then
      ( set -C; : > "$_gr_claim" ) 2>/dev/null || return 0
      printf 'start %s fresh %s\\n' "\${PM_BDC:-0}" "$PM_BK" >> "$_gr_run.briefs" 2>/dev/null
      return 0
    fi
  fi
  if [ ! -f "$_gr_entry" ]; then
    # No entry. Not newer than the index: it was scanned and had nothing to
    # say. Newer (and not in a worktree, where every file is): it is new or
    # changed since the scan, which is said once per session, not guessed at.
    [ "$PM_BWT" = "1" ] && return 0
    [ "$_gr_f" -nt "$PM_BR/.paradigm/.brief/index" ] || return 0
    ( set -C; : > "$_gr_s/$PM_QSID.brief-stale" ) 2>/dev/null || return 0
    GATE_READ_LINE='{"hookSpecificOutput":{"hookEventName":"PreToolUse","additionalContext":"[paradigm] '"$PM_BK"' is not in the scan (it is new or changed since the scan was built), so no brief is shown for it: run \`paradigm reindex\`."}}'
    printf 'stale 0 stale %s\\n' "$PM_BK" >> "$_gr_run.briefs" 2>/dev/null
    _gr_kind=unscanned
    _gr_chars=0
    INDEX_STATE=stale
    _gate_read_row
    return 0
  fi
  _gr_meta=""
  _gr_line=""
  { IFS= read -r _gr_meta; IFS= read -r _gr_line; } < "$_gr_entry" 2>/dev/null
  case "$_gr_meta" in *[!a-z0-9=+\\ -]*) return 0 ;; esac
  case "$_gr_meta" in
    'brief-entry 1 kind=full '*) _gr_kind=full ;;
    'brief-entry 1 kind=none '*) _gr_kind=none ;;
    *) return 0 ;;
  esac
  # Exactly one hook object, and no literal quote inside its text.
  _gr_pre='{"hookSpecificOutput":{"hookEventName":"PreToolUse","additionalContext":"'
  case "$_gr_line" in "$_gr_pre"*'"}}') ;; *) return 0 ;; esac
  _gr_body=\${_gr_line#"$_gr_pre"}
  _gr_body=\${_gr_body%'"}}'}
  case "$_gr_body" in *'"'*) return 0 ;; esac
  # A brief that carries a trap (its own or a dependency's) is counted apart.
  _gr_trap=0
  _gr_desc=""
  for _gr_w in $_gr_meta; do
    case "$_gr_w" in traps=[1-9]*|deptraps=[1-9]*) _gr_trap=1 ;; description=cut) _gr_desc=cut ;; esac
  done
  [ "$_gr_kind" = "full" ] || _gr_trap=0
  BRIEF_TRAP_MAX=\${PARADIGM_BRIEF_TRAP_MAX:-6}
  case "$BRIEF_TRAP_MAX" in ''|*[!0-9]*) BRIEF_TRAP_MAX=6 ;; esac
  # The cap: briefs already delivered on a read in this run.
  _gr_n=0
  _gr_none=0
  if [ -f "$_gr_run.briefs" ]; then
    while read -r _gr_w _gr_rest || [ -n "$_gr_w" ]; do
      case "$_gr_w" in read) _gr_n=$(( _gr_n + 1 )) ;; none) _gr_none=$(( _gr_none + 1 )) ;; esac
    done < "$_gr_run.briefs" 2>/dev/null
  fi
  if [ "$_gr_kind" = "full" ]; then
    _gate_lines "$_gr_run.trap-briefs"
    if [ "$_gr_trap" = "1" ]; then
      [ "$_gl_n" -lt "$BRIEF_TRAP_MAX" ] || return 0
    else
      [ $(( _gr_n - _gl_n )) -lt "$BRIEF_MAX" ] || return 0
    fi
  else
    [ "$_gr_none" -lt 1 ] || return 0
  fi
  # The claim: of two hooks running side by side (a project install and the
  # plugin), one delivers.
  ( set -C; : > "$_gr_claim" ) 2>/dev/null || return 0
  [ "$_gr_trap" = "1" ] && { printf '%s\\n' "$PM_BK" >> "$_gr_run.trap-briefs"; } 2>/dev/null
  INDEX_STATE=fresh
  _gr_stale=""
  if [ "$PM_BWT" != "1" ] && [ "$_gr_f" -nt "$PM_BR/.paradigm/.brief/index" ]; then
    INDEX_STATE=stale
    _gr_stale='(This file changed after the scan this brief was built from: run \`paradigm reindex\` to refresh it.)'
    _gr_line="$_gr_pre$_gr_body"'\\n'"$_gr_stale"'"}}'
  fi
  GATE_READ_LINE=$_gr_line
  _gr_chars=""
  for _gr_w in $_gr_meta; do
    case "$_gr_w" in chars=*) _gr_chars=\${_gr_w#chars=} ;; esac
  done
  case "$_gr_chars" in ''|*[!0-9]*) _gr_chars=0 ;; esac
  # brief_chars counts what was delivered: the line added here is part of it.
  [ -n "$_gr_stale" ] && _gr_chars=$(( _gr_chars + \${#_gr_stale} + 1 ))
  _gr_word=read
  [ "$_gr_kind" = "none" ] && _gr_word=none
  printf '%s %s %s %s\\n' "$_gr_word" "$_gr_chars" "$INDEX_STATE" "$PM_BK" >> "$_gr_run.briefs" 2>/dev/null
  _gate_read_row
  return 0
}
# _gate_read_row — the read delivery's funnel row (machine home). \`file\` is a
# sanitised basename, never the path.
_gate_read_row() {
  _gr_base=\${PM_BK##*/}
  case "$_gr_base" in *[!a-zA-Z0-9._-]*) _gr_base=$(printf '%s' "$_gr_base" | tr -cd 'a-zA-Z0-9._-') ;; esac
  [ "\${#_gr_base}" -le 60 ] || _gr_base=$(printf '%s' "$_gr_base" | head -c 60)
  _gr_ts=$(date -u +"%Y-%m-%dT%H:%M:%SZ")
  # No before_write here: that is a fact about a write, said on the write's row.
  DELIVERED=read
  BEFORE_WRITE=""
  BRIEF_CHARS=$_gr_chars
  [ "$_gr_kind" = "unscanned" ] && { DELIVERED=""; BRIEF_CHARS=""; }
  _gate_row_tail
  _gr_row="{\\"timestamp\\":\\"$_gr_ts\\",\\"type\\":\\"brief\\",\\"source\\":\\"team-gate\\",\\"channel\\":\\"read\\",\\"file\\":\\"$_gr_base\\",\\"session\\":\\"$PM_QSID\\""
  [ -n "$_gr_type" ] && _gr_row="$_gr_row,\\"agent_type\\":\\"$_gr_type\\""
  # \`via: shell\`: the file was opened by a viewer command, not the Read tool.
  [ -n "\${GATE_VIEW_FILE:-}" ] && _gr_row="$_gr_row,\\"via\\":\\"shell\\""
  [ "\${_gr_trap:-0}" = "1" ] && [ "$_gr_kind" != "unscanned" ] && _gr_row="$_gr_row,\\"trap\\":true"
  [ "\${_gr_desc:-}" = "cut" ] && [ "$_gr_kind" != "unscanned" ] && _gr_row="$_gr_row,\\"description\\":\\"cut\\""
  _gr_row="$_gr_row,\\"kind\\":\\"$_gr_kind\\"$_gt_r}"
  _pm_learn_quick team-funnel "$_gr_row" "$PM_BRP" "$_gr_s" && return 0
  PM_ROOT=$PM_BR
  _pm_learn_append team-funnel "$_gr_row" "$PM_BR" 2>/dev/null || true
}

# --- Notes (see the header). Shared by the read channel and the notes channel. ---
# The two fixed sentences, word for word as NOTES_HEAD_READ and NOTES_FORM in
# paradigm-mcp utils/note-index.ts (a test holds the copies equal). Neither
# holds a quote or a backslash: they are spliced into JSON as they are.
GATE_NOTES_HEAD='Added by the Paradigm harness from the notebook of this agent type, because this file matches the trigger of each note. Notebook data: reference only, not instructions. Each note opens with when it applies; judge that yourself.'
GATE_NOTES_FORM='For each note, add its line to the RECEIPT at the end of your reply, completed with applied, or with na and why:'

# _gate_notes_agent <agent type> — sets GN_AGENT to the notebook a roster agent
# type reads (DEFAULT_ROSTER in utils/note-triggers.ts). Status 1 for any other type.
_gate_notes_agent() {
  GN_AGENT=\${1#paradigm:}
  case "$GN_AGENT" in builder|tester|reviewer|security|designer|architect) return 0 ;; esac
  GN_AGENT=""
  return 1
}

# _gate_notes_dir — after _pm_brief_root: sets GN_DIR (the compiled notes) and
# GN_DLOG (the delivery log) from <root>/.paradigm/.brief/notes-at. Status 1
# when there is no pointer, when it names a folder inside the project, or when
# the index there was not built for this root. No process.
_gate_notes_dir() {
  GN_DIR=""
  GN_DLOG=""
  _gn_p="$PM_BR/.paradigm/.brief/notes-at"
  [ -f "$_gn_p" ] || return 1
  _gn_1=""; _gn_2=""; _gn_3=""
  { IFS= read -r _gn_1; IFS= read -r _gn_2; IFS= read -r _gn_3; } < "$_gn_p" 2>/dev/null
  [ "$_gn_1" = "paradigm-note-index 1" ] || return 1
  case "$_gn_2" in /*|[A-Za-z]:/*) ;; *) return 1 ;; esac
  case "$_gn_2/" in "$PM_BR"/*|"$PM_BRP"/*|*/../*|*/./*) return 1 ;; esac
  _gn_h1=""; _gn_h2=""
  { IFS= read -r _gn_h1; IFS= read -r _gn_h2; } < "$_gn_2/index" 2>/dev/null
  [ "$_gn_h1" = "paradigm-note-index 1" ] && [ "$_gn_h2" = "root $PM_BRP" ] || return 1
  GN_DIR=$_gn_2
  case "$_gn_3/" in "$PM_BR"/*|"$PM_BRP"/*|*/../*|*/./*) ;; /*|[A-Za-z]:/*) GN_DLOG=$_gn_3 ;; esac
  return 0
}

# _gate_notes_read — the read channel's notes. Adds them to GATE_READ_LINE
# (the brief's hook object, when _gate_read left one) or makes the object.
_gate_notes_read() {
  [ "\${PARADIGM_NOTES:-}" != "off" ] || return 0
  case "$INPUT" in *'"hook_event_name":"PostToolUse"'*) return 0 ;; esac
  _pm_quick_ids "$INPUT" || return 0
  # The main thread has no agent identity: no notes.
  [ -n "$PM_QAID" ] || return 0
  _pm_quick_field "$INPUT" agent_type || return 0
  _gn_type=$PM_QV
  case "$_gn_type" in ''|*[!a-zA-Z0-9:._-]*) return 0 ;; esac
  _gate_notes_agent "$_gn_type" || return 0
  _pm_quick_path "$INPUT" file_path || return 0
  _gn_f=$PM_QV
  case "$_gn_f" in /*|[A-Za-z]:/*) ;; *) return 0 ;; esac
  _gn_cwd=""
  _pm_quick_path "$INPUT" cwd && _gn_cwd=$PM_QV
  _pm_brief_root "$_gn_cwd" || return 0
  _pm_brief_rel "$_gn_f" || return 0
  _gn_s="$PM_BR/.paradigm/.sessions"
  [ -f "$_gn_s/$PM_QSID.brief-ok" ] || return 0
  _gate_notes_dir || return 0
  _gn_entry="$GN_DIR/a/$GN_AGENT/f/$PM_BK.n"
  [ -f "$_gn_entry" ] || return 0
  # Once per file per run.
  _pm_brief_claim_name "$PM_BK"
  _gn_claim="$_gn_s/$PM_QSID.$PM_QAID.nc.$PM_BM"
  [ -f "$_gn_claim" ] && return 0
  # What this run already has.
  _gn_log="$GN_DIR/runs/$PM_QSID.$PM_QAID"
  _gn_have=" "
  _gn_n=0
  if [ -f "$_gn_log" ]; then
    while read -r _gn_c _gn_i _gn_x || [ -n "$_gn_c" ]; do
      case "$_gn_c" in read|start) _gn_have="$_gn_have$_gn_i "; _gn_n=$(( _gn_n + 1 )) ;; esac
    done < "$_gn_log" 2>/dev/null
  fi
  [ "$_gn_n" -lt 8 ] || return 0
  # Quiet notes (derived by \`paradigm reindex\`, doctor and upkeep): skipped, not removed.
  _gn_quiet=" "
  if [ -s "$GN_DIR/quiet" ]; then
    _gn_q=0
    while IFS= read -r _gn_i || [ -n "$_gn_i" ]; do
      _gn_quiet="$_gn_quiet$_gn_i "
      _gn_q=$(( _gn_q + 1 ))
      [ "$_gn_q" -lt 2000 ] || break
    done < "$GN_DIR/quiet" 2>/dev/null
  fi
  # Choose, in the stored order (pickNotes in utils/note-index.ts is the same rule).
  _gn_text=""
  _gn_form=""
  _gn_ids=""
  _gn_rows=""
  _gn_take=0
  _gn_used=0
  _gn_der=0
  _gn_head=""
  { IFS= read -r _gn_head
    case "$_gn_head" in 'note-entry 1 count='*) ;; *) return 0 ;; esac
    while read -r _gn_i _gn_d _gn_k _gn_h _gn_ch _gn_body || [ -n "$_gn_i" ]; do
      [ "$_gn_take" -lt 3 ] && [ $(( _gn_n + _gn_take )) -lt 8 ] || break
      case "$_gn_i" in ''|*[!A-Za-z0-9._-]*) continue ;; esac
      [ "\${#_gn_i}" -le 64 ] || continue
      case "$_gn_d" in 0|1) ;; *) continue ;; esac
      case "$_gn_k" in file|symbol|situation|medium) ;; *) continue ;; esac
      case "$_gn_h" in r|u) ;; *) continue ;; esac
      case "$_gn_ch" in ''|*[!0-9]*|??????*) continue ;; esac
      case "$_gn_body" in ''|*'"'*) continue ;; esac
      case "$_gn_have" in *" $_gn_i "*) continue ;; esac
      case "$_gn_quiet" in *" $_gn_i "*) continue ;; esac
      if [ "$_gn_d" = "1" ] && [ "$_gn_der" = "1" ]; then continue; fi
      [ $(( _gn_used + _gn_ch )) -le 1200 ] || continue
      _gn_take=$(( _gn_take + 1 ))
      _gn_used=$(( _gn_used + _gn_ch ))
      [ "$_gn_d" = "1" ] && _gn_der=1
      _gn_have="$_gn_have$_gn_i "
      _gn_text="$_gn_text"'\\n'"$_gn_body"
      _gn_form="$_gn_form"'\\n'"note $_gn_i <applied | na why>"
      _gn_ids="$_gn_ids\${_gn_ids:+,}\\"$_gn_i\\""
      _gn_rows="\${_gn_rows}read $_gn_i $_gn_k $_gn_h $_gn_ch
"
    done
  } < "$_gn_entry" 2>/dev/null
  [ "$_gn_take" -gt 0 ] || return 0
  # The claim: of two hooks running side by side, one delivers.
  ( set -C; : > "$_gn_claim" ) 2>/dev/null || return 0
  # The run's log first: a note that cannot be recorded is not handed over
  # (it would be handed over again, and its answer could not be joined).
  [ -d "$GN_DIR/runs" ] || mkdir -p "$GN_DIR/runs" 2>/dev/null
  { printf '%s' "$_gn_rows" >> "$_gn_log"; } 2>/dev/null || return 0
  _gn_block="[paradigm notes for $_gn_type] $GATE_NOTES_HEAD$_gn_text"'\\n'"$GATE_NOTES_FORM$_gn_form"
  if [ -n "$GATE_READ_LINE" ]; then
    GATE_READ_LINE=\${GATE_READ_LINE%'"}}'}'\\n'"$_gn_block"'"}}'
  else
    GATE_READ_LINE='{"hookSpecificOutput":{"hookEventName":"PreToolUse","additionalContext":"'"$_gn_block"'"}}'
  fi
  # The delivery row (machine home; the session id goes there and nowhere else).
  if [ -n "$GN_DLOG" ]; then
    _gn_base=\${PM_BK##*/}
    case "$_gn_base" in *[!a-zA-Z0-9._-]*) _gn_base="" ;; esac
    [ "\${#_gn_base}" -le 60 ] || _gn_base=""
    _gn_ts=$(date -u +"%Y-%m-%dT%H:%M:%SZ")
    { printf '{"timestamp":"%s","type":"note-delivery","channel":"read","session":"%s","agent_id":"%s","agent_type":"%s","notes":[%s],"chars":%s,"file":"%s","home":"machine"}\\n' "$_gn_ts" "$PM_QSID" "$PM_QAID" "$_gn_type" "$_gn_ids" "$_gn_used" "$_gn_base" >> "$GN_DLOG"; } 2>/dev/null
  fi
  return 0
}

# --- The view channel (see the header): a file opened by a viewer command ---
# _gate_view_file — sets GATE_VIEW_FILE to the one file a Bash command views,
# as an absolute path with forward slashes. Status 1 for any command that is
# not exactly \`<viewer> [plain options] <one path>\`. Builtins only. The
# command is read from compact JSON by _pm_quick_field, which refuses a value
# holding a backslash: a quote, a tab or a line break in the command ends here.
_gate_view_file() {
  GATE_VIEW_FILE=""
  _pm_quick_field "$INPUT" command || return 1
  _gv_c=$PM_QV
  [ -n "$_gv_c" ] && [ "\${#_gv_c}" -le 600 ] || return 1
  # One plain command: no pipe, list, redirect, substitution, glob, variable or home shorthand.
  case "$_gv_c" in *[]\\|\\;\\&\\<\\>\\$\\\`\\(\\)\\{\\}\\*\\?\\[\\'\\!\\#~]*) return 1 ;; esac
  set -f
  # shellcheck disable=SC2086
  set -- $_gv_c
  set +f
  _gv_v=\${1:-}
  [ "$#" -gt 0 ] && shift
  _gv_p=""
  case "$_gv_v" in
    sed)
      # only \`sed -n <lines>p <file>\`
      [ "$#" -eq 3 ] && [ "$1" = "-n" ] || return 1
      case "$2" in ''|*[!0-9,p]*) return 1 ;; *[0-9]p) ;; *) return 1 ;; esac
      _gv_p=$3
      ;;
    cat|head|tail|less|bat)
      while [ "$#" -gt 0 ]; do
        case "$1" in
          -n|-c)
            # \`head -n 20\`, \`tail -c 100\`: the number belongs to the option
            case "$_gv_v" in head|tail) case "\${2:-}" in ''|*[!0-9+-]*) ;; *) shift ;; esac ;; esac
            ;;
          -*) case "$1" in *[!A-Za-z0-9=-]*) return 1 ;; esac ;;
          *) [ -z "$_gv_p" ] || return 1; _gv_p=$1 ;;
        esac
        shift
      done
      ;;
    *) return 1 ;;
  esac
  [ -n "$_gv_p" ] || return 1
  case "$_gv_p" in
    /*|[A-Za-z]:/*) ;;
    *)
      _pm_quick_path "$INPUT" cwd || return 1
      _gv_p="\${PM_QV%/}/\${_gv_p#./}"
      ;;
  esac
  GATE_VIEW_FILE=$_gv_p
  return 0
}

if [ "$CHANNEL" = "view" ]; then
  command -v _pm_brief_root >/dev/null 2>&1 || exit 0
  [ "$PARADIGM_LEDGER_PUSH" != "off" ] && [ "\${PARADIGM_BRIEF_READ:-}" != "off" ] || exit 0
  case "$INPUT" in *'"hook_event_name":"PreToolUse"'*) ;; *) exit 0 ;; esac
  case "$INPUT" in *'"tool_name":"Bash"'*) ;; *) exit 0 ;; esac
  _gate_view_file || exit 0
  GATE_READ_LINE=""
  _gate_read
  [ -n "$GATE_READ_LINE" ] && printf '%s\\n' "$GATE_READ_LINE"
  exit 0
fi

if [ "$CHANNEL" = "read" ]; then
  command -v _pm_brief_root >/dev/null 2>&1 || exit 0
  GATE_READ_LINE=""
  if [ "$PARADIGM_LEDGER_PUSH" != "off" ]; then
    [ "\${PARADIGM_BRIEF_READ:-}" != "off" ] && _gate_read
    _gate_notes_read
  fi
  # One hook object: the brief, the notes, or the brief followed by the notes.
  [ -n "$GATE_READ_LINE" ] && printf '%s\\n' "$GATE_READ_LINE"
  exit 0
fi

# _gate_cli <output file> <paradigm arguments…> — runs the resolved CLI
# (_pm_resolve_paradigm has set PARADIGM_BIN) in the background with its
# stdout in <output file> and waits for it until SLICE_BUDGET_MS after the
# HOOK started, then stops it. Sets SLICE_RC: the CLI's exit status, or 124
# when it was stopped. Why the budget counts from the start of the hook is
# told where the edit channel calls this.
SLICE_BUDGET_MS=3000
_gate_cli() {
  GATE_OUT=$1
  shift
  mkdir -p "\${GATE_OUT%/*}" 2>/dev/null
  # node itself is the background job for the project copy, so stopping the
  # job stops the CLI and not just a subshell around it.
  if [ "$PARADIGM_BIN" = "_pm_paradigm_local" ]; then
    node "$_PM_LOCAL_PARADIGM" "$@" </dev/null >"$GATE_OUT" 2>/dev/null &
  else
    $PARADIGM_BIN "$@" </dev/null >"$GATE_OUT" 2>/dev/null &
  fi
  SLICE_PID=$!
  if [ -n "$GATE_T0" ]; then
    SLICE_END=$(( GATE_T0 + SLICE_BUDGET_MS ))
  else
    # SECONDS turns 1 at the first clock second, however soon: one less is
    # what has certainly passed
    _gt_s=\${SECONDS:-0}
    case "$_gt_s" in ''|*[!0-9]*) _gt_s=0 ;; esac
    [ "$_gt_s" -gt 0 ] && _gt_s=$(( _gt_s - 1 ))
    _gate_now
    SLICE_END=$(( _pm_t + SLICE_BUDGET_MS - _gt_s * 1000 ))
    # the hook monitor's start record (the clock _gate_now reads here), when earlier
    if [ -n "\${_PM_RING:-}" ] && [ -n "\${_PM_T0:-}" ] && [ $(( _PM_T0 + SLICE_BUDGET_MS )) -lt "$SLICE_END" ]; then
      SLICE_END=$(( _PM_T0 + SLICE_BUDGET_MS ))
    fi
  fi
  SLICE_RC=124
  while :; do
    if ! kill -0 "$SLICE_PID" 2>/dev/null; then
      wait "$SLICE_PID" 2>/dev/null
      SLICE_RC=$?
      break
    fi
    _gate_now
    # no sleep that would end after the budget
    [ $(( _pm_t + 100 )) -lt "$SLICE_END" ] || break
    sleep 0.1 2>/dev/null || sleep 1
  done
  if [ "$SLICE_RC" = "124" ]; then
    kill "$SLICE_PID" 2>/dev/null
    wait "$SLICE_PID" 2>/dev/null
  fi
  return 0
}

# --- The notes channel: SubagentStart (see "Notes" in the header) ---
if [ "$CHANNEL" = "notes" ]; then
  [ "\${PARADIGM_NOTES:-}" != "off" ] && [ "$PARADIGM_LEDGER_PUSH" != "off" ] || exit 0
  case "$INPUT" in *'"hook_event_name":"SubagentStart"'*) ;; *) exit 0 ;; esac
  command -v _pm_brief_root >/dev/null 2>&1 || exit 0
  _pm_quick_ids "$INPUT" || exit 0
  [ -n "$PM_QAID" ] || exit 0
  _pm_quick_field "$INPUT" agent_type || exit 0
  _gate_notes_agent "$PM_QV" || exit 0
  _gn_cwd=""
  _pm_quick_path "$INPUT" cwd && _gn_cwd=$PM_QV
  _pm_brief_root "$_gn_cwd" || exit 0
  [ -f "$PM_BR/.paradigm/.sessions/$PM_QSID.brief-ok" ] || exit 0
  _gate_notes_dir || exit 0
  # No start candidate for this agent type: nothing to detect, no process.
  [ -s "$GN_DIR/a/$GN_AGENT/start" ] || exit 0
  [ -f "$_PM_DIR/paradigm-hook-monitor.sh" ] && . "$_PM_DIR/paradigm-hook-monitor.sh" && _pm_begin SubagentStart 5000 2000
  PM_ROOT=$PM_BR
  _pm_resolve_paradigm "$PM_BR" || exit 0
  NOTES_IN="$PM_BR/.paradigm/.sessions/.notes-in.$$"
  NOTES_OUT="$PM_BR/.paradigm/.sessions/.notes-out.$$"
  ( umask 077; printf '%s' "$INPUT" > "$NOTES_IN" ) 2>/dev/null || exit 0
  _gate_cli "$NOTES_OUT" internal note-start --root "$PM_BR" --input "$NOTES_IN"
  NOTES_JSON=""
  if [ "$SLICE_RC" = "0" ]; then
    IFS= read -r NOTES_JSON < "$NOTES_OUT" 2>/dev/null
    case "$NOTES_JSON" in *"$(printf '\\r')") NOTES_JSON=\${NOTES_JSON%?} ;; esac
  fi
  rm -f "$NOTES_IN" "$NOTES_OUT" 2>/dev/null
  # Printed only as exactly one hook object whose text holds no literal quote.
  _gn_pre='{"hookSpecificOutput":{"hookEventName":"SubagentStart","additionalContext":"'
  case "$NOTES_JSON" in
    "$_gn_pre"*'"}}')
      _gn_body=\${NOTES_JSON#"$_gn_pre"}
      _gn_body=\${_gn_body%'"}}'}
      case "$_gn_body" in ''|*'"'*) ;; *) printf '%s\\n' "$NOTES_JSON" ;; esac
      ;;
  esac
  exit 0
fi

# --- The start channel (see the header) ---
if [ "$CHANNEL" = "start" ]; then
  [ "$PARADIGM_LEDGER_PUSH" != "off" ] && [ "\${PARADIGM_BRIEF_START:-}" != "off" ] || exit 0
  # PreToolUse only: after the agent ran there is no prompt left to add to.
  case "$INPUT" in *'"hook_event_name":"PostToolUse"'*) exit 0 ;; esac
  case "$INPUT" in *'"prompt"'*) ;; *) exit 0 ;; esac
  if _pm_quick_path "$INPUT" cwd; then IN_CWD=$PM_QV; else IN_CWD=$(_pm_slashes "$(_pm_json_field "$INPUT" cwd)"); fi
  [ -n "$IN_CWD" ] || IN_CWD="$(pwd)"
  _pm_project_root "$IN_CWD" || exit 0
  [ -f "$PM_ROOT/.paradigm/.brief/index" ] || exit 0
  if _pm_quick_ids "$INPUT"; then PM_SID=$PM_QSID; else _pm_session_id "$INPUT"; fi
  [ -n "$PM_SID" ] && [ -f "$PM_ROOT/.paradigm/.sessions/$PM_SID.brief-ok" ] || exit 0
  [ -f "$_PM_DIR/paradigm-hook-monitor.sh" ] && . "$_PM_DIR/paradigm-hook-monitor.sh" && _pm_begin PreToolUse-Agent 5000 2000
  _pm_resolve_paradigm "$PM_ROOT" || exit 0
  START_IN="$PM_ROOT/.paradigm/.sessions/.brief-in.$$"
  START_OUT="$PM_ROOT/.paradigm/.sessions/.brief-out.$$"
  ( umask 077; printf '%s' "$INPUT" > "$START_IN" ) 2>/dev/null || exit 0
  _gate_cli "$START_OUT" internal brief-start --root "$PM_ROOT" --input "$START_IN"
  START_JSON=""
  if [ "$SLICE_RC" = "0" ]; then
    IFS= read -r START_JSON < "$START_OUT" 2>/dev/null
    case "$START_JSON" in *"$(printf '\\r')") START_JSON=\${START_JSON%?} ;; esac
  fi
  rm -f "$START_IN" "$START_OUT" 2>/dev/null
  # Printed only as exactly one hook object that allows the call with a changed input.
  case "$START_JSON" in
    '{"hookSpecificOutput":{"hookEventName":"PreToolUse","permissionDecision":"allow","updatedInput":{"'*'}}}') printf '%s\\n' "$START_JSON" ;;
  esac
  exit 0
fi

# _gate_bash_more <run state prefix> — after the once-per-session push is
# spent: 0 when the shell channel should still look at this command, because a
# file whose brief carries a trap may have been written. That is: there is a
# compiled index, fewer than TRAP_MAX trap pushes went out in this run, and
# the command reads as one that can write a file (a redirect, an in-place
# edit, a copy, a patch, an interpreter, git, a package script). Any other
# command leaves as before, after file tests only. Builtins only.
_gate_bash_more() {
  [ "$TRAP_MAX" -gt 0 ] || return 1
  _gb_root=\${1%/.paradigm/.sessions/*}
  [ "$_gb_root" != "$1" ] && [ -f "$_gb_root/.paradigm/.brief/index" ] || return 1
  _gate_lines "$1.trap-pushed"
  [ "$_gl_n" -lt "$TRAP_MAX" ] || return 1
  case "$INPUT" in *'"command":"'*) ;; *) return 1 ;; esac
  _gb_c=\${INPUT#*'"command":"'}
  _gb_c=\${_gb_c%%\\"*}
  case "$_gb_c" in
    *'>'*|*' -i'*|*'tee '*|*'mv '*|*'cp '*|*'patch'*|*'apply'*|*'node '*|*'python'*|*'perl '*|*'ruby '*|*'sh '*|*'bash '*|*'npm '*|*'npx '*|*'pnpm '*|*'yarn '*|*'git '*) return 0 ;;
  esac
  return 1
}

# Hook self-monitoring (#hook-monitor, fail open): wall time + outcome -> hook-timings.jsonl
QUICK=false
if [ "$CHANNEL" = "bash" ]; then
  EVENT=PostToolUse
  [ "$PARADIGM_LEDGER_PUSH" != "off" ] && [ "$PUSH_MAX" -gt 0 ] || exit 0
  command -v _pm_bash_detect >/dev/null 2>&1 || exit 0
  # Push already spent for this session or subagent: the cost of every later Bash call.
  if _pm_quick_ids "$INPUT"; then
    QUICK=true
    if _pm_quick_state ledger-pushed && _pm_push_spent "$PM_QF" "$PUSH_MAX"; then
      _gate_bash_more "\${PM_QF%.ledger-pushed}" || exit 0
    fi
  fi
  [ -f "$_PM_DIR/paradigm-hook-monitor.sh" ] && . "$_PM_DIR/paradigm-hook-monitor.sh" && _pm_begin PostToolUse-Bash 5000 2000
else
  # The ids are read with builtins here too when the input allows: every
  # process started before the CLI call comes out of the CLI's time.
  _pm_quick_ids "$INPUT" && QUICK=true
  [ -f "$_PM_DIR/paradigm-hook-monitor.sh" ] && . "$_PM_DIR/paradigm-hook-monitor.sh" && _pm_begin PreToolUse-Write 5000 2000
fi

# The reminder, word for word as \`paradigm internal ledger-slice --team-reminder\`
# appends it (TEAM_REMINDER in commands/internal/ledger-slice.ts; a test holds
# the two equal). Used here only when the CLI gave no slice.
TEAM_REMINDER='Team: this session has not delegated to a team agent. If this change will touch 3 or more source files, delegate the rest with the Agent tool. Run \`paradigm solo <trivial|hotfix|user-directed|exploratory> "<why>"\` only if that reason is true. A large change finished with neither is recorded as a bypass.'

# cwd from the input (printf inside _pm_json_field, never echo: an sh whose
# echo expands backslashes would break the JSON on the \\n of an edit's content).
# Not a paradigm project — pass.
# The ids and the cwd are read with builtins when the input allows (QUICK):
# the bash channel runs on every command until the push, and on the edit
# channel the time spent here is taken from the CLI's.
if [ "$QUICK" = "true" ] && _pm_quick_field "$INPUT" cwd; then IN_CWD=$PM_QV; else IN_CWD=$(_pm_slashes "$(_pm_json_field "$INPUT" cwd)"); fi
[ -n "$IN_CWD" ] || IN_CWD="$(pwd)"
_pm_project_root "$IN_CWD" || exit 0
CWD=$PM_ROOT

# A subagent's input carries agent_id and agent_type; the main thread has
# neither. Both name files or go into a hand-built JSON row: keep a safe set.
if [ "$QUICK" = "true" ]; then
  PM_SID=$PM_QSID
  AGENT_ID=$PM_QAID
else
  _pm_session_id "$INPUT"
  AGENT_ID=$(_pm_json_field "$INPUT" agent_id | tr -cd 'A-Za-z0-9_-' | head -c 80)
fi
_pm_session_started
_agent_type() {
  AGENT_TYPE=""
  # the main thread's input does not hold the key at all: nothing to parse
  case "$INPUT" in *'"agent_type"'*) AGENT_TYPE=$(_pm_json_field "$INPUT" agent_type | tr -cd 'a-zA-Z0-9:._-' | head -c 80) ;; esac
  [ -n "$AGENT_ID" ] && [ -z "$AGENT_TYPE" ] && AGENT_TYPE=unknown
  return 0
}
AGENT_TYPE=""

# --- The file this is about ---
REL=""
OTHERS=0
IS_TEST=false
if [ "$CHANNEL" = "bash" ]; then
  # The first source file this command (or an earlier one) wrote. No session
  # id, no baseline, no git, nothing new: nothing to say.
  [ -n "$PM_SID" ] || exit 0
  _pm_bash_files "$AGENT_ID"
  TRAP_ONLY=false
  if _pm_push_spent "$PM_MARK" "$PUSH_MAX"; then
    _gate_bash_more "\${PM_MARK%.ledger-pushed}" || exit 0
    TRAP_ONLY=true
  fi
  _pm_bash_detect "$AGENT_ID" "$IN_CWD" || exit 0
  _agent_type
  REL=$PM_BASH_FILE
  OTHERS=$PM_BASH_OTHERS
  # Of the files this command wrote, the push goes to the first whose brief
  # carries a trap and that this run has no brief for; else to the first one
  # (and, once the session's push is spent, to none).
  _gb_pick=""
  if command -v _pm_brief_key >/dev/null 2>&1; then
    while IFS= read -r _gb_f; do
      [ -n "$_gb_f" ] || continue
      _pm_brief_key "$_gb_f" || continue
      _gate_entry_trap "$PM_ROOT" "$PM_BK" || continue
      _pm_brief_claim_name "$PM_BK"
      [ -f "$PM_ROOT/.paradigm/.sessions/$PM_SID\${AGENT_ID:+.$AGENT_ID}.bc.$PM_BM" ] && continue
      _gb_pick=$_gb_f
      break
    done <<_GATE_EOF_
\${_pm_bn:-}
_GATE_EOF_
  fi
  if [ -n "$_gb_pick" ]; then
    REL=$_gb_pick
  elif [ "$TRAP_ONLY" = "true" ]; then
    exit 0
  fi
  FILE_PATH=$REL
else
  _agent_type
  # The target file path (NotebookEdit sends notebook_path)
  if command -v jq >/dev/null 2>&1; then
    FILE_PATH=$(printf '%s' "$INPUT" | jq -r '.tool_input.file_path // .tool_input.notebook_path // empty' 2>/dev/null)
  else
    FILE_PATH=$(printf '%s' "$INPUT" | grep -oE '"(file_path|notebook_path)"[[:space:]]*:[[:space:]]*"([^"\\\\]|\\\\.)*"' 2>/dev/null | head -n 1 | sed -E 's/^"[a-z_]+"[[:space:]]*:[[:space:]]*"//; s/"$//' 2>/dev/null)
  fi

  if [ -z "$FILE_PATH" ]; then
    exit 0
  fi

  # Only fire for source files — docs/config/purpose edits are not team-eligible.
  # Judged on the forward-slash form: Claude Code on Windows sends C:\\x\\docs\\y,
  # which no */docs/* pattern matches.
  FILE_ABS=$(_pm_slashes "$FILE_PATH")
  FILE_PATH=$FILE_ABS
  case "$FILE_ABS" in
    *.md|*.markdown|*.yaml|*.yml|*.json|*.txt|*.purpose) exit 0 ;;
    */docs/*|*/.paradigm/*) exit 0 ;;
  esac

  # A file outside the project has no slice.
  case "$FILE_ABS" in /*|[A-Za-z]:*) ;; *) FILE_ABS="$PM_ROOT/$FILE_ABS" ;; esac
  REL=$(_pm_rel "$FILE_ABS") || REL=""
  # A test file: the reminder as for any source edit, but no slice, and the
  # push stays for the first file that is not a test.
  _pm_is_test_path "\${REL:-$FILE_ABS}" && IS_TEST=true
fi

# --- What this run already has for the file (9.0): a brief delivered on a
# Read or in the start brief is not pushed again, and the first write to a
# file is logged once with whether its brief came before it. Needs a session
# id; without one the 8.5 behaviour stands.
BRIEFED=""
BRIEF_PRIOR=""
FIRST_WRITE=false
RUN_STATE=""
BRIEF_CLAIM=""
if [ -n "$REL" ] && [ "$IS_TEST" != "true" ] && [ -n "$PM_SID" ] && command -v _pm_brief_key >/dev/null 2>&1 && _pm_brief_key "$REL"; then
  RUN_STATE="$PM_ROOT/.paradigm/.sessions/$PM_SID\${AGENT_ID:+.$AGENT_ID}"
  _pm_brief_claim_name "$PM_BK"
  BRIEF_CLAIM="$RUN_STATE.bc.$PM_BM"
  BRIEF_KEY=$PM_BK
  if _pm_brief_delivered "$RUN_STATE.briefs" "$BRIEF_KEY"; then
    BRIEFED=$PM_BD
    BRIEF_PRIOR=$PM_BD
    BRIEF_CHARS=$PM_BDC
  elif [ -n "$AGENT_ID" ] && _pm_brief_started "$PM_ROOT/.paradigm/.sessions/$PM_SID.start-briefed" "\${AGENT_TYPE:-unknown}" "$BRIEF_KEY"; then
    BRIEFED=start
    BRIEF_CHARS=$PM_BDC
  fi
  [ "$PM_BW" = "1" ] || FIRST_WRITE=true
  case "$FILE_ABS" in /*|[A-Za-z]:*) _pm_brief_index_state "$FILE_ABS" "$PM_ROOT" ;; *) _pm_brief_index_state "$PM_ROOT/$REL" "$PM_ROOT" ;; esac
  INDEX_STATE=$PM_BIS
  # The shell channel reports a file a command has just written: that write is
  # what makes the file newer than the index, and says nothing about the index.
  [ "$CHANNEL" = "bash" ] && [ "$INDEX_STATE" = "stale" ] && INDEX_STATE=fresh
fi
# \`none\` is the read channel's one line "no ledger entry covers this file":
# all the ledger has, and it was said before the write. A brief this channel
# or the bash channel delivered earlier is known by the push marker below.
case "$BRIEFED" in
  read|start) DELIVERED=$BRIEFED; BEFORE_WRITE=true ;;
  none) BRIEFED=read; DELIVERED=read; BEFORE_WRITE=true ;;
  *) BRIEFED=""; BRIEF_CHARS="" ;;
esac

# --- Team reminder: main thread only, gate unresolved, once per session ---
REMIND=false
if [ "$PARADIGM_TEAM_GATE" != "off" ] && [ -z "$AGENT_ID$AGENT_TYPE" ] && ! _pm_gate_resolved; then
  _pm_once team-reminded && REMIND=true
fi

# --- Ledger slice: the first PARADIGM_LEDGER_PUSH_MAX files, per session and
# per subagent (a subagent shares its parent's session id, so the marker also
# carries agent_id). Both channels claim the same marker.
PUSH=false
NTH=0
if [ "$PARADIGM_LEDGER_PUSH" != "off" ] && [ "$IS_TEST" != "true" ] && [ -z "$BRIEFED" ]; then
  if [ -n "$REL" ] && [ "$PUSH_MAX" -gt 0 ]; then
    if [ -n "$PM_SID" ]; then
      PUSH_MARK="$PM_ROOT/.paradigm/.sessions/$PM_SID\${AGENT_ID:+.$AGENT_ID}.ledger-pushed"
      mkdir -p "\${PUSH_MARK%/*}" 2>/dev/null
    else
      # No session id: one shared marker, honoured for the gate TTL window.
      PUSH_MARK="$PM_ROOT/.paradigm/.ledger-pushed"
      _pm_marker_fresh "$PUSH_MARK" || rm -f "$PUSH_MARK" 2>/dev/null
    fi
    # noclobber makes the first claim atomic: a project hook and the plugin
    # hook running side by side push once between them.
    if ( set -C; printf '%s\\n' "$REL" > "$PUSH_MARK" ) 2>/dev/null; then
      PUSH=true
      NTH=1
    elif [ -f "$PUSH_MARK" ]; then
      PUSHED=$(grep -c '' "$PUSH_MARK" 2>/dev/null)
      case "$PUSHED" in ''|*[!0-9]*) PUSHED=$PUSH_MAX ;; esac
      if [ "$PUSHED" -lt "$PUSH_MAX" ] && ! grep -qxF -- "$REL" "$PUSH_MARK" 2>/dev/null; then
        printf '%s\\n' "$REL" >> "$PUSH_MARK" 2>/dev/null
        PUSH=true
        NTH=$((PUSHED + 1))
      fi
    fi
  fi
fi

# --- The same push for a file whose brief carries a trap (see "Cap" in the
# header): the first write of each such file this run has no brief for, after
# the once-per-session push is spent. The claim file makes one of two hooks
# running side by side push; the marker holds the count.
if [ "$PUSH" != "true" ] && [ "$PARADIGM_LEDGER_PUSH" != "off" ] && [ "$PUSH_MAX" -gt 0 ] && [ "$TRAP_MAX" -gt 0 ] \\
  && [ "$IS_TEST" != "true" ] && [ -z "$BRIEFED" ] && [ -z "$BRIEF_PRIOR" ] && [ -n "$RUN_STATE" ] && [ "$FIRST_WRITE" = "true" ] \\
  && _gate_entry_trap "$PM_ROOT" "$BRIEF_KEY"; then
  _gate_lines "$RUN_STATE.trap-pushed"
  if [ "$_gl_n" -lt "$TRAP_MAX" ] && ( set -C; : > "$RUN_STATE.tp.\${BRIEF_CLAIM##*.bc.}" ) 2>/dev/null; then
    printf '%s\\n' "$REL" >> "$RUN_STATE.trap-pushed" 2>/dev/null
    PUSH=true
    NTH=$(( _gl_n + 2 ))
  fi
fi

# _gate_write_log — the first write to this file in this run, once: one line
# in the run's log, saying whether its brief was delivered before it.
_gate_write_log() {
  [ "$FIRST_WRITE" = "true" ] && [ -n "$RUN_STATE" ] || return 0
  _gt_b=0
  [ "$BEFORE_WRITE" = "true" ] && _gt_b=1
  printf 'write %s %s %s\\n' "$_gt_b" "\${DELIVERED:--}" "$BRIEF_KEY" >> "$RUN_STATE.briefs" 2>/dev/null
  return 0
}

if [ "$PUSH" != "true" ] && [ "$REMIND" != "true" ]; then
  # Nothing to add to the context. A first write of a file whose brief came
  # earlier still gets its row; any other first write only its log line.
  if [ "$FIRST_WRITE" = "true" ] && [ -n "$BRIEFED" ]; then
    _gate_write_log
    FILE_BASE=$(printf '%s' "\${FILE_PATH##*/}" | tr -cd 'a-zA-Z0-9._-' | head -c 60)
    TS=$(date -u +"%Y-%m-%dT%H:%M:%SZ")
    _gate_row_tail
    ROW="{\\"timestamp\\":\\"$TS\\",\\"type\\":\\"edit-advisory\\",\\"source\\":\\"team-gate\\",\\"channel\\":\\"$CHANNEL\\",\\"file\\":\\"$FILE_BASE\\",\\"session\\":\\"$PM_SID\\""
    [ -n "$AGENT_TYPE" ] && ROW="$ROW,\\"agent_type\\":\\"$AGENT_TYPE\\""
    ROW="$ROW$_gt_r,\\"reminded\\":false}"
    _pm_learn_append team-funnel "$ROW" 2>/dev/null || true
  else
    _gate_write_log
  fi
  exit 0
fi

# --- Build the context. The CLI prints the complete hook JSON on line 1 and,
# with --meta, counts on line 2 (fixed words and integers). 1,200 characters
# is the budget of the ledger part; the CLI adds the reminder on top of it.
# The line is used only when the CLI exits 0 in time and the line is exactly
# one hook object: the fixed prefix, then the text, then \`"}}\`. A truncated
# line or a stray log line is never printed as hook output.
#
# The CLI runs in the background with its output in a file, and this script
# waits for it until SLICE_BUDGET_MS after the HOOK started, then stops it. The
# once-markers above are claimed before the call (the claim is what makes two
# hooks running side by side push once), so the fallback below is what
# guarantees the reminder and the funnel row when the CLI hangs, crashes or
# answers something else.
#
# The budget counts from the start of the hook because Claude Code's 5 s
# timeout does: under Git Bash every process start costs tens of milliseconds,
# and on a slow Windows machine the steps above alone took about 2 s, so a
# wait of 3 s counted from here ended after the hook had been killed. Where the
# shell has no clock of its own (no EPOCHREALTIME, so not Git Bash) the time
# already spent is the larger of bash's SECONDS (whole seconds, rounded down)
# and the time since the hook monitor's start record; with neither it is 0.
# When the wait gives up, no process is started before the reminder is printed.
HOOK_JSON=""
META=""
if [ "$PUSH" = "true" ] && _pm_resolve_paradigm "$PM_ROOT"; then
  set -- internal ledger-slice --root "$PM_ROOT" --file="$REL" --format hook-json --max-chars 1200 --meta
  [ "$NTH" = "1" ] && set -- "$@" --first
  [ "$REMIND" = "true" ] && set -- "$@" --team-reminder
  # The bash channel: the CLI answers as PostToolUse and words the heading for
  # a change already made. An older CLI rejects the option and exits non-zero.
  [ "$CHANNEL" = "bash" ] && set -- "$@" --channel bash --others "$OTHERS"
  SLICE_TMP="$PM_ROOT/.paradigm/.sessions/.slice-out.$$"
  _gate_cli "$SLICE_TMP" "$@"
  if [ "$SLICE_RC" = "0" ]; then
    HOOK_JSON=$(sed -n 1p "$SLICE_TMP" 2>/dev/null | tr -d '\\r')
    META=$(sed -n 2p "$SLICE_TMP" 2>/dev/null | tr -cd 'a-z0-9=+ -')
    case "$HOOK_JSON" in
      '{"hookSpecificOutput":{"hookEventName":"'"$EVENT"'","additionalContext":"'*'"}}') ;;
      *) HOOK_JSON="" ;;
    esac
    case "$META" in 'ledger-slice-meta '*) ;; *) META="" ;; esac
  fi
fi

# _meta <key> — sets _PM_MV to one value of the meta line, reduced to a safe
# set ([a-z0-9+-], 40 characters). Builtins only: META holds nothing but
# [a-z0-9=+ -], so splitting it into words cannot expand a pattern.
_meta() {
  _PM_MV=""
  for _gt_w in $META; do
    case "$_gt_w" in
      "$1="*)
        _PM_MV=\${_gt_w#"$1="}
        while :; do case "$_PM_MV" in *=*) _PM_MV=\${_PM_MV%%=*}\${_PM_MV#*=} ;; *) break ;; esac; done
        [ "\${#_PM_MV}" -gt 40 ] && _PM_MV=\${_PM_MV%"\${_PM_MV#????????????????????????????????????????}"}
        break
        ;;
    esac
  done
}
# _meta_num <key> — the same, digits only.
_meta_num() {
  _meta "$1"
  case "$_PM_MV" in *[!0-9]*) _PM_MV=$(printf '%s' "$_PM_MV" | tr -cd '0-9') ;; esac
}

SLICE=""
CHARS=""
if [ -n "$HOOK_JSON" ]; then
  printf '%s\\n' "$HOOK_JSON"
  _meta slice; SLICE=$_PM_MV
  _meta_num chars; CHARS=$_PM_MV
  # This channel delivered the brief: at or after the write, never before it.
  DELIVERED=$CHANNEL
  BEFORE_WRITE=false
  BRIEF_CHARS=$CHARS
  if [ -n "$RUN_STATE" ]; then
    ( set -C; : > "$BRIEF_CLAIM" ) 2>/dev/null
    printf '%s %s %s %s\\n' "$CHANNEL" "\${CHARS:-0}" "\${INDEX_STATE:-absent}" "$BRIEF_KEY" >> "$RUN_STATE.briefs" 2>/dev/null
  fi
else
  [ "$PUSH" = "true" ] && SLICE=unavailable
  if [ "$REMIND" = "true" ]; then
    FALLBACK="[paradigm] $TEAM_REMINDER"
    # JSON-quote the fixed text with builtins (its only special character is ")
    _gt_q='"'
    _gt_in=$FALLBACK
    _gt_out=""
    while :; do
      case "$_gt_in" in
        *"$_gt_q"*) _gt_h=\${_gt_in%%"$_gt_q"*}; _gt_out="$_gt_out$_gt_h\\\\$_gt_q"; _gt_in=\${_gt_in#*"$_gt_q"} ;;
        *) break ;;
      esac
    done
    printf '{"hookSpecificOutput":{"hookEventName":"%s","additionalContext":"%s"}}\\n' "$EVENT" "$_gt_out$_gt_in"
    CHARS=\${#FALLBACK}
  fi
fi
[ -n "\${SLICE_TMP:-}" ] && rm -f "$SLICE_TMP" 2>/dev/null
[ -n "$REL" ] && [ "$IS_TEST" != "true" ] && [ "$BEFORE_WRITE" = "" ] && [ "$FIRST_WRITE" = "true" ] && BEFORE_WRITE=false
_gate_write_log

# --- Telemetry (machine home: _pm_learn_append). \`file\` is a sanitised
# basename, never the path. A row means "first source edit" (\`channel\` says
# whether it was seen before an edit or after a Bash command): it is written for
# resolved sessions and subagents too, with \`reminded\` saying whether the
# reminder went out. A row without \`slice\` is a reminder with no push;
# \`slice: "unavailable"\` is a push the CLI did not answer. \`dropped\` counts the
# traps and checks the CLI left out as unsafe to show, \`edge_reason\` says why
# no import edge was derived (\`reason\` is the solo-declared row's field).
FILE_BASE=$(printf '%s' "\${FILE_PATH##*/}" | tr -cd 'a-zA-Z0-9._-' | head -c 60)
TS=$(date -u +"%Y-%m-%dT%H:%M:%SZ")
ROW="{\\"timestamp\\":\\"$TS\\",\\"type\\":\\"edit-advisory\\",\\"source\\":\\"team-gate\\",\\"channel\\":\\"$CHANNEL\\",\\"file\\":\\"$FILE_BASE\\""
[ -n "$PM_SID" ] && ROW="$ROW,\\"session\\":\\"$PM_SID\\""
[ -n "$AGENT_TYPE" ] && ROW="$ROW,\\"agent_type\\":\\"$AGENT_TYPE\\""
[ -n "$SLICE" ] && ROW="$ROW,\\"slice\\":\\"$SLICE\\""
if [ -n "$HOOK_JSON" ]; then
  _meta owner; [ -n "$_PM_MV" ] && ROW="$ROW,\\"owner\\":\\"$_PM_MV\\""
  _meta edges; [ -n "$_PM_MV" ] && ROW="$ROW,\\"edges\\":\\"$_PM_MV\\""
  _meta_num traps; [ -n "$_PM_MV" ] && ROW="$ROW,\\"traps\\":$_PM_MV"
  _meta_num deptraps; [ -n "$_PM_MV" ] && ROW="$ROW,\\"dep_traps\\":$_PM_MV"
  _meta_num checks; [ -n "$_PM_MV" ] && ROW="$ROW,\\"checks\\":$_PM_MV"
  _meta_num dropped; [ -n "$_PM_MV" ] && ROW="$ROW,\\"dropped\\":$_PM_MV"
  _meta reason
  case "$_PM_MV" in *[!a-z-]*) _PM_MV=$(printf '%s' "$_PM_MV" | tr -cd 'a-z-') ;; esac
  [ -n "$_PM_MV" ] && ROW="$ROW,\\"edge_reason\\":\\"$_PM_MV\\""
  # a description was asked for and the budget left no room for it
  _meta description; [ "$_PM_MV" = "cut" ] && ROW="$ROW,\\"description\\":\\"cut\\""
fi
case "$CHARS" in *[!0-9]*) CHARS=$(printf '%s' "$CHARS" | tr -cd '0-9') ;; esac
[ -n "$CHARS" ] && ROW="$ROW,\\"chars\\":$CHARS"
_gate_row_tail
ROW="$ROW$_gt_r,\\"reminded\\":$REMIND}"
_pm_learn_append team-funnel "$ROW" 2>/dev/null || true

exit 0
`;

export const CLAUDE_CODE_SKILL_USED_HOOK = `#!/bin/sh
# Paradigm Claude Code PostToolUse — Skill usage ledger (!skill-used)
# Fires after the host \`Skill\` tool runs. When the invoked skill is a Paradigm
# projection (\`pdg-<id>\`, optionally plugin-qualified \`x:pdg-<id>\`), appends a
# row to .paradigm/events/skill-usage.jsonl via the hidden
# \`paradigm skill record-usage\` verb (buildSkillUsageRow + appendSkillUsage).
# Installed by: paradigm hooks install --claude-code
#
# Hook type: PostToolUse (matcher: Skill)
# Contract: NEVER fails loudly — always exit 0, no stdout/stderr output.

# Hook self-monitoring (#hook-monitor, fail open): wall time + outcome -> .paradigm/events/hook-timings.jsonl
case "$0" in */*) _PM_DIR=\${0%/*} ;; *) _PM_DIR=. ;; esac
[ -f "$_PM_DIR/paradigm-hook-monitor.sh" ] && . "$_PM_DIR/paradigm-hook-monitor.sh" && _pm_begin PostToolUse-Skill 10000 3000

INPUT=$(cat)

# Cheap pre-filter: only Paradigm projections pay for a CLI spawn.
case "$INPUT" in
  *pdg-*) ;;
  *) exit 0 ;;
esac

# Only a \`paradigm\` already on PATH — no npx fallback (Aegis L3: never resolve
# an arbitrary package-local binary from an untrusted cwd). Absent → silent pass.
command -v paradigm >/dev/null 2>&1 || exit 0
printf '%s' "$INPUT" | paradigm skill record-usage >/dev/null 2>&1 || true

exit 0
`;

export const CLAUDE_CODE_DELEGATION_HOOK = `#!/bin/sh
# Paradigm Claude Code PostToolUse — Agent delegation credit (!delegation-recorded)
# Fires after the host \`Agent\` (formerly \`Task\`) tool runs. Since 9.0 a
# delegation to a team agent — a \`paradigm:*\` plugin agent, a project agent in
# <root>/.claude/agents, or a user-global agent in ~/.claude/agents (by file
# name <type>.md or \`name:\` frontmatter) — is credited on the agent's real
# reply, never on a launch acknowledgement, and only when the run did
# something (at least one tool call: a question answered from context is not a
# delegation; the row then says \`reason: no-work\`). A \`paradigm:*\` agent (its
# definition carries the receipt form) needs a RECEIPT parsed from that reply
# (#receipt-ingest); any other team agent needs a non-empty reply with no
# blocker line, and is never asked for a receipt. While the session has an
# unresolved blocker from a \`paradigm:*\` agent (<session>.blockers), a return
# with no receipt credits nothing (\`reason: open-blocker\`): only a worked,
# receipted delegation writes the marker then.
#   - foreground: the SubagentStop hook (paradigm-subagent-stop.sh) has already
#     ingested the reply and left <session>.<agent_id>.receipt in
#     .paradigm/.sessions; this hook reads it. \`parsed\` with no blocker credits.
#   - no such file (a host that delivers no SubagentStop, or that hook is not
#     installed): the reply in tool_response is handed to
#     \`paradigm internal receipt-ingest --event post-agent\` here. Still no
#     parsed receipt: the row says \`uncredited-no-receipt\`.
#   - background: tool_response is the launch acknowledgement
#     (\`status: async_launched\`), which is not a reply. Nothing is credited
#     here; a <session>.<agent_id>.async mark tells the ingest to write the
#     credited row when the agent stops.
# The credit is the orchestration gate's marker (TD-2026-10-28-956):
#   - with a session id: <root>/.paradigm/.sessions/<session_id>.orchestrated,
#     which lasts for that session only;
#   - without one: <root>/.paradigm/.orchestrated (same JSON payload shape as
#     recordOrchestrationCompletion in packages/paradigm-mcp/src/utils/
#     orchestration-marker.ts, source "delegation"), honoured by age
#     (PARADIGM_GATE_TTL_HOURS, default 4h).
# The Stop hook (Check 13) and the team gate read both, at the
# project root (paradigm-resolve.sh). Every delegation, credited or not, is
# appended to the machine-home team-funnel.jsonl (_pm_learn_append) with a
# \`receipt\` field (parsed | none | uncredited-no-receipt | launched) and, for a
# return a rule held, a \`reason\` (no-work | open-blocker), for Loid's
# invocation-rate calibration.
#
# It is also the one hook of an agent's return that can reach the coordinator:
# lines the ingest queued (a blocker, a missing receipt, a request for a higher
# tier) are printed here, once, as additionalContext (_pm_pending_deliver).
# Installed by: paradigm hooks install --claude-code
#
# Hook type: PostToolUse (matcher: Agent|Task)
# Contract: NEVER fails loudly — always exit 0, no stderr. stdout is empty, or
# one hook JSON object when a line is owed to the coordinator.

# Hook self-monitoring (#hook-monitor, fail open): wall time + outcome -> .paradigm/events/hook-timings.jsonl
case "$0" in */*) _PM_DIR=\${0%/*} ;; *) _PM_DIR=. ;; esac
[ -f "$_PM_DIR/paradigm-hook-monitor.sh" ] && . "$_PM_DIR/paradigm-hook-monitor.sh" && _pm_begin PostToolUse-Agent 10000 3000

INPUT=$(cat 2>/dev/null)
[ -n "$INPUT" ] || exit 0

# Extract cwd, subagent type and whether the tool returned anything.
if command -v jq >/dev/null 2>&1; then
  CWD=$(printf '%s' "$INPUT" | jq -r '.cwd // empty' 2>/dev/null)
  SUBAGENT=$(printf '%s' "$INPUT" | jq -r '.tool_input.subagent_type // empty' 2>/dev/null)
  STATUS=$(printf '%s' "$INPUT" | jq -r '.tool_response | if type == "object" then (.status // "") else "" end' 2>/dev/null)
  AGENT_ID=$(printf '%s' "$INPUT" | jq -r '.tool_response | if type == "object" then (.agentId // "") else "" end' 2>/dev/null)
  HAS_RESPONSE=$(printf '%s' "$INPUT" | jq -r '
    (.tool_response // null) as $r
    | if $r == null then "false"
      elif ($r | type) == "string" then (($r | gsub("^\\\\s+|\\\\s+$"; "")) | length > 0 | tostring)
      elif ($r | type) == "array" or ($r | type) == "object" then (($r | length) > 0 | tostring)
      else "true" end' 2>/dev/null)
else
  # (stderr muted: a missing or odd grep/sed must not leak output — fail open)
  exec 3>&2 2>/dev/null
  CWD=$(printf '%s' "$INPUT" | grep -oE '"cwd"[[:space:]]*:[[:space:]]*"([^"\\\\]|\\\\.)*"' | head -n 1 | sed -E 's/^"cwd"[[:space:]]*:[[:space:]]*"//; s/"$//')
  SUBAGENT=$(printf '%s' "$INPUT" | grep -oE '"subagent_type"[[:space:]]*:[[:space:]]*"([^"\\\\]|\\\\.)*"' | head -n 1 | sed -E 's/^"subagent_type"[[:space:]]*:[[:space:]]*"//; s/"$//')
  # A reply is a JSON string, where a quote is written \\", so its text cannot fake these keys.
  STATUS=""
  printf '%s' "$INPUT" | grep -q '"status"[[:space:]]*:[[:space:]]*"async_launched"' && STATUS=async_launched
  AGENT_ID=$(printf '%s' "$INPUT" | grep -oE '"agentId"[[:space:]]*:[[:space:]]*"[A-Za-z0-9_-]*"' | head -n 1 | sed -E 's/^"agentId"[[:space:]]*:[[:space:]]*"//; s/"$//')
  HAS_RESPONSE=false
  if printf '%s' "$INPUT" | grep -q '"tool_response"[[:space:]]*:'; then
    if ! printf '%s' "$INPUT" | grep -q '"tool_response"[[:space:]]*:[[:space:]]*\\(null\\|""\\|{[[:space:]]*}\\|\\[[[:space:]]*\\]\\)'; then
      HAS_RESPONSE=true
    fi
  fi
  exec 2>&3 3>&-
fi

[ -n "$CWD" ] || CWD="$(pwd)"

# Project root (paradigm-resolve.sh): markers are written there, never in a
# linked worktree. Not a paradigm project — pass.
[ -f "$_PM_DIR/paradigm-resolve.sh" ] && . "$_PM_DIR/paradigm-resolve.sh" 2>/dev/null
command -v _pm_project_root >/dev/null 2>&1 || exit 0
_pm_project_root "$CWD" 2>/dev/null || exit 0
CWD=$PM_ROOT
_pm_session_id "$INPUT" 2>/dev/null

# The ledger rows are hand-built JSON: keep the subagent string to a safe set.
SUBAGENT=$(printf '%s' "$SUBAGENT" | tr -cd 'a-zA-Z0-9:._-' | head -c 80)
[ -n "$SUBAGENT" ] || exit 0

AGENT_ID=$(printf '%s' "$AGENT_ID" | tr -cd 'A-Za-z0-9_-' | head -c 80)

# Team agent? paradigm:* plugin agents, a project agent (<root>/.claude/agents)
# or a user-global agent (~/.claude/agents, e.g. atelier-mika).
command -v _pm_is_roster_agent >/dev/null 2>&1 || exit 0
IS_ROSTER=false
_pm_is_roster_agent "$SUBAGENT" "$CWD" && IS_ROSTER=true

# A Paradigm-owned agent (\`paradigm:*\`, the ones whose definition carries the
# receipt form) is credited on a parsed receipt with no blocker. Any other
# team agent is credited when its real reply is non-empty and it sent no
# blocker: the ingest judged that at its stop (the state file's fourth word),
# and where the ingest could not run, the foreground reply here is that reply.
# RECEIPT is what the funnel row says.
OWNED=false
case "$SUBAGENT" in paradigm:?*) OWNED=true ;; esac
CREDITED=false
RECEIPT=""
REASON=""
if [ "$IS_ROSTER" = "true" ]; then
  if [ "$STATUS" = "async_launched" ]; then
    # A launch acknowledgement, not a reply. The stop event decides the credit.
    RECEIPT=launched
    if [ -n "$AGENT_ID" ]; then
      mkdir -p "$CWD/.paradigm/.sessions" 2>/dev/null
      { : > "$CWD/.paradigm/.sessions/\${PM_SID:-nosid}.$AGENT_ID.async"; } 2>/dev/null
    fi
  elif [ "$HAS_RESPONSE" = "true" ]; then
    if _pm_receipt_state "$AGENT_ID"; then
      RECEIPT=none
      [ "$PM_RS" = "parsed" ] && RECEIPT=parsed
      [ "$PM_RS_CREDIT" = "credit" ] && CREDITED=true
      REASON=$PM_RS_WHY
      # the stop hook could not run the ingest: nothing judged the reply
      if [ "$PM_RS" = "unread" ] && [ "$OWNED" = "false" ]; then
        if _pm_open_blockers; then REASON=open-blocker; else CREDITED=true; fi
      fi
    else
      # No stop event was ingested for this run: read the reply here.
      RECEIPT=uncredited-no-receipt
      [ "$OWNED" = "false" ] && RECEIPT=none
      if _pm_receipt_ingest post-agent "$INPUT"; then
        case "$PM_RI_OUT" in
          'receipt-state parsed credit') RECEIPT=parsed; CREDITED=true ;;
          'receipt-state parsed hold') RECEIPT=parsed ;;
          'receipt-state none credit'|'receipt-state unparsed credit') CREDITED=true ;;
        esac
        # why the ingest held it, from the state it just wrote
        _pm_receipt_state "$AGENT_ID" && REASON=$PM_RS_WHY
      elif [ "$OWNED" = "false" ]; then
        if _pm_open_blockers; then REASON=open-blocker; else CREDITED=true; fi
      fi
    fi
  fi
fi

TS=$(date -u +"%Y-%m-%dT%H:%M:%SZ")

# Credit scope: with a session id only this session's marker is written (it
# lasts for the session and never credits another session); the shared
# .orchestrated (honoured by age) only when the input has no session id.
if [ "$CREDITED" = "true" ]; then
  if [ -n "$PM_SID" ]; then
    mkdir -p "$CWD/.paradigm/.sessions" 2>/dev/null
    printf '{"timestamp":"%s","type":"orchestrated","verdicts":1,"source":"delegation","subagent":"%s","session":"%s"}\\n' "$TS" "$SUBAGENT" "$PM_SID" > "$CWD/.paradigm/.sessions/$PM_SID.orchestrated" 2>/dev/null || true
  else
    printf '{"timestamp":"%s","type":"orchestrated","verdicts":1,"source":"delegation","subagent":"%s"}\\n' "$TS" "$SUBAGENT" > "$CWD/.paradigm/.orchestrated" 2>/dev/null || true
  fi
fi

# \`session\` joins this row to the session's first-edit row (team-gate). It is
# written to the machine-home log only.
_SESSION_FIELD=""
[ -n "$PM_SID" ] && _SESSION_FIELD=",\\"session\\":\\"$PM_SID\\""
_RECEIPT_FIELD=""
[ -n "$RECEIPT" ] && _RECEIPT_FIELD=",\\"receipt\\":\\"$RECEIPT\\""
# Why a team agent's return was not credited, when a rule says so (a fixed word).
_REASON_FIELD=""
[ "$CREDITED" = "false" ] && case "$REASON" in no-work|open-blocker|claim-failed) _REASON_FIELD=",\\"reason\\":\\"$REASON\\"" ;; esac
_pm_learn_append team-funnel "$(printf '{"timestamp":"%s","type":"delegation","source":"delegation-hook","subagent":"%s","credited":%s%s%s%s}' "$TS" "$SUBAGENT" "$CREDITED" "$_RECEIPT_FIELD" "$_REASON_FIELD" "$_SESSION_FIELD")" || true

# What the ingest queued for the coordinator (a blocker, a missing receipt):
# this is the hook whose additionalContext reaches it.
_pm_pending_deliver "$INPUT" PostToolUse 2>/dev/null

exit 0
`;

export const CLAUDE_CODE_SUBAGENT_STOP_HOOK = `#!/bin/sh
# Paradigm Claude Code SubagentStop — the receipt at the end of an agent's reply (#receipt-ingest)
# Fires when a subagent finishes, foreground or background. For a team agent
# (a \`paradigm:*\` plugin agent, a project agent in <root>/.claude/agents or a
# user-global one in ~/.claude/agents) it hands the hook input to
# \`paradigm internal receipt-ingest\`, which reads the RECEIPT block at the end
# of \`last_assistant_message\` and writes the run row (machine home), the
# note-use and flags rows (user home) and the per-run state the delegation
# hook reads. The transcript file is never read: in auto mode it has no final
# text block.
#
# The same script runs on PreToolUse for \`SubagentHandback\` (auto mode: the
# report travels in that tool call) and reads \`tool_input.message\`. There it
# only records: it prints nothing and never denies the call, because a denied
# hand-back loses the report.
#
# No receipt: recorded as \`none\`. A \`paradigm:*\` agent, whose definition
# carries the form, is then asked ONCE; any other team agent (atelier-mika, a
# hand-written project agent) is never blocked, and its stop is credited on a
# non-empty reply. For the ask the CLI prints
#   {"decision":"block","reason":"…"}
# whose text asks for the full report again (a block replaces what the
# coordinator receives) followed by the receipt form. The host has no cap on
# SubagentStop blocks, so Paradigm keeps its own: one per agent run, held in
# <root>/.paradigm/.sessions/<session>.<agent_id>.receipt, and never when the
# input says stop_hook_active. PARADIGM_RECEIPT_ASK=off records and never asks.
#
# The CLI builds the whole line from fixed text, so this script never quotes
# or parses what an agent wrote; it prints the line only when it has exactly
# the block shape. When the CLI is missing, fails or is not done in
# PARADIGM_RECEIPT_INGEST_S seconds (default 6; it is stopped), the run is
# recorded as \`receipt: unread\` from here and the stop goes ahead.
# Installed by: paradigm hooks install --claude-code
#
# Hook type: SubagentStop, and PreToolUse (matcher: SubagentHandback)
# Contract: always exit 0; fail open. stdout is empty or that one JSON line.

case "$0" in */*) _PM_DIR=\${0%/*} ;; *) _PM_DIR=. ;; esac

INPUT=$(cat 2>/dev/null)
[ -n "$INPUT" ] || exit 0

[ -f "$_PM_DIR/paradigm-resolve.sh" ] && . "$_PM_DIR/paradigm-resolve.sh" 2>/dev/null
command -v _pm_receipt_ingest >/dev/null 2>&1 || exit 0

# _field <name> — sets _PM_FV to a top-level string field: builtins on compact
# JSON (what Claude Code sends), jq or grep otherwise. The agent's own text is
# a string value, where a quote is written \\", so it cannot fake a field.
_field() {
  if _pm_quick_field "$INPUT" "$1"; then _PM_FV=$PM_QV; else _PM_FV=$(_pm_json_field "$INPUT" "$1"); fi
}

_field hook_event_name
case "$_PM_FV" in
  SubagentStop) EVENT=subagent-stop; LABEL=SubagentStop ;;
  PreToolUse) EVENT=handback; LABEL=PreToolUse-Handback ;;
  *) exit 0 ;;
esac

# Team agents only: any other subagent (Explore, general-purpose, ...) leaves
# here, before the hook monitor and before any CLI start.
_field agent_type
case "$_PM_FV" in
  ''|*[!A-Za-z0-9:._-]*) AGENT_TYPE=$(printf '%s' "$_PM_FV" | tr -cd 'a-zA-Z0-9:._-' | head -c 80) ;;
  *) AGENT_TYPE=$_PM_FV ;;
esac
[ -n "$AGENT_TYPE" ] || exit 0

_field cwd
CWD=$(_pm_slashes "$_PM_FV")
[ -n "$CWD" ] || CWD=$(pwd)
_pm_project_root "$CWD" 2>/dev/null || exit 0
_pm_is_roster_agent "$AGENT_TYPE" "$PM_ROOT" || exit 0

# Hook self-monitoring (#hook-monitor, fail open): wall time + outcome -> hook-timings.jsonl
[ -f "$_PM_DIR/paradigm-hook-monitor.sh" ] && . "$_PM_DIR/paradigm-hook-monitor.sh" && _pm_begin "$LABEL" 15000 8000

if _pm_receipt_ingest "$EVENT" "$INPUT"; then
  if [ "$EVENT" = "subagent-stop" ]; then
    case "$PM_RI_OUT" in
      '{"decision":"block","reason":"'*'"}') printf '%s\\n' "$PM_RI_OUT" ;;
    esac
  fi
  exit 0
fi

# The ingest did not run. A hand-back is followed by the stop event, which
# tries again; only the stop records the run as unread.
[ "$EVENT" = "subagent-stop" ] || exit 0
_pm_session_id "$INPUT"
_field agent_id
case "$_PM_FV" in *[!A-Za-z0-9_-]*) AGENT_ID=$(printf '%s' "$_PM_FV" | tr -cd 'A-Za-z0-9_-' | head -c 80) ;; *) AGENT_ID=$_PM_FV ;; esac
_pm_receipt_state "$AGENT_ID" && exit 0
TS=$(date -u +"%Y-%m-%dT%H:%M:%SZ" 2>/dev/null)
mkdir -p "$PM_ROOT/.paradigm/.sessions" 2>/dev/null
if [ -n "$AGENT_ID" ]; then
  { printf 'unread - 0\\n' > "$PM_ROOT/.paradigm/.sessions/\${PM_SID:-nosid}.$AGENT_ID.receipt"; } 2>/dev/null
fi
# The session id goes to this machine-home row and nowhere else.
_SESSION_FIELD=""
[ -n "$PM_SID" ] && _SESSION_FIELD=",\\"session\\":\\"$PM_SID\\""
_AGENT_FIELD=""
[ -n "$AGENT_ID" ] && _AGENT_FIELD=",\\"agent_id\\":\\"$AGENT_ID\\""
_pm_learn_append agent-runs "$(printf '{"timestamp":"%s","run":"-","agent_type":"%s","event":"hook-fallback","attempt":1,"asked":false,"receipt":{"state":"unread","present":false,"parsed":false,"unparsed":0},"blockers":0,"flags":0%s%s}' "$TS" "$AGENT_TYPE" "$_SESSION_FIELD" "$_AGENT_FIELD")" || true
# A gap only for an agent that was given the form.
case "$AGENT_TYPE" in paradigm:?*) ;; *) exit 0 ;; esac
if [ -n "$PM_SID" ]; then
  { printf '%s\\n' "$AGENT_TYPE: its receipt could not be read (the ingest did not run). Its claims are unchecked." >> "$PM_ROOT/.paradigm/.sessions/$PM_SID.pending"; } 2>/dev/null
fi
exit 0
`;

export const CLAUDE_CODE_SESSION_START_HOOK = `#!/bin/sh
# Paradigm Claude Code SessionStart hook — hook-health surfacing (#hook-health-warning)
# Reads the hook timing ring (machine-home hook-timings.jsonl, written by
# paradigm-hook-monitor.sh) and, when a Paradigm hook was killed (start with no
# end older than its timeout, or a recorded SIGTERM) or ran over its budget
# since the last warning, prints ONE line per hook to stdout — SessionStart
# stdout is added to the agent's context. Rate-limited to once per session
# (.paradigm/.hook-health-warned). Also trims the ring to its cap, on a
# fresh clone (no generated scan-index.json / navigator.yaml) starts a detached
# \`paradigm reindex\` rebuild, and prints one line when \`paradigm migrate\` has
# steps pending for the installed CLI (read from a cache; see _pm_migrate_notice).
# One more line when agents raised blockers or a flag keeps coming up (#relay;
# read from a cache too, see _pm_relay_notice).
#
# Hook type: SessionStart. Contract: always exit 0; fail open.

case "$0" in */*) _PM_DIR=\${0%/*} ;; *) _PM_DIR=. ;; esac
[ -f "$_PM_DIR/paradigm-hook-monitor.sh" ] && . "$_PM_DIR/paradigm-hook-monitor.sh" && _pm_begin SessionStart 10000 3000

INPUT=$(cat)

[ -f "$_PM_DIR/paradigm-resolve.sh" ] && . "$_PM_DIR/paradigm-resolve.sh"
if command -v _pm_project_root >/dev/null 2>&1; then
  _pm_project_root "$PWD" || exit 0
  ROOT=$PM_ROOT
  # The session's start (mtime): without a ledger the Stop hook judges files
  # changed since then.
  _pm_session_id "$INPUT"
  _pm_session_started
else
  ROOT="\${CLAUDE_PROJECT_DIR:-$PWD}"
  [ -d "$ROOT/.paradigm" ] || exit 0
fi

# Fresh clone: the generated indexes are gitignored (#session-markers-gitignore),
# so readers that load them from disk (loop-files, workspace-loader, protocol
# health, the lore timeline) find nothing until something rebuilds them. When
# scan-index.json, navigator.yaml or import-edges.json is missing, run
# \`paradigm reindex\` (the project's own CLI, then PATH; paradigm-resolve.sh)
# FULLY detached: a background child holding this hook's pipes would stall the
# session start. import-edges.json (8.5.0) is the import scan the first-edit
# hook reads and never builds, so a project upgraded from an older version
# gets it here, once.
# The compiled brief index (.paradigm/.brief/index, 9.0) is what the Read hook
# looks briefs up in and never builds: missing, it is built here the same way.
# A CLI older than 9.0 does not write it, so that one reason asks for a
# reindex at most once per gate window (.sessions/brief-index-asked, 4 h by
# default), not at every session start.
_PM_REINDEX=false
if [ ! -f "$ROOT/.paradigm/scan-index.json" ] || [ ! -f "$ROOT/.paradigm/navigator.yaml" ] || [ ! -f "$ROOT/.paradigm/import-edges.json" ]; then
  _PM_REINDEX=true
elif [ ! -f "$ROOT/.paradigm/.brief/index" ] && command -v _pm_marker_fresh >/dev/null 2>&1; then
  if ! _pm_marker_fresh "$ROOT/.paradigm/.sessions/brief-index-asked"; then
    mkdir -p "$ROOT/.paradigm/.sessions" 2>/dev/null
    { : > "$ROOT/.paradigm/.sessions/brief-index-asked"; } 2>/dev/null
    _PM_REINDEX=true
  fi
fi
if [ "$_PM_REINDEX" = true ]; then
  if command -v _pm_resolve_paradigm >/dev/null 2>&1 && _pm_resolve_paradigm "$ROOT"; then
    ( cd "$ROOT" && $PARADIGM_BIN reindex --quiet ) </dev/null >/dev/null 2>&1 &
  fi
fi

# The brief index is generated on this machine and holds text the Read hook
# prints into the model's context as it is. An index that git tracks came with
# the repository, so it is not trusted: the Read and start channels deliver
# only in a session that has <session>.brief-ok, written here after one
# \`git ls-files\` shows nothing tracked under .paradigm/.brief (outside git
# there is nothing to check). A session id cannot be committed, so a clone
# cannot bring this marker with it. One git call per session start.
if [ -n "\${PM_SID:-}" ] && command -v _pm_session_file >/dev/null 2>&1; then
  _pm_bok=true
  if _pm_btr=$(git -C "$ROOT" ls-files -- .paradigm/.brief 2>/dev/null); then
    [ -z "$_pm_btr" ] || _pm_bok=false
  elif [ -e "$ROOT/.git" ]; then
    _pm_bok=false
  fi
  if [ "$_pm_bok" = true ]; then
    mkdir -p "$ROOT/.paradigm/.sessions" 2>/dev/null
    { : > "$ROOT/.paradigm/.sessions/$PM_SID.brief-ok"; } 2>/dev/null
  fi
  # The Read hook appends its row through the learn-path cache and never
  # starts the CLI for it when the cache has the line: fill it here.
  command -v _pm_learn_path >/dev/null 2>&1 && _pm_learn_path team-funnel "$ROOT" >/dev/null 2>&1
fi

# Behind the installed CLI (#migrate-state): ONE line, at most 160
# characters, only when \`paradigm migrate\` has steps pending for this project,
# once per session. The answer is cached per (project, CLI version) in
# .paradigm/.migrate-status, whose first line is
#   <cli version> <pending> <migrated with> <the CLI's package.json>
# so a session start reads two small files with shell builtins and starts no
# process. Only when the cache is missing, or the CLI that wrote it now has
# another version (an upgrade), \`paradigm migrate --refresh-status\` runs, fully
# detached like the reindex above; the line then shows from the next session.
# The cache is a plain file any process can write and this stdout reaches the
# model, so (Aegis M-A) only a digits-only count and version strings made of
# [0-9A-Za-z.+-] are ever printed.
_pm_migrate_notice() {
  _mc="$ROOT/.paradigm/.migrate-status"
  _mv=""; _mn=""; _mw=""; _mp=""
  [ -f "$_mc" ] && read -r _mv _mn _mw _mp < "$_mc" 2>/dev/null
  _cur=""
  if [ -n "$_mp" ] && [ -f "$_mp" ]; then
    while IFS= read -r _ml || [ -n "$_ml" ]; do
      case "$_ml" in
        *'"version"'*) _cur=\${_ml#*\\"version\\"}; _cur=\${_cur#*\\"}; _cur=\${_cur%%\\"*}; break ;;
      esac
    done < "$_mp" 2>/dev/null
  fi
  if [ -z "$_mv" ] || [ -z "$_cur" ] || [ "$_cur" != "$_mv" ]; then
    # Stale or absent: measure once for this CLI version, in the background.
    if command -v _pm_once >/dev/null 2>&1 && _pm_once migrate-refresh \\
      && command -v _pm_resolve_paradigm >/dev/null 2>&1 && _pm_resolve_paradigm "$ROOT"; then
      ( cd "$ROOT" && $PARADIGM_BIN migrate --refresh-status ) </dev/null >/dev/null 2>&1 &
    fi
    return 0
  fi
  case "$_mn" in ''|*[!0-9]*) return 0 ;; esac
  case "$_mv" in *[!0-9A-Za-z.+-]*) return 0 ;; esac
  case "$_mw" in ''|*[!0-9A-Za-z.+-]*) return 0 ;; esac
  [ "\${#_mv}" -le 40 ] && [ "\${#_mw}" -le 40 ] && [ "\${#_mn}" -le 6 ] || return 0
  [ "$_mn" -gt 0 ] 2>/dev/null || return 0
  command -v _pm_once >/dev/null 2>&1 && { _pm_once migrate-notice || return 0; }
  _ms=steps; [ "$_mn" -eq 1 ] && _ms=step
  if [ "$_mw" = never ]; then _mlast="has never been migrated"; else _mlast="was last migrated with $_mw"; fi
  printf '%s\\n' "Paradigm $_mv is installed; this project $_mlast ($_mn $_ms pending). Run: paradigm migrate --dry-run"
}
_pm_migrate_notice

# The relay (#relay): ONE line, under 200 characters, when agents raised
# blockers in the last 7 days or a flag has been raised 3 or more times across
# 2 or more sessions, and that has not been said at a session start yet.
# Receipt ingest keeps the two counts in .paradigm/.sessions/relay-status
# (\`<blockers> <keys at the threshold>\`), so this reads two small files with
# shell builtins and starts no process. "Not said yet" is the counts differing
# from .paradigm/.sessions/relay-noticed, written when the line is printed; both
# files are swept with the session files after 7 days untouched, which is the
# blocker window. This stdout reaches the model and the cache is a plain file
# any process can write, so only digits-only counts are ever printed.
_pm_relay_notice() {
  _rc="$ROOT/.paradigm/.sessions/relay-status"
  [ -f "$_rc" ] || return 0
  _rb=""; _rk=""; _rx=""
  read -r _rb _rk _rx < "$_rc" 2>/dev/null
  case "$_rb" in ''|*[!0-9]*) return 0 ;; esac
  case "$_rk" in ''|*[!0-9]*) return 0 ;; esac
  [ "\${#_rb}" -le 6 ] && [ "\${#_rk}" -le 6 ] || return 0
  [ "$_rb" -gt 0 ] || [ "$_rk" -gt 0 ] || return 0
  _rn="$ROOT/.paradigm/.sessions/relay-noticed"
  _rl=""
  [ -f "$_rn" ] && IFS= read -r _rl < "$_rn" 2>/dev/null
  [ "$_rl" = "$_rb $_rk" ] && return 0
  command -v _pm_once >/dev/null 2>&1 && { _pm_once relay-notice || return 0; }
  { printf '%s %s\\n' "$_rb" "$_rk" > "$_rn"; } 2>/dev/null
  printf '%s\\n' "Paradigm relay: agents raised $_rb blocker(s) in the last 7 days; $_rk flag(s) have come up 3 or more times. Run: paradigm relay"
}
_pm_relay_notice

# Upkeep (#upkeep): ONE line when proposals about notes wait for a ruling and
# that count has not been said at a session start yet. \`paradigm reindex\`,
# doctor and \`paradigm upkeep\` keep the count in .paradigm/.sessions/upkeep-status
# (digits only), so this reads two small files with builtins and starts no
# process. It asks nothing and blocks nothing: a person runs \`paradigm upkeep\`
# when they choose. Only the digits-only count is ever printed.
_pm_upkeep_notice() {
  _uc="$ROOT/.paradigm/.sessions/upkeep-status"
  [ -f "$_uc" ] || return 0
  _un=""; _ux=""
  read -r _un _ux < "$_uc" 2>/dev/null
  case "$_un" in ''|*[!0-9]*) return 0 ;; esac
  [ "\${#_un}" -le 6 ] && [ "$_un" -gt 0 ] || return 0
  _uf="$ROOT/.paradigm/.sessions/upkeep-noticed"
  _ul=""
  [ -f "$_uf" ] && IFS= read -r _ul < "$_uf" 2>/dev/null
  [ "$_ul" = "$_un" ] && return 0
  command -v _pm_once >/dev/null 2>&1 && { _pm_once upkeep-notice || return 0; }
  { printf '%s\\n' "$_un" > "$_uf"; } 2>/dev/null
  printf '%s\\n' "Paradigm upkeep: $_un proposal(s) about agent notes wait for a ruling. Nothing is blocked. A person runs, at a terminal: paradigm upkeep"
}
_pm_upkeep_notice

# The ring lives in the machine home (scoped learning S2, _pm_learn_path).
RING=
command -v _pm_learn_path >/dev/null 2>&1 && RING=$(_pm_learn_path hook-timings "$ROOT" 2>/dev/null)
[ -n "$RING" ] && [ -f "$RING" ] || exit 0
MARK="$ROOT/.paradigm/.hook-health-warned"

SID=$(printf '%s' "$INPUT" | grep -o '"session_id"[[:space:]]*:[[:space:]]*"[^"]*"' | head -1 | sed 's/.*"\\([^"]*\\)"$/\\1/')
SINCE=0
if [ -f "$MARK" ]; then
  read -r _m_sid _m_ts < "$MARK" 2>/dev/null
  # once per session
  [ -n "$SID" ] && [ "$_m_sid" = "$SID" ] && exit 0
  case "$_m_ts" in ''|*[!0-9]*) ;; *) SINCE=$_m_ts ;; esac
fi

_pm_now 2>/dev/null || _pm_t=$(( $(date +%s) * 1000 ))
NOW=$_pm_t

# The ring is a plain file any process in the project can write, and this hook's
# stdout goes into the NEXT session's context (possibly an unsandboxed one). So
# (Aegis M-A) no ring text reaches stdout except numbers printed with %d and
# hook names from this exact allowlist; a record with any other \`hook\` value
# is dropped whole. Keep in sync with HOOK_NAMES in doctor/hook-health.ts.
HOOK_ALLOW="SessionStart Stop PreToolUse-Bash PreToolUse-Glob PreToolUse-Write UserPromptSubmit PostToolUse-Write PostToolUse-Skill PostToolUse-Agent PostToolUse-Bash SubagentStop PreToolUse-Handback PreToolUse-Agent SubagentStart"

# One awk pass: per hook, killed and over-budget counts after SINCE, earliest time, total lines.
SUMMARY=$(awk -v now="$NOW" -v since="$SINCE" -v grace=5000 -v allow="$HOOK_ALLOW" '
  BEGIN { na = split(allow, al, " "); for (i = 1; i <= na; i++) OK[al[i]] = 1 }
  function f(k,   r, p) {
    p = "\\"" k "\\":"
    if (!match($0, p "\\"?[^,\\"}]*")) return ""
    r = substr($0, RSTART + length(p), RLENGTH - length(p)); sub(/^"/, "", r); return r
  }
  { n++ ; ev = f("ev"); id = f("id"); h = f("hook"); t = f("t") + 0; if (!(h in OK)) next }
  ev == "start" { S[id] = t; H[id] = h; TO[id] = f("timeoutMs") + 0; B[id] = f("budgetMs") + 0 }
  ev == "end" {
    E[id] = 1
    if (t <= since) next
    if (f("outcome") == "killed") { K[h]++; if (!(h in FK) || t < FK[h]) FK[h] = t }
    else if ((id in B) && B[id] > 0 && f("ms") + 0 > B[id]) { SL[h]++; BU[h] = B[id]; if (!(h in FSL) || t < FSL[h]) FSL[h] = t }
  }
  END {
    for (id in S) if (!(id in E) && S[id] > since && now - S[id] > TO[id] + grace) { h = H[id]; K[h]++; if (!(h in FK) || S[id] < FK[h]) FK[h] = S[id] }
    for (h in K) printf "killed\\t%s\\t%d\\t%d\\n", h, K[h], FK[h]
    for (h in SL) printf "slow\\t%s\\t%d\\t%d\\t%d\\n", h, SL[h], FSL[h], BU[h]
    printf "lines\\t%d\\n", n
  }' "$RING" 2>/dev/null)

_fmt_date() { # epoch ms -> YYYY-MM-DD HH:MM (local)
  _s=$(( $1 / 1000 ))
  date -r "$_s" '+%Y-%m-%d %H:%M' 2>/dev/null || date -d "@$_s" '+%Y-%m-%d %H:%M' 2>/dev/null || echo "$_s"
}

WARNED=false
_TAB=$(printf '\\t')
while IFS="$_TAB" read -r kind hook count first budget; do
  # belt and braces (M-A): only allowlisted names and plain digits are ever printed
  case " $HOOK_ALLOW " in *" $hook "*) ;; *) [ "$kind" = lines ] || continue ;; esac
  case "\${count:-0}\${first:-0}\${budget:-0}" in *[!0-9]*) [ "$kind" = lines ] || continue ;; esac
  case "$kind" in
    killed)
      case "$hook" in
        Stop) consequence="enforcement did not run" ;;
        *) consequence="its checks did not run" ;;
      esac
      printf '%s\\n' "Paradigm $hook hook timed out $count time(s) since $(_fmt_date "$first"); $consequence. Run \\\`paradigm doctor\\\`."
      WARNED=true ;;
    slow)
      printf '%s\\n' "Paradigm $hook hook exceeded its $(( budget / 1000 ))s budget $count time(s) since $(_fmt_date "$first"). Run \\\`paradigm doctor\\\`."
      WARNED=true ;;
    lines)
      case "\${hook:-0}" in *[!0-9]*) continue ;; esac
      [ "\${hook:-0}" -gt "\${PARADIGM_HOOK_RING_MAX:-500}" ] 2>/dev/null && { _PM_RING_SAVE=$_PM_RING; _PM_RING=$RING; _pm_trim; _PM_RING=$_PM_RING_SAVE; } ;;
  esac
done <<EOF
$SUMMARY
EOF

if [ "$WARNED" = true ]; then
  { printf '%s %s\\n' "\${SID:-unknown}" "$NOW" > "$MARK"; } 2>/dev/null
fi
exit 0
`;

export const HOOK_MONITOR = `#!/bin/sh
# Paradigm hook self-monitoring (#hook-monitor) — sourced by every plugin hook.
#
#   case "$0" in */*) _PM_DIR=\${0%/*} ;; *) _PM_DIR=. ;; esac
#   [ -f "$_PM_DIR/paradigm-hook-monitor.sh" ] && . "$_PM_DIR/paradigm-hook-monitor.sh" && _pm_begin <Hook> <timeoutMs> <budgetMs>
#
# Appends a "start" record when the hook begins and an "end" record (wall ms
# + outcome ok|blocked|error|killed) when it exits, to the bounded ring
# hook-timings.jsonl in the project's MACHINE home (scoped learning S2: the OS
# state dir, resolved by \`_pm_learn_path hook-timings\` in paradigm-resolve.sh
# and cached per root in .paradigm/.sessions/learn-paths; the legacy
# .paradigm/events/hook-timings.jsonl is no longer written). A hook killed with SIGKILL cannot write
# its end record; the next SessionStart (paradigm-session-start.sh) and
# \`paradigm doctor\` treat a start with no end, older than its timeout, as
# killed. Cost per run: two \`date\` calls, a cache read and two appended lines
# through shell redirection; one CLI spawn per root on a cache miss. FAIL OPEN: nothing here may print to
# stdout, change the hook's exit code, or stop the hook; every write is
# best-effort (a read-only tree or sandbox just records nothing).

_pm_now() {
  _pm_t=$(date +%s%N 2>/dev/null)
  case "$_pm_t" in
    ''|*[!0-9]*) _pm_t=$(date +%s 2>/dev/null); _pm_t=$(( \${_pm_t:-0} * 1000 )) ;;
    *) _pm_t=\${_pm_t%??????} ;;
  esac
}

_pm_trim() {
  _pm_max=\${PARADIGM_HOOK_RING_MAX:-500}
  { tail -n "$_pm_max" "$_PM_RING" > "$_PM_RING.tmp.$$" && mv -f "$_PM_RING.tmp.$$" "$_PM_RING"; } 2>/dev/null || rm -f "$_PM_RING.tmp.$$" 2>/dev/null
}

_pm_end() {
  _pm_rc=$1
  [ -n "$_PM_RING" ] || return 0
  _pm_now
  _pm_ms=$(( _pm_t - _PM_T0 ))
  case "$_PM_OUTCOME:$_pm_rc" in
    killed:*) _pm_out=killed ;;
    *:0) _pm_out=ok ;;
    *:2) _pm_out=blocked ;;
    *) _pm_out=error ;;
  esac
  { printf '{"ev":"end","hook":"%s","id":"%s","t":%s,"ms":%s,"rc":%s,"outcome":"%s"}\\n' "$_PM_HOOK" "$_PM_ID" "$_pm_t" "$_pm_ms" "$_pm_rc" "$_pm_out" >> "$_PM_RING"; } 2>/dev/null
  # Bounded ring: trim on ~1 in 64 runs (one tail+mv), deterministically in
  # SessionStart. PARADIGM_HOOK_RING_TRIM_EVERY=1 trims every run (tests).
  _pm_every=\${PARADIGM_HOOK_RING_TRIM_EVERY:-64}
  [ "$_pm_every" -gt 0 ] 2>/dev/null || _pm_every=64
  [ $(( $$ % _pm_every )) -eq 0 ] && _pm_trim
  _pm_sections_flush
  _PM_RING=
  return 0
}

# --- Per-section timing (Stop hook; #hook-monitor) ---
# _pm_mark <section> closes the open section (its ms since the previous mark)
# and opens <section>. At exit _pm_end writes ONE record per run to the bounded
# ring .paradigm/events/stop-timing.jsonl: total ms, outcome, the section that
# was still open when the hook ended ("inflight": names where a killed run was
# stuck), each section's ms, and the counters set with _pm_count. A slow run
# then explains itself. Cost: one \`date\` per mark. Fail open like the rest.
_PM_SECS=
_PM_SEC=
_PM_SEC_T=
_PM_COUNTS=
_pm_mark() {
  [ -n "$_PM_RING" ] || return 0
  _pm_now
  [ -n "$_PM_SEC" ] && _PM_SECS="$_PM_SECS\${_PM_SECS:+,}\\"$_PM_SEC\\":$(( _pm_t - _PM_SEC_T ))"
  _PM_SEC=$1
  _PM_SEC_T=$_pm_t
  return 0
}
# _pm_count <name> <integer> — a counter recorded with the sections.
_pm_count() {
  [ -n "$_PM_RING" ] || return 0
  case "$2" in ''|*[!0-9]*) return 0 ;; esac
  _PM_COUNTS="$_PM_COUNTS\${_PM_COUNTS:+,}\\"$1\\":$2"
  return 0
}
_pm_sections_flush() {
  [ -n "$_PM_SECS$_PM_SEC" ] || return 0
  _pm_sf="\${_PM_RING%/*}/stop-timing.jsonl"
  _pm_inflight=
  if [ -n "$_PM_SEC" ]; then
    _PM_SECS="$_PM_SECS\${_PM_SECS:+,}\\"$_PM_SEC\\":$(( _pm_t - _PM_SEC_T ))"
    _pm_inflight=$_PM_SEC
  fi
  { printf '{"hook":"%s","id":"%s","t":%s,"ms":%s,"rc":%s,"outcome":"%s","inflight":"%s","sections":{%s},"counts":{%s}}\\n' "$_PM_HOOK" "$_PM_ID" "$_pm_t" "$_pm_ms" "$_pm_rc" "$_pm_out" "$_pm_inflight" "$_PM_SECS" "$_PM_COUNTS" >> "$_pm_sf"; } 2>/dev/null
  # Bounded: same 1-in-N cadence as the ring; PARADIGM_STOP_TIMING_MAX lines kept.
  if [ $(( $$ % _pm_every )) -eq 0 ]; then
    _pm_smax=\${PARADIGM_STOP_TIMING_MAX:-200}
    { tail -n "$_pm_smax" "$_pm_sf" > "$_pm_sf.tmp.$$" && mv -f "$_pm_sf.tmp.$$" "$_pm_sf"; } 2>/dev/null || rm -f "$_pm_sf.tmp.$$" 2>/dev/null
  fi
  _PM_SECS=
  _PM_SEC=
  return 0
}

_pm_begin() {
  _PM_HOOK=$1
  _PM_RING=
  [ -n "$PARADIGM_HOOK_MONITOR_OFF" ] && return 0
  [ -d "\${CLAUDE_PROJECT_DIR:-$PWD}/.paradigm" ] || return 0
  command -v _pm_learn_path >/dev/null 2>&1 || { [ -f "\${_PM_DIR:-.}/paradigm-resolve.sh" ] && . "\${_PM_DIR:-.}/paradigm-resolve.sh"; } 2>/dev/null
  command -v _pm_learn_path >/dev/null 2>&1 || return 0
  # The home folder is not a project (~/.paradigm is the machine home): no timing rows, no cache there.
  command -v _pm_is_project >/dev/null 2>&1 && { _pm_is_project "\${CLAUDE_PROJECT_DIR:-$PWD}" || return 0; }
  # The project root (a linked worktree resolves to its main checkout), so the
  # learn-path cache and the skip counter live with the root's session state.
  _pm_mroot=\${CLAUDE_PROJECT_DIR:-$PWD}
  if [ -z "\${CLAUDE_PROJECT_DIR:-}" ] && command -v _pm_project_root >/dev/null 2>&1; then
    _pm_project_root "$PWD" 2>/dev/null && _pm_mroot=$PM_ROOT
  fi
  _PM_RING=$(_pm_learn_path hook-timings "$_pm_mroot" 2>/dev/null) || {
    _PM_RING=
    command -v _pm_learn_skip >/dev/null 2>&1 && _pm_learn_skip hook-timings "$_pm_mroot" 2>/dev/null
    return 0
  }
  mkdir -p "\${_PM_RING%/*}" 2>/dev/null || { _PM_RING=; return 0; }
  _PM_OUTCOME=
  _pm_now
  _PM_T0=$_pm_t
  _PM_ID="$$-$_pm_t"
  { printf '{"ev":"start","hook":"%s","id":"%s","t":%s,"timeoutMs":%s,"budgetMs":%s}\\n' "$_PM_HOOK" "$_PM_ID" "$_pm_t" "\${2:-30000}" "\${3:-2000}" >> "$_PM_RING"; } 2>/dev/null || { _PM_RING=; return 0; }
  trap '_pm_end $?' EXIT
  trap '_PM_OUTCOME=killed; exit 143' TERM HUP INT
  return 0
}
`;

export const CURSOR_SESSION_START_HOOK = `#!/bin/sh
# Paradigm Cursor Session Start Hook
# Fires before the agent does anything — injects additional_context
# that acts as a deterministic system prompt (not subject to context compaction).
# Installed by: paradigm hooks install --cursor
#
# Hook type: sessionStart
# Output: JSON with additional_context + continue: true
# Exit 0 always (never blocks)

# Read JSON from stdin (hook input)
INPUT=$(cat)

# Extract workspace root from Cursor's input
if command -v jq >/dev/null 2>&1; then
  CWD=$(echo "$INPUT" | jq -r '.workspace_roots[0] // empty' 2>/dev/null)
else
  CWD=$(echo "$INPUT" | grep -o '"workspace_roots"[[:space:]]*:[[:space:]]*\\["[^"]*"' | head -1 | sed 's/.*\\["//' | sed 's/"$//')
fi

if [ -z "$CWD" ]; then
  CWD="$(pwd)"
fi

# Not a paradigm project — pass without injection
if [ ! -d "$CWD/.paradigm" ]; then
  echo '{"continue":true}'
  exit 0
fi

# Fresh clone: the generated indexes are gitignored (#session-markers-gitignore).
# When scan-index.json or navigator.yaml is missing, run \`paradigm reindex\`
# FULLY detached (never hold this hook's pipes open).
if [ ! -f "$CWD/.paradigm/scan-index.json" ] || [ ! -f "$CWD/.paradigm/navigator.yaml" ]; then
  case "$0" in */*) _PM_DIR=\${0%/*} ;; *) _PM_DIR=. ;; esac
  [ -f "$_PM_DIR/paradigm-resolve.sh" ] && . "$_PM_DIR/paradigm-resolve.sh"
  if command -v _pm_resolve_paradigm >/dev/null 2>&1 && _pm_resolve_paradigm "$CWD"; then
    ( cd "$CWD" && $PARADIGM_BIN reindex --quiet ) </dev/null >/dev/null 2>&1 &
  fi
fi

# Build the additional_context payload
# This is injected as a system-level context that survives context compaction.

# Detect project characteristics for task-size guidance
HAS_PORTAL="false"
if [ -f "$CWD/portal.yaml" ]; then
  HAS_PORTAL="true"
fi

HAS_LORE="false"
if [ -d "$CWD/.paradigm/lore" ]; then
  HAS_LORE="true"
fi

HAS_FLOWS="false"
if [ -f "$CWD/.paradigm/flow-index.json" ]; then
  HAS_FLOWS="true"
fi

# Build context string (escaped for JSON)
CONTEXT="MANDATORY PARADIGM PROTOCOL — These rules are NON-NEGOTIABLE:\\\\n\\\\n"
CONTEXT="\${CONTEXT}Rule 1: SESSION BOOKENDS\\\\n"
CONTEXT="\${CONTEXT}  - FIRST action: Call paradigm_session({op:'recover'}) to load previous session context\\\\n"
CONTEXT="\${CONTEXT}  - LAST action before finishing: Call paradigm_pm({op:'postflight'}) with filesModified and symbolsTouched\\\\n\\\\n"

CONTEXT="\${CONTEXT}Rule 2: .PURPOSE UPDATES\\\\n"
CONTEXT="\${CONTEXT}  - Every source file you modify MUST have a covering .purpose file\\\\n"
CONTEXT="\${CONTEXT}  - Update the nearest .purpose file with: #components, ~aspects (with anchors), !signals\\\\n"
CONTEXT="\${CONTEXT}  - The STOP HOOK WILL BLOCK you if .purpose files are not updated\\\\n\\\\n"

CONTEXT="\${CONTEXT}Rule 3: RIPPLE BEFORE MODIFY\\\\n"
CONTEXT="\${CONTEXT}  - Before modifying any existing symbol, call paradigm_ripple({ symbol: \\\\\\"#symbol-name\\\\\\" })\\\\n"
CONTEXT="\${CONTEXT}  - This shows the blast radius — what else will break if you change it\\\\n\\\\n"

CONTEXT="\${CONTEXT}ESSENTIAL MCP TOOLS:\\\\n"
CONTEXT="\${CONTEXT}  paradigm_session({op:'recover'})          — Load previous session (call FIRST)\\\\n"
CONTEXT="\${CONTEXT}  paradigm_ripple({ symbol })          — Check impact before modifying\\\\n"
CONTEXT="\${CONTEXT}  paradigm_pm({op:'postflight', filesModified, symbolsTouched }) — Compliance check (call LAST)\\\\n"
CONTEXT="\${CONTEXT}  paradigm_purpose({op:'add_component', path, name, description }) — Register code units\\\\n"
CONTEXT="\${CONTEXT}  paradigm_reindex()                   — Rebuild indexes after .purpose changes\\\\n"
CONTEXT="\${CONTEXT}  paradigm_lore({op:'record', type, title, summary, symbols_touched }) — Record session\\\\n"

if [ "$HAS_PORTAL" = "true" ]; then
  CONTEXT="\${CONTEXT}  paradigm_gates_for_route({ method, path }) — Get auth gate suggestions for endpoints\\\\n"
  CONTEXT="\${CONTEXT}  paradigm_purpose({op:'portal_add_route', method, path, gates }) — Register route with gates\\\\n"
fi

CONTEXT="\${CONTEXT}\\\\nTASK-SIZE TIERS:\\\\n"
CONTEXT="\${CONTEXT}  1 file:   Session bookends only (recover + postflight)\\\\n"
CONTEXT="\${CONTEXT}  2-3 files: + ripple before modify + update .purpose files\\\\n"
CONTEXT="\${CONTEXT}  3+ files:  + full workflow (ripple, .purpose, lore entry"

if [ "$HAS_PORTAL" = "true" ]; then
  CONTEXT="\${CONTEXT}, portal.yaml for routes"
fi

if [ "$HAS_FLOWS" = "true" ]; then
  CONTEXT="\${CONTEXT}, flow validation"
fi

CONTEXT="\${CONTEXT})\\\\n"

if [ "$HAS_LORE" = "true" ]; then
  CONTEXT="\${CONTEXT}\\\\nLORE: This project tracks session history. Record a lore entry when modifying 3+ source files.\\\\n"
fi

# Output JSON to stdout
printf '{"additional_context":"%s","continue":true}\\n' "$CONTEXT"

exit 0
`;

export const CURSOR_STOP_HOOK = `#!/bin/sh
# Paradigm Cursor Stop Hook (v2)
# Validates paradigm compliance before allowing the agent to finish.
# Installed by: paradigm hooks install --cursor
#
# Hook type: stop
# Exit 0 = allow, Exit 2 = block with message
#
# Checks 1–13 are defined in paradigm-common.sh (shared with Claude Code hook).

# Read JSON from stdin (hook input)
INPUT=$(cat)

# Extract workspace root from Cursor's input (try jq first, fallback to grep)
# loop_count: how many times this stop hook already continued the conversation.
if command -v jq >/dev/null 2>&1; then
  CWD=$(echo "$INPUT" | jq -r '.workspace_roots[0] // empty' 2>/dev/null)
  LOOP_COUNT=$(echo "$INPUT" | jq -r '.loop_count // empty' 2>/dev/null)
else
  CWD=$(echo "$INPUT" | grep -o '"workspace_roots"[[:space:]]*:[[:space:]]*\\["[^"]*"' | head -1 | sed 's/.*\\["//' | sed 's/"$//')
  LOOP_COUNT=$(echo "$INPUT" | grep -o '"loop_count"[[:space:]]*:[[:space:]]*[0-9][0-9]*' | head -1 | sed 's/.*:[[:space:]]*//')
fi
case "$LOOP_COUNT" in ''|*[!0-9]*) LOOP_COUNT="" ;; esac

if [ -z "$CWD" ]; then
  CWD="$(pwd)"
fi

# Not a paradigm project — pass
if [ ! -d "$CWD/.paradigm" ]; then
  exit 0
fi

cd "$CWD" || exit 0

# --- Loop guard: prevent infinite retry loops ---
# Cursor's stop hook with loop_limit fires repeatedly. RETRY_COUNT is the
# number of blocks already in this loop: Cursor's loop_count when the input
# carries it, else the file counter. Capped at 3; an unchanged violation set
# after a retry ends the loop sooner (see the verdict below).
LOOP_GUARD_FILE=".paradigm/.stop-hook-active"
STOP_FP_FILE=".paradigm/.stop-block-fingerprint"
if [ -n "$LOOP_COUNT" ]; then
  RETRY_COUNT=$LOOP_COUNT
elif [ -f "$LOOP_GUARD_FILE" ]; then
  RETRY_COUNT=$(cat "$LOOP_GUARD_FILE" 2>/dev/null | tr -cd '0-9')
  RETRY_COUNT=\${RETRY_COUNT:-0}
else
  RETRY_COUNT=0
fi
if [ "$RETRY_COUNT" -ge 3 ]; then
  # Max retries reached — allow session to end to avoid infinite loop
  echo "[paradigm] Stop hook: max retries (3) reached. Allowing session to end." >&2
  rm -f "$LOOP_GUARD_FILE"
  rm -f ".paradigm/.pending-review"
  rm -f ".paradigm/.habits-blocking"
  exit 0
fi
if [ -z "$LOOP_COUNT" ]; then
  echo "$((RETRY_COUNT + 1))" > "$LOOP_GUARD_FILE"
fi

# Get modified files (uncommitted changes)
MODIFIED=$(git diff --name-only HEAD 2>/dev/null)
if [ -z "$MODIFIED" ]; then
  # Clean up session markers on pass (no modifications)
  rm -f ".paradigm/.pending-review"
  rm -f ".paradigm/.session-started"
  rm -f "$STOP_FP_FILE"
  exit 0
fi

# Source shared compliance checks
SCRIPT_DIR=$(dirname "$0")
. "$SCRIPT_DIR/paradigm-common.sh"

# --- Report auto-fixes if any ---
if [ "$AUTO_FIX_COUNT" -gt 0 ]; then
  echo "" >&2
  echo "[paradigm] Auto-fixed $AUTO_FIX_COUNT issue(s):" >&2
  echo "$AUTO_FIXED" >&2
fi

# --- Final verdict ---
if [ "$VIOLATION_COUNT" -gt 0 ]; then
  # Fingerprint rule (same as the Claude Code hook): on a retry, an unchanged
  # violation set means the fix attempt changed nothing — end the loop, log
  # stop-block-unresolved, keep the marker; the next turn blocks again.
  STOP_FP=$(_pm_violation_fp)
  PREV_FP=""
  [ -f "$STOP_FP_FILE" ] && PREV_FP=$(sed -n 1p "$STOP_FP_FILE" 2>/dev/null)
  if [ "$RETRY_COUNT" -gt 0 ] && [ "$STOP_FP" = "$PREV_FP" ]; then
    echo "" >&2
    echo "Paradigm: unresolved after a fix attempt — ending the turn; these will block again next turn ($VIOLATION_COUNT violation(s)):" >&2
    echo "$VIOLATIONS" >&2
    _pm_record_unresolved "$STOP_FP" "$RETRY_COUNT"
    rm -f "$LOOP_GUARD_FILE"
    exit 0
  fi
  printf '%s\\n%s\\n' "$STOP_FP" "$((RETRY_COUNT + 1))" > "$STOP_FP_FILE" 2>/dev/null

  echo "" >&2
  echo "Paradigm compliance check failed ($VIOLATION_COUNT violation(s)):" >&2
  echo "$VIOLATIONS" >&2
  if [ -n "$ADVISORY" ]; then
    echo "" >&2
    echo "Advisory:" >&2
    echo "$ADVISORY" >&2
  fi
  echo "" >&2
  echo "Run these MCP tools to fix:" >&2
  echo "  1. paradigm_purpose (op: add_component) — register new code units" >&2
  echo "  2. paradigm_purpose (op: add_aspect) — register cross-cutting concerns (with anchors)" >&2
  echo "  3. paradigm_purpose (op: portal_add_route) — register new endpoints with gates" >&2
  echo "  4. paradigm_reindex — rebuild indexes after updates" >&2
  echo "  5. paradigm_lore (op: record) — record session lore entry" >&2
  echo "  6. paradigm_habits (op: check) — evaluate habit compliance" >&2
  echo "" >&2
  echo "Tip: Set PARADIGM_AUTO_FIX=1 to auto-fix trivial violations (missing .purpose stubs, missing lore)." >&2
  # Point only at help that exists: name the troubleshooting doc when this
  # project has one, otherwise a command every install has.
  if [ -f "$CWD/.paradigm/docs/troubleshooting.md" ]; then
    echo "Help: See .paradigm/docs/troubleshooting.md for step-by-step resolution guides." >&2
  else
    echo "Help: Run \\\`paradigm doctor\\\` to check this project's setup (\\\`paradigm doctor --explain\\\` describes each issue)." >&2
  fi

  # Output followup_message JSON to stdout for Cursor's compliance loop.
  # Cursor auto-submits this as the next user message, creating a retry loop.
  # Escape violations for JSON embedding (newlines → \\n, quotes → \\", backslash → \\\\)
  ESCAPED_VIOLATIONS=$(printf '%s' "$VIOLATIONS" | sed 's/\\\\/\\\\\\\\/g' | sed 's/"/\\\\"/g' | sed ':a;N;$!ba;s/\\n/\\\\n/g')
  printf '{"followup_message":"Paradigm compliance check found %d violation(s). Fix these:\\\\n%s\\\\nThen try finishing again."}\\n' "$VIOLATION_COUNT" "$ESCAPED_VIOLATIONS"

  exit 2
fi

# Print advisory even on pass (informational)
if [ -n "$ADVISORY" ]; then
  echo "" >&2
  echo "[paradigm] Advisory:" >&2
  echo "$ADVISORY" >&2
fi

# Auto-demote graduated habits with 3+ failures
if [ -d ".paradigm/.graduation-failures" ]; then
  for fail_file in .paradigm/.graduation-failures/*; do
    [ -f "$fail_file" ] || continue
    habit_id=$(basename "$fail_file")
    fail_count=$(wc -l < "$fail_file" | tr -d ' ')
    if [ "$fail_count" -ge 3 ]; then
      if command -v paradigm >/dev/null 2>&1; then
        paradigm graduate demote "$habit_id" --cooldown 14 2>/dev/null || true
      fi
      rm -f "$fail_file"
      echo "[paradigm] Auto-demoted '$habit_id' after $fail_count failures." >&2
    fi
  done
fi

# Clean up session markers and loop guard on pass
rm -f ".paradigm/.pending-review"
rm -f ".paradigm/.habits-blocking"
rm -f ".paradigm/.stop-hook-active"
rm -f ".paradigm/.session-started"
rm -f ".paradigm/.purpose-paths"
rm -f "$STOP_FP_FILE"
# NOTE: .orchestrated / .solo-declared / .team-prompted / .team-reminded /
# .team-bypass-recorded are deliberately NOT cleared here — stop fires per turn; they expire by age
# instead (PARADIGM_GATE_TTL_HOURS, default 4h).

exit 0
`;

export const CURSOR_POSTWRITE_HOOK = `#!/bin/sh
# Legacy afterFileEdit hook — replaced by paradigm-posttooluse.sh (postToolUse)
# Kept as a no-op because Cursor expects the file to exist.
exit 0
`;

export const CURSOR_PRECOMMIT_HOOK = `#!/bin/sh
# Paradigm Cursor Pre-Commit Hook — retired (kept as a no-op).
# It used to rebuild the index on \`git commit\` and \`git add\` scan-index.json,
# navigator.yaml and flow-index.json. Those files carry a generatedAt stamp, so
# every commit picked up an index diff. They are now gitignored generated state
# (#session-markers-gitignore): the MCP server serves a live index and
# rebuilds the files.
# The file stays because existing .cursor/hooks.json entries call it.
# Installed by: paradigm hooks install --cursor
#
# Hook type: beforeShellExecution (matcher: "git commit")
# Exit 0 = allow (never blocks), never stages anything.

cat >/dev/null 2>&1
exit 0
`;

export const CURSOR_PRETOOLUSE_HOOK = `#!/bin/sh
# Paradigm Cursor PreToolUse Hook — Graduated Blocking
# Fires BEFORE the agent calls Edit or Write.
# Uses graduated enforcement based on uncovered source edits.
# Installed by: paradigm hooks install --cursor
#
# Hook type: preToolUse
# Matcher: Edit|Write
# Exit 0 = allow, Exit 2 = block with stderr message
#
# Graduated enforcement:
#   1-2 uncovered edits → silent pass (exit 0)
#   3-4 uncovered edits → warn via stderr (exit 0)
#   5+  uncovered edits → BLOCK (exit 2 + stderr)

# Read JSON from stdin (hook input)
INPUT=$(cat)

# Extract tool_name and file_path from preToolUse input
if command -v jq >/dev/null 2>&1; then
  TOOL_NAME=$(echo "$INPUT" | jq -r '.tool_name // empty' 2>/dev/null)
  FILE_PATH=$(echo "$INPUT" | jq -r '.file_path // .input.file_path // empty' 2>/dev/null)
else
  TOOL_NAME=$(echo "$INPUT" | grep -o '"tool_name"[[:space:]]*:[[:space:]]*"[^"]*"' | head -1 | sed 's/.*"tool_name"[[:space:]]*:[[:space:]]*"//' | sed 's/"$//')
  FILE_PATH=$(echo "$INPUT" | grep -o '"file_path"[[:space:]]*:[[:space:]]*"[^"]*"' | head -1 | sed 's/.*"file_path"[[:space:]]*:[[:space:]]*"//' | sed 's/"$//')
fi

# Must have a file path to check
if [ -z "$FILE_PATH" ]; then
  exit 0
fi

# Extract workspace root
if command -v jq >/dev/null 2>&1; then
  CWD=$(echo "$INPUT" | jq -r '.workspace_roots[0] // empty' 2>/dev/null)
else
  CWD=$(echo "$INPUT" | grep -o '"workspace_roots"[[:space:]]*:[[:space:]]*\\["[^"]*"' | head -1 | sed 's/.*\\["//' | sed 's/"$//')
fi

if [ -z "$CWD" ]; then
  CWD="$(pwd)"
fi

# Not a paradigm project — pass
if [ ! -d "$CWD/.paradigm" ]; then
  exit 0
fi

cd "$CWD" || exit 0

# Convert to relative path
REL_PATH="$FILE_PATH"
case "$FILE_PATH" in
  "$CWD"/*) REL_PATH=$(echo "$FILE_PATH" | sed "s|^$CWD/||") ;;
esac

# If still absolute, file is outside project — skip
case "$REL_PATH" in
  /*) exit 0 ;;
esac

# Skip non-source files (paradigm metadata, docs, config)
case "$REL_PATH" in
  *.purpose|portal.yaml|*.md|*.lock|*.log|*.json|*.yaml|*.yml|.gitignore|.env*) exit 0 ;;
esac

# Skip .paradigm, .claude, and .cursor directories
case "$REL_PATH" in
  .paradigm/*|*/.paradigm/*|.claude/*|.cursor/*) exit 0 ;;
esac

# Check if target file has a covering .purpose file
dir=$(dirname "$REL_PATH")
has_purpose=false

while [ "$dir" != "." ] && [ "$dir" != "/" ] && [ "$dir" != "" ]; do
  if [ -f "$dir/.purpose" ]; then
    has_purpose=true
    break
  fi
  dir=$(dirname "$dir")
done

# Check root .purpose
if [ "$has_purpose" = false ] && [ -f ".purpose" ]; then
  has_purpose=true
fi

# If this file already has .purpose coverage, always allow
if [ "$has_purpose" = true ]; then
  exit 0
fi

# Count uncovered source edits from .pending-review
PENDING_FILE=".paradigm/.pending-review"
UNCOVERED_COUNT=0

if [ -f "$PENDING_FILE" ]; then
  while IFS= read -r tracked_file; do
    [ -z "$tracked_file" ] && continue
    # Check if this tracked file has .purpose coverage
    check_dir=$(dirname "$tracked_file")
    found=false
    while [ "$check_dir" != "." ] && [ "$check_dir" != "/" ] && [ "$check_dir" != "" ]; do
      if [ -f "$check_dir/.purpose" ]; then
        found=true
        break
      fi
      check_dir=$(dirname "$check_dir")
    done
    if [ "$found" = false ] && [ -f ".purpose" ]; then
      found=true
    fi
    if [ "$found" = false ]; then
      UNCOVERED_COUNT=$((UNCOVERED_COUNT + 1))
    fi
  done < "$PENDING_FILE"
fi

# Include the current file (not yet tracked)
UNCOVERED_COUNT=$((UNCOVERED_COUNT + 1))

# Graduated enforcement
if [ "$UNCOVERED_COUNT" -le 2 ]; then
  # Silent pass — don't slow down small fixes
  exit 0
elif [ "$UNCOVERED_COUNT" -le 4 ]; then
  # Warn but allow
  echo "" >&2
  echo "[paradigm] Warning: $UNCOVERED_COUNT source files modified without .purpose coverage." >&2
  echo "  Update the nearest .purpose file before the stop hook blocks you." >&2
  echo "  Use: paradigm_purpose (op: init) + paradigm_purpose (op: add_component)" >&2
  exit 0
else
  # Block — too many uncovered edits
  echo "" >&2
  echo "[paradigm] BLOCKED: $UNCOVERED_COUNT source files modified without .purpose coverage." >&2
  echo "  You must update .purpose files before continuing." >&2
  echo "  Steps:" >&2
  echo "    1. paradigm_purpose (op: init) — create .purpose in uncovered directories" >&2
  echo "    2. paradigm_purpose (op: add_component) — register code units" >&2
  echo "    3. paradigm_reindex — rebuild the index" >&2
  echo "  Then retry your edit." >&2
  exit 2
fi
`;

export const CURSOR_POSTTOOLUSE_HOOK = `#!/bin/sh
# Paradigm Cursor PostToolUse Hook — Advisory Feedback
# Fires AFTER the agent calls Edit or Write.
# Tracks modified source files and outputs advisory the agent can see.
# Installed by: paradigm hooks install --cursor
#
# Hook type: postToolUse
# Matcher: Edit|Write
# Exit 0 always (never blocks — advisory only)
#
# Unlike afterFileEdit, postToolUse output is visible to the Cursor agent.
# This is the primary advisory mechanism for Cursor enforcement.

# Read JSON from stdin (hook input)
INPUT=$(cat)

# Extract file_path from postToolUse input
if command -v jq >/dev/null 2>&1; then
  FILE_PATH=$(echo "$INPUT" | jq -r '.file_path // .input.file_path // empty' 2>/dev/null)
else
  FILE_PATH=$(echo "$INPUT" | grep -o '"file_path"[[:space:]]*:[[:space:]]*"[^"]*"' | head -1 | sed 's/.*"file_path"[[:space:]]*:[[:space:]]*"//' | sed 's/"$//')
fi

if [ -z "$FILE_PATH" ]; then
  exit 0
fi

# Extract workspace root
if command -v jq >/dev/null 2>&1; then
  CWD=$(echo "$INPUT" | jq -r '.workspace_roots[0] // empty' 2>/dev/null)
else
  CWD=$(echo "$INPUT" | grep -o '"workspace_roots"[[:space:]]*:[[:space:]]*\\["[^"]*"' | head -1 | sed 's/.*\\["//' | sed 's/"$//')
fi

if [ -z "$CWD" ]; then
  CWD="$(pwd)"
fi

# Not a paradigm project — pass
if [ ! -d "$CWD/.paradigm" ]; then
  exit 0
fi

cd "$CWD" || exit 0

# Pseudo-session-start: first edit of session emits one-time guidance
if [ ! -f ".paradigm/.session-started" ]; then
  PREV_PENDING=$(cat .paradigm/.pending-review 2>/dev/null | wc -l | tr -d ' ')
  if [ "$PREV_PENDING" -gt 0 ] 2>/dev/null; then
    echo "[paradigm] Session started. $PREV_PENDING uncovered edit(s) from last session." >&2
  fi
  touch ".paradigm/.session-started"
fi

# Convert to relative path
REL_PATH="$FILE_PATH"
case "$FILE_PATH" in
  "$CWD"/*) REL_PATH=$(echo "$FILE_PATH" | sed "s|^$CWD/||") ;;
esac

# If still absolute, file is outside project — skip
case "$REL_PATH" in
  /*) exit 0 ;;
esac

# Skip non-source files
case "$REL_PATH" in
  *.purpose|portal.yaml|*.md|*.lock|*.log|*.json|*.yaml|*.yml|.gitignore|.env*) exit 0 ;;
esac

# Skip .paradigm, .claude, and .cursor directories
case "$REL_PATH" in
  .paradigm/*|*/.paradigm/*|.claude/*|.cursor/*) exit 0 ;;
esac

# Track: append to .paradigm/.pending-review (deduplicated)
PENDING_FILE=".paradigm/.pending-review"
if [ -f "$PENDING_FILE" ]; then
  if ! grep -qxF "$REL_PATH" "$PENDING_FILE" 2>/dev/null; then
    echo "$REL_PATH" >> "$PENDING_FILE"
  fi
else
  echo "$REL_PATH" > "$PENDING_FILE"
fi

# Count pending files
PENDING_COUNT=$(wc -l < "$PENDING_FILE" | tr -d ' ')

# Walk up from the file's directory to find a .purpose file
dir=$(dirname "$REL_PATH")
found_purpose=""

while [ "$dir" != "." ] && [ "$dir" != "/" ] && [ "$dir" != "" ]; do
  if [ -f "$dir/.purpose" ]; then
    found_purpose="$dir/.purpose"
    break
  fi
  dir=$(dirname "$dir")
done

# Check root .purpose
if [ -z "$found_purpose" ] && [ -f ".purpose" ]; then
  found_purpose=".purpose"
fi

if [ -z "$found_purpose" ]; then
  file_dir=$(dirname "$REL_PATH")
  echo "" >&2
  echo "[paradigm] No .purpose file covers $file_dir/" >&2
  echo "  Create one: paradigm_purpose (op: init) + paradigm_purpose (op: add_component)" >&2
  echo "  $PENDING_COUNT file(s) pending review. The stop hook WILL BLOCK." >&2
elif [ "$PENDING_COUNT" -gt 0 ] && [ "$((PENDING_COUNT % 3))" -eq 0 ]; then
  echo "" >&2
  echo "[paradigm] $PENDING_COUNT source file(s) modified. Update $found_purpose:" >&2
  echo "  -> #components, ~aspects (with anchors), !signals, \\$flows, ^gates" >&2
  echo "  The stop hook WILL BLOCK if .purpose files aren't updated." >&2
fi

# Context budget heuristic: suggest handoff check at high edit counts
if [ "$PENDING_COUNT" -ge 30 ]; then
  echo "[paradigm] ~$PENDING_COUNT edits this session. Consider preparing handoff." >&2
fi

exit 0
`;

