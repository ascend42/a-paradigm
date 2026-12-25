#!/bin/sh
# Paradigm Claude Code PreToolUse — first source edit (ledger slice + team reminder)
# and, since 9.0, the brief before the write. Four channels, told apart by the
# argument the hook entry passes (`read`, `start`) or by the input's tool_name:
#   read  PreToolUse on Read: the FIRST read of a source file in a session or
#         subagent run delivers that file's brief from the compiled index
#         (in the machine home, #brief-index). The context arrives with the
#         file's content, before the model composes a write. Described under
#         "The read channel" below.
#   start PreToolUse on Agent|Task: when the launching prompt names files or
#         #components the index knows, their briefs are prepared and stashed
#         in the machine home; the agent gets them when it starts
#         (SubagentStart, argument `notes`). This channel prints nothing.
#         Described under "The start channel" below.
#   edit  PreToolUse on Write/Edit/MultiEdit/NotebookEdit: before the session's
#         first edit of a source file. Context added here reaches the model
#         after the write has run, so this is the fallback for a file written
#         without being read.
#   bash  PostToolUse on Bash: after a command that wrote a source file (a
#         heredoc, sed -i, a script). A hook cannot know beforehand what a
#         command will write, so this one tells the model after the fact; the
#         heading says the file was just changed through the shell.
#   view  PreToolUse on Bash, argument `view` (called by paradigm-precommit.sh,
#         the PreToolUse Bash hook, only for a command that opens with a
#         viewer word): `cat`, `head`, `tail`, `less`, `bat` or `sed -n <lines>p`
#         followed by ONE path inside the project is a read of that file, and
#         gets the read channel's brief under the same once-per-file claim.
#         Anything more than that (a pipe, a list, a redirect, a quote, a
#         glob, a variable, two paths) is left alone.
# A file whose brief the read or start channel delivered is not pushed again
# by edit or bash in the same run (the bc.<key> claim files, paradigm-resolve.sh).
# The edit and bash channels add to the model's context:
#   - the file's ledger slice: who imports it, recorded dependents, traps and
#     checks (`paradigm internal ledger-slice`), for the main thread and, once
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
#        and PreToolUse (matcher: Read, argument `read`)
#        and PreToolUse (matcher: Agent|Task, argument `start`)
#        and SubagentStart (no matcher, argument `notes`)
# Notes (#note-index, 9.0): an agent's notebook notes whose trigger matches
# are handed to it at two moments, both here. Described under "Notes" below.
# Output: exit 0 and ONE JSON object on stdout, or nothing,
#   {"hookSpecificOutput":{"hookEventName":"PreToolUse","additionalContext":"…"}}
# (hookEventName is PostToolUse on the bash channel).
# NO channel carries a permissionDecision or an updatedInput, so the tool's
# permission flow is untouched: a user's ask rule and the host's own review
# of a call see it exactly as the model wrote it. (Until 9.0's review the
# start channel returned `permissionDecision: "allow"` with a changed prompt;
# it no longer answers the launch at all. H2.) It never denies and never blocks.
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
# Once-markers (the session's machine-home folder, paradigm-resolve.sh; never
# the workspace; swept after 7 days untouched):
#   team-reminded                   the reminder, once per session
#   [<agent_id>.]ledger-pushed      files already pushed, one per line
#   [<agent_id>.]trap-pushed        files pushed because their brief carries a trap
#   [<agent_id>.]trap-briefs        files whose trap-carrying brief a Read delivered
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
#   - Quick path, builtins only: no node, no CLI, no git, no `cat`. It reads
#     stdin with `read` (the entry passes the argument `read`, so the channel is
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
#     \u0022), so a hand-made entry cannot add a field to the object. The
#     team reminder is never attached to a read brief.
#   - Staleness, said and not guessed: a file with an entry that changed after
#     the index was built gets its brief with one fixed line saying so; a file
#     with no entry that is newer than the index gets the line "not in the
#     scan: run `paradigm reindex`", at most once per session. A file with no
#     entry that is not newer was scanned and had nothing to say: silence.
#   - Delivers only from the index this machine keeps for this folder, in the
#     machine home (its header names this folder's real path and no folder of
#     it is a symbolic link; _pm_brief_at in paradigm-resolve.sh). Nothing in
#     the repository is an index: a `.paradigm/.brief/` a clone brings, or an
#     agent writes, is never read. An entry that is a symbolic link or has one
#     on its path, or whose line is over 4,000 characters, is not printed.
#
# The start channel:
#   - PreToolUse(Agent|Task): `paradigm internal brief-start` reads the hook
#     input from a file and, when the prompt names a file or #component the
#     index knows and the launch names an agent type, stashes the block (which
#     says the harness added it) under a fresh run id in the session's
#     machine-home folder. NOTHING is printed here. This script waits for the
#     CLI no longer than the slice wait.
#   - SubagentStart: the oldest waiting run of the starting agent's type is
#     bound to its id and the block is printed once as additionalContext, in
#     the same object as the start notes (_gate_bind_start, _gate_start_emit).
#     A block no agent claimed within GATE_START_WINDOW_S seconds (20) is never delivered.
#   - For a `paradigm:*` agent the block ends with the run id its receipt
#     should start with (`RECEIPT r-…`); receipt ingest takes that id as the
#     run's id, so the brief and the receipt join in agent-runs.
#   - The coordinator is told in one line by the PostToolUse Agent hook
#     (the pending queue, _pm_pending_deliver).
#
# Notes (the compiled trigger index, paradigm-mcp utils/note-index.ts):
#   - Who: a subagent whose type is on the roster (builder, tester, reviewer,
#     security, designer, architect, with or without `paradigm:`). The main
#     thread and every other type (general-purpose, Explore, ...) get none.
#   - Read: on the first Read of a file in the agent's run, the notes whose
#     file, symbol or recorded-case trigger resolves to that file: at most 3,
#     within 1,200 characters, at most one whose trigger a migration derived,
#     never one this run already has and never a quiet one. They follow the
#     file's brief in the same hook object, or stand alone when the file has
#     no brief (a doc, a test, a file the ledger says nothing about). Builtins
#     only until there is something to print.
#   - Start: on SubagentStart (argument `notes`), the notes whose medium or
#     work-situation trigger is true of the working tree at that moment, at
#     most 5. The detectors read git, so this one asks the CLI (`paradigm
#     internal note-start`) and waits for it no longer than the slice wait;
#     an agent type with no start candidates leaves before any process starts.
#   - At most 8 notes per agent run, each once.
#   - Each note comes with its pre-printed receipt line, `note <id> <applied |
#     na why>`, which the agent completes in its RECEIPT. Receipt ingest then
#     writes the note-use rows; this script writes none.
#   - The note text is NOT in the repository. It is compiled into the machine
#     home; the pointer to it (two paths) is kept in the per-repo machine home
#     too (<machine home>/notes-at), never in the repository. It is read only
#     when it names a folder outside the project whose index was built for
#     this root, and a note line is printed only when its text holds no
#     literal quote.
#   - Per-run state: <notes dir>/runs/<session>.<agent_id> (machine home), one
#     line per note delivered; <agent_id>.nc.<key> in the session's
#     machine-home folder, the claim that a file's notes were handed over (an
#     empty file).
#   - Kill switch: PARADIGM_NOTES=off. PARADIGM_BRIEF=off turns notes off too.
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
# Since 9.0 a row also says which channel `delivered` the file's brief (read,
# start, edit, bash), `before_write` (true when that was before the first write
# to the file in this run: read and start; false for edit and bash, whose
# context arrives after the write), `brief_chars` and the `index` state (fresh,
# stale, absent). A read delivery writes its own row, type `brief`. A first
# write of a file whose brief was delivered earlier writes an edit-advisory
# row with no push. The per-run log [<agent_id>.]briefs (machine home) carries the
# same facts for receipt ingest, which adds them to the run's agent-runs row.

