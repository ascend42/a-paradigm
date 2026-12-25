#!/bin/sh
# Paradigm Claude Code PostToolUse — Agent delegation credit (!delegation-recorded)
# Fires after the host `Agent` (formerly `Task`) tool runs. Since 9.0 a
# delegation to a team agent — a `paradigm:*` plugin agent, a project agent in
# <root>/.claude/agents, or a user-global agent in ~/.claude/agents (by file
# name <type>.md or `name:` frontmatter) — is credited on the agent's real
# reply, never on a launch acknowledgement, and only when the run did
# something (at least one tool call: a question answered from context is not a
# delegation; the row then says `reason: no-work`). A `paradigm:*` agent (its
# definition carries the receipt form) needs a RECEIPT parsed from that reply
# (#receipt-ingest); any other team agent needs a non-empty reply with no
# blocker line, and is never asked for a receipt. While the session has an
# unresolved blocker from a `paradigm:*` agent (<session>.blockers), a return
# with no receipt credits nothing (`reason: open-blocker`): only a worked,
# receipted delegation writes the marker then.
#   - foreground: the SubagentStop hook (paradigm-subagent-stop.sh) has already
#     ingested the reply and left <agent_id>.receipt in the session's
#     machine-home folder; this hook reads it. `parsed` with no blocker credits.
#   - no such file (a host that delivers no SubagentStop, or that hook is not
#     installed): the reply in tool_response is handed to
#     `paradigm internal receipt-ingest --event post-agent` here. Still no
#     parsed receipt: the row says `uncredited-no-receipt`.
#   - background: tool_response is the launch acknowledgement
#     (`status: async_launched`), which is not a reply. Nothing is credited
#     here; a <session>.<agent_id>.async mark tells the ingest to write the
#     credited row when the agent stops.
# The credit is the orchestration gate's marker (TD-2026-10-28-956):
#   - with a session id: `orchestrated` in the session's machine-home folder,
#     which lasts for that session only;
#   - without one: <root>/.paradigm/.orchestrated (the JSON payload shape of
#     creditDelegation in packages/paradigm-mcp/src/utils/receipt.ts,
#     source "delegation"), honoured by age
#     (PARADIGM_GATE_TTL_HOURS, default 4h).
# The Stop hook (Check 13) and the team gate read both, at the
# project root (paradigm-resolve.sh). Every delegation, credited or not, is
# appended to the machine-home team-funnel.jsonl (_pm_learn_append) with a
# `receipt` field (parsed | none | uncredited-no-receipt | launched) and, for a
# return a rule held, a `reason` (no-work | open-blocker), for Loid's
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
case "$0" in */*) _PM_DIR=${0%/*} ;; *) _PM_DIR=. ;; esac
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
      elif ($r | type) == "string" then (($r | gsub("^\\s+|\\s+$"; "")) | length > 0 | tostring)
      elif ($r | type) == "array" or ($r | type) == "object" then (($r | length) > 0 | tostring)
      else "true" end' 2>/dev/null)
else
  # (stderr muted: a missing or odd grep/sed must not leak output — fail open)
  exec 3>&2 2>/dev/null
  CWD=$(printf '%s' "$INPUT" | grep -oE '"cwd"[[:space:]]*:[[:space:]]*"([^"\\]|\\.)*"' | head -n 1 | sed -E 's/^"cwd"[[:space:]]*:[[:space:]]*"//; s/"$//')
  SUBAGENT=$(printf '%s' "$INPUT" | grep -oE '"subagent_type"[[:space:]]*:[[:space:]]*"([^"\\]|\\.)*"' | head -n 1 | sed -E 's/^"subagent_type"[[:space:]]*:[[:space:]]*"//; s/"$//')
  # A reply is a JSON string, where a quote is written \", so its text cannot fake these keys.
  STATUS=""
  printf '%s' "$INPUT" | grep -q '"status"[[:space:]]*:[[:space:]]*"async_launched"' && STATUS=async_launched
  AGENT_ID=$(printf '%s' "$INPUT" | grep -oE '"agentId"[[:space:]]*:[[:space:]]*"[A-Za-z0-9_-]*"' | head -n 1 | sed -E 's/^"agentId"[[:space:]]*:[[:space:]]*"//; s/"$//')
  HAS_RESPONSE=false
  if printf '%s' "$INPUT" | grep -q '"tool_response"[[:space:]]*:'; then
    if ! printf '%s' "$INPUT" | grep -q '"tool_response"[[:space:]]*:[[:space:]]*\(null\|""\|{[[:space:]]*}\|\[[[:space:]]*\]\)'; then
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

# A Paradigm-owned agent (`paradigm:*`, the ones whose definition carries the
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
    # The mark of a background agent still running, in the machine home
    # (paradigm-resolve.sh, "The state that judges agents"). Not written when
    # the agent's stop was already ingested (a fast agent): nothing would
    # remove it, and the Stop hook only advises while one is left.
    if [ -n "$AGENT_ID" ] && ! _pm_receipt_state "$AGENT_ID" && _pm_state_mk; then
      ( : > "$PM_ST/${PM_SID:-nosid}/$AGENT_ID.async" ) 2>/dev/null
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
# Both are in the machine home, never in the workspace (H5).
if [ "$CREDITED" = "true" ] && _pm_state_mk; then
  if [ -n "$PM_SID" ]; then
    printf '{"timestamp":"%s","type":"orchestrated","verdicts":1,"source":"delegation","subagent":"%s","session":"%s"}\n' "$TS" "$SUBAGENT" "$PM_SID" 2>/dev/null > "$PM_ST/$PM_SID/orchestrated" || true
  else
    printf '{"timestamp":"%s","type":"orchestrated","verdicts":1,"source":"delegation","subagent":"%s"}\n' "$TS" "$SUBAGENT" 2>/dev/null > "$PM_ST/orchestrated" || true
  fi
fi

# `session` joins this row to the session's first-edit row (team-gate). It is
# written to the machine-home log only.
_SESSION_FIELD=""
[ -n "$PM_SID" ] && _SESSION_FIELD=",\"session\":\"$PM_SID\""
_RECEIPT_FIELD=""
[ -n "$RECEIPT" ] && _RECEIPT_FIELD=",\"receipt\":\"$RECEIPT\""
# Why a team agent's return was not credited, when a rule says so (a fixed word).
_REASON_FIELD=""
[ "$CREDITED" = "false" ] && case "$REASON" in no-work|open-blocker|claim-failed|brief-wrong) _REASON_FIELD=",\"reason\":\"$REASON\"" ;; esac
_pm_learn_append team-funnel "$(printf '{"timestamp":"%s","type":"delegation","source":"delegation-hook","subagent":"%s","credited":%s%s%s%s}' "$TS" "$SUBAGENT" "$CREDITED" "$_RECEIPT_FIELD" "$_REASON_FIELD" "$_SESSION_FIELD")" || true

# What the ingest queued for the coordinator (a blocker, a missing receipt):
# this is the hook whose additionalContext reaches it.
_pm_pending_deliver "$INPUT" PostToolUse 2>/dev/null

exit 0
