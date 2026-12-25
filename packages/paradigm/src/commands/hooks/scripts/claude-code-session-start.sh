#!/bin/sh
# Paradigm Claude Code SessionStart hook — hook-health surfacing (#hook-health-warning)
# Reads the hook timing ring (machine-home hook-timings.jsonl, written by
# paradigm-hook-monitor.sh) and, when a Paradigm hook was killed (start with no
# end older than its timeout, or a recorded SIGTERM) or ran over its budget
# since the last warning, prints ONE line per hook to stdout — SessionStart
# stdout is added to the agent's context. Rate-limited to once per session
# (hook-health-warned in the machine home's hook state). Also trims the ring to its cap, on a
# fresh clone (no generated scan-index.json / navigator.yaml) starts a detached
# `paradigm reindex` rebuild, and prints one line when `paradigm migrate` has
# steps pending for the installed CLI (read from a cache; see _pm_migrate_notice).
# One more line when agents raised blockers or a flag keeps coming up (#relay;
# read from a cache too, see _pm_relay_notice).
#
# Hook type: SessionStart. Contract: always exit 0; fail open.

case "$0" in */*) _PM_DIR=${0%/*} ;; *) _PM_DIR=. ;; esac
[ -f "$_PM_DIR/paradigm-hook-monitor.sh" ] && . "$_PM_DIR/paradigm-hook-monitor.sh" && _pm_begin SessionStart 10000 3000

INPUT=$(cat)

[ -f "$_PM_DIR/paradigm-resolve.sh" ] && . "$_PM_DIR/paradigm-resolve.sh"
if command -v _pm_project_root >/dev/null 2>&1; then
  _pm_project_root "$PWD" || exit 0
  ROOT=$PM_ROOT
  _pm_session_id "$INPUT"
  # Where this project's state lives: the machine home, never the workspace
  # (paradigm-resolve.sh, "Where the state Paradigm trusts lives"). Resolved
  # here once (one CLI call on the first session of a project, none after).
  # With none there is no state: the hooks deliver nothing and hold nothing,
  # and this one line says so. Fixed words only.
  if ! _pm_state_dir "$ROOT"; then
    printf '%s\n' "Paradigm: no machine state folder could be resolved for this project (no home directory, or no paradigm CLI to ask). Briefs, notes and the Stop checks are off in this session. Run: paradigm doctor"
    exit 0
  fi
  # The session's start (mtime): without a ledger the Stop hook judges files
  # changed since then.
  _pm_session_started
else
  ROOT="${CLAUDE_PROJECT_DIR:-$PWD}"
  [ -d "$ROOT/.paradigm" ] || exit 0
fi

# Fresh clone: the generated indexes are gitignored (#session-markers-gitignore),
# so readers that load them from disk (loop-files, workspace-loader, protocol
# health, the lore timeline) find nothing until something rebuilds them. When
# scan-index.json, navigator.yaml or import-edges.json is missing, run
# `paradigm reindex` (the project's own CLI, then PATH; paradigm-resolve.sh)
# FULLY detached: a background child holding this hook's pipes would stall the
# session start. import-edges.json (8.5.0) is the import scan the first-edit
# hook reads and never builds, so a project upgraded from an older version
# gets it here, once.
# The compiled brief index (9.0) is what the Read hook looks briefs up in and
# never builds. It lives in the machine home (<machine home>/brief/index), not
# in the repository: missing there, it is built here the same way.
# A CLI older than 9.0 does not write it, so that one reason asks for a
# reindex at most once per gate window (brief-index-asked in the machine
# home's hook state, 4 h by default), not at every session start.
_PM_REINDEX=false
if [ ! -f "$ROOT/.paradigm/scan-index.json" ] || [ ! -f "$ROOT/.paradigm/navigator.yaml" ] || [ ! -f "$ROOT/.paradigm/import-edges.json" ]; then
  _PM_REINDEX=true
elif command -v _pm_brief_at >/dev/null 2>&1 && ! _pm_brief_at "$ROOT" && command -v _pm_marker_fresh >/dev/null 2>&1 && _pm_hook_file brief-index-asked; then
  if ! _pm_marker_fresh "$PM_HF" && [ ! -L "$PM_HF" ] && _pm_hooks_mk; then
    ( : > "$PM_HF" ) 2>/dev/null
    _PM_REINDEX=true
  fi
fi
if [ "$_PM_REINDEX" = true ]; then
  if command -v _pm_resolve_paradigm >/dev/null 2>&1 && _pm_resolve_paradigm "$ROOT"; then
    ( cd "$ROOT" && $PARADIGM_BIN reindex --quiet ) </dev/null >/dev/null 2>&1 &
  fi
fi

# The brief index holds text the Read hook prints into the model's context as
# it is. It is read from the machine home only, at the folder this machine
# keeps for this project's real path, and only when its header names that
# path (_pm_brief_at, paradigm-resolve.sh). An index that comes with a
# repository (.paradigm/.brief/) is never read, so there is nothing to trust
# or distrust here and no per-session marker.
if [ -n "${PM_SID:-}" ] && command -v _pm_learn_path >/dev/null 2>&1; then
  # The Read hook appends its row through the learn-path cache and never
  # starts the CLI for it when the cache has the line: fill it here.
  _pm_learn_path team-funnel "$ROOT" >/dev/null 2>&1
fi

# Behind the installed CLI (#migrate-state): ONE line, at most 160
# characters, only when `paradigm migrate` has steps pending for this project,
# once per session. The answer is cached per (project, CLI version) in
# .paradigm/.migrate-status, whose first line is
#   <cli version> <pending> <migrated with> <the CLI's package.json>
# so a session start reads two small files with shell builtins and starts no
# process. Only when the cache is missing, or the CLI that wrote it now has
# another version (an upgrade), `paradigm migrate --refresh-status` runs, fully
# detached like the reindex above; the line then shows from the next session.
# The cache is a plain file any process can write and this stdout reaches the
# model, so (Aegis M-A) only a digits-only count and version strings made of
# [0-9A-Za-z.+-] are ever printed.
_pm_migrate_notice() {
  _mc="$ROOT/.paradigm/.migrate-status"
  _mv=""; _mn=""; _mw=""; _mp=""
  [ -f "$_mc" ] && read -r _mv _mn _mw _mp 2>/dev/null < "$_mc"
  _cur=""
  if [ -n "$_mp" ] && [ -f "$_mp" ]; then
    while IFS= read -r _ml || [ -n "$_ml" ]; do
      case "$_ml" in
        *'"version"'*) _cur=${_ml#*\"version\"}; _cur=${_cur#*\"}; _cur=${_cur%%\"*}; break ;;
      esac
    done 2>/dev/null < "$_mp"
  fi
  if [ -z "$_mv" ] || [ -z "$_cur" ] || [ "$_cur" != "$_mv" ]; then
    # Stale or absent: measure once for this CLI version, in the background.
    if command -v _pm_once >/dev/null 2>&1 && _pm_once migrate-refresh \
      && command -v _pm_resolve_paradigm >/dev/null 2>&1 && _pm_resolve_paradigm "$ROOT"; then
      ( cd "$ROOT" && $PARADIGM_BIN migrate --refresh-status ) </dev/null >/dev/null 2>&1 &
    fi
    return 0
  fi
  case "$_mn" in ''|*[!0-9]*) return 0 ;; esac
  case "$_mv" in *[!0-9A-Za-z.+-]*) return 0 ;; esac
  case "$_mw" in ''|*[!0-9A-Za-z.+-]*) return 0 ;; esac
  [ "${#_mv}" -le 40 ] && [ "${#_mw}" -le 40 ] && [ "${#_mn}" -le 6 ] || return 0
  [ "$_mn" -gt 0 ] 2>/dev/null || return 0
  command -v _pm_once >/dev/null 2>&1 && { _pm_once migrate-notice || return 0; }
  _ms=steps; [ "$_mn" -eq 1 ] && _ms=step
  if [ "$_mw" = never ]; then _mlast="has never been migrated"; else _mlast="was last migrated with $_mw"; fi
  printf '%s\n' "Paradigm $_mv is installed; this project $_mlast ($_mn $_ms pending). Run: paradigm migrate --dry-run"
}
_pm_migrate_notice

# The relay (#relay): ONE line, under 200 characters, when agents raised
# blockers in the last 7 days or a flag has been raised 3 or more times across
# 2 or more sessions, and that has not been said at a session start yet.
# Receipt ingest keeps the two counts in the machine home's hook state
# (hooks/relay-status: `<blockers> <keys at the threshold>`), so this reads two
# small files with shell builtins and starts no process. "Not said yet" is the
# counts differing from hooks/relay-noticed, written when the line is printed.
# Neither file is in the workspace: a count a repository ships is not this
# machine's count, and a link there is never written through (N2). This stdout
# reaches the model, so only digits-only counts are ever printed.
_pm_relay_notice() {
  command -v _pm_hook_file >/dev/null 2>&1 && _pm_hook_file relay-status || return 0
  _rc=$PM_HF
  [ -f "$_rc" ] && [ ! -L "$_rc" ] || return 0
  _rb=""; _rk=""; _rx=""
  read -r _rb _rk _rx 2>/dev/null < "$_rc"
  case "$_rb" in ''|*[!0-9]*) return 0 ;; esac
  case "$_rk" in ''|*[!0-9]*) return 0 ;; esac
  [ "${#_rb}" -le 6 ] && [ "${#_rk}" -le 6 ] || return 0
  [ "$_rb" -gt 0 ] || [ "$_rk" -gt 0 ] || return 0
  _rn="${_rc%/*}/relay-noticed"
  [ -L "$_rn" ] && return 0
  _rl=""
  [ -f "$_rn" ] && IFS= read -r _rl 2>/dev/null < "$_rn"
  [ "$_rl" = "$_rb $_rk" ] && return 0
  command -v _pm_once >/dev/null 2>&1 && { _pm_once relay-notice || return 0; }
  { printf '%s %s\n' "$_rb" "$_rk" > "$_rn"; } 2>/dev/null
  printf '%s\n' "Paradigm relay: agents raised $_rb blocker(s) in the last 7 days; $_rk flag(s) have come up 3 or more times. Run: paradigm relay"
}
_pm_relay_notice

# Upkeep (#upkeep): ONE line when proposals about notes wait for a ruling and
# that count has not been said at a session start yet. `paradigm reindex`,
# doctor and `paradigm upkeep` keep the count in the machine home's hook state
# (hooks/upkeep-status, digits only; never the workspace), so this reads two small files with builtins and starts no
# process. It asks nothing and blocks nothing: a person runs `paradigm upkeep`
# when they choose. Only the digits-only count is ever printed.
_pm_upkeep_notice() {
  command -v _pm_hook_file >/dev/null 2>&1 && _pm_hook_file upkeep-status || return 0
  _uc=$PM_HF
  [ -f "$_uc" ] && [ ! -L "$_uc" ] || return 0
  _un=""; _ux=""
  read -r _un _ux 2>/dev/null < "$_uc"
  case "$_un" in ''|*[!0-9]*) return 0 ;; esac
  [ "${#_un}" -le 6 ] && [ "$_un" -gt 0 ] || return 0
  _uf="${_uc%/*}/upkeep-noticed"
  [ -L "$_uf" ] && return 0
  _ul=""
  [ -f "$_uf" ] && IFS= read -r _ul 2>/dev/null < "$_uf"
  [ "$_ul" = "$_un" ] && return 0
  command -v _pm_once >/dev/null 2>&1 && { _pm_once upkeep-notice || return 0; }
  { printf '%s\n' "$_un" > "$_uf"; } 2>/dev/null
  printf '%s\n' "Paradigm upkeep: $_un proposal(s) about agent notes wait for a ruling. Nothing is blocked. A person runs, at a terminal: paradigm upkeep"
}
_pm_upkeep_notice

# The ring lives in the machine home (scoped learning S2, _pm_learn_path).
RING=
command -v _pm_learn_path >/dev/null 2>&1 && RING=$(_pm_learn_path hook-timings "$ROOT" 2>/dev/null)
[ -n "$RING" ] && [ -f "$RING" ] || exit 0
# The once-per-session mark: the machine home's hook state, never the workspace (N2).
command -v _pm_hook_file >/dev/null 2>&1 && _pm_hook_file hook-health-warned && _pm_hooks_mk || exit 0
MARK=$PM_HF
[ -L "$MARK" ] && exit 0

SID=$(printf '%s' "$INPUT" | grep -o '"session_id"[[:space:]]*:[[:space:]]*"[^"]*"' | head -1 | sed 's/.*"\([^"]*\)"$/\1/')
SINCE=0
if [ -f "$MARK" ]; then
  read -r _m_sid _m_ts 2>/dev/null < "$MARK"
  # once per session
  [ -n "$SID" ] && [ "$_m_sid" = "$SID" ] && exit 0
  case "$_m_ts" in ''|*[!0-9]*) ;; *) SINCE=$_m_ts ;; esac
fi

_pm_now 2>/dev/null || _pm_t=$(( $(date +%s) * 1000 ))
NOW=$_pm_t

# The ring is a plain file any process in the project can write, and this hook's
# stdout goes into the NEXT session's context (possibly an unsandboxed one). So
# (Aegis M-A) no ring text reaches stdout except numbers printed with %d and
# hook names from this exact allowlist; a record with any other `hook` value
# is dropped whole. Keep in sync with HOOK_NAMES in doctor/hook-health.ts.
HOOK_ALLOW="SessionStart Stop PreToolUse-Bash PreToolUse-Glob PreToolUse-Write UserPromptSubmit PostToolUse-Write PostToolUse-Skill PostToolUse-Agent PostToolUse-Bash PostToolUse-TaskStop SubagentStop PreToolUse-Handback PreToolUse-Agent SubagentStart"

# One awk pass: per hook, killed and over-budget counts after SINCE, earliest time, total lines.
SUMMARY=$(awk -v now="$NOW" -v since="$SINCE" -v grace=5000 -v allow="$HOOK_ALLOW" '
  BEGIN { na = split(allow, al, " "); for (i = 1; i <= na; i++) OK[al[i]] = 1 }
  function f(k,   r, p) {
    p = "\"" k "\":"
    if (!match($0, p "\"?[^,\"}]*")) return ""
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
    for (h in K) printf "killed\t%s\t%d\t%d\n", h, K[h], FK[h]
    for (h in SL) printf "slow\t%s\t%d\t%d\t%d\n", h, SL[h], FSL[h], BU[h]
    printf "lines\t%d\n", n
  }' "$RING" 2>/dev/null)

_fmt_date() { # epoch ms -> YYYY-MM-DD HH:MM (local)
  _s=$(( $1 / 1000 ))
  date -r "$_s" '+%Y-%m-%d %H:%M' 2>/dev/null || date -d "@$_s" '+%Y-%m-%d %H:%M' 2>/dev/null || echo "$_s"
}

WARNED=false
_TAB=$(printf '\t')
while IFS="$_TAB" read -r kind hook count first budget; do
  # belt and braces (M-A): only allowlisted names and plain digits are ever printed
  case " $HOOK_ALLOW " in *" $hook "*) ;; *) [ "$kind" = lines ] || continue ;; esac
  case "${count:-0}${first:-0}${budget:-0}" in *[!0-9]*) [ "$kind" = lines ] || continue ;; esac
  case "$kind" in
    killed)
      case "$hook" in
        Stop) consequence="enforcement did not run" ;;
        *) consequence="its checks did not run" ;;
      esac
      printf '%s\n' "Paradigm $hook hook timed out $count time(s) since $(_fmt_date "$first"); $consequence. Run \`paradigm doctor\`."
      WARNED=true ;;
    slow)
      printf '%s\n' "Paradigm $hook hook exceeded its $(( budget / 1000 ))s budget $count time(s) since $(_fmt_date "$first"). Run \`paradigm doctor\`."
      WARNED=true ;;
    lines)
      case "${hook:-0}" in *[!0-9]*) continue ;; esac
      [ "${hook:-0}" -gt "${PARADIGM_HOOK_RING_MAX:-500}" ] 2>/dev/null && { _PM_RING_SAVE=$_PM_RING; _PM_RING=$RING; _pm_trim; _PM_RING=$_PM_RING_SAVE; } ;;
  esac
done <<EOF
$SUMMARY
EOF

if [ "$WARNED" = true ]; then
  { printf '%s %s\n' "${SID:-unknown}" "$NOW" > "$MARK"; } 2>/dev/null
fi
exit 0