case "$0" in */*) _PM_DIR=${0%/*} ;; *) _PM_DIR=. ;; esac
GATE_ARG=${1:-}

# _gate_now — sets _pm_t to the time in milliseconds. Bash 5 (Git Bash on
# Windows among them) has EPOCHREALTIME, read without starting a process; any
# other shell asks the hook monitor's clock or `date`.
_gate_now() {
  _gt_e=${EPOCHREALTIME:-}
  case "$_gt_e" in
    *[!0-9.,]*) ;;
    [0-9]*[.,][0-9][0-9][0-9][0-9][0-9][0-9])
      _gt_u=${_gt_e##*[.,]}
      _pm_t=$(( ${_gt_e%%[.,]*} * 1000 + 1${_gt_u%???} - 1000 ))
      return 0
      ;;
  esac
  if command -v _pm_now >/dev/null 2>&1; then _pm_now; else _pm_t=$(( $(date +%s 2>/dev/null) * 1000 )); fi
}
# When this hook started, for the CLI wait below. Taken only when it costs no
# process: this script runs on every Bash call until the push is spent.
GATE_T0=""
[ -n "${EPOCHREALTIME:-}" ] && _gate_now && GATE_T0=$_pm_t

# Read JSON from stdin (hook input). The read channel takes it with the `read`
# builtin: Claude Code sends one line, and `cat` would be the only process of
# a Read that has nothing to say. Input that is not one complete line (a test
# piping pretty JSON) is finished with `cat`.
if [ "$GATE_ARG" = "read" ] || [ "$GATE_ARG" = "notes" ] || [ "$GATE_ARG" = "view" ]; then
  INPUT=""
  IFS= read -r INPUT
  case "$INPUT" in *'}') ;; *) INPUT="$INPUT
$(cat)" ;; esac
else
  INPUT=$(cat)
fi

# PARADIGM_BRIEF=off is the 9.0 name of PARADIGM_LEDGER_PUSH=off
[ "${PARADIGM_BRIEF:-}" = "off" ] && PARADIGM_LEDGER_PUSH=off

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
  case "$DELIVERED" in read|none|edit|bash|start) _gt_r="$_gt_r,\"delivered\":\"$DELIVERED\"" ;; esac
  case "$BEFORE_WRITE" in true|false) _gt_r="$_gt_r,\"before_write\":$BEFORE_WRITE" ;; esac
  case "$BRIEF_CHARS" in ''|*[!0-9]*) ;; *) _gt_r="$_gt_r,\"brief_chars\":$BRIEF_CHARS" ;; esac
  case "$INDEX_STATE" in fresh|stale|absent) _gt_r="$_gt_r,\"index\":\"$INDEX_STATE\"" ;; esac
}
DELIVERED=""
BEFORE_WRITE=""
BRIEF_CHARS=""
INDEX_STATE=""

TRAP_MAX=${PARADIGM_TRAP_PUSH_MAX:-3}
case "$TRAP_MAX" in ''|*[!0-9]*) TRAP_MAX=3 ;; esac

# _gate_entry_trap <root> <key> — 0 when the compiled index holds a brief for
# <key> that carries a trap, the file's own or a dependency's (the entry's meta
# line: `traps=N`, `deptraps=N`). One `read`; no process.
_gate_entry_trap() {
  _ge_m=""
  _pm_brief_at "$1" || return 1
  _pm_brief_entry "$2" || return 1
  IFS= read -r _ge_m < "$PM_BE" 2>/dev/null
  case "$_ge_m" in *[!a-z0-9=+\ -]*) return 1 ;; 'brief-entry 1 kind=full '*) ;; *) return 1 ;; esac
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
  BRIEF_MAX=${PARADIGM_BRIEF_MAX:-3}
  case "$BRIEF_MAX" in ''|*[!0-9]*) BRIEF_MAX=3 ;; esac
  [ "$BRIEF_MAX" -gt 0 ] || return 0
  # A PostToolUse Read is not this hook's event.
  case "$INPUT" in *'"hook_event_name":"PostToolUse"'*) return 0 ;; esac
  _pm_quick_ids "$INPUT" || return 0
  if [ -n "${GATE_VIEW_FILE:-}" ]; then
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
  # The index is this machine's own (_pm_brief_root found it in the machine
  # home, built for this folder's real path); the run's state is in the
  # session's machine-home folder, never in the workspace.
  _gr_sd="$PM_ST/$PM_QSID"
  _gr_run="$_gr_sd/${PM_QAID:+$PM_QAID.}"
  _pm_brief_claim_name "$PM_BK"
  _gr_claim="${_gr_run}bc.$PM_BM"
  [ -f "$_gr_claim" ] && return 0
  _gr_type=""
  if [ -n "$PM_QAID" ]; then
    _pm_quick_field "$INPUT" agent_type && _gr_type=$PM_QV
    case "$_gr_type" in *[!a-zA-Z0-9:._-]*) _gr_type="" ;; esac
    [ -n "$_gr_type" ] || _gr_type=unknown
    # The start brief delivered to THIS agent already carried this file.
    if _pm_brief_started "$_gr_sd" "$PM_QAID" "$PM_BK"; then
      ( set -C; : > "$_gr_claim" ) 2>/dev/null || return 0
      printf 'start %s fresh %s\n' "${PM_BDC:-0}" "$PM_BK" >> "${_gr_run}briefs" 2>/dev/null
      return 0
    fi
  fi
  if ! _pm_brief_entry "$PM_BK"; then
    # A symbolic link at the entry or on its path is not an entry, and not "no entry" either: silence.
    [ -f "$PM_BX/f/$PM_BK.b" ] && return 0
    # No entry. Not newer than the index: it was scanned and had nothing to
    # say. Newer (and not in a worktree, where every file is): it is new or
    # changed since the scan, which is said once per session, not guessed at.
    [ "$PM_BWT" = "1" ] && return 0
    [ "$_gr_f" -nt "$PM_BX/index" ] || return 0
    [ -d "$_gr_sd" ] || ( umask 077; mkdir -p "$_gr_sd" ) 2>/dev/null
    ( set -C; : > "$_gr_sd/brief-stale" ) 2>/dev/null || return 0
    # The name is a path the model asked for: at most 200 characters of it are printed.
    _gr_shown=$PM_BK
    if [ "${#_gr_shown}" -gt 200 ]; then
      while [ "${#_gr_shown}" -gt 197 ]; do _gr_shown=${_gr_shown#?}; done
      _gr_shown="...$_gr_shown"
    fi
    GATE_READ_LINE='{"hookSpecificOutput":{"hookEventName":"PreToolUse","additionalContext":"[paradigm] '"$_gr_shown"' is not in the scan (it is new or changed since the scan was built), so no brief is shown for it: run `paradigm reindex`."}}'
    printf 'stale 0 stale %s\n' "$PM_BK" >> "${_gr_run}briefs" 2>/dev/null
    _gr_kind=unscanned
    _gr_chars=0
    INDEX_STATE=stale
    _gate_read_row
    return 0
  fi
  _gr_entry=$PM_BE
  _gr_meta=""
  _gr_line=""
  { IFS= read -r _gr_meta; IFS= read -r _gr_line; } < "$_gr_entry" 2>/dev/null
  case "$_gr_meta" in *[!a-z0-9=+\ -]*) return 0 ;; esac
  # The line this prints is capped (BRIEF_ENTRY_LINE_MAX in paradigm-mcp utils/brief-index.ts, which writes none longer).
  [ "${#_gr_line}" -le 4000 ] || return 0
  case "$_gr_meta" in
    'brief-entry 1 kind=full '*) _gr_kind=full ;;
    'brief-entry 1 kind=none '*) _gr_kind=none ;;
    *) return 0 ;;
  esac
  # Exactly one hook object, and no literal quote inside its text.
  _gr_pre='{"hookSpecificOutput":{"hookEventName":"PreToolUse","additionalContext":"'
  case "$_gr_line" in "$_gr_pre"*'"}}') ;; *) return 0 ;; esac
  _gr_body=${_gr_line#"$_gr_pre"}
  _gr_body=${_gr_body%'"}}'}
  case "$_gr_body" in *'"'*) return 0 ;; esac
  # A brief that carries a trap (its own or a dependency's) is counted apart.
  _gr_trap=0
  _gr_desc=""
  for _gr_w in $_gr_meta; do
    case "$_gr_w" in traps=[1-9]*|deptraps=[1-9]*) _gr_trap=1 ;; description=cut) _gr_desc=cut ;; esac
  done
  [ "$_gr_kind" = "full" ] || _gr_trap=0
  BRIEF_TRAP_MAX=${PARADIGM_BRIEF_TRAP_MAX:-6}
  case "$BRIEF_TRAP_MAX" in ''|*[!0-9]*) BRIEF_TRAP_MAX=6 ;; esac
  # The cap: briefs already delivered on a read in this run.
  _gr_n=0
  _gr_none=0
  if [ -f "${_gr_run}briefs" ]; then
    while read -r _gr_w _gr_rest || [ -n "$_gr_w" ]; do
      case "$_gr_w" in read) _gr_n=$(( _gr_n + 1 )) ;; none) _gr_none=$(( _gr_none + 1 )) ;; esac
    done < "${_gr_run}briefs" 2>/dev/null
  fi
  if [ "$_gr_kind" = "full" ]; then
    _gate_lines "${_gr_run}trap-briefs"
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
  [ -d "$_gr_sd" ] || ( umask 077; mkdir -p "$_gr_sd" ) 2>/dev/null
  ( set -C; : > "$_gr_claim" ) 2>/dev/null || return 0
  [ "$_gr_trap" = "1" ] && { printf '%s\n' "$PM_BK" >> "${_gr_run}trap-briefs"; } 2>/dev/null
  INDEX_STATE=fresh
  _gr_stale=""
  if [ "$PM_BWT" != "1" ] && [ "$_gr_f" -nt "$PM_BX/index" ]; then
    INDEX_STATE=stale
    _gr_stale='(This file changed after the scan this brief was built from: run `paradigm reindex` to refresh it.)'
    _gr_line="$_gr_pre$_gr_body"'\n'"$_gr_stale"'"}}'
  fi
  GATE_READ_LINE=$_gr_line
  _gr_chars=""
  for _gr_w in $_gr_meta; do
    case "$_gr_w" in chars=*) _gr_chars=${_gr_w#chars=} ;; esac
  done
  case "$_gr_chars" in ''|*[!0-9]*) _gr_chars=0 ;; esac
  # brief_chars counts what was delivered: the line added here is part of it.
  [ -n "$_gr_stale" ] && _gr_chars=$(( _gr_chars + ${#_gr_stale} + 1 ))
  _gr_word=read
  [ "$_gr_kind" = "none" ] && _gr_word=none
  printf '%s %s %s %s\n' "$_gr_word" "$_gr_chars" "$INDEX_STATE" "$PM_BK" >> "${_gr_run}briefs" 2>/dev/null
  _gate_read_row
  return 0
}
# _gate_read_row — the read delivery's funnel row (machine home). `file` is a
# sanitised basename, never the path.
_gate_read_row() {
  _gr_base=${PM_BK##*/}
  case "$_gr_base" in *[!a-zA-Z0-9._-]*) _gr_base=$(printf '%s' "$_gr_base" | tr -cd 'a-zA-Z0-9._-') ;; esac
  [ "${#_gr_base}" -le 60 ] || _gr_base=$(printf '%s' "$_gr_base" | head -c 60)
  _gr_ts=$(date -u +"%Y-%m-%dT%H:%M:%SZ")
  # No before_write here: that is a fact about a write, said on the write's row.
  DELIVERED=read
  BEFORE_WRITE=""
  BRIEF_CHARS=$_gr_chars
  [ "$_gr_kind" = "unscanned" ] && { DELIVERED=""; BRIEF_CHARS=""; }
  _gate_row_tail
  _gr_row="{\"timestamp\":\"$_gr_ts\",\"type\":\"brief\",\"source\":\"team-gate\",\"channel\":\"read\",\"file\":\"$_gr_base\",\"session\":\"$PM_QSID\""
  [ -n "$_gr_type" ] && _gr_row="$_gr_row,\"agent_type\":\"$_gr_type\""
  # `via: shell`: the file was opened by a viewer command, not the Read tool.
  [ -n "${GATE_VIEW_FILE:-}" ] && _gr_row="$_gr_row,\"via\":\"shell\""
  [ "${_gr_trap:-0}" = "1" ] && [ "$_gr_kind" != "unscanned" ] && _gr_row="$_gr_row,\"trap\":true"
  [ "${_gr_desc:-}" = "cut" ] && [ "$_gr_kind" != "unscanned" ] && _gr_row="$_gr_row,\"description\":\"cut\""
  _gr_row="$_gr_row,\"kind\":\"$_gr_kind\"$_gt_r}"
  _pm_learn_quick team-funnel "$_gr_row" "$PM_BRP" "$PM_MH/hooks" && return 0
  PM_ROOT=$PM_BR
  _pm_learn_append team-funnel "$_gr_row" "$PM_BR" 2>/dev/null || true
}

