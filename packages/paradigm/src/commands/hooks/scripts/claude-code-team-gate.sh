#!/bin/sh
# Paradigm Claude Code PreToolUse — first source edit (ledger slice + team reminder)
# Two channels, one push per session or subagent whichever comes first:
#   edit  PreToolUse on Write/Edit/MultiEdit/NotebookEdit: before the session's
#         first edit of a source file.
#   bash  PostToolUse on Bash: after a command that wrote a source file (a
#         heredoc, sed -i, a script). A hook cannot know beforehand what a
#         command will write, so this one tells the model after the fact; the
#         heading says the file was just changed through the shell.
# Either adds to the model's context:
#   - the file's ledger slice: who imports it, recorded dependents, traps and
#     checks (`paradigm internal ledger-slice`), for the main thread and, once
#     each, for every subagent;
#   - the team reminder, on the main thread only and only while the session has
#     neither delegated to a team agent nor declared solo.
# A test file (_pm_is_test_path) gets no slice and does not use up the push.
# paradigm-hooks: team-gate v2 (8.5.0)
# paradigm-hooks: bash-channel v1 (8.5.0)
#
# Hook type: PreToolUse (matcher: Write|Edit|MultiEdit|NotebookEdit)
#        and PostToolUse (matcher: Bash)
# Output: exit 0 and ONE JSON object on stdout,
#   {"hookSpecificOutput":{"hookEventName":"PreToolUse","additionalContext":"…"}}
# (hookEventName is PostToolUse on the bash channel).
# It carries no permissionDecision, so the edit's permission flow is untouched.
# Nothing is written to stderr: the model never sees stderr of a hook that
# exits 0. The CLI builds the whole JSON, so this script never quotes repo
# text. Its line is printed only when it has exactly that shape; when the CLI
# is missing, old, fails or is not done within SLICE_WAIT_MS (it is stopped),
# the reminder alone is printed from the fixed text below and the funnel row
# says slice "unavailable". A slow CLI therefore never costs the session its
# reminder: the wait ends well inside the hook's 5 s timeout.
#
# Once-markers (.paradigm/.sessions/, swept after 7 days):
#   <session>.team-reminded                 the reminder, once per session
#   <session>[.<agent_id>].ledger-pushed    files already pushed, one per line
# Cap: PARADIGM_LEDGER_PUSH_MAX slices per session or subagent (default 1).
# Kill switches: PARADIGM_TEAM_GATE=off (reminder), PARADIGM_LEDGER_PUSH=off (slice).
#
# The bash channel (helpers and their limits: paradigm-resolve.sh):
#   - It runs on every Bash call, so once the push is spent it leaves after one
#     file test, before the hook monitor: the `cat` that reads stdin is the
#     only process it starts. Until then a call costs one `git status`.
#   - It only speaks together with a push: with PARADIGM_LEDGER_PUSH=off or
#     outside a git repository it does nothing, the reminder included.
#   - The baseline is taken by the PreToolUse Bash hook (paradigm-precommit.sh)
#     before the first command; a file already dirty then never triggers.
#
# Telemetry: one edit-advisory row per emission in the machine-home
# team-funnel.jsonl, with `channel` edit or bash. The session id goes there and
# nowhere else: never into the injected text, the repo or the user home.

