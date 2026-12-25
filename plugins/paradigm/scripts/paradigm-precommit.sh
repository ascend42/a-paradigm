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
# And it hands a command that opens with a viewer word (`cat`, `head`, `tail`,
# `less`, `bat`, `sed -n`) to the team-gate script's view channel, which
# prints the viewed file's brief the way a Read would have.
#
# Contract: always exit 0, no stderr; it never blocks a command and carries no
# permission decision. stdout is empty unless a queued line or a brief is delivered.
# Cost: once the baseline exists it leaves after one file test, before the hook
# monitor: the `cat` that reads stdin is the only process it starts
# (_pm_quick_state). The capture itself is two git calls, once per agent.
# The baseline is saved whatever PARADIGM_LEDGER_PUSH and PARADIGM_LEDGER_PUSH_MAX
# say (9.0.2): the claims check needs it to tell what the run committed.

case "$0" in */*) _PM_DIR=${0%/*} ;; *) _PM_DIR=. ;; esac

INPUT=$(cat 2>/dev/null)
[ -f "$_PM_DIR/paradigm-resolve.sh" ] && . "$_PM_DIR/paradigm-resolve.sh"

# The relay (#relay): lines receipt ingest queued for the coordinator (a
# background agent's blocker, a missing receipt) go out here, once, on the
# main thread's next command. With nothing queued it is one file test.
_PM_PENDING_SAID=false
command -v _pm_pending_deliver >/dev/null 2>&1 && _pm_pending_deliver "$INPUT" PreToolUse 2>/dev/null && _PM_PENDING_SAID=true

# A file viewed through the shell (run 3: `cat`, `sed -n`, `head` before a
# write got no brief). A command that OPENS with a viewer word is handed to the
# team-gate script's view channel, which decides with builtins whether it is
# one viewer and one path inside the project and, if so, prints that file's
# brief under the Read channel's once-per-file claim. Every other command
# costs one `case` here. One hook object per event: not when a relay line was
# just printed.
if [ "$_PM_PENDING_SAID" = "false" ] && [ "${PARADIGM_BRIEF:-}" != "off" ] && [ "${PARADIGM_LEDGER_PUSH:-}" != "off" ] && [ "${PARADIGM_BRIEF_READ:-}" != "off" ]; then
  case "$INPUT" in
    *'"command":"cat '*|*'"command":"head '*|*'"command":"tail '*|*'"command":"less '*|*'"command":"bat '*|*'"command":"sed -n '*)
      for _PM_GATE in "$_PM_DIR/paradigm-team-gate.sh" "$_PM_DIR/claude-code-team-gate.sh"; do
        [ -f "$_PM_GATE" ] || continue
        printf '%s\n' "$INPUT" | sh "$_PM_GATE" view 2>/dev/null
        break
      done
      ;;
  esac
fi

# The baseline is saved at the first shell command of every session and subagent,
# whatever the ledger push decides (9.0.2): the claims check treats a run with no
# baseline as one that made no commits. So nothing below depends on
# PARADIGM_LEDGER_PUSH or PARADIGM_LEDGER_PUSH_MAX; this script prints nothing
# for the push, and the push itself is decided by claude-code-team-gate.sh.
command -v _pm_bash_capture >/dev/null 2>&1 || exit 0

# An existing baseline (the common case) is one builtins test, before any git call.
QUICK=false
if _pm_quick_ids "$INPUT"; then
  QUICK=true
  # The start of this main-thread command (9.0.2, R1, B): its own stamp, which its PostToolUse reads and removes.
  if [ -z "$PM_QAID" ] && _pm_state_quick; then
    PM_QV=""
    _pm_quick_field "$INPUT" tool_use_id
    _pm_bash_stamp "$PM_SS" "${PM_QV:-}"
  fi
  _pm_quick_state bash-baseline && exit 0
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

_pm_bash_files "$AGENT_ID" || exit 0  # no machine home: no baseline
if [ -z "$AGENT_ID" ]; then
  _pm_bash_stamp "$PM_ST/$PM_SID" "$(_pm_json_field "$INPUT" tool_use_id | tr -cd 'A-Za-z0-9_-' | head -c 80)"
fi
_pm_bash_capture "$AGENT_ID" "$CWD" >/dev/null 2>&1

exit 0