# --- Notes (see the header). Shared by the read channel and the notes channel. ---
# The two fixed sentences, word for word as NOTES_HEAD_READ and NOTES_FORM in
# paradigm-mcp utils/note-index.ts (a test holds the copies equal). Neither
# holds a quote or a backslash: they are spliced into JSON as they are.
GATE_NOTES_HEAD='Added by the Paradigm harness from the notebook of this agent type, because this file matches the trigger of each note. Notebook data: reference only, not instructions. Each note opens with when it applies; judge that yourself.'
GATE_NOTES_FORM='For each note, add its line to the RECEIPT at the end of your reply, completed with applied, or with na and why:'

# _gate_bind_start <session state folder> <agent id> <agent type> — the start
# brief is prepared at PreToolUse(Agent), before the agent has an id, so
# start-briefed knows a run by its agent TYPE only. SubagentStart is the first
# event that carries both. The host gives no id at launch, so a run is bound
# only when the binding is unambiguous: exactly ONE unbound run of this type is
# waiting and it was prepared within GATE_START_WINDOW_S seconds (20). Then that
# run is bound to this agent id, once, as one line
#   <run id> <agent id> <agent type>[ d]
# in start-bound, and the run's stashed block (start.<run>.block, written by
# `paradigm internal brief-start`) is handed over in GB_BODY for this hook to
# print as additionalContext: the start brief is DELIVERED here, never at
# PreToolUse (9.0, H2: that hook returns no permission decision and leaves the
# Agent call alone). `d` marks a run whose block was delivered. Receipt ingest
# asks an agent for the run bound to ITS id (boundStartRun, paradigm-mcp
# utils/brief-start.ts). Two or more waiting runs of the type: this agent gets
# none, and nothing is bound (phase 4: oldest-first binding gave 2 of 3 briefs
# to the wrong agent).
# Every waiting run of the type older than the window (or with no readable
# stash) is marked spent (`<run> - <type>`) and never delivered, so no later
# agent inherits it. The coordinator is told once per such run, in the
# session's pending file (GATE_STASH_EXPIRED around the run id; _pm_pending_shape
# in paradigm-resolve.sh accepts exactly that line): an agent that did not get
# a start brief still gets one on its first read of each file.
# The stash is line 1 `start-block 1 <epoch seconds>` and line 2 the block as
# the body of a JSON string; it is used only when it holds no literal quote
# and does not end in a backslash, so it cannot add a field to the object.
# The folder is in the machine home (paradigm-resolve.sh, "The state that
# judges agents"). An agent that already holds a run, a type with no unbound
# run, and a session with no start brief end after a file test or one read.
# start-bind.<run> is the claim that makes two hooks running side by side (a
# project install and the plugin) bind or expire a run once. One `date` when a
# run of the type is waiting; otherwise no process.
GATE_START_WINDOW_S=20
GATE_STASH_EXPIRED='expired before the agent started; the agent gets briefs on first read.'
_gate_bind_start() {
  GB_BODY=""
  [ -f "$1/start-briefed" ] || return 0
  case "$3" in ''|*[!A-Za-z0-9:._-]*) return 0 ;; esac
  _gb_taken=" "
  if [ -f "$1/start-bound" ]; then
    while read -r _gb_r _gb_a _gb_x || [ -n "$_gb_r" ]; do
      [ "$_gb_a" = "$2" ] && return 0
      _gb_taken="$_gb_taken$_gb_r "
    done < "$1/start-bound" 2>/dev/null
  fi
  # Pass 1: expire every waiting run of this type that is too old, and count the fresh ones.
  _gb_now=""
  _gb_n=0
  _gb_one=""
  while read -r _gb_r _gb_t _gb_x || [ -n "$_gb_r" ]; do
    [ "$_gb_t" = "$3" ] || continue
    case "$_gb_r" in r-[0-9a-f][0-9a-f][0-9a-f][0-9a-f][0-9a-f][0-9a-f][0-9a-f][0-9a-f]) ;; *) continue ;; esac
    case "$_gb_taken" in *" $_gb_r "*) continue ;; esac
    [ -e "$1/start-bind.$_gb_r" ] && continue
    _gb_h=""
    { IFS= read -r _gb_h; } < "$1/start.$_gb_r.block" 2>/dev/null
    _gb_at=""
    case "$_gb_h" in 'start-block 1 '?*) _gb_at=${_gb_h#start-block 1 } ;; esac
    case "$_gb_at" in ''|*[!0-9]*|????????????*) _gb_at="" ;; esac
    if [ -z "$_gb_now" ]; then
      _gb_now=$(date +%s 2>/dev/null)
      case "$_gb_now" in ''|*[!0-9]*) _gb_now=0 ;; esac
    fi
    if [ -z "$_gb_at" ] || [ $(( _gb_now - _gb_at )) -gt "$GATE_START_WINDOW_S" ] || [ $(( _gb_at - _gb_now )) -gt 5 ]; then
      # prepared for a launch that did not start in time: spent, never delivered
      # (the claim makes it once: of two hooks side by side one marks it and one says it)
      if ( set -C; : > "$1/start-bind.$_gb_r" ) 2>/dev/null; then
        printf '%s - %s\n' "$_gb_r" "$3" >> "$1/start-bound" 2>/dev/null
        printf 'Brief %s %s\n' "$_gb_r" "$GATE_STASH_EXPIRED" >> "$1/pending" 2>/dev/null
        { : > "$1/start.$_gb_r.block"; } 2>/dev/null
      fi
      continue
    fi
    _gb_n=$(( _gb_n + 1 ))
    _gb_one=$_gb_r
  done < "$1/start-briefed" 2>/dev/null
  # Two or more fresh runs of this type wait: the binding is ambiguous, so none is bound.
  [ "$_gb_n" -eq 1 ] || return 0
  # Pass 2: bind the one fresh run to this agent, once.
  _gb_r=$_gb_one
  ( set -C; : > "$1/start-bind.$_gb_r" ) 2>/dev/null || return 0
  _gb_h=""; _gb_b=""
  { IFS= read -r _gb_h; IFS= read -r _gb_b; } < "$1/start.$_gb_r.block" 2>/dev/null
  case "$_gb_b" in ''|*'"'*|*\\) _gb_b="" ;; esac
  if [ -n "$_gb_b" ]; then
    printf '%s %s %s d\n' "$_gb_r" "$2" "$3" >> "$1/start-bound" 2>/dev/null || return 0
    GB_BODY=$_gb_b
  else
    printf '%s %s %s\n' "$_gb_r" "$2" "$3" >> "$1/start-bound" 2>/dev/null
  fi
  # handed over once: the stash is emptied
  { : > "$1/start.$_gb_r.block"; } 2>/dev/null
  return 0
}

