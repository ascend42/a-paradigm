#!/bin/sh
# Paradigm Claude Code PreToolUse — first source edit (ledger slice + team reminder)
# Fires before Write/Edit/MultiEdit/NotebookEdit. On a session's first edit of a
# source file it adds two things to the model's context:
#   - the file's ledger slice: who imports it, recorded dependents, traps and
#     checks (`paradigm internal ledger-slice`), for the main thread and, once
#     each, for every subagent;
#   - the team reminder, on the main thread only and only while the session has
#     neither delegated to a team agent nor declared solo.
# paradigm-hooks: team-gate v2 (8.5.0)
#
# Hook type: PreToolUse (matcher: Write|Edit|MultiEdit|NotebookEdit)
# Output: exit 0 and ONE JSON object on stdout,
#   {"hookSpecificOutput":{"hookEventName":"PreToolUse","additionalContext":"…"}}
# It carries no permissionDecision, so the edit's permission flow is untouched.
# Nothing is written to stderr: the model never sees stderr of a hook that
# exits 0. The CLI builds the whole JSON, so this script never quotes repo
# text; when the CLI is missing, old or fails, the reminder alone is printed
# from the fixed text below.
#
# Once-markers (.paradigm/.sessions/, swept after 7 days):
#   <session>.team-reminded                 the reminder, once per session
#   <session>[.<agent_id>].ledger-pushed    files already pushed, one per line
# Cap: PARADIGM_LEDGER_PUSH_MAX slices per session or subagent (default 1).
# Kill switches: PARADIGM_TEAM_GATE=off (reminder), PARADIGM_LEDGER_PUSH=off (slice).
#
# Telemetry: one edit-advisory row per emission in the machine-home
# team-funnel.jsonl. The session id goes there and nowhere else: never into
# the injected text, the repo or the user home.