case "$0" in */*) _PM_DIR=${0%/*} ;; *) _PM_DIR=. ;; esac

# Read JSON from stdin (hook input)
INPUT=$(cat)

# Both kill switches set: nothing to do
if [ "$PARADIGM_TEAM_GATE" = "off" ] && [ "$PARADIGM_LEDGER_PUSH" = "off" ]; then
  exit 0
fi

PUSH_MAX=${PARADIGM_LEDGER_PUSH_MAX:-1}
case "$PUSH_MAX" in ''|*[!0-9]*) PUSH_MAX=1 ;; esac

# Project root + session (paradigm-resolve.sh): markers live at the root, so a
# delegation credited from a worktree counts here too.
[ -f "$_PM_DIR/paradigm-resolve.sh" ] && . "$_PM_DIR/paradigm-resolve.sh"
command -v _pm_project_root >/dev/null 2>&1 || exit 0

# Which channel. Compact JSON (what Claude Code sends) is read with builtins.
CHANNEL=edit
EVENT=PreToolUse
case "$INPUT" in
  *'"tool_name":"Bash"'*) CHANNEL=bash ;;
  *'"tool_name":"'*) ;;
  *) [ "$(_pm_json_field "$INPUT" tool_name)" = "Bash" ] && CHANNEL=bash ;;
esac

# Hook self-monitoring (#hook-monitor, fail open): wall time + outcome -> hook-timings.jsonl
QUICK=false
if [ "$CHANNEL" = "bash" ]; then
  EVENT=PostToolUse
  [ "$PARADIGM_LEDGER_PUSH" != "off" ] && [ "$PUSH_MAX" -gt 0 ] || exit 0
  command -v _pm_bash_detect >/dev/null 2>&1 || exit 0
  # Push already spent for this session or subagent: the cost of every later Bash call.
  if _pm_quick_ids "$INPUT"; then
    QUICK=true
    _pm_quick_state ledger-pushed && _pm_push_spent "$PM_QF" "$PUSH_MAX" && exit 0
  fi
  [ -f "$_PM_DIR/paradigm-hook-monitor.sh" ] && . "$_PM_DIR/paradigm-hook-monitor.sh" && _pm_begin PostToolUse-Bash 5000 2000
else
  [ -f "$_PM_DIR/paradigm-hook-monitor.sh" ] && . "$_PM_DIR/paradigm-hook-monitor.sh" && _pm_begin PreToolUse-Write 5000 2000
fi

# The reminder, word for word as `paradigm internal ledger-slice --team-reminder`
# appends it (TEAM_REMINDER in commands/internal/ledger-slice.ts; a test holds
# the two equal). Used here only when the CLI gave no slice.
TEAM_REMINDER='Team: this session has not delegated to a team agent. If this change will touch 3 or more source files, delegate the rest with the Agent tool. Run `paradigm solo <trivial|hotfix|user-directed|exploratory> "<why>"` only if that reason is true. A large change finished with neither is recorded as a bypass.'

# cwd from the input (printf inside _pm_json_field, never echo: an sh whose
# echo expands backslashes would break the JSON on the \n of an edit's content).
# Not a paradigm project — pass.
# On the bash channel, which runs on every command until the push, the ids
# and the cwd are read with builtins when the input allows (QUICK).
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
  AGENT_TYPE=$(_pm_json_field "$INPUT" agent_type | tr -cd 'a-zA-Z0-9:._-' | head -c 80)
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
  _pm_push_spent "$PM_MARK" "$PUSH_MAX" && exit 0
  _pm_bash_detect "$AGENT_ID" "$IN_CWD" || exit 0
  _agent_type
  REL=$PM_BASH_FILE
  OTHERS=$PM_BASH_OTHERS
  FILE_PATH=$REL
else
  _agent_type
  # The target file path (NotebookEdit sends notebook_path)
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

  # A file outside the project has no slice.
  FILE_ABS=$(_pm_slashes "$FILE_PATH")
  case "$FILE_ABS" in /*|[A-Za-z]:*) ;; *) FILE_ABS="$PM_ROOT/$FILE_ABS" ;; esac
  REL=$(_pm_rel "$FILE_ABS") || REL=""
  # A test file: the reminder as for any source edit, but no slice, and the
  # push stays for the first file that is not a test.
  _pm_is_test_path "${REL:-$FILE_ABS}" && IS_TEST=true
fi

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
if [ "$PARADIGM_LEDGER_PUSH" != "off" ] && [ "$IS_TEST" != "true" ]; then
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
# with --meta, counts on line 2 (fixed words and integers). 1,200 characters
# is the budget of the ledger part; the CLI adds the reminder on top of it.
# The line is used only when the CLI exits 0 in time and the line is exactly
# one hook object: the fixed prefix, then the text, then `"}}`. A truncated
# line or a stray log line is never printed as hook output.
#
# The CLI runs in the background with its output in a file, and this script
# waits at most SLICE_WAIT_MS for it, then stops it. The once-markers above
# are claimed before the call (the claim is what makes two hooks running side
# by side push once), so the fallback below is what guarantees the reminder
# and the funnel row when the CLI hangs, crashes or answers something else.
SLICE_WAIT_MS=3000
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
  mkdir -p "${SLICE_TMP%/*}" 2>/dev/null
  # node itself is the background job for the project copy, so stopping the
  # job stops the CLI and not just a subshell around it.
  if [ "$PARADIGM_BIN" = "_pm_paradigm_local" ]; then
    node "$_PM_LOCAL_PARADIGM" "$@" </dev/null >"$SLICE_TMP" 2>/dev/null &
  else
    $PARADIGM_BIN "$@" </dev/null >"$SLICE_TMP" 2>/dev/null &
  fi
  SLICE_PID=$!
  _slice_now() { # milliseconds (the hook monitor's clock; whole seconds without it)
    if command -v _pm_now >/dev/null 2>&1; then _pm_now; else _pm_t=$(( $(date +%s 2>/dev/null) * 1000 )); fi
  }
  _slice_now
  SLICE_END=$(( _pm_t + SLICE_WAIT_MS ))
  SLICE_RC=124
  while :; do
    if ! kill -0 "$SLICE_PID" 2>/dev/null; then
      wait "$SLICE_PID" 2>/dev/null
      SLICE_RC=$?
      break
    fi
    _slice_now
    [ "$_pm_t" -lt "$SLICE_END" ] || break
    sleep 0.1 2>/dev/null || sleep 1
  done
  if [ "$SLICE_RC" = "124" ]; then
    kill "$SLICE_PID" 2>/dev/null
    wait "$SLICE_PID" 2>/dev/null
  elif [ "$SLICE_RC" = "0" ]; then
    HOOK_JSON=$(sed -n 1p "$SLICE_TMP" 2>/dev/null | tr -d '\r')
    META=$(sed -n 2p "$SLICE_TMP" 2>/dev/null | tr -cd 'a-z0-9=+ -')
    case "$HOOK_JSON" in
      '{"hookSpecificOutput":{"hookEventName":"'"$EVENT"'","additionalContext":"'*'"}}') ;;
      *) HOOK_JSON="" ;;
    esac
    case "$META" in 'ledger-slice-meta '*) ;; *) META="" ;; esac
  fi
  rm -f "$SLICE_TMP" 2>/dev/null
fi

# _meta <key> — one value of the meta line, reduced to a safe set.
_meta() {
  printf '%s\n' "$META" | tr ' ' '\n' | sed -n "s/^$1=//p" | head -n 1 | tr -cd 'a-z0-9+-' | head -c 40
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
    printf '{"hookSpecificOutput":{"hookEventName":"%s","additionalContext":"%s"}}\n' "$EVENT" "$(printf '%s' "$FALLBACK" | sed 's/"/\\"/g')"
    CHARS=${#FALLBACK}
  fi
fi

# --- Telemetry (machine home: _pm_learn_append). `file` is a sanitised
# basename, never the path. A row means "first source edit" (`channel` says
# whether it was seen before an edit or after a Bash command): it is written for
# resolved sessions and subagents too, with `reminded` saying whether the
# reminder went out. A row without `slice` is a reminder with no push;
# `slice: "unavailable"` is a push the CLI did not answer. `dropped` counts the
# traps and checks the CLI left out as unsafe to show, `edge_reason` says why
# no import edge was derived (`reason` is the solo-declared row's field).
FILE_BASE=$(basename -- "$FILE_PATH" | tr -cd 'a-zA-Z0-9._-' | head -c 60)
TS=$(date -u +"%Y-%m-%dT%H:%M:%SZ")
ROW="{\"timestamp\":\"$TS\",\"type\":\"edit-advisory\",\"source\":\"team-gate\",\"channel\":\"$CHANNEL\",\"file\":\"$FILE_BASE\""
[ -n "$PM_SID" ] && ROW="$ROW,\"session\":\"$PM_SID\""
[ -n "$AGENT_TYPE" ] && ROW="$ROW,\"agent_type\":\"$AGENT_TYPE\""
[ -n "$SLICE" ] && ROW="$ROW,\"slice\":\"$SLICE\""
if [ -n "$HOOK_JSON" ]; then
  _V=$(_meta owner); [ -n "$_V" ] && ROW="$ROW,\"owner\":\"$_V\""
  _V=$(_meta edges); [ -n "$_V" ] && ROW="$ROW,\"edges\":\"$_V\""
  _V=$(_meta traps | tr -cd '0-9'); [ -n "$_V" ] && ROW="$ROW,\"traps\":$_V"
  _V=$(_meta deptraps | tr -cd '0-9'); [ -n "$_V" ] && ROW="$ROW,\"dep_traps\":$_V"
  _V=$(_meta checks | tr -cd '0-9'); [ -n "$_V" ] && ROW="$ROW,\"checks\":$_V"
  _V=$(_meta dropped | tr -cd '0-9'); [ -n "$_V" ] && ROW="$ROW,\"dropped\":$_V"
  _V=$(_meta reason | tr -cd 'a-z-'); [ -n "$_V" ] && ROW="$ROW,\"edge_reason\":\"$_V\""
fi
CHARS=$(printf '%s' "$CHARS" | tr -cd '0-9')
[ -n "$CHARS" ] && ROW="$ROW,\"chars\":$CHARS"
ROW="$ROW,\"reminded\":$REMIND}"
_pm_learn_append team-funnel "$ROW" 2>/dev/null || true

exit 0
