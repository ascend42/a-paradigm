#!/bin/sh
# Paradigm Claude Code SubagentStop — the receipt at the end of an agent's reply (#receipt-ingest)
# Fires when a subagent finishes, foreground or background. For a team agent
# (a `paradigm:*` plugin agent, a project agent in <root>/.claude/agents or a
# user-global one in ~/.claude/agents) it hands the hook input to
# `paradigm internal receipt-ingest`, which reads the RECEIPT block at the end
# of `last_assistant_message` and writes the run row (machine home), the
# note-use and flags rows (user home) and the per-run state the delegation
# hook reads. The transcript file is never read: in auto mode it has no final
# text block.
#
# The same script runs on PreToolUse for `SubagentHandback` (auto mode: the
# report travels in that tool call) and reads `tool_input.message`. There it
# only records: it prints nothing and never denies the call, because a denied
# hand-back loses the report.
#
# No receipt: recorded as `none`. A `paradigm:*` agent, whose definition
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
# recorded as `receipt: unread` from here and the stop goes ahead.
# Installed by: paradigm hooks install --claude-code
#
# Hook type: SubagentStop, and PreToolUse (matcher: SubagentHandback)
# Contract: always exit 0; fail open. stdout is empty or that one JSON line.

case "$0" in */*) _PM_DIR=${0%/*} ;; *) _PM_DIR=. ;; esac

INPUT=$(cat 2>/dev/null)
[ -n "$INPUT" ] || exit 0

[ -f "$_PM_DIR/paradigm-resolve.sh" ] && . "$_PM_DIR/paradigm-resolve.sh" 2>/dev/null
command -v _pm_receipt_ingest >/dev/null 2>&1 || exit 0

# _field <name> — sets _PM_FV to a top-level string field: builtins on compact
# JSON (what Claude Code sends), jq or grep otherwise. The agent's own text is
# a string value, where a quote is written \", so it cannot fake a field.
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
      '{"decision":"block","reason":"'*'"}') printf '%s\n' "$PM_RI_OUT" ;;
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
# The run's state and the coordinator's line go to the machine home (H5).
_PM_STATE_OK=false
_pm_state_mk && _PM_STATE_OK=true
if [ -n "$AGENT_ID" ] && [ "$_PM_STATE_OK" = true ]; then
  { printf 'unread - 0\n' > "$PM_ST/${PM_SID:-nosid}/$AGENT_ID.receipt"; } 2>/dev/null
  # the run is over: it is not a background agent still running
  rm -f "$PM_ST/${PM_SID:-nosid}/$AGENT_ID.async" 2>/dev/null
fi
# The session id goes to this machine-home row and nowhere else.
_SESSION_FIELD=""
[ -n "$PM_SID" ] && _SESSION_FIELD=",\"session\":\"$PM_SID\""
_AGENT_FIELD=""
[ -n "$AGENT_ID" ] && _AGENT_FIELD=",\"agent_id\":\"$AGENT_ID\""
_pm_learn_append agent-runs "$(printf '{"timestamp":"%s","run":"-","agent_type":"%s","event":"hook-fallback","attempt":1,"asked":false,"receipt":{"state":"unread","present":false,"parsed":false,"unparsed":0},"blockers":0,"flags":0%s%s}' "$TS" "$AGENT_TYPE" "$_SESSION_FIELD" "$_AGENT_FIELD")" || true
# A gap only for an agent that was given the form.
case "$AGENT_TYPE" in paradigm:?*) ;; *) exit 0 ;; esac
if [ -n "$PM_SID" ] && [ "$_PM_STATE_OK" = true ]; then
  { printf '%s\n' "$AGENT_TYPE: its receipt could not be read (the ingest did not run). Its claims are unchecked." >> "$PM_ST/$PM_SID/pending"; } 2>/dev/null
fi
exit 0
