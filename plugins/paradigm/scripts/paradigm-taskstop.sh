#!/bin/sh
# Paradigm Claude Code PostToolUse (TaskStop) — a stopped background agent's mark goes (9.0.2).
# The coordinator stopped a background agent with TaskStop. Such an agent never
# returns, so SubagentStop does not fire for it, and its <agent>.async mark
# (written by the delegation hook at launch) would stand for 30 minutes and keep
# the failed-claim and orchestration checks advisory. This removes that mark.
# tool_input.task_id is the agent id; tool_response.task_type is `local_agent`
# for a background agent. Any other task type is ignored. The id must be one
# safe token before it names a file; a symbolic link is refused.
# Installed by: paradigm hooks install --claude-code
#
# Hook type: PostToolUse (matcher: TaskStop)
# Contract: NEVER fails loudly — always exit 0, no stdout/stderr output.

# Hook self-monitoring (#hook-monitor, fail open): wall time + outcome -> .paradigm/events/hook-timings.jsonl
case "$0" in */*) _PM_DIR=${0%/*} ;; *) _PM_DIR=. ;; esac
[ -f "$_PM_DIR/paradigm-hook-monitor.sh" ] && . "$_PM_DIR/paradigm-hook-monitor.sh" && _pm_begin PostToolUse-TaskStop 5000 2000
[ -f "$_PM_DIR/paradigm-resolve.sh" ] && . "$_PM_DIR/paradigm-resolve.sh"
command -v _pm_project_root >/dev/null 2>&1 || exit 0

INPUT=$(cat 2>/dev/null)
[ -n "$INPUT" ] || exit 0

CWD=$(_pm_slashes "$(_pm_json_field "$INPUT" cwd)")
[ -n "$CWD" ] || CWD=$(pwd)
_pm_project_root "$CWD" || exit 0
_pm_session_id "$INPUT"
[ -n "$PM_SID" ] || exit 0

# Nested fields: _pm_json_field reads top-level keys only.
if command -v jq >/dev/null 2>&1; then
  TASK_ID=$(printf '%s' "$INPUT" | jq -r '.tool_input.task_id // empty' 2>/dev/null)
  TASK_TYPE=$(printf '%s' "$INPUT" | jq -r '.tool_response.task_type // empty' 2>/dev/null)
else
  TASK_ID=$(printf '%s' "$INPUT" | grep -oE '"task_id"[[:space:]]*:[[:space:]]*"[^"\\]*"' 2>/dev/null | head -n 1 | sed -E 's/^"task_id"[[:space:]]*:[[:space:]]*"//; s/"$//' 2>/dev/null)
  TASK_TYPE=$(printf '%s' "$INPUT" | grep -oE '"task_type"[[:space:]]*:[[:space:]]*"[^"\\]*"' 2>/dev/null | head -n 1 | sed -E 's/^"task_type"[[:space:]]*:[[:space:]]*"//; s/"$//' 2>/dev/null)
fi
[ "$TASK_TYPE" = "local_agent" ] || exit 0
case "$TASK_ID" in ''|*[!A-Za-z0-9_-]*) exit 0 ;; esac
[ "${#TASK_ID}" -le 80 ] || exit 0

_pm_state_mk || exit 0
MARK="$PM_ST/$PM_SID/$TASK_ID.async"
[ -L "$MARK" ] && exit 0
rm -f "$MARK" 2>/dev/null

exit 0
