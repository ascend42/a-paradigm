#!/bin/sh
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
case "$0" in */*) _PM_DIR=${0%/*} ;; *) _PM_DIR=. ;; esac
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

# The last blocked violation set: `stop-fp` in the session's folder of the
# machine home (`nosid` when the input has no session id), never a file in the
# workspace. It decides whether an unchanged set blocks again, so a copy an
# agent wrote ahead would turn a block into an advisory.
# With no machine home this hook has no ledger to judge by and nowhere to
# remember a block: it holds nothing, and says why once per Stop.
STOP_FP_FILE=""
if command -v _pm_state_mk >/dev/null 2>&1; then
  if _pm_state_mk; then
    STOP_FP_FILE="$PM_ST/${PM_SID:-nosid}/stop-fp"
  else
    # said on every Stop with no home (9.0.1): the cause and the one-line fix; nothing is held
    _pm_no_home_advisory
    exit 0
  fi
fi

# Get modified files (uncommitted changes), relative to the project root:
# --relative keeps a project that lives in a subfolder of its repository (and
# matches the root-relative ledger); core.quotePath=false keeps non-ASCII names
# unquoted.
_pm_mark git-diff
MODIFIED_ALL=$(git -c core.quotePath=false diff --name-only --relative HEAD 2>/dev/null)

# --- Session attribution (touched-files ledger) ---
# The PostToolUse Write|Edit|MultiEdit|NotebookEdit hook records every file
# this session edited in `touched`, in the session's machine-home folder
# (paradigm-resolve.sh; a file of that name in the workspace is not read: an
# agent could empty it and turn a block into a pass, N5). Only those
# files are judged; the rest of the tree's changes (Bash edits, other
# sessions, generated state) are listed as advisory.
# No ledger at all (the session edited only through Bash, or the postwrite
# hook is not registered): judge the changed files modified since the session
# started (`started` in the same folder, written at SessionStart or by the first
# hook), or the whole tree when the start is unknown. Without a session id
# (older hosts, tests) the whole tree of TRACKED changes is judged, as before;
# new untracked files are judged only when a session can be shown to have made
# them (below).
UNATTRIBUTED=""
_NL='
'
if [ -n "$PM_SID" ]; then
  LEDGER="$PM_ST/$PM_SID/touched"
  STARTED="$PM_ST/$PM_SID/started"
  MODIFIED=""
  # The ledger is read once (9.0.2, D8): a membership test per file is a builtin, not a grep per file.
  _LEDGER_ALL=""
  [ -f "$LEDGER" ] && _LEDGER_ALL="$_NL$(cat "$LEDGER" 2>/dev/null)$_NL"
  while IFS= read -r _f; do
    [ -n "$_f" ] || continue
    _in_ledger=no
    [ -f "$LEDGER" ] && case "$_LEDGER_ALL" in *"$_NL$_f$_NL"*) _in_ledger=yes ;; esac
    if [ "$_in_ledger" = yes ]; then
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
  # New files. `git diff HEAD` lists tracked files only, so a source file the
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
      _NEW=$(printf '%s\n' "$_UNTRACKED" | grep -xFf "$LEDGER" 2>/dev/null)
    elif [ -f "$STARTED" ]; then
      while IFS= read -r _f; do
        [ -n "$_f" ] || continue
        # generated state; a nested repository or linked worktree (git lists it as one `dir/` entry): not this session's files
        case "$_f" in .paradigm/*|.warpline/*|*/.paradigm/*|*/.warpline/*|*/|.claude/worktrees/*) continue ;; esac
        [ -f "$_f" ] && [ "$_f" -nt "$STARTED" ] 2>/dev/null && _NEW="$_NEW$_f$_NL"
      done <<EOF_UNTRACKED
$_UNTRACKED
EOF_UNTRACKED
    fi
    _NEW=${_NEW%"$_NL"}
    [ -n "$_NEW" ] && MODIFIED="$MODIFIED$_NEW$_NL"
  fi
  MODIFIED=${MODIFIED%"$_NL"}
  UNATTRIBUTED=${UNATTRIBUTED%"$_NL"}
  # Who wrote the judged files (9.0.2). A file only delegated agents wrote (listed
  # in a touched-agent.<id> ledger and in no touched-main or bash-seen record) is
  # judged like any other, but left out of the orchestration magnitude
  # (ORCH_MODIFIED). A file the main thread also wrote counts. A shell-written
  # file cannot be attributed to an agent, so bash-seen counts as the main thread.
  _DL_AG=""
  for _dl_f in "$PM_ST/$PM_SID"/touched-agent.*; do
    [ -f "$_dl_f" ] && [ ! -L "$_dl_f" ] || continue
    _DL_AG="$_DL_AG$(cat "$_dl_f" 2>/dev/null)$_NL"
  done
  _DL_MAIN="$_NL"
  for _dl_f in "$PM_ST/$PM_SID/touched-main" "$PM_ST/$PM_SID/bash-seen"; do
    [ -f "$_dl_f" ] && [ ! -L "$_dl_f" ] || continue
    _DL_MAIN="$_DL_MAIN$(cat "$_dl_f" 2>/dev/null)$_NL"
  done
  DELEGATED_ONLY=""
  ORCH_MODIFIED=""
  if [ -n "$_DL_AG" ]; then
    while IFS= read -r _f; do
      [ -n "$_f" ] || continue
      _dl=no
      case "$_NL$_DL_AG" in *"$_NL$_f$_NL"*) _dl=yes ;; esac
      case "$_DL_MAIN" in *"$_NL$_f$_NL"*) _dl=no ;; esac
      if [ "$_dl" = yes ]; then DELEGATED_ONLY="$DELEGATED_ONLY$_f$_NL"; else ORCH_MODIFIED="$ORCH_MODIFIED$_f$_NL"; fi
    done <<EOF_DELEGATED
$MODIFIED
EOF_DELEGATED
  else
    ORCH_MODIFIED=$MODIFIED
  fi
  # Whether the start marker predates this run: Check 1 dates an unattributed
  # .purpose change by it (paradigm-common.sh), and a marker created below
  # would date nothing.
  PM_STARTED_KNOWN=false
  [ -f "$STARTED" ] && PM_STARTED_KNOWN=true
  # From now on the session has a known start.
  if [ ! -f "$STARTED" ]; then
    ( : > "$STARTED" ) 2>/dev/null
  fi
else
  MODIFIED=$MODIFIED_ALL
  DELEGATED_ONLY=""
  ORCH_MODIFIED=$MODIFIED
fi

# _print_unattributed — advisory list of changes this session did not make
# through Write/Edit (capped at 10 paths).
_print_unattributed() {
  [ -n "$UNATTRIBUTED" ] || return 0
  _n=$(printf '%s\n' "$UNATTRIBUTED" | wc -l | tr -d ' ')
  echo "" >&2
  echo "[paradigm] Advisory: $_n changed file(s) not edited through Write/Edit in this session (Bash, another session or worktree); not judged:" >&2
  printf '%s\n' "$UNATTRIBUTED" | head -n 10 | sed 's/^/  - /' >&2
  [ "$_n" -gt 10 ] && echo "  ... and $((_n - 10)) more" >&2
  return 0
}

if [ -z "$MODIFIED" ]; then
  _print_unattributed
  # Clean up session markers on pass (no modifications)
  command -v _pm_rm_markers >/dev/null 2>&1 && _pm_rm_markers .pending-review .session-started
  [ -n "$STOP_FP_FILE" ] && rm -f "$STOP_FP_FILE"
  exit 0
fi

# Source shared compliance checks
. "$SCRIPT_DIR/paradigm-common.sh"

_pm_mark receipt-claims
# --- Receipt claims (9.0, #receipt-claims) ---
# Receipt ingest checks what an agent's `done` lines can be held to (a named
# file exists and was changed in the run, a named check file carries the tag)
# and keeps one line per FAILED claim in `claims-failed` (the session's machine-home folder):
#   <run> <agent type> <item> <code> <target>
# every field a token the CLI built; each is checked again here, and the words
# after "says done and" come from the fixed list below, so nothing an agent
# wrote is printed. The session holds ONCE for a set of failed claims, at most
# twice in all (claims-held: one fingerprint per hold, written only when this
# hook really blocks, N1); the
# same set, a third set, a set seen while a background agent is still running
# (a re-delegation), and work that changed no source are advisory. Severity
# `receipt-claims`: block at strict and balanced, off at minimal and none.
# Cleared by `paradigm receipt waive <run> --reason "<why>"` or by a later
# clean receipt from the same agent type. Off switch: PARADIGM_RECEIPT_GATE=off.
# Read from the session's machine-home folder (paradigm-resolve.sh, "The state
# that judges agents"); a file of that name in .paradigm/.sessions is ignored.
# claims-waived holds claims waived away from a terminal (`paradigm receipt
# waive` from a pipe or an agent's shell): never a hold, always said.
_CL_FILE=""
_CL_DIR=""
_CL_HOLD_FP=""
if [ -n "$PM_SID" ] && command -v _pm_state_dir >/dev/null 2>&1 && _pm_state_dir "$CWD"; then
  _CL_DIR="$PM_ST/$PM_SID"
  _CL_FILE="$_CL_DIR/claims-failed"
fi
if [ -n "$_CL_DIR" ] && [ "${PARADIGM_RECEIPT_GATE:-}" != "off" ] && [ -s "$_CL_DIR/claims-waived" ]; then
  _CW_RUNS=" "
  _CW_N=0
  while read -r _cl_run _cl_rest || [ -n "$_cl_run" ]; do
    case "$_cl_run" in r-[0-9a-f][0-9a-f][0-9a-f][0-9a-f][0-9a-f][0-9a-f][0-9a-f][0-9a-f]) ;; *) continue ;; esac
    case "$_CW_RUNS" in *" $_cl_run "*) continue ;; esac
    _CW_RUNS="$_CW_RUNS$_cl_run "
    _CW_N=$((_CW_N + 1))
    [ "$_CW_N" -le 5 ] || continue
    ADVISORY="$ADVISORY
  - (receipt) run $_cl_run: its failed claims were waived, and not by a person at a terminal. Check the waiver: paradigm relay"
  done 2>/dev/null < "$_CL_DIR/claims-waived"
fi
if [ -n "$_CL_FILE" ] && [ "${PARADIGM_RECEIPT_GATE:-}" != "off" ] && [ -s "$_CL_FILE" ]; then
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
      case "$_cl_target" in ''|*[!A-Za-z0-9#\$^!~@._:/-]*) continue ;; esac
      [ "${#_cl_type}" -le 80 ] && [ "${#_cl_item}" -le 24 ] && [ "${#_cl_target}" -le 40 ] || continue
      case "$_cl_code" in
        file-missing) _cl_why='names a file that does not exist' ;;
        file-unchanged) _cl_why='names a file this run did not change' ;;
        line-missing) _cl_why='names a line the file does not have' ;;
        tag-missing) _cl_why='names a check file with no tag for that obligation' ;;
        command-failed) _cl_why='names a command whose last run in this agent ended in an error' ;;
        wrote-source) _cl_why='says no source file was changed, and this run wrote one' ;;
        extra-files) _cl_why='lists the files changed, and this run wrote one it left out' ;;
        *) continue ;;
      esac
      _CL_N=$((_CL_N + 1))
      _CL_SET="$_CL_SET$_cl_run $_cl_item $_cl_code|"
      [ "$_CL_N" -le 5 ] || continue
      _CL_TEXT="$_CL_TEXT
  - (receipt) $_cl_type, run $_cl_run: item $_cl_item says done and $_cl_why ($_cl_target).
    Re-delegate the work, or record why it stands: paradigm receipt waive $_cl_run --reason \"<why>\""
    done 2>/dev/null < "$_CL_FILE"
    if [ "$_CL_N" -gt 0 ]; then
      [ "$_CL_N" -gt 5 ] && _CL_TEXT="$_CL_TEXT
    ... and $((_CL_N - 5)) more failed claim(s): paradigm relay"
      _CL_FP=$(printf '%s' "$_CL_SET" | cksum 2>/dev/null | tr -cd '0-9')
      _CL_HELD="$_CL_DIR/claims-held"
      _CL_HOLDS=0
      _CL_SEEN=false
      if [ -f "$_CL_HELD" ]; then
        while IFS= read -r _cl_l || [ -n "$_cl_l" ]; do
          _CL_HOLDS=$((_CL_HOLDS + 1))
          [ "$_cl_l" = "$_CL_FP" ] && _CL_SEEN=true
        done 2>/dev/null < "$_CL_HELD"
      fi
      # A background agent's mark older than 30 minutes is absent (9.0.1): an agent the
      # coordinator stopped never returns, so its mark is removed here, not counted.
      _CL_RUNNING=false
      [ "$(_pm_async_fresh "$_CL_DIR")" -gt 0 ] && _CL_RUNNING=true
      if [ "$_CL_SEV" = "block" ] && [ "$_CL_SEEN" = "false" ] && [ "$_CL_HOLDS" -lt 2 ] && [ "$_CL_RUNNING" = "false" ] && [ "${SOURCE_COUNT:-0}" -gt 0 ] && [ -n "$_CL_FP" ]; then
        # recorded as a hold only where the verdict really blocks (below)
        _CL_HOLD_FP=$_CL_FP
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
  # (`stop-fp` in the session's machine-home folder) and cleared by a passing run.
  # PARADIGM_OVERRIDE is unaffected: overridden remediations never reach
  # VIOLATIONS.
  STOP_FP=$(_pm_violation_fp)
  PREV_FP=""
  PREV_COUNT=0
  if [ -n "$STOP_FP_FILE" ] && [ -f "$STOP_FP_FILE" ] && [ ! -L "$STOP_FP_FILE" ]; then
    PREV_FP=$(sed -n 1p "$STOP_FP_FILE" 2>/dev/null)
    PREV_COUNT=$(sed -n 2p "$STOP_FP_FILE" 2>/dev/null | tr -cd '0-9')
    PREV_COUNT=${PREV_COUNT:-0}
  fi
  # With nowhere to remember the set (no machine home), the continuation after a block ends the turn.
  if [ "$STOP_ACTIVE" = "true" ] && { [ "$STOP_FP" = "$PREV_FP" ] || [ "$PREV_COUNT" -ge 3 ] || [ -z "$STOP_FP_FILE" ]; }; then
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
  if [ -n "$STOP_FP_FILE" ]; then
    rm -f "$STOP_FP_FILE" 2>/dev/null
    ( umask 077; printf '%s\n%s\n' "$STOP_FP" "$STOP_COUNT" > "$STOP_FP_FILE" ) 2>/dev/null
  fi
  # The turn is being held: this is where a hold for failed claims is counted (N1).
  [ -n "${_CL_HOLD_FP:-}" ] && [ -n "${_CL_HELD:-}" ] && { printf '%s\n' "$_CL_HOLD_FP" >> "$_CL_HELD"; } 2>/dev/null

  # No event is emitted here since 9.0 (I10): `paradigm event emit` appended a row to
  # .paradigm/events/stream.jsonl, a file in the repository, on every held turn. A hook writes
  # nothing new into the repository; what the hold was is in the text below and in the hook timings.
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
    echo "Help: Run \`paradigm doctor\` to check this project's setup (\`paradigm doctor --explain\` describes each issue)." >&2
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

# Clean up session markers on pass
command -v _pm_rm_markers >/dev/null 2>&1 && _pm_rm_markers .pending-review .habits-blocking .habits-warned .session-started .purpose-paths
[ -n "$STOP_FP_FILE" ] && rm -f "$STOP_FP_FILE"
# NOTE: gate markers (orchestrated / solo-declared / team-reminded /
# bypass-recorded, and the session's other files in the machine home) are
# deliberately NOT cleared here — Stop fires per assistant turn, and clearing
# would erase delegation credit and solo declarations mid-session and re-nag
# every turn. A session's folder lasts for the session (`paradigm internal
# state-dir` sweeps folders untouched for 7 days); the shared markers expire
# by age (PARADIGM_GATE_TTL_HOURS, default 4h). Nothing under
# .paradigm/.sessions is read, written or removed by this hook.

# No learning pass runs at Stop (9.0): notes are used and recorded through
# receipts, and a journal entry becomes a note only under a person's ruling.

exit 0