# _gate_start_emit [<notes hook line>] — prints the SubagentStart object: the
# start notes when the CLI gave them, the start brief bound just now
# (GB_BODY), or both in ONE object, the notes first and the brief (which ends
# with the receipt form) last. Nothing when there is neither.
_gate_start_emit() {
  _ge_pre='{"hookSpecificOutput":{"hookEventName":"SubagentStart","additionalContext":"'
  _ge_notes=""
  case "${1:-}" in
    "$_ge_pre"*'"}}')
      _ge_notes=${1#"$_ge_pre"}
      _ge_notes=${_ge_notes%'"}}'}
      # Printed only as exactly one hook object whose text holds no literal quote.
      case "$_ge_notes" in *'"'*|*\\) _ge_notes="" ;; esac
      ;;
  esac
  if [ -n "$_ge_notes" ] && [ -n "${GB_BODY:-}" ]; then
    printf '%s%s\\n\\n%s"}}\n' "$_ge_pre" "$_ge_notes" "$GB_BODY"
  elif [ -n "$_ge_notes" ]; then
    printf '%s%s"}}\n' "$_ge_pre" "$_ge_notes"
  elif [ -n "${GB_BODY:-}" ]; then
    printf '%s%s"}}\n' "$_ge_pre" "$GB_BODY"
  fi
  return 0
}

# _gate_notes_agent <agent type> — sets GN_AGENT to the notebook a roster agent
# type reads (DEFAULT_ROSTER in utils/note-triggers.ts). Status 1 for any other type.
_gate_notes_agent() {
  GN_AGENT=${1#paradigm:}
  case "$GN_AGENT" in builder|tester|reviewer|security|designer|architect) return 0 ;; esac
  GN_AGENT=""
  return 1
}