# Hook self-monitoring (#hook-monitor, fail open): wall time + outcome -> .paradigm/events/hook-timings.jsonl
case "$0" in */*) _PM_DIR=${0%/*} ;; *) _PM_DIR=. ;; esac
[ -f "$_PM_DIR/paradigm-hook-monitor.sh" ] && . "$_PM_DIR/paradigm-hook-monitor.sh" && _pm_begin PreToolUse-Write 5000 2000

# Read JSON from stdin (hook input)
INPUT=$(cat)

# Both kill switches set: nothing to do
if [ "$PARADIGM_TEAM_GATE" = "off" ] && [ "$PARADIGM_LEDGER_PUSH" = "off" ]; then
  exit 0
fi

# The reminder, word for word as `paradigm internal ledger-slice --team-reminder`
# appends it (TEAM_REMINDER in commands/internal/ledger-slice.ts; a test holds
# the two equal). Used here only when the CLI gave no slice.
TEAM_REMINDER='Team: this session has not delegated to a team agent. If this change will touch 3 or more source files, delegate the rest with the Agent tool. Run `paradigm solo <trivial|hotfix|user-directed|exploratory> "<why>"` only if that reason is true. A large change finished with neither is recorded as a bypass.'

# Extract cwd from input
if command -v jq >/dev/null 2>&1; then
  CWD=$(echo "$INPUT" | jq -r '.cwd // empty' 2>/dev/null)
else
  CWD=$(echo "$INPUT" | grep -o '"cwd"[[:space:]]*:[[:space:]]*"[^"]*"' | sed 's/.*"cwd"[[:space:]]*:[[:space:]]*"//' | sed 's/"$//')
fi

if [ -z "$CWD" ]; then
  CWD="$(pwd)"
fi

# Project root + session (paradigm-resolve.sh): markers live at the root, so a
# delegation credited from a worktree counts here too. Not a paradigm project — pass.
[ -f "$_PM_DIR/paradigm-resolve.sh" ] && . "$_PM_DIR/paradigm-resolve.sh"
command -v _pm_project_root >/dev/null 2>&1 || exit 0
_pm_project_root "$CWD" || exit 0
CWD=$PM_ROOT
_pm_session_id "$INPUT"
_pm_session_started

# Extract the target file path (NotebookEdit sends notebook_path)
if command -v jq >/dev/null 2>&1; then
  FILE_PATH=$(printf '%s' "$INPUT" | jq -r '.tool_input.file_path // .tool_input.notebook_path // empty' 2>/dev/null)
else
  FILE_PATH=$(printf '%s' "$INPUT" | grep -oE '"(file_path|notebook_path)"[[:space:]]*:[[:space:]]*"([^"\\]|\\.)*"' 2>/dev/null | head -n 1 | sed -E 's/^"[a-z_]+"[[:space:]]*:[[:space:]]*"//; s/"$//' 2>/dev/null)
fi

if [ -z "$FILE_PATH" ]; then
  exit 0
fi

# Only fire for source files — docs/config/purpose edits are not team-eligible
case "$FILE_PATH" in
  *.md|*.markdown|*.yaml|*.yml|*.json|*.txt|*.purpose) exit 0 ;;
  */docs/*|*/.paradigm/*) exit 0 ;;
esac

# A subagent's input carries agent_id and agent_type; the main thread has
# neither. Both name files or go into a hand-built JSON row: keep a safe set.
AGENT_ID=$(_pm_json_field "$INPUT" agent_id | tr -cd 'A-Za-z0-9_-' | head -c 80)
AGENT_TYPE=$(_pm_json_field "$INPUT" agent_type | tr -cd 'a-zA-Z0-9:._-' | head -c 80)
[ -n "$AGENT_ID" ] && [ -z "$AGENT_TYPE" ] && AGENT_TYPE=unknown

# --- Team reminder: main thread only, gate unresolved, once per session ---
REMIND=false
if [ "$PARADIGM_TEAM_GATE" != "off" ] && [ -z "$AGENT_ID$AGENT_TYPE" ] && ! _pm_gate_resolved; then
  _pm_once team-reminded && REMIND=true
fi

# --- Ledger slice: the first PARADIGM_LEDGER_PUSH_MAX files, per session and
# per subagent (a subagent shares its parent's session id, so the marker also
# carries agent_id). A file outside the project has no slice.
PUSH=false
NTH=0
REL=""
if [ "$PARADIGM_LEDGER_PUSH" != "off" ]; then
  PUSH_MAX=${PARADIGM_LEDGER_PUSH_MAX:-1}
  case "$PUSH_MAX" in ''|*[!0-9]*) PUSH_MAX=1 ;; esac
  FILE_ABS=$(_pm_slashes "$FILE_PATH")
  case "$FILE_ABS" in /*|[A-Za-z]:*) ;; *) FILE_ABS="$PM_ROOT/$FILE_ABS" ;; esac
  REL=$(_pm_rel "$FILE_ABS") || REL=""
  if [ -n "$REL" ] && [ "$PUSH_MAX" -gt 0 ]; then
    if [ -n "$PM_SID" ]; then
      PUSH_MARK="$PM_ROOT/.paradigm/.sessions/$PM_SID${AGENT_ID:+.$AGENT_ID}.ledger-pushed"
      mkdir -p "${PUSH_MARK%/*}" 2>/dev/null
    else
      # No session id: one shared marker, honoured for the gate TTL window.
      PUSH_MARK="$PM_ROOT/.paradigm/.ledger-pushed"
      _pm_marker_fresh "$PUSH_MARK" || rm -f "$PUSH_MARK" 2>/dev/null
    fi
    # noclobber makes the first claim atomic: a project hook and the plugin
    # hook running side by side push once between them.
    if ( set -C; printf '%s\n' "$REL" > "$PUSH_MARK" ) 2>/dev/null; then
      PUSH=true
      NTH=1
    elif [ -f "$PUSH_MARK" ]; then
      PUSHED=$(grep -c '' "$PUSH_MARK" 2>/dev/null)
      case "$PUSHED" in ''|*[!0-9]*) PUSHED=$PUSH_MAX ;; esac
      if [ "$PUSHED" -lt "$PUSH_MAX" ] && ! grep -qxF -- "$REL" "$PUSH_MARK" 2>/dev/null; then
        printf '%s\n' "$REL" >> "$PUSH_MARK" 2>/dev/null
        PUSH=true
        NTH=$((PUSHED + 1))
      fi
    fi
  fi
fi

if [ "$PUSH" != "true" ] && [ "$REMIND" != "true" ]; then
  exit 0
fi

# --- Build the context. The CLI prints the complete hook JSON on line 1 and,
# with --meta, counts on line 2 (fixed words and integers). It is used only
# when it exits 0 and line 1 starts with "{".
HOOK_JSON=""
META=""
if [ "$PUSH" = "true" ] && _pm_resolve_paradigm "$PM_ROOT"; then
  set -- internal ledger-slice --root "$PM_ROOT" --file "$REL" --format hook-json --max-chars 1200 --meta
  [ "$NTH" = "1" ] && set -- "$@" --first
  [ "$REMIND" = "true" ] && set -- "$@" --team-reminder
  if SLICE_OUT=$($PARADIGM_BIN "$@" 2>/dev/null); then
    HOOK_JSON=$(printf '%s\n' "$SLICE_OUT" | sed -n 1p | tr -d '\r')
    META=$(printf '%s\n' "$SLICE_OUT" | sed -n 2p | tr -cd 'a-z0-9=+ -')
    case "$HOOK_JSON" in '{'*) ;; *) HOOK_JSON="" ;; esac
    case "$META" in 'ledger-slice-meta '*) ;; *) META="" ;; esac
  fi
fi

# _meta <key> — one value of the meta line, reduced to a safe set.
_meta() {
  printf '%s\n' "$META" | tr ' ' '\n' | sed -n "s/^$1=//p" | head -n 1 | tr -cd 'a-z0-9+-' | head -c 24
}

SLICE=""
CHARS=""
if [ -n "$HOOK_JSON" ]; then
  printf '%s\n' "$HOOK_JSON"
  SLICE=$(_meta slice)
  CHARS=$(_meta chars)
else
  [ "$PUSH" = "true" ] && SLICE=unavailable
  if [ "$REMIND" = "true" ]; then
    FALLBACK="[paradigm] $TEAM_REMINDER"
    printf '{"hookSpecificOutput":{"hookEventName":"PreToolUse","additionalContext":"%s"}}\n' "$(printf '%s' "$FALLBACK" | sed 's/"/\\"/g')"
    CHARS=${#FALLBACK}
  fi
fi

# --- Telemetry (machine home: _pm_learn_append). `file` is a sanitised
# basename, never the path. A row means "first source edit": it is written for
# resolved sessions and subagents too, with `reminded` saying whether the
# reminder went out. A row without `slice` is a reminder with no push.
FILE_BASE=$(basename -- "$FILE_PATH" | tr -cd 'a-zA-Z0-9._-' | head -c 60)
TS=$(date -u +"%Y-%m-%dT%H:%M:%SZ")
ROW="{\"timestamp\":\"$TS\",\"type\":\"edit-advisory\",\"source\":\"team-gate\",\"file\":\"$FILE_BASE\""
[ -n "$PM_SID" ] && ROW="$ROW,\"session\":\"$PM_SID\""
[ -n "$AGENT_TYPE" ] && ROW="$ROW,\"agent_type\":\"$AGENT_TYPE\""
[ -n "$SLICE" ] && ROW="$ROW,\"slice\":\"$SLICE\""
if [ -n "$HOOK_JSON" ]; then
  _V=$(_meta owner); [ -n "$_V" ] && ROW="$ROW,\"owner\":\"$_V\""
  _V=$(_meta edges); [ -n "$_V" ] && ROW="$ROW,\"edges\":\"$_V\""
  _V=$(_meta traps | tr -cd '0-9'); [ -n "$_V" ] && ROW="$ROW,\"traps\":$_V"
  _V=$(_meta checks | tr -cd '0-9'); [ -n "$_V" ] && ROW="$ROW,\"checks\":$_V"
fi
CHARS=$(printf '%s' "$CHARS" | tr -cd '0-9')
[ -n "$CHARS" ] && ROW="$ROW,\"chars\":$CHARS"
ROW="$ROW,\"reminded\":$REMIND}"
_pm_learn_append team-funnel "$ROW" 2>/dev/null || true

exit 0
