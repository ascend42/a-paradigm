#!/bin/sh
# Paradigm Claude Code PreToolUse (Bash) — baseline for the shell channel of the ledger push
# Before a session's (or a subagent's) FIRST Bash command it records which
# source files are already modified or untracked. The PostToolUse Bash hook
# (paradigm-team-gate.sh) compares against it, so a source file a command
# writes gets its ledger slice, and a file that was dirty before does not.
# paradigm-hooks: bash-baseline v1 (8.5.0)
#
# It keeps the name of the retired pre-commit hook (which rebuilt and staged
# the index on `git commit`; those files are gitignored generated state now)
# because installed settings.json / hooks.json entries call it. It never
# stages anything.
# Installed by: paradigm hooks install --claude-code
#
# Since 9.0 it also hands the coordinator what agents left for it: lines
# queued by receipt ingest in <session>.pending are printed once as
# additionalContext (_pm_pending_deliver, main thread only).
#
# Hook type: PreToolUse (matcher: Bash)
# Contract: always exit 0, no stderr; it never blocks a command and carries no
# permission decision. stdout is empty unless a queued line is delivered.
# Cost: once the baseline exists, or the push is spent, it leaves after one
# file test, before the hook monitor: the `cat` that reads stdin is the only
# process it starts (_pm_quick_state). The capture itself is two git calls, once.
# Off with PARADIGM_LEDGER_PUSH=off or PARADIGM_LEDGER_PUSH_MAX=0.

case "$0" in */*) _PM_DIR=${0%/*} ;; *) _PM_DIR=. ;; esac

INPUT=$(cat 2>/dev/null)
[ -f "$_PM_DIR/paradigm-resolve.sh" ] && . "$_PM_DIR/paradigm-resolve.sh"

# The relay (#relay): lines receipt ingest queued for the coordinator (a
# background agent's blocker, a missing receipt) go out here, once, on the
# main thread's next command. With nothing queued it is one file test.
command -v _pm_pending_deliver >/dev/null 2>&1 && _pm_pending_deliver "$INPUT" PreToolUse 2>/dev/null

[ "$PARADIGM_LEDGER_PUSH" = "off" ] && exit 0
PUSH_MAX=${PARADIGM_LEDGER_PUSH_MAX:-1}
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