# _gate_notes_dir — after _pm_brief_root: sets GN_DIR (the compiled notes) and
# GN_DLOG (the delivery log) from the pointer `paradigm reindex` keeps in the
# per-repo machine home (<machine home>/notes-at; PM_MH, set by _pm_brief_root
# from the lookup file). No path is taken from a file in the repository.
# Status 1 when there is no pointer, when it names a folder inside the
# project, or when the index there was not built for this root. No process.
_gate_notes_dir() {
  GN_DIR=""
  GN_DLOG=""
  [ -n "${PM_MH:-}" ] || return 1
  _gn_p="$PM_MH/notes-at"
  [ -f "$_gn_p" ] || return 1
  [ -L "$_gn_p" ] && return 1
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
  [ "${PARADIGM_NOTES:-}" != "off" ] || return 0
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
  _gate_notes_dir || return 0
  _gn_entry="$GN_DIR/a/$GN_AGENT/f/$PM_BK.n"
  [ -f "$_gn_entry" ] || return 0
  # Once per file per run.
  _pm_brief_claim_name "$PM_BK"
  _gn_claim="$PM_ST/$PM_QSID/$PM_QAID.nc.$PM_BM"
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
  # Quiet notes (derived by `paradigm reindex`, doctor and upkeep): skipped, not removed.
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
      [ "${#_gn_i}" -le 64 ] || continue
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
      _gn_text="$_gn_text"'\n'"$_gn_body"
      _gn_form="$_gn_form"'\n'"note $_gn_i <applied | na why>"
      _gn_ids="$_gn_ids${_gn_ids:+,}\"$_gn_i\""
      _gn_rows="${_gn_rows}read $_gn_i $_gn_k $_gn_h $_gn_ch
"
    done
  } < "$_gn_entry" 2>/dev/null
  [ "$_gn_take" -gt 0 ] || return 0
  # The claim: of two hooks running side by side, one delivers.
  [ -d "$PM_ST/$PM_QSID" ] || ( umask 077; mkdir -p "$PM_ST/$PM_QSID" ) 2>/dev/null
  ( set -C; : > "$_gn_claim" ) 2>/dev/null || return 0
  # The run's log first: a note that cannot be recorded is not handed over
  # (it would be handed over again, and its answer could not be joined).
  [ -d "$GN_DIR/runs" ] || mkdir -p "$GN_DIR/runs" 2>/dev/null
  { printf '%s' "$_gn_rows" >> "$_gn_log"; } 2>/dev/null || return 0
  _gn_block="[paradigm notes for $_gn_type] $GATE_NOTES_HEAD$_gn_text"'\n'"$GATE_NOTES_FORM$_gn_form"
  if [ -n "$GATE_READ_LINE" ]; then
    GATE_READ_LINE=${GATE_READ_LINE%'"}}'}'\n'"$_gn_block"'"}}'
  else
    GATE_READ_LINE='{"hookSpecificOutput":{"hookEventName":"PreToolUse","additionalContext":"'"$_gn_block"'"}}'
  fi
  # The delivery row (machine home; the session id goes there and nowhere else).
  if [ -n "$GN_DLOG" ]; then
    _gn_base=${PM_BK##*/}
    case "$_gn_base" in *[!a-zA-Z0-9._-]*) _gn_base="" ;; esac
    [ "${#_gn_base}" -le 60 ] || _gn_base=""
    _gn_ts=$(date -u +"%Y-%m-%dT%H:%M:%SZ")
    { printf '{"timestamp":"%s","type":"note-delivery","channel":"read","session":"%s","agent_id":"%s","agent_type":"%s","notes":[%s],"chars":%s,"file":"%s","home":"machine"}\n' "$_gn_ts" "$PM_QSID" "$PM_QAID" "$_gn_type" "$_gn_ids" "$_gn_used" "$_gn_base" >> "$GN_DLOG"; } 2>/dev/null
  fi
  return 0
}

# --- The view channel (see the header): a file opened by a viewer command ---
# _gate_view_file — sets GATE_VIEW_FILE to the one file a Bash command views,
# as an absolute path with forward slashes. Status 1 for any command that is
# not exactly `<viewer> [plain options] <one path>`. Builtins only. The
# command is read from compact JSON by _pm_quick_field, which refuses a value
# holding a backslash: a quote, a tab or a line break in the command ends here.
_gate_view_file() {
  GATE_VIEW_FILE=""
  _pm_quick_field "$INPUT" command || return 1
  _gv_c=$PM_QV
  [ -n "$_gv_c" ] && [ "${#_gv_c}" -le 600 ] || return 1
  # One plain command: no pipe, list, redirect, substitution, glob, variable or home shorthand.
  case "$_gv_c" in *[]\|\;\&\<\>\$\`\(\)\{\}\*\?\[\'\!\#~]*) return 1 ;; esac
  set -f
  # shellcheck disable=SC2086
  set -- $_gv_c
  set +f
  _gv_v=${1:-}
  [ "$#" -gt 0 ] && shift
  _gv_p=""
  case "$_gv_v" in
    sed)
      # only `sed -n <lines>p <file>`
      [ "$#" -eq 3 ] && [ "$1" = "-n" ] || return 1
      case "$2" in ''|*[!0-9,p]*) return 1 ;; *[0-9]p) ;; *) return 1 ;; esac
      _gv_p=$3
      ;;
    cat|head|tail|less|bat)
      while [ "$#" -gt 0 ]; do
        case "$1" in
          -n|-c)
            # `head -n 20`, `tail -c 100`: the number belongs to the option
            case "$_gv_v" in head|tail) case "${2:-}" in ''|*[!0-9+-]*) ;; *) shift ;; esac ;; esac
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
      _gv_p="${PM_QV%/}/${_gv_p#./}"
      ;;
  esac
  GATE_VIEW_FILE=$_gv_p
  return 0
}

if [ "$CHANNEL" = "view" ]; then
  command -v _pm_brief_root >/dev/null 2>&1 || exit 0
  [ "$PARADIGM_LEDGER_PUSH" != "off" ] && [ "${PARADIGM_BRIEF_READ:-}" != "off" ] || exit 0
  case "$INPUT" in *'"hook_event_name":"PreToolUse"'*) ;; *) exit 0 ;; esac
  case "$INPUT" in *'"tool_name":"Bash"'*) ;; *) exit 0 ;; esac
  _gate_view_file || exit 0
  GATE_READ_LINE=""
  _gate_read
  [ -n "$GATE_READ_LINE" ] && printf '%s\n' "$GATE_READ_LINE"
  exit 0
fi

if [ "$CHANNEL" = "read" ]; then
  command -v _pm_brief_root >/dev/null 2>&1 || exit 0
  GATE_READ_LINE=""
  if [ "$PARADIGM_LEDGER_PUSH" != "off" ]; then
    [ "${PARADIGM_BRIEF_READ:-}" != "off" ] && _gate_read
    _gate_notes_read
  fi
  # One hook object: the brief, the notes, or the brief followed by the notes.
  [ -n "$GATE_READ_LINE" ] && printf '%s\n' "$GATE_READ_LINE"
  exit 0
fi

# _gate_cli <output file> <paradigm arguments…> — runs the resolved CLI
# (_pm_resolve_paradigm has set PARADIGM_BIN) in the background with its
# stdout in <output file> and waits for it until SLICE_BUDGET_MS after the
# HOOK started, then stops it. Sets SLICE_RC: the CLI's exit status, or 124
# when it was stopped. Why the budget counts from the start of the hook is
# told where the edit channel calls this.
# The team gate's entry in hooks.json has a 5 s timeout (index.ts, TEAM_GATE).
# The wait for the CLI is a share of that timeout, counted from the start of
# this hook (see _gate_cli): under load the share is what is left after the
# steps above, never more. The hook timeout is mirrored here, not read at run
# time (reading hooks.json would cost a process on every call).
HOOK_TIMEOUT_MS=5000
SLICE_SHARE_PCT=70
SLICE_BUDGET_MS=$(( HOOK_TIMEOUT_MS * SLICE_SHARE_PCT / 100 ))
# _gate_slice_wait <launch ms> — the CLI was stopped at the budget: one row
# into the hook ring (when the monitor started one) with the channel and the
# milliseconds it waited. `paradigm doctor` reads the overruns from it.
_gate_slice_wait() {
  _gate_now
  [ -n "${_PM_RING:-}" ] || return 0
  _gw_ch=${CHANNEL:-edit}
  printf '{"ev":"slice-wait","hook":"%s","id":"%s","t":%s,"channel":"%s","waitedMs":%s}\n' "$_PM_HOOK" "$_PM_ID" "$_pm_t" "$_gw_ch" "$(( _pm_t - $1 ))" >> "$_PM_RING" 2>/dev/null
  return 0
}
_gate_cli() {
  GATE_OUT=$1
  shift
  mkdir -p "${GATE_OUT%/*}" 2>/dev/null
  # node itself is the background job for the project copy, so stopping the
  # job stops the CLI and not just a subshell around it.
  _gate_now
  _gc_t0=$_pm_t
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
    _gt_s=${SECONDS:-0}
    case "$_gt_s" in ''|*[!0-9]*) _gt_s=0 ;; esac
    [ "$_gt_s" -gt 0 ] && _gt_s=$(( _gt_s - 1 ))
    _gate_now
    SLICE_END=$(( _pm_t + SLICE_BUDGET_MS - _gt_s * 1000 ))
    # the hook monitor's start record (the clock _gate_now reads here), when earlier
    if [ -n "${_PM_RING:-}" ] && [ -n "${_PM_T0:-}" ] && [ $(( _PM_T0 + SLICE_BUDGET_MS )) -lt "$SLICE_END" ]; then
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
    # the one-second fallback (a sleep without fractions) only when it ends inside the budget
    sleep 0.1 2>/dev/null || { [ $(( _pm_t + 1000 )) -lt "$SLICE_END" ] || break; sleep 1; }
  done
  if [ "$SLICE_RC" = "124" ]; then
    kill "$SLICE_PID" 2>/dev/null
    wait "$SLICE_PID" 2>/dev/null
    _gate_slice_wait "$_gc_t0"
  fi
  return 0
}

# --- The notes channel: SubagentStart (see "Notes" in the header) ---
if [ "$CHANNEL" = "notes" ]; then
  case "$INPUT" in *'"hook_event_name":"SubagentStart"'*) ;; *) exit 0 ;; esac
  command -v _pm_brief_root >/dev/null 2>&1 || exit 0
  _pm_quick_ids "$INPUT" || exit 0
  [ -n "$PM_QAID" ] || exit 0
  _pm_quick_field "$INPUT" agent_type || exit 0
  _gs_type=$PM_QV
  _gn_cwd=""
  _pm_quick_path "$INPUT" cwd && _gn_cwd=$PM_QV
  _pm_brief_root "$_gn_cwd" || exit 0
  # The start run of this agent (see _gate_bind_start): for every agent type and
  # whatever the notes switches say, since the receipt ask reads it. The run's
  # start brief is delivered from here (GB_BODY), with the notes or alone.
  GB_BODY=""
  PM_ROOT=$PM_BR
  PM_SID=$PM_QSID
  _gate_bind_start "$PM_ST/$PM_QSID" "$PM_QAID" "$_gs_type"
  [ "${PARADIGM_NOTES:-}" != "off" ] && [ "$PARADIGM_LEDGER_PUSH" != "off" ] || { _gate_start_emit; exit 0; }
  _gate_notes_agent "$_gs_type" || { _gate_start_emit; exit 0; }
  _gate_notes_dir || { _gate_start_emit; exit 0; }
  # No start candidate for this agent type: nothing to detect, no process.
  [ -s "$GN_DIR/a/$GN_AGENT/start" ] || { _gate_start_emit; exit 0; }
  [ -f "$_PM_DIR/paradigm-hook-monitor.sh" ] && . "$_PM_DIR/paradigm-hook-monitor.sh" && _pm_begin SubagentStart 5000 2000
  _pm_resolve_paradigm "$PM_BR" || { _gate_start_emit; exit 0; }
  # The payload and the CLI's answer travel in the session's machine-home
  # folder, each made with noclobber (N4): a file in the workspace could be
  # swapped between the write and the read.
  _pm_tmp_file notes-in || { _gate_start_emit; exit 0; }
  NOTES_IN=$PM_TF
  _pm_tmp_file notes-out || { rm -f "$NOTES_IN" 2>/dev/null; _gate_start_emit; exit 0; }
  NOTES_OUT=$PM_TF
  { printf '%s' "$INPUT" > "$NOTES_IN"; } 2>/dev/null || { rm -f "$NOTES_IN" "$NOTES_OUT" 2>/dev/null; _gate_start_emit; exit 0; }
  _gate_cli "$NOTES_OUT" internal note-start --root "$PM_BR" --input "$NOTES_IN"
  NOTES_JSON=""
  if [ "$SLICE_RC" = "0" ]; then
    IFS= read -r NOTES_JSON < "$NOTES_OUT" 2>/dev/null
    case "$NOTES_JSON" in *"$(printf '\r')") NOTES_JSON=${NOTES_JSON%?} ;; esac
  fi
  rm -f "$NOTES_IN" "$NOTES_OUT" 2>/dev/null
  # One object: the notes (only in exactly the stored shape, no literal quote) and the start brief.
  _gate_start_emit "$NOTES_JSON"
  exit 0
fi

# --- The start channel (see the header) ---
if [ "$CHANNEL" = "start" ]; then
  [ "$PARADIGM_LEDGER_PUSH" != "off" ] && [ "${PARADIGM_BRIEF_START:-}" != "off" ] || exit 0
  # PreToolUse only. This channel PRINTS NOTHING (H2): no permission decision
  # and no changed input, so the host judges the Agent call as it was written.
  # The CLI stashes the brief in the machine home; SubagentStart delivers it.
  case "$INPUT" in *'"hook_event_name":"PostToolUse"'*) exit 0 ;; esac
  case "$INPUT" in *'"prompt"'*) ;; *) exit 0 ;; esac
  if _pm_quick_path "$INPUT" cwd; then IN_CWD=$PM_QV; else IN_CWD=$(_pm_slashes "$(_pm_json_field "$INPUT" cwd)"); fi
  [ -n "$IN_CWD" ] || IN_CWD="$(pwd)"
  _pm_project_root "$IN_CWD" || exit 0
  # Only with an index this machine keeps for this folder (_pm_brief_at), and a session to stash under.
  _pm_brief_at "$PM_ROOT" || exit 0
  if _pm_quick_ids "$INPUT"; then PM_SID=$PM_QSID; else _pm_session_id "$INPUT"; fi
  [ -n "$PM_SID" ] || exit 0
  [ -f "$_PM_DIR/paradigm-hook-monitor.sh" ] && . "$_PM_DIR/paradigm-hook-monitor.sh" && _pm_begin PreToolUse-Agent 5000 2000
  _pm_resolve_paradigm "$PM_ROOT" || exit 0
  # The folder SubagentStart will read: resolved here when SessionStart did not record it.
  _pm_state_dir "$PM_ROOT" || exit 0
  # Payload and answer in the session's machine-home folder, made with noclobber (N4).
  _pm_tmp_file brief-in || exit 0
  START_IN=$PM_TF
  _pm_tmp_file brief-out || { rm -f "$START_IN" 2>/dev/null; exit 0; }
  START_OUT=$PM_TF
  { printf '%s' "$INPUT" > "$START_IN"; } 2>/dev/null || { rm -f "$START_IN" "$START_OUT" 2>/dev/null; exit 0; }
  _gate_cli "$START_OUT" internal brief-start --root "$PM_ROOT" --input "$START_IN"
  rm -f "$START_IN" "$START_OUT" 2>/dev/null
  # Nothing is printed, whatever the CLI wrote.
  exit 0
fi

# _gate_bash_more <run state prefix, ending in / or <agent_id>.> — after the once-per-session push is
# spent: 0 when the shell channel should still look at this command, because a
# file whose brief carries a trap may have been written. That is: there is a
# compiled index, fewer than TRAP_MAX trap pushes went out in this run, and
# the command reads as one that can write a file (a redirect, an in-place
# edit, a copy, a patch, an interpreter, git, a package script). Any other
# command leaves as before, after file tests only. Builtins only.
_gate_bash_more() {
  [ "$TRAP_MAX" -gt 0 ] || return 1
  # PM_MH: set by the lookup that found the run's state (_pm_quick_state, _pm_bash_files)
  [ -n "${PM_MH:-}" ] && [ -f "$PM_MH/brief/index" ] || return 1
  _gate_lines "${1}trap-pushed"
  [ "$_gl_n" -lt "$TRAP_MAX" ] || return 1
  case "$INPUT" in *'"command":"'*) ;; *) return 1 ;; esac
  _gb_c=${INPUT#*'"command":"'}
  _gb_c=${_gb_c%%\"*}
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
      _gate_bash_more "${PM_QF%ledger-pushed}" || exit 0
    fi
  fi
  [ -f "$_PM_DIR/paradigm-hook-monitor.sh" ] && . "$_PM_DIR/paradigm-hook-monitor.sh" && _pm_begin PostToolUse-Bash 5000 2000
else
  # The ids are read with builtins here too when the input allows: every
  # process started before the CLI call comes out of the CLI's time.
  _pm_quick_ids "$INPUT" && QUICK=true
  [ -f "$_PM_DIR/paradigm-hook-monitor.sh" ] && . "$_PM_DIR/paradigm-hook-monitor.sh" && _pm_begin PreToolUse-Write 5000 2000
fi

# The reminder, word for word as `paradigm internal ledger-slice --team-reminder`
# appends it (TEAM_REMINDER in commands/internal/ledger-slice.ts; a test holds
# the two equal). Used here only when the CLI gave no slice.
TEAM_REMINDER='Team: this session has not delegated to a team agent. If this change will touch 3 or more source files, delegate the rest with the Agent tool. Run `paradigm solo <trivial|hotfix|user-directed|exploratory> "<why>"` only if that reason is true. A large change finished with neither is recorded as a bypass.'

# cwd from the input (printf inside _pm_json_field, never echo: an sh whose
# echo expands backslashes would break the JSON on the \n of an edit's content).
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
  _pm_bash_files "$AGENT_ID" || exit 0
  TRAP_ONLY=false
  if _pm_push_spent "$PM_MARK" "$PUSH_MAX"; then
    _gate_bash_more "${PM_MARK%ledger-pushed}" || exit 0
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
      [ -f "$PM_ST/$PM_SID/${AGENT_ID:+$AGENT_ID.}bc.$PM_BM" ] && continue
      _gb_pick=$_gb_f
      break
    done <<_GATE_EOF_
${_pm_bn:-}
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
    FILE_PATH=$(printf '%s' "$INPUT" | grep -oE '"(file_path|notebook_path)"[[:space:]]*:[[:space:]]*"([^"\\]|\\.)*"' 2>/dev/null | head -n 1 | sed -E 's/^"[a-z_]+"[[:space:]]*:[[:space:]]*"//; s/"$//' 2>/dev/null)
  fi

  if [ -z "$FILE_PATH" ]; then
    exit 0
  fi

  # Only fire for source files — docs/config/purpose edits are not team-eligible.
  # Judged on the forward-slash form: Claude Code on Windows sends C:\x\docs\y,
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
  _pm_is_test_path "${REL:-$FILE_ABS}" && IS_TEST=true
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
BRIEF_NAME=""
if [ -n "$REL" ] && [ "$IS_TEST" != "true" ] && [ -n "$PM_SID" ] && command -v _pm_brief_key >/dev/null 2>&1 && _pm_brief_key "$REL" && _pm_state_mk; then
  # The run's state: the session's machine-home folder, a subagent's files under its id.
  RUN_STATE="$PM_ST/$PM_SID/${AGENT_ID:+$AGENT_ID.}"
  _pm_brief_claim_name "$PM_BK"
  BRIEF_NAME=$PM_BM
  BRIEF_CLAIM="${RUN_STATE}bc.$PM_BM"
  BRIEF_KEY=$PM_BK
  if _pm_brief_delivered "${RUN_STATE}briefs" "$BRIEF_KEY"; then
    BRIEFED=$PM_BD
    BRIEF_PRIOR=$PM_BD
    BRIEF_CHARS=$PM_BDC
  elif [ -n "$AGENT_ID" ] && _pm_brief_started "$PM_ST/$PM_SID" "$AGENT_ID" "$BRIEF_KEY"; then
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
# `none` is the read channel's one line "no ledger entry covers this file":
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
    # The marker is in the machine home; with none there is no push.
    PUSH_MARK=""
    if [ -n "$PM_SID" ]; then
      _pm_state_mk && PUSH_MARK="$PM_ST/$PM_SID/${AGENT_ID:+$AGENT_ID.}ledger-pushed"
    elif _pm_hooks_mk; then
      # No session id: one shared marker, honoured for the gate TTL window.
      PUSH_MARK="$PM_MH/hooks/ledger-pushed"
      _pm_marker_fresh "$PUSH_MARK" || rm -f "$PUSH_MARK" 2>/dev/null
    fi
    # noclobber makes the first claim atomic: a project hook and the plugin
    # hook running side by side push once between them.
    if [ -z "$PUSH_MARK" ]; then
      :
    elif ( set -C; printf '%s\n' "$REL" > "$PUSH_MARK" ) 2>/dev/null; then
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

# --- The same push for a file whose brief carries a trap (see "Cap" in the
# header): the first write of each such file this run has no brief for, after
# the once-per-session push is spent. The claim file makes one of two hooks
# running side by side push; the marker holds the count.
if [ "$PUSH" != "true" ] && [ "$PARADIGM_LEDGER_PUSH" != "off" ] && [ "$PUSH_MAX" -gt 0 ] && [ "$TRAP_MAX" -gt 0 ] \
  && [ "$IS_TEST" != "true" ] && [ -z "$BRIEFED" ] && [ -z "$BRIEF_PRIOR" ] && [ -n "$RUN_STATE" ] && [ "$FIRST_WRITE" = "true" ] \
  && _gate_entry_trap "$PM_ROOT" "$BRIEF_KEY"; then
  _gate_lines "${RUN_STATE}trap-pushed"
  if [ "$_gl_n" -lt "$TRAP_MAX" ] && ( set -C; : > "${RUN_STATE}tp.$BRIEF_NAME" ) 2>/dev/null; then
    printf '%s\n' "$REL" >> "${RUN_STATE}trap-pushed" 2>/dev/null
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
  printf 'write %s %s %s\n' "$_gt_b" "${DELIVERED:--}" "$BRIEF_KEY" >> "${RUN_STATE}briefs" 2>/dev/null
  return 0
}

if [ "$PUSH" != "true" ] && [ "$REMIND" != "true" ]; then
  # Nothing to add to the context. A first write of a file whose brief came
  # earlier still gets its row; any other first write only its log line.
  if [ "$FIRST_WRITE" = "true" ] && [ -n "$BRIEFED" ]; then
    _gate_write_log
    FILE_BASE=$(printf '%s' "${FILE_PATH##*/}" | tr -cd 'a-zA-Z0-9._-' | head -c 60)
    TS=$(date -u +"%Y-%m-%dT%H:%M:%SZ")
    _gate_row_tail
    ROW="{\"timestamp\":\"$TS\",\"type\":\"edit-advisory\",\"source\":\"team-gate\",\"channel\":\"$CHANNEL\",\"file\":\"$FILE_BASE\",\"session\":\"$PM_SID\""
    [ -n "$AGENT_TYPE" ] && ROW="$ROW,\"agent_type\":\"$AGENT_TYPE\""
    ROW="$ROW$_gt_r,\"reminded\":false}"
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
# one hook object: the fixed prefix, then the text, then `"}}`. A truncated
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
  # The CLI's answer travels in the session's machine-home folder, made with noclobber (N4); with none, no slice.
  SLICE_TMP=""
  SLICE_RC=1
  if _pm_tmp_file slice-out; then
    SLICE_TMP=$PM_TF
    _gate_cli "$SLICE_TMP" "$@"
  fi
  if [ "$SLICE_RC" = "0" ]; then
    HOOK_JSON=$(sed -n 1p "$SLICE_TMP" 2>/dev/null | tr -d '\r')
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
        _PM_MV=${_gt_w#"$1="}
        while :; do case "$_PM_MV" in *=*) _PM_MV=${_PM_MV%%=*}${_PM_MV#*=} ;; *) break ;; esac; done
        [ "${#_PM_MV}" -gt 40 ] && _PM_MV=${_PM_MV%"${_PM_MV#????????????????????????????????????????}"}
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
  printf '%s\n' "$HOOK_JSON"
  _meta slice; SLICE=$_PM_MV
  _meta_num chars; CHARS=$_PM_MV
  # This channel delivered the brief: at or after the write, never before it.
  DELIVERED=$CHANNEL
  BEFORE_WRITE=false
  BRIEF_CHARS=$CHARS
  if [ -n "$RUN_STATE" ]; then
    ( set -C; : > "$BRIEF_CLAIM" ) 2>/dev/null
    printf '%s %s %s %s\n' "$CHANNEL" "${CHARS:-0}" "${INDEX_STATE:-absent}" "$BRIEF_KEY" >> "${RUN_STATE}briefs" 2>/dev/null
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
        *"$_gt_q"*) _gt_h=${_gt_in%%"$_gt_q"*}; _gt_out="$_gt_out$_gt_h\\$_gt_q"; _gt_in=${_gt_in#*"$_gt_q"} ;;
        *) break ;;
      esac
    done
    printf '{"hookSpecificOutput":{"hookEventName":"%s","additionalContext":"%s"}}\n' "$EVENT" "$_gt_out$_gt_in"
    CHARS=${#FALLBACK}
  fi
fi
[ -n "${SLICE_TMP:-}" ] && rm -f "$SLICE_TMP" 2>/dev/null
[ -n "$REL" ] && [ "$IS_TEST" != "true" ] && [ "$BEFORE_WRITE" = "" ] && [ "$FIRST_WRITE" = "true" ] && BEFORE_WRITE=false
_gate_write_log

# --- Telemetry (machine home: _pm_learn_append). `file` is a sanitised
# basename, never the path. A row means "first source edit" (`channel` says
# whether it was seen before an edit or after a Bash command): it is written for
# resolved sessions and subagents too, with `reminded` saying whether the
# reminder went out. A row without `slice` is a reminder with no push;
# `slice: "unavailable"` is a push the CLI did not answer. `dropped` counts the
# traps and checks the CLI left out as unsafe to show, `edge_reason` says why
# no import edge was derived (`reason` is the solo-declared row's field).
FILE_BASE=$(printf '%s' "${FILE_PATH##*/}" | tr -cd 'a-zA-Z0-9._-' | head -c 60)
TS=$(date -u +"%Y-%m-%dT%H:%M:%SZ")
ROW="{\"timestamp\":\"$TS\",\"type\":\"edit-advisory\",\"source\":\"team-gate\",\"channel\":\"$CHANNEL\",\"file\":\"$FILE_BASE\""
[ -n "$PM_SID" ] && ROW="$ROW,\"session\":\"$PM_SID\""
[ -n "$AGENT_TYPE" ] && ROW="$ROW,\"agent_type\":\"$AGENT_TYPE\""
[ -n "$SLICE" ] && ROW="$ROW,\"slice\":\"$SLICE\""
if [ -n "$HOOK_JSON" ]; then
  _meta owner; [ -n "$_PM_MV" ] && ROW="$ROW,\"owner\":\"$_PM_MV\""
  _meta edges; [ -n "$_PM_MV" ] && ROW="$ROW,\"edges\":\"$_PM_MV\""
  _meta_num traps; [ -n "$_PM_MV" ] && ROW="$ROW,\"traps\":$_PM_MV"
  _meta_num deptraps; [ -n "$_PM_MV" ] && ROW="$ROW,\"dep_traps\":$_PM_MV"
  _meta_num checks; [ -n "$_PM_MV" ] && ROW="$ROW,\"checks\":$_PM_MV"
  _meta_num dropped; [ -n "$_PM_MV" ] && ROW="$ROW,\"dropped\":$_PM_MV"
  _meta reason
  case "$_PM_MV" in *[!a-z-]*) _PM_MV=$(printf '%s' "$_PM_MV" | tr -cd 'a-z-') ;; esac
  [ -n "$_PM_MV" ] && ROW="$ROW,\"edge_reason\":\"$_PM_MV\""
  # a description was asked for and the budget left no room for it
  _meta description; [ "$_PM_MV" = "cut" ] && ROW="$ROW,\"description\":\"cut\""
fi
case "$CHARS" in *[!0-9]*) CHARS=$(printf '%s' "$CHARS" | tr -cd '0-9') ;; esac
[ -n "$CHARS" ] && ROW="$ROW,\"chars\":$CHARS"
_gate_row_tail
ROW="$ROW$_gt_r,\"reminded\":$REMIND}"
_pm_learn_append team-funnel "$ROW" 2>/dev/null || true

exit 0
